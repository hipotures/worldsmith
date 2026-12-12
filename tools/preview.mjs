// Preview images of a tiled export (tools/bake-maps.mjs): <out>/preview/
//   world_map.png  equirectangular albedo, 4096 x 2048            (all six faces exported in full)
//   globes.png     two lit orthographic globes: from +Z and -Z    (all six faces exported in full)
//   faces.png      contact sheet of the exported faces            (a subset of faces, or a window)
//   detail.png     one full-resolution albedo crop
// The globes are a quick look, not the app's renderer: no atmosphere, water reflections or city lights.
// The builder is fed the pieces of an export as they arrive and keeps only small downsampled planes;
// previewExport() rebuilds the same images from the PNGs of an earlier export.
import { createReadStream, createWriteStream, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { createInflate } from 'node:zlib';
import path from 'node:path';
import { PNGWriter } from './bake-maps.mjs';

const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
const PLANE_MAX = 2048;   // longer side of a downsampled face
const SAMPLES = 4;        // source samples per preview pixel and axis (box filter)
const DETAIL = { width: 1920, height: 1080 };
const LINEAR = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** 2.2);
const encode = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : (v ** (1 / 2.2) * 255 + 0.5) | 0);
/** the maps the previews read: bytes per pixel of a piece, kept channels, value of channel c of the pixel at byte o */
const INPUTS = {
  'albedo': { bpp: 3, channels: 3, read: (d, o, c) => LINEAR[d[o + c]] },
  'normal:object': { bpp: 6, channels: 3, read: (d, o, c) => ((d[o + 2 * c] << 8) | d[o + 2 * c + 1]) / 65535 * 2 - 1 },
  'clouds': { bpp: 4, channels: 1, read: (d, o) => d[o] / 255 },
};

/** sample positions of one axis: `length` source pixels onto `out` preview pixels, ascending */
function axis(length, out) {
  const pos = [], owner = [], count = new Uint8Array(out);
  for (let i = 0; i < out; i++) {
    const lo = Math.floor((i * length) / out), hi = Math.floor(((i + 1) * length) / out);
    const n = Math.min(SAMPLES, hi - lo);
    for (let k = 0; k < n; k++) { pos.push(lo + Math.floor(((k + 0.5) * (hi - lo)) / n)); owner.push(i); }
    count[i] = n;
  }
  return { pos, owner, count };
}
/** index of the first sample position >= v */
function lowerBound(a, v) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; }
  return lo;
}

export class PreviewBuilder {
  /** faces: indices 0..5; window: {x, y, width, height} in face pixels; size: face edge; maps: exported map ids */
  constructor({ faces, window, size, maps }) {
    this.faces = faces.slice();
    this.window = { ...window };
    this.size = size;
    this.maps = new Set(maps.filter((id) => INPUTS[id]));
    this.enabled = this.maps.has('albedo');
    this.full = faces.length === 6 && window.width === size && window.height === size;
    const k = Math.min(1, PLANE_MAX / Math.max(window.width, window.height));
    this.width = Math.max(1, Math.round(window.width * k));
    this.height = Math.max(1, Math.round(window.height * k));
    this.ax = axis(window.width, this.width);
    this.ay = axis(window.height, this.height);
    this.planes = new Map();   // "map face" -> Float32Array of sums
    this.detail = null;
  }

  plane(map, face) {
    const key = `${map} ${face}`;
    let p = this.planes.get(key);
    if (!p) { p = new Float32Array(this.width * this.height * INPUTS[map].channels); this.planes.set(key, p); }
    return p;
  }

  /** one piece of the export; x, y are relative to the window */
  add({ map, face, x, y, width, height, data }) {
    if (!this.enabled || !this.maps.has(map)) return;
    const input = INPUTS[map], { bpp, channels } = input, { ax, ay } = this, sum = this.plane(map, face);
    const i0 = lowerBound(ax.pos, x), i1 = lowerBound(ax.pos, x + width);
    for (let j = lowerBound(ay.pos, y); j < ay.pos.length && ay.pos[j] < y + height; j++) {
      const row = (ay.pos[j] - y) * width, line = ay.owner[j] * this.width;
      for (let i = i0; i < i1; i++) {
        const o = (row + ax.pos[i] - x) * bpp, t = (line + ax.owner[i]) * channels;
        for (let c = 0; c < channels; c++) sum[t + c] += input.read(data, o, c);
      }
    }
    if (map === 'albedo') this.consider(face, width, height, data);
  }

  /** keep the crop of this piece if it is the most varied so far (coasts, ridges, ice edges) */
  consider(face, width, height, data) {
    const w = Math.min(DETAIL.width, width), h = Math.min(DETAIL.height, height);
    // up to 3 x 3 candidate positions inside the piece, each judged on 48 x 27 luminance samples
    const starts = (all, part) => [...new Set([0, (all - part) >> 1, all - part])];
    for (const y of starts(height, h)) for (const x of starts(width, w)) {
      let s = 0, s2 = 0, n = 0;
      for (let j = 0; j < 27; j++) for (let i = 0; i < 48; i++) {
        const o = ((y + Math.floor(((j + 0.5) * h) / 27)) * width + x + Math.floor(((i + 0.5) * w) / 48)) * 3;
        const l = 0.21 * data[o] + 0.72 * data[o + 1] + 0.07 * data[o + 2];
        s += l; s2 += l * l; n++;
      }
      const score = (s2 / n - (s / n) ** 2) * ((w * h) / (DETAIL.width * DETAIL.height));
      if (this.detail && score <= this.detail.score) continue;
      const crop = Buffer.allocUnsafe(w * h * 3);
      for (let r = 0; r < h; r++) {
        const from = ((y + r) * width + x) * 3;
        crop.set(data.subarray(from, from + w * 3), r * w * 3);
      }
      this.detail = { score, face, width: w, height: h, data: crop };
    }
  }

  /** the averaged planes of one map, indexed by face (undefined where the map was not exported) */
  averages(map) {
    const out = [];
    if (!this.maps.has(map)) return out;
    const { channels } = INPUTS[map], { ax, ay, width, height } = this;
    for (const face of this.faces) {
      const sum = this.planes.get(`${map} ${face}`);
      if (!sum) continue;
      const p = new Float32Array(sum.length);
      for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
        const n = ax.count[i] * ay.count[j];
        for (let c = 0, t = (j * width + i) * channels; c < channels; c++) p[t + c] = sum[t + c] / n;
      }
      out[face] = p;
    }
    return out;
  }

  /** write the preview images into <outDir>/preview; returns their paths relative to outDir */
  async write(outDir) {
    if (!this.enabled) return [];
    mkdirSync(path.join(outDir, 'preview'), { recursive: true });
    const written = [];
    const save = async (name, width, height, data) => {
      const rel = `preview/${name}`, file = path.join(outDir, rel), part = `${file}.part`;
      const stream = createWriteStream(part);
      const png = new PNGWriter({ width, height, channels: 3, depth: 8, srgb: true, level: 6, stream });
      try { await png.write(data); await png.finish(); } catch (e) { png.abort(); rmSync(part, { force: true }); throw e; }
      renameSync(part, file);
      written.push(rel);
    };
    const albedo = this.averages('albedo');
    if (this.full) {
      const planes = { albedo, normal: this.averages('normal:object'), clouds: this.averages('clouds'), size: this.width };
      await save('world_map.png', 4096, 2048, worldMap(planes, 4096, 2048));
      await save('globes.png', 4096, 2048, globes(planes, 2048));
    } else {
      const sheet = contactSheet(albedo, this.faces, this.width, this.height);
      await save('faces.png', sheet.width, sheet.height, sheet.data);
    }
    if (this.detail) await save('detail.png', this.detail.width, this.detail.height, this.detail.data);
    return written;
  }
}

// ------------------------------------------------------------------------------------------------ projections
/** direction -> [face, u, v] with u, v in -1..1 (OpenGL cube map convention, as in the exported images) */
export function locate(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  if (ax >= ay && ax >= az) return x > 0 ? [0, -z / ax, -y / ax] : [1, z / ax, -y / ax];
  if (ay >= az) return y > 0 ? [2, x / ay, z / ay] : [3, x / ay, -z / ay];
  return z > 0 ? [4, x / az, -y / az] : [5, -x / az, -y / az];
}
/** bilinear lookup of channel-interleaved square face planes, clamped to the face */
function lookup(planes, size, channels, face, u, v, out) {
  const p = planes[face];
  const x = Math.min(size - 1, Math.max(0, ((u + 1) / 2) * size - 0.5)), y = Math.min(size - 1, Math.max(0, ((v + 1) / 2) * size - 0.5));
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(size - 1, x0 + 1), y1 = Math.min(size - 1, y0 + 1), fx = x - x0, fy = y - y0;
  for (let c = 0; c < channels; c++) {
    const a = p[(y0 * size + x0) * channels + c], b = p[(y0 * size + x1) * channels + c];
    const d = p[(y1 * size + x0) * channels + c], e = p[(y1 * size + x1) * channels + c];
    out[c] = (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
  }
  return out;
}

/** u = 0.5 looks along +Z, longitude increases toward +X, the first row is the north pole */
function worldMap({ albedo, size }, W, H) {
  const out = Buffer.alloc(W * H * 3), a = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    const lat = (0.5 - (j + 0.5) / H) * Math.PI;
    for (let i = 0; i < W; i++) {
      const lon = ((i + 0.5) / W - 0.5) * 2 * Math.PI;
      const [f, u, v] = locate(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
      lookup(albedo, size, 3, f, u, v, a);
      for (let c = 0; c < 3; c++) out[(j * W + i) * 3 + c] = encode(a[c]);
    }
  }
  return out;
}

function globes({ albedo, normal, clouds, size }, G) {
  const out = Buffer.alloc(2 * G * G * 3), a = [0, 0, 0], n = [0, 0, 0], k = [0];
  const length = Math.hypot(-0.45, 0.35, 0.82);
  for (let side = 0; side < 2; side++) {
    const s = side ? -1 : 1;   // the second globe is seen from -Z, with the sun turned along
    const Lx = (s * -0.45) / length, Ly = 0.35 / length, Lz = (s * 0.82) / length;
    for (let j = 0; j < G; j++) {
      const y = -(((j + 0.5) / G) * 2 - 1) * 1.04;
      for (let i = 0; i < G; i++) {
        const X = (((i + 0.5) / G) * 2 - 1) * 1.04, r2 = X * X + y * y;
        if (r2 >= 1) continue;
        const x = s * X, z = s * Math.sqrt(1 - r2);
        const [f, u, v] = locate(x, y, z);
        lookup(albedo, size, 3, f, u, v, a);
        if (normal[f]) lookup(normal, size, 3, f, u, v, n); else { n[0] = x; n[1] = y; n[2] = z; }
        const cover = clouds[f] ? 0.85 * lookup(clouds, size, 1, f, u, v, k)[0] : 0;
        const len = Math.hypot(n[0], n[1], n[2]) || 1;
        const diffuse = Math.min(1, Math.max(0, (n[0] * Lx + n[1] * Ly + n[2] * Lz) / len));
        const sphere = Math.min(1, Math.max(0, x * Lx + y * Ly + z * Lz));
        for (let c = 0; c < 3; c++) {
          const ground = a[c] * (0.03 + 1.5 * diffuse);
          out[(j * 2 * G + side * G + i) * 3 + c] = encode(ground * (1 - cover) + (0.03 + 0.95 * sphere) * cover);
        }
      }
    }
  }
  return out;
}

/** the exported faces side by side, at most three per row and 1024 px on the longer side of a cell */
function contactSheet(albedo, faces, pw, ph) {
  const shown = faces.filter((f) => albedo[f]);
  const k = Math.min(1, 1024 / Math.max(pw, ph)), cw = Math.max(1, Math.round(pw * k)), ch = Math.max(1, Math.round(ph * k));
  const cols = Math.min(3, shown.length), gap = 8;
  const width = cols * cw + (cols - 1) * gap, height = Math.ceil(shown.length / cols) * (ch + gap) - gap;
  const data = Buffer.alloc(width * height * 3);
  shown.forEach((face, n) => {
    const x0 = (n % cols) * (cw + gap), y0 = Math.floor(n / cols) * (ch + gap), p = albedo[face];
    for (let j = 0; j < ch; j++) {
      const y = Math.floor((j * ph) / ch), y1 = Math.max(y + 1, Math.floor(((j + 1) * ph) / ch));
      for (let i = 0; i < cw; i++) {
        const x = Math.floor((i * pw) / cw), x1 = Math.max(x + 1, Math.floor(((i + 1) * pw) / cw));
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let b = y; b < y1; b++) for (let a = x; a < x1; a++) s += p[(b * pw + a) * 3 + c];
          data[((y0 + j) * width + x0 + i) * 3 + c] = encode(s / ((x1 - x) * (y1 - y)));
        }
      }
    }
  });
  return { width, height, data };
}

// ------------------------------------------------------------------------------------------------ earlier exports
/**
 * Streaming PNG decoder (non-interlaced, 8 or 16 bit, all five filters). onBand(rows, y, count, info) receives
 * `bandRows` unfiltered scanlines at a time (fewer at the end) in a buffer that is reused for the next band.
 */
export async function readPNG(file, bandRows, onBand) {
  const inflate = createInflate();
  let info = null;
  const feed = (async () => {
    let pending = Buffer.alloc(0), signature = false, type = null, left = 0, header = [];
    for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      for (;;) {
        if (!signature) {
          if (pending.length < 8) break;
          if (pending.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file} is not a PNG file`);
          pending = pending.subarray(8); signature = true;
        } else if (type === null) {
          if (pending.length < 8) break;
          left = pending.readUInt32BE(0); type = pending.toString('latin1', 4, 8); pending = pending.subarray(8);
        } else if (left) {
          if (!pending.length) break;
          const part = pending.subarray(0, Math.min(left, pending.length));
          pending = pending.subarray(part.length); left -= part.length;
          if (type === 'IHDR') header.push(Buffer.from(part));
          else if (type === 'IDAT' && !inflate.write(Buffer.from(part))) await once(inflate, 'drain');
        } else {
          if (pending.length < 4) break;   // CRC
          pending = pending.subarray(4);
          if (type === 'IHDR') {
            const h = Buffer.concat(header);
            const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[h[9]];
            if (!channels || (h[8] !== 8 && h[8] !== 16) || h[12]) throw new Error(`${file}: unsupported PNG format`);
            info = { width: h.readUInt32BE(0), height: h.readUInt32BE(4), depth: h[8], channels };
          }
          type = null;
        }
      }
    }
    inflate.end();
  })();
  feed.catch((e) => inflate.destroy(e));
  let band = null, line = null, previous = null, filled = 0, row = 0, inBand = 0;
  for await (const out of inflate) {
    if (!band) {
      const stride = info.width * info.channels * (info.depth / 8);
      band = Buffer.alloc(stride * Math.min(bandRows, info.height));
      line = Buffer.alloc(stride + 1);
      previous = Buffer.alloc(stride);
    }
    const stride = previous.length, bpp = info.channels * (info.depth / 8);
    for (let at = 0; at < out.length;) {
      const n = Math.min(line.length - filled, out.length - at);
      out.copy(line, filled, at, at + n);
      filled += n; at += n;
      if (filled < line.length) break;
      if (row >= info.height) throw new Error(`${file}: more image data than the header declares`);
      unfilter(line, previous, band, inBand * stride, bpp, file);
      previous.set(band.subarray(inBand * stride, (inBand + 1) * stride));
      filled = 0; row++; inBand++;
      if (inBand * stride === band.length || row === info.height) {
        await onBand(band.subarray(0, inBand * stride), row - inBand, inBand, info);
        inBand = 0;
      }
    }
  }
  await feed;
  if (!info || row !== info.height) throw new Error(`${file}: truncated PNG (${row} rows)`);
  return info;
}

/** line = filter byte + filtered scanline -> out[at ...] */
function unfilter(line, up, out, at, bpp, file) {
  const type = line[0], n = up.length;
  if (type === 0) line.copy(out, at, 1);
  else if (type === 2) for (let i = 0; i < n; i++) out[at + i] = line[i + 1] + up[i];
  else if (type === 1) for (let i = 0; i < n; i++) out[at + i] = line[i + 1] + (i >= bpp ? out[at + i - bpp] : 0);
  else if (type === 3) for (let i = 0; i < n; i++) out[at + i] = line[i + 1] + (((i >= bpp ? out[at + i - bpp] : 0) + up[i]) >> 1);
  else if (type === 4) {
    for (let i = 0; i < n; i++) {
      const a = i >= bpp ? out[at + i - bpp] : 0, b = up[i], c = i >= bpp ? up[i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      out[at + i] = line[i + 1] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    }
  } else throw new Error(`${file}: unknown PNG filter ${type}`);
}

/** rebuild the previews of an export folder from its metadata.json and PNGs; returns the paths written */
export async function previewExport(dir, log = () => {}) {
  const meta = JSON.parse(readFileSync(path.join(dir, 'metadata.json'), 'utf8'));
  const faces = meta.faces.map((f) => FACES.indexOf(f));
  if (faces.some((f) => f < 0)) throw new Error('metadata.json names an unknown face');
  const builder = new PreviewBuilder({ faces, window: meta.window, size: meta.size, maps: meta.maps.map((m) => m.id) });
  if (!builder.enabled) { log('No previews: the export has no albedo map.'); return []; }
  for (const map of meta.maps) {
    const input = INPUTS[map.id];
    if (!input) continue;
    for (const face of faces) {
      const name = `${path.basename(map.file, '.png')}_${FACES[face]}.png`;
      log(`Reading ${name}`);
      // albedo is fed in the export's own tile grid, so the detail crop comes out the same as during the bake
      const band = map.id === 'albedo' ? meta.tile : 256;
      await readPNG(path.join(dir, name), band, (data, y, rows, info) => {
        const { width, height } = meta.window;
        if (info.width !== width || info.height !== height || info.channels * (info.depth / 8) !== input.bpp) {
          throw new Error(`${name} does not match metadata.json`);
        }
        const step = map.id === 'albedo' ? meta.tile : width;
        for (let x = 0; x < width; x += step) {
          const w = Math.min(step, width - x);
          let piece = data;
          if (w !== width) {
            piece = Buffer.allocUnsafe(w * rows * input.bpp);
            for (let r = 0; r < rows; r++) data.copy(piece, r * w * input.bpp, (r * width + x) * input.bpp, (r * width + x + w) * input.bpp);
          }
          builder.add({ map: map.id, face, x, y, width: w, height: rows, data: piece });
        }
      });
    }
  }
  return builder.write(dir);
}
