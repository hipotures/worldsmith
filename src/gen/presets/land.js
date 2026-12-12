// src/gen/presets/land.js — the eleven dry / temperate land types.
// Identity is fixed per type (sea level, landforms, palette, clouds, air, night, sky); secondary values move with
// the seed.  Colour targets follow docs/COLOR-BIBLE.md; all colours are authored with WS.core.color.hex.
(function () {
  'use strict';
  const WS = window.WS;
  const C = WS.core.color;
  const hex = WS.core.color.hex;

  /** overwrite palette entries (linear RGB) */
  const pal = (spec, colours) => Object.assign(spec.surface.palette, colours);
  /** deep-water / sediment reflectance: an authored hue scaled to a physical albedo */
  const refl = (colour, k) => C.scale(hex(colour), k);

  // ---------------------------------------------------------------------------------------------------- desert
  // Bright orange-gold sand seas, almost no water: the rare basins below the datum hold pale brine.
  WS.gen.preset('desert', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.008;
    t.normalStrength = 0.9;
    t.warp = rng.range(1.1, 1.7);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(4, 7), size: rng.range(0.9, 1.15),
      fragmentation: rng.range(0.35, 0.55), coast: rng.range(0.9, 1.4), shelf: rng.range(0.012, 0.024), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(11, 17), mountains: rng.range(0.7, 1.0), trenches: 0.6,
      rifts: rng.range(0.3, 0.6), ridges: 0.6, oldOrogens: rng.range(0.8, 1.2),
      plateaus: rng.range(0.4, 0.7), transforms: rng.range(0.6, 1.0),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.55, 0.85), highlands: rng.range(0.7, 1.0), oceanDepth: 0.16,
      dichotomy: 0, polarBias: 0, roughness: rng.range(0.9, 1.3),
    });
    Object.assign(t.mountains, { height: rng.range(0.7, 1.0), erosion: rng.range(1.0, 1.4), sharpness: rng.range(0.4, 0.6) });
    Object.assign(t.volcanoes, {
      arcs: 0.3, hotspots: rng.int(1, 4), chains: 0.6, count: rng.int(0, 8),
      size: 0.8, height: 0.7, shields: 0, activity: 0.02,
    });
    Object.assign(t.craters, { density: 0.02, maxRadius: 0.04, basins: 0, mare: 0, rays: 0, degradation: 0.85, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: rng.range(0.25, 0.4), rifts: rng.int(0, 2), depth: 0.8,
      mesas: rng.range(0.1, 0.3), terraces: 0.15, strata: 0.15,
    });
    Object.assign(t.dunes, {
      coverage: rng.range(0.35, 0.55), scale: rng.range(1.0, 1.5), height: rng.range(0.9, 1.3),
      type: rng.pick(['transverse', 'linear', 'barchan']), global: 0,
    });
    t.saltFlats.coverage = rng.range(0.12, 0.2);
    t.glaciers.amount = 0;
    t.glaciers.fjords = 0;
    t.atolls.density = 0;
    t.islands.density = 0;
    t.islands.archipelago = 0;

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.002, 0.006), liquid: 'brine', waves: 0.5, foam: 0.05,
      optics: {
        deep: refl('#5A6350', 0.16), sediment: refl('#B89A70', 0.2),
        absorb: [260, 280, 300], plankton: 0,
      },
    });
    Object.assign(spec.climate, {
      equatorTemp: rng.range(40, 45), poleTemp: rng.range(3, 8), lapseRate: 36,
      humidity: rng.range(0.05, 0.1), windStrength: rng.range(1.2, 1.7),
      itczWidth: rng.range(4, 7), orographic: 1.2, noise: rng.range(6, 9),
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 10, strength: 0.8, thermal: 2, talus: 12, deposition: 0.25, uplift: 0.9 },
      rivers: { enabled: true, density: rng.range(0.7, 1.1), width: 0.8, depth: 0.6, liquid: false },
      lakes: { enabled: false, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: 0.02, snow: 0.05, snowTemperature: -30, seaIce: 0, rockiness: 1.0,
      variation: 1.45, reefs: 0, sediment: 0.3, volcanicColor: 0.7, lavaGlow: 0.3,
      craterContrast: 0.2, darkTerrain: rng.range(0.03, 0.06), civilization: 0,
    });
    pal(spec, {
      sand: hex('#E39A3B'), sandPale: hex('#F2C57C'), sandRed: hex('#A85A24'),
      soil: hex('#C97E33'), soilDark: hex('#7A3F18'), dust: hex('#D9A055'), gravel: hex('#A8703E'),
      laterite: hex('#9E5020'), clay: hex('#B87A3A'),
      rock: hex('#8A5228'), rockRed: hex('#A85A24'), rockDark: hex('#543016'), rockLight: hex('#C08A50'),
      limestone: hex('#C9A268'), scree: hex('#9A6A3E'), basalt: hex('#4A2A18'),
      strata1: hex('#8F4E1E'), strata2: hex('#C97E33'), strata3: hex('#A85A24'), strata4: hex('#F2C57C'),
      shrub: hex('#8F7A45'), grassDry: hex('#B08A4A'),
      beach: hex('#E0B46A'), riverDry: hex('#9A5F30'), riverBed: hex('#7A4A26'),
      lakeBed: hex('#4F6A5A'), seabedShallow: hex('#7C8F80'), sediment: hex('#B89A70'),
      salt: hex('#E6CFA4'), saltDirty: hex('#BD9E72'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.1, 0.18), density: rng.range(0.7, 0.9), style: 'dust',
      itcz: 0.5, subtropics: 0.3, cyclones: 0.3, hurricanes: 0,
      stratocumulus: 0.3, cumulus: 0.8, cirrus: rng.range(0.4, 0.6), streaks: 1.2,
      turbulence: 0.7, orography: 0.8, banding: 0, storminess: rng.range(0.4, 0.7), scale: rng.range(0.8, 1.2),
      amount: 0.9, opacity: 0.9, altitude: 0.0062, thickness: 0.0075,
      color: hex('#F0DDBB'), highColor: hex('#E8CFA8'), drift: rng.range(0.0011, 0.0018), eddy: 1.0, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'desert', density: rng.range(0.9, 1.0), haziness: rng.range(1.0, 1.2), tint: hex('#F2B98A'),
      airglow: { color: hex('#FFD8A0'), strength: 0.22 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(1.0, 1.2), pulse: 0,
      lightning: 0.8, lightningColor: hex('#E0E8FF'), scatter: 0.18,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.08, 0.18), color: hex('#66FF9A'), color2: hex('#D86070'), color3: hex('#8A5CFF'),
      latitude: rng.range(70, 78), tilt: rng.range(7, 14), width: rng.range(0.8, 1.1), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.05, 0.14);
    spec.sky.milkyWay = rng.range(0.16, 0.3);
    spec.sky.tint = hex('#A9C6E8');
    spec.display.exposure = 1.06;
  });

  // ------------------------------------------------------------------------------------------------------ arid
  // Dusty rose-brown scrubland: flat-topped mesas, olive scrub along the wadis, rare pale brine pans.
  WS.gen.preset('arid', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.012;
    t.normalStrength = 1.5;
    t.warp = rng.range(1.2, 1.8);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(5, 8), size: rng.range(0.85, 1.1),
      fragmentation: rng.range(0.45, 0.65), coast: rng.range(1.0, 1.5), shelf: rng.range(0.015, 0.03), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(12, 19), mountains: rng.range(0.8, 1.1), trenches: 0.7,
      rifts: rng.range(0.8, 1.3), ridges: 0.7, oldOrogens: rng.range(1.0, 1.4),
      plateaus: rng.range(1.1, 1.4), transforms: rng.range(0.8, 1.2),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.8, 1.1), highlands: rng.range(1.0, 1.4), oceanDepth: 0.18,
      dichotomy: 0, polarBias: 0, roughness: rng.range(1.1, 1.5),
    });
    Object.assign(t.mountains, { height: rng.range(0.9, 1.2), erosion: rng.range(1.1, 1.4), sharpness: rng.range(0.45, 0.6) });
    Object.assign(t.volcanoes, {
      arcs: 0.4, hotspots: rng.int(2, 5), chains: 0.6, count: rng.int(0, 10),
      size: 0.8, height: 0.8, shields: rng.int(0, 1), activity: 0.03,
    });
    Object.assign(t.craters, { density: 0.03, maxRadius: 0.04, basins: 0, mare: 0, rays: 0, degradation: 0.85, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: 0.35, rifts: rng.int(1, 3), depth: 0.9,
      mesas: rng.range(0.8, 1.0), terraces: 0.35, strata: 0.6,
    });
    Object.assign(t.dunes, {
      coverage: rng.range(0.18, 0.3), scale: rng.range(0.8, 1.2), height: 0.8,
      type: rng.pick(['linear', 'barchan', 'star']), global: 0,
    });
    t.saltFlats.coverage = rng.range(0.2, 0.3);
    t.glaciers.amount = 0;
    t.glaciers.fjords = 0;
    t.atolls.density = 0.05;

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.002, 0.006), liquid: 'brine', waves: 0.6, foam: 0.1,
      optics: {
        deep: refl('#525C4C', 0.18), sediment: refl('#8A7358', 0.2),
        absorb: [260, 280, 300], plankton: 0,
      },
    });
    Object.assign(spec.climate, {
      equatorTemp: rng.range(29, 34), poleTemp: rng.range(-4, 1), lapseRate: 36,
      humidity: rng.range(0.12, 0.2), windStrength: rng.range(1.1, 1.5),
      itczWidth: rng.range(6, 9), orographic: 1.4, noise: 7,
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 12, strength: 0.9, thermal: 3, talus: 13, deposition: 0.3, uplift: 1.0 },
      rivers: { enabled: true, density: rng.range(0.3, 0.5), width: 0.7, depth: 0.7, liquid: true },
      lakes: { enabled: false, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: rng.range(0.3, 0.45), snow: rng.range(0.02, 0.05), snowTemperature: rng.range(-18, -14),
      seaIce: 0, rockiness: 0.9, variation: 1.5, reefs: 0, sediment: 0.35,
      volcanicColor: 0.7, lavaGlow: 0.4, craterContrast: 0.2, darkTerrain: rng.range(0.05, 0.1), civilization: 0,
    });
    pal(spec, {
      soil: hex('#A8664A'), soilDark: hex('#7E4634'), sand: hex('#C99A72'), sandPale: hex('#DBB894'),
      sandRed: hex('#9E5A3E'), laterite: hex('#8C4A32'), clay: hex('#B98A6A'), dust: hex('#C9A080'),
      gravel: hex('#9A7A66'), rock: hex('#8A5A48'), rockRed: hex('#A8664A'), rockDark: hex('#5C3A30'),
      limestone: hex('#C9A88C'), rockLight: hex('#B08870'), scree: hex('#A07860'), basalt: hex('#4A3028'),
      strata1: hex('#8A4E3A'), strata2: hex('#C99A72'), strata3: hex('#7C5A48'), strata4: hex('#D8C0A0'),
      shrub: hex('#7C7A45'), grassDry: hex('#9A8A55'), steppe: hex('#8C7A50'), mud: hex('#8A7058'),
      beach: hex('#C99A72'), riverBed: hex('#8A6A50'), riverDry: hex('#BCA084'),
      lakeBed: hex('#4F6A5A'), seabedShallow: hex('#7A8570'), sediment: hex('#8A7358'), salt: hex('#D8C8B0'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.15, 0.22), density: rng.range(0.8, 0.95), style: 'dust',
      itcz: 0.6, subtropics: 0.4, cyclones: 0.4, hurricanes: 0,
      stratocumulus: 0.3, cumulus: 0.9, cirrus: rng.range(0.55, 0.8), streaks: 1.3,
      turbulence: 0.8, orography: 1.0, banding: 0, storminess: 0.5, scale: 1.0,
      amount: 0.9, opacity: 0.9, altitude: 0.006, thickness: 0.0078,
      color: hex('#DEC6A8'), highColor: hex('#D0B090'), drift: rng.range(0.0011, 0.0018), eddy: 1.0, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'desert', density: rng.range(0.92, 1.0), haziness: rng.range(1.0, 1.2), tint: hex('#D8B0BC'),
      airglow: { color: hex('#E8B8C8'), strength: 0.24 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(1.0, 1.15), pulse: 0,
      lightning: 0.7, lightningColor: hex('#E0E8FF'), scatter: 0.2,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.15, 0.28), color: hex('#6CFFA8'), color2: hex('#D8607A'), color3: hex('#8A5CFF'),
      latitude: rng.range(70, 77), tilt: rng.range(7, 14), width: rng.range(0.8, 1.1), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.05, 0.16);
    spec.sky.milkyWay = rng.range(0.2, 0.36);
    spec.sky.tint = hex('#9FC9C4');
    spec.display.exposure = 1.06;
  });

  // -------------------------------------------------------------------------------------------------- savannah
  // Straw-gold grassland over laterite, dark olive tree belts, blue-green seas and towering white cumulus.
  WS.gen.preset('savannah', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.007;
    t.normalStrength = 0.8;
    t.warp = rng.range(1.0, 1.6);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(4, 7), size: rng.range(0.9, 1.1),
      fragmentation: rng.range(0.5, 0.7), coast: rng.range(1.0, 1.4), shelf: rng.range(0.02, 0.035), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(12, 18), mountains: rng.range(0.4, 0.7), trenches: 0.5,
      rifts: rng.range(0.5, 0.9), ridges: 0.8, oldOrogens: rng.range(1.0, 1.3),
      plateaus: rng.range(0.6, 0.9), transforms: 0.7,
    });
    Object.assign(t.relief, {
      hills: rng.range(0.55, 0.8), highlands: rng.range(0.5, 0.75), oceanDepth: 0.4,
      dichotomy: 0, polarBias: 0, roughness: rng.range(0.8, 1.1),
    });
    Object.assign(t.mountains, { height: rng.range(0.55, 0.8), erosion: rng.range(1.2, 1.5), sharpness: rng.range(0.35, 0.5) });
    Object.assign(t.volcanoes, {
      arcs: 0.3, hotspots: rng.int(2, 5), chains: 0.5, count: rng.int(0, 6),
      size: 0.9, height: 0.8, shields: rng.int(0, 1), activity: 0.02,
    });
    Object.assign(t.craters, { density: 0.02, maxRadius: 0.04, basins: 0, mare: 0, rays: 0, degradation: 0.9, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: rng.range(0.15, 0.25), rifts: rng.int(1, 2), depth: 0.7,
      mesas: 0.2, terraces: 0.2, strata: 0.2,
    });
    Object.assign(t.dunes, {
      coverage: rng.range(0.08, 0.18), scale: rng.range(0.7, 0.9), height: 0.6,
      type: rng.pick(['linear', 'barchan']), global: 0,
    });
    t.saltFlats.coverage = rng.range(0.1, 0.18);
    t.glaciers.amount = 0;
    t.glaciers.fjords = 0;
    t.atolls.density = rng.range(0.02, 0.06);
    t.islands.density = 0.04;

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.004, 0.012), liquid: 'water', waves: 0.8, foam: 0.5,
      optics: {
        deep: refl('#1E6F78', 0.22), sediment: refl('#B58448', 0.18),
        absorb: [820, 105, 135], plankton: 0.1,
      },
    });
    // Pathworks of gold, olive and red read as bands rather than isolated patches.
    spec.colorway = { provinces: 0.6 };
    Object.assign(spec.climate, {
      equatorTemp: rng.range(30, 34), poleTemp: rng.range(3, 7), lapseRate: 36,
      humidity: rng.range(0.30, 0.38), windStrength: rng.range(1.2, 1.6),
      itczWidth: rng.range(11, 14), orographic: 1.4, noise: 6,
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 14, strength: 1.0, thermal: 3, talus: 14, deposition: 0.35, uplift: 1.0 },
      rivers: { enabled: true, density: rng.range(0.9, 1.3), width: 1.0, depth: 1.0, liquid: true },
      lakes: { enabled: true, polar: 0, minCells: 24 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: rng.range(0.68, 0.82), snow: 0.01, snowTemperature: -30, seaIce: 0, rockiness: 0.35,
      variation: 1.8, reefs: 0.4, sediment: 0.6, volcanicColor: 0.6, lavaGlow: 0.3,
      craterContrast: 0.2, darkTerrain: 0.05, civilization: 0,
    });
    pal(spec, {
      grass: hex('#D2AE45'), grassDry: hex('#DCB84E'), savanna: hex('#8F9A2E'),
      forest: hex('#526224'), forestDry: hex('#647228'), shrub: hex('#7A822A'), steppe: hex('#B8903A'),
      soil: hex('#B5622C'), laterite: hex('#B5622C'), soilDark: hex('#85401C'), mud: hex('#7A4828'),
      sand: hex('#CC9C4A'), sandPale: hex('#DFBE72'), dust: hex('#C49A54'),
      rock: hex('#8A6242'), rockRed: hex('#A6542E'), limestone: hex('#C9B080'),
      beach: hex('#E0C484'), riverBed: hex('#8A7648'), seabedShallow: hex('#4FB0A8'), reef: hex('#3F9E96'),
      lakeBed: hex('#1E6F78'), salt: hex('#E2D4B4'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.32, 0.38), density: rng.range(1.0, 1.2), style: 'water',
      itcz: rng.range(1.6, 2.0), subtropics: 0.7, cyclones: rng.range(0.25, 0.45), hurricanes: rng.int(1, 2),
      stratocumulus: 0.7, cumulus: rng.range(1.5, 1.9), cirrus: rng.range(0.35, 0.55), streaks: 1.0,
      turbulence: 1.1, orography: 1.0, banding: 0.15, storminess: rng.range(1.1, 1.4), scale: rng.range(1.0, 1.3),
      amount: 1.05, opacity: 1.0, altitude: 0.0055, thickness: 0.011,
      color: hex('#F4F7F6'), highColor: hex('#E8EFF2'), drift: rng.range(0.0012, 0.0019), eddy: 1.1, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'savannah', density: rng.range(1.0, 1.08), haziness: rng.range(0.95, 1.15), tint: hex('#8CC6F0'),
      airglow: { color: hex('#A8FFC0'), strength: 0.3 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(0.9, 1.0), pulse: 0,
      lightning: 1.3, lightningColor: hex('#CFE0FF'), scatter: 0.25,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.3, 0.45), color: hex('#5CFF8A'), color2: hex('#D8305C'), color3: hex('#8A5CFF'),
      latitude: rng.range(69, 76), tilt: rng.range(7, 15), width: rng.range(0.9, 1.2), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.06, 0.18);
    spec.sky.milkyWay = rng.range(0.2, 0.4);
    spec.sky.tint = hex('#A8BFE0');
    spec.display.exposure = 1.12;
  });

  // ------------------------------------------------------------------------------------------------------- dune
  // Hyper-arid erg world: 100% land under continent-spanning burnt-orange dune trains, ochre dust storms.
  WS.gen.preset('dune', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.006;
    t.normalStrength = 0.7;
    t.warp = rng.range(1.4, 2.0);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(1, 3), size: rng.range(1.2, 1.5),
      fragmentation: rng.range(0.2, 0.4), coast: rng.range(0.6, 0.9), shelf: rng.range(0.008, 0.015),
      fraction: rng.range(0.75, 0.9),
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(8, 14), mountains: rng.range(0.5, 0.8), trenches: 0.3,
      rifts: rng.range(0.3, 0.6), ridges: 0.4, oldOrogens: rng.range(0.6, 0.9),
      plateaus: rng.range(0.3, 0.5), transforms: rng.range(0.5, 0.8),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.4, 0.7), highlands: rng.range(0.5, 0.8), oceanDepth: 0.12,
      dichotomy: 0, polarBias: 0, roughness: rng.range(1.2, 1.6),
    });
    Object.assign(t.mountains, { height: rng.range(0.5, 0.8), erosion: rng.range(0.8, 1.0), sharpness: rng.range(0.35, 0.5) });
    Object.assign(t.volcanoes, {
      arcs: 0.2, hotspots: rng.int(1, 3), chains: 0.4, count: rng.int(0, 5),
      size: 0.8, height: 0.7, shields: 0, activity: 0.02,
    });
    Object.assign(t.craters, { density: 0.02, maxRadius: 0.05, basins: 0, mare: 0, rays: 0, degradation: 0.9, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: 0.18, rifts: rng.int(1, 2), depth: 0.6,
      mesas: 0.2, terraces: 0.1, strata: 0.1,
    });
    Object.assign(t.dunes, {
      coverage: rng.range(0.9, 1.0), scale: rng.range(1.2, 1.8), height: rng.range(1.3, 1.8),
      type: rng.pick(['transverse', 'linear', 'star']), global: rng.range(0.3, 0.5),
    });
    t.saltFlats.coverage = rng.range(0.02, 0.05);
    t.glaciers.amount = 0;
    t.glaciers.fjords = 0;
    t.atolls.density = 0;
    t.islands.density = 0;
    t.islands.archipelago = 0;
    t.features = (t.features || []).concat([
      { name: 'landDuneLee', strength: 1.0, freq: 22, scale: 1.0, shadow: '#5E1C0C' },
    ]);
    // Keep the auto-added province patches strong even though this type has its own plugin.
    spec.colorway = { provinces: 0.4 };

    spec.ocean.enabled = false;
    Object.assign(spec.climate, {
      equatorTemp: rng.range(38, 45), poleTemp: rng.range(8, 14), lapseRate: 36,
      humidity: rng.range(0.03, 0.07), windStrength: rng.range(1.8, 2.0),
      itczWidth: rng.range(4, 6), orographic: 0.8, noise: rng.range(8, 10),
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 8, strength: 0.6, thermal: 2, talus: 10, deposition: 0.2, uplift: 0.8 },
      rivers: { enabled: true, density: rng.range(0.5, 0.9), width: 0.7, depth: 0.5, liquid: false },
      lakes: { enabled: false, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: 0, snow: 0, snowTemperature: -40, seaIce: 0, rockiness: 1.2,
      variation: 1.5, reefs: 0, sediment: 0.3, volcanicColor: 0.8, lavaGlow: 0.3,
      craterContrast: 0.15, darkTerrain: rng.range(0.4, 0.6), civilization: 0,
    });
    pal(spec, {
      sand: hex('#D2601E'), sandPale: hex('#F08A2C'), sandRed: hex('#7A2A12'),
      soil: hex('#B4501C'), soilDark: hex('#6E2610'), dust: hex('#E0854A'), laterite: hex('#8C3A16'),
      clay: hex('#C06A30'), gravel: hex('#9A4A20'),
      rock: hex('#8A3A1C'), rockRed: hex('#A04420'), rockDark: hex('#4E1A0C'), basalt: hex('#7A2A12'),
      strata1: hex('#7A2A12'), strata2: hex('#D2601E'), strata3: hex('#9C3E18'), strata4: hex('#F0A050'),
      beach: hex('#D9803A'), riverDry: hex('#B85A28'), salt: hex('#E8C49A'), saltDirty: hex('#C09A70'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.14, 0.22), density: rng.range(0.7, 0.9), style: 'dust',
      itcz: 0.4, subtropics: 0.2, cyclones: rng.range(0.6, 1.0), hurricanes: 0,
      stratocumulus: 0.2, cumulus: 0.7, cirrus: rng.range(0.3, 0.5), streaks: 1.6,
      turbulence: 1.0, orography: 0.7, banding: 0.2, storminess: rng.range(0.8, 1.1), scale: rng.range(1.2, 1.6),
      amount: 0.9, opacity: 0.95, altitude: 0.008, thickness: 0.009,
      color: hex('#E0A860'), highColor: hex('#D09050'), drift: rng.range(0.0013, 0.0019), eddy: 1.2, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'desert', density: rng.range(0.95, 1.05), haziness: rng.range(0.85, 1.0), tint: hex('#FFB894'),
      aerial: 0.45, airglow: { color: hex('#FFB070'), strength: 0.18 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(1.0, 1.15), pulse: 0,
      lightning: 1.0, lightningColor: hex('#FFD8A8'), scatter: 0.3,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.05, 0.12), color: hex('#6CFFA8'), color2: hex('#D8605A'), color3: hex('#8A5CFF'),
      latitude: rng.range(71, 78), tilt: rng.range(7, 14), width: rng.range(0.8, 1.1), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.05, 0.14);
    spec.sky.milkyWay = rng.range(0.16, 0.3);
    spec.sky.tint = hex('#9DB8D8');
    spec.display.exposure = 0.96;
  });

  // --------------------------------------------------------------------------------------------------- badlands
  // Brick-red, maroon and cream strata exposed on every escarpment; dry playas and almost no cloud.
  WS.gen.preset('badlands', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.011;
    t.normalStrength = 1.8;
    t.warp = rng.range(1.0, 1.5);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(3, 6), size: rng.range(0.9, 1.2),
      fragmentation: rng.range(0.5, 0.7), coast: rng.range(0.8, 1.1), shelf: rng.range(0.01, 0.02),
      fraction: rng.range(0.6, 0.7),
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(10, 16), mountains: rng.range(0.7, 1.0), trenches: 0.5,
      rifts: rng.range(1.2, 1.8), ridges: 0.5, oldOrogens: rng.range(1.0, 1.4),
      plateaus: rng.range(1.0, 1.4), transforms: rng.range(1.0, 1.4),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.8, 1.1), highlands: rng.range(1.2, 1.5), oceanDepth: 0.16,
      dichotomy: 0, polarBias: 0, roughness: rng.range(1.2, 1.6),
    });
    Object.assign(t.mountains, { height: rng.range(0.9, 1.2), erosion: rng.range(1.3, 1.6), sharpness: rng.range(0.55, 0.7) });
    Object.assign(t.volcanoes, {
      arcs: 0.4, hotspots: rng.int(1, 4), chains: 0.5, count: rng.int(0, 8),
      size: 0.8, height: 0.8, shields: 0, activity: 0.02,
    });
    Object.assign(t.craters, { density: 0.06, maxRadius: 0.05, basins: 0, mare: 0, rays: 0.1, degradation: 0.8, depth: 0.8 });
    Object.assign(t.canyons, {
      strength: rng.range(0.7, 0.9), rifts: rng.int(3, 5), depth: rng.range(1.1, 1.5),
      mesas: rng.range(0.95, 1.0), terraces: rng.range(0.75, 0.9), strata: 1.0,
    });
    Object.assign(t.dunes, {
      coverage: rng.range(0.12, 0.22), scale: rng.range(0.8, 1.1), height: 0.7,
      type: rng.pick(['linear', 'barchan']), global: 0,
    });
    t.saltFlats.coverage = rng.range(0.35, 0.55);
    t.glaciers.amount = 0;
    t.glaciers.fjords = 0;
    t.atolls.density = 0;
    t.features = (t.features || []).concat([
      { name: 'landStrataBands', strength: 0.95, freq: 18, slant: 1.1 },
    ]);
    // Keep the auto-added province patches strong even though this type has its own plugin.
    spec.colorway = { provinces: 0.4 };

    spec.ocean.enabled = false;
    Object.assign(spec.climate, {
      equatorTemp: rng.range(30, 37), poleTemp: rng.range(-2, 4), lapseRate: 36,
      humidity: rng.range(0.07, 0.12), windStrength: rng.range(1.5, 1.9),
      itczWidth: rng.range(5, 7), orographic: 1.3, noise: 7,
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 12, strength: 0.9, thermal: 3, talus: 12, deposition: 0.25, uplift: 1.0 },
      rivers: { enabled: true, density: rng.range(0.6, 1.0), width: 0.8, depth: 0.6, liquid: false },
      lakes: { enabled: false, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: 0.02, snow: 0.03, snowTemperature: -25, seaIce: 0, rockiness: 1.6,
      variation: 1.7, reefs: 0, sediment: 0.4, volcanicColor: 0.6, lavaGlow: 0.3,
      craterContrast: 0.3, darkTerrain: 0.35, civilization: 0,
    });
    pal(spec, {
      soil: hex('#B2391F'), soilDark: hex('#5E1F22'), laterite: hex('#9A2E1A'), clay: hex('#C86A4A'),
      sand: hex('#D89A6A'), sandRed: hex('#B2391F'), sandPale: hex('#E8CDA4'), dust: hex('#C25A38'),
      gravel: hex('#A05A40'), rock: hex('#8A2E1E'), rockRed: hex('#B2391F'), rockDark: hex('#4A181C'),
      limestone: hex('#E8CDA4'), scree: hex('#9A5A44'), basalt: hex('#5E1F22'),
      strata1: hex('#B2391F'), strata2: hex('#E8CDA4'), strata3: hex('#5E1F22'), strata4: hex('#C86A4A'),
      beach: hex('#D8B090'), riverDry: hex('#C08A70'), salt: hex('#EFE2CE'), saltDirty: hex('#D8C4A8'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.04, 0.08), density: rng.range(0.6, 0.8), style: 'dust',
      itcz: 0.2, subtropics: 0.2, cyclones: 0.2, hurricanes: 0,
      stratocumulus: 0.1, cumulus: 0.4, cirrus: rng.range(0.2, 0.35), streaks: 1.0,
      turbulence: 0.6, orography: 0.5, banding: 0, storminess: 0.3, scale: 0.9,
      amount: 0.8, opacity: 0.8, altitude: 0.006, thickness: 0.0075,
      color: hex('#D8B8A0'), highColor: hex('#C8A890'), drift: rng.range(0.0011, 0.0017), eddy: 0.9, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'desert', density: rng.range(0.9, 0.98), haziness: rng.range(0.85, 1.0), tint: hex('#FFD6C4'),
      aerial: 0.5, airglow: { color: hex('#FFB0B8'), strength: 0.2 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(0.9, 1.05), pulse: 0,
      lightning: 0.4, lightningColor: hex('#E0D8FF'), scatter: 0.15,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.1, 0.2), color: hex('#66FF9A'), color2: hex('#D86080'), color3: hex('#8A5CFF'),
      latitude: rng.range(70, 77), tilt: rng.range(7, 14), width: rng.range(0.8, 1.1), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.05, 0.14);
    spec.sky.milkyWay = rng.range(0.16, 0.32);
    spec.sky.tint = hex('#A6CFD6');
    spec.display.exposure = 0.98;
  });

  // -------------------------------------------------------------------------------------------------- salt-flat
  // Blinding white evaporite crust, blush pans and a few aqua brine pools; the brightest land type.
  WS.gen.preset('salt-flat', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.005;
    t.normalStrength = 0.7;
    t.warp = rng.range(0.8, 1.3);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(4, 7), size: rng.range(1.0, 1.2),
      fragmentation: rng.range(0.35, 0.55), coast: rng.range(0.8, 1.2), shelf: rng.range(0.015, 0.03), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(10, 16), mountains: rng.range(0.2, 0.4), trenches: 0.3,
      rifts: rng.range(0.3, 0.6), ridges: 0.5, oldOrogens: rng.range(0.5, 0.8),
      plateaus: rng.range(0.3, 0.6), transforms: rng.range(0.5, 0.8),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.25, 0.45), highlands: rng.range(0.25, 0.45), oceanDepth: 0.12,
      dichotomy: 0, polarBias: 0, roughness: rng.range(0.5, 0.8),
    });
    Object.assign(t.mountains, { height: rng.range(0.25, 0.45), erosion: rng.range(1.2, 1.5), sharpness: rng.range(0.3, 0.45) });
    Object.assign(t.volcanoes, {
      arcs: 0.2, hotspots: rng.int(1, 3), chains: 0.3, count: rng.int(0, 4),
      size: 0.8, height: 0.7, shields: 0, activity: 0.02,
    });
    Object.assign(t.craters, { density: 0.02, maxRadius: 0.04, basins: 0, mare: 0, rays: 0.05, degradation: 0.9, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: rng.range(0.1, 0.18), rifts: rng.int(0, 2), depth: 0.6,
      mesas: 0.2, terraces: 0.3, strata: 0.3,
    });
    Object.assign(t.dunes, {
      coverage: rng.range(0.08, 0.16), scale: rng.range(0.7, 0.9), height: 0.5,
      type: rng.pick(['linear', 'barchan']), global: 0,
    });
    t.saltFlats.coverage = rng.range(0.8, 0.95);
    t.glaciers.amount = 0;
    t.glaciers.fjords = 0;
    t.atolls.density = 0;
    t.islands.density = 0;
    t.features = (t.features || []).concat([
      { name: 'landBrinePools', strength: 1.0, freq: 8 },
    ]);
    // Keep the auto-added province patches strong even though this type has its own plugin.
    spec.colorway = { provinces: 0.4 };

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.002, 0.006), liquid: 'brine', waves: 0.3, foam: 0.05,
      optics: {
        deep: refl('#8FCFC6', 0.22), sediment: refl('#DCA8A4', 0.3),
        absorb: [300, 280, 260], plankton: 0.05, planktonColor: refl('#E78AA0', 0.2), wind: 3.5,
      },
    });
    Object.assign(spec.climate, {
      equatorTemp: rng.range(35, 40), poleTemp: rng.range(0, 6), lapseRate: 36,
      humidity: rng.range(0.05, 0.1), windStrength: rng.range(1.2, 1.6),
      itczWidth: rng.range(4, 6), orographic: 0.9, noise: 8,
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 10, strength: 0.7, thermal: 2, talus: 11, deposition: 0.2, uplift: 0.8 },
      rivers: { enabled: true, density: rng.range(0.3, 0.5), width: 0.6, depth: 0.5, liquid: false },
      lakes: { enabled: false, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: 0.01, snow: 0.04, snowTemperature: -30, seaIce: 0, rockiness: 0.25,
      variation: 1.1, reefs: 0, sediment: 0.5, volcanicColor: 0.2, lavaGlow: 0.2,
      craterContrast: 0.1, darkTerrain: 0, civilization: 0,
    });
    pal(spec, {
      salt: hex('#F7F3EA'), saltDirty: hex('#DFC8B8'), carbonate: hex('#F0C9C4'),
      soil: hex('#F0D8D0'), soilDark: hex('#CBB9A2'), mud: hex('#DFC8C0'), laterite: hex('#E2BEB6'),
      sandPale: hex('#F7F3EA'), sand: hex('#EDE0D4'), sandRed: hex('#F0C9C4'),
      clay: hex('#F0C9C4'), dust: hex('#F2E6DA'),
      gravel: hex('#D6C0B0'), rock: hex('#D8C4B4'), rockDark: hex('#B89E90'), rockLight: hex('#F2EAE0'), limestone: hex('#F7F3EA'),
      strata1: hex('#DEC8B8'), strata2: hex('#F4E6DA'), strata3: hex('#CEB8A8'), strata4: hex('#F7F2EA'),
      beach: hex('#F0D8D0'), riverDry: hex('#E8D6CA'), lakeBed: hex('#58D6C8'),
      seabedShallow: hex('#B4E2D8'), reef: hex('#E78AA0'), sediment: hex('#BE7A3E'),
      iceBlue: hex('#CFE6FF'), snow: hex('#F7F8FA'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.05, 0.1), density: 0.7, style: 'water',
      itcz: 0.3, subtropics: 0.3, cyclones: 0.2, hurricanes: 0,
      stratocumulus: 0.2, cumulus: 0.4, cirrus: rng.range(0.5, 0.7), streaks: 1.4,
      turbulence: 0.7, orography: 0.6, banding: 0.1, storminess: 0.4, scale: 0.9,
      amount: 0.8, opacity: 0.85, altitude: 0.0058, thickness: 0.007,
      color: hex('#F8F6F0'), highColor: hex('#EEF2F8'), drift: rng.range(0.0011, 0.0017), eddy: 0.9, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'salt', density: rng.range(0.95, 1.05), haziness: rng.range(0.75, 0.95), tint: hex('#CFE6FF'),
      airglow: { color: hex('#C8E8FF'), strength: 0.28 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(1.1, 1.25), pulse: 0,
      lightning: 0.4, lightningColor: hex('#D8E8FF'), scatter: 0.1,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.15, 0.25), color: hex('#7CFFD0'), color2: hex('#D8709A'), color3: hex('#8A5CFF'),
      latitude: rng.range(70, 77), tilt: rng.range(7, 14), width: rng.range(0.8, 1.1), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.05, 0.13);
    spec.sky.milkyWay = rng.range(0.16, 0.3);
    spec.sky.tint = hex('#AEBFD6');
    spec.display.exposure = 1.16;
  });

  // ----------------------------------------------------------------------------------------------- mediterranean
  // Limestone cream and olive land around a cobalt sea with vivid turquoise shelves; crisp azure air.
  WS.gen.preset('mediterranean', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.009;
    t.normalStrength = 1.1;
    t.warp = rng.range(1.1, 1.6);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(7, 11), size: rng.range(0.7, 0.9),
      fragmentation: rng.range(0.8, 0.95), coast: rng.range(1.4, 1.8), shelf: rng.range(0.06, 0.08), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(14, 20), mountains: rng.range(0.9, 1.2), trenches: 0.6,
      rifts: rng.range(0.3, 0.6), ridges: 0.8, oldOrogens: rng.range(1.1, 1.4),
      plateaus: rng.range(0.6, 0.9), transforms: rng.range(0.8, 1.1),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.7, 0.9), highlands: rng.range(0.8, 1.1), oceanDepth: 0.4,
      dichotomy: 0, polarBias: 0, roughness: rng.range(0.9, 1.2),
    });
    Object.assign(t.mountains, { height: rng.range(0.9, 1.2), erosion: rng.range(1.1, 1.4), sharpness: rng.range(0.55, 0.7) });
    Object.assign(t.volcanoes, {
      arcs: 0.7, hotspots: rng.int(2, 5), chains: 0.7, count: rng.int(0, 6),
      size: 0.9, height: 0.9, shields: rng.int(0, 1), activity: 0.03,
    });
    Object.assign(t.craters, { density: 0.01, maxRadius: 0.04, basins: 0, mare: 0, rays: 0, degradation: 0.9, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: 0.18, rifts: rng.int(1, 2), depth: 0.7,
      mesas: 0.3, terraces: 0.25, strata: 0.3,
    });
    Object.assign(t.dunes, { coverage: rng.range(0.04, 0.08), scale: 0.8, height: 0.5, type: 'barchan', global: 0 });
    t.saltFlats.coverage = rng.range(0.06, 0.12);
    t.glaciers.amount = 0.15;
    t.glaciers.fjords = 0.3;
    t.atolls.density = rng.range(0.6, 0.8);

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.58, 0.63), liquid: 'water', waves: 1.0, foam: 1.0,
      optics: {
        deep: refl('#0E5FB4', 0.16), absorb: [700, 100, 95], plankton: 0.12,
      },
    });
    Object.assign(spec.climate, {
      equatorTemp: rng.range(24, 28), poleTemp: rng.range(0, 4), lapseRate: 36,
      humidity: rng.range(0.38, 0.46), windStrength: rng.range(1.0, 1.3),
      itczWidth: rng.range(8, 10), orographic: 1.1, noise: 4,
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 14, strength: 1.0, thermal: 3, talus: 14, deposition: 0.35, uplift: 1.0 },
      rivers: { enabled: true, density: rng.range(0.7, 1.0), width: 0.9, depth: 0.9, liquid: true },
      lakes: { enabled: true, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: rng.range(0.85, 0.95), snow: rng.range(0.5, 0.65), snowTemperature: rng.range(-8, -5),
      seaIce: 0.02, rockiness: 0.55, variation: 1.3, reefs: 1.3, sediment: 0.5,
      volcanicColor: 0.6, lavaGlow: 0.3, craterContrast: 0.1, darkTerrain: 0.05, civilization: 0,
    });
    pal(spec, {
      limestone: hex('#E3D3A6'), clay: hex('#C9B48A'), soil: hex('#B97F45'), soilDark: hex('#8C5A30'),
      sand: hex('#E0D0A2'), sandPale: hex('#E8D8B0'), dust: hex('#C9B08A'), gravel: hex('#B09A78'),
      rock: hex('#9A8A70'), rockLight: hex('#D8C8A8'), rockRed: hex('#B97F45'),
      strata1: hex('#A87A50'), strata2: hex('#D8C090'), strata3: hex('#8C6A48'), strata4: hex('#E3D3A6'),
      grass: hex('#8A9A45'), grassDry: hex('#A8A050'), shrub: hex('#6E7A38'), forestDry: hex('#4F5A2C'),
      crop: hex('#A8A050'),
      beach: hex('#E8D8B0'), seabedShallow: hex('#3FC0E0'), reef: hex('#3FC0E0'),
      lakeBed: hex('#0E5FB4'), riverBed: hex('#7A8A70'), salt: hex('#E8E0CC'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.1, 0.16), density: 0.9, style: 'water',
      itcz: 0.8, subtropics: 0.5, cyclones: 0.5, hurricanes: rng.int(0, 1),
      stratocumulus: 0.8, cumulus: 0.7, cirrus: rng.range(0.6, 0.8), streaks: 1.1,
      turbulence: 0.9, orography: 0.8, banding: 0.1, storminess: 0.7, scale: 0.9,
      amount: 0.85, opacity: 0.9, altitude: 0.0055, thickness: 0.0085,
      color: hex('#F4F7F9'), highColor: hex('#E2EFF7'), drift: rng.range(0.0011, 0.0018), eddy: 1.0, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'earth', density: rng.range(0.98, 1.05), haziness: rng.range(0.65, 0.8), tint: hex('#A8D8FF'),
      airglow: { color: hex('#8CFFB0'), strength: 0.35 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(0.9, 1.0), pulse: 0,
      lightning: 0.7, lightningColor: hex('#D8E4FF'), scatter: 0.2,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.28, 0.4), color: hex('#5CFF8A'), color2: hex('#D8305C'), color3: hex('#8A5CFF'),
      latitude: rng.range(69, 76), tilt: rng.range(7, 15), width: rng.range(0.9, 1.2), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.05, 0.14);
    spec.sky.milkyWay = rng.range(0.18, 0.34);
    spec.sky.tint = hex('#D8C090');
    spec.display.exposure = 1.12;
  });

  // ---------------------------------------------------------------------------------------------------- monsoon
  // Deep teal-green land under slate storm spirals: heavy seasonal rain, dark teal seas, massive cyclones.
  WS.gen.preset('monsoon', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.008;
    t.normalStrength = 1.0;
    t.warp = rng.range(1.2, 1.7);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(5, 8), size: rng.range(0.9, 1.1),
      fragmentation: rng.range(0.6, 0.8), coast: rng.range(1.2, 1.6), shelf: rng.range(0.025, 0.045), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(13, 20), mountains: rng.range(0.8, 1.1), trenches: 0.8,
      rifts: rng.range(0.6, 1.0), ridges: 0.9, oldOrogens: rng.range(1.0, 1.3),
      plateaus: rng.range(0.6, 0.9), transforms: rng.range(0.8, 1.1),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.8, 1.1), highlands: rng.range(0.9, 1.2), oceanDepth: 0.45,
      dichotomy: 0, polarBias: 0, roughness: rng.range(1.0, 1.3),
    });
    Object.assign(t.mountains, { height: rng.range(0.9, 1.2), erosion: rng.range(1.2, 1.5), sharpness: rng.range(0.5, 0.65) });
    Object.assign(t.volcanoes, {
      arcs: 0.7, hotspots: rng.int(2, 5), chains: 0.8, count: rng.int(0, 10),
      size: 0.9, height: 0.9, shields: rng.int(0, 1), activity: 0.04,
    });
    Object.assign(t.craters, { density: 0.01, maxRadius: 0.04, basins: 0, mare: 0, rays: 0, degradation: 0.9, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: 0.2, rifts: rng.int(1, 3), depth: 0.8,
      mesas: 0.2, terraces: 0.2, strata: 0.2,
    });
    Object.assign(t.dunes, { coverage: 0.02, scale: 0.7, height: 0.4, type: 'linear', global: 0 });
    t.saltFlats.coverage = rng.range(0.04, 0.08);
    t.glaciers.amount = 0;
    t.glaciers.fjords = 0;
    t.atolls.density = rng.range(0.5, 0.7);

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.55, 0.6), liquid: 'water', waves: 1.15, foam: 1.2,
      optics: {
        deep: refl('#124A64', 0.12), absorb: [650, 150, 130],
        plankton: 0.55, planktonColor: refl('#3F8C3A', 0.08),
      },
    });
    Object.assign(spec.climate, {
      equatorTemp: rng.range(28, 32), poleTemp: rng.range(10, 14), lapseRate: 36,
      humidity: rng.range(0.88, 0.98), windStrength: rng.range(1.6, 2.0),
      itczWidth: rng.range(14, 18), orographic: 1.3, noise: 6,
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 16, strength: 1.05, thermal: 3, talus: 14, deposition: 0.4, uplift: 1.0 },
      rivers: { enabled: true, density: rng.range(1.6, 2.0), width: 1.2, depth: 1.1, liquid: true },
      lakes: { enabled: true, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: rng.range(1.2, 1.35), snow: 0.06, snowTemperature: -20, seaIce: 0, rockiness: 0.7,
      variation: 1.5, reefs: 1.0, sediment: 1.2, volcanicColor: 0.5, lavaGlow: 0.3,
      craterContrast: 0.1, darkTerrain: 0.05, civilization: 0,
    });
    pal(spec, {
      rainforest: hex('#0E5A4A'), forestTropical: hex('#127060'), forest: hex('#3F8C3A'),
      forestDry: hex('#6A8A3A'), savanna: hex('#7A8A3A'), grass: hex('#4F8C3A'), grassDry: hex('#90933F'),
      shrub: hex('#3A6A48'), wetland: hex('#1E5A48'), moss: hex('#3A7048'),
      soil: hex('#5A5A30'), soilDark: hex('#3A3A22'), laterite: hex('#7A4A28'), clay: hex('#8A7A50'),
      sand: hex('#B0A070'), rock: hex('#5A6A5A'), rockDark: hex('#3A463C'), limestone: hex('#A8B098'),
      beach: hex('#C8C8A0'), seabedShallow: hex('#7AC0B0'), reef: hex('#4FB0A0'),
      lakeBed: hex('#124A64'), riverBed: hex('#5A7A60'), salt: hex('#D8D8C0'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.45, 0.5), density: rng.range(1.15, 1.3), style: 'water',
      itcz: rng.range(1.6, 1.9), subtropics: 0.5, cyclones: rng.range(1.6, 2.0), hurricanes: rng.int(2, 4),
      stratocumulus: 1.2, cumulus: rng.range(1.4, 1.7), cirrus: rng.range(0.5, 0.7), streaks: 1.2,
      turbulence: 1.3, orography: 1.2, banding: 0.3, storminess: rng.range(1.6, 2.0), scale: rng.range(1.2, 1.5),
      amount: 1.0, opacity: 1.0, altitude: 0.0058, thickness: 0.011,
      color: hex('#DFE4E2'), highColor: hex('#C9D2D0'), drift: rng.range(0.0014, 0.0019), eddy: 1.25, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'humid', density: rng.range(1.05, 1.12), haziness: rng.range(1.2, 1.35), tint: hex('#C8D8F0'),
      airglow: { color: hex('#8CFFE0'), strength: 0.4 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(0.85, 0.95), pulse: 0,
      lightning: 1.7, lightningColor: hex('#CFE4FF'), scatter: 0.3,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.4, 0.52), color: hex('#5CFFD0'), color2: hex('#3A9AC8'), color3: hex('#8A5CFF'),
      latitude: rng.range(69, 76), tilt: rng.range(7, 15), width: rng.range(0.9, 1.2), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.06, 0.18);
    spec.sky.milkyWay = rng.range(0.18, 0.36);
    spec.sky.tint = hex('#D8B48A');
    spec.display.exposure = 1.12;
  });

  // ---------------------------------------------------------------------------------------------------- steppes
  // Pale khaki and russet grass, sage swathes, long zonal cirrus; cold winters and shallow steel-blue seas.
  WS.gen.preset('steppes', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.009;
    t.normalStrength = 1.1;
    t.warp = rng.range(1.1, 1.6);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(5, 9), size: rng.range(0.9, 1.15),
      fragmentation: rng.range(0.5, 0.7), coast: rng.range(1.1, 1.5), shelf: rng.range(0.02, 0.035), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(12, 19), mountains: rng.range(0.6, 0.9), trenches: 0.5,
      rifts: rng.range(0.5, 0.9), ridges: 0.7, oldOrogens: rng.range(1.1, 1.5),
      plateaus: rng.range(0.7, 1.0), transforms: rng.range(0.9, 1.3),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.9, 1.2), highlands: rng.range(1.1, 1.4), oceanDepth: 0.3,
      dichotomy: 0, polarBias: 0, roughness: rng.range(1.2, 1.6),
    });
    Object.assign(t.mountains, { height: rng.range(0.7, 0.95), erosion: rng.range(1.2, 1.5), sharpness: rng.range(0.45, 0.6) });
    Object.assign(t.volcanoes, {
      arcs: 0.3, hotspots: rng.int(1, 4), chains: 0.5, count: rng.int(0, 6),
      size: 0.8, height: 0.8, shields: rng.int(0, 1), activity: 0.02,
    });
    Object.assign(t.craters, { density: 0.03, maxRadius: 0.05, basins: 0, mare: 0, rays: 0.05, degradation: 0.85, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: 0.25, rifts: rng.int(1, 3), depth: 0.8,
      mesas: 0.35, terraces: 0.3, strata: 0.3,
    });
    Object.assign(t.dunes, {
      coverage: rng.range(0.04, 0.08), scale: rng.range(0.8, 1.1), height: 0.5,
      type: rng.pick(['linear', 'barchan']), global: 0,
    });
    t.saltFlats.coverage = rng.range(0.02, 0.06);
    t.glaciers.amount = rng.range(0.15, 0.3);
    t.glaciers.fjords = 0;
    t.atolls.density = 0.05;

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.02, 0.05), liquid: 'water', waves: 0.85, foam: 0.6,
      optics: {
        deep: refl('#3D6E86', 0.24), sediment: refl('#A88E60', 0.18),
        absorb: [750, 140, 110], plankton: 0.12,
      },
    });
    // Warmer and cooler grass provinces tied to moisture bands.
    spec.colorway = { provinces: 0.55 };
    Object.assign(spec.climate, {
      equatorTemp: rng.range(20, 26), poleTemp: rng.range(-10, -4), lapseRate: 36,
      humidity: rng.range(0.32, 0.40), windStrength: rng.range(1.6, 2.0),
      itczWidth: rng.range(9, 11), orographic: 1.2, noise: rng.range(7, 9),
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 14, strength: 0.95, thermal: 3, talus: 13, deposition: 0.3, uplift: 1.0 },
      rivers: { enabled: true, density: rng.range(0.8, 1.1), width: 1.1, depth: 0.9, liquid: true },
      lakes: { enabled: true, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: rng.range(0.75, 0.9), snow: rng.range(0.12, 0.18), snowTemperature: rng.range(-19, -15),
      seaIce: 0.05, rockiness: 0.6, variation: 2.0, reefs: 0.1, sediment: 0.7,
      volcanicColor: 0.5, lavaGlow: 0.3, craterContrast: 0.2, darkTerrain: 0.08, civilization: 0,
    });
    pal(spec, {
      grass: hex('#B3A66A'), grassDry: hex('#C6AE60'), steppe: hex('#A5603A'), shrub: hex('#6E7C55'),
      savanna: hex('#9E6A40'), forest: hex('#566444'), forestDry: hex('#5E6C48'), tundra: hex('#8C6A4A'),
      crop: hex('#B8A866'), stubble: hex('#AE9458'),
      soil: hex('#A5603A'), laterite: hex('#A5603A'), soilDark: hex('#754026'), mud: hex('#825438'),
      sand: hex('#B8A46C'), sandPale: hex('#CBB882'), sandRed: hex('#9A5230'), dust: hex('#B4986A'), gravel: hex('#968262'),
      rock: hex('#8A745E'), rockRed: hex('#9E5838'), rockDark: hex('#5A463A'), limestone: hex('#BFA980'),
      strata1: hex('#A5603A'), strata2: hex('#C0A870'), strata3: hex('#6E7C55'), strata4: hex('#CEBA8A'),
      beach: hex('#C2B07E'), seabedShallow: hex('#6A98AC'), lakeBed: hex('#3D6E86'),
      riverBed: hex('#7A7454'), salt: hex('#D0C4A4'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.24, 0.32), density: rng.range(0.9, 1.05), style: 'water',
      itcz: 0.3, subtropics: 0.4, cyclones: 0.15, hurricanes: 0,
      stratocumulus: 0.25, cumulus: 0.2, cirrus: rng.range(1.2, 1.5), streaks: rng.range(1.8, 2.0),
      turbulence: 1.0, orography: 0.9, banding: 0.85, storminess: rng.range(0.25, 0.4), scale: 1.2,
      amount: 1.0, opacity: 1.0, altitude: 0.0065, thickness: 0.008,
      color: hex('#E2E8EE'), highColor: hex('#F0F4F8'), drift: rng.range(0.0013, 0.0019), eddy: 1.1, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'cold', density: rng.range(0.95, 1.03), haziness: rng.range(0.65, 0.8), tint: hex('#BDD0E0'),
      aerial: 0.45, airglow: { color: hex('#B0FFC0'), strength: 0.32 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(1.0, 1.1), pulse: 0,
      lightning: 0.4, lightningColor: hex('#D8E4FF'), scatter: 0.15,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.45, 0.6), color: hex('#5CFF8A'), color2: hex('#D8305C'), color3: hex('#8A5CFF'),
      latitude: rng.range(68, 75), tilt: rng.range(7, 15), width: rng.range(0.9, 1.2), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.05, 0.14);
    spec.sky.milkyWay = rng.range(0.18, 0.36);
    spec.sky.tint = hex('#AEB6DC');
    spec.display.exposure = 1.08;
  });

  // ---------------------------------------------------------------------------------------------------- prairie
  // Wheat-gold and spring-green patchwork over black soil, visible dendritic rivers, fair-weather cumulus.
  WS.gen.preset('prairie', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.007;
    t.normalStrength = 0.9;
    t.warp = rng.range(1.0, 1.5);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(5, 8), size: rng.range(0.95, 1.15),
      fragmentation: rng.range(0.45, 0.65), coast: rng.range(1.1, 1.5), shelf: rng.range(0.025, 0.04), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(12, 18), mountains: rng.range(0.25, 0.45), trenches: 0.4,
      rifts: rng.range(0.3, 0.6), ridges: 0.7, oldOrogens: rng.range(0.6, 0.9),
      plateaus: rng.range(0.25, 0.5), transforms: rng.range(0.6, 0.9),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.5, 0.75), highlands: rng.range(0.35, 0.55), oceanDepth: 0.35,
      dichotomy: 0, polarBias: 0, roughness: rng.range(0.75, 1.05),
    });
    Object.assign(t.mountains, { height: rng.range(0.35, 0.55), erosion: rng.range(1.3, 1.6), sharpness: rng.range(0.35, 0.5) });
    Object.assign(t.volcanoes, {
      arcs: 0.2, hotspots: rng.int(1, 3), chains: 0.4, count: rng.int(0, 4),
      size: 0.8, height: 0.7, shields: 0, activity: 0.01,
    });
    Object.assign(t.craters, { density: 0.01, maxRadius: 0.04, basins: 0, mare: 0, rays: 0, degradation: 0.9, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: 0.15, rifts: rng.int(0, 2), depth: 0.6,
      mesas: 0.15, terraces: 0.15, strata: 0.2,
    });
    Object.assign(t.dunes, { coverage: rng.range(0.02, 0.05), scale: 0.7, height: 0.4, type: 'barchan', global: 0 });
    t.saltFlats.coverage = rng.range(0.02, 0.06);
    t.glaciers.amount = rng.range(0.05, 0.12);
    t.glaciers.fjords = 0;
    t.atolls.density = 0.1;

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.28, 0.34), liquid: 'water', waves: 1.0, foam: 1.0,
      optics: {
        deep: refl('#2468A0', 0.25), sediment: refl('#C9B070', 0.16),
        absorb: [850, 150, 70], plankton: 0.2,
      },
    });
    Object.assign(spec.climate, {
      equatorTemp: rng.range(22, 26), poleTemp: rng.range(-8, -3), lapseRate: 36,
      humidity: rng.range(0.42, 0.50), windStrength: rng.range(1.0, 1.4),
      itczWidth: rng.range(11, 13), orographic: 0.9, noise: 5,
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 14, strength: 1.0, thermal: 3, talus: 14, deposition: 0.35, uplift: 1.0 },
      rivers: { enabled: true, density: rng.range(1.5, 1.9), width: rng.range(1.3, 1.6), depth: 1.1, liquid: true },
      lakes: { enabled: true, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: rng.range(0.75, 0.9), snow: rng.range(0.12, 0.22), snowTemperature: rng.range(-18, -14),
      seaIce: 0.08, rockiness: 0.25, variation: 2.0, reefs: 0.2, sediment: 0.85,
      volcanicColor: 0.4, lavaGlow: 0.2, craterContrast: 0.1, darkTerrain: 0.05, civilization: 0,
    });
    pal(spec, {
      crop: hex('#E0C84A'), stubble: hex('#D8BC44'), grass: hex('#7DB334'), grassDry: hex('#E2CA4C'),
      savanna: hex('#A8C43A'), steppe: hex('#D6BC48'), forest: hex('#569428'), forestDry: hex('#68A430'),
      shrub: hex('#649C30'), wetland: hex('#487D2C'), moss: hex('#68A034'), tundra: hex('#78943C'),
      soil: hex('#4A3422'), soilDark: hex('#2C1E14'), mud: hex('#3D2B1D'), laterite: hex('#6E4428'), clay: hex('#8A6C44'),
      sand: hex('#D4BC62'), sandPale: hex('#E2CF82'), dust: hex('#C8B46C'),
      rock: hex('#7A6C54'), limestone: hex('#C8BA88'),
      beach: hex('#E0CC82'), seabedShallow: hex('#66A8C8'), lakeBed: hex('#2468A0'),
      riverBed: hex('#4A7038'), riverDry: hex('#C4AC60'), salt: hex('#E0D8BA'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.20, 0.27), density: rng.range(0.95, 1.05), style: 'water',
      itcz: 0.9, subtropics: 0.7, cyclones: 0.15, hurricanes: 0,
      stratocumulus: 0.4, cumulus: rng.range(1.3, 1.6), cirrus: rng.range(0.25, 0.45), streaks: 1.0,
      turbulence: 1.0, orography: 0.8, banding: 0.05, storminess: 0.3, scale: rng.range(0.85, 1.05),
      amount: 1.0, opacity: 1.0, altitude: 0.0055, thickness: 0.009,
      color: hex('#F4F7F9'), highColor: hex('#E6EEF7'), drift: rng.range(0.0012, 0.0018), eddy: 1.0, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'earth', density: rng.range(0.92, 1.0), haziness: rng.range(0.55, 0.72), tint: hex('#BFE4FF'),
      airglow: { color: hex('#9CFFB8'), strength: 0.32 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(0.95, 1.05), pulse: 0,
      lightning: 0.5, lightningColor: hex('#D8E4FF'), scatter: 0.2,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.35, 0.45), color: hex('#5CFF8A'), color2: hex('#D8305C'), color3: hex('#8A5CFF'),
      latitude: rng.range(69, 76), tilt: rng.range(7, 15), width: rng.range(0.9, 1.2), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.05, 0.14);
    spec.sky.milkyWay = rng.range(0.18, 0.34);
    spec.sky.tint = hex('#C0B6D8');
    spec.display.exposure = 1.16;
  });

  // --------------------------------------------------------------------------------------------------- highland
  // Uplifted sage plateaus with plum escarpments, terraced cliffs, many small lakes and valley mist.
  WS.gen.preset('highland', (spec, rng) => {
    const t = spec.terrain;
    t.heightScale = 0.012;
    t.normalStrength = 1.5;
    t.warp = rng.range(1.2, 1.8);
    Object.assign(t.continents, {
      enabled: true, count: rng.int(4, 7), size: rng.range(1.05, 1.3),
      fragmentation: rng.range(0.45, 0.65), coast: rng.range(1.0, 1.4), shelf: rng.range(0.015, 0.03), fraction: null,
    });
    Object.assign(t.tectonics, {
      enabled: true, plates: rng.int(13, 20), mountains: rng.range(1.0, 1.3), trenches: 0.7,
      rifts: rng.range(0.8, 1.2), ridges: 0.8, oldOrogens: rng.range(1.3, 1.6),
      plateaus: rng.range(1.2, 1.6), transforms: rng.range(1.0, 1.4),
    });
    Object.assign(t.relief, {
      hills: rng.range(0.8, 1.1), highlands: rng.range(1.4, 1.8), oceanDepth: 0.25,
      dichotomy: 0, polarBias: 0, roughness: rng.range(1.1, 1.4),
    });
    Object.assign(t.mountains, { height: rng.range(1.2, 1.5), erosion: rng.range(1.1, 1.4), sharpness: rng.range(0.65, 0.8) });
    Object.assign(t.volcanoes, {
      arcs: 0.5, hotspots: rng.int(2, 5), chains: 0.6, count: rng.int(0, 8),
      size: 0.9, height: 0.9, shields: rng.int(0, 1), activity: 0.03,
    });
    Object.assign(t.craters, { density: 0.02, maxRadius: 0.04, basins: 0, mare: 0, rays: 0, degradation: 0.9, depth: 0.7 });
    Object.assign(t.canyons, {
      strength: 0.35, rifts: rng.int(2, 4), depth: 1.0,
      mesas: rng.range(0.5, 0.65), terraces: rng.range(0.7, 0.85), strata: 0.45,
    });
    Object.assign(t.dunes, { coverage: rng.range(0.05, 0.1), scale: 0.8, height: 0.5, type: 'linear', global: 0 });
    t.saltFlats.coverage = rng.range(0.08, 0.15);
    t.glaciers.amount = rng.range(0.03, 0.08);
    t.glaciers.fjords = 0.2;
    t.atolls.density = 0.05;

    Object.assign(spec.ocean, {
      enabled: true, coverage: rng.range(0.16, 0.2), liquid: 'water', waves: 0.9, foam: 0.8,
      optics: {
        deep: refl('#35586E', 0.24), sediment: refl('#A8B8A0', 0.16),
        absorb: [700, 135, 125], plankton: 0.15,
      },
    });
    Object.assign(spec.climate, {
      equatorTemp: rng.range(16, 21), poleTemp: rng.range(-14, -8), lapseRate: 36,
      humidity: rng.range(0.5, 0.6), windStrength: rng.range(1.3, 1.7),
      itczWidth: rng.range(10, 13), orographic: 1.6, noise: 6,
    });
    Object.assign(spec.hydrology, {
      enabled: true,
      erosion: { iterations: 14, strength: 1.0, thermal: 3, talus: 14, deposition: 0.35, uplift: 1.05 },
      rivers: { enabled: true, density: rng.range(1.1, 1.4), width: 1.1, depth: 1.1, liquid: true },
      lakes: { enabled: true, polar: 0 },
      seaLevelBias: 0,
    });
    Object.assign(spec.surface, {
      vegetation: rng.range(0.85, 1.0), snow: rng.range(0.02, 0.05), snowTemperature: rng.range(-16, -12),
      seaIce: 0, rockiness: 1.0, variation: 1.6, reefs: 0.1, sediment: 0.7,
      volcanicColor: 0.5, lavaGlow: 0.3, craterContrast: 0.1, darkTerrain: 0.28, civilization: 0,
    });
    pal(spec, {
      grass: hex('#4E6E54'), grassDry: hex('#687C5E'), steppe: hex('#5C7058'), shrub: hex('#405C48'),
      forestDry: hex('#34503E'), tundra: hex('#66685C'), moss: hex('#405C46'),
      soil: hex('#5C5060'), soilDark: hex('#30282F'), clay: hex('#7C746C'),
      sand: hex('#888C82'), sandPale: hex('#A0AA9E'), dust: hex('#9AA49A'), gravel: hex('#68645C'),
      rock: hex('#66486A'), rockDark: hex('#38283A'), rockLight: hex('#8A7C8A'), limestone: hex('#A6B0A6'),
      basalt: hex('#2E2B36'),
      strata1: hex('#5E4A58'), strata2: hex('#8E7290'), strata3: hex('#423444'), strata4: hex('#B2BCB0'),
      scree: hex('#827682'), beach: hex('#9E9E90'), seabedShallow: hex('#7895A0'), lakeBed: hex('#2E4A5C'),
      riverBed: hex('#5A6A60'), salt: hex('#C4C6BC'),
    });
    Object.assign(spec.clouds, {
      coverage: rng.range(0.24, 0.32), density: rng.range(1.0, 1.1), style: 'water',
      itcz: 0.7, subtropics: 0.7, cyclones: 0.25, hurricanes: 0,
      stratocumulus: rng.range(1.4, 1.7), cumulus: 0.6, cirrus: rng.range(0.4, 0.6), streaks: 1.1,
      turbulence: 1.2, orography: rng.range(1.7, 2.0), banding: 0.15, storminess: rng.range(0.5, 0.7), scale: 1.0,
      amount: 1.0, opacity: 1.0, altitude: 0.0038, thickness: 0.0068,
      color: hex('#E8EAE6'), highColor: hex('#D8DEE8'), drift: rng.range(0.0011, 0.0016), eddy: 1.2, shadow: 1.0,
    });
    Object.assign(spec.atmosphere, {
      preset: 'cold', density: rng.range(1.0, 1.06), haziness: rng.range(0.7, 0.9), tint: hex('#B8A8CC'),
      aerial: 0.45, airglow: { color: hex('#C0A8FF'), strength: 0.38 },
    });
    Object.assign(spec.night, {
      lights: 0, glow: 1.0, ambient: rng.range(0.9, 1.0), pulse: 0,
      lightning: 0.6, lightningColor: hex('#D8E4FF'), scatter: 0.2,
    });
    Object.assign(spec.aurora, {
      intensity: rng.range(0.5, 0.65), color: hex('#8CFFC8'), color2: hex('#B070FF'), color3: hex('#5C9CFF'),
      latitude: rng.range(68, 75), tilt: rng.range(8, 16), width: rng.range(1.0, 1.3), speed: 1.0,
    });
    spec.sky.nebula = rng.range(0.06, 0.18);
    spec.sky.milkyWay = rng.range(0.2, 0.42);
    spec.sky.tint = hex('#D8C0A8');
    spec.display.exposure = 1.1;
  });
})();
