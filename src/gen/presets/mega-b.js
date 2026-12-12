// Megastructures B: Noetic Loom (family 'loom') and Dyson Swarm (family 'dyson').
// familyDefaults describe the baseline machine; named, art-directed variants are walked by seed in a
// finalizer (so an explicit override on the spec is honoured — overrides are merged after presets and
// again after finalizers). Neighbouring seeds never share a variant; small per-seed jitter rides on top.
(function () {
  'use strict';
  const WS = window.WS;
  const C = WS.core.color;
  const hex = C.hex;

  /* ------------------------------------------------------------------ noetic loom */

  // core = cortex glow, synapse = firing colour, accent = second firing colour, fibre = deep white-matter tracts
  // Machine light: luminous but kept off pure "paint" primaries.
  const MINDS = {
    amethyst: { core: '#8463e0', synapse: '#5fd0e8', accent: '#d67ba8', fibre: '#9fb6e8', heart: '#f0e8fa', window: '#ffd9b0', sky: '#4a3a7a' },
    abyssal: { core: '#3f6fd0', synapse: '#69d6cd', accent: '#8a7fd8', fibre: '#7fb6dd', heart: '#e8f2ff', window: '#ffddbc', sky: '#26406e' },
    verdant: { core: '#3fa88a', synapse: '#b6d96f', accent: '#5aa8c8', fibre: '#86c9a8', heart: '#eef8e8', window: '#ffd2a0', sky: '#1d5a50' },
    ember: { core: '#c2546a', synapse: '#e0a86a', accent: '#9a78c0', fibre: '#d8939e', heart: '#f8ece0', window: '#ffe0c0', sky: '#6a3346' },
    glacial: { core: '#6a9fd0', synapse: '#d4ecf4', accent: '#c48fc0', fibre: '#a8cfeb', heart: '#f6fbff', window: '#ffcf9a', sky: '#40607e' },
    auric: { core: '#c9a45e', synapse: '#e8d9a8', accent: '#8fb8c8', fibre: '#d8c79a', heart: '#fff6e2', window: '#ffdab0', sky: '#5a4a30' },
  };

  const HULLS = {
    graphite: { dark: '#4a505e', light: '#aab1c0', gold: '#cf9a50' },
    obsidian: { dark: '#383444', light: '#8d889f', gold: '#bb8850' },
    pearl: { dark: '#747884', light: '#dadde3', gold: '#d3ae71' },
    bronze: { dark: '#4c392b', light: '#aa8c6c', gold: '#dca556' },
  };

  // backdrop worlds (colours authored in sRGB)
  const PLANETS = {
    gas: { bands: ['#3a2416', '#8a5a34', '#c99a66', '#e8d2ab', '#6b3f2a'], atmo: '#ffbf80' },
    jade: { bands: ['#10302a', '#1e5446', '#4c8a6a', '#b6d4b2', '#183c35'], atmo: '#74c8b4' },
    azure: { bands: ['#04122a', '#0b2c55', '#1c5a8c', '#d8e8f2', '#2a4a3a'], atmo: '#5fa8ff' },
    rust: { bands: ['#2a120a', '#6a3018', '#9a5a32', '#c8976c', '#451e12'], atmo: '#ff9a64' },
    rime: { bands: ['#243648', '#52708a', '#9db8cc', '#e8f2fa', '#6c8aa2'], atmo: '#a8d4ff' },
  };

  const mind = (key) => Object.fromEntries(Object.entries(MINDS[key]).filter(([k]) => k !== 'sky').map(([k, v]) => [k, hex(v)]));
  const hull = (key) => Object.assign({ theme: key }, Object.fromEntries(Object.entries(HULLS[key]).map(([k, v]) => [k, hex(v)])));
  const planet = (type, o) => Object.assign({
    type, bands: PLANETS[type].bands.map(hex), atmo: hex(PLANETS[type].atmo),
    distance: 80, rings: false, ringTilt: 0.3, ringRoll: -0.4, screen: [0.8, -0.55], angular: 14,
  }, o || {});

  // Each variant changes silhouette and build, not just hue: ring count, radial/axial profile, hull,
  // filament density, folded-core size/structure and companion world all move together.
  const LOOM_VARIANTS = [
    { name: 'amethyst', note: 'five fine graphite gimbals, medium violet brain, ringed gas giant',
      patch: { sky: { tint: C.hex(MINDS.amethyst.sky) }, loom: {
        colors: mind('amethyst'), hull: hull('graphite'), coreSize: 1.0, fold: 1.0,
        rings: { count: 5, radii: [2.5, 2.1, 1.74, 1.41, 1.1], thickness: 1.0, aspect: 1.0 },
        pods: 1.0, dendrites: 1.0, activity: 1.0, styli: true,
        planet: planet('gas', { angular: 14, rings: true, screen: [0.82, -0.55] }),
      } } },
    { name: 'abyssal', note: 'four deep obsidian rings, wide flat profile, enlarged slow blue core, azure world',
      patch: { sky: { tint: C.hex(MINDS.abyssal.sky) }, loom: {
        colors: mind('abyssal'), hull: hull('obsidian'), coreSize: 1.18, fold: 0.82,
        rings: { count: 4, radii: [2.42, 2.0, 1.6, 1.24], thickness: 1.35, aspect: 0.7 },
        pods: 0.75, dendrites: 1.3, activity: 0.85, styli: true,
        planet: planet('azure', { angular: 12, screen: [-0.9, -0.6] }),
      } } },
    { name: 'verdant', note: 'five slender bronze rings, tall profile, busy green cortex and jade companion',
      patch: { sky: { tint: C.hex(MINDS.verdant.sky) }, loom: {
        colors: mind('verdant'), hull: hull('bronze'), coreSize: 0.9, fold: 1.25,
        rings: { count: 5, radii: [2.55, 2.18, 1.83, 1.5, 1.16], thickness: 0.72, aspect: 1.5 },
        pods: 1.35, dendrites: 1.5, activity: 1.15, styli: true,
        planet: planet('jade', { angular: 13, screen: [0.74, -0.68] }),
      } } },
    { name: 'ember', note: 'three massive bronze rings, compact ember heart, heavily ringed rust world',
      patch: { sky: { tint: C.hex(MINDS.ember.sky) }, loom: {
        colors: mind('ember'), hull: hull('bronze'), coreSize: 0.78, fold: 0.7,
        rings: { count: 3, radii: [2.35, 1.82, 1.34], thickness: 1.6, aspect: 0.85 },
        pods: 0.85, dendrites: 0.8, activity: 1.3, styli: true,
        planet: planet('rust', { angular: 15, rings: true, screen: [-0.84, -0.5] }),
      } } },
    { name: 'glacial', note: 'five hairline pearl rings, huge finely folded pale core, icy rime world',
      patch: { sky: { tint: C.hex(MINDS.glacial.sky) }, loom: {
        colors: mind('glacial'), hull: hull('pearl'), coreSize: 1.22, fold: 1.4,
        rings: { count: 5, radii: [2.6, 2.24, 1.9, 1.57, 1.25], thickness: 0.62, aspect: 1.15 },
        pods: 1.15, dendrites: 1.2, activity: 0.95, styli: true,
        planet: planet('rime', { angular: 16, rings: true, screen: [0.94, -0.62] }),
      } } },
    { name: 'auric', weight: 0.75, note: 'four gilded pearl rings, dense quiet archive, quiet gas giant',
      patch: { sky: { tint: C.hex(MINDS.auric.sky) }, loom: {
        colors: mind('auric'), hull: hull('pearl'), coreSize: 1.0, fold: 1.05,
        rings: { count: 4, radii: [2.48, 2.04, 1.64, 1.28], thickness: 1.1, aspect: 1.3 },
        pods: 1.0, dendrites: 0.95, activity: 0.8, styli: false,
        planet: planet('gas', { angular: 11, screen: [-0.78, -0.7] }),
      } } },
  ];

  /** initial gimbal angles: the best of many random sets for the default view — the neural core stays visible,
   *  every ring reads as its own ellipse and none is seen exactly edge-on */
  function composeRings(L, cam, rng) {
    const { v3, m3 } = WS.core.math;
    const count = L.rings.count;
    const eye = v3.scale(v3.fromAzEl(cam.yaw, cam.pitch), cam.distance);
    const fwd = v3.normalize(v3.scale(eye, -1)), right = v3.normalize(v3.cross(fwd, [0, 1, 0])), up = v3.cross(right, fwd);
    const project = (p) => { const d = v3.sub(p, eye), z = v3.dot(d, fwd); return [v3.dot(d, right) / z, v3.dot(d, up) / z]; };
    const coreR = 0.5 / cam.distance;
    const pick = (a, b) => rng.range(a, b) * (rng.chance(0.5) ? 1 : -1);
    let best = null, bestScore = Infinity;
    for (let n = 0; n < 160; n++) {
      const phases = [pick(0.3, 0.75), pick(0.7, 1.35), pick(0.45, 1.05), pick(0.6, 1.25), pick(0.3, 0.9)].slice(0, count);
      let M = m3.mul(m3.rotZ(L.tilt[1]), m3.rotX(L.tilt[0]));
      const normals = [];
      let score = 0;
      for (let k = 0; k < count; k++) {
        M = m3.mul(M, k % 2 === 0 ? m3.rotY(phases[k]) : m3.rotX(phases[k]));
        const nrm = m3.apply(M, [0, 0, 1]);
        const face = Math.abs(v3.dot(nrm, fwd));
        if (face < 0.2) score += (0.2 - face) * 90;       // edge-on rings collapse into bars
        for (const other of normals) score += Math.max(0, Math.abs(v3.dot(nrm, other)) - 0.78) * 70;
        normals.push(nrm);
        for (let i = 0; i < 90; i++) {
          const a = (i / 90) * Math.PI * 2;
          const p = m3.apply(M, [Math.cos(a) * L.rings.radii[k], Math.sin(a) * L.rings.radii[k], 0]);
          if (v3.dot(p, fwd) > 0) continue;                // behind the core
          const q = project(p), r = Math.hypot(q[0], q[1]) / coreR;
          if (r < 1) score += (1 - r * r) * (k === 0 ? 2.2 : 1.4);
        }
      }
      score += rng.next() * 1.5;
      if (score < bestScore) { bestScore = score; best = phases; }
    }
    return best.map((p) => +p.toFixed(3));
  }

  WS.gen.familyDefaults('loom', (s, rng) => {
    s.star.temperature = rng.int(5100, 6900);
    s.star.intensity = 1.7;
    s.star.azimuth = -(104 + rng.range(-10, 10));
    s.star.elevation = 24 + rng.range(-8, 8);
    s.star.angularRadius = 0.0045;
    s.star.visible = true;
    s.display.exposure = 1.0;
    s.display.bloom = 1.15;
    s.sky.nebula = rng.range(0.25, 0.55);
    s.sky.starDensity = 1.0;
    s.sky.milkyWay = rng.range(0.35, 0.75);
    s.camera = { distance: 7.0, yaw: 0, pitch: -0.1, fov: 38, minDistance: 1.5, maxDistance: 24, surfaceRadius: 0.8 };
    const mind0 = MINDS.amethyst;
    s.loom = {
      variant: null, // chosen by seed walk in the finalizer; an explicit override here is honoured
      colors: Object.fromEntries(Object.entries(mind0).filter(([k]) => k !== 'sky').map(([k, v]) => [k, hex(v)])),
      hull: { theme: null, dark: hex(HULLS.graphite.dark), light: hex(HULLS.graphite.light), gold: hex(HULLS.graphite.gold) },
      coreIntensity: 1.0, coreSize: 1.0, fold: 1.0,
      activity: 1.0,
      pulseRate: 1.0,
      shafts: 1.0,
      lightsIntensity: 1.0,
      rings: { count: 5, speed: 1.0, radii: [2.5, 2.1, 1.74, 1.41, 1.1], phases: [0.52, 1.12, 0.78, -0.9, 0.6], thickness: 1.0, aspect: 1.0 },
      pods: 1.0,
      dendrites: 1.0,
      styli: true,
      traffic: 1.0,
      tilt: [0.12, -0.28],
      coreYaw: 1.15,
      planet: planet('gas'),
    };
  });

  WS.gen.preset('noetic-loom', () => { /* per-seed look is chosen in the finalizer below */ });

  /* ------------------------------------------------------------------ dyson swarm */

  const COLLECTORS = {
    gold: { mirror: '#ffd38a', frame: '#c4913f', back: '#171a24', radiator: '#ff3a10' },
    silver: { mirror: '#dfe8f4', frame: '#a8b0bd', back: '#12151d', radiator: '#ff4a1a' },
    cobalt: { mirror: '#9cc2ff', frame: '#b89050', back: '#0a1430', radiator: '#ff3010' },
    copper: { mirror: '#ffb48a', frame: '#b8683a', back: '#1c1414', radiator: '#ff5020' },
    bronze: { mirror: '#d4b486', frame: '#8a6b48', back: '#181310', radiator: '#e8481c' },
    nickel: { mirror: '#cdd8e2', frame: '#7e8996', back: '#0f1318', radiator: '#f04a20' },
  };
  const collector = (key) => Object.assign({ palette: key }, Object.fromEntries(Object.entries(COLLECTORS[key]).map(([k, v]) => [k, hex(v)])));

  /** orbital shells of a swarm. Angles in degrees, radii in stellar radii. kind: 0 hex mirror, 1 sail, 2 photovoltaic wing */
  function makeBands(style, rng) {
    const bands = [];
    const add = (a, inc, node, o = {}) => bands.push({
      a: +a.toFixed(3), inc: +inc.toFixed(2), node: +node.toFixed(2),
      width: +(o.width ?? rng.range(0.14, 0.3)).toFixed(3),
      thick: +(o.thick ?? rng.range(0.006, 0.03)).toFixed(4),
      size: +(o.size ?? rng.range(0.0095, 0.0145)).toFixed(5),
      weight: +(o.weight ?? 1).toFixed(3),
      lanes: o.lanes ?? rng.int(2, 6),
      arc: +(o.arc ?? 1).toFixed(3),
      phase: +rng.range(0, 360).toFixed(2),
      kind: o.kind ?? rng.weighted([[0, 4], [1, 2], [2, 2]]),
      halo: o.halo ? 1 : 0,
    });
    // thick sparse tori that give the swarm a diffuse three-dimensional body between the ordered shells
    const addHalo = (list) => list.forEach(([a, inc, w, weight]) => add(a, inc + rng.range(-12, 12), rng.range(0, 360),
      { halo: true, width: w, thick: a * rng.range(0.09, 0.16), size: rng.range(0.0075, 0.0098), weight: weight * 0.8 }));
    const n0 = rng.range(0, 360);
    if (style === 'orbital') {
      // three families of coherent planes, radii interleaved
      const planes = [
        { inc: rng.range(-6, 6), node: n0 },
        { inc: rng.range(46, 62), node: n0 + rng.range(60, 110) },
        { inc: -rng.range(36, 54), node: n0 + rng.range(180, 250) },
      ];
      const radii = [1.42, 1.6, 1.84, 2.1, 2.42, 2.78, 3.18, 3.66, 4.25];
      radii.forEach((r, i) => {
        const p = planes[i % 3];
        add(r * rng.range(0.975, 1.025), p.inc + rng.range(-5, 5), p.node + rng.range(-8, 8),
          { weight: i < 5 ? rng.range(0.9, 1.35) : rng.range(0.6, 0.9), width: rng.range(0.16, 0.34) + (i < 3 ? 0 : 0.12) });
      });
    } else if (style === 'cage') {
      // great circles at nearly one radius: a woven spherical cage plus two outer shells
      const k = 9;
      for (let i = 0; i < k; i++) {
        add(1.9 + (i % 3) * 0.08 + rng.range(-0.02, 0.02), 36 + (i % 3) * 22 + rng.range(-5, 5), n0 + i * (360 / k) + rng.range(-8, 8),
          { width: rng.range(0.06, 0.1), weight: 1 });
      }
      add(2.95, rng.range(4, 14), n0 + 20, { width: 0.28, weight: 1.15 });
      add(3.8, -rng.range(18, 30), n0 + 140, { width: 0.26, weight: 0.6 });
    } else if (style === 'disk') {
      // a dense nearly coplanar disk with a few polar loops
      const radii = [1.4, 1.58, 1.77, 1.98, 2.22, 2.5, 2.82, 3.2, 3.65];
      radii.forEach((r, i) => add(r, rng.range(-7, 7), n0 + rng.range(-30, 30), { width: rng.range(0.11, 0.19), weight: i < 6 ? 1.2 : 0.75 }));
      add(2.15, 78 + rng.range(-6, 6), n0 + 40, { width: 0.1, weight: 0.8 });
      add(2.9, -68 + rng.range(-6, 6), n0 + 160, { width: 0.11, weight: 0.55 });
    } else if (style === 'nascent') { // half-built arcs, construction in progress
      const radii = [1.5, 1.75, 2.05, 2.4, 2.85, 3.4, 4.0];
      radii.forEach((r, i) => add(r, rng.range(-30, 30) + (i % 2 ? 40 : -10), n0 + i * 53,
        { arc: i < 2 ? 1 : rng.range(0.35, 0.8), width: rng.range(0.1, 0.18), weight: i < 4 ? 1.1 : 0.6 }));
      addHalo([[1.7, 20, 0.45, 0.7], [2.6, -35, 0.7, 0.4]]);
    } else if (style === 'shell') {
      // dense statite shell: a woven sphere of great circles at closely packed radii
      const k = 11;
      for (let i = 0; i < k; i++) {
        add(1.82 + (i % 4) * 0.07 + rng.range(-0.02, 0.02), 18 + (i % 4) * 37 + rng.range(-5, 5), n0 + i * (360 / k) + rng.range(-8, 8),
          { width: rng.range(0.08, 0.13), weight: 1.05 });
      }
      add(2.72, rng.range(6, 15), n0 + 30, { width: 0.26, weight: 1.0 });
      add(3.42, -rng.range(18, 28), n0 + 150, { width: 0.22, weight: 0.6 });
      addHalo([[1.55, 14, 0.42, 0.9], [2.3, -42, 0.62, 0.75]]);
    } else if (style === 'polar') {
      // polar loops above and below a quiet equatorial belt
      const radii = [1.6, 1.95, 2.35, 2.8, 3.3];
      radii.forEach((r, i) => add(r, (i % 2 ? 72 : -74) + rng.range(-8, 8), n0 + i * 67,
        { width: rng.range(0.08, 0.14), weight: 1.0 }));
      add(2.2, rng.range(-6, 6), n0 + 20, { width: 0.26, weight: 1.2 });
      add(2.9, rng.range(-4, 4), n0 + 160, { width: 0.22, weight: 0.8 });
      addHalo([[1.8, 60, 0.45, 0.7], [2.6, -60, 0.6, 0.6]]);
    } else if (style === 'broken') {
      // an ancient, partly dismantled swarm: short arcs with wide empty quadrants
      const radii = [1.55, 1.85, 2.2, 2.65, 3.15, 3.8];
      radii.forEach((r, i) => add(r, rng.range(-40, 40) + (i % 2 ? 55 : -20), n0 + i * 71,
        { arc: rng.range(0.25, 0.62), width: rng.range(0.08, 0.16), weight: i < 3 ? 0.9 : 0.55 }));
      addHalo([[1.9, 25, 0.5, 0.6], [2.9, -45, 0.7, 0.4]]);
    }
    if (style === 'orbital') addHalo([[1.55, 24, 0.4, 1.35], [2.0, -38, 0.55, 1.4], [2.7, 62, 0.75, 1.0], [3.5, -8, 0.9, 0.55]]);
    else if (style === 'cage') addHalo([[1.5, -20, 0.3, 0.9], [2.35, 50, 0.6, 1.0], [3.3, -60, 0.8, 0.5]]);
    else if (style === 'disk') addHalo([[1.65, 4, 0.8, 1.5], [2.5, -6, 1.0, 1.1], [3.4, 10, 1.2, 0.6]]);
    // an unrecognised style (e.g. from a hand-edited share link) still yields a valid swarm
    return bands.length ? bands : makeBands('orbital', rng);
  }

  // lamp accents are authored as natural warm/cool pairs, never saturated paint
  const WARM = [[1.0, 0.42, 0.18], [0.42, 0.82, 0.72], [1.0, 0.62, 0.3]];
  const COOL = [[0.72, 0.86, 1.0], [1.0, 0.72, 0.42], [0.6, 0.82, 1.0]];
  const FIRE = [[1.0, 0.34, 0.16], [1.0, 0.5, 0.24], [1.0, 0.68, 0.36]];
  const DIM = [[0.92, 0.5, 0.26], [0.7, 0.3, 0.2], [0.86, 0.56, 0.34]];

  // Apparent star size is set by how tightly the shells pack around it (bandScale), leaving camera framing alone.
  const DYSON_VARIANTS = [
    { name: 'golden-rings', note: 'warm sun, three inclined families of golden mirror rings, busy habitats',
      patch: { star: { temperature: 5600 }, dyson: Object.assign({ style: 'orbital', bandScale: 1.0,
        activity: 1.0, corona: 1.0, prominences: 1.0, dust: 1.0, beams: 1.0, glints: 1.0, starPower: 1.0,
        collectors: 118000, habitats: 150, hubs: 15, speed: 1.0,
        beamColor: hex('#68d8e8'), lampColors: WARM }, collector('gold')) } },
    { name: 'statite-shell', note: 'warm-white star inside a dense woven statite shell, cool beacons',
      patch: { star: { temperature: 6150 }, dyson: Object.assign({ style: 'shell', bandScale: 0.92,
        activity: 0.85, corona: 0.8, prominences: 0.7, dust: 1.2, beams: 1.15, glints: 1.3, starPower: 1.05,
        collectors: 142000, habitats: 80, hubs: 20, speed: 0.9,
        beamColor: hex('#7fc8ff'), lampColors: COOL }, collector('gold')) } },
    { name: 'young-swarm', note: 'sparse half-built arcs around a lively yellow star, many construction forges',
      patch: { star: { temperature: 5900 }, dyson: Object.assign({ style: 'nascent', bandScale: 1.08,
        activity: 1.25, corona: 1.25, prominences: 1.3, dust: 0.8, beams: 0.9, glints: 0.8, starPower: 1.1,
        collectors: 58000, habitats: 110, hubs: 8, speed: 0.8,
        beamColor: hex('#8fe6c0'), lampColors: FIRE }, collector('silver')) } },
    { name: 'red-dwarf-copper', note: 'dim copper collectors in a tight disk around an orange-red dwarf',
      patch: { star: { temperature: 3500 }, dyson: Object.assign({ style: 'disk', bandScale: 0.86,
        activity: 0.6, corona: 0.55, prominences: 0.5, dust: 1.1, beams: 0.8, glints: 0.9, starPower: 0.95,
        collectors: 96000, habitats: 130, hubs: 12, speed: 1.1,
        beamColor: hex('#e0a080'), lampColors: FIRE }, collector('copper')) } },
    { name: 'silver-blue', note: 'blue-white star, silver collectors on polar loops and a cool equatorial belt',
      patch: { star: { temperature: 7400 }, dyson: Object.assign({ style: 'polar', bandScale: 1.0,
        activity: 1.1, corona: 1.2, prominences: 1.15, dust: 0.9, beams: 1.0, glints: 1.4, starPower: 1.08,
        collectors: 128000, habitats: 100, hubs: 16, speed: 1.2,
        beamColor: hex('#a8d8ff'), lampColors: COOL }, collector('silver')) } },
    { name: 'ancient-arcs', weight: 0.8, note: 'broken remnants around a dim aged star, tarnished nickel collectors',
      patch: { star: { temperature: 4800 }, dyson: Object.assign({ style: 'broken', bandScale: 1.05,
        activity: 0.35, corona: 0.4, prominences: 0.3, dust: 0.7, beams: 0.45, glints: 0.5, starPower: 0.72,
        collectors: 70000, habitats: 60, hubs: 9, speed: 0.55,
        beamColor: hex('#c0b090'), lampColors: DIM }, collector('nickel')) } },
  ];

  WS.gen.familyDefaults('dyson', (s, rng) => {
    s.star.temperature = rng.int(5400, 5950);
    s.star.intensity = 1.0;
    s.star.visible = false;
    s.star.angularRadius = 0.0047;
    s.display.exposure = 1.0;
    s.display.bloom = 1.0;
    s.sky.nebula = rng.range(0.2, 0.45);
    s.sky.milkyWay = rng.range(0.3, 0.65);
    s.camera = { distance: 6.7, yaw: 0.35, pitch: 0.3, fov: 35, minDistance: 1.25, maxDistance: 40, surfaceRadius: 1.0 };
    const c = COLLECTORS.gold;
    s.dyson = {
      style: 'orbital',
      starClass: 'sol',
      activity: 1.0, corona: 1.0, prominences: 1.0,
      collectors: 110000, habitats: 120, hubs: 14,
      beams: 1.0, dust: 1.0, speed: 1.0,
      palette: 'gold',
      mirror: hex(c.mirror), frame: hex(c.frame), back: hex(c.back), radiator: hex(c.radiator),
      beamColor: hex('#5fe6ff'), lampColors: WARM, bandScale: 1.0,
      glints: 1.0, starPower: 1.0,
      bands: makeBands('orbital', rng.fork('bands')),
      bandsStyle: 'orbital',
    };
  });

  WS.gen.preset('dyson-swarm', (s, rng) => {
    // only the opening camera angle is jittered here; everything that defines the look is chosen below
    s.camera.yaw = +rng.range(-0.2, 0.7).toFixed(3);
    s.camera.pitch = +(s.dyson.style === 'disk' ? rng.range(0.2, 0.34) : rng.range(0.22, 0.42)).toFixed(3);
  });

  /* ------------------------------------------------------------------ seed-walked look (finalizer) */

  function choose(spec, block, options, rng) {
    const want = spec[block] && spec[block].variant;
    let v = options.find((o) => o.name === want);
    if (!v) {
      // walk the list by seed from a per-type start, so neighbouring seeds never share a variant
      const i = (spec.seed + (WS.gen.typeHash(spec.typeId) >>> 0)) % options.length;
      v = options[i];
      // a rare variant may pass its turn to one neither neighbour uses
      if ((v.weight ?? 1) < 1 && rng.fork('rare').range(0, 1) > v.weight) v = options[(i + 2) % options.length];
    }
    return v;
  }

  function tint(h, r, frac) {
    // colour fields may be hex strings (authored) or linear arrays (UI colour pickers)
    const wasHex = typeof h === 'string';
    const lin = wasHex ? C.hex(h) : Array.isArray(h) ? h : [1, 1, 1];
    const k = 1 + r.range(-frac, frac);
    const out = lin.map((v) => Math.min(1, Math.max(0.001, v * k)));
    return wasHex ? C.toHex(out) : out;
  }

  WS.gen.finalizer((spec, rng) => {
    if (spec.typeId === 'noetic-loom') {
      const v = choose(spec, 'loom', LOOM_VARIANTS, rng);
      const r = rng.fork('lathe-look');     // the stream's name is part of every seed's look: keep it
      // capture before the variant patch: it carries its own hull theme and would hide an override
      const hullTheme = spec.loom?.hull?.theme;
      WS.gen.deepMerge(spec, v.patch);
      const L = spec.loom;
      // the renderer reads the three colours, not the theme name, so turn the requested theme into
      // colours here (a late override of theme alone then repaints the hull for real)
      const theme = HULLS[hullTheme];
      if (theme) for (const k of ['dark', 'light', 'gold']) L.hull[k] = hex(theme[k]);
      const j = r.fork('jitter');
      // small per-seed shifts on top of the art direction
      for (const k of ['core', 'synapse', 'accent', 'fibre', 'heart', 'window']) L.colors[k] = tint(L.colors[k], j, 0.045);
      L.coreSize = +(L.coreSize * j.range(0.96, 1.04)).toFixed(3);
      L.fold = +(L.fold * j.range(0.94, 1.06)).toFixed(3);
      L.activity = +(L.activity * j.range(0.92, 1.1)).toFixed(2);
      L.coreYaw = +j.range(0.85, 1.45).toFixed(3);
      L.tilt = [+j.range(0.04, 0.24).toFixed(3), +(j.range(0.14, 0.38) * (j.chance(0.5) ? 1 : -1)).toFixed(3)];
      const radii = L.rings.radii.slice();
      const outer = radii[0] * j.range(0.98, 1.02);
      const ratio = radii[1] / radii[0] * j.range(0.99, 1.01);
      L.rings.radii = radii.map((_, k) => +(outer * Math.pow(ratio, k)).toFixed(3));
      L.rings.thickness = +(L.rings.thickness * j.range(0.94, 1.06)).toFixed(3);
      L.rings.aspect = +(L.rings.aspect * j.range(0.94, 1.06)).toFixed(3);
      L.rings.phases = composeRings(L, spec.camera, r.fork('compose'));
      const P = L.planet;
      const side = P.screen[0] < 0 ? -1 : 1;
      P.screen = [+(side * Math.abs(P.screen[0]) * j.range(0.95, 1.05)).toFixed(3), +(-j.range(0.35, 0.75)).toFixed(3)];
      P.angular = +Math.max(0, P.angular * j.range(0.92, 1.08)).toFixed(2);
      P.seed = j.int(1, 99999);
      P.ringTilt = +j.range(0.2, 0.45).toFixed(3);
      P.ringRoll = +(-side * j.range(0.25, 0.6)).toFixed(3);
      // key light opposite the backdrop world: its lit limb faces the machine
      spec.star.azimuth = +(-side * (104 + j.range(-10, 14))).toFixed(1);
      spec.star.elevation = +(18 + j.range(-6, 14)).toFixed(1);
      L.variant = v.name;
      L.variants = LOOM_VARIANTS.map((o) => o.name);
      L.variantNote = v.note || '';
      return;
    }
    if (spec.typeId === 'dyson-swarm') {
      const v = choose(spec, 'dyson', DYSON_VARIANTS, rng);
      const r = rng.fork('dyson-look');
      WS.gen.deepMerge(spec, v.patch);
      const D = spec.dyson, j = r.fork('jitter');
      // small per-seed shifts; the architecture (style, material, budget) comes from the variant
      spec.star.temperature = Math.round(Math.max(3200, Math.min(7800, spec.star.temperature + j.range(-60, 60))));
      spec.star.color = C.mix(C.blackbody(spec.star.temperature), [1, 1, 1], 0.45);
      D.activity = +(D.activity * j.range(0.93, 1.07)).toFixed(2);
      D.corona = +(D.corona * j.range(0.92, 1.08)).toFixed(2);
      D.prominences = +(D.prominences * j.range(0.92, 1.08)).toFixed(2);
      D.dust = +(D.dust * j.range(0.92, 1.08)).toFixed(2);
      D.collectors = Math.round(D.collectors * j.range(0.97, 1.03) / 500) * 500;
      D.habitats = Math.max(0, Math.round(D.habitats * j.range(0.92, 1.08)));
      D.hubs = Math.max(0, Math.round(D.hubs * j.range(0.92, 1.08)));
      D.mirror = tint(D.mirror, j, 0.035);
      D.frame = tint(D.frame, j, 0.035);
      const scale = D.bandScale ?? 1;
      D.bands = makeBands(D.style, r.fork('bands')).map((b) => {
        b.a = +(b.a * scale * j.range(0.98, 1.02)).toFixed(3);
        b.width = +(b.width * scale).toFixed(3);
        return b;
      });
      D.bandsStyle = D.style;
      D.starClass = v.name;
      D.variant = v.name;
      D.variants = DYSON_VARIANTS.map((o) => o.name);
      D.variantNote = v.note || '';
    }
  });

  WS.gen.megaB = { MINDS, HULLS, PLANETS, COLLECTORS, LOOM_VARIANTS, DYSON_VARIANTS, makeBands };
})();
