// Tests for tools/planet-file.mjs and the --planet path of tools/bake-maps.mjs. No Chrome needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, validateOptions, pageExpression, createState, createRequestHandler, abortState } from '../tools/bake-maps.mjs';
import { PlanetWriter, parsePlanet, readPlanet, checkPlanetSize } from '../tools/planet-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

/** Deterministic RGBA bytes for a pixel of one downsampled face. */
const pixel = (face, x, y, o) => {
  const v = (n) => (face * 37 + x * 11 + y * 7 + n * 101) & 255;
  return [v(0), v(1), v(2), 255][o];
};
function faceData(face, P = 256) {
  const buf = Buffer.alloc(P * P * 4);
  for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) for (let c = 0; c < 4; c++) buf[(y * P + x) * 4 + c] = pixel(face, x, y, c);
  return buf;
}

const PLANET = { size: 256, textures: [{ name: 'albedo', format: 'srgb8a8', bytesPerPixel: 4 }], info: { source: 'test' } };
const plan = () => ({
  size: 512, tile: 256, faces: FACES.slice(), window: { x: 0, y: 0, width: 512, height: 512 },
  maps: [], meta: {}, spec: { name: 'Test world', terrain: { heightScale: 0.01 } }, planet: PLANET,
});
const stateFor = (out) => createState({
  token: 'tok', root: ROOT, out, level: 6, preview: false,
  planet: 256, type: 'terran', seed: 11, overrides: { ocean: true },
});

async function withServer(state, fn) {
  const server = createServer(createRequestHandler(state));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try { await fn(server.address().port); }
  finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
}
const post = (port, url, body) => fetch(`http://127.0.0.1:${port}${url}`, { method: 'POST', body });
/** write streams open their file in their own time: wait for it, however busy the machine is */
async function until(condition, what, ms = 20000) {
  for (const t0 = Date.now(); !condition(); await new Promise((r) => setTimeout(r, 5))) assert.ok(Date.now() - t0 < ms, `timed out waiting for ${what}`);
}

test('CLI validates --planet and --no-maps and forwards them to the page', () => {
  const base = ['--type', 'terran', '--seed', '11', '--size', '4096'];
  const withPlanet = (extra) => validateOptions(parseArgs([...base, '--planet', '1024', '--tile', '256', ...extra]));
  const o = withPlanet(['--no-maps']);
  assert.equal(o.planet, 1024);
  assert.equal(o['no-maps'], true);
  assert.deepEqual(o.maps, []);
  const expr = pageExpression({ size: 4096, tile: 256, planet: 1024, maps: [], token: 'x' });
  assert.match(expr, /"planet":1024/);
  assert.match(expr, /"maps":\[\]/);
  assert.equal(checkPlanetSize(1024, 4096, 256), 4);

  const rejects = (argv, re) => assert.throws(() => validateOptions(parseArgs([...base, ...argv])), re);
  rejects(['--no-maps', '--tile', '256'], /--no-maps requires --planet/);
  rejects(['--planet', '1000', '--tile', '256'], /power of two/);
  rejects(['--planet', '8192', '--tile', '256'], /power of two/);
  rejects(['--planet', '512', '--tile', '100'], /divisible/);
  rejects(['--planet', '512', '--tile', '256', '--faces', 'px'], /all six faces/);
  rejects(['--planet', '512', '--tile', '256', '--window', '0,0,100,100'], /--window/);
  rejects(['--planet', '512', '--tile', '256', '--no-maps', '--maps', 'albedo'], /--no-maps/);
});

test('plan validation rejects a missing, wrong-sized or partial planet', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-planet-plan-'));
  try {
    const cases = [
      [{ ...plan(), planet: undefined }, /missing its planet/],
      [{ ...plan(), planet: { ...PLANET, size: 512 } }, /does not match/],
      [{ ...plan(), planet: { ...PLANET, size: 256 }, faces: FACES.slice(0, 2) }, /all six faces/],
      [{ ...plan(), planet: { ...PLANET, size: 256 }, window: { x: 32, y: 0, width: 480, height: 512 } }, /whole face/],
      [{ ...plan(), planet: { ...PLANET, size: 256 }, tile: 151 }, /planet geometry/],
    ];
    for (const [p, re] of cases) {
      const state = stateFor(tmp);
      await withServer(state, async (port) => {
        const r = await post(port, '/__tiles/plan?token=tok', JSON.stringify(p));
        assert.equal(r.status, 400, JSON.stringify(p));
        assert.match((await r.json()).error, re);
      });
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('a tiny planet round-trips through the HTTP handler and reader byte for byte', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-planet-roundtrip-'));
  try {
    const state = stateFor(tmp);
    await withServer(state, async (port) => {
      let r = await post(port, '/__tiles/plan?token=tok', JSON.stringify(plan()));
      assert.equal(r.status, 200, await r.text());
      // Two downsampled tiles per face; order is face-major, rows top to bottom.
      for (let f = 0; f < 6; f++) for (const y of [0, 128]) for (const x of [0, 128]) {
        const data = Buffer.alloc(128 * 128 * 4);
        for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) for (let c = 0; c < 4; c++) data[(j * 128 + i) * 4 + c] = pixel(f, x + i, y + j, c);
        r = await post(port, `/__tiles/piece?token=tok&map=planet%3Aalbedo&face=${f}&x=${x}&y=${y}&width=128&height=128`, data);
        assert.equal(r.status, 200, `${f},${x},${y}: ${await r.text()}`);
      }
      await state.done;
    });
    assert.equal(state.completed.size, state.total);
    assert.ok(existsSync(state.planetFinal));
    const { header, face } = await readPlanet(state.planetFinal);
    assert.equal(header.version, 1);
    assert.deepEqual([header.type, header.seed, header.size, header.bakeSize], ['terran', 11, 256, 512]);
    assert.deepEqual(header.overrides, { ocean: true });
    assert.deepEqual(header.spec, plan().spec);
    assert.deepEqual(header.info, PLANET.info);
    assert.equal(header.textures.length, 1);
    assert.deepEqual(header.textures[0].faces.map((e) => Object.keys(e)), Array.from({ length: 6 }, () => ['offset', 'length']));
    for (let f = 0; f < 6; f++) assert.ok(face('albedo', f).equals(faceData(f)), `face ${FACES[f]} differs`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('planet pieces reject out-of-order, wrong-size and wrong-length data', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-planet-bad-'));
  try {
    const state = stateFor(tmp);
    await withServer(state, async (port) => {
      assert.equal((await post(port, '/__tiles/plan?token=tok', JSON.stringify(plan()))).status, 200);
      const q = (x, y, w, h, map = 'planet%3Aalbedo') => `/__tiles/piece?token=tok&map=${map}&face=0&x=${x}&y=${y}&width=${w}&height=${h}`;
      const data = Buffer.alloc(128 * 128 * 4, 3);
      assert.equal((await post(port, q(0, 0, 128, 128), data)).status, 200);
      let r = await post(port, q(0, 0, 128, 128), data); // x should be 128
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /[Oo]ut-of-order/);
      r = await post(port, q(128, 0, 64, 128), Buffer.alloc(64 * 128 * 4));
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /Wrong planet piece size/);
      r = await post(port, q(128, 0, 128, 128), Buffer.alloc(10));
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /Body length/);
      r = await post(port, q(0, 0, 128, 128, 'planet%3Anope'), data);
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /Unknown planet texture/);
    });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('aborting a bake deletes the .part file and leaves no final planet', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-planet-abort-'));
  try {
    const state = stateFor(tmp);
    await withServer(state, async (port) => {
      assert.equal((await post(port, '/__tiles/plan?token=tok', JSON.stringify(plan()))).status, 200);
      const part = `${state.planetFinal}.part`;
      const data = Buffer.alloc(128 * 128 * 4, 9);
      assert.equal((await post(port, '/__tiles/piece?token=tok&map=planet%3Aalbedo&face=0&x=0&y=0&width=128&height=128', data)).status, 200);
      await until(() => existsSync(part), 'the partial file');
      abortState(state);
      assert.ok(!existsSync(part), 'the partial file was left behind');
      assert.ok(!existsSync(state.planetFinal), 'a partial file was renamed');
    });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('the reader validates the magic, header and inflated face sizes', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-planet-reader-'));
  try {
    const file = path.join(tmp, 'tiny.planet');
    const { createWriteStream } = await import('node:fs');
    const writer = new PlanetWriter({
      stream: createWriteStream(file), size: 256, bakeSize: 256, type: 'terran', seed: 1,
      overrides: {}, spec: {}, info: {}, textures: PLANET.textures,
    });
    await writer.write('albedo', 0, faceData(0));
    await writer.write('albedo', 1, faceData(1));
    await writer.write('albedo', 2, faceData(2));
    await writer.write('albedo', 3, faceData(3));
    await writer.write('albedo', 4, faceData(4));
    await writer.write('albedo', 5, faceData(5));
    await writer.finish();
    const buf = await import('node:fs').then((fs) => fs.readFileSync(file));
    assert.equal(buf.subarray(0, 8).toString('ascii'), 'WSPLANET');
    assert.equal(buf.subarray(-8).toString('ascii'), 'WSPLANET');
    assert.ok(parsePlanet(buf).face('albedo', 5).equals(faceData(5)));
    const broken = Buffer.from(buf); broken[0] = 88;
    assert.throws(() => parsePlanet(broken), /leading magic/);
    const short = Buffer.from(buf.subarray(0, 12));
    assert.throws(() => parsePlanet(short), /bad trailing magic|header length|too short/);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
