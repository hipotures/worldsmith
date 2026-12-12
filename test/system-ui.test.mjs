// Tests for the moon controls (src/ui/controls/moons.js): the schema of the two views and the list logic behind the moon list.
// No npm dependencies, no Chrome: the cards' DOM is looked at in screenshots (tools/shoot.mjs), everything else is data.
//   node --test test/system-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = loadGenerator(root);
const S = WS.gen.system, CT = WS.controls, L = CT.moonLogic, LIM = S.LIMITS;
const { v3 } = WS.core.math;
const DEG = Math.PI / 180;
const plain = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));   // values cross the vm boundary: compare them as plain data
const same = (a, b, msg) => assert.deepEqual(plain(a), plain(b), msg);
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} vs ${b}`);
const moonView = (type = 'terran', seed = 3, system = {}, rest = {}) => WS.gen.createSpec(type, seed, { system: { giant: { enabled: true }, ...system }, ...rest });
/** the controls of one group; `raw` keeps the ranges the schema declares, `all` keeps the ones whose `when` is false */
const group = (spec, id, opts = { all: true, raw: true }) => CT.build(spec, null, opts).find((g) => g.id === id);
const buttons = (g) => g.controls.filter((c) => c.type === 'action').flatMap((c) => c.buttons || [c]);
const pathsOf = (g) => g.controls.filter((c) => c.type !== 'action').map((c) => c.path);
const byPath = (g, p) => g.controls.find((c) => c.path === p);
const TYPES = [['terran', 3], ['ocean', 2], ['desert', 9], ['glacial', 5], ['lava', 1], ['barren', 4], ['ecumenopolis', 8], ['super-earth', 6]];

test('every terrestrial world offers one collapsed "Giant in the sky" with the switch off; the rest unfolds with the giant', () => {
  for (const [type, seed] of TYPES) {
    const spec = WS.gen.createSpec(type, seed);
    assert.equal('system' in spec, false, `${type} has no system by default`);
    const g = group(spec, 'system', {});
    assert.equal(g.title, 'Giant in the sky');
    assert.equal(g.order, 71, 'right after Rings and moons (70)');
    assert.equal(CT.build(spec, null).find((x) => x.id === 'rings').order, 70);
    same(g.controls.map((c) => c.path), ['system.giant.enabled'], `${type}: only the switch before there is a giant`);
    assert.equal(typeof g.widget, 'function', `${type}: the starting systems sit above it`);
    assert.equal(g.controls[0].type, 'toggle');
    assert.equal(CT.value(spec, g.controls[0]), false);
    // nothing else changed for it: the other groups are the same as ever (no moon control anywhere else)
    for (const other of CT.build(spec, null)) if (other.id !== 'system') assert.ok(!other.controls.some((c) => /^system\./.test(c.path || '')), `${type}/${other.id}`);
    const open = moonView(type, seed);
    const full = group(open, 'system', {});
    assert.ok(full.controls.length > 15, `${type}: ${full.controls.length} controls with the giant on`);
  }
  // the order the viewer meets them in: the giant, the world, the orbit, the spin, the light, then the buttons
  const names = group(moonView(), 'system', {}).controls.map((c) => (c.type === 'action' ? c.label : c.path));
  const at = (p) => names.indexOf(p);
  assert.ok(at('system.giant.enabled') < at('system.giant.typeId') && at('system.giant.typeId') < at('system.giant.seed') && at('system.giant.seed') < at('system.moon.orbit'));
  assert.equal(at('physical.radiusKm'), -1, 'the size of this moon is in the Size group, with every world\'s');
  assert.ok(at('system.moon.orbit') < at('system.position') && at('system.position') < at('Orbit position presets') && at('Orbit position presets') < at('system.moon.ecc'));
  assert.ok(at('system.moon.retro') < at('system.moon.lock') && at('system.moon.tilt') < at('system.shine') && at('system.eclipses') < at('system.showSiblings') && at('system.showSiblings') < at('Giant tools'));
});

test('the preset row and the tools are buttons that do what they say', () => {
  const g = group(moonView(), 'system', {});
  const presets = g.controls.find((c) => c.label === 'Orbit position presets');
  same(presets.buttons.map((b) => b.label), ['Full', 'Gibbous', 'Half', 'Crescent', 'Eclipse']);
  const calls = [];
  const app = { patch: (...a) => calls.push(['patch', ...a]), leaveMoon: () => calls.push(['leave']), setTime: (t) => calls.push(['time', t]) };
  for (const b of presets.buttons) b.run(app);
  same(calls.map((c) => c[2]), [0, 55, 90, 140, 180]);
  assert.ok(calls.every((c) => c[0] === 'patch' && c[1] === 'system.position'));
  same(L.POSITIONS.map((p) => p[1]), [0, 55, 90, 140, 180]);
  const tools = g.controls.find((c) => c.label === 'Giant tools').buttons;
  same(tools.map((b) => b.label), ['Next eclipse', 'Reframe camera'], 'the way back to the giant is a click on it in the sky, not a button');
});

test('every control path of the moon view is a spec path once the giant is on, and the schema default is what the finalizer fills', () => {
  for (const [type, seed] of TYPES) {
    const spec = moonView(type, seed);
    const g = group(spec, 'system');
    for (const c of g.controls.filter((x) => x.type !== 'action')) {
      if (c.path === 'system.position') continue;              // only there once somebody sets it: the default is a gibbous giant
      const v = WS.gen.getPath(spec, c.path);
      assert.notEqual(v, undefined, `${type}: ${c.path} exists`);
      if (c.type === 'toggle') assert.equal(typeof v, 'boolean', c.path);
      else if (c.type === 'range') assert.ok(Number.isFinite(v) && v >= c.min - 1e-9 && v <= c.max + 1e-9, `${type}: ${c.path} = ${v} inside [${c.min}, ${c.max}]`);
      else if (c.type === 'seed') assert.ok(Number.isInteger(v) && v >= c.min && v <= c.max, c.path);
      else if (c.type === 'select') assert.ok(c.options.some(([id]) => id === v), `${c.path}: ${v}`);
    }
    // the schema's own default is the value the finalizer fills when nobody chose one
    for (const [p, def] of [['system.eclipses', true], ['system.showSiblings', true], ['system.shine', 1], ['system.clock', 1], ['system.moon.retro', false], ['system.moon.ecc', 0], ['system.moon.incl', 0], ['system.moon.tilt', 0]]) {
      assert.equal(byPath(g, p).def, def, `${p} default`);
      assert.equal(WS.gen.getPath(spec, p), def, `${type}: ${p} is its default`);
    }
    assert.equal(byPath(g, 'system.moon.lock').def, true);
    assert.equal(spec.system.moon.lock, spec.system.moon.orbit < S.LOCK_WITHIN);
  }
  // the orbit position is read from the spec when somebody has set it
  const set = moonView('terran', 3, { position: 140 });
  assert.equal(CT.value(set, byPath(group(set, 'system'), 'system.position')), 140);
  assert.equal(byPath(group(moonView(), 'system'), 'system.position').def, 55, 'the default giant is gibbous');
  // the giant's own choices are among the options
  const g = group(moonView(), 'system');
  const options = byPath(g, 'system.giant.typeId').options.map(([id]) => id);
  same(options.sort(), WS.gen.visibleTypes().filter((t) => t.family === 'gas').map((t) => t.id).sort());
});

test('the moon view\'s ranges are the model\'s limits', () => {
  const g = group(moonView(), 'system');
  const range = (p) => { const c = byPath(g, p); return [c.min, c.max]; };
  same(range('system.moon.orbit'), LIM.orbit);
  same(range('system.moon.ecc'), LIM.ecc);
  same(range('system.moon.incl'), LIM.incl);
  same(range('system.moon.tilt'), LIM.tilt);
  same(range('system.moon.spinHours'), LIM.spinHours);
  same(range('system.shine'), LIM.shine);
  same(range('system.clock'), LIM.clock);
  same(range('system.position'), [0, 360]);
  assert.equal(byPath(g, 'system.moon.orbit').min, S.ROCHE, 'no orbit inside the limit where a moon is torn apart');
  // degrees on the screen, radians in the spec
  for (const p of ['system.moon.incl', 'system.moon.tilt']) { near(byPath(g, p).scale, 180 / Math.PI, 1e-12, p); assert.equal(byPath(g, p).format, 'deg'); }
  assert.equal(byPath(g, 'physical.radiusKm'), undefined, 'one control for the size of a world, in its own group');
  assert.equal(byPath(g, 'system.moon.orbit').curve, 'log');
  assert.equal(byPath(g, 'system.giant.seed').min, 1);
});

test('out-of-range values from a link or a file are clamped to the limits, and wrong kinds are dropped', () => {
  const trusted = WS.gen.createSpec('terran', 3);
  const clean = CT.sanitize({
    system: {
      giant: { enabled: true, typeId: 'terran', seed: 9e9 },
      moon: { orbit: 1e6, ecc: 5, incl: 9, tilt: 99, spinHours: 0.01, retro: 'yes', lock: 1 },
      position: 999, shine: 99, clock: -4, eclipses: 3, showSiblings: false,
    },
    physical: { radiusKm: 1e9 },
  }, trusted);
  const s = clean.system;
  assert.equal(s.moon.orbit, LIM.orbit[1]);
  assert.equal(s.moon.ecc, LIM.ecc[1]);
  assert.equal(s.moon.incl, LIM.incl[1]);
  assert.equal(s.moon.tilt, LIM.tilt[1]);
  assert.equal(s.moon.spinHours, LIM.spinHours[0]);
  assert.equal(s.moon.retro, undefined, 'a word is not a direction');
  assert.equal(s.position, 360);
  assert.equal(s.shine, LIM.shine[1]);
  assert.equal(s.clock, LIM.clock[0]);
  assert.equal(s.eclipses, undefined);
  assert.equal(s.showSiblings, false);
  assert.equal(s.giant.typeId, undefined, 'a world type is not a giant');
  assert.equal(s.giant.seed, 999999);
  assert.equal(clean.physical.radiusKm, S.WORLD_KM.terrestrial[1]);
  assert.equal(CT.sanitize({ system: { moon: { orbit: -3, incl: -9, spinHours: 1e5 } } }, trusted).system.moon.orbit, LIM.orbit[0], 'held to its limits with or without the giant');
  assert.equal(CT.sanitize({ system: { giant: { enabled: true }, moon: { orbit: -3, incl: -9, spinHours: 1e5 } } }, trusted).system.moon.spinHours, LIM.spinHours[1]);
  // the same through createSpec, where the finalizer has the last word
  const spec = moonView('terran', 3, { moon: { orbit: 1e6, ecc: 5, incl: -9, tilt: 99, spinHours: 1e9 }, position: -50, shine: 99, clock: 1e9 }, { physical: { radiusKm: -5 } });
  assert.equal(spec.system.moon.orbit, LIM.orbit[1]);
  assert.equal(spec.system.moon.ecc, LIM.ecc[1]);
  assert.equal(spec.system.moon.incl, LIM.incl[0]);
  assert.equal(spec.system.moon.tilt, LIM.tilt[1]);
  assert.equal(spec.system.moon.spinHours, LIM.spinHours[1]);
  assert.equal(spec.system.position, 0);
  assert.equal(spec.system.shine, LIM.shine[1]);
  assert.equal(spec.system.clock, LIM.clock[1]);
  assert.equal(spec.physical.radiusKm, S.WORLD_KM.terrestrial[0]);
});

test('gas giants: the moons have their own groups, the old ones keep their controls, and the new controls are clamped', () => {
  const spec = WS.gen.createSpec('gas-giant', 4);
  const groups = CT.build(spec, null);
  const ids = groups.map((g) => g.id);
  const moons = groups.find((g) => g.id === 'gas-moons'), swarm = groups.find((g) => g.id === 'gas-swarm'), rings = groups.find((g) => g.id === 'gas-rings');
  same([moons.title, moons.order, swarm.title, swarm.order], ['Moons', 71, 'Minor moons', 71.5]);
  assert.equal(typeof moons.widget, 'function', 'the moon list');
  assert.ok(ids.indexOf('gas-rings') < ids.indexOf('gas-moons') && ids.indexOf('gas-moons') < ids.indexOf('gas-swarm'));
  assert.equal(rings.title, 'Rings');
  // every control appears once, and the moons switch moved rather than doubled
  const all = groups.flatMap((g) => g.controls.map((c) => c.path));
  assert.equal(all.filter((p) => p === 'gas.moons.visible').length, 1);
  assert.ok(pathsOf(moons).includes('gas.moons.visible'));
  same(pathsOf(group(spec, 'gas-moons')).sort(), ['gas.moons.clock', 'gas.moons.eclipses', 'gas.moons.shine', 'gas.moons.visible']);
  // the rest of a giant is where it was
  const before = ['gas-shape', 'gas-jets', 'gas-bands', 'gas-weather', 'gas-atmosphere', 'gas-heat', 'signature'];
  for (const id of before) assert.ok(ids.includes(id) || id === 'gas-heat', id);
  assert.ok(rings.controls.every((c) => /^gas\.rings\./.test(c.path)), 'rings and nothing else');
  // defaults are what the renderers assume when the spec says nothing
  const m = group(spec, 'gas-moons');
  assert.equal(byPath(m, 'gas.moons.clock').def, 1);
  assert.equal(byPath(m, 'gas.moons.shine').def, 1);
  assert.equal(byPath(m, 'gas.moons.eclipses').def, true);
  same([byPath(m, 'gas.moons.clock').min, byPath(m, 'gas.moons.clock').max], LIM.clock);
  same([byPath(m, 'gas.moons.shine').min, byPath(m, 'gas.moons.shine').max], LIM.shine);
  // the minor moons: ranges from the model, defaults from its own normalizer, the rest hidden until there are some
  const sw = group(spec, 'gas-swarm'), base = S.normalizeSwarm({});
  same(pathsOf(sw), ['gas.moons.swarm.count', 'gas.moons.swarm.inner', 'gas.moons.swarm.outer', 'gas.moons.swarm.minKm', 'gas.moons.swarm.maxKm', 'gas.moons.swarm.ecc', 'gas.moons.swarm.incl', 'gas.moons.swarm.retro', 'gas.moons.swarm.glow']);
  assert.equal(byPath(sw, 'gas.moons.swarm.glow').label, 'Dot glow');
  for (const key of ['count', 'inner', 'outer', 'minKm', 'maxKm', 'ecc', 'incl', 'retro', 'glow']) {
    const c = byPath(sw, `gas.moons.swarm.${key}`), lim = LIM.swarm[key === 'inner' || key === 'outer' ? 'orbit' : key === 'minKm' || key === 'maxKm' ? 'km' : key];
    same([c.min, c.max], lim, key);
    assert.equal(c.def, base[key], `${key} default is the normalizer's`);
  }
  same(CT.build(spec, null).find((g) => g.id === 'gas-swarm').controls.map((c) => c.path), ['gas.moons.swarm.count']);
  const wide = WS.gen.createSpec('gas-giant', 4, { gas: { moons: { swarm: { count: 40 } } } });
  assert.equal(CT.build(wide, null).find((g) => g.id === 'gas-swarm').controls.length, 9);
  near(byPath(sw, 'gas.moons.swarm.incl').scale, 180 / Math.PI, 1e-12);
  assert.equal(sw.actions.length, 1, 're-roll');
  // clamped like everything else
  const clean = CT.sanitize({ gas: { moons: { clock: 1e6, shine: -2, eclipses: 'maybe', swarm: { count: 9999.4, inner: 0, outer: 99, minKm: 1, maxKm: 1e6, ecc: 3, incl: 3, retro: 7, glow: 1e6 } } } }, spec).gas.moons;
  assert.equal(clean.clock, LIM.clock[1]);
  assert.equal(clean.shine, LIM.shine[0]);
  assert.equal(clean.eclipses, undefined);
  same(plain(clean.swarm), { count: LIM.swarm.count[1], inner: LIM.swarm.orbit[0], outer: LIM.swarm.orbit[1], minKm: LIM.swarm.km[0], maxKm: LIM.swarm.km[1], ecc: LIM.swarm.ecc[1], incl: LIM.swarm.incl[1], retro: 1, glow: LIM.swarm.glow[1] });
  // every kind of giant gets the groups; nothing else about them changed
  for (const t of WS.gen.visibleTypes().filter((x) => x.family === 'gas')) {
    const gs = CT.build(WS.gen.createSpec(t.id, 5), null).map((g) => g.id);
    assert.ok(gs.includes('gas-moons') && gs.includes('gas-swarm'), t.id);
  }
});

test('list logic: a new moon goes outside the last one and the rings, above the limit where a moon is torn apart', () => {
  const ring = 2.6;
  assert.ok(L.nextOrbit([], {}) >= S.ROCHE + 0.2 && L.nextOrbit([], {}) <= LIM.orbit[1]);
  assert.ok(L.nextOrbit([], { ringOuter: ring }) >= ring + 0.3, 'outside the rings');
  assert.equal(L.nextOrbit([{ orbit: 3 }, { orbit: 5 }], {}), 6.5, 'one step of 1.3 beyond the last');
  assert.equal(L.nextOrbit([{ orbit: 5 }, { orbit: 3 }], {}), 6.5, 'whatever the order of the list');
  assert.ok(L.nextOrbit([{ orbit: 3 }], { ringOuter: 9 }) >= 9.3, 'a wide ring pushes the first moon out');
  // the outside is full: the widest gap that can hold a moon, or none
  const full = [{ orbit: 3 }, { orbit: 36 }];
  const gap = L.nextOrbit(full, {});
  assert.ok(gap > 3 && gap < 36, `a gap at ${gap}`);
  const packed = [];
  for (let a = S.ROCHE + 0.05; a <= LIM.orbit[1]; a *= 1.08) packed.push({ orbit: a });
  assert.ok(packed.length > LIM.moons, 'more orbits than the cap allows would be needed to fill the space');
  assert.equal(L.nextOrbit(packed, {}), null, 'no room: neighbours are already within an eighth of each other, all the way out');
  const sixteen = [];
  let list16 = [];
  for (let i = 0; i < LIM.moons; i++) { const a = L.nextOrbit(list16, {}); assert.ok(a !== null, `room for moon ${i + 1}`); list16 = [...list16, { orbit: a }]; sixteen.push(a); }
  assert.equal(new Set(sixteen).size, LIM.moons, 'sixteen different orbits can always be found');
  for (const m of [[{ orbit: 3.3 }], [{ orbit: 12 }, { orbit: 20 }], [{ orbit: 2.5 }]]) {
    const a = L.nextOrbit(m, {});
    assert.ok(a >= S.ROCHE, `above the Roche limit: ${a}`);
    if (a !== null && a * 1 >= Math.max(...m.map((x) => x.orbit))) assert.ok(a > Math.max(...m.map((x) => x.orbit)) - 1e-9);
  }
});

test('list logic: add, remove, the cap of 16 records and the cap of 2 worlds, deterministic and never touching the other records', () => {
  const spec = WS.gen.createSpec('gas-giant', 4);
  const legacy = L.listOf(spec);
  assert.ok(legacy.length >= 1 && legacy.every((m) => !S.isV2(m)), 'presets write legacy records');
  const km = L.giantKm(spec);
  assert.equal(km, spec.physical.radiusKm);
  const rng = (what) => L.rngFor(spec, what);
  const a = L.add(spec, 'body', rng('x'));
  assert.equal(a.list.length, legacy.length + 1);
  same(plain(a.list.slice(0, legacy.length)), plain(legacy), 'the other moons are exactly as they were');
  assert.equal(a.index, legacy.length);
  const rec = a.list[a.index];
  assert.ok(S.isV2(rec) && rec.kind === 'body');
  assert.ok(rec.orbit > Math.max(...legacy.map((m) => m.orbit)) && rec.orbit >= S.ROCHE, `outside the last: ${rec.orbit}`);
  assert.ok(rec.sizeKm >= LIM.moonKm[0] && rec.sizeKm <= L.maxSizeKm(km));
  same(plain(L.add(spec, 'body', rng('x')).list), plain(a.list), 'the same stream gives the same moon');
  assert.notDeepEqual(plain(L.add(spec, 'body', rng('y')).list), plain(a.list), 'another stream another moon');
  // a world is a world of the terrestrial family
  const w = L.add(spec, 'world', rng('w'));
  const world = w.list[w.index];
  assert.equal(world.kind, 'world');
  assert.equal(WS.gen.type(world.world.typeId).family, 'terrestrial');
  assert.ok(world.orbit > Math.max(...legacy.map((m) => m.orbit)));
  // a world of a type the viewer chose: that type, with the kind and the size that go with it; a type that is not one a moon can be (or a body) is left to the generator
  const types = L.worldTypes();
  assert.ok(types.length > 60 && types.every((id) => WS.gen.type(id).family === 'terrestrial' && !WS.gen.type(id).hidden), 'the types to choose from are the visible worlds');
  assert.ok(L.worldKinds().length === S.KINDS.length && L.worldKinds().every(([k, ids]) => ids.every((id) => S.kindOf(id) === k.id)), 'grouped by kind');
  for (const id of ['desert', 'glacial', 'lava', 'ocean', 'ecumenopolis', 'super-earth']) {
    const c = L.add(spec, 'world', rng('c'), id), rc = c.list[c.index];
    assert.ok(rc.kind === 'world' && rc.world.typeId === id, `a world of the type ${id}`);
    assert.ok(rc.sizeKm >= LIM.moonKm[0] && rc.sizeKm <= L.maxSizeKm(km), `${id} is of a size a moon can be`);
    assert.equal(rc.orbit, w.list[w.index].orbit, 'on the same free orbit');
  }
  const free = L.add(spec, 'world', rng('c'), 'no-such-world'), chosen = L.add(spec, 'world', rng('c'), 'desert'), unchosen = L.add(spec, 'world', rng('c'));
  assert.deepEqual(plain(free.list[free.index]), plain(unchosen.list[unchosen.index]), 'a type that is not a world is left to the generator');
  for (const k of ['phase', 'incl', 'node', 'seed', 'orbit']) assert.equal(chosen.list[chosen.index][k], unchosen.list[unchosen.index][k], `the moon is otherwise the one it would have been (${k})`);
  assert.equal(L.add(spec, 'body', rng('c'), 'desert').list[L.add(spec, 'body', rng('c'), 'desert').index].kind, 'body', 'a type is only for a world');
  // the world cap: LIM.worlds of the moons can be worlds
  const specOf = (list) => ({ ...spec, gas: { ...spec.gas, moons: { ...spec.gas.moons, list } } });
  let more = w.list;
  for (let i = 1; i < LIM.worlds; i++) {
    const next = L.add(specOf(more), 'world', rng(`w${i}`));
    assert.ok(!next.error, next.error);
    more = next.list;
  }
  assert.equal(L.counts(more).worlds, LIM.worlds);
  const over = L.add(specOf(more), 'world', rng('over'));
  assert.ok(over.error && /worlds/.test(over.error), over.error);
  assert.equal(L.canAdd(more, 'world').ok, false);
  assert.match(L.canAdd(more, 'world').reason, new RegExp(String(LIM.worlds)));
  assert.equal(L.canAdd(more, 'body').ok, true, 'a body is still welcome');
  const w2 = { list: more };
  // the cap of records: LIM.moons, bodies included
  let list = w2.list;
  for (let i = 0; list.length < LIM.moons; i++) {
    const next = L.add(specOf(list), 'body', rng(`b${i}`));
    if (next.error) break;
    list = next.list;
  }
  assert.ok(list.length > legacy.length + 2, `${list.length} moons`);
  if (list.length === LIM.moons) {
    const over = L.add(specOf(list), 'body', rng('over'));
    assert.ok(over.error && over.error.includes(String(LIM.moons)), over.error);
    assert.equal(L.canAdd(list, 'body').ok, false);
  }
  const orbits = list.map((m) => m.orbit);
  assert.ok(orbits.every((o) => o >= S.ROCHE && o <= LIM.orbit[1]), 'every orbit is a legal one');
  assert.equal(new Set(orbits.map((o) => o.toFixed(2))).size, orbits.length, 'no two moons on one orbit');
  // removing
  same(plain(L.remove(w.list, 0)), plain(w.list.slice(1)));
  assert.equal(L.remove(w.list, 99).length, w.list.length);
  // a giant with no moons gets its first one outside its rings
  const ringed = WS.gen.createSpec('cold-gas-giant', 2, { gas: { rings: { enabled: true }, moons: { list: [] } } });
  const first = L.add(ringed, 'body', L.rngFor(ringed, 'x'));
  assert.ok(first.record.orbit >= ringed.gas.rings.outer + 0.3 - 1e-9, `${first.record.orbit} outside the rings ${ringed.gas.rings.outer}`);
});

test('list logic: a legacy body becomes a v2 record only when it is edited, and edits are clamped by the model', () => {
  const spec = WS.gen.createSpec('gas-giant', 4), km = L.giantKm(spec), list = L.listOf(spec);
  const old = list[0];
  const v2 = L.toV2(old, km);
  same(plain(v2), plain(S.normalizeMoon({ ...old, v: 2, kind: 'body', sizeKm: old.radius * km }, km)), 'the conversion the model describes');
  assert.equal(v2.v, 2);
  assert.equal(v2.kind, 'body');
  near(v2.sizeKm, old.radius * km, 1e-6);
  assert.equal(v2.radius, undefined);
  same(plain(L.toV2(v2, km)), plain(v2), 'a v2 record is left alone');
  // an edit converts that record and no other
  const edited = L.change(list, 1, { orbit: 7.25 }, km);
  assert.equal(edited[1].orbit, 7.25);
  assert.equal(edited[1].v, 2);
  same(plain(edited[0]), plain(list[0]), 'the first moon is exactly the preset\'s');
  assert.equal(edited[0].v, undefined);
  same(plain(edited.slice(2)), plain(list.slice(2)));
  assert.equal(edited[1].seed, list[1].seed, 'what it was is kept');
  same(plain(edited[1].color), plain(list[1].color));
  // the limits are the model's
  assert.equal(L.change(list, 0, { orbit: 0.5 }, km)[0].orbit, LIM.orbit[0]);
  assert.equal(L.change(list, 0, { orbit: 500 }, km)[0].orbit, LIM.orbit[1]);
  assert.equal(L.change(list, 0, { sizeKm: 1e9 }, km)[0].sizeKm, L.maxSizeKm(km));
  assert.equal(L.change(list, 0, { sizeKm: 1 }, km)[0].sizeKm, LIM.moonKm[0]);
  assert.equal(L.change(list, 0, { ecc: 3 }, km)[0].ecc, LIM.ecc[1]);
  assert.ok(L.maxSizeKm(km) <= LIM.moonShare * km + 1e-9 && L.maxSizeKm(km) <= LIM.moonKm[1]);
  assert.equal(L.maxSizeKm(1e6), LIM.moonKm[1]);
  assert.equal(L.maxSizeKm(40000), LIM.moonShare * 40000, 'half of a small giant');
  assert.equal(list.length, L.listOf(spec).length, 'the spec\'s list was not touched');
  // garbage in a list does not stop the logic
  assert.equal(L.toV2(null, km).kind, 'body');
  assert.equal(L.toV2('moon', km).v, 2);
  assert.equal(L.change([null, old], 0, { orbit: 5 }, km)[0].orbit, 5);
});

test('list logic: kind and type of a moon, and which moons are drawn as spheres', () => {
  const spec = WS.gen.createSpec('gas-giant', 4), km = L.giantKm(spec), list = L.listOf(spec).slice();
  // a body becomes a world of the kind its ball belongs to, and back
  const types = new Map(S.KINDS.map((k) => [k.body, k.id]));
  for (const body of Object.keys(S.BODY_TYPES)) {
    const moon = L.change(list, 0, { type: body }, km);
    const res = L.setKind(moon, 0, 'world', km);
    assert.ok(!res.error, body);
    const kind = S.kindOf(res.list[0].world.typeId);
    assert.equal(kind, types.get(body), `${body} becomes a ${types.get(body)} world`);
    assert.equal(res.list[0].world.seed, res.list[0].seed);
    const back = L.setKind(res.list, 0, 'body', km);
    assert.equal(back.list[0].kind, 'body');
    assert.equal(back.list[0].world, undefined);
    assert.equal(back.list[0].type, body);
  }
  // the cap of worlds holds for a conversion too
  let two = list.slice();
  for (let i = 0; i < Math.min(two.length, LIM.worlds); i++) two = L.setKind(two, i, 'world', km).list;
  assert.equal(L.counts(two).worlds, Math.min(list.length, LIM.worlds));
  if (list.length > LIM.worlds) { const third = L.setKind(two, LIM.worlds, 'world', km); assert.ok(third.error && /worlds/.test(third.error)); }
  assert.equal(L.setKind(two, 0, 'world', km).list.length, two.length, 'already a world: nothing to do');
  // world type: the ball it is drawn as follows the kind
  const w = L.setKind(list, 0, 'world', km).list;
  const lava = L.setWorldType(w, 0, 'lava', km);
  assert.equal(lava[0].world.typeId, 'lava');
  assert.equal(lava[0].type, 'sulfur');
  assert.equal(L.setWorldType(w, 0, 'jungle', km)[0].type, 'rock', 'a living kind has no ball of its own: rock');
  assert.equal(L.setWorldType(w, 0, 'not-a-world', km)[0].world.typeId, S.KINDS[0].types[0], 'an unknown type falls back');
  // body type: colours and craters come with it
  const ice = L.setBodyType(list, 0, 'ice', km)[0];
  assert.equal(ice.type, 'ice');
  assert.equal(ice.craters, S.BODY_TYPES.ice[2]);
  same(plain(ice.color), plain(WS.core.color.hex(S.BODY_TYPES.ice[0])));
  same(plain(L.setBodyType(list, 0, 'quartz', km)), plain(list), 'an unknown surface changes nothing');
  // spheres: the largest LIM.featured of the visible moons
  const many = Array.from({ length: 12 }, (_, i) => ({ v: 2, kind: 'body', sizeKm: 1000 + i * 100, orbit: 3 + i }));
  many[3].visible = false;
  const spheres = L.featured(many, 70000);
  assert.equal(spheres.size, LIM.featured);
  assert.ok(!spheres.has(3), 'a hidden moon is not drawn');
  assert.ok(spheres.has(11) && spheres.has(10) && !spheres.has(0) && !spheres.has(1));
  same([...L.featured(many.slice(0, 3), 70000)].sort(), [0, 1, 2]);
  const tied = Array.from({ length: 10 }, (_, i) => ({ v: 2, kind: 'body', sizeKm: 900, orbit: 3 + i }));
  same([...L.featured(tied, 70000)].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7], 'equal moons: the inner ones');
});

test('generating a system: deterministic, sized by the giant, cards and swarm together, and the roll counter moves it on', () => {
  const spec = WS.gen.createSpec('gas-giant', 4);
  const run = (s, mode, what = 'system') => L.generateSystem(s, mode, L.rngFor(s, `${what}-${mode}`));
  const a = run(spec, 'auto');
  same(plain(run(spec, 'auto')), plain(a), 'deterministic');
  const km = L.giantKm(spec), n = S.moonCounts(km);
  assert.equal(a.list.length, Math.min(n.featured, LIM.moons));
  assert.equal(a.swarm.count, n.swarm);
  same(plain(S.normalizeSwarm(a.swarm)), plain(a.swarm), 'a swarm the model already finds in order');
  assert.ok(a.list.every((m) => S.isV2(m)));
  assert.ok(L.counts(a.list).worlds >= 1 && L.counts(a.list).worlds <= LIM.worlds);
  const show = run(spec, 'showcase');
  assert.ok(show.list.length >= 3 && show.list.length <= 5);
  assert.equal(L.counts(show.list).worlds, 1, 'one large world');
  assert.equal(show.list[0].kind, 'world');
  // the generator remembers how often it has been used, and the next roll differs
  const rolled = { ...spec, gas: { ...spec.gas, moons: { ...spec.gas.moons, generator: { roll: 1, mode: 'auto' } } } };
  assert.equal(L.rollOf(spec), 0);
  assert.equal(L.rollOf(rolled), 1);
  assert.notDeepEqual(plain(run(rolled, 'auto')), plain(a));
  same(L.bumpRoll(rolled, { mode: 'showcase' }), ['gas.moons.generator', { roll: 2, mode: 'showcase' }]);
  same(L.bumpRoll(spec), ['gas.moons.generator', { roll: 1 }]);
  // the giant decides how many: small giants have few, large ones many
  const big = WS.gen.createSpec('gas-giant', 4, { physical: { radiusKm: 150000 } });
  assert.equal(L.giantKm(big), 150000);
  const g = run(big, 'auto');
  assert.ok(g.swarm.count > 100 && g.list.length >= 5 && g.list.length <= LIM.featured, `${g.list.length} cards and ${g.swarm.count} minor moons for a giant of 150000 km`);
  assert.ok(L.counts(g.list).worlds <= LIM.worlds);
  const little = WS.gen.createSpec('gas-giant', 4, { physical: { radiusKm: 22000 } });
  assert.equal(run(little, 'auto').swarm.count, 0);
  assert.ok(run(little, 'auto').list.every((m) => m.sizeKm <= L.maxSizeKm(22000)));
  // the totals the cards report: records and swarm
  const sys = { ...spec, gas: { ...spec.gas, moons: { ...spec.gas.moons, list: a.list, swarm: a.swarm } } };
  same(plain(L.totals(sys)), { cards: a.list.length, worlds: L.counts(a.list).worlds, bodies: a.list.length - L.counts(a.list).worlds, swarm: a.swarm.count, total: a.list.length + a.swarm.count });
  assert.equal(L.totals(spec).swarm, 0);
  // everything it writes goes through the sanitizer whole: the list of records, the swarm, the counter
  const clean = CT.sanitize(plain({ gas: { moons: { list: a.list, swarm: a.swarm, generator: { roll: 1, mode: 'auto' } } } }), spec);
  same(plain(clean.gas.moons.list), plain(a.list));
  same(plain(clean.gas.moons.swarm), plain(a.swarm));
  same(plain(clean.gas.moons.generator), { roll: 1, mode: 'auto' });
  const made = WS.gen.createSpec('gas-giant', 4, plain({ gas: { moons: { list: a.list, swarm: a.swarm } } }));
  same(plain(made.gas.moons.list), plain(a.list));
  same(plain(made.gas.moons.swarm), plain(a.swarm));
});

test('world cards: the world\'s own cloud cover and seas are what the dials start at', () => {
  const rec = S.normalizeMoon({ v: 2, kind: 'world', sizeKm: 6000, orbit: 4, seed: 4, world: { typeId: 'terran', seed: 11, overrides: {} } }, 70000);
  const base = L.worldBase(rec);
  const own = WS.gen.createSpec('terran', 11);
  assert.equal(base.clouds, own.clouds.coverage);
  assert.equal(base.sea, own.ocean.coverage);
  const dry = L.worldBase(S.normalizeMoon({ v: 2, kind: 'world', sizeKm: 2000, orbit: 4, world: { typeId: 'barren', seed: 3, overrides: {} } }, 70000));
  assert.equal(dry.sea, null, 'no seas to dial');
  const look = S.normalizeMoon({ ...rec, world: { ...rec.world, overrides: { 'ocean.coverage': 0.2 } } }, 70000);
  assert.equal(L.worldBase(look).sea, 0.2, 'the world\'s own overrides count');
});

test('the moon view tools: the next eclipse is real, and the framing is the one the world opens with', () => {
  // a star in the giant's equator plane, so the orbit meets the shadow every time round
  const spec = moonView('terran', 3, { giant: { enabled: true, typeId: 'gas-giant', seed: 4 }, moon: { orbit: 4 } }, { star: { azimuth: 70, elevation: 0 } });
  const sun = v3.fromAzEl(spec.star.azimuth * DEG, spec.star.elevation * DEG);
  const ev = L.nextEclipse(spec, 0, sun);
  assert.ok(ev && ev.kind === 'eclipse' && ev.t >= 0, 'an eclipse comes within an orbit and a bit');
  const { eq, moon } = L.systemFrame(spec, sun);
  const inShadow = (t) => S.geometry(WS.core.math.m3.apply(eq, S.orbitPosition(moon, t, spec.system.clock)), sun).inShadow;
  assert.ok(inShadow(ev.t + 1), 'the giant is between the moon and the star just after');
  assert.ok(!inShadow(ev.t - 20), 'and was not just before');
  assert.ok(L.nextEclipse(spec, ev.t + 5, sun).t > ev.t + 5, 'asked again from inside it, the next one');
  assert.equal(L.nextEclipse({ ...spec, system: { ...spec.system, clock: 0 } }, 0, sun), null, 'a stopped clock has no eclipses');
  assert.equal(L.nextEclipse(WS.gen.createSpec('terran', 3), 0), null, 'a world with no giant has none');
  // a star far above the orbit never meets it
  const high = moonView('terran', 3, { moon: { orbit: 4 } }, { star: { azimuth: 70, elevation: 80 } });
  assert.equal(L.nextEclipse(high, 0), null);
  // the framing from the spec is what the finalizer put in the spec
  const opened = moonView('terran', 3);
  const view = L.framing(opened, 0);
  near(view.yaw, opened.camera.yaw, 1e-3, 'yaw');
  near(view.pitch, opened.camera.pitch, 1e-3, 'pitch');
  assert.ok(L.framing(opened, 500).yaw !== view.yaw || L.framing(opened, 500).pitch !== view.pitch, 'the giant has moved on: so does the framing');
  assert.equal(L.framing(WS.gen.createSpec('terran', 3), 0), null);
  near(L.skyWidth(5), 23.1, 0.2);
});

test('starting systems: five of them, each a world the panel can show, in the view it names', () => {
  assert.ok(S.PRESETS.length >= 5, 'five starting systems');
  same([...new Set(S.PRESETS.map((p) => p.view))].sort(), ['giant', 'moon']);
  assert.equal(S.preset('no-such-system', 3), null, 'an unknown name is nothing');
  for (const p of S.PRESETS) {
    assert.ok(p.id && p.name && p.blurb && p.blurb.length > 20, p.id);
    for (const seed of [1, 3, 7]) {
      const start = S.preset(p.id, seed);
      same(plain(start), plain(S.preset(p.id, seed)), `${p.id} ${seed}: deterministic`);
      assert.equal(start.seed, seed);
      const type = WS.gen.type(start.type);
      assert.equal(type.family, p.view === 'moon' ? 'terrestrial' : 'gas', `${p.id}: the view it names`);
      const spec = WS.gen.createSpec(start.type, start.seed, start.overrides);
      // what the link or a file would hold of it passes the sanitizer without losing anything
      const clean = CT.sanitize(plain(start.overrides), WS.gen.createSpec(start.type, start.seed));
      same(Object.keys(clean).sort(), Object.keys(plain(start.overrides)).sort(), `${p.id}: nothing dropped`);
      const groups = CT.build(spec, null).map((g) => g.id);
      if (p.view === 'moon') {
        assert.equal(spec.system.giant.enabled, true);
        assert.ok(groups.includes('system') && byPath(group(spec, 'system', {}), 'system.moon.orbit'), `${p.id}: the controls are there`);
        assert.ok(spec.system.moon.orbit >= S.ROCHE && spec.system.moon.orbit <= LIM.orbit[1]);
      } else {
        assert.ok(groups.includes('gas-moons') && L.listOf(spec).length >= 2, `${p.id}: the moons have cards`);
        assert.ok(L.listOf(spec).every((m) => S.isV2(m)), 'v2 records');
        assert.ok(L.counts(L.listOf(spec)).worlds <= LIM.worlds);
      }
    }
  }
  // both views offer the select, at the top of the group; the five names are the registry's
  assert.equal(typeof CT.systemStarter, 'function');
  assert.equal(typeof CT.moonList, 'function');
  assert.equal(CT.build(WS.gen.createSpec('gas-giant', 4), null).find((g) => g.id === 'gas-moons').widget.length, 1);
});

test('sliders that feel like ratios: 300 km and 25000 km are both within easy reach', () => {
  const c = CT.curve('log', LIM.moonKm[0], LIM.moonKm[1]);
  assert.equal(c.toPos(LIM.moonKm[0]), 0);
  assert.equal(c.toPos(LIM.moonKm[1]), 1);
  assert.equal(c.fromPos(0), LIM.moonKm[0]);
  assert.equal(c.fromPos(1), LIM.moonKm[1]);
  near(c.fromPos(0.5), Math.sqrt(LIM.moonKm[0] * LIM.moonKm[1]), 40, 'the middle of the track is the geometric mean');
  let last = -1;
  for (let p = 0; p <= 1.0001; p += 0.01) { const v = c.fromPos(p); assert.ok(v >= last && v >= LIM.moonKm[0] && v <= LIM.moonKm[1]); last = v; }
  for (const v of [300, 1000, 2500, 6371, 12742, 25500]) near(c.fromPos(c.toPos(v)), v, v * 0.006, `round trip ${v}`);
  assert.ok(c.toPos(1000) > 0.15 && c.toPos(1000) < 0.4 && c.toPos(6371) > 0.5 && c.toPos(6371) < 0.7, 'ordinary worlds sit in the middle of the track');
  // outside the track the position is held to its ends
  assert.equal(c.toPos(1), 0);
  assert.equal(c.toPos(1e9), 1);
  assert.equal(c.fromPos(-3), LIM.moonKm[0]);
  assert.equal(c.fromPos(7), LIM.moonKm[1]);
  // a zero end (the orbit clock) takes a root
  const k = CT.curve('cbrt', 0, 400);
  assert.equal(k.toPos(0), 0);
  assert.equal(k.fromPos(0), 0);
  assert.equal(k.fromPos(1), 400);
  assert.ok(k.toPos(1) > 0.1 && k.toPos(10) < 0.35, 'a clock of 1 to 10 is not squeezed into the left edge');
  same([CT.curve('linear', 0, 10).toPos(5), CT.curve('linear', 0, 10).fromPos(0.5)], [0.5, 5]);
  same([CT.curve('log', 0, 10).toPos(5), CT.curve('log', 0, 10).fromPos(0.5)], [0.5, 5], 'a log curve with a zero end falls back to linear');
  // the values a person sees are numbers a person would type
  for (let p = 0; p <= 1; p += 0.037) { const v = CT.curve('log', 2.4, 40).fromPos(p); assert.equal(+v.toPrecision(3), v, `${v}`); }
});

test('the text the cards show: sizes in km and Earth radii, the giant\'s width in the sky', () => {
  assert.equal(L.kmText(6371), '6,371 km · 1.00 R⊕');
  assert.equal(L.kmText(25500), '25,500 km · 4.00 R⊕');
  assert.equal(L.kmText(300), '300 km · 0.05 R⊕');
  const g = group(moonView(), 'system');
  assert.equal(byPath(group(moonView(), 'size'), 'physical.radiusKm').format(6371), '6,371 km · 1.00 R⊕');
  assert.equal(byPath(g, 'system.moon.orbit').format(5), `5.0 R · ${Math.round(S.giantWidthDeg(5))}° wide`);
  assert.equal(byPath(g, 'system.moon.orbit').format(20), `20 R · ${Math.round(S.giantWidthDeg(20))}° wide`);
  assert.equal(byPath(g, 'system.clock').format(1), '1.00×');
  assert.equal(byPath(g, 'system.clock').format(120.4), '120×');
  assert.equal(byPath(g, 'system.moon.spinHours').format(36.4), '36 h');
  // the cards say how wide the giant is from the orbit they edit
  assert.ok(L.skyWidth(3) > L.skyWidth(6) && L.skyWidth(6) > L.skyWidth(12));
});

test('Size: every terrestrial and gas world has one group for its radius, from its family\'s range, live and in kilometres', () => {
  const WORLD = S.WORLD_KM;
  same(plain(WORLD), { terrestrial: [300, 40000], gas: [15000, 160000] });
  const types = WS.gen.visibleTypes().filter((t) => t.family === 'terrestrial' || t.family === 'gas');
  assert.ok(types.length > 60 && types.some((t) => t.family === 'gas') && types.some((t) => t.family === 'terrestrial'));
  for (const t of types) {
    for (const seed of [1, 4, 4096]) {
      const spec = WS.gen.createSpec(t.id, seed);
      const groups = CT.build(spec, null);
      const g = groups.find((x) => x.id === 'size');
      assert.ok(g, `${t.id}: has the group`);
      same([g.title, g.order], ['Size', 12]);
      assert.equal(typeof g.widget, 'function', 'the size classes');
      same(g.controls.map((c) => c.path), ['physical.radiusKm']);
      const c = g.controls[0];
      same([c.min, c.max], WORLD[t.family].map((x, i) => (i ? Math.max(x, spec.physical.radiusKm) : Math.min(x, spec.physical.radiusKm))), `${t.id}: the range of the ${t.family} family, widened only to hold its own size`);
      assert.equal(c.cost, 'live');
      assert.equal(c.curve, 'log');
      assert.ok(spec.physical.radiusKm >= WORLD[t.family][0] && spec.physical.radiusKm <= WORLD[t.family][1], `${t.id} ${seed}: its own size ${spec.physical.radiusKm} is in range`);
      const order = groups.map((x) => x.id);
      assert.ok(order.indexOf('size') < order.indexOf('tectonics') || !order.includes('tectonics'), 'near the top');
      assert.equal(groups.flatMap((x) => x.controls.map((y) => y.path)).filter((p) => p === 'physical.radiusKm').length, 1, `${t.id}: once`);
      // a size the world already has is never changed by the sanitizer
      assert.equal(CT.sanitize({ physical: { radiusKm: spec.physical.radiusKm } }, spec).physical.radiusKm, spec.physical.radiusKm);
    }
  }
  // the moon view has the same control: it sizes the moon
  const moon = moonView('terran', 3);
  assert.equal(CT.build(moon, null).find((g) => g.id === 'size').controls[0].path, 'physical.radiusKm');
  // held to the family's range
  const t = WS.gen.createSpec('terran', 3), g = WS.gen.createSpec('gas-giant', 4);
  assert.equal(CT.sanitize({ physical: { radiusKm: 1e9 } }, t).physical.radiusKm, WORLD.terrestrial[1]);
  assert.equal(CT.sanitize({ physical: { radiusKm: 1 } }, t).physical.radiusKm, WORLD.terrestrial[0]);
  assert.equal(CT.sanitize({ physical: { radiusKm: 1e9 } }, g).physical.radiusKm, WORLD.gas[1]);
  assert.equal(CT.sanitize({ physical: { radiusKm: 100 } }, g).physical.radiusKm, WORLD.gas[0]);
  assert.equal(CT.sanitize({ physical: { radiusKm: 12345 } }, t).physical.radiusKm, 12345);
  // it reaches the world, and the numbers that follow from it
  assert.equal(WS.gen.createSpec('terran', 3, { physical: { radiusKm: 9500 } }).physical.radiusKm, 9500);
  assert.equal(WS.gen.createSpec('gas-giant', 4, { physical: { radiusKm: 130000 } }).physical.radiusKm, 130000);
  // the classes are the model's, in order, each inside its family's range
  for (const family of ['terrestrial', 'gas']) {
    const list = S.SIZE_CLASSES[family];
    assert.ok(list.length >= 5);
    for (let i = 0; i < list.length; i++) {
      assert.ok(list[i][1] >= WORLD[family][0] && list[i][1] <= WORLD[family][1], `${family}: ${list[i][0]}`);
      if (i) assert.ok(list[i][1] > list[i - 1][1], 'smallest first');
    }
  }
  assert.ok(S.SIZE_CLASSES.terrestrial.some(([name]) => /Earth/.test(name)) && S.SIZE_CLASSES.gas.some(([name]) => /Jupiter/.test(name)));
});

test('Size: the class a size is in, and the way the size is read out', () => {
  same(plain(L.sizeClass('terrestrial', 6371)), { name: 'Earth-sized', km: 6371, exact: true });
  same(plain(L.sizeClass('terrestrial', 6400)), { name: 'Earth-sized', km: 6371, exact: true }, 'within 1%');
  const odd = L.sizeClass('terrestrial', 7000);
  assert.equal(odd.exact, false);
  assert.equal(odd.name, 'Earth-sized', 'the nearest by ratio');
  assert.equal(L.sizeClass('terrestrial', 12000).name, 'Large super-Earth');
  assert.equal(L.sizeClass('gas', 69911).name, 'Jupiter-sized');
  assert.equal(L.sizeClass('gas', 24000).name, 'Neptune-sized');
  assert.equal(L.sizeClass('gas', 160000).exact, true);
  assert.equal(L.sizeClass('ringworld', 5000), null, 'a family with no classes');
  assert.equal(L.worldText('terrestrial', 6371), '6,371 km · 1.00 R⊕');
  assert.equal(L.worldText('gas', 69911), '69,911 km · 1.00 RJ');
  assert.equal(L.worldText('gas', 139822), '139,822 km · 2.00 RJ');
  same(plain(L.worldRange('gas')), [15000, 160000]);
  same(plain(L.worldRange('terrestrial')), [300, 40000]);
  const c = CT.build(WS.gen.createSpec('gas-giant', 4), null).find((g) => g.id === 'size').controls[0];
  assert.equal(c.format(69911), '69,911 km · 1.00 RJ');
  assert.equal(c.step, 100);
});

test('Scale all moons: every card by one factor, the limits of the model held, legacy records converted', () => {
  const spec = WS.gen.createSpec('gas-giant', 4), km = L.giantKm(spec), list = L.listOf(spec);
  const twice = L.scaleAll(list, 2, km);
  assert.equal(twice.length, list.length);
  twice.forEach((m, i) => {
    assert.equal(m.v, 2, 'converted');
    near(m.sizeKm, Math.min(list[i].radius * km * 2, L.maxSizeKm(km)), 1e-6, `moon ${i}`);
    assert.equal(m.orbit, list[i].orbit, 'nothing but the size changes');
    assert.equal(m.seed, list[i].seed);
  });
  const half = L.scaleAll(twice, 0.5, km);
  half.forEach((m, i) => near(m.sizeKm, list[i].radius * km, 1e-3, 'there and back'));
  // the limits: never below the least, never above the most (half the giant), and a limit is a fixed point
  const small = L.scaleAll(list, 1e-6, km);
  assert.ok(small.every((m) => m.sizeKm === LIM.moonKm[0]));
  const huge = L.scaleAll(list, 1e6, km);
  assert.ok(huge.every((m) => m.sizeKm === L.maxSizeKm(km)));
  same(L.scaleAll(huge, 3, km), huge);
  same(L.scaleAll([], 2, km), []);
  L.scaleAll(list, 1, km).forEach((m, i) => near(m.sizeKm, list[i].radius * km, 1e-6, 'a factor of one changes no size'));
  // worlds and bodies together, and a small giant holds its moons to half its size
  const sys = L.generateSystem(spec, 'auto', L.rngFor(spec, 'x')).list;
  const big = L.scaleAll(sys, 50, 40000);
  assert.ok(big.every((m) => m.sizeKm <= 20000 + 1e-9));
  same(big.map((m) => m.kind), sys.map((m) => m.kind));
});

test('a world\'s own moons: size with Earth and Moon radii beside it, distance, start, speed, up to four', () => {
  const spec = WS.gen.createSpec('desert', 1), pk = L.planetKm(spec);
  assert.equal(pk, spec.physical.radiusKm);
  const own = L.ownListOf(spec);
  assert.ok(own.length >= 1 && own.every((m) => L.ownTypes().includes(m.type)), 'a type of the renderer');
  same(L.ownTypes(), ['rocky', 'regolith', 'icy', 'rust', 'dark', 'sulfur', 'lava']);
  assert.equal(L.ownListOf(WS.gen.createSpec('terran', 3)).length, 0);
  assert.equal(L.ownListOf({}).length, 0);
  // the size in km is the radius in planet radii times the planet
  near(L.ownKm({ radius: 0.2 }, 5000), 1000, 1e-9);
  assert.equal(L.ownKm({}, 1000), 150, 'the renderer\'s own default radius');
  assert.equal(L.ownKm({ radius: 9 }, 1000), 2000, 'held to the renderer\'s range');
  assert.equal(L.ownText(1737.4), '1,737 km · 0.27 R⊕ · 1.00× Moon');
  assert.equal(L.ownText(6371), '6,371 km · 1.00 R⊕ · 3.67× Moon');
  near(L.ownDistance({ radius: 0.2, distance: 1 }), 1.6, 1e-9, 'never closer than 1.4 + its radius');
  assert.equal(L.ownDistance({ radius: 0.2, distance: 5 }), 5);
  assert.equal(L.periodText(0.014), '7.5 min');
  assert.equal(L.periodText(0), 'still');
  assert.equal(L.periodText(0.1), '63 s');
  assert.equal(L.periodText(0.0005), '3.5 h');
  assert.equal(L.OWN.max, 4);
  // adding: the generator's own recipe (radius 0.05 to 0.27, distance 3.6 to 8 and beyond the last), at most four
  let cur = spec;
  const made = [];
  for (let i = 0; i < 6; i++) {
    const res = L.ownAdd(cur, L.ownRng(cur, 'add'));
    if (L.ownListOf(cur).length >= 4) { assert.ok(res.error && /4/.test(res.error), 'the fifth is refused'); break; }
    assert.ok(!res.error);
    const rec = res.list[res.index];
    made.push(rec);
    assert.ok(L.ownTypes().includes(rec.type));
    assert.ok(rec.radius >= 0.05 && rec.radius <= 0.27, `radius ${rec.radius}`);
    assert.ok(rec.distance >= 3.6 && rec.distance <= LIM.orbit[1] && rec.distance >= L.ownFloor(rec), `distance ${rec.distance}`);
    assert.equal(rec.speed, Math.round(0.014 * Math.pow(4 / rec.distance, 1.5) * 1e5) / 1e5);
    assert.ok(Math.abs(rec.azimuth) >= 134 && Math.abs(rec.azimuth) <= 152 && Math.abs(rec.elevation) >= 7 && Math.abs(rec.elevation) <= 18);
    assert.ok(rec.color.length === 3 && rec.color2.length === 3 && Number.isInteger(rec.seed));
    if (res.index) assert.ok(rec.distance > Math.max(...res.list.slice(0, res.index).map(L.ownDistance)), 'beyond the last one');
    same(res.list.slice(0, res.index), L.ownListOf(cur), 'the others are as they were');
    cur = { ...cur, moons: res.list };
  }
  assert.equal(L.ownListOf(cur).length, 4);
  assert.equal(L.canAddOwn(L.ownListOf(cur)).ok, false);
  assert.equal(L.canAddOwn(L.ownListOf(spec)).ok, true);
  same(L.ownAdd(spec, L.ownRng(spec, 'add')).list, L.ownAdd(spec, L.ownRng(spec, 'add')).list);
  // the kind follows the planet: ice worlds get ice, hot worlds sulfur and lava, dry worlds rust
  const tally = (type) => { const t = {}; for (let n = 1; n <= 80; n++) { const sp = WS.gen.createSpec(type, 1); const m = L.makeOwnMoon({ ...sp, noiseSeed: n }, WS.core.rng.create(n), []); t[m.type] = (t[m.type] || 0) + 1; } return t; };
  assert.ok((tally('glacial').icy || 0) > 20 && (tally('lava').sulfur || 0) > 15 && (tally('desert').rust || 0) > 15);
});

test('a world\'s own moons: an edit changes what it names and keeps the rest, and the list passes the sanitizer whole', () => {
  const spec = WS.gen.createSpec('desert', 1), list = L.ownListOf(spec);
  const radius = L.ownChange(list, 0, { radius: 0.4 });
  assert.equal(radius[0].radius, 0.4);
  assert.ok(radius[0].distance >= 1.8, 'a larger moon is moved out of the planet');
  same(radius[0].color, list[0].color);
  assert.equal(radius[0].seed, list[0].seed);
  same(radius.slice(1), list.slice(1));
  assert.equal(L.ownChange(list, 0, { radius: 9 })[0].radius, 2);
  assert.equal(L.ownChange(list, 0, { radius: 0 })[0].radius, 0.01);
  near(L.ownChange(list, 0, { distance: 0.5 })[0].distance, L.ownFloor(list[0]), 1e-3);
  assert.equal(L.ownChange(list, 0, { azimuth: 200 })[0].azimuth, -160);
  assert.equal(L.ownChange(list, 0, { azimuth: -190 })[0].azimuth, 170);
  assert.equal(L.ownChange(list, 0, { elevation: 99 })[0].elevation, 89);
  assert.equal(L.ownChange(list, 0, { speed: 9 })[0].speed, 0.5);
  assert.equal(L.ownChange(list, 0, { seed: 0 })[0].seed, 1);
  assert.equal(list[0].radius, L.ownListOf(spec)[0].radius, 'the spec\'s list is untouched');
  // a type brings its colours, craters and glow
  const lava = L.ownSetType(list, 0, 'lava')[0];
  const base = WS.render.terrestrial.MOON_TYPES.lava;
  same([lava.type, lava.glow, lava.craters, lava.maria, lava.relief], ['lava', base.glow, base.craters, base.maria, base.relief]);
  same(lava.color, WS.core.color.hex(base.color));
  assert.equal(lava.radius, list[0].radius, 'what is not the look stays');
  same(L.ownSetType(list, 0, 'quartz'), list);
  // the list goes through the sanitizer and into the world as it is
  const next = L.ownAdd(spec, L.ownRng(spec, 'add')).list;
  const clean = CT.sanitize(plain({ moons: next }), spec);
  same(clean.moons, next);
  const made = WS.gen.createSpec('desert', 1, plain({ moons: next }));
  same(made.moons, next);
  same(WS.gen.createSpec('desert', 1, plain({ moons: [] })).moons, []);
  // a moon world keeps the moons its own type gave it
  const view = moonView('desert', 1);
  same(view.moons, spec.moons);
  // the block sits after the controls of "Rings and moons", and the switch of the moons stays among them
  const rings = CT.build(spec, null).find((g) => g.id === 'rings');
  assert.equal(rings.title, 'Rings and moons');
  assert.equal(typeof rings.widget, 'function');
  assert.equal(rings.widgetEnd, true);
  assert.ok(rings.controls.some((c) => c.path === 'display.moons') && rings.controls.some((c) => c.path === 'rings.enabled'));
  assert.equal(CT.build(spec, null).filter((g) => g.widgetEnd).length, 1);
  // the other widgets stay at the top of their groups
  assert.ok(CT.build(spec, null).filter((g) => g.widget && !g.widgetEnd).length >= 2);
});
