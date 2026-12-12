// Derived worlds painted by the mosaic generator (features/mosaic.js): icy and rocky bodies with feathered colour
// provinces, fracture families, pits, marbling and molten ground.  Shares, scales and fracture counts vary by seed, the
// plugin places everything by the world's noise seed, and each type walks its own colour variants below.
(function () {
  'use strict';
  const WS = window.WS;
  const { resolve } = WS.gen.lookKit;
  const AIRLESS = ['regolith', 'highland', 'mare', 'rock', 'rockLight', 'sand', 'snow'];
  const WEATHERED = ['sand', 'sandRed', 'sandPale', 'soil', 'soilDark', 'rock', 'rockDark', 'rockLight', 'basalt', 'regolith'];
  /** the base palette follows the mosaic's ground colour: it feeds the crater shading and the close-up detail */
  const tones = (keys, base) => Object.fromEntries(keys.map((k) => [k, base]));
  const quiet = (rng) => ({ nebula: rng.range(0.03, 0.1), milkyWay: rng.range(0.25, 0.45) });
  const near = (rng, v, spread = 0.1) => +(v * rng.range(1 - spread, 1 + spread)).toFixed(4);

  /** per seed: shares, province size and shape, and the fracture families all move a little */
  function vary(rng, m) {
    const out = Object.assign({}, m);
    for (const [k, spread] of [['second', 0.18], ['dark', 0.12], ['accent', 0.2], ['scale', 0.12], ['warp', 0.12], ['streak', 0.15],
      ['fractures', 0.12], ['fractureLength', 0.18], ['pits', 0.15], ['leanBy', 0.2]]) {
      if (out[k] !== undefined) out[k] = near(rng, out[k], spread);
    }
    if (out.fractures !== undefined) out.fractures = Math.min(1, out.fractures);
    if (out.pits !== undefined) out.pits = Math.min(1, out.pits);
    return out;
  }

  function airless(rng, mosaic, craters = {}) {
    const m = vary(rng, mosaic);
    return {
      sky: quiet(rng), rings: { enabled: false }, atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 },
      star: { azimuth: rng.range(24, 40), elevation: rng.range(28, 40) }, display: { axialTilt: rng.range(-0.22, 0.22), spin: 0 },
      colorway: { strength: 0.3, provinces: 0 }, shading: { photometry: 0.45 },
      terrain: {
        heightScale: 0.009, relief: { hills: 0.35, highlands: 0.35, dichotomy: 0, roughness: 0.8 },
        craters: Object.assign({ density: 0.7, maxRadius: 0.03, basins: 1, mare: 0, rays: 0.2, degradation: 0.55, depth: 0.6 }, craters,
          { density: Math.min(1.4, near(rng, craters.density ?? 0.7, 0.12)) }),
      },
      surface: { craterContrast: 1.0, variation: 0.4, palette: Object.assign(tones(AIRLESS, m.colors[0]), { ejecta: '#e8e4de' }), mosaic: m },
    };
  }

  /** the same ground on a dry world with air and weather */
  function weathered(rng, mosaic, clouds, air) {
    const m = vary(rng, mosaic);
    return {
      sky: quiet(rng), rings: { enabled: false }, star: { azimuth: rng.range(24, 40), elevation: rng.range(24, 36) },
      display: { axialTilt: rng.range(0.08, 0.3) * (rng.chance(0.5) ? 1 : -1), spin: 0 }, colorway: { strength: 0.3, provinces: 0 },
      ocean: { enabled: false }, hydrology: { rivers: { liquid: false, density: 0.2 } },
      terrain: { heightScale: 0.008, dunes: { coverage: 0 }, saltFlats: { coverage: 0 }, canyons: { strength: 0.15 } },
      surface: { vegetation: 0, snow: 0, seaIce: 0, palette: tones(WEATHERED, m.colors[0]), mosaic: m },
      atmosphere: air, clouds: Object.assign({}, clouds, { coverage: near(rng, clouds.coverage, 0.14) }),
    };
  }

  /** register a type: its recipe, colour variants [name, colours, glow] and data card */
  function type(id, make, variants, base, stats) {
    WS.gen.derive(id, (spec, rng) => { WS.gen.deepMerge(spec, resolve(make(rng))); });
    const keys = base === 'arid' ? WEATHERED : AIRLESS;
    WS.gen.paletteVariants(id, variants.map(([name, colors, glow]) => ({
      name, surface: { mosaic: glow ? { colors, glowColor: glow } : { colors }, palette: tones(keys, colors[0]) },
    })));
    WS.gen.stats.profiles[id] = Object.assign({}, WS.gen.stats.profiles[base], stats);
  }

  // what the icy bodies share
  const ICY = { d: [1.5, 2.7], t: [-195, -135], lo: [18, 35], hi: [25, 50], ice: [45, 75], alb: 0.45 };
  const ICY_HAZ = ['Deep cold', ['Micrometeorite showers', 0.45], ['Ice quakes', 0.4], ['Ionizing radiation', 0.4]];

  type('ochre-fracture', (rng) => airless(rng, {
    colors: ['#c4845c', '#8c7d76', '#45413f', '#8a9498'], second: 0.18, dark: 0.44, accent: 0.07, scale: 1.0, warp: 0.65, streak: 1.4,
    filigree: 0.9, mottle: 0.7, grain: 0.8, flecks: 0.5, keep: 0.45, pits: 0.25, lean: [-0.75, -0.65, 0.25], leanBy: 0.24,
    fractures: 1, dense: 0.85, doubled: 0.5, fractureColor: '#2a1d19', fractureStrength: 0.95, fractureWidth: 0.95, fractureLength: 1.15, groove: 0.5,
  }, { density: 0.45, rays: 0.1 }), [
    ['rust crust', ['#b66e4c', '#86706a', '#3e3636', '#8a9096']],
    ['pale sienna', ['#c6906c', '#908480', '#454140', '#94a0a4']],
    ['amber crust', ['#c88e50', '#8e7e6c', '#423c36', '#8c9490']],
  ], 'barren', {
    ...ICY, haz: ICY_HAZ,
    res: [['Water Ice', 4, 5], ['Organic Precursors', 2, 4, 0.7], ['Base Metals', 1, 3, 0.5], ['Deuterium', 1, 3, 0.5], ['Rare Earths', 1, 2, 0.3]],
    hooks: ['Long fine fractures cross salmon-coloured ice and dark fields of older ground',
      'Tidal stress has cracked this ochre ice into a web of dark lines',
      'Charcoal provinces stain a crust of orange ice scored by countless fractures'],
  });

  type('tholin-mosaic', (rng) => airless(rng, {
    colors: ['#dcaa84', '#8e563e', '#3a1c19', '#ecc9a8'], second: 0.2, dark: 0.4, accent: 0.07, scale: 1.15, warp: 0.6, streak: 1.9,
    filigree: 1.35, mottle: 0.55, grain: 0.75, flecks: 0.55, keep: 0.35, pits: 0.2, branch: 0.85, soft: 0.014, streakAxis: [0.75, -0.6, 0.2],
    fractures: 0.4, doubled: 0.25, fractureColor: '#3a1c17', fractureStrength: 0.8, fractureWidth: 0.7, fractureLength: 0.8, groove: 0.4,
  }, { density: 0.35, basins: 2 }), [
    ['cinnamon', ['#d89a72', '#8c4a34', '#331614', '#eabc9a']],
    ['umber', ['#d2ac8a', '#80583e', '#32201a', '#e6caac']],
    ['rose tholin', ['#dca696', '#8c5048', '#3a1a1e', '#eec4b8']],
  ], 'barren', {
    ...ICY, haz: ICY_HAZ,
    res: [['Organic Precursors', 4, 5], ['Water Ice', 3, 5, 0.85], ['Hydrocarbons', 2, 4, 0.6], ['Volatile Ices', 1, 3, 0.5], ['Base Metals', 1, 2, 0.35]],
    hooks: ['Maroon tholins, baked from frozen gases, spill across pale peach plains',
      'Ragged dark ground and bright ice meet along streaked, feathered borders',
      'Organic residue has stained this frozen world in sweeping fields of deep red-brown'],
  });

  type('sage-ice', (rng) => airless(rng, {
    colors: ['#d4d9d3', '#9cb0a8', '#496562', '#c0c7d5'], second: 0.15, dark: 0.24, accent: 0.07, scale: 1.45, warp: 0.6, streak: 1.8,
    filigree: 1.05, mottle: 0.28, grain: 0.7, flecks: 0.55, keep: 0.45, pits: 0.3, branch: 0.35, soft: 0.018,
    fractures: 0.4, doubled: 0.2, fractureColor: '#657a79', fractureStrength: 0.65, fractureWidth: 0.7, fractureLength: 0.5, groove: 0.4,
  }, { density: 0.55 }), [
    ['olive frost', ['#d7d9d1', '#a5aea0', '#58625a', '#c6cac8']],
    ['grey sage', ['#d4d7d6', '#a0aaaa', '#52605f', '#c4c8d2']],
    ['deep spruce', ['#d0d8d4', '#92aca6', '#35564f', '#bcc6d4']],
  ], 'barren', {
    ...ICY, ice: [65, 88], alb: 0.6, haz: ICY_HAZ,
    res: [['Water Ice', 5, 5], ['Silicates', 2, 3, 0.6], ['Deuterium', 2, 4, 0.55], ['Base Metals', 1, 3, 0.4], ['Rare Earths', 1, 2, 0.3]],
    hooks: ['Sage-green patches of mineral-rich ice break through a white crust',
      'Fresh frost lies over older slate-green ice that shows wherever it has worn through',
      'This bright ice world is blotched with soft greens from buried salts and silicates'],
  });

  type('teal-ice', (rng) => airless(rng, {
    colors: ['#bccad5', '#8aaeaa', '#4a7d79', '#dbe5ea'], second: 0.22, dark: 0.22, accent: 0.08, scale: 0.9, warp: 0.55, streak: 1.3,
    filigree: 0.7, mottle: 0.4, grain: 0.55, flecks: 0.25, keep: 0.5, pits: 0.5, soft: 0.045, lean: [0.1, 0.15, 1], leanBy: 0.17,
    fractures: 0.75, dense: 0.5, doubled: 0.15, fractureColor: '#223c42', fractureStrength: 0.92, fractureWidth: 0.78, fractureLength: 1.6, groove: 0.55,
  }, { density: 0.65, rays: 0.15 }), [
    ['lagoon', ['#bacdd8', '#82b0b8', '#3c7682', '#dae8ee']],
    ['jade', ['#c0d0cc', '#8cb2a0', '#477c66', '#dee9e4']],
    ['slate teal', ['#bcc6cf', '#8aa4a8', '#46686e', '#dae0e6']],
  ], 'barren', {
    ...ICY, ice: [70, 90], alb: 0.55, haz: ICY_HAZ,
    res: [['Water Ice', 5, 5], ['Deuterium', 2, 4, 0.65], ['Volatile Ices', 2, 4, 0.55], ['Organic Precursors', 1, 3, 0.4], ['Silicates', 1, 2, 0.35]],
    hooks: ['A broad teal province spreads across pale blue ice crossed by dark fractures',
      'Mineral-tinted ice wells up through thin cracks and floods the lowlands blue-green',
      'Smooth turquoise ice, lightly pitted, covers whole hemispheres of this frozen moon'],
  });

  type('ash-rust', (rng) => airless(rng, {
    colors: ['#a4a19d', '#77746f', '#302e34', '#8e5540'], second: 0.26, dark: 0.27, accent: 0.05, scale: 1.2, warp: 0.7, streak: 2.6,
    filigree: 1.05, mottle: 0.75, grain: 0.95, flecks: 0.65, keep: 0.65, pits: 0.7, soft: 0.022, streakAxis: [0.12, 1, 0],
    fractures: 0.18, fractureColor: '#34303a', fractureStrength: 0.6, fractureWidth: 0.8, fractureLength: 0.6, groove: 0.4,
  }, { density: 1.0, rays: 0.3, maxRadius: 0.035, depth: 0.8 }), [
    ['warm ash', ['#aaa398', '#7e756a', '#342f2e', '#965a34']],
    ['cold ash', ['#a0a3a6', '#72767b', '#2b2e37', '#8a4c42']],
    ['pale ash', ['#b6b3ae', '#898581', '#403e45', '#9a5e44']],
  ], 'barren', {
    ...ICY, d: [2.0, 3.2], ice: [25, 50], alb: 0.25, haz: ICY_HAZ,
    res: [['Base Metals', 3, 5], ['Water Ice', 3, 4, 0.8], ['Heavy Metals', 2, 4, 0.55], ['Rare Earths', 1, 3, 0.45], ['Organic Precursors', 1, 2, 0.3]],
    hooks: ['Charcoal bands and rust-red deposits streak a grey, pitted crust',
      'Iron-rich stains gather along the borders of soot-dark ground on this cold moon',
      'Grey frost, black dust and patches of rust record a long history of impacts'],
  });

  type('rose-slate', (rng) => airless(rng, {
    colors: ['#cbb3bd', '#9b95b2', '#596990', '#e0cdcb'], second: 0.34, dark: 0.3, accent: 0.14, scale: 2.1, warp: 0.8, streak: 1.4,
    filigree: 1.15, mottle: 0.9, grain: 0.85, flecks: 0.6, keep: 0.75, pits: 1, soft: 0.05,
    fractures: 0.08, fractureColor: '#625f7c', fractureStrength: 0.5, fractureWidth: 0.8, fractureLength: 0.5, groove: 0.3,
  }, { density: 1.25, rays: 0.15, maxRadius: 0.028, depth: 0.95, degradation: 0.4 }), [
    ['blush', ['#d0b6b6', '#a496a8', '#5e688a', '#e4d0c8']],
    ['lilac', ['#c5b6cc', '#978fb4', '#565e92', '#dccfdc']],
    ['frost rose', ['#c8bcc4', '#9aa0b6', '#52708e', '#ded8d8']],
  ], 'barren', {
    ...ICY, d: [1.7, 2.9], ice: [40, 65], haz: ICY_HAZ,
    res: [['Water Ice', 4, 5], ['Silicates', 3, 4, 0.75], ['Volatile Ices', 1, 3, 0.5], ['Rare Earths', 1, 3, 0.4], ['Base Metals', 1, 3, 0.45]],
    hooks: ['Rose-white frost and slate-blue rock mottle a surface dense with small craters',
      'Pink and blue ices swirl together beneath an unbroken record of impacts',
      'This rocky ice world wears pastel mottling pocked from pole to pole'],
  });

  type('jasper-marble', (rng) => weathered(rng, {
    colors: ['#87503f', '#ad9d92', '#3c4c62', '#5c2c26'], second: 0.2, dark: 0.3, accent: 0.16, scale: 1.5, warp: 0.9, streak: 1.9,
    filigree: 1.2, mottle: 0.85, grain: 0.85, flecks: 0.6, keep: 0.45, pits: 0, soft: 0.03, branch: 0.5, fractures: 0,
  }, {
    style: 'water', coverage: 0.46, density: 1, cirrus: 1.1, streaks: 1.7, turbulence: 1.5, cumulus: 0.2, stratocumulus: 0.3, cyclones: 1.2,
    color: '#e8e2de', systems: { fronts: { amount: 0.6 } },
  }, { preset: 'thin', density: 0.9, tint: [0.95, 0.98, 1.1] }), [
    ['red jasper', ['#8c4436', '#b09890', '#38455c', '#5a201e']],
    ['umber jasper', ['#7c503e', '#aa9a8c', '#3a4a58', '#4e2a1e']],
    ['rose jasper', ['#8a5254', '#b6a29e', '#404a66', '#5c2c34']],
  ], 'arid', {
    t: [-35, 15], p: [0.2, 0.7], w: [0, 0], ice: [0, 3], hab: [18, 36],
    haz: ['Water scarcity', ['Dust storms', 0.5], ['Thin atmosphere', 0.6]],
    res: [['Silicates', 4, 5], ['Rare Earths', 2, 4, 0.7], ['Base Metals', 3, 4, 0.7], ['Gemstones', 2, 3, 0.5], ['Solar Energy', 2, 4, 0.5]],
    hooks: ['Brick-red and slate-blue rock swirl together like polished jasper beneath thin cloud',
      'Folded bands of iron-red and blue-grey stone marble every continent of this dry world',
      'From orbit its ground looks like a single banded gemstone, brushed with white weather'],
  });

  type('crimson-ember', (rng) => {
    const world = airless(rng, {
      colors: ['#32211f', '#4c2824', '#140d0d', '#625650'], second: 0.3, dark: 0.32, accent: 0.035, scale: 1.5, warp: 1.0, streak: 2.0,
      filigree: 1.0, mottle: 0.5, grain: 0.8, flecks: 0.3, keep: 0.45, pits: 0.2, soft: 0.025, fractures: 0.3, fractureColor: '#120a0a',
      fractureStrength: 0.8, fractureWidth: 0.8, fractureLength: 0.7, groove: 0.4, glow: 1.4, glowColor: '#d81c0c', glowShare: 0.29,
    }, { density: 0.4 });
    world.surface.mosaic.glowShare = near(rng, 0.29, 0.18);
    // a thin hot haze rather than a vacuum
    return Object.assign(world, { atmosphere: { preset: 'lava', density: rng.range(0.28, 0.42) }, night: { glow: 1 } });
  }, [
    ['scarlet', ['#33201c', '#52261c', '#140c0a', '#665850'], '#ee2a08'],
    ['ruby', ['#2e1e22', '#4a2230', '#120b0e', '#5e5056'], '#cc0a24'],
    ['ember', ['#32241c', '#4c3020', '#140f0b', '#665a4e'], '#e8500a'],
  ], 'barren', {
    d: [3.8, 5.4], t: [320, 640], lo: [80, 180], hi: [200, 500], p: [0.02, 0.4], atm: 'lavaAir', ice: [0, 0], hab: [0, 4], alb: 0.08,
    haz: ['Extreme heat', 'Lava flows', ['Volcanic eruptions', 0.8], ['Toxic outgassing', 0.5]],
    res: [['Geothermal Energy', 5, 5], ['Heavy Metals', 3, 5, 0.85], ['Radioactives', 2, 3, 0.45], ['Volcanic Glass', 2, 4, 0.6], ['Precious Metals', 1, 3, 0.4]],
    hooks: ['Ragged fields of red molten ground break a near-black crust',
      'Its dark face smoulders crimson wherever the thin crust has given way',
      'Embers the size of continents glow beneath a faint, hot haze'],
  });

  type('storm-marble', (rng) => weathered(rng, {
    colors: ['#5e4638', '#8a6c56', '#2b2120', '#9a8c80'], second: 0.28, dark: 0.34, accent: 0.1, scale: 1.5, warp: 1.1, streak: 2.4,
    filigree: 0.9, mottle: 0.6, grain: 0.7, flecks: 0.3, keep: 0.4, pits: 0, soft: 0.025, fractures: 0,
  }, {
    style: 'water', coverage: 0.52, density: 1.1, cirrus: 1.3, streaks: 2, turbulence: 1.7, cumulus: 0.15, stratocumulus: 0.4, cyclones: 1.6,
    hurricanes: 1, scale: 1.4, color: '#ded8d2', systems: { fronts: { amount: 0.9 }, jets: { amount: 0.5, bands: 4, contrast: 0.7 } },
  }, { preset: 'thin', density: 0.8 }), [
    ['russet', ['#68402e', '#946450', '#321c18', '#a28a7c']],
    ['sandstone', ['#6e5a40', '#9a8262', '#342a1e', '#a89a86']],
    ['graphite', ['#524a46', '#7c7068', '#262222', '#969090']],
  ], 'arid', {
    t: [-20, 25], p: [0.6, 1.6], w: [0, 2], ice: [0, 3], hab: [22, 40],
    haz: ['Hurricane-force winds', ['Lightning storms', 0.6], ['Dust storms', 0.55], ['Water scarcity', 0.6]],
    res: [['Wind Energy', 4, 5], ['Base Metals', 3, 4, 0.8], ['Silicates', 2, 4, 0.6], ['Rare Earths', 1, 3, 0.45], ['Buried Aquifers', 1, 2, 0.3]],
    hooks: ['Long bands of storm cloud wrap a world of umber rock',
      'Winds that never rest drag white weather across its dark, bare continents',
      'Sweeping cloud and brown stone marble this restless dry planet'],
  });

  type('olive-marble', (rng) => weathered(rng, {
    colors: ['#74724a', '#a29c76', '#363c26', '#826234'], second: 0.26, dark: 0.3, accent: 0.1, scale: 1.4, warp: 0.95, streak: 2.0,
    filigree: 1.15, mottle: 0.85, grain: 0.85, flecks: 0.55, keep: 0.45, pits: 0, soft: 0.05, branch: 0.35, fractures: 0,
  }, {
    style: 'water', coverage: 0.46, density: 0.9, cirrus: 1.2, streaks: 1.8, turbulence: 1.4, cumulus: 0.2, stratocumulus: 0.2, cyclones: 0.8,
    color: '#e6e4d6', systems: { fronts: { amount: 0.5 } },
  }, { preset: 'thin', density: 1.0, tint: [1.0, 1.05, 0.9] }), [
    ['moss', ['#627048', '#929c76', '#2c3824', '#7a6832']],
    ['khaki', ['#827a50', '#aea67e', '#43412a', '#8a5c30']],
    ['bronze', ['#7a6a40', '#a89870', '#3a3420', '#8a5428']],
  ], 'arid', {
    t: [-15, 30], p: [0.5, 1.3], w: [0, 3], ice: [0, 3], hab: [28, 48],
    haz: [['Water scarcity', 0.6], ['Toxic outgassing', 0.45], ['Dust storms', 0.4]],
    res: [['Silicates', 4, 5], ['Base Metals', 3, 5, 0.8], ['Heavy Metals', 2, 4, 0.55], ['Rare Earths', 1, 3, 0.45], ['Sulfur', 1, 3, 0.35]],
    hooks: ['Olive and moss-dark minerals marble a quiet world under pale cloud',
      'Green-tinged rock, stained amber, folds across continents without a leaf on them',
      'Its olive ground is stone and mineral, however alive it looks from orbit'],
  });
})();
