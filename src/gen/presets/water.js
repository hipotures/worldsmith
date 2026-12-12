// src/gen/presets/water.js — wet and fertile terrestrial worlds.
// Presets only set documented keys (docs/FEATURES.md + the terrain/render defaults), and colours go through
// WS.core.color.hex(). Terran deliberately has no overrides: it is the engine's Earth reference.
(function () {
  'use strict';
  const WS = window.WS;
  const hex = (h) => WS.core.color.hex(h);

  // ------------------------------------------------------------------------------------------------ ocean
  // Saturated cobalt water, tiny green islands, large white storm systems, clear blue limb.
  WS.gen.preset('ocean', (spec, rng) => {
    const coverage = rng.range(0.925, 0.945);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.008, 0.010),
        normalStrength: rng.range(0.9, 1.2),
        warp: rng.range(0.9, 1.3),
        continents: {
          count: rng.int(15, 20), size: rng.range(0.3, 0.4), fragmentation: rng.range(0.85, 1.0),
          coast: rng.range(1.1, 1.6), shelf: rng.range(0.045, 0.06),
          fraction: 1 - coverage - 0.004,
        },
        tectonics: {
          plates: rng.int(14, 22), mountains: rng.range(0.8, 1.1), trenches: rng.range(0.8, 1.1),
          rifts: rng.range(0.4, 0.7), ridges: rng.range(1.0, 1.3), oldOrogens: rng.range(0.7, 1.0),
          plateaus: rng.range(0.3, 0.6), transforms: rng.range(0.8, 1.2),
        },
        relief: {
          hills: rng.range(0.7, 1.0), highlands: rng.range(0.6, 0.9),
          oceanDepth: rng.range(0.55, 0.7), roughness: rng.range(0.8, 1.1),
        },
        mountains: { height: rng.range(0.8, 1.1), erosion: rng.range(1.0, 1.3), sharpness: rng.range(0.45, 0.65) },
        volcanoes: {
          arcs: rng.range(0.8, 1.2), hotspots: rng.int(8, 14), chains: rng.range(0.8, 1.2),
          count: 0, shields: 0, activity: rng.range(0.05, 0.12),
        },
        canyons: { strength: rng.range(0.05, 0.1) },
        dunes: { coverage: rng.range(0.08, 0.16) },
        saltFlats: { coverage: rng.range(0.06, 0.12) },
        glaciers: { amount: rng.range(0.8, 1.1) },
        atolls: { density: rng.range(0.25, 0.45) },
        islands: { density: rng.range(0.55, 0.8), archipelago: rng.range(0.25, 0.5) },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        optics: {
          absorb: [800, 60, 25], deep: [0.0015, 0.045, 0.26],
          wind: rng.range(12.0, 14.0), roughness: rng.range(1.42, 1.62),
        },
      },
      climate: {
        equatorTemp: rng.range(24, 27), poleTemp: rng.range(-16, -10),
        humidity: rng.range(0.72, 0.82), windStrength: rng.range(1.1, 1.4),
        itczWidth: rng.range(10, 14), noise: rng.range(3, 6),
      },
      hydrology: {
        rivers: { density: rng.range(0.5, 0.8), width: rng.range(0.8, 1.0) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(0.8, 1.0), snow: 1.0, seaIce: rng.range(0.8, 1.2),
        rockiness: rng.range(0.8, 1.1), variation: rng.range(0.9, 1.2),
        reefs: rng.range(1.0, 1.3), sediment: rng.range(0.7, 1.0),
        palette: {
          soil: hex('#6A7156'), soilDark: hex('#454C3A'), sand: hex('#D2C7A2'), sandPale: hex('#E2D9BA'),
          beach: hex('#E4D9B2'), grass: hex('#5C9450'), forest: hex('#347244'), forestTropical: hex('#3A8C4C'),
          rainforest: hex('#2C7246'), rock: hex('#686B5C'), rockDark: hex('#42463C'), rockLight: hex('#8C9080'),
          seabedShallow: hex('#8FBFA8'), seabedDeep: hex('#142A48'), reef: hex('#62C8B4'), sediment: hex('#8A9C78'),
          snow: hex('#F2F6F8'), seaIce: hex('#DCE8EE'), ice: hex('#C8DCE4'), iceBlue: hex('#86B8D0'),
        },
      },
      clouds: {
        coverage: rng.range(0.52, 0.58), density: rng.range(1.0, 1.15),
        cyclones: rng.range(1.1, 1.4), hurricanes: rng.int(2, 4), scale: rng.range(1.0, 1.3),
        stratocumulus: rng.range(1.2, 1.5), cumulus: rng.range(1.0, 1.4), cirrus: rng.range(0.6, 0.85),
        storminess: rng.range(1.1, 1.3),
        amount: 1.0, altitude: 0.0055, thickness: rng.range(0.0085, 0.01), drift: rng.range(0.0015, 0.0019),
      },
      atmosphere: {
        preset: 'ocean', density: rng.range(1.0, 1.1), haziness: rng.range(0.9, 1.05),
        tint: [0.94, 1.0, 1.08], height: rng.range(0.082, 0.088), aerial: rng.range(0.42, 0.5),
        airglow: { color: hex('#6FA890'), strength: rng.range(0.10, 0.16) },
      },
      night: { ambient: rng.range(0.95, 1.1), lightning: rng.range(1.1, 1.4), scatter: rng.range(0.25, 0.4) },
      aurora: { intensity: rng.range(0.25, 0.45), color: rng.pick([hex('#6FD8B8'), hex('#8CE0CC')]) },
      sky: {
        nebula: rng.range(0.05, 0.12), milkyWay: rng.range(0.18, 0.32), tint: hex('#FFE8D0'),
      },
    });
  });

  // ------------------------------------------------------------------------------------------ continental
  // Classic green and tan continents under a familiar blue limb.
  WS.gen.preset('continental', (spec, rng) => {
    const coverage = rng.range(0.64, 0.68);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.009, 0.011),
        normalStrength: rng.range(0.9, 1.15),
        warp: rng.range(0.9, 1.3),
        continents: {
          count: rng.int(6, 10), size: rng.range(0.9, 1.2), fragmentation: rng.range(0.45, 0.65),
          coast: rng.range(1.0, 1.4), shelf: rng.range(0.02, 0.035),
          fraction: 1 - coverage - 0.005,
        },
        tectonics: {
          plates: rng.int(12, 20), mountains: rng.range(0.9, 1.2), trenches: rng.range(0.8, 1.1),
          rifts: rng.range(0.6, 0.9), ridges: rng.range(0.9, 1.2), oldOrogens: rng.range(0.8, 1.1),
          plateaus: rng.range(0.4, 0.7), transforms: rng.range(0.8, 1.2),
        },
        relief: {
          hills: rng.range(0.9, 1.2), highlands: rng.range(0.8, 1.1),
          oceanDepth: rng.range(0.45, 0.6), roughness: rng.range(0.9, 1.2),
        },
        mountains: { height: rng.range(1.0, 1.25), erosion: rng.range(0.9, 1.2), sharpness: rng.range(0.5, 0.65) },
        volcanoes: {
          arcs: rng.range(0.9, 1.2), hotspots: rng.int(4, 8), chains: rng.range(0.8, 1.2),
          activity: rng.range(0.04, 0.1),
        },
        canyons: { strength: rng.range(0.08, 0.14) },
        dunes: { coverage: rng.range(0.42, 0.58) },
        saltFlats: { coverage: rng.range(0.3, 0.45) },
        glaciers: { amount: rng.range(0.9, 1.1) },
        atolls: { density: rng.range(0.3, 0.45) },
        islands: { density: rng.range(0.35, 0.55), archipelago: rng.range(0.1, 0.25) },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        optics: {
          absorb: [720, 120, 40], deep: [0.004, 0.06, 0.22],
          wind: rng.range(10.5, 12.5), roughness: rng.range(1.30, 1.50),
        },
      },
      climate: {
        equatorTemp: rng.range(28, 31), poleTemp: rng.range(-16, -10),
        humidity: rng.range(0.48, 0.6), windStrength: rng.range(1.0, 1.2),
        itczWidth: rng.range(10, 13), noise: rng.range(3, 6),
      },
      hydrology: {
        rivers: { density: rng.range(0.9, 1.2), width: rng.range(0.9, 1.1) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(0.65, 0.8), snow: 1.0, seaIce: rng.range(0.8, 1.0),
        rockiness: rng.range(0.9, 1.1), variation: rng.range(1.1, 1.4),
        reefs: rng.range(0.8, 1.1), sediment: rng.range(0.9, 1.2),
        palette: {
          soil: hex('#9A7A4E'), soilDark: hex('#65502F'), sand: hex('#CBA35A'), sandPale: hex('#E2CC96'),
          beach: hex('#EADFBE'), grass: hex('#78883E'), forest: hex('#3C7A32'), forestTropical: hex('#2E7838'),
          forestDry: hex('#8A8040'), savanna: hex('#C4A05E'), rock: hex('#867054'), rockDark: hex('#524432'),
          rockLight: hex('#A89276'), limestone: hex('#C6B894'), seabedShallow: hex('#BEC8A2'),
          seabedDeep: hex('#14284C'), reef: hex('#63A08C'), sediment: hex('#A39468'),
          snow: hex('#E9EEF2'), seaIce: hex('#D8E4EA'), ice: hex('#C6DCE4'),
        },
      },
      clouds: {
        coverage: rng.range(0.42, 0.5), density: rng.range(0.95, 1.1),
        cyclones: rng.range(0.9, 1.15), hurricanes: rng.int(1, 2), scale: rng.range(0.9, 1.15),
        stratocumulus: rng.range(1.0, 1.25), cumulus: rng.range(1.0, 1.2), cirrus: rng.range(0.7, 0.9),
        storminess: rng.range(0.9, 1.1),
        amount: 1.0, altitude: 0.0052, thickness: rng.range(0.008, 0.0095), drift: rng.range(0.0012, 0.0018),
      },
      atmosphere: {
        preset: 'earth', density: rng.range(0.98, 1.06), haziness: rng.range(0.95, 1.1),
        tint: [1.0, 1.0, 1.06], height: rng.range(0.078, 0.086), aerial: rng.range(0.54, 0.62),
        airglow: { color: hex('#6FA890'), strength: rng.range(0.10, 0.16) },
      },
      night: { ambient: rng.range(0.95, 1.05), lightning: rng.range(0.9, 1.1), scatter: rng.range(0.25, 0.4) },
      aurora: { intensity: rng.range(0.35, 0.5), color: hex('#6FD8B0') },
      sky: {
        nebula: rng.range(0.06, 0.13), milkyWay: rng.range(0.2, 0.38), tint: hex('#E8E8FF'),
      },
    });
  });

  // ------------------------------------------------------------------------------------------------ terran
  // Earth reference: the family defaults are the look. No overrides on purpose.
  WS.gen.preset('terran', (spec, rng) => {
  });

  // ---------------------------------------------------------------------------------------------- tropical
  // Jade rainforests, warm turquoise shelves, heavy cumulus.
  WS.gen.preset('tropical', (spec, rng) => {
    const coverage = rng.range(0.64, 0.68);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.009, 0.011),
        normalStrength: rng.range(1.0, 1.25),
        warp: rng.range(1.0, 1.4),
        continents: {
          count: rng.int(8, 12), size: rng.range(0.6, 0.8), fragmentation: rng.range(0.55, 0.75),
          coast: rng.range(1.2, 1.6), shelf: rng.range(0.07, 0.09),
          fraction: 1 - coverage - 0.005,
        },
        tectonics: {
          plates: rng.int(12, 20), mountains: rng.range(0.8, 1.1), trenches: rng.range(0.7, 1.0),
          rifts: rng.range(0.5, 0.8), ridges: rng.range(0.9, 1.2), oldOrogens: rng.range(0.7, 1.0),
          plateaus: rng.range(0.4, 0.7), transforms: rng.range(0.7, 1.1),
        },
        relief: {
          hills: rng.range(0.8, 1.1), highlands: rng.range(0.8, 1.1),
          oceanDepth: rng.range(0.45, 0.6), roughness: rng.range(0.9, 1.2),
        },
        mountains: { height: rng.range(0.9, 1.2), erosion: rng.range(1.2, 1.5), sharpness: rng.range(0.45, 0.6) },
        volcanoes: {
          arcs: rng.range(1.0, 1.4), hotspots: rng.int(8, 14), chains: rng.range(0.9, 1.3),
          activity: rng.range(0.05, 0.12),
        },
        canyons: { strength: rng.range(0.05, 0.1) },
        dunes: { coverage: rng.range(0.05, 0.12) },
        saltFlats: { coverage: rng.range(0.05, 0.12) },
        glaciers: { amount: 0.0 },
        atolls: { density: rng.range(0.45, 0.65) },
        islands: { density: rng.range(0.4, 0.7), archipelago: rng.range(0.2, 0.4) },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        optics: {
          absorb: [900, 18, 42], deep: [0.003, 0.16, 0.27],
          wind: rng.range(11.0, 13.0), roughness: rng.range(1.35, 1.55),
        },
      },
      climate: {
        equatorTemp: rng.range(29, 32), poleTemp: rng.range(2, 6),
        humidity: rng.range(0.85, 0.95), windStrength: rng.range(1.2, 1.5),
        itczWidth: rng.range(14, 18), noise: rng.range(4, 7),
      },
      hydrology: {
        rivers: { density: rng.range(1.3, 1.7), width: rng.range(1.0, 1.2) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(1.3, 1.5), snow: 0.0, seaIce: 0.0,
        rockiness: rng.range(0.7, 0.9), variation: rng.range(1.2, 1.5),
        reefs: rng.range(1.3, 1.5), sediment: rng.range(1.2, 1.6),
        palette: {
          soil: hex('#7A6840'), soilDark: hex('#49402A'), sand: hex('#D6C68E'), sandPale: hex('#E6DAB0'),
          beach: hex('#E6D6A0'), grass: hex('#4EA84A'), forest: hex('#1A7E50'), forestTropical: hex('#1E915C'),
          rainforest: hex('#176A44'), savanna: hex('#7BA84C'), wetland: hex('#2F6440'), carbonate: hex('#E8F2E2'),
          laterite: hex('#9A6440'), mud: hex('#705C3C'), clay: hex('#8A7A58'), shrub: hex('#5E7242'),
          steppe: hex('#A89060'), crop: hex('#8E8A4A'), stubble: hex('#B6A474'), dust: hex('#C2AE84'),
          rock: hex('#6A6048'), rockDark: hex('#40402A'), rockLight: hex('#8A8060'),
          seabedShallow: hex('#3AD2C0'), seabedDeep: hex('#0A6F8E'), reef: hex('#5FE0CC'), sediment: hex('#8FA860'),
          snow: hex('#EAF0F0'), seaIce: hex('#CFE8E8'), ice: hex('#B8DCE0'),
        },
      },
      clouds: {
        coverage: rng.range(0.42, 0.48), density: rng.range(1.05, 1.2),
        itcz: rng.range(1.6, 1.9), subtropics: rng.range(0.6, 0.8),
        cyclones: rng.range(0.9, 1.2), hurricanes: rng.int(2, 3), scale: rng.range(0.9, 1.2),
        stratocumulus: rng.range(1.0, 1.3), cumulus: rng.range(1.8, 2.2), cirrus: rng.range(0.4, 0.6),
        orography: rng.range(1.1, 1.4), storminess: rng.range(1.2, 1.4),
        amount: 1.1, altitude: 0.0054, thickness: rng.range(0.01, 0.0115), drift: rng.range(0.0014, 0.0019),
        color: hex('#FFFFFF'), highColor: hex('#F0FAF6'),
      },
      atmosphere: {
        preset: 'humid', density: rng.range(1.02, 1.1), haziness: rng.range(1.05, 1.25),
        tint: [0.82, 1.14, 1.1], rayleigh: { tau: [0.028, 0.105, 0.145] },
        aerosol: { albedo: [0.82, 0.97, 0.92] },
        height: rng.range(0.085, 0.093), aerial: rng.range(0.44, 0.5),
        airglow: { color: hex('#6FAE9E'), strength: rng.range(0.09, 0.15) },
      },
      night: { ambient: rng.range(0.95, 1.05), lightning: rng.range(1.2, 1.4), scatter: rng.range(0.25, 0.4) },
      aurora: { intensity: rng.range(0.2, 0.35), color: hex('#78D8B0') },
      sky: {
        nebula: rng.range(0.04, 0.1), milkyWay: rng.range(0.18, 0.3), tint: hex('#E8FFF2'),
      },
    });
  });

  // ------------------------------------------------------------------------------------------------ jungle
  // Mid-tone olive canopy, silty brown rivers, red laterite clearings, pale sand coasts, humid air.
  WS.gen.preset('jungle', (spec, rng) => {
    const coverage = rng.range(0.52, 0.56);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.009, 0.012),
        normalStrength: rng.range(1.0, 1.3),
        warp: rng.range(1.1, 1.5),
        continents: {
          count: rng.int(4, 7), size: rng.range(1.0, 1.35), fragmentation: rng.range(0.3, 0.5),
          coast: rng.range(1.0, 1.4), shelf: rng.range(0.025, 0.04),
          fraction: 1 - coverage - 0.005,
        },
        tectonics: {
          plates: rng.int(10, 18), mountains: rng.range(0.8, 1.1), trenches: rng.range(0.6, 0.9),
          rifts: rng.range(0.4, 0.7), ridges: rng.range(0.8, 1.1), oldOrogens: rng.range(0.7, 1.0),
          plateaus: rng.range(0.3, 0.6), transforms: rng.range(0.6, 1.0),
        },
        relief: {
          hills: rng.range(0.9, 1.2), highlands: rng.range(1.0, 1.3),
          oceanDepth: rng.range(0.45, 0.6), roughness: rng.range(0.9, 1.2),
        },
        mountains: { height: rng.range(1.0, 1.3), erosion: rng.range(1.4, 1.7), sharpness: rng.range(0.4, 0.55) },
        volcanoes: {
          arcs: rng.range(0.8, 1.2), hotspots: rng.int(3, 7), chains: rng.range(0.8, 1.2),
          activity: rng.range(0.06, 0.15),
        },
        canyons: { strength: rng.range(0.05, 0.1) },
        dunes: { coverage: 0.0 },
        saltFlats: { coverage: 0.0 },
        glaciers: { amount: 0.0 },
        atolls: { density: rng.range(0.1, 0.22) },
        islands: { density: rng.range(0.2, 0.4), archipelago: rng.range(0.1, 0.3) },
      },
      ocean: {
        // clear blue sea; river silt browns the coasts
        enabled: true, liquid: 'water', coverage,
        optics: {
          absorb: [620, 120, 40], deep: [0.003, 0.02, 0.075], sediment: hex('#90724B'),
          wind: rng.range(10.5, 12.5), roughness: rng.range(1.32, 1.52),
        },
      },
      climate: {
        equatorTemp: rng.range(30, 34), poleTemp: rng.range(10, 16),
        humidity: rng.range(0.92, 1.0), windStrength: rng.range(1.1, 1.4),
        itczWidth: rng.range(16, 22), noise: rng.range(4, 7),
      },
      hydrology: {
        rivers: { density: rng.range(1.6, 2.0), width: rng.range(1.1, 1.3) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(1.45, 1.5), snow: 0.0, seaIce: 0.0,
        rockiness: rng.range(0.32, 0.5), variation: rng.range(1.6, 1.9),
        reefs: rng.range(0.15, 0.35), sediment: rng.range(1.1, 1.5),
        // Rainforest seen from orbit: mid-tone olive canopy, silty brown rivers, red laterite clearings and pale
        // sand coasts.  Keep the greens muted and desaturated; the depth comes from value, not chroma.
        palette: {
          rainforest: hex('#27361E'), forestTropical: hex('#314124'), forest: hex('#364627'), forestDry: hex('#545231'),
          boreal: hex('#303C24'), wetland: hex('#414A2E'), moss: hex('#44522F'), shrub: hex('#515932'),
          grass: hex('#656A36'), savanna: hex('#75693E'),
          soil: hex('#55402A'), soilDark: hex('#322719'), laterite: hex('#885032'), mud: hex('#685237'),
          sand: hex('#AA9872'), beach: hex('#BBA984'), riverBed: hex('#785C3C'), lakeBed: hex('#483A26'),
          rock: hex('#5A5040'), rockDark: hex('#393328'), rockLight: hex('#7F7460'),
          seabedShallow: hex('#467266'), seabedDeep: hex('#112735'), reef: hex('#55755C'), sediment: hex('#90724B'),
        },
      },
      clouds: {
        coverage: rng.range(0.28, 0.36), density: rng.range(0.55, 0.72),
        itcz: rng.range(1.1, 1.4), subtropics: rng.range(0.4, 0.6),
        cyclones: rng.range(0.3, 0.5), hurricanes: 0, scale: rng.range(0.9, 1.15),
        stratocumulus: rng.range(1.4, 1.8), cumulus: rng.range(0.4, 0.6), cirrus: rng.range(0.7, 1.0),
        turbulence: rng.range(1.0, 1.3), storminess: rng.range(0.8, 1.1),
        amount: 0.85, altitude: 0.003, thickness: rng.range(0.004, 0.0052), drift: rng.range(0.0009, 0.0013),
      },
      atmosphere: {
        // humid, slightly milky air; the colour comes from the ground, not from a green sky
        preset: 'humid', density: rng.range(1.0, 1.08), haziness: rng.range(1.0, 1.18),
        tint: [0.97, 1.03, 1.0], height: rng.range(0.08, 0.09), aerial: rng.range(0.28, 0.36),
        airglow: { color: hex('#6FA890'), strength: rng.range(0.09, 0.14) },
      },
      night: { ambient: rng.range(0.75, 0.9), lightning: rng.range(1.0, 1.2), scatter: rng.range(0.25, 0.4) },
      aurora: { intensity: rng.range(0.25, 0.4), color: rng.pick([hex('#7CD89A'), hex('#9AD888')]) },
      sky: {
        nebula: rng.range(0.03, 0.07), milkyWay: rng.range(0.12, 0.24), tint: hex('#E8E0FF'),
      },
    });
  });

  // ------------------------------------------------------------------------------------------------- swamp
  // Murky olive lowlands, tea-brown water, flat grey-olive fog.
  WS.gen.preset('swamp', (spec, rng) => {
    const coverage = rng.range(0.46, 0.5);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.007, 0.009),
        normalStrength: rng.range(0.7, 0.9),
        warp: rng.range(0.8, 1.2),
        continents: {
          count: rng.int(5, 8), size: rng.range(0.9, 1.3), fragmentation: rng.range(0.35, 0.55),
          coast: rng.range(1.0, 1.3), shelf: rng.range(0.02, 0.035),
          fraction: 1 - coverage - 0.005,
        },
        tectonics: {
          plates: rng.int(8, 15), mountains: rng.range(0.25, 0.4), trenches: rng.range(0.3, 0.6),
          rifts: rng.range(0.3, 0.6), ridges: rng.range(0.5, 0.8), oldOrogens: rng.range(0.3, 0.6),
          plateaus: rng.range(0.2, 0.4), transforms: rng.range(0.4, 0.7),
        },
        relief: {
          hills: rng.range(0.2, 0.35), highlands: rng.range(0.2, 0.35),
          oceanDepth: rng.range(0.3, 0.45), roughness: rng.range(0.6, 0.9),
        },
        mountains: { height: rng.range(0.2, 0.35), erosion: rng.range(0.8, 1.2), sharpness: rng.range(0.35, 0.5) },
        volcanoes: {
          arcs: rng.range(0.4, 0.7), hotspots: rng.int(2, 5), chains: rng.range(0.5, 0.9),
          activity: rng.range(0.04, 0.1),
        },
        canyons: { strength: rng.range(0.04, 0.08) },
        dunes: { coverage: rng.range(0.02, 0.06) },
        saltFlats: { coverage: rng.range(0.05, 0.12) },
        glaciers: { amount: 0.0 },
        atolls: { density: rng.range(0.1, 0.25) },
        islands: { density: rng.range(0.25, 0.45), archipelago: rng.range(0.1, 0.3) },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        optics: {
          absorb: [110, 300, 700], deep: [0.065, 0.03, 0.008], sediment: hex('#433016'),
          wind: rng.range(9.0, 11.0), roughness: rng.range(1.30, 1.50),
        },
      },
      climate: {
        equatorTemp: rng.range(26, 30), poleTemp: rng.range(6, 12),
        humidity: rng.range(0.9, 1.0), windStrength: rng.range(0.7, 1.0),
        itczWidth: rng.range(12, 16), noise: rng.range(3, 6), lapseRate: rng.range(30, 36),
      },
      hydrology: {
        rivers: { density: rng.range(2.2, 2.6), width: rng.range(1.4, 1.6), depth: rng.range(0.8, 1.1) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(1.1, 1.3), snow: 0.0, seaIce: 0.0,
        rockiness: rng.range(0.42, 0.62), variation: rng.range(1.6, 1.9),
        reefs: rng.range(0.1, 0.25), sediment: rng.range(1.8, 2.4),
        // Olive and tea-brown, with enough value contrast to read as a living marsh instead of a grey disc.
        palette: {
          soil: hex('#645E2B'), soilDark: hex('#3A3618'), mud: hex('#45351B'), clay: hex('#857944'),
          sand: hex('#7C6F3A'), beach: hex('#8C7F4A'), grass: hex('#867E3E'), forest: hex('#445226'),
          forestDry: hex('#736934'), rainforest: hex('#405020'), savanna: hex('#757239'), shrub: hex('#636330'),
          wetland: hex('#666328'), moss: hex('#53602A'), rock: hex('#67673F'), rockDark: hex('#3D3C2A'),
          rockLight: hex('#868561'), seabedShallow: hex('#432E16'), seabedDeep: hex('#1E1508'),
          lakeBed: hex('#2A1D0B'), riverBed: hex('#433E1F'), sediment: hex('#433016'), reef: hex('#516025'),
          snow: hex('#DDE0D0'), seaIce: hex('#C8D0B8'), ice: hex('#B0C0A8'),
        },
      },
      clouds: {
        coverage: rng.range(0.42, 0.5), density: rng.range(1.05, 1.22),
        itcz: rng.range(0.7, 0.9), subtropics: rng.range(0.5, 0.7),
        cyclones: rng.range(0.3, 0.5), hurricanes: 0, scale: rng.range(0.9, 1.2),
        stratocumulus: rng.range(1.8, 2.0), cumulus: rng.range(0.6, 0.85), cirrus: rng.range(0.5, 0.75),
        turbulence: rng.range(0.7, 1.0), banding: rng.range(0.2, 0.35), storminess: rng.range(0.7, 0.9),
        amount: 0.95, altitude: 0.0038, thickness: rng.range(0.005, 0.0062), drift: rng.range(0.0006, 0.0009),
        color: hex('#B4E4A3'), highColor: hex('#B5BEA0'),
      },
      atmosphere: {
        preset: 'swamp', density: rng.range(1.0, 1.1), haziness: rng.range(1.15, 1.35),
        tint: [1.06, 1.03, 0.82], rayleigh: { tau: [0.040, 0.082, 0.135] },
        height: rng.range(0.09, 0.1), aerial: rng.range(0.52, 0.62),
        aerosol: { albedo: [0.72, 0.71, 0.58] },
        airglow: { color: hex('#8CC77F'), strength: rng.range(0.08, 0.13) },
      },
      night: { ambient: rng.range(0.7, 0.85), lightning: rng.range(1.1, 1.4), scatter: rng.range(0.2, 0.35) },
      aurora: { intensity: rng.range(0.15, 0.3), color: hex('#93EA8A') },
      sky: {
        nebula: rng.range(0.03, 0.07), milkyWay: rng.range(0.12, 0.25), tint: hex('#F0E8FF'),
      },
    });
  });

  // ------------------------------------------------------------------------------------------- archipelago
  // Bright aqua sea, countless sandy isles, volcanic arcs and scattered puffs.
  WS.gen.preset('archipelago', (spec, rng) => {
    const coverage = rng.range(0.8, 0.84);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.008, 0.011),
        normalStrength: rng.range(0.9, 1.2),
        warp: rng.range(1.1, 1.5),
        continents: {
          count: rng.int(14, 20), size: rng.range(0.38, 0.52), fragmentation: rng.range(0.85, 1.0),
          coast: rng.range(1.4, 1.9), shelf: rng.range(0.05, 0.07),
          fraction: 1 - coverage - 0.004,
        },
        tectonics: {
          plates: rng.int(20, 32), mountains: rng.range(0.8, 1.1), trenches: rng.range(0.9, 1.2),
          rifts: rng.range(0.5, 0.8), ridges: rng.range(1.0, 1.4), oldOrogens: rng.range(0.6, 0.9),
          plateaus: rng.range(0.2, 0.5), transforms: rng.range(0.9, 1.3),
        },
        relief: {
          hills: rng.range(0.7, 1.0), highlands: rng.range(0.6, 0.9),
          oceanDepth: rng.range(0.4, 0.55), roughness: rng.range(0.8, 1.1),
        },
        mountains: { height: rng.range(0.8, 1.1), erosion: rng.range(1.1, 1.4), sharpness: rng.range(0.45, 0.6) },
        volcanoes: {
          arcs: rng.range(1.2, 1.6), hotspots: rng.int(14, 19), chains: rng.range(1.1, 1.5),
          activity: rng.range(0.15, 0.25),
        },
        canyons: { strength: rng.range(0.04, 0.08) },
        dunes: { coverage: rng.range(0.03, 0.08) },
        saltFlats: { coverage: rng.range(0.05, 0.12) },
        glaciers: { amount: 0.0 },
        atolls: { density: rng.range(0.05, 0.15) },
        islands: { density: 1.0, archipelago: 1.0 },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        optics: {
          absorb: [420, 16, 40], deep: hex('#0E86B0'), sediment: hex('#A8C89C'),
          wind: rng.range(11.0, 13.0), roughness: rng.range(1.35, 1.55),
        },
      },
      climate: {
        equatorTemp: rng.range(26, 29), poleTemp: rng.range(0, 6),
        humidity: rng.range(0.8, 0.9), windStrength: rng.range(1.2, 1.5),
        itczWidth: rng.range(12, 16), noise: rng.range(3, 6),
      },
      hydrology: {
        rivers: { density: rng.range(0.8, 1.1), width: rng.range(0.8, 1.0) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(0.68, 0.85), snow: 0.0, seaIce: 0.0,
        rockiness: rng.range(0.65, 0.85), variation: rng.range(1.2, 1.5),
        reefs: rng.range(1.2, 1.4), sediment: rng.range(1.2, 1.6),
        palette: {
          soil: hex('#B89A62'), soilDark: hex('#7E6840'), sand: hex('#E8D49C'), sandPale: hex('#F2E6C2'),
          beach: hex('#F2E2AE'), grass: hex('#6A9A4E'), forest: hex('#468A4E'), forestTropical: hex('#3E884A'),
          rainforest: hex('#347444'), savanna: hex('#90B258'), rock: hex('#8A7A58'), rockDark: hex('#5A5040'),
          rockLight: hex('#B0A07C'), seabedShallow: hex('#35D8CC'), seabedDeep: hex('#0E86B0'),
          reef: hex('#3FD0C0'), sediment: hex('#A8C89C'), snow: hex('#EDF2F2'), seaIce: hex('#D8E8E8'),
          ice: hex('#C0DCE0'),
        },
      },
      clouds: {
        coverage: rng.range(0.24, 0.32), density: rng.range(0.95, 1.1),
        itcz: rng.range(1.0, 1.2), subtropics: rng.range(0.7, 0.9),
        cyclones: rng.range(0.5, 0.8), hurricanes: 0, scale: rng.range(0.65, 0.85),
        stratocumulus: rng.range(0.7, 0.9), cumulus: rng.range(1.6, 2.0), cirrus: rng.range(0.3, 0.5),
        storminess: rng.range(0.85, 1.05),
        amount: 0.95, altitude: 0.0054, thickness: rng.range(0.008, 0.0095), drift: rng.range(0.0014, 0.0019),
      },
      atmosphere: {
        preset: 'ocean', density: rng.range(1.0, 1.08), haziness: rng.range(0.9, 1.05),
        tint: [0.72, 1.18, 1.2], rayleigh: { tau: [0.026, 0.12, 0.19] },
        height: rng.range(0.08, 0.09), aerial: rng.range(0.4, 0.48),
        airglow: { color: hex('#6FB0A0'), strength: rng.range(0.09, 0.15) },
      },
      night: {
        ambient: rng.range(0.95, 1.05), lightning: rng.range(1.0, 1.2),
        glow: rng.range(1.0, 1.15), scatter: rng.range(0.2, 0.35),
      },
      aurora: { intensity: rng.range(0.25, 0.4), color: hex('#6FD8C8') },
      sky: {
        nebula: rng.range(0.05, 0.1), milkyWay: rng.range(0.2, 0.3), tint: hex('#FFE8D0'),
      },
    });
  });

  // ------------------------------------------------------------------------------------------------ pelagic
  // Indigo abyss, no land, planet-wide current swirls and giant cyclones.
  WS.gen.preset('pelagic', (spec, rng) => {
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.008, 0.011),
        normalStrength: rng.range(0.8, 1.1),
        warp: rng.range(1.1, 1.5),
        continents: {
          enabled: true, count: rng.int(3, 6), size: rng.range(1.0, 1.4),
          fragmentation: rng.range(0.5, 0.8), coast: rng.range(0.8, 1.2),
          shelf: rng.range(0.03, 0.05), fraction: 0,
        },
        tectonics: {
          plates: rng.int(10, 18), mountains: rng.range(0.2, 0.4), trenches: rng.range(1.0, 1.4),
          rifts: rng.range(0.1, 0.3), ridges: rng.range(1.4, 1.8), oldOrogens: rng.range(0.2, 0.5),
          plateaus: rng.range(0.1, 0.3), transforms: rng.range(0.5, 0.9),
        },
        relief: {
          hills: rng.range(0.4, 0.7), highlands: rng.range(0.3, 0.6),
          oceanDepth: rng.range(0.65, 0.8), roughness: rng.range(0.7, 1.0),
        },
        mountains: { height: rng.range(0.3, 0.6), erosion: rng.range(1.0, 1.3), sharpness: rng.range(0.3, 0.5) },
        volcanoes: {
          arcs: 0, hotspots: 0, chains: 0, count: 0, shields: 0, activity: 0,
        },
        canyons: { strength: 0.05, rifts: 0 },
        dunes: { coverage: 0.0 },
        saltFlats: { coverage: 0.0 },
        glaciers: { amount: 0.2 },
        atolls: { density: 0.0 },
        islands: { density: 0.0, archipelago: 0.0 },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage: 1.0,
        optics: {
          absorb: [720, 110, 30], deep: [0.0025, 0.011, 0.11],
          plankton: rng.range(5.5, 7.2), planktonColor: hex('#3A7448'),
          wind: rng.range(13.0, 15.0), roughness: rng.range(1.50, 1.75),
        },
      },
      climate: {
        equatorTemp: rng.range(22, 26), poleTemp: rng.range(-14, -8),
        humidity: rng.range(0.8, 0.9), windStrength: rng.range(1.4, 1.8),
        itczWidth: rng.range(10, 14), noise: rng.range(3, 6),
      },
      hydrology: {
        rivers: { density: 0.2, width: 0.8 },
        lakes: { enabled: false, polar: 0 },
      },
      surface: {
        vegetation: 0.0, snow: 0.0, seaIce: rng.range(0.3, 0.6),
        rockiness: rng.range(0.2, 0.4), variation: rng.range(1.0, 1.3),
        reefs: rng.range(0.1, 0.2), sediment: rng.range(0.3, 0.6), volcanicColor: rng.range(0.3, 0.6),
        palette: {
          soil: hex('#1A3028'), soilDark: hex('#0E1E18'), sand: hex('#3A5A50'), beach: hex('#5A7A68'),
          grass: hex('#1F5A3A'), forest: hex('#1A4A32'), forestTropical: hex('#1E5A40'),
          rainforest: hex('#143A2A'), shrub: hex('#7A8A2A'), rock: hex('#2A3A48'), rockDark: hex('#16222C'),
          rockLight: hex('#4A5A68'), seabedShallow: hex('#1546A0'), seabedDeep: hex('#081B5C'),
          lakeBed: hex('#061018'), reef: hex('#7A8A2A'), sediment: hex('#1F5A3A'),
          snow: hex('#E8F2F4'), seaIce: hex('#C8DCE4'), ice: hex('#A8C8D8'),
        },
      },
      clouds: {
        coverage: rng.range(0.44, 0.5), density: rng.range(1.1, 1.25),
        itcz: rng.range(0.9, 1.2), subtropics: rng.range(0.5, 0.8),
        cyclones: rng.range(2.0, 2.2), hurricanes: rng.int(3, 4), scale: rng.range(1.5, 1.8),
        stratocumulus: rng.range(1.3, 1.6), cumulus: rng.range(1.1, 1.3), cirrus: rng.range(0.7, 0.9),
        turbulence: rng.range(1.3, 1.7), banding: rng.range(0.2, 0.4), storminess: rng.range(1.3, 1.6),
        amount: 1.1, altitude: 0.0065, thickness: rng.range(0.0095, 0.011), drift: rng.range(0.0016, 0.0019),
        color: hex('#E6E4F4'), highColor: hex('#D4CFEA'),
      },
      atmosphere: {
        preset: 'ocean', density: rng.range(1.05, 1.15), haziness: rng.range(1.0, 1.2),
        tint: [0.86, 0.82, 1.20], rayleigh: { tau: [0.042, 0.08, 0.24] },
        height: rng.range(0.086, 0.095), aerial: rng.range(0.52, 0.6),
        airglow: { color: hex('#6C8CC8'), strength: rng.range(0.14, 0.22) },
      },
      night: { ambient: rng.range(0.95, 1.1), lightning: rng.range(1.3, 1.6), scatter: rng.range(0.2, 0.35) },
      aurora: { intensity: rng.range(0.3, 0.5), color: rng.pick([hex('#6A9AC8'), hex('#8AB0D0')]) },
      sky: {
        nebula: rng.range(0.05, 0.12), milkyWay: rng.range(0.2, 0.3), tint: hex('#FFE0F0'),
      },
    });
  });

  // ------------------------------------------------------------------------------------------------- forest
  // Rich greens with autumn orange-red regions, mirror lakes, winter caps.
  WS.gen.preset('forest', (spec, rng) => {
    const coverage = rng.range(0.22, 0.27);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.009, 0.011),
        normalStrength: rng.range(0.9, 1.2),
        warp: rng.range(0.9, 1.3),
        continents: {
          count: rng.int(5, 8), size: rng.range(1.05, 1.35), fragmentation: rng.range(0.4, 0.6),
          coast: rng.range(1.0, 1.4), shelf: rng.range(0.03, 0.045),
          fraction: 1 - coverage - 0.005,
        },
        tectonics: {
          plates: rng.int(12, 20), mountains: rng.range(1.1, 1.4), trenches: rng.range(0.7, 1.0),
          rifts: rng.range(0.5, 0.8), ridges: rng.range(0.8, 1.1), oldOrogens: rng.range(1.0, 1.3),
          plateaus: rng.range(0.5, 0.8), transforms: rng.range(0.8, 1.1),
        },
        relief: {
          hills: rng.range(1.0, 1.3), highlands: rng.range(1.0, 1.3),
          oceanDepth: rng.range(0.45, 0.6), roughness: rng.range(0.9, 1.2),
        },
        mountains: { height: rng.range(1.0, 1.3), erosion: rng.range(1.2, 1.5), sharpness: rng.range(0.5, 0.65) },
        volcanoes: {
          arcs: rng.range(0.9, 1.2), hotspots: rng.int(4, 9), chains: rng.range(0.8, 1.2),
          activity: rng.range(0.05, 0.12),
        },
        canyons: { strength: rng.range(0.08, 0.14) },
        dunes: { coverage: rng.range(0.08, 0.16) },
        saltFlats: { coverage: rng.range(0.1, 0.18) },
        glaciers: { amount: rng.range(0.7, 0.9) },
        atolls: { density: rng.range(0.25, 0.4) },
        islands: { density: rng.range(0.25, 0.45), archipelago: rng.range(0.1, 0.3) },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        optics: {
          absorb: [700, 110, 40], deep: [0.002, 0.024, 0.06],
          wind: rng.range(10.5, 12.5), roughness: rng.range(1.32, 1.52),
        },
      },
      climate: {
        equatorTemp: rng.range(16, 20), poleTemp: rng.range(-14, -8),
        humidity: rng.range(0.52, 0.66), windStrength: rng.range(1.0, 1.3),
        itczWidth: rng.range(9, 12), noise: rng.range(3, 6),
      },
      hydrology: {
        rivers: { density: rng.range(1.1, 1.4), width: rng.range(0.9, 1.1) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(1.4, 1.5), snow: rng.range(0.45, 0.65), snowTemperature: rng.range(-12, -4),
        seaIce: rng.range(0.7, 0.95), rockiness: rng.range(0.8, 1.0), variation: rng.range(1.8, 2.0),
        reefs: rng.range(0.8, 1.1), sediment: rng.range(1.0, 1.4),
        palette: {
          soil: hex('#5E4C34'), soilDark: hex('#3E3222'), sand: hex('#C0A878'), beach: hex('#D8C8A8'),
          grass: hex('#547C32'), forest: hex('#2F6A2C'), forestTropical: hex('#2E6A34'),
          forestDry: hex('#A85C2A'), boreal: hex('#234F30'), savanna: hex('#A8582C'), shrub: hex('#8A4026'),
          steppe: hex('#98562E'), laterite: hex('#945834'), rock: hex('#6E6452'), rockDark: hex('#484032'),
          rockLight: hex('#918672'), seabedShallow: hex('#2E6E86'), seabedDeep: hex('#0E2A44'),
          reef: hex('#5A8E9A'), sediment: hex('#8A7A50'), snow: hex('#EDF2F4'), seaIce: hex('#D8E6EC'),
          ice: hex('#C0D8E4'),
        },
      },
      clouds: {
        coverage: rng.range(0.38, 0.46), density: rng.range(1.0, 1.1),
        itcz: rng.range(0.9, 1.1), subtropics: rng.range(0.6, 0.9),
        cyclones: rng.range(1.0, 1.2), hurricanes: rng.int(0, 1), scale: rng.range(0.9, 1.15),
        stratocumulus: rng.range(1.1, 1.4), cumulus: rng.range(0.9, 1.1), cirrus: rng.range(0.8, 1.0),
        streaks: rng.range(1.1, 1.4), storminess: rng.range(0.9, 1.1),
        amount: 1.0, altitude: 0.0052, thickness: rng.range(0.0085, 0.01), drift: rng.range(0.0012, 0.0018),
      },
      atmosphere: {
        preset: 'earth', density: rng.range(1.0, 1.08), haziness: rng.range(0.95, 1.1),
        tint: [0.86, 1.06, 1.0], rayleigh: { tau: [0.042, 0.1, 0.16] },
        height: rng.range(0.08, 0.087), aerial: rng.range(0.48, 0.56),
        airglow: { color: hex('#6FA890'), strength: rng.range(0.10, 0.16) },
      },
      night: { ambient: rng.range(0.9, 1.0), lightning: rng.range(0.8, 1.0), scatter: rng.range(0.25, 0.4) },
      aurora: { intensity: rng.range(0.3, 0.45), color: hex('#6FD8B0') },
      sky: {
        nebula: rng.range(0.05, 0.1), milkyWay: rng.range(0.2, 0.3), tint: hex('#F0E8FF'),
      },
    });
  });

  // -------------------------------------------------------------------------------------------------- atoll
  // Pale turquoise lagoons, white ring reefs, bright carbonate shallows.
  WS.gen.preset('atoll', (spec, rng) => {
    const coverage = rng.range(0.88, 0.91);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.007, 0.009),
        normalStrength: rng.range(0.7, 0.9),
        warp: rng.range(0.9, 1.3),
        continents: {
          count: rng.int(14, 18), size: rng.range(0.34, 0.42), fragmentation: rng.range(0.95, 1.0),
          coast: rng.range(1.5, 2.0), shelf: 0.08,
          fraction: 1 - coverage - 0.003,
        },
        tectonics: {
          plates: rng.int(18, 30), mountains: rng.range(0.4, 0.7), trenches: rng.range(0.6, 0.9),
          rifts: rng.range(0.2, 0.5), ridges: rng.range(1.0, 1.4), oldOrogens: rng.range(0.4, 0.7),
          plateaus: rng.range(0.1, 0.3), transforms: rng.range(0.6, 1.0),
        },
        relief: {
          hills: rng.range(0.5, 0.8), highlands: rng.range(0.4, 0.7),
          oceanDepth: rng.range(0.12, 0.20), roughness: rng.range(0.6, 0.9),
        },
        mountains: { height: rng.range(0.5, 0.8), erosion: rng.range(1.2, 1.5), sharpness: rng.range(0.3, 0.45) },
        volcanoes: {
          arcs: rng.range(1.2, 1.6), hotspots: rng.int(17, 20), chains: rng.range(1.2, 1.5),
          activity: rng.range(0.08, 0.15),
        },
        canyons: { strength: rng.range(0.03, 0.07) },
        dunes: { coverage: rng.range(0.02, 0.06) },
        saltFlats: { coverage: rng.range(0.08, 0.15) },
        glaciers: { amount: 0.0 },
        atolls: { density: 1.0 },
        islands: { density: rng.range(0.9, 1.0), archipelago: rng.range(0.9, 1.0) },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        // keep red light alive across the very shallow shelves so the lagoon floor reads pale turquoise
        optics: {
          absorb: [60, 9, 14], deep: hex('#0C6FA6'), sediment: hex('#E0F4E8'),
          wind: rng.range(10.0, 12.0), roughness: rng.range(1.35, 1.55),
        },
      },
      climate: {
        equatorTemp: rng.range(27, 30), poleTemp: rng.range(2, 8),
        humidity: rng.range(0.78, 0.88), windStrength: rng.range(1.2, 1.6),
        itczWidth: rng.range(12, 16), noise: rng.range(3, 6),
      },
      hydrology: {
        rivers: { density: rng.range(0.6, 0.9), width: rng.range(0.7, 0.9) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(0.35, 0.55), snow: 0.0, seaIce: 0.0,
        rockiness: rng.range(0.9, 1.2), variation: rng.range(1.4, 1.7),
        reefs: 1.5, sediment: rng.range(1.4, 1.8),
        palette: {
          soil: hex('#C8BC94'), soilDark: hex('#948864'), sand: hex('#F5E6C2'), sandPale: hex('#FFFDF2'),
          beach: hex('#F7EED4'), carbonate: hex('#FFFDF6'), grass: hex('#5AA858'), forest: hex('#357F46'),
          forestTropical: hex('#4A9E56'), rainforest: hex('#357F46'), savanna: hex('#D2D69A'),
          rock: hex('#C0B494'), rockDark: hex('#948864'), rockLight: hex('#F2ECD8'), limestone: hex('#F2E8D0'),
          seabedShallow: hex('#5CF0DE'), seabedDeep: hex('#0C6FA6'), reef: hex('#F5E6C2'),
          sediment: hex('#E0F4E8'), snow: hex('#F4F8F8'), seaIce: hex('#DCEBEC'), ice: hex('#C8E8E8'),
        },
      },
      clouds: {
        coverage: rng.range(0.08, 0.13), density: rng.range(0.9, 1.0),
        itcz: rng.range(0.7, 0.9), subtropics: rng.range(0.8, 1.0),
        cyclones: rng.range(0.3, 0.5), hurricanes: 0, scale: rng.range(0.7, 0.9),
        stratocumulus: rng.range(0.9, 1.1), cumulus: rng.range(1.2, 1.4), cirrus: rng.range(0.25, 0.4),
        storminess: rng.range(0.5, 0.7),
        amount: 0.78, altitude: 0.005, thickness: rng.range(0.007, 0.0085), drift: rng.range(0.0012, 0.0017),
      },
      atmosphere: {
        preset: 'ocean', density: rng.range(0.98, 1.05), haziness: rng.range(0.85, 1.0),
        tint: [0.85, 1.08, 1.2], rayleigh: { tau: [0.03, 0.13, 0.195] },
        height: rng.range(0.078, 0.085), aerial: rng.range(0.36, 0.44),
        airglow: { color: hex('#6FB8B0'), strength: rng.range(0.09, 0.15) },
      },
      night: { ambient: rng.range(1.0, 1.1), lightning: rng.range(0.8, 1.0), scatter: rng.range(0.25, 0.4) },
      aurora: { intensity: rng.range(0.2, 0.35), color: hex('#6FD8D0') },
      sky: {
        nebula: rng.range(0.04, 0.09), milkyWay: rng.range(0.18, 0.3), tint: hex('#FFE8D0'),
      },
    });
  });

  // ---------------------------------------------------------------------------------------------- gaia-world
  // Luminous lime and emerald land, blossom-magenta accents, gold light, soft auroras.
  WS.gen.preset('gaia-world', (spec, rng) => {
    const coverage = rng.range(0.6, 0.64);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.009, 0.011),
        normalStrength: rng.range(0.9, 1.15),
        warp: rng.range(1.0, 1.4),
        continents: {
          count: rng.int(6, 9), size: rng.range(0.9, 1.2), fragmentation: rng.range(0.45, 0.65),
          coast: rng.range(1.1, 1.5), shelf: rng.range(0.03, 0.045),
          fraction: 1 - coverage - 0.005,
        },
        tectonics: {
          plates: rng.int(12, 20), mountains: rng.range(0.8, 1.1), trenches: rng.range(0.7, 1.0),
          rifts: rng.range(0.5, 0.8), ridges: rng.range(0.9, 1.2), oldOrogens: rng.range(0.7, 1.0),
          plateaus: rng.range(0.4, 0.7), transforms: rng.range(0.8, 1.1),
        },
        relief: {
          hills: rng.range(0.8, 1.1), highlands: rng.range(0.7, 1.0),
          oceanDepth: rng.range(0.45, 0.6), roughness: rng.range(0.8, 1.1),
        },
        mountains: { height: rng.range(0.8, 1.1), erosion: rng.range(1.0, 1.3), sharpness: rng.range(0.45, 0.6) },
        volcanoes: {
          arcs: rng.range(0.8, 1.1), hotspots: rng.int(5, 10), chains: rng.range(0.8, 1.2),
          activity: rng.range(0.04, 0.1),
        },
        canyons: { strength: rng.range(0.04, 0.09) },
        dunes: { coverage: rng.range(0.04, 0.1) },
        saltFlats: { coverage: rng.range(0.04, 0.1) },
        glaciers: { amount: rng.range(0.4, 0.6) },
        atolls: { density: rng.range(0.45, 0.65) },
        islands: { density: rng.range(0.35, 0.6), archipelago: rng.range(0.2, 0.4) },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        optics: {
          absorb: [380, 26, 18], deep: [0.002, 0.13, 0.56],
          wind: rng.range(10.5, 12.5), roughness: rng.range(1.32, 1.52),
        },
      },
      climate: {
        equatorTemp: rng.range(23, 27), poleTemp: rng.range(2, 8),
        humidity: rng.range(0.68, 0.82), windStrength: rng.range(1.0, 1.3),
        itczWidth: rng.range(13, 17), noise: rng.range(3, 6),
      },
      hydrology: {
        rivers: { density: rng.range(1.0, 1.3), width: rng.range(0.9, 1.1) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(1.45, 1.6), snow: rng.range(0.5, 0.7), snowTemperature: rng.range(-8, -2),
        seaIce: rng.range(0.3, 0.5), rockiness: rng.range(0.6, 0.8), variation: rng.range(1.7, 2.0),
        reefs: rng.range(1.2, 1.5), sediment: rng.range(0.9, 1.3),
        civilization: rng.range(0.06, 0.12), urbanisation: rng.range(0.2, 0.35), roads: rng.range(0.2, 0.35),
        lightColor: hex('#FFD27A'),
        palette: {
          soil: hex('#8A7A50'), soilDark: hex('#5A4A30'), sand: hex('#ECD8A0'), beach: hex('#FAEAC8'),
          grass: hex('#5CB048'), forest: hex('#269A5E'), forestTropical: hex('#209466'),
          rainforest: hex('#229C6A'), savanna: hex('#B87A48'), shrub: hex('#A86A42'), steppe: hex('#C0A070'),
          crop: hex('#B88A52'), moss: hex('#5CB04A'), rock: hex('#7A8A60'), rockDark: hex('#4A5A3A'),
          rockLight: hex('#A8B890'), seabedShallow: hex('#32C8D8'), seabedDeep: hex('#0C63C8'),
          reef: hex('#62D8C8'), sediment: hex('#C8B070'), snow: hex('#F8F6F0'), seaIce: hex('#E0F0F0'),
          ice: hex('#C8E8F0'), urban: hex('#C8A878'),
        },
      },
      clouds: {
        coverage: rng.range(0.3, 0.38), density: rng.range(0.95, 1.1),
        itcz: rng.range(1.1, 1.4), subtropics: rng.range(0.7, 0.9),
        cyclones: rng.range(0.8, 1.1), hurricanes: rng.int(0, 1), scale: rng.range(0.9, 1.2),
        stratocumulus: rng.range(0.9, 1.2), cumulus: rng.range(1.1, 1.3), cirrus: rng.range(0.7, 0.9),
        storminess: rng.range(0.9, 1.1),
        amount: 0.95, altitude: 0.0055, thickness: rng.range(0.0085, 0.01), drift: rng.range(0.0012, 0.0017),
        color: hex('#FFF6E0'), highColor: hex('#FFE4BC'),
      },
      atmosphere: {
        preset: 'gaia', density: rng.range(1.0, 1.08), haziness: rng.range(0.85, 1.0),
        tint: [1.10, 1.02, 0.96], rayleigh: { tau: [0.035, 0.085, 0.2] },
        aerosol: { tau: 0.045, albedo: [0.94, 0.82, 0.68] },
        height: rng.range(0.082, 0.09), aerial: rng.range(0.42, 0.5),
        airglow: { color: hex('#D8B878'), strength: rng.range(0.18, 0.28) },
      },
      night: {
        ambient: rng.range(1.0, 1.15), lights: rng.range(1.05, 1.2),
        lightning: rng.range(0.7, 0.9), scatter: rng.range(0.3, 0.45),
      },
      aurora: {
        intensity: rng.range(0.45, 0.65),
        color: hex('#74E0A0'), color2: hex('#E8C080'), color3: hex('#D8F0E0'),
        width: rng.range(0.9, 1.2), speed: rng.range(0.9, 1.25),
      },
      sky: {
        nebula: rng.range(0.07, 0.13), milkyWay: rng.range(0.22, 0.35), tint: hex('#FFF0D8'),
      },
    });
  });

  // -------------------------------------------------------------------------------------------- super-earth
  // Steel-teal shallow seas, ochre flat islands, thick milky air, dense banded cloud.
  WS.gen.preset('super-earth', (spec, rng) => {
    const coverage = rng.range(0.73, 0.78);
    WS.gen.deepMerge(spec, {
      terrain: {
        heightScale: rng.range(0.005, 0.0062),
        normalStrength: rng.range(0.6, 0.8),
        warp: rng.range(0.8, 1.2),
        continents: {
          count: rng.int(10, 15), size: rng.range(0.55, 0.78), fragmentation: rng.range(0.68, 0.85),
          coast: rng.range(1.1, 1.5), shelf: rng.range(0.068, 0.08),
          fraction: 1 - coverage - 0.005,
        },
        tectonics: {
          plates: rng.int(10, 16), mountains: rng.range(0.6, 0.9), trenches: rng.range(0.6, 0.9),
          rifts: rng.range(0.3, 0.6), ridges: rng.range(0.8, 1.1), oldOrogens: rng.range(0.6, 0.9),
          plateaus: rng.range(0.2, 0.4), transforms: rng.range(0.7, 1.0),
        },
        relief: {
          hills: rng.range(0.25, 0.4), highlands: rng.range(0.25, 0.45),
          oceanDepth: rng.range(0.28, 0.38), roughness: rng.range(0.65, 0.85),
        },
        mountains: { height: rng.range(0.3, 0.5), erosion: rng.range(1.0, 1.2), sharpness: rng.range(0.3, 0.45) },
        volcanoes: {
          arcs: rng.range(0.8, 1.1), hotspots: rng.int(6, 12), chains: rng.range(0.8, 1.2),
          activity: rng.range(0.06, 0.12),
        },
        canyons: { strength: rng.range(0.06, 0.12) },
        dunes: { coverage: rng.range(0.14, 0.24) },
        saltFlats: { coverage: rng.range(0.18, 0.28) },
        glaciers: { amount: rng.range(0.15, 0.35) },
        atolls: { density: rng.range(0.2, 0.4) },
        islands: { density: rng.range(0.6, 0.85), archipelago: rng.range(0.35, 0.55) },
      },
      ocean: {
        enabled: true, liquid: 'water', coverage,
        // steel-teal shelves: enough red survives the shallow water to keep the floor visible, deep water stays dark
        optics: {
          absorb: [240, 70, 65], deep: hex('#1C5A68'), sediment: hex('#6E7450'),
          wind: rng.range(12.0, 14.0), roughness: rng.range(1.45, 1.68),
        },
      },
      climate: {
        equatorTemp: rng.range(22, 26), poleTemp: rng.range(-4, 2),
        humidity: rng.range(0.68, 0.78), windStrength: rng.range(1.3, 1.7),
        itczWidth: rng.range(11, 15), noise: rng.range(3, 6), lapseRate: rng.range(30, 34),
      },
      hydrology: {
        rivers: { density: rng.range(1.2, 1.5), width: rng.range(1.0, 1.2) },
        lakes: { enabled: true, polar: 0 },
      },
      surface: {
        vegetation: rng.range(0.28, 0.42), snow: rng.range(0.12, 0.26), snowTemperature: rng.range(-22, -14),
        seaIce: rng.range(0.15, 0.3), rockiness: rng.range(1.1, 1.4), variation: rng.range(1.0, 1.3),
        reefs: rng.range(0.5, 0.8), sediment: rng.range(0.45, 0.75),
        palette: {
          soil: hex('#A8863A'), soilDark: hex('#6A5220'), sand: hex('#BE9A44'), sandPale: hex('#D6BC74'),
          beach: hex('#C4AC5E'), grass: hex('#747434'), forest: hex('#4E6834'), forestTropical: hex('#446638'),
          forestDry: hex('#A07C32'), shrub: hex('#6E6630'), steppe: hex('#A07C34'), savanna: hex('#A88638'),
          rock: hex('#5E5038'), rockDark: hex('#2A2620'), rockLight: hex('#8A7A58'),
          basalt: hex('#24221E'), volcanicRock: hex('#201E1B'),
          strata1: hex('#4A3A24'), strata2: hex('#7A5E38'), strata3: hex('#624C30'), strata4: hex('#A88C5E'),
          seabedShallow: hex('#4C9C9A'), seabedDeep: hex('#1C5A68'), reef: hex('#5A9A90'),
          sediment: hex('#6E7450'), snow: hex('#D8DCD4'), seaIce: hex('#C4D0CC'), ice: hex('#AEC4C0'),
        },
      },
      clouds: {
        coverage: rng.range(0.5, 0.58), density: rng.range(1.15, 1.35),
        itcz: rng.range(1.0, 1.3), subtropics: rng.range(0.6, 0.9),
        cyclones: rng.range(1.1, 1.4), hurricanes: rng.int(1, 3), scale: rng.range(1.1, 1.3),
        stratocumulus: rng.range(1.3, 1.6), cumulus: rng.range(1.0, 1.3), cirrus: rng.range(0.9, 1.15),
        streaks: rng.range(1.25, 1.55), banding: rng.range(0.85, 1.0), storminess: rng.range(1.2, 1.4),
        amount: 1.05, altitude: 0.006, thickness: rng.range(0.0085, 0.0095), drift: rng.range(0.0013, 0.0018),
        color: hex('#E8F4F8'), highColor: hex('#F4FAFC'),
      },
      atmosphere: {
        preset: 'super-earth', density: rng.range(1.05, 1.15), haziness: rng.range(1.05, 1.2),
        tint: [0.94, 1.0, 1.02], rayleigh: { tau: [0.07, 0.145, 0.30], H: 0.0085 },
        aerosol: { tau: 0.08, albedo: [0.68, 0.74, 0.73], H: 0.0045 },
        height: rng.range(0.095, 0.115), aerial: rng.range(0.46, 0.54),
        airglow: { color: hex('#7AA8A0'), strength: rng.range(0.08, 0.14) },
      },
      night: { ambient: rng.range(1.0, 1.1), lightning: rng.range(1.0, 1.3), scatter: rng.range(0.25, 0.4) },
      aurora: { intensity: rng.range(0.3, 0.45), color: hex('#7CC8FF'), color2: hex('#C0E8FF'), color3: hex('#8A9CFF') },
      sky: {
        nebula: rng.range(0.04, 0.09), milkyWay: rng.range(0.18, 0.3), tint: hex('#F0E8FF'),
      },
    });
  });
})();
