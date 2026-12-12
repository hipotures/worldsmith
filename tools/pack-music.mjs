#!/usr/bin/env node
// Pack a folder of your own music files for the page.
//
//   node tools/pack-music.mjs                              # packs music/ (the folder next to index.html)
//   node tools/pack-music.mjs --from /path/to/my/music     # packs another folder; the files stay where they are
//   node tools/pack-music.mjs --from music/soundtrack --out music/soundtrack   # rebuilds the soundtrack that ships
//
// A page opened from file:// cannot fetch audio files, but it can load scripts. So each track becomes a script chunk,
// music/pack/<id>.js (the file as base64, loaded only when the track is chosen), and the list of tracks becomes
// music/pack/library.js (tiny, loaded with the page). Everything under music/ is yours and git-ignored.
//
// The tool measures each file with ffmpeg (EBU R128: integrated loudness and true peak) and stores the trim, in dB, that
// brings it to the level of the generated tracks (-16 LUFS, never past -1 dBFS). Without ffmpeg the trim is -3 dB.
//
// To rename or retune a track, put a library.json next to the files:
//   { "Weightless_Horizon.mp3": { "name": "Weightless Horizon", "mood": "Warm, wide", "blurb": "One sentence.", "gainDb": -4, "group": "Your music" } }
// (the key is the file name or the track id; every field is optional). Order: file names, alphabetically.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EXTENSIONS = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.webm': 'audio/webm' };
export const TARGET_LUFS = -16;      // where the generated tracks sit, at full volume
const MAX_BYTES = 80 * 1024 * 1024;   // a file larger than this is skipped: it would not fit a script chunk comfortably

/** lower case words joined by dashes: "Weight_Of_The_Near_Star.mp3" -> "weight-of-the-near-star" */
export function slug(file) {
  return path.basename(file, path.extname(file)).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'track';
}
/** "Weight_Of_The_Near_Star.mp3" -> "Weight Of The Near Star" */
export const titleOf = (file) => path.basename(file, path.extname(file)).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * The trim, in dB, that takes a track of this loudness to the target without its peak going past the ceiling. The master
 * limiter catches what is left, but a trim that already respects the ceiling keeps it from working hard.
 */
export function gainFor({ lufs, peak }, { target = TARGET_LUFS, min = -14, max = 6, ceiling = -1 } = {}) {
  if (!Number.isFinite(lufs)) return -3;
  let g = Math.min(max, Math.max(min, target - lufs));
  if (Number.isFinite(peak)) g = Math.min(g, ceiling - peak);
  return Math.round(g * 10) / 10;
}

/** loudness, true peak and length of a file through ffmpeg; null where it is not installed */
export function measure(file) {
  const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const probe = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const analysis = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  if (probe.error || analysis.error) return null;
  const text = analysis.stderr || '';
  const summary = text.slice(text.lastIndexOf('Summary:'));
  const num = (re, source = summary) => { const m = source.match(re); return m ? parseFloat(m[1]) : NaN; };
  const seconds = parseFloat(String(probe.stdout).trim());
  const peakPart = summary.slice(summary.indexOf('True peak:'));
  return {
    seconds: Number.isFinite(seconds) ? Math.round(seconds * 10) / 10 : null,
    lufs: num(/I:\s+(-?[\d.]+)\s+LUFS/), lra: num(/LRA:\s+([\d.]+)\s+LU/), peak: num(/Peak:\s+(-?[\d.]+)\s+dBFS/, peakPart),
  };
}

/** the library entries for a folder (without the audio data) */
export function scan(from, { measureFile = measure } = {}) {
  const sidecar = existsSync(path.join(from, 'library.json')) ? JSON.parse(readFileSync(path.join(from, 'library.json'), 'utf8')) : {};
  const files = readdirSync(from).filter((f) => !f.startsWith('.') && EXTENSIONS[path.extname(f).toLowerCase()]).sort((a, b) => a.localeCompare(b));
  const seen = new Set(['library']), entries = [];   // pack/library.js is the list itself, never a chunk
  for (const file of files) {
    const full = path.join(from, file), bytes = statSync(full).size;
    if (bytes > MAX_BYTES) { console.warn(`skipped ${file}: ${(bytes / 1048576).toFixed(0)} MB is too large`); continue; }
    let id = slug(file);
    for (let n = 2; seen.has(id); n++) id = `${slug(file)}-${n}`;
    seen.add(id);
    const m = measureFile(full);
    const own = sidecar[file] || sidecar[id] || {};
    const seconds = m?.seconds ?? null;
    entries.push({
      id,
      name: own.name || titleOf(file),
      mood: own.mood || (seconds ? `Your track · ${clock(seconds)}` : 'Your track'),
      blurb: own.blurb || 'Recorded music that plays as it was made, with its own intro and ending.',
      group: own.group || 'Your music',
      seconds, gainDb: own.gainDb ?? gainFor(m || {}), lufs: m && Number.isFinite(m.lufs) ? m.lufs : null, peak: m && Number.isFinite(m.peak) ? m.peak : null,
      type: EXTENSIONS[path.extname(file).toLowerCase()], bytes, chunk: `music/pack/${id}.js`, source: file,
      ...(own.ns ? { ns: own.ns } : {}),
    });
  }
  return entries;
}

function pack(from, out) {
  if (from === path.join(ROOT, 'music')) mkdirSync(from, { recursive: true });   // a fresh checkout has none
  if (!existsSync(from)) { console.error(`No such folder: ${from}`); process.exit(2); }
  const entries = scan(from);
  const packDir = path.join(out, 'pack');
  rmSync(packDir, { recursive: true, force: true });
  mkdirSync(packDir, { recursive: true });
  for (const e of entries) {
    const base64 = readFileSync(path.join(from, e.source)).toString('base64');
    writeFileSync(path.join(packDir, `${e.id}.js`), `// generated by tools/pack-music.mjs: do not edit\n(window.WS.audio.chunks = window.WS.audio.chunks || {})[${JSON.stringify(e.id)}] = { type: ${JSON.stringify(e.type)}, base64: "${base64}" };\n`);
  }
  // chunk addresses are relative to index.html; a pack made outside this folder is meant to be dropped in as music/pack
  const rel = path.relative(ROOT, packDir).split(path.sep).join('/');
  const base = rel.startsWith('..') || path.isAbsolute(rel) ? 'music/pack' : rel;
  const listed = entries.map(({ source, ...rest }) => ({ ...rest, chunk: `${base}/${rest.id}.js` }));
  // names and paths stay out of the comments (a newline or U+2028 in one would end the comment and run as code)
  writeFileSync(path.join(packDir, 'library.js'),
    '// generated by tools/pack-music.mjs: the tracks of one music folder. Re-run the tool after adding files.\n' +
    `(function () {\n  'use strict';\n  if (window.WS && window.WS.audio && window.WS.audio.addToLibrary) window.WS.audio.addToLibrary(${JSON.stringify(listed, null, 2).replace(/\n/g, '\n  ')});\n})();\n`);
  for (const e of entries) {
    console.log(`${e.id.padEnd(28)} ${e.seconds ? clock(e.seconds).padStart(5) : '    ?'}  ${Number.isFinite(e.lufs) ? `${e.lufs.toFixed(1)} LUFS` : 'unmeasured'}  trim ${e.gainDb > 0 ? '+' : ''}${e.gainDb} dB  ${(e.bytes / 1048576).toFixed(1)} MB`);
  }
  console.log(entries.length ? `${entries.length} track${entries.length > 1 ? 's' : ''} packed into ${path.relative(ROOT, packDir) || '.'}` : 'No music files found.');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
  if (args.includes('--help')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n')); process.exit(0); }
  pack(path.resolve(opt('from', path.join(ROOT, 'music'))), path.resolve(opt('out', path.join(ROOT, 'music'))));
}
