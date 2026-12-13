#!/usr/bin/env node
// Headless-Chrome screenshot harness (Chrome DevTools Protocol, zero dependencies; Node >= 22).
//
//   node tools/shoot.mjs --url "index.html?type=terran&seed=1" --out shots/terran.png
//   node tools/shoot.mjs --batch jobs.json            (jobs: [{url,out,width,height,waitFor,eval,evalAfter,settleMs}])
//
// Options: --width 1280 --height 800 --dpr 1 --wait-for "<js expr>" --eval "<js run before wait>"
//          --eval-after "<js run after wait; its JSON result is reported>" --settle 0 --timeout 120000
//          --report report.json --keep-going --angle d3d11|gl|vulkan|metal|swiftshader (default: metal on macOS, the browser's own elsewhere)
// Relative URLs resolve against the project root (parent of tools/) and are loaded with file://.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes('--' + name);

const CHROME = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Chromium\\Application\\chrome.exe`]),
].find((p) => existsSync(p));
if (!CHROME) { console.error('Chrome not found. Set CHROME_BIN.'); process.exit(2); }

const defaults = {
  width: +opt('width', 1280), height: +opt('height', 800), dpr: +opt('dpr', 1),
  waitFor: opt('wait-for', 'window.__ws && (window.__ws.ready || window.__ws.fatal)'),
  eval: opt('eval'), evalAfter: opt('eval-after'), settleMs: +opt('settle', 0), timeout: +opt('timeout', 120000),
};
let jobs;
if (opt('batch')) jobs = JSON.parse(readFileSync(opt('batch'), 'utf8'));
else if (opt('url')) jobs = [{ url: opt('url'), out: opt('out', 'shot.png') }];
else { console.error('Need --url or --batch'); process.exit(2); }

const toUrl = (u) => {
  if (/^(https?|file|data|about):/.test(u)) return u;
  const [p, ...rest] = u.split(/(?=[?#])/);
  return pathToFileURL(path.resolve(ROOT, p)).href + rest.join('');
};

const profile = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new', ...(opt('angle') ? [`--use-angle=${opt('angle')}`] : process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl',
  `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic',
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars', '--mute-audio', '--allow-file-access-from-files', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr = (chromeErr + d).slice(-4000); });
const cleanup = () => { try { chrome.kill('SIGKILL'); } catch {} try { rmSync(profile, { recursive: true, force: true }); } catch {} };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function devtoolsUrl() {
  const f = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200; i++) {
    if (existsSync(f)) { try { const [port, p] = readFileSync(f, 'utf8').trim().split('\n'); if (p) return `ws://127.0.0.1:${port}${p}`; } catch {} } // (Chrome may still hold it open)
    await sleep(100);
  }
  throw new Error('Chrome did not start: ' + chromeErr);
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = [];
    ws.onmessage = (m) => { const msg = JSON.parse(m.data);
      if (msg.id) { const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
      else for (const l of this.listeners) l(msg); }; }
  send(method, params = {}, sessionId) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}

const main = async () => {
  const ws = new WebSocket(await devtoolsUrl());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const cdp = new CDP(ws);
  const report = [];
  let failures = 0;
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => cdp.send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable');
  let logs = [];
  cdp.listeners.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.consoleAPICalled') {
      const t = msg.params.type; const text = msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ');
      if (logs.length < 200) logs.push(`[${t}] ${text}`.slice(0, 3000));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails; logs.push(`[exception] ${d.exception?.description || d.text}`.slice(0, 3000));
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level !== 'verbose' && !msg.params.entry.url?.endsWith('/music/pack/library.js')) { // (no music packed)
      logs.push(`[log:${msg.params.entry.level}] ${msg.params.entry.text}`.slice(0, 1000));
    }
  });
  const evaluate = async (expression) => {
    const r = await S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  for (const raw of jobs) {
    const job = { ...defaults, ...raw };
    logs = [];
    const t0 = Date.now();
    const entry = { url: job.url, out: job.out, ok: false };
    try {
      await S('Emulation.setDeviceMetricsOverride', { width: job.width, height: job.height, deviceScaleFactor: job.dpr, mobile: false });
      await S('Page.navigate', { url: 'about:blank' });
      await S('Page.navigate', { url: toUrl(job.url) });
      await sleep(50);
      if (job.eval) {
        for (let i = 0; i < 100; i++) { if (await evaluate('document.readyState === "complete"')) break; await sleep(100); }
        await evaluate(job.eval);
      }
      let ready = false;
      while (Date.now() - t0 < job.timeout) {
        try { if (await evaluate(`!!(${job.waitFor})`)) { ready = true; break; } } catch {}
        await sleep(100);
      }
      if (!ready) entry.error = 'timeout waiting for: ' + job.waitFor;
      if (job.settleMs) await sleep(job.settleMs);
      if (job.evalAfter) entry.result = await evaluate(job.evalAfter);
      const fatal = await evaluate('window.__ws && window.__ws.fatal ? String(window.__ws.fatal) : null').catch(() => null);
      if (fatal) entry.error = 'fatal: ' + fatal;
      if (job.out) {
        const shot = await S('Page.captureScreenshot', { format: 'png' });
        const out = path.resolve(ROOT, job.out);
        mkdirSync(path.dirname(out), { recursive: true });
        writeFileSync(out, Buffer.from(shot.data, 'base64'));
      }
      entry.ok = ready && !fatal;
    } catch (e) { entry.error = String(e.message || e); }
    entry.ms = Date.now() - t0;
    entry.logs = logs.filter((l) => !/^\[log:info\]/.test(l)).slice(0, 60);
    if (!entry.ok) failures++;
    report.push(entry);
    console.log(`${entry.ok ? 'OK  ' : 'FAIL'} ${job.url} -> ${job.out || ''} (${entry.ms} ms)${entry.error ? ' ' + entry.error : ''}`);
    if (entry.logs.length) console.log(entry.logs.map((l) => '     ' + l).join('\n'));
    if (entry.result !== undefined) console.log('     result: ' + JSON.stringify(entry.result));
    if (!entry.ok && !flag('keep-going') && jobs.length > 1) break;
  }
  if (opt('report')) writeFileSync(path.resolve(ROOT, opt('report')), JSON.stringify(report, null, 2));
  await cdp.send('Browser.close').catch(() => {});
  process.exitCode = failures ? 1 : 0;
};
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 200));
