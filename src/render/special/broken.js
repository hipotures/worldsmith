// Broken world renderer ('broken' family): a terrestrial planet split into massive drifting chunks.
//
// Geometry is analytic: every chunk is a convex cell (a 3D power diagram) intersected with the planet's shell and
// roughened by a domain warp that both sides of a fracture share. The cells are ray-marched per pixel, so silhouettes
// stay crisp at any zoom, and the same functions drive the shadows, the light escaping from the core and the debris.
//
// Pipeline per frame:  core visibility cube (first hit seen from the centre) -> MSAA pass: chunks + core (ray-marched,
// writes depth), instanced rocks, molten tendrils -> half-resolution gas and dust lit through the rifts -> composite
// over the sky -> embers. The outer surface of the chunks is a real world from WS.gen.terrain.Baker.
// Everything is a pure function of spec + uTime. Uses WS.render.debrisKit (asteroids.js).
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m3, clamp, lerp } = WS.core.math;
  const C = WS.core.color;
  const rngCreate = WS.core.rng.create;
  const Kit = WS.render.debrisKit;

  const NC = 16;          // chunk slots in the shaders
  const NP = 14;          // fracture planes per chunk
  const WORLDS = [['terran', 'Temperate'], ['continental', 'Continental'], ['ocean', 'Ocean'], ['jungle', 'Jungle'],
    ['savannah', 'Savannah'], ['desert', 'Desert'], ['badlands', 'Badlands'], ['arid', 'Arid'], ['tundra', 'Tundra'], ['arctic', 'Arctic'],
    ['barren', 'Barren'], ['ash', 'Ash'], ['metallic', 'Metallic']];
  const GLOWS = {         // incandescence ramps (linear): dim, mid, hot, white
    tectonic: [[0.105, 0.0045, 0.0009], [0.74, 0.07, 0.007], [1.0, 0.36, 0.065], [1.0, 0.84, 0.52]],
    violet: [[0.035, 0.004, 0.12], [0.26, 0.045, 0.78], [0.66, 0.34, 1.0], [0.93, 0.87, 1.0]],
    cyan: [[0.002, 0.045, 0.07], [0.012, 0.40, 0.55], [0.24, 0.88, 0.95], [0.86, 1.0, 1.0]],
    green: [[0.006, 0.055, 0.008], [0.07, 0.48, 0.055], [0.50, 0.97, 0.26], [0.93, 1.0, 0.80]],
    // cooled, blue-grey radiance and a metal core: never bright paint colours, just dim mineral incandescence
    frozen: [[0.003, 0.006, 0.012], [0.018, 0.035, 0.057], [0.09, 0.15, 0.24], [0.34, 0.49, 0.68]],
    // gunmetal that warms through grey to amber; never a white-ice sheen
    metal: [[0.004, 0.004, 0.005], [0.04, 0.035, 0.03], [0.19, 0.135, 0.082], [0.62, 0.45, 0.27]],
  };

  // =================================================================================================================
  // Spec
  // =================================================================================================================
  WS.gen.familyDefaults('broken', (spec) => {
    spec.broken = {
      style: 'cleft', chunks: 8, splinters: 4, separation: 1.0, tumble: 1.0, drift: 1.0, roughness: 1.0,
      innerRadius: 0.57, coreRadius: 0.39, coreIntensity: 1.0, coreTemperature: 3600, glow: 'tectonic',
      fissures: 1.0, tendrils: 1.0, debris: 1.0, dust: 1.0, embers: 1.0, atmosphere: 1.0, clouds: 1.0,
      world: 'terran', worldSeed: 1,
      // art-directed cross-section: crust / mantle / deep strata / white-hot mineral, plus a localised hot spot
      interiorCrust: '#322a24', interiorMantle: '#4a2b1e', interiorDeep: '#712a12', interiorHot: '#ffd9a0', interiorDarkness: 1.0,
      hotspot: [0.2, 0.35, 0.9], hotSize: 0.4, bandStrength: 1.0, plateStrength: 0.5, fissureDepth: 1.0,
      glareColor: '#ffb47a', glareStrength: 1.0, shallowColor: '#5a98a8', steam: 0.6, scatter: 0.05,
    };
    spec.camera = { distance: 4.35, yaw: 0, pitch: 0.18, fov: 35, minDistance: 1.55, maxDistance: 40, surfaceRadius: 1.0 };
  });

  WS.gen.preset('broken', (spec, rng) => {
    const b = spec.broken;
    b.style = rng.weighted([['cleft', 0.42], ['wedge', 0.33], ['sunder', 0.25]]);
    b.chunks = b.style === 'sunder' ? rng.int(9, 12) : rng.int(7, 9);
    b.splinters = rng.int(3, 5);
    // a generic pre-break surface; the seed-walked finalizer in presets/debris.js replaces this with the
    // variant's own geology (the renderer reads the finalised spec.broken.world)
    b.world = rng.weighted([['terran', 30], ['continental', 20], ['desert', 12], ['ocean', 8], ['savannah', 7], ['arid', 5], ['arctic', 6], ['badlands', 5], ['jungle', 4], ['tundra', 3]]);
    b.worldSeed = rng.int(1, 999999);
    b.glow = rng.weighted([['tectonic', 0.84], ['violet', 0.07], ['cyan', 0.05], ['green', 0.04]]);   // the rare ones: weapon scars
    b.coreTemperature = Math.round(rng.range(3300, 4200) / 50) * 50;
    b.coreRadius = Math.round(rng.range(0.37, 0.42) * 100) / 100;
    b.separation = Math.round(rng.range(0.9, 1.12) * 100) / 100;
    spec.camera.pitch = rng.range(0.1, 0.26);
    const side = rng.chance(0.5) ? 1 : -1;
    spec.star.azimuth = side * rng.range(32, 62);
    spec.star.elevation = rng.range(8, 28);
    spec.star.intensity = 1.2;
    spec.display.rotationSpeed = 0.0035;
    spec.display.spin = 0;
    spec.display.axialTilt = rng.range(-0.22, 0.22);
    spec.display.bloom = 1.15;
    spec.sky.nebula = rng.range(0.05, 0.16);
    spec.sky.milkyWay = rng.range(0.2, 0.45);
    spec.sky.tint = b.glow === 'tectonic' ? C.hex('#5d7fb4') : C.hex('#9a7a5a');   // complementary to the glow
  });

  // =================================================================================================================
  // Layout (CPU): seeds of the power diagram, their drift, the cells' planes, secondary cracks, openings, debris
  // =================================================================================================================
  /** rigid motion of a chunk at time t: object = R (rest - c) + centre */
  function chunkPose(ch, b, t) {
    const s1 = Math.sin(t * ch.w1 * b.drift + ch.ph1), s2 = Math.sin(t * ch.w2 * b.drift + ch.ph2);
    const ang = ch.angle * b.tumble * (1 + 0.22 * s1);
    // a slow, uneven breathing of the gap: neighbouring chunks never separate in lockstep
    const k = b.separation * (1 + 0.075 * s2 + 0.045 * Math.sin(ch.ph1 * 1.7 + s1));
    const R = m3.axisAngle(ch.axis, ang);
    // a few pieces sit clear of the body instead of merely cracking its shell
    const scatter = (b.scatter || 0) * (0.55 + 0.45 * Math.sin(ch.ph2 * 2.3));
    const d = v3.len(ch.c) > 1e-3 ? v3.normalize(ch.c) : [0, 1, 0];
    return {
      R,
      center: [ch.c[0] + ch.off[0] * k + d[0] * scatter,
        ch.c[1] + ch.off[1] * k + d[1] * scatter,
        ch.c[2] + ch.off[2] * k + d[2] * scatter],
    };
  }
  const poseForward = (pose, ch, q) => v3.add(m3.apply(pose.R, v3.sub(q, ch.c)), pose.center);
  const poseInverse = (pose, ch, p) => v3.add(m3.apply(m3.transpose(pose.R), v3.sub(p, pose.center)), ch.c);
  function planeMax(ch, q) {
    let d = -10;
    for (const p of ch.planes) d = Math.max(d, q[0] * p[0] + q[1] * p[1] + q[2] * p[2] - p[3]);
    return d;
  }

  function makeSeeds(spec, rng, view, axes) {
    const b = spec.broken;
    const seeds = [];
    const angle = (u, w) => Math.acos(clamp(v3.dot(u, w), -1, 1));
    const jitter = (d, k) => v3.normalize(v3.add(d, v3.scale(rng.unitVector(), k)));
    const add = (dir, r, w, off, tilt, kind) => {
      let axis = v3.cross(dir, rng.unitVector());
      axis = v3.len(axis) < 0.1 ? v3.perp(dir) : v3.normalize(axis);
      const s = { dir, p: v3.scale(dir, r), w, off, axis, angle: tilt * (rng.chance(0.5) ? 1 : -1), kind };
      seeds.push(s);
      return s;
    };
    const poisson = (count, minAng, accept, make) => {
      let a = minAng;
      for (let tries = 0, made = 0; made < count && tries < 6000; tries++) {
        if (tries % 700 === 699) a *= 0.88;
        const d = rng.unitVector();
        if (!accept(d) || seeds.some((s) => s.kind !== 'splinter' && angle(d, s.dir) < a)) continue;
        make(d, made); made++;
      }
    };
    const total = clamp(Math.round(b.chunks), 5, 12);
    const jets = [];
    if (b.style === 'cleft') {
      // one great rift: mirrored seed pairs put a roughly planar break through the middle, facing the camera
      const a = rng.range(0.2, 0.62) * (rng.chance(0.5) ? 1 : -1);
      const m = view(Math.cos(a), Math.sin(a), rng.range(-0.16, 0.16));
      const front = v3.normalize(v3.sub(axes.F, v3.scale(m, v3.dot(axes.F, m))));
      const along = v3.normalize(v3.cross(m, front));
      const pairs = Math.max(2, Math.floor((total - 2) / 2));
      const sep = rng.range(0.15, 0.19);
      const phase = rng.range(-0.22, 0.22);
      for (let k = 0; k < pairs; k++) {
        const phi = phase + (k / pairs) * Math.PI * 2 + rng.range(-0.3, 0.3) * (k ? 1 : 0.3);
        const rim = v3.add(v3.scale(front, Math.cos(phi)), v3.scale(along, Math.sin(phi)));
        const lift = rng.range(0.42, 0.74);
        const r = rng.range(0.76, 0.88), w = rng.range(-0.015, 0.025);
        for (const sg of [1, -1]) {
          const d = v3.normalize(v3.add(v3.scale(rim, Math.cos(lift)), v3.scale(m, sg * Math.sin(lift))));
          const dir = jitter(d, 0.07);
          add(dir, r, w, v3.add(v3.scale(m, sg * sep), v3.scale(dir, rng.range(0.0, 0.095))), rng.range(0.02, 0.11), 'major');
        }
      }
      for (const sg of [1, -1]) {
        const dir = jitter(v3.scale(m, sg), 0.35);
        add(dir, rng.range(0.74, 0.86), rng.range(0.0, 0.04), v3.add(v3.scale(m, sg * sep), v3.scale(dir, rng.range(0.0, 0.04))), rng.range(0.0, 0.06), 'major');
      }
      for (let k = 0; k < b.splinters; k++) {
        const phi = (k % 2 ? 1 : -1) * rng.range(0.15, 2.1) + (k === 0 ? 0.1 : 0);
        const rim = v3.add(v3.scale(front, Math.cos(phi)), v3.scale(along, Math.sin(phi)));
        const dir = v3.normalize(v3.add(rim, v3.scale(m, rng.range(-0.1, 0.1))));
        add(dir, rng.range(0.84, 0.96), -rng.range(0.11, 0.18), v3.scale(dir, rng.range(0.1, 0.27)), rng.range(0.15, 0.55), 'splinter');
      }
      jets.push(front, along, v3.scale(along, -1));
    } else if (b.style === 'wedge') {
      // a continent-sized wedge pulled out of an otherwise nearly intact body
      const side = rng.chance(0.5) ? 1 : -1;
      const e = view(side * rng.range(0.5, 0.72), rng.range(0.08, 0.42), rng.range(0.55, 0.72));
      const pull = view(side * 0.9, rng.range(0.12, 0.5), rng.range(0.1, 0.35));
      const w = add(e, 0.84, 0.07, v3.scale(pull, rng.range(0.34, 0.44)), rng.range(0.16, 0.3), 'wedge');
      w.axis = v3.normalize(v3.cross(e, pull));
      w.angle = rng.range(0.18, 0.34);
      for (let k = 0; k < 2; k++) {
        const t = v3.normalize(v3.cross(e, view(rng.range(-0.3, 0.3), k ? -1 : 1, 0.2)));
        const dir = v3.normalize(v3.add(v3.scale(e, Math.cos(0.85)), v3.scale(t, Math.sin(0.85) * (k ? 1 : -1))));
        add(dir, rng.range(0.8, 0.88), -0.012, v3.add(v3.scale(dir, rng.range(0.1, 0.17)), v3.scale(pull, 0.05)), rng.range(0.06, 0.2), 'major');
      }
      poisson(total - 3, 0.9, (d) => angle(d, e) > 0.95, (d) => {
        add(d, rng.range(0.74, 0.9), rng.range(-0.015, 0.025), v3.scale(d, rng.range(0.02, 0.085)), rng.range(0.0, 0.08), 'major');
      });
      for (let k = 0; k < b.splinters; k++) {
        const dir = jitter(v3.normalize(v3.add(e, v3.scale(pull, 0.35))), 0.55);
        add(dir, rng.range(0.87, 0.97), -rng.range(0.08, 0.14), v3.scale(dir, rng.range(0.16, 0.38)), rng.range(0.2, 0.7), 'splinter');
      }
      jets.push(e);
    } else {
      // general failure: many pieces, rifts everywhere, one or two thrown clear
      poisson(total, 0.9, () => true, (d, i) => {
        const u = rng.next();
        const far = i === 0 || (i === 1 && rng.chance(0.5));
        add(d, rng.range(0.74, 0.9), rng.range(-0.02, 0.028), v3.scale(d, far ? rng.range(0.25, 0.36) : 0.065 + 0.13 * u * u), rng.range(0.015, far ? 0.32 : 0.15), 'major');
      });
      // one dominant chasm: the two sides of a plane facing the viewer part further than the rest
      const a = rng.range(0.25, 0.9) * (rng.chance(0.5) ? 1 : -1);
      const m = view(Math.cos(a), Math.sin(a), rng.range(-0.15, 0.15));
      const split = rng.range(0.06, 0.09);
      for (const s of seeds) s.off = v3.add(s.off, v3.scale(m, split * clamp(v3.dot(s.dir, m) * 4, -1, 1)));
      // turn the first ejected piece toward the upper side of the view so it breaks the silhouette
      const lead = seeds[0];
      const want = view((rng.chance(0.5) ? 1 : -1) * 0.85, rng.range(0.25, 0.6), 0.25);
      let best = lead, bd = -2;
      for (const s of seeds) if (v3.dot(s.dir, want) > bd) { bd = v3.dot(s.dir, want); best = s; }
      if (best !== lead) { const o = best.off, a = best.angle; best.off = v3.scale(best.dir, v3.len(lead.off)); best.angle = lead.angle; lead.off = v3.scale(lead.dir, v3.len(o)); lead.angle = a; }
      for (let k = 0; k < Math.min(b.splinters, 3); k++) {
        const dir = rng.unitVector();
        add(dir, rng.range(0.85, 0.96), -rng.range(0.09, 0.16), v3.scale(dir, rng.range(0.14, 0.3)), rng.range(0.15, 0.5), 'splinter');
      }
    }
    return { seeds: seeds.slice(0, NC), jets };
  }

  /** sample the shell on a grid: which seed owns each point, who is next door, centroids and boundary samples */
  function analyseCells(seeds, rin) {
    const G = 48;
    const cells = seeds.map(() => ({ n: 0, c: [0, 0, 0], surface: 0, pts: [], inner: [], adj: new Map() }));
    const boundary = [];
    let total = 0;
    const p = [0, 0, 0];
    for (let z = 0; z < G; z++) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      p[0] = -1.02 + (2.04 * (x + 0.5)) / G; p[1] = -1.02 + (2.04 * (y + 0.5)) / G; p[2] = -1.02 + (2.04 * (z + 0.5)) / G;
      const r = Math.hypot(p[0], p[1], p[2]);
      if (r > 1.0 || r < rin - 0.03) continue;
      let i = 0, j = -1, di = 1e9, dj = 1e9;
      for (let k = 0; k < seeds.length; k++) {
        const s = seeds[k];
        const d = (p[0] - s.p[0]) ** 2 + (p[1] - s.p[1]) ** 2 + (p[2] - s.p[2]) ** 2 - s.w;
        if (d < di) { dj = di; j = i; di = d; i = k; } else if (d < dj) { dj = d; j = k; }
      }
      total++;
      const cell = cells[i];
      cell.n++; cell.c[0] += p[0]; cell.c[1] += p[1]; cell.c[2] += p[2];
      if (r > 0.95) cell.surface++;
      const q = [p[0], p[1], p[2]];
      cell.pts.push(q);
      if (r < rin + 0.09) cell.inner.push(q);
      if (j >= 0 && dj < 1e8) {
        const a = seeds[i].p, bb = seeds[j].p;
        const face = (dj - di) / (2 * Math.max(1e-3, Math.hypot(a[0] - bb[0], a[1] - bb[1], a[2] - bb[2])));
        if (face < 0.065) cell.adj.set(j, (cell.adj.get(j) || 0) + 1);
        if (face < 0.035) boundary.push({ i, j, p: q });
      }
    }
    return { cells, boundary, total };
  }

  function buildLayout(spec) {
    const b = spec.broken;
    const rng = rngCreate((spec.noiseSeed ^ 0x5b0c8e21) >>> 0);
    const rin = clamp(b.innerRadius, 0.46, 0.68);
    // composition basis: object-space directions of the default camera's right / up / toward-viewer at t = 0
    const R0 = m3.mul(m3.rotZ(spec.display.axialTilt), m3.rotY(spec.display.spin));
    const inv = m3.transpose(R0);
    const camW = v3.fromAzEl(spec.camera.yaw, spec.camera.pitch);
    const rightW = v3.normalize(v3.cross(v3.scale(camW, -1), [0, 1, 0]));
    const upW = v3.cross(rightW, v3.scale(camW, -1));
    const axes = { F: m3.apply(inv, camW), R: m3.apply(inv, rightW), U: m3.apply(inv, upW) };
    const view = (x, y, z) => v3.normalize([axes.R[0] * x + axes.U[0] * y + axes.F[0] * z, axes.R[1] * x + axes.U[1] * y + axes.F[1] * z, axes.R[2] * x + axes.U[2] * y + axes.F[2] * z]);

    const made = makeSeeds(spec, rng.fork('seeds'), view, axes);
    let seeds = made.seeds;
    let an = analyseCells(seeds, rin);
    const keep = seeds.filter((s, i) => an.cells[i].n > an.total * 0.0022);
    if (keep.length !== seeds.length) { seeds = keep; an = analyseCells(seeds, rin); }

    const mr = rng.fork('motion');
    const chunks = seeds.map((s, i) => {
      const cell = an.cells[i];
      const c = cell.n ? v3.scale(cell.c, 1 / cell.n) : s.p;
      let radius = 0;
      for (const q of cell.pts) radius = Math.max(radius, Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]));
      const nb = [...cell.adj.entries()].sort((x, y) => y[1] - x[1]).slice(0, NP).map((e) => e[0]);
      const planes = nb.map((j) => {
        const o = seeds[j];
        const d = v3.sub(o.p, s.p), l = Math.max(1e-4, v3.len(d));
        const k = (v3.dot(o.p, o.p) - v3.dot(s.p, s.p) + s.w - o.w) / (2 * l);
        return [d[0] / l, d[1] / l, d[2] / l, k - 0.0022];
      });
      return {
        seed: s, kind: s.kind, c, radius: radius + 0.045, planes, volume: cell.n / an.total, surface: cell.surface,
        off: s.off, axis: s.axis, angle: s.angle, w1: mr.range(0.025, 0.07), w2: mr.range(0.018, 0.05), ph1: mr.range(0, 6.28), ph2: mr.range(0, 6.28), cell,
      };
    });

    // push apart chunks whose drift would make them interpenetrate
    const unit = { drift: 1, tumble: 1, separation: 1 };
    const pairs = new Map();
    for (const s of an.boundary) {
      const key = s.i * 64 + s.j;
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key).push(s.p);
    }
    for (let it = 0; it < 14; it++) {
      let moved = false;
      const poses = chunks.map((ch) => chunkPose(ch, unit, 0));
      for (const [key, pts] of pairs) {
        const i = Math.floor(key / 64), j = key % 64;
        const A = chunks[i], B = chunks[j];
        const stride = Math.max(1, Math.floor(pts.length / 50));
        let hits = 0, n = 0;
        for (let k = 0; k < pts.length; k += stride) {
          const q = poseInverse(poses[j], B, poseForward(poses[i], A, pts[k]));
          const r = v3.len(q);
          n++;
          if (r < 0.99 && r > rin + 0.02 && planeMax(B, q) < -0.022) hits++;
        }
        if (hits > n * 0.06) {
          moved = true;
          const dir = v3.normalize(v3.sub(poses[i].center, poses[j].center));
          const wa = B.volume / (A.volume + B.volume + 1e-6);
          A.off = v3.add(A.off, v3.scale(dir, 0.016 * (0.25 + 0.75 * wa)));
          B.off = v3.sub(B.off, v3.scale(dir, 0.016 * (0.25 + 0.75 * (1 - wa))));
          A.angle *= 0.9; B.angle *= 0.9;
        }
      }
      if (!moved) break;
    }

    // secondary gorges that split a chunk part of the way (they fade out away from their centre)
    const cr = rng.fork('cracks');
    const crackP = new Float32Array(NC * 2 * 4), crackC = new Float32Array(NC * 2 * 4), crackW = new Float32Array(NC * 2 * 4);
    chunks.forEach((ch, i) => {
      const count = ch.volume > 0.13 ? 2 : ch.volume > 0.05 ? 1 : 0;
      const surf = ch.cell.pts.filter((q) => v3.len(q) > 0.94);
      for (let k = 0; k < 2; k++) {
        const o = (i * 2 + k) * 4;
        crackC[o + 3] = 2;
        if (k >= count || surf.length < 40) continue;
        const u = v3.normalize(surf[cr.int(0, surf.length - 1)]);
        const n = v3.normalize(v3.add(v3.cross(u, cr.unitVector()), v3.scale(cr.unitVector(), 0.12)));
        crackP.set([n[0], n[1], n[2], v3.dot(n, u) * 0.93], o);
        crackC.set([u[0], u[1], u[2], Math.cos(cr.range(0.24, 0.52))], o);
        crackW.set([cr.range(0.007, 0.017), cr.range(0.7, 0.84), 0, 0], o);
      }
    });

    // openings: directions in which the core can see out past every chunk
    const poses0 = chunks.map((ch) => chunkPose(ch, spec.broken, 0));
    const local = chunks.map((ch, i) => ({ o: poseInverse(poses0[i], ch, [0, 0, 0]), M: m3.transpose(poses0[i].R) }));
    const blocked = (u) => chunks.some((ch, i) => {
      const o = local[i].o, d = m3.apply(local[i].M, u);
      const bd = v3.dot(o, d), h = bd * bd - v3.dot(o, o) + 1;
      if (h < 0) return false;
      let t0 = Math.max(rin * 0.9, -bd - Math.sqrt(h)), t1 = -bd + Math.sqrt(h);
      for (const p of ch.planes) {
        const den = d[0] * p[0] + d[1] * p[1] + d[2] * p[2], num = p[3] - (o[0] * p[0] + o[1] * p[1] + o[2] * p[2]);
        if (Math.abs(den) < 1e-6) { if (num < 0) return false; continue; }
        const t = num / den;
        if (den > 0) t1 = Math.min(t1, t); else t0 = Math.max(t0, t);
      }
      return t1 > t0;
    });
    const open = [];
    for (let k = 0; k < 900; k++) {
      const y = 1 - (2 * (k + 0.5)) / 900, q = Math.sqrt(1 - y * y), a = k * 2.399963;
      const u = [q * Math.cos(a), y, q * Math.sin(a)];
      if (!blocked(u)) open.push(u);
    }
    const jets = [];
    let rest = open.slice();
    while (jets.length < 6 && rest.length > 3) {
      let best = rest[0], count = -1;
      for (const u of rest) {
        let n = 0;
        for (const w of rest) if (v3.dot(u, w) > 0.94) n++;
        const facing = n * (1.25 + 0.35 * v3.dot(u, axes.F));
        if (facing > count) { count = facing; best = u; }
      }
      jets.push([best[0], best[1], best[2], clamp(Math.sqrt(count / Math.max(8, open.length * 0.12)), 0.35, 1)]);
      rest = rest.filter((w) => v3.dot(best, w) < 0.8);
    }
    if (!jets.length) for (const u of made.jets) jets.push([u[0], u[1], u[2], 0.5]);

    // molten tendrils from the core to the undersides of the chunks
    const tr = rng.fork('tendrils');
    const strands = [];
    const attachable = chunks.map((ch, i) => ({ ch, i })).filter((x) => x.ch.cell.inner.length > 4);
    for (let k = 0; k < 400 && strands.length < 24 && attachable.length; k++) {
      const { ch, i } = attachable[tr.int(0, attachable.length - 1)];
      const q = ch.cell.inner[tr.int(0, ch.cell.inner.length - 1)];
      const end = poseForward(poses0[i], ch, q);
      const u = v3.normalize(v3.add(v3.normalize(end), v3.scale(tr.unitVector(), 0.42)));
      const len = v3.len(v3.sub(end, v3.scale(u, b.coreRadius)));
      if (len < 0.14 || len > 0.75 || v3.len(end) < b.coreRadius + 0.12) continue;
      if (strands.some((s) => v3.len(v3.sub(s.u, u)) < 0.2)) continue;
      const side = v3.normalize(v3.cross(u, tr.unitVector()));
      strands.push({ chunk: i, q, u, side, r0: tr.range(0.012, 0.03) * (strands.length < 5 ? 1.5 : 1), curl: tr.range(-0.13, 0.13), sag: tr.range(-0.06, 0.1), reach: tr.chance(0.22) ? tr.range(0.55, 0.8) : 1, seed: tr.next() });
    }

    // ... and bridges stretched between faces that were one rock a moment ago
    for (let k = 0; k < 900 && strands.length < 24 + 16 && an.boundary.length; k++) {
      const smp = an.boundary[tr.int(0, an.boundary.length - 1)];
      const A = chunks[smp.i], B = chunks[smp.j];
      const r = v3.len(smp.p);
      if (r < rin + 0.015 || r > 0.86) continue;
      const qa = v3.lerp(smp.p, A.c, 0.06), qb = v3.lerp(smp.p, B.c, 0.06);
      const p0 = poseForward(poses0[smp.i], A, qa), p3 = poseForward(poses0[smp.j], B, qb);
      const len = v3.len(v3.sub(p3, p0));
      if (len < 0.09 || len > 0.5) continue;
      const mid = v3.lerp(p0, p3, 0.5);
      if (strands.some((s) => s.mid && v3.len(v3.sub(s.mid, mid)) < 0.2)) continue;
      const side = v3.normalize(v3.cross(v3.sub(p3, p0), tr.unitVector()));
      strands.push({ bridge: true, a: smp.i, b: smp.j, qa, qb, mid, side, r0: tr.range(0.012, 0.026), curl: tr.range(-0.05, 0.05), sag: tr.range(0.02, 0.09), seed: tr.next() });
    }

    return { chunks, poses0, boundary: an.boundary, jets, strands, crackP, crackC, crackW, rin, axes, open };
  }

  /** instanced rocks: rubble in the rifts, a halo of ejecta, streams through the openings, a few boulders */
  function buildDebris(spec, layout, count) {
    const b = spec.broken;
    const rng = rngCreate((spec.noiseSeed ^ 0x1e7b9a43) >>> 0);
    const { chunks, poses0, boundary, jets, rin } = layout;
    const variants = [0, 1, 2, 3].map(() => []);
    const inside = (p, margin) => chunks.some((ch, i) => {
      const q = poseInverse(poses0[i], ch, p);
      const r = v3.len(q);
      return r < 1 + margin && r > rin - margin && planeMax(ch, q) < margin;
    });
    const push = (q, size, A, B, mix, mode, drift, driftW, tone, heat) => {
      const axis = rng.unitVector();
      variants[rng.int(0, 3)].push([q[0], q[1], q[2], size, A, B, mix, mode, axis[0], axis[1], axis[2], rng.range(-0.14, 0.14) / (1 + size * 40), drift[0], drift[1], drift[2], driftW, tone, heat, rng.range(0, 6.28), 0]);
    };
    const size = (lo, hi) => Math.min(hi, lo * Math.pow(Math.max(rng.next(), 1e-3), -0.5));
    const gauss3 = (s) => [rng.gauss(0, s), rng.gauss(0, s), rng.gauss(0, s)];
    const n = Math.round(count);
    // rubble between neighbouring chunks
    for (let k = 0, made = 0; made < n * 0.5 && k < n * 4 && boundary.length; k++) {
      const s = boundary[rng.int(0, boundary.length - 1)];
      const q = v3.add(s.p, gauss3(0.018));
      const mix = rng.range(0.15, 0.85);
      const jit = gauss3(0.026);
      const p = v3.add(v3.lerp(poseForward(poses0[s.i], chunks[s.i], q), poseForward(poses0[s.j], chunks[s.j], q), mix), jit);
      const sz = size(0.0029, 0.023);
      if (v3.len(p) < b.coreRadius + 0.05 || inside(p, sz * 0.5)) continue;
      push(q, sz, s.i, s.j, mix, 0, jit, 0, rng.next(), rng.range(0, 1));
      made++;
    }
    const jetDir = (spread) => {
      const j = jets.length ? jets[rng.int(0, jets.length - 1)] : [...rng.unitVector(), 1];
      return v3.normalize(v3.add([j[0], j[1], j[2]], gauss3(spread)));
    };
    // halo of ejecta slowly circling the wreck, and streams squirting out of the openings
    for (let k = 0, made = 0; made < n * 0.5 && k < n * 3; k++) {
      const stream = rng.chance(0.55);
      const d = stream ? jetDir(0.13) : rng.chance(0.65) ? jetDir(0.5) : rng.unitVector();
      const u = rng.next();
      const r = stream ? 0.72 + u * u * 1.35 : 1.06 + u * u * 0.8;
      const p = v3.scale(d, r);
      const sz = size(0.0024, stream ? 0.015 : 0.022) * (stream ? 1 - 0.4 * u : 1);
      if (inside(p, sz + 0.012)) continue;
      const axis = v3.normalize(v3.cross(d, rng.unitVector()));
      push(p, sz, 0, 0, 0, 1, axis, rng.range(-0.006, 0.006) * (stream ? 0.35 : 1), rng.next(), rng.next() * (stream ? 1 : 0.4));
      made++;
    }
    // a thinner stream of splinters drawn out between parting faces: it follows the openings, so it reads as
    // material pulled out of the wound rather than a uniform cloud around the planet
    for (let k = 0, made = 0; made < n * 0.16 && k < n && boundary.length; k++) {
      const s = boundary[rng.int(0, boundary.length - 1)];
      const d = jetDir(0.22);
      const along = rng.range(0.02, 0.42);
      const p0 = v3.lerp(poseForward(poses0[s.i], chunks[s.i], s.p), poseForward(poses0[s.j], chunks[s.j], s.p), 0.5);
      const p = v3.add(v3.add(p0, v3.scale(v3.normalize(p0), along)), v3.scale(d, rng.range(0.02, 0.16)));
      const sz = size(0.0022, 0.013) * (1 - 0.45 * along);
      if (v3.len(p) < b.coreRadius + 0.05 || inside(p, sz * 0.6)) continue;
      push(p, sz, 0, 0, 0, 1, d, rng.range(0.004, 0.014) * (1 - 0.5 * along), rng.next(), 0.6 + 0.4 * rng.next());
      made++;
    }
    // boulders and house-sized splinters in the gaps
    for (let k = 0, made = 0; made < 34 && k < 900 && boundary.length; k++) {
      const s = boundary[rng.int(0, boundary.length - 1)];
      const jit = gauss3(0.05);
      const mix = rng.range(0.3, 0.7);
      const p = v3.add(v3.lerp(poseForward(poses0[s.i], chunks[s.i], s.p), poseForward(poses0[s.j], chunks[s.j], s.p), mix), jit);
      const sz = rng.range(0.022, 0.052) * (made < 5 ? 1.5 : 1);
      if (v3.len(p) < b.coreRadius + 0.09 || v3.len(p) > 1.5 || inside(p, sz)) continue;
      push(s.p, sz, s.i, s.j, mix, 0, jit, 0, rng.next(), rng.range(0.2, 1));
      made++;
    }
    // shuffle so that the density slider thins every kind of rock evenly
    for (const list of variants) for (let i = list.length - 1; i > 0; i--) { const j = rng.int(0, i); const t = list[i]; list[i] = list[j]; list[j] = t; }
    return variants;
  }

  /** angular rock: a displaced icosphere cut by a few planes */
  function rockMesh(glu, seed, instances) {
    const rng = rngCreate(seed);
    const ico = Kit.icosphere(2);
    const pos = new Float32Array(ico.positions);
    const cuts = [];
    for (let i = 0; i < 7; i++) cuts.push([...rng.unitVector(), rng.range(0.5, 0.82)]);
    const stretch = [rng.range(0.8, 1.45), rng.range(0.55, 0.95), rng.range(0.7, 1.1)];
    const k1 = rng.unitVector(), k2 = rng.unitVector();
    for (let v = 0; v < pos.length; v += 3) {
      let p = [pos[v], pos[v + 1], pos[v + 2]];
      const f = 1 + 0.22 * Math.sin(v3.dot(p, k1) * 5.1 + 1) + 0.16 * Math.sin(v3.dot(p, k2) * 9.3) + rng.range(-0.09, 0.09);
      p = v3.scale(p, f);
      for (const c of cuts) { const d = p[0] * c[0] + p[1] * c[1] + p[2] * c[2] - c[3]; if (d > 0) p = [p[0] - c[0] * d, p[1] - c[1] * d, p[2] - c[2] * d]; }
      pos[v] = p[0] * stretch[0]; pos[v + 1] = p[1] * stretch[1]; pos[v + 2] = p[2] * stretch[2];
    }
    const data = new Float32Array(instances.flat());
    const gl = glu.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const at = (loc, offset) => ({ loc, buffer: buf, size: 4, stride: 80, offset, divisor: 1 });
    const mesh = glu.mesh({ attributes: [{ loc: 0, data: pos, size: 3 }, at(4, 0), at(5, 16), at(6, 32), at(7, 48), at(8, 64)], indices: new Uint32Array(ico.indices) });
    return { mesh, count: instances.length };
  }

  /** tube parameterised by (s along, angle) for the tendrils */
  function tubeMesh(glu, segments, sides) {
    const pos = new Float32Array((segments + 1) * (sides + 1) * 3), idx = [];
    for (let i = 0; i <= segments; i++) for (let j = 0; j <= sides; j++) pos.set([i / segments, (j / sides) * Math.PI * 2, 0], (i * (sides + 1) + j) * 3);
    for (let i = 0; i < segments; i++) for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j, c = a + sides + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
    return glu.mesh({ attributes: [{ loc: 0, data: pos, size: 3 }], indices: new Uint32Array(idx) });
  }

  // =================================================================================================================
  // Noise volumes
  // =================================================================================================================
  const NOISE_FS = `
#include "hash"
uniform float uSlice, uSize; uniform uint uSeed; uniform int uKind; out vec4 o;
ivec3 wrap3(ivec3 c, int p) { return c - p * ivec3(floor(vec3(c) / float(p))); }
float pgn(vec3 x, int per, uint seed) {
  vec3 p = floor(x), w = x - p; ivec3 i = ivec3(p);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  float v[8];
  for (int k = 0; k < 8; k++) { ivec3 d = ivec3(k & 1, (k >> 1) & 1, (k >> 2) & 1); v[k] = dot(hash3(wrap3(i + d, per), seed) * 2.0 - 1.0, w - vec3(d)); }
  return mix(mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y), mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y), u.z);
}
float fbmP(vec3 p, int base, int oct, float gain, uint seed) {
  float s = 0.0, a = 1.0, n = 0.0;
  for (int k = 0; k < oct; k++) { int f = base << k; s += a * pgn(p * float(f), f, seed + uint(k) * 31u); n += a; a *= gain; }
  return s / n;
}
// x: distance to the cell border, y: cell id, z: F1
vec3 pvor(vec3 x, int per, uint seed) {
  vec3 p = floor(x), f = x - p; ivec3 ip = ivec3(p);
  ivec3 mg = ivec3(0); vec3 mr = vec3(0.0); float md = 64.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 g = ivec3(i, j, k); vec3 r = vec3(g) + hash3(wrap3(ip + g, per), seed) - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  float F1 = sqrt(md); md = 64.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 g = mg + ivec3(i, j, k); vec3 r = vec3(g) + hash3(wrap3(ip + g, per), seed) - f; vec3 d = r - mr;
    if (dot(d, d) > 1e-4) md = min(md, dot(0.5 * (mr + r), normalize(d)));
  }
  return vec3(md, hash3(wrap3(ip + mg, per), seed + 91u).x, F1);
}
void main() {
  vec3 p = vec3(gl_FragCoord.xy / uSize, (uSlice + 0.5) / uSize);
  uint s = uSeed;
  if (uKind == 0) {          // smooth vector noise (domain warp) + a fourth independent fbm
    vec3 v = vec3(fbmP(p, 4, 3, 0.45, s), fbmP(p, 4, 3, 0.45, s + 101u), fbmP(p, 4, 3, 0.45, s + 211u));
    float a = fbmP(p, 6, 4, 0.55, s + 307u);
    o = clamp(vec4(v * 0.95, a * 1.15) + 0.5, 0.0, 1.0);
  } else {                   // rock: crack borders, cell id, ridges, F1
    vec3 w = vec3(fbmP(p, 12, 2, 0.5, s + 401u), fbmP(p, 12, 2, 0.5, s + 503u), fbmP(p, 12, 2, 0.5, s + 601u));
    vec3 v = pvor(p * 6.0 + w * 0.75, 6, s + 701u);
    float ridge = 0.0, amp = 0.62;
    for (int k = 0; k < 3; k++) { int f = 6 << k; float n = 1.0 - abs(pgn(p * float(f), f, s + 809u + uint(k))) * 1.8; n = max(n, 0.0); ridge += amp * n * n; amp *= 0.45; }
    o = vec4(clamp(v.x, 0.0, 1.0), v.y, clamp(ridge, 0.0, 1.0), clamp(v.z * 0.85, 0.0, 1.0));
  }
}`;

  function noiseVolume(ctx, program, size, seed, kind) {
    const { gl, glu } = ctx;
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texStorage3D(gl.TEXTURE_3D, Math.log2(size) + 1, gl.RGBA8, size, size, size);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_3D, null);
    const fbo = gl.createFramebuffer();
    return {
      handle: tex, size,
      slices(from, to) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, size, size);
        glu.resetState();
        program.use().set({ uSize: size, uSeed: seed >>> 0, uKind: kind });
        for (let z = from; z < to; z++) {
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
          program.set({ uSlice: z });
          glu.drawFullscreen();
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      },
      finish() {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_3D, tex);
        gl.generateMipmap(gl.TEXTURE_3D);
        gl.bindTexture(gl.TEXTURE_3D, null);
      },
      dispose() { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); },
    };
  }

  // =================================================================================================================
  // Shared GLSL: chunk geometry
  // =================================================================================================================
  WS.glsl.brkGeom = `
#define BRK_NC ${NC}
#define BRK_NP ${NP}
uniform highp sampler3D uWarpTex, uRockTex;
uniform int uCount;
uniform mat3 uRot[BRK_NC];            // object -> rest
uniform vec4 uTrans[BRK_NC];          // rest = uRot * object + xyz ; w = plane count
uniform vec4 uBound[BRK_NC];          // object-space bounding sphere
uniform vec4 uPlanes[BRK_NC * BRK_NP];
uniform vec4 uCrackP[BRK_NC * 2], uCrackC[BRK_NC * 2], uCrackW[BRK_NC * 2];
uniform vec4 uWarpAmp;                // large, medium, fine warp ; inner radius of the broken shell
uniform vec4 uRockAmp;                // ridges, blocks, ledges ; hull padding

vec3 brkWarp(vec3 p, int lod) {
  vec3 w = (textureLod(uWarpTex, p * 0.43 + vec3(0.17, 0.53, 0.29), 0.0).rgb - 0.5) * uWarpAmp.x;
  w += (textureLod(uWarpTex, p.yzx * 1.31 + vec3(0.61, 0.07, 0.83), 0.0).gbr - 0.5) * uWarpAmp.y;
  if (lod > 1) w += (textureLod(uWarpTex, p.zxy * 4.1 + vec3(0.29, 0.71, 0.11), 0.0).brg - 0.5) * uWarpAmp.z;
  return w;
}
float brkCell(int ci, vec3 q) {
  int base = ci * BRK_NP, n = int(uTrans[ci].w);
  float d = -10.0;
  for (int k = 0; k < BRK_NP; k++) { if (k >= n) break; vec4 pl = uPlanes[base + k]; d = max(d, dot(q, pl.xyz) - pl.w); }
  return d;
}
// ragged detail of the fracture faces: sharp ridges, broken blocks and beds that weather into ledges
float brkRock(vec3 p, float r, int lod) {
  float ridge = textureLod(uRockTex, p * 1.15 + vec3(0.43, 0.11, 0.77), 0.0).b - 0.45;
  float bed = textureLod(uWarpTex, vec3(r * 3.3 + ridge * 0.06, 0.37, 0.61), 0.0).a - 0.5;
  float d = ridge * uRockAmp.x + bed * uRockAmp.z;
  if (lod > 1) {
    vec4 k = textureLod(uRockTex, p.yzx * 4.7 + vec3(0.13, 0.59, 0.31), 0.0);
    d += (k.a - 0.5) * uRockAmp.y + (0.09 - min(k.r, 0.09)) * uRockAmp.y * 6.0;      // blocks split by narrow clefts
  }
  return d;
}
float brkInnerRadius(vec3 p) { return uWarpAmp.w + (textureLod(uWarpTex, p * 1.15 + 0.7, 0.0).a - 0.5) * 0.17; }
// > 0 inside one of the chunk's secondary gorges
float brkCrack(int ci, vec3 p, vec3 q, float r) {
  float c = -1.0;
  for (int k = 0; k < 2; k++) {
    int j = ci * 2 + k;
    vec4 cc = uCrackC[j]; if (cc.w > 1.5) continue;
    float ang = dot(p, cc.xyz) / r;
    if (ang < cc.w) continue;
    vec4 cw = uCrackW[j], pl = uCrackP[j];
    float ext = smoothstep(cc.w, mix(cc.w, 1.0, 0.6), ang) * smoothstep(cw.y, 1.0, r);
    c = max(c, cw.x * ext - abs(dot(q, pl.xyz) - pl.w) - (1.0 - smoothstep(0.0, 0.5, ext)) * 0.09);
  }
  return c;
}
// signed distance (conservative) of chunk ci at the rest-space point p
float brkSDF(int ci, vec3 p, int lod) {
  float r = length(p), outer = r - 1.0;
  if (outer > 0.02) return outer;
  float innerLB = uWarpAmp.w - 0.1 - r;
  if (innerLB > 0.02) return innerLB * 0.7;
  float lb = brkCell(ci, p) - uRockAmp.w;
  if (lb > 0.012) return max(lb * 0.7, outer);
  vec3 q = p + brkWarp(p, lod);
  float cell = brkCell(ci, q) + brkRock(p, r, lod);
  float d = max(max(cell * 0.6, outer), (brkInnerRadius(p) - r) * 0.62);
  return max(d, brkCrack(ci, p, q, r) * 0.6);
}
// the individual terms at a surface point: x fracture face, y outer surface, z inner underside, w gorge
vec4 brkTerms(int ci, vec3 p) {
  float r = length(p);
  vec3 q = p + brkWarp(p, 2);
  return vec4((brkCell(ci, q) + brkRock(p, r, 2)) * 0.6, r - 1.0, (brkInnerRadius(p) - r) * 0.62, brkCrack(ci, p, q, r) * 0.6);
}
// ray (rest space) against the chunk's padded convex hull and the planet sphere
bool brkHull(int ci, vec3 ro, vec3 rd, float pad, float radius, out vec2 span) {
  float b = dot(ro, rd), h = b * b - dot(ro, ro) + radius * radius;
  span = vec2(0.0);
  if (h <= 0.0) return false;
  h = sqrt(h);
  float t0 = max(-b - h, 0.0), t1 = -b + h;
  int base = ci * BRK_NP, n = int(uTrans[ci].w);
  for (int k = 0; k < BRK_NP; k++) {
    if (k >= n) break;
    vec4 pl = uPlanes[base + k];
    float den = dot(rd, pl.xyz), num = pl.w + pad - dot(ro, pl.xyz);
    if (abs(den) < 1e-6) { if (num < 0.0) return false; continue; }
    float t = num / den;
    if (den > 0.0) t1 = min(t1, t); else t0 = max(t0, t);
  }
  span = vec2(t0, t1);
  return t1 > t0;
}
bool brkNear(int ci, vec3 ro, vec3 rd, float tMax, float grow) {
  vec4 s = uBound[ci];
  vec3 oc = s.xyz - ro;
  float t = clamp(dot(oc, rd), 0.0, tMax), r = s.w + grow;
  vec3 d = oc - rd * t;
  return dot(d, d) < r * r;
}
// soft visibility along a ray in object space (k: penumbra sharpness)
float brkShadow(vec3 ro, vec3 rd, float tMax, float k, int self, float bias) {
  float res = 1.0;
  for (int i = 0; i < BRK_NC; i++) {
    if (i >= uCount) break;
    if (!brkNear(i, ro, rd, tMax, 0.0)) continue;
    vec3 o = uRot[i] * ro + uTrans[i].xyz, d = uRot[i] * rd;
    vec2 span;
    if (!brkHull(i, o, d, uRockAmp.w * 0.8, 1.0, span)) continue;
    float t = max(span.x, i == self ? bias : bias * 0.5), te = min(span.y, tMax);
    for (int s = 0; s < BRK_SHADOW_STEPS; s++) {
      if (t >= te) break;
      float h = brkSDF(i, o + d * t, 1);
      res = min(res, k * h / t);
      if (res < 0.02) return 0.0;
      t += clamp(h, 0.008, 0.11);
    }
  }
  return smoothstep(0.0, 1.0, res);
}
`;

  WS.glsl.brkHeat = `
uniform vec3 uHeatC[4];               // dim, mid, hot, white
// incandescence: h ~ 0 dark rock, 0.25 deep red, 0.5 orange, 0.75 yellow, >= 1 white hot (linear HDR)
vec3 brkHeat(float h) {
  h = max(h, 0.0);
  // a long way from black through deep red and orange; white is reserved for the very hottest spot
  vec3 c = h < 0.22 ? uHeatC[0] * (h * 4.5)
    : h < 0.5 ? mix(uHeatC[0], uHeatC[1], (h - 0.22) / 0.28)
    : h < 0.78 ? mix(uHeatC[1], uHeatC[2], (h - 0.5) / 0.28)
    : mix(uHeatC[2], uHeatC[3], smoothstep(0.88, 1.0, h));
  return c * (0.18 + 0.5 * h + 1.6 * h * h * h);
}
`;

  // =================================================================================================================
  // Chunks + core (full screen, ray-marched)
  // =================================================================================================================
  const SCENE_FS = `
#include "frame"
#include "common"
#include "color"
#include "intersect"
#include "pbr"
#include "brkGeom"
#include "brkHeat"
uniform samplerCube uAlbedo, uNormalMap, uMaterial, uSurfEmit, uCloudMap, uHeight;
uniform float uTexSize, uEmitSize, uCloudSize;
uniform vec3 uSunObj;
uniform vec4 uCore;          // radius, intensity, fissures, cloud amount
uniform vec4 uCoreLight;     // rgb, intensity of the light the core throws on the walls
uniform vec4 uAtmo;          // rgb, optical depth of the clinging atmosphere
uniform vec3 uCloudColor, uWaterDeep, uWaterAbsorb;
uniform float uDriftTime;
uniform vec3 uInteriorC[4];           // crust, mantle, deep strata, hot mineral (linear)
uniform vec3 uHotspot;                // object-space direction of the localised white-hot core
uniform vec4 uInterior;               // hot-spot size, band strength, cooled-plate strength, steam
uniform vec4 uInterior2;              // fissure depth, -, -, -
uniform vec4 uGlare;                  // god-ray tint rgb, strength
uniform vec3 uShallow;                // shallow water of the former ocean
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDist;

float lodForSize(float fp, float r, float size) { return max(log2(fp / max(r, 0.3) / (1.5708 / size)), 0.0); }
float lodFor(float fp, float r) { return lodForSize(fp, r, uTexSize); }

// ---- the exposed core ---------------------------------------------------------------------------------------------
vec3 shadeCore(vec3 p, vec3 rd, float fp) {
  vec3 n = normalize(p);
  float tt = uDriftTime * 0.0045;
  vec3 flow = textureLod(uWarpTex, n * 0.55 + vec3(tt, -tt * 0.7, 0.31), 0.0).rgb - 0.5;
  float lodA = max(log2(fp * 128.0 * 1.15), 0.0);
  vec4 a = textureLod(uRockTex, n * 0.62 + flow * 0.34 + vec3(0.0, tt, 0.0), lodA);
  vec4 b = textureLod(uRockTex, n.yzx * 1.9 + flow.zxy * 0.55 - vec3(tt * 1.6, 0.0, 0.0), lodA + 1.6);
  float big = textureLod(uWarpTex, n * 0.7 + flow * 0.4 - tt * 0.4, 0.0).a;
  float lanes = 1.0 - smoothstep(0.0, 0.085, a.r);
  float fine = 1.0 - smoothstep(0.0, 0.06, b.r);
  float raft = smoothstep(0.4, 0.64, big + (a.g - 0.5) * 0.5) * smoothstep(0.035, 0.12, a.r);
  float heat = 0.55 + (big - 0.5) * 0.62 + 0.4 * lanes + 0.13 * fine * (1.0 - raft) - 0.31 * raft;
  heat += (textureLod(uWarpTex, n * 3.1 + flow * 0.8 + tt, 0.0).a - 0.5) * 0.46;
  heat += (textureLod(uWarpTex, n.zxy * 8.5 + flow * 1.2 - tt, max(log2(fp * 128.0 * 8.5), 0.0)).a - 0.5) * 0.2;
  // concentric shell + a localised white-hot core: light falls off away from the point where the mantle is open
  float band = textureLod(uWarpTex, vec3(n.y * 5.5 + flow.y * 0.4, 0.43, 0.71), 0.0).a - 0.5;
  heat += band * 0.34 * uInterior.y - 0.13 * raft * uInterior.z;
  float ang = acos(clamp(dot(n, uHotspot), -1.0, 1.0));
  float spot = exp(-pow(ang / max(uInterior.x, 0.08), 2.0));
  heat = heat * 0.5 + spot * (0.86 - 0.3 * raft);
  float mu = clamp(dot(n, -rd), 0.0, 1.0);
  heat *= 0.7 + 0.34 * sqrt(mu);
  vec3 col = brkHeat(heat) * uCore.y * 0.78;
  col = mix(col, uInteriorC[3] * brkHeat(heat).r * 0.8, spot * 0.3 * uInterior.z);
  return max(col, vec3(0.0));
}

// ---- the world's skin ---------------------------------------------------------------------------------------------
vec3 shadeSurface(vec3 q, vec3 nGeo, vec3 V, vec3 L, float fp, float sunVis, float edge) {
  vec3 dir = normalize(q);
  float lod = lodFor(fp, 1.0), lodE = lodForSize(fp, 1.0, uEmitSize);
  vec4 alb = textureLod(uAlbedo, dir, lod);
  vec4 mat = textureLod(uMaterial, dir, lod);
  vec3 nm = textureLod(uNormalMap, dir, lod).xyz * 2.0 - 1.0;
  vec3 N = normalize(nm + (nGeo - dir) * 1.1);
  float grain = textureLod(uWarpTex, q * 9.0, max(log2(fp * 128.0 * 9.0), 0.0)).a - 0.5;
  vec3 albedo = alb.rgb * (1.0 + grain * 0.3);
  float water = mat.r, ice = mat.g;
  float h = textureLod(uHeight, dir, lod).r;
  // damage that spreads out from the breaks: charred ground, then a network of molten fissures
  float wob = textureLod(uWarpTex, q * 2.7 + 0.31, 0.0).a - 0.5;
  float dist = max(edge + wob * 0.07, 0.0);
  float scorch = 1.0 - smoothstep(0.006, 0.085, dist);
  float wide = exp(-max(edge + wob * 0.05, 0.0) / 0.055);
  float freqA = 3.1, freqB = 8.4;
  vec3 warp = textureLod(uWarpTex, q * 3.4, 0.0).rgb - 0.5;
  float la = max(log2(fp * 128.0 * freqA), 0.0), lb = max(log2(fp * 128.0 * freqB), 0.0);
  float va = textureLod(uRockTex, q * freqA + warp * 0.05, la).r;
  float vb = textureLod(uRockTex, q.zxy * freqB + warp * 0.11, lb).r;
  float patchy = smoothstep(0.34, 0.68, textureLod(uWarpTex, q * 4.3 + 0.57, 0.0).a + wide * 0.12);
  float wa = 0.008 + 0.036 * wide, wb = 0.007 + 0.028 * wide * wide;
  float widthA = max(wa, fp * freqA * 3.2), widthB = max(wb, fp * freqB * 3.2);
  float crackA = (1.0 - smoothstep(0.0, widthA, va)) * (wa / widthA);
  float crackB = (1.0 - smoothstep(0.0, widthB, vb)) * (wb / widthB);
  float province = smoothstep(0.6, 0.74, textureLod(uWarpTex, q * 1.05 + 0.83, 0.0).a);
  float molten = (crackA * smoothstep(0.02, 0.5, wide + province * 0.22) + crackB * wide * wide * 0.85) * (0.25 + 0.75 * patchy);
  vec3 charred = vec3(0.016, 0.0115, 0.009) * (1.0 + grain);
  albedo = mix(albedo, charred, scorch * 0.9);
  water *= 1.0 - smoothstep(0.35, 0.9, scorch);
  float NoLg = dot(dir, L);
  float day = smoothstep(-0.14, 0.2, NoLg);
  vec3 sun = uSunColor * sunVis * smoothstep(-0.06, 0.1, NoLg);
  vec3 skyAmb = uAtmo.rgb * (0.045 * uAtmo.a) * day + vec3(0.0035, 0.0048, 0.0075);
  vec3 col;
  float NoL = max(dot(N, L), 0.0);
  vec3 land = albedo * (sun * NoL + skyAmb);
  if (ice > 0.2) land += pow(max(dot(reflect(-L, N), V), 0.0), 24.0) * sun * ice * 0.18;
  col = land;
  if (water > 0.01) {
    float depth = max(-h, 0.0);
    // shallow shelves let the sea floor and a paler water colour through: no flat blue plastic
    float shelf = 1.0 - smoothstep(0.004, 0.052, depth);
    vec3 trans = exp(-uWaterAbsorb * depth * 2.0);
    vec3 body = mix(uWaterDeep, mix(albedo * 0.68, uShallow, 0.62 * shelf), clamp(trans + shelf * 0.2, 0.0, 1.0));
    float t = uDriftTime * 0.05;
    float lw = max(log2(fp * 128.0 * 14.0), 0.0);
    vec3 wn = textureLod(uWarpTex, q * 14.0 + vec3(t), lw).rgb - 0.5;
    wn += (textureLod(uWarpTex, q.yzx * 41.0 - vec3(t * 1.7), lw + 1.7).rgb - 0.5) * 0.35;
    vec3 Nw = normalize(dir + (nGeo - dir) + wn * 0.11);
    vec3 H = normalize(V + L);
    float NoV = max(dot(Nw, V), 0.03), NoH = saturate(dot(Nw, H)), VoH = saturate(dot(V, H));
    float rough = 0.3 - 0.08 * shelf;
    float F = 0.02 + 0.98 * pow5(1.0 - VoH);
    vec3 glint = sun * D_GGX(NoH, rough) * V_SmithGGX(NoV, max(dot(Nw, L), 0.01), rough) * F * PI * max(dot(Nw, L), 0.0) * 0.55;
    vec3 sea = body * (sun * max(dot(Nw, L), 0.0) + skyAmb * 1.5) + glint + uAtmo.rgb * (0.02 + 0.25 * pow5(1.0 - NoV)) * day * uAtmo.a;
    // water boiling where it meets the hot fracture, with pale steam froth in the chop
    float boil = exp(-max(edge, 0.0) / 0.05) * smoothstep(0.52, 0.78, textureLod(uWarpTex, q * 18.0 + vec3(uDriftTime * 0.09), max(log2(fp * 128.0 * 18.0), 0.0)).a);
    sea = mix(sea, sea * 0.7 + vec3(0.16, 0.20, 0.21), boil * 0.6 * uInterior.w);
    col = mix(col, sea, water);
  }
  col += textureLod(uSurfEmit, dir, lodE).rgb;
  // glow of the fissures and of the heat welling up along the edges
  float heat = 0.36 + 0.3 * wide + 0.16 * (textureLod(uWarpTex, q * 6.0 + uDriftTime * 0.006, 0.0).a - 0.5);
  col += brkHeat(heat) * molten * uCore.z * 1.35;
  col += brkHeat(0.24) * exp(-max(edge, 0.0) / 0.0065) * uCore.z * patchy * (0.12 + 0.55 * saturate(wob + 0.35));
  // light spilling out of the nearby wound
  col += albedo * uCoreLight.rgb * exp(-max(edge, 0.0) / 0.05) * 0.1 * uCore.y;
  return col;
}

// ---- fracture faces: the planet in cross-section --------------------------------------------------------------------
vec3 shadeInterior(int ci, vec3 p, vec3 N, vec3 V, vec3 Lsun, vec3 pObj, vec3 nObj, float fp, float sunVis, float coreVis, float ao, float underside) {
  float r = length(p);
  vec3 dir = p / r;
  float depth = 1.0 - r;
  vec3 wn = textureLod(uWarpTex, p * 2.2 + 0.23, 0.0).rgb - 0.5;
  vec4 blk = textureLod(uRockTex, p * 0.95 + wn * 0.1 + 0.57, 0.0);
  float hw = depth + wn.x * 0.04 + (blk.g - 0.5) * 0.016;        // beds, bent and offset block by block
  float aa = fp * 1.2;
  // sedimentary beds: several tones of the variant's crust, separated by dark partings
  float lodBed = max(log2(fp * 128.0 * 17.0), 0.0);
  float bed = textureLod(uWarpTex, vec3(hw * 17.0, 0.21 + wn.y * 0.04, 0.5), lodBed).a;
  float fineBed = textureLod(uWarpTex, vec3(hw * 54.0, 0.31, 0.77 + wn.z * 0.1), lodBed + 1.6).r;
  vec3 sed = mix(uInteriorC[0] * 1.3, uInteriorC[0] * 0.34, smoothstep(0.38, 0.62, bed));
  sed = mix(sed, uInteriorC[0] * 1.95 + uInteriorC[3] * 0.05, smoothstep(0.64, 0.78, fineBed));
  sed = mix(sed, uInteriorC[2] * 1.1, smoothstep(0.66, 0.82, textureLod(uWarpTex, vec3(hw * 29.0, 0.7, 0.2), lodBed + 0.8).g));
  // crystalline basement, lower crust and mantle, all keyed to the same geology
  float speck = textureLod(uRockTex, p * 17.0, max(log2(fp * 128.0 * 17.0), 0.0)).g;
  float fold = textureLod(uWarpTex, vec3(p.x * 3.0, hw * 21.0 + wn.y * 1.2, p.z * 3.0), max(log2(fp * 128.0 * 21.0), 0.0)).g;
  vec3 basement = mix(uInteriorC[0] * 0.55, uInteriorC[1] * 1.25, smoothstep(0.42, 0.66, fold)) * (0.72 + 0.62 * speck);
  vec3 basalt = uInteriorC[0] * 0.3 * (0.7 + 0.7 * blk.g);
  vec3 mantle = mix(uInteriorC[1] * 0.8, uInteriorC[2], smoothstep(0.2, 0.34, hw)) * (0.65 + 0.8 * speck);
  vec3 albedo = sed * (0.8 + 0.45 * speck);
  albedo = mix(albedo, basement, smoothstep(0.036 - aa, 0.036 + aa + 0.004, hw));
  albedo = mix(albedo, basalt, smoothstep(0.086 - aa, 0.098 + aa, hw));
  albedo = mix(albedo, mantle, smoothstep(0.132, 0.15 + aa, hw));
  // concentric strata: varves in the crust, wider mantle bands deeper down, bent by the flow
  float varve = sin(hw * 118.0 + (bed - 0.5) * 9.0 + (fold - 0.5) * 5.0) * 0.5 + 0.5;
  float mantleBand = sin(hw * 34.0 + (fold - 0.5) * 4.0) * 0.5 + 0.5;
  albedo *= 1.0 + ((varve - 0.5) * 0.3 + (mantleBand - 0.5) * 0.45 * smoothstep(0.1, 0.22, hw)) * uInterior.y;
  albedo *= 1.0 - 0.55 * exp(-sqf((hw - 0.036) / (0.0022 + aa * 0.5))) - 0.5 * exp(-sqf((hw - 0.088) / (0.003 + aa * 0.5)));
  albedo += uInteriorC[1] * 1.7 * exp(-sqf((hw - 0.139) / (0.0028 + aa * 0.5)));
  // joints
  float joint = textureLod(uRockTex, p * 4.3 + wn * 0.3, max(log2(fp * 128.0 * 4.3), 0.0)).r;
  albedo *= 0.62 + 0.38 * smoothstep(0.0, 0.05 + fp * 12.0, joint);
  // the wall fades into dead crust as it rises to the surface, and recesses fall into their own shadow
  float crustDark = 1.0 - smoothstep(0.0, 0.065, hw);
  float recess = smoothstep(0.28, 0.8, blk.a * 0.55 + (1.0 - joint) * 0.45 + (1.0 - ao) * 0.55);
  albedo *= (1.0 - 0.72 * crustDark) * (1.0 - 0.5 * recess) * (0.4 + 0.6 * ao);

  // heat: rises with depth; magma threads through a hierarchy of cracks that thins out toward the surface
  float tt = uDriftTime * 0.0035;
  vec3 sink = dir * tt;
  float f1 = 1.9, f2 = 5.6, f3 = 15.0;
  float v1 = textureLod(uRockTex, p * f1 + wn * 0.07 - sink * 0.4, max(log2(fp * 128.0 * f1), 0.0)).r;
  float v2 = textureLod(uRockTex, p.yzx * f2 + wn * 0.13 - sink.yzx, max(log2(fp * 128.0 * f2), 0.0)).r;
  float v3_ = textureLod(uRockTex, p.zxy * f3 + wn * 0.25, max(log2(fp * 128.0 * f3), 0.0)).r;
  float deep = smoothstep(0.075, 0.4, hw);
  float fis = max(uInterior2.x, 0.05);
  float w1 = 0.006 + 0.058 * deep * fis, w2 = 0.005 + 0.046 * deep * deep * fis, w3 = 0.035 * deep * deep * fis;
  float W1 = max(w1, fp * f1 * 3.0), W2 = max(w2, fp * f2 * 3.0), W3 = max(w3, fp * f3 * 3.0);
  float c1 = (1.0 - smoothstep(0.0, W1, v1)) * sqrt(w1 / W1);
  float c2 = (1.0 - smoothstep(0.0, W2, v2)) * (w2 / W2);
  float c3 = (1.0 - smoothstep(0.0, W3, v3_)) * (w3 / max(W3, 1e-4));
  float pool = textureLod(uWarpTex, p * 2.9 - sink * 1.5 + 0.4, 0.0).a;
  float hot = deep * deep * (0.12 + 0.55 * smoothstep(0.4, 0.78, pool));
  float vein = c1 * smoothstep(0.03, 0.17, hw) + c2 * smoothstep(0.09, 0.27, hw) * 0.8 + c3 * smoothstep(0.19, 0.38, hw) * 0.55;
  float heat = hot * 0.6 + vein * (0.24 + 0.4 * deep);
  heat += smoothstep(0.27, 0.43, hw) * (0.15 + 0.22 * smoothstep(0.35, 0.7, pool));
  heat = mix(heat, 0.3 + 0.3 * smoothstep(0.38, 0.72, pool) + 0.26 * max(c1, c2), underside);
  // cooled crust plates: dark rafts that have stopped incandescing, broken by the hotter seams
  float cooled = smoothstep(0.16, 0.36, hw) * smoothstep(0.48, 0.76, blk.b + (pool - 0.5) * 0.4) * uInterior.z;
  albedo = mix(albedo, uInteriorC[0] * 0.2, cooled * 0.8);
  heat *= (1.0 - 0.88 * cooled) * (1.0 - 0.55 * recess) * (0.1 + 0.9 * smoothstep(0.0, 0.055, hw));
  // the white-hot spot is local: its glow dies away across the rest of the exposed interior
  float spot = exp(-sqf(acos(clamp(dot(normalize(pObj), uHotspot), -1.0, 1.0)) / max(uInterior.x, 0.08)));
  heat += spot * smoothstep(0.1, 0.34, hw) * 0.9;
  vec3 emit = brkHeat(heat) * step(0.001, heat) * 0.82;
  emit *= mix(0.25, 1.0, ao) * (1.0 - 0.45 * recess);
  emit = mix(emit, uInteriorC[3] * (0.3 + heat) * spot * 1.1, spot * 0.3 * uInterior.z);

  // the ocean's cut edge: a blue-green band of water pouring off the lip
  float lod = lodFor(fp, 1.0);
  float seaMask = textureLod(uMaterial, dir, lod).r * step(textureLod(uHeight, dir, lod).r, 0.0);
  float sheet = max(-textureLod(uHeight, dir, lod).r, 0.0) * 0.02 + 0.0045;
  float streak = textureLod(uWarpTex, vec3(p.x * 38.0, r * 7.0 - uDriftTime * 0.12, p.z * 38.0), max(log2(fp * 128.0 * 38.0), 0.0)).a;
  float fall = seaMask * (1.0 - smoothstep(sheet * (0.6 + 0.8 * streak), sheet + 0.003 + 0.075 * smoothstep(0.55, 0.8, streak), depth));
  fall *= 0.55 + 0.45 * smoothstep(0.35, 0.6, streak + 0.4 * (1.0 - smoothstep(0.0, sheet, depth)));
  vec3 spray = mix(vec3(0.006, 0.045, 0.075), vec3(0.42, 0.52, 0.56), smoothstep(0.56, 0.82, streak) * (0.4 + 0.6 * speck));
  albedo = mix(albedo, spray, fall);
  emit *= 1.0 - fall;
  // ground cover and soil right at the lip
  float lip = 1.0 - smoothstep(0.002, 0.0075 + aa, depth);
  albedo = mix(albedo, textureLod(uAlbedo, dir, lod).rgb * 0.8, lip * (1.0 - seaMask));

  // light: the star, the core from below, the glowing cavity, a trace of starlight
  float NoL = max(dot(N, Lsun), 0.0);
  vec3 col = albedo * uSunColor * NoL * sunVis * (0.3 + 0.7 * ao);
  vec3 Lc = -normalize(pObj);
  float d2 = dot(pObj, pObj);
  float reach = uCore.x * uCore.x / max(d2, uCore.x * uCore.x);
  float form = saturate((dot(nObj, Lc) + 0.42) / 1.42);
  vec3 coreE = uCoreLight.rgb * uCoreLight.a * reach * form * coreVis;
  vec3 bounce = uCoreLight.rgb * uCoreLight.a * 0.085 * (1.0 - smoothstep(0.55, 1.03, r)) * (0.35 + 0.65 * saturate(dot(nObj, Lc) * 0.5 + 0.5));
  col += (albedo * 0.85 + 0.015) * (coreE + bounce) * ao;
  // glassy sheen on freshly broken, half-melted rock
  vec3 Lw = normalize(Lsun + V);
  col += uSunColor * sunVis * pow(max(dot(N, Lw), 0.0), 40.0) * 0.025 * NoL;
  col += coreE * pow(max(dot(reflect(-V, nObj), Lc), 0.0), 22.0) * 0.032 * (0.4 + speck);
  col += albedo * vec3(0.0022, 0.003, 0.0045) * ao;
  return col + emit;
}

vec3 chunkNormal(int ci, vec3 p, float h) {
  const vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * brkSDF(ci, p + k.xyy * h, 2) + k.yyx * brkSDF(ci, p + k.yyx * h, 2)
    + k.yxy * brkSDF(ci, p + k.yxy * h, 2) + k.xxx * brkSDF(ci, p + k.xxx * h, 2));
}

void main() {
  vec3 rdW = cameraRay(gl_FragCoord.xy);
  vec3 ro = uWorldToObj * uCamPos, rd = uWorldToObj * rdW;
  float px = pixelAngle();
  float tCore = 1e9;
  vec2 tc = raySphere(ro, rd, uCore.x);
  if (tc.x <= tc.y && tc.x > 0.0) tCore = tc.x;

  // candidate chunks, nearest hull first
  int cid[BRK_NC]; vec2 cspan[BRK_NC]; int m = 0;
  for (int i = 0; i < BRK_NC; i++) {
    if (i >= uCount) break;
    if (!brkNear(i, ro, rd, 1e3, 0.0)) continue;
    vec2 span;
    if (!brkHull(i, uRot[i] * ro + uTrans[i].xyz, uRot[i] * rd, uRockAmp.w, 1.0005, span) || span.x > tCore) continue;
    int k = m;
    for (int j = 0; j < BRK_NC; j++) { if (k <= 0) break; if (cspan[k - 1].x <= span.x) break; cid[k] = cid[k - 1]; cspan[k] = cspan[k - 1]; k--; }
    cid[k] = i; cspan[k] = span; m++;
  }
  float best = tCore;
  int hit = -1;
  int steps = 0;
  for (int k = 0; k < BRK_NC; k++) {
    if (k >= m) break;
    if (cspan[k].x >= best) break;
    int i = cid[k];
    vec3 o = uRot[i] * ro + uTrans[i].xyz, d = uRot[i] * rd;
    float t = cspan[k].x, te = min(cspan[k].y, best);
    for (int s = 0; s < BRK_CHUNK_STEPS; s++) {
      float h = brkSDF(i, o + d * t, 2);
      float eps = max(px * t * 0.55, 0.00012);
      if (h < eps) { best = t; hit = i; break; }
      t += h;
      if (t > te) break;
      steps++;
      if (s == BRK_CHUNK_STEPS - 1 || steps >= BRK_TOTAL_STEPS) { if (h < 0.01) { best = t; hit = i; } break; }
    }
  }

  vec3 col = vec3(0.0);
  float cov = 0.0;
  float tOut = 0.0;
  if (hit >= 0) {
    vec3 o = uRot[hit] * ro + uTrans[hit].xyz, d = uRot[hit] * rd;
    vec3 p = o + d * best;
    float fp = px * best;
    float e = max(fp * 0.6, 0.00055);
    vec3 n = chunkNormal(hit, p, e);
    vec4 terms = brkTerms(hit, p);
    float surfW = smoothstep(-0.0022, 0.0016, terms.y - max(terms.x, max(terms.z, terms.w)));
    float under = smoothstep(-0.003, 0.004, terms.z - max(terms.x, max(terms.y, terms.w)));
    mat3 toRest = uRot[hit];
    mat3 toObj = transpose(toRest);
    vec3 pObj = ro + rd * best;
    vec3 nObj = toObj * n;
    vec3 Lr = toRest * uSunObj;
    vec3 V = -d;
    float facing = smoothstep(-0.05, 0.12, dot(n, Lr));
    float sunVis = facing > 0.0 ? brkShadow(pObj + nObj * (e * 2.0 + 0.0015), uSunObj, 2.8, 11.0, hit, 0.006) : 0.0;
    vec3 cs = vec3(0.0);
    if (surfW > 0.001) {
      float edge = -max(terms.x, terms.w) / 0.6;
      cs = shadeSurface(p, n, V, Lr, fp, sunVis, edge);
    }
    if (surfW < 0.999) {
      // rough-rock normal detail
      float f = 13.0, l = max(log2(fp * 128.0 * f), 0.0), de = 1.4 / 128.0;
      vec3 q = p * f * 0.5;
      float h0 = textureLod(uRockTex, q, l).a + 0.5 * textureLod(uRockTex, q * 3.1, l + 1.6).b;
      vec3 g = vec3(
        textureLod(uRockTex, q + vec3(de, 0.0, 0.0), l).a + 0.5 * textureLod(uRockTex, (q + vec3(de, 0.0, 0.0)) * 3.1, l + 1.6).b,
        textureLod(uRockTex, q + vec3(0.0, de, 0.0), l).a + 0.5 * textureLod(uRockTex, (q + vec3(0.0, de, 0.0)) * 3.1, l + 1.6).b,
        textureLod(uRockTex, q + vec3(0.0, 0.0, de), l).a + 0.5 * textureLod(uRockTex, (q + vec3(0.0, 0.0, de)) * 3.1, l + 1.6).b) - h0;
      // angular facets: every block of the broken face tips its own way
      float lf = max(log2(fp * 128.0 * 7.5), 0.0);
      vec3 facet = vec3(textureLod(uRockTex, p * 7.5, lf).g, textureLod(uRockTex, p.yzx * 7.5 + 0.37, lf).g, textureLod(uRockTex, p.zxy * 7.5 + 0.71, lf).g) - 0.5;
      g += facet * 0.22 * saturate(1.0 - lf * 0.5);
      vec3 nb = normalize(n + (g - n * dot(g, n)) * 2.4 * saturate(1.0 - l * 0.35));
      vec3 nbObj = toObj * nb;
      vec3 toCore = -normalize(pObj);
      float coreDist = length(pObj) - uCore.x;
      float coreVis = dot(nObj, toCore) > -0.4 ? brkShadow(pObj + nObj * (e * 2.0 + 0.002), toCore, max(coreDist, 0.0), 5.0, hit, 0.012) : 0.0;
      float a1 = brkSDF(hit, p + n * 0.018, 1) / (0.018 * 0.6), a2 = brkSDF(hit, p + n * 0.06, 1) / (0.06 * 0.6);
      float ao = 0.35 + 0.65 * saturate(0.55 * saturate(a1) + 0.45 * saturate(a2));
      vec3 ci_ = shadeInterior(hit, p, nb, V, Lr, pObj, nbObj, fp, sunVis, coreVis, ao, under);
      cs = mix(ci_, cs, surfW);
    }
    col = cs; cov = 1.0; tOut = best;
    gl_FragDepth = worldToDepth(uObjToWorld * pObj);
  } else if (tCore < 1e8) {
    col = shadeCore(ro + rd * tCore, rd, px * tCore);
    cov = 1.0; tOut = tCore; best = tCore;
    gl_FragDepth = worldToDepth(uObjToWorld * (ro + rd * tCore));
  } else gl_FragDepth = 1.0;

  // what still clings to each fragment: cloud decks and a thin shell of air, seen against space at the limbs
  float cloudT = 1e9, cloudA = 0.0; vec3 cloudC = vec3(0.0);
  vec3 haze = vec3(0.0); float hazeT = 1.0, hazeDist = 0.0, hazeW = 0.0;
  if (uCore.w > 0.001 || uAtmo.a > 0.001) {
    for (int i = 0; i < BRK_NC; i++) {
      if (i >= uCount) break;
      if (!brkNear(i, ro, rd, min(best, 1e3), 0.0)) continue;
      vec3 o = uRot[i] * ro + uTrans[i].xyz, d = uRot[i] * rd;
      // thin exponential atmosphere: slant path over this chunk's ground, or a grazing arc past its limb
      float b = dot(o, d);
      float rc = length(o - d * b);
      if (rc < 1.045 && uAtmo.a > 0.001) {
        bool grounded = rc < 1.0;
        float tr = grounded ? -b - sqrt(max(1.0 - rc * rc, 0.0)) : -b;
        if (tr > 0.0 && tr < best + 0.003) {
          vec3 pa = o + d * tr;
          float inside = 1.0 - smoothstep(-0.03, 0.01, brkCell(i, pa + brkWarp(pa, 1)));
          if (inside > 0.001) {
            float mu = grounded ? sqrt(max(1.0 - rc * rc, 0.0)) : 0.0;
            float mass = grounded ? 1.0 / sqrt(mu * mu + 0.0052) : 27.0 * exp(-(rc - 1.0) / 0.0085);
            float tau = uAtmo.a * inside * 0.034 * mass;
            vec3 up = normalize(pa);
            float muS = dot(up, uRot[i] * uSunObj);
            vec3 sunCol = uSunColor * mix(vec3(1.0, 0.4, 0.16), vec3(1.0), smoothstep(-0.02, 0.38, muS)) * smoothstep(-0.2, 0.22, muS);
            float T = exp(-tau);
            haze += uAtmo.rgb * sunCol * (1.0 - T) * hazeT * 0.56;
            float w = (1.0 - T) * hazeT;
            hazeDist += tr * w; hazeW += w;
            hazeT *= T;
          }
        }
      }
      vec2 deck = raySphere(o, d, 1.0075);
      if (uCore.w > 0.001 && deck.x <= deck.y && deck.x > 0.0 && deck.x < best && deck.x < cloudT) {
        vec3 pc = o + d * deck.x;
        float c = brkCell(i, pc + brkWarp(pc, 2));
        float rag = textureLod(uWarpTex, pc * 11.0, 0.0).a - 0.5;
        float keep = 1.0 - smoothstep(-0.05, -0.006, c + rag * 0.045);
        if (keep > 0.001) {
          vec3 dir = normalize(pc);
          float lodC = lodForSize(px * deck.x, 1.0, uCloudSize), lodS = lodFor(px * deck.x, 1.0);
          vec4 cl = textureLod(uCloudMap, dir, lodC);
          float lodN = max(log2(px * deck.x * 128.0 * 31.0), 0.0);
          float puff = textureLod(uWarpTex, pc * 31.0 + cl.a * 0.3, lodN).a;
          float cover = saturate((cl.r * 1.05 + cl.g * 0.35) * (0.45 + 1.1 * puff) + (rag - 0.05) * 0.18 * cl.r);
          float a = smoothstep(0.06, 0.92, cover) * keep * uCore.w;
          // smoke boiling off the breaks darkens the deck and is lit from below
          float smoke = smoothstep(-0.085, -0.012, c) * smoothstep(0.55, 0.76, textureLod(uWarpTex, pc * 6.4 + uDriftTime * 0.003, 0.0).a) * (0.35 + 1.3 * smoothstep(0.35, 0.7, puff));
          a = max(a, saturate(smoke) * 0.6 * uCore.w * (1.0 - smoothstep(-0.025, -0.004, c)));
          if (a > 0.002) {
            vec3 Lr = uRot[i] * uSunObj;
            float mu = dot(dir, Lr);
            float shade = 1.0 - 0.35 * saturate(textureLod(uCloudMap, normalize(dir + Lr * 0.012), lodC).r - cl.r * 0.5);
            vec3 sunCol = uSunColor * mix(vec3(1.0, 0.5, 0.25), vec3(1.0), smoothstep(0.0, 0.4, mu)) * smoothstep(-0.08, 0.2, mu);
            vec3 white = uCloudColor * (sunCol * (0.35 + 0.65 * max(mu, 0.0)) * shade * mix(1.0, 0.55, cl.b) + uAtmo.rgb * 0.02 * smoothstep(-0.2, 0.2, mu) + 0.0022);
            vec3 ash = vec3(0.042, 0.028, 0.021) * (sunCol * max(mu, 0.0) + 0.01) + brkHeat(0.3) * smoothstep(-0.05, -0.01, c) * 0.22;
            cloudC = mix(white, ash, saturate(smoke));
            // steam from the boiling sea and the hot wound: pale, low-opacity, never a saturated vapour colour
            float wet = textureLod(uMaterial, dir, lodS).r * step(textureLod(uHeight, dir, lodS).r, 0.0);
            float steam = smoothstep(-0.075, -0.012, c) * uInterior.w * (0.35 + 0.65 * wet) * smoothstep(0.48, 0.82, puff);
            vec3 steamC = mix(uCloudColor, uShallow * 1.5 + vec3(0.09, 0.1, 0.1), 0.45) * (0.2 + sunCol * 0.4);
            cloudC = mix(cloudC, steamC, saturate(steam) * 0.55);
            a = max(a, saturate(steam) * 0.35 * uCore.w);
            cloudA = a; cloudT = deck.x;
          }
        }
      }
    }
  }
  if (cloudA > 0.0) { col = cloudC * cloudA + col * (1.0 - cloudA); cov = cloudA + cov * (1.0 - cloudA); if (hit < 0 && tCore >= 1e8) tOut = cloudT; }
  if (hazeW > 0.0) {
    col = col * hazeT + haze;
    cov = 1.0 - hazeT * (1.0 - cov);
    if (hit < 0 && tCore >= 1e8 && cloudA <= 0.0) tOut = hazeDist / hazeW;
  }
  if (cov < 0.002) discard;
  oColor = vec4(col, cov);
  oDist = vec4(tOut * cov, cov, 0.0, 1.0);
}
`;

  // =================================================================================================================
  // First surface seen from the centre, per direction: where the core's light is stopped
  // =================================================================================================================
  const COREDIST_FS = `
#include "common"
#include "cube"
#include "brkGeom"
uniform int uFace; uniform float uFaceSize; uniform float uCoreR;
out vec4 o;
void main() {
  vec3 u = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  float best = 3.0;
  for (int i = 0; i < BRK_NC; i++) {
    if (i >= uCount) break;
    if (!brkNear(i, vec3(0.0), u, 3.0, 0.0)) continue;
    vec3 ro = uTrans[i].xyz, rd = uRot[i] * u;
    vec2 span;
    if (!brkHull(i, ro, rd, uRockAmp.w * 0.8, 1.0, span)) continue;
    float t = max(span.x, uCoreR), te = min(span.y, best);
    for (int s = 0; s < 40; s++) {
      if (t >= te) break;
      float h = brkSDF(i, ro + rd * t, 1);
      if (h < 0.003) { best = t; break; }
      t += h;
    }
  }
  o = vec4(best, 0.0, 0.0, 1.0);
}`;

  // =================================================================================================================
  // Gas and dust (half resolution), lit by the core through the openings and by the star
  // =================================================================================================================
  const VOL_FS = `
#include "frame"
#include "common"
#include "intersect"
#include "dither"
#include "brkHeat"
uniform sampler2D uDist;
uniform samplerCube uCoreDist;
uniform highp sampler3D uWarpTex, uRockTex;
uniform vec2 uFull, uHalfRes;
uniform vec4 uJets[6];
uniform int uJetN, uSteps;
uniform vec4 uCore;                 // radius, intensity, dust, inner shell radius
uniform vec4 uCoreLight;
uniform vec3 uSunObj, uDustColor;
uniform vec4 uGlare;                  // god-ray tint rgb, strength
uniform float uDriftTime;
out vec4 o;
float phaseHG(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5); }
void main() {
  vec2 full = gl_FragCoord.xy * uFull / uHalfRes;
  vec2 dd = texelFetch(uDist, ivec2(full), 0).rg;
  float scene = dd.g > 0.5 ? dd.r / dd.g : 1e4;
  vec3 ro = uWorldToObj * uCamPos, rd = uWorldToObj * cameraRay(full);
  vec2 s = raySphere(ro, rd, 2.25);
  if (s.x > s.y || s.y < 0.0) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float t0 = max(s.x, 0.0), t1 = min(s.y, scene);
  if (t1 <= t0) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float dt = (t1 - t0) / float(uSteps);
  float t = t0 + dt * fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034);
  vec3 L = vec3(0.0); float T = 1.0;
  float cosSun = dot(rd, uSunObj);
  float phSun = 0.65 * phaseHG(cosSun, 0.62) + 0.35 * phaseHG(cosSun, -0.1);
  float Rc = uCore.x;
  float tt = uDriftTime * 0.0035;
  for (int i = 0; i < uSteps; i++) {
    vec3 p = ro + rd * t;
    float r = length(p);
    if (r < Rc) break;
    vec3 u = p / r;
    vec4 n1 = textureLod(uWarpTex, p * 0.82 + vec3(0.0, tt, 0.0), 0.0);
    float n2 = textureLod(uRockTex, p * 1.35 + (n1.rgb - 0.5) * 0.5 - vec3(tt, 0.0, tt), 1.0).b;
    float n3 = textureLod(uWarpTex, p * 4.3 - vec3(tt * 2.0, 0.0, 0.0) + n1.gbr * 0.6, 0.5).a;
    float wisp = saturate((n1.a - 0.44) * 3.2) * saturate(n2 * 1.7 - 0.25) * (0.35 + 1.4 * smoothstep(0.38, 0.7, n3));
    // hot gas filling the cavity, thin dust around the wreck, plumes venting through the openings
    float cav = (1.0 - smoothstep(uCore.w - 0.12, uCore.w + 0.3, r)) * (0.18 + 1.5 * wisp);
    float halo = exp(-pow2((r - 1.12) / 0.24)) * wisp * 0.22;
    float jet = 0.0;
    for (int j = 0; j < 6; j++) {
      if (j >= uJetN) break;
      float c = max(dot(u, uJets[j].xyz), 0.0);
      // narrow cones of differing width; a noise gate per opening keeps the shafts uneven instead of a
      // symmetric starburst, and dividing by their number stops extra openings from adding brightness
      float width = 46.0 + 30.0 * fract(uJets[j].w * 3.17 + float(j) * 0.37);
      float gate = textureLod(uWarpTex, uJets[j].xyz * 4.7 + vec3(float(j) * 0.29, uDriftTime * 0.002, 0.0), 0.0).a;
      float uneven = smoothstep(0.32, 0.74, gate) * (0.35 + 0.65 * uJets[j].w);
      jet += pow(c, width) * uneven;
    }
    jet /= max(1.0, float(uJetN) * 0.5);
    if (jet > 0.001) {
      float streak = textureLod(uWarpTex, u * 3.3 + vec3(0.0, 0.0, r * 0.55 - uDriftTime * 0.011), 0.0).a;
      float grain = textureLod(uRockTex, u * 2.1 + r * 0.4 - uDriftTime * 0.006, 1.0).b;
      // the shafts die a short way from the opening, broken by dust rather than reaching across the frame
      jet *= smoothstep(0.62, 0.9, r) * exp(-max(r - 0.84, 0.0) * 6.5) * (1.0 - smoothstep(1.2, 1.8, r))
        * saturate((streak - 0.55) * 4.2) * (0.2 + grain * 0.9) * 0.7;
    }
    float dens = (cav * 0.55 + halo * 0.75 + jet * 0.3) * uCore.z;
    float glow = exp(-(r - Rc) * 17.0);
    if (dens > 0.0005 || glow > 0.004) {
      float first = textureLod(uCoreDist, u, 0.0).r;
      float vis = smoothstep(-0.035, 0.05, first - r);
      float reach = Rc * Rc / max(r * r, Rc * Rc);
      vec3 coreL = uCoreLight.rgb * uCoreLight.a * reach * vis * 0.85;
      float b = dot(p, uSunObj);
      float perp = length(p - uSunObj * b);
      float sunV = b > 0.0 ? 1.0 : smoothstep(0.72, 1.05, perp);
      vec3 sunL = uSunColor * sunV * phSun * 0.16;
      vec3 ray = uGlare.rgb * jet * uGlare.a * 0.25;
      vec3 src = (uDustColor * (coreL + sunL) * dens + ray * 0.4) * 1.15;
      vec3 emit = brkHeat(0.45) * glow * 1.8 * uCore.y + brkHeat(0.34) * cav * vis * 0.35 * uCore.y * uCore.z
        + ray * vis * 0.35 * uCore.y;
      float sig = dens * 0.85;
      float tr = exp(-sig * dt);
      L += T * (src + emit) * (sig > 1e-4 ? (1.0 - tr) / sig : dt);
      T *= tr;
    }
    t += dt;
  }
  o = vec4(L, T);
}`;

  // =================================================================================================================
  // Rocks
  // =================================================================================================================
  const ROCK_VS = `
#include "frame"
#include "common"
#include "brkGeom"
layout(location = 0) in vec3 aPos;
layout(location = 4) in vec4 aQ;       // rest position (rubble) or object position (free), size
layout(location = 5) in vec4 aB;       // chunk a, chunk b, blend, mode
layout(location = 6) in vec4 aSpin;    // spin axis, speed
layout(location = 7) in vec4 aDrift;   // offset from the chunk motion | orbit axis, orbit speed
layout(location = 8) in vec4 aLook;    // tone, heat, phase, -
uniform samplerCube uCoreDist;
uniform vec3 uSunObj;
uniform float uCoreR, uDriftTime;
out vec3 vObj, vWorld, vLocal;
flat out vec4 vLight;                  // sun visibility, core visibility, tone, heat
vec3 rot(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * (dot(k, v) * (1.0 - c)); }
void main() {
  vec3 c;
  if (aB.w < 0.5) {
    int i = int(aB.x + 0.5), j = int(aB.y + 0.5);
    vec3 a = transpose(uRot[i]) * (aQ.xyz - uTrans[i].xyz), b = transpose(uRot[j]) * (aQ.xyz - uTrans[j].xyz);
    c = mix(a, b, aB.z) + aDrift.xyz + 0.006 * sin(uDriftTime * 0.05 + vec3(aLook.z, aLook.z * 2.3, aLook.z * 3.7));
  } else c = rot(aQ.xyz, aDrift.xyz, aDrift.w * uDriftTime);
  float ang = aSpin.w * uDriftTime + aLook.z;
  vec3 local = rot(aPos * aQ.w, aSpin.xyz, ang);
  vec3 obj = c + local;
  float sunV = 1.0;
  for (int i = 0; i < BRK_NC; i++) {
    if (i >= uCount) break;
    if (!brkNear(i, c, uSunObj, 4.0, 0.0)) continue;
    vec2 span;
    if (brkHull(i, uRot[i] * c + uTrans[i].xyz, uRot[i] * uSunObj, -0.012, 1.0, span) && span.y - span.x > 0.02) { sunV = 0.0; break; }
  }
  float r = length(c);
  float first = textureLod(uCoreDist, c / r, 0.0).r;
  float coreV = smoothstep(-0.04, 0.06, first - r);
  vLight = vec4(sunV, coreV, aLook.x, aLook.y);
  vObj = obj; vLocal = aPos + aLook.z;
  vWorld = uObjToWorld * obj;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;
  const ROCK_FS = `
#include "frame"
#include "common"
#include "brkHeat"
uniform highp sampler3D uRockTex;
uniform float uCoreR;
uniform vec4 uCoreLight;
uniform vec3 uSunObj;
in vec3 vObj, vWorld, vLocal;
flat in vec4 vLight;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDist;
void main() {
  vec3 V = normalize(uCamPos - vWorld);
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, V) < 0.0) n = -n;
  vec4 tx = texture(uRockTex, vLocal * 0.23);
  vec4 ty = texture(uRockTex, vLocal.yzx * 0.71);
  vec3 facet = vec3(texture(uRockTex, vLocal * 0.37).g, texture(uRockTex, vLocal.yzx * 0.37 + 0.4).g, texture(uRockTex, vLocal.zxy * 0.37 + 0.7).g) - 0.5;
  n = normalize(n + (vec3(tx.b, ty.a, ty.b) - 0.5) * 0.7 + facet * 0.75);
  vec3 nObj = uWorldToObj * n;
  vec3 albedo = mix(vec3(0.032, 0.024, 0.02), vec3(0.15, 0.115, 0.085), vLight.z * vLight.z) * (0.6 + 0.8 * tx.g);
  vec3 col = albedo * uSunColor * max(dot(n, uSunDir), 0.0) * vLight.x;
  float r = length(vObj);
  vec3 Lc = -vObj / r;
  float reach = uCoreR * uCoreR / max(r * r, uCoreR * uCoreR);
  vec3 coreE = uCoreLight.rgb * uCoreLight.a * reach * vLight.y;
  col += (albedo + 0.012) * coreE * saturate((dot(nObj, Lc) + 0.25) / 1.25);
  // the cavity is full of glowing gas: a soft fill and a warm rim keep the rocks from reading as holes
  vec3 fill = uCoreLight.rgb * uCoreLight.a * reach * (0.35 + 0.65 * vLight.y);
  col += (albedo * 0.09 + 0.0015) * fill * (0.4 + 1.2 * ty.b) + fill * 0.11 * pow(1.0 - saturate(dot(n, V)), 3.0);
  col += albedo * vec3(0.0025, 0.0033, 0.005);
  // rocks fresh from the depths still glow in their cracks
  float hot = (1.0 - smoothstep(0.45, 1.0, r)) * smoothstep(0.45, 1.0, vLight.w);
  float crack = 1.0 - smoothstep(0.0, 0.09, ty.r);
  col += brkHeat(0.3 + 0.42 * hot) * hot * (crack + 0.12) * 0.9;
  oColor = vec4(col, 1.0);
  float d = length(vWorld - uCamPos);
  oDist = vec4(d, 1.0, 0.0, 1.0);
}`;

  // =================================================================================================================
  // Molten tendrils
  // =================================================================================================================
  const STRAND_VS = `
#include "frame"
#include "common"
layout(location = 0) in vec3 aT;
uniform vec3 uP0, uP1, uP2, uP3;     // object space
uniform vec4 uRad;                   // base radius, reach (< 0: a bridge between two faces), seed, amount
uniform highp sampler3D uWarpTex;
uniform float uDriftTime;
out vec3 vWorld, vN, vObj; out vec2 vS;
vec3 bez(float s) { float q = 1.0 - s; return q * q * q * uP0 + 3.0 * q * q * s * uP1 + 3.0 * q * s * s * uP2 + s * s * s * uP3; }
void main() {
  bool bridge = uRad.y < 0.0;
  float s = aT.x * abs(uRad.y), a = aT.y;
  vec3 p = bez(s);
  vec3 tg = normalize(bez(min(s + 0.01, 1.0)) - bez(max(s - 0.01, 0.0)));
  vec3 ref = abs(tg.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 e1 = normalize(cross(tg, ref)), e2 = cross(tg, e1);
  vec3 wob = textureLod(uWarpTex, p * 1.9 + uRad.z + uDriftTime * 0.004, 0.0).rgb - 0.5;
  p += (e1 * wob.x + e2 * wob.y) * 0.09 * sin(3.14159 * s);
  float knot = textureLod(uWarpTex, vec3(s * 1.4 - uDriftTime * 0.01, uRad.z, 0.5), 0.0).a;
  float q = 1.0 - s;
  float radius = uRad.x * (1.2 * q * q * q + 0.11 + 0.36 * s * s * s + 0.55 * smoothstep(0.56, 0.82, knot) * (0.35 + 0.65 * q)) * uRad.w;
  if (uRad.y > 0.0 && uRad.y < 0.999) radius *= 1.0 + 0.9 * smoothstep(0.82, 0.95, aT.x) - 1.9 * smoothstep(0.95, 1.0, aT.x);   // a hanging drop
  if (bridge) radius = uRad.x * (0.08 + 1.2 * pow(abs(2.0 * s - 1.0), 4.0) + 0.5 * smoothstep(0.58, 0.82, knot) * (1.0 - abs(2.0 * s - 1.0))) * uRad.w;
  vec3 n = e1 * cos(a) + e2 * sin(a);
  vec3 obj = p + n * max(radius, 0.0);
  vObj = obj;
  vN = uObjToWorld * n;
  vWorld = uObjToWorld * obj;
  vS = vec2(bridge ? s : s * 0.0, uRad.z);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;
  const STRAND_FS = `
#include "frame"
#include "common"
#include "brkHeat"
uniform highp sampler3D uWarpTex, uRockTex;
uniform float uCoreR, uCoreI, uDriftTime;
in vec3 vWorld, vN, vObj; in vec2 vS;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDist;
void main() {
  vec3 V = normalize(uCamPos - vWorld), N = normalize(vN);
  float mu = saturate(dot(N, V));
  float flow = textureLod(uWarpTex, vObj * 6.5 - normalize(vObj) * uDriftTime * 0.03 + vS.y, 0.0).a;
  float crust = textureLod(uRockTex, vObj * 5.0 - normalize(vObj) * uDriftTime * 0.02, 0.0).r;
  float r = length(vObj);
  float near = exp(-max(r - uCoreR, 0.0) * 4.6);
  float skin = smoothstep(0.02, 0.1, crust) * smoothstep(0.05, 0.6, 1.0 - near * 0.75);
  float roots = pow(abs(2.0 * vS.x - 1.0), 2.0) * step(0.0001, vS.x);
  float heat = 0.27 + 0.3 * near + (flow - 0.5) * 0.7 + 0.16 * mu - 0.26 * skin + 0.14 * roots;
  vec3 col = brkHeat(heat) * uCoreI * 0.78;
  col += vec3(0.03, 0.019, 0.013) * skin * (max(dot(N, uSunDir), 0.0) * uSunColor.r + 0.25 + 0.6 * near);
  oColor = vec4(col, 1.0);
  oDist = vec4(length(vWorld - uCamPos), 1.0, 0.0, 1.0);
}`;

  // =================================================================================================================
  // Instance
  // =================================================================================================================
  class BrokenWorld {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.glu = ctx.glu;
      this.spec = spec;
      this.needsRedraw = false;
      this.noiseDone = false;
      this.noiseSteps = 0;
      this.noiseTotal = 1;
      this.disposed = false;
      this.meshes = [];
      this.rockSets = [];
      this.version = 0;
      this.coreKey = '';
      this.coreTime = -1e9;
    }

    async init() {
      const { ctx, glu } = this;
      const q = ctx.quality;
      this.qid = q.id;
      const shadowSteps = q.id === 'low' ? 8 : q.id === 'medium' ? 11 : q.id === 'ultra' ? 22 : q.id === 'max' ? 44 : 14;
      const defines = {
        BRK_SHADOW_STEPS: shadowSteps,
        BRK_CHUNK_STEPS: q.id === 'low' ? 56 : q.id === 'medium' ? 72 : q.id === 'ultra' ? 144 : q.id === 'max' ? 288 : 96,
        BRK_TOTAL_STEPS: q.id === 'low' ? 80 : q.id === 'medium' ? 112 : q.id === 'ultra' ? 240 : q.id === 'max' ? 480 : 150,
      };
      this.programs = {
        scene: WS.core.Passes.screen(glu, SCENE_FS, { name: 'broken-scene', defines }),
        coreDist: WS.core.Passes.screen(glu, COREDIST_FS, { name: 'broken-core-distance', defines }),
        vol: WS.core.Passes.screen(glu, VOL_FS, { name: 'broken-volume' }),
        rock: WS.core.Passes.program(glu, ROCK_VS, ROCK_FS, { name: 'broken-rocks', defines }),
        strand: WS.core.Passes.program(glu, STRAND_VS, STRAND_FS, { name: 'broken-tendrils' }),
        composite: Kit.compositeProgram(glu),
        volFilter: Kit.volumeFilterProgram(glu),
      };
      this.noiseProgram = WS.core.Passes.screen(glu, NOISE_FS, { name: 'broken-noise' });
      this.sprites = new Kit.Sprites(ctx, 2600);

      this.surfaceSpec = this.makeSurfaceSpec();
      this.baker = new WS.gen.terrain.Baker(ctx, this.surfaceSpec, this);
      this.rebuildLayout();

      await WS.core.Passes.ready(glu, [...Object.values(this.programs), this.noiseProgram, this.sprites.prog]);
      if (this.disposed) return;
      this.queueNoise();
    }

    /** a complete terrestrial spec for the world as it was before it broke */
    makeSurfaceSpec() {
      const b = this.spec.broken;
      const id = WS.gen.type(b.world) && WS.gen.type(b.world).family === 'terrestrial' ? b.world : 'terran';
      // broken worlds were composed around the earlier look of the world inside them
      const s = WS.gen.createSpec(id, b.worldSeed >>> 0, WS.gen.looks(id).some((l) => l.isDefault) ? { look: 'classic' } : null);
      s.display.tidallyLocked = false;
      if (s.surface) s.surface.civilization = 0;
      return s;
    }

    queueNoise() {
      const { ctx } = this;
      const size = this.qid === 'low' ? 64 : this.qid === 'max' ? 256 : 128;
      const seed = this.spec.noiseSeed >>> 0;
      this.warpTex = noiseVolume(ctx, this.noiseProgram, size, (seed ^ 0x7a11) >>> 0, 0);
      this.rockTex = noiseVolume(ctx, this.noiseProgram, size, (seed ^ 0x3c05) >>> 0, 1);
      let n = 0;
      const step = (fn, cost) => { n++; ctx.queue.push(() => { fn(); this.noiseSteps++; }, { owner: this, cost }); };
      for (const [tex, cost] of [[this.warpTex, 0.9], [this.rockTex, 1.8]]) {
        for (let z = 0; z < size; z += 8) step(() => tex.slices(z, Math.min(size, z + 8)), cost * (size / 128));
        step(() => tex.finish(), 0.2);
      }
      step(() => { this.noiseDone = true; this.needsRedraw = true; }, 0.05);
      this.noiseTotal = n;
    }

    rebuildLayout() {
      const spec = this.spec;
      const b = spec.broken;
      for (const m of this.meshes) m.dispose();
      this.meshes = [];
      this.layout = buildLayout(spec);
      const n = this.layout.chunks.length;
      this.count = n;
      this.uPlanes = new Float32Array(NC * NP * 4);
      this.layout.chunks.forEach((ch, i) => ch.planes.forEach((p, k) => this.uPlanes.set(p, (i * NP + k) * 4)));
      this.uRot = new Float32Array(NC * 9);
      this.uTrans = new Float32Array(NC * 4);
      this.uBound = new Float32Array(NC * 4);
      this.uJets = new Float32Array(6 * 4);
      this.layout.jets.slice(0, 6).forEach((j, i) => this.uJets.set(j, i * 4));
      const quality = this.ctx.quality;
      const debris = buildDebris(spec, this.layout, 3600 * clamp(quality.meshDetail ?? 1, 0.4, 3.0));
      this.rockSets = debris.map((list, i) => {
        const set = rockMesh(this.glu, (spec.noiseSeed ^ (0x51 + i * 977)) >>> 0, list);
        this.meshes.push(set.mesh);
        return set;
      });
      this.tube = tubeMesh(this.glu, 56, 10);
      this.meshes.push(this.tube);
      const er = rngCreate((spec.noiseSeed ^ 0x77e3) >>> 0);
      this.embers = [];
      const jets = this.layout.jets;
      for (let i = 0; i < 1900; i++) {
        const j = jets.length ? jets[er.int(0, jets.length - 1)] : [0, 1, 0, 1];
        const spread = er.chance(0.7) ? 0.17 : 0.55;
        const d = v3.normalize([j[0] + er.gauss(0, spread), j[1] + er.gauss(0, spread), j[2] + er.gauss(0, spread)]);
        this.embers.push({ d, phase: er.next(), speed: er.range(0.004, 0.018), len: er.range(0.5, 1.25), size: er.range(0.0015, 0.0052) * (er.chance(0.04) ? 2.4 : 1), side: v3.normalize(v3.cross(d, er.unitVector())), heat: er.next() });
      }
      this.coreKey = '';
    }

    // ---- per frame ----------------------------------------------------------------------------------------------
    pose(time) {
      const b = this.spec.broken;
      const rough = clamp(b.roughness, 0, 2);
      const poses = this.layout.chunks.map((ch, i) => {
        const p = chunkPose(ch, b, time);
        const M = m3.transpose(p.R);
        const t = v3.sub(ch.c, m3.apply(M, p.center));
        this.uRot.set(M, i * 9);
        this.uTrans.set([t[0], t[1], t[2], ch.planes.length], i * 4);
        this.uBound.set([p.center[0], p.center[1], p.center[2], ch.radius + 0.07 * rough + 0.045], i * 4);
        return p;
      });
      return poses;
    }

    geometryUniforms() {
      const b = this.spec.broken;
      const k = clamp(b.roughness, 0, 2);
      const warp = [0.19 * k, 0.072 * k, 0.024 * k], rock = [0.036 * k, 0.016 * k, 0.026 * k];
      const pad = 0.34 * (warp[0] + warp[1] + warp[2]) + 0.45 * (rock[0] + rock[1] + rock[2]) + 0.004;
      return {
        uWarpTex: this.warpTex, uRockTex: this.rockTex, uCount: this.count, uRot: this.uRot, uTrans: this.uTrans, uBound: this.uBound, uPlanes: this.uPlanes,
        uCrackP: this.layout.crackP, uCrackC: this.layout.crackC, uCrackW: this.layout.crackW,
        uWarpAmp: [warp[0], warp[1], warp[2], this.layout.rin], uRockAmp: [rock[0], rock[1], rock[2], pad],
      };
    }

    /** colours and shapes of the exposed cross-section, regardless of whether the spec used hex or linear values */
    interiorLook() {
      const b = this.spec.broken;
      const col = (v, fallback) => Array.isArray(v) ? v : (typeof v === 'string' ? C.hex(v) : C.hex(fallback));
      // author the four geological tones by hue; a variant's darkness controls how much light survives
      const shade = clamp(b.interiorDarkness ?? 1, 0.05, 2);
      const norm = (c, target) => {
        const l = C.luma(c) || 1e-4, k = Math.min(6, target / l) * shade;
        return [c[0] * k, c[1] * k, c[2] * k];
      };
      const heat = new Float32Array(12);
      [norm(col(b.interiorCrust, '#322a24'), 0.105), norm(col(b.interiorMantle, '#4a2b1e'), 0.06),
        norm(col(b.interiorDeep, '#712a12'), 0.038), norm(col(b.interiorHot, '#ffd9a0'), 0.4)].forEach((c, i) => heat.set(c, i * 3));
      const hs = Array.isArray(b.hotspot) && v3.len(b.hotspot) > 1e-4 ? b.hotspot : [0.2, 0.35, 0.9];
      const glare = col(b.glareColor, '#ffb47a');
      return {
        interiorC: heat,
        hotspot: v3.normalize(hs),
        interior: [clamp(b.hotSize ?? 0.8, 0.1, 2), clamp(b.bandStrength ?? 1, 0, 2),
          clamp(b.plateStrength ?? 0.5, 0, 1.5), clamp(b.steam ?? 0.6, 0, 2)],
        interior2: [clamp(b.fissureDepth ?? 1, 0.1, 2), 0, 0, 0],
        glare: [glare[0], glare[1], glare[2], clamp(b.glareStrength ?? 1, 0, 3)],
        shallow: col(b.shallowColor, '#5a98a8'),
      };
    }

    look() {
      const b = this.spec.broken;
      const ramp = GLOWS[b.glow] || GLOWS.tectonic;
      // temperature shifts the hue and brightness of the incandescence around the art-directed ramp
      const T = clamp(b.coreTemperature, 1800, 7000);
      const ref = C.blackbody(3600), now = C.blackbody(T);
      const tint = [0, 1, 2].map((i) => clamp(now[i] / Math.max(ref[i], 1e-3), 0.25, 3.5));
      const l = C.luma(tint) || 1;
      const gain = clamp(Math.pow(T / 3600, 1.4), 0.4, 2.2);
      const heat = new Float32Array(12);
      ramp.forEach((c, k) => { for (let i = 0; i < 3; i++) heat[k * 3 + i] = c[i] * (b.glow === 'tectonic' ? tint[i] / l : 1) * gain; });
      const mid = ramp[1], hot = ramp[2];
      const light = [0, 1, 2].map((i) => (mid[i] * 0.45 + hot[i] * 0.55) * (b.glow === 'tectonic' ? tint[i] / l : 1));
      return { heat, coreLight: [light[0], light[1], light[2], 4.0 * b.coreIntensity * gain] };
    }

    surfaceLook() {
      if (this.surfLook) return this.surfLook;
      const R = WS.render.terrestrial;
      let p = null;
      try { p = R && R.resolveRender ? R.resolveRender(this.surfaceSpec) : null; } catch (e) { WS.reportError('broken surface look', e); }
      const tau = p?.atmosphere?.rayleigh?.tau || [0.037, 0.088, 0.217];
      const peak = Math.max(tau[0], tau[1], tau[2], 1e-4);
      let sky = [tau[0] / peak, tau[1] / peak, tau[2] / peak];
      const aer = p?.atmosphere?.aerosol;
      if (aer) {
        const mean = (v) => (Array.isArray(v) ? (v[0] + v[1] + v[2]) / 3 : v || 0);
        const at = mean(aer.tau);
        const w = clamp(at / (at + (tau[0] + tau[1] + tau[2]) * 0.5 + 1e-4), 0, 0.85);
        const alb = Array.isArray(aer.albedo) ? aer.albedo : [0.9, 0.9, 0.9];
        sky = v3.lerp(sky, v3.scale(alb, 0.8), w * w);
      }
      this.surfLook = {
        sky,
        water: p?.ocean?.optics?.deep || [0.0016, 0.0115, 0.033],
        absorb: p?.ocean?.optics?.absorb || [900, 170, 85],
        cloud: p?.clouds?.color || [0.85, 0.88, 0.9],
        ocean: !!p?.ocean?.enabled,
      };
      return this.surfLook;
    }

    ensureTargets(frame) {
      const q = frame.quality;
      const w = frame.width, h = frame.height;
      const samples = Kit.qualitySamples(q);
      const scale = q.id === 'low' ? 0.34 : q.id === 'medium' ? 0.42 : q.id === 'max' ? 1.0 : 0.5;
      if (!this.msaa || this.msaa.width !== w || this.msaa.height !== h || this.msaaWant !== samples) {
        this.msaa?.dispose(); this.vol?.dispose(); this.volSmooth?.dispose();
        this.msaa = new Kit.MsaaTarget(this.ctx, w, h, samples);
        this.msaaWant = samples;
        const opts = { width: Math.max(1, Math.ceil(w * scale)), height: Math.max(1, Math.ceil(h * scale)), format: 'rgba16f' };
        this.vol = this.glu.texture2D(opts);
        this.volSmooth = this.glu.texture2D(opts);
      }
      const cube = q.id === 'low' ? 64 : q.id === 'ultra' ? 192 : q.id === 'max' ? 384 : 128;
      if (!this.coreCube || this.coreCube.size !== cube) { this.coreCube?.dispose(); this.coreCube = this.glu.textureCube({ size: cube, format: 'r16f' }); this.coreKey = ''; }
    }

    updateCoreCube(frame, geo) {
      const b = this.spec.broken;
      const key = [b.separation, b.tumble, b.drift, b.roughness, b.coreRadius, this.coreCube.size].join('|');
      if (key === this.coreKey && Math.abs(frame.time - this.coreTime) < 0.12) return;
      this.coreKey = key;
      this.coreTime = frame.time;
      const P = this.programs.coreDist;
      for (let face = 0; face < 6; face++) {
        this.glu.framebuffer([this.coreCube], { face });
        this.glu.resetState();
        P.use().set(geo).set({ uFace: face, uFaceSize: this.coreCube.size, uCoreR: b.coreRadius });
        this.glu.drawFullscreen();
      }
    }

    strandPoints(st, poses, t) {
      const b = this.spec.broken;
      if (st.bridge) {
        const p0 = poseForward(poses[st.a], this.layout.chunks[st.a], st.qa), p3 = poseForward(poses[st.b], this.layout.chunks[st.b], st.qb);
        const down = v3.scale(v3.normalize(v3.lerp(p0, p3, 0.5)), -st.sag * (1 + 0.15 * Math.sin(t * 0.06 + st.seed * 30)));
        return { p0, p1: v3.add(v3.lerp(p0, p3, 0.3), down), p2: v3.add(v3.add(v3.lerp(p0, p3, 0.7), down), v3.scale(st.side, st.curl)), p3 };
      }
      const ch = this.layout.chunks[st.chunk];
      const p0 = v3.scale(st.u, b.coreRadius * 0.96);
      const p3 = poseForward(poses[st.chunk], ch, st.q);
      const d = v3.sub(p3, p0), l = v3.len(d);
      const wob = Math.sin(t * 0.05 + st.seed * 20) * 0.015;
      const p1 = v3.add(v3.add(p0, v3.scale(st.u, l * 0.42)), v3.scale(st.side, st.curl + wob));
      const p2 = v3.add(v3.add(v3.lerp(p0, p3, 0.72), v3.scale(st.side, -st.curl * 0.55)), v3.scale(st.u, st.sag - wob));
      return { p0, p1, p2, p3 };
    }

    render(frame) {
      if (!this.isReady()) return;
      const { glu } = this;
      const gl = glu.gl;
      const b = this.spec.broken;
      const t = frame.time;
      this.ensureTargets(frame);
      const poses = this.pose(t);
      const geo = this.geometryUniforms();
      this.updateCoreCube(frame, geo);
      const look = this.look();
      const inter = this.interiorLook();
      const surf = this.surfaceLook();
      const tex = this.baker.textures;
      const sunObj = v3.normalize(m3.apply(frame.invRotation, frame.sunDir));
      const world = (p) => m3.apply(frame.rotation, p);

      // ---- opaque: chunks and core, rocks, tendrils
      const msaa = this.msaa;
      msaa.bind();
      msaa.clear();
      glu.resetState();
      glu.depth(true, true);
      gl.depthFunc(gl.ALWAYS);
      this.programs.scene.use().set(frame.uniforms).set(geo).set({
        uAlbedo: tex.albedo, uNormalMap: tex.normal, uMaterial: tex.material, uSurfEmit: tex.emissive, uCloudMap: tex.clouds, uHeight: tex.height,
        uTexSize: tex.albedo.width, uEmitSize: tex.emissive.width, uCloudSize: tex.clouds.width, uSunObj: sunObj, uHeatC: look.heat,
        uCore: [b.coreRadius, b.coreIntensity, b.fissures, clamp(b.clouds, 0, 1.5)], uCoreLight: look.coreLight,
        uAtmo: [surf.sky[0], surf.sky[1], surf.sky[2], clamp(b.atmosphere, 0, 3)],
        uCloudColor: surf.cloud, uWaterDeep: surf.water, uWaterAbsorb: surf.absorb, uDriftTime: t * Math.max(b.drift, 0),
        uInteriorC: inter.interiorC, uHotspot: inter.hotspot, uInterior: inter.interior, uInterior2: inter.interior2,
        uGlare: inter.glare, uShallow: inter.shallow,
      });
      glu.drawFullscreen();
      gl.depthFunc(gl.LEQUAL);
      const amount = clamp(b.debris, 0, 1.5);
      if (amount > 0) {
        gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
        this.programs.rock.use().set(frame.uniforms).set(geo).set({
          uCoreDist: this.coreCube, uSunObj: sunObj, uCoreR: b.coreRadius, uDriftTime: t * Math.max(b.drift, 0), uHeatC: look.heat, uCoreLight: look.coreLight,
        });
        for (const set of this.rockSets) {
          const n = Math.round(set.count * Math.min(1, amount));
          if (n > 0) set.mesh.draw(n);
        }
        gl.disable(gl.CULL_FACE);
      }
      const molten = clamp(b.tendrils, 0, 2);
      if (molten > 0) {
        const P = this.programs.strand;
        P.use().set(frame.uniforms).set({ uWarpTex: this.warpTex, uRockTex: this.rockTex, uCoreR: b.coreRadius, uCoreI: b.coreIntensity, uHeatC: look.heat, uDriftTime: t * Math.max(b.drift, 0) });
        for (const st of this.layout.strands) {
          const { p0, p1, p2, p3 } = this.strandPoints(st, poses, t);
          P.set({ uP0: p0, uP1: p1, uP2: p2, uP3: p3, uRad: [st.r0, st.bridge ? -1 : st.reach, st.seed, Math.min(molten, 1.6)] });
          this.tube.draw();
        }
      }
      glu.resetState();
      msaa.resolve();

      // ---- gas and dust
      glu.framebuffer([this.vol]);
      glu.resetState();
      const steps = Math.round(clamp((frame.quality.atmoSteps ?? 28) * 1.15, 14, 112));
      this.programs.vol.use().set(frame.uniforms).set({
        uDist: msaa.dist, uCoreDist: this.coreCube, uWarpTex: this.warpTex, uRockTex: this.rockTex, uFull: [frame.width, frame.height], uHalfRes: [this.vol.width, this.vol.height],
        uJets: this.uJets, uJetN: Math.min(6, this.layout.jets.length), uSteps: steps, uCore: [b.coreRadius, b.coreIntensity, b.dust, this.layout.rin], uCoreLight: look.coreLight,
        uSunObj: sunObj, uDustColor: [0.62, 0.47, 0.37], uHeatC: look.heat, uGlare: inter.glare, uDriftTime: t * Math.max(b.drift, 0),
      });
      glu.drawFullscreen();
      const vol = frame.accumIndex === 0 ? Kit.filterVolume(this.ctx, this.programs.volFilter, msaa, this.vol, this.volSmooth) : this.vol;

      frame.bindTarget();
      glu.resetState();
      Kit.composite(this.ctx, this.programs.composite, msaa, vol);
      glu.resetState();
      this.drawEmbers(frame, look, world);
    }

    drawEmbers(frame, look, world) {
      const b = this.spec.broken;
      const amount = clamp(b.embers, 0, 1.4);
      const S = this.sprites;
      S.clear();
      const t = frame.time * Math.max(b.drift, 0);
      const heat = look.heat;
      const col = (h) => {
        const k = clamp(h * 3.2 - 0.2, 0, 2.999), i = Math.floor(k), f = k - i;
        const s = 0.18 + 0.5 * h + 1.6 * h * h * h;
        return [0, 1, 2].map((c) => lerp(heat[i * 3 + c], heat[(i + 1) * 3 + c], f) * s);
      };
      const n = Math.min(S.capacity, Math.round(this.embers.length * amount));
      for (let i = 0; i < n; i++) {
        const e = this.embers[i % this.embers.length];
        const u = (e.phase + t * e.speed) % 1;
        const r = b.coreRadius + 0.03 + u * e.len * (1.15 - b.coreRadius);
        const sway = Math.sin(u * 9 + e.phase * 40) * 0.025 * u;
        const p = [e.d[0] * r + e.side[0] * sway, e.d[1] * r + e.side[1] * sway, e.d[2] * r + e.side[2] * sway];
        const p1 = [p[0] + e.d[0] * (0.006 + 0.012 * e.heat), p[1] + e.d[1] * (0.006 + 0.012 * e.heat), p[2] + e.d[2] * (0.006 + 0.012 * e.heat)];
        const h = clamp(0.88 - u * 0.62 + (e.heat - 0.5) * 0.25, 0.25, 1);
        const fade = Math.min(1, u * 8) * (1 - u) * 1.5;
        if (fade <= 0.01) continue;
        S.add(world(p), e.size, col(h), fade * 0.8, i % 3 === 0 ? 1 : 0, world(p1), 0.15);
      }
      S.draw(frame, this.msaa.dist);
    }

    // ---- instance contract ----------------------------------------------------------------------------------------
    get progress() {
      const noise = this.noiseDone ? 1 : this.noiseSteps / Math.max(1, this.noiseTotal);
      return Math.min(0.995, 0.12 * noise + 0.86 * (this.baker?.progress || 0));
    }
    isReady() { return !this.disposed && this.noiseDone && !!this.baker?.previewReady && !!this.baker.textures; }
    isComplete() { return this.isReady() && this.baker.done; }
    update() {
      if (!this.baker) return;
      this.baker.update();
      if (this.baker.version !== this.version) { this.version = this.baker.version; this.needsRedraw = true; }
    }

    /** the eye adapts when the camera closes in on the glowing interior */
    exposureScale(frame) {
      return lerp(0.6, 1, WS.core.math.smoothstep(1.5, 3.9, v3.len(frame.camera.pos)));
    }

    cameraDefaults() {
      const c = this.spec.camera, spec = this.spec;
      const poses = this.layout.chunks.map((ch) => chunkPose(ch, spec.broken, 0));
      const R0 = m3.mul(m3.rotZ(spec.display.axialTilt), m3.rotY(spec.display.spin));
      const toCam = v3.fromAzEl(c.yaw, c.pitch);
      const right = v3.normalize(v3.cross(v3.scale(toCam, -1), [0, 1, 0])), up = v3.cross(right, v3.scale(toCam, -1));
      const th = Math.tan((c.fov * Math.PI) / 360);
      let extent = 1, fit = 0;
      this.layout.chunks.forEach((ch, i) => {
        for (const q of ch.cell.pts) {
          if (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] < 0.9) continue;
          const w = m3.apply(R0, poseForward(poses[i], ch, q));
          extent = Math.max(extent, v3.len(w));
          // distance at which this point sits inside 90 % of a 16:10 frame
          fit = Math.max(fit, v3.dot(w, toCam) + Math.max(Math.abs(v3.dot(w, up)) / (0.9 * th), Math.abs(v3.dot(w, right)) / (0.9 * th * 1.6)));
        }
      });
      return {
        distance: clamp(Math.max(fit, c.distance * 0.92), 3.7, 5.4), yaw: c.yaw, pitch: c.pitch, fov: c.fov,
        minDistance: Math.max(c.minDistance, extent + 0.16), maxDistance: c.maxDistance, surfaceRadius: c.surfaceRadius, target: [0, 0, 0],
      };
    }

    onSpecChange(spec, paths) {
      const live = /^(broken\.(separation|tumble|drift|roughness|coreIntensity|coreTemperature|coreRadius|glow|fissures|tendrils|debris|dust|embers|atmosphere|clouds)$|display\.|star\.|sky\.|camera\.)/;
      if (!paths.length || !paths.every((p) => live.test(p))) return false;
      this.spec = spec;
      this.needsRedraw = true;
      this.coreKey = '';
      return true;
    }

    controls() {
      return [
        { path: 'broken.style', label: 'Failure pattern', group: 'Fracture', type: 'select', options: [['cleft', 'Great rift'], ['wedge', 'Ejected wedge'], ['sunder', 'Sundered']] },
        { path: 'broken.chunks', label: 'Chunks', group: 'Fracture', min: 5, max: 12, step: 1 },
        { path: 'broken.separation', label: 'Separation', group: 'Fracture', min: 0.35, max: 1.8, step: 0.02 },
        { path: 'broken.tumble', label: 'Chunk tilt', group: 'Fracture', min: 0, max: 2, step: 0.05 },
        { path: 'broken.roughness', label: 'Fracture roughness', group: 'Fracture', min: 0.3, max: 1.6, step: 0.05 },
        { path: 'broken.drift', label: 'Drift speed', group: 'Fracture', min: 0, max: 5, step: 0.1 },
        { path: 'broken.glow', label: 'Cataclysm', group: 'Interior', type: 'select', options: [['tectonic', 'Tectonic'], ['frozen', 'Frozen glow'], ['metal', 'Metal core'], ['violet', 'Weapon: violet'], ['cyan', 'Weapon: cyan'], ['green', 'Weapon: green']] },
        { path: 'broken.coreIntensity', label: 'Core brightness', group: 'Interior', min: 0.25, max: 2.2, step: 0.05 },
        { path: 'broken.coreTemperature', label: 'Core temperature (K)', group: 'Interior', min: 2400, max: 5600, step: 50 },
        { path: 'broken.coreRadius', label: 'Core radius', group: 'Interior', min: 0.22, max: 0.44, step: 0.01 },
        { path: 'broken.fissures', label: 'Surface fissures', group: 'Interior', min: 0, max: 2, step: 0.05 },
        { path: 'broken.tendrils', label: 'Magma tendrils', group: 'Interior', min: 0, max: 1.6, step: 0.05 },
        { path: 'broken.debris', label: 'Rock debris', group: 'Debris and gas', min: 0, max: 1, step: 0.05 },
        { path: 'broken.dust', label: 'Dust and gas', group: 'Debris and gas', min: 0, max: 2.5, step: 0.05 },
        { path: 'broken.embers', label: 'Embers', group: 'Debris and gas', min: 0, max: 1.35, step: 0.05 },
        { path: 'broken.world', label: 'Former world', group: 'Surface', type: 'select', options: WORLDS },
        { path: 'broken.atmosphere', label: 'Atmosphere remnant', group: 'Surface', min: 0, max: 2.5, step: 0.05 },
        { path: 'broken.clouds', label: 'Cloud remnant', group: 'Surface', min: 0, max: 1.5, step: 0.05 },
      ];
    }

    getMaps() {
      const t = this.baker?.textures;
      if (!t) return [];
      return [
        { name: 'former_surface_albedo', texture: t.albedo, kind: 'color' },
        { name: 'former_surface_height', texture: t.height, kind: 'height' },
        { name: 'former_surface_normal', texture: t.normal, kind: 'normal' },
        { name: 'former_surface_material', texture: t.material, kind: 'data' },
        { name: 'former_surface_clouds', texture: t.clouds, kind: 'data' },
        { name: 'former_surface_emissive', texture: t.emissive, kind: 'color' },
      ];
    }

    dispose() {
      this.disposed = true;
      this.ctx.queue.clear(this);
      this.baker?.dispose();
      this.msaa?.dispose(); this.vol?.dispose(); this.volSmooth?.dispose(); this.coreCube?.dispose();
      this.warpTex?.dispose(); this.rockTex?.dispose(); this.sprites?.dispose();
      for (const m of this.meshes) m.dispose();
      this.meshes = []; this.rockSets = [];
    }
  }

  WS.registerFamily('broken', {
    async create(ctx, spec) {
      const inst = new BrokenWorld(ctx, spec);
      await inst.init();
      return inst;
    },
  });
})();
