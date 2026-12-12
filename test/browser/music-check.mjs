#!/usr/bin/env node
// Renders the generative tracks offline in headless Chrome and measures them (Node >= 22, Google Chrome and ffmpeg).
//
//   node test/browser/music-check.mjs                           every track, 120 s, seed 7: numbers, WAV, spectrogram and waveform
//   node test/browser/music-check.mjs --tracks abyss,tidal --seconds 60 --seed 3
//   node test/browser/music-check.mjs --energy                  energy 0.1 against 0.9 for every track (same seed)
//   node test/browser/music-check.mjs --seeds                   determinism (same arguments twice) and difference between seeds
//   node test/browser/music-check.mjs --realtime                the real-time path: play, crossfade, fade, recording tap, scheduler cost
//   node test/browser/music-check.mjs --excerpts dir            40 s excerpts (25 s to 65 s) as MP3 plus spectrogram, for reports
//   node test/browser/music-check.mjs --calibrate               loudness over three seeds and the track trim that would give -16 LUFS
//   node test/browser/music-check.mjs --layers                  every voice kind of a track on its own (raw, without the master dynamics)
//   node test/browser/music-check.mjs --files [--mp3 dir]       file tracks (defineFile): decode, play, record, loop, fade; with --mp3 also your real files
//                                                        (--gain -4 sets their gainDb, --no-synthetic skips the synthetic file)
// Options: --out dist/music-check --sr 44100 --volume 1 --target -16 (calibrate) --json report.json. test/browser/music-realtime.js is the script --realtime runs.
//
// What is measured (the targets are the ones the tracks are tuned to): integrated loudness near -16 LUFS and true peak
// below -1.5 dBTP (ffmpeg ebur128), no clicks (largest sample step against the local step size), no DC, stereo correlation
// clearly below 1, narrow spectral peaks, a spectral centroid per 10 s, band energy shares, onsets per 10 s, and whether
// the onsets repeat at a fixed lag (a loop), and how much the partials rub against each other (Sethares dissonance, with
// reference chords printed beside it). Nothing is played aloud: Chrome runs with --mute-audio.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 && i + 1 < args.length && !args[i + 1].startsWith('--') ? args[i + 1] : dflt; };
const flag = (name) => args.includes('--' + name);

const CHROME = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Chromium\\Application\\chrome.exe`]),
].find((p) => existsSync(p));
if (!CHROME) { console.error('Chrome not found. Set CHROME_BIN.'); process.exit(2); }
if (spawnSync('ffmpeg', ['-version']).status !== 0) { console.error('ffmpeg not found.'); process.exit(2); }

const SECONDS = +opt('seconds', 120), SEED = +opt('seed', 7), SR = +opt('sr', 44100), VOLUME = +opt('volume', 1);
const OUT = path.resolve(ROOT, opt('out', 'dist/music-check'));   // not dist/music: that is where a build keeps your packed music
mkdirSync(OUT, { recursive: true });

// ------------------------------------------------------------------------------------------------ browser
const profile = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-music-'));
const SCRIPTS = ['src/core/namespace.js', 'src/core/rng.js', 'src/audio/audio.js', 'src/audio/tracks.js'];
writeFileSync(path.join(profile, 'harness.html'), `<!doctype html><meta charset="utf-8"><title>music harness</title>\n${SCRIPTS.map((s) => `<script src="${pathToFileURL(path.join(ROOT, s)).href}"></script>`).join('\n')}\n`);
const chrome = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic',
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions', '--disable-gpu',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr = (chromeErr + d).slice(-4000); });
const cleanup = () => { try { chrome.kill('SIGKILL'); } catch { /* gone */ } try { rmSync(profile, { recursive: true, force: true }); } catch { /* gone */ } };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function devtoolsUrl() {
  const f = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200; i++) {
    if (existsSync(f)) { const [port, p] = readFileSync(f, 'utf8').trim().split('\n'); if (p) return `ws://127.0.0.1:${port}${p}`; }
    await sleep(100);
  }
  throw new Error('Chrome did not start: ' + chromeErr);
}
class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = [];
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id) { const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); } else for (const l of this.listeners) l(msg);
    };
  }
  send(method, params = {}, sessionId) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params, sessionId })); return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}
let page = null;
async function openPage() {
  const ws = new WebSocket(await devtoolsUrl());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const cdp = new CDP(ws);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => cdp.send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable');
  const logs = [];
  cdp.listeners.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.consoleAPICalled') logs.push(`[${msg.params.type}] ${msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`.slice(0, 1500));
    else if (msg.method === 'Runtime.exceptionThrown') logs.push(`[exception] ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`.slice(0, 2500));
  });
  await S('Page.navigate', { url: pathToFileURL(path.join(profile, 'harness.html')).href });
  for (let i = 0; i < 100; i++) { await sleep(100); try { const r = await S('Runtime.evaluate', { expression: 'document.readyState === "complete" && !!window.WS && !!WS.audio.tracks.length', returnByValue: true }); if (r.result.value) break; } catch { /* loading */ } }
  const evaluate = async (expression, timeout = 600000) => {
    const r = await Promise.race([S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), sleep(timeout).then(() => { throw new Error('evaluate timeout'); })]);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await evaluate(`
    window.__render = async (id, o) => {
      const t0 = performance.now(), b = await WS.audio.render(id, o), L = b.getChannelData(0), R = b.getChannelData(1), pcm = new Float32Array(L.length * 2), ms = performance.now() - t0;
      for (let i = 0; i < L.length; i++) { pcm[2 * i] = L[i]; pcm[2 * i + 1] = R[i]; }
      window.__pcm = new Uint8Array(pcm.buffer);
      return { frames: L.length, sr: b.sampleRate, ms };
    };
    // two renders with the same arguments: the largest difference and the level of the signal. Chrome sums the inputs of a node in
    // an order that can change between runs, so equal renders may differ by float rounding (about -130 dBFS), never by a note.
    window.__twice = async (id, o) => {
      const a = await WS.audio.render(id, o), b = await WS.audio.render(id, o);
      let max = 0, peak = 0, same = 0, n = 0;
      for (const ch of [0, 1]) { const x = a.getChannelData(ch), y = b.getChannelData(ch); for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); if (d > max) max = d; if (d === 0) same++; n++; peak = Math.max(peak, Math.abs(x[i])); } }
      return { maxDiff: max, peak, identicalShare: same / n };
    };
    window.__hash = async (id, o) => {
      const b = await WS.audio.render(id, o), L = b.getChannelData(0), R = b.getChannelData(1);
      let h = 2166136261 >>> 0; const w = new Uint32Array(L.buffer, L.byteOffset, L.length), x = new Uint32Array(R.buffer, R.byteOffset, R.length);
      for (let i = 0; i < w.length; i++) { h = Math.imul(h ^ w[i], 16777619) >>> 0; h = Math.imul(h ^ x[i], 16777619) >>> 0; }
      return h;
    };
    window.__chunk = (start, len) => { const u = window.__pcm.subarray(start, start + len); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
    true`);
  return { evaluate, logs, close: () => cdp.send('Browser.close').catch(() => {}) };
}

/** render in the page and fetch the interleaved float32 stereo samples */
async function renderPcm(id, o) {
  const info = await page.evaluate(`window.__render(${JSON.stringify(id)}, ${JSON.stringify(o)})`);
  const total = info.frames * 8, parts = [], step = 6 * 1024 * 1024;
  for (let at = 0; at < total; at += step) parts.push(Buffer.from(await page.evaluate(`window.__chunk(${at}, ${Math.min(step, total - at)})`), 'base64'));
  const buf = Buffer.concat(parts);
  const all = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  const L = new Float32Array(info.frames), R = new Float32Array(info.frames);
  for (let i = 0; i < info.frames; i++) { L[i] = all[2 * i]; R[i] = all[2 * i + 1]; }
  return { L, R, sr: info.sr, raw: buf, renderMs: info.ms, realtimeFactor: +(info.frames / info.sr / (info.ms / 1000)).toFixed(1) };
}

// ------------------------------------------------------------------------------------------------ analysis
function makeFFT(n) {
  const levels = Math.log2(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b); rev[i] = r; }
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = i, k = 0; j < i + half; j++, k += step) {
        const l = j + half, tre = re[l] * cos[k] + im[l] * sin[k], tim = -re[l] * sin[k] + im[l] * cos[k];
        re[l] = re[j] - tre; im[l] = im[j] - tim; re[j] += tre; im[j] += tim;
      }
    }
  };
}
/** short time power spectra of a mono signal: frames of `n` samples (Hann), hop `hop`; returns Float32Array[] of n/2 bins */
function stft(x, n, hop) {
  const fft = makeFFT(n), win = new Float64Array(n), re = new Float64Array(n), im = new Float64Array(n), frames = [];
  for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  for (let at = 0; at + n <= x.length; at += hop) {
    for (let i = 0; i < n; i++) { re[i] = x[at + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const p = new Float32Array(n / 2);
    for (let k = 0; k < n / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
    frames.push(p);
  }
  return frames;
}
const db = (x) => 10 * Math.log10(Math.max(x, 1e-20));
const mean = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);

/** Sethares / Plomp-Levelt sensory dissonance of a set of partials [[Hz, amplitude]], normalised by their power */
function dissonance(partials) {
  let sum = 0, power = 0;
  for (let i = 0; i < partials.length; i++) {
    power += partials[i][1] * partials[i][1];
    for (let j = i + 1; j < partials.length; j++) {
      const [f1, a1] = partials[i], [f2, a2] = partials[j], lo = Math.min(f1, f2), s = 0.24 / (0.021 * lo + 19), d = Math.abs(f2 - f1);
      sum += a1 * a2 * (Math.exp(-3.5 * s * d) - Math.exp(-5.75 * s * d));
    }
  }
  return power ? sum / power : 0;
}
/** reference chords (six harmonics each, 1/n) so the numbers can be read: what is consonant and what is a cluster */
function dissonanceReference() {
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12), tones = (ms) => ms.flatMap((m) => [1, 2, 3, 4, 5, 6].map((h) => [hz(m) * h, 1 / h]));
  return {
    'perfect fifth': dissonance(tones([60, 67])), 'major triad': dissonance(tones([60, 64, 67])), 'major seventh (close)': dissonance(tones([60, 64, 67, 71])),
    'major ninth (spread)': dissonance(tones([48, 64, 67, 71, 74])), 'minor second': dissonance(tones([60, 61])), 'cluster C C# D': dissonance(tones([60, 61, 62])),
  };
}
/** roughness once a second: the 24 strongest spectral peaks of an 8192 point frame */
function roughnessSeries(mono, sr) {
  const N = 8192, fft = makeFFT(N), re = new Float64Array(N), im = new Float64Array(N), win = new Float64Array(N), out = [];
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const bin = sr / N, kLo = Math.ceil(60 / bin), kHi = Math.floor(5000 / bin);
  for (let at = 0; at + N <= mono.length; at += sr) {
    for (let i = 0; i < N; i++) { re[i] = mono[at + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const mag = new Float64Array(N / 2); let top = 0;
    for (let k = kLo; k <= kHi; k++) { mag[k] = Math.hypot(re[k], im[k]); top = Math.max(top, mag[k]); }
    const peaks = [];
    for (let k = kLo + 1; k < kHi; k++) if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > top * 0.01) peaks.push([k * bin, mag[k]]);
    peaks.sort((x, y) => y[1] - x[1]);
    out.push(dissonance(peaks.slice(0, 24)));
  }
  return out;
}

function analyse(L, R, sr) {
  const n = L.length, mono = new Float32Array(n);
  let peak = 0, sL = 0, sR = 0, ssL = 0, ssR = 0, sLR = 0, mid = 0, side = 0, clip = 0;
  for (let i = 0; i < n; i++) {
    const l = L[i], r = R[i], m = (l + r) / 2, s = (l - r) / 2;
    mono[i] = m; peak = Math.max(peak, Math.abs(l), Math.abs(r));
    sL += l; sR += r; ssL += l * l; ssR += r * r; sLR += l * r; mid += m * m; side += s * s;
    if (Math.abs(l) >= 0.999 || Math.abs(r) >= 0.999) clip++;
  }
  const rms = Math.sqrt((ssL + ssR) / (2 * n));
  const corr = sLR / Math.sqrt(ssL * ssR || 1);
  // click detector: the largest sample-to-sample step relative to the typical step in the surrounding 40 ms
  let maxStep = 0, clickScore = 0, clicks = 0;
  const clickAt = [], w = Math.floor(sr * 0.02);
  for (const ch of [L, R]) {
    const d = new Float64Array(n), cum = new Float64Array(n + 1);
    for (let i = 1; i < n; i++) { d[i] = Math.abs(ch[i] - ch[i - 1]); maxStep = Math.max(maxStep, d[i]); }
    for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + d[i] * d[i];
    for (let i = w + 1; i < n - w; i++) {
      if (d[i] < 0.004) continue;
      const local = Math.sqrt((cum[i + w] - cum[i - w] - d[i] * d[i]) / (2 * w)) + 1e-6;
      const s = d[i] / local;
      if (s > clickScore) clickScore = s;
      if (s > 14) { clicks++; if (clickAt.length < 6) clickAt.push([+(i / sr).toFixed(2), +s.toFixed(1)]); i += w; }
    }
  }
  // spectra
  const N = 4096, frames = stft(mono, N, 2048), binHz = sr / N;
  const kLo = Math.ceil(20 / binHz), kHi = Math.floor(16000 / binHz);
  const perWin = Math.floor((10 * sr) / 2048), centroids = [];
  for (let at = 0; at < frames.length; at += perWin) {
    const sl = frames.slice(at, at + perWin);
    if (sl.length < perWin / 2) break;
    let num = 0, den = 0;
    for (let k = kLo; k <= kHi; k++) { let p = 0; for (const f of sl) p += f[k]; num += p * k * binHz; den += p; }
    centroids.push(Math.round(num / (den || 1)));
  }
  const avg = new Float64Array(N / 2);
  for (const f of frames) for (let k = 0; k < N / 2; k++) avg[k] += f[k] / frames.length;
  const BANDS = [['sub 20-60', 20, 60], ['bass 60-250', 60, 250], ['low-mid 250-500', 250, 500], ['mid 0.5-2k', 500, 2000], ['upper-mid 2-6k', 2000, 6000], ['high 6-16k', 6000, 16000]];
  let total = 0; const bandPow = BANDS.map(([, a, b]) => { let p = 0; for (let k = Math.ceil(a / binHz); k <= Math.floor(b / binHz); k++) p += avg[k]; total += p; return p; });
  const bands = Object.fromEntries(BANDS.map(([name], i) => [name, +((bandPow[i] / total) * 100).toFixed(1)]));
  // narrow peaks: prominence of a bin over the median of its neighbourhood (about a third of an octave), 200 Hz to 8 kHz
  const dBs = Array.from(avg, (p) => db(p)), peaks = [];
  for (let k = Math.ceil(200 / binHz); k < Math.floor(8000 / binHz); k++) {
    if (!(dBs[k] > dBs[k - 1] && dBs[k] >= dBs[k + 1])) continue;
    const a = Math.max(2, Math.floor(k * 0.89)), b = Math.min(N / 2 - 1, Math.ceil(k * 1.12));
    const med = dBs.slice(a, b + 1).sort((x, y) => x - y)[Math.floor((b - a) / 2)];
    peaks.push({ hz: Math.round(k * binHz), prominence: +(dBs[k] - med).toFixed(1) });
  }
  peaks.sort((x, y) => y.prominence - x.prominence);
  // onsets from spectral flux (2048, hop 512), with a short spectrum of each for the repeat test
  const OH = 512, ofr = stft(mono, 2048, OH), top = Math.floor(10000 / (sr / 2048)), flux = new Float64Array(ofr.length);
  const comp = ofr.map((f) => { const c = new Float32Array(top); for (let k = 0; k < top; k++) c[k] = Math.log1p(Math.sqrt(f[k]) * 40); return c; });
  for (let t = 1; t < comp.length; t++) { let s = 0; for (let k = 0; k < top; k++) s += Math.max(0, comp[t][k] - comp[t - 1][k]); flux[t] = s; }
  const onsets = [], span = Math.round((0.5 * sr) / OH), minGap = Math.round((0.1 * sr) / OH);
  for (let t = 3; t < flux.length - 3; t++) {
    let isMax = true, sum = 0, cnt = 0;
    for (let j = Math.max(0, t - span); j < Math.min(flux.length, t + span); j++) { sum += flux[j]; cnt++; if (j !== t && Math.abs(j - t) <= 3 && flux[j] > flux[t]) isMax = false; }
    const localMean = sum / cnt;
    if (isMax && flux[t] > localMean * 1.7 + 1.5 && (!onsets.length || t - onsets[onsets.length - 1].frame >= minGap)) onsets.push({ frame: t, t: (t * OH) / sr });
  }
  const perTen = []; for (let a = 0; a + 10 <= n / sr; a += 10) perTen.push(onsets.filter((o) => o.t >= a && o.t < a + 10).length);
  // what is new at each onset: log spectrum just after it minus just before it (8192 points, 96 log bands from 40 Hz to 5 kHz), so a sustained pad does not hide which note it was
  const NB = 96, BIG = 8192, bigFft = makeFFT(BIG), bw = new Float64Array(BIG), bre = new Float64Array(BIG), bim = new Float64Array(BIG);
  for (let i = 0; i < BIG; i++) bw[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / BIG);
  const binBig = sr / BIG, edges = Array.from({ length: NB + 1 }, (_, i) => Math.round((40 * Math.pow(5000 / 40, i / NB)) / binBig));
  const spectrumAt = (start) => {
    const out = new Float64Array(BIG / 2);
    if (start < 0 || start + BIG > n) return out;
    for (let i = 0; i < BIG; i++) { bre[i] = mono[start + i] * bw[i]; bim[i] = 0; }
    bigFft(bre, bim);
    for (let k = 0; k < BIG / 2; k++) out[k] = Math.log1p(Math.sqrt(bre[k] * bre[k] + bim[k] * bim[k]) * 40);
    return out;
  };
  for (const o of onsets) {
    const at = Math.round(o.t * sr), after = spectrumAt(at - 1024), before = spectrumAt(at - 1024 - Math.round(0.35 * sr)), v = new Float64Array(NB);
    let norm = 0;
    for (let b = 0; b < NB; b++) { let s = 0; for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) s += Math.max(0, after[k] - before[k]); v[b] = s; norm += s * s; }
    norm = Math.sqrt(norm) || 1; for (let b = 0; b < NB; b++) v[b] /= norm; o.v = v;
  }
  const repeat = (lagLo, lagHi) => {
    let best = 0, bestLag = 0;
    for (let lag = lagLo; lag <= lagHi; lag += 0.05) {
      let hit = 0, tot = 0;
      for (let i = 0; i < onsets.length; i++) {
        if (onsets[i].t + lag > n / sr - 1) break;
        tot++;
        for (let j = i + 1; j < onsets.length && onsets[j].t < onsets[i].t + lag + 0.05; j++) {
          if (Math.abs(onsets[j].t - onsets[i].t - lag) > 0.04) continue;
          let dot = 0; for (let b = 0; b < NB; b++) dot += onsets[i].v[b] * onsets[j].v[b];
          if (dot > 0.9) { hit++; break; }
        }
      }
      if (tot >= 12 && hit / tot > best) { best = hit / tot; bestLag = lag; }
    }
    return { fraction: +best.toFixed(2), lag: +bestLag.toFixed(2) };
  };
  return {
    peakDb: +db(peak * peak).toFixed(2), rmsDb: +(20 * Math.log10(rms)).toFixed(2), dc: +Math.max(Math.abs(sL / n), Math.abs(sR / n)).toExponential(1), clipped: clip,
    maxStep: +maxStep.toFixed(4), clickScore: +clickScore.toFixed(1), clicks, clickAt,
    stereoCorrelation: +corr.toFixed(3), sideToMidDb: +db(side / (mid || 1)).toFixed(1),
    roughness: (() => { const s = roughnessSeries(mono, sr), sorted = s.slice().sort((x, y) => x - y); return { mean: +mean(s).toFixed(3), p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(3), max: +sorted[sorted.length - 1].toFixed(3), at: s.indexOf(sorted[sorted.length - 1]) }; })(),
    centroidHz: centroids, bandsPct: bands, topPeaks: peaks.slice(0, 4),
    onsetsPer10s: perTen, onsetMeanPer10s: +mean(perTen).toFixed(1),
    repeatShort: repeat(2, 20), repeatLong: repeat(20, Math.min(90, n / sr / 2.2)),
    bandVector: bandPow.map((p) => p / total),
  };
}

// ------------------------------------------------------------------------------------------------ ffmpeg
function writeWav(raw, sr, file) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'f32le', '-ar', String(sr), '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_f32le', file], { input: raw, maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error('ffmpeg wav: ' + r.stderr);
}
function loudness(file) {
  const r = spawnSync('ffmpeg', ['-nostats', '-hide_banner', '-i', file, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const s = r.stderr, grab = (re) => { const m = s.slice(s.lastIndexOf('Summary:')).match(re); return m ? +m[1] : null; };
  return { lufs: grab(/I:\s+(-?[\d.]+) LUFS/), lra: grab(/LRA:\s+(-?[\d.]+) LU/), truePeak: grab(/Peak:\s+(-?[\d.]+) dBFS/) };
}
function pictures(wav, base) {
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-lavfi', 'showspectrumpic=s=1700x720:legend=1:scale=log:fscale=log:color=intensity:start=40:stop=14000:drange=85:gain=2', '-frames:v', '1', base + '-spectrogram.png']);
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-lavfi', 'showwavespic=s=1700x260:split_channels=1:colors=0x6fb7ff|0xffb36f', '-frames:v', '1', base + '-wave.png']);
}

// ------------------------------------------------------------------------------------------------ reports
const pad = (s, n) => String(s).padEnd(n);
function printTrack(id, a, ld) {
  console.log(`\n=== ${id}  (${SECONDS} s, seed ${SEED}, sr ${SR})`);
  console.log(`loudness ${ld.lufs} LUFS  range ${ld.lra} LU  true peak ${ld.truePeak} dBTP   sample peak ${a.peakDb} dBFS  rms ${a.rmsDb} dBFS  dc ${a.dc}  clipped samples ${a.clipped}`);
  console.log(`clicks: ${a.clicks} over score 14 (worst ${a.clickScore} at ${a.clickAt.map((c) => c.join('s:')).join(', ')}; largest step ${a.maxStep})   stereo correlation ${a.stereoCorrelation}  side/mid ${a.sideToMidDb} dB`);
  console.log(`roughness (partials rubbing, Sethares; reference below): mean ${a.roughness.mean}  95th ${a.roughness.p95}  max ${a.roughness.max} at ${a.roughness.at} s`);
  console.log(`centroid by 10 s (Hz): ${a.centroidHz.join(' ')}`);
  console.log(`bands %: ${Object.entries(a.bandsPct).map(([k, v]) => `${k} ${v}`).join(' | ')}`);
  console.log(`narrow peaks (Hz: dB over neighbourhood): ${a.topPeaks.map((p) => `${p.hz}: ${p.prominence}`).join(', ')}`);
  console.log(`onsets per 10 s: ${a.onsetsPer10s.join(' ')}  (mean ${a.onsetMeanPer10s})`);
  console.log(`onset repeats at one lag: 2-20 s ${a.repeatShort.fraction} @${a.repeatShort.lag}s   20-90 s ${a.repeatLong.fraction} @${a.repeatLong.lag}s`);
}
function printChecks(checks) {
  for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? '  |  ' + String(c.detail).slice(0, 160) : ''}`);
  const failed = checks.filter((c) => !c.ok).length;
  console.log(failed ? `\n${failed} of ${checks.length} checks FAILED` : `\nall ${checks.length} checks passed`);
  if (failed) process.exitCode = 1;
}
/** ffprobe duration of a file in seconds */
const probeSeconds = (file) => +spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim();
const percentile = (a, q) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };

/**
 * Your own files through the engine: decode (against ffprobe), the first and last second, then the level through the master chain
 * (raw render = the file times gainDb; full render = with the compressor, limiter and soft clip; recorded = through MediaRecorder).
 * The bytes only travel to the headless Chrome on this machine; every derived file lives in a temporary directory that is removed.
 */
async function realFiles(dir, gainDb) {
  const rows = [];
  const files = readdirSync(dir).filter((f) => /\.mp3$/i.test(f)).sort();
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-mp3-'));
  console.log(`\n=== real files in ${dir}  (gainDb ${gainDb})`);
  try {
    for (const f of files) {
      const file = path.join(dir, f), id = 'real-' + f.replace(/\.mp3$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const probed = probeSeconds(file), input = loudness(file);
      const b64 = readFileSync(file).toString('base64');
      await page.evaluate('window.__b64 = ""');
      for (let at = 0; at < b64.length; at += 3e6) await page.evaluate(`window.__b64 += ${JSON.stringify(b64.slice(at, at + 3e6))}`);
      await page.evaluate(`(() => { const bin = atob(window.__b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); window.__b64 = ''; WS.audio.defineFile({ id: ${JSON.stringify(id)}, name: ${JSON.stringify(f)}, seconds: ${probed}, gainDb: ${gainDb}, load: async () => u.buffer.slice(0) }); return true; })()`);
      const dec = await page.evaluate(`(async () => {
        const t0 = performance.now(), ok = await WS.audio.preload(${JSON.stringify(id)}), ms = performance.now() - t0, b = WS.audio.debug.buffer(${JSON.stringify(id)});
        if (!ok || !b) return { ok: false };
        const L = b.getChannelData(0), R = b.numberOfChannels > 1 ? b.getChannelData(1) : L, sr = b.sampleRate, rms = (a, z) => { let s = 0; for (let i = a; i < z; i++) s += L[i] * L[i] + R[i] * R[i]; return 10 * Math.log10(s / (2 * Math.max(1, z - a)) + 1e-20); };
        let peak = 0; for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
        let first50 = 0; for (let i = 0; i < Math.floor(sr * 0.05); i++) first50 = Math.max(first50, Math.abs(L[i]), Math.abs(R[i]));
        return { ok: true, ms, duration: b.duration, sr, channels: b.numberOfChannels, first: rms(0, sr), last: rms(L.length - sr, L.length), peak, first50 };
      })()`);
      if (!dec.ok) { console.log(`${f}: could not be decoded`); process.exitCode = 1; continue; }
      const secs = Math.floor(dec.duration);
      const rawR = await renderPcm(id, { seconds: secs, raw: true, sampleRate: 44100, volume: 1 }), fullR = await renderPcm(id, { seconds: secs, sampleRate: 44100, volume: 1 });
      const rawWav = path.join(tmp, 'raw.wav'), fullWav = path.join(tmp, 'full.wav');
      writeWav(rawR.raw, rawR.sr, rawWav); writeWav(fullR.raw, fullR.sr, fullWav);
      const rawL = loudness(rawWav), fullL = loudness(fullWav);
      // the whole chain output encoded like a film's audio (Opus 128k, AAC 192k) and measured again: what the codecs do to the loudest parts
      const coded = {};
      for (const [codec, args, ext] of [['opus', ['-c:a', 'libopus', '-b:a', '128k'], 'webm'], ['aac', ['-c:a', 'aac', '-b:a', '192k'], 'm4a']]) {
        const cf = path.join(tmp, `coded.${ext}`);
        spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', fullWav, ...args, cf]);
        coded[codec] = loudness(cf);
      }
      // what the chain does to the level, 100 ms at a time: its gain (negative = reduction), and how fast that gain moves
      const win = Math.floor(rawR.sr * 0.1), d = [];
      for (let a = 0; a + win <= Math.min(rawR.L.length, fullR.L.length); a += win) {
        let px = 0, py = 0;
        for (let i = a; i < a + win; i++) { px += rawR.L[i] ** 2 + rawR.R[i] ** 2; py += fullR.L[i] ** 2 + fullR.R[i] ** 2; }
        if (px > 1e-8) d.push(10 * Math.log10(py / px));
      }
      const fast = d.map((v, i) => { const w = d.slice(Math.max(0, i - 15), i + 16).sort((x, y) => x - y); return v - w[Math.floor(w.length / 2)]; });
      let peakFull = 0; for (let i = 0; i < fullR.L.length; i++) peakFull = Math.max(peakFull, Math.abs(fullR.L[i]), Math.abs(fullR.R[i]));
      // through the recording tap (MediaRecorder): Opus and AAC, 12 s from the file's beginning
      const recs = {};
      for (const [codec, mime, ext] of [['opus', 'audio/webm;codecs=opus', 'webm'], ['aac', 'audio/mp4;codecs=mp4a.40.2', 'm4a']]) {
        const rec = await page.evaluate(`(async () => {
          const A = WS.audio; A.setVolume(1); A.select(${JSON.stringify(id)});
          if (!MediaRecorder.isTypeSupported(${JSON.stringify(mime)})) return null;
          const rec = await A.startRecording(); if (!rec) return null;
          const mr = new MediaRecorder(new MediaStream([rec.track]), { mimeType: ${JSON.stringify(mime)} }), chunks = [];
          mr.ondataavailable = (e) => chunks.push(e.data); mr.start(250);
          await new Promise((r) => setTimeout(r, 12000)); await rec.stop(0.5); mr.stop(); await new Promise((r) => { mr.onstop = r; });
          const u = new Uint8Array(await new Blob(chunks).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
          return btoa(s);
        })()`);
        if (!rec) { recs[codec] = null; continue; }
        const rf = path.join(tmp, `rec.${ext}`); writeFileSync(rf, Buffer.from(rec, 'base64'));
        const pcm = spawnSync('ffmpeg', ['-v', 'error', '-i', rf, '-f', 'f32le', '-ac', '2', '-ar', '44100', 'pipe:1'], { maxBuffer: 1 << 28 }).stdout;
        const x = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 4));
        let s1 = 0, n1 = 0; for (let i = 0; i < Math.min(x.length, 88200); i++) { s1 += x[i] * x[i]; n1++; }
        recs[codec] = { ...loudness(rf), firstSecondDb: +(10 * Math.log10(s1 / Math.max(1, n1) + 1e-20)).toFixed(1) };
      }
      await page.evaluate('WS.audio.select("off")');
      console.log(`\n${f}`);
      console.log(`  duration: probed ${probed.toFixed(2)} s, decoded ${dec.duration.toFixed(2)} s (${dec.sr} Hz, ${dec.channels} ch, decode took ${dec.ms.toFixed(0)} ms)`);
      console.log(`  first second ${dec.first.toFixed(1)} dBFS rms, last second ${dec.last.toFixed(1)} dBFS rms, peak ${(20 * Math.log10(dec.peak)).toFixed(2)} dBFS, loudest sample in the first 50 ms ${(20 * Math.log10(dec.first50 + 1e-9)).toFixed(1)} dBFS`);
      console.log(`  the file itself:            ${input.lufs} LUFS  LRA ${input.lra}  true peak ${input.truePeak} dBTP`);
      console.log(`  x gain ${gainDb} dB (raw):         ${rawL.lufs} LUFS  LRA ${rawL.lra}  true peak ${rawL.truePeak} dBTP`);
      console.log(`  through the master chain:   ${fullL.lufs} LUFS  LRA ${fullL.lra}  true peak ${fullL.truePeak} dBTP  sample peak ${(20 * Math.log10(peakFull)).toFixed(2)} dBFS`);
      console.log(`  chain gain per 100 ms: mean ${(d.reduce((s, v) => s + v, 0) / d.length).toFixed(2)} dB, lowest ${Math.min(...d).toFixed(2)}, highest ${Math.max(...d).toFixed(2)}; fast movement (against a 3 s median): 95th percentile ${percentile(fast.map(Math.abs), 0.95).toFixed(2)} dB, largest ${Math.max(...fast.map(Math.abs)).toFixed(2)} dB; below -1.5 dB in ${(100 * d.filter((v) => v < -1.5).length / d.length).toFixed(1)}% of windows`);
      console.log(`  whole file encoded as in a film: Opus 128k ${coded.opus.lufs} LUFS / ${coded.opus.truePeak} dBTP, AAC 192k ${coded.aac.lufs} LUFS / ${coded.aac.truePeak} dBTP`);
      for (const [codec, r] of Object.entries(recs)) console.log(`  recorded live (${codec}, first 12 s):  ${r ? `${r.lufs} LUFS  true peak ${r.truePeak} dBTP  first second ${r.firstSecondDb} dBFS rms` : 'not supported by this Chrome'}`);
      rows.push({ file: f, probed, decoded: dec.duration, first: dec.first, input, raw: rawL, full: fullL, recs, pump95: percentile(fast.map(Math.abs), 0.95), tpFull: fullL.truePeak });
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  return rows;
}
const trackList = () => (opt('tracks') ? opt('tracks').split(',') : null);

async function main() {
  page = await openPage();
  const info = await page.evaluate('({ supported: WS.audio.supported, tracks: WS.audio.tracks.map((t) => t.id), errors: window.__ws.errors })');
  const ids = trackList() || info.tracks;
  const report = { seconds: SECONDS, seed: SEED, sampleRate: SR, tracks: {} };
  const o = (extra = {}) => ({ seconds: SECONDS, seed: SEED, sampleRate: SR, energy: 0.5, volume: VOLUME, ...extra });

  if (flag('seeds')) {
    for (const id of ids) {
      const twice = await page.evaluate(`window.__twice(${JSON.stringify(id)}, ${JSON.stringify(o({ seconds: 30 }))})`);
      const a = await page.evaluate(`window.__hash(${JSON.stringify(id)}, ${JSON.stringify(o({ seconds: 30 }))})`);
      const c = await page.evaluate(`window.__hash(${JSON.stringify(id)}, ${JSON.stringify(o({ seconds: 30, seed: SEED + 1 }))})`);
      const gap = 20 * Math.log10(Math.max(twice.maxDiff, 1e-12) / Math.max(twice.peak, 1e-12));
      const same = await renderPcm(id, o({ seconds: 30 })), other = await renderPcm(id, o({ seconds: 30, seed: SEED + 1 }));
      let num = 0, den = 0, dot = 0, ea = 0, eb = 0;
      for (let i = 0; i < same.L.length; i++) { const x = same.L[i], y = other.L[i]; num += (x - y) * (x - y); den += x * x; dot += x * y; ea += x * x; eb += y * y; }
      const deterministic = gap < -75;   // typically -110 to -129 dB; an occasional render differs by up to about -80 dB: float rounding, inaudible
      console.log(`${pad(id, 11)} same seed twice: ${twice.maxDiff === 0 ? 'bit-identical' : `largest difference ${gap.toFixed(0)} dB below the peak (float rounding of the node sums), ${(twice.identicalShare * 100).toFixed(0)}% of samples bit-identical`} -> ${deterministic ? 'deterministic' : 'NOT DETERMINISTIC'}   seed ${SEED} vs ${SEED + 1}: ${a === c ? 'IDENTICAL (bad)' : 'different'}  waveform correlation ${(dot / Math.sqrt(ea * eb)).toFixed(3)}  relative difference ${Math.sqrt(num / den).toFixed(2)}`);
      report.tracks[id] = { deterministic, differenceDb: +gap.toFixed(1), seedsDiffer: a !== c };
      if (!deterministic) process.exitCode = 1;
    }
  } else if (flag('energy')) {
    for (const id of ids) {
      const res = {};
      for (const e of [0.1, 0.9]) {
        const r = await renderPcm(id, o({ seconds: 60, energy: e }));
        const wav = path.join(OUT, `${id}-e${e}.wav`); writeWav(r.raw, r.sr, wav);
        const a = analyse(r.L, r.R, r.sr), ld = loudness(wav);
        res[e] = { lufs: ld.lufs, centroid: Math.round(mean(a.centroidHz)), onsets: a.onsetMeanPer10s, bands: a.bandsPct, above: +(a.bandsPct['upper-mid 2-6k'] + a.bandsPct['high 6-16k']).toFixed(1) };
      }
      console.log(`${pad(id, 11)} energy 0.1 -> 0.9:  loudness ${res[0.1].lufs} -> ${res[0.9].lufs} LUFS   centroid ${res[0.1].centroid} -> ${res[0.9].centroid} Hz   power above 2 kHz ${res[0.1].above}% -> ${res[0.9].above}%   onsets/10 s ${res[0.1].onsets} -> ${res[0.9].onsets}`);
      report.tracks[id] = res;
    }
  } else if (flag('calibrate')) {
    // loudness of every track over several seeds, and the trim that would bring the average to the target (-16 LUFS)
    const TARGET = +opt('target', -16), seeds = [SEED, SEED + 14, SEED + 92];
    for (const id of ids) {
      const trim = await page.evaluate(`WS.audio.get(${JSON.stringify(id)}).trim ?? 1`), runs = [];
      for (const seed of seeds) {
        const r = await renderPcm(id, o({ seconds: Math.min(SECONDS, 100), seed }));
        const wav = path.join(OUT, `${id}-cal.wav`); writeWav(r.raw, r.sr, wav);
        const ld = loudness(wav); runs.push(ld);
      }
      const lufs = 10 * Math.log10(mean(runs.map((r) => Math.pow(10, r.lufs / 10))));
      const tp = Math.max(...runs.map((r) => r.truePeak));
      console.log(`${pad(id, 11)} trim ${pad(trim, 6)} loudness ${runs.map((r) => r.lufs).join(' / ')} -> ${lufs.toFixed(1)} LUFS, true peak ${tp} dBTP   suggested trim ${(trim * Math.pow(10, (TARGET - lufs) / 20)).toFixed(3)}`);
    }
  } else if (flag('layers')) {
    // every voice kind of a track on its own, through the raw master (no dynamics): what each layer contributes
    for (const id of ids) {
      const kinds = await page.evaluate(`[...new Set(WS.audio.plan(${JSON.stringify(id)}, { seed: ${SEED}, seconds: 120 }).events.map((e) => e.kind))]`);
      console.log(`\n=== ${id}: layers (raw, unweighted by the master dynamics, ${Math.min(SECONDS, 90)} s)`);
      for (const kind of kinds) {
        const r = await renderPcm(id, o({ seconds: Math.min(SECONDS, 90), raw: true, solo: [kind] }));
        const wav = path.join(OUT, `${id}-solo-${kind}.wav`); writeWav(r.raw, r.sr, wav);
        const a = analyse(r.L, r.R, r.sr), ld = loudness(wav);
        const b = a.bandsPct;
        console.log(`${pad(kind, 10)} ${pad(ld.lufs + ' LUFS', 12)} peak ${pad(a.peakDb, 7)} centroid ${pad(Math.round(mean(a.centroidHz)), 5)} Hz  roughness ${pad(a.roughness.mean, 6)} sub ${b['sub 20-60']} bass ${b['bass 60-250']} lowmid ${b['low-mid 250-500']} mid ${b['mid 0.5-2k']} upper ${b['upper-mid 2-6k']} high ${b['high 6-16k']}`);
      }
    }
  } else if (flag('files')) {
    if (!flag('no-synthetic')) {
      const script = readFileSync(path.join(ROOT, 'test', 'browser', 'music-files.js'), 'utf8');
      report.files = await page.evaluate(script);
      printChecks(report.files.checks);
    }
    if (opt('mp3')) report.realFiles = await realFiles(path.resolve(opt('mp3')), +opt('gain', -4));
  } else if (flag('realtime')) {
    const script = readFileSync(path.join(ROOT, 'test', 'browser', 'music-realtime.js'), 'utf8');
    report.realtime = await page.evaluate(script);
    printChecks(report.realtime.checks);
    const { checks, ...numbers } = report.realtime;
    console.log('\n' + JSON.stringify(numbers));
  } else if (opt('excerpts')) {
    const dir = path.resolve(ROOT, opt('excerpts')); mkdirSync(dir, { recursive: true });
    for (const id of ids) {
      const r = await renderPcm(id, o({ seconds: 70, volume: 1 }));
      const wav = path.join(OUT, `${id}-excerpt.wav`); writeWav(r.raw, r.sr, wav);
      const cut = path.join(OUT, `${id}-cut.wav`);
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '25', '-t', '40', '-i', wav, '-af', 'afade=t=in:d=1.2,afade=t=out:st=37.5:d=2.5', '-c:a', 'pcm_s16le', cut]);
      const mp3 = path.join(dir, `${id}.mp3`);
      const enc = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', cut, '-c:a', 'libmp3lame', '-b:a', '128k', mp3]);
      if (enc.status !== 0) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', cut, '-c:a', 'aac', '-b:a', '128k', path.join(dir, `${id}.m4a`)]);
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', cut, '-lavfi', 'showspectrumpic=s=1400x520:legend=1:scale=log:fscale=log:color=intensity:start=40:stop=14000:drange=85:gain=2', '-frames:v', '1', path.join(dir, `${id}-spectrogram.png`)]);
      console.log(`excerpt ${id}: ${mp3}`);
    }
  } else {
    console.log('dissonance reference: ' + Object.entries(dissonanceReference()).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(' | '));
    for (const id of ids) {
      const t0 = Date.now();
      const r = await renderPcm(id, o());
      const wav = path.join(OUT, `${id}.wav`); writeWav(r.raw, r.sr, wav);
      pictures(wav, path.join(OUT, id));
      const a = analyse(r.L, r.R, r.sr), ld = loudness(wav);
      printTrack(id, a, ld);
      console.log(`offline render ${r.realtimeFactor}x faster than real time (about ${(100 / r.realtimeFactor).toFixed(0)}% of one core when played live)`);
      report.tracks[id] = { ...ld, ...a, ms: Date.now() - t0, realtimeFactor: r.realtimeFactor };
    }
    // are the tracks different from each other? cosine distance between their band vectors, and mean onset rates
    const names = Object.keys(report.tracks);
    if (names.length > 1) {
      console.log('\nband-vector cosine similarity between tracks (lower = more different):');
      console.log(pad('', 11) + names.map((n) => pad(n, 11)).join(''));
      for (const x of names) {
        console.log(pad(x, 11) + names.map((y) => {
          const u = report.tracks[x].bandVector, v = report.tracks[y].bandVector;
          let d = 0, a = 0, b = 0; for (let i = 0; i < u.length; i++) { d += Math.sqrt(u[i] * v[i]); a += u[i]; b += v[i]; }
          return pad((d / Math.sqrt(a * b)).toFixed(3), 11);
        }).join(''));
      }
    }
  }
  if (page.logs.length) console.log('\npage console:\n' + page.logs.slice(0, 30).join('\n'));
  const errors = await page.evaluate('window.__ws.errors.slice()');
  if (errors.length) { console.log('\nERRORS in the page:\n' + errors.join('\n')); process.exitCode = 1; }
  if (opt('json')) writeFileSync(path.resolve(ROOT, opt('json')), JSON.stringify(report, null, 2));
  await page.close();
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 200));
