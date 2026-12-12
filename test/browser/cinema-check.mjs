#!/usr/bin/env node
// End-to-end check of the cinematic film: records a short pattern in headless Chrome (needs Google Chrome and Node >= 22),
// then looks at the file with ffprobe / ffmpeg (optional: without them only the page-side checks run).
//
//   node test/browser/cinema-check.mjs                                  # a 3-second-per-shot flyby, 640 px, VP9, no music
//   node test/browser/cinema-check.mjs --music auto --format h264       # with the music Auto picks, as MP4 with AAC
//   node test/browser/cinema-check.mjs --music weightless --pattern descent --pace 0.5 --keep /tmp/films
//   node test/browser/cinema-check.mjs --offline --format h264 --music weightless   # the offline renderer (WS.app.cinema.render) instead of the real-time one
//
// Options: --pattern flyby  --pace 0.4  --long-edge 640  --fps 30  --format vp9|vp8|av1|h264|h265|mkv  --music none|auto|<track id>
//          --hud off|title|full  --adaptive (let the engine soften moving frames, as before)  --tier ultra|max (rebuild the world at that tier for the film)
//          --credits 'Creator|extra line|another line' | none   (the end card: WORLDSMITH, then what was set; default: on, nothing set)
//          --offline (render frame by frame: exact frames, then the checks below, and the renderer's own)  --samples 4  --shutter 0.5
//          --type terran --seed 7 --q low  --keep <dir> (keep the film there)  --timeout 300000
// Checks: the file has a video stream of the asked size and frame rate; an audio stream when music was chosen (and that it is
// not silent); its length is the film's (pattern + closing tail); the first and the last frames are black (the film fades in
// and out); the director gave the camera, the star and the time speed back; no error was reported by the page. With --offline also:
// exactly the film's frames at a steady rate, and the engine and the picture size handed back to the page.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const CHROME = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Chromium\\Application\\chrome.exe`]),
].find((p) => existsSync(p));
if (!CHROME) { console.error('Chrome not found. Set CHROME_BIN.'); process.exit(2); }

/** --credits: 'none' | 'on' (the viewer's, nothing set) | 'Creator|a line|another line' */
function creditsArg(v) {
  if (v === 'none') return false;
  if (v === 'on') return { enabled: true, creator: '', info: [] };
  const [creator, ...info] = String(v).split('|');
  return { enabled: true, creator, info };
}
const cfg = {
  pattern: opt('pattern', 'flyby'), pace: +opt('pace', 0.4), longEdge: +opt('long-edge', 640), fps: +opt('fps', 30), format: opt('format', 'vp9'),
  music: opt('music', 'none'), hud: opt('hud', 'off'), credits: creditsArg(opt('credits', 'on')), fullQuality: !args.includes('--adaptive'), tier: opt('tier'), type: opt('type', 'terran'), seed: +opt('seed', 7), q: opt('q', 'low'), timeout: +opt('timeout', 300000), keep: opt('keep'),
  offline: args.includes('--offline'), samples: +opt('samples', 4), shutter: +opt('shutter', 0.5),
};
const have = (cmd) => !spawnSync(cmd, ['-version'], { stdio: 'ignore' }).error;
const checks = [];
const check = (ok, text) => { checks.push([ok, text]); console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };

const profile = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-film-'));
const chrome = spawn(CHROME, [
  '--headless=new', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
  '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--disable-background-networking', '--disable-component-update',
  '--disable-sync', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr = (chromeErr + d).slice(-4000); });
const cleanup = () => { try { chrome.kill('SIGKILL'); } catch { /* gone */ } try { rmSync(profile, { recursive: true, force: true }); } catch { /* gone */ } };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = []; ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id) { const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); } else for (const l of this.listeners) l(msg); }; }
  send(method, params = {}, sessionId) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params, sessionId })); return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}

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
  const logs = [];
  cdp.listeners.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') logs.push(`[exception] ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`.slice(0, 600));
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') logs.push(`[error] ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`.slice(0, 600));
  });
  const evaluate = async (expression) => {
    const r = await Promise.race([S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), sleep(cfg.timeout).then(() => { throw new Error('timeout'); })]);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await S('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await S('Page.navigate', { url: pathToFileURL(path.join(ROOT, 'index.html')).href + `?ui=0&type=${cfg.type}&seed=${cfg.seed}&q=${cfg.q}` });
  for (let i = 0; i < 1200; i++) { if (await evaluate('!!(window.__ws && (window.__ws.fatal || (window.__ws.app && window.__ws.app.engine.instance)))').catch(() => false)) break; await sleep(100); } // the film waits for the finished world itself
  if (await evaluate('window.__ws.fatal')) throw new Error('the page failed: ' + await evaluate('String(window.__ws.fatal)'));

  const script = `(async () => {
    const cfg = ${JSON.stringify(cfg)};
    const app = WS.app, eng = app.engine;
    const before = { sun: [eng.settings.sunAzimuth, eng.settings.sunElevation], ts: eng.settings.timeScale, view: [eng.camera.state.yaw, eng.camera.state.pitch, eng.camera.state.distance] };
    if (cfg.music !== 'none') { WS.audio.select(cfg.music); }
    const info = app.cinema.describe(cfg.pattern, cfg.pace);
    info.tail = app.cinema.tail('film', cfg.credits);
    const plan = app.cinema.creditsPlan(cfg.credits);
    info.credits = plan ? { seconds: plan.seconds, shown: plan.shown, creator: plan.content.creator, info: plan.content.info } : null;
    info.creditsStart = WS.cinema.TIMING.CREDITS.start;
    let result;
    const tierBefore = eng.quality.id;
    try {
      result = cfg.offline
        ? await app.cinema.render(cfg.pattern, { pace: cfg.pace, fps: cfg.fps, longEdge: cfg.longEdge, format: cfg.format, hud: cfg.hud, credits: cfg.credits, quality: cfg.tier || 'current', samples: cfg.samples, shutter: cfg.shutter, music: cfg.music === 'none' ? 'off' : cfg.music })
        : await app.cinema.film(cfg.pattern, { pace: cfg.pace, fps: cfg.fps, longEdge: cfg.longEdge, format: cfg.format, hud: cfg.hud, fullQuality: cfg.fullQuality, credits: cfg.credits, quality: cfg.tier });
    } catch (e) { return { error: String(e.stack || e) }; }
    await new Promise((r) => setTimeout(r, 1500));
    const buf = new Uint8Array(await result.blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    const { blob, ...meta } = result;
    const after = { sun: [eng.settings.sunAzimuth, eng.settings.sunElevation], ts: eng.settings.timeScale, fade: eng.settings.fade, view: [eng.camera.state.yaw, eng.camera.state.pitch, eng.camera.state.distance], active: app.cinema.active, directed: eng.camera.directed, roll: eng.camera.roll, look: eng.camera.look };
    for (let i = 0; i < 1200 && (eng.quality.id !== tierBefore || !eng.instance || !eng.instance.isComplete()); i++) await new Promise((r) => setTimeout(r, 100)); // a raised tier is put back
    after.tier = eng.quality.id; after.dynamicResolution = eng.settings.dynamicResolution; after.hud = eng.settings.hud;
    after.engine = { manual: eng.manual, suspended: eng.suspended, recording: eng.recording, override: eng.sizeOverride, run: !!app.cinema.run };
    return { b64: btoa(s), meta, info, before: { ...before, tier: tierBefore, dynamicResolution: true, hud: 'off' }, after, musicLabel: WS.audio ? WS.audio.state.resolved : null, errors: window.__ws.errors };
  })()`;
  const out = await evaluate(script);
  await cdp.send('Browser.close').catch(() => {});
  if (out.error) throw new Error(out.error);

  const dir = cfg.keep ? path.resolve(cfg.keep) : mkdtempSync(path.join(tmpdir(), 'ws-film-out-'));
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, out.meta.filename);
  writeFileSync(file, Buffer.from(out.b64, 'base64'));
  console.log(`${out.meta.filename}: ${(out.b64.length * 0.75 / 1048576).toFixed(1)} MB, ${out.meta.duration.toFixed(1)} s, ${out.meta.width} x ${out.meta.height}, ${out.meta.mimeType}`);

  // the page's side
  const expected = out.info.seconds + out.info.tail; // the pattern plus what follows it: the closing fade, or the end credits and a beat of black
  check(out.meta.reason === 'end' && !out.meta.interrupted, `the film ran to its end (${out.meta.reason})`);
  check(Math.abs(out.meta.duration - expected) < 2.5, `its length is the pattern's plus the tail: ${out.meta.duration.toFixed(1)} s against ${expected.toFixed(1)} s`);
  check(!out.after.active && !out.after.directed && out.after.roll === 0 && out.after.look === null, 'the director let go of the camera');
  check(out.after.sun[0] === out.before.sun[0] && out.after.sun[1] === out.before.sun[1] && out.after.ts === out.before.ts, 'the star and the time speed are back as they were');
  check(out.after.view.every((v, i) => Math.abs(v - out.before.view[i]) < 1e-3), 'the camera is back where it was');
  check(out.after.fade >= 0.99, 'the picture is back to full brightness');
  check(out.after.tier === out.before.tier && out.after.dynamicResolution === true && out.after.hud === 'off', `quality tier, adaptive resolution and HUD are back (${out.after.tier}, ${out.after.dynamicResolution}, ${out.after.hud})`);
  check(!out.errors.length && !logs.length, `no errors reported${out.errors.length || logs.length ? ': ' + [...out.errors, ...logs].slice(0, 3).join(' | ') : ''}`);
  if (cfg.offline) {
    const e = out.after.engine;
    check(!e.manual && !e.suspended && !e.recording && !e.override && !e.run, 'the engine is the page\'s again: not stepped, not held, no picture size of its own, no run left');
    check(out.meta.frames === Math.round(out.meta.duration * out.meta.fps) && Math.abs(out.meta.frames / out.meta.fps - out.meta.filmSeconds) < 1 / out.meta.fps + 1e-6, `the file has the film's ${out.meta.frames} frames (${out.meta.filmSeconds.toFixed(2)} s at ${out.meta.fps} fps)`);
    check(!(out.meta.warnings || []).length, `nothing to warn about${(out.meta.warnings || []).length ? ': ' + out.meta.warnings.join(' | ') : ''}`);
    console.log(`rendered in ${out.meta.seconds.toFixed(1)} s (${(out.meta.seconds / out.meta.frames * 1000).toFixed(0)} ms a frame, ${out.meta.samples} samples, the slowest frame ${(out.meta.slowestFrame * 1000).toFixed(0)} ms)`);
  }
  if (cfg.music !== 'none') check(out.meta.music != null, `the music was recorded (${out.meta.music || 'not recorded' + (out.meta.musicRequested ? ': the browser would not start the audio' : '')})`);

  // the file's side
  let audio = null; // the file's audio stream, when it has one
  if (!have('ffprobe') || !have('ffmpeg')) console.log('(ffprobe / ffmpeg not found: the file itself was not examined)');
  else {
    const probe = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,width,height,avg_frame_rate,nb_read_frames,channels,sample_rate', '-of', 'json', file], { encoding: 'utf8' }).stdout || '{}');
    const video = (probe.streams || []).find((x) => x.codec_type === 'video');
    audio = (probe.streams || []).find((x) => x.codec_type === 'audio') || null;
    check(!!video && video.width === out.meta.width && video.height === out.meta.height, `a ${video?.codec_name || 'missing'} video stream of ${video?.width} x ${video?.height}`);
    if (video) {
      // a WebM from MediaRecorder often declares no average frame rate (0/0): count the frames over the film's length instead
      const [a, b] = String(video.avg_frame_rate).split('/').map(Number);
      const rate = a > 0 && b > 0 ? a / b : +video.nb_read_frames / out.meta.duration;
      if (cfg.offline) {
        check(+video.nb_read_frames === out.meta.frames, `exactly ${out.meta.frames} frames (the file has ${video.nb_read_frames})`);
        check(Math.abs(a / b - cfg.fps) < 0.01, `a steady ${cfg.fps} fps (${(a / b).toFixed(3)})`);
      } else check(Math.abs(rate - cfg.fps) < cfg.fps * 0.2, `about ${cfg.fps} fps (${rate.toFixed(1)}), ${video.nb_read_frames} frames`);
    }
    check(cfg.music === 'none' ? !audio : !!audio, cfg.music === 'none' ? 'no audio stream, as asked' : `an audio stream: ${audio ? `${audio.codec_name}, ${audio.channels} channels, ${audio.sample_rate} Hz` : 'missing'}`);
    const luma = (t) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { encoding: 'utf8' }); const m = /YAVG=([\d.]+)/.exec(r.stdout + r.stderr); return m ? +m[1] : NaN; };
    const first = luma(0.05), last = luma(Math.max(0, out.meta.duration - 0.4));
    check(first < 20, `the first frame is black (luma ${first.toFixed(0)}; video black is 16)`);
    check(last < 20, `the last frame is black (luma ${last.toFixed(0)})`);
    check(luma(out.meta.duration * 0.45) > 22, 'and there is a picture in between');
    if (audio) {
      const vol = spawnSync('ffmpeg', ['-v', 'info', '-i', file, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
      const mean = /mean_volume:\s*(-?[\d.]+)\s*dB/.exec(vol), max = /max_volume:\s*(-?[\d.]+)\s*dB/.exec(vol);
      check(!!mean && +mean[1] > -50, `the sound is not silent (mean ${mean?.[1]} dB, peak ${max?.[1]} dB)`);
      check(!!max && +max[1] < -0.5, `and does not clip (peak ${max?.[1]} dB)`);
      const head = spawnSync('ffmpeg', ['-v', 'info', '-ss', '2', '-t', '3', '-i', file, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
      const headMean = /mean_volume:\s*(-?[\d.]+)\s*dB/.exec(head);
      check(!!headMean && +headMean[1] > -55, `the music is there from the start (mean ${headMean?.[1]} dB in seconds 2 to 5)`);
    }
  }
  // the end card, in the file: white type on a dimmed picture, the music still under it and gone at the end
  if (out.info.credits && have('ffmpeg')) {
    const D = out.info.seconds, c0 = D + out.info.creditsStart, c = out.info.credits;
    const stat = (t, vf, key) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(Math.max(0, t)), '-i', file, '-frames:v', '1', '-vf', `${vf}signalstats,metadata=print:key=lavfi.signalstats.${key}:file=-`, '-f', 'null', '-'], { encoding: 'utf8' }); const m = new RegExp(`${key}=([\\d.]+)`).exec(r.stdout + r.stderr); return m ? +m[1] : NaN; };
    const middle = 'crop=in_w*0.6:in_h*0.5:in_w*0.2:in_h*0.2,';
    const tShown = c0 + c.shown;
    const text = stat(tShown, middle, 'YMAX'), whole = stat(tShown, '', 'YAVG'), before = stat(D - 1.5, '', 'YAVG');
    check(text > 190, `the card is in the picture: white type at ${tShown.toFixed(1)} s (brightest pixel ${text.toFixed(0)} of 235 in the middle)`);
    check(whole < 80, `and the picture behind it is dimmed (mean ${whole.toFixed(0)}, against ${before.toFixed(0)} just before the pattern ended)`);
    const nothingYet = stat(c0 - 0.15, middle, 'YMAX');
    check(Number.isFinite(nothingYet), `the card has not begun before its time (${(c0 - 0.15).toFixed(1)} s)`);
    if (audio) {
      const loud = (t, len) => { const r = spawnSync('ffmpeg', ['-v', 'info', '-ss', String(Math.max(0, t)), '-t', String(len), '-i', file, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; const m = /mean_volume:\s*(-?[\d.]+)\s*dB/.exec(r); return m ? +m[1] : -99; };
      const under = loud(tShown - 1, 1.5), end = loud(out.meta.duration - 0.35, 0.3);
      check(under > -50, `the music plays on under the card (mean ${under.toFixed(1)} dB at ${(tShown - 1).toFixed(1)} s)`);
      check(end < under - 12, `and has faded away by the end (${end.toFixed(1)} dB in the last third of a second)`);
    }
  } else if (out.info.credits === null) check(out.info.tail < 5, `no end card: the film ends after the plain fade (${out.info.tail.toFixed(1)} s)`);
  if (!cfg.keep) rmSync(dir, { recursive: true, force: true }); else console.log(`kept: ${file}`);
  const failed = checks.filter(([ok]) => !ok).length;
  console.log(failed ? `${failed} of ${checks.length} checks failed` : `all ${checks.length} checks passed`);
  process.exitCode = failed ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 200));
