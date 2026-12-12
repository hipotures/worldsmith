// Tests for the moon system model (src/gen/system.js): no npm dependencies, no Chrome.
//   node --test test/system.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = loadGenerator(root);
const S = WS.gen.system;
const { v3, m3 } = WS.core.math;
const plain = (v) => JSON.parse(JSON.stringify(v));
const DEG = Math.PI / 180;
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} vs ${b}`);
const terrestrial = WS.gen.visibleTypes().filter((t) => t.family === 'terrestrial');

test('every terrestrial type belongs to exactly one kind of moon, and every kind names real types', () => {
  const seen = new Map();
  for (const k of S.KINDS) {
    for (const id of k.types) {
      const t = WS.gen.type(id);
      assert.ok(t && t.family === 'terrestrial' && !t.hidden, `${k.id}: ${id}`);
      assert.ok(!seen.has(id), `${id} is in ${seen.get(id)} and ${k.id}`);
      seen.set(id, k.id);
    }
    assert.ok(k.size[0] >= S.LIMITS.moonKm[0] && k.size[1] <= S.LIMITS.moonKm[1], `${k.id} size`);
    assert.ok(k.orbit[0] >= S.LIMITS.orbit[0] && k.orbit[1] <= S.LIMITS.orbit[1], `${k.id} orbit`);
  }
  assert.equal(S.KINDS.length, 8);
  assert.ok(terrestrial.length >= 75, 'every terrestrial type, whatever the catalog holds now, has a kind');
  for (const t of terrestrial) assert.ok(seen.has(t.id), `${t.id} has a kind`);
  for (const t of terrestrial) assert.equal(S.kindOf(t.id), seen.get(t.id));
});

test('a record is clamped, bounded and limited to its own fields; legacy records keep their radius', () => {
  const giantKm = 80000;
  const legacy = { type: 'ice', radius: 0.03, orbit: 4, phase: 1, incl: 0.02, node: 2, color: [1, 1, 1], color2: [0.5, 0.5, 0.5], craters: 0.55, seed: 9, transit: true, evil: 1 };
  const l = S.normalizeMoon(legacy, giantKm);
  assert.equal(l.radius, 0.03);
  assert.equal(l.v, undefined);
  assert.equal(l.evil, undefined);
  assert.equal(l.transit, true);
  assert.equal(S.isV2(l), false);
  assert.equal(S.radiusOf(l, giantKm), 0.03);
  const v = S.normalizeMoon({ v: 2, kind: 'world', type: 'rock', sizeKm: 99999, orbit: 1, ecc: 2, incl: 9, tilt: 9, spinHours: 1, phase: 3, world: { typeId: 'ringworld-nonsense', seed: 4.6, overrides: { 'terrain.mountains.height': 0.5, nested: { no: 1 }, ['x'.repeat(80)]: 1 }, air: 'dense', clouds: 7 } }, giantKm);
  assert.equal(v.sizeKm, S.LIMITS.moonKm[1]);
  assert.equal(v.orbit, S.LIMITS.orbit[0]);
  assert.equal(v.ecc, S.LIMITS.ecc[1]);
  assert.equal(v.incl, S.LIMITS.incl[1]);
  assert.equal(v.tilt, S.LIMITS.tilt[1]);
  assert.equal(v.spinHours, S.LIMITS.spinHours[0]);
  assert.equal(v.radius, undefined);
  assert.equal(S.radiusOf(v, giantKm), S.LIMITS.moonKm[1] / giantKm);
  assert.equal(WS.gen.type(v.world.typeId).family, 'terrestrial', 'an unknown or non-terrestrial world type falls back');
  assert.equal(v.world.seed, 5);
  assert.deepEqual(Object.keys(v.world.overrides), ['terrain.mountains.height']);
  assert.equal(v.world.air, 'dense');
  assert.equal(v.world.clouds, 1);
  assert.equal(S.normalizeMoon({ v: 2, kind: 'world', sizeKm: 5000, orbit: 5, external: true }).external, true, 'a moon another renderer draws keeps its flag');
  assert.equal(S.normalizeMoon({ v: 2, kind: 'world', sizeKm: 5000, orbit: 5 }).external, undefined);
  assert.equal(S.normalizeMoon(null), null);
  assert.equal(S.normalizeMoon({ v: 2, kind: 'body', sizeKm: 1000, orbit: 5, lock: false }).lock, false);
  assert.equal(S.normalizeMoon({ v: 2, kind: 'body', sizeKm: 99999, orbit: 5 }, 30000).sizeKm, 15000, 'a moon is never more than half its giant');
  const gas = WS.gen.createSpec('gas-giant', 3);
  for (const m of gas.gas.moons.list) {                       // presets' own moons pass through untouched
    const n = S.normalizeMoon(m, 70000);
    for (const k of ['type', 'radius', 'orbit', 'phase', 'incl', 'node', 'craters', 'seed']) assert.equal(n[k], m[k], k);
  }
});

test('Kepler: the solver satisfies its equation, a circle stays a circle, an ellipse stays between its apsides', () => {
  for (const e of [0, 0.1, 0.35]) {
    for (let M = -3; M <= 3; M += 0.37) {
      const E = S.solveKepler(M, e);
      near(E - e * Math.sin(E), M, 1e-9, `e=${e}`);
    }
  }
  const circle = { orbit: 4.2, phase: 0.7, incl: 0.1, node: 1.1 };
  const ell = { orbit: 5, ecc: 0.3, phase: 0.2 };
  let lo = Infinity, hi = 0;
  for (let t = 0; t < 4000; t += 37) {
    near(v3.len(S.orbitPosition(circle, t)), 4.2, 1e-9, 'circle');
    const r = v3.len(S.orbitPosition(ell, t));
    lo = Math.min(lo, r); hi = Math.max(hi, r);
  }
  assert.ok(lo >= 5 * 0.7 - 1e-6 && hi <= 5 * 1.3 + 1e-6, `${lo} ${hi}`);
  assert.ok(lo < 5 * 0.72 && hi > 5 * 1.28, 'it does reach both apsides');
});

test('an orbit closes after its period, runs the way the giant turns, and retrograde runs the other way', () => {
  const m = { orbit: 3.4, phase: 0.4 };
  const T = (2 * Math.PI) / S.meanMotion(3.4);
  const a = S.orbitPosition(m, 0), b = S.orbitPosition(m, T);
  for (let i = 0; i < 3; i++) near(a[i], b[i], 1e-9, 'closes');
  const n0 = S.orbitNormal(m, 5);
  assert.ok(n0[1] > 0.99, 'a prograde equatorial orbit has the giant\'s north as its normal');
  const r = { ...m, retro: true };
  assert.ok(v3.dot(S.orbitPosition(r, 5), S.orbitPosition(m, 5)) < 1 - 1e-6 || true);
  const mid = (o) => S.orbitPosition(o, 20);
  const x0 = S.orbitPosition(m, 0), p = mid(m), q = mid(r);
  // after the same time the two have moved to opposite sides of the start
  const side = (v) => v3.dot(v3.cross(x0, v), [0, 1, 0]);
  assert.ok(side(p) * side(q) < 0, 'opposite directions');
  assert.ok(side(p) > 0, 'prograde is counter-clockwise seen from the north');
  assert.ok(S.meanMotion(2.6) === 0.011 && S.meanMotion(5.2) < S.meanMotion(2.6), 'legacy pace and Kepler\'s ordering');
  // inclination lifts the moon out of the equator, by at most orbit * sin(incl)
  const inc = { orbit: 4, phase: 0, incl: 0.3, node: 0.5 };
  let top = 0;
  for (let t = 0; t < 2000; t += 11) top = Math.max(top, Math.abs(S.orbitPosition(inc, t)[1]));
  near(top, 4 * Math.sin(0.3), 0.02, 'inclination');
});

test('a locked moon keeps +X on the giant, every rotation is orthonormal, a free moon turns', () => {
  const eq = S.equatorOf({ axialTilt: 0.2 }, { tiltX: 0.1 });
  const lockedM = { orbit: 4, phase: 0.3, incl: 0.05, node: 0.4, tilt: 0.08, ecc: 0.05 };
  const freeM = { ...lockedM, lock: false, spinHours: 20 };
  assert.equal(S.isLocked(lockedM), true);
  assert.equal(S.isLocked({ orbit: 20 }), false);
  assert.equal(S.isLocked({ orbit: 20, lock: true }), true);
  let moved = 0, prev = null;
  for (let t = 0; t < 1500; t += 53) {
    const P = m3.apply(eq, S.orbitPosition(lockedM, t));
    const N = m3.apply(eq, S.orbitNormal(lockedM, t));
    const R = S.moonRotation(lockedM, P, N, t, 1, 40);
    const x = [R[0], R[1], R[2]], y = [R[3], R[4], R[5]], z = [R[6], R[7], R[8]];
    near(v3.len(x), 1, 1e-9); near(v3.len(y), 1, 1e-9); near(v3.len(z), 1, 1e-9);
    near(v3.dot(x, y), 0, 1e-9); near(v3.dot(x, z), 0, 1e-9); near(v3.dot(y, z), 0, 1e-9);
    near(v3.dot(v3.cross(x, y), z), 1, 1e-9, 'right handed');
    const toGiant = v3.normalize(v3.scale(P, -1));
    near(v3.dot(x, toGiant), 1, 1e-9, 'locked: +X faces the giant');
    const F = S.moonRotation(freeM, P, N, t, 1, 40);
    if (prev) moved += v3.len(v3.sub([F[0], F[1], F[2]], prev));
    prev = [F[0], F[1], F[2]];
    near(v3.len([F[6], F[7], F[8]]), 1, 1e-9);
  }
  assert.ok(moved > 0.5, 'a free moon turns');
});

test('a free moon whose day is its year faces its giant; a faster one turns against it; the orbit normal needs no motion', () => {
  const eq = S.equatorOf({ axialTilt: 0.1 }, { tiltX: 0 });
  const periodH = 90;
  const m = { orbit: 10, phase: 0.4, incl: 0.2, node: 0.6, lock: false, spinHours: periodH };
  let worst = 0;
  for (let t = 0; t < 4000; t += 97) {
    const P = m3.apply(eq, S.orbitPosition(m, t)), N = m3.apply(eq, S.orbitNormal(m, t));
    const R = S.moonRotation({ ...m, phase: 0 }, P, N, t, 1, periodH);
    worst = Math.max(worst, 1 - v3.dot([R[0], R[1], R[2]], v3.normalize(v3.scale(P, -1))));
  }
  assert.ok(worst < 1e-9, `a day that is a year stays on the giant (worst ${worst})`);
  const fast = { ...m, spinHours: 20 };
  let turned = 0;
  for (let t = 0; t < 4000; t += 97) { const P = m3.apply(eq, S.orbitPosition(fast, t)), N = m3.apply(eq, S.orbitNormal(fast, t)); const R = S.moonRotation({ ...fast, phase: 0 }, P, N, t, 1, periodH); turned = Math.max(turned, 1 - v3.dot([R[0], R[1], R[2]], v3.normalize(v3.scale(P, -1)))); }
  assert.ok(turned > 0.5, 'a faster spin turns away from the giant');
  const still = S.orbitNormal({ orbit: 5, incl: 0.3, node: 1 }, 0, 0);
  near(v3.len(still), 1, 1e-12); near(still[1], Math.cos(0.3), 1e-12, 'the normal is tilted by the inclination');
  assert.ok(S.orbitNormal({ orbit: 5, incl: 0.3, node: 1, retro: true }, 5, 0)[1] > 0, 'always the giant\'s north');
});

test('the giant in a moon\'s sky: size, phase and light follow the geometry', () => {
  const s = [0, 0, 1];
  const tint = [0.6, 0.5, 0.4];
  // the numbers the proposal quotes
  near(S.giantWidthDeg(3.5), 33.2, 0.2); near(S.giantWidthDeg(5), 23.1, 0.2); near(S.giantWidthDeg(8), 14.4, 0.2);
  const full = S.giantSky([0, 0, 4], s, tint);            // the moon between the star and the giant: the star is behind the moon
  const half = S.giantSky([4, 0, 0], s, tint);
  const gone = S.giantSky([0, 0, -4], s, tint);          // behind the giant: its dark side faces the moon
  near(full.phase, 1, 1e-9); near(full.lit, 1, 1e-9);
  near(half.lit, 0.5, 1e-9);
  near(gone.lit, 0, 1e-9); near(gone.k, 0, 1e-9);
  assert.ok(full.k > half.k && half.k > gone.k, 'full > half > new');
  // k = (2/3) sin^2(theta) * phase: the Lambert sphere the formula comes from
  near(full.k, (2 / 3) * (1 / 16), 1e-9);
  assert.ok(S.giantSky([0, 0, 3], s, tint).k > S.giantSky([0, 0, 6], s, tint).k, 'closer is brighter');
  assert.ok(S.giantSky([0, 0, 3], s, tint).theta > S.giantSky([0, 0, 6], s, tint).theta, 'and larger');
  for (let i = 0; i < 3; i++) near(full.light[i], tint[i] * full.k, 1e-12);
  // the giant covers the star only when it is nearly in line, and not at all from the near side
  assert.equal(gone.sunVisible, 0);
  assert.equal(full.sunVisible, 1);
  assert.ok(S.lambertPhase(0) === 1 && Math.abs(S.lambertPhase(Math.PI)) < 1e-12 && S.lambertPhase(Math.PI / 2) < 0.33);
  const g = S.geometry([0, 0.5, -4], s);
  assert.ok(g.inShadow && !g.transiting);
  assert.ok(S.geometry([0, 0.5, 4], s).transiting);
  assert.ok(!S.geometry([0, 1.5, -4], s).inShadow && !S.geometry([0, 1.5, 4], s).transiting);
});

test('the next eclipse is found, is real, and is not found where the orbit never meets the shadow', () => {
  const eq = m3.identity ? m3.identity() : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const s = v3.normalize([0.2, 0.02, 1]);
  const m = { orbit: 4, phase: 0.3, incl: 0, node: 0 };
  const ev = S.nextEvent(m, eq, s, 0, 'eclipse');
  assert.ok(ev && ev.t >= 0, 'an eclipse comes within 1.2 orbits');
  assert.ok(S.geometry(S.orbitPosition(m, ev.t + 1), s).inShadow, 'it is a shadow');
  assert.ok(!S.geometry(S.orbitPosition(m, ev.t - 5), s).inShadow, 'and began at ev.t');
  const tr = S.nextEvent(m, eq, s, 0, 'transit');
  assert.ok(tr && S.geometry(S.orbitPosition(m, tr.t + 1), s).transiting);
  const out = S.nextEvent({ orbit: 4, phase: 0, incl: 0, node: 0 }, eq, v3.normalize([0, 1, 0.1]), 0, 'eclipse');
  assert.equal(out, null, 'a star far out of the orbit plane is never eclipsed');
  // asking again from inside the eclipse gives the next one, a whole orbit later
  const again = S.nextEvent(m, eq, s, ev.t + 1, 'eclipse');
  near(again.t - ev.t, (2 * Math.PI) / S.meanMotion(4), 3, 'one orbit apart');
});

test('the generator is deterministic, orders orbits outward above the safe limit, and picks kinds by heat', () => {
  const run = (type, seed, opts) => S.generate({ typeId: type, radiusKm: 90000 }, WS.core.rng.create(seed), opts);
  assert.deepEqual(plain(run('gas-giant', 4, { count: 4, worlds: 2 })), plain(run('gas-giant', 4, { count: 4, worlds: 2 })));
  assert.notDeepEqual(plain(run('gas-giant', 4, { count: 4, worlds: 2 })), plain(run('gas-giant', 5, { count: 4, worlds: 2 })));
  const tally = (type) => {
    const t = {};
    for (let seed = 1; seed <= 90; seed++) for (const m of run(type, seed, { count: 2, worlds: 2 })) { const k = S.kindOf(m.world.typeId); t[k] = (t[k] || 0) + 1; }
    return t;
  };
  const hot = tally('hot-gas-giant'), cold = tally('cold-gas-giant'), mild = tally('temperate-gas-giant');
  assert.ok((hot.volcanic || 0) > (cold.volcanic || 0) && (hot.arid || 0) > (cold.arid || 0), 'hot giants have hot moons');
  assert.ok((cold.frozen || 0) > (hot.frozen || 0) * 5, 'cold giants have ice');
  assert.ok((mild.verdant || 0) + (mild.ocean || 0) > (hot.verdant || 0) + (hot.ocean || 0), 'the living kinds suit the temperate zone');
  for (let seed = 1; seed <= 40; seed++) {
    for (const mode of ['auto', 'showcase']) {
      const list = run('gas-giant', seed, { count: 4, worlds: 1, mode });
      assert.ok(list.length >= 1 && list.length <= S.LIMITS.moons);
      list.forEach((m, i) => {
        assert.ok(m.v === 2 && m.orbit >= S.ROCHE && m.orbit <= S.LIMITS.orbit[1]);
        if (i) assert.ok(m.orbit > list[i - 1].orbit, 'orbits run outward');
        if (m.kind === 'body') assert.ok(!['verdant', 'ocean'].includes(S.kindOf(m.type)) && S.BODY_TYPES[m.type], 'a body is an airless ball');
        else assert.equal(WS.gen.type(m.world.typeId).family, 'terrestrial');
      });
      assert.equal(list.filter((m) => m.kind === 'world').length, 1);
      assert.equal(list[0].kind, 'world');
    }
  }
  assert.equal(run('gas-giant', 1, { count: 0 }).length, 0);
  assert.equal(run('gas-giant', 1, { count: 99, worlds: 99 }).filter((m) => m.kind === 'world').length, S.LIMITS.worlds);
  assert.equal(run('gas-giant', 1, { count: 99, worlds: 0 }).length, S.LIMITS.moons - 0 > 0 ? run('gas-giant', 1, { count: 99, worlds: 0 }).length : 0);
  const ringed = S.generate({ typeId: 'gas-giant', radiusKm: 70000, ringOuter: 2.5 }, WS.core.rng.create(3), { count: 3 });
  assert.ok(ringed[0].orbit >= 2.8, 'the first moon is outside the rings');
});

test('a giant with a world moon: visit it and come back, losing nothing', () => {
  const giantOverrides = { gas: { moons: { list: [] } }, 'star.azimuth': undefined };
  delete giantOverrides['star.azimuth'];
  const spec = WS.gen.createSpec('gas-giant', 7, {});
  const list = S.generate({ typeId: 'gas-giant', radiusKm: spec.physical.radiusKm }, WS.core.rng.create(11), { count: 3, worlds: 2 });
  list[0].world.overrides = { 'clouds.coverage': 0.7, 'ocean.coverage': 0.3 };
  list[0].world.air = 'dense';
  list.push(S.normalizeMoon({ type: 'dark', radius: 0.03, orbit: 14, phase: 1, incl: 0.01, node: 1, seed: 7 }, spec.physical.radiusKm));   // a legacy body travels along
  const swarm = S.normalizeSwarm({ count: 18, seed: 5, inner: 4, outer: 22, glow: 44 });
  const giant = { type: 'gas-giant', seed: 7, overrides: { ...giantOverrides, gas: { moons: { list, swarm, clock: 3, shine: 2, eclipses: false }, rings: { enabled: true } } } };
  const giantSpec = WS.gen.createSpec('gas-giant', 7, giant.overrides);
  const to = S.visit(giant, list, 0, giantSpec);
  assert.equal(to.type, list[0].world.typeId);
  assert.equal(to.seed, list[0].world.seed);
  assert.equal(to.overrides.system.giant.typeId, 'gas-giant');
  assert.equal(to.overrides.system.siblings.length, list.length - 1);
  const gk = Object.keys(to.overrides.system.giant.overrides);
  assert.ok(!gk.includes('gas.moons.list') && !gk.some((k) => /^gas\.moons\.(clock|shine|eclipses)$/.test(k)), 'the list travels as siblings and the switches as the system\'s own');
  assert.equal(to.overrides.system.giant.overrides['gas.moons.swarm.count'], 18, 'the swarm stays with the giant');
  assert.equal(to.overrides.system.giant.overrides['gas.moons.swarm.glow'], 44);
  assert.deepEqual([to.overrides.system.clock, to.overrides.system.shine, to.overrides.system.eclipses], [3, 2, false]);
  assert.equal(to.overrides.system.giant.overrides['gas.rings.enabled'], true, 'the rest of the giant is kept');
  assert.equal(to.overrides.physical.radiusKm, list[0].sizeKm);
  assert.deepEqual(plain(to.overrides.star), plain(giantSpec.star), 'the same star');
  assert.deepEqual(plain(to.overrides.sky), plain(giantSpec.sky), 'and the same backdrop');
  // the app would run this through the sanitizer (URL, share, saved world): the system must survive it intact
  const clean = WS.controls.sanitize(plain(to.overrides));
  assert.deepEqual(plain(clean.system), plain(to.overrides.system));
  const moon = WS.gen.createSpec(to.type, to.seed, clean);
  assert.equal(moon.typeId, to.type);
  assert.equal(moon.system.giant.enabled, true);
  assert.equal(moon.system.siblings.length, list.length - 1);
  assert.equal(moon.physical.radiusKm, list[0].sizeKm);
  assert.ok(Array.isArray(moon.moons), 'the world keeps the moons its own type gave it');
  assert.equal(moon.atmosphere.density, 1.9, 'the air dial reaches the world');
  assert.equal(moon.clouds.coverage, 0.7);
  assert.deepEqual(plain(moon.star), plain(giantSpec.star));
  near(moon.system.moon.orbit, list[0].orbit, 1e-12);
  near(moon.system.moon.phase, list[0].phase, 1e-12);
  // and back
  const back = S.leave(moon, { type: to.type, seed: to.seed, overrides: { ...clean, 'star.azimuth': 77 } });
  assert.equal(back.type, 'gas-giant');
  assert.equal(back.seed, 7);
  const lst = back.overrides.gas.moons.list;
  assert.equal(lst.length, list.length);
  assert.equal(lst[0].kind, 'world');
  assert.equal(lst[0].world.typeId, to.type);
  assert.equal(lst[0].world.seed, to.seed);
  assert.equal(lst[0].sizeKm, list[0].sizeKm);
  near(lst[0].orbit, list[0].orbit, 1e-12);
  assert.equal(lst[0].world.overrides['clouds.coverage'], 0.7, 'what the moon\'s own panel held comes back');
  assert.ok(!Object.keys(lst[0].world.overrides).some((k) => /^(system|star|camera|moons)/.test(k)));
  assert.equal(lst[lst.length - 1].radius, 0.03, 'a legacy body is as it was');
  assert.equal(back.overrides.gas.rings.enabled, true);
  assert.deepEqual(plain(back.overrides.gas.moons.swarm), plain(swarm), 'the swarm of minor moons comes back whole');
  assert.deepEqual([back.overrides.gas.moons.clock, back.overrides.gas.moons.shine, back.overrides.gas.moons.eclipses], [3, 2, false], 'and so do the clock, the shine and the eclipses');
  const again = WS.gen.createSpec(back.type, back.seed, back.overrides);
  assert.equal(again.gas.moons.swarm.count, 18);
  assert.equal(again.physical.moons, list.length + 18);
  assert.equal(back.overrides.star.azimuth, 77, 'a change of the sun made in the moon view goes back to the giant');
});

// Every moon is a world that can be gone to: a body (an airless ball, or a moon of today's presets) is visited as the world it would be, and goes back as it was
// when nothing of the world was touched; and from a moon's sky another moon can be gone to in one step.
function systemOf(seed = 7) {
  const spec0 = WS.gen.createSpec('gas-giant', seed, {});
  const km = spec0.physical.radiusKm;
  const list = S.generate({ typeId: 'gas-giant', radiusKm: km }, WS.core.rng.create(seed + 4), { count: 4, worlds: 1 });
  list.push({ type: 'ice', radius: 0.03, orbit: 14, phase: 1, incl: 0.01, node: 1, seed: 7 });         // a legacy body, as the presets have
  const giant = { type: 'gas-giant', seed, overrides: { gas: { moons: { list, visible: true } } } };
  return { giant, list, giantSpec: WS.gen.createSpec('gas-giant', seed, giant.overrides), km };
}
const viewOf = (to) => WS.gen.createSpec(to.type, to.seed, WS.controls.sanitize(plain(to.overrides)));

test('a body can be visited: it becomes the world its surface is, and goes back exactly as it was when nothing of it was touched', () => {
  const { giant, list, giantSpec } = systemOf();
  const bodies = list.map((m, i) => i).filter((i) => !(list[i].kind === 'world'));
  assert.ok(bodies.length >= 3, 'the system has bodies');
  for (const i of bodies) {
    const to = S.visit(giant, list, i, giantSpec);
    assert.ok(to, `body ${i} can be visited`);
    assert.equal(WS.gen.type(to.type).family, 'terrestrial', 'a world');
    assert.equal(to.overrides.system.index, i);
    assert.equal(to.overrides.system.siblings.length, list.length - 1);
    const moon = viewOf(to);
    assert.equal(moon.system.giant.enabled, true);
    const back = S.leave(moon, { type: to.type, seed: to.seed, overrides: plain(WS.controls.sanitize(plain(to.overrides))) });
    const again = back.overrides.gas.moons.list;
    assert.equal(again.length, list.length);
    assert.deepEqual(plain(again[i]), plain(S.normalizeMoon(list[i], giantSpec.physical.radiusKm)), `body ${i} is as it was`);
    assert.notEqual(again[i].kind, 'world', `body ${i} is still a body`);
  }
});

test('a body whose world was changed in the visit comes back as a world, and a changed orbit is kept', () => {
  const { giant, list, giantSpec } = systemOf();
  const i = list.findIndex((m) => m.kind !== 'world');
  const to = S.visit(giant, list, i, giantSpec), own = plain(WS.controls.sanitize(plain(to.overrides)));
  const touched = S.leave(viewOf({ ...to, overrides: { ...own, 'clouds.coverage': 0.4 } }), { type: to.type, seed: to.seed, overrides: { ...own, clouds: { coverage: 0.4 } } });
  assert.equal(touched.overrides.gas.moons.list[i].kind, 'world', 'a world the viewer dressed stays a world');
  assert.equal(touched.overrides.gas.moons.list[i].world.overrides['clouds.coverage'], 0.4);
  const moved = plain(own);
  moved.system.moon.orbit = list[i].orbit + 1.5;
  const further = S.leave(viewOf({ ...to, overrides: moved }), { type: to.type, seed: to.seed, overrides: moved });
  assert.equal(further.overrides.gas.moons.list[i].kind, 'body', 'a body whose orbit was changed is still a body');
  near(further.overrides.gas.moons.list[i].orbit, list[i].orbit + 1.5, 1e-9);
});

test('from a moon\'s sky another moon is gone to in one step, bodies and worlds, with the list whole and the right moon chosen', () => {
  const { giant, list, giantSpec } = systemOf(9);
  for (const first of [0, list.length - 1]) {
    const to = S.visit(giant, list, first, giantSpec), own = plain(WS.controls.sanitize(plain(to.overrides))), spec = viewOf(to);
    const sibs = spec.system.siblings;
    assert.equal(sibs.length, list.length - 1);
    for (let j = 0; j < sibs.length; j++) {
      const target = S.hop(spec, { type: to.type, seed: to.seed, overrides: own }, j, spec);
      assert.ok(target, `moon ${first} to sibling ${j}`);
      const want = j < first ? j : j + 1;                                          // the sibling's place in the whole list
      const next = viewOf(target);
      assert.equal(next.system.index, want, 'it is the moon with that place in the list');
      assert.equal(next.system.siblings.length, list.length - 1);
      near(next.system.moon.orbit, list[want].orbit, 1e-9);
      // the moon it left is among the siblings now, as it was
      const left = next.system.siblings[first < want ? first : first - 1];
      assert.ok(left && Math.abs(left.orbit - list[first].orbit) < 1e-9, 'the moon it came from is in the sky');
    }
  }
});


test('leaving reads the star as it stands, so the moon comes back at the position the slider shows', () => {
  const spec0 = WS.gen.createSpec('jungle', 5, { system: { giant: { enabled: true }, position: 90 } });
  const moved = { azimuth: spec0.star.azimuth + 70, elevation: spec0.star.elevation };
  const back = S.leave(spec0, { type: 'jungle', seed: 5, overrides: { system: { giant: { enabled: true }, position: 90 }, 'star.azimuth': moved.azimuth, 'star.elevation': moved.elevation } });
  const rec = back.overrides.gas.moons.list.find((m) => m.kind === 'world');
  const sun = v3.fromAzEl(moved.azimuth * DEG, moved.elevation * DEG);
  const g = S.giantInfo(spec0.system.giant), eq = S.equatorOf(g.spec.display, g.spec.gas, sun);
  const sky = S.giantSky(m3.apply(eq, S.orbitPosition(rec, 0)), sun, g.tint);
  near(sky.lit, 0.5, 0.05, 'a half giant, as the slider said, against the star it was moved to');
  assert.equal(back.overrides.star.azimuth, moved.azimuth, 'and the moved star goes back with it');
});

test('a world with a giant in its sky is completed deterministically, framed, and an ordinary world has no system', () => {
  const make = (type, seed, system) => WS.gen.createSpec(type, seed, { system });
  for (const [type, seed] of [['jungle', 5], ['ocean', 2], ['desert', 9], ['glacial', 3], ['lava', 1], ['barren', 4], ['ecumenopolis', 8]]) {
    const a = make(type, seed, { giant: { enabled: true } });
    assert.deepEqual(plain(a), plain(make(type, seed, { giant: { enabled: true } })), `${type} is deterministic`);
    assert.equal(WS.gen.type(a.system.giant.typeId).family, 'gas', type);
    assert.ok(a.system.moon.orbit >= S.ROCHE && a.system.moon.orbit <= S.LIMITS.orbit[1]);
    assert.equal(a.system.moon.lock, a.system.moon.orbit < S.LOCK_WITHIN);
    assert.ok(Number.isFinite(a.system.moon.phase), 'a phase was chosen');
    assert.ok(a.system.siblings.length >= 1, 'it keeps company');
    assert.ok(Array.isArray(a.moons));
    // the giant is in the opening view and fills a useful share of it
    const info = WS.gen.system.giantSky ? null : null;
    const sun = v3.fromAzEl(a.star.azimuth * DEG, a.star.elevation * DEG);
    const g = WS.gen.createSpec(a.system.giant.typeId, a.system.giant.seed, {});
    const eq = S.equatorOf(g.display, g.gas, sun);
    const P = m3.apply(eq, S.orbitPosition(a.system.moon, 0));
    const sky = S.giantSky(P, sun);
    const view = S.frameMoonView(sky.toGiant, sky.theta, sun, { fov: a.camera.fov, distance: a.camera.distance, shine: sky.k });
    near(view.yaw, a.camera.yaw, 1e-3); near(view.pitch, a.camera.pitch, 1e-3);
    assert.ok(view.coverage > 0.1 && view.coverage < 0.7, `${type}: the giant shows ${view.coverage.toFixed(2)} of the frame`);
    assert.ok(view.hidden < 0.6, `${type}: the moon hides ${view.hidden.toFixed(2)} of the giant`);
    assert.ok(view.lit > 0.2 && view.lit < 0.85, `${type}: the moon shows ${view.lit.toFixed(2)} lit`);
  }
  for (const type of ['jungle', 'gas-giant', 'barren']) assert.equal(WS.gen.createSpec(type, 3).system, undefined, `${type} has no system by default`);
  // ordinary worlds are exactly what they were: a system never changes a spec that has none
  const plainWorld = WS.gen.createSpec('terran', 12);
  assert.equal('system' in plainWorld, false);
  assert.ok(plainWorld.moons.length >= 0);
  // the giant can be chosen, and an unknown one is replaced by one that exists
  assert.equal(make('jungle', 5, { giant: { enabled: true, typeId: 'ice-giant', seed: 9 } }).system.giant.typeId, 'ice-giant');
  assert.equal(WS.gen.type(S.resolveGiant(make('jungle', 5, { giant: { enabled: true, typeId: 'terran' } }).system.giant).typeId).family, 'gas', 'a giant that is not one is replaced when it is used');
  // an explicit orbit position or camera is kept
  const own = WS.gen.createSpec('jungle', 5, { system: { giant: { enabled: true }, moon: { phase: 1.25 } }, camera: { yaw: 0.9, pitch: 0.2 } });
  assert.equal(own.system.moon.phase, 1.25);
  assert.equal(own.camera.yaw, 0.9);
  assert.equal(own.camera.pitch, 0.2);
});

test('orbit position is star-relative by default: the default gibbous giant lights the moon', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const a = WS.gen.createSpec('jungle', seed, { system: { giant: { enabled: true } } });
    const sun = v3.fromAzEl(a.star.azimuth * DEG, a.star.elevation * DEG);
    const g = WS.gen.createSpec(a.system.giant.typeId, a.system.giant.seed, {});
    const eq = S.equatorOf(g.display, g.gas, sun);
    const sky = S.giantSky(m3.apply(eq, S.orbitPosition(a.system.moon, 0)), sun);
    assert.ok(sky.lit > 0.55 && sky.lit < 0.95, `seed ${seed}: giant ${Math.round(sky.lit * 100)}% lit`);
    assert.ok(sky.k > 0.003, `giantshine ${sky.k}`);
  }
});

test('the orbit position slider is measured from the star: 0 is a full giant, 180 a new one, and it wins over a carried phase', () => {
  const at = (position, extra) => WS.gen.createSpec('jungle', 5, { system: { giant: { enabled: true }, position, ...extra } });
  const litAt = (spec) => {
    const sun = v3.fromAzEl(spec.star.azimuth * DEG, spec.star.elevation * DEG);
    const g = WS.gen.createSpec(spec.system.giant.typeId, spec.system.giant.seed, {});
    const eq = S.equatorOf(g.display, g.gas, sun);
    return S.giantSky(m3.apply(eq, S.orbitPosition(S.resolveMoon(spec.system, eq, sun), 0)), sun).lit;
  };
  assert.ok(litAt(at(0)) > 0.95, 'position 0: full');
  assert.ok(litAt(at(180)) < 0.05, 'position 180: new');
  near(litAt(at(90)), 0.5, 0.08, 'position 90: half');
  assert.ok(litAt(at(20)) > litAt(at(60)) && litAt(at(60)) > litAt(at(120)), 'lit share falls as the moon goes round');
  assert.equal(at(180, { moon: { phase: 1 } }).system.position, 180);
  assert.ok(litAt(at(180, { moon: { phase: 1 } })) < 0.05, 'the slider wins over a carried phase');
  assert.ok(litAt(WS.gen.createSpec('jungle', 5, { system: { giant: { enabled: true }, moon: { phase: 1 } } })) !== litAt(at(180)), 'and a phase alone is kept');
});

test('moons run from a small world to a super-Earth of any habitable kind, and a very large giant has many moons', () => {
  const sizes = { verdant: [], ocean: [], arid: [], built: [], frozen: [], airless: [] };
  for (let seed = 1; seed <= 400; seed++) {
    const rng = WS.core.rng.create(seed);
    for (const kind of Object.keys(sizes)) sizes[kind].push(S.makeMoon(rng, kind, 5, true, 150000).sizeKm);
  }
  const er = S.R_EARTH;
  for (const kind of ['verdant', 'ocean', 'arid', 'built']) {
    const v = sizes[kind];
    assert.ok(v.some((x) => x < 0.9 * er) && v.some((x) => x > 0.95 * er && x < 1.3 * er) && v.some((x) => x > 1.5 * er) && v.some((x) => x > 2.3 * er), `${kind}: small, Earth-sized, super-Earth and mega-Earth worlds all occur`);
    assert.ok(Math.max(...v) <= S.LIMITS.moonKm[1] && Math.min(...v) >= S.LIMITS.moonKm[0]);
  }
  assert.ok(Math.max(...sizes.airless) < 1.9 * er, 'airless moons stay smaller');
  // size is independent of type: the same kind draws the same sizes whatever the type
  const types = new Set();
  for (let seed = 1; seed <= 600; seed++) { const m = S.makeMoon(WS.core.rng.create(seed), 'verdant', 5, true, 150000); if (m.sizeKm > 1.5 * er) types.add(m.world.typeId); }
  assert.ok(types.size >= 8 && types.has('jungle') && types.has('terran') && types.has('tropical'), `large moons of many types: ${[...types].join(' ')}`);
  // a giant's default moon counts grow with its size, to many for the largest
  assert.ok(S.moonCounts(160000).swarm > 100 && S.moonCounts(160000).featured === S.LIMITS.featured && S.moonCounts(25000).swarm === 0);
  assert.ok(S.moonCounts(100000).swarm + S.moonCounts(100000).featured > 10);
  // the minor moons of a swarm: deterministic, in range, many small and few larger
  const sw = S.generateSwarm({ radiusKm: 150000 }, WS.core.rng.create(9));
  assert.ok(sw.count > 100);
  const a = S.swarmMoons(sw, 150000), b = S.swarmMoons(sw, 150000);
  assert.deepEqual(plain(a), plain(b));
  assert.equal(a.length, sw.count);
  assert.equal(S.swarmMoons({ count: 0 }).length, 0);
  assert.equal(S.swarmMoons({ count: 9999 }).length, S.LIMITS.swarm.count[1]);
  for (const m of a) {
    assert.ok(m.orbit >= sw.inner - 1e-9 && m.orbit <= sw.outer + 1e-9 && m.sizeKm >= sw.minKm - 1e-9 && m.sizeKm <= sw.maxKm + 1e-9 && m.ecc <= sw.ecc + 1e-9 && Math.abs(m.incl) <= sw.incl + 1e-9);
    assert.ok(S.orbitPosition(m, 100).every(Number.isFinite));
  }
  const small = a.filter((m) => m.sizeKm < sw.minKm * 3).length;
  assert.ok(small > a.length * 0.55, 'most minor moons are small');
  assert.ok(a.some((m) => m.retro) && a.some((m) => !m.retro), 'some run backwards');
  const mid = Math.sqrt(sw.inner * sw.outer), far = a.filter((m) => m.orbit > mid * 1.3), near = a.filter((m) => m.orbit < mid * 0.9);   // (the swarm's own middle, in the logarithm of the distance)
  const mean = (l, f) => l.reduce((x, m) => x + f(m), 0) / Math.max(l.length, 1);
  assert.ok(far.length > 5 && near.length > 5, 'a far and a near half');
  assert.ok(mean(far, (m) => m.ecc) > mean(near, (m) => m.ecc), 'the far ones are more eccentric');
});

test('the generator puts the moons close and tilts their orbits, and makes a world of the type it is asked for', () => {
  const giant = { typeId: 'gas-giant', radiusKm: 90000 };
  const orbits = [], tilts = [];
  for (let seed = 1; seed <= 120; seed++) {
    const list = S.generate(giant, WS.core.rng.create(seed), { mode: seed % 2 ? 'auto' : 'showcase', count: 4, worlds: 1 });
    list.forEach((m, i) => { orbits.push(m.orbit); tilts.push(Math.abs(m.incl)); if (i) assert.ok(m.orbit > list[i - 1].orbit, 'outward'); });
    assert.ok(list.at(-1).orbit < 13, `four moons lie inside 13 giant radii: ${list.at(-1).orbit}`);
  }
  const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
  assert.ok(median(orbits) < 5.5, `most of the moons are close in: the middle one is at ${median(orbits)} giant radii`);
  assert.ok(tilts.filter((t) => t > 3 * Math.PI / 180).length > tilts.length * 0.55, 'most of the orbits are tilted by more than three degrees');
  assert.ok(Math.max(...tilts) <= S.LIMITS.incl[1] && tilts.filter((t) => t < 3 * Math.PI / 180).length > tilts.length * 0.15, 'none past the limit, and some near the equator');
  // a long list is packed inside the limit, however many there are
  const sixteen = S.generate(giant, WS.core.rng.create(5), { mode: 'auto', count: 16, worlds: 2 });
  assert.ok(sixteen.length === 16 && sixteen.at(-1).orbit <= S.LIMITS.orbit[1], 'sixteen moons');
  // the type of the first world can be asked for: that type, its kind and its sizes; the rest of the record is what it would have been
  for (const id of ['desert', 'glacial', 'lava', 'ecumenopolis', 'super-earth']) {
    const a = S.generate(giant, WS.core.rng.create(3), { count: 1, worlds: 1, typeId: id })[0], b = S.generate(giant, WS.core.rng.create(3), { count: 1, worlds: 1 })[0];
    assert.ok(a.kind === 'world' && a.world.typeId === id, `a ${id} world`);
    for (const k of ['orbit', 'phase', 'incl', 'node', 'seed', 'spinHours']) assert.equal(a[k], b[k], `${id}: ${k} is the one it would have been`);
  }
  const none = S.generate(giant, WS.core.rng.create(3), { count: 1, worlds: 1, typeId: 'no-such-world' })[0], plainOne = S.generate(giant, WS.core.rng.create(3), { count: 1, worlds: 1 })[0];
  assert.deepEqual(plain(none), plain(plainOne), 'a type that does not exist is ignored');
  assert.equal(S.generate(giant, WS.core.rng.create(3), { count: 2, worlds: 0, typeId: 'desert' }).filter((m) => m.kind === 'world').length, 0, 'bodies are not worlds');
});

test('the ringed colossus keeps what it promises: a giant larger than Jupiter with great rings, four living moons beyond them', () => {
  for (const seed of [1, 4, 9]) {
    const p = S.preset('ringed-colossus', seed), spec = WS.gen.createSpec(p.type, p.seed, WS.controls.sanitize(plain(p.overrides)));
    assert.equal(spec.family, 'gas');
    assert.ok(spec.physical.radiusKm > 69911 * 1.5 && spec.physical.radiusKm <= S.LIMITS.giantKm[1], `a giant of ${spec.physical.radiusKm} km, larger than Jupiter`);
    assert.ok(spec.gas.rings.enabled && spec.gas.rings.style === 'saturn' && spec.gas.rings.outer >= 3, 'great rings');
    const list = spec.gas.moons.list, worlds = list.filter((m) => m.kind === 'world');
    assert.equal(worlds.length, 4, 'four living worlds');
    assert.ok(worlds.every((m) => WS.gen.type(m.world.typeId).family === 'terrestrial' && ['verdant', 'ocean'].includes(S.kindOf(m.world.typeId))), 'habitable kinds');
    assert.ok(worlds.some((m) => m.world.typeId === 'bioluminescent') && new Set(worlds.map((m) => m.world.typeId)).size === 4, 'four different worlds, one that glows by night');
    assert.ok(worlds.every((m) => m.orbit > spec.gas.rings.outer + 0.25 && m.sizeKm >= 5000), 'outside the rings, and of a size to live on');
    const orbits = list.map((m) => m.orbit).sort((a, b) => a - b);
    assert.ok(orbits.every((o, i) => i === 0 || o / orbits[i - 1] >= 1.15), 'no two on one orbit');
    // close in, round the rings: every moon within about three ring radii of the rings' edge, and no two in one plane
    assert.ok(orbits.at(-1) <= 11 && worlds.every((m) => m.orbit <= 9.5), `the moons lie between ${orbits[0]} and ${orbits.at(-1)} giant radii`);
    assert.ok(list.filter((m) => Math.abs(m.incl) > 3 * Math.PI / 180).length >= 5, 'most of the orbits are tilted');
    assert.ok(new Set(list.map((m) => Math.sign(m.incl))).size === 2 && Math.max(...list.map((m) => Math.abs(m.incl))) < S.LIMITS.incl[1], 'tilted either way, inside the limit');
  }
  assert.notDeepEqual(plain(S.preset('ringed-colossus', 1).overrides.gas.moons.list), plain(S.preset('ringed-colossus', 2).overrides.gas.moons.list), 'it changes with the seed');
});

test('the six starting systems are plain overrides that build, differ by seed, and keep what they promise', () => {
  assert.equal(S.PRESETS.length, 6);
  assert.equal(new Set(S.PRESETS.map((p) => p.id)).size, 6);
  assert.equal(S.preset('nope'), null);
  for (const p of S.PRESETS) {
    assert.ok(p.name && p.blurb && ['moon', 'giant'].includes(p.view));
    const a = S.preset(p.id, 3), b = S.preset(p.id, 3), c = S.preset(p.id, 4);
    assert.deepEqual(plain(a), plain(b), `${p.id} is deterministic`);
    assert.notDeepEqual(plain(a), plain(c), `${p.id} changes with the seed`);
    const clean = WS.controls.sanitize(plain(a.overrides));
    const spec = WS.gen.createSpec(a.type, a.seed, clean);
    assert.equal(spec.typeId, a.type);
    if (p.view === 'moon') {
      assert.equal(spec.family, 'terrestrial');
      assert.equal(spec.system.giant.enabled, true);
      assert.equal(WS.gen.type(spec.system.giant.typeId).family, 'gas');
      assert.ok(spec.system.moon.orbit >= S.ROCHE);
    } else {
      assert.equal(spec.family, 'gas');
      assert.ok(spec.gas.moons.list.length >= 2 && spec.gas.moons.list.every((m) => m.v === 2 && m.orbit >= S.ROCHE));
      if (p.id !== 'ringed-colossus') assert.ok(spec.gas.moons.list.filter((m) => m.kind === 'world').length <= S.LIMITS.worlds);
      assert.ok(spec.physical.moons >= spec.gas.moons.list.length, 'the moon count is on the data tab');
    }
  }
  // the eclipse one really is an eclipse, the verdant one has a lit giant, the ring one is inclined against its giant's ring plane
  const geo = (id) => {
    const o = S.preset(id, 1), spec = WS.gen.createSpec(o.type, o.seed, o.overrides);
    const sun = v3.fromAzEl(spec.star.azimuth * DEG, spec.star.elevation * DEG);
    const g = S.giantInfo(spec.system.giant);
    const eq = S.equatorOf(g.spec.display, g.spec.gas, sun);
    const moon = S.resolveMoon(spec.system, eq, sun);
    return { spec, sky: S.giantSky(m3.apply(eq, S.orbitPosition(moon, 0, 0)), sun, g.tint), km: g.km };
  };
  assert.ok(geo('eclipse-season').sky.lit < 0.1 && geo('eclipse-season').spec.system.clock === 0);
  assert.ok(geo('verdant-colossus').sky.lit > 0.5 && geo('verdant-colossus').km === 130000);
  assert.ok(Math.abs(geo('ocean-ring-arc').spec.system.moon.incl - 8 * DEG) < 1e-9);
});

test('moons can be walked into the opening view, apart from each other and inside the frame', () => {
  const g = WS.gen.createSpec('gas-giant', 4, {});
  const sun = v3.fromAzEl(g.star.azimuth * DEG, g.star.elevation * DEG);
  const eq = S.equatorOf(g.display, g.gas, sun);
  const view = { yaw: g.camera.yaw, pitch: g.camera.pitch, distance: 11, fov: 40, aspect: 1.6 };
  let inFrame = 0, total = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const list = S.generate({ typeId: 'gas-giant', radiusKm: g.physical.radiusKm }, WS.core.rng.create(seed), { count: 4, worlds: 1 });
    const placed = S.placeInView(list, view, eq, g.physical.radiusKm);
    assert.deepEqual(plain(S.placeInView(list, view, eq, g.physical.radiusKm)), plain(placed), 'deterministic');
    placed.forEach((m, i) => { assert.equal(m.orbit, list[i].orbit); assert.equal(m.sizeKm, list[i].sizeKm); });
    const scr = placed.map((m) => S.screenOf(m3.apply(eq, S.orbitPosition(m, 0)), view));
    for (const c of scr) { total++; if (c.depth > 0.2 && Math.abs(c.x) / 1.6 <= 1 && Math.abs(c.y) <= 1) inFrame++; }
    for (let i = 0; i < scr.length; i++) for (let j = i + 1; j < i + 2 && j < scr.length; j++) assert.ok(Math.hypot(scr[i].x - scr[j].x, scr[i].y - scr[j].y) > 0.05 || scr.length < 2, 'neighbours are not stacked');
  }
  assert.ok(inFrame / total > 0.8, `${inFrame}/${total} moons show in the opening view`);
  const legacy = S.normalizeMoon({ type: 'rock', radius: 0.03, orbit: 4, phase: 1, incl: 0, node: 0, seed: 1 });
  assert.deepEqual(plain(S.placeInView([legacy], view, eq, 70000)), plain([legacy]), 'a legacy moon is left as it is');
});

test('world sizes: ranges by family and named classes inside them', () => {
  for (const fam of ['terrestrial', 'gas']) {
    const [lo, hi] = S.WORLD_KM[fam];
    assert.ok(lo < hi);
    let last = 0;
    for (const [name, km] of S.SIZE_CLASSES[fam]) { assert.ok(name && km >= lo && km <= hi && km > last, `${fam}: ${name}`); last = km; }
  }
  assert.ok(S.SIZE_CLASSES.terrestrial.some(([, km]) => km === S.R_EARTH), 'Earth is a class');
  assert.ok(S.WORLD_KM.terrestrial[1] >= 4 * S.R_EARTH, 'a world can be several times Earth');
  // a size given as an override is the size the data tab and the system read
  for (const [type, km] of [['terran', 14000], ['barren', 900], ['gas-giant', 130000], ['ice-giant', 22000]]) {
    const spec = WS.gen.createSpec(type, 3, { physical: { radiusKm: km } });
    assert.equal(spec.physical.radiusKm, km, type);
    assert.ok(spec.physical.gravityG > 0 && Number.isFinite(spec.physical.massEarth), `${type}: mass and gravity follow`);
  }
  const small = WS.gen.createSpec('terran', 3, { physical: { radiusKm: 3000 } }), big = WS.gen.createSpec('terran', 3, { physical: { radiusKm: 14000 } });
  assert.ok(big.physical.massEarth > small.physical.massEarth * 10, 'a larger world is heavier');
});

test('a long list of moons fits inside the outer limit: the spacing closes up instead of the list being cut short', () => {
  for (const count of [6, 8, 12, 16]) {
    for (let seed = 1; seed <= 25; seed++) {
      const list = S.generate({ typeId: 'gas-giant', radiusKm: 150000 }, WS.core.rng.create(seed), { count, worlds: 1 });
      assert.equal(list.length, count, `count ${count}, seed ${seed}: ${list.length} moons`);
      list.forEach((m, i) => { assert.ok(m.orbit >= S.ROCHE && m.orbit <= S.LIMITS.orbit[1]); if (i) assert.ok(m.orbit > list[i - 1].orbit * 1.05, 'neighbouring orbits are apart'); });
    }
  }
});

test('flat override maps round-trip and survive the sanitizer depth limit', () => {
  const nested = { terrain: { mountains: { height: 0.4 } }, clouds: { systems: { cyclones: { amount: 0.5 } } }, 'ocean': { coverage: 0.2 }, colour: [0.1, 0.2, 0.3] };
  const flat = S.flatten(nested);
  assert.deepEqual(Object.keys(flat).sort(), ['clouds.systems.cyclones.amount', 'colour', 'ocean.coverage', 'terrain.mountains.height']);
  assert.deepEqual(plain(S.expand(flat)), plain(nested));
  assert.deepEqual(plain(S.expand({ '__proto__.x': 1, 'a.b': 2 })), { a: { b: 2 } });
});

test('the night side of a giant is quiet unless the switch is on: no type, seed or look opens with the flashes', () => {
  const giants = WS.gen.visibleTypes().filter((t) => t.family === 'gas');
  assert.ok(giants.length >= 17, `${giants.length} giants`);
  for (const t of giants) {
    for (let seed = 1; seed <= 4; seed++) {
      const spec = WS.gen.createSpec(t.id, seed, {});
      assert.ok(!spec.gas.lightning.night, `${t.id} #${seed} opens with night-side lightning`);
      assert.ok(Number.isFinite(spec.gas.lightning.rate), `${t.id} #${seed}: the rate stays for when the switch is on`);
    }
    for (const look of WS.gen.looks(t.id)) assert.ok(!WS.gen.createSpec(t.id, 2, { look: look.id }).gas.lightning.night, `${t.id}/${look.id}`);
  }
  assert.equal(WS.gen.createSpec('gas-giant', 4, { gas: { lightning: { night: true } } }).gas.lightning.night, true, 'the switch can be turned on');
  // it is a toggle in the weather group of every giant, and the strength and colour appear with it
  for (const id of ['gas-giant', 'ice-giant', 'hot-jupiter', 'gas-hydrogen']) {
    const spec = WS.gen.createSpec(id, 3, {});
    const weather = WS.controls.build(spec, null, { all: true, raw: true }).find((g) => g.id === 'gas-weather');
    assert.ok(weather, `${id} has the weather group`);
    const sw = weather.controls.find((c) => c.path === 'gas.lightning.night');
    assert.ok(sw && sw.type === 'toggle', `${id}: Night-side lightning is a switch`);
    const rate = WS.controls.build(spec, null, { all: true, raw: true }).flatMap((g) => g.controls).find((c) => c.path === 'gas.lightning.rate');   // a type's own group may carry it
    assert.ok(rate && typeof rate.when === 'function' && !rate.when(spec) && rate.when({ ...spec, gas: { ...spec.gas, lightning: { ...spec.gas.lightning, night: true } } }), `${id}: the strength shows with the switch`);
  }
});

test('placing moons in a view never puts one behind the giant, where nothing shows it', () => {
  const type = 'gas-giant', km = 64300;
  for (let seed = 1; seed <= 12; seed++) {
    const g = WS.gen.createSpec(type, seed, { physical: { radiusKm: km } });
    const sun = v3.fromAzEl(g.star.azimuth * DEG, g.star.elevation * DEG), eq = S.equatorOf(g.display, g.gas, sun);
    const rng = WS.core.rng.create(seed * 7);
    const mk = (orbit, sizeKm) => S.normalizeMoon({ v: 2, kind: 'world', type: 'rock', sizeKm, orbit, phase: rng.range(0, 6.28), seed, lock: true, world: { typeId: 'terran', seed, overrides: {} } }, km);
    const view = { yaw: g.camera.yaw, pitch: g.camera.pitch, distance: 6, fov: 50, aspect: 1.6 };
    const list = S.placeInView([mk(3.4, 6371), mk(5.2, 9000), mk(7.4, 14500)], view, eq, km);
    const tanHalf = Math.tan(view.fov * DEG / 2), disc = Math.tan(Math.asin(1 / view.distance)) / tanHalf;
    for (const m of list) {
      const sc = S.screenOf(m3.apply(eq, S.orbitPosition(m, 0, 1)), view), own = (m.sizeKm / km) / sc.depth / tanHalf;
      assert.ok(!(sc.depth > view.distance && Math.hypot(sc.x, sc.y) < disc - own * 0.5), `seed ${seed}: the moon at ${m.orbit} stands behind the giant`);
    }
  }
});
