// Calibration against real planetary imagery (data in real-data.js):
//   * palette keys are pulled toward colours measured in analogue regions (Earth deserts, forests, Mars; lunar-like
//     albedo ratios for airless rock), keeping part of each colourway's own hue.
// Per planet: spec.surface.measured = { palette } (0..1.5, 0 switches the part off).
// Palette calibration runs at a gentle strength: lightness leans toward the measured anchors, hue and chroma only a
// little (CHROMA_PULL), so types and seeds stay apart (checked with tools/palette-check.mjs).
(function () {
  'use strict';
  const WS = window.WS;
  const C = WS.core.color;

  // ------------------------------------------------------------------------------------------------ which worlds
  // Strength switch: palette -> calibrate() at spec time (§6.2).  Artificial/built worlds are absent from TYPES and
  // get no measured block at all.
  const DRY = { palette: 0.35 };
  const LIVING = { palette: 0.45 };
  const AIRLESS = { palette: 0.2 };
  const TYPES = {
    desert: DRY, arid: DRY, savannah: DRY,
    dune: Object.assign({}, DRY, { palette: 0.4 }), badlands: Object.assign({}, DRY, { palette: 0.3 }),
    terran: LIVING, continental: LIVING, steppes: LIVING,
    barren: AIRLESS,
    // green worlds: only their vegetation is calibrated (their soils and rocks keep the colourway's own)
    forest: LIVING, jungle: LIVING, tropical: LIVING, boreal: LIVING, monsoon: LIVING, swamp: LIVING,
    mediterranean: LIVING, prairie: LIVING, highland: LIVING,
  };
  // types whose vegetation follows the measured forests and grasslands (weight per type)
  const VEG_TYPES = {
    terran: 1, continental: 1, savannah: 1, arid: 0.6, steppes: 0.6,
    forest: 1, jungle: 1, tropical: 1, boreal: 1, monsoon: 1, swamp: 0.8, mediterranean: 0.8, prairie: 0.8, highland: 0.8,
  };

  // [sand source, rock source, red / second sand source, strength factor].
  // Every region key here exists in real-data.js; every type id exists in src/gen/types.js; every variant name is a
  // current src/gen/variants/land.js variant (or the built-in 'classic' from src/gen/palettes.js).
  const DRY_SETS = {
    desert: {
      classic: ['sahara_central', 'iran_plateau', 'kalahari'],
      'gypsum erg': ['arabia_rub', 'iran_plateau', 'libyan'],
      'hematite ochres': ['mars', 'mars', 'mars'],
      'honey dunes': ['sahara_erg', 'sahara_central', 'australia_red'],
      'gravel serir': ['iran_plateau', 'atacama', 'gobi'],
    },
    arid: {
      classic: ['kalahari', 'mexico_dry', 'australia_red'],
      'ochre mesas': ['kalahari', 'australia_red', 'sahara_central'],
      'sage scrublands': ['gobi', 'patagonia', 'kalahari'],
      'cinnabar flats': ['australia_red', 'mars', 'mars'],
      'gypsum wadis': ['iran_plateau', 'tibet', 'sahara_central'],
    },
    badlands: {
      classic: ['kalahari', 'australia_red', 'mars'],
      'canyon strata': ['sahara_central', 'australia_red', 'mars'],
      'purple shale': ['iran_plateau', 'tibet', 'kalahari'],
      'ochre escarpments': ['sahara_central', 'kalahari', 'australia_red'],
      'verdigris clays': ['gobi', 'tibet', 'iran_plateau'],
    },
    dune: {
      classic: ['sahara_erg', 'sahara_central', 'australia_red'],
      'burnt orange erg': ['namib', 'australia_red', 'sahara_erg'],
      'rose quartz dunes': ['arabia_rub', 'sahara_central', 'australia_red'],
      'chalk dune sea': ['sahara_central', 'iran_plateau', 'libyan'],
      'basalt sand erg': ['mars', 'mars', 'australia_red'],
    },
    savannah: {
      classic: ['sahel', 'savanna_africa', 'steppe_kazakh'],
      'miombo woodland': ['sahel', 'savanna_africa', 'steppe_kazakh'],
      'straw grassland': ['sahel', 'savanna_africa', 'steppe_kazakh'],
      'russet veld': ['sahel', 'savanna_africa', 'steppe_kazakh'],
      'floodplain grasslands': ['sahel', 'amazon', 'steppe_kazakh'],
    },
    terran: { classic: ['sahara_central', 'iran_plateau', 'kalahari'] },
  };
  DRY_SETS.steppes = {
    classic: ['steppe_kazakh', 'sahel', 'savanna_africa'],
    'khaki steppe': ['steppe_kazakh', 'sahel', 'savanna_africa'],
    'copper russet steppe': ['steppe_kazakh', 'australia_red', 'savanna_africa'],
    'sage-grey steppe': ['steppe_kazakh', 'tibet', 'savanna_africa'],
    'frost-brown steppe': ['steppe_kazakh', 'tundra', 'savanna_africa'],
  };
  DRY_SETS.continental = DRY_SETS.terran;

  // Vegetation anchors: palette key -> [region key, ramp stop, optional weight].  All keys exist in real-data.js.
  const VEGETATION = {
    rainforest: ['amazon', 3], forestTropical: ['congo', 4], forest: ['temperate_europe', 1], forestDry: ['sahel', 0],
    boreal: ['boreal_siberia', 3], grass: ['temperate_europe', 5], grassDry: ['steppe_kazakh', 5],
    savanna: ['sahel', 2], shrub: ['patagonia', 4], steppe: ['steppe_kazakh', 3], tundra: ['tundra', 2],
    moss: ['tundra', 1], wetland: ['amazon', 5], crop: ['temperate_europe', 3],
  };

  // Airless rock: overall level and the contrast between its units.  Ratios follow the measured spread of an airless
  // planet (MESSENGER mosaic: bright rays at 2 to 4 times the median, a fifth of the ground below 0.65 of it).
  const AIRLESS_RATIOS = { level: 0.17, highlandOverRegolith: 1.75, mareOverRegolith: 0.52, ejectaOverHighland: 1.6 };
  const AIRLESS_KEYS = 'regolith highland mare ejecta rock rockDark rockLight basalt'.split(' ');
  function calibrateAirless(P, k) {
    if (!AIRLESS_KEYS.every((n) => Array.isArray(P[n]))) return;
    const Y = (n) => Math.max(C.luma(P[n]), 1e-4);
    const set = (n, y) => { P[n] = C.scale(P[n], (Y(n) + (y - Y(n)) * Math.min(1, k)) / Y(n)); };
    const s = AIRLESS_RATIOS.level / Math.sqrt(Y('regolith') * Y('highland'));
    for (const n of AIRLESS_KEYS) set(n, Y(n) * s);
    // never flatten a colourway that is already contrasty; only widen the weak ones
    const mid = Math.sqrt(Y('regolith') * Y('highland')), ratio = Math.max(Y('highland') / Y('regolith'), AIRLESS_RATIOS.highlandOverRegolith);
    set('regolith', mid / Math.sqrt(ratio)); set('highland', mid * Math.sqrt(ratio));
    set('mare', Math.min(Y('mare'), Y('regolith') * AIRLESS_RATIOS.mareOverRegolith));
    set('ejecta', Math.max(Y('ejecta'), Y('highland') * AIRLESS_RATIOS.ejectaOverHighland));
  }

  function lab([r, g, b]) {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), n = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * n, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * n, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * n];
  }
  function unlab([L, a, b]) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, n = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * n, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * n, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * n].map((v) => Math.max(0, v));
  }
  // lightness follows the measured anchor at full weight, hue and chroma only partly, so colourways keep apart
  const CHROMA_PULL = 0.15;
  const toward = (from, to, k) => { const a = lab(from), b = lab(to); return unlab(a.map((v, i) => v + (b[i] - v) * Math.min(1, i ? k * CHROMA_PULL : k))); };

  function calibrate(spec, k) {
    const R = WS.gen.realData && WS.gen.realData.regions;
    const P = spec.surface.palette;
    if (!R || !P || !(k > 0)) return;
    const put = (key, hex, w = 1) => { if (Array.isArray(P[key]) && hex) P[key] = toward(P[key], C.hex(hex), k * w); };
    if (spec.typeId === 'barren') { calibrateAirless(P, k); return; }
    const vw = VEG_TYPES[spec.typeId];
    if (vw) {
      // open country keeps more of its own lightness, so the forest and grassland mosaic stays legible
      for (const [key, [region, i, w = 1]] of Object.entries(VEGETATION)) {
        const A = R[region];
        if (A && A.ramp[i]) put(key, A.ramp[i], vw * w);
      }
    }
    const sets = DRY_SETS[spec.typeId];
    if (!sets) return;
    const set = sets[spec.colorway && spec.colorway.variant] || sets.classic || Object.values(sets)[0];
    if (!set) return;
    const [sn, rn, xn, f = 1] = set;
    const S = R[sn], K = R[rn], X = R[xn];
    if (!S || !K || !X) return;
    const map = {
      sand: [S.mean], sandPale: [S.ramp[5]], sandRed: [X.mean], dust: [S.ramp[4]], riverDry: [S.ramp[5]], beach: [S.ramp[4]],
      soil: [K.ramp[3]], soilDark: [K.ramp[1]], clay: [S.ramp[3]], laterite: [X.ramp[2]], gravel: [K.mean],
      rock: [K.ramp[2]], rockDark: [K.ramp[1]], rockLight: [K.ramp[5]], rockRed: [X.ramp[1]], limestone: [S.ramp[5]],
      basalt: [K.ramp[0]], scree: [K.ramp[3]],
      strata1: [X.ramp[1]], strata2: [S.ramp[3]], strata3: [K.ramp[1]], strata4: [S.ramp[5]],
    };
    for (const [key, [hex, w]] of Object.entries(map)) put(key, hex, (w ?? 1) * f);
    // the Mars colourway also takes the measured share of dark, wind-scoured basaltic country (about a quarter)
    if (spec.typeId === 'desert' && spec.colorway && spec.colorway.variant === 'hematite ochres') {
      spec.surface.darkTerrain = Math.max(spec.surface.darkTerrain || 0, 0.68 * Math.min(1, k * 1.3));
      put('basalt', R.mars.ramp[0], 1.3); put('rockDark', R.mars.ramp[1], 1.3);
    }
    const optics = spec.ocean && spec.ocean.optics;
    const deep = WS.gen.realData.ocean && WS.gen.realData.ocean.tropical && WS.gen.realData.ocean.tropical.deep;
    if (optics && spec.ocean.enabled && spec.ocean.liquid === 'water' && Array.isArray(optics.deep) && deep) {
      optics.deep = C.mix(optics.deep, C.hex(deep), Math.min(1, k * 0.8));
    }
  }

  WS.gen.finalizer((spec) => {
    if (spec.derivedType) return;   // derived types author their own palettes
    if (spec.family !== 'terrestrial' || !spec.surface) return;
    const base = TYPES[spec.typeId];
    if (!base) return;
    const m = (spec.surface.measured = Object.assign({}, base, spec.surface.measured || {}));
    calibrate(spec, m.palette);
  });
})();
