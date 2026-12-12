// Tests for the cinematography of systems (src/cinema/system-shots.js): a giant with its moons, a moon with its giant. No npm dependencies,
// no Chrome:   node --test test/cinema-system.test.mjs     (CINEMA_DIAG=1 prints the measures the thresholds were set from)
// Like test/cinema.test.mjs the shots are pure functions of the film's time, so they are checked by sampling the finished film: every pose is
// finite, nothing jumps (at the joins between shots and across their cross-fades), the camera never sways or steps back, never goes into or
// close to a body, keeps the subject in the picture, and the world's clock is the film's (constant ts). The events (an eclipse, a transit) are
// checked against the generator's own geometry, independently of the model the shots read.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// the generator and the cinema scripts in one context (the cinema reads WS.gen.system)
const WS = loadGenerator(root, /^src\/(core\/camera|cinema\/(shots|system-shots)|render\/hud)\.js$/);
const C = WS.cinema, S = WS.gen.system;
const { v3 } = WS.core.math;
const DEG = Math.PI / 180;
const DIAG = !!process.env.CINEMA_DIAG;
const plain = (v) => JSON.parse(JSON.stringify(v));
const near2 = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const ORDINARY = ['grand', 'orbit', 'descent', 'flyby', 'terminator', 'phases', 'polar', 'timelapse'];

// ---------------------------------------------------------------------------------------------------------------------------- the worlds
/** a giant with a moon list built the way the app builds one (S.generate), optionally with a swarm and a size */
function giantWorld(type, seed, { count, worlds = 1, swarm = 0, km, legacy = false, mode = 'showcase' } = {}) {
  let spec = WS.gen.createSpec(type, seed, km ? { physical: { radiusKm: km } } : {});
  if (count === undefined) return spec; // the preset's own moons (legacy records)
  const rng = WS.core.rng.create(seed * 7 + 1), size = spec.physical.radiusKm;
  let list = S.generate({ typeId: type, radiusKm: size }, rng, { count, worlds, mode });
  if (legacy) list = list.map((m, i) => S.normalizeMoon({ type: m.type, radius: 0.025 + 0.01 * i, orbit: m.orbit, phase: m.phase, incl: m.incl, node: m.node, seed: m.seed }, size));
  const gas = { moons: { visible: true, list } };
  if (swarm) gas.moons.swarm = S.generateSwarm({ radiusKm: size }, rng, { count: swarm });
  spec = WS.gen.createSpec(type, seed, { ...(km ? { physical: { radiusKm: km } } : {}), gas });
  return spec;
}
function moonWorld(type, seed, system = {}) {
  return WS.gen.createSpec(type, seed, { system: { giant: { enabled: true }, ...system } });
}
const WORLDS = [
  ['legacy giant (the preset\'s own four moons)', () => giantWorld('gas-giant', 3)],
  ['giant, 2 moons', () => giantWorld('gas-giant', 11, { count: 2, worlds: 1 })],
  ['giant, 6 moons, two worlds', () => giantWorld('temperate-gas-giant', 5, { count: 6, worlds: 2 })],
  ['giant, 16 moons', () => giantWorld('gas-giant', 4, { count: 16, worlds: 2 })],
  ['giant, 5 legacy records beside worlds', () => giantWorld('cold-gas-giant', 6, { count: 5, worlds: 1, legacy: true })],
  ['huge giant with a swarm', () => giantWorld('gas-giant', 9, { count: 8, worlds: 2, swarm: 120, km: 150000 })],
  ['tidally locked giant', () => giantWorld('hot-jupiter', 2, { count: 3, worlds: 1 })],
  ['verdant moon, ordinary orbit', () => moonWorld('jungle', 5)],
  ['icy moon, close orbit', () => moonWorld('glacial', 3, { moon: { orbit: 2.8 } })],
  ['volcanic moon, close orbit', () => moonWorld('lava', 1, { moon: { orbit: 3.1 } })],
  ['verdant moon, distant orbit', () => moonWorld('terran', 8, { moon: { orbit: 14 } })],
  ['icy moon, distant orbit', () => moonWorld('arctic', 2, { moon: { orbit: 11 } })],
  // a neighbour inside the moon's orbit: seen from the moon it can cross the face of the giant (the default companions all lie outside it)
  ['ringed colossus, four living moons', () => { const p = S.preset('ringed-colossus', 1); return WS.gen.createSpec(p.type, p.seed, p.overrides); }],
  ['verdant moon with an inner neighbour', () => moonWorld('terran', 8, { moon: { orbit: 9 }, siblings: [{ v: 2, kind: 'body', type: 'rock', orbit: 4.2, phase: 0.6, incl: 0.03, node: 0.5, sizeKm: 2400 }] })],
];
const cache = new Map();
function worldOf([name, make]) {
  if (!cache.has(name)) {
    const spec = plain(make()), c = spec.camera;
    const config = { ...c, target: c.target || [0, 0, 0], minDistance: c.minDistance ?? 1.08, maxDistance: c.maxDistance ?? 60, surfaceRadius: c.surfaceRadius ?? 1 };
    cache.set(name, { name, spec, config, ctx: C.context({ config, spec }) });
  }
  return cache.get(name);
}
const SYSTEM_IDS = ['systour', 'moonhop', 'orrery', 'shadowtransit', 'eclipse', 'giantrise', 'expedition'];
// A tidally locked giant has its equator set by its star: its moons orbit in a plane that need not lie near the camera's horizon, and a hop across
// the giant can then swing wide. It is held to everything that does not depend on that (finite, constant ts, clearance, joins, events) and its pans and
// frames are allowed more.
const EXOTIC = (w) => /tidally locked/.test(w.name);
const LIMITS = { pan: 56, panExotic: 95, panWide: 60, rel: 2.5, yawBack: 25 };
// A hop to a moon far out (beyond 20 giant radii) crosses a wide angle: its view turns a little faster and is a moment longer between the giant and the moon.
const WIDE = (w) => !!w.ctx.system && w.ctx.system.view === 'giant' && w.ctx.system.moons.some((b) => b.orbit > 20);
const offered = (w) => C.PATTERNS.filter((p) => C.offers(p.id, w.ctx) && SYSTEM_IDS.includes(p.id)).map((p) => p.id);

// ---------------------------------------------------------------------------------------------------------------------------- measures
const eyeOf = (p) => v3.add(p.target || [0, 0, 0], v3.scale(v3.fromAzEl(p.yaw, p.pitch), p.dist));
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, v3.dot(v3.normalize(a), v3.normalize(b))))) ;
/** the turn-arounds of a series (its extremes), counting a reversal only once it has come back by more than `thr`: the measure of test/cinema.test.mjs */
function extrema(series, thr) {
  const sm = series.map((_, i) => { let a = 0, n = 0; for (let j = Math.max(0, i - 2); j <= Math.min(series.length - 1, i + 2); j++) { a += series[j]; n++; } return a / n; });
  const out = [];
  let dir = 0, ext = 0;
  for (let i = 1; i < sm.length; i++) {
    if (dir >= 0 && sm[i] > sm[ext]) { ext = i; if (!dir) dir = 1; }
    if (dir <= 0 && sm[i] < sm[ext]) { ext = i; if (!dir) dir = -1; }
    if (dir === 1 && sm[ext] - sm[i] > thr) { out.push({ i: ext, v: sm[ext] }); dir = -1; ext = i; } else if (dir === -1 && sm[i] - sm[ext] > thr) { out.push({ i: ext, v: sm[ext] }); dir = 1; ext = i; }
  }
  return out;
}
const reversals = (list, series) => {
  const trend = Math.sign(series[series.length - 1] - series[0]) || 1;
  return list.slice(1).map((e, k) => ({ i: e.i, swing: (e.v - list[k].v) * trend < 0 ? Math.abs(e.v - list[k].v) : 0 }));
};
/** where a point is in the frame of the camera that stands at the pose (x, y as shares of the half width and height; null behind the camera) */
function inFrame(p, P, aspect) {
  const E = eyeOf(p), L = p.aim || p.target || [0, 0, 0], f = v3.normalize(v3.sub(L, E));
  let right = v3.cross(f, [0, 1, 0]);
  right = v3.len(right) < 1e-6 ? [1, 0, 0] : v3.normalize(right);
  const up = v3.cross(right, f), rel = v3.sub(P, E), depth = v3.dot(rel, f), t = Math.tan((p.fov * DEG) / 2);
  const c = Math.cos(p.roll || 0), s = Math.sin(p.roll || 0), r2 = [right[0] * c + up[0] * s, right[1] * c + up[1] * s, right[2] * c + up[2] * s], u2 = [up[0] * c - right[0] * s, up[1] * c - right[1] * s, up[2] * c - right[2] * s];
  if (depth <= 1e-9) return null;
  return { x: v3.dot(rel, r2) / (depth * t * aspect), y: v3.dot(rel, u2) / (depth * t), depth, f };
}
/** everything a film is held to, measured over its length at 10 samples a second */
function measure(w, film, dt = 0.1) {
  const sys = w.ctx.system, out = { poses: [], minClear: Infinity, clearAt: '', maxPan: 0, maxRel: 0, panAt: 0, relAt: 0, focusOut: [], bad: [] };
  let prev = null;
  for (let t = 0; t <= film.duration + 1e-9; t += dt) {
    const p = film.at(t), E = eyeOf(p), L = p.aim || p.target || [0, 0, 0], world = film.worldTime(t);
    out.poses.push({ t, p, E, L });
    for (const k of ['yaw', 'pitch', 'dist', 'roll', 'fov', 'ts', 'energy']) if (!Number.isFinite(p[k])) out.bad.push(`${k} at ${t.toFixed(1)}`);
    for (const v of [...(p.target || []), ...(p.aim || []), ...E, ...L]) if (!Number.isFinite(v)) out.bad.push(`a vector at ${t.toFixed(1)}`);
    for (const b of sys.bodies) {
      const r = v3.len(v3.sub(E, b.pos(world))) / b.clear;
      if (r < out.minClear) { out.minClear = r; out.clearAt = `${b.id} at ${t.toFixed(1)} s`; }
    }
    if (prev) {
      const f0 = v3.normalize(v3.sub(prev.L, prev.E)), f1 = v3.normalize(v3.sub(L, E));
      // the eye's speed counts against the body the shot is about: a camera that goes along with a moon on its orbit is not fast beside it
      const ids = film.focusAt(t), sb = ids.length ? sys.byId.get(ids[0]) : null, wprev = film.worldTime(t - dt);
      const own = sb ? v3.scale(v3.sub(sb.pos(world), sb.pos(wprev)), 1 / dt) : [0, 0, 0];
      const pan = angle(f0, f1) / DEG / dt, rel = (v3.len(v3.sub(v3.scale(v3.sub(E, prev.E), 1 / dt), own))) / Math.max(v3.len(v3.sub(L, E)), 1e-9);
      if (pan > out.maxPan) { out.maxPan = pan; out.panAt = t; }
      if (rel > out.maxRel) { out.maxRel = rel; out.relAt = t; }
    }
    prev = { E, L };
    // is what the shot is about in the picture? (some of the bodies it names: the disc of one of them overlaps the frame)
    const ids = film.focusAt(t);
    if (ids.length) {
      const ok = ids.some((id) => {
        const b = sys.byId.get(id), P = b.pos(world), q = inFrame(p, P, 16 / 9);
        if (!q) return false;
        const half = Math.atan(Math.tan((p.fov * DEG) / 2) * Math.hypot(16 / 9, 1)), sep = Math.acos(Math.max(-1, Math.min(1, v3.dot(q.f, v3.normalize(v3.sub(P, E)))))), rho = Math.asin(Math.min(1, b.radius / v3.len(v3.sub(P, E))));
        return sep - rho <= half;
      });
      if (!ok) out.focusOut.push(t);
    }
  }
  return out;
}
/** the pan rate and the eye's relative speed either side of a time, as differences over 0.1 s (what a cut or a hesitation would show) */
function around(film, t, h = 0.1) {
  const at = (x) => { const p = film.at(Math.max(0, Math.min(film.duration, x))); const E = eyeOf(p), L = p.aim || p.target || [0, 0, 0]; return { E, L, f: v3.normalize(v3.sub(L, E)), d: v3.len(v3.sub(L, E)) }; };
  const a = at(t - 2 * h), b = at(t - h), c = at(t), d = at(t + h), e = at(t + 2 * h);
  const pan = (x, y) => angle(x.f, y.f) / DEG / h, rel = (x, y) => v3.len(v3.sub(y.E, x.E)) / h / Math.max(y.d, 1e-9);
  return { pan: [pan(a, b), pan(b, c), pan(c, d), pan(d, e)], rel: [rel(a, b), rel(b, c), rel(c, d), rel(d, e)] };
}

// ---------------------------------------------------------------------------------------------------------------------------- the patterns on offer
test('only worlds that have the bodies a pattern needs are offered it, and an ordinary world is offered exactly what it was', () => {
  for (const id of ORDINARY) assert.ok(C.PATTERNS.some((p) => p.id === id), `${id} is still a pattern`);
  for (const id of SYSTEM_IDS) assert.ok(C.PATTERNS.some((p) => p.id === id && p.name && p.mood && p.blurb && p.steps.length), `${id} is a pattern with its text`);
  for (const p of C.PATTERNS) for (const st of p.steps) assert.ok(C.SHOTS[st.shot], `${p.id}: shot ${st.shot}`);
  // an ordinary world (a terrestrial type without a giant, a gas type with no moons) is offered the eight patterns of before, in their order
  const plainTerran = C.context({ config: { ...plain(WS.gen.createSpec('terran', 1)).camera, target: [0, 0, 0] }, spec: plain(WS.gen.createSpec('terran', 1)) });
  assert.equal(plainTerran.system, null, 'no system in an ordinary world');
  assert.deepEqual(plain(C.PATTERNS.filter((p) => C.offers(p.id, plainTerran)).map((p) => p.id)), ORDINARY);
  const emptyGiant = plain(giantWorld('gas-giant', 3, { count: 0 }));
  const empty = C.context({ config: { ...emptyGiant.camera, target: [0, 0, 0] }, spec: emptyGiant });
  assert.deepEqual(plain(C.PATTERNS.filter((p) => C.offers(p.id, empty)).map((p) => p.id)), ORDINARY, 'a giant with no moons has no system patterns');
  // a giant with moons: the giant-view patterns (the ones that need an event only if it has one); a moon view: its own
  const giant = worldOf(WORLDS[2]), moon = worldOf(WORLDS[7]);
  for (const id of ['systour', 'moonhop', 'orrery']) assert.ok(C.offers(id, giant.ctx), `a giant with six moons is offered ${id}`);
  for (const id of ['eclipse', 'giantrise']) assert.ok(!C.offers(id, giant.ctx), `${id} is for a moon view`);
  for (const id of ['systour', 'moonhop', 'orrery', 'shadowtransit']) assert.ok(!C.offers(id, moon.ctx), `${id} is for a giant view`);
  assert.ok(C.offers('giantrise', moon.ctx), 'a moon with a giant and siblings is offered the giant rise');
  const one = plain(giantWorld('hot-gas-giant', 2));
  const single = C.context({ config: { ...one.camera, target: [0, 0, 0] }, spec: one });
  assert.ok(!C.offers('moonhop', single) && !C.offers('systour', single), 'a hop needs two moons');
  // the outline (what the interface lists) is the film's own length and shot names
  for (const w of WORLDS.map(worldOf)) {
    for (const id of offered(w)) {
      const full = C.compile(id, w.ctx, { pace: 1, time: 0 }), outline = C.compile(id, w.ctx, { pace: 1, time: 0, outline: true });
      assert.equal(outline.duration, full.duration, `${w.name} ${id}: length`);
      assert.deepEqual(outline.shots.map((s) => s.name), full.shots.map((s) => s.name), `${w.name} ${id}: the shots' names`);
    }
  }
});

test('the steps name the bodies they are about', () => {
  const w = worldOf(WORLDS[2]), sys = w.ctx.system;
  const film = C.compile('systour', w.ctx, { time: 0, outline: true });
  const names = film.shots.map((s) => s.name);
  assert.ok(names.some((n) => /^Pass · /.test(n)) && names.some((n) => /^Hop · .+ to .+/.test(n)), names.join(' | '));
  for (const n of names.filter((x) => / · /.test(x))) for (const part of n.split(' · ')[1].split(' to ')) assert.ok(sys.bodies.some((b) => b.name === part), `${part} is a body of the system`);
  // the giant rise ends on the pass of the world itself (the camera leaves the surface and goes by the moon on a glancing line)
  const moon = worldOf(WORLDS[7]);
  assert.ok(C.compile('giantrise', moon.ctx, { time: 0, outline: true }).shots.some((s) => /^Pass · /.test(s.name)), 'the giant rise ends on a pass');
  for (const n of [...names, ...WORLDS.map(worldOf).flatMap((x) => offered(x).flatMap((id) => C.compile(id, x.ctx, { outline: true }).shots.map((s) => s.name)))]) assert.ok(!/earth|jupiter|saturn|mars|io\b|europa|titan|kubrick|interstellar/i.test(n), `generic names only: ${n}`);
});

// ---------------------------------------------------------------------------------------------------------------------------- the model
test('the model: bodies, their sizes and clearances, positions that are pure functions of time, and the legacy moons of the presets', () => {
  for (const w of WORLDS.map(worldOf)) {
    const sys = w.ctx.system;
    assert.ok(sys, `${w.name}: has a system`);
    assert.ok(sys.giant && sys.bodies[0], `${w.name}: a giant`);
    for (const b of sys.bodies) {
      assert.ok(b.radius > 0 && b.clear > b.radius * 0.99, `${w.name} ${b.id}: radius ${b.radius}, clearance ${b.clear}`);
      const p0 = b.pos(123.4), p1 = b.pos(123.4);
      assert.deepEqual(p0, p1, `${w.name} ${b.id}: pure in time`);
      assert.ok(p0.every(Number.isFinite), `${w.name} ${b.id}: finite`);
    }
    assert.ok(sys.moons.every((b) => b.role !== 'external'), 'no record another renderer draws is a subject');
    if (sys.view === 'giant') {
      assert.equal(sys.giant.radius, 1);
      assert.ok(sys.moons.length <= S.LIMITS.featured, `${w.name}: at most the eight drawn as spheres`);
      // the moons' places are the generator's own for v2 records: eq * orbitPosition
      for (const b of sys.moons.filter((x) => x.v2)) for (const t of [0, 77, 913]) {
        const ref = WS.core.math.m3.apply(sys.eq, S.orbitPosition(b.record, t, sys.clock)), got = b.pos(t);
        assert.ok(v3.len(v3.sub(ref, got)) < 1e-9, `${w.name} ${b.id}: its place at ${t}`);
      }
    } else {
      assert.equal(sys.focus.radius, 1);
      assert.ok(Math.abs(sys.giant.radius - sys.scale) < 1e-9 && sys.scale > 2, 'the giant is huge beside the moon');
      const t = 321, C0 = sys.giant.pos(t), P = WS.core.math.m3.apply(sys.eq, S.orbitPosition(sys.focus.record, t, sys.clock));
      assert.ok(v3.len(v3.sub(C0, v3.scale(P, -sys.scale))) < 1e-9, 'the giant is where GiantLight puts it: -P * (giant km / moon km)');
    }
  }
  // a giant whose list has a record another renderer draws: never flown to, but still kept clear of
  const spec = plain(giantWorld('gas-giant', 4, { count: 3, worlds: 1 }));
  spec.gas.moons.list[1].external = true;
  const sys = C.systemModel(spec, { sun: { az: spec.star.azimuth, el: spec.star.elevation } });
  assert.ok(sys.bodies.some((b) => b.role === 'external') && sys.moons.length === 2, 'external records are obstacles, not subjects');
});

// ---------------------------------------------------------------------------------------------------------------------------- the films
test('every system pattern on every world that is offered it: deterministic, finite, constant ts, and the world\'s clock is the film\'s', () => {
  let films = 0;
  for (const w of WORLDS.map(worldOf)) {
    for (const id of offered(w)) {
      for (const pace of [1, 0.7, 1.5]) {
        const a = C.compile(id, w.ctx, { pace, time: 0 }), b = C.compile(id, w.ctx, { pace, time: 0 });
        const tag = `${w.name} · ${id} · pace ${pace}`;
        films++;
        assert.ok(a.worldSpace && a.time0 !== null && Number.isFinite(a.time0) && a.time0 >= 0, `${tag}: it owns the clock (time0 ${a.time0})`);
        assert.ok(a.ts >= 1 - 1e-9 && a.ts <= 40 + 1e-9, `${tag}: ts ${a.ts}`);
        assert.equal(a.duration, b.duration, `${tag}: length`);
        for (const x of [0, a.duration * 0.21, a.duration * 0.5, a.duration * 0.83, a.duration]) assert.deepEqual(plain(a.at(x)), plain(b.at(x)), `${tag}: the same film at ${x.toFixed(1)} s`);
        assert.equal(a.time0, b.time0, `${tag}: the same staging`);
        const m = measure(w, a, pace === 1 ? 0.1 : 0.25);
        assert.deepEqual(plain(m.bad), [], `${tag}: finite everywhere`);
        for (const { t, p } of m.poses) {
          assert.ok(Math.abs(p.ts - a.ts) < 1e-6, `${tag} at ${t.toFixed(1)} s: ts is constant (${p.ts} against ${a.ts})`);
          assert.ok(Math.abs(p.pitch) < 87 * DEG && p.fov >= 20 && p.fov <= 60 && Math.abs(p.roll) < 200 * DEG && p.energy >= 0 && p.energy <= 1 && p.sun === null, `${tag} at ${t.toFixed(1)} s: a sane pose (pitch ${(p.pitch / DEG).toFixed(1)}, fov ${p.fov.toFixed(1)}, roll ${(p.roll / DEG).toFixed(1)}, energy ${p.energy.toFixed(2)})`);
          if (id === 'expedition') assert.ok(a.worldTime(t + 0.1) >= a.worldTime(t) - 1e-9 && a.worldTime(t + 0.1) - a.worldTime(t) <= 0.1 * a.rate * 200, `${tag} at ${t.toFixed(1)} s: the clock only goes forward, and never faster than 200 times the pace`);     // (an expedition quickens its clock between its passes)
          else assert.ok(Math.abs(a.worldTime(t) - (a.time0 + a.rate * a.ts * t)) < 1e-6);
        }
      }
    }
  }
  assert.ok(films >= 40, `${films} films were measured`);
});

test('a take that goes on from the world\'s own clock does not hunt for events, and another time asks for another staging', () => {
  const w = worldOf(WORLDS[2]);
  const resumed = C.compile('systour', w.ctx, { time: 1234.5, resume: true });
  assert.equal(resumed.time0, 1234.5, 'the clock goes on from where it is');
  const a = C.compile('systour', w.ctx, { time: 0 }), b = C.compile('systour', w.ctx, { time: 5000 });
  assert.ok(b.time0 >= 5000 && a.time0 >= 0, 'staged from the clock the viewer has');
  const frozen = C.compile('systour', w.ctx, { time: 100, rate: 0 });
  assert.equal(frozen.time0, 100, 'a world at rest stays where it is');
  assert.equal(frozen.worldTime(33), 100);
  const take = C.compile('systour', w.ctx, { time: 0, variation: 1 });
  assert.notDeepEqual(plain(take.at(40)), plain(a.at(40)), 'another take, another film');
});

test('nothing jumps: the eye and the look-at point are continuous across every join and every cross-fade, and speeds carry over', () => {
  const worst = { pan: 0, rel: 0, panJump: 0, relJump: 0 };
  for (const w of WORLDS.map(worldOf)) {
    for (const id of offered(w)) {
      const film = C.compile(id, w.ctx, { time: 0 }), tag = `${w.name} · ${id}`, m = measure(w, film);
      assert.ok(m.maxPan < (EXOTIC(w) ? LIMITS.panExotic : WIDE(w) ? LIMITS.panWide : LIMITS.pan), `${tag}: the view turns at most ${m.maxPan.toFixed(1)} deg/s (at ${m.panAt.toFixed(1)} s)`);
      assert.ok(m.maxRel < LIMITS.rel, `${tag}: the eye moves at most ${m.maxRel.toFixed(2)} distances to its subject a second (at ${m.relAt.toFixed(1)} s)`);
      worst.pan = Math.max(worst.pan, m.maxPan); worst.rel = Math.max(worst.rel, m.maxRel);
      // the joins: where each shot ends, and where the cross-fade into the next one is over (at most 1.6 s later, at most 40 % of either shot)
      film.shots.slice(0, -1).forEach((s, k) => {
        const next = film.shots[k + 1], fade = Math.min(1.6, (next.t1 - next.t0) * 0.4, (s.t1 - s.t0) * 0.4);
        for (const t of [s.t1, s.t1 + fade]) {
          const a = around(film, t);
          const panJump = Math.max(...a.pan.map((x) => Math.abs(x - a.pan[1])).slice(0, 4)), relJump = Math.abs(a.rel[2] - a.rel[1]);
          worst.panJump = Math.max(worst.panJump, Math.abs(a.pan[2] - a.pan[1])); worst.relJump = Math.max(worst.relJump, relJump);
          assert.ok(Math.abs(a.pan[2] - a.pan[1]) < 8, `${tag}: the view's turning rate changes by ${Math.abs(a.pan[2] - a.pan[1]).toFixed(1)} deg/s at the join at ${t.toFixed(1)} s`);
          assert.ok(relJump < 0.35, `${tag}: the eye's speed changes by ${relJump.toFixed(2)} at the join at ${t.toFixed(1)} s`);
          void panJump;
        }
      });
    }
  }
  if (DIAG) console.log('jumps:', JSON.stringify(worst));
});

test('the camera never sways or steps back: within each shot every move goes one way (the rule of test/cinema.test.mjs, about the shot\'s own target)', () => {
  const worst = { yaw: 0, pitch: 0, height: 0, roll: 0 };
  for (const w of WORLDS.map(worldOf)) {
    for (const id of offered(w)) {
      const film = C.compile(id, w.ctx, { time: 0 }), tag = `${w.name} · ${id}`, m = measure(w, film);
      film.shots.forEach((s, k) => {
        // the part of the shot that is its own: after the cross-fade into it, and until the next one begins to fade in
        const from = s.t0 + (k ? Math.min(1.6, (s.t1 - s.t0) * 0.4) : 0), to = s.t1 - (film.shots[k + 1] ? Math.min(1.6, (film.shots[k + 1].t1 - film.shots[k + 1].t0) * 0.4, (s.t1 - s.t0) * 0.4) : 0);
        const own = m.poses.filter(({ t }) => t >= from && t <= to);
        if (own.length < 12) return;
        let last = own[0].p.yaw;
        const yaw = [], pitch = [], height = [], roll = [];
        for (const { p } of own) { last = last + ((p.yaw - last + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; yaw.push(last / DEG); pitch.push(p.pitch / DEG); height.push(Math.log(Math.max(p.dist, 1e-6)) * 100); roll.push(p.roll / DEG); }
        // pitch, distance and roll are held to the old rule. A yaw about a moon is a turn with the moon's own orbit plus the camera's: a pass comes in along
        // one line and then goes round the moon, so its yaw may turn once, by LIMITS.yawBack at most, where the globe-centred shots allow 0.4 degrees
        const back = reversals(extrema(yaw, 0.05), yaw).filter((x) => x.swing > 0.4), nods = extrema(pitch, 0.6), breaths = extrema(height, 1.5), sways = extrema(roll, 1.2);
        worst.yaw = Math.max(worst.yaw, ...back.map((x) => x.swing)); worst.pitch = Math.max(worst.pitch, nods.length); worst.height = Math.max(worst.height, breaths.length); worst.roll = Math.max(worst.roll, sways.length);
        assert.ok(back.length <= 1 && back.every((x) => x.swing <= LIMITS.yawBack), `${tag} · ${s.name}: turns back in yaw ${back.map((x) => x.swing.toFixed(1)).join(' and ')} deg`);
        if (!/^Pass · /.test(s.name)) assert.ok(back.every((x) => x.swing <= 6), `${tag} · ${s.name}: only a pass turns round its moon (${back.map((x) => x.swing.toFixed(1)).join(' and ')} deg)`);
        assert.ok(nods.length <= 3, `${tag} · ${s.name}: pitch reverses ${nods.length} times`);
        assert.ok(breaths.length <= 3, `${tag} · ${s.name}: the distance reverses ${breaths.length} times`);
        assert.ok(sways.length <= 2, `${tag} · ${s.name}: roll reverses ${sways.length} times`);
      });
    }
  }
  if (DIAG) console.log('sway worst:', JSON.stringify(worst));
});

test('the expedition moves smoothly: the view turns at a bounded rate that never steps, a hop starts where the pass left off and has one rise and one fall of speed, and no join brakes the camera', () => {
  const colossus = worldOf(WORLDS.find((x) => /ringed colossus/.test(x[0])));
  const film = C.compile('expedition', colossus.ctx, { time: 0 }), DEG = 180 / Math.PI, dt = 1 / 60, n = Math.floor(film.duration / dt);
  const pose = [], pan = [], speed = [];
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const q = film.at(i * dt), E = eyeOf(q), f = v3.normalize(v3.sub(q.aim, E));
    pose.push(E);
    pan.push(prev ? (Math.acos(Math.max(-1, Math.min(1, v3.dot(prev.f, f)))) * DEG) / dt : 0);
    speed.push(prev ? v3.len(v3.sub(E, prev.E)) / dt : 0);
    prev = { E, f };
  }
  const avg = (a, i, k) => { let s = 0, c = 0; for (let j = Math.max(1, i - k); j <= Math.min(a.length - 1, i + k); j++) { s += a[j]; c++; } return s / c; };
  const accel = (i) => (avg(speed, i + 3, 3) - avg(speed, i - 3, 3)) / (6 * dt);
  // the view: a bounded rate (a glancing pass sweeps its moon at about 20 degrees a second at the closest approach, and the composition adds a little), and no step in it
  assert.ok(Math.max(...pan) < 38, `the view turns at most ${Math.max(...pan).toFixed(1)} deg/s`);
  let step = 0;
  for (let i = 2; i < pan.length; i++) if (i * dt < film.duration - 2) step = Math.max(step, Math.abs(pan[i] - pan[i - 1]));
  assert.ok(step < 2.6, `the view's turning rate steps by ${step.toFixed(2)} deg/s from one frame to the next`);
  // the picture never spins: the camera's own up is the world's, so a view that comes within a few degrees of the vertical turns the horizon through half a turn in a moment
  // (the first pass used to come down over the giant's pole looking straight at it: the whole planet jumped, 120 degrees in a second)
  let nearest = 180, nearestAt = 0, spin = 0, spinAt = 0, lastHeading = null;
  for (let i = 0; i <= n; i++) {
    const q = film.at(i * dt), E = eyeOf(q), f = v3.normalize(v3.sub(q.aim, E));
    nearest = Math.min(nearest, (Math.acos(Math.min(1, Math.abs(f[1]))) * DEG)); if (nearest === Math.acos(Math.min(1, Math.abs(f[1]))) * DEG) nearestAt = i * dt;
    const r0 = v3.cross(f, [0, 1, 0]), rl = Math.max(v3.len(r0), 1e-9), heading = Math.atan2(r0[2] / rl, r0[0] / rl) * DEG;
    if (lastHeading !== null) { let d = heading - lastHeading; while (d > 180) d -= 360; while (d < -180) d += 360; if (Math.abs(d) / dt > spin) { spin = Math.abs(d) / dt; spinAt = i * dt; } }
    lastHeading = heading;
  }
  assert.ok(nearest > 15, `the view comes within ${nearest.toFixed(1)} degrees of the vertical at ${nearestAt.toFixed(1)} s`);
  assert.ok(spin < 40, `the horizon turns at ${spin.toFixed(0)} deg/s at ${spinAt.toFixed(1)} s`);
  // the camera: nothing kicks it (the film's own first moments, and the pull away of the departure, which is meant to gather speed, are left out)
  let kick = 0, kickAt = 0;
  for (let i = 5; i < speed.length - 5; i++) { const t = i * dt; if (t > 5 && t < film.shots.at(-1).t0 && Math.abs(accel(i)) > kick) { kick = Math.abs(accel(i)); kickAt = t; } }
  assert.ok(kick < 1.2, `the camera is kicked to ${kick.toFixed(2)} units a second a second at ${kickAt.toFixed(1)} s`);
  for (const s of film.shots) {
    const idx = []; for (let i = 5; i < speed.length - 5; i++) if (i * dt > s.t0 + 0.5 && i * dt < s.t1 - 0.5) idx.push(i);
    if (/^Hop · /.test(s.name)) {
      const a = Math.max(...idx.map((i) => Math.abs(accel(i))));
      assert.ok(a < 0.9, `${s.name}: the camera is accelerated by ${a.toFixed(2)} units a second a second (it used to be kicked to several times its speed in a moment)`);
      const v = idx.map((i) => avg(speed, i, 6)), peaks = [];
      for (let k = 2; k < v.length - 2; k++) if (v[k] > v[k - 1] && v[k] >= v[k + 1] && v[k] > 0.5) peaks.push(+(idx[k] * dt).toFixed(1));
      // (never two: a hop that leaves a fast pass may only have to slow down, with no rise at all)
      assert.ok(peaks.length <= 1, `${s.name}: the speed rises at most once and falls once (peaks at ${peaks} s)`);
      // it begins where the pass left off, at the speed the pass left at, and ends at the crawl the next pass begins at
      const i0 = Math.round(s.t0 / dt), i1 = Math.round(s.t1 / dt);
      assert.ok(Math.abs(avg(speed, i0 + 6, 2) - avg(speed, i0 - 6, 2)) < 0.1, `${s.name}: the speed steps at the join into the hop`);
      assert.ok(Math.abs(avg(speed, i1 + 6, 2) - avg(speed, i1 - 6, 2)) < 0.1, `${s.name}: the speed steps at the join into the pass`);
      assert.ok(Math.max(...[i1 + 12, i1 + 30, i1 + 60, i1 + 120].map((i) => Math.abs(accel(i)))) < 0.5, `${s.name}: the camera is braked at the start of the pass after it`);
    }
  }
});

/** the view the camera is given for a pose (Director.apply): what toCamera makes of it (the pitch and the distance clamped), as the keeper is stepped with it */
const viewOf = (ctx, q) => { const c = C.toCamera(ctx, q); return { yaw: c.yaw, pitch: c.pitch, dist: c.distance, target: c.target, aim: c.look, roll: q.roll || 0 }; };
/** a film's poses at a frame rate: [[x, pose]] (what both the plain horizon and the keeper are measured over, so that a film is built once) */
const sampleFilm = (film, fps) => { const out = []; for (let i = 0; i / fps <= film.duration; i++) out.push([i / fps, film.at(i / fps)]); return out; };
/**
 * The turn of the picture's horizon about the view axis, in degrees a second, relative to the least twist there is (a camera that pans over a level horizon turns it about as
 * it pans): the horizon alone, that is, without the roll a shot gives its own camera.  With a keeper it is the keeper's roll that is added to the level horizon; without, none.
 * Returns the fastest turn, where it was, how far the keeper's roll goes from the level horizon (`dev`), and where it ends (`end`).
 */
function horizonSpin(samples, ctx, keeper) {
  const DG = 180 / Math.PI;
  let prev = null, spin = 0, spinAt = 0, dev = 0, end = 0;
  for (const [x, q] of samples) {
    const view = viewOf(ctx, q), f = v3.normalize(v3.sub(view.aim || view.target, v3.add(view.target, v3.scale(v3.fromAzEl(view.yaw, view.pitch), view.dist))));
    const roll = keeper ? keeper.step(view, x) - view.roll : 0;
    let r = v3.cross(f, [0, 1, 0]); const rl = v3.len(r); r = rl > 1e-6 ? v3.scale(r, 1 / rl) : prev ? prev.r : [1, 0, 0];
    const u = v3.cross(r, f), c = Math.cos(roll), n = Math.sin(roll), up = v3.sub(v3.scale(u, c), v3.scale(r, n));
    if (prev) {
      const w = v3.sub(prev.up, v3.scale(f, v3.dot(prev.up, f))), a = v3.scale(w, 1 / v3.len(w)), d = Math.abs(Math.atan2(v3.dot(v3.cross(a, up), f), v3.dot(a, up))) * DG / (x - prev.x);
      if (d > spin) { spin = d; spinAt = x; }
    }
    let dv = roll * DG; dv = ((dv % 360) + 540) % 360 - 180; dev = Math.max(dev, Math.abs(dv)); end = dv;
    prev = { up, r, x };
  }
  return { spin, spinAt, dev, end };
}

test('the picture never spins: a view that goes past the vertical (straight down at a pole, in some tour of some world) rolls slowly one way, at any frame rate, and a tour that does not is left as it was', () => {
  // the keeper on its own: a camera that flies over the pole looking straight at its target, which the plain horizon turns through half a turn in a frame
  const here = { m: 0.001, M: 1e9, center: [0, 0, 0] }, over = (x) => ({ yaw: x < 5 ? 0.4 : 0.4 + Math.PI, pitch: (90 - Math.abs(x - 5) * 12) * DEG, dist: 3, aim: [0, 0, 0], roll: 0 });
  const along = (fps) => { const out = []; for (let i = 0; i / fps <= 10; i++) out.push([i / fps, over(i / fps)]); return out; };
  assert.ok(horizonSpin(along(60), here, null).spin > 1000, 'the plain horizon turns at a thousand degrees a second or more over the pole');
  // (a live frame at Ultra or Max can take a third of a second: the keeper goes on from a slow frame, it does not start again)
  for (const fps of [60, 30, 10, 3.3]) {
    const kept = horizonSpin(along(fps), here, C.rollKeeper());
    assert.ok(kept.spin < 46.5, `at ${fps} frames a second the picture turns at ${kept.spin.toFixed(1)} deg/s over the pole, at ${kept.spinAt.toFixed(1)} s`);
  }
  // the roll a shot gives its own camera is the shot's: added to the keeper's, not held to its limit
  const bank = C.rollKeeper(), level = { yaw: 0.4, pitch: 0.3, dist: 3, aim: [0, 0, 0] };
  for (let i = 0; i <= 12; i++) { const roll = Math.min(1.5, i * 0.25); assert.ok(Math.abs(bank.step({ ...level, roll }, i / 60) - roll) < 1e-6, `a roll of ${roll} rad is given as it is`); }
  // a still (no film time) has the level horizon with the pose's own roll, whatever came before
  assert.equal(bank.step({ ...level, roll: 0.2 }), 0.2);
  // the tours of the worlds that can look steeply down: nothing turns the picture faster than the keeper lets it, every film ends level, and a tour whose horizon never turns fast is left as it was
  const NAMES = ['giant, 2 moons', 'giant, 16 moons', 'huge giant with a swarm', 'ringed colossus, four living moons'];
  const worlds = [...WORLDS.filter((x) => NAMES.includes(x[0])), ['furnace pair', () => { const pr = S.preset('furnace-pair', 1); return WS.gen.createSpec(pr.type, pr.seed, pr.overrides); }]].map(worldOf);
  let steepest = 0;
  for (const w of worlds) for (const id of ['systour', 'moonhop', 'giantrise', 'shadowtransit', 'expedition'].filter((x) => C.offers(x, w.ctx))) {
    const samples = sampleFilm(C.compile(id, w.ctx, { time: 0 }), 20), plainTurn = horizonSpin(samples, w.ctx, null), kept = horizonSpin(samples, w.ctx, C.rollKeeper());
    assert.ok(kept.spin <= 46, `${w.name} / ${id}: the picture turns at ${kept.spin.toFixed(0)} deg/s at ${(kept.spinAt || 0).toFixed(1)} s (${plainTurn.spin.toFixed(0)} without the keeper)`);
    assert.ok(Math.abs(kept.end) < 1.5, `${w.name} / ${id}: the film ends ${kept.end.toFixed(1)} degrees off the level horizon`);
    if (plainTurn.spin < 40) assert.ok(kept.dev < 2.5, `${w.name} / ${id}: a tour whose horizon never turns fast is changed by ${kept.dev.toFixed(1)} degrees`);
    steepest = Math.max(steepest, plainTurn.spin);
  }
  assert.ok(steepest > 200, `some tour in these worlds goes past the vertical (${steepest.toFixed(0)} deg/s without the keeper)`);
});

test('the eye never goes into a body or closer to it than 1.05 times its radius and its air', () => {
  let lowest = Infinity;
  for (const w of WORLDS.map(worldOf)) {
    for (const id of offered(w)) {
      for (const pace of [1, 0.5]) {
        const film = C.compile(id, w.ctx, { time: 0, pace }), m = measure(w, film, pace === 1 ? 0.1 : 0.25);
        lowest = Math.min(lowest, m.minClear);
        assert.ok(m.minClear >= 1 - 1e-6, `${w.name} · ${id} · pace ${pace}: ${m.clearAt} at ${m.minClear.toFixed(3)} of its clearance`);
      }
    }
  }
  if (DIAG) console.log('lowest clearance ratio', lowest);
  // the guarantee itself: a point pushed in from anywhere comes out at the clearance, and one beyond 1.04 clearances (the band the floor is smoothed over) is not touched
  const w = worldOf(WORLDS[2]), film = C.compile('systour', w.ctx, { time: 0 });
  const ctx = Object.create(w.ctx); ctx.time0 = 0; ctx.rate = 1; ctx.ts = 1; ctx.worldTime = (x) => x;
  const keep = C.system.makeKeepClear(ctx), giant = w.ctx.system.giant;
  for (const probe of [[0.1, 0.2, 0.3], [0, giant.clear * 0.5, 0], [1.1, 0, 0.2], [giant.clear * 1.03, 0, 0]]) assert.ok(v3.len(keep(probe, 0)) >= giant.clear - 1e-9, `a point at ${v3.len(probe).toFixed(2)} is brought out to the clearance`);
  const far = [giant.clear * 1.3, 0.2, 0.1];
  assert.deepEqual(keep(far, 0).map((x) => +x.toFixed(9)), far.map((x) => +x.toFixed(9)), 'and a point beyond it is left where it is');
  assert.ok(film.duration > 0);
});

test('the subject is in the picture: a body each shot is about is always in the frame, and the camera always looks at something in front of it', () => {
  const late = [];
  for (const w of WORLDS.map(worldOf)) {
    for (const id of offered(w)) {
      const film = C.compile(id, w.ctx, { time: 0 }), m = measure(w, film);
      // (a turn from one subject to the next, which the view makes in a swing, may leave the picture for a moment: never for more than 2 s on end)
      if (!EXOTIC(w)) {
        const runs = [];
        for (const t of m.focusOut) { const last = runs[runs.length - 1]; if (last && t - last.to < 0.15) last.to = t; else runs.push({ from: t, to: t }); }
        assert.deepEqual(plain(runs.filter((r) => r.to - r.from > (WIDE(w) ? 2.6 : 2.0)).map((r) => `${r.from.toFixed(1)}-${r.to.toFixed(1)}`)), [], `${w.name} · ${id}: the subject is out of the picture for a long time`);
      }
      for (const { t, p, E, L } of m.poses) assert.ok(v3.len(v3.sub(L, E)) > 1e-3 && p.fov > 0, `${w.name} · ${id} at ${t.toFixed(1)} s: looks at a point`);
      // a moon the camera passes, or the moon it watches an eclipse from, is held near the middle of a 16:9 picture: inside the frame at least 80 % of the shot
      // (a hop crosses the system between two moons and a low flight lets the giant climb through the frame, so those are held to the overlap test above)
      for (const s of film.shots.filter((x) => /^Pass · |^Eclipse/.test(x.name))) {
        const span = m.poses.filter(({ t }) => t >= s.t0 + 2 && t <= s.t1 - 1);
        const inside = span.filter(({ t, p }) => { const ids = film.focusAt(t), q = inFrame(p, w.ctx.system.byId.get(ids[0]).pos(film.worldTime(t)), 16 / 9); return q && Math.abs(q.x) <= 1.05 && Math.abs(q.y) <= 1.05; });
        const share = inside.length / Math.max(1, span.length);
        if (share < 0.8) late.push(`${w.name} · ${s.name}: ${(share * 100).toFixed(0)} %`);
      }
    }
  }
  if (DIAG) console.log('subject framed less than 80 %:', late);
  assert.deepEqual(plain(late), [], 'the moon that a pass or an eclipse watch is about stays in the picture');
});

// ---------------------------------------------------------------------------------------------------------------------------- the giant rise
/** the giant rise in a 16:9 picture: the share of the giant's disc that is in the frame, where the moon's horizon falls (-1 the bottom edge, +1 the top; null where it is out of the picture) */
function riseFrame(w, p, world) {
  const sys = w.ctx.system, G = sys.giant, M = sys.focus.pos(world), Gc = G.pos(world), E = eyeOf(p), A = 16 / 9;
  const q = inFrame(p, Gc, A), f = v3.normalize(v3.sub(p.aim || p.target || [0, 0, 0], E));
  const a1 = v3.normalize(v3.cross(f, [0, 1, 0])), a2 = v3.cross(f, a1);
  let inside = 0, total = 0;
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
    const x = i / 5, y = j / 5;
    if (x * x + y * y > 1) continue;
    total++;
    const r = inFrame(p, v3.add(Gc, v3.add(v3.scale(a1, x * G.radius), v3.scale(a2, y * G.radius))), A);
    if (r && Math.abs(r.x) <= 1 && Math.abs(r.y) <= 1) inside++;
  }
  // the horizon: the limb of the moon in the direction the camera looks (the tangent point in the vertical plane of the view)
  const rel = v3.sub(E, M), d = v3.len(rel), up = v3.normalize(rel), rm = sys.focus.radius;
  let ahead = v3.sub(f, v3.scale(up, v3.dot(f, up)));
  ahead = v3.len(ahead) > 1e-6 ? v3.normalize(ahead) : [1, 0, 0];
  const limb = v3.add(M, v3.scale(v3.add(v3.scale(up, rm / d), v3.scale(ahead, Math.sqrt(Math.max(0, 1 - (rm / d) ** 2)))), rm));
  const h = inFrame(p, limb, A);
  return { disc: inside / total, centre: q, horizon: h && Math.abs(h.x) <= 1 ? h.y : null, f };
}
test('the giant rise: the giant climbs into the picture and stays in it, over a horizon with its air, and the climb comes to rest', () => {
  let checked = 0;
  for (const w of WORLDS.map(worldOf)) {
    if (!offered(w).includes('giantrise')) continue;
    const film = C.compile('giantrise', w.ctx, { time: 0 }), rise = film.shots.find((s) => s.name === 'Giant rise'), tag = `${w.name} · giantrise`;
    assert.ok(rise, `${tag}: has its rise`);
    const from = rise.t0 + 0.5 * (rise.t1 - rise.t0), frames = [];
    for (let t = from; t <= rise.t1 + 1e-9; t += 0.25) frames.push({ t, ...riseFrame(w, film.at(t), film.worldTime(t)) });
    // the giant's disc is whole in the picture from half way through the climb to the end (it never leaves through the top, as it did once)
    const cropped = frames.filter((x) => x.disc < 0.95);
    // the horizon, with the air glow above it, is a foreground in the lower part of the picture throughout
    const flat = frames.filter((x) => x.horizon === null || x.horizon > -0.45 || x.horizon < -0.97);
    // the climb ends: the giant rests above the horizon for the last seconds, and the view hardly moves
    const last = frames.filter((x) => x.t >= rise.t1 - 3), a = last[0], b = last[last.length - 1];
    const drift = Math.hypot(b.centre.x - a.centre.x, b.centre.y - a.centre.y), horizonDrift = Math.abs(b.horizon - a.horizon);
    if (DIAG) console.log(tag, 'cropped', cropped.length, 'of', frames.length, 'flat', flat.length, 'giant drift', drift.toFixed(3), 'horizon drift', horizonDrift.toFixed(3), 'giant y', b.centre.y.toFixed(2), 'horizon', b.horizon?.toFixed(2));
    assert.deepEqual(plain(cropped.map((x) => +x.t.toFixed(1)).slice(0, 4)), [], `${tag}: the giant's disc is cropped by the frame`);
    assert.deepEqual(plain(flat.map((x) => +x.t.toFixed(1)).slice(0, 4)), [], `${tag}: the horizon is not in the lower part of the picture`);
    assert.ok(drift < 0.12 && horizonDrift < 0.2, `${tag}: the giant drifts ${drift.toFixed(3)} and the horizon ${horizonDrift.toFixed(3)} of the frame in the last 3 seconds of the climb`);
    assert.ok(frames.every((x) => x.centre && x.centre.y > -0.95 && x.centre.y < 0.97), `${tag}: the giant's centre is in the picture`);
    checked++;
  }
  assert.ok(checked >= 5, `${checked} moon worlds were checked`);
});

// ---------------------------------------------------------------------------------------------------------------------------- the passes
// The passes follow the flybys of the asteroid scenes (tools/shoot.mjs on the asteroid field, the Flyby pattern): close, on a glancing heading, with the
// giant behind and beside the body that is passed, and a speed that builds towards the closest approach and eases after it.
/** the passes of a film (its shots named `Pass · `), each as samples of the camera against the body it goes by */
function passesOf(w, film) {
  const sys = w.ctx.system, out = [];
  for (const s of film.shots.filter((x) => /^Pass · /.test(x.name))) {
    const B = sys.byId.get(film.focusAt((s.t0 + s.t1) / 2)[0]), rows = [];
    for (let t = s.t0; t <= s.t1 + 1e-9; t += 0.1) { const p = film.at(t), world = film.worldTime(t); rows.push({ t, p, world, E: eyeOf(p), Bp: B.pos(world) }); }
    // the closest approach: the nearest the camera comes to the body after the transfer to the line
    let c = -1;
    rows.forEach((r, i) => { if (r.t >= s.t0 + 0.3 * (s.t1 - s.t0) && (c < 0 || v3.len(v3.sub(r.E, r.Bp)) < v3.len(v3.sub(rows[c].E, rows[c].Bp)))) c = i; });
    out.push({ s, B, rows, c });
  }
  return out;
}
test('a pass goes by close and on a glancing line: the body fills a good share of the frame at the closest approach, the heading is oblique to the line to the giant, and the giant stands beside the body', () => {
  let n = 0;
  for (const w of WORLDS.map(worldOf)) {
    const sys = w.ctx.system;
    for (const id of offered(w).filter((x) => ['systour', 'moonhop', 'giantrise'].includes(x))) {
      const film = C.compile(id, w.ctx, { time: 0 });
      for (const { s, B, rows, c } of passesOf(w, film)) {
        const tag = `${w.name} · ${id} · ${s.name}`, r = rows[c], d = v3.len(v3.sub(r.E, r.Bp)) / B.radius;
        // the closest approach (3.4 radii from the centre: a body that fills about half the width of a 16:9 frame)
        assert.ok(d > 3.2 && d < 3.7, `${tag}: closest approach ${d.toFixed(2)} radii from the centre`);
        const size = (2 * Math.asin(1 / d)) / (2 * Math.atan(Math.tan((r.p.fov * DEG) / 2) * (16 / 9)));
        assert.ok(size > 0.4 && size < 0.8, `${tag}: the body fills ${(size * 100).toFixed(0)} % of the width of the frame at the closest approach`);
        // the heading, in the body's own frame (u away from the giant, v along its motion): oblique to the line to the giant, 25 to 70 degrees off it
        const e = 0.2, at = (t) => { const world = film.worldTime(t); return v3.sub(eyeOf(film.at(t)), B.pos(world)); };
        const vel = v3.sub(at(r.t + e), at(r.t - e)), f = C.system.moonFrame(sys, B, r.world), beta = Math.atan2(Math.abs(v3.dot(vel, f.v)), Math.abs(v3.dot(vel, f.u))) / DEG;
        assert.ok(beta > 25 && beta < 70, `${tag}: the heading is ${beta.toFixed(0)} degrees off the line to the giant`);
        // the giant is beside the body, not behind it
        const G = sys.giant.pos(r.world), sep = angle(v3.sub(r.Bp, r.E), v3.sub(G, r.E)) / DEG;
        assert.ok(sep > 12 && sep < 75, `${tag}: the giant is ${sep.toFixed(0)} degrees from the body at the closest approach`);
        // the sweep of the body about the camera is fastest at the closest approach and slower either side of it
        const sweep = (t) => angle(at(t + 0.25), at(t - 0.25)) / DEG / 0.5, w0 = sweep(r.t), peak = Math.max(...[-1.2, -0.6, 0, 0.6, 1.2].map((x) => sweep(r.t + x)));
        const before = sweep(r.t - 4.5), after = sweep(r.t + 4.5);
        if (DIAG) console.log(tag, 'ca', d.toFixed(2), 'size', size.toFixed(2), 'beta', beta.toFixed(0), 'sep', sep.toFixed(0), 'sweep', before.toFixed(1), w0.toFixed(1), after.toFixed(1), 'at', (r.t - s.t0).toFixed(1));
        assert.ok(peak >= 0.99 * w0 && w0 > 1.8 * before && w0 > 1.8 * after, `${tag}: the sweep rate builds to the closest approach and eases after it (${before.toFixed(1)}, ${w0.toFixed(1)}, ${after.toFixed(1)} deg/s)`);
        n++;
      }
    }
  }
  assert.ok(n >= 20, `${n} passes were checked`);
});

test('a hop goes by the giant at an angle, close enough for it to fill much of the frame, fastest there, and a shadow ride comes in about a radius over the cloud tops on a grazing line', () => {
  let hops = 0, rides = 0;
  for (const w of WORLDS.map(worldOf)) {
    for (const id of offered(w).filter((x) => ['moonhop', 'shadowtransit'].includes(x))) {
      const film = C.compile(id, w.ctx, { time: 0 }), sys = w.ctx.system;
      for (const s of film.shots.filter((x) => /^(Hop|Shadow) /.test(x.name))) {
        const rows = [];
        for (let t = s.t0; t <= s.t1 + 1e-9; t += 0.1) { const p = film.at(t); rows.push({ t, E: eyeOf(p) }); }
        const speed = (i) => v3.len(v3.sub(rows[Math.min(i + 1, rows.length - 1)].E, rows[Math.max(i - 1, 0)].E)) / 0.2;
        let c = 0;
        rows.forEach((r, i) => { if (v3.len(r.E) < v3.len(rows[c].E)) c = i; });
        const rho = v3.len(rows[c].E), tag = `${w.name} · ${id} · ${s.name}`, at = (c / (rows.length - 1));
        if (/^Hop/.test(s.name)) {
          hops++;
          if (DIAG) console.log(tag, 'closest to the giant', rho.toFixed(2), 'at', at.toFixed(2), 'speed there', speed(c).toFixed(2), 'at the end', speed(rows.length - 2).toFixed(2));
          assert.ok(rho > 2.9 && rho < 5.2, `${tag}: it goes by the giant at ${rho.toFixed(2)} radii`);
        } else {
          rides++;
          // over the cloud tops (a giant has no ground, so about a radius up, 1.1 at most), on a grazing line (the velocity nearly along the surface), come in from far above
          const v = v3.sub(rows[Math.min(c + 3, rows.length - 1)].E, rows[Math.max(c - 3, 0)].E), cosv = Math.abs(v3.dot(v3.normalize(v), v3.normalize(rows[c].E)));
          const first = v3.len(rows[0].E) - 1;
          if (DIAG) console.log(tag, 'altitude', (rho - 1).toFixed(2), 'grazing cos', cosv.toFixed(2), 'came from', first.toFixed(2));
          assert.ok(rho - 1 < 1.1 && rho - 1 > 0.7, `${tag}: ${(rho - 1).toFixed(2)} of a radius over the clouds`);
          assert.ok(cosv < 0.25, `${tag}: it passes at ${(Math.asin(cosv) / DEG).toFixed(0)} degrees to the horizontal`);
          assert.ok(first > 3 * (rho - 1), `${tag}: it comes in from ${first.toFixed(2)} radii up`);
        }
      }
    }
  }
  assert.ok(hops >= 4 && rides >= 2, `${hops} hops and ${rides} rides were checked`);
});

test('a gas giant is filmed from well off its cloud tops: no pattern, ordinary or of a system, goes lower than 0.6 of a radius over them (0.45 while it goes by a moon that orbits close in): the moons are what the films go close to', () => {
  let n = 0, lowest = Infinity;
  for (const w of WORLDS.slice(0, 7).map(worldOf)) {
    for (const id of [...ORDINARY, ...offered(w)]) {
      let film;
      try { film = C.compile(id, w.ctx, { time: 0 }); } catch (e) { continue; }
      const passes = film.shots.filter((x) => /^Pass/.test(x.name));
      for (let t = 0; t <= film.duration; t += 0.25) {
        // (a pass of a moon goes close to that moon, wherever it orbits: a moon that stands near the cloud tops is gone by from a little further out)
        const floor = passes.some((x) => t >= x.t0 - 0.5 && t <= x.t1 + 2.5) ? 0.45 : 0.6;
        const p = film.at(t), E = eyeOf(p);
        lowest = Math.min(lowest, v3.len(E) - 1); n++;
        assert.ok(v3.len(E) - 1 > floor, `${w.name} · ${id} at ${t.toFixed(1)} s: ${(v3.len(E) - 1).toFixed(2)} of a radius over the clouds (at least ${floor})`);
      }
    }
  }
  if (DIAG) console.log('lowest over the clouds', lowest.toFixed(2));
  assert.ok(n > 500, `${n} poses were checked`);
});

test('the Flyby of a giant that has moons goes by a moon (arrival, a glancing pass, departure); the Flyby of a moon, and of a world without moons, is the plain one', () => {
  let moons = 0, plain1 = 0;
  for (const w of WORLDS.map(worldOf)) {
    const film = C.compile('flyby', w.ctx, { time: 0 }), names = film.shots.map((x) => x.name);
    if (w.ctx.system && w.ctx.system.view === 'giant' && w.ctx.system.moons.some((b) => b.role === 'moon')) {
      moons++;
      assert.deepEqual([names[0], names[2]], ['Arrival', 'Departure'], `${w.name}: ${names}`);
      assert.match(names[1], /^Pass · /, `${w.name}: the middle shot is a pass of a moon (${names[1]})`);
    } else { plain1++; assert.ok(names.some((n) => /flyby/i.test(n)), `${w.name}: the plain flyby (${names})`); }
  }
  assert.ok(moons >= 5 && plain1 >= 4, `${moons} giants and ${plain1} other worlds were checked`);
});

// ---------------------------------------------------------------------------------------------------------------------------- the HUD goes with the camera
test('the HUD moves to a moon while the camera goes by it, and is the world\'s own the rest of the time', () => {
  let passes = 0;
  for (const w of WORLDS.map(worldOf)) {
    if (w.ctx.system.view !== 'giant') {
      const film = C.compile('eclipse', w.ctx, { time: 0 });
      for (let x = 0; x < film.duration; x += 1) assert.equal(film.subjectAt(x), null, `${w.name}: a moon's own HUD never moves`);
      continue;
    }
    for (const id of offered(w).filter((x) => ['systour', 'moonhop'].includes(x))) {
      const film = C.compile(id, w.ctx, { time: 0 }), sys = w.ctx.system;
      assert.equal(film.subjectAt(0), null, `${w.name} · ${id}: the arrival is about the giant`);
      const runs0 = C.hudRuns(w.ctx, film), last = runs0[runs0.length - 1];
      if (last) {
        const after = film.subjectAt(Math.min(film.duration, last.t1 + 0.3));
        assert.ok(film.duration < last.t1 + 0.3 || (after && after.id === null && Math.abs(after.t0 - last.t1) < 1e-9), `${w.name} · ${id}: after the last visit the HUD is the world's again, since it was left`);
      }
      const runs = C.hudRuns(w.ctx, film);
      for (const r of runs) assert.ok(r.t1 - r.t0 >= 1.2 - 1e-9 && sys.byId.get(r.id).role === 'moon', `${w.name} · ${id}: a visit of ${(r.t1 - r.t0).toFixed(1)} s to ${r.id}`);
      for (const s of film.shots.filter((x) => /^Pass /.test(x.name))) {
        const B = sys.byId.get(film.cast[/Moon I\b/.test(s.name) ? 'B' : 'A']) || null;
        // the closest approach of the pass to the moon it passes: the HUD is about that moon there
        let best = null;
        for (let x = s.t0; x <= s.t1; x += 0.1) for (const b of sys.moons.filter((m) => m.role === 'moon')) {
          const d = v3.len(v3.sub(eyeOf(film.at(x)), b.pos(film.worldTime(x)))) / b.radius;
          if (!best || d < best.d) best = { d, x, id: b.id };
        }
        const sub = film.subjectAt(best.x);
        assert.ok(sub && sub.id === best.id, `${w.name} · ${id} · ${s.name}: at its closest (${best.d.toFixed(1)} radii from ${best.id}) the HUD is about ${sub && sub.id}`);
        assert.ok(sub.t0 <= best.x && best.x - sub.t0 < 40, 'and has been since a moment before');
        passes++;
      }
    }
  }
  assert.ok(passes >= 6, `${passes} passes were checked`);
});

test('a body has its readout once: a moon the film has been at, and the world after a visit, are not introduced again', () => {
  // the rule, on a film made by hand: it begins at a moon (the world has not been shown), goes to another, comes back to the first one
  const hand = (runs, duration = 100) => ({ duration, worldSpace: true, _hudRuns: runs });
  const ctx = { system: { view: 'giant' } };
  const at = (film, x) => C.hudSubjectAt(ctx, film, x);
  const begun = hand([{ id: 'a', t0: 0, t1: 10 }, { id: 'b', t0: 20, t1: 30 }, { id: 'a', t0: 40, t1: 50 }]);
  assert.deepEqual(plain(at(begun, 5)), { id: 'a', t0: 0, again: false }, 'the first visit of a moon');
  assert.deepEqual(plain(at(begun, 15)), { id: null, t0: 10, again: false }, 'the film began at a moon: this is the first time the world is shown, and it gets its readout');
  assert.deepEqual(plain(at(begun, 25)), { id: 'b', t0: 20, again: false });
  assert.deepEqual(plain(at(begun, 35)), { id: null, t0: 30, again: true }, 'it was shown for ten seconds before: it has had its readout');
  assert.deepEqual(plain(at(begun, 45)), { id: 'a', t0: 40, again: true }, 'a moon the film has been at is not introduced again');
  assert.deepEqual(plain(at(begun, 60)), { id: null, t0: 50, again: true });
  // a film that spends time on the world first: the world is "again" after the first visit; a gap that is too short to have shown it does not count
  const world = hand([{ id: 'a', t0: 12, t1: 20 }, { id: 'b', t0: 30, t1: 40 }]);
  assert.equal(at(world, 5), null, 'before any visit: the world\'s own readout, as it plays');
  assert.equal(at(world, 25).again, true);
  const brief = hand([{ id: 'a', t0: 2, t1: 10 }, { id: 'b', t0: 12, t1: 20 }]);
  assert.equal(at(brief, 11).again, false, 'two seconds of the world, then a moon: the world has not had its readout yet');
  assert.equal(at(brief, 25).again, false, 'and it did not on the way back either: it is shown (for the first time) now');
  assert.ok(at(hand([{ id: 'a', t0: 2, t1: 10 }, { id: 'b', t0: 16, t1: 20 }]), 25).again, 'six seconds of the world between the visits is enough');
  // real films: every moon is first met without `again`, and again with it; the world is `again` after every visit of a film that opens on it
  let firsts = 0, returns = 0, worlds = 0;
  for (const w of WORLDS.map(worldOf)) {
    if (w.ctx.system.view !== 'giant') continue;
    for (const id of offered(w)) {
      const film = C.compile(id, w.ctx, { time: 0 }), runs = C.hudRuns(w.ctx, film), met = new Set();
      runs.forEach((r, i) => {
        const sub = film.subjectAt((r.t0 + r.t1) / 2);
        assert.equal(sub.id, r.id);
        assert.equal(sub.again, met.has(r.id), `${w.name} · ${id}: ${r.id} at ${r.t0.toFixed(1)} s`);
        met.has(r.id) ? returns++ : firsts++;
        met.add(r.id);
        const gap = film.subjectAt(Math.min(film.duration - 1e-3, r.t1 + 0.05));
        if (gap && gap.id === null) {
          worlds++;
          if (runs[0].t0 >= 4.5) assert.equal(gap.again, true, `${w.name} · ${id}: the film opens on the world, so after a visit it has had its readout`);
        }
      });
    }
  }
  assert.ok(firsts >= 10 && worlds >= 6, `${firsts} first visits, ${returns} returns, ${worlds} returns to the world were checked`);
});

test('the HUD of a moon: its own data, and a telemetry that is the camera\'s from the moon in the film\'s units', () => {
  const Hud = WS.render.Hud;
  let n = 0;
  for (const w of WORLDS.slice(0, 7).map(worldOf)) {
    const sys = w.ctx.system;
    for (const b of sys.moons.filter((m) => m.role === 'moon')) {
      const sub = C.hudSubject(w.ctx, b.id, 12.5);
      assert.ok(sub, `${w.name}: ${b.id} has a HUD`);
      assert.equal(sub.since, 12.5);
      const c = sub.content, tag = `${w.name} · ${b.id}`;
      const words = []; JSON.stringify(c, (k, v) => { if (typeof v === 'string') words.push(v); return v; });
      assert.ok(c.name && !words.some((x) => /undefined|NaN|\bnull\b|\[object/.test(x)), `${tag}: a name and clean text`);
      assert.match(c.overline, /^MOON OF /, `${tag}: ${c.overline}`);
      for (const k of ['radius', 'orbit', 'period', 'day']) assert.ok(c.rows.some((r) => r.key === k), `${tag}: a ${k} row`);
      assert.ok(!c.rows.some((r) => ['year', 'star'].includes(r.key)), `${tag}: no year or host star of its own`);
      near2(c.radiusKm, b.sizeKm, 1e-6, `${tag}: its radius in km`);
      near2(c.surfaceRadius, b.radius, 1e-12, `${tag}: its radius in the film's units`);
      near2(c.kmPerUnit, sys.giantKm, 1e-9, `${tag}: a unit is the giant's radius`);
      // a camera 5 radii of the moon from its centre, on the side away from the giant
      const t = 321, P = b.pos(t), away = v3.normalize(P), E = v3.add(P, v3.scale(away, 5 * b.radius));
      const frame = { time: t, sunDir: v3.normalize([0.4, 0.5, 0.6]), camera: { pos: E } };
      const tel = Hud.telemetry(c, Hud.subjectFrame(frame, sub));
      near2(tel.altitude, 4 * b.sizeKm, 1e-6, `${tag}: the altitude is 4 moon radii above the surface`);
      assert.ok(Number.isFinite(tel.lat) && Number.isFinite(tel.lon) && Number.isFinite(tel.sun) && tel.velocity > 0, `${tag}: the point below, the sun and the speed: ${JSON.stringify(tel)}`);
      // a locked moon shows the giant the same face: the point below a camera straight out from the giant is the same longitude at any time
      if (b.locked) {
        const lon = (tt) => { const Pt = b.pos(tt), Et = v3.add(Pt, v3.scale(v3.normalize(Pt), 5 * b.radius)); return Hud.telemetry(c, Hud.subjectFrame({ time: tt, sunDir: [0, 0, 1], camera: { pos: Et } }, sub)).lon; };
        assert.ok(Math.abs((((lon(10) - lon(777) + 540) % 360) + 360) % 360 - 180) < 1e-6, `${tag}: a locked moon turns the same face to the giant`);
      }
      n++;
    }
  }
  assert.ok(n >= 12, `${n} moons were checked`);
});

// ---------------------------------------------------------------------------------------------------------------------------- the expedition
test('the expedition: an overview, then every living moon on a line chosen for its picture, with a hop across the giant between them, the suns in the pictures made for them', () => {
  const colossus = worldOf(WORLDS.find((x) => /ringed colossus/.test(x[0])));
  const sys = colossus.ctx.system, film = C.compile('expedition', colossus.ctx, { time: 0 });
  assert.ok(C.offers('expedition', colossus.ctx));
  // any giant with two moons or more is offered it: by default it shows the living worlds, made up to three with the largest bodies
  for (const w of WORLDS.map(worldOf)) {
    const moons = w.ctx.system && w.ctx.system.view === 'giant' ? w.ctx.system.moons.filter((b) => b.role === 'moon').length : 0;
    assert.equal(C.offers('expedition', w.ctx), moons >= 2, `${w.name}: ${moons} moons`);
  }
  const names = film.shots.map((x) => x.name);
  assert.deepEqual([names[0], names[1], names.at(-1)], ['Arrival', 'Orrery', 'Departure']);
  assert.equal(names.filter((n) => /^Pass · /.test(n)).length, 4);
  assert.equal(names.filter((n) => /^Hop · /.test(n)).length, 3);
  const cast = [0, 1, 2, 3].map((k) => film.cast[`M${k}`]);
  assert.deepEqual(plain(cast), ['moon0', 'moon1', 'moon2', 'moon3']);
  const orbits = cast.map((id) => sys.byId.get(id).orbit);
  assert.ok(orbits.every((o, i) => i === 0 || o > orbits[i - 1]), 'innermost first');
  assert.deepEqual(plain(C.hudRuns(colossus.ctx, film).map((r) => r.id)), cast, 'the camera is at each of them in turn (and the HUD with it)');
  // the world's clock only goes forward
  let last = -Infinity;
  for (let x = 0; x <= film.duration; x += 0.5) { const t = film.worldTime(x); assert.ok(t >= last - 1e-9); last = t; }
  // the pictures: the lit passes show the moon lit; the others have a sun in the frame at their closest approach
  const frameOf = (p, dir) => {
    const E = eyeOf(p), f = v3.normalize(v3.sub(p.aim, E)), right = v3.normalize(v3.cross(f, [0, 1, 0])), up = v3.cross(right, f), depth = v3.dot(dir, f), t = Math.tan((p.fov * DEG) / 2);
    return depth > 0 && Math.abs(v3.dot(dir, right) / (depth * t * (16 / 9))) <= 1 && Math.abs(v3.dot(dir, up) / (depth * t)) <= 1;
  };
  const passes = film.shots.filter((x) => /^Pass /.test(x.name));
  passes.forEach((shot, k) => {
    const B = sys.byId.get(cast[k]);
    let best = { lit: 0, suns: 0 };
    for (let x = shot.t0 + 0.35 * (shot.t1 - shot.t0); x <= shot.t0 + 0.8 * (shot.t1 - shot.t0); x += 0.25) {
      const p = film.at(x), t = film.worldTime(x), lit = 0.5 * (1 + v3.dot(v3.normalize(v3.sub(eyeOf(p), B.pos(t))), sys.sunDir));
      const suns = [sys.sunDir, sys.sun2Dir].filter((d) => d && frameOf(p, d)).length;
      if (k % 2 === 0 ? lit > best.lit : suns > best.suns) best = { lit, suns };
    }
    if (k % 2 === 0) assert.ok(best.lit >= 0.5, `${shot.name}: lit at ${best.lit.toFixed(2)}`);
    else assert.ok(best.suns >= 1, `${shot.name}: ${best.suns} suns in the frame`);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------- the orrery
test('the orrery backs away only as far as the worlds still read as discs: never past 16 radii, and the second largest moon stays about 4 pixels or more in a 640 pixel picture', () => {
  let checked = 0, farthest = 0;
  for (const w of WORLDS.map(worldOf)) {
    if (!offered(w).includes('orrery')) continue;
    const film = C.compile('orrery', w.ctx, { time: 0 }), sys = w.ctx.system, shot = film.shots.find((s) => s.name === 'Orrery');
    assert.ok(shot, `${w.name}: has the orrery shot`);
    const sizes = sys.moons.map((b) => b.radius).sort((a, b) => b - a), ref = sizes[Math.min(1, sizes.length - 1)];
    let seen = 0;
    for (let t = shot.t0; t <= film.duration + 1e-9; t += 0.5) {
      const p = film.at(t), d = v3.len(v3.sub(eyeOf(p), sys.giant.pos(film.worldTime(t)))), px = ((2 * ref) / d) * (180 / Math.tan((p.fov * DEG) / 2));
      farthest = Math.max(farthest, d);
      assert.ok(d <= 16.01, `${w.name}: ${d.toFixed(1)} radii from the giant at ${t.toFixed(1)} s`);
      // (a world of tiny moons is held at the nearest the orrery goes, 9 radii, and cannot do better)
      if (t >= shot.t0 + 0.6 * (shot.t1 - shot.t0)) assert.ok(px >= 3.5 || d <= 9.2, `${w.name}: its second largest moon is ${px.toFixed(1)} px at ${t.toFixed(1)} s, ${d.toFixed(1)} radii out`);
      if (t >= shot.t0 + 0.6 * (shot.t1 - shot.t0)) seen = Math.max(seen, px);
    }
    if (DIAG) console.log(w.name, 'second largest moon', ref.toFixed(3), 'at most', seen.toFixed(1), 'px');
    checked++;
  }
  assert.ok(checked >= 6, `${checked} giants were checked`);
  if (DIAG) console.log('the orrery goes out to', farthest.toFixed(1), 'radii');
});

// ---------------------------------------------------------------------------------------------------------------------------- the events
/** the geometry of an event, from the generator alone: when (world time) the moon is in the giant's shadow (an eclipse) or crosses its disc (a transit) */
function eventsIn(sys, id, kind, from, to) {
  const b = sys.byId.get(id), out = [];
  let inside = false, t0 = 0;
  for (let t = from; t <= to; t += 0.25) {
    const g = S.geometry(b.gpos(t), sys.sunDir), on = kind === 'eclipse' ? g.inShadow : g.transiting;
    if (on && !inside) { inside = true; t0 = t; }
    if (!on && inside) { inside = false; out.push([t0, t]); }
  }
  if (inside) out.push([t0, to]);
  return out;
}
test('an eclipse or a transit really happens inside the film, while the camera is on it, and the generator\'s own nextEvent agrees', () => {
  let checked = 0;
  for (const w of WORLDS.map(worldOf)) {
    const sys = w.ctx.system;
    for (const [id, kind, shot] of [['shadowtransit', 'transit', 'Shadow'], ['eclipse', 'eclipse', 'Eclipse']]) {
      if (!offered(w).includes(id)) continue;
      const film = C.compile(id, w.ctx, { time: 0 }), tag = `${w.name} · ${id}`;
      const moonId = kind === 'eclipse' ? 'focus' : film.cast.T;
      const t0 = film.worldTime(0), t1 = film.worldTime(film.duration);
      const events = eventsIn(sys, moonId, kind, t0 - 5, t1 + 5);
      assert.ok(events.length >= 1, `${tag}: the world has an event in the film's span (${t0.toFixed(0)}..${t1.toFixed(0)} s of the world's time)`);
      // inside the shot the film built around it: the event overlaps the film's own shot by at least half of its length, in film seconds
      const own = film.shots.find((s) => s.name.startsWith(shot));
      assert.ok(own, `${tag}: has its shot`);
      const toFilm = (t) => (t - film.time0) / (film.rate * film.ts);
      const [a, b] = events.map(([x, y]) => [toFilm(x), toFilm(y)]).reduce((best, e) => (Math.min(e[1], film.duration) - Math.max(e[0], own.t0) > Math.min(best[1], film.duration) - Math.max(best[0], own.t0) ? e : best));
      const overlap = Math.min(b, own.t1 + 12) - Math.max(a, own.t0);
      assert.ok(overlap >= 6, `${tag}: the event (${a.toFixed(1)}..${b.toFixed(1)} s of the film) lies in its shot (${own.t0.toFixed(1)}..${own.t1.toFixed(1)}): ${overlap.toFixed(1)} s of overlap`);
      assert.ok(b - a >= 8 && b - a <= 40, `${tag}: it lasts ${(b - a).toFixed(1)} s of the film`);
      // the generator's own search finds the same event: from just before the film's start of it, nextEvent gives an entry at the same moment (v2 records; the presets' legacy moons have their own placement)
      const body = sys.byId.get(moonId);
      if (body.v2) {
        const ev = S.nextEvent(body.record, sys.eq, sys.sunDir, film.worldTime(a) - 30, kind, sys.clock);
        assert.ok(ev && Math.abs(ev.t - film.worldTime(a)) < 1, `${tag}: nextEvent says ${ev && ev.t.toFixed(1)} s, the film has it at ${film.worldTime(a).toFixed(1)} s`);
      }
      checked++;
    }
  }
  assert.ok(checked >= 3, `${checked} events were checked`);
  // the shadow ride follows the shadow: the point it looks at is where the moon's shadow falls on the cloud tops
  const w = worldOf(WORLDS[0]), film = C.compile('shadowtransit', w.ctx, { time: 0 }), sys = w.ctx.system, B = sys.byId.get(film.cast.T), ride = film.shots.find((s) => /^Shadow/.test(s.name));
  // (at the closest approach: the nearest the camera comes to the giant's centre in the ride)
  let xc = ride.t0;
  for (let x = ride.t0; x <= ride.t1; x += 0.1) if (v3.len(eyeOf(film.at(x))) < v3.len(eyeOf(film.at(xc)))) xc = x;
  for (const x of [xc]) {
    const t = film.worldTime(x), P = B.pos(t), S0 = sys.sunDir, along = v3.dot(P, S0), pp = v3.sub(P, v3.scale(S0, along)), perp = v3.len(pp);
    if (!(perp < 0.98 && along > 0)) continue;
    const q = v3.normalize(v3.add(pp, v3.scale(S0, Math.sqrt(1 - perp * perp)))), p = film.at(x), E = eyeOf(p);
    const f = v3.normalize(v3.sub(p.aim, E)), toQ = v3.normalize(v3.sub(q, E));
    assert.ok(angle(f, toQ) < 14 * DEG, `at ${x.toFixed(1)} s the camera looks within ${(angle(f, toQ) / DEG).toFixed(1)} deg of the shadow`);
    assert.ok(v3.len(E) < 2.2 && v3.len(E) > 1.7, 'about a radius over the cloud tops, not skimming them');
  }
});

// ---------------------------------------------------------------------------------------------------------------------------- the legacy moons
test('the legacy moons of the presets are placed exactly as the gas renderer places them (its start search and the showpiece moon)', () => {
  // WS.cinema.system.legacyStart repeats the renderer's setupMoons; test/browser/cinema-system-check.mjs compares it with the live renderer (inst.moons).
  // Here: its invariants, and that it is a pure function of the spec.
  for (const [type, seed] of [['gas-giant', 3], ['hot-gas-giant', 2], ['ice-giant', 5], ['cold-gas-giant', 1], ['gas-hydrogen', 4], ['verdant-giant', 2]]) {
    const spec = plain(WS.gen.createSpec(type, seed)), sun = { az: spec.star.azimuth, el: spec.star.elevation };
    const a = C.systemModel(spec, { sun }), b = C.systemModel(spec, { sun });
    assert.equal(a.moons.length, spec.gas.moons.list.length, `${type}: every record is a body`);
    a.moons.forEach((m, i) => {
      assert.ok(!m.v2 && m.legacy, `${type}: legacy`);
      const rec = spec.gas.moons.list[i];
      assert.ok(Math.abs(m.legacy.rate - 0.011 * Math.pow(2.6 / m.legacy.orbit, 1.5)) < 1e-12, 'the renderer\'s pace');
      assert.ok(Math.abs(v3.len(m.legacy.p) - m.legacy.orbit) < 1e-6 || rec.transit, 'a circle of its orbit');
      assert.ok(Math.abs(v3.len(m.legacy.n) - 1) < 1e-9 && Math.abs(v3.dot(m.legacy.n, m.legacy.p)) < 1e-9, 'its plane contains the start');
      assert.deepEqual(m.pos(500), b.moons[i].pos(500), 'pure');
      // one orbit later it is where it was
      const T = (2 * Math.PI) / m.legacy.rate;
      assert.ok(v3.len(v3.sub(m.pos(0), m.pos(T))) < 1e-9, 'it closes after its period');
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------------------- the director's side
test('seen from the director: describe and patterns list only what a world is offered, and a pattern that is not offered still compiles safely', () => {
  // the director is browser code, but what it asks of the cinema is checked here: describe -> outline, patterns -> offers
  const giant = worldOf(WORLDS[2]), plain1 = C.context({ config: { distance: 3.4, minDistance: 1.08, maxDistance: 40, surfaceRadius: 1 }, spec: plain(WS.gen.createSpec('terran', 2)) });
  for (const id of SYSTEM_IDS) {
    const film = C.compile(id, plain1, { time: 0 });                      // an ordinary world asked for a system pattern: it falls back to plain orbits
    assert.ok(!film.worldSpace && film.time0 === null && film.duration > 10, `${id} on an ordinary world is a plain film`);
    assert.ok(Number.isFinite(film.at(film.duration / 2).yaw));
  }
  assert.ok(C.offers('grand', giant.ctx) && C.offers('systour', giant.ctx));
  // the clock of an ordinary pattern is not touched: no time0, so the director leaves the engine's time alone
  assert.equal(C.compile('grand', giant.ctx, { time: 50 }).time0, null);
  assert.equal(C.compile('timelapse', giant.ctx, { time: 50 }).worldSpace, false);
});
