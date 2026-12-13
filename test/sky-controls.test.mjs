// Tests for the Sky controls (src/ui/controls/sky.js): one group for every world, the kind select, the cosmos-only
// controls, the star density and the seed.  No npm dependencies, no Chrome: the panel's DOM is judged in screenshots.
//   node --test test/sky-controls.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = loadGenerator(root);
const CT = WS.controls, K = WS.gen.sky;
// values cross the vm boundary: compare them as plain data
const plain = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const same = (a, b, msg) => assert.deepEqual(plain(a), plain(b), msg);

const WORLDS = [['terran', 3], ['gas-giant', 4], ['barren', 7]];
const PATHS = [
  'sky.kind',
  'sky.cosmos.galaxy.brightness',
  'sky.cosmos.nebula.brightness',
  'sky.starDensity',
  'sky.cosmos.lens.kind',
  'sky.seed',
];
const COSMOS_ONLY = ['sky.cosmos.galaxy.brightness', 'sky.cosmos.nebula.brightness', 'sky.cosmos.lens.kind'];
/** the controls of one group; `raw` keeps the ranges the schema declares, `all` keeps the ones whose `when` is false */
const group = (spec, opts = { all: true, raw: true }) => CT.build(spec, null, opts).find((g) => g.id === 'sky');
const byPath = (g, p) => g.controls.find((c) => c.path === p);

test('every world has the "Sky" group, with the six controls in the order the viewer meets them', () => {
  for (const [type, seed] of WORLDS) {
    const spec = WS.gen.createSpec(type, seed);
    const g = group(spec);
    assert.ok(g, `${type}: the group exists`);
    same([g.title, g.order], ['Sky', 67], `${type}: after Aurora (66), before Companion sun (68)`);
    same(g.controls.map((c) => c.path), PATHS, `${type}: the controls and their order`);
    for (const c of g.controls) {
      assert.ok(typeof c.hint === 'string' && c.hint.trim().length > 0, `${type}: ${c.path} has a hint`);
      assert.equal(c.random, false, `${type}: ${c.path} is not randomised`);
      assert.equal(c.cost, 'live', `${type}: ${c.path} re-bakes the sky live`);
    }
    same(g.controls.map((c) => c.type), ['select', 'range', 'range', 'range', 'select', 'seed']);
    assert.equal(byPath(g, 'sky.kind').def, 'auto');
    assert.equal(byPath(g, 'sky.cosmos.galaxy.brightness').def, 1);
    assert.equal(byPath(g, 'sky.cosmos.nebula.brightness').def, 1);
    assert.equal(byPath(g, 'sky.starDensity').def, 1);
    assert.equal(byPath(g, 'sky.cosmos.lens.kind').def, 'none');
    same([byPath(g, 'sky.seed').min, byPath(g, 'sky.seed').max], [1, 999999]);
    for (const p of ['sky.cosmos.galaxy.brightness', 'sky.cosmos.nebula.brightness', 'sky.starDensity']) {
      const c = byPath(g, p);
      same([c.min, c.max, c.step], [0, 3, 0.05], p);
      assert.equal(c.format, 'x', p);
    }
  }
});

test('the kind select reads the vistas when the panel is built, in order, and defaults to automatic', () => {
  const spec = WS.gen.createSpec('terran', 3);
  const base = group(spec);
  const ids = K.KINDS.map((k) => k.id);   // the vistas of the project (the test adds two more of its own below and removes them again)
  same(byPath(base, 'sky.kind').options.map((o) => o[0]), ['auto', 'cosmos', ...ids, 'classic'], 'the default, the cosmos sky, the vistas of the project, then classic');
  assert.equal(CT.value(spec, byPath(base, 'sky.kind')), 'auto', 'a spec with no sky.kind is automatic');
  // two vistas that appear after the file was loaded: the select is built from the live array
  const added = [{ id: 'fake-vista', label: 'Fake vista' }, { id: 'other-vista' }];
  K.KINDS.push(...added);
  try {
    const g = group(spec);
    same(byPath(g, 'sky.kind').options, [
      ['auto', 'Default (classic sky)'],
      ['cosmos', "Cosmos (the world's own vista)"],
      ...K.KINDS.slice(0, ids.length).map((k) => [k.id, k.label || k.id]),
      ['fake-vista', 'Fake vista'],
      ['other-vista', 'other-vista'],
      ['classic', 'Classic sky'],
    ]);
  } finally {
    for (const kind of added) K.KINDS.splice(K.KINDS.indexOf(kind), 1);
  }
  same(byPath(group(spec), 'sky.kind').options.map((o) => o[0]), ['auto', 'cosmos', ...ids, 'classic'], 'the test tidied up after itself');
});

test('the cosmos-only controls follow WS.gen.sky.mode: classic hides them, cosmos shows them', () => {
  const classic = WS.gen.createSpec('terran', 3);
  classic.sky.kind = 'classic';
  const cosmos = WS.gen.createSpec('terran', 3);
  cosmos.sky.kind = 'cosmos';
  assert.equal(K.mode(classic), 'classic');
  assert.equal(K.mode(cosmos), 'cosmos');
  const g = group(classic);
  for (const p of COSMOS_ONLY) {
    assert.equal(byPath(g, p).when(classic), false, `${p}: hidden for the classic sky`);
    assert.equal(byPath(g, p).when(cosmos), true, `${p}: shown for the cosmos sky`);
  }
  // the star density and the seed belong to both pipelines
  assert.equal(byPath(g, 'sky.starDensity').when, undefined);
  assert.equal(byPath(g, 'sky.seed').when, undefined);
  const shown = (spec) => CT.build(spec, null).find((x) => x.id === 'sky').controls.filter((c) => c.type !== 'action').map((c) => c.path);
  same(shown(classic), ['sky.kind', 'sky.starDensity', 'sky.seed'], 'classic: no cosmos controls');
  same(shown(cosmos), PATHS, 'cosmos: all six');
});

test('the sanitizer keeps good sky values and drops or clamps bad ones', () => {
  const trusted = WS.gen.createSpec('barren', 7);
  const good = CT.sanitize({
    sky: {
      kind: 'classic', seed: 4242,
      cosmos: { galaxy: { brightness: 2.4 }, nebula: { brightness: 0.5 }, lens: { kind: 'einstein' } },
    },
  }, trusted);
  assert.equal(good.sky.kind, 'classic');
  assert.equal(good.sky.seed, 4242);
  assert.equal(good.sky.cosmos.galaxy.brightness, 2.4);
  assert.equal(good.sky.cosmos.nebula.brightness, 0.5);
  assert.equal(good.sky.cosmos.lens.kind, 'einstein');
  const bad = CT.sanitize({
    sky: {
      kind: 'nonsense', seed: 0,
      cosmos: { galaxy: { brightness: 99 }, nebula: { brightness: -5 }, lens: { kind: 'sun' } },
    },
  }, trusted);
  assert.equal(bad.sky.kind, undefined, 'a kind that is not on offer is dropped');
  assert.equal(bad.sky.seed, 1, 'a seed below the range is clamped to it');
  assert.equal(bad.sky.cosmos.galaxy.brightness, 3, 'a brightness above the range is clamped to it');
  assert.equal(bad.sky.cosmos.nebula.brightness, 0, 'a brightness below the range is clamped to it');
  assert.equal(bad.sky.cosmos.lens.kind, undefined, 'a wonder that is not on offer is dropped');
});

test('the other groups are where they were, and the sky controls live only in the sky group', () => {
  for (const [type, seed] of WORLDS) {
    const spec = WS.gen.createSpec(type, seed);
    const groups = CT.build(spec, null);
    const ids = groups.map((g) => g.id);
    assert.ok(ids.includes('star2'), `${type}: the Companion sun is still there`);
    for (const other of groups) {
      if (other.id === 'sky') continue;
      assert.ok(!other.controls.some((c) => /^sky\./.test(c.path || '')), `${type}/${other.id}: no sky control outside the Sky group`);
    }
  }
  const terran = WS.gen.createSpec('terran', 3);
  const groups = CT.build(terran, null), ids = groups.map((g) => g.id);
  for (const id of ['atmosphere', 'clouds', 'aurora', 'star2', 'sky']) assert.ok(ids.includes(id), `terran: ${id}`);
  assert.ok(ids.indexOf('aurora') < ids.indexOf('sky'), 'Sky (67) comes after Aurora (66)');
  assert.ok(ids.indexOf('sky') < ids.indexOf('star2'), 'Sky (67) comes before Companion sun (68)');
  const orders = new Map(groups.map((g) => [g.id, g.order]));
  same([orders.get('atmosphere'), orders.get('clouds'), orders.get('aurora'), orders.get('sky'), orders.get('star2')], [60, 62, 66, 67, 68]);
});
