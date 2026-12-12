#!/usr/bin/env node
// Checks the tiled export (src/gen/terrain/tiled.js) against the app's own cube bake, in headless Chrome via tools/shoot.mjs.
//
//   node test/browser/tiled-check.mjs                       (default suite: S=2048 and 4096 for terran, barren, badlands;
//                                                     S=6144 for terran; seam / tile-size test at 8192; planet textures
//                                                     at N=2048; TILED compiles)
//   node test/browser/tiled-check.mjs --only compare --sizes 2048 --types terran --seed 11
//   node test/browser/tiled-check.mjs --only planet [--size 2048] [--factors 2,8] [--tile 768] [--types terran,barren,ecumenopolis]
//   node test/browser/tiled-check.mjs --only seam | --only compile
//
// compare: the normal Baker bakes a cube at size S (Max quality, cubeSize S), then tiledExport runs at size S with the
//   cube bake's texture formats; every piece is compared with readPixels of the reference cube. Per map: max and mean
//   absolute difference and the fraction of texels differing by more than one LSB (8-bit maps in 8-bit steps, 16-bit maps
//   in their own 16-bit steps, HDR relative to the 6-bit mantissa of r11g11b10f), separately for texels within 8 of a face
//   edge, 8..63 from an edge, and the interior. Clouds, emissive and lights only up to S = 4096 (larger cube bakes
//   resample them to 4096).
// planet: tiledExport with planet = N / factor; every planet texture is compared with a CPU box average of the normal
//   Baker's cube bake at N (sRGB maps averaged in linear light, normals as vectors then renormalised), in 8-bit steps,
//   10-bit steps (normal), relative to the half-float precision of the cube bake (height) or to 1/32 (emissive).  Runs use
//   the cube bake's formats; the first type also runs with the float targets of a real export, without and with a full
//   emissive map.  Also checked: the texture set equals the cube bake's, every texel arrives exactly once, tiles arrive
//   one after the other with the full maps first, and invalid planet options are rejected.  A texture fails when more
//   than 1 in 100000 interior texels differ.  terran has geology, barren sky visibility, ecumenopolis (Classic) lights and its megacity plugin.
// seam: two tile sizes at N = 8192 over a window that straddles tile borders and a face edge; every map must be identical.
// compile: every terrestrial type compiles its TILED programs (sampler limit).
// Temporary files go to $SHOOT_TMP (or the OS temp folder). Exit code 1 when a hard check fails.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const only = opt('only', 'all');
const seed = +opt('seed', 11);
const sizes = opt('sizes', '2048,4096,6144').split(',').map(Number);
const types = opt('types', 'terran,barren,badlands').split(',');
// type~look picks a look; ecumenopolis is checked in its Classic look, the one that runs the megacity plugin
const planetTypes = opt('types', 'terran,barren,ecumenopolis~classic').split(',');
const planetSize = +opt('size', 2048);        // the reference cube bake keeps full-size soft maps only up to 4096
const factors = opt('factors', '2').split(',').map(Number);
const planetTile = +opt('tile', 768);         // not a divisor of the default size: the last tile of a row is narrower

// ------------------------------------------------------------------------------------------------ page side
// Runs inside the app page (classic scripts loaded); returns JSON.
async function pageCompare({ S, tile, maps, formats }) {
  const app = window.__ws.app, engine = app.engine, glu = engine.glu, gl = glu.gl, T = WS.gen.terrain;
  const held = engine.suspended;
  engine.suspended = true;
  const queue = new WS.core.gl.TaskQueue(glu);
  let pumping = true;
  const pump = () => { if (!pumping) return; queue.pump(); setTimeout(pump, 0); };
  const inst = engine.instance;
  const t0 = performance.now();
  const ref = new T.Baker({ glu, gl, queue, quality: Object.assign({}, WS.render.QUALITY.max, { cubeSize: S, previewSize: S }) }, app.spec, { params: inst.params });
  pump();
  await ref.ready;
  pumping = false;
  if (ref.error || !ref.done) throw new Error('reference bake failed: ' + (ref.error && ref.error.message));
  const refMs = Math.round(performance.now() - t0);
  const tex = ref.textures;
  const source = { 'albedo': tex.albedo, 'albedo:alpha': tex.albedo, 'material': tex.material, 'lights': tex.lights, 'clouds': tex.clouds,
    'ao': ref.bakeAO ? tex.ao : null, 'height': tex.height, 'normal:object': tex.normal, 'emissive': tex.emissive };
  const want = (maps || T.tiledMaps.filter((m) => !m.extra).map((m) => m.id).concat(ref.bakeAO ? ['ao'] : []))
    .filter((id) => source[id] && source[id].width === S);
  const copy = glu.screen(`
#include "cube"
uniform samplerCube uSrc; uniform int uFace; uniform float uFaceSize; uniform vec2 uOrigin;
out vec4 o;
void main() { o = textureLod(uSrc, cubeDir(uFace, (gl_FragCoord.xy + uOrigin) / uFaceSize), 0.0); }`, { name: 'check-copy' });
  await glu.compileAll([copy]);
  function readFloat(t, face, x, y, w, h) {
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t.handle);
    const mn = gl.getTexParameter(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER), mg = gl.getTexParameter(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const target = glu.texture2D({ width: w, height: h, format: 'rgba32f', filter: 'nearest' });
    glu.framebuffer([target]);
    glu.resetState();
    copy.use().set({ uSrc: t, uFace: face, uFaceSize: S, uOrigin: [x, y] });
    glu.drawFullscreen();
    const out = new Float32Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
    target.dispose();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t.handle);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, mn); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, mg);
    return out;
  }
  const BANDS = ['edge<8', 'edge8-63', 'interior'];
  const stats = {};
  const stat = (id) => stats[id] || (stats[id] = BANDS.map(() => ({ n: 0, max: 0, sum: 0, over: 0 })));
  let range = null, pieces = 0;
  const sink = async (p) => {
    pieces++;
    const t = source[p.map];
    if (!want.includes(p.map)) return;
    const { face, x, y, width: w, height: h, data } = p;
    const st = stat(p.map);
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const float = p.map === 'height' || p.map === 'normal:object' || p.map === 'emissive';
    const r = float ? readFloat(t, face, x, y, w, h) : glu.readBytes(t, { face, x, y, width: w, height: h });
    const f32 = p.map === 'emissive' ? new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4) : null;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const X = x + i, Y = y + j, k = j * w + i;
      const e = Math.min(X, Y, S - 1 - X, S - 1 - Y);
      const b = st[e < 8 ? 0 : e < 64 ? 1 : 2];
      let d = 0, over = false;
      if (p.map === 'albedo' || p.map === 'lights') { for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(data[k * 3 + c] - r[k * 4 + c])); over = d > 1; }
      else if (p.map === 'albedo:alpha') { d = Math.abs(data[k] - r[k * 4 + 3]); over = d > 1; }
      else if (p.map === 'ao') { d = Math.abs(data[k] - r[k * 4]); over = d > 1; }
      else if (p.map === 'material' || p.map === 'clouds') { for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(data[k * 4 + c] - r[k * 4 + c])); over = d > 1; }
      else if (p.map === 'height') { d = Math.abs(dv.getUint16(k * 2, false) - Math.round((r[k * 4] - range[0]) * 65535 / (range[1] - range[0]))); over = d > 1; }
      else if (p.map === 'normal:object') {
        const nx = r[k * 4] * 2 - 1, ny = r[k * 4 + 1] * 2 - 1, nz = r[k * 4 + 2] * 2 - 1, l = Math.hypot(nx, ny, nz) || 1, n = [nx, ny, nz];
        for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(dv.getUint16(k * 6 + c * 2, false) - Math.min(65535, Math.max(0, Math.round((n[c] / l * 0.5 + 0.5) * 65535)))));
        over = d > 1;
      } else if (p.map === 'emissive') {
        for (let c = 0; c < 3; c++) {
          const a = f32[k * 3 + c], q = r[k * 4 + c], dd = Math.abs(a - q);
          d = Math.max(d, dd);
          if (dd > Math.max(Math.abs(q), 1 / 4096) / 32) over = true;
        }
      }
      b.n++; b.sum += d; if (d > b.max) b.max = d; if (over) b.over++;
    }
  };
  const t1 = performance.now();
  const manifest = await T.tiledExport(app, { size: S, tile, maps: want, formats, onPlan: async (plan) => { range = (plan.maps.find((m) => m.id === 'height') || {}).range; }, sink });
  const tiledMs = Math.round(performance.now() - t1);
  ref.dispose();
  engine.suspended = held;
  const out = {};
  for (const id of want) {
    out[id] = {};
    stat(id).forEach((b, i) => { out[id][BANDS[i]] = { texels: b.n, max: +b.max.toPrecision(4), mean: +(b.sum / Math.max(1, b.n)).toPrecision(4), over1: +(b.over / Math.max(1, b.n)).toPrecision(4) }; });
  }
  const units = { 'albedo': '8-bit', 'albedo:alpha': '8-bit', 'material': '8-bit', 'lights': '8-bit', 'clouds': '8-bit', 'ao': '8-bit', 'height': '16-bit', 'normal:object': '16-bit', 'emissive': 'linear (over1: > 1/32 relative)' };
  return { S, tile, formats: formats || 'float', type: app.type, seed: app.seed, ao: !!ref.bakeAO, geology: !!ref.geology, refMs, tiledMs, pieces,
    msPerTile: manifest.msPerTile, tiles: manifest.tiles, windows: manifest.windows, timings: manifest.timings, clipped: manifest.clipped, units, maps: out };
}

async function pagePlanet({ N, P, tile, maps, formats }) {
  const app = window.__ws.app, engine = app.engine, glu = engine.glu, gl = glu.gl, T = WS.gen.terrain;
  const held = engine.suspended;
  engine.suspended = true;
  const queue = new WS.core.gl.TaskQueue(glu);
  let pumping = true;
  const pump = () => { if (!pumping) return; queue.pump(); setTimeout(pump, 0); };
  const t0 = performance.now();
  const ref = new T.Baker({ glu, gl, queue, quality: Object.assign({}, WS.render.QUALITY.max, { cubeSize: N, previewSize: N }) }, app.spec, { params: engine.instance.params });
  pump();
  await ref.ready;
  pumping = false;
  if (ref.error || !ref.done) throw new Error('reference bake failed: ' + (ref.error && ref.error.message));
  const refMs = Math.round(performance.now() - t0);
  const tex = ref.textures, f = N / P;
  const expected = Object.keys(tex).filter((k) => tex[k] && tex[k].width > 1).sort();
  const copy = glu.screen(`
#include "cube"
uniform samplerCube uSrc; uniform int uFace; uniform float uFaceSize; uniform vec2 uOrigin;
out vec4 o;
void main() { o = textureLod(uSrc, cubeDir(uFace, (gl_FragCoord.xy + uOrigin) / uFaceSize), 0.0); }`, { name: 'check-copy' });
  await glu.compileAll([copy]);
  function readFloat(t, face, x, y, w, h) {
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t.handle);
    const mn = gl.getTexParameter(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER), mg = gl.getTexParameter(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const target = glu.texture2D({ width: w, height: h, format: 'rgba32f', filter: 'nearest' });
    glu.framebuffer([target]);
    glu.resetState();
    copy.use().set({ uSrc: t, uFace: face, uFaceSize: N, uOrigin: [x, y] });
    glu.drawFullscreen();
    const out = new Float32Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
    target.dispose();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t.handle);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, mn); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, mg);
    return out;
  }
  const toLinear = Float64Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const toSRGB = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  const BANDS = ['edge<8', 'edge8-63', 'interior'];
  const stats = {}, covered = {}, problems = [];
  let plan = null, current = null, order = [];
  const seenTiles = new Set();
  const sink = async (p) => {
    // order: all pieces of a tile before the next one, the full maps first, planet textures in the plan's order
    const planetPiece = p.map.startsWith('planet:');
    const scale = planetPiece ? f : 1;
    const key = `${p.face},${p.x * scale},${p.y * scale}`;
    if (key !== current) {
      if (seenTiles.has(key)) problems.push(`tile ${key} delivered in two parts`);
      if (current !== null) checkOrder();
      seenTiles.add(key); current = key; order = [];
    }
    order.push(p.map);
    if (!planetPiece) return;
    const name = p.map.slice(7), def = plan.planet.textures.find((x) => x.name === name);
    if (!def) { problems.push('piece of an unplanned texture ' + name); return; }
    const { face, x, y, width: w, height: h, data } = p;
    if (data.byteLength !== w * h * def.bytesPerPixel) { problems.push(`${name}: ${data.byteLength} bytes for ${w}x${h}`); return; }
    const t = tex[name];
    if (!t || t.width !== N) { problems.push(`${name}: no full-size reference texture`); return; }
    const float = name === 'height' || name === 'normal' || name === 'emissive';
    const W = w * f, H = h * f;
    const r = float ? readFloat(t, face, x * f, y * f, W, H) : glu.readBytes(t, { face, x: x * f, y: y * f, width: W, height: H });
    const st = stats[name] || (stats[name] = { bands: BANDS.map(() => ({ n: 0, max: 0, sum: 0, over: 0 })), nonzero: 0, n: 0 });
    const mask = covered[name] || (covered[name] = new Uint8Array(6 * P * P));
    const buf = data.slice().buffer;
    const f32 = name === 'height' || name === 'emissive' ? new Float32Array(buf) : null;
    const u32 = name === 'normal' ? new Uint32Array(buf) : null;
    const srgb = def.format === 'srgb8a8';
    const sum = new Float64Array(4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const X = x + i, Y = y + j, k = j * w + i;
      const m = (face * P + Y) * P + X;
      if (mask[m]) problems.push(`${name}: texel ${face},${X},${Y} delivered twice`);
      mask[m] = 1;
      sum.fill(0);
      let magnitude = 0;
      for (let v = 0; v < f; v++) for (let u = 0; u < f; u++) {
        const s = ((j * f + v) * W + i * f + u) * 4;
        if (name === 'normal') for (let c = 0; c < 3; c++) sum[c] += r[s + c] * 2 - 1;
        else if (srgb) { for (let c = 0; c < 3; c++) sum[c] += toLinear[r[s + c]]; sum[3] += r[s + 3]; }
        else for (let c = 0; c < 4; c++) sum[c] += r[s + c];
        magnitude += Math.abs(r[s]);
      }
      for (let c = 0; c < 4; c++) sum[c] /= f * f;
      let d = 0, over = false, nonzero = false;
      if (name === 'height') {
        d = Math.abs(f32[k] - sum[0]); nonzero = sum[0] !== 0;
        // against float targets the difference is the cube bake's own conversion to half float: up to one step
        over = !(d <= Math.max(1e-5, magnitude / (f * f) / (formats ? 2048 : 1024)));
      } else if (name === 'emissive') {
        for (let c = 0; c < 3; c++) {
          const dd = Math.abs(f32[k * 3 + c] - sum[c]);
          d = Math.max(d, dd); if (sum[c] > 0) nonzero = true;
          if (!(dd <= Math.max(Math.abs(sum[c]), 1 / 4096) / 32)) over = true;
        }
      } else if (name === 'normal') {
        const l = Math.hypot(sum[0], sum[1], sum[2]) || 1, q = u32[k];
        for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(((q >>> (10 * c)) & 1023) - Math.round((sum[c] / l * 0.5 + 0.5) * 1023)));
        if ((q >>> 30) !== 3) problems.push('normal: alpha bits are not 3');
        nonzero = true; over = d > 1;
      } else {
        const ch = def.bytesPerPixel;
        for (let c = 0; c < ch; c++) {
          const want = Math.round(srgb && c < 3 ? toSRGB(sum[c]) * 255 : sum[c]);
          d = Math.max(d, Math.abs(data[k * ch + c] - want));
          if (want !== 0 && (c < 3 || !srgb)) nonzero = true;
        }
        over = d > 1;
      }
      const e = Math.min(X * f, Y * f, N - (X + 1) * f, N - (Y + 1) * f);
      const b = st.bands[e < 8 ? 0 : e < 64 ? 1 : 2];
      b.n++; b.sum += d; if (d > b.max) b.max = d; if (over) b.over++;
      st.n++; if (nonzero) st.nonzero++;
    }
  };
  function checkOrder() {
    const want = (maps || []).concat(plan.planet.textures.map((d) => 'planet:' + d.name));
    if (order.join() !== want.join()) problems.push(`tile ${current}: pieces ${order.join()} instead of ${want.join()}`);
  }
  const t1 = performance.now();
  const manifest = await T.tiledExport(app, { size: N, tile, planet: P, maps, formats, onPlan: async (x) => { plan = x; }, sink });
  const tiledMs = Math.round(performance.now() - t1);
  checkOrder();
  const planned = plan.planet.textures.map((d) => d.name).sort();
  if (planned.join() !== expected.join()) problems.push(`textures ${planned.join()} but the cube bake has ${expected.join()}`);
  for (const d of plan.planet.textures) {
    if (tex[d.name] && tex[d.name].format !== d.format) problems.push(`${d.name}: format ${d.format}, cube bake ${tex[d.name].format}`);
    let n = 0;
    if (covered[d.name]) for (const v of covered[d.name]) n += v;
    if (n !== 6 * P * P) problems.push(`${d.name}: ${n} of ${6 * P * P} texels delivered`);
  }
  if (plan.planet.size !== P) problems.push('plan.planet.size ' + plan.planet.size);
  for (const k of ['seaLevel', 'landFraction', 'meanTemperature', 'riverSegments']) {
    if (plan.planet.info[k] !== ref.info[k]) problems.push(`info.${k} ${plan.planet.info[k]}, cube bake ${ref.info[k]}`);
  }
  // invalid requests must be rejected before any work
  const bad = [{ planet: 300 }, { planet: 128 }, { planet: 8192 }, { planet: P, size: N + 1 }, { planet: P, tile: tile + 1 },
    { planet: P, faces: [0, 1] }, { planet: P, window: { x: 0, y: 0, width: N, height: N } }, { planet: undefined, maps: [] }];
  for (const b of bad) {
    let rejected = false;
    try { await T.tiledExport(app, Object.assign({ size: N, tile, maps: [], onPlan: () => { throw new Error('accepted'); } }, b)); }
    catch (e) { rejected = /^tiledExport:/.test(e.message); }
    if (!rejected) problems.push('accepted invalid options ' + JSON.stringify(b));
  }
  ref.dispose();
  engine.suspended = held;
  const out = {};
  for (const [name, st] of Object.entries(stats)) {
    out[name] = { nonzero: +(st.nonzero / st.n).toPrecision(3) };
    st.bands.forEach((b, i) => { out[name][BANDS[i]] = { texels: b.n, max: +b.max.toPrecision(4), mean: +(b.sum / Math.max(1, b.n)).toPrecision(4), over1: +(b.over / Math.max(1, b.n)).toPrecision(4) }; });
  }
  return { planet: P, N, tile, formats: formats || 'float', type: app.type, seed: app.seed, ao: !!ref.bakeAO, geology: !!ref.geology, refMs, tiledMs, fullMaps: maps,
    tiles: manifest.tiles, msPerTile: manifest.msPerTile, problems: [...new Set(problems)].slice(0, 20), maps: out };
}

async function pageSeam({ N, tiles, window: win, face, maps }) {
  const app = window.__ws.app, T = WS.gen.terrain;
  const runs = [];
  for (const tile of tiles) {
    const store = {};
    const t0 = performance.now();
    const manifest = await T.tiledExport(app, { size: N, tile, maps, faces: [face], window: win, sink: async (p) => {
      const m = T.tiledMaps.find((x) => x.id === p.map), bpp = m.channels * (m.kind === 'hdr' ? 4 : m.depth / 8);
      const buf = store[p.map] || (store[p.map] = new Uint8Array(win.width * win.height * bpp));
      for (let j = 0; j < p.height; j++) buf.set(p.data.subarray(j * p.width * bpp, (j + 1) * p.width * bpp), ((p.y + j) * win.width + p.x) * bpp);
    } });
    runs.push({ tile, store, manifest, ms: Math.round(performance.now() - t0) });
  }
  const out = {};
  for (const id of Object.keys(runs[0].store)) {
    const a = runs[0].store[id], b = runs[1].store[id];
    let bytes = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) bytes++;
    out[id] = { bytes: a.length, differing: bytes };
  }
  return { N, face, window: win, tiles, maps: out, runs: runs.map((r) => ({ tile: r.tile, ms: r.ms, msPerTile: r.manifest.msPerTile, tiles: r.manifest.tiles, windows: r.manifest.windows, clipped: r.manifest.clipped })) };
}

async function pageCompile() {
  const glu = window.__ws.app.engine.glu, out = {};
  // every terrestrial type, in each of its looks too (Classic where a type has its own default): looks add features
  for (const t of WS.gen.TYPES.filter((x) => x.family === 'terrestrial')) {
    const list = WS.gen.lookOptions(t.id).map(([v]) => v).filter((v) => v !== 'default');
    for (const look of [null, ...list]) {
      const id = look ? `${t.id}~${look}` : t.id;
      try {
        const units = await WS.gen.terrain.tiledCompile(glu, WS.gen.createSpec(t.id, 1, look ? { look } : {}));
        out[id] = { ok: true, maxUnits: Math.max(...Object.values(units)), surface: units.surface };
      } catch (e) { out[id] = { ok: false, error: String(e.message || e).slice(0, 400) }; }
    }
  }
  return { limit: glu.maxTextureUnits, types: out };
}

// ------------------------------------------------------------------------------------------------ node side
const jobs = [];
const job = (cell, fn, a, timeout = 180000) => jobs.push({
  url: `index.html?${((type, look) => `type=${type}${look ? `&o=${encodeURIComponent(JSON.stringify({ look }))}` : ''}`)(...cell.split('~'))}&seed=${seed}&q=low&shot=1&ui=0`, timeout,
  evalAfter: `(${fn.toString()})(${JSON.stringify(a)}).then((r) => r, (e) => ({ error: String((e && e.stack) || e) }))`,
});
if (only === 'all' || only === 'compare') {
  for (const S of sizes) for (const type of (S > 4096 ? ['terran'] : types)) {
    if (S > 4096 && only === 'all' && type !== 'terran') continue;
    job(type, pageCompare, { S, tile: S <= 2048 ? S / 2 : 2048, formats: 'app' });
  }
  if (only === 'all') job('terran', pageCompare, { S: 2048, tile: 1024, maps: ['height', 'normal:object', 'emissive'] });   // float targets
}
if (only === 'all' || only === 'planet') {
  planetTypes.forEach((type, i) => {
    // the first type also asks for a full map, which must arrive before the planet pieces of its tile
    for (const k of factors) {
      const run = (maps, formats) => job(type, pagePlanet, { N: planetSize, P: planetSize / k, tile: planetTile, maps, formats }, 600000);
      run(i ? [] : ['albedo'], 'app');
      if (!i) { run([]); run(['emissive']); }
    }
  });
}
if (only === 'all' || only === 'seam') {
  job('terran', pageSeam, { N: 8192, tiles: [256, 384], face: 0, window: { x: 7424, y: 3968, width: 768, height: 640 },
    maps: ['albedo', 'albedo:alpha', 'height', 'normal:object', 'material', 'emissive', 'lights', 'clouds', 'ao'] });
}
if (only === 'all' || only === 'compile') job('terran', pageCompile, {});

const tmp = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'tiled-check-'));
const batch = path.join(tmp, 'jobs.json'), report = path.join(tmp, 'report.json');
writeFileSync(batch, JSON.stringify(jobs));
const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/shoot.mjs'), '--batch', batch, '--report', report, '--keep-going'],
  { stdio: ['ignore', 'pipe', 'inherit'], env: process.env, maxBuffer: 1 << 28 });
const results = JSON.parse(readFileSync(report, 'utf8'));
rmSync(tmp, { recursive: true, force: true });

let failed = false;
const fmt = (v) => ' ' + String(v).padStart(11);
for (const r of results) {
  const v = r.result;
  if (!r.ok || !v || v.error) { failed = true; console.log(`FAIL ${r.url}: ${r.error || (v && v.error) || 'no result'}`); if (r.logs?.length) console.log(r.logs.join('\n')); continue; }
  if (v.planet) {
    console.log(`\n== planet ${v.type} seed ${v.seed} N=${v.N} planet=${v.planet} tile=${v.tile} formats=${v.formats} full maps ${JSON.stringify(v.fullMaps)} ao=${v.ao} geology=${v.geology}  reference ${v.refMs} ms, tiled ${v.tiledMs} ms (${v.tiles} tiles, ${v.msPerTile} ms/tile)`);
    console.log(`${'texture'.padEnd(14)}${'band'.padEnd(10)}${fmt('max')}${fmt('mean')}${fmt('frac>1LSB')}  units`);
    const units = { height: `terrain units (frac: > ${v.formats === 'float' ? 'one' : 'half a'} half-float step)`, normal: '10-bit', emissive: 'linear (frac: > 1/32 relative)' };
    for (const [id, t] of Object.entries(v.maps)) for (const [band, s] of Object.entries(t)) {
      if (band === 'nonzero') continue;
      console.log(`${id.padEnd(14)}${band.padEnd(10)}${fmt(s.max)}${fmt(s.mean)}${fmt(s.over1)}  ${units[id] || '8-bit'}, nonzero ${t.nonzero}`);
      if (band === 'interior' && s.over1 > 1e-5) { failed = true; console.log(`FAIL ${id}: ${s.over1} of the interior texels differ`); }
    }
    for (const p of v.problems) { failed = true; console.log(`FAIL ${p}`); }
  } else if (v.S) {
    console.log(`\n== compare ${v.type} seed ${v.seed} S=${v.S} tile=${v.tile} formats=${v.formats} ao=${v.ao} geology=${v.geology}  reference ${v.refMs} ms, tiled ${v.tiledMs} ms (${v.tiles} tiles, ${v.msPerTile} ms/tile, windows ${JSON.stringify(v.windows)}), clipped ${JSON.stringify(v.clipped)}`);
    console.log(`${'map'.padEnd(14)}${'band'.padEnd(10)}${fmt('max')}${fmt('mean')}${fmt('frac>1LSB')}  units`);
    for (const [id, bands] of Object.entries(v.maps)) for (const [band, s] of Object.entries(bands)) {
      console.log(`${id.padEnd(14)}${band.padEnd(10)}${fmt(s.max)}${fmt(s.mean)}${fmt(s.over1)}  ${v.units[id]}`);
      // away from the face edges only isolated threshold texels may differ (float targets differ by quantisation)
      if (v.formats === 'app' && band === 'interior' && s.over1 > 1e-3) { failed = true; console.log(`FAIL ${id}: ${s.over1} of the interior texels differ`); }
    }
  } else if (v.N) {
    console.log(`\n== seam N=${v.N} face ${v.face} window ${JSON.stringify(v.window)} tiles ${v.tiles.join(' vs ')}  ${JSON.stringify(v.runs)}`);
    for (const [id, s] of Object.entries(v.maps)) {
      console.log(`${id.padEnd(14)} differing bytes ${s.differing} of ${s.bytes}`);
      if (s.differing) failed = true;
    }
  } else if (v.types) {
    const bad = Object.entries(v.types).filter(([, s]) => !s.ok);
    console.log(`\n== TILED compile: ${Object.keys(v.types).length} terrestrial types, sampler limit ${v.limit}, max units used ${Math.max(...Object.values(v.types).filter((s) => s.ok).map((s) => s.maxUnits))}, failures ${bad.length}`);
    for (const [id, s] of bad) console.log(`  ${id}: ${s.error}`);
    if (bad.length) failed = true;
  }
}
process.exitCode = failed || run.status ? 1 : 0;
