// src/gen/presets/volcanic.js — bold, readable looks for the volcanic / exotic terrestrial types.
// Each type owns a hue and a night-side signature; seeds vary the accents, never the identity.
(function () {
  'use strict';
  const WS = window.WS;
  const hex = WS.core.color.hex;
  const preset = WS.gen.preset;
  const deep = WS.gen.deepMerge;
  // Plugins are added on top of whatever list the seed / earlier config already supplied.
  const addFeature = (spec, entry) => {
    const list = (spec.terrain && spec.terrain.features) ? spec.terrain.features.slice() : [];
    list.push(entry);
    spec.terrain.features = list;
  };

  // ------------------------------------------------------------------------ barren: airless lunar greys
  preset('barren', (spec, rng) => {
    deep(spec, {
      ocean: { enabled: false },
      terrain: {
        heightScale: 0.011,
        continents: { enabled: false },
        tectonics: { enabled: false },
        relief: { hills: 0.55, highlands: 0.75, dichotomy: rng.range(0.18, 0.32), roughness: 0.8 },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, shields: 0, activity: 0 },
        craters: {
          density: rng.range(0.85, 1.15), basins: rng.int(6, 10), mare: rng.range(0.45, 0.65),
          rays: rng.range(0.55, 0.85), degradation: rng.range(0.5, 0.7),
        },
        canyons: { strength: 0 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0 },
        glaciers: { amount: 0 }, atolls: { density: 0 }, mountains: { erosion: 0 },
      },
      hydrology: { enabled: false },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, regolith: 1, variation: 0.7,
        craterContrast: rng.range(1.2, 1.6),
        palette: {
          regolith: hex('#8F8D8A'), highland: hex('#D8D6D0'), mare: hex('#4A484A'), ejecta: hex('#D8D6D0'),
          rock: hex('#8F8D8A'), rockDark: hex('#4A484A'), rockLight: hex('#D8D6D0'), basalt: hex('#4A484A'),
        },
      },
      atmosphere: { preset: 'none', density: 0 },
      clouds: { coverage: 0, opacity: 0 },
      night: { ambient: 0.55 },
      rings: { enabled: false },
      shading: { photometry: 0.7 },
      display: { exposure: 1.1 },
      sky: { tint: hex('#6C86B8') },
    });
  });

  // ---------------------------------------------------------------- metallic: steel, copper and gunmetal
  preset('metallic', (spec, rng) => {
    // Independent forks: choosing the alloy must not consume the stream that places continents,
    // craters or weathering, so a seed always rebuilds the same world however the parent is used.
    const alloyR = rng.fork('metallic-alloy');
    const layoutR = rng.fork('metallic-layout');
    const craterR = rng.fork('metallic-craters');
    const wearR = rng.fork('metallic-wear');
    // Four believable base metals. rock/rockLight/rockDark set the body, rust the oxidation
    // (rust-red on iron and steel, verdigris on bronze, dull gold on nickel), strata the veins.
    const alloys = [
      { rock: '#a7aeb4', light: '#d6dce0', dark: '#424a50', rust: '#a98a4a', strata: ['#424a50', '#727c84', '#a7aeb4', '#d6dce0'] }, // nickel steel
      { rock: '#59636e', light: '#949ea8', dark: '#232b34', rust: '#7a5230', strata: ['#232b34', '#4a5660', '#78848e', '#aeb8c0'] }, // gunmetal
      { rock: '#9c7d50', light: '#cbaa72', dark: '#4a3a26', rust: '#5e8068', strata: ['#4a3a26', '#7e6440', '#ad8d5c', '#dcc094'] }, // bronze, verdigris oxidation
      { rock: '#41454a', light: '#747b82', dark: '#1b1e21', rust: '#844726', strata: ['#1b1e21', '#383e44', '#5e666d', '#8a9298'] }, // dark iron
    ];
    const a = alloys[alloyR.int(0, alloys.length - 1)];
    const pal = {
      rock: hex(a.rock), rockLight: hex(a.light), rockDark: hex(a.dark), rockRed: hex(a.rust), basalt: hex(a.dark), scree: hex(a.rock),
      soil: hex(a.rock), soilDark: hex(a.dark), sand: hex(a.strata[1]), sandPale: hex(a.strata[3]), sandRed: hex(a.rust),
      laterite: hex(a.rust), mud: hex(a.dark), clay: hex(a.strata[1]), dust: hex(a.strata[1]), gravel: hex(a.rock),
      strata1: hex(a.strata[0]), strata2: hex(a.strata[1]), strata3: hex(a.strata[2]), strata4: hex(a.strata[3]),
      regolith: hex(a.rock), highland: hex(a.strata[3]), mare: hex(a.dark), ejecta: hex(a.light),
    };
    deep(spec, {
      ocean: { enabled: false },
      terrain: {
        heightScale: 0.007, normalStrength: 0.8, warp: 0.7,
        continents: {
          enabled: true, count: layoutR.int(3, 6), size: layoutR.range(0.8, 1.4),
          fragmentation: layoutR.range(0.2, 0.5), coast: layoutR.range(0.4, 0.8), fraction: layoutR.range(0.42, 0.62),
        },
        tectonics: { enabled: false },
        relief: { hills: layoutR.range(0.3, 0.6), highlands: layoutR.range(0.3, 0.6), oceanDepth: 0.15, roughness: layoutR.range(0.4, 0.7) },
        mountains: { height: layoutR.range(0.35, 0.7), erosion: layoutR.range(0.4, 0.8) },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, shields: 0, activity: 0 },
        craters: { density: craterR.range(0.06, 0.28), basins: craterR.int(0, 2), rays: craterR.range(0.2, 0.7), degradation: craterR.range(0.5, 0.95) },
        dunes: { coverage: 0 }, saltFlats: { coverage: wearR.range(0.04, 0.22) },
        // Shallow erosional cuts stand in for veins; width and density differ from seed to seed.
        canyons: { strength: wearR.range(0.15, 0.55), mesas: wearR.range(0.3, 0.7), strata: 1.0 },
        glaciers: { amount: 0 }, atolls: { density: 0 },
      },
      hydrology: { enabled: false },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, rockiness: 1.3,
        metalness: wearR.range(0.6, 0.95), darkTerrain: wearR.range(0.3, 0.7),
        variation: wearR.range(1.1, 1.8),
        palette: pal,
      },
      atmosphere: { preset: 'none', density: 0 },
      clouds: { coverage: 0, opacity: 0 },
      night: { ambient: 0.6 },
      rings: { enabled: false },
      shading: { photometry: 0.45 },
      display: { exposure: 1.05 },
      sky: { tint: hex('#7a8ab8') },
    });
  });

  // ---------------------------------------------------------------- carbon: graphite, tar and diamond dust
  preset('carbon', (spec, rng) => {
    deep(spec, {
      ocean: {
        enabled: true, coverage: rng.range(0.42, 0.58), liquid: 'tar',
        optics: {
          deep: hex('#0B0818'), sediment: hex('#1C1538'), roughness: 1.8, waves: 0.7,
        },
      },
      terrain: {
        heightScale: rng.range(0.008, 0.011),
        continents: { fraction: rng.range(0.45, 0.58), fragmentation: rng.range(0.5, 0.72) },
        tectonics: { mountains: 0.7, rifts: 0.9 },
        relief: { hills: 0.7, highlands: 0.6, oceanDepth: 0.25, roughness: 0.85 },
        volcanoes: { hotspots: rng.int(1, 3), arcs: 0.4, count: 0, shields: 0, activity: 0 },
        craters: {
          density: rng.range(0.28, 0.45), basins: rng.int(1, 3), mare: rng.range(0.2, 0.4),
          rays: rng.range(0.8, 1.0), degradation: 0.45,
        },
        dunes: { coverage: 0 }, saltFlats: { coverage: 0 }, glaciers: { amount: 0 }, atolls: { density: 0 },
        lava: { enabled: false },
      },
      climate: { equatorTemp: rng.range(180, 260), poleTemp: rng.range(60, 120), humidity: 0 },
      hydrology: { enabled: false },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, rockiness: 1.3, volcanicColor: 0.15,
        metalness: rng.range(0.4, 0.6), darkTerrain: rng.range(0.22, 0.4), variation: rng.range(1.9, 2.3),
        craterContrast: rng.range(1.5, 1.8),
        palette: {
          rock: hex('#242234'), rockDark: hex('#0E0C16'), rockLight: hex('#5C5478'), rockRed: hex('#3E3658'),
          basalt: hex('#1E1C2E'), scree: hex('#403858'), limestone: hex('#4C4468'),
          soil: hex('#2C2642'), soilDark: hex('#100D1C'), laterite: hex('#403660'), mud: hex('#141020'),
          clay: hex('#38304E'), dust: hex('#242032'), gravel: hex('#2E2840'),
          sand: hex('#242036'), sandRed: hex('#383052'), sandPale: hex('#4C4468'),
          strata1: hex('#141020'), strata2: hex('#282040'), strata3: hex('#403660'), strata4: hex('#5C5478'),
          salt: hex('#4A4268'), saltDirty: hex('#2A2438'), volcanicRock: hex('#221E34'), ash: hex('#28243A'), lavaCrust: hex('#141020'),
          regolith: hex('#26223A'), highland: hex('#403858'), mare: hex('#0B0818'), ejecta: hex('#DDEBFF'),
          beach: hex('#140F24'), seabedShallow: hex('#1C1638'), seabedDeep: hex('#0B0818'),
          sediment: hex('#2A2050'), lakeBed: hex('#0B0818'), riverBed: hex('#14102A'), riverDry: hex('#302A4C'),
        },
      },
      atmosphere: {
        preset: 'carbon', density: rng.range(0.8, 0.95), haziness: rng.range(0.32, 0.48),
        tint: [1.05, 0.88, 0.62], aerial: 0.4,
        airglow: { color: hex('#9C6430'), strength: rng.range(0.35, 0.55) },
      },
      clouds: {
        style: 'ash', coverage: rng.range(0.14, 0.24), density: 0.8, storminess: 0.4,
        color: hex('#121018'), highColor: hex('#302620'),
      },
      aurora: { intensity: 0 },
      night: { ambient: 0.45, glow: 0.5 },
      rings: { enabled: false },
      display: { exposure: rng.range(1.05, 1.15) },
      sky: { tint: hex('#4A3C6E') },
      colorway: { provinces: 0.4 },
    });
    addFeature(spec, {
      name: 'facetGlints', facet: '#DDEBFF', edge: '#FFFFFF',
      density: 0.5, freq: 36, sparkle: 0.3, seaRough: 0.85, metal: 0.85, mixBase: 0.3,
    });
  });

  // ---------------------------------------------------------------- ash: charcoal, pale ash, sparse embers
  preset('ash', (spec, rng) => {
    deep(spec, {
      ocean: { enabled: false },
      terrain: {
        continents: { fraction: rng.range(0.5, 0.65), fragmentation: rng.range(0.55, 0.8) },
        relief: { hills: 0.8, highlands: 0.85, oceanDepth: 0.16, roughness: 1.15 },
        volcanoes: {
          hotspots: rng.int(4, 6), arcs: 0.6, chains: 0.7, count: rng.int(40, 80), shields: 0,
          activity: rng.range(0.24, 0.38),
        },
        lava: { enabled: true, seas: 0, fissures: rng.range(0.32, 0.48), plates: 0.85, temperature: rng.range(0.82, 0.94) },
        craters: { density: rng.range(0.08, 0.18), basins: 1, rays: 0.2 },
        dunes: { coverage: rng.range(0.15, 0.3) }, saltFlats: { coverage: 0.25 },
        glaciers: { amount: 0 }, atolls: { density: 0 }, canyons: { strength: 0.2 },
      },
      climate: { equatorTemp: rng.range(45, 70), poleTemp: rng.range(5, 20), humidity: rng.range(0.02, 0.08) },
      hydrology: { rivers: { liquid: false, density: 0.8 } },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, volcanicColor: 0.85, variation: 1.5,
        lavaGlow: rng.range(0.85, 1.1), darkTerrain: rng.range(0.5, 0.7),
        palette: {
          ash: hex('#8E8884'), dust: hex('#A39C95'), sand: hex('#7A746E'), sandPale: hex('#CAC3BC'), sandRed: hex('#6C5348'),
          clay: hex('#8E8884'), gravel: hex('#6E6864'), limestone: hex('#B8B0A8'),
          salt: hex('#CAC3BC'), saltDirty: hex('#8E8884'),
          rock: hex('#2E2C2C'), rockDark: hex('#141313'), rockLight: hex('#8E8884'), rockRed: hex('#5A4038'),
          basalt: hex('#211F1F'), scree: hex('#6E6864'),
          strata1: hex('#2E2C2C'), strata2: hex('#57524E'), strata3: hex('#8E8884'), strata4: hex('#C4BDB6'),
          soil: hex('#2E2C2C'), soilDark: hex('#141313'), laterite: hex('#554038'), mud: hex('#252220'),
          volcanicRock: hex('#262424'), lavaCrust: hex('#3A1E14'), sulfur: hex('#8E8884'), riverDry: hex('#7A746E'),
        },
      },
      atmosphere: {
        preset: 'ash', density: rng.range(0.72, 0.86), haziness: rng.range(0.24, 0.38),
        tint: [1.0, 0.96, 0.9], aerial: 0.2,
        aerosol: { tau: 0.11, albedo: [0.76, 0.73, 0.7] },
      },
      clouds: {
        style: 'ash', coverage: rng.range(0.35, 0.48), density: 1.05, storminess: rng.range(0.8, 1.2),
        cirrus: 0.85, streaks: 1.5, turbulence: 1.4,
        color: hex('#3A3430'), highColor: hex('#9A9088'),
      },
      aurora: { intensity: 0 },
      night: {
        glow: rng.range(1.0, 1.3), scatter: rng.range(0.2, 0.32), ambient: 0.38,
        lightning: rng.range(1.6, 2.2), lightningColor: hex('#FFD090'),
      },
      rings: { enabled: false },
      display: { exposure: 1.05, adaptation: rng.range(1.2, 1.5) },
      sky: { tint: hex('#584A52') },
      colorway: { provinces: 0.4 },
    });
    spec.surface.lavaGlowRef = spec.surface.lavaGlow;
    addFeature(spec, {
      name: 'emberFissures', ember: '#FF5A1A', freq: 26, density: 0.75,
      glow: rng.range(2.2, 2.8),
    });
  });

  // ---------------------------------------------------------------- lava: black basalt, incandescent rivers
  preset('lava', (spec, rng) => {
    deep(spec, {
      ocean: { enabled: false },
      terrain: {
        heightScale: rng.range(0.008, 0.012),
        continents: { fraction: rng.range(0.45, 0.6), fragmentation: rng.range(0.5, 0.75) },
        tectonics: { mountains: 0.7, rifts: rng.range(1.0, 1.4), ridges: 0.7 },
        relief: { hills: 0.7, highlands: 0.8, oceanDepth: 0.16, roughness: 1.0 },
        volcanoes: {
          hotspots: rng.int(6, 9), arcs: rng.range(1.0, 1.4), chains: 1.1, count: rng.int(45, 80),
          shields: rng.int(1, 3), activity: rng.range(0.55, 0.8),
        },
        lava: {
          enabled: true, seas: rng.range(0.10, 0.18), fissures: rng.range(0.34, 0.48),
          plates: rng.range(1.1, 1.5), temperature: rng.range(0.92, 1.06),
        },
        craters: { density: 0.08, basins: 1, rays: 0.1 },
        dunes: { coverage: 0 }, saltFlats: { coverage: 0 }, glaciers: { amount: 0 }, atolls: { density: 0 },
        canyons: { strength: 0 }, mountains: { erosion: 0.4 },
      },
      climate: { equatorTemp: rng.range(600, 720), poleTemp: rng.range(450, 550), humidity: 0 },
      hydrology: { enabled: false },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, volcanicColor: 1.2, variation: 1.4, darkTerrain: 0.45,
        lavaGlow: rng.range(0.85, 1.1),
        palette: {
          rock: hex('#14100F'), rockDark: hex('#0A0807'), rockLight: hex('#3A201A'), basalt: hex('#14100F'), scree: hex('#4A2A20'),
          soil: hex('#331C16'), soilDark: hex('#14100F'), sand: hex('#3A201A'), laterite: hex('#6A2A12'),
          volcanicRock: hex('#14100F'), lavaCrust: hex('#3A201A'), ash: hex('#2A1A14'),
          strata1: hex('#14100F'), strata2: hex('#2A1814'), strata3: hex('#3A201A'), strata4: hex('#5A3428'),
        },
      },
      atmosphere: {
        preset: 'lava', density: rng.range(0.85, 0.98), haziness: rng.range(0.5, 0.7),
        tint: [1.12, 0.52, 0.32],
        aerosol: { albedo: [0.78, 0.42, 0.30] },
        aerial: 0.5,
        airglow: { color: hex('#FF3B14'), strength: 0.25 },
      },
      clouds: {
        style: 'ash', coverage: rng.range(0.22, 0.34), storminess: 0.7,
        color: hex('#2C1E1A'), highColor: hex('#4E362E'),
      },
      aurora: { intensity: 0 },
      night: { glow: rng.range(1.0, 1.35), scatter: 0.7, ambient: 0.45 },
      rings: { enabled: false },
      display: { exposure: 1.05, adaptation: rng.range(1.4, 1.8) },
      sky: { tint: hex('#5A3A6A') },
      colorway: { provinces: 0.4 },
    });
    spec.surface.lavaGlowRef = spec.surface.lavaGlow;
    addFeature(spec, {
      name: 'volcanicGlow', hot: '#FF4E08', core: '#FFB838', cool: '#5E0E06',
      raft: 0, raftFreq: 8, crack: 0.90, crackFreq: 20, spots: 0.8,
      glow: rng.range(0.85, 1.05), dark: 0.95, temp: 0.94,
    });
  });

  // ---------------------------------------------------------------- molten: incandescent seas, rafts of crust
  preset('molten', (spec, rng) => {
    deep(spec, {
      ocean: { enabled: false },
      terrain: {
        continents: { fraction: rng.range(0.42, 0.56), fragmentation: rng.range(0.55, 0.78) },
        tectonics: { mountains: 0.5, rifts: 1.2 },
        relief: { hills: 0.6, highlands: 0.6, oceanDepth: 0.14 },
        volcanoes: {
          hotspots: rng.int(8, 12), arcs: 1.0, count: rng.int(40, 90), shields: rng.int(1, 3), activity: 0.85,
        },
        lava: {
          enabled: true, seas: rng.range(0.66, 0.78), fissures: rng.range(0.9, 1.0),
          plates: rng.range(0.7, 1.0), temperature: rng.range(0.95, 1.12),
        },
        craters: { density: 0.04 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0 },
        glaciers: { amount: 0 }, atolls: { density: 0 }, canyons: { strength: 0 },
      },
      climate: { equatorTemp: rng.range(900, 1100), poleTemp: rng.range(700, 850), humidity: 0 },
      hydrology: { enabled: false },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, volcanicColor: 1.1, variation: 0.9, darkTerrain: 0.15,
        lavaGlow: rng.range(1.1, 1.35),
        palette: {
          rock: hex('#3A140C'), rockDark: hex('#1C0804'), rockLight: hex('#7A2E14'), basalt: hex('#2A0E08'), scree: hex('#5A2010'),
          soil: hex('#2A0E08'), soilDark: hex('#140604'), sand: hex('#5A2210'), laterite: hex('#8C3010'),
          volcanicRock: hex('#2A0E08'), lavaCrust: hex('#2A0E08'), ash: hex('#4A2014'),
          strata1: hex('#1C0804'), strata2: hex('#3A140C'), strata3: hex('#6E2814'), strata4: hex('#8C3010'),
        },
      },
      atmosphere: {
        preset: 'molten', density: rng.range(0.95, 1.05), haziness: rng.range(0.6, 0.8),
        tint: [1.3, 0.58, 0.18],
        haze: { albedo: [1.0, 0.58, 0.22] },
        aerial: 0.55,
      },
      clouds: {
        style: 'ash', coverage: rng.range(0.24, 0.36), density: 0.9, cirrus: 0.7, streaks: 1.2,
        color: hex('#C85A20'), highColor: hex('#FFA848'),
      },
      aurora: { intensity: 0 },
      night: { glow: rng.range(1.0, 1.2), scatter: rng.range(1.0, 1.25), ambient: 0.3 },
      rings: { enabled: false },
      display: { exposure: 0.88, adaptation: rng.range(0.7, 0.9) },
      sky: { tint: hex('#3C5070') },
      colorway: { provinces: 0.4 },
    });
    spec.surface.lavaGlowRef = spec.surface.lavaGlow;
    addFeature(spec, {
      name: 'volcanicGlow', hot: '#FF6A04', core: '#FFB420', cool: '#A01C04',
      raft: 0.8, raftFreq: 6.5, crack: 0.7, crackFreq: 20, spots: 0.5,
      glow: rng.range(0.82, 1.0), dark: 0.55, temp: 1.0,
    });
  });

  // ---------------------------------------------------------------- sulfuric: brimstone yellow, red ring strata
  preset('sulfuric', (spec, rng) => {
    deep(spec, {
      ocean: {
        enabled: true, coverage: rng.range(0.22, 0.34), liquid: 'acid',
        optics: { deep: hex('#C9641A'), sediment: hex('#EE8A18'), foamColor: hex('#FBF6D8') },
      },
      terrain: {
        continents: { fraction: rng.range(0.62, 0.76), fragmentation: rng.range(0.45, 0.7) },
        relief: { hills: 0.8, highlands: 0.75, oceanDepth: 0.22 },
        volcanoes: {
          hotspots: rng.int(4, 7), arcs: 0.7, chains: 0.9, count: rng.int(60, 100),
          shields: rng.int(2, 4), activity: rng.range(0.25, 0.45),
        },
        lava: { enabled: true, seas: 0, fissures: rng.range(0.06, 0.14), plates: 0.8, temperature: 0.82 },
        dunes: { coverage: rng.range(0.2, 0.35) }, saltFlats: { coverage: rng.range(0.35, 0.55) },
        canyons: { strength: 0.5, mesas: rng.range(0.6, 0.85), terraces: rng.range(0.45, 0.7), strata: 1.0 },
        glaciers: { amount: 0 }, atolls: { density: 0 },
        craters: {
          density: rng.range(0.22, 0.35), basins: rng.int(3, 5), mare: rng.range(0.35, 0.55),
          rays: rng.range(0.45, 0.75), degradation: 0.35,
        },
      },
      climate: { equatorTemp: rng.range(90, 130), poleTemp: rng.range(25, 55), humidity: rng.range(0.05, 0.12) },
      hydrology: { rivers: { liquid: false, density: 0.9 } },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, rockiness: 1.1, volcanicColor: 0.8, lavaGlow: 0.85,
        craterContrast: rng.range(1.5, 1.9), variation: rng.range(1.4, 1.8),
        palette: {
          sulfur: hex('#F4D23A'), sand: hex('#F4D23A'), sandPale: hex('#FBF6D8'), sandRed: hex('#B82E18'),
          salt: hex('#FBF6D8'), saltDirty: hex('#F4D23A'),
          soil: hex('#F4D23A'), soilDark: hex('#C9641A'), laterite: hex('#EE8A18'), clay: hex('#FBF6D8'), mud: hex('#C9641A'),
          rock: hex('#EE8A18'), rockDark: hex('#B82E18'), rockLight: hex('#F4D23A'), rockRed: hex('#B82E18'), basalt: hex('#7A1E12'), scree: hex('#F4D23A'),
          strata1: hex('#B82E18'), strata2: hex('#EE8A18'), strata3: hex('#F4D23A'), strata4: hex('#FBF6D8'),
          volcanicRock: hex('#9E2414'), lavaCrust: hex('#B82E18'),
          regolith: hex('#EE8A18'), highland: hex('#F4D23A'), mare: hex('#B82E18'), ejecta: hex('#D43B1C'),
          beach: hex('#EE8A18'), seabedShallow: hex('#C9641A'), seabedDeep: hex('#7A1E12'), riverDry: hex('#B82E18'),
        },
      },
      atmosphere: {
        preset: 'sulfur', density: rng.range(1.0, 1.15), haziness: rng.range(0.7, 0.9), tint: [1.15, 1.05, 0.45],
        airglow: { color: hex('#F4D23A'), strength: rng.range(0.75, 1.05) },
      },
      clouds: {
        style: 'ash', coverage: rng.range(0.22, 0.32), density: 0.9, storminess: 0.9, cirrus: 0.65, streaks: 1.3,
        color: hex('#FBF6D8'), highColor: hex('#F4D23A'),
      },
      aurora: {
        intensity: rng.range(0.45, 0.7), color: hex('#F4D23A'), color2: hex('#FF5A18'), color3: hex('#FBF6D8'),
      },
      night: { glow: 1.0, scatter: 0.7, ambient: 0.7, lightning: 1.5, lightningColor: hex('#FFE880') },
      rings: { enabled: false },
      display: { exposure: 1.0 },
      sky: { tint: hex('#6A4A78') },
      colorway: { provinces: 0.4 },
    });
    addFeature(spec, {
      name: 'brimstoneRings', ring: '#B82E18', light: '#D45220',
      freq: 7, density: 0.6, width: 0.06,
    });
  });

  // ---------------------------------------------------------------- toxic: olive / ochre / rust / grey-green
  preset('toxic', (spec, rng) => {
    // The hue family, landmass layout and weathering bands are separate forks: one seed cannot
    // flatten all four worlds to the same pale ball, and a shared weather mood cannot stamp the
    // same dark-cap-on-yellow arrangement.
    const hueR = rng.fork('toxic-hue');
    const landR = rng.fork('toxic-land');
    const bandR = rng.fork('toxic-bands');
    // Four muted, mutually distinct land/ocean families. Each keeps a dark canopy, a bright
    // mineral flat and a mid-tone rock so land reads clearly against the acid sea. No greens
    // are saturated; the ochre and rust families move the hue right off green entirely.
    const families = [
      { name: 'olive', // muted olive
        rainforest: '#28331a', forestTropical: '#354222', forest: '#3e4a26', forestDry: '#61682f',
        grass: '#79803c', grassDry: '#888844', savanna: '#828440', shrub: '#646c30', steppe: '#737a3c', wetland: '#222c16', moss: '#4c5624',
        soil: '#33301c', soilDark: '#1a1a0e', laterite: '#6a6028', mud: '#2b2814',
        rock: '#34382a', rockDark: '#1c2016', rockLight: '#5a5e3e', basalt: '#282c1e', scree: '#4e5238',
        beach: '#a8a45c', seabedShallow: '#84883e', seabedDeep: '#1c2410',
        deep: '#5a7020', sediment: '#808a2e', foam: '#d8dca0', plankton: '#4a5a18' },
      { name: 'ochre', // sulphur ochre
        rainforest: '#3a3418', forestTropical: '#4a4020', forest: '#544826', forestDry: '#8a7438',
        grass: '#b09a48', grassDry: '#c0a858', savanna: '#b89844', shrub: '#907c38', steppe: '#c0ac54', wetland: '#3a3218', moss: '#7a6828',
        soil: '#7a5a24', soilDark: '#443014', laterite: '#a8802e', mud: '#604620',
        rock: '#4a4630', rockDark: '#2a281a', rockLight: '#7a7048', basalt: '#383420', scree: '#6e643e',
        beach: '#d8c472', seabedShallow: '#b8a449', seabedDeep: '#3a3214',
        deep: '#9a8a28', sediment: '#c0ac48', foam: '#eee0a0', plankton: '#7a6a20' },
      { name: 'rust', // rust brown
        rainforest: '#30251c', forestTropical: '#3e2e20', forest: '#4a3524', forestDry: '#77563a',
        grass: '#967048', grassDry: '#a67c50', savanna: '#8e6840', shrub: '#7a5838', steppe: '#a88452', wetland: '#2c2118', moss: '#664c30',
        soil: '#6a3e22', soilDark: '#3a2212', laterite: '#945a2e', mud: '#52301c',
        rock: '#3e3830', rockDark: '#221e18', rockLight: '#6a5c48', basalt: '#302a22', scree: '#5c5040',
        beach: '#c09a64', seabedShallow: '#9a7848', seabedDeep: '#2e2418',
        deep: '#5a5220', sediment: '#8a7440', foam: '#dcc8a0', plankton: '#4e4220' },
      { name: 'greygreen', // grey-green
        rainforest: '#28352a', forestTropical: '#354236', forest: '#3e4a3e', forestDry: '#616a56',
        grass: '#7b8468', grassDry: '#8b9274', savanna: '#828a6c', shrub: '#687058', steppe: '#8e9578', wetland: '#222e24', moss: '#555f48',
        soil: '#46402c', soilDark: '#262418', laterite: '#6e6440', mud: '#383424',
        rock: '#4a5046', rockDark: '#282e28', rockLight: '#747c6c', basalt: '#383e36', scree: '#666e5e',
        beach: '#b0ac84', seabedShallow: '#88906a', seabedDeep: '#202a20',
        deep: '#5a7050', sediment: '#84906a', foam: '#d8dcc0', plankton: '#4a5a40' },
    ];
    const h = families[hueR.int(0, families.length - 1)];
    deep(spec, {
      ocean: {
        enabled: true, coverage: rng.range(0.4, 0.55), liquid: 'acid',
        optics: {
          deep: hex(h.deep), sediment: hex(h.sediment), foamColor: hex(h.foam),
          planktonColor: hex(h.plankton),
        },
      },
      terrain: {
        continents: {
          fraction: landR.range(0.42, 0.6), fragmentation: landR.range(0.45, 0.8),
          count: landR.int(3, 6), size: landR.range(0.85, 1.35), coast: landR.range(0.4, 0.8),
        },
        relief: { hills: landR.range(0.9, 1.2), highlands: landR.range(0.7, 1.0), oceanDepth: 0.2 },
        tectonics: { mountains: landR.range(0.5, 1.0), rifts: landR.range(0.6, 1.2) },
        volcanoes: { hotspots: landR.int(1, 5), arcs: 0.5, count: 0, shields: 0, activity: 0.1 },
        dunes: { coverage: landR.range(0.05, 0.2) }, saltFlats: { coverage: landR.range(0.12, 0.32) },
        glaciers: { amount: 0 }, atolls: { density: 0 },
      },
      climate: { equatorTemp: rng.range(70, 100), poleTemp: rng.range(20, 45), humidity: rng.range(0.4, 0.6) },
      hydrology: { rivers: { density: 1.1 } },
      surface: {
        vegetation: rng.range(0.55, 0.82), snow: 0, seaIce: 0,
        darkTerrain: rng.range(0.6, 0.85), variation: rng.range(1.6, 2.0),
        palette: {
          rainforest: hex(h.rainforest), forestTropical: hex(h.forestTropical), forest: hex(h.forest), forestDry: hex(h.forestDry),
          grass: hex(h.grass), grassDry: hex(h.grassDry), savanna: hex(h.savanna), shrub: hex(h.shrub),
          steppe: hex(h.steppe), wetland: hex(h.wetland), moss: hex(h.moss),
          soil: hex(h.soil), soilDark: hex(h.soilDark), laterite: hex(h.laterite), mud: hex(h.mud),
          rock: hex(h.rock), rockDark: hex(h.rockDark), rockLight: hex(h.rockLight), basalt: hex(h.basalt), scree: hex(h.scree),
          beach: hex(h.beach), seabedShallow: hex(h.seabedShallow), seabedDeep: hex(h.seabedDeep),
        },
      },
      atmosphere: {
        preset: 'toxic', density: rng.range(0.6, 0.75), haziness: rng.range(0.16, 0.28),
        tint: [0.82, 0.92, 0.38], aerial: 0.15,
        aerosol: { tau: 0.025, albedo: [0.88, 0.89, 0.62] },
        haze: {
          tau: [0.06, 0.075, 0.09], albedo: [0.9, 0.89, 0.66],
          base: 0.006, H: 0.008, top: 0.05,
        },
      },
      clouds: {
        style: 'overcast', coverage: rng.range(0.78, 0.88), density: rng.range(0.82, 0.96),
        storminess: rng.range(1.5, 1.9), banding: bandR.range(0.55, 0.85), cirrus: 0.9, streaks: 1.4,
        turbulence: 1.7, cyclones: 1.5,
        color: hex(h.grass), highColor: hex(h.beach),
        amount: 0.92, altitude: 0.0095, thickness: 0.0055,
      },
      aurora: { intensity: 0.15, color: hex(h.grass), color2: hex(h.beach) },
      night: { lightning: rng.range(1.9, 2.5), lightningColor: hex(h.foam), glow: 1.1, ambient: 0.75 },
      rings: { enabled: false },
      display: { exposure: 1.0 },
      sky: { tint: hex('#5A3C78') },
    });
  });

  // ---------------------------------------------------------------- irradiated: scorched crust, glass, violet
  preset('irradiated', (spec, rng) => {
    deep(spec, {
      ocean: { enabled: false },
      terrain: {
        heightScale: 0.011,
        continents: { enabled: false },
        tectonics: { enabled: false },
        relief: { hills: 0.6, highlands: 0.7, dichotomy: rng.range(0.1, 0.25) },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, shields: 0, activity: 0 },
        craters: {
          density: rng.range(0.7, 1.0), basins: rng.int(4, 7), mare: rng.range(0.2, 0.4),
          rays: rng.range(0.4, 0.7), degradation: 0.7,
        },
        canyons: { strength: 0 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0 },
        glaciers: { amount: 0 }, atolls: { density: 0 }, mountains: { erosion: 0 },
      },
      hydrology: { enabled: false },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, regolith: rng.range(0.85, 1.0), metalness: 0.2,
        craterContrast: rng.range(1.2, 1.5), variation: 1.1,
        palette: {
          regolith: hex('#3A241C'), highland: hex('#6A4A2A'), mare: hex('#1A1008'), ejecta: hex('#25C9A8'),
          rock: hex('#3A241C'), rockDark: hex('#1A1008'), rockLight: hex('#6A4A2A'), basalt: hex('#25C9A8'), scree: hex('#6A4A2A'),
        },
      },
      atmosphere: {
        preset: 'irradiated', density: rng.range(0.75, 0.95), tint: [0.75, 0.55, 1.2],
        airglow: { color: hex('#B06CFF'), strength: rng.range(1.1, 1.5) },
      },
      clouds: {
        style: 'ash', coverage: rng.range(0.08, 0.16), density: 0.7, storminess: 1.8,
        color: hex('#B06CFF'), highColor: hex('#D8A8FF'),
      },
      aurora: {
        intensity: rng.range(1.2, 1.6), color: hex('#B06CFF'), color2: hex('#FF7FD0'),
        color3: hex('#25C9A8'), latitude: rng.range(62, 70),
      },
      night: { ambient: 0.85, lightning: 1.9, lightningColor: hex('#D080FF') },
      rings: { enabled: false },
      shading: { photometry: 0.5 },
      display: { exposure: 1.1 },
      sky: { tint: hex('#3A5A8A') },
    });
  });

  // ---------------------------------------------------------------- hydrocarbon: amber haze, black methane seas
  preset('hydrocarbon', (spec, rng) => {
    deep(spec, {
      ocean: {
        enabled: true, coverage: rng.range(0.55, 0.7), liquid: 'methane',
        optics: { deep: hex('#040302'), sediment: hex('#120C06'), foamColor: hex('#7A4A18') },
      },
      terrain: {
        tectonics: { enabled: false },
        continents: { fraction: rng.range(0.3, 0.44), fragmentation: rng.range(0.45, 0.68) },
        relief: { hills: 0.5, highlands: 0.45, oceanDepth: 0.2, polarBias: rng.range(0.14, 0.22) },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, shields: 0, activity: 0 },
        dunes: { coverage: rng.range(0.7, 0.85), type: 'linear', global: 0.35 },
        saltFlats: { coverage: 0.1 }, glaciers: { amount: 0 }, atolls: { density: 0 },
        craters: { density: 0.03 },
      },
      climate: { equatorTemp: rng.range(-176, -170), poleTemp: rng.range(-186, -178), humidity: rng.range(0.3, 0.4) },
      hydrology: { lakes: { polar: 1 } },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, rockiness: 0.9, variation: rng.range(1.1, 1.5),
        palette: {
          sand: hex('#C87A1E'), sandPale: hex('#E09A3A'), sandRed: hex('#9E5A16'),
          soil: hex('#7A4A18'), soilDark: hex('#3A200A'), laterite: hex('#9E5A16'),
          rock: hex('#5A3412'), rockDark: hex('#261406'), rockLight: hex('#C87A1E'), basalt: hex('#261406'), scree: hex('#9E5A16'),
          hydrocarbon: hex('#C87A1E'), tholin: hex('#7A4A18'), lakeBed: hex('#040302'), riverBed: hex('#040302'),
          seabedDeep: hex('#040302'), seabedShallow: hex('#120C06'), beach: hex('#6A3E14'),
        },
      },
      atmosphere: {
        preset: 'titan', density: rng.range(0.75, 0.9), haziness: rng.range(0.22, 0.34),
        tint: [1.15, 0.76, 0.32],
        haze: { tau: [0.45, 0.65, 0.95], albedo: [1.0, 0.7, 0.3], base: 0.006, H: 0.02, top: 0.085 },
        detached: { tau: [0.02, 0.028, 0.048], albedo: hex('#7EB0FF'), alt: 0.105, width: 0.007 },
        aerial: 0.4,
      },
      clouds: {
        style: 'methane', coverage: rng.range(0.24, 0.36), density: 0.85,
        color: hex('#D88628'), highColor: hex('#F4B858'),
      },
      night: { ambient: 0.65 },
      rings: { enabled: false },
      display: { exposure: 1.15 },
      sky: { tint: hex('#4A5A8A') },
    });
  });

  // ---------------------------------------------------------------- ammonia: mint seas, lilac-white ice
  preset('ammonia', (spec, rng) => {
    deep(spec, {
      ocean: {
        enabled: true, coverage: rng.range(0.62, 0.75), liquid: 'ammonia',
        optics: {
          deep: hex('#4FC7A8'), sediment: hex('#6EDCBE'), foamColor: hex('#E8F4EE'),
          planktonColor: hex('#B8F0D8'),
        },
      },
      terrain: {
        continents: { fraction: rng.range(0.28, 0.42), fragmentation: rng.range(0.6, 0.85) },
        relief: { hills: 0.55, highlands: 0.4, oceanDepth: 0.22 },
        tectonics: { mountains: 0.5, rifts: 0.6 },
        volcanoes: { hotspots: rng.int(1, 3), arcs: 0.3, count: 0, shields: 0, activity: 0.05 },
        glaciers: { amount: rng.range(0.45, 0.7) },
        dunes: { coverage: 0 }, saltFlats: { coverage: 0.1 }, atolls: { density: 0 }, craters: { density: 0.02 },
      },
      climate: { equatorTemp: rng.range(-45, -30), poleTemp: rng.range(-95, -70), humidity: rng.range(0.45, 0.6) },
      surface: {
        vegetation: 0, snow: rng.range(0.25, 0.45), snowTemperature: rng.range(-10, 8),
        seaIce: rng.range(0.15, 0.35), variation: rng.range(1.0, 1.3),
        palette: {
          snow: hex('#FBF6FF'), snowDirty: hex('#C9C2F0'), ice: hex('#C9C2F0'), glacierIce: hex('#E8F4EE'),
          seaIce: hex('#E8F4EE'), iceBlue: hex('#A8D8F0'),
          rock: hex('#C9C2F0'), rockDark: hex('#6A6480'), rockLight: hex('#FBF6FF'), basalt: hex('#6A6480'), scree: hex('#E8F4EE'),
          soil: hex('#9AA0B8'), soilDark: hex('#5A6078'), sand: hex('#E8F4EE'), sandPale: hex('#FBF6FF'),
        },
      },
      atmosphere: { preset: 'ammonia', density: rng.range(0.95, 1.1), tint: [0.82, 1, 1.12] },
      clouds: {
        style: 'bands', coverage: rng.range(0.3, 0.42), banding: rng.range(0.6, 0.9), cirrus: 0.6,
        color: hex('#E8F4EE'), highColor: hex('#C9C2F0'),
      },
      aurora: { intensity: rng.range(0.5, 0.8), color: hex('#C9C2F0'), color2: hex('#4FC7A8') },
      night: { ambient: 0.9 },
      rings: { enabled: false },
      display: { exposure: 1.08 },
      sky: { tint: hex('#5A5A88') },
    });
  });

  // ---------------------------------------------------------------- crystalline: slate, amethyst, rose, teal facets
  preset('crystalline', (spec, rng) => {
    // Layout, relief and the facet noise are separate forks: without this every seed inherited
    // the same plateau arrangement and the same glint frequency, reading as one repeated world.
    const shapeR = rng.fork('crystalline-shape');
    const facetR = rng.fork('crystalline-facets');
    const tintR = rng.fork('crystalline-tint');
    // Mineral, not candy: slate blue, amethyst, rose quartz and teal grey are moderate-
    // saturation families that each seed inherits wholesale, so four seeds read as four
    // different rocks while the strata keep a full tonal range within any one world.
    const mineral = tintR.pick(['slate', 'amethyst', 'rose', 'teal']);
    const slate = { rock: '#5c7488', dark: '#344a5e', light: '#aec2ce', warm: '#8a9bb0' };
    const amethyst = { rock: '#8a6aa8', dark: '#5a4278', light: '#c8b4d8', warm: '#b088c0' };
    const rose = { rock: '#c08598', dark: '#8a586c', light: '#e4c4cc', warm: '#d49eb0' };
    const teal = { rock: '#5e8a88', dark: '#365c5c', light: '#acc8c4', warm: '#8aa8a4' };
    const m = mineral === 'amethyst' ? amethyst : mineral === 'rose' ? rose : mineral === 'teal' ? teal : slate;
    deep(spec, {
      ocean: { enabled: false },
      terrain: {
        heightScale: shapeR.range(0.011, 0.015), normalStrength: shapeR.range(1.6, 2.2), warp: shapeR.range(0.45, 0.8),
        continents: {
          enabled: true, count: shapeR.int(4, 9), size: shapeR.range(0.8, 1.25),
          fragmentation: shapeR.range(0.4, 0.8), coast: shapeR.range(0.6, 0.9), fraction: shapeR.range(0.55, 0.75),
        },
        tectonics: {
          enabled: true, plates: shapeR.int(12, 28), mountains: shapeR.range(0.9, 1.6), rifts: shapeR.range(0.7, 1.5),
          ridges: shapeR.range(0.9, 1.6), plateaus: shapeR.range(0.6, 1.1), transforms: shapeR.range(1.0, 1.9),
        },
        relief: { hills: shapeR.range(0.2, 0.5), highlands: shapeR.range(0.5, 0.85), oceanDepth: 0.15, roughness: shapeR.range(1.0, 1.6) },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, shields: 0, activity: 0 },
        craters: {
          density: shapeR.range(0.14, 0.34), basins: shapeR.int(1, 4), mare: shapeR.range(0.12, 0.35),
          rays: shapeR.range(0.55, 1.0), degradation: shapeR.range(0.15, 0.4),
        },
        canyons: { strength: shapeR.range(0.35, 0.75), rifts: 2, depth: shapeR.range(0.8, 1.4), mesas: 0.85, terraces: 0.9, strata: 1.0 },
        dunes: { coverage: 0 }, saltFlats: { coverage: shapeR.range(0.2, 0.5) },
        glaciers: { amount: 0 }, atolls: { density: 0 },
        mountains: { height: shapeR.range(1.1, 1.6), erosion: shapeR.range(0.05, 0.25), sharpness: shapeR.range(0.8, 1.3) },
      },
      hydrology: { enabled: false },
      surface: {
        vegetation: 0, snow: tintR.range(0.08, 0.22), snowTemperature: -40, seaIce: 0, regolith: 0,
        rockiness: 1.5, metalness: tintR.range(0.5, 0.8), variation: tintR.range(1.4, 1.95),
        craterContrast: tintR.range(1.5, 2.0),
        palette: {
          regolith: hex(m.rock), highland: hex(m.light), mare: hex(m.dark), ejecta: hex(m.light),
          rock: hex(m.rock), rockDark: hex(m.dark), rockLight: hex(m.light), rockRed: hex(m.warm),
          basalt: hex(m.dark), scree: hex(m.rock), limestone: hex(m.light),
          soil: hex(m.rock), soilDark: hex(m.dark), laterite: hex(m.warm), mud: hex(m.dark),
          clay: hex(m.warm), dust: hex(m.light), gravel: hex(m.rock),
          sand: hex(m.rock), sandPale: hex(m.light), sandRed: hex(m.warm),
          salt: hex(m.light), saltDirty: hex(m.rock),
          snow: hex(m.light), snowDirty: hex(m.rock),
          strata1: hex(m.dark), strata2: hex(m.rock), strata3: hex(m.warm), strata4: hex(m.light),
          riverDry: hex(m.dark), riverBed: hex(m.rock), lakeBed: hex(m.dark),
        },
      },
      atmosphere: {
        preset: 'crystal', density: tintR.range(0.85, 1.0), haziness: tintR.range(0.5, 0.75), tint: [1.0, 0.88, 1.06],
        airglow: { color: hex(m.warm), strength: tintR.range(0.5, 0.85) },
      },
      clouds: {
        style: 'bands', coverage: tintR.range(0.05, 0.12), density: 0.55, cirrus: 0.8, streaks: 1.5, storminess: 1.2,
        color: hex('#eef2ee'), highColor: hex(m.light),
      },
      aurora: {
        intensity: tintR.range(0.55, 0.95), color: hex(m.rock), color2: hex(m.warm), color3: hex(m.dark),
      },
      night: { ambient: 0.75, lightning: 1.5, lightningColor: hex('#eef2ee') },
      rings: { enabled: false },
      shading: { relief: 1.7, detail: 1.5, terrainShadows: 1.0 },
      display: { exposure: 1.05 },
      sky: { tint: hex('#4A3A6A') },
      colorway: { provinces: 0.4 },
    });
    addFeature(spec, {
      name: 'facetGlints',
      facet: m.light, edge: '#f6f6f4',
      density: facetR.range(0.3, 0.75), freq: facetR.range(20, 52),
      sparkle: facetR.range(0.12, 0.3), seaRough: 0.6, metal: facetR.range(0.45, 0.75), mixBase: 0.65,
    });
  });
})();
