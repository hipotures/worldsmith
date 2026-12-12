// Generation parameters shared by every terrestrial world (spec.terrain / ocean / climate / hydrology / surface /
// clouds).  The defaults describe a lush Earth analogue; presets recolour and reshape it.  Full reference:
// docs/FEATURES.md.  Render-time parameters (atmosphere, ocean optics, lighting) live in render/terrestrial.
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen.terrain = WS.gen.terrain || {};
  const T = WS.gen.terrain;
  const C = WS.core.color;

  // Albedo palette (authored sRGB, stored linear). Every colour can be overridden per planet.
  const PALETTE = {
    // soils and sediments
    soil: '#665341', soilDark: '#473a2d', laterite: '#7f4f34', mud: '#55493c', clay: '#a8977c', dust: '#a4896a',
    sand: '#b99c74', sandRed: '#a46f4a', sandPale: '#c6b28f', gravel: '#887661',
    // bedrock
    rock: '#776c61', rockDark: '#4c4640', rockLight: '#9b9283', rockRed: '#885942', limestone: '#aca28c',
    basalt: '#3c3a37', scree: '#837a70',
    // layered strata (canyon walls, mesas), bottom to top
    strata1: '#7d4a34', strata2: '#b0714a', strata3: '#8e5f45', strata4: '#c8aa84',
    // vegetation
    rainforest: '#1f301a', forestTropical: '#2b3d1f', forest: '#2e3d24', forestDry: '#4a4a2c', boreal: '#263122',
    grass: '#55633a', grassDry: '#8a7a4e', savanna: '#77683c', shrub: '#6b6243', steppe: '#8c7e5e',
    tundra: '#675d47', moss: '#495030', wetland: '#323f28', crop: '#546932', stubble: '#998862',
    // water bodies and shores
    beach: '#c3b08f', seabedShallow: '#b4a687', seabedDeep: '#24261e', reef: '#8c7c52', carbonate: '#cdc5ad',
    sediment: '#7c6744', lakeBed: '#2b2820', riverBed: '#4f4a39', riverDry: '#b09874',
    // snow and ice
    snow: '#eef1f4', snowDirty: '#c3beb2', ice: '#c6dbe3', glacierIce: '#a7c4cf', seaIce: '#dde6e9', iceBlue: '#86b0c2',
    // volcanic and mineral
    salt: '#e3dfd5', saltDirty: '#b6ad9b', volcanicRock: '#2a2725', ash: '#6b6662', sulfur: '#c7b04a', lavaCrust: '#1d1a18',
    // airless bodies
    regolith: '#76706a', highland: '#8a847d', mare: '#46423e', ejecta: '#bdb8af',
    // ice shells and exotic volatiles
    iceShell: '#d6d2c9', lineae: '#8a624c', chaos: '#9e8570', n2Ice: '#e1d7c7', tholin: '#5c3d2c', hydrocarbon: '#47311e',
    // civilisation
    urban: '#85807a', lightWarm: '#ffa845', lightWhite: '#ffe2bd', lightCool: '#c3dcff',
  };

  /** fresh linear-RGB copy of the default palette */
  T.defaultPalette = function () {
    const out = {};
    for (const k in PALETTE) out[k] = C.hex(PALETTE[k]);
    return out;
  };

  function fill(target, src) {
    for (const k in src) {
      const v = src[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (!target[k] || typeof target[k] !== 'object') target[k] = {};
        fill(target[k], v);
      } else if (target[k] === undefined) target[k] = v;
    }
    return target;
  }

  /** Terrestrial generation defaults. Safe to call on a spec that already has some of these keys. */
  T.applyDefaults = function (spec, baseRng) {
    const rng = (baseRng || WS.core.rng.create(spec.noiseSeed)).fork('terrain');
    const r = (a, b) => Math.round(rng.range(a, b) * 1000) / 1000;
    fill(spec, {
      terrain: {
        heightScale: 0.009,        // displaced radius = 1 + heightScale * h  (shared with the renderer)
        normalStrength: 1.0,       // extra slope exaggeration of the baked normal map
        warp: 1.0,                 // large-scale irregularity of regions and plate boundaries
        continents: {
          enabled: true, count: rng.int(5, 8), size: r(0.9, 1.1), fragmentation: r(0.42, 0.68),
          coast: 1.0, shelf: r(0.016, 0.028), fraction: null,
        },
        tectonics: {
          enabled: true, plates: rng.int(13, 20), mountains: 1.0, trenches: 1.0, rifts: 0.8, ridges: 1.0,
          oldOrogens: 1.0, plateaus: r(0.5, 0.9), transforms: 1.0,
        },
        relief: { hills: 1.0, highlands: 1.0, oceanDepth: 0.5, dichotomy: 0.0, polarBias: 0.0, roughness: 1.0 },
        mountains: { height: 1.0, erosion: 1.0, sharpness: 0.55 },
        volcanoes: { arcs: 1.0, hotspots: rng.int(4, 8), chains: 1.0, count: 0, size: 1.0, height: 1.0, shields: 0, activity: 0.08 },
        craters: { density: 0.0, maxRadius: 0.06, basins: 0, mare: 0.0, rays: 0.3, degradation: 0.6, depth: 1.0 },
        canyons: { strength: 0.12, depth: 1.0, rifts: 0, mesas: 0.0, terraces: 0.0, strata: 0.0 },
        dunes: { coverage: 0.35, scale: 1.0, height: 1.0, type: 'auto', global: 0.0 },
        saltFlats: { coverage: 0.3 },
        iceShell: { enabled: false, lineae: 150, ridgeHeight: 1.0, chaos: 0.25, fractures: 1.0, cycloids: 0.35 },
        convection: { enabled: false, coverage: 0.25, scale: 1.0 },
        lava: { enabled: false, seas: 0.25, fissures: 0.6, plates: 1.0, temperature: 1.0 },
        glaciers: { amount: 1.0, fjords: 1.0 },
        atolls: { density: 0.35 },
        islands: { density: 0.2, archipelago: 0.0 },
        features: [],
      },
      ocean: { enabled: true, coverage: r(0.62, 0.7), liquid: 'water' },
      climate: {
        equatorTemp: r(27, 29), poleTemp: r(-18, -13), lapseRate: 36, humidity: r(0.55, 0.68), windStrength: 1.0,
        itczWidth: 11, orographic: 1.0, noise: 5.0,
      },
      hydrology: {
        enabled: true,
        erosion: { iterations: 14, strength: 1.0, thermal: 3, talus: 14, deposition: 0.35, uplift: 1.0 },
        rivers: { enabled: true, density: 1.0, width: 1.0, depth: 1.0, liquid: true },
        lakes: { enabled: true, polar: 0 },
        seaLevelBias: 0.0,
      },
      surface: {
        vegetation: 1.0, snow: 1.0, snowTemperature: 0.0, seaIce: 1.0, rockiness: 1.0, variation: 1.0,
        reefs: 1.0, sediment: 1.0, volcanicColor: 1.0, craterContrast: 1.0, lavaGlow: 1.0,
        civilization: 0.0, urbanisation: 1.0, roads: 1.0, lightColor: null, regolith: 0.0, metalness: 0.0, darkTerrain: 0.0,
      },
      clouds: {
        coverage: r(0.47, 0.55), density: 1.0, style: 'water', itcz: 1.0, subtropics: 1.0, cyclones: 1.0,
        hurricanes: rng.int(0, 3), stratocumulus: 1.0, cumulus: 1.0, cirrus: r(0.55, 0.85), streaks: 1.0,
        turbulence: 1.0, orography: 1.0, banding: 0.0, storminess: 1.0, scale: 1.0,
      },
    });
    spec.surface.palette = Object.assign(T.defaultPalette(), spec.surface.palette || {});
    return spec;
  };

  WS.gen.familyDefaults('terrestrial', (spec, rng) => { T.applyDefaults(spec, rng); });
  // River width/depth controls scale around the values each type was authored at, so presets render unchanged.
  WS.gen.referenceHook((spec) => {
    const r = spec.hydrology && spec.hydrology.rivers;
    if (r) { r.widthRef = r.width; r.depthRef = r.depth; }
  });
})();
