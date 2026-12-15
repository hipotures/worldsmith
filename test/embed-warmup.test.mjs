import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const WS = loadGenerator(fileURLToPath(new URL('../', import.meta.url)), /core\/gl\.js/);
vm.runInNewContext(readFileSync(new URL('../src/embed.js', import.meta.url), 'utf8'), { window: { WS } });

test('embedded terrain checks errors only after the draw fence signals', () => {
  const calls = [];
  let ready = false;
  const gl = {
    TIMEOUT_EXPIRED: 1, OUT_OF_MEMORY: 2,
    fenceSync: () => ({}), flush() {}, deleteSync() {},
    clientWaitSync: () => ready ? 0 : 1,
    getError() { calls.push('check'); return 0; },
  };
  const q = new WS.core.gl.TaskQueue({ gl, resetState() {} });
  q.push(() => calls.push('draw'));
  q.push(() => calls.push('end'), { barrier: true, fenceBefore: true });
  q.pump();
  q.pump();
  assert.deepEqual(calls, ['draw']);
  ready = true;
  q.pump();
  assert.deepEqual(calls, ['draw', 'end', 'check']);
});

test('idle warmup schedules matching terrain sources only on parallel compilers', () => {
  const sources = [], targets = [], buffers = [];
  let ready = false, drawCount = 0, released = 0, deleted = 0;
  const gl = {
    CONDITION_SATISFIED: 1, TIMEOUT_EXPIRED: 2,
    NONE: 0, COLOR_ATTACHMENT0: 10, drawBuffers(list) { buffers.push(Array.from(list)); },
    fenceSync: () => ({}), flush() {}, bindFramebuffer() {},
    clientWaitSync: () => ready ? 1 : 2,
    deleteSync() { deleted++; },
  };
  const glu = {
    compiling: new Set(), compileQueue: [], ext: {}, pumpCompiles() {},
    gl, programs: new Map(), resetState() {},
    textureCube({ size, format }) {
      assert.equal(size, 1);
      return { format, dispose() { released++; } };
    },
    framebuffer(list) { targets.push(Array.from(list, t => t.format)); },
    drawFullscreen() { drawCount++; },
    screenSchedule(source, opts) {
      sources.push([source, JSON.stringify(opts.defines || {})]);
      return { use: () => ({ set() {} }) };
    },
  };
  WS.render.Engine = class {
    settings = {};
    queue = {};
    glu = glu;
  };
  const viewer = WS.embed.createViewer({});
  assert.equal(viewer.pumpPrewarm(), false);
  glu.ext.parallel = {};
  glu.compiling.add('sky');
  assert.equal(viewer.pumpPrewarm(), true);
  assert.equal(sources.length, 0);
  glu.compiling.clear();
  assert.equal(viewer.pumpPrewarm(), true);
  assert.equal(viewer.pumpPrewarm(), true);
  assert.equal(drawCount, 1);
  assert.equal(viewer.pumpPrewarm(), true);
  assert.equal(drawCount, 1, 'no second draw while the fence is pending');
  ready = true;
  for (let n = 0; n < 6; n++) assert.equal(viewer.pumpPrewarm(), true);
  assert.equal(viewer.pumpPrewarm(), false);
  assert.equal(sources.length, 6);
  assert.equal(drawCount, 6);
  assert.equal(deleted, 6);
  assert.equal(released, 22);
  assert.equal(viewer.getDiagnostics().warmDraws.length, 6);
  const T = WS.gen.terrain;
  for (const [i, id, seed] of [[0, 'desert', 53030], [3, 'jasper-marble', 56601]]) {
    const s = WS.gen.createSpec(id, seed);
    const f = T.resolveFeatures(s);
    assert.ok(T.surfaceHasEmissive(s, f) && !T.surfaceHasLights(s, f) && T.cloudUsesTint(s));
    assert.deepEqual(targets[i], ['r32f', 'rgba8', 'rgba8', 'rgba8', 'rgba8', 'rgba8']);
    assert.deepEqual(targets[i + 1], ['srgb8a8', 'rgba8', 'r11g11b10f']);
    assert.deepEqual(targets[i + 2], ['rgba8', 'rgba8']);
    const clouds = T.cloudSource(s, T.composeFeatures(f, 'clouds'));
    assert.equal(sources[i + 2][0] === clouds.source, true);
    assert.equal(sources[i + 2][1], JSON.stringify(clouds.defines));
  }
  for (const id of ['rust-desert', 'boreal', 'olive-marble', 'super-earth']) {
    const s = WS.gen.createSpec(id, 42);
    const f = T.resolveFeatures(s);
    const elevation = T.elevationSource(T.elevationModules(s), T.composeFeatures(f, 'elevation'));
    assert.ok(sources.some(([src]) => src === elevation), id);
    if (id === 'rust-desert') continue;
    const surface = T.surfaceSource(s, T.composeFeatures(f, 'surface'));
    assert.ok(sources.some(([src, defs]) => src === surface.source && defs === JSON.stringify(surface.defines)), id);
  }

  // The inspector can request a particular seed after startup warmup is finished.
  viewer.queuePrewarm('ice-giant', 1, {});
  assert.equal(viewer.pumpPrewarm(), false);
  viewer.queuePrewarm('fungal', 564643, {});
  viewer.queuePrewarm('badlands', 372997, { moons: [] });
  for (let n = 0; n < 4; n++) assert.equal(viewer.pumpPrewarm(), true);
  assert.equal(viewer.pumpPrewarm(), false);
  assert.deepEqual(buffers, [[10, 11, 12, 0, 14]]);
  assert.equal(viewer.getDiagnostics().warmDraws.at(-1), 'badlands#372997/clouds');
  glu.screenSchedule = () => ({ checked: true });
  viewer.queuePrewarm('badlands', 21049, {});
  assert.equal(viewer.pumpPrewarm(), true);
  assert.equal(viewer.pumpPrewarm(), false);
  assert.equal(drawCount, 9);
});
