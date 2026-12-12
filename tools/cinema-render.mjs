#!/usr/bin/env node
// Render a cinematic film offline, from a shell: headless Chrome opens the page, the page renders the film frame by frame at full
// quality (WS.app.cinema.render), and the file is written where you say. Needs Google Chrome (or CHROME_BIN) and Node >= 22; ffprobe
// and ffmpeg are used for --verify if they are there. It does not need a window in front, or a person.
//
//   node tools/cinema-render.mjs --pattern grand --long-edge 3840 --fps 30 --samples 16 --format h265 --music weightless --out film.mp4
//   node tools/cinema-render.mjs --type gas-giant --seed 3 --pattern flyby --pace 1.2 --hud full --hud-style cockpit --credits 'Ada|Music: Weightless' --out flyby.mp4
//   node tools/cinema-render.mjs --params my-film.json          # every parameter in a JSON file (command line options win)
//   node tools/cinema-render.mjs --help                          # every parameter, with what it does
//
// The world:   --type terran  --seed 7  --q high (the quality the world is built at: low|medium|high|ultra|max)  --window 1920x1080 (the
//              view the film's aspect follows when only one side is given)  --overrides '{"..."}' (spec overrides, as in the URL's o=)
// The film:    every parameter of WS.cinema.RENDER_PARAMS, as --name value (kebab-case or camelCase): --pattern --pace --variation --from
//              --start --end --fps --width --height --long-edge --samples --shutter --quality --hud --hud-style --credits --music --volume
//              --audio-bitrate --audio-codec --format --container --codec --bitrate --bitrate-mode --keyframe-interval --hardware --filename
//              --credits takes 'Creator|a line|another line', or none; --no-credits and --no-music are shorthands.
// The run:     --out FILE  --verify (look at the file with ffprobe and ffmpeg)  --json (print the summary as JSON)  --timeout MS  --quiet
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadGenerator } from './spec-loader.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

// ----------------------------------------------------------------------------------------------------------- the parameter table
function parameterTable() {
  const WS = loadGenerator(ROOT);
  const sandbox = vm.createContext({ console, Blob, performance, addEventListener() {}, document: { createElement: () => ({ getContext: () => null }) }, MessageChannel });
  sandbox.window = sandbox; sandbox.WS = WS;
  for (const f of ['src/cinema/shots.js', 'src/cinema/director.js', 'src/cinema/mux.js', 'src/cinema/render.js']) vm.runInContext(readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
  return WS.cinema.RENDER_PARAMS;
}
if (args.includes('--help') || args.includes('-h')) {
  const table = parameterTable();
  const header = [];
  for (const l of readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1)) { if (!l.startsWith('//')) break; header.push(l.replace(/^\/\/ ?/, '')); }
  console.log(header.join('\n'));
  console.log('\nParameters of a render (also WS.cinema.RENDER_PARAMS):');
  let group = '';
  for (const p of table) {
    if (p.group !== group) { group = p.group; console.log(`\n  ${group.toUpperCase()}`); }
    const flag = `--${p.name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}`;
    console.log(`    ${flag} <${p.type}>${p.default !== null && p.default !== undefined ? `  (default ${p.default})` : ''}\n        ${p.doc}`);
  }
  process.exit(0);
}

const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 && i + 1 < args.length && !args[i + 1].startsWith('--') ? args[i + 1] : dflt; };
const flag = (name) => args.includes('--' + name);
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const coerce = (v) => { if (v === 'true') return true; if (v === 'false') return false; if (v === 'null') return null; if (v !== '' && Number.isFinite(+v)) return +v; if (/^[{[]/.test(v)) { try { return JSON.parse(v); } catch { return v; } } return v; };
const SELF = new Set(['out', 'verify', 'json', 'timeout', 'quiet', 'type', 'seed', 'q', 'window', 'overrides', 'params', 'help', 'no-credits', 'no-music', 'chrome-flags']);

// the film's parameters: the file first, then the command line over it
let film = {};
if (opt('params')) film = JSON.parse(readFileSync(path.resolve(opt('params')), 'utf8'));
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (!a.startsWith('--')) continue;
  const name = a.slice(2);
  if (SELF.has(name)) continue;
  const next = args[i + 1];
  const value = next === undefined || next.startsWith('--') ? true : coerce(next);
  if (value !== true) i++;
  film[camel(name)] = value;
}
if (typeof film.credits === 'string') {
  if (film.credits === 'none') film.credits = false;
  else { const [creator, ...info] = film.credits.split('|'); film.credits = { enabled: true, creator, info }; }
}
if (flag('no-credits')) film.credits = false;
if (flag('no-music')) film.music = 'off';
if (film.pattern === undefined) film.pattern = 'grand';
const cfg = { type: opt('type', 'terran'), seed: +opt('seed', 7), q: opt('q', 'high'), window: (opt('window', '1920x1080')).split('x').map(Number), timeout: +opt('timeout', 4 * 3600 * 1000), quiet: flag('quiet') };

// ---------------------------------------------------------------------------------------------------------------------- Chrome
const CHROME = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Chromium\\Application\\chrome.exe`]),
].find((p) => existsSync(p));
if (!CHROME) { console.error('Chrome not found. Set CHROME_BIN.'); process.exit(2); }
const profile = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-render-'));
const chrome = spawn(CHROME, [
  '--headless=new', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
  '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--disable-background-networking', '--disable-component-update',
  '--disable-sync', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files', ...(opt('chrome-flags', '') || '').split(/\s+/).filter(Boolean), 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr = (chromeErr + d).slice(-4000); });
const cleanup = () => { try { chrome.kill('SIGKILL'); } catch { /* gone */ } try { rmSync(profile, { recursive: true, force: true }); } catch { /* gone */ } };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id) { const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); } }; }
  send(method, params = {}, sessionId) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params, sessionId })); return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}
const log = (...a) => { if (!cfg.quiet) console.error(...a); };

async function main() {
  const port = path.join(profile, 'DevToolsActivePort');
  let url;
  for (let i = 0; i < 200 && !url; i++) { if (existsSync(port)) { const [p, h] = readFileSync(port, 'utf8').trim().split('\n'); if (h) url = `ws://127.0.0.1:${p}${h}`; } else await sleep(100); }
  if (!url) throw new Error('Chrome did not start: ' + chromeErr);
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const cdp = new CDP(ws);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => cdp.send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable');
  const evaluate = async (expression, timeout = cfg.timeout) => {
    const r = await Promise.race([S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), sleep(timeout).then(() => { throw new Error('timed out'); })]);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await S('Emulation.setDeviceMetricsOverride', { width: cfg.window[0], height: cfg.window[1], deviceScaleFactor: 1, mobile: false });
  const o = opt('overrides') ? `&o=${encodeURIComponent(opt('overrides'))}` : '';
  await S('Page.navigate', { url: pathToFileURL(path.join(ROOT, 'index.html')).href + `?ui=0&type=${cfg.type}&seed=${cfg.seed}&q=${cfg.q}${o}` });
  for (let i = 0; i < 3000; i++) { if (await evaluate('!!(window.__ws && (window.__ws.fatal || (window.__ws.app && window.__ws.app.engine.instance)))', 10000).catch(() => false)) break; await sleep(100); }
  if (await evaluate('window.__ws.fatal')) throw new Error('the page failed: ' + await evaluate('String(window.__ws.fatal)'));

  // start the render in the page; the page keeps the progress and the file where this script can ask for them
  const start = `(() => {
    const raw = ${JSON.stringify(film)};
    window.__render = { progress: null, done: false, error: null, result: null };
    WS.app.cinema.render(raw.pattern, { ...raw, onProgress: (p) => { window.__render.progress = p; } })
      .then((r) => { window.__render.result = r; window.__render.done = true; })
      .catch((e) => { window.__render.error = String(e && (e.stack || e.message) || e); window.__render.done = true; });
    return true;
  })()`;
  await evaluate(start, 60000);
  let shown = 0;
  for (;;) {
    await sleep(1000);
    const st = await evaluate('JSON.stringify({ done: window.__render.done, error: window.__render.error, p: window.__render.progress })', 60000);
    const s = JSON.parse(st);
    if (s.p && Date.now() - shown > 4000) { shown = Date.now(); log(`${s.p.stage === 'render' ? `frame ${s.p.frame + 1} / ${s.p.frames}  ${Math.round(s.p.fraction * 100)} %  ${Math.round(s.p.eta)} s left` : s.p.message || s.p.stage}`); }
    if (s.done) { if (s.error) throw new Error(s.error); break; }
  }
  const meta = JSON.parse(await evaluate(`(() => { const { blob, params, ...m } = window.__render.result; return JSON.stringify({ ...m, size: blob.size }); })()`, 60000));
  // the file, in pieces: a big film does not travel in one message
  const out = path.resolve(opt('out', meta.filename));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, '');
  const piece = 6 * 1048576;
  for (let at = 0; at < meta.size; at += piece) {
    const b64 = await evaluate(`(async () => { const b = new Uint8Array(await window.__render.result.blob.slice(${at}, ${at + piece}).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); })()`, 120000);
    appendFileSync(out, Buffer.from(b64, 'base64'));
  }
  await cdp.send('Browser.close').catch(() => {});
  return { meta, out };
}

function verify(meta, file) {
  const have = (c) => !spawnSync(c, ['-version'], { stdio: 'ignore' }).error;
  if (!have('ffprobe') || !have('ffmpeg')) { console.error('(ffprobe / ffmpeg not found: the file was not examined)'); return true; }
  let ok = true;
  const check = (good, text) => { if (!good) ok = false; console.error(`${good ? 'ok  ' : 'FAIL'} ${text}`); };
  const probe = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,width,height,avg_frame_rate,nb_read_frames,duration,channels,sample_rate', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' }).stdout || '{}');
  const v = (probe.streams || []).find((s) => s.codec_type === 'video'), a = (probe.streams || []).find((s) => s.codec_type === 'audio');
  check(!!v && v.width === meta.width && v.height === meta.height, `a ${v && v.codec_name} video of ${v && v.width} x ${v && v.height}`);
  check(!!v && +v.nb_read_frames === meta.frames, `exactly ${meta.frames} frames (the file has ${v && v.nb_read_frames})`);
  if (v) { const [x, y] = v.avg_frame_rate.split('/').map(Number); check(Math.abs(x / y - meta.fps) < 0.01, `a steady ${meta.fps} fps (${(x / y).toFixed(3)})`); }
  if (meta.music) check(!!a, `an audio stream: ${a && a.codec_name}`); else check(!a, 'no audio stream, as asked');
  if (a && v) { const gap = Math.abs(parseFloat(a.duration) - meta.frames / meta.fps); check(gap < 0.06, `the sound ends with the picture (${gap.toFixed(3)} s apart)`); }
  const dec = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' }).stderr.trim();
  check(!dec, `decodes from end to end${dec ? ': ' + dec.slice(0, 160) : ''}`);
  return ok;
}

main().then(({ meta, out }) => {
  const mb = (meta.size / 1048576).toFixed(1);
  if (flag('json')) console.log(JSON.stringify({ file: out, ...meta }, null, 2));
  else console.log(`${out}  ${meta.width} x ${meta.height}  ${meta.fps} fps  ${meta.frames} frames  ${meta.duration.toFixed(1)} s  ${mb} MB  ${meta.codec}${meta.music ? '  music: ' + meta.music : ''}  rendered in ${Math.round(meta.seconds)} s`);
  for (const w of meta.warnings || []) console.error(`note: ${w}`);
  let ok = true;
  if (flag('verify')) ok = verify(meta, out);
  process.exitCode = ok ? 0 : 1;
}).catch((e) => { console.error(e.message || e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 200));
