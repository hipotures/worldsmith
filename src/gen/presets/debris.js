// Debris-field families: asteroid belt ('asteroids') and shattered world ('shattered').
// familyDefaults + type presets. Every random choice comes from the spec rng, so type + seed => same scene.
(function () {
  'use strict';
  const WS = window.WS;
  const C = WS.core.color;
  const hex = C.hex;

  const tint = (rng, c, amt) => { const k = 1 + (rng.next() * 2 - 1) * amt; return c.map((v) => v * k); };

  // ---- art-directed variants, chosen by walking the list by seed ---------------------------------------------------
  // The same pattern as src/gen/palettes.js: neighbouring seeds never land on the same variant. The choice is made
  // in a finalizer (so an explicit spec.<block>.variant override can be honoured after the preset has merged), and a
  // small forked jitter is added on top. No draws are taken from the preset stream, so unrelated details stay put.
  const HEX = /^#[0-9a-f]{6}$/i;
  const NUMERIC_JITTER = new Set(['separation', 'tumble', 'drift', 'scatter', 'coreIntensity', 'coreTemperature',
    'coreRadius', 'fissures', 'tendrils', 'debris', 'dust', 'embers', 'atmosphere', 'clouds', 'hotSize',
    'bandStrength', 'plateStrength', 'fissureDepth', 'glareStrength', 'steam', 'expansion', 'asymmetry',
    'cooling', 'ring', 'density', 'thickness', 'width', 'sizeAlpha', 'sizeMax', 'shear', 'coreTurb']);

  function patchValues(v, rng, jitter, key) {
    if (typeof v === 'string' && HEX.test(v)) {
      const c = C.hex(v), k = 1 + rng.range(-0.035, 0.035) * jitter;
      return [c[0] * k, c[1] * k, c[2] * k];
    }
    if (Array.isArray(v)) return v.map((x) => patchValues(x, rng, jitter, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, patchValues(x, rng, jitter, k)]));
    if (typeof v === 'number' && NUMERIC_JITTER.has(key)) return v * (1 + rng.range(-0.04, 0.04) * jitter);
    return v;
  }

  function pickVariant(spec, block, options, rng, label) {
    const cur = spec[block] && spec[block].variant;
    const want = typeof cur === 'string' ? cur : cur && (cur.name || cur.variant);
    let v = options.find((o) => o.name === want);
    if (!v) { // seed walk from a per-type start, with rare variants passing their turn to a neighbour's neighbour
      const i = (spec.seed + (WS.core.rng.hashString(spec.typeId) >>> 0)) % options.length;
      v = options[i];
      if ((v.weight ?? 1) < 1 && rng.fork(label + ':rare').range(0, 1) > v.weight) v = options[(i + 2) % options.length];
    }
    spec[block].variant = v.name;
    spec[block].variantLabel = v.label || v.name;
    return v;
  }

  function applyVariant(spec, block, variant, rng, label, skip = null) {
    const j = rng.fork(label + ':jitter'), jitter = variant.jitter ?? 1;
    const patch = {}, global = variant.spec || {};
    for (const [k, v] of Object.entries(variant)) {
      if (k === 'name' || k === 'label' || k === 'surfaceLabel' || k === 'weight' || k === 'note' || k === 'jitter' || k === 'spec') continue;
      if (skip && skip.has(k)) continue;
      patch[k] = patchValues(v, j, jitter, k);
    }
    WS.gen.deepMerge(spec, { [block]: patch });
    const gp = {};
    for (const [k, v] of Object.entries(global)) gp[k] = patchValues(v, j, jitter, k);
    if (Object.keys(gp).length) WS.gen.deepMerge(spec, gp);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Asteroid belt
  // ---------------------------------------------------------------------------------------------------------------
  // Material slots: 0 carbonaceous (C), 1 silicate (S), 2 metallic (M), 3 special (hydrated / ice / basalt).
  // a/b = two albedo tones (linear, authored in sRGB hex), metal = metalness of exposed patches, f0 = metal colour.
  const MAT = {
    C: { a: '#3c3935', b: '#4a4038', metal: 0.0, rough: 0.95, f0: '#6a625a' },
    Cblue: { a: '#363a3f', b: '#2f3032', metal: 0.0, rough: 0.93, f0: '#60666c' },
    S: { a: '#8a7461', b: '#7b7152', metal: 0.04, rough: 0.88, f0: '#9a8a78' },
    Sred: { a: '#94705a', b: '#6e6050', metal: 0.03, rough: 0.9, f0: '#9a7a66' },
    M: { a: '#817b73', b: '#6e6254', metal: 0.75, rough: 0.46, f0: '#bdb3a5' },
    Mgold: { a: '#7c6e55', b: '#8a8078', metal: 0.85, rough: 0.4, f0: '#caa86a' },
    ICE: { a: '#9aa6ae', b: '#5a5e63', metal: 0.0, rough: 0.55, f0: '#c8d4dc' },
    BASALT: { a: '#5e5650', b: '#73605a', metal: 0.05, rough: 0.85, f0: '#8a8078' },
    OLIVINE: { a: '#7a7446', b: '#8a6a44', metal: 0.05, rough: 0.7, f0: '#a0a060' },
    THOLIN: { a: '#7c5c46', b: '#6b4d3d', metal: 0.02, rough: 0.91, f0: '#9a7a64' },
  };

  const COMPOSITIONS = {
    stony: { label: 'Silicate-rich', mats: ['C', 'S', 'M', 'OLIVINE'], weights: [0.2, 0.6, 0.12, 0.08], dust: '#c7a27c', exposure: 1.65, veins: ['#8a8f3c', '#c8903c'] },
    rust: { label: 'Iron-oxide silicate', mats: ['C', 'Sred', 'M', 'BASALT'], weights: [0.18, 0.62, 0.08, 0.12], dust: '#c48c66', exposure: 1.7, veins: ['#c0582a', '#3a9a80'] },
    carbon: { label: 'Carbonaceous', mats: ['C', 'S', 'M', 'Cblue'], weights: [0.55, 0.18, 0.07, 0.2], dust: '#a59384', exposure: 2.5, veins: ['#4a7a9a', '#8a6ab0'] },
    metal: { label: 'Metal-rich', mats: ['C', 'S', 'Mgold', 'M'], weights: [0.14, 0.26, 0.38, 0.22], dust: '#b9a794', exposure: 1.65, veins: ['#e0aa48', '#d88a60'] },
    ice: { label: 'Icy outer belt', mats: ['Cblue', 'S', 'M', 'ICE'], weights: [0.38, 0.14, 0.06, 0.42], dust: '#a9bccd', exposure: 1.55, veins: ['#bfe6f6', '#7ac0e0'] },
  };

  const PLANETS = {
    jovian: { label: 'Banded gas giant', zone: '#e3d5b8', belt: '#b08c6a', dark: '#7d5c46', storm: '#c25a36', polar: '#7f8488', haze: '#d8ccb4', bands: 13, ringChance: 0.15, turb: 1.0 },
    saturnine: { label: 'Ringed gas giant', zone: '#ead6ac', belt: '#caa878', dark: '#a58457', storm: '#efe3c4', polar: '#9a9184', haze: '#e4cf9c', bands: 17, ringChance: 0.95, turb: 0.45 },
    ice: { label: 'Ice giant', zone: '#a9dce4', belt: '#6eaed0', dark: '#4a7fb0', storm: '#e8f4ff', polar: '#7fb6c8', haze: '#a8dcf2', bands: 7, ringChance: 0.4, turb: 0.35 },
    rust: { label: 'Hot rust giant', zone: '#dca678', belt: '#a85a38', dark: '#5e2c20', storm: '#f2c696', polar: '#7a4a3c', haze: '#e8a276', bands: 10, ringChance: 0.25, turb: 1.25 },
    violet: { label: 'Violet methane giant', zone: '#cfc0e6', belt: '#8e7cbc', dark: '#4c4288', storm: '#f2e6ff', polar: '#6e6aa0', haze: '#b6a8ee', bands: 11, ringChance: 0.35, turb: 0.8 },
  };

  const matPatch = (id, over = {}) => Object.assign({ id, a: MAT[id].a, b: MAT[id].b, metal: MAT[id].metal, rough: MAT[id].rough, f0: MAT[id].f0 }, over);
  const planetPatch = (kind, over = {}) => {
    const p = PLANETS[kind];
    return Object.assign({ visible: true, kind, label: p.label, zone: p.zone, belt: p.belt, dark: p.dark,
      storm: p.storm, polar: p.polar, haze: p.haze, bands: p.bands, turbulence: p.turb,
      ring: { enabled: p.ringChance > 0.5, color: kind === 'ice' ? '#8a96a0' : '#c8b498', opacity: kind === 'ice' ? 0.45 : 0.85 } }, over);
  };

  // one named belt geology per kind of asteroid; the seed walk below picks which one a given belt is
  const ASTEROID_VARIANTS = [
    { name: 'carbonaceous', label: 'Carbonaceous', weight: 0.85,
      composition: 'carbon', compositionLabel: 'Carbonaceous',
      materials: [matPatch('C'), matPatch('Cblue'), matPatch('S'), matPatch('M')],
      weights: [0.58, 0.22, 0.13, 0.07], dustColor: '#948f87', veinColor: '#76858a', veins: 0.4,
      density: 0.9, sizeAlpha: 2.5, sizeMax: 0.36, width: 33, thickness: 2.2, dust: 1.15,
      paint: '#b7a480', lightColor: '#e6d4b2', planet: { visible: false },
      spec: { star: { temperature: 5700 }, display: { exposure: 1.45 }, physical: { belt: { composition: 'Carbonaceous' } } } },
    { name: 'stony', label: 'Stony silicate',
      composition: 'stony', compositionLabel: 'Silicate-rich',
      materials: [matPatch('C'), matPatch('S'), matPatch('M'), matPatch('OLIVINE')],
      weights: [0.2, 0.6, 0.12, 0.08], dustColor: '#c2a27c', veinColor: '#94824a', veins: 0.75,
      density: 1.05, sizeAlpha: 2.15, sizeMax: 0.42, width: 30, thickness: 2.4, dust: 1.0,
      paint: '#c8a25a', lightColor: '#ffd29a', planet: planetPatch('jovian'),
      spec: { star: { temperature: 5900 }, display: { exposure: 1.35 }, physical: { belt: { composition: 'Silicate-rich' } } } },
    { name: 'nickel-iron', label: 'Metallic nickel-iron',
      composition: 'metal', compositionLabel: 'Metal-rich',
      materials: [matPatch('C'), matPatch('S'), matPatch('Mgold'), matPatch('M')],
      weights: [0.14, 0.26, 0.38, 0.22], dustColor: '#b6ab99', veinColor: '#c9a164', veins: 0.85,
      density: 1.2, sizeAlpha: 2.0, sizeMax: 0.45, width: 28, thickness: 2.2, dust: 0.85,
      paint: '#d8d4c8', lightColor: '#ffe6c0', planet: planetPatch('saturnine'),
      spec: { star: { temperature: 6100 }, display: { exposure: 1.55 }, physical: { belt: { composition: 'Metal-rich' } } } },
    { name: 'icy', label: 'Icy blue-grey',
      composition: 'ice', compositionLabel: 'Icy outer belt',
      materials: [matPatch('Cblue'), matPatch('S'), matPatch('M'), matPatch('ICE')],
      weights: [0.38, 0.14, 0.06, 0.42], dustColor: '#b0bfcc', veinColor: '#b6d6e4', veins: 0.6,
      density: 0.85, sizeAlpha: 2.55, sizeMax: 0.38, width: 34, thickness: 2.8, dust: 1.25,
      paint: '#9aa9b4', lightColor: '#cfe6ff', planet: planetPatch('ice'),
      spec: { star: { temperature: 7100 }, display: { exposure: 1.5 }, physical: { belt: { composition: 'Icy outer belt' } } } },
    { name: 'tholin', label: 'Reddish tholin',
      composition: 'rust', compositionLabel: 'Tholin-stained silicate',
      materials: [matPatch('C'), matPatch('Sred'), matPatch('BASALT'), matPatch('THOLIN')],
      weights: [0.2, 0.42, 0.14, 0.24], dustColor: '#b08a70', veinColor: '#a97850', veins: 0.65,
      density: 1.0, sizeAlpha: 2.25, sizeMax: 0.4, width: 31, thickness: 2.5, dust: 1.1,
      paint: '#b8572e', lightColor: '#ffc27a', planet: planetPatch('rust'),
      spec: { star: { temperature: 4900 }, display: { exposure: 1.6 }, physical: { belt: { composition: 'Tholin-stained silicate' } } } },
  ];

  const NAME_A = ['Ves', 'Pall', 'Hyg', 'Cer', 'Kor', 'Tal', 'Aur', 'Ost', 'Nyx', 'Vor', 'Dra', 'Ish', 'Mir', 'Sed', 'Teth', 'Orr', 'Cael', 'Ryn', 'Ulm', 'Zan', 'Psy', 'Eun', 'Iri', 'Hek'];
  const NAME_B = ['ta', 'as', 'iea', 'es', 'ion', 'ara', 'os', 'une', 'is', 'eth', 'ium', 'ova', 'anthe', 'ix', 'ordia', 'una', 'ek', 'alis'];
  const bodyName = (rng) => {
    const n = rng.pick(NAME_A) + rng.pick(NAME_B);
    return rng.chance(0.55) ? `${rng.int(11, 9800)} ${n}` : n;
  };

  const SHAPES = ['potato', 'shard', 'rubble', 'binary', 'cratered', 'slab', 'ridged', 'lumpy'];

  WS.gen.familyDefaults('asteroids', (spec, rng) => {
    Object.assign(spec.star, {
      temperature: Math.round(rng.range(5100, 6300)),
      intensity: 1.15,
      azimuth: -100 + rng.range(-9, 7),
      elevation: rng.range(9, 17),
      angularRadius: 0.0046,
      visible: true,
    });
    Object.assign(spec.camera, {
      distance: 5.5, yaw: 0, pitch: 0.12, fov: 35, minDistance: 1.32, maxDistance: 70, surfaceRadius: 1.05,
    });
    Object.assign(spec.display, { exposure: 1.35, bloom: 1.0, rotationSpeed: 0, axialTilt: 0, spin: 0 });
    Object.assign(spec.sky, { nebula: rng.range(0.18, 0.5), starDensity: 1.0, milkyWay: rng.range(0.35, 0.8) });
    spec.belt = {
      composition: 'stony',
      density: 1.0,
      dust: 1.0,
      dustColor: hex('#c7a27c'),
      thickness: 2.4,
      width: 30,
      sizeAlpha: 2.15,
      sizeMax: 0.42,
      roll: rng.range(-11, 11),
      outposts: true,
      activity: 1.0,
      lights: 1.0,
      paint: hex('#c8a25a'),
      lightColor: hex('#ffd29a'),
      materials: [],
      weights: [],
      planet: {},
      hero: {},
      bodies: [],
    };
  });

  WS.gen.preset('asteroids', (spec, rng) => {
    const b = spec.belt;
    const comp = rng.weighted([['stony', 0.34], ['rust', 0.16], ['carbon', 0.18], ['metal', 0.18], ['ice', 0.14]]);
    const c = COMPOSITIONS[comp];
    b.composition = comp;
    b.compositionLabel = c.label;
    b.weights = c.weights.slice();
    b.materials = c.mats.map((id) => {
      const m = MAT[id];
      return { id, a: tint(rng, hex(m.a), 0.08), b: tint(rng, hex(m.b), 0.1), metal: m.metal, rough: m.rough, f0: hex(m.f0) };
    });
    b.dustColor = tint(rng, hex(c.dust), 0.07);
    b.veinColor = tint(rng, hex(rng.pick(c.veins)), 0.08);
    b.veins = rng.range(0.55, 1.0);
    spec.display.exposure = c.exposure;
    if (comp === 'ice') spec.star.temperature = Math.round(rng.range(6000, 7800));
    if (comp === 'rust') spec.star.temperature = Math.round(rng.range(4300, 5400));
    // mirrored compositions: star on the left or right, planet and set pieces opposite
    b.mirror = rng.chance(0.4) ? -1 : 1;
    spec.star.azimuth *= b.mirror;
    // framing varies per belt: everything below is placed relative to this default view
    spec.camera.pitch = rng.range(0.07, 0.19);
    spec.camera.yaw = rng.range(-0.28, 0.28);
    spec.camera.distance = rng.range(5.0, 6.2);
    const yawDeg = spec.camera.yaw * (180 / Math.PI);
    spec.star.azimuth += yawDeg;
    b.dust = rng.range(0.8, 1.25);
    b.thickness = rng.range(1.9, 3.1);
    b.paint = hex(rng.pick(['#c9a052', '#b8572e', '#d8d4c8', '#4f8a86', '#c8b040']));
    b.lightColor = hex(rng.pick(['#ffd29a', '#ffc27a', '#ffe6c0', '#b8e0ff']));

    const planetKind = rng.weighted([['jovian', 0.32], ['saturnine', 0.26], ['ice', 0.18], ['rust', 0.12], ['violet', 0.12]]);
    const p = PLANETS[planetKind];
    b.planet = {
      visible: true,
      kind: planetKind,
      label: p.label,
      zone: tint(rng, hex(p.zone), 0.06), belt: tint(rng, hex(p.belt), 0.08), dark: tint(rng, hex(p.dark), 0.1),
      storm: hex(p.storm), polar: hex(p.polar), haze: hex(p.haze),
      bands: p.bands * rng.range(0.85, 1.2),
      turbulence: p.turb * rng.range(0.8, 1.2),
      seed: rng.int(1, 1000000),
      // placement relative to the default view (degrees); azimuth 180 = straight ahead of the camera
      azimuth: 180 + yawDeg - b.mirror * rng.range(19.5, 25.5),
      // slightly above the view axis of the default camera, whatever its pitch
      elevation: rng.range(4.5, 8.5) - spec.camera.pitch * (180 / Math.PI),
      angularRadius: rng.range(9.0, 11.5),
      tilt: rng.range(-24, 24),
      ring: {
        enabled: rng.chance(p.ringChance),
        inner: rng.range(1.35, 1.55),
        outer: rng.range(2.1, 2.45),
        color: tint(rng, hex(planetKind === 'ice' ? '#8a96a0' : '#c8b498'), 0.1),
        opacity: planetKind === 'ice' ? rng.range(0.3, 0.55) : rng.range(0.75, 1.0),
        seed: rng.int(1, 100000),
      },
    };

    // the central rock favours the brighter minerals so it reads well; very dark ones are lifted slightly
    const heroMat = rng.weighted(b.weights.map((w, i) => [i, (w + 0.08) * (0.25 + 5 * C.luma(b.materials[i].a))]));
    b.hero = {
      shape: rng.weighted([['potato', 0.34], ['cratered', 0.22], ['rubble', 0.12], ['binary', 0.14], ['slab', 0.18]]),
      material: heroMat,
      brightness: Math.min(2.1, Math.max(1, 0.13 / C.luma(b.materials[heroMat].a))),
      seed: rng.int(1, 1000000),
      spin: rng.range(0, Math.PI * 2),
      spinRate: rng.range(0.004, 0.009) * (rng.chance(0.5) ? 1 : -1),
      name: bodyName(rng),
    };

    const pickMat = () => rng.weighted(b.weights.map((w, i) => [i, w + 0.02]));
    // three named large bodies placed around the default composition (az 180 = ahead, negative = left)
    const slots = [
      { az: rng.range(-163, -154), el: rng.range(-5.5, -1.5), dist: rng.range(19, 25), r: rng.range(1.6, 2.1) },
      { az: rng.range(166, 172), el: rng.range(-10, -6.5), dist: rng.range(34, 44), r: rng.range(2.6, 3.6) },
      { az: rng.range(124, 136), el: rng.range(4, 9), dist: rng.range(12, 15), r: rng.range(0.6, 0.85) },
    ];
    b.bodies = slots.map((s, i) => ({
      name: bodyName(rng),
      radius: s.r, azimuth: (b.mirror < 0 ? -s.az : s.az) + yawDeg, elevation: s.el, distance: s.dist,
      shape: rng.pick(SHAPES.filter((x) => x !== 'binary' || i !== 2)),
      material: pickMat(),
      seed: rng.int(1, 1000000),
      outpost: i < 2,
    }));
    spec.physical.radiusKm = Math.round(rng.range(380, 620));
    spec.physical.belt = { composition: c.label, largestBody: b.hero.name, namedBodies: [b.hero.name, ...b.bodies.map((x) => x.name)] };
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Shattered world
  // ---------------------------------------------------------------------------------------------------------------
  const CRUSTS = {
    terran: { label: 'Living world', ocean: '#0b2640', shallow: '#17505e', low: '#2e4720', high: '#7a6642', rock: '#56493c', ice: '#d8e2ea', sea: 0.54, iceLat: 0.8, cities: 1.0, cloud: 0.35 },
    desert: { label: 'Desert world', ocean: '#3a2414', shallow: '#6a4024', low: '#a26b38', high: '#c89860', rock: '#6a442a', ice: '#d8c8a8', sea: 0.18, iceLat: 0.93, cities: 0.55, cloud: 0.1 },
    ice: { label: 'Frozen world', ocean: '#6a90a8', shallow: '#9abcd0', low: '#c8d8e2', high: '#e4ecf2', rock: '#4a4a52', ice: '#eef4f8', sea: 0.4, iceLat: 0.35, cities: 0.4, cloud: 0.2 },
    barren: { label: 'Barren world', ocean: '#3a3632', shallow: '#55504a', low: '#6e6860', high: '#8e867c', rock: '#45413c', ice: '#b8b4ac', sea: 0.05, iceLat: 0.97, cities: 0.0, cloud: 0.0 },
    ocean: { label: 'Ocean world', ocean: '#08203a', shallow: '#136070', low: '#35552a', high: '#80744e', rock: '#4a4238', ice: '#e0eaf0', sea: 0.78, iceLat: 0.78, cities: 0.7, cloud: 0.45 },
    volcanic: { label: 'Volcanic world', ocean: '#140c0a', shallow: '#2a1612', low: '#2e2420', high: '#4a3a30', rock: '#1c1614', ice: '#806858', sea: 0.2, iceLat: 0.99, cities: 0.15, cloud: 0.15 },
  };
  // the crust the preset started from, before any override; lets the variant label respect an explicit "Former world"
  const BASE_CRUST = new WeakMap();

  // rebuild a crust's surface (palette, sea, ice, cities, clouds) from its authored recipe
  function applyCrust(s, crust, rng) {
    const k = CRUSTS[crust];
    s.colors = {
      ocean: tint(rng, hex(k.ocean), 0.1), shallow: tint(rng, hex(k.shallow), 0.1), low: tint(rng, hex(k.low), 0.12),
      high: tint(rng, hex(k.high), 0.1), rock: tint(rng, hex(k.rock), 0.08), ice: hex(k.ice),
    };
    s.seaLevel = k.sea + rng.range(-0.04, 0.04);
    s.iceLatitude = k.iceLat;
    s.cities = k.cities * rng.range(0.6, 1.0);
    s.clouds = k.cloud * rng.range(0.7, 1.2);
  }

  // A strike leaves a particular geology and a particular amount of heat behind. Each variant changes the core
  // colour, the natural rock palette of the surviving crust, the dust and the spread of the ejecta together.
  const SHATTER_VARIANTS = [
    { name: 'white-gold', label: 'White-gold core', surfaceLabel: 'Living world',
      glow: 'white', glowTint: [1.04, 1.0, 0.94, 0.5], coreTemperature: 5600, coreIntensity: 1.25, cooling: 0.3,
      plasma: 0, expansion: 1.22, asymmetry: 0.7, fragments: 34, ring: 1.2, tumble: 0.9, shear: 0.18, coreTurb: 0.8,
      colors: { ocean: '#14364a', shallow: '#2b5f6a', low: '#4a5536', high: '#8a7350', rock: '#5a4d40', ice: '#cfdae2' },
      seaLevel: 0.42, iceLatitude: 0.86, cities: 0.7, clouds: 0.3,
      dustColor: '#a89176', dust: 1.1, debris: 1.05, embers: 1.1, ringColor: '#c8b8a2' },
    { name: 'deep-red', label: 'Deep red core', surfaceLabel: 'Volcanic world',
      glow: 'red', glowTint: [1.5, 0.52, 0.24, 0.68], coreTemperature: 4100, coreIntensity: 1.15, cooling: 0.45,
      plasma: 0, expansion: 0.86, asymmetry: 1.05, fragments: 40, ring: 0.6, tumble: 1.1, shear: 0.05, coreTurb: 1.15,
      colors: { ocean: '#1a1210', shallow: '#3a201a', low: '#3a302a', high: '#5e4a3a', rock: '#2a2220', ice: '#8b7b6e' },
      seaLevel: 0.16, iceLatitude: 0.97, cities: 0.12, clouds: 0.12,
      dustColor: '#6f5a4c', dust: 1.45, debris: 1.2, embers: 1.3, ringColor: '#8e7560' },
    { name: 'blue-plasma', label: 'Blue-white plasma core', surfaceLabel: 'Frozen world',
      glow: 'blue', glowTint: [0.42, 0.72, 1.85, 0.82], coreTemperature: 5500, coreIntensity: 0.95, cooling: 0.38,
      plasma: 1.25, plasmaColor: '#6ab4f0', expansion: 1.35, asymmetry: 0.9, fragments: 28, ring: 1.35, tumble: 1.2, shear: 0.3, coreTurb: 1.3,
      colors: { ocean: '#1a3348', shallow: '#3b6076', low: '#7a8790', high: '#a9b3b8', rock: '#4a4f58', ice: '#dbe6ee' },
      seaLevel: 0.5, iceLatitude: 0.4, cities: 0.5, clouds: 0.28,
      dustColor: '#8a9aa8', dust: 0.8, debris: 1.0, embers: 0.8, ringColor: '#a6b6c2' },
    { name: 'nearly-extinct', label: 'Nearly extinct core', surfaceLabel: 'Barren world',
      glow: 'red', glowTint: [1.25, 0.62, 0.42, 0.35], coreTemperature: 2900, coreIntensity: 0.45, cooling: 0.85,
      plasma: 0, expansion: 1.5, asymmetry: 0.55, fragments: 22, ring: 1.5, tumble: 0.55, shear: 0.1, coreTurb: 0.5,
      colors: { ocean: '#2e2c2a', shallow: '#4c4844', low: '#6e6a62', high: '#908a80', rock: '#46433e', ice: '#b8b4ac' },
      seaLevel: 0.1, iceLatitude: 0.94, cities: 0.0, clouds: 0.0,
      dustColor: '#7e766c', dust: 0.5, debris: 0.75, embers: 0.3, ringColor: '#9a9a90' },
    { name: 'golden-ash', label: 'Warm ash and pale gold', surfaceLabel: 'Desert world',
      glow: 'gold', glowTint: [1, 1, 1, 0], coreTemperature: 4500, coreIntensity: 1.0, cooling: 0.55,
      plasma: 0, expansion: 1.05, asymmetry: 1.15, fragments: 36, ring: 0.9, tumble: 1.0, shear: 0.45, coreTurb: 0.95,
      colors: { ocean: '#3a2a1c', shallow: '#6a4c30', low: '#a08155', high: '#c2a276', rock: '#6e5238', ice: '#d8cbb0' },
      seaLevel: 0.22, iceLatitude: 0.9, cities: 0.3, clouds: 0.15,
      dustColor: '#b29a78', dust: 1.25, debris: 1.15, embers: 1.0, ringColor: '#c2ad8e' },
  ];
  // fields owned by the chosen crust: a variant must leave these alone when the crust is set explicitly
  const SHATTER_SURFACE = new Set(['colors', 'seaLevel', 'iceLatitude', 'cities', 'clouds']);

  WS.gen.familyDefaults('shattered', (spec, rng) => {
    Object.assign(spec.star, {
      temperature: Math.round(rng.range(5600, 7200)),
      intensity: 1.35,
      azimuth: rng.range(-84, -62),
      elevation: rng.range(14, 30),
      angularRadius: 0.0046,
      visible: true,
    });
    Object.assign(spec.camera, {
      distance: 8.3, yaw: 0, pitch: 0.2, fov: 35, minDistance: 1.15, maxDistance: 45, surfaceRadius: 0.62,
    });
    Object.assign(spec.display, { exposure: 1.2, bloom: 1.05, rotationSpeed: 0, axialTilt: 0, spin: 0 });
    Object.assign(spec.sky, { nebula: rng.range(0.15, 0.55), starDensity: 1.0, milkyWay: rng.range(0.3, 0.8) });
    spec.shatter = {
      crust: 'terran',
      expansion: 1.0,
      tumble: 1.0,
      coreIntensity: 1.0,
      coreTemperature: 4300,
      cooling: 0.35,
      dust: 1.0,
      debris: 1.0,
      embers: 1.0,
      ring: 1.0,
      plasma: 0.0,
      plasmaColor: hex('#6ab8ff'),
      dustColor: hex('#8a6a58'),
      fragments: 30,
      coreTurb: 1.0,
      shear: 0.0,
      seed: 1,
      impactAzimuth: 20,
      impactElevation: 14,
      ringAzimuth: 30,
      ringTilt: 14,
      cities: 1.0,
      colors: {},
    };
  });

  WS.gen.preset('shattered', (spec, rng) => {
    const s = spec.shatter;
    const crust = rng.weighted([['terran', 0.34], ['desert', 0.16], ['ice', 0.14], ['barren', 0.1], ['ocean', 0.14], ['volcanic', 0.12]]);
    const k = CRUSTS[crust];
    s.crust = crust;
    s.crustLabel = k.label;
    BASE_CRUST.set(spec, crust);
    applyCrust(s, crust, rng);
    // how long ago the strike happened: young cataclysms are compact, white hot and choked with gas;
    // old ones are wide, cooled and have settled into a ring
    const age = rng.next();
    s.age = age;
    const mix = (a, b) => a + (b - a) * age;
    s.expansion = mix(0.72, 1.34) * rng.range(0.95, 1.05);
    s.cooling = mix(0.12, 0.66) + rng.range(-0.05, 0.05);
    s.coreIntensity = mix(1.22, 0.82) * rng.range(0.94, 1.06);
    s.dust = mix(1.3, 0.6) * rng.range(0.9, 1.1);
    s.ring = mix(0.3, 1.45) * rng.range(0.85, 1.15);
    s.embers = mix(1.35, 0.6);
    s.debris = mix(0.85, 1.2);
    const glow = rng.weighted([['gold', 0.46], ['white', 0.2], ['red', 0.22], ['blue', 0.12]]);
    s.glow = glow;
    // tint of the exposed core and its gas: rgb + strength (blue = a core still saturated with weapon energy)
    s.glowTint = { gold: [1, 1, 1, 0], white: [1.04, 1.0, 0.96, 0.55], red: [1.65, 0.46, 0.2, 0.62], blue: [0.36, 0.66, 1.95, 0.8] }[glow];
    if (glow === 'red') s.coreIntensity *= 1.2;
    if (glow === 'blue') s.coreIntensity *= 0.84;
    // how the world came apart: a radial burst, cleaved into two halves, or blown out through one side
    s.pattern = rng.weighted([['burst', 0.5], ['cleave', 0.28], ['jet', 0.22]]);
    // (the red look comes from the tint; the temperature mostly sets brightness)
    s.coreTemperature = Math.round({ gold: rng.range(4100, 4700), white: rng.range(5300, 6000), red: rng.range(3950, 4350), blue: rng.range(5200, 5800) }[glow]);
    s.fragments = rng.int(20, 42);
    s.asymmetry = rng.range(0.4, 1.15);
    s.seed = rng.int(1, 1000000);
    const side = rng.chance(0.5) ? 1 : -1;
    s.impactAzimuth = side * rng.range(28, 72);
    s.impactElevation = rng.range(-12, 32);
    s.ringAzimuth = rng.range(0, 360);
    s.ringTilt = rng.range(5, 30);
    const plasma = rng.weighted([['none', 0.5], ['blue', 0.2], ['violet', 0.17], ['teal', 0.13]]);
    s.plasma = plasma === 'none' ? 0 : rng.range(0.7, 1.3) * mix(1.2, 0.7);
    s.plasmaColor = hex({ none: '#6ab8ff', blue: '#4a98ff', violet: '#9a5cff', teal: '#2ee6cc' }[plasma]);
    s.dustColor = tint(rng, hex(rng.pick(['#8a6a58', '#9a5e48', '#6c6872', '#a07a54', '#665e6e', '#7a7068'])), 0.08);
    // framing: star on either side, the view slightly turned and tilted per world
    spec.star.azimuth = -side * rng.range(52, 96);
    spec.camera.pitch = rng.range(0.04, 0.4);
    spec.camera.yaw = rng.range(-0.2, 0.2);
    spec.camera.distance = 8.3 * (0.92 + 0.16 * age);
    spec.physical.radiusKm = Math.round(rng.range(4200, 8200));
    spec.physical.formerWorld = k.label;
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Broken world: six ways for a planet to come apart. Each is a coherent geology, not a hue slider.
  // ---------------------------------------------------------------------------------------------------------------
  const BROKEN_VARIANTS = [
    { name: 'frozen-crust', label: 'Dead frozen crust', weight: 0.8,
      glow: 'frozen', world: 'arctic', coreTemperature: 2700, coreIntensity: 0.85,
      separation: 1.3, tumble: 0.65, drift: 0.5, scatter: 0.07, fissures: 0.35, tendrils: 0.2,
      debris: 0.7, dust: 0.42, embers: 0.14, atmosphere: 0.3, clouds: 0.45,
      interiorCrust: '#46525a', interiorMantle: '#2d3a43', interiorDeep: '#2a3d50', interiorHot: '#b8d4ea', interiorDarkness: 1.05,
      hotspot: [-0.3, 0.4, 0.86], hotSize: 0.32, bandStrength: 1.35, plateStrength: 0.85, fissureDepth: 0.35,
      glareColor: '#a8c0d6', glareStrength: 0.22, shallowColor: '#7995a4', steam: 0.15,
      spec: { sky: { tint: '#5a6a82' }, star: { temperature: 6300 }, display: { bloom: 0.95 } } },
    { name: 'fresh-catastrophe', label: 'Fresh catastrophe',
      glow: 'tectonic', world: 'continental', coreTemperature: 4500, coreIntensity: 1.05,
      separation: 0.8, tumble: 1.35, drift: 1.6, scatter: 0.11, fissures: 1.3, tendrils: 1.3,
      debris: 1.3, dust: 1.15, embers: 1.0, atmosphere: 1.1, clouds: 0.75,
      interiorCrust: '#2b211b', interiorMantle: '#4b2a1b', interiorDeep: '#7c2c10', interiorHot: '#ffe0a8', interiorDarkness: 1.0,
      hotspot: [0.15, -0.1, 0.98], hotSize: 0.5, bandStrength: 0.8, plateStrength: 0.25, fissureDepth: 1.2,
      glareColor: '#ff9a62', glareStrength: 0.5, shallowColor: '#82bbc6', steam: 0.85,
      spec: { sky: { tint: '#5d7fb4' }, star: { temperature: 5900 }, display: { bloom: 1.1 } } },
    { name: 'old-fracture', label: 'Old fracture, dark red veins',
      glow: 'tectonic', world: 'ash', coreTemperature: 2150, coreIntensity: 0.28,
      separation: 1.5, tumble: 0.28, drift: 0.1, scatter: 0.15, fissures: 0.28, tendrils: 0.1,
      debris: 0.55, dust: 0.3, embers: 0.06, atmosphere: 0.18, clouds: 0.06,
      interiorCrust: '#151514', interiorMantle: '#101010', interiorDeep: '#1a0d0a', interiorHot: '#8f3320', interiorDarkness: 0.16,
      hotspot: [0.4, 0.25, 0.88], hotSize: 0.18, bandStrength: 0.45, plateStrength: 1.0, fissureDepth: 0.3,
      glareColor: '#7a3224', glareStrength: 0.03, shallowColor: '#5d6667', steam: 0.04,
      spec: { sky: { tint: '#494744' }, star: { temperature: 6400 }, display: { bloom: 0.8 } } },
    { name: 'desert-rock', label: 'Desert and rock crust',
      glow: 'tectonic', world: 'desert', coreTemperature: 3700, coreIntensity: 0.72,
      separation: 1.12, tumble: 0.9, drift: 0.85, scatter: 0.09, fissures: 0.75, tendrils: 0.6,
      debris: 1.05, dust: 0.9, embers: 0.5, atmosphere: 0.45, clouds: 0.1,
      interiorCrust: '#8a6a3e', interiorMantle: '#6b4a2c', interiorDeep: '#7a4020', interiorHot: '#e8ac72', interiorDarkness: 0.95,
      hotspot: [-0.1, 0.55, 0.83], hotSize: 0.3, bandStrength: 1.45, plateStrength: 0.6, fissureDepth: 0.65,
      glareColor: '#d6a878', glareStrength: 0.28, shallowColor: '#7c9fa4', steam: 0.25,
      spec: { sky: { tint: '#8a6a5e' }, star: { temperature: 5600 }, display: { bloom: 0.95 } } },
    { name: 'former-ocean', label: 'Former living ocean world', weight: 0.9,
      glow: 'tectonic', world: 'ocean', coreTemperature: 3350, coreIntensity: 0.7,
      separation: 0.95, tumble: 0.8, drift: 0.7, scatter: 0.06, fissures: 0.65, tendrils: 0.55,
      debris: 0.9, dust: 0.7, embers: 0.45, atmosphere: 1.0, clouds: 0.85,
      interiorCrust: '#333a3a', interiorMantle: '#26302f', interiorDeep: '#402a20', interiorHot: '#e0b07a', interiorDarkness: 0.9,
      hotspot: [0.25, 0.2, 0.94], hotSize: 0.3, bandStrength: 0.85, plateStrength: 0.5, fissureDepth: 0.55,
      glareColor: '#bcd3d6', glareStrength: 0.22, shallowColor: '#479fac', steam: 1.3,
      spec: { sky: { tint: '#4f7fa0' }, star: { temperature: 6000 }, display: { bloom: 1.0 } } },
    { name: 'metallic-core', label: 'Exposed metallic core', weight: 0.85,
      glow: 'metal', world: 'metallic', coreTemperature: 3550, coreIntensity: 0.68,
      separation: 1.18, tumble: 1.05, drift: 0.9, scatter: 0.12, fissures: 0.5, tendrils: 0.4,
      debris: 1.15, dust: 0.6, embers: 0.35, atmosphere: 0.3, clouds: 0.1,
      interiorCrust: '#2e2a28', interiorMantle: '#343230', interiorDeep: '#4a3224', interiorHot: '#d09a5c', interiorDarkness: 0.6,
      hotspot: [0.1, -0.25, 0.96], hotSize: 0.38, bandStrength: 1.6, plateStrength: 0.45, fissureDepth: 0.45,
      glareColor: '#b9a284', glareStrength: 0.16, shallowColor: '#7599a8', steam: 0.2,
      spec: { sky: { tint: '#6e6a62' }, star: { temperature: 6100 }, display: { bloom: 0.95 } } },
  ];

  // ---------------------------------------------------------------------------------------------------------------
  // Variants are resolved after presets and overrides: an explicit spec.<block>.variant wins, otherwise the seed
  // walks the list. This keeps createSpec deterministic and leaves the renderer's field names untouched.
  // ---------------------------------------------------------------------------------------------------------------
  WS.gen.finalizer((spec, rng) => {
    if (spec.family !== 'asteroids' || !spec.belt) return;
    const label = 'beltVariant', r = rng.fork(label);
    const v = pickVariant(spec, 'belt', ASTEROID_VARIANTS, r, label);
    applyVariant(spec, 'belt', v, r, label);
  });

  WS.gen.finalizer((spec, rng, overrides) => {
    if (spec.family !== 'shattered' || !spec.shatter) return;
    const label = 'shatterVariant', r = rng.fork(label);
    const s = spec.shatter;
    const base = BASE_CRUST.get(spec) ?? s.crust;
    const wanted = overrides?.shatter?.crust;
    // An explicitly chosen (or otherwise changed) crust owns the surface. The variant then only describes the
    // cataclysm, so skip its surface fields and rebuild the palette from that crust. Otherwise the variant's own
    // surface stands, and it is described by its matching former-surface name rather than its core label.
    const changed = s.crust !== base && CRUSTS[s.crust] ? s.crust : null;
    const crustKey = (wanted && CRUSTS[wanted] ? wanted : null) || changed;
    const v = pickVariant(spec, 'shatter', SHATTER_VARIANTS, r, label);
    applyVariant(spec, 'shatter', v, r, label, crustKey ? SHATTER_SURFACE : null);
    if (crustKey) applyCrust(s, crustKey, r.fork('crust'));
    const name = crustKey ? CRUSTS[crustKey].label : v.surfaceLabel;
    s.crustLabel = name;
    if (spec.physical) spec.physical.formerWorld = name;
  });

  WS.gen.finalizer((spec, rng) => {
    if (spec.family !== 'broken' || !spec.broken) return;
    const b = spec.broken;
    for (const k of ['interiorCrust', 'interiorMantle', 'interiorDeep', 'interiorHot', 'glareColor', 'shallowColor']) {
      if (typeof b[k] === 'string' && HEX.test(b[k])) b[k] = C.hex(b[k]);
    }
    const label = 'brokenVariant', r = rng.fork(label);
    const v = pickVariant(spec, 'broken', BROKEN_VARIANTS, r, label);
    applyVariant(spec, 'broken', v, r, label);
  });
})();
