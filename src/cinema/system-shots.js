// Cinematography for systems of bodies: a giant and its moons, or a moon with its giant (and the moons beside it) in the sky.
// Pure maths like shots.js (no DOM, no WebGL: test/cinema-system.test.mjs runs it in Node). Three layers:
//
//   1. THE MODEL   WS.cinema.systemModel(spec, {sun})   every body of the system as a function of the world's time: where it is
//                  (in the engine's frame: the main body at the origin with radius 1), how big, what to call it, the next eclipse or
//                  transit. Built from the spec alone, with the same maths the renderers use (src/gen/system.js, and for the
//                  legacy moons of today's presets the gas renderer's own placement, which is repeated here and checked against it).
//   2. THE RIGS    camera paths in world space: a camera that rides a moving subject, a look-at point that is handed from one body
//                  to the next, a subject composed at a chosen place in the frame, an eye that never goes into a body.
//   3. THE SHOTS   arrival, orbit, moon pass, moon hop, orrery, shadow ride, eclipse watch, giant rise, world pass, and the
//                  patterns made of them (System tour, Moon hop, Shadow transit, Orrery, Eclipse season, Giant rise), offered only
//                  to a world that has the bodies they need. They register into WS.cinema.SHOTS and WS.cinema.PATTERNS.
//                  The passes (moon pass, world pass, shadow ride) and the hop are flybys in the manner of the asteroid scenes (see PASS):
//                  close, on a glancing heading, with the giant behind and beside the body that is passed.
//
// How a system film differs from the others (the rules of shots.js still hold: no sway, joins keep their speed):
//   * The world's clock is part of the film. A system pattern keeps `ts` constant, so that the world's time at film time t is
//     exactly  time0 + ts * t * (the viewer's time speed)  (ctx.worldTime(t)); every shot reads where the bodies are at its own
//     moments, and a pattern may choose where the clock starts (`film.time0`): to put a moon in good light where the camera
//     passes it, or an eclipse or a transit inside the film (WS.gen.system.nextEvent). The director sets the clock (and gives it back).
//   * The camera is placed relative to a moving subject: the pose has `target` (the point the camera orbits) as well as `aim`
//     (the point it looks at); both are given in the engine's frame, relative to the world's centre.
//   * Joins blend in world space (the eye and the look-at point), because a target that changes from one body to the next has
//     no common yaw to blend. The eye is kept out of every body (ctx.keepClear) after the blend.
(function () {
  'use strict';
  const WS = window.WS;
  const C = WS.cinema;
  const { v3, m3, DEG } = WS.core.math;
  const CM = C.math, pose = C.pose;
  const { clamp, mix, smooth, smoother, settle, gather, logMix, near, angles } = CM;
  const TAU = Math.PI * 2;
  const SYS = () => WS.gen && WS.gen.system;

  const MAX_FEATURED = 8;          // the gas renderer draws the eight largest moons as spheres (MAX_MOONS in src/render/gas/renderer.js)
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII'];
  const CLEAR = 1.05;              // the eye keeps this share beyond a body's radius and its air
  const UP = [0, 1, 0];

  // ------------------------------------------------------------------------------------------------------ the legacy moons
  // The moons of today's presets (records without `v: 2`) are placed by the gas renderer's setupMoons: a start position found by a
  // small search (or by transitPosition for the showpiece moon), then a rotation about the normal of the plane through it at
  // 0.011 * (2.6 / orbit) ^ 1.5 radians a second. The same steps are repeated here so that a camera can find them; the browser
  // check in test/browser/cinema-system-check.mjs compares the result with the renderer's own (inst.moons).
  /** the gas renderer's framingPenalty (how badly a moon at world position p spoils the opening view) */
  function framingPenalty(cam, p, radius) {
    const view = v3.fromAzEl(cam.yaw, cam.pitch), eye = v3.scale(view, cam.distance);
    const forward = v3.scale(view, -1), right = v3.normalize(v3.cross(forward, UP)), up = v3.cross(right, forward);
    const rel = v3.sub(p, eye), depth = v3.dot(rel, forward), dist = v3.len(rel);
    let penalty = Math.max(0, radius / Math.max(0.05, dist) - 0.017) * 100;
    if (depth > 0.1) {
      const t = Math.tan((cam.fov * DEG) / 2);
      const x = v3.dot(rel, right) / (depth * t * 1.6), y = v3.dot(rel, up) / (depth * t);
      const edge = Math.max(Math.abs(x), Math.abs(y));
      if (edge > 0.86 && edge < 1.1) penalty += 0.5;
      if (dist < cam.distance && Math.hypot(x * 1.6, y) * depth * t < 1.15) penalty += 0.4;
    }
    return penalty;
  }
  /** the gas renderer's transitPosition: where the showpiece moon stands, beside the planet in the default view and up-sun of a lit point */
  function transitPosition(gspec, eq, sun, minOrbit) {
    const cam = gspec.camera, V = v3;
    const view = V.fromAzEl(cam.yaw, cam.pitch);
    const forward = V.scale(view, -1), right = V.normalize(V.cross(forward, UP)), up = V.cross(right, forward);
    const D = cam.distance;
    const sr = V.dot(sun, right), su = V.dot(sun, up);
    const rng = WS.core.rng.create(gspec.noiseSeed).fork('transit');
    const rings = gspec.gas.rings;
    const outer = rings.enabled && rings.style !== 'dusty' ? rings.outer : 1;
    const wantX = (sr >= 0 ? 1 : -1) * Math.max(1.5, Math.min(outer + 0.2, D * 0.44)) * rng.range(0.96, 1.05);
    let ty = rng.range(-0.42, -0.2);
    const spot = gspec.gas.storms.find((s) => s.kind === 0 || s.kind === 4 || s.kind === 5);
    if (spot) {
      const rot = gspec.display.tidallyLocked ? eq : m3.mul(eq, m3.rotY(gspec.display.spin));
      const sw = m3.apply(rot, WS.gen.gas.helpers.dir(spot.lat, spot.lon));
      if (V.dot(sw, view) > 0.2 && V.dot(sw, up) < 0.05) ty = rng.range(0.2, 0.4);
    }
    let tx = -0.1 * Math.sign(sr || 1), k = 2;
    const along = Math.abs(sr) > 0.18 ? sr : (sr >= 0 ? 0.18 : -0.18);
    let target = view;
    for (let it = 0; it < 6; it++) {
      const z = Math.sqrt(Math.max(0.05, 1 - tx * tx - ty * ty));
      target = V.normalize(V.add(V.add(V.scale(view, z), V.scale(right, tx)), V.scale(up, ty)));
      const p = V.add(target, V.scale(sun, k));
      const persp = D / Math.max(0.5, D - V.dot(p, view));
      k = clamp((wantX / persp - tx) / along, 0.9, 9);
      const my = (ty + k * su) * persp;
      if (Math.abs(my) > 0.85) ty = clamp(ty - (my - Math.sign(my) * 0.85) * 0.35, -0.62, 0.55);
    }
    let p = V.add(target, V.scale(sun, k));
    if (V.len(p) < minOrbit) {
      const b = V.dot(target, sun);
      p = V.add(target, V.scale(sun, -b + Math.sqrt(Math.max(0, b * b + minOrbit * minOrbit - 1))));
    }
    return p;
  }
  /** a legacy moon's start position and plane in the giant's equatorial frame, and its pace: what setupMoons keeps in `p`, `n` and `rate` */
  function legacyStart(m, gspec, eq, sun) {
    const V = v3, g = gspec.gas;
    const ringOuter = g.rings.enabled ? g.rings.outer + 0.18 : 1.6;
    let p, orbit = m.orbit;
    if (m.transit) {
      p = m3.apply(m3.transpose(eq), transitPosition(gspec, eq, sun, Math.max(ringOuter, 1.75)));
      orbit = V.len(p);
    } else {
      let best = Infinity;
      for (let k = 0; k < 16 && best > 0; k++) {
        const a = m.phase + k * 0.83;
        const q = V.rotate([Math.cos(a) * m.orbit, 0, Math.sin(a) * m.orbit], [Math.cos(m.node), 0, Math.sin(m.node)], m.incl);
        const cost = framingPenalty(gspec.camera, m3.apply(eq, q), m.radius);
        if (cost < best) { best = cost; p = q; }
      }
    }
    const axis = V.normalize(p);
    const n = V.normalize(V.sub(UP, V.scale(axis, axis[1])));
    return { p, n, orbit, rate: 0.011 * Math.pow(2.6 / orbit, 1.5) };
  }

  // ------------------------------------------------------------------------------------------------------ the model
  const roman = (i) => ROMAN[i] || String(i + 1);
  /** how far above the cloud tops a giant's air reaches, in giant radii (the renderer's 1 + 6 * the larger scale height) */
  const airOf = (gspec) => { const o = gspec.gas.optics; return 6 * Math.max(o.rayleighHeight || 0.0075, o.hazeHeight || 0.0055); };

  /**
   * The system a world belongs to, as a function of the world's time (animation seconds, the engine's `time`).
   *   view: 'giant' (a gas world with moons; the giant is the origin, radius 1, units of giant radii) or 'moon' (a world with a giant
   *         in its sky; the moon is the origin, radius 1, units of moon radii). `scale` is the size of a giant radius in frame units.
   *   bodies: {id, name, role: giant | moon | focus | sibling, kind: giant | world | body, v2, record, radius, clear, orbit, rate,
   *            pos(t) (frame position), gpos(t) (from the giant's centre, giant radii), locked}. `moons` are the ones a camera may
   *            fly to (the spheres of the giant view; in the moon view the focus moon and its siblings); `points` are the minor
   *            moons and the swarm (points of light: never a subject).
   *   eq, sunDir, clock, giantKm, reach (the largest orbit that matters, giant radii), swarm (its extent).
 */
  function systemModel(spec, opts = {}) {
    const S = SYS();
    if (!S || !spec) return null;
    const sun = opts.sun || { az: spec.star?.azimuth ?? 0, el: spec.star?.elevation ?? 20 };
    const sunDir = v3.fromAzEl(sun.az * DEG, sun.el * DEG);
    // a companion sun (spec.star2, drawn by render/sky.js: its place is measured from the star), where there is one
    const s2 = spec.star2, sun2Dir = s2 && s2.visible === true
      ? v3.fromAzEl((sun.az + (Number.isFinite(s2.offsetAz) ? s2.offsetAz : 70)) * DEG, clamp(sun.el + (Number.isFinite(s2.offsetEl) ? s2.offsetEl : -6), -89, 89) * DEG) : null;
    let model = null;
    if (spec.family === 'gas' && spec.gas?.moons) model = giantView(S, spec, sunDir);
    else if (spec.family === 'terrestrial' && spec.system?.giant?.enabled) model = moonView(S, spec, sunDir, opts);
    if (model) model.sun2Dir = sun2Dir;
    return model;
  }

  /** the featured moons (the eight largest, drawn as spheres) and the rest of a giant's list, as the gas renderer sorts them */
  function sortMoons(S, list, giantKm) {
    const size = (m) => (S.isV2(m) ? S.radiusOf(m, giantKm) : m.radius ?? 0.03);
    let featured = list, rest = [];
    if (list.length > MAX_FEATURED) {
      const ranked = list.slice().sort((a, b) => (b.external ? 1e9 : size(b)) - (a.external ? 1e9 : size(a)));
      const keep = new Set(ranked.slice(0, MAX_FEATURED));
      featured = list.filter((m) => keep.has(m));
      rest = list.filter((m) => !keep.has(m));
    }
    return { featured, rest };
  }

  /** the position function of a moon record around its giant: from the giant's centre, giant radii, in the world frame */
  function gposOf(S, m, gspec, eq, sunDir, clock) {
    if (S.isV2(m)) return { gpos: (t) => m3.apply(eq, S.orbitPosition(m, t, clock)), rate: S.meanMotion(m.orbit) * Math.max(clock, 1e-3), orbit: m.orbit, legacy: null };
    const st = legacyStart(m, gspec, eq, sunDir);
    return { gpos: (t) => m3.apply(eq, v3.rotate(st.p, st.n, -t * st.rate)), rate: st.rate, orbit: st.orbit, legacy: st };
  }

  function moonBody(S, m, id, name, gp, extra) {
    return {
      id, name, role: 'moon', kind: m.kind === 'world' ? 'world' : 'body', v2: S.isV2(m), record: m, orbit: gp.orbit, rate: gp.rate, gpos: gp.gpos, legacy: gp.legacy,
      locked: S.isLocked(m), ...extra,
    };
  }

  function finishModel(S, sys) {
    const byId = new Map();
    for (const b of sys.bodies) byId.set(b.id, b);
    sys.byId = byId;
    sys.body = (id) => byId.get(id) || null;
    /** the next eclipse (the giant hides the star from the body) or transit (the body's shadow falls on the giant) after world time t0:
     *  {t (entry), t1 (exit), mid, kind, id}, or null within `span` orbits. Eclipses are seen from the focus moon of a moon view; a
     *  transit is a giant view's moon crossing the disc, or the focus moon crossing it in a moon view. */
    sys.nextEvent = (id, kind, t0, span = 1.2) => {
      const b = byId.get(id);
      if (!b || !b.gpos || !(b.rate > 0)) return null;
      const test = (t) => { const g = S.geometry(b.gpos(t), sys.sunDir); return kind === 'eclipse' ? g.inShadow : g.transiting; };
      const step = 0.01 / b.rate, end = t0 + (span * TAU) / b.rate;
      let t = t0;
      if (test(t)) { while (t <= end && test(t)) t += step; if (t > end) return null; }
      let hit = null;
      for (; t <= end; t += step) if (test(t)) { hit = t; break; }
      if (hit === null) return null;
      let lo = hit - step, hi = hit;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (test(mid)) hi = mid; else lo = mid; }
      const t1 = (() => {
        let a = hi, b2 = hi + step;
        while (test(b2) && b2 < end + 4 * TAU / b.rate) { a = b2; b2 += step; }
        for (let i = 0; i < 24; i++) { const mid = (a + b2) / 2; if (test(mid)) a = mid; else b2 = mid; }
        return b2;
      })();
      return { t: hi, t1, mid: (hi + t1) / 2, kind, id };
    };
    sys.positions = (t) => { const out = {}; for (const b of sys.bodies) out[b.id] = b.pos(t); return out; };
    /** the moon with the best transit (giant view: it crosses the star's face as seen from the giant) or eclipse (moon view: the focus moon) from t = 0, cached */
    sys.bestEvent = (kind) => {
      sys.eventCache = sys.eventCache || {};
      if (kind in sys.eventCache) return sys.eventCache[kind];
      let best = null;
      if (sys.eclipsesOn) {
        for (const b of kind === 'eclipse' ? [sys.focus].filter(Boolean) : sys.moons.filter((m) => m.role === 'moon')) {
          const ev = sys.nextEvent(b.id, kind, 0, 1.3);
          if (!ev) continue;
          const dur = ev.t1 - ev.t, score = Math.log10(Math.max(b.radius, 1e-3)) + (b.kind === 'world' ? 0.5 : 0) - Math.abs(Math.log(dur / 90)) * 0.2;
          if (!best || score > best.score) best = { id: b.id, dur, score, first: ev };
        }
      }
      sys.eventCache[kind] = best;
      return best;
    };
    return sys;
  }

  function giantView(S, spec, sunDir) {
    const g = spec.gas, mo = g.moons || {};
    const giantKm = spec.physical?.radiusKm || 70000;
    const eq = S.equatorOf(spec.display, g, sunDir);
    const clock = mo.clock ?? 1;
    const all = mo.visible === false ? [] : (mo.list || []).slice(0, S.LIMITS.moons).filter((m) => m.visible !== false);
    const { featured, rest } = sortMoons(S, all, giantKm);
    const air = airOf(spec);
    const ranks = all.slice().sort((a, b) => a.orbit - b.orbit);
    const bodies = [{
      id: 'giant', name: spec.name || 'the giant', role: 'giant', kind: 'giant', radius: 1, air, clear: CLEAR * (1 + air), orbit: 0, rate: 0, locked: false,
      pos: () => [0, 0, 0], gpos: () => [0, 0, 0],
    }];
    featured.forEach((m) => {
      const gp = gposOf(S, m, spec, eq, sunDir, clock), idx = all.indexOf(m);
      const radius = S.radiusOf(m, giantKm);
      const body = moonBody(S, m, `moon${idx}`, m.name || `Moon ${roman(ranks.indexOf(m))}`, gp, { radius, clear: CLEAR * radius * 1.12, sizeKm: S.kmOf(m, giantKm), rank: ranks.indexOf(m) });
      body.pos = body.gpos;
      if (m.external) body.role = 'external';     // drawn by another renderer: the camera keeps out of it but never flies to it
      bodies.push(body);
    });
    const swarm = mo.visible === false ? [] : S.swarmMoons(mo.swarm, giantKm);
    const points = [
      ...rest.filter((m) => S.isV2(m)).map((m) => ({ orbit: m.orbit, phase: m.phase, ecc: m.ecc || 0, peri: m.peri || 0, incl: m.incl || 0, node: m.node || 0, retro: !!m.retro, radius: S.radiusOf(m, giantKm) })),
      ...swarm,
    ].slice(0, 256);
    const sw = S.normalizeSwarm(mo.swarm);
    const sys = {
      view: 'giant', scale: 1, giantKm, eq, sunDir, clock, spec, name: spec.name || 'the giant',
      bodies, moons: bodies.filter((b) => b.role === 'moon'), points, swarmCount: swarm.length, swarmOuter: swarm.length ? sw.outer : 0,
      giant: bodies[0], focus: null, ring: g.rings?.enabled ? { inner: g.rings.inner, outer: g.rings.outer } : null,
      axial: m3.apply(eq, UP), eclipsesOn: mo.eclipses !== false,
    };
    sys.reach = Math.max(0, ...sys.moons.map((b) => b.orbit));
    sys.pointPos = (i, t) => m3.apply(eq, S.orbitPosition(points[i], t, clock));
    return finishModel(S, sys);
  }

  function moonView(S, spec, sunDir, opts) {
    const sy = spec.system, info = S.giantInfo(sy.giant);
    const giantKm = info.km, moonKm = Math.max(spec.physical?.radiusKm || 5000, 1), sc = giantKm / moonKm;
    const eq = S.equatorOf(info.spec.display, info.spec.gas, sunDir);
    const clock = sy.clock ?? 1;
    const focusRec = S.resolveMoon(sy, eq, sunDir);                         // the moon's orbit with its place measured from the star
    const air = airOf(info.spec);
    const gname = info.spec.name || 'the giant';
    // the siblings are what the giant's own renderer draws as its moons beside this world: its list (siblings, then this world) cut at eight
    const gspec = WS.gen.clone(info.spec);
    gspec.star = WS.gen.clone(spec.star);
    gspec.camera = Object.assign({}, gspec.camera);
    const sibs = (sy.showSiblings !== false ? sy.siblings || [] : []).slice(0, S.LIMITS.moons);
    const external = { v: 2, kind: 'world', external: true, sizeKm: moonKm, orbit: focusRec.orbit };
    const list = [...sibs, external].slice(0, MAX_FEATURED);
    const { featured } = sortMoons(S, list, giantKm);
    const focusPos = (t) => m3.apply(eq, S.orbitPosition(focusRec, t, clock));
    const centre = (t) => v3.scale(focusPos(t), -sc);                         // the giant's centre from the moon's, moon radii
    const ranks = [...sibs, focusRec].sort((a, b) => a.orbit - b.orbit);
    const minD = Math.max(opts.config?.minDistance ?? 1.08, 1.08);
    const bodies = [{
      id: 'focus', name: spec.name || 'this world', role: 'focus', kind: 'world', v2: true, record: focusRec, radius: 1, air: 0, clear: minD, orbit: focusRec.orbit,
      rate: S.meanMotion(focusRec.orbit) * Math.max(clock, 1e-3), locked: S.isLocked(focusRec), pos: () => [0, 0, 0], gpos: focusPos,
    }, {
      id: 'giant', name: gname, role: 'giant', kind: 'giant', radius: sc, air, clear: CLEAR * sc * (1 + air), orbit: 0, rate: 0, locked: false,
      pos: centre, gpos: () => [0, 0, 0],
    }];
    featured.forEach((m) => {
      if (m.external) return;
      const gp = gposOf(S, m, gspec, eq, sunDir, clock), idx = sibs.indexOf(m);
      const radius = sc * S.radiusOf(m, giantKm);
      const body = moonBody(S, m, `sib${idx}`, m.name || `Moon ${roman(ranks.indexOf(m))}`, gp, { role: 'sibling', radius, clear: CLEAR * radius * 1.12, sizeKm: S.kmOf(m, giantKm), rank: ranks.indexOf(m) });
      body.pos = (t) => v3.add(centre(t), v3.scale(gp.gpos(t), sc));
      bodies.push(body);
    });
    const sys = {
      view: 'moon', scale: sc, giantKm, moonKm, eq, sunDir, clock, spec, name: gname, info,
      bodies, moons: [bodies[0], ...bodies.filter((b) => b.role === 'sibling')], points: [], swarmCount: 0, swarmOuter: 0,
      giant: bodies[1], focus: bodies[0], ring: info.spec.gas.rings?.enabled ? { inner: info.spec.gas.rings.inner * sc, outer: info.spec.gas.rings.outer * sc } : null,
      axial: m3.apply(eq, UP), eclipsesOn: sy.eclipses !== false,
    };
    sys.reach = Math.max(focusRec.orbit, ...bodies.filter((b) => b.role === 'sibling').map((b) => b.orbit));
    sys.pointPos = () => [0, 0, 0];
    return finishModel(S, sys);
  }


  // ------------------------------------------------------------------------------------------------------ rigs
  const { add, sub, scale: scl, dot, cross: crs, len, normalize: nrm } = v3;
  const lerpV = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const sign = (x) => (x < 0 ? -1 : 1);
  const ease = (u, a, b) => smoother((u - a) / (b - a));
  const angleBetween = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));
  /**
   * A smooth curve through knots [[u, v], ...]: no overshoot, and a slope that carries on through the middle knots (the mean of the two
   * neighbouring slopes), so that a move through a waypoint has no stall in it; at the first and the last knot it comes to rest.
   */
  function curve(u, knots) {
    const n = knots.length;
    if (u <= knots[0][0]) return knots[0][1];
    if (u >= knots[n - 1][0]) return knots[n - 1][1];
    let i = 0;
    while (u > knots[i + 1][0]) i++;
    const sec = (k) => (knots[k + 1][1] - knots[k][1]) / (knots[k + 1][0] - knots[k][0]);
    const slope = (k) => (k === 0 || k === n - 1 || sec(k - 1) * sec(k) <= 0 ? 0 : (2 * sec(k - 1) * sec(k)) / (sec(k - 1) + sec(k)));
    const [u0, v0] = knots[i], [u1, v1] = knots[i + 1], h = u1 - u0, t = (u - u0) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * h * slope(i) + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * h * slope(i + 1);
  }
  /** the shorter way round from angle a to angle b, as an angle to add to a */
  const turnTo = (a, b) => near(b, a) - a;
  const DRIFT = 3 * DEG;            // the common slow turn of every shot (as in shots.js)
  const DESIGN_ASPECT = 1.45;       // compositions leave room for frames narrower than 16:9 (a subject kept inside a 1.45 frame is inside every wider one)
  /** a smooth maximum with compact support: r when r >= c + w, c when r <= c - w, a quadratic between */
  const smaxC1 = (r, c, w) => (r >= c + w ? r : r <= c - w ? c : c + ((r - c + w) ** 2) / (4 * w));
  const eyeOf = (p) => add(p.target || [0, 0, 0], scl(v3.fromAzEl(p.yaw, p.pitch), p.dist));
  const lookOf = (p) => p.aim || p.target || [0, 0, 0];

  /** the eye pushed out of every body it is inside of or closer to than the body's clearance (a smooth floor: exactly nothing beyond 1.04 clearances, a raise of at most a hundredth of the clearance at it) */
  function makeKeepClear(ctx) {
    const bodies = ctx.system.bodies;
    return (E, x) => {
      const t = ctx.worldTime(x);
      let out = E;
      for (const b of bodies) {
        const c = b.clear, B = b.pos(t), O = sub(out, B), r = len(O);
        if (r >= c * 1.04) continue;
        out = add(B, r > 1e-9 ? scl(O, smaxC1(r, c, 0.04 * c) / r) : [0, c, 0]);
      }
      return out;
    };
  }

  /** the frame of a moon around its giant at world time t: u outward from the giant, v along the moon's motion, n the orbit's north (along the motion's turn) */
  function moonFrame(sys, b, t) {
    const G = sys.giant.pos(t), P = sub(b.pos(t), G);
    const dt = 0.01 / Math.max(b.rate, 1e-6), P2 = sub(b.pos(t + dt), sys.giant.pos(t + dt));
    const u = nrm(P), n0 = crs(P, P2);
    let n = len(n0) > 1e-12 ? nrm(n0) : sys.axial;
    if (dot(n, sys.axial) < 0) n = scl(n, -1);              // north is the giant's north, whichever way the moon goes round
    return { u, v: crs(n, u), n, G, P, dist: len(P) };
  }
  /** an offset from a moon: distance d, azimuth phi from the outward direction towards the moon's motion, elevation eps above its orbit plane */
  const offsetIn = (f, d, phi, eps) => add(add(scl(f.u, d * Math.cos(eps) * Math.cos(phi)), scl(f.v, d * Math.cos(eps) * Math.sin(phi))), scl(f.n, d * Math.sin(eps)));
  const coordsIn = (f, O) => { const d = Math.max(len(O), 1e-9); return { d, phi: Math.atan2(dot(O, f.v), dot(O, f.u)), eps: Math.asin(clamp(dot(O, f.n) / d, -1, 1)) }; };

  /** the point to aim at so that P, seen from the eye E, lies at (x, y) of the frame (x right, y up, as shares of the half width and height) */
  function aimFor(E, P, x, y, fov) {
    const d = sub(P, E), dist = Math.max(len(d), 1e-9), f0 = scl(d, 1 / dist);
    let right = crs(f0, UP);
    right = len(right) < 1e-6 ? [1, 0, 0] : nrm(right);
    const up = crs(right, f0), t = Math.tan((fov * DEG) / 2);
    const f = nrm(sub(sub(f0, scl(right, x * t * DESIGN_ASPECT)), scl(up, y * t)));
    return add(E, scl(f, dist));
  }
  /** where P lies in the frame of a camera at E looking at L (x, y as shares of the half width and half height; depth the distance along the view; null behind) */
  function project(E, L, P, fov, aspect = DESIGN_ASPECT) {
    const f = nrm(sub(L, E));
    let right = crs(f, UP);
    right = len(right) < 1e-6 ? [1, 0, 0] : nrm(right);
    const up = crs(right, f), rel = sub(P, E), depth = dot(rel, f);
    if (depth <= 1e-9) return null;
    const t = Math.tan((fov * DEG) / 2);
    return { x: dot(rel, right) / (depth * t * aspect), y: dot(rel, up) / (depth * t), depth };
  }

  /** the point `s` of the way from Ea to Eb round the centre G: the direction turns the short way (about `axis` when the two are opposite), the distance goes from one to the other as a ratio */
  function connect(G, Ea, Eb, s, axis = UP) {
    const ra = sub(Ea, G), rb = sub(Eb, G), la = Math.max(len(ra), 1e-9), lb = Math.max(len(rb), 1e-9);
    const ua = scl(ra, 1 / la), ub = scl(rb, 1 / lb), ang = angleBetween(ua, ub);
    let ax = crs(ua, ub);
    if (len(ax) < 1e-6) { ax = sub(axis, scl(ua, dot(axis, ua))); if (len(ax) < 1e-6) ax = crs(ua, [1, 0, 0]); }
    return add(G, scl(v3.rotate(ua, nrm(ax), ang * s), la * Math.pow(lb / la, s)));
  }

  /** the velocity of the eye at the end of the shot before (units per film second; none when there is no shot before) */
  function endVelocity(o) {
    if (!o.before || !o.prev) return [0, 0, 0];
    const d = 0.25 / o.beforeSeconds, a = eyeOf(o.before(1 - d)), b = eyeOf(o.before(1 + d));
    return scl(sub(b, a), 1 / (2 * 0.25));
  }

  /**
   * A shot from functions of u in [0, 1.4] (the world's clock goes on past the end): eye, look-at point, and the target the camera orbits
   * (yaw, pitch and dist are measured from it). The yaw is unwrapped over the whole span, starting on the branch of the pose before.
   */
  function rail(ctx, o, d) {
    const N = 240, SPAN = 1.4, T = d.target || (() => [0, 0, 0]);
    const yaws = new Float64Array(N + 1);
    let last = o.prev ? o.prev.yaw : undefined;
    for (let i = 0; i <= N; i++) {
      const u = (i / N) * SPAN, a = angles(nrm(sub(d.eye(u), T(u))));
      yaws[i] = last === undefined ? a.yaw : near(a.yaw, last);
      last = yaws[i];
    }
    const yawAt = (u) => { const x = (clamp(u, 0, SPAN) / SPAN) * N, i = Math.min(N - 1, Math.floor(x)); return mix(yaws[i], yaws[i + 1], x - i); };
    const fn = (u) => {
      const tg = T(u), E = d.eye(u), O = sub(E, tg), dist = Math.max(len(O), 1e-6), a = angles(scl(O, 1 / dist));
      const L = d.look(u);
      // a shot that banks (the low flight keeps the moon's horizon level) gives the roll; one that follows lets the roll it inherits go in the first half
      const roll = d.roll ? d.roll(E, L, u) : o.prev && o.prev.roll ? o.prev.roll * (1 - smooth(u / 0.5)) : 0;
      return pose(ctx, { yaw: near(a.yaw, yawAt(u)), pitch: a.pitch, dist, target: tg, aim: L, roll, fov: d.fov ? d.fov(u) : ctx.fov, ts: ctx.ts, energy: d.energy ? d.energy(u) : 0.5 });
    };
    fn.focus = d.focus || (() => []);
    return fn;
  }

  // ------------------------------------------------------------------------------------------------------ casting and staging
  const idOf = (ctx, ref) => (ctx.cast && ctx.cast[ref]) || ref;
  const bodyOf = (ctx, ref) => ctx.system.byId.get(idOf(ctx, ref));
  const nameOf = (ctx, ref) => { const b = ctx.system && bodyOf(ctx, ref); return b ? b.name : String(ref); };
  const clockAt = (ctx, o, u) => ctx.worldTime(o.t0 + u * o.seconds);

  /** how well a moon is lit for a camera outside its orbit looking in (the giant behind it): about 1 at a gibbous phase, below 0 on the night side */
  function lightScore(ctx, B, t) {
    const f = moonFrame(ctx.system, B, t), beta = angleBetween(f.u, ctx.system.sunDir);
    return clamp(1 - Math.abs(beta - 55 * DEG) / (80 * DEG), -1, 1);
  }
  /** how worth a visit a moon is: a world beats a body, a large one a small one, a near one a far one */
  const interest = (b) => (b.kind === 'world' ? 3 : 0) + Math.log10(Math.max(b.sizeKm || 1000, 100) / 500) * 1.3 + (b.orbit < 14 ? 0.5 : 0) - clamp((b.orbit - 7) * 0.35, 0, 3) - (b.radius < 0.012 ? 1 : 0);
  /** two moons for a film to visit: the most worth it, and the best of the others that is on another orbit */
  function castPair(sys) {
    const list = sys.moons.filter((b) => b.role === 'moon').slice().sort((a, b) => interest(b) - interest(a) || a.orbit - b.orbit);
    if (!list.length) return null;
    const A = list[0], B = list.slice(1).find((b) => Math.abs(Math.log(b.orbit / A.orbit)) > 0.18) || list[1] || null;
    return { A: A.id, B: B ? B.id : null };
  }

  /**
   * How well a moon can be passed from the camera at E (where the shot before leaves it) when the pass begins at film time x: the moon not hidden by the
   * giant, and the transfer to the start of its line clear of the giant and not long. About 1 at best, -2 when the giant hides the moon.
   */
  function approachScore(ctx, B, E, x) {
    const sys = ctx.system, unit = sys.view === 'giant' ? 1 : sys.scale, G = sys.giant, t = ctx.worldTime(x), Gc = G.pos(t), rg = sub(Gc, E), rm = sub(B.pos(t), E);
    const sep = angleBetween(nrm(rm), nrm(rg)), rho = Math.asin(clamp(G.radius / len(rg), 0, 1));
    if (len(rm) > len(rg) && sep < rho * 1.15) return -2;
    const plan = moonPlan(ctx, B, ctx.worldTime(x + PASS.delay), unit), Ein = placeMoon(ctx, plan, ctx.worldTime(x + 0.3 * 22), -plan.sIn);
    let near = Infinity;
    for (let k = 1; k < 12; k++) near = Math.min(near, len(sub(lerpV(E, Ein, k / 12), Gc)) / G.clear);
    return clamp(1 - Math.max(0, len(sub(Ein, E)) - 4 * unit) / (10 * unit), 0, 1) - (near < 1.8 ? 2 * clamp((1.8 - near) / 0.8, 0.3, 1) : 0);
  }

  /**
   * Stage the world's clock for a film: the time at the first frame is the best of 72 candidates over `span` seconds of the world's time
   * from the viewer's own, by `score()` (which reads ctx.time0). A little weight goes to starting early, and each take has its own small jitter.
   */
  function stage(ctx, info, span, score) {
    const origin = ctx.time0;
    if (info.resume || info.outline || !(ctx.rate * ctx.ts > 1e-9)) return;
    const N = 72;
    let best = origin, top = -Infinity;
    for (let k = 0; k < N; k++) {
      ctx.time0 = origin + (k / N) * span;
      const s = score() - 0.2 * (k / N) + info.rng.range(0, 0.06);
      if (s > top) { top = s; best = ctx.time0; }
    }
    ctx.time0 = best;
    ctx.stagedScore = top;
  }
  const periodOf = (b) => (b.rate > 0 ? TAU / b.rate : 1000);

  // ------------------------------------------------------------------------------------------------------ the giant view: framing
  /**
   * The opening composition of a giant and its moons at film time tau: a search over the camera's yaw, pitch and distance for the one that
   * puts the giant at a good size, lit, with the most moons in the frame and out from behind it. Returns {yaw, pitch, dist, aim, score}.
   */
  function composeGiant(ctx, tau, dir) {
    const sys = ctx.system, t = ctx.worldTime(tau), S = sys.sunDir, fov = ctx.fov;
    const tanY = Math.tan((fov * DEG) / 2), tanX = tanY * DESIGN_ASPECT;
    const moons = sys.moons.slice().sort((a, b) => a.orbit - b.orbit).slice(0, 6).map((b) => ({ b, p: b.pos(t) }));
    const near3 = moons.length ? moons[Math.min(2, moons.length - 1)].b.orbit : 4;
    let best = null;
    for (let yaw = 0; yaw < 360; yaw += 8) {
      for (const pitch of [7, 12, 18, 24]) {
        const c = v3.fromAzEl(yaw * DEG, pitch * DEG), fwd = scl(c, -1);
        const right = nrm(crs(fwd, UP)), up = crs(right, fwd);
        const lit = (1 + dot(v3.fromAzEl((yaw + dir * 22) * DEG, pitch * DEG), S)) / 2;       // the camera will go on turning the way the film goes
        for (const dist of [6.5, 7.5, 8.5, 10, 11.5]) {
          if (dist > ctx.M * 0.85) continue;
          const rho = Math.asin(1 / dist), hg = rho / ((fov * DEG) / 2);
          let score = -Math.abs(hg - 0.45) * 5 - Math.abs(lit - 0.75) * 3.2;
          const E = scl(c, dist), items = [];
          for (const { b, p } of moons) {
            const rel = sub(p, E), depth = dot(rel, fwd);
            if (depth < 0.5) continue;
            const x = dot(rel, right) / (depth * tanX), y = dot(rel, up) / (depth * tanY);
            const inside = Math.abs(x) < 0.9 && Math.abs(y) < 0.86;
            const behind = depth > dist && angleBetween(nrm(rel), fwd) < rho * 1.05;
            const worth = (b.kind === 'world' ? 1 : 0.65) + Math.min(0.4, b.radius * 8);
            if (inside && !behind) { score += worth; items.push({ x, y, r: b.radius / depth / tanY }); } else if (inside) score -= 0.2; else if (b.orbit < near3 * 1.05) score -= 0.2;
          }
          if (!best || score > best.score) best = { yaw: yaw * DEG, pitch: pitch * DEG, dist, score, items, rho };
        }
      }
    }
    // recentre the picture on what it holds: the giant and the moons in frame
    let x0 = -best.rho / tanX, x1 = best.rho / tanX, y0 = -best.rho / tanY, y1 = best.rho / tanY;
    for (const it of best.items) { x0 = Math.min(x0, it.x); x1 = Math.max(x1, it.x); y0 = Math.min(y0, it.y); y1 = Math.max(y1, it.y); }
    const E = scl(v3.fromAzEl(best.yaw, best.pitch), best.dist), cx = clamp((x0 + x1) / 2, -0.5, 0.5), cy = clamp((y0 + y1) / 2, -0.3, 0.3);
    best.aim = aimFor(E, [0, 0, 0], -cx * 0.8, -cy * 0.8, fov);
    return best;
  }

  // ------------------------------------------------------------------------------------------------------ shots
  const SHOTS = C.SHOTS;
  const reg = (id, def) => { SHOTS[id] = { id, target: true, needs: 'system', fallback: { shot: 'orbit', opts: {} }, ...def }; };
  const step = (shotId, seconds, opts) => ({ shot: shotId, seconds, opts });
  const FOCUS_Y = -0.1;             // a subject sits a little below the middle of the frame

  /** the direction a part of the way from unit vector a to unit vector b along the great circle (about `axis` when they are opposite) */
  function slerpDir(a, b, w, axis = UP) {
    const ang = angleBetween(a, b);
    let ax = crs(a, b);
    if (len(ax) < 1e-6) { ax = sub(axis, scl(a, dot(axis, a))); if (len(ax) < 1e-6) ax = crs(a, [1, 0, 0]); }
    return v3.rotate(a, nrm(ax), ang * w);
  }
  /**
   * The look-at point that frames moon B with the giant beside it: the view axis lies between the moon and the nearest limb of the giant
   * (the moon takes `share` of the way), so the moon stands a little to the side away from the giant and the giant's edge fills the other.
   * When they are too far apart for one frame the moon is kept inside it, and the giant leaves.
   */
  function lookBetween(ctx, E, B, t, fov, y = FOCUS_Y, share = 0.6) {
    const G = ctx.system.giant, Mu = B.pos(t), rg = sub(G.pos(t), E), dm = nrm(sub(Mu, E)), dg = nrm(rg);
    const rho = Math.asin(clamp(G.radius / len(rg), 0, 1)), sep = angleBetween(dm, dg);
    const halfX = Math.atan(Math.tan((fov * DEG) / 2) * DESIGN_ASPECT);
    const gap = Math.max(0, sep - rho);                              // from the moon to the giant's near limb
    const off = Math.min((1 - share) * gap, 0.58 * halfX);           // how far the moon stands from the middle of the frame
    const f0 = gap > 1e-6 ? slerpDir(dm, dg, off / sep, UP) : dm;    // the view axis, turned from the moon towards the giant
    let right = crs(f0, UP);
    right = len(right) < 1e-6 ? [1, 0, 0] : nrm(right);
    const up = crs(right, f0);
    const f = nrm(sub(f0, scl(up, y * Math.tan((fov * DEG) / 2))));  // (a subject below the middle: the view tilts up)
    return add(E, scl(f, len(sub(Mu, E))));
  }
  /** the look-at point on its way from point `a` to point `b` as seen from E: the direction turns at an even pace (a pan), the distance goes from one to the other */
  function rackFocus(E, a, b, w) {
    const da = sub(a, E), db = sub(b, E);
    return add(E, scl(slerpDir(nrm(da), nrm(db), w), mix(len(da), len(db), w)));
  }
  /** the bodies the shot before was about, as it ended */
  const previousFocus = (o) => (o.before && o.before.focus ? o.before.focus(1) : []);
  /** the look-at point the shot before left, carried along with the body it was looking at (held in the world it would swing round a camera that is close to it) */
  function carryLook(ctx, o) {
    const L0 = lookOf(o.prev), ids = o.before && o.before.focus ? o.before.focus(1) : [], b = ids.length ? ctx.system.byId.get(ids[0]) : null;
    if (!b || b.role === 'giant' && ctx.system.view === 'giant') return () => L0;
    const off = sub(L0, b.pos(clockAt(ctx, o, 0)));
    return (u) => add(b.pos(clockAt(ctx, o, u)), off);
  }
  /** a camera that is close to the body the shot before was about backs away from it along the line of sight (no pan), up to `reach` from it; else it carries on */
  function pullBack(ctx, o, reach) {
    const ids = previousFocus(o), b = ids.length ? ctx.system.byId.get(ids[0]) : null, E0 = eyeOf(o.prev), W = (u) => clockAt(ctx, o, u);
    if (!b || (b.role === 'giant' && ctx.system.view === 'giant')) return carryOn(ctx, o, null, 0);
    const off = sub(E0, b.pos(W(0))), d0 = len(off);
    if (d0 > 40 * b.radius + 1) return carryOn(ctx, o, null, 0);
    const k = Math.max(1, reach / Math.max(d0, 1e-9));
    return (u) => add(b.pos(W(u)), scl(off, 1 + (k - 1) * ease(u, 0, 0.7)));
  }
  /** from where the camera is, the way it carries on until the shot has taken hold: with a moon when it is already close to it, else straight on at the speed it had */
  function carryOn(ctx, o, B, near) {
    const { prev, seconds } = o, W = (u) => clockAt(ctx, o, u);
    const E0 = eyeOf(prev), V0 = endVelocity(o);
    if (B && len(sub(E0, B.pos(W(0)))) < near) {
      const rel = coordsIn(moonFrame(ctx.system, B, W(0)), sub(E0, B.pos(W(0))));
      return (u) => add(B.pos(W(u)), offsetIn(moonFrame(ctx.system, B, W(u)), rel.d, rel.phi, rel.eps));
    }
    return (u) => add(E0, scl(V0, u * seconds));
  }

  // ------------------------------------------------------------------------------------------------------ glancing passes
  // The model of a pass, after the flybys of the asteroid scenes: the camera goes by a body on a straight line that misses it by a few of its
  // radii, on a heading oblique to the line between that body and the giant, so that the giant stands behind and beside the body and not behind
  // it; on the side that shows the body's lit face. It keeps a steady looming rate (its speed follows its distance, so it is slowest abreast of the
  // body, where the body sweeps by fastest across the view: the sweep rate rises to its peak at the closest approach and eases after it), it holds
  // the body at one side of the frame with the giant at the other, and it banks a little into the turn of its view.
  //   ca   closest approach, in body radii from its centre (3.4: the body fills half the width of the frame at 16:9, as the rocks of the asteroid scenes do)
  //   beta the heading's angle to the giant-body line, seen from above (52 degrees: the camera crosses that line, in front of the giant, just before
  //        the closest approach, and leaves on the giant's side)
  //   eps  how far the line lies above the body's orbit plane (the camera looks down a little on the body)
  //   sIn, sOut  how far the line is flown before and after the closest approach, in closest-approach distances
  //   k    the sweep rate at the closest approach, radians a film second
  const PASS_SETTLE = 1.3;         // seconds: the bell the composition of a pass is averaged over (see glance)
  const JOIN_FADE = 0.12;          // seconds: the cross-fade from a pass into the hop after it (the hop leaves off where the pass ends, at the same speed: two paths that part under a long fade blend into a surge)
  const HOP_ARRIVE = 0.2;          // units a second: the speed an expedition's hop comes to the line of the next pass at
  const HOP_LEAVE = 0.4;           // how far a hop goes on along the camera's own way before it bends to the giant, as a share of the way to the closest approach (a longer one swings out and back)
  const HOP_STEADY = 2.2;   // seconds: the bell the look of a hop is averaged over (see steadyLook)
  const PASS = { ca: 3.4, beta: 52 * DEG, eps: 12 * DEG, sIn: 11, sOut: 9, k: 0.5, fov: 38, delay: 9, bank: 0.13 };
  /** a velocity V held for t seconds, shortened so that it carries no further than 1.3 times the way l a curve has to go (a curve that leaves faster than it can arrive overshoots and comes back) */
  const capTan = (V, t, l) => { const m = len(V) * t; return m > 1.3 * l ? scl(V, (1.3 * l) / m) : V; };
  const hermite = (p0, m0, p1, m1, s) => {
    const s2 = s * s, s3 = s2 * s, a = 2 * s3 - 3 * s2 + 1, b = s3 - 2 * s2 + s, c = -2 * s3 + 3 * s2, d = s3 - s2;
    return [0, 1, 2].map((i) => a * p0[i] + b * m0[i] + c * p1[i] + d * m1[i]);
  };
  /**
   * The way along a straight line past a body as a function of time: its speed follows the distance from the body, k a second for every unit of
   * distance (so the sweep rate k is steady at the closest approach and falls away on either side), up to a cruise speed V it does not pass.
   * `sOf(tau)`: the position along the line (0 abreast of the body) at tau seconds from the closest approach; `tIn`, `tOut`: the times it takes to
   * go from sIn to the closest approach and from there to sOut.
   */
  function makeTrack(dca, k, V, sIn, sOut) {
    const N = 240, S = Math.max(sIn, sOut), ds = S / N, T = new Float64Array(N + 1);
    const vOf = (s) => { const a = k * Math.hypot(dca, s); return a / Math.pow(1 + Math.pow(a / V, 3), 1 / 3); };
    for (let i = 1; i <= N; i++) T[i] = T[i - 1] + ds / vOf((i - 0.5) * ds);
    const vEnd = vOf(S);
    const tOf = (s) => {
      const a = Math.abs(s), x = a / ds, i = Math.min(N - 1, Math.floor(x));
      const r = a >= S ? T[N] + (a - S) / vEnd : T[i] + (T[i + 1] - T[i]) * (x - i);
      return s < 0 ? -r : r;
    };
    const sOf = (tau) => {
      const a = Math.abs(tau);
      let r;
      if (a >= T[N]) r = S + (a - T[N]) * vEnd;
      else { let lo = 0, hi = N; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= a) lo = mid; else hi = mid; } r = (lo + (a - T[lo]) / (T[hi] - T[lo])) * ds; }
      return tau < 0 ? -r : r;
    };
    return { vOf, tOf, sOf, tIn: tOf(sIn), tOut: tOf(sOut) };
  }
  /** the root of a function that falls with V, by bisection on a log scale; the end that is nearer when there is none */
  function solveCruise(f, lo, hi) {
    if (f(hi) > 0) return hi;
    if (f(lo) < 0) return lo;
    let a = lo, b = hi;
    for (let i = 0; i < 30; i++) { const m = Math.sqrt(a * b); if (f(m) > 0) a = m; else b = m; }
    return Math.sqrt(a * b);
  }
  /** the line of a glancing pass of moon B, in the moon's own frame (u outward from the giant, v along its motion, n north), for the closest approach at world time t */
  function moonPlan(ctx, B, t, unit) {
    const sys = ctx.system, f = moonFrame(sys, B, t), S = sys.sunDir, sigma = sign(Math.atan2(dot(S, f.v), dot(S, f.u)));
    const b = PASS.beta, e = PASS.eps, dca = Math.max(PASS.ca * B.radius, 1.3 * B.clear);
    const cb = Math.cos(b), sb = Math.sin(b), ce = Math.cos(e), se = Math.sin(e);
    const P = [dca * ce * sb, dca * ce * sigma * cb, dca * se], h = [-cb, sigma * sb, 0];
    // (the line of a small body is not shorter than a giant's radius or so: the camera goes by it as slowly and from as far as by a large one, at the same looming rate)
    const sIn = clamp(PASS.sIn * dca, Math.max(5 * dca, 1.2 * unit), 2.6 * unit);
    let sOut = clamp(PASS.sOut * dca, Math.max(5 * dca, 0.9 * unit), 2.2 * unit);
    // it leaves on the giant's side: not into the giant's air (the line stays 2.2 clearances from its centre)
    const D = len(sub(B.pos(t), sys.giant.pos(t))), far = (s) => Math.hypot(D + P[0] + h[0] * s, P[1] + h[1] * s, P[2] + h[2] * s);
    while (sOut > 1.5 * dca && far(sOut) < 2.2 * sys.giant.clear) sOut *= 0.92;   // (a moon that orbits close in leaves the camera a shorter way out, rather than a way in over the cloud tops)
    return { kind: 'moon', B, sigma, P, h, dca, sIn, sOut };
  }
  /** where the line of a moon plan is at world time t, s along it (the line keeps its place in the moon's frame, so it goes round the giant with the moon) */
  function placeMoon(ctx, plan, t, s) {
    const f = moonFrame(ctx.system, plan.B, t);
    return add(plan.B.pos(t), add(add(scl(f.u, plan.P[0] + plan.h[0] * s), scl(f.v, plan.P[1] + plan.h[1] * s)), scl(f.n, plan.P[2] + plan.h[2] * s)));
  }
  /**
   * The time law of a move that covers a distance L in T seconds, leaving at speed v0 and arriving at speed v1 and with no acceleration at either end: h(tau), the
   * share of the distance covered at tau (0..1) of the time, a quintic that has these end conditions.  The speed rises and falls smoothly in between (the
   * acceleration never steps, and the speed never overshoots and falls back, as that of a cubic that is made to cover too much ground in too little time does).
   * Where the quintic is not monotone the cubic with the same end speeds stands in.
   */
  function timeLaw(L, T, v0, v1) {
    const p0 = clamp((v0 * T) / Math.max(L, 1e-9), 0, 2.5), p1 = clamp((v1 * T) / Math.max(L, 1e-9), 0, 2.5);
    // h = p0 t + c3 t^3 + c4 t^4 + c5 t^5 with h(1) = 1, h'(1) = p1 and h''(1) = 0
    const r1 = 1 - p0, r2 = p1 - p0, c3 = 10 * r1 - 4 * r2, c4 = -15 * r1 + 7 * r2, c5 = 6 * r1 - 3 * r2;
    const quintic = (t) => p0 * t + c3 * t ** 3 + c4 * t ** 4 + c5 * t ** 5;
    let ok = true;
    for (let i = 0; i <= 40 && ok; i++) { const t = i / 40; if (p0 + 3 * c3 * t * t + 4 * c4 * t ** 3 + 5 * c5 * t ** 4 < -1e-6) ok = false; }
    if (ok) return (tau) => (tau <= 0 ? p0 * tau : tau >= 1 ? 1 + p1 * (tau - 1) : quintic(tau));
    const cubic = (t) => { const t2 = t * t, t3 = t2 * t; return (-2 * t3 + 3 * t2) + (t3 - 2 * t2 + t) * p0 + (t3 - t2) * p1; };
    return (tau) => (tau <= 0 ? p0 * tau : tau >= 1 ? 1 + p1 * (tau - 1) : cubic(tau));
  }
  /** a curve through the given points of Hermite pieces (point, tangent) as a function of distance along it: {length, at(s)} (s beyond its ends goes on in the direction of the end) */
  function arcCurve(pieces) {
    const N = 120, pts = [], cum = [0];
    pieces.forEach(([p0, m0, p1, m1], k) => { for (let i = k === 0 ? 0 : 1; i <= N; i++) pts.push(hermite(p0, m0, p1, m1, i / N)); });
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])));
    const length = cum[cum.length - 1], dirIn = nrm(sub(pts[1], pts[0])), dirOut = nrm(sub(pts[pts.length - 1], pts[pts.length - 2]));
    const at = (s) => {
      if (s <= 0) return add(pts[0], scl(dirIn, s));
      if (s >= length) return add(pts[pts.length - 1], scl(dirOut, s - length));
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
      return lerpV(pts[lo], pts[hi], (s - cum[lo]) / Math.max(cum[hi] - cum[lo], 1e-12));
    };
    return { length, at };
  }
  /**
   * A look-at point that turns without whipping: the direction of the look, as the camera sees it from where it is at each moment, averaged over `sig` seconds (a bell,
   * wider than a swing from one subject to the next, which is made in a few seconds and turns at some thirty or forty degrees a second at its fastest when it is a hundred
   * degrees or more).  The window grows from nothing at the start of the shot, so that the look it takes from the shot before is kept, and goes on past its end.
   */
  function steadyLook(eye, look, seconds, sig) {
    return (u) => {
      const E = eye(u), L = look(u), s = Math.min(sig, (u * seconds) / 2.5);
      if (!(s > 0.02)) return L;
      let sum = [0, 0, 0];
      for (let j = -12; j <= 12; j++) {
        const x = clamp(u + (j / 5) * (s / seconds), 0, 1.4);
        sum = add(sum, scl(nrm(sub(look(x), eye(x))), Math.exp(-0.5 * (j / 5) ** 2)));
      }
      return add(E, scl(nrm(sum), len(sub(L, E))));
    };
  }
  /** a point to go by on a transfer from E0 to E1 (made in `span` seconds from film time x0) that would otherwise pass too close to a body, or null */
  function detourVia(ctx, o, x0, span, E0, E1, subject) {
    let worst = null;
    // (the body that is to be passed is kept further off than the rest: a transfer that goes close by it would have the view whip round it, and the pass is the way to go close)
    const keep = (b) => (subject && b === subject.body ? subject.r : b.clear * 1.9);
    for (let i = 1; i < 24; i++) {
      const s = i / 24, p = lerpV(E0, E1, s), t = ctx.worldTime(o.t0 + x0 + s * span);
      for (const b of ctx.system.bodies) {
        const C = b.pos(t), r = len(sub(p, C)) / keep(b);
        if (!worst || r < worst.r) worst = { r, b, C, s, p, k: keep(b) };
      }
    }
    if (!worst || worst.r >= 1) return null;
    let off = sub(worst.p, worst.C);
    if (len(off) < 1e-9) off = crs(sub(E1, E0), UP);
    const side = len(off) < 1e-9 ? [1, 0, 0] : nrm(off);
    return { via: add(worst.C, scl(side, Math.max(worst.b.clear * 2.1, worst.k * 1.1))), s: worst.s };
  }
  /**
   * The rail of a glancing pass: from where the camera is, a transfer to the start of the line (a smooth curve that arrives at the line's speed and
   * heading, round whatever it would pass too close to), then the line itself at the speed that follows the distance. `d` has
   *   plan(t)            the plan for the closest approach at world time t: {dca, sIn, sOut, ...}
   *   place(plan, t, s)  the eye at world time t, s along the line
   *   unit               the natural speed of the system (frame units a second); uCa the share of the shot before the closest approach
   *   subject            the body that is passed, if it is one the camera must not go close by before the line (a body of the system)
   *   target, subjectAt  the point the camera orbits (as a function of u), and where the roll should lean to
   *   aim(u, E, fov)     the look-at point
   */
  function glance(ctx, o, d) {
    const { seconds, prev } = o, TW = (x) => ctx.worldTime(o.t0 + x), unit = d.unit, k = d.k ?? PASS.k;
    const E0 = eyeOf(prev), V0 = endVelocity(o), L0f = carryLook(ctx, o);
    let tCa = d.uCa * seconds, plan, track, V, tEntry, Ein, chord;
    // the cruise speed at which the transfer and the way in take the time there is before the closest approach (positive while the camera would be late)
    const fit = (v) => {
      track = makeTrack(plan.dca, k, v, plan.sIn, plan.sOut);
      tEntry = Math.max(tCa - track.tIn, 0.6);
      Ein = d.place(plan, TW(tEntry), -plan.sIn);
      chord = len(sub(Ein, E0));
      return (1.3 * chord) / v + track.tIn - tCa;
    };
    for (let it = 0; it < 3; it++) {
      plan = d.plan(TW(tCa));
      V = solveCruise(fit, 0.15 * unit, 1.6 * unit);
      fit(V);
      tCa = clamp(Math.max((1.3 * chord) / V, 1.2) + track.tIn, 0.32 * seconds, 0.78 * seconds);        // (when the speed has hit its limits, the closest approach comes when it comes)
    }
    plan = d.plan(TW(tCa));
    fit(V);
    const lineEye = (x) => d.place(plan, TW(x), track.sOf(x - tCa));
    const Vin = scl(sub(lineEye(tEntry + 0.06), lineEye(tEntry)), 1 / 0.06);
    // (a camera that already stands near the body, as the one that leaves a moon's surface to come back to the moon, has nothing to keep clear of but the body itself)
    const keepOff = d.subject && len(sub(E0, d.subject.pos(TW(0)))) > 0.8 * plan.sIn ? { body: d.subject, r: 0.6 * plan.sIn } : null;
    const detour = detourVia(ctx, o, 0, tEntry, E0, Ein, keepOff), way = sub(Ein, E0);
    const transfer = (x) => {
      if (!detour) return hermite(E0, scl(capTan(V0, tEntry, len(way)), tEntry), Ein, scl(capTan(Vin, tEntry, len(way)), tEntry), clamp(x / tEntry, 0, 1));
      const t1 = detour.s * tEntry, t2 = tEntry - t1, l1 = len(sub(detour.via, E0)), l2 = len(sub(Ein, detour.via)), Vv = scl(nrm(way), Math.max(len(Vin), (1.2 * len(way)) / tEntry));
      return x <= t1 ? hermite(E0, scl(capTan(V0, t1, l1), t1), detour.via, scl(capTan(Vv, t1, l1), t1), clamp(x / t1, 0, 1)) : hermite(detour.via, scl(capTan(Vv, t2, l2), t2), Ein, scl(capTan(Vin, t2, l2), t2), clamp((x - t1) / t2, 0, 1));
    };
    // never lower over the giant than d.floor radii from its centre: a soft push outwards that is nothing further off
    const keepUp = (p, x) => {
      if (!d.floor) return p;
      const C = ctx.system.giant.pos(TW(x)), off = sub(p, C), r = len(off), m = d.floor * ctx.system.giant.radius;
      return r > 1e-9 ? add(C, scl(off, Math.pow(r ** 12 + m ** 12, 1 / 12) / r)) : p;
    };
    // `gentle`: the same way in, flown on the crossings' time law: it leaves at the camera's speed with no jolt and arrives at the line's (only the timing
    // changes: a differently shaped curve could bend one way and back, which reads as a sway)
    let way2 = transfer;
    if (d.gentle) {
      const N = 480, pts = [], cum = [0];
      for (let i = 0; i <= N; i++) pts.push(transfer((i / N) * tEntry));
      for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])));
      const h = timeLaw(cum[N], tEntry, len(V0), len(Vin));
      way2 = (x) => {
        const s = cum[N] * clamp(h(clamp(x / tEntry, 0, 1)), 0, 1);
        let lo = 0, hi = N;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
        return lerpV(pts[lo], pts[hi], (s - cum[lo]) / Math.max(cum[hi] - cum[lo], 1e-12));
      };
    }
    const eye = (u) => { const x = u * seconds; return keepUp(x >= tEntry ? lineEye(x) : way2(x), x); };
    // how much the pass is sweeping the view at a moment, as a share of its peak: the bank follows it
    const sweep = (u) => { const x = u * seconds; if (x < tEntry) return 0; const s = track.sOf(x - tCa), dd = Math.hypot(plan.dca, s); return clamp((track.vOf(s) * plan.dca) / (dd * dd) / k, 0, 1); };
    const fov0 = prev && prev.fov ? prev.fov : ctx.fov, fovEnd = d.fov ?? PASS.fov, fovAt = (u) => mix(fov0, fovEnd, ease(u, 0, 0.45));
    const bank = d.bank ?? PASS.bank;
    // the view follows its subject a little loosely: its direction is the average over a short window, so that a subject that sweeps by close to the camera
    // is not held with the speed it sweeps at (the view turns early and goes on turning a moment after, and the subject drifts in the frame while it passes)
    const uC = tCa / seconds;
    const aimAt = (x) => {
      const E = eye(x), L = rackFocus(E, L0f(x), d.aim(x, E, fovAt(x)), ease(x, d.rackWin ? d.rackWin[0] : 0.04, d.rackWin ? d.rackWin[1] : 0.5));
      return d.after ? rackFocus(E, L, d.after(x, E, fovAt(x)), ease(x, uC + (d.afterWin ? d.afterWin[0] : 0.07), d.afterWin ? d.afterWin[1] : uC + 0.31)) : L;      // (and when it has gone by, to where the camera is going)
    };
    const soft = d.soft ?? 0, settle = d.settle ?? 0;
    // The view keeps its subject as the camera goes by (it sweeps as the subject does, at the rate the pass was made for) and the composition drifts: the look is the
    // direction to the subject turned by an offset (where the subject stands in the frame, and the glance away from it to the giant or a sun), and it is the offset
    // that is averaged over `settle` seconds with a bell. A look that is averaged as a whole is turned by the subject's own sweep as well, and a view that swings to
    // the giant just as the subject sweeps by whips at twice the rate of the pass; averaged this way it never turns faster than the subject does, and the swings of
    // the composition are spread over a few seconds. (The window grows from nothing at the start of the shot, so the look it takes from the shot before is kept.)
    const offsetAt = (x) => {
      const Ex = eye(x), s = nrm(sub(d.subjectAt(x), Ex)), f = nrm(sub(aimAt(x), Ex)), r0 = crs(s, UP), right = len(r0) < 1e-6 ? [1, 0, 0] : nrm(r0), up = crs(right, s);
      const c = dot(f, right), v = dot(f, up), n = Math.hypot(c, v), th = angleBetween(s, f);
      return { s, right, up, tx: n > 1e-9 ? (th * c) / n : 0, ty: n > 1e-9 ? (th * v) / n : 0 };
    };
    const settled = (u, E, L) => {
      const sig = Math.min(settle, (u * seconds) / 2.5);
      if (!(sig > 0.02)) return L;
      let tx = 0, ty = 0, wsum = 0;
      for (let j = -12; j <= 12; j++) {                                  // (a tap every fifth of the bell's width: the composition has swings about a second wide, which a sparser sum would alias)
        const w = Math.exp(-0.5 * (j / 5) ** 2), o2 = offsetAt(clamp(u + (j / 5) * (sig / seconds), 0, 1.4));
        tx += w * o2.tx; ty += w * o2.ty; wsum += w;
      }
      tx /= wsum; ty /= wsum;
      const c = offsetAt(u), th = Math.hypot(tx, ty);
      const f = th < 1e-9 ? c.s : nrm(add(scl(c.s, Math.cos(th)), scl(add(scl(c.right, tx), scl(c.up, ty)), Math.sin(th) / th)));
      return add(E, scl(f, len(sub(L, E))));
    };
    const look = (u) => {
      const E = eye(u), L = aimAt(u);
      if (settle > 0 && d.subjectAt) return settled(u, E, L);
      if (!(soft > 0)) return L;
      let sum = [0, 0, 0];
      for (let j = -2; j <= 2; j++) { const x = clamp(u + (j / 2) * (soft / seconds), 0, 1.4), Ex = eye(x); sum = add(sum, scl(nrm(sub(aimAt(x), Ex)), 3 - Math.abs(j))); }
      return add(E, scl(nrm(sum), len(sub(L, E))));
    };
    // the bank leans towards the side the subject is passed on, all through the pass (one lean, in and out, not one that changes sides with the subject)
    const side = (() => {
      const E = eye(uC), f = nrm(sub(look(uC), E)), r = crs(f, UP), right = len(r) < 1e-6 ? [1, 0, 0] : nrm(r);
      return sign(dot(nrm(sub(d.subjectAt(uC), E)), right));
    })();
    const fn = rail(ctx, o, {
      eye, target: d.target, look,
      fov: fovAt,
      roll: (E, L, u) => {
        const inherit = o.prev && o.prev.roll ? o.prev.roll * (1 - smooth(u / 0.5)) : 0;
        return inherit - bank * sweep(u) * side;
      },
      energy: d.energy, focus: d.focus ? (u) => d.focus(u, uC) : undefined,
    });
    fn.info = { tCa, tEntry, V, plan, track, uCa: uC };
    return fn;
  }

  // Arrival: from deep space to a wide view that holds as many of a giant's moons as the frame can, lit, out from behind the giant; or, in a moon
  // view, to the moon with the giant beside it as the world's time has it at that moment (the world's default view was framed for time 0).
  reg('sysArrival', {
    name: 'Arrival', target: true, fallback: { shot: 'arrival', opts: {} }, seconds: 11,
    build(ctx, rng, o) {
      const { seconds, dir, prev, t0 } = o, sys = ctx.system, S = SYS();
      let c;
      if (sys.view === 'giant') c = o.view === 'transit' ? transitCamera(ctx, bodyOf(ctx, o.moon), clockAt(ctx, o, 1), 9) : composeGiant(ctx, t0 + seconds, dir);
      else {
        const Gc = sys.giant.pos(clockAt(ctx, o, 1)), v = S.frameMoonView(nrm(Gc), Math.asin(clamp(sys.giant.radius / len(Gc), 0, 1)), sys.sunDir, { fov: ctx.fov, aspect: DESIGN_ASPECT, distance: ctx.wide });
        c = { yaw: v ? v.yaw : ctx.yaw0, pitch: v ? v.pitch : ctx.pitch0, dist: ctx.wide, aim: [0, 0, 0] };
      }
      const d0 = prev ? len(eyeOf(prev)) : Math.min(c.dist * 2.5, ctx.M * 0.9), p0 = prev ? prev.pitch : 6 * DEG;
      const L0 = prev ? lookOf(prev) : [0, 0, 0];
      return rail(ctx, o, {
        eye: (u) => scl(v3.fromAzEl(c.yaw + dir * (DRIFT * seconds * (u - 1) + 10 * DEG * (smoother(u) - 1)), mix(p0, c.pitch, smooth(u))), logMix(d0, c.dist, settle(u))),
        look: (u) => lerpV(L0, c.aim, smooth(u)),
        energy: (u) => mix(0.22, 0.5, smooth(u)),
        focus: () => [sys.view === 'giant' ? 'giant' : 'focus'],
      });
    },
  });

  // Orbit: the camera goes on round the main body, leaning a little, with the look-at point settling on its centre. (The plain orbit shot.)
  reg('sysOrbit', {
    name: 'Orbit', fallback: { shot: 'orbit', opts: {} }, seconds: 9,
    build(ctx, rng, o) {
      const fn = SHOTS.orbit.build(ctx, rng, o), prev = o.prev, L0 = prev ? prev.aim : null;
      const g = (u) => ({ ...fn(u), ts: ctx.ts, aim: L0 ? scl(L0, 1 - smooth(u / 0.6)) : null });
      g.focus = () => [ctx.system.focus ? 'focus' : 'giant'];
      return g;
    },
  });

  // Moon pass: leave where the camera is, fly to a moon and go by it on a glancing line (see PASS): the moon grows at one side of the frame with the giant
  // beyond it at the other, sweeps across the frame (and across the giant's disc) as the camera goes by it, and falls astern, the view turning to the
  // giant where the camera is going. In a moon view the moon is the world itself, passed after the low flight with the giant behind and beside it.
  function passShot(label, subjectOf) {
    return {
      name: 'Moon pass', seconds: 22, label,
      build(ctx, rng, o) {
        const sys = ctx.system, B = subjectOf(ctx, o), unit = sys.view === 'giant' ? 1 : sys.scale, W = (u) => clockAt(ctx, o, u);
        return glance(ctx, o, {
          unit, uCa: 0.58, target: (u) => B.pos(W(u)), subject: B,
          plan: (t) => moonPlan(ctx, B, t, unit), place: (plan, t, s) => placeMoon(ctx, plan, t, s), subjectAt: (u) => B.pos(W(u)),
          aim: (u, E, fov) => lookBetween(ctx, E, B, W(u), fov, FOCUS_Y, 0.7), soft: 0.6, settle: PASS_SETTLE,
          after: sys.view === 'giant' ? (u, E, fov) => aimFor(E, sys.giant.pos(W(u)), 0, 0, fov) : null,
          energy: (u) => mix(0.5, 0.78, smooth(u)),
          focus: (u, uC) => (sys.view === 'giant' && ease(u, uC + 0.07, uC + 0.31) > 0.7 ? ['giant'] : ease(u, 0.04, 0.5) < 0.7 ? [...previousFocus(o), B.id] : [B.id]),
        });
      },
    };
  }
  reg('moonPass', passShot((ctx, o) => `Pass · ${nameOf(ctx, o.moon)}`, (ctx, o) => bodyOf(ctx, o.moon)));

  // Moon hop: from a moon the camera leaves on the heading its pass ended on, looking back at it; it goes by the giant, in front of its disc and at an
  // angle to the way it came (the closest approach to the giant is on the arc between the two moons, lifted above their orbit plane, the camera at its
  // fastest there), and comes in to the other moon on the line of the pass that follows, the look-at point crossing the system on the way.
  reg('moonHop', {
    name: 'Moon hop', seconds: 18,
    label: (ctx, o) => `Hop · ${nameOf(ctx, o.from)} to ${nameOf(ctx, o.to)}`,
    build(ctx, rng, o) {
      const { seconds, prev } = o, sys = ctx.system, A = bodyOf(ctx, o.from), B = bodyOf(ctx, o.to), G = sys.giant, n = sys.axial;
      const W = (u) => clockAt(ctx, o, u), E0 = eyeOf(prev), V0 = endVelocity(o), tNext = o.t0 + seconds, L0f = carryLook(ctx, o);
      // the far end of the line the next pass flies (it reads its plan the same way: at its own start plus a delay)
      const planB = o.next ? bestBeauty(ctx, B, ctx.worldTime(tNext + PASS.delay), 1, o.next).plan : moonPlan(ctx, B, ctx.worldTime(tNext + PASS.delay), 1), fB = moonFrame(sys, B, ctx.worldTime(tNext));
      const Eend = hopEntry(ctx, planB, ctx.worldTime(tNext));
      const cruise = clamp(len(V0), 0.35, 0.8), hw = nrm(add(add(scl(fB.u, planB.h[0]), scl(fB.v, planB.h[1])), scl(fB.n, planB.h[2])));
      // (an expedition's hop comes to the line at the crawl the pass after it starts at, the way in being a short one: it slows down into it, where one that comes in fast is braked at the join)
      const arrive = o.next ? HOP_ARRIVE : cruise, Vend = scl(hw, arrive);
      // the closest approach to the giant: on the arc between where the camera is and where it is going, lifted off the plane of the orbits
      const dA = nrm(E0), dB = nrm(Eend), ang = angleBetween(dA, dB);
      let ax = crs(dA, dB);
      ax = len(ax) < 1e-3 ? n : nrm(ax);
      const mid = v3.rotate(dA, ax, ang / 2);
      const pathPlain = (lift, more) => {
        const m = nrm(add(scl(mid, Math.cos(lift)), scl(n, Math.sin(lift)))), rho = clamp(0.9 * Math.min(len(E0), len(Eend)), 3.7, 4.8) + more, K1 = scl(m, rho), T1 = scl(nrm(crs(ax, m)), 1.3 * cruise);
        const l1 = len(sub(K1, E0)), l2 = len(sub(Eend, K1)), tm = seconds * clamp(l1 / (l1 + l2), 0.2, 0.8), t2 = seconds - tm;
        const m0 = scl(capTan(V0, tm, l1), tm), m1a = scl(capTan(T1, tm, l1), tm), m1b = scl(capTan(T1, t2, l2), t2), m2 = scl(capTan(Vend, t2, l2), t2), Vout = scl(m2, 1 / t2);
        return (u) => {
          const x = u * seconds;
          if (x >= seconds) return add(Eend, scl(Vout, x - seconds));
          return x <= tm ? hermite(E0, m0, K1, m1a, x / tm) : hermite(K1, m1b, Eend, m2, (x - tm) / t2);
        };
      };
      const pathSmooth = (lift, more) => {
        const m = nrm(add(scl(mid, Math.cos(lift)), scl(n, Math.sin(lift)))), rho = clamp(0.9 * Math.min(len(E0), len(Eend)), 3.7, 4.8) + more, K1 = scl(m, rho), T1 = nrm(crs(ax, m));
        const l1 = len(sub(K1, E0)), l2 = len(sub(Eend, K1)), d0 = len(V0) > 1e-6 ? nrm(V0) : nrm(sub(K1, E0));
        // The way is a smooth curve (a Hermite spline: the tangent at each point has the length of the chord, its direction that of the camera's velocity as it leaves, of the
        // way over the giant at the closest approach to it, and of the line the next pass flies as the camera comes to it); it is flown as a move with its own time law
        // (see timeLaw), leaving at the speed of the camera and arriving at the cruise speed, with no step in the acceleration: a hop that is made of two cubics that are
        // each given the time their length asks for kicks the camera to several times its speed in a moment, brakes it and kicks it again.
        const curve = arcCurve([[E0, scl(d0, HOP_LEAVE * l1), K1, scl(T1, l1)], [K1, scl(T1, l2), Eend, scl(hw, HOP_LEAVE * l2)]]), h = timeLaw(curve.length, seconds, len(V0), arrive);
        return (u) => {
          const x = u * seconds;
          if (x >= seconds) return add(Eend, scl(Vend, x - seconds));
          return curve.at(curve.length * h(x / seconds));
        };
      };
      const path = o.next ? pathSmooth : pathPlain;      // (the hops of the other tours go on as they were)
      // the way over the giant that keeps clear of the second moon (a camera that goes close by it would have the view whip round it): the usual one, or the other side of the plane, or higher
      let eye = null, far = -1;
      for (const [lift, more] of (o.next ? [[32, 1.4], [-32, 1.4], [22, 1], [-22, 1], [14, 0], [-14, 0]] : [[14, 0], [-14, 0], [24, 1], [-24, 1], [34, 2], [-34, 2]])) {
        const f = path(lift * DEG, more);
        let nearest = Infinity;
        for (let k = 0; k <= 36; k++) { const u = 0.1 + (k / 36) * 0.82; nearest = Math.min(nearest, len(sub(f(u), B.pos(W(u))))); }
        if (nearest > far) { far = nearest; eye = f; }
        if (nearest >= 1.0) break;
      }
      const fov0 = prev && prev.fov ? prev.fov : PASS.fov, fovEnd = o.next ? BEAUTY.fov : PASS.fov, fovAt = (u) => mix(fov0, fovEnd, ease(u, 0, 0.3));
      // how wide the crossing is near its end (0 up to 100 degrees between the giant and the moon, 1 from 140): a wide one turns to the moon quicker, or for a
      // moment neither would be in the picture
      const wide = o.next ? (() => { const E = eye(0.75), t = W(0.75); return clamp((angleBetween(sub(G.pos(t), E), sub(B.pos(t), E)) - 100 * DEG) / (40 * DEG), 0, 1); })() : 0;
      // The pass before ends with its view still turning (towards the giant). The crossing's view starts from a held look-at point, which turns at another rate, and the
      // cross-fade between the two shows the difference as a jump: so the crossing takes the pass's rate of turn and lets it go over about a second.
      const spin = (() => {
        if (!o.next || !o.before) return null;
        const h = 0.05, dt = h / o.beforeSeconds, d = (a, b) => scl(crs(a, b), 1 / (2 * h));   // (rotation vectors of small turns, radians a second)
        const p = (x) => { const s = o.before(x), E = eyeOf(s); return nrm(sub(lookOf(s), E)); };
        const q = (x) => nrm(sub(L0f(x / seconds), eye(x / seconds)));
        const w = sub(d(p(1 - dt), p(1 + dt)), d(q(0), q(2 * h)));
        return len(w) > 1e-6 ? w : null;
      })();
      const LET_GO = 0.9;   // seconds
      const carried = (u) => {
        const E = eye(u), L = L0f(u);
        if (!spin) return L;
        const x = u * seconds, turn = len(spin) * LET_GO * (1 - Math.exp(-x / LET_GO)), r = sub(L, E);
        return add(E, scl(v3.rotate(nrm(r), nrm(spin), turn), len(r)));
      };
      // the view goes from the first moon, looking back, across the giant (which sweeps through the frame as the camera passes it) to the second
      const lookAt = (u) => {
        const E = eye(u), lg = aimFor(E, G.pos(W(u)), 0, 0, fovAt(u)), lb = lookBetween(ctx, E, B, W(u), fovAt(u), FOCUS_Y, 0.7);
        // (an expedition's hop keeps the giant in the picture, rings and all, until the camera is across it, and turns to the moon late and as it comes)
        return o.next ? rackFocus(E, rackFocus(E, carried(u), lg, ease(u, 0, 0.52)), lb, ease(u, 0.64, 0.96 - 0.1 * wide)) : rackFocus(E, rackFocus(E, L0f(u), lg, ease(u, 0, 0.25)), lb, ease(u, 0.3, 0.74));
      };
      return rail(ctx, o, {
        eye, target: (u) => G.pos(W(u)),
        look: o.next ? steadyLook(eye, lookAt, seconds, HOP_STEADY * (1 - 0.3 * wide)) : lookAt,
        fov: fovAt,
        energy: (u) => 0.55 + 0.2 * Math.sin(Math.PI * clamp(u, 0, 1)),
        focus: (u) => (o.next ? (u < 0.58 ? [...previousFocus(o), G.id] : u < 0.82 ? [G.id, B.id] : [B.id]) : (u < 0.4 ? [...previousFocus(o), G.id] : u < 0.62 ? [G.id, B.id] : [B.id])),    // the view crosses the giant, then goes on to the moon
      });
    },
  });

  // ------------------------------------------------------------------------------------------------------ beauty passes
  // A pass of a moon chosen for the picture it makes.  The line of the camera round the moon (on which side, which way it flies, how high above the orbit,
  // how far) is searched, at the moment of the closest approach, for the composition that scores best: the moon on one side with the giant behind it, and
  // either lit (a gibbous face, the giant filling the rest) or a crescent with a sun at its limb or beside the giant, a second sun in the frame where the
  // world has one.  It is the same kind of line as a pass (a straight flight at a looming rate, see PASS), only chosen by its picture.
  const BEAUTY = { fov: 46, share: 0.62, azimuths: 12, elevations: [-8, 8, 22, 36], reach: [3.4, 4.8], sIn: 6.5, sOut: 9 };      // (a line flown 6.5 closest approaches in and 9 out: the moon is big when the hop before it arrives)
  /** the line of a pass from its parameters, in the moon's frame (u outward from the giant, v along its motion, n north): the camera's azimuth round the moon, the way it flies, its height above the orbit, its closest approach in moon radii */
  function linePlan(ctx, B, t, unit, phi, dir, eps, reach) {
    const sys = ctx.system, dca = Math.max(reach * B.radius, 1.3 * B.clear), ce = Math.cos(eps), se = Math.sin(eps);
    const P = [dca * ce * Math.cos(phi), dca * ce * Math.sin(phi), dca * se], h = [-dir * Math.sin(phi), dir * Math.cos(phi), 0];
    let sIn = clamp(BEAUTY.sIn * dca, Math.max(3.5 * dca, 0.9 * unit), 2.6 * unit);
    let sOut = clamp(BEAUTY.sOut * dca, Math.max(4 * dca, 0.8 * unit), 2.2 * unit);
    const D = len(sub(B.pos(t), sys.giant.pos(t))), far = (x) => Math.hypot(D + P[0] + h[0] * x, P[1] + h[1] * x, P[2] + h[2] * x);
    while (sOut > 1.5 * dca && far(sOut) < 2.2 * sys.giant.clear) sOut *= 0.92;
    while (sIn > 1.5 * dca && far(-sIn) < 2.2 * sys.giant.clear) sIn *= 0.92;
    return { kind: 'moon', B, sigma: dir, phi, P, h, dca, sIn, sOut };
  }
  /** where the hop before a beauty pass comes to the line it flies: a good way back along the line from the closest approach (at least 1.8 radii of the giant from a small moon) */
  const hopEntry = (ctx, plan, t) => placeMoon(ctx, plan, t, -Math.max(1.5 * plan.sIn, Math.sqrt(Math.max(0, 3.2 - plan.dca * plan.dca))));
  /**
   * The look-at point of a beauty pass: between the moon and the giant as in any pass; a pass for a sun turns the view towards the star as far as keeps the
   * moon in the frame (the star and the moon each on its own side of the middle).
   */
  function beautyLook(ctx, E, B, t, fov, style, round = 0) {
    const L = lookBetween(ctx, E, B, t, fov, FOCUS_Y, BEAUTY.share), sys = ctx.system;
    if (style !== 'sun' || !sys.sunDir) return L;
    const dm = nrm(sub(L, E)), halfX = Math.atan(Math.tan((fov * DEG) / 2) * DESIGN_ASPECT), sep = angleBetween(dm, sys.sunDir);
    // (the turn towards the star comes in and goes out smoothly with its distance from the moon: a view that jumps would whip)
    // (in the film the corners of this weight are rounded: the view is averaged over samples of it, and each sample that crosses a corner kicks the rate of turn)
    const pos = (x) => (round ? 0.5 * (x + Math.sqrt(x * x + round * round)) : Math.max(x, 0));
    const w = (0.5 - pos(0.5 - pos((sep - 0.6 * halfX) / Math.max(sep, 1e-6)))) * smooth(clamp((sep - 0.35 * halfX) / (0.35 * halfX), 0, 1)) * (1 - smooth(clamp((sep - 1.5 * halfX) / (0.5 * halfX), 0, 1)));
    return w <= 0 ? L : add(E, scl(slerpDir(dm, sys.sunDir, w), len(sub(L, E))));
  }
  const BEAUTY_STYLES = {
    // the moon lit (a gibbous face) with the giant behind it
    lit: { lit: 0.74, spread: 0.22, sun: 0, star: 0.7 },
    // a crescent with the star at its limb or beside the giant
    sun: { lit: 0.24, spread: 0.2, sun: 1, star: 1.5 },
  };
  /** how good the picture of a pass on this line is, at the closest approach at world time t (about 5 for a very good one, below 0 for a poor one) */
  function beautyScore(ctx, plan, t, style) {
    const sys = ctx.system, B = plan.B, st = BEAUTY_STYLES[style] || BEAUTY_STYLES.lit, fov = BEAUTY.fov, A = DESIGN_ASPECT, tanH = Math.tan((fov * DEG) / 2);
    const E = placeMoon(ctx, plan, t, 0), M = B.pos(t), L = beautyLook(ctx, E, B, t, fov, style), f = nrm(sub(L, E));
    const pm = project(E, L, M, fov);
    if (!pm) return -9;
    let s = 0;
    // the moon: inside the frame, not at its edge, about half a half-height across
    const rs = B.radius / (pm.depth * tanH), edge = Math.max(Math.abs(pm.x) / A, Math.abs(pm.y));
    s += (edge < 0.78 ? 1 : -4 * (edge - 0.78)) + 1.2 * Math.exp(-(((rs - 0.5) / 0.3) ** 2));
    // the giant: part of it in the frame, whole disc or a limb
    const G = sys.giant, rg = sub(G.pos(t), E), dG = len(rg), angG = Math.asin(clamp(G.radius / dG, 0, 1)), halfX = Math.atan(tanH * A);
    const sepG = angleBetween(f, nrm(rg));
    s += 1.1 * clamp((halfX - (sepG - angG)) / (0.6 * halfX), 0, 1);
    // the light on the moon, as the camera sees it
    const toE = nrm(sub(E, M)), litNow = 0.5 * (1 + dot(toE, sys.sunDir));
    s += 2.6 * Math.exp(-(((litNow - st.lit) / st.spread) ** 2));
    if (!st.sun) s += 1.4 * (0.5 * (1 + dot(nrm(sub(E, G.pos(t))), sys.sunDir)));         // a lit picture has the giant lit too
    // the suns: in the frame, and where they are in it
    const angM = Math.asin(clamp(B.radius / len(sub(M, E)), 0, 1)), dirM = nrm(sub(M, E)), dirG = nrm(rg);
    let seen = 0;
    for (const [S, weight] of [[sys.sunDir, 1], [sys.sun2Dir, 0.6]]) {
      if (!S) continue;
      const ps = project(E, L, add(E, scl(S, 1e5)), fov);
      if (!ps || Math.abs(ps.x) > 0.97 * A || Math.abs(ps.y) > 0.97) continue;
      seen++;
      const behindGiant = angleBetween(S, dirG) < 0.98 * angG, atLimb = (r) => r > 0.8 && r < 1.5;
      const ratio = angleBetween(S, dirM) / Math.max(angM, 1e-6);
      s += weight * (behindGiant ? 0.5 * st.star : atLimb(ratio) ? 1.25 * st.star : ratio < 0.8 ? 0.2 : st.star);
    }
    if (st.sun && !seen) s -= 3;
    if (seen > 1) s += 0.7;
    // A pass in an expedition is flown on a line that suits the crossings on either side of it.  The camera leaves on the line's own heading, and a hop that has to
    // turn it about to go where it is going turns it in a hairpin, kicking its speed up and braking it: so a line leaves towards the next moon (`hopTo`: where it will
    // be when its pass comes) and is come to from where the pass before leaves, on the heading that one leaves on (`hopFrom`).
    const ht = ctx.hopTo && ctx.hopTo.get(B.id), hf = ctx.hopFrom && ctx.hopFrom.get(B.id);
    if (ht || hf) {
      const fr = moonFrame(sys, B, t), hw = nrm(add(add(scl(fr.u, plan.h[0]), scl(fr.v, plan.h[1])), scl(fr.n, plan.h[2])));
      if (ht) s += 1.6 * clamp(dot(hw, nrm(sub(ht.P, placeMoon(ctx, plan, t, 0.7 * plan.sOut)))) + 0.15, -1, 1);
      if (hf) { const to = nrm(sub(hopEntry(ctx, plan, t), hf.E0)); s += 1.0 * clamp(dot(hf.d0, to) + 0.15, -1, 1) + 0.6 * clamp(dot(hw, to) + 0.15, -1, 1); }
    }
    return s;
  }
  /**
   * the best line of a pass of B at world time t for a style: {plan, score}; cached.  The lines tried are the camera's azimuths round the moon, and for a pass for
   * a sun the directions about the one opposite the star (the moon between the camera and the star, a little to one side: the star at its limb).  `coarse`: a few of
   * them, for the search of the world's clock, which asks for every moment it tries.
   */
  function bestBeauty(ctx, B, t, unit, style = 'lit', coarse = false) {
    const cache = ctx.beautyCache || (ctx.beautyCache = new Map()), key = `${B.id}|${style}|${coarse ? 'c' : 'f'}|${Math.round(t * 4)}`;
    let hit = cache.get(key);
    if (hit) return hit;
    const sys = ctx.system, f = moonFrame(sys, B, t), toMoonFrame = (d) => [dot(d, f.u), dot(d, f.v), dot(d, f.n)];
    const dirs = [];                                  // (phi, eps): where the camera stands round the moon
    const around = (a, steps) => { for (const da of steps[0]) for (const db of steps[1]) { const k = toMoonFrame(v3.rotate(v3.rotate(a, UP, da * DEG), crs(a, UP), db * DEG)); dirs.push([Math.atan2(k[1], k[0]), Math.asin(clamp(k[2], -1, 1))]); } };
    const n = coarse ? 6 : BEAUTY.azimuths, els = coarse ? [8, 28] : BEAUTY.elevations;
    for (let i = 0; i < n; i++) for (const el of els) dirs.push([(i / n) * TAU, el * DEG]);
    if (style === 'sun') around(scl(sys.sunDir, -1), coarse ? [[-30, -12, 12, 30], [0, 18]] : [[-36, -24, -12, 0, 12, 24, 36], [-10, 0, 10, 20]]);
    let best = null;
    for (const [phi, eps] of dirs) for (const dir of [1, -1]) for (const reach of coarse ? [3.4] : BEAUTY.reach) {
      const plan = linePlan(ctx, B, t, unit, phi, dir, eps, reach), score = beautyScore(ctx, plan, t, style);
      if (!best || score > best.score) best = { plan, score };
    }
    cache.set(key, best);
    return best;
  }
  const beautyPlan = (ctx, B, t, unit, style) => bestBeauty(ctx, B, t, unit, style).plan;

  reg('beautyPass', {
    name: 'Beauty pass', seconds: 22,
    label: (ctx, o) => `Pass · ${nameOf(ctx, o.moon)}`,
    build(ctx, rng, o) {
      const sys = ctx.system, B = bodyOf(ctx, o.moon), W = (u) => clockAt(ctx, o, u), style = o.style || 'lit', flight = FLIGHTS[o.flight] || FLIGHTS.pass;
      return glance(ctx, o, {
        unit: 1, uCa: 0.58, k: flight.k, target: (u) => B.pos(W(u)), subject: B, fov: BEAUTY.fov, floor: 1.55, gentle: true,
        plan: (t) => beautyPlan(ctx, B, t, 1, style), place: (plan, t, s) => placeMoon(ctx, plan, t, s), subjectAt: (u) => B.pos(W(u)),
        aim: (u, E, fov) => beautyLook(ctx, E, B, W(u), fov, style, 0.08), soft: 0.6, settle: PASS_SETTLE,
        // (the moon falls astern as the camera leaves it and the view turns, over the whole of the way out, to the giant where it is going: a hop that has to turn the view
        // from a moon behind it to the giant, a hundred degrees or more, in the time it also takes to get away would whip it round)
        after: (u, E, fov) => aimFor(E, sys.giant.pos(W(u)), 0, 0, fov), afterWin: [0.1, 1],
        // (the view turns from where the shot before left it to the moon early: a camera that comes down on the system from above, as the one that leaves the orrery does, would
        // otherwise be looking straight down at the giant as it flies over it, and a view that passes the vertical spins the picture about the axis of the view)
        rackWin: [0, 0.3],
        energy: (u) => mix(0.5, 0.8, smooth(u)),
        focus: (u, uC) => {
          const gone = ease(u, uC + 0.1, 1);     // how far the view has turned on to the giant: on the way it is about both, as a crossing is
          return gone > 0.7 ? [sys.giant.id] : gone > 0.2 ? [B.id, sys.giant.id] : ease(u, 0, 0.3) < 0.7 ? [...previousFocus(o), B.id] : [B.id];
        },
      });
    },
  });

  // Orrery: high above the orbits, turning slowly; the camera rises from where it is to a view that holds the whole system and its swarm.
  reg('orrery', {
    name: 'Orrery', seconds: 20,
    build(ctx, rng, o) {
      const { seconds, dir, prev } = o, sys = ctx.system, G = sys.giant, n = sys.axial, S = sys.sunDir;
      const W = (u) => clockAt(ctx, o, u);
      // How far it backs away: to where the innermost orbit fills the frame (so there are always moons to watch circle), but never past where the second
      // largest of the moons is smaller than about 4.5 pixels in a 640 pixel picture (two worlds, at least, read as discs), and never past 16 radii: beyond
      // that the worlds are dots and the frame reads as empty. (A swarm's inner part is in the frame; its outer edge is not.)
      const th = Math.tan((ctx.fov * DEG) / 2), sizes = sys.moons.map((b) => b.radius).sort((a, b) => b - a), ref = Math.max(0.02, sizes[Math.min(1, sizes.length - 1)]);
      const orbits = sys.moons.map((b) => b.orbit).sort((a, b) => a - b), Rfit = 2.8 * orbits[0];
      const R = clamp(Math.min(Rfit, (2 * ref * (180 / th)) / 4.5, 16), 9, 16);
      const p1 = nrm(sub(S, scl(n, dot(S, n)))), p2 = crs(n, p1);
      const e0 = nrm(sub(eyeOf(prev), G.pos(W(0)))), L0f = carryLook(ctx, o);
      const psi0 = Math.atan2(dot(e0, p2), dot(e0, p1)), eps0 = Math.asin(clamp(dot(e0, n), -1, 1)), R0 = len(sub(eyeOf(prev), G.pos(W(0))));
      const dirIn = (psi, eps) => add(scl(add(scl(p1, Math.cos(psi)), scl(p2, Math.sin(psi))), Math.cos(eps)), scl(n, Math.sin(eps)));
      const TURN = 4.2 * DEG;
      const anchor = (u) => {
        const kR = ease(u, 0, 0.75), kE = ease(u, 0.22, 0.95), psi = psi0 + dir * TURN * u * seconds, eps = mix(eps0, 38 * DEG, kE) + (o.end ?? 11 * DEG) * smooth((u - 0.4) / 0.6);      // (end: how much higher, or lower, it ends)
        return add(G.pos(W(u)), scl(dirIn(psi, eps), logMix(R0, R, kR)));
      };
      const ride = pullBack(ctx, o, 0.3 * R0);
      const eye = (u) => connect(G.pos(W(u)), ride(u), anchor(u), ease(u, 0.12, 0.6), n);
      const turn = (u) => ease(u, 0.2, 0.85);                                                 // the look-at point goes from what it was on to the giant
      return rail(ctx, o, {
        eye,
        target: (u) => G.pos(W(u)),
        look: (u) => rackFocus(eye(u), L0f(u), G.pos(W(u)), turn(u)),
        energy: (u) => mix(0.5, 0.35, smooth(u)),
        focus: (u) => (turn(u) < 0.7 ? [...previousFocus(o), G.id] : [G.id]),                 // it goes on looking at what it was looking at, then (the giant being in the picture) it is the giant
      });
    },
  });

  // Departure: the camera backs away from where it is until the main body is a small bright disc, and the look-at point settles on it.
  reg('sysDeparture', {
    name: 'Departure', seconds: 10,
    build(ctx, rng, o) {
      const { seconds, dir, prev } = o, sys = ctx.system;
      const E0 = eyeOf(prev), L0f = carryLook(ctx, o), d0 = len(E0), e0 = nrm(E0), far = Math.max(ctx.far * 0.9, d0 * 1.9);
      const centre = [0, 0, 0], ride = pullBack(ctx, o, 0.3 * d0);
      const anchor = (u) => scl(nrm(add(e0, scl(v3.cross(UP, e0), dir * 0.1 * smooth(u)))), logMix(d0, far, gather(u)));
      return rail(ctx, o, {
        eye: (u) => connect(centre, ride(u), anchor(u), ease(u, 0.12, 0.6), sys.axial),
        look: (u) => rackFocus(ride(u), L0f(u), centre, ease(u, 0.15, 0.95)),
        energy: (u) => mix(0.4, 0.12, smooth(u)),
        focus: (u) => (u < 0.5 ? [...previousFocus(o), sys.focus ? 'focus' : 'giant'] : [sys.focus ? 'focus' : 'giant']),
      });
    },
  });

  // ------------------------------------------------------------------------------------------------------ transit shots
  /** where the shadow of moon B falls on the giant (a unit vector from the giant's centre, on the star's side), and the way it moves */
  function shadowPoint(sys, B, t) {
    const P = B.pos(t), S = sys.sunDir, along = dot(P, S), pp = sub(P, scl(S, along)), perp = len(pp);
    const k = Math.min(perp, 0.985), dirp = perp > 1e-9 ? scl(pp, 1 / perp) : nrm(crs(S, UP));
    return nrm(add(scl(dirp, k), scl(S, Math.sqrt(1 - k * k))));
  }

  /** the camera that sees a transit best: 40 degrees from the star's direction, on the side the shadow is on, with the disc and the moon in the frame */
  function transitCamera(ctx, B, t, dist) {
    const sys = ctx.system, S = sys.sunDir, q0 = shadowPoint(sys, B, t);
    const c = nrm(add(scl(S, Math.cos(40 * DEG)), scl(nrm(sub(q0, scl(S, dot(q0, S)))), Math.sin(40 * DEG)))), a = angles(c);
    return { yaw: a.yaw, pitch: a.pitch, dist, aim: lerpV([0, 0, 0], B.pos(t), 0.3) };
  }

  /** where the shadow of moon B falls at world time t (a unit vector from the giant's centre) and the way it travels over the cloud tops */
  function shadowState(ctx, B, t) {
    const sys = ctx.system, q0 = shadowPoint(sys, B, t), P = B.pos(t), P2 = B.pos(t + Math.max(0.3 * ctx.rate * ctx.ts, 0.2)), S = sys.sunDir;
    const v = sub(sub(P2, P), scl(S, dot(sub(P2, P), S))), tang = sub(v, scl(q0, dot(v, q0)));
    return { q: q0, m: len(tang) > 1e-12 ? nrm(tang) : nrm(crs(q0, UP)) };
  }
  /** the line of a pass of the giant over the cloud tops beside the shadow of moon B, for the closest approach at world time t: low (`low` of a radius above the clouds), on a heading along the shadow's own */
  function giantPlan(ctx, B, t, dir, low) {
    const { q, m } = shadowState(ctx, B, t), l = nrm(crs(q, m)), g = 14 * DEG * dir, c = nrm(add(scl(q, Math.cos(g)), scl(l, Math.sin(g)))), dca = 1 + low, S = ctx.system.sunDir;
    const tan = nrm(sub(m, scl(c, dot(m, c)))), sIn = 5.4, sOut = 6.5, P = scl(c, dca);
    // along the shadow's way or against it: whichever has the camera come in over the giant's lit side (the line from the lit side to the dark one: the way the star's light falls)
    const lit = (h) => dot(nrm(sub(P, scl(h, sIn))), S) + 0.5 * dot(nrm(add(P, scl(h, sOut))), S);
    return { kind: 'giant', P, h: lit(tan) >= lit(scl(tan, -1)) ? tan : scl(tan, -1), dca, sIn, sOut };
  }

  // Shadow ride: over the limb of the giant at a shallow angle, about a radius over the cloud tops (a giant has no ground to go down to): the camera comes in on a grazing line, ahead of it the shadow
  // of a moon, which it overtakes (it passes beside it at the closest approach and the shadow sweeps across the foreground), then it goes on over the
  // cloud tops and climbs away. The look-at point leads the camera along the line, then holds the shadow as it passes.
  reg('shadowRide', {
    name: 'Shadow ride', seconds: 18,
    label: (ctx, o) => `Shadow of ${nameOf(ctx, o.moon)}`,
    build(ctx, rng, o) {
      const { dir } = o, sys = ctx.system, B = bodyOf(ctx, o.moon), W = (u) => clockAt(ctx, o, u), low = 0.9 * (o.low ?? 1);   // a giant has no ground: the ride goes by about a radius over the cloud tops, not skimming them
      return glance(ctx, o, {
        unit: 1, uCa: 0.55, k: 0.45, target: () => [0, 0, 0],
        plan: (t) => giantPlan(ctx, B, t, dir, low), place: (plan, t, s) => add(plan.P, scl(plan.h, s)), subjectAt: (u) => shadowState(ctx, B, W(u)).q,
        aim: (u, E, fov) => aimFor(E, shadowState(ctx, B, W(u)).q, 0.08, -0.12, fov), soft: 1.6,
        energy: (u) => mix(0.5, 0.85, smooth(u)),
        focus: () => ['giant'],
      });
    },
  });

  // Transit view: the camera rises and backs away until the whole disc is in the frame, with the moon beside it and its shadow on it.
  reg('transitView', {
    name: 'Transit view', seconds: 10,
    label: (ctx, o) => `Transit of ${nameOf(ctx, o.moon)}`,
    build(ctx, rng, o) {
      const { seconds, dir, prev } = o, sys = ctx.system, B = bodyOf(ctx, o.moon), G = sys.giant, S = sys.sunDir;
      const W = (u) => clockAt(ctx, o, u);
      const E0 = eyeOf(prev), L0 = lookOf(prev), V0 = endVelocity(o);
      const reach = Math.max(2.6, B.orbit * 1.25), R = clamp(reach / (Math.tan((ctx.fov * DEG) / 2) * DESIGN_ASPECT * 0.85), 7, 20);
      const c = v3.fromAzEl(transitCamera(ctx, B, W(0), R).yaw, transitCamera(ctx, B, W(0), R).pitch);
      const anchor = (u) => scl(c, logMix(len(E0), R, ease(u, 0.25, 0.97)));
      const eye = (u) => connect([0, 0, 0], add(E0, scl(V0, u * seconds)), anchor(u), ease(u, 0.2, 0.8), sys.axial);
      return rail(ctx, o, {
        eye, target: () => [0, 0, 0],
        // it goes on looking at the shadow as it rises, then lets the disc and the moon take the frame
        look: (u) => { const E = eye(u); return rackFocus(E, aimFor(E, shadowPoint(sys, B, W(u)), 0.08, -0.12, ctx.fov), lerpV([0, 0, 0], B.pos(W(u)), 0.3), ease(u, 0, 0.8)); },
        energy: (u) => mix(0.7, 0.3, smooth(u)),
        focus: () => ['giant'],
      });
    },
  });

  // ------------------------------------------------------------------------------------------------------ moon view shots
  // Eclipse watch: near the moon, on its outer side, with the giant behind it. The moon is locked to the giant, so the camera keeps its place
  // in the moon's own frame: the giant hangs where it is while the star slides behind its limb, goes out, and comes back.
  reg('eclipseWatch', {
    name: 'Eclipse watch', seconds: 30,
    label: () => 'Eclipse',
    build(ctx, rng, o) {
      const { seconds, dir, prev } = o, sys = ctx.system, B = sys.focus;
      const W = (u) => clockAt(ctx, o, u), frame = (u) => moonFrame(sys, B, W(u));
      const L0f = carryLook(ctx, o), E0 = eyeOf(prev), rel0 = coordsIn(frame(0), E0);
      // the camera stands where the arrival left it (the default view puts the giant beside the moon) and moves in a little
      const eye = (u) => offsetIn(frame(u), rel0.d * (1 - 0.2 * smooth(u)), rel0.phi + sign(rel0.phi) * 5 * DEG * smooth(u), rel0.eps);
      return rail(ctx, o, {
        eye, target: () => [0, 0, 0],
        look: (u) => { const E = eye(u); return rackFocus(E, L0f(u), lookBetween(ctx, E, B, W(u), ctx.fov, -0.1, 0.75), ease(u, 0, 0.4)); },
        energy: (u) => mix(0.35, 0.7, Math.sin(Math.PI * clamp(u, 0, 1))),
        focus: () => ['focus'],
      });
    },
  });

  /**
   * A low flight over a moon: the camera keeps `alt` (moon radii from the centre) and moves along the great circle through the point under
   * the giant, from lamA to lamB (the angle from the giant's side of the moon: 90 degrees is the limb, where the giant is on the horizon). It
   * keeps its place in the moon's own frame, so the giant (fixed in a locked moon's sky) is where the angle puts it. The view looks ahead along the
   * surface and a little up (`tilt`, degrees above the horizontal), so the giant climbs through a steady frame.
   */
  function surfaceFlight(ctx, o, d) {
    const { seconds, prev } = o, sys = ctx.system, B = sys.focus, W = (u) => clockAt(ctx, o, u), frame = (u) => moonFrame(sys, B, W(u));
    const E0 = eyeOf(prev), L0f = carryLook(ctx, o), V0 = endVelocity(o), sgn = sign(dot(nrm(E0), frame(0).v));
    const position = (u) => {
      const f = frame(u), lam = sgn * d.lam(u), c = nrm(add(scl(f.u, -Math.cos(lam)), scl(f.v, Math.sin(lam))));
      return scl(nrm(add(c, scl(f.n, Math.sin(d.bank ? d.bank(u) : 0)))), d.alt(u));
    };
    const ride = (u) => add(E0, scl(V0, u * seconds));
    const eye = (u) => connect([0, 0, 0], ride(u), position(u), ease(u, 0, d.settle ?? 0.35), sys.axial);
    const fovAt = d.fov || (() => ctx.fov);
    return rail(ctx, o, {
      eye, target: () => [0, 0, 0],
      look: (u) => {
        const E = eye(u), f = frame(u), c = nrm(E), g = scl(f.u, -1);
        let ahead = sub(g, scl(c, dot(g, c)));
        ahead = len(ahead) > 1e-6 ? nrm(ahead) : f.v;
        const tilt = d.tilt(u) * DEG, ahead0 = nrm(add(scl(ahead, Math.cos(tilt)), scl(c, Math.sin(tilt)))), L = add(E, scl(ahead0, 20));
        return rackFocus(E, L0f(u), d.look ? d.look(u, E, L, f) : L, ease(u, 0, d.settle ?? 0.35));
      },
      roll: (E, L) => {
        const f = nrm(sub(L, E)), p = nrm(E), rightY = nrm(crs(f, UP)), upY = crs(rightY, f), upD = nrm(sub(p, scl(f, dot(p, f))));
        return Math.atan2(-dot(upD, rightY), dot(upD, upY));
      },
      fov: fovAt, energy: d.energy, focus: d.focus,
    });
  }

  /**
   * The composition of the low flight over a moon, from the geometry (all angles in degrees above the camera's horizontal): the camera holds `alt`, so the
   * horizon lies `dip` below the horizontal; the view axis is tilted so that the horizon sits in the lowest part of a wide frame, the moon's dark disc and
   * its air glow a foreground; the giant (a disc of angular radius `rho` in the sky) then climbs through that steady frame from below the horizon, hidden,
   * to `eEnd`, the elevation at which its top reaches the top of the frame, and the flight comes to rest there. A wide frame (60 degrees) and a camera
   * that never tilts away from the horizon are what hold both in the picture.
   */
  function riseGeometry(ctx) {
    const sys = ctx.system, alt = Math.max(1.1, sys.focus.clear * 1.02), dip = Math.acos(1 / alt) / DEG, fov = Math.max(ctx.fov, 60), h = fov / 2;
    const Gc = sys.giant.pos(ctx.worldTime(0)), rho = Math.asin(clamp(sys.giant.radius / len(Gc), 0, 1)) / DEG;   // (the same for the rise and for the pass after it)
    const tilt = 0.7 * h - dip;                                    // the horizon at 15 % of the frame's height, the moon below it
    const eEnd = clamp(tilt + h - 3 - rho, 1, 24), eStart = -rho - 6;
    return { alt, dip, fov, h, rho, tilt, eEnd, eStart, lamStart: (90 - eStart) * DEG, lamEnd: (90 - eEnd) * DEG };
  }

  // Giant rise: low over the moon's limb, flying towards the side that faces the giant; the giant comes up from behind the moon and climbs through a
  // steady frame with the moon's horizon and its air glow below it, and the flight comes to rest with the giant above the limb. (A moon locked to its
  // giant has the giant fixed in its sky: the camera's flight is what raises it.)
  reg('giantRise', {
    name: 'Giant rise', seconds: 22,
    label: () => 'Giant rise',
    build(ctx, rng, o) {
      const g = riseGeometry(ctx);
      return surfaceFlight(ctx, o, {
        lam: (u) => curve(u, [[0, g.lamStart], [1, g.lamEnd]]), alt: () => g.alt, tilt: () => g.tilt,
        fov: (u) => g.fov, energy: (u) => mix(0.45, 0.8, ease(u, 0.2, 1)), focus: () => ['giant'], settle: 0.4,
      });
    },
  });

  // World pass: from the low flight the camera leaves the moon, arcs round it and comes back to go by it on a glancing line (see PASS), the giant behind
  // and beside it. (The moon's neighbours are drawn inside the giant's picture only, so they are kept as the small points they are: the world is the subject.)
  reg('worldPass', passShot((ctx) => `Pass · ${nameOf(ctx, 'focus')}`, (ctx) => ctx.system.focus));

  // ------------------------------------------------------------------------------------------------------ patterns
  /** the common start of a system pattern's `prepare`: whether this world has the system it needs, and if so a film in world space with a constant ts */
  function readySystem(ctx, view, ts) {
    const sys = ctx.system;
    if (!sys || !sys.byId || (view && sys.view !== view)) return null;
    ctx.worldSpace = true;
    ctx.rig = false;           // the star stays where the viewer has it: the moons' orbits and the events are measured against it
    ctx.ts = ts;
    ctx.keepClear = makeKeepClear(ctx);
    return sys;
  }
  const offerMoons = (n, view = 'giant') => (ctx) => !!ctx.system && ctx.system.view === view && ctx.system.moons.filter((b) => b.role === 'moon').length >= n;

  /** the two moons of a tour or a hop, staged: good light on both passes, a hop that spans some distance, a pass that can begin with the moon in front of the giant */
  function stagePair(ctx, info, ix) {
    const sys = ctx.system, A = sys.byId.get(ctx.cast.A), B = sys.byId.get(ctx.cast.B), st = info.starts, ps = info.pace;
    const dur = (i) => (i + 1 < st.length ? st[i + 1] : info.duration) - st[i];
    const tA = st[ix.passA] + 0.55 * dur(ix.passA), tB = st[ix.passB] + 0.55 * dur(ix.passB), tH = st[ix.hop] + 0.5 * dur(ix.hop), tArr = st[ix.arrival] + dur(ix.arrival);
    const lead = ix.orbit >= 0 ? dur(ix.orbit) : 0;
    stage(ctx, info, 1.2 * Math.max(periodOf(A), periodOf(B)), () => {
      const fa = moonFrame(sys, A, ctx.worldTime(tH)), fb = moonFrame(sys, B, ctx.worldTime(tH));
      const sep = angleBetween(fa.u, fb.u) / DEG, c = composeGiant(ctx, tArr, info.dir);
      // where the camera will be when the first pass begins: the arrival's view, turned on by the orbit shot
      const Ep = scl(v3.fromAzEl(c.yaw + info.dir * 3 * DEG * lead, c.pitch), c.dist * (lead ? 0.96 : 1));
      return lightScore(ctx, A, ctx.worldTime(tA)) + lightScore(ctx, B, ctx.worldTime(tB)) + 0.5 * clamp((sep - 20) / 40, -1, 1) * clamp((170 - sep) / 40, -1, 1) + 0.25 * c.score + 1.5 * approachScore(ctx, A, Ep, st[ix.passA]);
    });
  }

  C.PATTERNS.push({
    id: 'systour', name: 'System tour', mood: 'A giant and its moons',
    blurb: 'Arrive at a giant, circle it, fly by one of its moons on a glancing line with the giant behind and beside it, hop across the giant to another, and rise to watch the whole system turn.',
    offer: offerMoons(2),
    prepare(ctx, info) {
      if (!readySystem(ctx, 'giant', 4)) return;
      ctx.cast = castPair(ctx.system);
      if (!info.outline && ctx.cast && ctx.cast.B) stagePair(ctx, info, { arrival: 0, orbit: 1, passA: 2, hop: 3, passB: 4 });
    },
    steps: [step('sysArrival', 11), step('sysOrbit', 9), step('moonPass', 22, { moon: 'A' }), step('moonHop', 18, { from: 'A', to: 'B' }), step('moonPass', 20, { moon: 'B' }), step('orrery', 19)],
  });

  C.PATTERNS.push({
    id: 'moonhop', name: 'Moon hop', mood: 'From moon to moon',
    blurb: 'Fly by one moon on a glancing line, look back at it as the camera leaves, cross in front of the giant at an angle and come in to another.',
    offer: offerMoons(2),
    prepare(ctx, info) {
      if (!readySystem(ctx, 'giant', 4)) return;
      ctx.cast = castPair(ctx.system);
      if (!info.outline && ctx.cast && ctx.cast.B) stagePair(ctx, info, { arrival: 0, orbit: -1, passA: 1, hop: 2, passB: 3 });
    },
    steps: [step('sysArrival', 8), step('moonPass', 22, { moon: 'A' }), step('moonHop', 18, { from: 'A', to: 'B' }), step('moonPass', 20, { moon: 'B' }), step('sysDeparture', 10)],
  });

  C.PATTERNS.push({
    id: 'orrery', name: 'Orrery', mood: 'The system as a machine',
    blurb: 'High above the orbits, the camera turns slowly while time runs fast: the moons circle the giant, and the swarm, where there is one, drifts in points of light. It stays near enough for the worlds to read as discs.',
    offer: (ctx) => !!ctx.system && ctx.system.view === 'giant' && (ctx.system.moons.length >= 2 || (ctx.system.moons.length >= 1 && ctx.system.points.length >= 12)),
    prepare(ctx, info) {
      if (!readySystem(ctx, 'giant', 30)) return;
      ctx.cast = null;
      if (info.outline) return;
      // the star on the camera's side of the view all through: start the clock where the inner moons are well spread
      const sys = ctx.system, inner = sys.moons.slice().sort((a, b) => a.orbit - b.orbit).slice(0, 4);
      stage(ctx, info, 1.1 * periodOf(inner[inner.length - 1]), () => {
        let spread = 0;
        for (let i = 0; i < inner.length; i++) for (let j = i + 1; j < inner.length; j++) spread += Math.abs(Math.sin(angleBetween(moonFrame(sys, inner[i], ctx.worldTime(info.starts[1] + 6)).u, moonFrame(sys, inner[j], ctx.worldTime(info.starts[1] + 6)).u)));
        return spread;
      });
    },
    steps: [step('sysArrival', 8), step('orrery', 50)],
  });

  C.PATTERNS.push({
    id: 'shadowtransit', name: 'Shadow transit', mood: 'A shadow crosses the clouds',
    blurb: 'Come in over the limb of the giant at a shallow angle, about a radius over the cloud tops, and overtake the shadow of a moon as it crosses the disc; then climb away to see the moon, the giant and the shadow together.',
    offer: (ctx) => !!ctx.system && ctx.system.view === 'giant' && !!ctx.system.bestEvent('transit'),
    prepare(ctx, info) {
      const sys = readySystem(ctx, 'giant', 6);
      if (!sys) return;
      const best = sys.bestEvent('transit');
      if (!best) { ctx.worldSpace = false; return; }
      ctx.cast = { T: best.id };
      if (info.outline) return;
      // the clock: the film's time runs at the pace that carries the moon across the disc in about 24 seconds, and starts so that it begins to cross two
      // seconds into the ride: the shadow is on the cloud tops through the ride and through the pull-back, which ends as it leaves the disc
      ctx.ts = clamp(best.dur / (24 * info.pace), 1, 40);
      const tIn = info.starts[1] + 2 * info.pace;
      let ev = sys.nextEvent(best.id, 'transit', ctx.time0, 1.5);
      const speed = ctx.rate * ctx.ts;
      if (info.resume || !ev) return;
      for (let k = 0; k < 6 && ev && speed > 1e-9 && ev.t - speed * tIn < 0; k++) ev = sys.nextEvent(best.id, 'transit', ev.t1 + 1, 1.5);
      if (!ev) return;
      ctx.time0 = speed > 1e-9 ? Math.max(0, ev.t - speed * tIn) : ev.mid;
      ctx.event = ev;
    },
    steps: [step('sysArrival', 8, { view: 'transit', moon: 'T' }), step('shadowRide', 18, { moon: 'T' }), step('transitView', 12, { moon: 'T' })],
  });

  C.PATTERNS.push({
    id: 'eclipse', name: 'Eclipse season', mood: 'The giant covers the star',
    blurb: 'Stay close to the moon while its giant slides across the star: the star meets the limb, goes out, and returns on the far side.',
    offer: (ctx) => !!ctx.system && ctx.system.view === 'moon' && !!ctx.system.bestEvent('eclipse'),
    prepare(ctx, info) {
      const sys = readySystem(ctx, 'moon', 6);
      if (!sys) return;
      const best = sys.bestEvent('eclipse');
      if (!best) { ctx.worldSpace = false; return; }
      ctx.cast = { M: 'focus' };
      if (info.outline) return;
      ctx.ts = clamp(best.dur / (14 * info.pace), 1, 40);
      const speed = ctx.rate * ctx.ts, tIn = info.starts[1] + 6 * info.pace;
      let ev = sys.nextEvent('focus', 'eclipse', ctx.time0, 1.5);
      if (info.resume || !ev) return;
      for (let k = 0; k < 6 && ev && speed > 1e-9 && ev.t - speed * tIn < 0; k++) ev = sys.nextEvent('focus', 'eclipse', ev.t1 + 1, 1.5);
      if (!ev) return;
      ctx.time0 = speed > 1e-9 ? Math.max(0, ev.t - speed * tIn) : ev.mid;
      ctx.event = ev;
    },
    steps: [step('sysArrival', 9), step('eclipseWatch', 30), step('sysDeparture', 9)],
  });

  C.PATTERNS.push({
    id: 'giantrise', name: 'Giant rise', mood: 'The giant over the horizon',
    blurb: 'Fly low over the limb of the moon while its giant rises from behind it, then leave the surface and come back to go by the moon on a glancing line, with the giant behind and beside it.',
    offer: (ctx) => !!ctx.system && ctx.system.view === 'moon' && ctx.system.bodies.some((b) => b.role === 'sibling'),
    prepare(ctx, info) {
      const sys = readySystem(ctx, 'moon', 8);
      if (!sys) return;
      const g = riseGeometry(ctx), sibs = sys.bodies.filter((b) => b.role === 'sibling');
      const window = Math.min(6000, 3 * Math.max(...sibs.map(periodOf), periodOf(sys.focus)));
      ctx.cast = null;
      if (info.outline || info.resume) return;
      const st = info.starts, tR = st[1] + 0.5 * 22 * info.pace, tP = st[2];
      // the moon at a quarter phase from the star while the giant rises (both half lit, the horizon in raking light), and lit and in reach for the pass
      stage(ctx, info, window, () => {
        const f = moonFrame(sys, sys.focus, ctx.worldTime(tR)), beta = angleBetween(f.u, sys.sunDir);
        const fe = moonFrame(sys, sys.focus, ctx.worldTime(tP)), c = nrm(add(scl(fe.u, -Math.cos(g.lamEnd)), scl(fe.v, Math.sin(g.lamEnd))));
        return clamp(1 - Math.abs(beta - 85 * DEG) / (50 * DEG), -1, 1) + lightScore(ctx, sys.focus, ctx.worldTime(tP + 0.55 * 22 * info.pace)) + 1.2 * approachScore(ctx, sys.focus, scl(c, g.alt), tP);
      });
    },
    steps: [step('sysArrival', 8), step('giantRise', 22), step('worldPass', 22)],
  });

  // The plain Flyby of a giant that has moons is a flyby of one of them: the arrival, a glancing pass of the moon worth going close to (the giant behind and
  // beside it, as in the passes of the tours), and a departure. A giant has no ground to go down to, so what the film goes close to is a moon. The Flyby of a
  // moon (and of any world without moons) is the plain one.
  const FLYBY = C.PATTERNS.find((p) => p.id === 'flyby');
  const flybyOfMoon = (ctx) => !!ctx.system && ctx.system.view === 'giant' && ctx.system.moons.some((b) => b.role === 'moon');
  if (FLYBY) {
    FLYBY.stepsFor = (ctx) => (flybyOfMoon(ctx) ? [step('sysArrival', 8), step('moonPass', 24, { moon: 'A' }), step('sysDeparture', 9)] : null);
    FLYBY.prepare = (ctx, info) => {
      if (!flybyOfMoon(ctx)) return;
      const sys = readySystem(ctx, 'giant', 4);
      if (!sys) return;
      ctx.cast = castPair(sys);
      if (info.outline || !ctx.cast) return;
      const A = sys.byId.get(ctx.cast.A), st = info.starts;
      const tA = st[1] + 0.55 * (st[2] - st[1]), tArr = st[1];
      stage(ctx, info, 1.2 * periodOf(A), () => {
        const c = composeGiant(ctx, tArr, info.dir), Ep = scl(v3.fromAzEl(c.yaw, c.pitch), c.dist);
        return lightScore(ctx, A, ctx.worldTime(tA)) + 0.25 * c.score + 1.5 * approachScore(ctx, A, Ep, st[1]);
      });
    };
  }

  // ------------------------------------------------------------------------------------------------------ the HUD goes with the camera
  // The in-picture HUD (src/render/hud.js) is about one body at a time. A film of a giant that goes by one of its moons has the HUD move to that moon while
  // the camera is in its neighbourhood, as a craft's computer takes the nearest body for its reference: the moon's name, type and data, and a telemetry
  // that is the camera's from the moon (altitude above its surface, the point below it, the speed of a circular orbit round it), with its phases (a pass
  // reads LOW ORBIT or CLOSE PASS and PERIAPSIS at the closest approach). Which moon, and from when, is a pure function of the film: the camera's place against
  // the moons' at its time, so a still at any second, or a frame of an offline render, has the HUD it would have in the film.
  const HUD_REACH = 14;            // the camera is "at" a moon when it is within this many of the moon's radii of it
  const HUD_MIN = 1.2;             // seconds: a visit shorter than this is not one (the HUD would flicker over a pass at a distance)
  const HUD_SEEN = 4.5;            // seconds: the world on screen has had its readout (name, type, data) once the film has spent this long on it
  /** the runs of a film in which a moon holds the HUD: [{id, t0, t1}], found by sampling at ten a second */
  function hudRuns(ctx, film) {
    const sys = ctx.system, moons = sys.moons.filter((b) => b.role === 'moon'), dx = 0.1, n = Math.ceil(film.duration / dx), ids = [];
    for (let i = 0; i <= n; i++) {
      const x = Math.min(i * dx, film.duration), t = film.worldTime(x), E = eyeOf(film.at(x));
      let best = null, near = HUD_REACH;
      for (const b of moons) { const d = len(sub(E, b.pos(t))) / b.radius; if (d < near) { near = d; best = b.id; } }
      ids.push(best);
    }
    const runs = [];
    for (let i = 0; i <= n;) {
      let j = i;
      while (j + 1 <= n && ids[j + 1] === ids[i]) j++;
      if (ids[i] && (j - i + 1) * dx >= HUD_MIN) runs.push({ id: ids[i], t0: i * dx, t1: (j + 1) * dx });
      i = j + 1;
    }
    return runs;
  }
  /**
   * the body the HUD is about at film time x: {id, t0, again} for a moon (t0: when the camera came within reach of it), {id: null, t0, again} for the world on
   * screen again after a visit (t0: when the moon was left), or null before any visit and in a moon view, whose own HUD never moves.  A body has its readout
   * once: `again` is true for a moon the film has been at before, and for the world once the film has shown it for HUD_SEEN seconds (before the first visit, or
   * between two, as it does when it begins at a moon).  Like the rest, a pure function of the film.
   */
  function hudSubjectAt(ctx, film, x) {
    const sys = ctx.system;
    if (!sys || sys.view !== 'giant' || !film.worldSpace) return null;
    const runs = film._hudRuns || (film._hudRuns = hudRuns(ctx, film));
    const r = runs.find((q) => x >= q.t0 && x < q.t1);
    if (r) return { id: r.id, t0: r.t0, again: runs.some((q) => q.id === r.id && q.t0 < r.t0) };
    let gone = -1;                         // between visits and after the last: the world on screen again, since the moon was left
    for (let i = 0; i < runs.length; i++) if (runs[i].t1 <= x) gone = i;
    if (gone < 0) return null;
    let seen = false, from = 0;            // the world was on screen for long enough before this gap: its readout has played
    for (let i = 0; i <= gone && !seen; i++) { seen = runs[i].t0 - from >= HUD_SEEN; from = runs[i].t1; }
    return { id: null, t0: runs[gone].t1, again: seen };
  }
  C.hudSubjectAt = hudSubjectAt;
  C.hudRuns = hudRuns;

  /**
   * What the HUD needs to move to a moon (see Hud.setSubject), or null where there is no HUD or no such moon: the moon as a world (a body is the world its
   * surface would be), its data with the facts that belong to a moon of a giant (its orbit and its period round the giant, its day when it is not locked),
   * the units of the film's frame, and where the moon and its rotation are at a frame.
   */
  function hudSubject(ctx, id, since = 0) {
    const sys = ctx.system, S = SYS(), Hud = WS.render && WS.render.Hud;
    if (!sys || !S || !Hud || sys.view !== 'giant') return null;
    const cache = sys.hudSubjects || (sys.hudSubjects = new Map());
    let made = cache.get(id);
    if (made === undefined) {
      made = null;
      const b = sys.byId.get(id);
      try {
        if (b && b.role === 'moon') {
          const km = sys.giantKm, rec = S.worldOfBody(b.record, km), w = rec.world, K = Hud.kit;
          const spec = WS.gen.createSpec(w.typeId, w.seed, S.worldOverrides(rec, sys.spec));
          const c = Hud.describe(spec), periodH = S.periodHours(rec.orbit, km, sys.spec.physical?.massEarth), locked = S.isLocked(rec);
          const row = (key, label, text, unit, value) => ({ key, label: K.caps(label), text, unit, value });
          const days = periodH >= 72;
          const facts = [
            locked ? row('day', 'Day', 'Locked', '', null) : row('day', 'Day', K.nice(rec.spinHours), 'h', rec.spinHours),
            row('orbit', 'Orbit', rec.orbit.toFixed(rec.orbit < 10 ? 1 : 0), 'giant radii', rec.orbit),
            row('period', 'Orbital period', K.nice(days ? periodH / 24 : periodH), days ? 'days' : 'h', days ? periodH / 24 : periodH),
          ];
          const keep = c.rows.filter((r) => !['day', 'year', 'orbit', 'star'].includes(r.key)), head = keep.filter((r) => ['radius', 'mass', 'gravity'].includes(r.key));
          c.rows = [...head, ...facts, ...keep.filter((r) => !head.includes(r))];
          c.overline = K.caps(`Moon of ${sys.name}`);
          c.kmPerUnit = km; c.surfaceRadius = b.radius; c.minDistance = b.radius * 1.08; c.maxDistance = b.radius * 60;     // the frame's unit is the giant's radius
          const rot = S.asV2(b.record, km);
          made = {
            id, content: c, accent: Hud.accentFor(WS.gen.type(spec.typeId)?.swatch),
            at(frame) {
              const t = frame.time || 0, P = b.pos(t), R = S.moonRotation(rot, P, moonFrame(sys, b, t).n, t, sys.clock, periodH);
              return { center: P, rotation: R, invRotation: m3.transpose(R) };
            },
          };
        }
      } catch (e) { WS.reportError?.('hud subject', e); made = null; }
      cache.set(id, made);
    }
    return made ? { ...made, since } : null;
  }
  C.hudSubject = hudSubject;

  // The expedition: the whole system first (the rings, the orbits, the suns), then every living moon of the giant in turn, each passed on the line that makes
  // its picture, and the camera crossing the giant from one to the next.
  /** every moon an expedition can show, innermost first: the worlds and the bodies the giant view draws as spheres (at most eight) */
  const candidateMoons = (sys) => sys.moons.filter((b) => b.role === 'moon').slice().sort((a, b) => a.orbit - b.orbit).slice(0, 8);
  /**
   * the moons an expedition shows unless the viewer chooses: the world moons (at most four), and when there are fewer than three of them the largest bodies to make
   * three; innermost first
   */
  const expeditionMoons = (sys) => {
    const all = candidateMoons(sys), worlds = all.filter((b) => b.kind === 'world').slice(0, 4);
    if (worlds.length >= 3) return worlds;
    const rest = all.filter((b) => !worlds.includes(b)).sort((a, b) => b.radius - a.radius).slice(0, 3 - worlds.length), pick = new Set([...worlds, ...rest]);
    return all.filter((b) => pick.has(b));
  };
  const STYLE_OF = (k) => (k % 2 === 0 ? 'lit' : 'sun');
  /**
   * How a moon is shown in an expedition (the viewer chooses it for each moon): `seconds` is the length of its pass and `k` how fast it sweeps by (radians a second at the
   * closest approach): a brief pass is a glimpse, the usual pass is the picture, and a full flyby is the whole of it, slow, with the approach and the going away.
   */
  const FLIGHTS = {
    brief: { name: 'Brief pass', seconds: 15, k: 0.42 },
    pass: { name: 'Pass', seconds: 22, k: 0.36 },
    flyby: { name: 'Full flyby', seconds: 44, k: 0.2 },
  };
  /** a viewer's plan for an expedition, made safe: {moon id: 'brief' | 'pass' | 'flyby' | 'off'} (a moon that is not in it is as the expedition has it: the usual pass for the moons it shows unless told, left out for the others) */
  const cleanPlan = (plan) => {
    const out = {};
    if (plan && typeof plan === 'object' && !Array.isArray(plan)) for (const [id, f] of Object.entries(plan)) if (/^moon\d+$/.test(id) && (f === 'off' || Object.prototype.hasOwnProperty.call(FLIGHTS, f))) out[id] = f;
    return out;
  };
  /** how a moon is shown by the plan (the expedition's own choice for a moon the plan does not name) */
  const flightOf = (sys, plan, b) => plan[b.id] !== undefined ? plan[b.id] : expeditionMoons(sys).includes(b) ? 'pass' : 'off';
  /** the moons the expedition shows and how: [{B, flight}], innermost first; a plan that leaves them all out is the expedition's own choice */
  function expeditionPlan(ctx) {
    const sys = ctx.system, plan = cleanPlan(ctx.plan), shown = candidateMoons(sys).filter((b) => flightOf(sys, plan, b) !== 'off');
    return shown.length ? shown.map((B) => ({ B, flight: flightOf(sys, plan, B) })) : expeditionMoons(sys).map((B) => ({ B, flight: 'pass' }));
  }
  /** what a viewer can choose among for this world: its moons, innermost first, with the way each is shown now: [{id, name, type, flight}] */
  const planMoons = (ctx) => {
    if (!ctx.system || ctx.system.view !== 'giant') return [];
    const plan = cleanPlan(ctx.plan);
    return candidateMoons(ctx.system).map((B) => ({ id: B.id, name: B.name, type: B.kind === 'world' ? (WS.gen.type(B.record && B.record.world && B.record.world.typeId) || {}).name || '' : 'Body', flight: flightOf(ctx.system, plan, B) }));
  };
  C.PATTERNS.push({
    id: 'expedition', name: 'System expedition', mood: 'A giant, its rings and its living worlds',
    blurb: 'The whole system first: the rings, the orbits and the suns. Then each living moon in turn, passed on the line that makes its picture (lit, with the giant behind it; or a crescent with a sun at its limb or beside the giant), and the camera crossing the giant from one to the next.',
    offer: (ctx) => !!ctx.system && ctx.system.view === 'giant' && candidateMoons(ctx.system).length >= 2,
    stepsFor(ctx) {
      if (!ctx.system || ctx.system.view !== 'giant') return null;
      if (candidateMoons(ctx.system).length < 2) return null;
      const shown = expeditionPlan(ctx), out = [step('sysArrival', 9), step('orrery', 16, { end: -32 * DEG })];      // (the overview ends low: a camera that comes down on the first moon from high above flies over its top, and the horizon swings)
      shown.forEach(({ flight }, k) => {
        // (the first moon is a long way from the orrery: its closest approach comes late, and the view needs the time after it to turn to the giant)
        out.push(step('beautyPass', k === 0 ? Math.max(FLIGHTS[flight].seconds, 22) + 3 : FLIGHTS[flight].seconds, { moon: `M${k}`, style: STYLE_OF(k), flight }));
        if (k + 1 < shown.length) out.push(step('moonHop', 13, { from: `M${k}`, to: `M${k + 1}`, next: STYLE_OF(k + 1), fade: JOIN_FADE }));
      });
      out.push(step('sysDeparture', 10));
      return out;
    },
    steps: [step('sysArrival', 9), step('orrery', 16), step('sysDeparture', 10)],
    prepare(ctx, info) {
      if (!readySystem(ctx, 'giant', 6)) return;
      ctx.cast = Object.fromEntries(expeditionPlan(ctx).map(({ B }, k) => [`M${k}`, B.id]));
      if (info.outline) return;
      // the world's clock: at the film's pace through every pass, and quickening between them (the overview, and each crossing of the giant) so that every moon comes
      // to the place its picture needs (see expeditionClock)
      const st = info.starts, steps = C.PATTERNS.find((p) => p.id === 'expedition').stepsFor(ctx), dur = (i) => (i + 1 < st.length ? st[i + 1] : info.duration) - st[i];
      // (the clock keeps the film's own pace for a third of the length of a pass round its closest approach, and at least 7 seconds: a full flyby is slow all through)
      const passes = steps.map((q, i) => ({ q, i })).filter((x) => x.q.shot === 'beautyPass').map((x) => ({ B: bodyOf(ctx, x.q.opts.moon), style: x.q.opts.style, xc: st[x.i] + 0.58 * dur(x.i), a: Math.max(7, 0.32 * dur(x.i)), room: x.i > 0 ? dur(x.i - 1) : st[x.i] }));
      expeditionClock(ctx, info, passes);
    },
  });

  /**
   * The clock of an expedition.  Each pass has the world time at which its moon makes the best picture (searched forward from the one before, with a
   * slight preference for the soonest); the clock is the smooth curve through them that runs at the film's own pace for `a` seconds either side of every
   * closest approach and quickens in between, in the overview before the first pass and across the giant between two (as fast as 160 times the pace, and
   * never more than most of an orbit of the moon it is going to).  The moons then sweep round the giant in the time-lapse of the crossing, and every pass
   * finds its moon where it was chosen to be.  Installs ctx.worldTime and ctx.time0.
   */
  function expeditionClock(ctx, info, passes) {
    const base = ctx.rate * ctx.ts;
    if (!(base > 1e-9) || !passes.length || info.resume) return;
    const knots = [{ x: 0, T: ctx.time0, m: base }];
    let prev = { x: 0, T: ctx.time0 };
    const times = [];
    for (const p of passes) {
      const a = p.a || 7, minT = prev.T + base * (p.xc - prev.x), room = Math.max(1, p.room - 2 * a), extra = Math.min(160 * ctx.rate * room, 0.9 * periodOf(p.B));
      let best = null;
      for (let j = 0; j <= 63; j++) {
        const e = (j / 63) * extra, score = bestBeauty(ctx, p.B, minT + e, 1, p.style, true).score - 0.15 * (e / Math.max(extra, 1e-9)) + info.rng.range(0, 0.04);
        if (!best || score > best.score) best = { score, T: minT + e };
      }
      knots.push({ x: p.xc - a, T: best.T - base * a, m: base }, { x: p.xc + a, T: best.T + base * a, m: base });
      prev = { x: p.xc, T: best.T };
      times.push(best.T);
    }
    // the lines, one after another: each leaves towards the moon the next pass is of, as it will be then, and comes to where the one before left (see beautyScore)
    ctx.hopTo = new Map(); ctx.hopFrom = new Map();
    passes.forEach((p, idx) => {
      if (idx + 1 < passes.length) ctx.hopTo.set(p.B.id, { P: passes[idx + 1].B.pos(times[idx + 1]) });
      if (idx + 1 >= passes.length) return;
      const plan = bestBeauty(ctx, p.B, times[idx], 1, p.style).plan, fr = moonFrame(ctx.system, p.B, times[idx]);
      ctx.hopFrom.set(passes[idx + 1].B.id, { E0: placeMoon(ctx, plan, times[idx], 0.7 * plan.sOut), d0: nrm(add(add(scl(fr.u, plan.h[0]), scl(fr.v, plan.h[1])), scl(fr.n, plan.h[2]))) });
    });
    knots.push({ x: info.duration, T: prev.T + base * (info.duration - prev.x), m: base });
    const end = knots[knots.length - 1];
    ctx.worldTime = (x) => {
      if (x <= 0) return knots[0].T + base * x;
      if (x >= end.x) return end.T + base * (x - end.x);
      let i = 0;
      while (x > knots[i + 1].x) i++;
      const k0 = knots[i], k1 = knots[i + 1], h = k1.x - k0.x, u = (x - k0.x) / h, u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * k0.T + (u3 - 2 * u2 + u) * h * k0.m + (-2 * u3 + 3 * u2) * k1.T + (u3 - u2) * h * k1.m;
    };
    ctx.time0 = ctx.worldTime(0);
    ctx.clockKnots = knots;
  }

  C.systemModel = systemModel;
  C.system = { legacyStart, transitPosition, framingPenalty, sortMoons, roman, CLEAR, MAX_FEATURED, PASS, step, stage, moonFrame, moonPlan, giantPlan, makeTrack, composeGiant, eyeOf, makeKeepClear, lightScore, castPair, BEAUTY, bestBeauty, beautyScore, linePlan, expeditionClock, expeditionMoons, candidateMoons, expeditionPlan, planMoons, cleanPlan, FLIGHTS };
})();
