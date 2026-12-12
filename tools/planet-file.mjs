// Streaming .planet files: the compact, baked form of a world (read by src/gen/terrain/baked.js).
//
//   bytes 0..7        ASCII "WSPLANET"
//   payload           zlib ("deflate" with a zlib header) streams, one per texture per face,
//                     in the order px nx py ny pz nz, back to back
//   header            UTF-8 JSON
//   4 bytes           uint32 LE: byte length of the header
//   last 8 bytes      ASCII "WSPLANET"
//
// PlanetWriter consumes one complete face at a time (P x P pixels) and streams its compressed
// bytes into a writable stream; parsePlanet/readPlanet are used by the tests (and, in the
// browser, by the app) to get the raw faces back byte for byte.
import { readFileSync } from 'node:fs';
import { createDeflate, inflateSync } from 'node:zlib';

const MAGIC = Buffer.from('WSPLANET', 'ascii');
const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
const isInt = (v) => Number.isSafeInteger(v);
const isPowerOfTwo = (v) => isInt(v) && v >= 1 && (v & (v - 1)) === 0;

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

/** Validate P and N (the power-of-two / divisor rules), returning the downsample factor N/P. */
export function checkPlanetP(P, size) {
  if (!isInt(P) || P < 256 || P > 4096 || !isPowerOfTwo(P)) throw new Error('--planet must be a power of two from 256 to 4096');
  if (!isInt(size) || size <= 0 || size % P !== 0) throw new Error('--planet must divide --size');
  return size / P;
}

/** Validate the planet geometry shared by the CLI and the plan: P, size N and tile. */
export function checkPlanetSize(P, size, tile) {
  const f = checkPlanetP(P, size);
  if (!isInt(tile) || tile <= 0 || tile % f !== 0) throw new Error('--tile must be divisible by --size / --planet');
  return f;
}

/**
 * Streaming writer for a .planet file. Each `write(name, face, data)` adds one deflate stream
 * to the payload and records its absolute offset and compressed length in the header, which
 * `finish()` appends together with the two magic markers. The caller owns the stream and does
 * the .part -> final rename (and the cleanup on failure).
 */
export class PlanetWriter {
  constructor({ stream, size, bakeSize, type, seed, overrides = {}, spec, info, textures, level = 6 }) {
    if (!stream || typeof stream.write !== 'function' || typeof stream.end !== 'function') throw new Error('PlanetWriter needs a writable stream');
    checkPlanetP(size, bakeSize); // the tile rule is checked by the baker
    if (!isInt(level) || level < 0 || level > 9) throw new Error('Invalid deflate level');
    if (!Array.isArray(textures) || !textures.length) throw new Error('A planet needs at least one texture');
    const names = new Set();
    this.textures = textures.map((t) => {
      if (!t || typeof t.name !== 'string' || !t.name || t.name.includes(':') || names.has(t.name)) throw new Error(`Invalid planet texture: ${JSON.stringify(t?.name)}`);
      if (typeof t.format !== 'string' || !t.format) throw new Error(`Invalid format for planet texture ${t.name}`);
      if (!isInt(t.bytesPerPixel) || t.bytesPerPixel < 1 || t.bytesPerPixel > 16) throw new Error(`Invalid bytesPerPixel for planet texture ${t.name}`);
      names.add(t.name);
      return { name: t.name, format: t.format, bytesPerPixel: t.bytesPerPixel, faces: [] };
    });
    this.byName = new Map(this.textures.map((t) => [t.name, t]));
    this.size = size; this.bakeSize = bakeSize; this.level = level;
    this.meta = { type, seed, overrides, spec, info };
    this.stream = stream;
    this.error = null;
    this.offset = 0;
    this.deflates = new Set();
    this.written = new Set();
    stream.on('error', (e) => { this.error = this.error || e; });
    this.ready = (async () => {
      await writeAll(stream, MAGIC);
      this.offset += MAGIC.length;
    })();
    this.ready.catch((e) => { this.error = this.error || e; });
  }

  /** Add one face: `data` must be exactly size*size*bytesPerPixel tightly packed pixels. */
  async write(name, face, data) {
    await this.ready;
    if (this.error) throw this.error;
    const tex = this.byName.get(name);
    if (!tex) throw new Error(`Unknown planet texture: ${name}`);
    if (!isInt(face) || face < 0 || face >= 6) throw new Error(`Invalid planet face: ${face}`);
    const expected = this.size * this.size * tex.bytesPerPixel;
    if (!Buffer.isBuffer(data) || data.length !== expected) throw new Error(`Planet face ${name}/${FACES[face]} is ${data?.length ?? 0} bytes, expected ${expected}`);
    const key = `${name} ${face}`;
    if (this.written.has(key)) throw new Error(`Duplicate planet face: ${name}/${FACES[face]}`);
    this.written.add(key);

    const offset = this.offset;
    const deflate = createDeflate({ level: this.level });
    this.deflates.add(deflate);
    deflate.on('error', (e) => { this.error = this.error || e; });
    let length = 0;
    const pump = (async () => {
      for await (const chunk of deflate) {
        await this.ready;
        await writeAll(this.stream, chunk);
        this.offset += chunk.length;
        length += chunk.length;
      }
    })();
    pump.catch((e) => { this.error = this.error || e; });
    await new Promise((resolve, reject) => {
      deflate.once('error', reject);
      deflate.end(data, resolve);
    });
    await pump;
    this.deflates.delete(deflate);
    if (this.error) throw this.error;
    tex.faces[face] = { offset, length };
  }

  /** Append the JSON header, its length and the trailing magic, then close the stream. */
  async finish() {
    await this.ready;
    if (this.error) throw this.error;
    for (const t of this.textures) for (let f = 0; f < 6; f++) {
      if (!t.faces[f]) throw new Error(`Planet texture ${t.name} is missing face ${FACES[f]}`);
    }
    const header = {
      version: 1,
      type: this.meta.type,
      seed: this.meta.seed,
      overrides: this.meta.overrides,
      spec: this.meta.spec,
      size: this.size,
      bakeSize: this.bakeSize,
      info: this.meta.info,
      textures: this.textures.map((t) => ({ name: t.name, format: t.format, bytesPerPixel: t.bytesPerPixel, faces: t.faces })),
    };
    const json = Buffer.from(JSON.stringify(header), 'utf8');
    await writeAll(this.stream, json); this.offset += json.length;
    const len = Buffer.alloc(4);
    len.writeUInt32LE(json.length, 0);
    await writeAll(this.stream, len); this.offset += 4;
    await writeAll(this.stream, MAGIC); this.offset += 8;
    await new Promise((resolve, reject) => {
      const onError = (e) => { cleanup(); reject(e); };
      const cleanup = () => this.stream.off('error', onError);
      this.stream.once('error', onError);
      this.stream.end(() => { cleanup(); resolve(); });
    });
    if (this.error) throw this.error;
  }

  /** Abandon an in-progress file (the caller deletes the .part afterwards). */
  abort() {
    for (const d of this.deflates) { try { d.destroy(); } catch {} }
    try { this.stream.destroy(); } catch {}
  }
}

/**
 * Parse a .planet file from a Buffer (or a path). Checks both magic markers, the header length
 * and every face's bounds and inflated size. Returns the header plus the six raw faces per
 * texture, keyed by name.
 */
export function parsePlanet(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : readFileSync(buffer);
  if (buf.length < 8 + 4 + 8) throw new Error('Not a planet file: too short');
  if (!buf.subarray(0, 8).equals(MAGIC)) throw new Error('Not a planet file: bad leading magic');
  if (!buf.subarray(buf.length - 8).equals(MAGIC)) throw new Error('Not a planet file: bad trailing magic');
  const headerEnd = buf.length - 12;         // 4-byte length + trailing magic
  const headerLen = buf.readUInt32LE(headerEnd);
  const start = headerEnd - headerLen;       // the header sits at the end of the payload
  if (headerLen < 2 || start < 8) throw new Error('Invalid planet header length');
  let header;
  try { header = JSON.parse(buf.toString('utf8', start, headerEnd)); } catch (e) { throw new Error(`Invalid planet header JSON: ${e.message}`); }
  if (!header || typeof header !== 'object' || header.version !== 1) throw new Error('Unsupported planet version');
  const size = header.size;
  if (!isPowerOfTwo(size) || size < 256 || size > 4096) throw new Error('Invalid planet size');
  if (!Array.isArray(header.textures) || !header.textures.length) throw new Error('Invalid planet textures');
  const textures = new Map();
  for (const t of header.textures) {
    if (!t || typeof t.name !== 'string' || !isInt(t.bytesPerPixel) || t.bytesPerPixel < 1) throw new Error('Invalid planet texture entry');
    if (!Array.isArray(t.faces) || t.faces.length !== 6) throw new Error(`Planet texture ${t.name} does not have six faces`);
    const faces = [];
    for (let f = 0; f < 6; f++) {
      const e = t.faces[f];
      if (!e || !isInt(e.offset) || !isInt(e.length) || e.length < 0 || e.offset < 8 || e.offset + e.length > start) throw new Error(`Invalid face ${FACES[f]} of ${t.name}`);
      const raw = inflateSync(buf.subarray(e.offset, e.offset + e.length));
      const want = size * size * t.bytesPerPixel;
      if (raw.length !== want) throw new Error(`Face ${FACES[f]} of ${t.name} inflates to ${raw.length} bytes, expected ${want}`);
      faces.push(raw);
    }
    textures.set(t.name, faces);
  }
  return { header, textures, face: (name, f) => textures.get(name)?.[f] };
}

/** Async form of parsePlanet, for a path, Buffer or Uint8Array. */
export async function readPlanet(file) {
  if (Buffer.isBuffer(file)) return parsePlanet(file);
  if (file instanceof Uint8Array) return parsePlanet(Buffer.from(file));
  return parsePlanet(file);
}

export { MAGIC as PLANET_MAGIC, FACES as PLANET_FACES };
