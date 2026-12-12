// Tests for tools/bake-maps.mjs: no npm dependencies, no Chrome required.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { request as httpRequest } from 'node:http';
import { inflateSync, crc32 } from 'node:zlib';
import { Writable } from 'node:stream';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNGWriter, HDRWriter, createState, createRequestHandler, parseArgs, validateOptions } from '../tools/bake-maps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collector() {
  const chunks = [];
  const stream = new Writable({ write(c, _e, cb) { chunks.push(Buffer.from(c)); cb(); } });
  stream.on('error', () => {});
  return { stream, bytes: () => Buffer.concat(chunks) };
}

/** Independent PNG decoder: checks CRCs, inflates, unfilters Up/None. */
function decodePNG(buf) {
  assert.deepEqual(Array.from(buf.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  let off = 8, ihdr = null, srgb = false;
  const idat = [];
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    const crc = buf.readUInt32BE(off + 8 + len);
    assert.equal(crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])), crc, `CRC mismatch in ${type}`);
    if (type === 'IHDR') ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], colorType: data[9] };
    if (type === 'sRGB') srgb = true;
    if (type === 'IDAT') idat.push(Buffer.from(data));
    if (type === 'IEND') { off += 12 + len; break; }
    off += 12 + len;
  }
  assert.ok(ihdr, 'missing IHDR');
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[ihdr.colorType];
  assert.ok(channels, `unexpected colour type ${ihdr.colorType}`);
  const stride = ihdr.width * channels * (ihdr.depth / 8);
  const inflated = inflateSync(Buffer.concat(idat));
  assert.equal(inflated.length, ihdr.height * (stride + 1));
  const pixels = Buffer.alloc(stride * ihdr.height);
  let p = 0;
  for (let y = 0; y < ihdr.height; y++) {
    const filter = inflated[p++];
    const line = inflated.subarray(p, p + stride); p += stride;
    assert.ok(filter === 0 || filter === 2, `unexpected filter ${filter}`);
    for (let x = 0; x < stride; x++) {
      const up = y ? pixels[(y - 1) * stride + x] : 0;
      pixels[y * stride + x] = (line[x] + (filter === 2 ? up : 0)) & 255;
    }
  }
  return { ...ihdr, channels, srgb, pixels };
}

function decodeHDR(buf) {
  const text = buf.toString('latin1');
  assert.ok(text.startsWith('#?RADIANCE\n'));
  assert.match(text, /FORMAT=32-bit_rle_rgbe/);
  const m = /-Y (\d+) \+X (\d+)\n/.exec(text);
  assert.ok(m, 'missing resolution line');
  const height = +m[1], width = +m[2];
  const start = m.index + m[0].length;
  assert.equal(buf.length - start, width * height * 4, 'flat scanlines expected');
  const pixels = [];
  for (let i = 0; i < width * height; i++) {
    const o = start + i * 4, k = 2 ** (buf[o + 3] - 128) / 256;
    pixels.push([buf[o] * k, buf[o + 1] * k, buf[o + 2] * k]);
  }
  return { width, height, pixels };
}

/** Reassemble tile pieces into whole scanline rows, clipping the last tile in each direction. */
function tileRowSource(width, height, bpp, tile, pixel) {
  const src = Buffer.alloc(width * height * bpp);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixel(src, (y * width + x) * bpp, x, y);
  const stitch = (start, rows) => {
    const row = Buffer.alloc(width * rows * bpp);
    for (let y = 0; y < rows; y++) for (let x = 0; x < width; x += tile) {
      const w = Math.min(tile, width - x);
      src.copy(row, (y * width + x) * bpp, ((start + y) * width + x) * bpp, ((start + y) * width + x + w) * bpp);
    }
    return row;
  };
  return { src, stitch };
}

test('PNG 8-bit: several tile pieces with a narrower last tile, decoded byte-for-byte', async () => {
  const width = 500, height = 7, channels = 3, tile = 200;
  const { src, stitch } = tileRowSource(width, height, channels, tile, (buf, o, x, y) => {
    for (let c = 0; c < channels; c++) buf[o + c] = (x * 7 + y * 13 + c * 29) & 255;
  });
  const { stream, bytes } = collector();
  const writer = new PNGWriter({ width, height, channels, depth: 8, srgb: true, level: 6, stream });
  await writer.write(stitch(0, 3)); // first row of tiles: rows 0..2
  await writer.write(stitch(3, 4)); // second row of tiles: rows 3..6
  await writer.finish();
  const img = decodePNG(bytes());
  assert.equal(img.depth, 8);
  assert.equal(img.colorType, 2);
  assert.equal(img.srgb, true);
  assert.equal(img.width, width);
  assert.equal(img.height, height);
  assert.deepEqual(img.pixels, src);
});

test('PNG 16-bit: big-endian samples stitched with a narrower last tile, decoded byte-for-byte', async () => {
  const width = 333, height = 5, channels = 1, tile = 128;
  const { src, stitch } = tileRowSource(width, height, channels * 2, tile, (buf, o, x, y) => {
    const v = (x * 31 + y * 17) & 0xffff;
    buf[o] = v >> 8; buf[o + 1] = v & 255;
  });
  const { stream, bytes } = collector();
  const writer = new PNGWriter({ width, height, channels, depth: 16, level: 9, stream });
  await writer.write(stitch(0, 2));
  await writer.write(stitch(2, 3));
  await writer.finish();
  const img = decodePNG(bytes());
  assert.equal(img.depth, 16);
  assert.equal(img.colorType, 0);
  assert.equal(img.srgb, false);
  assert.deepEqual(img.pixels, src);
});

test('HDR: float RGB -> RGBE round-trip within mantissa precision', async () => {
  const width = 130, height = 4, tile = 64;
  const source = Buffer.alloc(width * height * 12);
  const dv = new DataView(source.buffer);
  const value = (x, y, c) => ((x + y) % 17 === 0 && c === 1) ? 0 : ((x * 13 + y * 7 + c * 5) % 97) / 20 + (c === 2 ? 2.5 : 0);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) dv.setFloat32((y * width + x) * 12 + c * 4, value(x, y, c), true);
  const stitch = (start, rows) => {
    const row = Buffer.alloc(width * rows * 12);
    for (let y = 0; y < rows; y++) for (let x = 0; x < width; x += tile) {
      const w = Math.min(tile, width - x);
      source.copy(row, (y * width + x) * 12, ((start + y) * width + x) * 12, ((start + y) * width + x + w) * 12);
    }
    return row;
  };
  const { stream, bytes } = collector();
  const writer = new HDRWriter({ width, height, comment: 'test bake', stream });
  await writer.write(stitch(0, 2));
  await writer.write(stitch(2, 2));
  await writer.finish();
  const img = decodeHDR(bytes());
  assert.equal(img.width, width);
  assert.equal(img.height, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    // RGBE shares one 8-bit mantissa exponent across R/G/B: small channels inherit the
    // quantisation step of the largest one, so the tolerance is relative to that pixel's max.
    const pixel = [0, 1, 2].map((c) => value(x, y, c));
    const tol = Math.max(...pixel) * 0.01 + 1e-4;
    for (let c = 0; c < 3; c++) {
      const want = pixel[c], got = img.pixels[y * width + x][c];
      assert.ok(Math.abs(got - want) <= tol, `RGBE precision at ${x},${y},${c}: ${got} vs ${want} (tol ${tol})`);
    }
  }
});

async function withServer(state, fn) {
  const server = createServer(createRequestHandler(state));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    await fn(port);
  } finally {
    for (const w of state.writers.values()) w.stream.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
const post = (port, url, body) => fetch(`http://127.0.0.1:${port}${url}`, { method: 'POST', body });

test('piece endpoint rejects out-of-order, wrong-size, unknown and wrong-length pieces', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'bake-pieces-'));
  try {
    const state = createState({ token: 'tok', root: ROOT, out: tmp, level: 6 });
    const plan = {
      size: 64, tile: 32, faces: ['px'], window: { x: 0, y: 0, width: 64, height: 64 },
      maps: [{ id: 'albedo', file: 'albedo.png', kind: 'png', channels: 1, depth: 8, srgb: false }],
      meta: {}, spec: {},
    };
    await withServer(state, async (port) => {
      const q = (extra) => `/__tiles/piece?token=tok&map=${extra.map || 'albedo'}&face=0&x=${extra.x}&y=${extra.y}&width=${extra.w}&height=${extra.h}`;
      let r = await post(port, '/__tiles/plan?token=tok', JSON.stringify(plan));
      assert.equal(r.status, 200);
      const data = Buffer.alloc(32 * 32, 7);
      r = await post(port, q({ map: 'albedo', x: 0, y: 0, w: 32, h: 32 }), data);
      assert.equal(r.status, 200);
      r = await post(port, q({ x: 0, y: 0, w: 32, h: 32 }), data); // expected x=32
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /[Oo]ut-of-order/);
      r = await post(port, q({ map: 'nope', x: 32, y: 0, w: 32, h: 32 }), data);
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /Unknown piece/);
      r = await post(port, q({ x: 32, y: 0, w: 16, h: 32 }), Buffer.alloc(16 * 32));
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /Wrong piece size/);
      r = await post(port, q({ x: 32, y: 0, w: 32, h: 32 }), Buffer.alloc(10));
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /Body length/);
      r = await post(port, '/__tiles/plan', JSON.stringify(plan)); // no token
      assert.equal(r.status, 403);
    });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

function rawGet(port, p, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: p, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('static serving rejects .. traversal and symlink escapes', async () => {
  const base = mkdtempSync(path.join(tmpdir(), 'bake-paths-'));
  try {
    const root = path.join(base, 'root');
    mkdirSync(root);
    const outside = path.join(base, 'secret.txt');
    writeFileSync(outside, 'SECRET');
    writeFileSync(path.join(root, 'index.html'), '<h1>ok</h1>');
    symlinkSync(outside, path.join(root, 'link.txt'));
    const state = createState({ token: 'tok', root, out: path.join(base, 'out') });
    await withServer(state, async (port) => {
      for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/link.txt']) {
        const r = await rawGet(port, p);
        assert.notEqual(r.status, 200, `${p} was served`);
        assert.ok(!r.body.includes('SECRET'), `${p} leaked the file`);
      }
      const ok = await rawGet(port, '/index.html');
      assert.equal(ok.status, 200);
      assert.match(ok.body, /ok/);
    });
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('static serving refuses dot files and dot folders, also through a symlink', async () => {
  const base = mkdtempSync(path.join(tmpdir(), 'bake-dots-'));
  try {
    const root = path.join(base, '.hidden', 'root'); // the project itself may sit under a dot folder
    mkdirSync(path.join(root, '.git'), { recursive: true });
    mkdirSync(path.join(root, 'src'));
    for (const f of ['.git/config', '.env', 'src/.secret']) writeFileSync(path.join(root, f), 'SECRET');
    writeFileSync(path.join(root, 'index.html'), '<h1>ok</h1>');
    symlinkSync(path.join(root, '.env'), path.join(root, 'env.txt'));
    symlinkSync(path.join(root, '.git'), path.join(root, 'gitdir'));
    const state = createState({ token: 'tok', root, out: path.join(base, 'out') });
    await withServer(state, async (port) => {
      for (const p of ['/.git/config', '/.env', '/src/.secret', '/%2egit/config', '/%252egit/config', '/./index.html', '/env.txt', '/gitdir/config']) {
        const r = await rawGet(port, p);
        assert.equal(r.status, 403, p);
        assert.ok(!r.body.includes('SECRET'), `${p} leaked the file`);
      }
      assert.equal((await rawGet(port, '/index.html')).status, 200);
    });
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('only requests addressed to 127.0.0.1 or localhost on this port are answered', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'bake-host-'));
  try {
    const state = createState({ token: 'tok', root: ROOT, out: tmp });
    await withServer(state, async (port) => {
      for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) assert.equal((await rawGet(port, '/index.html', { Host: host })).status, 200, host);
      for (const host of [`evil.example:${port}`, 'evil.example', '127.0.0.1', `127.0.0.1:${port + 1}`, `localhost.evil.example:${port}`, `[::1]:${port}`]) {
        assert.equal((await rawGet(port, '/index.html', { Host: host })).status, 403, host);
        assert.equal((await rawGet(port, '/__tiles/plan?token=tok', { Host: host, 'Content-Length': '0' }, 'POST')).status, 403, `POST ${host}`);
      }
      assert.equal(state.plan, null);
    });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('--world reads an exported file, names the output after it and replaces --type/--seed/--overrides', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ws-world-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'wet-one.json');
  writeFileSync(file, JSON.stringify({ app: 'worldsmith', version: 1, type: 'terran', seed: 11, overrides: {} }));
  const parse = (...extra) => validateOptions(parseArgs(['--world', file, '--size', '1024', ...extra]));
  assert.ok(parse().out.endsWith(path.join('dist', 'maps', 'wet-one-1024')));
  for (const extra of [['--type', 'terran'], ['--seed', '2'], ['--overrides', '{}']]) assert.throws(() => parse(...extra), /cannot be combined/);
  writeFileSync(file, JSON.stringify({ clouds: { coverage: 0.2 } }));
  assert.throws(() => parse(), /names a world type/);
  writeFileSync(file, 'not json');
  assert.throws(() => parse(), /cannot read/);
});
