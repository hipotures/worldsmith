// Tests for picking the bodies of the world on screen (src/ui/pick.js): no npm dependencies, no Chrome.
//   node --test test/pick.test.mjs
// The maths is pure: a camera, the bodies of the world at a time, a pixel.  What listens to the page and draws (src/ui/selection.js) is
// looked at in headless Chrome with real mouse events (node test/browser/pick-check.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// the generator, the system model of the cinema (which gives the bodies of a system) and the picking maths in one context
const WS = loadGenerator(root, /^src\/(core\/camera|cinema\/(shots|system-shots)|ui\/pick)\.js$/);
const P = WS.ui.pick, S = WS.gen.system, L = WS.controls.moonLogic;
const { v3, m3, DEG } = WS.core.math;
const plain = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const same = (a, b, msg) => assert.deepEqual(plain(a), plain(b), msg);
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} vs ${b}`);
const W = 1280, H = 800;

/** a camera at `eye` looking at `target`, as the orbit camera describes itself */
function lookAt(eye, target = [0, 0, 0], fov = 40, w = W, h = H) {
  const forward = v3.normalize(v3.sub(target, eye)), right = v3.normalize(v3.cross(forward, [0, 1, 0])), up = v3.cross(right, forward);
  return P.cameraOf({ fov, basis: () => ({ position: eye, forward, right, up }) }, w, h);
}
/** the camera a spec opens with */
const openingCamera = (spec, k = 1) => lookAt(v3.scale(v3.fromAzEl(spec.camera.yaw, spec.camera.pitch), spec.camera.distance * k), [0, 0, 0], spec.camera.fov);
const ball = (key, pos, radius, extra = {}) => ({ key, sel: extra.sel === undefined ? { kind: 'moon', index: 0 } : extra.sel, role: 'moon', kind: 'body', pos, radius, ...extra });
const build = (id, seed = 1) => { const p = S.preset(id, seed); return WS.gen.createSpec(p.type, p.seed, p.overrides); };

test('the numbers that define a click: under 5 px and 400 ms, a body is at least 10 px (a point of light 8 px), hover waits 120 ms', () => {
  assert.equal(P.CLICK_PX, 5);
  assert.equal(P.CLICK_MS, 400);
  assert.equal(P.MIN_PX, 10);
  assert.equal(P.POINT_PX, 8);
  assert.equal(P.HOVER_MS, 120);
  assert.ok(P.POINT_PX < P.MIN_PX);
});

test('the camera: the middle of the view is straight ahead, a pixel is a ray, and projecting a point and casting its ray agree', () => {
  const cam = lookAt([0, 0, 10]);
  const c = P.project(cam, [0, 0, 0]);
  near(c.x, W / 2, 1e-9); near(c.y, H / 2, 1e-9); near(c.depth, 10, 1e-9); near(c.dist, 10, 1e-9);
  near(P.project(cam, [0, 1, 0]).y, H / 2 - cam.focal / 10, 1e-6, 'up is up the screen');
  assert.ok(P.project(cam, [1, 0, 0]).x > W / 2 || P.project(cam, [1, 0, 0]).x < W / 2, 'to one side');
  assert.equal(P.project(cam, [0, 0, 20]), null, 'behind the eye');
  // the edge of the picture is half the field of view away
  const edge = v3.add([0, 0, 0], v3.scale(cam.u, 10 * cam.tan));
  near(P.project(cam, edge).y, 0, 1e-6, 'the top edge');
  const side = v3.scale(cam.r, 10 * cam.tan * cam.aspect);
  near(P.project(cam, side).x, W, 1e-6, 'the right edge');
  // project then cast: the ray goes through the point
  for (const p of [[0.4, -0.7, 1], [-3, 2, -4], [1.1, 0.1, 6]]) {
    const s = P.project(cam, p), ray = P.rayAt(cam, s.x, s.y), to = v3.normalize(v3.sub(p, cam.eye));
    near(v3.dot(ray, to), 1, 1e-12, `ray through ${p}`);
  }
  near(v3.len(P.rayAt(cam, 100, 200)), 1, 1e-12);
  // a camera with other field of view and a narrow window
  const tall = lookAt([3, 2, 8], [0, 0, 0], 60, 400, 900);
  near(P.project(tall, [0, 0, 0]).x, 200, 1e-6); near(P.project(tall, [0, 0, 0]).y, 450, 1e-6);
  // how large a ball looks: its angular radius times the focal length (a ball of radius 1 at 10: asin(0.1))
  near(P.radiusPx(cam, 10, 1), cam.focal * Math.tan(Math.asin(0.1)), 1e-9);
  assert.equal(P.radiusPx(cam, 10, 0), 0);
});

test('picking: the nearer body wins, whatever its size, and a pixel that is over only the far one picks the far one', () => {
  const cam = lookAt([0, 0, 12]);
  const far = ball('far', [0, 0, 0], 3, { sel: { kind: 'giant' } }), nearMoon = ball('near', [0.5, 0, 6], 0.5);
  const hit = P.pick([far, nearMoon], cam, ...Object.values(pxOf(cam, [0.5, 0, 6])));
  assert.equal(hit.target.key, 'near', 'the small body in front of the large one');
  assert.ok(hit.disc);
  const farOnly = pxOf(cam, [-2, 0, 0]);
  assert.equal(P.pick([far, nearMoon], cam, farOnly.x, farOnly.y).target.key, 'far');
  assert.equal(P.pick([nearMoon, far], cam, farOnly.x, farOnly.y).target.key, 'far', 'the order of the list does not matter');
  const a = P.pick([far, nearMoon], cam, W / 2, H / 2 + 1);
  assert.ok(a && a.t > 0 && a.t < 12);
  // from behind the small body the large one is in front
  const back = lookAt([0, 0, -12]);
  const front = pxOf(back, [0.5, 0, 6]);
  assert.equal(P.pick([far, nearMoon], back, front.x, front.y).target.key, 'far', 'seen from the other side');
});
function pxOf(cam, p) { const c = P.project(cam, p); return { x: c.x, y: c.y }; }

test('picking: a ray that misses everything returns null, and so does a body behind the eye', () => {
  const cam = lookAt([0, 0, 10]);
  const list = [ball('a', [0, 0, 0], 1, { sel: { kind: 'giant' } }), ball('b', [4, 1, 0], 0.2)];
  assert.equal(P.pick(list, cam, 40, 40), null);
  assert.equal(P.pick(list, cam, W - 5, H - 5), null);
  assert.equal(P.pick([], cam, W / 2, H / 2), null);
  assert.equal(P.pick([ball('behind', [0, 0, 30], 1)], cam, W / 2, H / 2), null, 'behind the eye');
  assert.ok(P.pick(list, cam, W / 2, H / 2), 'and the middle of the first is a hit');
  // just outside the disc of a large body is a miss, just inside a hit
  const r = P.radiusPx(cam, 10, 1);
  assert.ok(P.pick([list[0]], cam, W / 2 + r - 1, H / 2));
  assert.equal(P.pick([list[0]], cam, W / 2 + r + P.MIN_PX / 2, H / 2), null, 'a large body has no margin: the margin is for small ones');
});

test('picking: a small moon is still a target (10 px, a point of light 8 px) and a large body is not made larger', () => {
  const cam = lookAt([0, 0, 40]);
  const dot = ball('dot', [0, 0, 0], 0.001);
  assert.ok(P.radiusPx(cam, 40, 0.001) < 0.1, 'it is far smaller than a pixel');
  for (const d of [0, 3, 9.5]) assert.ok(P.pick([dot], cam, W / 2 + d, H / 2), `${d} px away`);
  assert.equal(P.pick([dot], cam, W / 2 + 10.5, H / 2), null, 'beyond ten pixels');
  assert.equal(P.pick([dot], cam, W / 2, H / 2 + 12), null);
  const hit = P.pick([dot], cam, W / 2 + 6, H / 2);
  assert.equal(hit.disc, false, 'the margin, not the disc');
  assert.ok(Math.abs(hit.t - 40) < 0.01);
  // a point of light is eight
  const pt = ball('pt', [0, 0, 0], 0, { point: true, sel: { kind: 'swarm' } });
  assert.ok(P.pick([pt], cam, W / 2 + 7.9, H / 2));
  assert.equal(P.pick([pt], cam, W / 2 + 8.5, H / 2), null);
  // the minimum can be changed
  assert.ok(P.pick([dot], cam, W / 2 + 14, H / 2, { minPx: 15 }));
  // a body whose disc is larger than the minimum gets exactly its disc
  const big = ball('big', [0, 0, 0], 3);
  const r = P.radiusPx(cam, 40, 3);
  assert.ok(r > 10);
  assert.ok(P.pick([big], cam, W / 2 + r - 0.5, H / 2));
  assert.equal(P.pick([big], cam, W / 2 + r + 1, H / 2), null);
});

test('picking: the giant\'s disc hides a moon behind it, and a moon in front of the disc is picked first', () => {
  const cam = lookAt([0, 0, 16]);
  const giant = ball('giant', [0, 0, 0], 1, { sel: { kind: 'giant' } });
  const behind = ball('behind', [0.35, 0.2, -4], 0.05), inFront = ball('front', [-0.3, -0.1, 4], 0.05);
  const list = [giant, behind, inFront];
  const b = pxOf(cam, behind.pos), f = pxOf(cam, inFront.pos);
  assert.equal(P.pick(list, cam, b.x, b.y).target.key, 'giant', 'the moon behind the planet cannot be picked through it');
  assert.equal(P.pick(list, cam, f.x, f.y).target.key, 'front', 'the moon in front is picked, not the planet behind it');
  assert.equal(P.pick(list, cam, f.x + 6, f.y).target.key, 'front', 'its margin counts too');
  // a moon behind the rim, mostly outside the disc: picked where the planet is not under the pointer
  const disc = P.radiusPx(cam, 16, 1);
  const rim = ball('rim', [(disc + 3) / cam.focal * 19, 0, -3], 0.05);            // three pixels beyond the planet's edge, three radii behind it
  const r = pxOf(cam, rim.pos);
  assert.ok(r.x - W / 2 > disc && r.x - W / 2 < disc + 6, `the moon is at the rim: ${r.x - W / 2} vs ${disc}`);
  assert.equal(P.pick([giant, rim], cam, r.x + 5, r.y).target.key, 'rim', 'outside the disc, inside its own margin');
  assert.equal(P.pick([giant, rim], cam, r.x - disc * 0.5, r.y).target.key, 'giant');
  // hidden or not on the screen, as the ring is drawn
  assert.equal(P.screenOf(list, cam, 'behind').hidden, true);
  assert.equal(P.screenOf(list, cam, 'front').hidden, false);
  assert.equal(P.screenOf(list, cam, 'giant').hidden, false);
  assert.equal(P.screenOf([giant, rim], cam, 'rim').hidden, false, 'a moon at the rim is not hidden');
  const away = ball('away', [30, 0, 0], 0.5);
  assert.equal(P.screenOf([giant, away], cam, 'away').onScreen, false);
  assert.equal(P.screenOf([giant], cam, 'nobody'), null);
  assert.equal(P.screenOf([giant, ball('behindeye', [0, 0, 40], 1)], cam, 'behindeye'), null);
});

test('picking: the points of light of the swarm, generous but never through a body, and the nearest of several', () => {
  const cam = lookAt([0, 0, 20]);
  const giant = ball('giant', [0, 0, 0], 1, { sel: { kind: 'giant' } });
  const mk = (key, pos) => ball(key, pos, 0, { point: true, sel: { kind: 'swarm' }, kind: 'swarm' });
  const out = mk('p1', [2.2, 0.4, 0]), nearer = mk('p2', [1.65, 0.3, 5]), hidden = mk('p3', [0.2, 0.1, -6]);      // p2 is on the line from the eye to p1, a quarter of the way along
  const o = pxOf(cam, out.pos);
  assert.equal(P.pick([giant, out], cam, o.x + 6, o.y + 3).target.key, 'p1');
  assert.equal(P.pick([giant, out], cam, o.x + 9, o.y + 4), null, 'beyond 8 px');
  assert.equal(P.pick([giant, out, nearer], cam, o.x, o.y).target.key, 'p2', 'two points on one line of sight: the nearer');
  const h = pxOf(cam, hidden.pos);
  assert.equal(P.pick([giant, hidden], cam, h.x, h.y).target.key, 'giant', 'a point behind the planet is not under the pointer');
  assert.equal(P.screenOf([giant, hidden], cam, 'p3').hidden, true);
});

test('the bodies of a system as the model gives them: the giant, the moons by the index of their record, the points of light', () => {
  const spec = build('frozen-trio', 1), list = spec.gas.moons.list;
  const t0 = P.targetsOf(spec, 0);
  assert.equal(t0.filter((t) => t.role === 'giant').length, 1);
  same(t0.find((t) => t.role === 'giant').sel, { kind: 'giant' });
  const moons = t0.filter((t) => t.role === 'moon');
  assert.equal(moons.length, 3);
  moons.forEach((t) => { assert.equal(t.sel.kind, 'moon'); assert.equal(t.record, list[t.sel.index]); assert.equal(t.key, `moon:${t.sel.index}`); });
  same(moons.map((t) => t.sel.index).sort(), [0, 1, 2]);
  assert.equal(t0.filter((t) => t.point).length, spec.gas.moons.swarm.count);
  assert.ok(t0.filter((t) => t.point).every((t) => t.sel.kind === 'swarm' && t.radius === 0));
  // the positions are where the generator puts the moons: the orbit, turned to the giant's equator
  const sun = v3.fromAzEl(spec.star.azimuth * DEG, spec.star.elevation * DEG);
  const eq = S.equatorOf(spec.display, spec.gas, sun);
  for (const t of [0, 31.7, 400]) {
    for (const m of P.targetsOf(spec, t).filter((x) => x.role === 'moon')) {
      const want = m3.apply(eq, S.orbitPosition(list[m.sel.index], t, spec.gas.moons.clock ?? 1));
      for (let i = 0; i < 3; i++) near(m.pos[i], want[i], 1e-9, `moon ${m.sel.index} at ${t}`);
      near(m.radius, S.radiusOf(list[m.sel.index], spec.physical.radiusKm), 1e-12);
    }
  }
  // the moons move with the clock
  const a = P.targetsOf(spec, 0).find((x) => x.key === 'moon:0').pos, b = P.targetsOf(spec, 200).find((x) => x.key === 'moon:0').pos;
  assert.ok(v3.len(v3.sub(a, b)) > 0.1);
  // a moon that is hidden, or all of them switched off, is not there
  const hid = WS.gen.createSpec(spec.typeId, spec.seed, { ...plain(S.preset('frozen-trio', 1).overrides), gas: { moons: { list: list.map((m, i) => (i === 1 ? { ...plain(m), visible: false } : m)), swarm: spec.gas.moons.swarm } } });
  same(P.targetsOf(hid, 0).filter((t) => t.role === 'moon').map((t) => t.sel.index).sort(), [0, 2], 'the index is that of the record, not of what is shown');
  const none = WS.gen.createSpec(spec.typeId, spec.seed, { ...plain(S.preset('frozen-trio', 1).overrides), gas: { moons: { visible: false, list, swarm: spec.gas.moons.swarm } } });
  same(P.targetsOf(none, 0).map((t) => t.role), ['giant']);
  // a giant with the moons its type gave it (records of today's presets) has them too
  const legacy = WS.gen.createSpec('gas-giant', 4);
  assert.ok(P.targetsOf(legacy, 0).filter((t) => t.role === 'moon').length >= 2);
  assert.ok(P.targetsOf(legacy, 5).every((t) => t.pos.every(Number.isFinite)));
  // the moons beyond the eight spheres are points that select their own cards, then the swarm
  const many = WS.gen.createSpec('gas-giant', 4, { gas: { moons: { list: Array.from({ length: 12 }, (_, i) => S.normalizeMoon({ v: 2, kind: 'body', sizeKm: 600 + i * 100, orbit: 3 + i * 1.3, phase: i, seed: 1 + i }, 64300)), swarm: { count: 5, seed: 3 } } } });
  const mt = P.targetsOf(many, 0);
  assert.equal(mt.filter((t) => t.role === 'moon').length, 8);
  const points = mt.filter((t) => t.point);
  assert.equal(points.length, 4 + 5);
  same(points.slice(0, 4).map((t) => t.sel.kind), ['moon', 'moon', 'moon', 'moon']);
  same(points.slice(4).map((t) => t.sel.kind), ['swarm', 'swarm', 'swarm', 'swarm', 'swarm']);
  assert.ok(points.slice(0, 4).every((t) => t.record === many.gas.moons.list[t.sel.index]));
});

test('a moon world: the moon you are on is the main body, the giant is in its sky, the siblings are beside it', () => {
  const spec = build('verdant-colossus', 1), sib = spec.system.siblings;
  const t = P.targetsOf(spec, 0);
  const main = t.find((x) => x.key === 'main'), giant = t.find((x) => x.role === 'giant');
  assert.equal(main.sel, null, 'the main body is no selection');
  same(main.pos, [0, 0, 0]);
  assert.equal(main.radius, 1);
  assert.ok(giant.radius > 5, `the giant is large beside the moon: ${giant.radius}`);
  near(giant.radius, S.giantInfo(spec.system.giant).km / spec.physical.radiusKm, 1e-9);
  same(giant.sel, { kind: 'giant' });
  const sibs = t.filter((x) => x.role === 'sibling');
  assert.ok(sibs.length >= 1 && sibs.length <= sib.length);
  sibs.forEach((x) => { assert.equal(x.record, sib[x.sel.index]); assert.equal(x.sel.kind, 'sibling'); });
  // the giant is where the orbit puts it: opposite the moon's place, moon radii from the moon
  const sun = v3.fromAzEl(spec.star.azimuth * DEG, spec.star.elevation * DEG), info = S.giantInfo(spec.system.giant);
  const eq = S.equatorOf(info.spec.display, info.spec.gas, sun);
  const moon = S.resolveMoon(spec.system, eq, sun);
  const p = m3.apply(eq, S.orbitPosition(moon, 77, spec.system.clock));
  const g = P.targetsOf(spec, 77).find((x) => x.role === 'giant');
  for (let i = 0; i < 3; i++) near(g.pos[i], -p[i] * giant.radius, 1e-9);
  // no siblings when the system says so
  const alone = WS.gen.createSpec(spec.typeId, spec.seed, { ...plain(S.preset('verdant-colossus', 1).overrides), system: { ...plain(S.preset('verdant-colossus', 1).overrides.system), showSiblings: false } });
  assert.equal(P.targetsOf(alone, 0).filter((x) => x.role === 'sibling').length, 0);
  // a world that is none of these has only itself
  const plainWorld = WS.gen.createSpec('barren', 3, { moons: [] });
  same(P.targetsOf(plainWorld, 0).map((x) => x.key), ['main']);
  same(P.targetsOf(null, 0), []);
});

test('the moons a rocky world has of its own are placed as the renderer places them (pinned to render/terrestrial/moons.js)', () => {
  const stub = { glu: { screen: () => ({ ready: () => true }) } };
  const worlds = [WS.gen.createSpec('desert', 1), WS.gen.createSpec('glacial', 5), WS.gen.createSpec('lava', 3, { moons: Array.from({ length: 6 }, (_, i) => ({ radius: 0.1 + i * 0.02, distance: 3 + i, azimuth: 40 * i - 100, elevation: 10 - 3 * i, speed: 0.01 * (i + 1), type: 'rocky', seed: i + 1 })) }),
    WS.gen.createSpec('terran', 3, { moons: [{ radius: 0.2, azimuth: 30, elevation: -5 }, { radius: 0.05, position: [0, 4, 3], speed: 0.02 }, { radius: 1.9, distance: 0.1 }] })];
  let checked = 0;
  for (const spec of worlds) {
    const renderer = new WS.render.terrestrial.Moons(stub, spec.moons.slice(0, 4), spec), mine = P.ownMoons(spec);
    assert.equal(mine.length, renderer.count, `${spec.typeId}: the same number (at most four)`);
    for (const t of [0, 1, 17.3, 250, 1234.5]) {
      const state = renderer.state(t);
      mine.forEach((m, i) => {
        for (let k = 0; k < 3; k++) near(m.pos(t)[k], state[i].pos[k], 1e-9, `${spec.typeId} moon ${i} at ${t}`);
        near(m.radius, state[i].radius, 1e-12);
        checked++;
      });
    }
  }
  assert.ok(checked > 30);
  // switched off, none
  assert.equal(P.ownMoons({ ...worlds[0], display: { ...worlds[0].display, moons: false } }).length, 0);
  assert.ok(P.targetsOf(worlds[2], 0).filter((x) => x.role === 'own').length === 4);
  P.targetsOf(worlds[0], 3).filter((x) => x.role === 'own').forEach((x) => { assert.equal(x.sel.kind, 'own'); assert.equal(x.record, worlds[0].moons[x.sel.index]); assert.equal(x.key, `own:${x.sel.index}`); });
  // a moon world's own moons are there as well, beside the giant and the siblings
  const view = WS.gen.createSpec('desert', 1, { system: { giant: { enabled: true } } });
  const roles = P.targetsOf(view, 0).map((x) => x.role);
  assert.ok(roles.includes('own') && roles.includes('giant') && roles.includes('main'));
});

test('every body that is in view and not hidden is picked at its own centre, in every kind of scene, at many times and from many sides', () => {
  const scenes = [['giant with three worlds and a swarm', build('frozen-trio', 1)], ['two furnace worlds', build('furnace-pair', 2)], ['a moon in a huge giant\'s sky', build('verdant-colossus', 1)],
    ['an ocean moon and a ring arc', build('ocean-ring-arc', 3)], ['eclipse season', build('eclipse-season', 3)], ['legacy moons of a preset giant', WS.gen.createSpec('gas-giant', 4)],
    ['a rocky world with moons', WS.gen.createSpec('desert', 1)], ['a rocky world with four moons', WS.gen.createSpec('lava', 3, { moons: Array.from({ length: 4 }, (_, i) => ({ radius: 0.08 + 0.02 * i, distance: 3.2 + 1.5 * i, azimuth: 140 - 80 * i, elevation: 9, speed: 0.012 })) })]];
  let picked = 0, skipped = 0;
  for (const [name, spec] of scenes) {
    for (const t of [0, 13, 220, 1500]) {
      const list = P.targetsOf(spec, t);
      for (const k of [1, 2.2]) {
        for (const yaw of [0, 1.7, -2.4]) {
          const dist = spec.camera.distance * k;
          const cam = lookAt(v3.scale(v3.fromAzEl(spec.camera.yaw + yaw, spec.camera.pitch), dist), [0, 0, 0], spec.camera.fov);
          for (const target of list) {
            if (target.point) continue;
            const s = P.screenOf(list, cam, target.key);
            if (!s || s.hidden || !s.onScreen || s.x < 0 || s.y < 0 || s.x > W || s.y > H) { skipped++; continue; }
            const hit = P.pick(list, cam, s.x, s.y);
            assert.ok(hit, `${name}: ${target.key} at t=${t} yaw=${yaw} k=${k} is under its own centre`);
            // the picked one is the body itself or one in front of it (a small body in front of a large one)
            const m = hit.target;
            if (m.key !== target.key) assert.ok(v3.len(v3.sub(m.pos, cam.eye)) < v3.len(v3.sub(target.pos, cam.eye)) + 1e-9, `${name}: ${m.key} is in front of ${target.key}`);
            else assert.equal(m.key, target.key);
            picked++;
          }
        }
      }
    }
  }
  assert.ok(picked > 300, `${picked} bodies picked, ${skipped} out of view or hidden`);
});

test('the selection: what counts as one, when two are the same, and when it no longer names anything', () => {
  same(P.normalize({ kind: 'moon', index: 2.7, junk: 1 }), { kind: 'moon', index: 2 });
  same(P.normalize({ kind: 'giant', index: 4 }), { kind: 'giant' });
  same(P.normalize({ kind: 'swarm' }), { kind: 'swarm' });
  same(P.normalize({ kind: 'own', index: -3 }), { kind: 'own', index: 0 });
  assert.equal(P.normalize({ kind: 'main' }), null, 'the main body is no selection');
  assert.equal(P.normalize({ kind: 'planet' }), null);
  assert.equal(P.normalize(null), null);
  assert.equal(P.normalize('moon'), null);
  assert.equal(P.normalize([{ kind: 'giant' }]), null);
  assert.equal(P.same(null, null), true);
  assert.equal(P.same({ kind: 'moon', index: 1 }, { kind: 'moon', index: 1 }), true);
  assert.equal(P.same({ kind: 'moon', index: 1 }, { kind: 'moon', index: 2 }), false);
  assert.equal(P.same({ kind: 'moon', index: 1 }, { kind: 'own', index: 1 }), false);
  assert.equal(P.same({ kind: 'giant' }, null), false);
  assert.equal(P.same({ kind: 'giant' }, { kind: 'giant' }), true);
  const trio = build('frozen-trio', 1), colossus = build('verdant-colossus', 1), desert = WS.gen.createSpec('desert', 1), barren = WS.gen.createSpec('barren', 3, { moons: [] });
  const ok = (sel, spec) => P.valid(sel, spec);
  assert.ok(ok({ kind: 'giant' }, trio) && ok({ kind: 'moon', index: 0 }, trio) && ok({ kind: 'moon', index: 2 }, trio) && ok({ kind: 'swarm' }, trio));
  assert.ok(!ok({ kind: 'moon', index: 3 }, trio) && !ok({ kind: 'sibling', index: 0 }, trio) && !ok({ kind: 'own', index: 0 }, trio));
  assert.ok(!ok({ kind: 'swarm' }, WS.gen.createSpec('gas-giant', 4)), 'no swarm, nothing to select');
  assert.ok(ok({ kind: 'giant' }, colossus) && ok({ kind: 'sibling', index: 0 }, colossus) && !ok({ kind: 'sibling', index: 9 }, colossus) && !ok({ kind: 'moon', index: 0 }, colossus));
  assert.ok(ok({ kind: 'own', index: 0 }, desert) && !ok({ kind: 'own', index: 7 }, desert) && !ok({ kind: 'giant' }, desert));
  assert.ok(!ok({ kind: 'own', index: 0 }, barren) && !ok({ kind: 'giant' }, barren));
  assert.ok(!ok(null, trio) && !ok({ kind: 'main' }, trio));
  // a card removed: the selection moves with the list
  const list = [0, 1, 2, 3].map((i) => ({ i }));
  const after = (sel, index) => P.afterRemove(sel, 'moon', index);
  assert.equal(after({ kind: 'moon', index: 2 }, 0).index, 1);
  assert.equal(after({ kind: 'moon', index: 2 }, 3).index, 2);
  assert.equal(after({ kind: 'moon', index: 2 }, 2), null, 'the removed moon is let go');
  same(after({ kind: 'giant' }, 1), { kind: 'giant' });
  assert.equal(after(null, 0), null);
  same(P.afterRemove({ kind: 'own', index: 1 }, 'moon', 0), { kind: 'own', index: 1 }, 'another kind of card');
  const rest = L.remove(list, 0);
  assert.equal(rest[after({ kind: 'moon', index: 2 }, 0).index], list[2], 'it still names the same moon');
});

test('[ and ] step through the bodies: the giant, the moons, the siblings, the world\'s own moons, the swarm, round and round', () => {
  const trio = build('frozen-trio', 1), t = P.targetsOf(trio, 0);
  same(P.orderOf(t), [{ kind: 'giant' }, { kind: 'moon', index: 0 }, { kind: 'moon', index: 1 }, { kind: 'moon', index: 2 }, { kind: 'swarm' }]);
  same(P.step(null, t, 1), { kind: 'giant' }, 'from nothing: the first');
  same(P.step(null, t, -1), { kind: 'swarm' }, 'or the last');
  same(P.step({ kind: 'giant' }, t, 1), { kind: 'moon', index: 0 });
  same(P.step({ kind: 'moon', index: 2 }, t, 1), { kind: 'swarm' });
  same(P.step({ kind: 'swarm' }, t, 1), { kind: 'giant' }, 'round');
  same(P.step({ kind: 'giant' }, t, -1), { kind: 'swarm' }, 'and back round');
  same(P.step({ kind: 'moon', index: 1 }, t, -1), { kind: 'moon', index: 0 });
  same(P.step({ kind: 'moon', index: 9 }, t, 1), { kind: 'giant' }, 'a selection the world does not have: start again');
  assert.equal(P.step(null, [], 1), null);
  // a moon in a giant's sky
  const view = WS.gen.createSpec('desert', 1, { system: { giant: { enabled: true } } });
  const kinds = P.orderOf(P.targetsOf(view, 0)).map((s) => s.kind);
  assert.equal(kinds[0], 'giant');
  assert.ok(kinds.indexOf('sibling') > 0 && kinds.indexOf('own') > kinds.lastIndexOf('sibling'));
  // one stepped through all of them visits each once
  const seen = new Set();
  let sel = null;
  for (let i = 0; i < P.orderOf(t).length; i++) { sel = P.step(sel, t, 1); seen.add(JSON.stringify(sel)); }
  assert.equal(seen.size, P.orderOf(t).length);
  // the main body is never in the order
  assert.ok(P.orderOf(P.targetsOf(WS.gen.createSpec('desert', 1), 0)).every((s) => s.kind === 'own'));
});

test('a click goes to a moon or to the giant in a moon\'s sky, and only selects what has nowhere to go', () => {
  const giant = build('frozen-trio'), moonView = build('verdant-colossus');
  const nMoons = giant.gas.moons.list.length, sibs = moonView.system.siblings.length;
  assert.ok(nMoons >= 3 && sibs >= 1);
  // a giant's moons, worlds and bodies alike (a body is visited as the world it would be)
  for (let i = 0; i < nMoons; i++) assert.equal(P.travels({ kind: 'moon', index: i }, giant), true, `moon ${i}`);
  assert.equal(P.travels({ kind: 'moon', index: nMoons }, giant), false, 'a moon that is not there');
  assert.equal(P.travels({ kind: 'giant' }, giant), false, 'the giant in its own view is the world on screen');
  assert.equal(P.travels({ kind: 'swarm' }, giant), false, 'a swarm has nowhere to go');
  // a moon's sky: the giant (the way back) and the other moons
  assert.equal(P.travels({ kind: 'giant' }, moonView), true);
  for (let i = 0; i < sibs; i++) assert.equal(P.travels({ kind: 'sibling', index: i }, moonView), true, `sibling ${i}`);
  assert.equal(P.travels({ kind: 'sibling', index: sibs }, moonView), false);
  assert.equal(P.travels({ kind: 'own', index: 0 }, moonView), false, 'a rocky world\'s own moons are drawn by the world, not worlds of their own');
  assert.equal(P.travels(null, giant), false);
  assert.equal(P.travels({ kind: 'moon', index: 0 }, moonView), false, 'a rocky world has no list of moons to go to');
  // every body the picture offers for a click either goes or is a swarm point or one of the world\'s own moons
  for (const spec of [giant, moonView]) {
    for (const t of P.targetsOf(spec, 0, {})) if (t.sel) assert.equal(P.travels(t.sel, spec), !['swarm', 'own'].includes(t.sel.kind) && !(t.sel.kind === 'giant' && spec.family === 'gas'), t.key);
  }
});

test('what the Tune panel shows for a selection: the group, and the card where there is one', () => {
  const trio = build('frozen-trio', 1), colossus = build('verdant-colossus', 1), desert = WS.gen.createSpec('desert', 1);
  same(P.panelTarget({ kind: 'moon', index: 2 }, trio), { group: 'gas-moons', card: 2 });
  same(P.panelTarget({ kind: 'swarm' }, trio), { group: 'gas-swarm', card: null });
  same(P.panelTarget({ kind: 'giant' }, trio), { group: 'size', card: null }, 'the giant\'s own groups, with its size at the top');
  same(P.panelTarget({ kind: 'giant' }, colossus), { group: 'system', card: null }, 'in a moon\'s sky: the group that says what it does there');
  same(P.panelTarget({ kind: 'sibling', index: 1 }, colossus), { group: 'system', card: null });
  same(P.panelTarget({ kind: 'own', index: 1 }, desert), { group: 'rings', card: 1 });
  assert.equal(P.panelTarget(null, trio), null);
  // every group it names is a group the world's panel has
  const groups = (spec) => WS.controls.build(spec, null).map((g) => g.id);
  assert.ok(groups(trio).includes('gas-moons') && groups(trio).includes('gas-swarm') && groups(trio).includes('size'));
  assert.ok(groups(colossus).includes('system') && groups(desert).includes('rings'));
});

test('a label says what the body is the way its card does, with its kind and size', () => {
  const trio = build('frozen-trio', 1), t = P.targetsOf(trio, 0);
  for (const target of t.filter((x) => x.role === 'moon')) {
    const rec = L.toV2(target.record, trio.physical.radiusKm), words = P.labelOf(target, trio);
    assert.equal(words.title, L.cardTitle(rec), 'the title is the card\'s');
    const kind = rec.kind === 'world' ? 'world' : 'body';        // said once: not again when the title has it
    assert.ok(words.detail.startsWith(new RegExp(`\\b${kind}`, 'i').test(words.title) ? L.kmText(rec.sizeKm) : kind));
    assert.ok(words.detail.includes(L.kmText(rec.sizeKm)), `${words.detail} has the card's size ${L.kmText(rec.sizeKm)}`);
  }
  const giant = P.labelOf(t.find((x) => x.role === 'giant'), trio);
  assert.equal(giant.title, trio.typeName);
  assert.ok(giant.detail.includes('RJ') && !/^giant/.test(giant.detail), `${giant.title} says what it is, ${giant.detail} does not say it again`);
  assert.ok(P.labelOf({ role: 'giant', name: 'Hot Jupiter', sizeKm: 90000 }, trio).detail.startsWith('giant'), 'a name without the word still gets it');
  const swarm = P.labelOf(t.find((x) => x.point), trio);
  assert.equal(swarm.title, 'Minor moons');
  assert.ok(swarm.detail.startsWith(`${trio.gas.moons.swarm.count} bodies`) && swarm.detail.includes(' km'));
  const desert = WS.gen.createSpec('desert', 1), own = P.targetsOf(desert, 0).find((x) => x.role === 'own');
  const ow = P.labelOf(own, desert);
  assert.equal(ow.title, L.ownTitle(own.record));
  assert.ok(ow.detail.includes('R⊕') && ow.detail.includes('Moon'));
  assert.ok(P.labelOf(P.targetsOf(desert, 0).find((x) => x.role === 'main'), desert).detail.startsWith('world'));
  const colossus = build('verdant-colossus', 1);
  assert.ok(P.labelOf(P.targetsOf(colossus, 0).find((x) => x.role === 'giant'), colossus).title.length > 3);
  assert.ok(P.labelOf(P.targetsOf(colossus, 0).find((x) => x.role === 'main'), colossus).detail.startsWith('this moon'));
  assert.ok(P.labelOf(P.targetsOf(colossus, 0).find((x) => x.role === 'sibling'), colossus).detail.endsWith('in the sky'));
  same(P.labelOf(null), { title: '', detail: '' });
});
