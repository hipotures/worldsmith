#!/usr/bin/env node
// Round-trip check for the .planet reader and the app's baked path (headless Chrome via tools/shoot.mjs).
//
//   node test/browser/baked-check.mjs
//   node test/browser/baked-check.mjs --types terran,barren --seed 11 --p 512
//
// In the page: a normal Baker bakes a cube at P (Max quality, hydroSize 768), every level-0 face is read back and
// deflated into a .planet Blob in memory, WS.app.openBaked(blob) opens it, and the published cube maps are read back
// again and compared byte for byte. A non-zero `differing` count is a failure.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const types = opt('types', 'terran').split(',');
const seed = +opt('seed', 11);
const P = +opt('p', 512);

// ------------------------------------------------------------------------------------------------ page side
// Runs inside the app page (classic scripts loaded); returns JSON.
async function pageCheck({ type, seed, P }) {
  const app = window.__ws.app, engine = app.engine, glu = engine.glu, gl = glu.gl, T = WS.gen.terrain;
  if (!T.baked || !app.openBaked) throw new Error('The baked planet reader is not loaded');
  if (app.type !== type || app.seed !== seed) throw new Error(`Page is ${app.type}/${app.seed}, expected ${type}/${seed}`);
  const held = engine.suspended;
  engine.suspended = true;
  const queue = new WS.core.gl.TaskQueue(glu);
  let pumping = true;
  const pump = () => { if (!pumping) return; queue.pump(); setTimeout(pump, 0); };
  const t0 = performance.now();
  const ref = new T.Baker({ glu, gl, queue, quality: Object.assign({}, WS.render.QUALITY.max, { cubeSize: P, previewSize: P, hydroSize: 768 }) }, app.spec, { params: engine.instance.params });
  pump();
  await ref.ready;
  pumping = false;
  if (ref.error || !ref.done) throw new Error('reference bake failed: ' + (ref.error && ref.error.message));
  engine.suspended = held;
  const refMs = Math.round(performance.now() - t0);

  /** level 0 of one cube face: Float32 RGBA for float/packed maps, Uint8 RGBA for byte maps */
  function read(tex, face) {
    return (tex.format === 'r16f' || tex.format === 'r11g11b10f' || tex.format === 'rgb10a2')
      ? glu.readFloat(tex, { face, width: P, height: P })
      : glu.readBytes(tex, { face, width: P, height: P });
  }
  /** encode the read-back pixels exactly as the .planet contract specifies */
  function encode(format, px) {
    const n = P * P;
    if (format === 'r16f') {
      const out = new Uint8Array(n * 4), v = new DataView(out.buffer);
      for (let i = 0; i < n; i++) v.setFloat32(i * 4, px[i * 4], true);
      return out;
    }
    if (format === 'r11g11b10f') {
      const out = new Uint8Array(n * 12), v = new DataView(out.buffer);
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) v.setFloat32(i * 12 + c * 4, px[i * 4 + c], true);
      return out;
    }
    if (format === 'rgb10a2') {
      const out = new Uint8Array(n * 4), v = new DataView(out.buffer);
      for (let i = 0; i < n; i++) {
        const r = Math.round(px[i * 4] * 1023), g = Math.round(px[i * 4 + 1] * 1023), b = Math.round(px[i * 4 + 2] * 1023);
        v.setUint32(i * 4, (r & 1023) | ((g & 1023) << 10) | ((b & 1023) << 20) | (3 << 30), true);
      }
      return out;
    }
    if (format === 'r8') {
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = px[i * 4];
      return out;
    }
    const out = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = px[i * 4 + c];
    return out;
  }
  async function deflate(bytes) {
    const stream = new CompressionStream('deflate');
    const drained = new Response(stream.readable).arrayBuffer();
    const writer = stream.writable.getWriter();
    await writer.write(bytes);
    await writer.close();
    return new Uint8Array(await drained);
  }

  const specs = [];
  for (const [name, [format, bytesPerPixel]] of Object.entries(T.bakedFormats)) {
    const tex = ref.textures[name];
    if (tex && !tex.disposed && tex.width === P) specs.push({ name, format, bytesPerPixel, tex });
  }
  if (!specs.length) throw new Error('the reference bake published no maps');
  const magic = new TextEncoder().encode('WSPLANET');
  const parts = [magic];
  let cursor = magic.length;
  const headers = [];
  for (const item of specs) {
    const faces = [];
    for (let f = 0; f < 6; f++) {
      const comp = await deflate(encode(item.format, read(item.tex, f)));
      faces.push({ offset: cursor, length: comp.length });
      parts.push(comp);
      cursor += comp.length;
    }
    headers.push({ name: item.name, format: item.format, bytesPerPixel: item.bytesPerPixel, faces });
  }
  const header = {
    version: 1, type: app.type, seed: app.seed, overrides: {}, spec: JSON.parse(JSON.stringify(app.spec)),
    size: P, bakeSize: P, info: JSON.parse(JSON.stringify(ref.info)), textures: headers,
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, json.length, true);
  parts.push(json, length, magic);
  const blob = new Blob(parts);
  const fileMs = Math.round(performance.now() - t0) - refMs;
  await app.openBaked(blob);

  let published = null;
  for (let i = 0; i < 3000; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const inst = engine.instance;
    if (window.__ws.fatal) throw new Error('fatal: ' + window.__ws.fatal);
    if (inst && inst.baker?.bakedSource && !engine.pending && inst.isComplete()) { published = inst; break; }
  }
  if (!published) throw new Error('the baked world did not become complete');
  const out = published.baker.textures;
  const report = {}, openMs = Math.round(performance.now() - t0) - refMs - fileMs;
  let differing = 0, totalBytes = 0;
  for (const item of specs) {
    const dst = out[item.name];
    if (!dst || dst.width !== P) { report[item.name] = { error: 'missing or wrong size' }; differing++; continue; }
    let diff = 0, n = 0;
    for (let f = 0; f < 6; f++) {
      const a = read(item.tex, f), b = read(dst, f);
      n += a.length;
      if (a.length !== b.length) { diff += Math.max(a.length, b.length); continue; }
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    }
    report[item.name] = { format: item.format, bytes: n, differing: diff };
    differing += diff;
    totalBytes += n;
  }
  ref.dispose();
  return { type, seed, P, fileBytes: blob.size, refMs, fileMs, openMs, maps: specs.map((s) => s.name), totalBytes, differing, report };
}

// ------------------------------------------------------------------------------------------------ node side
const jobs = types.map((type) => ({
  url: `index.html?type=${type}&seed=${seed}&q=high&shot=1&ui=0`, timeout: 240000,
  evalAfter: `(${pageCheck.toString()})(${JSON.stringify({ type, seed, P })}).then((r) => r, (e) => ({ error: String((e && e.stack) || e) }))`,
}));
const tmp = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'baked-check-'));
const batch = path.join(tmp, 'jobs.json'), report = path.join(tmp, 'report.json');
writeFileSync(batch, JSON.stringify(jobs));
const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/shoot.mjs'), '--batch', batch, '--report', report, '--keep-going'],
  { stdio: ['ignore', 'pipe', 'inherit'], env: process.env, maxBuffer: 1 << 28 });
const results = JSON.parse(readFileSync(report, 'utf8'));
rmSync(tmp, { recursive: true, force: true });

let failed = false;
for (const r of results) {
  const v = r.result;
  if (!r.ok || !v || v.error) { failed = true; console.log(`FAIL ${r.url}: ${r.error || (v && v.error) || 'no result'}`); if (r.logs?.length) console.log(r.logs.join('\n')); continue; }
  console.log(`\n== ${v.type} seed ${v.seed} P=${v.P}: ${v.maps.join(', ')}  file ${(v.fileBytes / 1048576).toFixed(1)} MB, bake ${v.refMs} ms, build ${v.fileMs} ms, open ${v.openMs} ms`);
  for (const [name, s] of Object.entries(v.report)) {
    console.log(`${name.padEnd(11)} ${String(s.bytes ?? 0).padStart(10)} bytes  differing ${s.differing ?? s.error}`);
    if (s.differing) failed = true;
  }
  console.log(`total ${v.totalBytes} bytes, ${v.differing} differing`);
  if (v.differing) failed = true;
}
process.exitCode = failed || run.status ? 1 : 0;
