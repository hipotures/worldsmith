#!/usr/bin/env node
// Headless tiled cube-map baker (zero dependencies, Node >= 22).
//
//   node tools/bake-maps.mjs --type terran --seed 11 --size 32768 [--tile 4096] [--maps albedo,height]
//          [--faces px,nx] [--window x,y,w,h] [--out dist/maps/terran-11-32768]
//          [--overrides '<json>'] [--level 3] [--force] [--timeout minutes] [--no-preview]
//          [--planet 4096] [--no-maps]
//   node tools/bake-maps.mjs --world <world file or spec saved by the app> --size 32768 [...]
//   node tools/bake-maps.mjs --preview-only <output dir of an earlier export>
//
// The page does the GPU work (WS.gen.terrain.tiledExport), this tool provides the sink: a local HTTP server
// whose writers stream one row of tiles at a time into PNG / Radiance HDR files. No whole face is ever held
// in memory. tools/preview.mjs turns the pieces into the images in <out>/preview/ on the way.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync,
  rmSync, statSync, statfsSync, createWriteStream, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Writable } from 'node:stream';
import { createDeflate, crc32 } from 'node:zlib';
import { PreviewBuilder, previewExport } from './preview.mjs';
import { PlanetWriter, checkPlanetSize } from './planet-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
const CHANNEL_COLOR = { 1: 0, 2: 4, 3: 2, 4: 6 };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

// --------------------------------------------------------------------------------------------- helpers
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class HTTPError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (message) => { throw new HTTPError(400, message); };
const int = (v) => Number.isSafeInteger(+v) ? +v : NaN;
const isInt = (v) => Number.isSafeInteger(v);

/** Node's `stream.write` with backpressure; rejects on stream errors. */
function writeAll(stream, buf) {
  if (!stream.write(buf)) return new Promise((resolve, reject) => {
    const cleanup = () => { stream.off('drain', onDrain); stream.off('error', onError); };
    const onDrain = () => { cleanup(); resolve(); };
    const onError = (e) => { cleanup(); reject(e); };
    stream.once('drain', onDrain);
    stream.once('error', onError);
  });
  return Promise.resolve();
}

/** PNG chunk: length + type + data + CRC(type || data) (zlib.crc32 is built into Node 22+). */
function pngChunk(type, data) {
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])) >>> 0, 8 + data.length);
  return out;
}

// --------------------------------------------------------------------------------------------- writers
/**
 * Streaming PNG. `data` handed to write() is a whole row of tiles: an integer number of full-width
 * scanlines, samples in file order (16-bit samples BIG-ENDIAN). Filter type 2 (Up) is used for every
 * scanline; the first one subtracts a zero row. Compressed output becomes many IDAT chunks.
 */
export class PNGWriter {
  constructor({ width, height, channels = 3, depth = 8, srgb = false, level = 6, stream }) {
    if (!isInt(width) || width <= 0 || !isInt(height) || height <= 0) throw new Error('PNG needs positive integer dimensions');
    if (!(channels in CHANNEL_COLOR)) throw new Error(`Unsupported PNG channel count: ${channels}`);
    if (depth !== 8 && depth !== 16) throw new Error(`Unsupported PNG depth: ${depth}`);
    if (!stream || typeof stream.write !== 'function') throw new Error('PNGWriter needs a writable stream');
    this.width = width; this.height = height; this.channels = channels; this.depth = depth;
    this.stride = width * channels * (depth / 8);
    this.rows = 0;
    this.previous = Buffer.alloc(this.stride); // zero row: valid "up" for the first scanline
    this.stream = stream;
    this.error = null;
    stream.on('error', (e) => { this.error = this.error || e; });

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = depth;
    ihdr[9] = CHANNEL_COLOR[channels];
    this.deflate = createDeflate({ level });
    this.deflate.on('error', (e) => { this.error = this.error || e; });
    this.ready = (async () => {
      await writeAll(stream, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      await writeAll(stream, pngChunk('IHDR', ihdr));
      if (srgb) await writeAll(stream, pngChunk('sRGB', Buffer.from([0])));
    })();
    this.ready.catch((e) => { this.error = this.error || e; });
    this.pump = (async () => {
      for await (const piece of this.deflate) {
        await this.ready;
        await writeAll(stream, pngChunk('IDAT', piece));
      }
    })();
    this.pump.catch((e) => { this.error = this.error || e; });
  }

  async write(data) {
    await this.ready;
    if (this.error) throw this.error;
    const n = data.length / this.stride;
    if (!Number.isInteger(n) || n < 1) throw new Error(`PNG row data (${data.length} bytes) is not a whole number of ${this.stride}-byte rows`);
    const out = Buffer.allocUnsafe(n * (this.stride + 1));
    for (let y = 0; y < n; y++) {
      const s = y * this.stride, d = y * (this.stride + 1) + 1;
      out[d - 1] = 2; // Up
      const up = y ? data.subarray(s - this.stride, s) : this.previous;
      for (let x = 0; x < this.stride; x++) out[d + x] = (data[s + x] - up[x]) & 255;
    }
    this.previous = Buffer.from(data.subarray((n - 1) * this.stride, n * this.stride));
    this.rows += n;
    await writeAll(this.deflate, out);
    if (this.error) throw this.error;
  }

  async finish() {
    await this.ready;
    if (this.rows !== this.height) throw new Error(`PNG got ${this.rows} of ${this.height} rows`);
    await new Promise((resolve, reject) => {
      this.deflate.once('error', reject);
      this.deflate.end(resolve);
    });
    await this.pump;
    if (this.error) throw this.error;
    await writeAll(this.stream, pngChunk('IEND', Buffer.alloc(0)));
    this.closed = new Promise((resolve, reject) => {
      const onError = (e) => { cleanup(); reject(e); };
      const cleanup = () => this.stream.off('error', onError);
      this.stream.once('error', onError);
      this.stream.end(() => { cleanup(); resolve(); });
    });
    await this.closed;
    if (this.error) throw this.error;
  }

  abort() {
    try { this.deflate.destroy(); } catch {}
    try { this.stream.destroy(); } catch {}
  }
}

/** Streaming Radiance HDR (flat RGBE scanlines) from tightly packed little-endian float32 RGB rows. */
export class HDRWriter {
  constructor({ width, height, comment = 'Worldsmith', stream }) {
    if (!isInt(width) || width <= 0 || !isInt(height) || height <= 0) throw new Error('HDR needs positive integer dimensions');
    if (!stream || typeof stream.write !== 'function') throw new Error('HDRWriter needs a writable stream');
    this.width = width; this.height = height; this.rows = 0; this.stream = stream; this.error = null;
    stream.on('error', (e) => { this.error = this.error || e; });
    const safe = String(comment).replace(/[\r\n]+/g, ' ').replace(/[^\x20-\x7e]/g, '?');
    const header = `#?RADIANCE\n# ${safe}\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`;
    this.ready = writeAll(stream, Buffer.from(header, 'latin1'));
    this.ready.catch((e) => { this.error = this.error || e; });
  }

  static rgbe(r, g, b) {
    r = r > 0 ? r : 0; g = g > 0 ? g : 0; b = b > 0 ? b : 0;
    const m = Math.max(r, g, b);
    if (!(m > 1e-32) || !Number.isFinite(m)) return [0, 0, 0, 0];
    let e = Math.floor(Math.log2(m)) + 1;
    if (m / 2 ** e >= 1) e++;
    e = Math.max(-127, Math.min(127, e));
    const k = 256 / 2 ** e;
    return [Math.min(255, r * k), Math.min(255, g * k), Math.min(255, b * k), e + 128];
  }

  async write(data) {
    await this.ready;
    if (this.error) throw this.error;
    const n = data.length / (this.width * 12);
    if (!Number.isInteger(n) || n < 1) throw new Error(`HDR row data (${data.length} bytes) is not a whole number of float32 RGB rows`);
    const out = Buffer.allocUnsafe(n * this.width * 4);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let i = 0, p = 0; i < n * this.width; i++) {
      const q = HDRWriter.rgbe(view.getFloat32(i * 12, true), view.getFloat32(i * 12 + 4, true), view.getFloat32(i * 12 + 8, true));
      out[p++] = q[0]; out[p++] = q[1]; out[p++] = q[2]; out[p++] = q[3];
    }
    this.rows += n;
    await writeAll(this.stream, out);
    if (this.error) throw this.error;
  }

  async finish() {
    await this.ready;
    if (this.rows !== this.height) throw new Error(`HDR got ${this.rows} of ${this.height} rows`);
    this.closed = new Promise((resolve, reject) => {
      const onError = (e) => { cleanup(); reject(e); };
      const cleanup = () => this.stream.off('error', onError);
      this.stream.once('error', onError);
      this.stream.end(() => { cleanup(); resolve(); });
    });
    await this.closed;
    if (this.error) throw this.error;
  }

  abort() { try { this.stream.destroy(); } catch {} }
}

// --------------------------------------------------------------------------------------------- CLI
export function usage() {
  return `Usage: node tools/bake-maps.mjs --type TYPE --seed N --size PIXELS [options]
       node tools/bake-maps.mjs --world FILE --size PIXELS [options]
  --world FILE      a world exported by the app (world file or saved spec) instead of --type, --seed and --overrides;
                    the default output directory is then dist/maps/<file name>-<size>
  --tile PIXELS     tile edge, positive integer <= 8192 and <= size (default 4096)
  --maps ID,...     subset of maps (default: all maps published by the page)
  --planet PIXELS   also bake a PIXELS-per-face planet (power of two 256..4096, divides --size,
                    and --tile is divisible by --size/PIXELS); needs all six faces, no --window
  --no-maps         only with --planet: write just the .planet file (no maps, previews or metadata.json)
  --faces F,...     subset of px,nx,py,ny,pz,nz (default: all six)
  --window x,y,w,h  pixel rectangle of each face (default: whole face)
  --out DIR         output directory (default: dist/maps/<type>-<seed>-<size>)
  --overrides JSON  world overrides passed to the page as &o=
  --level 0..9      zlib compression level for PNG and .planet (default 3)
  --force           allow overwriting / writing despite a disk-space warning
  --no-preview      skip the images in <out>/preview/ (world map and globes for a full cube, detail crop)
  --preview-only DIR  no bake: build the preview images of an earlier export in DIR
  --timeout MIN     overall timeout in minutes (default 720)
  --help            show this message`;
}

export function parseArgs(argv) {
  const opts = { type: null, seed: null, size: null, tile: null, maps: null, planet: null, faces: null, window: null, out: null, overrides: null, world: null, level: 3, force: false, timeout: 720, help: false, 'no-preview': false, 'no-maps': false, 'preview-only': null };
  const needs = { type: 1, seed: 1, size: 1, tile: 1, maps: 1, planet: 1, faces: 1, window: 1, out: 1, overrides: 1, world: 1, level: 1, timeout: 1, force: 0, help: 0, 'no-preview': 0, 'no-maps': 0, 'preview-only': 1 };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].startsWith('--') ? argv[i].slice(2) : null;
    if (!key || !(key in needs)) throw new Error(`Unknown argument: ${argv[i]}`);
    if (needs[key]) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`Missing value for --${key}`);
      opts[key] = argv[++i];
    } else opts[key] = true;
  }
  return opts;
}

export function validateOptions(o) {
  if (o['preview-only']) { o['preview-only'] = path.resolve(o['preview-only']); return o; }
  if (o.world !== null) {
    if (o.type !== null || o.seed !== null || o.overrides !== null) throw new Error('--world cannot be combined with --type, --seed or --overrides');
    o.world = path.resolve(o.world);
    let parsed;
    try { o.worldText = readFileSync(o.world, 'utf8'); parsed = JSON.parse(o.worldText); } catch (e) { throw new Error(`--world: cannot read ${o.world} (${e.message})`); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (parsed.type === undefined && parsed.typeId === undefined)) {
      throw new Error('--world needs a world file or spec saved by the app (a JSON object that names a world type)');
    }
  } else {
    o.type = String(o.type ?? '').trim();
    if (!o.type) throw new Error('Missing --type');
    if (o.seed === null || !isInt(int(o.seed)) || int(o.seed) < 0) throw new Error('--seed must be a non-negative integer');
    o.seed = int(o.seed);
  }
  o.size = int(o.size);
  if (!isInt(o.size) || o.size <= 0) throw new Error('--size must be a positive integer');
  o.tile = o.tile === null ? Math.min(4096, o.size) : int(o.tile);
  if (!isInt(o.tile) || o.tile <= 0) throw new Error('--tile must be a positive integer');
  if (o.tile > 8192) throw new Error('--tile must be <= 8192');
  if (o.tile > o.size) throw new Error('--tile must be <= --size');
  if (o.maps !== null) {
    o.maps = String(o.maps).split(',').map((s) => s.trim()).filter(Boolean);
    if (!o.maps.length || o.maps.some((s) => /[\s/\\]/.test(s))) throw new Error('--maps must be a non-empty comma-separated list of map ids');
  }
  if (o.faces !== null) {
    o.faces = String(o.faces).split(',').map((s) => s.trim());
    if (!o.faces.length || o.faces.some((f) => !FACES.includes(f))) throw new Error(`--faces must use names from ${FACES.join(',')}`);
    if (new Set(o.faces).size !== o.faces.length) throw new Error('--faces contains duplicates');
  }
  if (o.window !== null) {
    const p = String(o.window).split(',').map((s) => s.trim());
    if (p.length !== 4 || p.some((s) => !/^\d+$/.test(s))) throw new Error('--window must be x,y,w,h with non-negative integers');
    const [x, y, w, h] = p.map(Number);
    if (w <= 0 || h <= 0 || x + w > o.size || y + h > o.size) throw new Error(`--window ${o.window} lies outside the ${o.size}x${o.size} face`);
    o.window = { x, y, width: w, height: h };
  }
  if (o.planet !== null) {
    o.planet = int(o.planet);
    checkPlanetSize(o.planet, o.size, o.tile);
    if (o.faces !== null && (o.faces.length !== 6 || new Set(o.faces).size !== 6)) throw new Error('--planet requires all six faces (no --faces subset)');
    if (o.window !== null) throw new Error('--planet cannot be combined with --window');
  }
  if (o['no-maps']) {
    if (o.planet === null) throw new Error('--no-maps requires --planet');
    if (o.maps !== null) throw new Error('--no-maps cannot be combined with --maps');
    o.maps = [];
  }
  o.level = int(o.level);
  if (!isInt(o.level) || o.level < 0 || o.level > 9) throw new Error('--level must be 0..9');
  o.timeout = int(o.timeout);
  if (!isInt(o.timeout) || o.timeout <= 0) throw new Error('--timeout must be a positive number of minutes');
  o.timeoutMs = o.timeout * 60000;
  if (o.overrides !== null) {
    try { o.overrides = JSON.parse(o.overrides); } catch (e) { throw new Error(`--overrides is not valid JSON: ${e.message}`); }
    if (!o.overrides || typeof o.overrides !== 'object' || Array.isArray(o.overrides)) throw new Error('--overrides must be a JSON object');
  }
  const name = o.world ? path.basename(o.world).replace(/\.json$/i, '') : `${o.type}-${o.seed}`;
  o.out = path.resolve(ROOT, o.out || `dist/maps/${name}-${o.size}`);
  return o;
}

/** Page side of --world: the app's own importer reads the file, then shows that world; resolves with what it chose. */
export function worldExpression(text) {
  return `(async () => {
  const app = window.__ws.app;
  const r = WS.ui.export.interpretImport(app, ${JSON.stringify(text)});
  if (r.kind === 'overrides') throw new Error('The file names no world type');
  window.__ws.ready = false;
  await app.show(r.type, r.seed, r.overrides);
  if (app.type !== r.type) throw new Error('This app cannot show the world type "' + r.type + '"');
  return { type: app.type, seed: app.seed, overrides: app.overrides, family: app.spec.family };
})()`;
}

/** Expression evaluated in the page; all configuration is JSON-injected, no string interpolation of user data. */
export function pageExpression({ size, tile, planet, maps, faces, window: win, token }) {
  const cfg = { size, tile };
  if (planet) cfg.planet = planet;
  if (maps) cfg.maps = maps;
  if (faces) cfg.faces = faces;
  if (win) cfg.window = win;
  return `(async () => {
  const token = ${JSON.stringify(token)};
  const post = async (p, body) => {
    const r = await fetch(p + (p.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token), { method: 'POST', body });
    if (!r.ok) throw new Error('tile server ' + p + ': HTTP ' + r.status + ' ' + (await r.text()).slice(0, 500));
    return r.json();
  };
  const opts = ${JSON.stringify(cfg)};
  opts.onPlan = async (plan) => { await post('/__tiles/plan', JSON.stringify(plan)); };
  opts.sink = async (piece) => {
    const q = '/__tiles/piece?map=' + encodeURIComponent(piece.map) + '&face=' + piece.face +
      '&x=' + piece.x + '&y=' + piece.y + '&width=' + piece.width + '&height=' + piece.height;
    await post(q, piece.data);
  };
  opts.onProgress = (fraction, label) => { window.__ws.tiles = { fraction, label }; };
  const manifest = await WS.gen.terrain.tiledExport(window.__ws.app, opts);
  return { manifest };
})()`;
}

// --------------------------------------------------------------------------------------------- state + handler
export function createState({ token, root = ROOT, out, force = false, level = 6, preview = true, planet = null, type = null, seed = null, overrides = {} } = {}) {
  const state = {
    token, root: realpathSync(path.resolve(root)), rootReal: realpathSync(path.resolve(root)), out: path.resolve(out),
    force, level, plan: null, faceNames: [], window: null, files: [], allFinalPaths: [],
    writers: new Map(), completed: new Set(), partPaths: [], failed: null, preview, previews: null,
    done: null, resolveDone: null, rejectDone: null,
    planet, type, seed, overrides, total: 0,
    planetWriter: null, planetFinal: null, planetPart: null, planetTextures: [], planetByName: new Map(),
    planetBuffers: new Map(), planetFacesDone: 0,
  };
  state.done = new Promise((resolve, reject) => { state.resolveDone = resolve; state.rejectDone = reject; });
  state.done.catch(() => {});
  return state;
}

function fail(state, e) {
  state.failed = e;
  state.rejectDone(e);
  abortState(state);
}

export function abortState(state) {
  for (const w of state.writers.values()) { try { w.writer.abort(); } catch {} }
  if (state.planetWriter) { try { state.planetWriter.abort(); } catch {} }
  for (const p of state.partPaths) { try { rmSync(p, { force: true }); } catch {} }
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const sendError = (res, e) => send(res, e instanceof HTTPError ? e.status : 500, { error: e instanceof HTTPError ? e.message : String(e.message || e) });

async function readBody(req, max) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > max) { req.resume(); throw new HTTPError(413, `Body too large (${declared} bytes, limit ${max})`); }
  const chunks = [];
  let n = 0, tooLarge = false;
  for await (const c of req) {
    n += c.length;
    if (n > max) tooLarge = true;
    else chunks.push(c);
  }
  if (tooLarge) throw new HTTPError(413, `Body too large (${n} bytes, limit ${max})`);
  return Buffer.concat(chunks, n);
}

const faceIndex = (f) => typeof f === 'number' ? f : FACES.indexOf(String(f));
const faceName = (f) => typeof f === 'number' ? FACES[f] : String(f);
const mapBpp = (m) => m.kind === 'hdr' ? 12 : (m.channels || 0) * ((m.depth || 0) / 8);
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function handlePlan(state, plan) {
  if (state.plan) bad('A plan has already been received for this run');
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) bad('Plan must be a JSON object');
  const size = int(plan.size), tile = int(plan.tile);
  if (!isInt(size) || size <= 0 || !isInt(tile) || tile <= 0 || tile > 8192 || tile > size) bad('Plan has invalid size/tile');
  const win = plan.window && typeof plan.window === 'object' ? plan.window : { x: 0, y: 0, width: size, height: size };
  const w = int(win.x), h = int(win.y), ww = int(win.width), wh = int(win.height);
  if (![w, h, ww, wh].every(isInt) || w < 0 || h < 0 || ww <= 0 || wh <= 0 || w + ww > size || h + wh > size) bad(`Plan window ${JSON.stringify(win)} is outside the face`);
  const window = { x: w, y: h, width: ww, height: wh };
  const faces = Array.isArray(plan.faces) && plan.faces.length ? plan.faces : [0, 1, 2, 3, 4, 5];
  const names = faces.map(faceName);
  if (!names.length || names.some((f) => !FACES.includes(f))) bad('Plan has an invalid face name');
  if (new Set(names).size !== names.length) bad('Plan contains duplicate faces');

  // A planet is a separate, compact output: the page sends its texture list in plan.planet and
  // the pieces arrive at the same endpoint with map = "planet:<name>".
  const planetInfo = plan.planet ?? null;
  if (state.planet !== null) {
    if (!isPlain(planetInfo)) bad('Plan is missing its planet information');
    try { checkPlanetSize(state.planet, size, tile); } catch (e) { bad(`Plan planet geometry: ${e.message}`); }
    if (int(planetInfo.size) !== state.planet) bad(`Plan planet size ${planetInfo.size} does not match --planet ${state.planet}`);
    if (names.length !== 6 || new Set(names).size !== 6) bad('Planet export requires all six faces');
    if (w !== 0 || h !== 0 || ww !== size || wh !== size) bad('Planet export requires the whole face (no window)');
    if (!state.type || state.seed === null) bad('Planet export needs a type and seed');
    if (!isPlain(plan.spec)) bad('Plan has an invalid spec for the planet header');
    if (!isPlain(planetInfo.info)) bad('Plan has an invalid planet info');
    if (!Array.isArray(planetInfo.textures) || !planetInfo.textures.length) bad('Plan has no planet textures');
    const tnames = new Set();
    for (const t of planetInfo.textures) {
      if (!t || typeof t.name !== 'string' || !t.name || t.name.includes(':') || tnames.has(t.name)) bad('Planet has an invalid texture name');
      if (typeof t.format !== 'string' || !t.format) bad(`Planet texture ${t.name} has an invalid format`);
      if (!isInt(t.bytesPerPixel) || t.bytesPerPixel < 1 || t.bytesPerPixel > 16) bad(`Planet texture ${t.name} has invalid bytesPerPixel`);
      tnames.add(t.name);
    }
  } else if (planetInfo) {
    bad('Plan contains planet information without --planet');
  }

  const maps = Array.isArray(plan.maps) ? plan.maps : [];
  if (!maps.length && !planetInfo) bad('Plan contains no maps');
  const ids = new Set();
  for (const m of maps) {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !m.id || !/^(png|hdr)$/.test(m.kind || '')) bad('Plan has an invalid map entry');
    if (ids.has(m.id)) bad(`Duplicate map id: ${m.id}`);
    ids.add(m.id);
    if (typeof m.file !== 'string' || path.basename(m.file) !== m.file || !/\.(png|hdr)$/i.test(m.file)) bad(`Invalid map file name: ${m.file}`);
    if (m.kind === 'png' && (![1, 2, 3, 4].includes(m.channels) || ![8, 16].includes(m.depth))) bad(`Invalid PNG format for ${m.id}`);
    if (m.range !== undefined && (!Array.isArray(m.range) || m.range.length !== 2 || m.range.some((v) => typeof v !== 'number' || !Number.isFinite(v)))) bad(`Invalid range for ${m.id}`);
  }

  const files = [];
  for (const m of maps) for (const f of names) {
    const base = m.file.replace(/\.[^.]+$/, ''), ext = path.extname(m.file).slice(1).toLowerCase();
    const name = `${base}_${f}.${ext}`;
    const finalPath = path.resolve(state.out, name), part = `${finalPath}.part`;
    files.push({ key: JSON.stringify([m.id, faceIndex(f)]), id: m.id, map: m, face: faceIndex(f), faceName: f, name, finalPath, part });
  }
  const planetFinal = planetInfo ? path.resolve(state.out, `${state.type}-${state.seed}-${state.planet}.planet`) : null;
  // metadata.json and spec.json describe the images: a planet-only run writes neither, so it can share a folder with them
  const described = files.length ? [path.resolve(state.out, 'metadata.json'), path.resolve(state.out, 'spec.json')] : [];
  const finals = [...files.map((f) => f.finalPath), ...described, ...(planetFinal ? [planetFinal] : [])];
  const existing = finals.filter((p) => existsSync(p));
  if (existing.length && !state.force) bad(`Refusing to overwrite existing file(s): ${existing.map((p) => path.relative(ROOT, p) || p).join(', ')} (use --force)`);

  const planetRaw = planetInfo ? state.planet * state.planet * 6 * planetInfo.textures.reduce((n, t) => n + t.bytesPerPixel, 0) : 0;
  const rawBytes = files.reduce((n, f) => n + window.width * window.height * mapBpp(f.map), 0) + planetRaw;
  console.log(`Raw bytes required: ${rawBytes} (${(rawBytes / 1073741824).toFixed(2)} GiB) for ${files.length} image(s)${planetInfo ? ` and a ${state.planet}px planet` : ''}, ${window.width}x${window.height}`);
  mkdirSync(state.out, { recursive: true });
  const st = statfsSync(state.out);
  const free = st.bsize * st.bavail;
  console.log(`Free space on output volume: ${free} (${(free / 1073741824).toFixed(2)} GiB)`);
  if (rawBytes > free && !state.force) bad(`Not enough disk space: need ${rawBytes} raw bytes, ${free} available (use --force to override)`);

  for (const f of files) {
    const stream = createWriteStream(f.part);
    stream.on('error', (e) => fail(state, e));
    state.partPaths.push(f.part);
    const args = { width: window.width, height: window.height, stream };
    const writer = f.map.kind === 'hdr'
      ? new HDRWriter({ ...args, comment: String(plan.meta?.Comment || `tiled bake ${plan.meta?.type || ''}`.trim() || 'Worldsmith') })
      : new PNGWriter({ ...args, channels: f.map.channels, depth: f.map.depth, srgb: !!f.map.srgb, level: state.level });
    state.writers.set(f.key, { ...f, stream, writer, buf: null, rowY: 0, nextX: 0, rowH: 0 });
  }
  if (planetInfo) {
    const part = `${planetFinal}.part`;
    const stream = createWriteStream(part);
    stream.on('error', (e) => fail(state, e));
    state.partPaths.push(part);
    state.planetPart = part;
    state.planetFinal = planetFinal;
    state.planetTextures = planetInfo.textures.map((t) => ({ name: t.name, format: t.format, bytesPerPixel: t.bytesPerPixel }));
    state.planetByName = new Map(state.planetTextures.map((t) => [t.name, t]));
    state.planetWriter = new PlanetWriter({
      stream, size: state.planet, bakeSize: size, type: state.type, seed: state.seed, overrides: state.overrides,
      spec: plan.spec, info: planetInfo.info, textures: state.planetTextures, level: state.level,
    });
  }
  if (state.preview) {
    guardPreview(state, () => {
      state.previews = new PreviewBuilder({ faces: names.map((f) => FACES.indexOf(f)), window, size, maps: maps.map((m) => m.id) });
    });
  }
  state.plan = plan;
  state.faceNames = names;
  state.window = window;
  state.files = files;
  state.allFinalPaths = finals;
  state.total = files.length + (planetInfo ? 1 : 0);
}

/** previews are a convenience: a failure drops them and never fails the bake */
function guardPreview(state, fn) {
  try { fn(); } catch (e) { state.previews = null; console.warn(`Warning: no previews (${e.message || e})`); }
}

async function handlePiece(state, q, body) {
  if (!state.plan) bad('No plan has been received yet');
  const map = q.get('map'), face = int(q.get('face'));
  const x = int(q.get('x')), y = int(q.get('y')), width = int(q.get('width')), height = int(q.get('height'));
  if (!map || ![x, y, width, height, face].every(isInt)) bad('Invalid piece query parameters');

  // Planet pieces are in downsampled (P x P) face coordinates. They go straight to the .planet
  // writer, never to a PNG/HDR writer or the preview builder. Faces arrive in order, so only the
  // current texture/face buffer is kept; a completed face is deflated and released immediately.
  if (map.startsWith('planet:')) {
    if (!state.planetWriter) bad(`Unknown piece: map=${map} face=${face}`);
    const name = map.slice(7), tex = state.planetByName.get(name);
    if (!tex) bad(`Unknown planet texture: ${name}`);
    const P = state.planet, f = state.plan.size / P, tile = state.plan.tile / f;
    if (face < 0 || face >= 6) bad(`Invalid planet face: ${face}`);
    if (x < 0 || y < 0 || width <= 0 || height <= 0 || x % tile || y % tile) bad(`Planet piece out of bounds: ${x},${y} ${width}x${height}`);
    const wantW = Math.min(tile, P - x), wantH = Math.min(tile, P - y);
    if (x >= P || y >= P || width !== wantW || height !== wantH) bad(`Wrong planet piece size: ${width}x${height} at ${x},${y} (expected ${wantW}x${wantH})`);
    const bpp = tex.bytesPerPixel, expected = width * height * bpp;
    const declared = Number(state.lastContentLength);
    if (Number.isFinite(declared) && declared !== expected) bad(`Body length ${declared} does not match expected ${expected}`);
    if (body.length !== expected) bad(`Body length ${body.length} does not match expected ${expected} (map=${map}, ${width}x${height})`);

    const key = JSON.stringify(['planet', name, face]);
    let b = state.planetBuffers.get(key);
    const rowY = b ? b.rowY : 0, nextX = b ? b.nextX : 0;
    if (y !== rowY) bad(`Out-of-order planet piece: y=${y}, expected y=${rowY}`);
    if (x !== nextX) bad(`Out-of-order planet piece: x=${x}, expected x=${nextX}`);
    if (!b) { b = { buf: Buffer.alloc(P * P * bpp), rowY: 0, nextX: 0, rowH: 0 }; state.planetBuffers.set(key, b); }
    if (x === 0) b.rowH = wantH;
    else if (wantH !== b.rowH) bad(`Inconsistent planet tile height: ${wantH}, expected ${b.rowH}`);

    const stride = width * bpp, full = P * bpp;
    for (let r = 0; r < height; r++) body.copy(b.buf, (y + r) * full + x * bpp, r * stride, (r + 1) * stride);
    b.nextX += width;
    if (b.nextX >= P) {
      b.rowY += b.rowH;
      b.nextX = 0;
      if (b.rowY >= P) {
        await state.planetWriter.write(name, face, b.buf);
        state.planetBuffers.delete(key);
        state.planetFacesDone++;
        if (state.planetFacesDone === state.planetTextures.length * 6) {
          await state.planetWriter.finish();
          renameSync(state.planetPart, state.planetFinal);
          state.completed.add('planet');
          if (state.completed.size === state.total) state.resolveDone();
        }
      }
    }
    return;
  }

  const key = JSON.stringify([map, face]);
  const w = state.writers.get(key);
  if (!w) bad(`Unknown piece: map=${map} face=${face}`);
  if (x < 0 || y < 0 || width <= 0 || height <= 0 || x % state.plan.tile || y % state.plan.tile) bad(`Piece out of bounds: ${x},${y} ${width}x${height}`);
  const wantW = Math.min(state.plan.tile, state.window.width - x), wantH = Math.min(state.plan.tile, state.window.height - y);
  if (x >= state.window.width || y >= state.window.height || width !== wantW || height !== wantH) bad(`Wrong piece size: ${width}x${height} at ${x},${y} (expected ${wantW}x${wantH})`);
  const bpp = mapBpp(w.map);
  const expected = width * height * bpp;
  const declared = Number(state.lastContentLength);
  if (Number.isFinite(declared) && declared !== expected) bad(`Body length ${declared} does not match expected ${expected}`);
  if (body.length !== expected) bad(`Body length ${body.length} does not match expected ${expected} (map=${map}, ${width}x${height})`);

  if (y < w.rowY || (w.buf && y !== w.rowY) || (w.buf === null && y !== w.rowY)) bad(`Out-of-order piece: y=${y}, expected y=${w.rowY}`);
  if (x !== w.nextX) bad(`Out-of-order piece: x=${x}, expected x=${w.nextX}`);
  if (!w.buf) { w.rowH = wantH; w.buf = Buffer.alloc(state.window.width * w.rowH * bpp); }
  if (state.previews) guardPreview(state, () => state.previews.add({ map, face, x, y, width, height, data: body }));
  const stride = width * bpp, full = state.window.width * bpp;
  for (let r = 0; r < height; r++) body.copy(w.buf, r * full + x * bpp, r * stride, (r + 1) * stride);
  w.nextX += width;
  if (w.nextX >= state.window.width) {
    await w.writer.write(w.buf);
    w.buf = null;
    w.rowY += w.rowH;
    w.nextX = 0;
    if (w.rowY >= state.window.height) {
      await w.writer.finish();
      renameSync(w.part, w.finalPath);
      state.completed.add(w.key);
      if (state.completed.size === state.total) state.resolveDone();
    }
  }
}

function staticSend(state, req, res, rawPath) {
  let decoded = rawPath;
  try {
    for (let i = 0; i < 3; i++) {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    }
  } catch { throw new HTTPError(400, 'Bad URL encoding'); }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..')) throw new HTTPError(403, 'Path traversal denied');
  if (decoded.split('/').some((s) => s.startsWith('.'))) throw new HTTPError(403, 'Dot files are not served');
  let target = path.resolve(state.root, '.' + (decoded || '/'));
  if (target !== state.rootReal && !target.startsWith(state.rootReal + path.sep)) throw new HTTPError(403, 'Path traversal denied');
  let real;
  try { real = realpathSync(target); } catch { throw new HTTPError(404, 'Not found'); }
  if (real !== state.rootReal && !real.startsWith(state.rootReal + path.sep)) throw new HTTPError(403, 'Symlink escape denied');
  let st;
  try { st = statSync(real); } catch { throw new HTTPError(404, 'Not found'); }
  if (st.isDirectory()) {
    real = path.join(real, 'index.html');
    const inner = realpathSync(real);
    if (inner !== state.rootReal && !inner.startsWith(state.rootReal + path.sep)) throw new HTTPError(403, 'Symlink escape denied');
    st = statSync(real);
  }
  if (!st.isFile()) throw new HTTPError(404, 'Not found');
  // and not through a symlink either (the root itself may sit under a dot folder)
  if (path.relative(state.rootReal, real).split(path.sep).some((s) => s.startsWith('.'))) throw new HTTPError(403, 'Dot files are not served');
  const mime = MIME[path.extname(real).toLowerCase()] || 'application/octet-stream';
  send(res, 200, readFileSync(real), mime);
}

/** HTTP request handler: tile endpoints + conservative static file serving. Exported for tests. */
export function createRequestHandler(state) {
  return async function handler(req, res) {
    try {
      // only our own address: another name that resolves to this machine (DNS rebinding) is refused
      const port = req.socket.localPort, host = String(req.headers.host || '').toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new HTTPError(403, 'Unexpected Host header');
      const rawPath = String(req.url || '/').split('?')[0];
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const isTile = rawPath === '/__tiles/plan' || rawPath === '/__tiles/piece';
      if (isTile) {
        if (url.searchParams.get('token') !== state.token) throw new HTTPError(403, 'Invalid tile token');
        if (req.method !== 'POST') throw new HTTPError(405, 'Expected POST');
        if (rawPath === '/__tiles/plan') {
          const body = await readBody(req, 16 << 20);
          let plan;
          try { plan = JSON.parse(body.toString('utf8')); } catch (e) { bad(`Invalid plan JSON: ${e.message}`); }
          handlePlan(state, plan);
          console.log('Plan accepted: ' + (plan.maps || []).map((m) => m.file).join(', ') + (plan.planet ? ` + planet ${plan.planet.size}` : ''));
        } else {
          state.lastContentLength = req.headers['content-length'];
          const map = url.searchParams.get('map');
          const m = state.plan?.maps?.find((x) => x.id === map);
          const t = map?.startsWith('planet:') ? state.planetByName.get(map.slice(7)) : null;
          const w = int(url.searchParams.get('width')), h = int(url.searchParams.get('height'));
          const bpp = m ? mapBpp(m) : t ? t.bytesPerPixel : 0;
          const max = isInt(w) && isInt(h) && w > 0 && h > 0 && bpp ? w * h * bpp + 1 : 1 << 20;
          const body = await readBody(req, max);
          await handlePiece(state, url.searchParams, body);
        }
        send(res, 200, {});
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        staticSend(state, req, res, rawPath);
      } else throw new HTTPError(405, 'Method not allowed');
    } catch (e) {
      sendError(res, e);
    }
  };
}

// --------------------------------------------------------------------------------------------- Chrome / CDP
const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Chromium\\Application\\chrome.exe`]),
];
function findChrome() {
  const p = process.env.CHROME_BIN || CHROME_PATHS.find((c) => existsSync(c));
  if (!p) throw new Error('Chrome not found. Set CHROME_BIN.');
  return p;
}
function launchChrome(profile) {
  const chrome = spawn(findChrome(), [
    '--headless=new', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl',
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--hide-scrollbars', '--mute-audio', '--allow-file-access-from-files', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  chrome.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  return { chrome, stderr: () => err };
}
async function devtoolsUrl(profile, chrome) {
  const f = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200; i++) {
    if (existsSync(f)) {
      const [port, p] = readFileSync(f, 'utf8').trim().split('\n');
      if (p) return `ws://127.0.0.1:${port}${p}`;
    }
    if (chrome.exitCode !== null) throw new Error('Chrome exited before DevTools was ready');
    await sleep(100);
  }
  throw new Error('Chrome did not start: ' + chrome.stderr());
}
class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = [];
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
      } else for (const l of this.listeners) l(msg);
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

// --------------------------------------------------------------------------------------------- main
export async function main(argv = process.argv.slice(2)) {
  let o;
  try {
    o = parseArgs(argv);
    if (o.help) { console.log(usage()); return; }
    o = validateOptions(o);
  } catch (e) {
    console.error(`Error: ${e.message}`);
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (o['preview-only']) {
    try {
      const written = await previewExport(o['preview-only'], (line) => console.log(line));
      for (const rel of written) console.log(`Preview: ${path.join(o['preview-only'], rel)}`);
    } catch (e) {
      console.error(`Preview failed: ${e.message || e}`);
      process.exitCode = 1;
    }
    return;
  }
  const token = randomBytes(24).toString('hex');
  const state = createState({
    token, root: ROOT, out: o.out, force: o.force, level: o.level,
    preview: !o['no-preview'] && !o['no-maps'],
    planet: o.planet, type: o.type, seed: o.seed, overrides: o.overrides || {},
  });
  let server, profile, chrome, ws, timer;
  const logs = [];
  const cleanup = () => {
    if (timer) clearInterval(timer);
    if (ws) { try { ws.close(); } catch {} }
    if (chrome) { try { chrome.kill('SIGKILL'); } catch {} }
    if (server) { try { server.close(); } catch {} }
    if (profile) { try { rmSync(profile, { recursive: true, force: true }); } catch {} }
  };
  const onSignal = (sig) => { abortState(state); cleanup(); process.exit(sig === 'SIGINT' ? 130 : 143); };
  process.once('SIGINT', () => onSignal('SIGINT'));
  process.once('SIGTERM', () => onSignal('SIGTERM'));

  try {
    server = createServer(createRequestHandler(state));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const port = server.address().port;
    console.log(`Serving ${ROOT} on http://127.0.0.1:${port}`);
    profile = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-bake-'));
    chrome = launchChrome(profile).chrome;
    const wsUrl = await devtoolsUrl(profile, chrome);
    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const cdp = new CDP(ws);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const S = (m, p) => cdp.send(m, p, sessionId);
    await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable');
    cdp.listeners.push((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
        logs.push(`[${msg.params.type}] ` + msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ').slice(0, 2000));
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        logs.push('[exception] ' + (d.exception?.description || d.text).slice(0, 2000));
      } else if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level) && !msg.params.entry.url?.endsWith('/music/pack/library.js')) { // (no music packed)
        logs.push(`[log:${msg.params.entry.level}] ${msg.params.entry.text}`.slice(0, 1000));
      }
    });
    const evaluate = async (expression) => {
      const r = await S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };

    const qs = new URLSearchParams({ type: o.type || 'terran', seed: String(o.seed ?? 1), q: 'low', shot: '1', ui: '0' });
    if (o.overrides && Object.keys(o.overrides).length) qs.set('o', JSON.stringify(o.overrides));
    await S('Page.navigate', { url: `http://127.0.0.1:${port}/index.html?${qs}` });

    const t0 = Date.now();
    let ready = false;
    while (Date.now() - t0 < o.timeoutMs) {
      let r = null;
      try { r = await evaluate('window.__ws && window.__ws.fatal ? {fatal:String(window.__ws.fatal)} : (window.__ws && window.__ws.ready ? {ready:true} : null)'); } catch {}
      if (r?.fatal) throw new Error(`Page fatal: ${r.fatal}`);
      if (r?.ready) { ready = true; break; }
      await sleep(100);
    }
    if (!ready) throw new Error(`Timeout waiting for window.__ws.ready (${o.timeout} minutes)`);
    if (o.world) {
      const world = await evaluate(worldExpression(o.worldText));
      if (world.family !== 'terrestrial') throw new Error(`Only terrestrial worlds can be baked ("${world.type}" is ${world.family})`);
      Object.assign(o, { type: world.type, seed: world.seed, overrides: world.overrides });
      Object.assign(state, { type: world.type, seed: world.seed, overrides: world.overrides });
      console.log(`World: ${world.type} seed ${world.seed}, edits ${JSON.stringify(world.overrides)}`);
      while (!(await evaluate('!!(window.__ws.ready || window.__ws.fatal)'))) {
        if (Date.now() - t0 > o.timeoutMs) throw new Error('Timeout while the exported world was loading');
        await sleep(100);
      }
    }
    console.log('Page ready; starting tiled export');

    let last = '';
    timer = setInterval(async () => {
      try {
        const t = await evaluate('window.__ws && window.__ws.tiles ? JSON.stringify(window.__ws.tiles) : null');
        if (t && t !== last) { last = t; const p = JSON.parse(t); console.log(`Progress ${Math.round((p.fraction || 0) * 100)}% ${p.label || ''}`); }
      } catch {}
    }, 500);

    const expression = pageExpression({
      size: o.size, tile: o.tile, planet: o.planet, maps: o.maps,
      faces: o.faces ? o.faces.map((f) => FACES.indexOf(f)) : null,
      window: o.window, token,
    });
    // a CDP call never settles if the page or the browser dies, and the export itself has no time limit
    let deadline;
    const dead = new Promise((resolve, reject) => {
      const lost = (why) => reject(new Error(why));
      ws.onclose = () => lost('Lost the connection to Chrome during the export');
      chrome.once('exit', () => lost('Chrome exited during the export'));
      cdp.listeners.push((msg) => { if (msg.method === 'Inspector.targetCrashed') lost('The page crashed during the export'); });
      deadline = setTimeout(() => lost(`Timeout: the export exceeded ${o.timeout} minutes`), o.timeoutMs - (Date.now() - t0));
    });
    let result;
    try { result = await Promise.race([evaluate(expression), dead]); } finally { clearTimeout(deadline); }
    await state.done;
    if (state.completed.size !== state.total) throw new Error(`Only ${state.completed.size} of ${state.total} outputs completed`);
    let fatal = null;
    try { fatal = await evaluate('window.__ws && window.__ws.fatal ? String(window.__ws.fatal) : null'); } catch {}
    if (fatal) throw new Error(`Page fatal: ${fatal}`);

    let previews = [];
    if (state.previews) {
      try {
        console.log('Writing previews');
        previews = await state.previews.write(state.out);
      } catch (e) { console.warn(`Warning: no previews (${e.message || e})`); }
    } else if (!o['no-preview'] && !o['no-maps']) console.log('No previews.');
    if (!o['no-preview'] && !o['no-maps'] && state.previews && !state.previews.enabled) console.log('No previews: the export has no albedo map.');
    const plan = state.plan;
    const mapInfo = (plan.maps || []).map((m) => ({
      ...m,
      ...(m.range ? { decode: `value = ${m.range[0]} + sample / 65535 * ${m.range[1] - m.range[0]}` } : {}),
    }));
    const metadata = {
      ...(plan.meta && typeof plan.meta === 'object' ? plan.meta : {}),
      size: plan.size, tile: plan.tile, faces: state.faceNames, window: state.window,
      maps: mapInfo, previews, manifest: result?.manifest ?? null,
    };
    if (state.files.length) {
      writeFileSync(path.resolve(state.out, 'metadata.json'), JSON.stringify(metadata, null, 2));
      const spec = plan.spec ?? await evaluate('JSON.stringify(window.__ws.app.spec)').then((s) => JSON.parse(s)).catch(() => ({}));
      writeFileSync(path.resolve(state.out, 'spec.json'), JSON.stringify(spec, null, 2).replace(/\n$/, '') + '\n');
    }
    if (logs.length) console.log('Page messages:\n' + logs.slice(-40).join('\n'));
    console.log(`Done: ${state.completed.size} output(s) in ${state.out}`);
    if (state.planetFinal) console.log(`Planet: ${state.planetFinal}`);
    for (const rel of previews) console.log(`Preview: ${path.join(state.out, rel)}`);
    process.exitCode = 0;
  } catch (e) {
    fail(state, e);
    if (logs.length) console.error('Page messages:\n' + logs.slice(-40).join('\n'));
    console.error(`Bake failed: ${e.message || e}`);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(e); process.exitCode = 1; });
