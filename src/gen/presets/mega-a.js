// Megastructures A: Ring World (family 'ringworld').
// familyDefaults describe a classic Niven-style ring; the preset picks one of several ring cultures per seed.
// The choice is recorded in spec.ring.variant (a plain name, with spec.ring.variants / spec.ring.jitter
// beside it) and the legacy spec.ring.style keeps its old vocabulary for the info text. Overrides may be
//   spec.ring.variant = 'name'  |  { variant: 'name', jitter: 0..2 }  (or spec.ring.jitter as a number).
// Variants are walked by seed from a per-type start, so neighbouring seeds never share a culture
// (the same scheme as src/gen/palettes.js). All art-directed values are applied by a finalizer so an
// override merged in after the preset is honoured before the renderer sees the spec.
(function () {
  'use strict';
  const WS = window.WS;
  const C = WS.core.color;
  const hex = C.hex;
  const HEX = /^#[0-9a-f]{6}$/i;

  /* ------------------------------------------------------------------ ring world */

  // surface palettes: linear albedo authored in sRGB. Each is a muted natural
  // material range (soil / grass / forest / rock / snow), never saturated paint. Land-dominant cultures
  // use notably brighter earth and foliage tones so they still read from a grazing orbital view.
  const BIOMES = {
    temperate: {
      deep: '#08202a', ocean: '#164052', shallow: '#4b8c8c', beach: '#d2c6a8', sand: '#bda582', sandRed: '#9c6f4c', gravel: '#857a68', steppe: '#9a8b66', savanna: '#827a4c', grass: '#5c7040', forest: '#324a29', rainforest: '#243a22', taiga: '#303c2c', tundra: '#6a6650', rock: '#888173', rockDark: '#524b41', snow: '#eef2f4', wetland: '#3d4a30', river: '#234554', urban: '#8d8880',
    },
    verdant: {
      deep: '#08202a', ocean: '#124a52', shallow: '#3a9a92', beach: '#cfc5a6', sand: '#a99170', sandRed: '#8d6348', gravel: '#6f6a5c', steppe: '#9a8a64', savanna: '#6f7a40', grass: '#4f6a35', forest: '#2f4b29', rainforest: '#203b24', taiga: '#2c3e2c', tundra: '#5d5f49', rock: '#77766c', rockDark: '#44453e', snow: '#eaf2ee', wetland: '#34472e', river: '#2c4a3a', urban: '#7f7d70',
    },
    azure: {
      deep: '#041430', ocean: '#0a3566', shallow: '#1d8fa8', beach: '#e2d6ba', sand: '#c9ae82', sandRed: '#b07a52', gravel: '#8a8172', steppe: '#8d875e', savanna: '#707a42', grass: '#4d6b36', forest: '#2a4526', rainforest: '#1d3a20', taiga: '#2d3e30', tundra: '#66654e', rock: '#8c877c', rockDark: '#555049', snow: '#f3f6f8', wetland: '#34462f', river: '#1b4d5c', urban: '#97948b',
    },
    arid: {
      deep: '#08202a', ocean: '#10404c', shallow: '#3a9c8c', beach: '#d6c09a', sand: '#c39a6a', sandRed: '#a85e3a', gravel: '#8e6e52', steppe: '#9a7e56', savanna: '#7c6a3e', grass: '#5a5c34', forest: '#35401f', rainforest: '#27381c', taiga: '#3b3d28', tundra: '#6f6048', rock: '#8e6e58', rockDark: '#5a3d30', snow: '#efe9e0', wetland: '#3f4a2c', river: '#274c44', urban: '#a08c74',
    },
    // reclaimed desert: pale salt pans, warm gypsum dunes and weathered tan bedrock
    salt: {
      deep: '#0a1c24', ocean: '#194046', shallow: '#6a9c9a', beach: '#e6dec8', sand: '#d8bf98', sandRed: '#b08358', gravel: '#aa9a84', steppe: '#b6a07a', savanna: '#978a5f', grass: '#747550', forest: '#434a32', rainforest: '#333a29', taiga: '#484734', tundra: '#978d72', rock: '#9b8f7c', rockDark: '#62574b', snow: '#f6f3ea', wetland: '#5f6546', river: '#3a6c74', urban: '#a09688',
    },
    ancient: {
      deep: '#0a1620', ocean: '#16303a', shallow: '#42776a', beach: '#aaa085', sand: '#9c8666', sandRed: '#7e5540', gravel: '#6e645a', steppe: '#776c52', savanna: '#5e5c3c', grass: '#47502f', forest: '#2e3824', rainforest: '#242f1f', taiga: '#2f3429', tundra: '#585445', rock: '#746a60', rockDark: '#403934', snow: '#dcdfdc', wetland: '#353d2a', river: '#2a3d38', urban: '#6c6459',
    },
    // a dead, patchy land: brown-grey regolith and old rust-red strata under thin, dusty snow
    derelict: {
      deep: '#0f1a1d', ocean: '#243033', shallow: '#52605b', beach: '#9e9686', sand: '#8f836e', sandRed: '#715744', gravel: '#71695e', steppe: '#736b58', savanna: '#615b45', grass: '#4d4e3d', forest: '#34392c', rainforest: '#292d24', taiga: '#31332b', tundra: '#635e50', rock: '#746f65', rockDark: '#423c35', snow: '#d6d9d5', wetland: '#383d32', river: '#303c3a', urban: '#5d574f',
    },
    // glacial: pale blue water and snowfields, very little dark rock
    frost: {
      deep: '#12344a', ocean: '#2a5b78', shallow: '#7fb0c4', beach: '#d8d8d0', sand: '#b0a894', sandRed: '#927464', gravel: '#807d78', steppe: '#908672', savanna: '#7a7656', grass: '#5f6a4d', forest: '#38463a', rainforest: '#2a3830', taiga: '#333b30', tundra: '#b9c2c2', rock: '#909aa0', rockDark: '#555c63', snow: '#f4f8fc', wetland: '#49524a', river: '#3a647c', urban: '#8c9092',
    },
  };
  const paletteLinear = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, hex(v)]));

  // colours may arrive as authored hex strings or as already-linear arrays: accept either everywhere
  const toLinear = (v) => {
    if (typeof v === 'string') return HEX.test(v) ? hex(v) : v;
    if (Array.isArray(v)) return v.map(toLinear);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toLinear(x)]));
    return v;
  };

  const HULLS = {
    gunmetal: { color: '#626770', accent: '#8a5a38', wall: '#8b867c', light: '#ffd3a0' },
    ivory: { color: '#cbc5b4', accent: '#3a6b78', wall: '#d8d2c2', light: '#e8f2ff' },
    obsidian: { color: '#4a4a55', accent: '#4e3452', wall: '#6a6470', light: '#9fd8ff' },
    bronze: { color: '#a07c50', accent: '#3e6a5c', wall: '#b5986f', light: '#ffd08a' },
    steel: { color: '#5b6b7c', accent: '#8f4638', wall: '#8b98a5', light: '#dceaff' },
    rust: { color: '#3a2a22', accent: '#8a4024', wall: '#57483d', light: '#c08a58' },
    graphite: { color: '#2f343a', accent: '#5a4634', wall: '#555a60', light: '#c9d8e8' },
  };
  const LIGHTS = {
    sodium: { a: '#ffae52', b: '#ffe3bf' },
    white: { a: '#ffe2bd', b: '#bcd8ff' },
    gold: { a: '#ffc15a', b: '#ff8a3c' },
    cyan: { a: '#ffd9a8', b: '#63e6ff' },
    violet: { a: '#ffbf87', b: '#c79bff' },
  };

  // Six art-directed ring cultures. `biome` names a BIOMES entry; `hull`/`lamps` name HULLS/LIGHTS.
  // hull.style = [panel density, accent coverage, open-truss share, inhabited-window share]; hullFill
  // scales the exterior fill light so each hull's own colour reads from orbit.
  // A weight < 1 lets a variant pass its turn to a neighbour neither adjacent seed uses.
  const VARIANTS = [
    { // Culture-like orbital: deep blue sea with small islands, light ivory ceramics, cool lamps
      name: 'ocean-archipelago', legacy: 'azure', biome: 'azure', hull: 'ivory', lamps: 'white',
      ring: { width: 0.17, wallHeight: 0.028 },
      terrain: { continentFreq: 9, mountains: 0.5, spill: 0.7, hills: 0.9, islands: 1.0, oceanCoverage: 0.78, rivers: 0.7, greatOcean: 0.32 },
      climate: { temperature: 0.62, moisture: 0.55, desert: 0.12 },
      atmosphere: { density: 0.9, scaleHeight: 0.0036, rayleigh: [0.014, 0.036, 0.085], mie: 0.006, multiScatter: 0.12, cloudAlt: 0.0048, cirrusAlt: 0.0092 },
      clouds: { coverage: 0.35, storms: 2, speed: 0.0016 },
      shadows: { count: 12, size: 0.3, speed: 0.008, damage: 0 },
      star: { temperature: 5900, intensity: 1.12 }, starBody: { radius: 0.062, intensity: 6.5, corona: 1.05 },
      hullStyle: [1.2, 0.005, 0.35, 0.04], hullFill: 1.25, ribs: 100,
      lights: { cityAmount: 0.6, cities: 0.9, hull: 0.9 },
      sky: { nebula: 0.4, milkyWay: 0.65, tint: '#9fc4e4' },
    },
    { // Vast continental interiors: muted deep green forest with tan plains, warm bronze hull
      name: 'continental-forest', legacy: 'verdant', biome: 'verdant', hull: 'bronze', lamps: 'sodium',
      ring: { width: 0.255, wallHeight: 0.04 },
      terrain: { continentFreq: 11, mountains: 1.0, spill: 1.0, hills: 1.1, islands: 0.2, oceanCoverage: 0.18, rivers: 1.6, greatOcean: 0.26 },
      climate: { temperature: 0.63, moisture: 0.72, desert: 0.06 },
      atmosphere: { density: 0.72, scaleHeight: 0.0036, rayleigh: [0.013, 0.032, 0.078], mie: 0.008, multiScatter: 0.11, cloudAlt: 0.005, cirrusAlt: 0.0096 },
      clouds: { coverage: 0.16, storms: 1, speed: 0.0014 },
      shadows: { count: 10, size: 0.34, speed: -0.007, damage: 0 },
      star: { temperature: 5600, intensity: 1.1 }, starBody: { radius: 0.066, intensity: 6.5, corona: 1.0 },
      hullStyle: [0.8, 0.018, 0.7, 0.06], hullFill: 1.15, ribs: 64,
      lights: { cityAmount: 0.45, cities: 0.7, hull: 0.85 },
      sky: { nebula: 0.5, milkyWay: 0.8, tint: '#a8c6b0' },
    },
    { // Reclaimed desert: warm ochre dunes and white salt pans, dark graphite hull, many tight squares
      name: 'desert-salt', legacy: 'arid', biome: 'salt', hull: 'graphite', lamps: 'gold',
      ring: { width: 0.19, wallHeight: 0.03 },
      terrain: { continentFreq: 12, mountains: 1.1, spill: 1.2, hills: 0.8, islands: 0.1, oceanCoverage: 0.08, rivers: 0.4, greatOcean: 0.2 },
      climate: { temperature: 0.8, moisture: 0.14, desert: 1.0 },
      atmosphere: { density: 0.62, scaleHeight: 0.0034, rayleigh: [0.016, 0.034, 0.07], mie: 0.01, multiScatter: 0.09, cloudAlt: 0.0046, cirrusAlt: 0.009 },
      clouds: { coverage: 0.1, storms: 0, speed: 0.0011 },
      shadows: { count: 22, size: 0.5, speed: 0.011, damage: 0.1 },
      star: { temperature: 5000, intensity: 1.16 }, starBody: { radius: 0.07, intensity: 6.8, corona: 1.1 },
      hullStyle: [0.7, 0.012, 1.0, 0.03], hullFill: 1.1, ribs: 52,
      lights: { cityAmount: 0.35, cities: 0.7, hull: 0.8 },
      sky: { nebula: 0.55, milkyWay: 0.6, tint: '#d8c19a' },
    },
    { // Glacial ring: pale ice and snowfields, few dark rocks, blue-grey steel hull, wide open sky
      name: 'glacial-tundra', legacy: 'frost', biome: 'frost', hull: 'steel', lamps: 'white',
      ring: { width: 0.23, wallHeight: 0.042 },
      terrain: { continentFreq: 10, mountains: 1.1, spill: 1.2, hills: 1.0, islands: 0.5, oceanCoverage: 0.42, rivers: 0.8, greatOcean: 0.3 },
      climate: { temperature: 0.14, moisture: 0.6, desert: 0.25 },
      atmosphere: { density: 0.8, scaleHeight: 0.0037, rayleigh: [0.014, 0.038, 0.095], mie: 0.006, multiScatter: 0.13, cloudAlt: 0.005, cirrusAlt: 0.0102 },
      clouds: { coverage: 0.28, storms: 2, speed: 0.0018 },
      shadows: { count: 8, size: 0.26, speed: -0.006, damage: 0 },
      star: { temperature: 6900, intensity: 1.08 }, starBody: { radius: 0.058, intensity: 6.2, corona: 0.9 },
      hullStyle: [1.1, 0.004, 0.45, 0.02], hullFill: 1.3, ribs: 90,
      lights: { cityAmount: 0.3, cities: 0.6, hull: 0.75 },
      sky: { nebula: 0.32, milkyWay: 0.75, tint: '#b9d6ee' },
    },
    { // Precursor derelict: brown-grey dead land, dark broken rust hull, scarred shadow squares, no lights
      name: 'ancient-derelict', legacy: 'ancient', biome: 'derelict', hull: 'rust', lamps: 'violet',
      ring: { width: 0.265, wallHeight: 0.044 },
      terrain: { continentFreq: 12, mountains: 1.35, spill: 1.5, hills: 1.2, islands: 0.5, oceanCoverage: 0.26, rivers: 0.5, greatOcean: 0.26 },
      climate: { temperature: 0.42, moisture: 0.4, desert: 0.55 },
      atmosphere: { density: 0.6, scaleHeight: 0.0035, rayleigh: [0.016, 0.03, 0.065], mie: 0.012, multiScatter: 0.08, cloudAlt: 0.0047, cirrusAlt: 0.0094 },
      clouds: { coverage: 0.12, storms: 2, speed: 0.0013 },
      shadows: { count: 24, size: 0.58, speed: 0.005, damage: 0.5 },
      star: { temperature: 4300, intensity: 0.9 }, starBody: { radius: 0.068, intensity: 5.8, corona: 0.7 },
      hullStyle: [1.5, 0.04, 1.8, 0.01], hullFill: 0.7, ribs: 44,
      lights: { cityAmount: 0.12, cities: 0.3, hull: 0.35 },
      sky: { nebula: 0.8, milkyWay: 0.9, tint: '#5c5068' },
    },
    { // Garden-industrial: tended green country, light warm alloy hull, dense windows and city lights
      name: 'garden-industrial', legacy: 'pristine', weight: 0.85, biome: 'temperate', lamps: 'gold',
      ring: { width: 0.245, wallHeight: 0.038 },
      terrain: { continentFreq: 10, mountains: 0.9, spill: 0.9, hills: 1.0, islands: 0.4, oceanCoverage: 0.24, rivers: 1.4, greatOcean: 0.28 },
      climate: { temperature: 0.6, moisture: 0.65, desert: 0.15 },
      atmosphere: { density: 0.7, scaleHeight: 0.0038, rayleigh: [0.013, 0.034, 0.08], mie: 0.008, multiScatter: 0.12, cloudAlt: 0.0049, cirrusAlt: 0.0098 },
      clouds: { coverage: 0.2, storms: 1, speed: 0.0015 },
      shadows: { count: 16, size: 0.32, speed: -0.01, damage: 0 },
      star: { temperature: 6100, intensity: 1.14 }, starBody: { radius: 0.065, intensity: 6.6, corona: 1.1 },
      hullStyle: [0.65, 0.03, 0.6, 0.22], hullFill: 1.5, ribs: 76,
      hullColors: { color: '#b6a276', accent: '#6a5440', wall: '#cec6ae', light: '#ffe0a8' },
      lights: { cityAmount: 1.3, cities: 1.7, hull: 1.6 },
      sky: { nebula: 0.45, milkyWay: 0.7, tint: '#e0d4b8' },
    },
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** walk the list by seed from a per-type start so neighbouring seeds never share a culture */
  function bySeed(spec, rng) {
    const i = (spec.seed + (WS.core.rng.hashString(spec.typeId) >>> 0)) % VARIANTS.length;
    let v = VARIANTS[i];
    if ((v.weight ?? 1) < 1 && rng.fork('rare').range(0, 1) > (v.weight ?? 1)) v = VARIANTS[(i + 2) % VARIANTS.length];
    return v;
  }
  function named(name) {
    const key = typeof name === 'object' && name ? name.variant : name;
    return VARIANTS.find((v) => v.name === key || v.legacy === key) || null;
  }

  /** turn the art-directed variant into a spec-shaped fragment (colours accept hex strings or linear arrays) */
  function fragment(v) {
    const { name, legacy, weight, biome, hull, hullColors, lamps, hullStyle, hullFill, ribs, ...specFields } = v;
    const f = { ...specFields };
    if (biome) f.palette = paletteLinear(BIOMES[biome]);
    if (hull || hullColors) {
      const h = hull ? HULLS[hull] : hullColors;
      f.hull = { ...(f.hull || {}), color: h.color, accent: h.accent, wall: h.wall, light: h.light, style: hullStyle.slice(), ribs, fill: hullFill };
    }
    if (lamps) {
      const l = LIGHTS[lamps];
      f.lights = { ...(f.lights || {}), colorA: l.a, colorB: l.b };
    }
    return toLinear(f);
  }

  WS.gen.familyDefaults('ringworld', (s, rng) => {
    s.star.temperature = rng.int(5300, 6200);
    s.star.intensity = 1.12;
    s.star.azimuth = 0;
    s.star.elevation = 0;
    s.star.visible = false;           // the renderer draws its own central star
    s.display.rotationSpeed = 0.0045;
    s.display.tiltZ = -rng.range(0.2, 0.34);
    s.display.tiltX = rng.range(0.0, 0.1);
    s.display.spin = rng.range(0, Math.PI * 2);
    s.display.exposure = 1.05;
    s.display.bloom = 1.0;
    s.sky.nebula = rng.range(0.35, 0.7);
    s.sky.milkyWay = rng.range(0.5, 1.0);
    s.camera = {
      distance: 2.85, yaw: 0.0, pitch: 0.42, fov: 37, minDistance: 1.0035, maxDistance: 16, surfaceRadius: 1.0,
      surfaceHeading: rng.range(-0.14, 0.14), surfaceElevation: 0.075, surfaceFov: 66,
    };
    s.ring = {
      width: 0.215, wallHeight: 0.034, wallThickness: 0.0055, hullThickness: 0.009, terrainScale: 0.0031,
    };
    s.terrain = {
      continentFreq: 11, mountains: 1.0, spill: 1.0, warp: 0.55, greatOcean: 0.42, hills: 1.0, islands: 0.35,
      oceanCoverage: 0.52, rivers: 1.0, lakes: true,
    };
    s.climate = { temperature: 0.55, moisture: 0.52, desert: 0.5 };
    s.palette = paletteLinear(BIOMES.temperate);
    s.atmosphere = {
      density: 1.0, scaleHeight: 0.0036, rayleigh: [0.022, 0.051, 0.12], mie: 0.01, multiScatter: 0.17,
      cloudAlt: 0.0048, cirrusAlt: 0.0092,
    };
    s.clouds = { coverage: 0.44, storms: 2, speed: 0.0016 };
    s.shadows = { count: 14, radius: 0.37, size: 0.4, speed: 0.01, phase: 0, height: 0.085, damage: 0 };
    s.starBody = { radius: 0.064, intensity: 6.5, corona: 1.0 };
    s.lights = { cityAmount: 0.85, cities: 1.0, hull: 1.0, colorA: hex(LIGHTS.sodium.a), colorB: hex(LIGHTS.sodium.b) };
    s.hull = {
      color: hex(HULLS.gunmetal.color), accent: hex(HULLS.gunmetal.accent), wall: hex(HULLS.gunmetal.wall), light: hex(HULLS.gunmetal.light),
      ribs: 72, ribWidth: 0.0072, ribHeight: 0.0045,
      style: [1, 0.012, 1, 0.085],   // panel density, accent coverage, truss share, window share
      fill: 1,                       // exterior fill gain (variant tint strength)
    };
    s.view = { shift: 0 };
  });

  WS.gen.preset('ring-world', (s, rng) => {
    // Only record the culture here: the finalizer applies it, so a spec override merged in after the
    // preset is still honoured. Camera framing is deliberately left alone.
    const v = named(s.ring && (s.ring.variant ?? s.ring.style)) || bySeed(s, rng.fork('ring-variant'));
    s.ring.style = v.legacy || v.name;
    // a little structural variation that is common to all cultures
    s.terrain.warp = rng.fork('terrain').range(0.45, 0.7);
    s.hull.ribWidth = rng.fork('ribs').range(0.0064, 0.008);
    s.clouds.speed = rng.fork('drift').range(0.001, 0.002);
  });

  // Applied after overrides, so `spec.ring.variant` (string or { variant, jitter }) wins.
  WS.gen.finalizer((spec, rng) => {
    if (spec.family !== 'ringworld') return;
    const r = rng.fork('ring-variant-apply');
    const v = named(spec.ring && (spec.ring.variant ?? spec.ring.style)) || bySeed(spec, r);
    WS.gen.deepMerge(spec, fragment(v));

    // small per-seed jitter on top of the art direction; a separate fork so unrelated draws stay put
    const j = r.fork('jitter');
    const want = spec.ring && spec.ring.variant;
    const asked = typeof want === 'object' && want ? want.jitter : undefined;
    const strength = clamp(asked ?? spec.ring.jitter ?? 1, 0, 2);
    const jf = (a, b) => j.range(a * strength, b * strength);
    spec.star.temperature = Math.round(clamp(spec.star.temperature * (1 + jf(-0.015, 0.015)), 3800, 8500));
    spec.star.intensity *= 1 + jf(-0.02, 0.02);
    spec.terrain.oceanCoverage = clamp(spec.terrain.oceanCoverage + jf(-0.018, 0.018), 0.05, 0.9);
    spec.terrain.continentFreq = clamp(spec.terrain.continentFreq + jf(-0.4, 0.4), 8, 15);
    spec.clouds.coverage = clamp(spec.clouds.coverage + jf(-0.02, 0.02), 0.08, 0.36);
    spec.ring.width = clamp(spec.ring.width + jf(-0.004, 0.004), 0.165, 0.275);
    spec.shadows.count = Math.round(clamp(spec.shadows.count + j.int(-1, 1) * strength, 8, 24));
    spec.shadows.size = clamp(spec.shadows.size * (1 + jf(-0.03, 0.03)), 0.18, 0.65);
    spec.lights.cityAmount = clamp(spec.lights.cityAmount * (1 + jf(-0.06, 0.06)), 0, 1.6);
    spec.atmosphere.rayleigh = spec.atmosphere.rayleigh.map((x) => x * (1 + jf(-0.03, 0.03)));
    // keep the star's chromaticity in step with the (jittered) temperature
    spec.star.color = C.mix(C.blackbody(spec.star.temperature), [1, 1, 1], 0.3);

    spec.ring.style = v.legacy || v.name;
    spec.ring.variant = v.name;
    spec.ring.variants = VARIANTS.map((o) => o.name);
    spec.ring.jitter = strength;
  });

  WS.gen.megaA = { BIOMES, HULLS, LIGHTS, VARIANTS };
})();
