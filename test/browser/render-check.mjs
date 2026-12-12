#!/usr/bin/env node
// The offline film renderer, option by option, in headless Chrome (needs Google Chrome and Node >= 22; ffprobe and ffmpeg for the files).
// Every case renders a second or two of film at a small size, then looks at the file. test/browser/cinema-check.mjs --offline is the whole film
// from end to end; this is the parameters, the repeatability, the page that is not on screen, and the way a render ends.
//
//   node test/browser/render-check.mjs                                  # every case
//   node test/browser/render-check.mjs --cases range,determinism,hidden # some of them
//   node test/browser/render-check.mjs --keep /tmp/renders              # keep the files
//   node test/browser/render-check.mjs --list
//
// Cases: range (a stretch of the film, and its sound) · determinism (the same render twice is the same picture) · hidden (a page that
// is not on screen renders the same picture, and builds a raised quality tier by itself) · formats (h265, vp9, vp8, av1, mkv) ·
// audio (off, none, opus in MP4, bitrate) · fps · size (even sides, an odd request) · keyframes · variation · fit · camera · credits
// (the card's type is in the file at its time and nowhere else) · overlays (HUD on and off) · tier · cancel · errors.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const CASES = ['range', 'determinism', 'hidden', 'formats', 'audio', 'fps', 'size', 'keyframes', 'variation', 'fit', 'camera', 'credits', 'overlays', 'tier', 'cancel', 'errors'];
if (args.includes('--list')) { console.log(CASES.join('\n')); process.exit(0); }
const want = opt('cases') ? opt('cases').split(',') : CASES;
const unknown = want.filter((c) => !CASES.includes(c));
if (unknown.length) { console.error(`Unknown case: ${unknown.join(', ')}. They are ${CASES.join(', ')}.`); process.exit(2); }
const CHROME = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Chromium\\Application\\chrome.exe`]),
].find((p) => existsSync(p));
if (!CHROME) { console.error('Chrome not found. Set CHROME_BIN.'); process.exit(2); }
const sh = (cmd, a) => spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 27 });
if (sh('ffprobe', ['-version']).error || sh('ffmpeg', ['-version']).error) { console.error('ffprobe and ffmpeg are needed to look at the files.'); process.exit(2); }
const cfg = { type: opt('type', 'terran'), seed: +opt('seed', 7), q: opt('q', 'low'), timeout: +opt('timeout', 600000), keep: opt('keep') };

// ---------------------------------------------------------------------------------------------------------------------------- reporting
let checks = 0, failed = 0, skipped = 0;
const failures = [];
let current = '';
const check = (ok, text) => { checks++; if (!ok) { failed++; failures.push(`${current}: ${text}`); } console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${text}`); return ok; };
const note = (text) => console.log(`       ${text}`);
const skip = (text) => { skipped++; console.log(`  skip ${text}`); };
const heading = (name) => { current = name; console.log(`\n${name}`); };

// ------------------------------------------------------------------------------------------------------------------------------ Chrome
const profile = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-rcheck-'));
const chrome = spawn(CHROME, [
  '--headless=new', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
  '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--disable-background-networking', '--disable-component-update',
  '--disable-sync', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr = (chromeErr + d).slice(-4000); });
const out = cfg.keep ? path.resolve(cfg.keep) : mkdtempSync(path.join(tmpdir(), 'ws-rcheck-out-'));
mkdirSync(out, { recursive: true });
const cleanup = () => { try { chrome.kill('SIGKILL'); } catch { /* gone */ } try { rmSync(profile, { recursive: true, force: true }); } catch { /* gone */ } if (!cfg.keep) { try { rmSync(out, { recursive: true, force: true }); } catch { /* gone */ } } };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id) { const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); } }; }
  send(method, params = {}, sessionId) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params, sessionId })); return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}

// --------------------------------------------------------------------------------------------------------------------- the page's side
// what a page is asked, installed after every load. A render runs in the page; this keeps its progress and its file where the tool can reach them.
const PAGE = `(() => {
  window.__rc = {
    runs: {},
    start(key, raw, abortAfter) {
      const ctl = new AbortController();
      const rec = this.runs[key] = { progress: null, done: false, error: null, result: null, seen: [] };
      const opts = { ...raw, onProgress: (p) => { rec.progress = p; if (!rec.seen.includes(p.stage)) rec.seen.push(p.stage); if (abortAfter != null && p.stage === 'render' && p.frame >= abortAfter && !ctl.signal.aborted) ctl.abort(); } };
      if (abortAfter != null) opts.signal = ctl.signal;
      WS.app.cinema.render(raw.pattern, opts).then((r) => { rec.result = r; rec.done = true; }).catch((e) => { rec.error = { name: e && e.name, message: String((e && e.message) || e) }; rec.done = true; });
      return true;
    },
    poll(key) { const r = this.runs[key]; return JSON.stringify({ done: r.done, error: r.error, p: r.progress, seen: r.seen }); },
    meta(key) { const { blob, params, ...m } = this.runs[key].result; return JSON.stringify({ ...m, size: blob.size }); },
    async chunk(key, at, len) { const b = new Uint8Array(await this.runs[key].result.blob.slice(at, at + len).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); },
    state() {
      const e = WS.app.engine, c = WS.app.cinema, cam = e.camera, s = e.settings, r = (v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v);
      return JSON.stringify({ manual: e.manual, suspended: e.suspended, recording: e.recording, override: e.sizeOverride, tier: e.quality.id, dyn: s.dynamicResolution, ts: s.timeScale, az: s.sunAzimuth, el: s.sunElevation, hud: s.hud,
        yaw: r(cam.state.yaw), pitch: r(cam.state.pitch), dist: r(cam.state.distance), roll: cam.roll, look: cam.look, directed: cam.directed, run: !!c.run, active: c.active });
    },
    ready() { const e = WS.app.engine; return !!(e.instance && !e.pending && !e.creating && e.instance.isComplete()); },
    errors() { return (window.__ws && window.__ws.errors) || []; },
  };
  return true;
})()`;
// a page that goes dark: no animation frames, hidden, and timers held to one a second, as a tab in the background. It is switched on after the world is up.
const HIDING = `(() => {
  const raf = window.requestAnimationFrame.bind(window), st = window.setTimeout.bind(window);
  window.__hidden = false;
  window.requestAnimationFrame = (cb) => (window.__hidden ? 0 : raf(cb));
  window.setTimeout = (f, ms, ...a) => st(f, window.__hidden ? Math.max(ms | 0, 1000) : ms, ...a);
  Object.defineProperty(document, 'visibilityState', { get: () => (window.__hidden ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { get: () => window.__hidden });
})()`;

let cdp, S, sessionId;
const evaluate = async (expression, timeout = cfg.timeout) => {
  const r = await Promise.race([S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), sleep(timeout).then(() => { throw new Error('timed out'); })]);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
/** a fresh page with the world on screen (and, if asked, the means to switch the page off) */
async function openPage({ hiding = false } = {}) {
  await S('Page.navigate', { url: 'about:blank' });
  if (hiding) { const { identifier } = await S('Page.addScriptToEvaluateOnNewDocument', { source: HIDING }); hiding = identifier; }
  await S('Page.navigate', { url: pathToFileURL(path.join(ROOT, 'index.html')).href + `?ui=0&type=${cfg.type}&seed=${cfg.seed}&q=${cfg.q}` });
  for (let i = 0; i < 1200; i++) { if (await evaluate('!!(window.__ws && (window.__ws.fatal || (window.__ws.app && window.__ws.app.engine.instance)))', 10000).catch(() => false)) break; await sleep(100); }
  if (await evaluate('window.__ws.fatal')) throw new Error('the page failed: ' + await evaluate('String(window.__ws.fatal)'));
  await evaluate(PAGE);
  for (let i = 0; i < 600 && !(await evaluate('window.__rc.ready()')); i++) await sleep(100);
  if (hiding) await S('Page.removeScriptToEvaluateOnNewDocument', { identifier: hiding });
}

let serial = 0;
/**
 * Render in the page and bring the file here. raw: the render's parameters; abortAfter: cancel at that frame.
 * Returns {meta, file, error, same} (same: the page's state after is the page's state before).
 */
async function render(label, raw, abortAfter = null) {
  const key = `r${++serial}`;
  const before = await evaluate('window.__rc.state()');
  await evaluate(`window.__rc.start(${JSON.stringify(key)}, ${JSON.stringify(raw)}, ${abortAfter === null ? 'null' : abortAfter})`);
  const started = Date.now();
  let poll;
  for (;;) {
    await sleep(150);
    poll = JSON.parse(await evaluate(`window.__rc.poll(${JSON.stringify(key)})`, 60000));
    if (poll.done) break;
    if (Date.now() - started > cfg.timeout) throw new Error(`${label}: the render did not finish`);
  }
  const after = await evaluate('window.__rc.state()');
  const same = before === after;
  if (!same) note(`state before: ${before}\n       state after:  ${after}`);
  if (poll.error) return { error: poll.error, same, seen: poll.seen };
  const meta = JSON.parse(await evaluate(`window.__rc.meta(${JSON.stringify(key)})`, 60000));
  const file = path.join(out, `${String(serial).padStart(2, '0')}-${label.replace(/[^\w.-]+/g, '_')}.${/\.(\w+)$/.exec(meta.filename)[1]}`);
  writeFileSync(file, '');
  for (let at = 0; at < meta.size; at += 6 * 1048576) appendFileSync(file, Buffer.from(await evaluate(`window.__rc.chunk(${JSON.stringify(key)}, ${at}, ${6 * 1048576})`, 120000), 'base64'));
  return { meta, file, same, seen: poll.seen };
}

// ---------------------------------------------------------------------------------------------------------------------- the file's side
const probe = (f) => JSON.parse(sh('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,width,height,avg_frame_rate,nb_read_frames,duration,sample_rate,channels,bit_rate', '-show_entries', 'format=duration,format_name', '-of', 'json', f]).stdout || '{}');
const streams = (f) => { const p = probe(f); return { v: (p.streams || []).find((s) => s.codec_type === 'video'), a: (p.streams || []).find((s) => s.codec_type === 'audio'), format: p.format || {} }; };
const decodes = (f) => !sh('ffmpeg', ['-v', 'error', '-i', f, '-f', 'null', '-']).stderr.trim();
const psnr = (a, b, crop = null) => {
  const vf = crop ? `[0:v]${crop}[x];[1:v]${crop}[y];[x][y]psnr` : '[0:v][1:v]psnr';
  const m = /average:([\d.]+|inf)/.exec(sh('ffmpeg', ['-v', 'info', '-i', a, '-i', b, '-lavfi', vf, '-f', 'null', '-']).stderr);
  return m ? (m[1] === 'inf' ? Infinity : +m[1]) : NaN;
};
const luma = (f, t) => { const r = sh('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-']); const m = /YAVG=([\d.]+)/.exec(r.stdout + r.stderr); return m ? +m[1] : NaN; };
const volume = (f, from = 0, len = 1e6) => { const m = /mean_volume:\s*(-?[\d.]+)\s*dB/.exec(sh('ffmpeg', ['-v', 'info', '-ss', String(from), '-t', String(len), '-i', f, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-']).stderr); return m ? +m[1] : -99; };
/** where the sound ends, from its packets (WebM and Matroska carry no length of their own for a stream) */
const audioEnd = (f) => { let end = 0; for (const l of sh('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', f]).stdout.split('\n')) { const [t, d] = l.split(',').map(Number); if (Number.isFinite(t)) end = Math.max(end, t + (Number.isFinite(d) ? d : 0)); } return end; };
const keyFrames = (f) => sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=flags', '-of', 'csv=p=0', f]).stdout.split('\n').filter((l) => l.startsWith('K')).length;
const fmtDb = (v) => (Number.isFinite(v) ? `${v.toFixed(1)} dB` : 'identical');

/** the usual look at a rendered file: the picture of this size, this many frames at this rate, whole */
function basics(r, { width, height, frames, fps = 30, codec = null, audio = undefined } = {}) {
  const s = streams(r.file);
  check(!!s.v && (!width || s.v.width === width) && (!height || s.v.height === height), `${s.v ? s.v.codec_name : 'no'} video, ${s.v && s.v.width} x ${s.v && s.v.height}${width ? ` (asked ${width} x ${height})` : ''}`);
  if (codec) check(!!s.v && s.v.codec_name === codec, `the codec is ${codec}`);
  if (frames !== undefined) check(!!s.v && +s.v.nb_read_frames === frames, `exactly ${frames} frames (the file has ${s.v && s.v.nb_read_frames})`);
  if (s.v && s.v.avg_frame_rate) { const [a, b] = s.v.avg_frame_rate.split('/').map(Number); if (b) check(Math.abs(a / b - fps) < 0.01, `a steady ${fps} fps (${(a / b).toFixed(3)})`); }
  if (audio === null) check(!s.a, 'no audio stream, as asked');
  else if (audio) { check(!!s.a && s.a.codec_name === audio, `an audio stream of ${audio} (${s.a ? s.a.codec_name : 'none'})`); if (s.a && s.v) { const gap = Math.abs(audioEnd(r.file) - frames / fps); check(gap < 0.06, `the sound ends with the picture (${gap.toFixed(3)} s apart)`); } }
  check(decodes(r.file), 'decodes from end to end');
  if (r.same !== undefined) check(r.same, 'the page is as it was before the render (engine, camera, star, tier, resolution)');
  return s;
}
const refused = (e) => /cannot encode|not support|Choose another/i.test(e && e.message || '');

const base = { pattern: 'flyby', pace: 0.4, longEdge: 256, fps: 30, samples: 1, shutter: 0.5, hud: 'full', hudStyle: 'cockpit', credits: { enabled: true, creator: 'Ada Lovelace', info: ['A world of storms'] }, music: 'off', format: 'h264' };
const second = { start: 2, end: 3 }; // a stretch of one second: 30 frames

// ---------------------------------------------------------------------------------------------------------------------------------- cases
const run = {
  async range() {
    const r = await render('range', { ...base, ...second, music: 'weightless' });
    if (r.error) return check(false, `rendered: ${r.error.message}`);
    check(r.meta.frames === 30 && Math.abs(r.meta.start - 2) < 1e-6, `a stretch of ${r.meta.frames} frames starting at ${r.meta.start.toFixed(2)} s, of a film of ${r.meta.filmSeconds.toFixed(1)} s`);
    basics(r, { width: 256, height: 144, frames: 30, codec: 'h264', audio: 'aac' });
    check(luma(r.file, 0.1) > 20, `the first frame is the film at 2 s, not black (luma ${luma(r.file, 0.1).toFixed(0)})`);
    check(volume(r.file) > -50, `the music of those seconds is in it (${fmtDb(volume(r.file))})`);
    const lens = Math.abs(audioEnd(r.file) - 1);
    check(lens < 0.06, `and a second long (${lens.toFixed(3)} s off)`);
    const late = await render('range-late', { ...base, start: 20, end: 21.5 });
    check(!late.error && late.meta.frames === 45 && late.meta.filmSeconds > 20, `the stretch from 20 s to 21.5 s: ${late.error ? late.error.message : `${late.meta.frames} frames`}`);
    const none = await render('range-empty', { ...base, start: 5, end: 5 });
    check(!!none.error, `an empty stretch is refused (${none.error ? none.error.message.slice(0, 70) : 'it was not'})`);
  },

  async determinism() {
    const a = await render('determinism-a', { ...base, ...second });
    const b = await render('determinism-b', { ...base, ...second });
    if (a.error || b.error) return check(false, `rendered: ${(a.error || b.error).message}`);
    basics(a, { frames: 30 });
    const p = psnr(a.file, b.file);
    check(p === Infinity || p > 55, `the same render twice is the same picture (PSNR ${fmtDb(p)})`);
    check(a.meta.bytes === b.meta.bytes, `and the same file (${a.meta.bytes} bytes, ${b.meta.bytes} bytes)`);
    const c = await render('determinism-more-samples', { ...base, ...second, samples: 4 });
    const q = psnr(a.file, c.file);
    check(q > 22 && q < 80, `more samples give a cleaner version of the same picture, not another one (PSNR ${fmtDb(q)} against 1 sample)`);
  },

  async hidden() {
    // the same render in the page that is on screen, and in the page that is not: a raised tier makes the world build while nothing draws
    await openPage();
    const live = await render('hidden-live', { ...base, ...second, quality: 'high' });
    if (live.error) return check(false, `rendered in the page on screen: ${live.error.message}`);
    check(live.same, 'the page on screen is as it was (and the tier is back to low)');
    await openPage({ hiding: true });
    await evaluate('window.__hidden = true');
    await sleep(500);
    check(await evaluate('document.visibilityState') === 'hidden', 'the page is hidden, with no frames and slow timers');
    const t0 = Date.now();
    const dark = await render('hidden-dark', { ...base, ...second, quality: 'high' });
    if (dark.error) return check(false, `rendered in the page that is not on screen: ${dark.error.message}`);
    note(`${((Date.now() - t0) / 1000).toFixed(1)} s, including the world raised to a higher tier`);
    basics(dark, { frames: 30 });
    const p = psnr(live.file, dark.file);
    check(p === Infinity || p > 45, `the picture is the page on screen's (PSNR ${fmtDb(p)})`);
    const again = await render('hidden-dark-2', { ...base, ...second });
    check(!again.error && again.same, `and a second render in the dark page works too${again.error ? ': ' + again.error.message : ''}`);
    await openPage();
  },

  async formats() {
    const table = [
      ['h265', { format: 'h265' }, 'hevc', 'aac'], ['vp9', { format: 'vp9' }, 'vp9', 'opus'], ['vp8', { format: 'vp8' }, 'vp8', 'opus'], ['av1', { format: 'av1' }, 'av1', 'opus'],
      ['mkv', { format: 'mkv' }, 'vp9', 'opus'], ['mkv-h264', { format: 'h264', container: 'mkv' }, 'h264', 'aac'], ['webm-h264-none', { format: 'vp9', audioCodec: 'none' }, 'vp9', null],
    ];
    for (const [name, o, codec, audio] of table) {
      const r = await render(`format-${name}`, { ...base, ...second, music: 'weightless', ...o });
      if (r.error) { if (refused(r.error)) skip(`${name}: this Chrome does not encode it (${r.error.message.slice(0, 90)})`); else check(false, `${name}: ${r.error.message}`); continue; }
      console.log(`  ${name}: ${r.meta.container}, ${r.meta.codec}, ${(r.meta.bytes / 1024).toFixed(0)} KB`);
      basics(r, { width: 256, height: 144, frames: 30, codec, audio });
    }
  },

  async audio() {
    const off = await render('audio-off', { ...base, ...second, music: 'off' });
    if (off.error) return check(false, `music off: ${off.error.message}`);
    basics(off, { frames: 30, audio: null });
    check(off.meta.music === null, 'the result says there was no music');
    const none = await render('audio-none', { ...base, ...second, music: 'weightless', audioCodec: 'none' });
    basics(none, { frames: 30, audio: null });
    const opus = await render('audio-opus-mp4', { ...base, ...second, music: 'weightless', audioCodec: 'opus' });
    check(!!opus.error && /AAC/.test(opus.error.message), `Opus in an MP4 is refused: ${opus.error ? opus.error.message : 'it was not'}`);
    const lo = await render('audio-64k', { ...base, ...second, music: 'weightless', audioBitrate: 64000 });
    const hi = await render('audio-256k', { ...base, ...second, music: 'weightless', audioBitrate: 256000 });
    if (!lo.error && !hi.error) { const bl = +streams(lo.file).a.bit_rate, bh = +streams(hi.file).a.bit_rate; check(bh > bl * 1.8, `the audio bitrate is used (${(bl / 1000).toFixed(0)} k against ${(bh / 1000).toFixed(0)} k)`); }
    const quiet = await render('audio-volume', { ...base, ...second, music: 'weightless', volume: 0.2 });
    const loud = await render('audio-volume-1', { ...base, ...second, music: 'weightless', volume: 1 });
    if (!quiet.error && !loud.error) { const d = volume(loud.file) - volume(quiet.file); check(d > 8, `the volume is used (${fmtDb(volume(quiet.file))} at 0.2, ${fmtDb(volume(loud.file))} at 1)`); }
  },

  async fps() {
    for (const f of [24, 60]) {
      const r = await render(`fps-${f}`, { ...base, ...second, fps: f });
      if (r.error) { check(false, `${f} fps: ${r.error.message}`); continue; }
      basics(r, { frames: f, fps: f });
    }
  },

  async size() {
    const odd = await render('size-odd', { ...base, ...second, width: 321, height: 181 });
    if (odd.error) check(false, `an odd size: ${odd.error.message}`); else basics(odd, { width: 320, height: 180, frames: 30 });
    const tall = await render('size-portrait', { ...base, ...second, width: 144, height: 256 });
    if (tall.error) check(false, `a portrait picture: ${tall.error.message}`); else basics(tall, { width: 144, height: 256, frames: 30 });
    const one = await render('size-one-side', { ...base, ...second, width: 320 });
    if (one.error) check(false, `one side: ${one.error.message}`); else { const s = streams(one.file); check(s.v.width === 320 && s.v.height % 2 === 0 && Math.abs(s.v.height - 320 * 9 / 16) <= 40, `with only a width, the height follows the view (${s.v.width} x ${s.v.height})`); }
    const tiny = await render('size-tiny', { ...base, ...second, longEdge: 20 });
    check(!tiny.error && streams(tiny.file).v.width >= 64, `a picture below the smallest is raised to it (${tiny.error ? tiny.error.message : streams(tiny.file).v.width + ' wide'})`);
    check(tiny.error ? true : (tiny.meta.warnings || []).some((w) => /longEdge/.test(w)), 'and the result says so');
  },

  async keyframes() {
    const r = await render('keyframes', { ...base, ...second, keyframeInterval: 0.25 });
    if (r.error) return check(false, `rendered: ${r.error.message}`);
    check(keyFrames(r.file) === 4, `a key frame every quarter second: ${keyFrames(r.file)} of them in a second (4 expected)`);
    const lo = await render('bitrate-low', { ...base, ...second, bitrate: 600000 }), hi = await render('bitrate-high', { ...base, ...second, bitrate: 8000000 });
    if (!lo.error && !hi.error) check(hi.meta.bytes > lo.meta.bytes * 2, `the bitrate is used (${(lo.meta.bytes / 1024).toFixed(0)} KB at 0.6 Mbit/s, ${(hi.meta.bytes / 1024).toFixed(0)} KB at 8 Mbit/s)`);
    const cbr = await render('bitrate-constant', { ...base, ...second, bitrate: 2000000, bitrateMode: 'constant' });
    check(!cbr.error, `a constant bitrate renders${cbr.error ? ': ' + cbr.error.message : ''}`);
    const soft = await render('hardware-software', { ...base, ...second, hardware: 'prefer-software' });
    if (soft.error) skip(`software encoder: ${soft.error.message.slice(0, 100)}`); else { check(true, 'the software encoder renders too'); basics(soft, { frames: 30 }); }
  },

  async variation() {
    const range = { start: 8, end: 9 };
    const a = await render('variation-0', { ...base, ...range, variation: 0 }), b = await render('variation-1', { ...base, ...range, variation: 1 }), c = await render('variation-0-again', { ...base, ...range, variation: 0 });
    if (a.error || b.error || c.error) return check(false, `rendered: ${(a.error || b.error || c.error).message}`);
    const same = psnr(a.file, c.file), other = psnr(a.file, b.file);
    check(same === Infinity || same > 55, `the same take is the same film (PSNR ${fmtDb(same)})`);
    check(other < 35, `another take is another film (PSNR ${fmtDb(other)})`);
  },

  async fit() {
    const r = await render('fit', { ...base, start: 0, end: 1, pace: 'fit', fitSeconds: 30, music: 'weightless' });
    if (r.error) return check(false, `rendered: ${r.error.message}`);
    check(Math.abs(r.meta.filmSeconds - 30) < 0.6, `the film, with its credits, is as long as asked: ${r.meta.filmSeconds.toFixed(1)} s for 30 s`);
    check(Math.abs(r.meta.pace - 30 / 36) < 1 && r.meta.pace >= 0.4 && r.meta.pace <= 2.5, `by a pace of ${r.meta.pace.toFixed(2)}`);
    const tight = await render('fit-too-short', { ...base, start: 0, end: 1, pace: 'fit', fitSeconds: 8 });
    check(!tight.error && (tight.meta.warnings || []).some((w) => /limited/.test(w)), `a length the shots cannot be squeezed into is said so: ${tight.error ? tight.error.message : (tight.meta.warnings || []).find((w) => /limited/.test(w)) || 'no word of it'}`);
    const noLen = await render('fit-no-length', { ...base, start: 0, end: 1, pace: 'fit' });
    check(!!noLen.error && /fitSeconds|length/.test(noLen.error.message), `and "fit" with nothing to fit to is refused (${noLen.error ? noLen.error.message.slice(0, 80) : 'it was not'})`);
  },

  async camera() {
    const plain = await render('camera-plain', { ...base, start: 0, end: 1 });
    // turn the view somewhere the film does not start, then ask for it as the start
    await evaluate('(() => { const c = WS.app.engine.camera; c.goal.yaw += 1.1; c.state.yaw += 1.1; c.goal.pitch = 0.4; c.state.pitch = 0.4; return true; })()');
    const here = await render('camera-from', { ...base, start: 0, end: 3, from: 'camera', lead: 2 });
    if (plain.error || here.error) return check(false, `rendered: ${(plain.error || here.error).message}`);
    check(here.meta.filmSeconds > plain.meta.filmSeconds - 1 && here.meta.frames === 90, `a film that starts from the view: ${here.meta.filmSeconds.toFixed(1)} s against ${plain.meta.filmSeconds.toFixed(1)} s, ${here.meta.frames} frames`);
    check(here.same, 'and the view is where it was left afterwards');
    const a = path.join(out, 'camera-first.png'), b = path.join(out, 'camera-plain-first.png');
    sh('ffmpeg', ['-v', 'error', '-y', '-ss', '1.5', '-i', here.file, '-frames:v', '1', a]); sh('ffmpeg', ['-v', 'error', '-y', '-ss', '0.5', '-i', plain.file, '-frames:v', '1', b]);
    check(existsSync(a) && existsSync(b), 'frames can be taken from both');
  },

  async credits() {
    // the card's type is drawn at its own time: a second of film at the card, with two names, differs in the middle and nowhere else
    const info = await evaluate(`(() => { const c = WS.app.cinema, plan = c.creditsPlan({ enabled: true, creator: 'Ada', info: [] }); return JSON.stringify({ d: c.describe('flyby', 0.4).seconds, start: WS.cinema.TIMING.CREDITS.start, shown: plan ? plan.shown : 0, total: plan ? plan.seconds : 0 }); })()`);
    const k = JSON.parse(info), at = k.d + k.start + k.shown;
    const mk = (name) => ({ ...base, start: at, end: at + 0.5, credits: { enabled: true, creator: name, info: ['A line of its own'] } });
    const a = await render('credits-a', mk('AAAA AAAA')), b = await render('credits-b', mk('MMMM MMMM'));
    if (a.error || b.error) return check(false, `rendered: ${(a.error || b.error).message}`);
    note(`the card is shown from ${at.toFixed(2)} s (the pattern ends at ${k.d.toFixed(1)} s)`);
    const middle = psnr(a.file, b.file, 'crop=iw*0.5:ih*0.7:iw*0.25:ih*0.15'), sides = psnr(a.file, b.file, 'crop=iw*0.1:ih:0:0');
    check(middle < 50, `the creator's name is in the file, in the middle (PSNR ${fmtDb(middle)})`);
    check(sides === Infinity || sides > 55, `and the picture to the sides is the same (PSNR ${fmtDb(sides)})`);
    const early = await render('credits-before', { ...base, start: k.d - 2, end: k.d - 1.5, credits: { enabled: true, creator: 'AAAA AAAA', info: [] } });
    const early2 = await render('credits-before-2', { ...base, start: k.d - 2, end: k.d - 1.5, credits: { enabled: true, creator: 'MMMM MMMM', info: [] } });
    const e = psnr(early.file, early2.file);
    check(e === Infinity || e > 55, `nothing of it is in the pattern's own seconds (PSNR ${fmtDb(e)})`);
    const off = await render('credits-off', { ...base, start: 0, end: 1, credits: false });
    check(!off.error && off.meta.filmSeconds < a.meta.filmSeconds - 3, `without credits the film is shorter: ${off.error ? off.error.message : off.meta.filmSeconds.toFixed(1) + ' s against ' + a.meta.filmSeconds.toFixed(1) + ' s'}`);
  },

  async overlays() {
    const range = { start: 4, end: 5 };
    const full = await render('hud-full', { ...base, ...range, hud: 'full' }), off = await render('hud-off', { ...base, ...range, hud: 'off' });
    if (full.error || off.error) return check(false, `rendered: ${(full.error || off.error).message}`);
    const p = psnr(full.file, off.file);
    check(p < 40, `the HUD is in the picture (PSNR ${fmtDb(p)} against the same frames without it)`);
    // later in the film the title card is gone: "title" is then the plain picture, and "full" still has its readouts
    const late = { start: 12, end: 13 };
    const lf = await render('hud-full-late', { ...base, ...late, hud: 'full' }), lt = await render('hud-title-late', { ...base, ...late, hud: 'title' }), lo = await render('hud-off-late', { ...base, ...late, hud: 'off' });
    if (!lf.error && !lt.error && !lo.error) { const t = psnr(lt.file, lo.file), f = psnr(lf.file, lo.file); check(t > f + 6, `the title mode is the title only, and the full HUD goes on (PSNR ${fmtDb(t)} against ${fmtDb(f)} later in the film)`); }
    const styles = ['survey', 'cockpit', 'mission', 'terminal', 'holo', 'documentary', 'arcade'];
    const seen = [];
    for (const st of styles) { const r = await render(`hud-${st}`, { ...base, ...range, hudStyle: st }); if (r.error) { check(false, `${st}: ${r.error.message}`); continue; } seen.push(r); }
    let distinct = 0;
    for (let i = 1; i < seen.length; i++) if (psnr(seen[0].file, seen[i].file) < 50) distinct++;
    check(distinct === seen.length - 1, `every HUD style looks like itself (${distinct} of ${seen.length - 1} differ from the first)`);
    const noMotion = await render('shutter-0', { ...base, ...range, hud: 'off', shutter: 0, samples: 3 }), blur = await render('shutter-1', { ...base, ...range, hud: 'off', shutter: 1, samples: 3 });
    if (!noMotion.error && !blur.error) { const m = psnr(noMotion.file, blur.file); check(m < 80, `the shutter changes the picture while the camera moves (PSNR ${fmtDb(m)} between none and a full frame)`); }
  },

  async tier() {
    const r = await render('tier-high', { ...base, ...second, quality: 'high' });
    if (r.error) return check(false, `rendered: ${r.error.message}`);
    check(r.same, 'the quality tier is back where it was after a render at a higher one');
    const state = JSON.parse(await evaluate('window.__rc.state()'));
    check(state.tier === cfg.q, `the page's tier is ${state.tier}`);
    const lower = await render('tier-lower-ignored', { ...base, ...second, quality: 'low' });
    check(!lower.error && lower.same, 'a tier at or below the current one changes nothing');
    for (let i = 0; i < 150 && !(await evaluate('window.__rc.ready()')); i++) await sleep(100); // the viewer's tier is rebuilt in the background
    check(await evaluate('window.__rc.ready()'), 'and the world on screen is whole again');
  },

  async cancel() {
    const r = await render('cancel', { ...base, start: 2, end: 6 }, 10);
    check(!!r.error && r.error.name === 'AbortError', `a cancelled render rejects with AbortError (${r.error ? r.error.name + ': ' + r.error.message : 'it did not reject'})`);
    check(r.same, 'and everything is put back (engine, camera, star, tier, resolution, no run)');
    const next = await render('cancel-then', { ...base, ...second });
    check(!next.error, `and the next render works${next.error ? ': ' + next.error.message : ''}`);
    if (!next.error) basics(next, { frames: 30 });
    // cancelled before it starts, and while it waits for the world
    const early = await evaluate(`(async () => { const c = new AbortController(); c.abort(); try { await WS.app.cinema.render('flyby', { signal: c.signal }); return 'finished'; } catch (e) { return e.name; } })()`);
    check(early === 'AbortError', `already cancelled when asked: ${early}`);
    check(JSON.parse(await evaluate('window.__rc.state()')).manual === false, 'and the engine was left alone');
  },

  async errors() {
    const bad = await render('bad-pattern', { ...base, pattern: 'nonsense' });
    check(!!bad.error && /pattern/.test(bad.error.message), `an unknown pattern is refused: ${bad.error ? bad.error.message.slice(0, 90) : 'it was not'}`);
    const fmt = await render('bad-format', { ...base, format: 'divx' });
    check(!!fmt.error && /format/.test(fmt.error.message), `an unknown format is refused: ${fmt.error ? fmt.error.message.slice(0, 90) : 'it was not'}`);
    const cont = await render('bad-container', { ...base, format: 'h264', container: 'webm' });
    check(!!cont.error, `a container that cannot carry the codec is refused: ${cont.error ? cont.error.message.slice(0, 90) : 'it was not'}`);
    check(bad.same && fmt.same && cont.same, 'a refused render leaves the page as it was');
    const clamped = await render('clamped', { ...base, ...second, samples: 100000, fps: 5, shutter: 7, bogus: 1 });
    check(!clamped.error && clamped.meta.samples <= 512 && clamped.meta.fps >= 10 && (clamped.meta.warnings || []).length >= 3, `out-of-range values are brought into range, with a word about each (${clamped.error ? clamped.error.message : (clamped.meta.warnings || []).length + ' notes'})`);
    // two at once
    const both = await evaluate(`(async () => { const a = WS.app.cinema.render('flyby', { start: 2, end: 2.5, longEdge: 128, samples: 1, music: 'off' }); let second = 'rendered'; try { await WS.app.cinema.render('flyby', { start: 2, end: 2.5, longEdge: 128, samples: 1, music: 'off' }); } catch (e) { second = e.message; } await a; return second; })()`);
    check(/already/.test(both), `a second render at the same time is refused (${both})`);
    check(JSON.parse(await evaluate('window.__rc.state()')).manual === false, 'and the first one finished cleanly');
    check((await evaluate('window.__rc.errors()')).length === 0, 'no error was reported by the page');
  },
};

async function main() {
  const port = path.join(profile, 'DevToolsActivePort');
  let url;
  for (let i = 0; i < 200 && !url; i++) { if (existsSync(port)) { const [p, h] = readFileSync(port, 'utf8').trim().split('\n'); if (h) url = `ws://127.0.0.1:${p}${h}`; } else await sleep(100); }
  if (!url) throw new Error('Chrome did not start: ' + chromeErr);
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  cdp = new CDP(ws);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true }));
  S = (m, p) => cdp.send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable');
  await S('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await openPage();
  for (const name of want) {
    heading(name);
    const t0 = Date.now();
    try { await run[name](); } catch (e) { check(false, `the check itself stopped: ${e.message || e}`); await openPage().catch(() => {}); }
    note(`${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  await cdp.send('Browser.close').catch(() => {});
  console.log(`\n${checks} checks: ${checks - failed} passed${failed ? `, ${failed} FAILED` : ''}${skipped ? `, ${skipped} skipped` : ''}`);
  if (failed) { console.log(failures.map((f) => `  FAIL ${f}`).join('\n')); process.exitCode = 1; }
  if (cfg.keep) console.log(`files kept in ${out}`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 200));
