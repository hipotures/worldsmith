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
  const sources = [];
  const glu = {
    compiling: new Set(), compileQueue: [], ext: {}, pumpCompiles() {},
    screenSchedule(source, opts) { sources.push([source, JSON.stringify(opts.defines || {})]); },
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
  assert.equal(viewer.pumpPrewarm(), false);
  assert.equal(sources.length, 4);
  const T = WS.gen.terrain;
  for (const id of ['rust-desert', 'boreal', 'olive-marble', 'super-earth']) {
    const s = WS.gen.createSpec(id, 42);
    const f = T.resolveFeatures(s);
    const elevation = T.elevationSource(T.elevationModules(s), T.composeFeatures(f, 'elevation'));
    assert.ok(sources.some(([src]) => src === elevation), id);
    if (id === 'rust-desert') continue;
    const surface = T.surfaceSource(s, T.composeFeatures(f, 'surface'));
    assert.ok(sources.some(([src, defs]) => src === surface.source && defs === JSON.stringify(surface.defines)), id);
  }
});
