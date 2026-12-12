// Tests for tools/preview.mjs: no npm dependencies, no Chrome required.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, createWriteStream, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { deflateSync, crc32 } from 'node:zlib';
import path from 'node:path';
import { PNGWriter, parseArgs, validateOptions } from '../tools/bake-maps.mjs';
import { PreviewBuilder, previewExport, readPNG } from '../tools/preview.mjs';

const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
const temp = (t) => { const d = mkdtempSync(path.join(tmpdir(), 'ws-preview-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const COLOURS = [[200, 20, 20], [20, 200, 20], [20, 20, 200], [200, 200, 20], [20, 200, 200], [200, 20, 200]];

async function pixels(file) {
  let data, info;
  info = await readPNG(file, 1e9, (rows) => { data = Buffer.from(rows); });
  return { ...info, data };
}
const at = (img, x, y) => [...img.data.subarray((y * img.width + x) * 3, (y * img.width + x) * 3 + 3)];
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);

/** one tile of a face: pixels as a function of the window position */
function piece(face, x, y, width, height, pixel) {
  const data = Buffer.alloc(width * height * 3);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) data.set(pixel(x + i, y + j), (j * width + i) * 3);
  return { map: 'albedo', face, x, y, width, height, data };
}

test('downsampling across tile boundaries equals one whole piece', () => {
  const size = 4500, pixel = (x, y) => [x % 251, y % 241, (x + y) % 239];
  const options = { faces: [4], window: { x: 0, y: 0, width: size, height: size }, size, maps: ['albedo'] };
  const whole = new PreviewBuilder(options), tiled = new PreviewBuilder(options);
  whole.add(piece(4, 0, 0, size, size, pixel));
  for (let y = 0; y < size; y += 1999) for (let x = 0; x < size; x += 1999) {
    tiled.add(piece(4, x, y, Math.min(1999, size - x), Math.min(1999, size - y), pixel));
  }
  const a = whole.averages('albedo')[4], b = tiled.averages('albedo')[4];
  assert.equal(a.length, 2048 * 2048 * 3);
  let worst = 0;   // the order of the additions differs, so only rounding may
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  assert.ok(worst < 1e-5, `averages differ by ${worst}`);
});

test('a full cube puts every face in its place, and --preview-only rebuilds identical images', async (t) => {
  const dir = temp(t), size = 64, tile = 32;
  const window = { x: 0, y: 0, width: size, height: size };
  const builder = new PreviewBuilder({ faces: [0, 1, 2, 3, 4, 5], window, size, maps: ['albedo'] });
  for (let f = 0; f < 6; f++) {
    // a marker column makes the detail crop depend on the content
    const pixel = (x) => (f === 2 && x === 40 ? [255, 255, 255] : COLOURS[f]);
    for (let y = 0; y < size; y += tile) for (let x = 0; x < size; x += tile) builder.add(piece(f, x, y, tile, tile, pixel));
    const stream = createWriteStream(path.join(dir, `albedo_${FACES[f]}.png`));
    const writer = new PNGWriter({ width: size, height: size, channels: 3, depth: 8, stream });
    await writer.write(piece(f, 0, 0, size, size, pixel).data);
    await writer.finish();
  }
  const written = await builder.write(dir);
  assert.deepEqual(written, ['preview/world_map.png', 'preview/globes.png', 'preview/detail.png']);
  const map = await pixels(path.join(dir, 'preview/world_map.png'));
  assert.deepEqual([map.width, map.height], [4096, 2048]);
  assert.ok(near(at(map, 2048, 1024), COLOURS[4]), 'centre is +Z');
  assert.ok(near(at(map, 3072, 1024), COLOURS[0]), 'east of centre is +X');
  assert.ok(near(at(map, 1024, 1024), COLOURS[1]), 'west of centre is -X');
  assert.ok(near(at(map, 0, 1024), COLOURS[5]), 'the edge is -Z');
  assert.ok(near(at(map, 2048, 0), COLOURS[2]), 'the first row is the north pole');
  assert.ok(near(at(map, 2048, 2047), COLOURS[3]), 'the last row is the south pole');
  const globe = await pixels(path.join(dir, 'preview/globes.png'));
  assert.deepEqual(at(globe, 0, 0), [0, 0, 0], 'space is black');
  assert.ok(at(globe, 1024, 1024)[1] > 100, 'the lit +Z face shows its colour');

  const before = written.map((f) => readFileSync(path.join(dir, f)));
  writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ size, tile, faces: FACES, window, maps: [{ id: 'albedo', file: 'albedo.png' }] }));
  assert.deepEqual(await previewExport(dir), written);
  written.forEach((f, i) => assert.ok(readFileSync(path.join(dir, f)).equals(before[i]), `${f} differs`));
});

test('a subset of faces gives a contact sheet', async (t) => {
  const dir = temp(t), window = { x: 0, y: 0, width: 40, height: 20 };
  const builder = new PreviewBuilder({ faces: [1, 4], window, size: 64, maps: ['albedo'] });
  for (const f of [1, 4]) builder.add(piece(f, 0, 0, 40, 20, () => COLOURS[f]));
  assert.deepEqual(await builder.write(dir), ['preview/faces.png', 'preview/detail.png']);
  const sheet = await pixels(path.join(dir, 'preview/faces.png'));
  assert.deepEqual([sheet.width, sheet.height], [88, 20]);
  assert.ok(near(at(sheet, 5, 5), COLOURS[1]) && near(at(sheet, 60, 5), COLOURS[4]));
});

test('without albedo there are no previews, and --no-preview parses', async (t) => {
  const dir = temp(t);
  const builder = new PreviewBuilder({ faces: [0], window: { x: 0, y: 0, width: 8, height: 8 }, size: 8, maps: ['height'] });
  assert.deepEqual(await builder.write(dir), []);
  assert.ok(!existsSync(path.join(dir, 'preview')));
  const o = validateOptions(parseArgs(['--type', 'terran', '--seed', '1', '--size', '64', '--no-preview']));
  assert.equal(o['no-preview'], true);
  assert.ok(validateOptions(parseArgs(['--preview-only', dir]))['preview-only'], 'needs no type, seed or size');
});

test('the decoder handles all five PNG filters across IDAT chunks', async (t) => {
  const dir = temp(t), width = 7, height = 10, bpp = 6, stride = width * bpp;
  const raw = Buffer.from(Array.from({ length: stride * height }, (_, i) => (i * 37 + (i >> 3) * 11) & 255));
  const filtered = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const type = y % 5;
    filtered[y * (stride + 1)] = type;
    for (let i = 0; i < stride; i++) {
      const v = raw[y * stride + i], a = i >= bpp ? raw[y * stride + i - bpp] : 0;
      const b = y ? raw[(y - 1) * stride + i] : 0, c = y && i >= bpp ? raw[(y - 1) * stride + i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
      filtered[y * (stride + 1) + 1 + i] = (v - guess) & 255;
    }
  }
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data]), out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), out.length - 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 16; ihdr[9] = 2;
  const z = deflateSync(filtered), file = path.join(dir, 'f.png');
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', z.subarray(0, 5)), chunk('IDAT', z.subarray(5)), chunk('IEND', Buffer.alloc(0))]));
  const bands = [];
  await readPNG(file, 3, (rows) => bands.push(Buffer.from(rows)));
  assert.equal(bands.length, 4);
  assert.ok(Buffer.concat(bands).equals(raw));
});
