#!/usr/bin/env node
// End-to-end check of the in-picture HUD, every style, in headless Chrome (needs Google Chrome and Node >= 22).
//
//   node test/browser/hud-check.mjs                                       # seven worlds at 1920x1080, every style -> /tmp/ws-hud-check
//   node test/browser/hud-check.mjs --types terran,lava --sizes 1280x720,1080x1920,2560x1080 --q medium --out shots
//   node test/browser/hud-check.mjs --types terran --styles cockpit,holo --views inf,intro,title,near,skim
//   node test/browser/hud-check.mjs --bench 3840x2160                     # what each style costs per frame at that output size
//
// Options: --types a,b   --sizes WxH,WxH   --styles all|a,b   --views inf,intro,title,near,deep,skim   --q low|medium|high
//          --seed 7   --out <dir>   --timeout ms   --bench WxH
// Checks, per world and size: the page reports no error; mode "off" gives exactly the picture of a build without the HUD (and
// gives it again after the HUD has been on); every style changes the picture, in 'full' and in 'title'; no two styles draw the
// same picture; a HUD frame leaves the GL state (active texture, program, texture on unit 0, vertex array, framebuffer) as it
// found it, whatever the style; the HUD canvas never exceeds 3840 px. Stills: <type>-<WxH>-<style>-<view>.png where the view
// is inf (everything revealed, after a short orbit so there is a ground track), intro (3.2 s in), title (the title card), near
// (close to the surface, a bright picture behind the text), deep (far away, over space) or skim (a descent that ends low and
// looks along the horizon: vertical speed, the altitude warnings). Exit code 1 when a check fails.
import { spawn } from 'node:child_process';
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

const SEEDS = { terran: 7, 'gas-giant': 3, 'ring-world': 1, asteroids: 2, 'dyson-swarm': 1, lava: 5, 'tidally-locked': 2 };
const types = opt('types', Object.keys(SEEDS).join(',')).split(',').filter(Boolean);
const sizes = opt('sizes', '1920x1080').split(',').map((s) => s.split('x').map(Number));
const styleArg = opt('styles', 'all');
const views = opt('views', 'inf,intro,title').split(',').filter(Boolean);
const quality = opt('q', 'low');
const outDir = path.resolve(opt('out', path.join(tmpdir(), 'ws-hud-check')));
const timeout = +opt('timeout', 600000);
const bench = opt('bench');

const checks = [];
const check = (ok, text) => { checks.push([ok, text]); console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------------ the page-side scripts
// Stills and checks for one world at one size. window.__args = {name, styles, views, settle, settleMove}
const PAGE_STILLS = `(async () => {
  const a = window.__args, eng = WS.app.engine, hud = eng.hud;
  if (!hud) return { fatal: 'the HUD module is not loaded' };
  const Hud = WS.render.Hud, gl = hud.gl, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ids = a.styles === 'all' ? Hud.STYLES.map((x) => x.id) : a.styles;
  const settle = async (ms) => { eng.invalidate(); await sleep(ms); };
  const cfg = eng.camera.config, s = cfg.surfaceRadius || 1;
  const cams = {
    reset: { distance: cfg.distance, yaw: 0, pitch: 0.15 },
    near: { distance: s + Math.max(0.04, (cfg.distance - s) * 0.16), yaw: 0.6, pitch: 0.25 },
    deep: { distance: Math.min(cfg.maxDistance, cfg.distance * 5), yaw: 0.6, pitch: 0.25 },
  };
  const files = {}, checks = {}, shots = {};
  // capture() adds a sample to whatever is accumulated; starting from nothing makes two captures of one view one picture
  const grab = () => { eng.drawn = null; return eng.capture(); };
  const png = (name) => { const u = grab(); files[a.name + '-' + name + '.png'] = u.slice(u.indexOf(',') + 1); shots[name] = u; return u; };
  const keepScale = eng.settings.timeScale;
  eng.settings.timeScale = 0; // a still world: two captures of one view are one picture
  // 1. mode off against a build without the HUD
  eng.camera.place(cams.reset); eng.settings.hud = 'off'; await settle(a.settle);
  const off1 = grab(); await settle(300); const off2 = grab();
  checks.stable = off1 === off2; // otherwise the comparisons below say nothing
  const own = eng.hud; eng.hud = null; await settle(300); const bare = grab(); eng.hud = own;
  checks.offIsBare = bare === off1;
  // 2. GL state as found, measured around the real calls, whatever the style
  const snap = () => {
    const u = gl.getParameter(gl.ACTIVE_TEXTURE); gl.activeTexture(gl.TEXTURE0);
    const t0 = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.activeTexture(u);
    return { activeTexture: u, program: gl.getParameter(gl.CURRENT_PROGRAM), texture0: t0, vertexArray: gl.getParameter(gl.VERTEX_ARRAY_BINDING), framebuffer: gl.getParameter(gl.FRAMEBUFFER_BINDING), programCache: eng.glu.current };
  };
  const orig = hud.render.bind(hud), changed = new Set();
  let seen = 0;
  hud.render = (f, o) => { const b = snap(); const r = orig(f, o); const c = snap(); seen++; for (const k of Object.keys(b)) if (b[k] !== c[k]) changed.add(k); return r; };
  const sweep = async (n, ms, step) => { for (let i = 0; i < n; i++) { step(i); eng.invalidate(); await sleep(ms); } };
  // 3. every style
  const per = {};
  for (const id of ids) {
    eng.settings.hudStyle = id; hud.style = id;
    const mine = (per[id] = {});
    // a short orbit with the HUD running, so there is a ground track and a vertical speed to show
    eng.camera.place(cams.reset); eng.settings.hud = 'full'; hud.caption = null; hud.begin(); hud.seek(null);
    await sweep(9, 280, (i) => eng.camera.place({ yaw: i * 0.1, distance: cfg.distance * (1 - 0.012 * i) }));
    hud.seek(Infinity); eng.camera.place(cams.reset); await settle(a.settleMove);
    if (a.views.includes('inf')) mine.inf = png(id + '-inf');
    if (a.views.includes('near')) { eng.camera.place(cams.near); await settle(a.settleMove); png(id + '-near'); }
    if (a.views.includes('deep')) { eng.camera.place(cams.deep); await settle(a.settleMove); png(id + '-deep'); }
    if (a.views.includes('intro')) { eng.camera.place(cams.reset); hud.begin(); hud.seek(3.2); await settle(a.settleMove); png(id + '-intro'); }
    if (a.views.includes('title')) { eng.camera.place(cams.reset); eng.settings.hud = 'title'; hud.begin(); hud.seek(Infinity); await settle(a.settleMove); mine.title = png(id + '-title'); eng.settings.hud = 'full'; }
    if (a.views.includes('skim')) { // come down to the surface and look along the horizon, with the HUD running: warnings, vertical speed
      eng.settings.hud = 'full'; hud.caption = null; hud.begin(); hud.seek(null);
      await sweep(15, 170, (i) => eng.camera.place({ distance: s + Math.max(0.062, 0.7 * (1 - i / 14) ** 1.6), yaw: 0.5 + i * 0.03, pitch: 0.5 * (1 - i / 14), look: null }));
      const f = eng.camera.frame(100, 100), p = f.pos, r = Math.hypot(p[0], p[1], p[2]);
      const tg = [p[2] / r, 0, -p[0] / r], tl = Math.hypot(tg[0], tg[2]) || 1;
      eng.camera.place({ distance: s + 0.062, look: [p[0] + (tg[0] / tl) * 3, p[1], p[2] + (tg[2] / tl) * 3] });
      eng.invalidate(); await sleep(700); png(id + '-skim'); eng.camera.place({ look: null });
    }
    hud.seek(null); hud.caption = null;
  }
  hud.render = orig;
  checks.glStateAsFound = seen > 0 && changed.size === 0;
  // 4. the styles change the picture, and differently; off again gives the first picture again
  for (const id of ids) {
    if (per[id].inf) { checks['draws:' + id] = per[id].inf !== off1; }
    if (per[id].title) checks['title:' + id] = per[id].title !== off1;
  }
  const infs = ids.filter((id) => per[id].inf).map((id) => per[id].inf);
  checks.stylesDiffer = new Set(infs).size === infs.length;
  hud.seek(null); eng.settings.hud = 'off'; eng.camera.place(cams.reset); await settle(a.settleMove);
  checks.offAgain = grab() === off1;
  eng.settings.timeScale = keepScale;
  eng.settings.hudStyle = 'survey';
  return {
    __files: files, checks, changed: [...changed], seen, styles: ids, errors: window.__ws.errors.slice(0, 5), canvas: [eng.canvas.width, eng.canvas.height],
    hudCanvas: hud.cv ? [hud.cv.width, hud.cv.height] : null, stats: hud.stats,
  };
})()`;

// The cost of the HUD inside the real frame loop at a given output size, for every style. window.__args = {width, height, frames}
const PAGE_BENCH = `(async () => {
  const a = window.__args, W = a.width, H = a.height, N = a.frames || 200;
  const eng = WS.app.engine, hud = eng.hud, gl = hud.gl, Hud = WS.render.Hud;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const raf = () => new Promise((r) => requestAnimationFrame(r));
  eng.sizeOverride = { width: W, height: H };
  eng.invalidate();
  for (let i = 0; i < 200 && eng.canvas.width !== W; i++) await sleep(50);
  const out = { requested: [W, H], canvas: [eng.canvas.width, eng.canvas.height], styles: {} };
  // render() is timed with the GPU drained before it and after it: CPU is the call itself, total runs until the GPU is done
  const orig = hud.render.bind(hud);
  let rec = [];
  hud.render = (frame, o) => {
    gl.finish();
    const d0 = hud.stats.draws, t0 = performance.now();
    orig(frame, o);
    const t1 = performance.now();
    gl.finish();
    rec.push({ cpu: t1 - t0, total: performance.now() - t0, redraw: hud.stats.draws > d0, paint: hud.stats.lastDrawMs });
  };
  const stat = (xs) => { xs = xs.slice().sort((p, q) => p - q); const n = xs.length; return n ? { n, mean: +(xs.reduce((p, q) => p + q, 0) / n).toFixed(2), p50: +xs[n >> 1].toFixed(2), p95: +xs[Math.min(n - 1, Math.floor(n * 0.95))].toFixed(2), max: +xs[n - 1].toFixed(2) } : { n: 0 }; };
  const run = async (label, setup, frames, move) => {
    rec = []; setup();
    for (let i = 0; i < frames; i++) { if (move) move(i); eng.invalidate(); await raf(); }
    const redraw = rec.filter((r) => r.redraw), still = rec.filter((r) => !r.redraw);
    return { frames: rec.length, redraws: redraw.length, paintMs: stat(redraw.map((r) => r.paint)), redrawCpuMs: stat(redraw.map((r) => r.cpu)), redrawTotalMs: stat(redraw.map((r) => r.total)), compositeOnlyTotalMs: stat(still.map((r) => r.total)), everyFrameCpuMs: stat(rec.map((r) => r.cpu)) };
  };
  const d0 = eng.camera.config.distance;
  for (const { id } of Hud.STYLES) {
    eng.settings.hudStyle = id; hud.style = id;
    const mine = (out.styles[id] = {});
    mine.intro = await run('intro', () => { eng.settings.hud = 'full'; hud.caption = null; hud.begin(); hud.seek(null); }, Math.min(N, 160), (i) => eng.camera.place({ distance: d0 * (1 - 0.0015 * i), yaw: i * 0.01 }));
    mine.steady = await run('steady', () => { hud.begin(); hud.t0 -= 30000; }, N, (i) => eng.camera.place({ distance: d0 * (0.7 - 0.0008 * i), yaw: 1 + i * 0.01 }));
  }
  out.still = await run('still', () => { eng.settings.hudStyle = 'survey'; hud.style = 'survey'; eng.camera.place({ distance: d0, yaw: 0 }); }, 40, null);
  out.texture = { w: hud.texSize[0], h: hud.texSize[1], mbEach: +((hud.texSize[0] * hud.texSize[1] * 4) / 1048576).toFixed(1) };
  out.stats = hud.stats;
  hud.render = orig; eng.settings.hud = 'off'; eng.sizeOverride = null; eng.settings.hudStyle = 'survey';
  out.errors = window.__ws.errors.slice(0, 5);
  return out;
})()`;

// ------------------------------------------------------------------------------------------------------------- Chrome
const profile = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-hud-'));
const chrome = spawn(CHROME, [
  '--headless=new', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
  '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--disable-background-networking', '--disable-component-update',
  '--disable-sync', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars', '--mute-audio', '--allow-file-access-from-files', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr = (chromeErr + d).slice(-4000); });
const cleanup = () => { try { chrome.kill('SIGKILL'); } catch { /* gone */ } try { rmSync(profile, { recursive: true, force: true }); } catch { /* gone */ } };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (!msg.id) return; const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); };
  }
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
  const evaluate = async (expression, t = timeout) => {
    const r = await Promise.race([S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), sleep(t).then(() => { throw new Error('timed out'); })]);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const open = async (type, seed, width, height) => {
    await S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await S('Page.navigate', { url: `${pathToFileURL(path.join(ROOT, 'index.html')).href}?shot=1&ui=0&type=${type}&seed=${seed}&q=${quality}` }); // shot=1: frozen and deterministic, and the page settles (an animated view never does)
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (await evaluate('!!(window.__ws && (window.__ws.ready || window.__ws.fatal))').catch(() => false)) break; await sleep(200); }
    if (!(await evaluate('!!(window.__ws && window.__ws.ready)').catch(() => false))) throw new Error('the page did not become ready');
  };
  mkdirSync(outDir, { recursive: true });
  const report = [];

  if (bench) {
    const [w, h] = bench.split('x').map(Number);
    await open(types[0], SEEDS[types[0]] ?? +opt('seed', 7), 1920, 1080);
    await evaluate(`window.__args = ${JSON.stringify({ width: w, height: h, frames: 200 })}`);
    const r = await evaluate(PAGE_BENCH, timeout * 4);
    console.log(JSON.stringify(r, null, 2));
    writeFileSync(path.join(outDir, `hud-bench-${w}x${h}.json`), JSON.stringify(r, null, 2));
    check(!r.errors.length, `bench at ${w}x${h}: no error reported`);
    check(r.canvas[0] === w, `bench at ${w}x${h}: the canvas really was that size (${r.canvas.join('x')})`);
    check(r.texture.w <= 3840, `bench at ${w}x${h}: the HUD texture is ${r.texture.w}x${r.texture.h} (${r.texture.mbEach} MB), capped at 3840 wide`);
    for (const [id, m] of Object.entries(r.styles)) for (const k of ['intro', 'steady']) check(m[k].redrawTotalMs.mean < 3, `bench at ${w}x${h}: ${id} ${k}: a redraw costs ${m[k].redrawTotalMs.mean} ms on average (call ${m[k].redrawCpuMs.mean} ms, paint ${m[k].paintMs.mean} ms)`);
    return;
  }

  for (const type of types) {
    for (const [w, h] of sizes) {
      const tag = `${type} ${w}x${h}`;
      try {
        await open(type, SEEDS[type] ?? +opt('seed', 7), w, h);
        await evaluate(`window.__args = ${JSON.stringify({ name: `${type}-${w}x${h}`, styles: styleArg === 'all' ? 'all' : styleArg.split(','), views, settle: 1200, settleMove: 2000 })}`);
        const r = await evaluate(PAGE_STILLS, timeout * 3);
        if (r.fatal) { check(false, `${tag}: ${r.fatal}`); continue; }
        for (const [name, b64] of Object.entries(r.__files)) writeFileSync(path.join(outDir, name), Buffer.from(b64, 'base64'));
        delete r.__files;
        report.push({ type, w, h, ...r });
        check(!r.errors.length, `${tag}: no error reported by the page${r.errors.length ? ' - ' + JSON.stringify(r.errors[0]).slice(0, 200) : ''}`);
        check(r.checks.stable, `${tag}: the same view captures as the same picture (so the next checks mean something)`);
        check(r.checks.offIsBare, `${tag}: mode off is pixel-identical to a build without the HUD`);
        check(r.checks.glStateAsFound, `${tag}: a HUD frame leaves the GL state as found, in every style (${r.seen} frames seen${r.changed.length ? ', changed: ' + r.changed.join(', ') : ''})`);
        for (const id of r.styles) {
          if ('draws:' + id in r.checks) check(r.checks['draws:' + id], `${tag}: ${id} changes the picture`);
          if ('title:' + id in r.checks) check(r.checks['title:' + id], `${tag}: ${id} title card changes the picture`);
        }
        if (r.styles.length > 1) check(r.checks.stylesDiffer, `${tag}: no two styles draw the same picture`);
        check(r.checks.offAgain, `${tag}: off again after the HUD ran gives the first picture again`);
        check(!r.hudCanvas || r.hudCanvas[0] <= 3840, `${tag}: the HUD canvas is ${r.hudCanvas?.join('x')} on a ${r.canvas.join('x')} output`);
      } catch (e) {
        check(false, `${tag}: ${e.message}`);
      }
    }
  }
  writeFileSync(path.join(outDir, 'hud-check.json'), JSON.stringify(report, null, 2));
  console.log(`stills and hud-check.json are in ${outDir}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => {
  const failed = checks.filter(([ok]) => !ok).length;
  console.log(`${checks.length - failed} of ${checks.length} checks passed`);
  if (failed) process.exitCode = 1;
  setTimeout(() => process.exit(), 200);
});
