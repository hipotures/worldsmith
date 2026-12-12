// Recipes for the derived solid worlds.  Each runs after its base type's preset (so moons, seeds and weather of the base
// still vary) and before overrides, and every size, count and position here is drawn from the seed.  Colourway variants
// are registered below each recipe, like those of any other type.
(function () {
  'use strict';
  const WS = window.WS;
  const { resolve, rocks, ice, FRONT } = WS.gen.lookKit;
  const merge = (spec, parts) => WS.gen.deepMerge(spec, resolve(parts));
  const variants = (id, list) => WS.gen.paletteVariants(id, list);
  const profile = (id, base, more) => { WS.gen.stats.profiles[id] = Object.assign({}, WS.gen.stats.profiles[base], more); };
  const quiet = (rng) => ({ nebula: rng.range(0.03, 0.12), milkyWay: rng.range(0.25, 0.5) });
  const noAir = { atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false } };
  const tilt = (rng, a, b = a) => ({ axialTilt: rng.range(-a, b), spin: 0 });
  /** a patch near the face turned to the opening view, somewhere new for every seed */
  const patch = (rng, lat, lon, radius, extra) => Object.assign({
    lat: rng.range(lat[0], lat[1]), lon: FRONT + rng.range(lon[0], lon[1]), radius: rng.range(radius[0], radius[1]),
  }, extra);
  const many = (rng, lo, hi, make) => Array.from({ length: rng.int(lo, hi) }, (_, i) => make(i));

  // ------------------------------------------------------------------------------------------------ rust desert
  WS.gen.derive('rust-desert', (spec, rng) => {
    const dark = many(rng, 2, 4, () => patch(rng, [-38, 38], [-70, 70], [14, 30], {
      color: '#5c4338', strength: rng.range(0.65, 0.9), ragged: rng.range(1, 1.3), stretch: rng.range(1.3, 2.2),
    }));
    merge(spec, {
      sky: quiet(rng), rings: { enabled: false }, camera: { pitch: rng.range(0.28, 0.4) },
      display: { axialTilt: rng.range(0.08, 0.34) * (rng.chance(0.5) ? 1 : -1), spin: 0, exposure: 1.08 },
      ocean: { enabled: false },
      terrain: {
        continents: { fraction: rng.range(0.45, 0.65) }, relief: { oceanDepth: 0.14, dichotomy: rng.range(0.1, 0.35), hills: 0.7 },
        canyons: { strength: rng.range(0.6, 0.95), rifts: rng.int(1, 3), mesas: rng.range(0.2, 0.45), terraces: 0.15 },
        craters: { density: rng.range(0.35, 0.7), basins: rng.int(1, 4), depth: 0.55, degradation: 0.85, rays: 0.05 },
        volcanoes: { hotspots: 2, shields: rng.int(1, 4), arcs: 0.1, activity: 0 }, tectonics: { enabled: false },
        dunes: { coverage: rng.range(0.15, 0.4) }, saltFlats: { coverage: 0 },
      },
      climate: { equatorTemp: rng.range(-18, 2), poleTemp: rng.range(-120, -90), humidity: 0.04 },
      hydrology: { rivers: { liquid: false, density: 0.9 } },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, darkTerrain: rng.range(0.3, 0.6),
        palette: {
          sand: '#c98a58', sandRed: '#b66d41', sandPale: '#dbab7c', dust: '#d09565', soil: '#bb7b4e', soilDark: '#9a6544',
          rock: '#ab7452', rockDark: '#77503f', rockLight: '#cb9b73', rockRed: '#a9603f', basalt: '#64483c', gravel: '#a4765a',
          strata1: '#9a5c40', strata2: '#c27f55', strata3: '#a86b4c', strata4: '#d6ac82',
        },
        regions: [
          ...dark,
          patch(rng, [-48, 48], [-55, 55], [10, 18], { color: '#d9a57a', strength: 0.5, ragged: 0.8 }),
          { lat: 90, lon: 0, radius: rng.range(16, 24), color: '#f2ebe2', strength: 1, soft: 0.12, ragged: 0.45, solid: 1 },
          { lat: -90, lon: 0, radius: rng.range(8, 17), color: '#e9e2da', strength: 1, soft: 0.12, ragged: 0.5, solid: 1 },
        ],
      },
      atmosphere: { preset: 'mars', density: rng.range(0.6, 0.8), haziness: rng.range(0.55, 0.8) },
      clouds: { style: 'dust', coverage: rng.range(0.04, 0.14), cirrus: 0.35 },
      colorway: { tones: ['#b67048', '#d2a074', '#8a604a'], strength: 0.6, provinces: 0.18 },
    });
  });
  variants('rust-desert', [
    { name: 'ochre dust', surface: { palette: { sand: '#c99a54', sandRed: '#b67f3c', sandPale: '#ddbc80', dust: '#d0a560', soil: '#b88a4c', rock: '#a47c50', rockLight: '#c8a474' } } },
    { name: 'crimson iron', surface: { palette: { sand: '#b86a48', sandRed: '#a04a32', sandPale: '#cc8e6c', dust: '#c07452', soil: '#a65a3e', rock: '#92563e', rockDark: '#603a30', rockLight: '#b47c62' } } },
    { name: 'pale tan', surface: { palette: { sand: '#c8a27c', sandRed: '#b48662', sandPale: '#dec4a2', dust: '#d0ae88', soil: '#b8946e', rock: '#a28468', rockLight: '#c8ac8c' } } },
  ]);
  profile('rust-desert', 'arid', {
    t: [-70, -45], p: [0.004, 0.02], atm: 'dry', w: [0, 0], ice: [2, 9], hab: [8, 22],
    haz: [['Dust storms', 0.85], 'Thin atmosphere', ['Ionizing radiation', 0.5]],
    res: [['Base Metals', 4, 5], ['Silicates', 3, 5, 0.8], ['Water Ice', 2, 4, 0.75], ['Rare Earths', 1, 3, 0.45], ['Solar Energy', 1, 3, 0.45]],
    hooks: ['Rust dust and dark basalt stretch from one polar cap to the other under a thin pink sky',
      'Great rifts split this iron-red desert, where ice survives only at the poles',
      'Planet-wide dust storms can rise from these cold rust plains and hide them for weeks'],
  });

  // ------------------------------------------------------------------------------------------------ two-tone moon
  WS.gen.derive('two-tone-moon', (spec, rng) => {
    const side = rng.chance(0.5) ? 1 : -1, lat = rng.range(-14, 14), lon = FRONT + side * rng.range(36, 62);
    merge(spec, {
      ...noAir, sky: quiet(rng), display: tilt(rng, 0.22),
      terrain: { heightScale: 0.014, craters: { density: rng.range(0.95, 1.25), basins: rng.int(4, 8), mare: 0, rays: 0.25, degradation: 0.5 } },
      surface: {
        craterContrast: 1.1, palette: rocks('#c3bcae', '#dad4c8', '#9d9486', '#ebe7de'),
        regions: [
          { lat, lon, radius: rng.range(56, 72), color: '#332a24', strength: 0.98, soft: 0.12, ragged: rng.range(0.45, 0.65), solid: 0.7, stretch: rng.range(1.1, 1.4) },
          { lat: -lat * 0.5, lon: lon + side * rng.range(40, 58), radius: rng.range(64, 76), color: '#2e2621', strength: 0.98, soft: 0.1, ragged: 0.4, solid: 0.75 },
        ],
      },
      colorway: { tones: ['#c6beb0', '#d2ccc0', '#a89f90'], strength: 0.4, provinces: 0.1 },
    });
  });
  variants('two-tone-moon', [
    { name: 'blue frost', surface: { palette: { regolith: '#b6bcc2', highland: '#d4dade', mare: '#8e969e', rock: '#b6bcc2', rockLight: '#d4dade' } } },
    { name: 'warm ivory', surface: { palette: { regolith: '#ccbc9e', highland: '#e4d8bc', mare: '#a49276', rock: '#ccbc9e', rockLight: '#e4d8bc' } } },
    { name: 'ash grey', surface: { palette: { regolith: '#aaa8a4', highland: '#c8c6c2', mare: '#84827e', rock: '#aaa8a4', rockLight: '#c8c6c2' } } },
  ]);
  profile('two-tone-moon', 'barren', {
    hooks: ['One hemisphere shines with old ice while the other lies under soot-dark dust',
      'A ragged frontier divides this moon into a bright face and a dark one',
      'Dark debris swept up along its orbit has painted half of this icy moon'],
  });

  // ------------------------------------------------------------------------------------------------ dark ice moon
  WS.gen.derive('dark-ice-moon', (spec, rng) => {
    merge(spec, {
      ...noAir, sky: quiet(rng), display: tilt(rng, 0.2),
      terrain: {
        craters: { density: rng.range(1.25, 1.4), basins: rng.int(1, 2), mare: 0, rays: rng.range(0.2, 0.4), degradation: rng.range(0.36, 0.5), depth: 0.8 },
        relief: { hills: 0.35, highlands: 0.35, dichotomy: 0 },
      },
      surface: { craterContrast: rng.range(1.7, 2.1), palette: rocks('#5b5045', '#6f6558', '#463d34', '#d8d2c6') },
      colorway: { tones: ['#54483b', '#5c5a54', '#3a332b'], strength: 0.5, provinces: 0.25 },
    });
  });
  variants('dark-ice-moon', [
    { name: 'slate ice', surface: { palette: { regolith: '#4e5258', highland: '#62686e', mare: '#3a3e44', rock: '#4e5258', rockDark: '#3a3e44', rockLight: '#62686e', ejecta: '#ced6dc' } } },
    { name: 'olive ice', surface: { palette: { regolith: '#565240', highland: '#6a6652', mare: '#423e30', rock: '#565240', rockDark: '#423e30', rockLight: '#6a6652', ejecta: '#d6d4c0' } } },
    { name: 'plum ice', surface: { palette: { regolith: '#54454a', highland: '#685860', mare: '#403438', rock: '#54454a', rockDark: '#403438', rockLight: '#685860', ejecta: '#dacfd2' } } },
  ]);
  profile('dark-ice-moon', 'barren', {
    t: [-160, -125], lo: [25, 45], hi: [30, 50], ice: [35, 60],
    res: [['Water Ice', 4, 5], ['Base Metals', 2, 4, 0.7], ['Organic Precursors', 1, 3, 0.5], ['Deuterium', 1, 3, 0.45], ['Helium-3', 1, 2, 0.35]],
    hooks: ['Dark, ancient ice records every impact as a small bright scar',
      'This crater-saturated moon of dirty ice has not been reshaped in four billion years',
      'Bright impact sites freckle a brown crust of mingled rock and ice'],
  });

  // ------------------------------------------------------------------------------------------------ grooved ice moon
  WS.gen.derive('grooved-ice-moon', (spec, rng) => {
    const dark = many(rng, 2, 3, (i) => patch(rng, [-42, 42], [-62 + i * 36, -10 + i * 36], [22, 36], {
      color: '#544a40', strength: rng.range(0.72, 0.9), soft: 0.1, ragged: rng.range(0.75, 1),
    }));
    merge(spec, {
      ...noAir, sky: quiet(rng), display: tilt(rng, 0.2),
      terrain: {
        without: ['cold-cryo-vents'],
        iceShell: { lineae: rng.int(70, 120), chaos: 0.08, fractures: 0.7, cycloids: 0.05, ridgeHeight: 0.6 },
        craters: { density: rng.range(0.65, 0.95), basins: rng.int(1, 3), rays: 1, degradation: 0.55, depth: 0.6 },
      },
      shading: { iceStain: [0.8, 0.77, 0.74] },
      surface: {
        craterContrast: 1.8, palette: { ...ice('#8f877c', '#b4b0a8', '#6c6258', '#e8e5de'), ejecta: '#ebe8e2', tholin: '#7a7068' },
        regions: [
          ...dark,
          { lat: 85, lon: 0, radius: rng.range(32, 42), color: '#d8d6d2', strength: 0.55, soft: 0.7, ragged: 0.8 },
          { lat: -85, lon: 0, radius: rng.range(28, 38), color: '#d2d0cc', strength: 0.5, soft: 0.7, ragged: 0.8 },
        ],
      },
      colorway: { tones: ['#6b5f52', '#8d8a86', '#4f4840'], strength: 0.5, provinces: 0.3 },
    });
  });
  variants('grooved-ice-moon', [
    { name: 'cool grey', surface: { palette: { iceShell: '#868a8e', ice: '#868a8e', lineae: '#b0b6ba', iceBlue: '#b0b6ba', chaos: '#5e646a' } } },
    { name: 'tan grooves', surface: { palette: { iceShell: '#988870', ice: '#988870', lineae: '#c0b098', iceBlue: '#c0b098', chaos: '#705e4a' } } },
    { name: 'pale shell', surface: { palette: { iceShell: '#a8a49c', ice: '#a8a49c', lineae: '#cecac2', iceBlue: '#cecac2', chaos: '#807a70' } } },
  ]);
  profile('grooved-ice-moon', 'subsurface-ocean', {
    hooks: ['Bands of pale grooved ice slice across older, darker ground',
      'Two ages of ice meet on this large moon, one dark and cratered, the other furrowed and bright',
      'Slow tectonics have ploughed this icy crust into sweeping sets of parallel ridges'],
  });

  // ------------------------------------------------------------------------------------------------ greenhouse
  WS.gen.derive('greenhouse', (spec, rng) => {
    const sand = ['sand', 'sandRed', 'sandPale', 'soil', 'soilDark', 'rock', 'rockDark', 'rockLight', 'basalt', 'gravel', 'dust', 'clay', 'mud'];
    merge(spec, {
      sky: quiet(rng), rings: { enabled: false }, display: tilt(rng, 0.12), ocean: { enabled: false }, aurora: { intensity: 0 },
      surface: { vegetation: 0, palette: Object.fromEntries(sand.map((k) => [k, '#d9c8a4'])) },
      atmosphere: { preset: 'desert', density: rng.range(0.65, 0.85), haziness: 1.2, tint: [1.1, 1.0, 0.85] },
      clouds: {
        style: 'overcast', coverage: 1, density: 1.5, amount: 1.5, weather: rng.range(0.1, 0.22), veil: 1.6,
        optical: 70, billow: 0, turbulence: rng.range(0.35, 0.65), color: '#eaddbd', highColor: '#f1e9d6',
        systems: { chevrons: { amount: rng.range(0.1, 0.2) }, polar: { amount: rng.range(0.06, 0.16) } },
      },
      night: { lightning: 0.2 },
      colorway: { strength: 0.35, provinces: 0 },
    });
  });
  variants('greenhouse', [
    { name: 'amber deck', clouds: { color: '#dcb064', highColor: '#e8c88c' }, atmosphere: { tint: [1.18, 0.98, 0.72] } },
    { name: 'rose deck', clouds: { color: '#dcb09c', highColor: '#e8cabc' }, atmosphere: { tint: [1.16, 0.94, 0.86] } },
    { name: 'white deck', clouds: { color: '#dcdedc', highColor: '#eceeee' }, atmosphere: { tint: [0.98, 1.0, 1.04] } },
  ]);
  profile('greenhouse', 'toxic', {
    t: [420, 480],
    hooks: ['Beneath an unbroken deck of acid cloud, the surface is hot enough to melt lead',
      'A runaway greenhouse has sealed this world under pale, featureless overcast',
      'Crushing pressure and searing heat hide beneath its serene cream-coloured face'],
  });

  // ------------------------------------------------------------------------------------------------ eyeball world
  WS.gen.derive('eyeball', (spec, rng) => {
    merge(spec, {
      sky: quiet(rng), moons: [], rings: { enabled: false }, star: { temperature: Math.round(rng.range(2900, 4200)), intensity: rng.range(1.1, 1.3) },
      display: { tidallyLocked: true, axialTilt: rng.range(-0.15, 0.15) },
      ocean: { coverage: rng.range(0.9, 0.95), optics: { deep: '#04182e' } },
      climate: { equatorTemp: rng.range(4, 16), poleTemp: rng.range(-115, -90), noise: 2.5 },
      surface: { seaIce: 1.4, snow: 1, palette: { snow: '#e6ecee', ice: '#bcd0da', seaIce: '#cfdee4', iceBlue: '#7aa4bc', glacierIce: '#b4ccd6', snowDirty: '#c4ced4' } },
      terrain: { glaciers: { amount: 0.3 }, continents: { fraction: rng.range(0.04, 0.12) } }, clouds: { coverage: rng.range(0.2, 0.42), drift: 0 },
      colorway: { strength: 0.4, provinces: 0 },
    });
  });
  variants('eyeball', [
    { name: 'white ice', surface: { palette: { snow: '#f2f4f4', ice: '#dce4e8', seaIce: '#e6ecee', iceBlue: '#aac0cc' } } },
    { name: 'dusted ice', surface: { palette: { snow: '#e6e0d8', ice: '#ccc2b4', seaIce: '#d8d0c4', iceBlue: '#9c9488' } } },
    { name: 'green eye', ocean: { optics: { deep: '#052a30' } }, surface: { palette: { snow: '#e8eeec', ice: '#b8d4d0', seaIce: '#cce0dc' } } },
  ]);
  profile('eyeball', 'tidally-locked', {
    t: [-55, -30], w: [10, 22], ice: [70, 88], hab: [20, 38],
    hooks: ['One dark sea stares at the star, ringed by ice that never sees daylight',
      'Locked face-on to its sun, this frozen world keeps a single ocean open beneath it',
      'Storms circle the substellar sea while the night side lies frozen solid'],
  });

  // ------------------------------------------------------------------------------------------------ crimson forest
  WS.gen.derive('crimson-forest', (spec, rng) => {
    merge(spec, {
      sky: quiet(rng), star: { temperature: Math.round(rng.range(3500, 4200)), intensity: 1.08 },
      ocean: { coverage: rng.range(0.28, 0.45), optics: { deep: '#0a1c2a' } },
      climate: { equatorTemp: rng.range(19, 26), poleTemp: rng.range(-36, -20), humidity: rng.range(0.75, 0.9) },
      surface: {
        vegetation: 1.4, palette: {
          rainforest: '#2a1512', forestTropical: '#381c16', forest: '#3e221a', forestDry: '#5a3424', boreal: '#2e1c1a', grass: '#6a3e28',
          grassDry: '#80583a', savanna: '#7c4a2c', shrub: '#5c3426', steppe: '#7a5a40', tundra: '#6a5248', moss: '#42241c', wetland: '#2c1c18', crop: '#6a3e28',
        },
      },
      colorway: { tones: ['#5a3226', '#4a3a30', '#7a5a42'], strength: 0.6, provinces: 0.35 },
    });
  });
  variants('crimson-forest', [
    { name: 'wine canopy', surface: { palette: { rainforest: '#2a1018', forestTropical: '#3a1620', forest: '#421c24', forestDry: '#5c2c30', grass: '#6c3438', savanna: '#7c4438', shrub: '#5e2a2e', moss: '#421820' } } },
    { name: 'rust canopy', surface: { palette: { rainforest: '#38200e', forestTropical: '#4a2a12', forest: '#523018', forestDry: '#6c4420', grass: '#80562a', savanna: '#906430', shrub: '#6c4020', moss: '#4c2c14' } } },
    { name: 'plum canopy', surface: { palette: { rainforest: '#221424', forestTropical: '#2e1c30', forest: '#362236', forestDry: '#4c3044', grass: '#5e3c50', savanna: '#6e4a54', shrub: '#4a2c42', moss: '#321c34' } } },
  ]);
  profile('crimson-forest', 'continental', {
    hooks: ['Wine-dark forests drink the weak light of an orange sun',
      'Seen from orbit its living continents glow rust and crimson',
      'Vegetation here runs red to black, tuned to a dimmer, warmer star'],
  });

  // ------------------------------------------------------------------------------------------------ deep haze ocean
  WS.gen.derive('haze-ocean', (spec, rng) => {
    merge(spec, {
      sky: quiet(rng), rings: { enabled: false }, star: { temperature: Math.round(rng.range(3300, 4100)), intensity: 1.1 },
      ocean: { optics: { deep: '#0a2f55', plankton: 0.15 } },
      atmosphere: { preset: 'super-earth', density: rng.range(1.5, 1.9), haziness: rng.range(1.8, 2.5), tint: [0.8, 1.0, 1.25] },
      clouds: { color: '#dfeaf2', coverage: rng.range(0.6, 0.78), veil: 1.5, cyclones: rng.range(0.9, 1.5), scale: rng.range(1.3, 1.7) },
      colorway: { strength: 0.5, provinces: 0 },
    });
  });
  variants('haze-ocean', [
    { name: 'cream haze', clouds: { color: '#ece6d6' }, atmosphere: { tint: [1.1, 1.0, 0.95] } },
    { name: 'aqua haze', clouds: { color: '#dcf0ea' }, atmosphere: { tint: [0.8, 1.1, 1.12] } },
    { name: 'lilac haze', clouds: { color: '#e6e0f0' }, atmosphere: { tint: [0.95, 0.92, 1.25] } },
  ]);
  profile('haze-ocean', 'pelagic', {
    p: [4, 20], t: [0, 45], hab: [18, 36],
    hooks: ['A global ocean lies beneath a deep hydrogen sky that softens every edge',
      'Thick pale haze blankets a sea with no shore anywhere',
      'Heavy hydrogen air presses down on warm water that runs deeper than any trench'],
  });

  // ------------------------------------------------------------------------------------------------ ember ice
  WS.gen.derive('ember-ice', (spec, rng) => {
    const provinces = many(rng, 5, 8, (i) => patch(rng, [-45, 52], [-78, 28], i ? [3, 9] : [9, 14], {
      color: '#2a2224', strength: 0.9, soft: 0.5, ragged: 1.35, solid: 0.9, glow: rng.range(1.2, 1.8), stretch: rng.range(1.5, 2.4),
    }));
    merge(spec, {
      sky: quiet(rng), moons: [], rings: { enabled: false }, star: { temperature: 5600, azimuth: rng.range(100, 118) },
      display: { spin: 0 }, ocean: { enabled: false }, climate: { equatorTemp: -55, poleTemp: -110, humidity: 0.2 },
      terrain: { glaciers: { amount: 0.6 }, volcanoes: { hotspots: 5, count: 14, activity: 0 } },
      surface: {
        snow: 1, snowTemperature: 20, regions: provinces,
        palette: { snow: '#e8edf1', snowDirty: '#c2ccd6', ice: '#d4dee6', glacierIce: '#c4d4de', iceBlue: '#9cb0c0', rock: '#8b949e', rockDark: '#5a626c' },
      },
      atmosphere: { preset: 'thin', density: 0.9, haziness: 1.2, tint: [0.85, 0.95, 1.15] }, clouds: { coverage: 0.05 },
      night: { glow: 1.2, scatter: 0.4 }, aurora: { intensity: 0 },
      colorway: { strength: 0.4, provinces: 0 },
    });
  });
  variants('ember-ice', [
    { name: 'white snow', surface: { palette: { snow: '#f2f4f4', snowDirty: '#d8dcde', ice: '#e4e8ea', rock: '#9a9c9e', rockDark: '#686a6c' } } },
    { name: 'ash snow', surface: { palette: { snow: '#e2e0dc', snowDirty: '#bcb6ae', ice: '#d0cdc8', rock: '#8c8680', rockDark: '#5e5852' } } },
    { name: 'green ice', surface: { palette: { snow: '#e6efec', snowDirty: '#bcd0ca', ice: '#cce0da', rock: '#849690', rockDark: '#54665f' } } },
  ]);
  profile('ember-ice', 'glacial', {
    haz: ['Volcanic eruptions', 'Crevasse fields', ['Whiteout blizzards', 0.7]],
    res: [['Geothermal Energy', 4, 5], ['Water Ice', 4, 5], ['Heavy Metals', 2, 4, 0.6], ['Sulfur', 1, 3, 0.5], ['Deuterium', 1, 3, 0.4]],
    hooks: ['Volcanic provinces burn through the ice and light up the night side',
      'Fire and ice share this frozen world, where fresh eruptions blacken the snow',
      'From orbit the dark hemisphere is scattered with the red glow of active fields'],
  });

  // ------------------------------------------------------------------------------------------------ industrial wasteland
  WS.gen.derive('industrial-wasteland', (spec, rng) => {
    merge(spec, {
      sky: quiet(rng),
      ocean: { coverage: rng.range(0.07, 0.18), optics: { deep: '#1c2420', sediment: '#5a4c34' } },
      surface: {
        vegetation: rng.range(0.22, 0.45), civilization: rng.range(0.45, 0.65), urbanisation: 1.4,
        palette: { savanna: '#7a6c48', grass: '#6a6a48', grassDry: '#8a7a58', sand: '#a89276', soil: '#6c584a', rock: '#7a726c' },
      },
      atmosphere: { preset: 'smog', density: rng.range(1.1, 1.45), haziness: rng.range(1.6, 2.2), tint: [1.05, 0.98, 0.88] },
      clouds: { coverage: rng.range(0.32, 0.5), color: '#c8c0b6', highColor: '#b8b0a8' }, night: { lights: 1.4 },
      colorway: { tones: ['#6a5a48', '#8a8278', '#3a322c'], strength: 0.5, provinces: 0.7 },
    });
  });
  variants('industrial-wasteland', [
    { name: 'black tailings', surface: { palette: { savanna: '#5a5244', grass: '#4e5244', grassDry: '#6a604e', sand: '#827668', soil: '#4a4038', rock: '#5a5654' } } },
    { name: 'rust slag', surface: { palette: { savanna: '#7c5a40', grass: '#6a5c42', grassDry: '#8c6a4c', sand: '#a87e64', soil: '#6e4c3e', rock: '#766660' } } },
    { name: 'grey ash', surface: { palette: { savanna: '#6e6a58', grass: '#62645a', grassDry: '#807a6a', sand: '#9a9288', soil: '#605850', rock: '#74726e' } } },
  ]);
  profile('industrial-wasteland', 'savannah', {
    hab: [24, 42], haz: ['Toxic smog', ['Contaminated water', 0.75], ['Dust storms', 0.4]],
    res: [['Salvage', 4, 5], ['Base Metals', 3, 5, 0.85], ['Rare Earths', 2, 4, 0.6], ['Hydrocarbons', 1, 3, 0.45], ['Hardy Crops', 1, 2, 0.35]],
    hooks: ['Strip mines and spoil heaps have drained the colour from its plains',
      'Generations of industry left this world grey-brown under a permanent smog',
      'Factory districts still glow at night above a landscape worked to exhaustion'],
  });

  // ------------------------------------------------------------------------------------------------ emerald world
  // A tropical world pushed green end to end: emerald and jade forest over nearly all land (lime and olive where it is
  // open, dark where it is dense), jade and turquoise shelves, a teal-green algal sea, white cloud over clean humid air.
  // Its id is in palettes.js ALIEN, so the colourway keeps the chroma of its foliage instead of tempering it.
  WS.gen.derive('emerald-world', (spec, rng) => {
    merge(spec, {
      sky: quiet(rng), star: { temperature: Math.round(rng.range(5400, 6100)) },
      ocean: {
        coverage: rng.range(0.5, 0.62),
        optics: { absorb: [900, 16, 62], deep: '#08564a', plankton: rng.range(0.9, 1.3), planktonColor: '#103c28' },
      },
      climate: { equatorTemp: rng.range(27, 31), poleTemp: rng.range(13, 19), humidity: rng.range(0.92, 1) },
      terrain: { dunes: { coverage: 0 }, saltFlats: { coverage: 0 }, canyons: { strength: 0.03 } },
      surface: {
        vegetation: rng.range(1.7, 1.95), snow: 0, seaIce: 0, rockiness: rng.range(0.35, 0.5),
        palette: {
          rainforest: '#125c36', forestTropical: '#1a7644', forest: '#176c40', forestDry: '#4c8c40', boreal: '#145636', grass: '#4c9c50',
          grassDry: '#7ca648', savanna: '#68a04c', shrub: '#4a8846', steppe: '#70a050', tundra: '#5a8a52', moss: '#2a7446', wetland: '#18684a',
          crop: '#5a9c48',
          soil: '#5a6040', soilDark: '#38402a', sand: '#cdd09a', sandPale: '#dfe4bc', beach: '#d8e0b8', rock: '#5f6e50', rockDark: '#33452f', rockLight: '#8a9a78',
          seabedShallow: '#46d2ae', reef: '#6fe0b8', seabedDeep: '#066a5c', sediment: '#7fb060', carbonate: '#dff2e0',
        },
      },
      atmosphere: { density: rng.range(1, 1.1), haziness: rng.range(0.7, 0.9), airglow: { color: '#5ce69a', strength: rng.range(0.16, 0.26) } },
      clouds: { coverage: rng.range(0.4, 0.5) },
      aurora: { intensity: rng.range(0.35, 0.6), color: '#5cffa0' },
      colorway: { tones: ['#2f9a58', '#6f9a3c', '#0f5a3a'], strength: 0.7, provinces: 0.35 },
    });
  });
  variants('emerald-world', [
    { // cooler, bluer jade over turquoise shelves
      name: 'jade canopy',
      surface: { palette: {
        rainforest: '#0f5c3a', forestTropical: '#17784c', forest: '#14704a', forestDry: '#3f8a4c', boreal: '#10583c', grass: '#44a05a', grassDry: '#6ea856',
        savanna: '#62a054', shrub: '#3c8a52', steppe: '#68a05c', tundra: '#52905a', moss: '#217a50', wetland: '#146e54', crop: '#52a050',
        seabedShallow: '#3fd0b2', reef: '#66e0c6', seabedDeep: '#066470',
      } },
      ocean: { optics: { deep: '#075a56' } },
      atmosphere: { tint: [0.86, 1.1, 1.14] },
    },
    { // warm yellow-greens: lime meadows and olive woods over jade-green seas
      name: 'lime and olive',
      surface: { palette: {
        rainforest: '#1a5c2c', forestTropical: '#2a7a38', forest: '#26703a', forestDry: '#6a8c34', boreal: '#1c5a30', grass: '#6aaa44', grassDry: '#98b04e',
        savanna: '#84ac4c', shrub: '#5a8a3c', steppe: '#94a84e', tundra: '#6e9048', moss: '#3a7a3c', wetland: '#2a6a3c', crop: '#7aa83c',
        seabedShallow: '#46c088', reef: '#66d49c', seabedDeep: '#08624a',
      } },
      ocean: { optics: { deep: '#07503f' } },
      atmosphere: { tint: [0.94, 1.1, 1.0] },
    },
    { // dark old-growth forest, a deep algal sea with strong blooms
      name: 'old growth',
      surface: { palette: {
        rainforest: '#0c4a2c', forestTropical: '#126238', forest: '#0f5832', forestDry: '#34703a', boreal: '#0e4c30', grass: '#3a8a48', grassDry: '#6a9640',
        savanna: '#548844', shrub: '#2f7040', steppe: '#5a8a46', tundra: '#47774a', moss: '#1c6238', wetland: '#105a40', crop: '#488a3c',
        seabedShallow: '#34c8a0', reef: '#5ad8b4', seabedDeep: '#055a4a',
      } },
      ocean: { optics: { deep: '#06483f', plankton: 1.5, planktonColor: '#14502e' } },
    },
  ]);
  profile('emerald-world', 'tropical', {
    hab: [76, 90],
    haz: [['Endemic disease', 0.5], ['Hurricanes', 0.45], ['Hostile flora', 0.45], ['Algal blooms', 0.4]],
    res: [['Biodiversity', 4, 5], ['Food', 4, 5, 0.9], ['Medicinal Flora', 3, 5, 0.8], ['Timber', 3, 5, 0.7], ['Algal Biomass', 2, 4, 0.65], ['Organic Precursors', 1, 3, 0.4]],
    hooks: ['Emerald forest covers the land and jade algae stain the shallow seas, turning the whole globe green from orbit',
      'Warm rain and mild light have let every shore, shelf and slope turn green, with seas covering {water} of the surface',
      'Forest and algae have claimed every patch of land and sunlit water, and the whole world is green'],
  });
})();
