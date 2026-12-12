// src/gen/presets/special.js — art direction for the eleven special terrestrial worlds.
// Every colour is authored as sRGB and converted with WS.core.color.hex; all values come from
// docs/FEATURES.md (or the defaults files). Each preset keeps per-seed variety through rng.
(function () {
  'use strict';
  const WS = window.WS;
  const C = WS.core.color;
  const hex = C.hex;
  const scale = C.scale;
  const merge = WS.gen.deepMerge;
  const preset = WS.gen.preset;

  // -------------------------------------------------------------------------------- tidally-locked
  // Fixed star-facing geometry; everything else is seed-driven.  Each seed picks a different
  // mineral crust, terminator belt, ice colour and sea, plus its own continent layout and weather,
  // so no world is a featureless disk and no two share a palette.
  preset('tidally-locked', (spec, rng) => {
    // Muted mineral crusts and sage/olive terminator belts: no saturated orange or bright green.
    const worlds = [
      { soil: '#7A4028', rock: '#5E3424', dust: '#B08A62', veg: '#454A32',
        ice: '#B8CEE4', sea: '#164A60', belt: '#555F40', glow: '#7FA6E0' },
      { soil: '#7A6238', rock: '#5E5030', dust: '#C0A878', veg: '#4A5240',
        ice: '#C6D8E6', sea: '#1C5464', belt: '#666848', glow: '#9ABEDC' },
      { soil: '#463A30', rock: '#332E2A', dust: '#6A5E52', veg: '#30382A',
        ice: '#A8BECE', sea: '#103E4E', belt: '#424A36', glow: '#7FA6C8' },
      { soil: '#8A5230', rock: '#66402A', dust: '#C8985A', veg: '#494A3A',
        ice: '#C2D8EE', sea: '#1A4A62', belt: '#565840', glow: '#84A8E0' },
    ];
    const w = rng.pick(worlds);
    merge(spec, {
      star: { temperature: Math.round(rng.range(3400, 3900)), intensity: 1.12 },
      display: { exposure: 1.18, adaptation: 1.75, tidallyLocked: true },
      sky: { nebula: 0.08, milkyWay: 0.3, tint: hex('#203040') },
      terrain: {
        continents: { count: rng.int(3, 7), fraction: rng.range(0.58, 0.82), fragmentation: rng.range(0.28, 0.62), shelf: rng.range(0.012, 0.04) },
        relief: { hills: rng.range(0.6, 1.3), highlands: rng.range(0.4, 1.1), roughness: rng.range(0.8, 1.5) },
        tectonics: { mountains: rng.range(0.3, 0.7), rifts: rng.range(0.25, 0.6), ridges: rng.range(0.25, 0.6) },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, activity: 0 },
        glaciers: { amount: 1.35, fjords: 0.85 },
        dunes: { coverage: 0.2 }, saltFlats: { coverage: 0.08 }, atolls: { density: 0 },
        islands: { density: 0.12 }, canyons: { strength: 0.1 },
      },
      ocean: {
        enabled: true, coverage: rng.range(0.18, 0.4), liquid: 'water',
        optics: {
          deep: hex(w.sea), sediment: hex(w.belt), foamColor: hex(w.dust),
          plankton: rng.range(0.2, 0.45), planktonColor: hex(w.belt), waves: 0.7,
        },
      },
      // Substellar hot crust, temperate terminator belt, antistellar ice; each seed sets its own values.
      climate: {
        equatorTemp: rng.range(58, 78), poleTemp: -rng.range(40, 66),
        humidity: rng.range(0.45, 0.75), windStrength: rng.range(0.9, 1.5),
      },
      hydrology: { rivers: { density: 0.75, liquid: true }, lakes: { enabled: true } },
      surface: {
        vegetation: 1.15, snow: 1, snowTemperature: -14, seaIce: 1.25, rockiness: 0.75, variation: 1.1,
        volcanicColor: 0, reefs: 0.55, sediment: 0.65,
        palette: {
          soil: hex(w.soil), soilDark: hex(w.rock), laterite: hex(w.soil),
          mud: hex(w.soil), clay: hex(w.dust), dust: hex(w.dust),
          sand: hex(w.dust), sandRed: hex(w.soil), sandPale: hex(w.dust),
          rock: hex(w.rock), rockDark: hex(w.soil), rockLight: hex(w.dust),
          limestone: hex(w.dust), basalt: hex(w.rock), scree: hex(w.soil),
          rainforest: hex(w.veg), forestTropical: hex(w.veg), forest: hex(w.veg),
          forestDry: hex(w.belt), boreal: hex(w.veg), grass: hex(w.belt),
          grassDry: hex(w.belt), savanna: hex(w.belt), shrub: hex(w.veg),
          tundra: hex(w.veg), moss: hex(w.veg), wetland: hex(w.sea),
          snow: hex(w.ice), snowDirty: hex(w.glow), ice: hex(w.ice),
          glacierIce: hex(w.ice), seaIce: hex(w.ice), iceBlue: hex(w.glow),
          beach: hex(w.dust), seabedShallow: hex(w.belt), seabedDeep: hex(w.sea),
          reef: hex(w.belt), carbonate: hex(w.dust),
        },
      },
      clouds: {
        coverage: 0.44, style: 'water', cyclones: 2.2, hurricanes: rng.int(2, 4), storminess: 2,
        itcz: 1.5, stratocumulus: 0.7, cumulus: 1.4, cirrus: 0.75, streaks: 0.7,
        amount: rng.range(0.8, 1.3), opacity: 1, color: hex(w.dust), highColor: hex(w.ice), shadow: 1,
      },
      atmosphere: {
        preset: 'thin', density: 1.05, haziness: rng.range(1.1, 1.45), tint: [1.3, 0.76, 0.52],
        rayleigh: { tau: [0.055, 0.028, 0.015], H: 0.0065 },
        aerosol: { tau: 0.04, albedo: hex(w.dust), H: 0.003, g: 0.7 },
        absorption: { tau: [0, 0, 0] },
        airglow: { color: hex(w.glow), strength: 0.65 }, aerial: 0.62,
      },
      night: { lights: 1.0, glow: 0.5, ambient: 1.8, pulse: 0, scatter: 0.3 },
      aurora: { intensity: 1.0, color: hex(w.glow), color2: hex(w.belt), color3: hex(w.dust) },
      rings: { enabled: false },
    });
  });

  // ------------------------------------------------------------------------------------ geothermal
  // Slate frost split by vent valleys whose mineralogy is chosen per seed: emerald / turquoise,
  // rust, ochre and sulphur deposits, never the same equal teal polka dots on every world.
  preset('geothermal', (spec, rng) => {
    // Each seed gets its own vent chemistry, so hues, spacing and placement all differ.
    const minerals = rng.pick([
      { emerald: '#1CAE82', turquoise: '#16B4A4', rust: '#8A5230', ochre: '#B89440', sulphur: '#C8B44C' },
      { emerald: '#1E9A6C', turquoise: '#159C92', rust: '#A04A28', ochre: '#C08A38', sulphur: '#D8B045' },
      { emerald: '#168C86', turquoise: '#128A9C', rust: '#7A4028', ochre: '#A88438', sulphur: '#B8A848' },
      { emerald: '#229870', turquoise: '#1AA08C', rust: '#965634', ochre: '#BE9448', sulphur: '#D0BE58' },
    ]);
    merge(spec, {
      star: { temperature: Math.round(rng.range(5200, 5900)), intensity: 0.96 },
      display: { exposure: 1.08, adaptation: 1.35 },
      sky: { nebula: 0.07, milkyWay: 0.3, tint: hex('#0E2A2E') },
      terrain: {
        heightScale: 0.011, normalStrength: 1.3,
        continents: { fraction: 0.91, count: rng.int(5, 8), fragmentation: 0.72 },
        tectonics: { mountains: 0.95, rifts: 1.9, ridges: 0.5, plates: rng.int(10, 16) },
        relief: { hills: 1.35, highlands: 0.7, oceanDepth: 0.16, roughness: 1.35 },
        volcanoes: { hotspots: rng.int(3, 5), arcs: 0.3, chains: 0.7, count: rng.int(16, 36), size: 0.7, height: 0.8, activity: 0.35 },
        lava: { enabled: false }, glaciers: { amount: 1.65, fjords: 0.65 },
        dunes: { coverage: 0 }, saltFlats: { coverage: 0 }, atolls: { density: 0 },
        canyons: { strength: 0.85, rifts: 1.4, depth: 1.4 }, craters: { density: 0.06, degradation: 0.85, rays: 0.1 },
        // Vent valleys follow the rifts; springs, colour bands and steam vary per seed (docs/FEATURES.md §3).
        features: [{
          name: 'geothermal',
          ventScale: rng.int(8, 20), ventWidth: rng.range(0.025, 0.075),
          ventDensity: rng.range(0.4, 0.8),
          valley: rng.range(0.55, 0.9), riftBoost: rng.range(0.75, 1.0),
          springScale: rng.int(6, 14), springs: rng.range(0.4, 0.78),
          springRadius: rng.range(0.22, 0.46), bands: rng.int(3, 7),
          steam: rng.range(0.55, 0.9), height: rng.range(0.05, 0.11),
          lineEmission: rng.range(0.9, 1.0), riftEmission: rng.range(0.9, 1.0),
          lineWidth: rng.range(0.02, 0.05), steamOpacity: rng.range(0.7, 0.95),
          hue: rng.range(0.05, 0.8), mineral: rng.range(0.15, 0.9),
          emerald: minerals.emerald, turquoise: minerals.turquoise,
          rust: minerals.rust, ochre: minerals.ochre, sulphur: minerals.sulphur,
          dayGlow: rng.range(0.028, 0.05), nightGain: rng.range(0.95, 1.35),
        }],
      },
      ocean: {
        enabled: true, coverage: rng.range(0.05, 0.1), liquid: 'water',
        optics: {
          deep: hex('#124A52'), sediment: hex('#1C8A70'),
          emissive: scale(hex('#1C8A70'), 0.005), foam: 0.2, waves: 0.4,
          plankton: 0, absorb: [900, 220, 140],
        },
      },
      climate: { equatorTemp: rng.range(-8, 0), poleTemp: -rng.range(42, 56), humidity: rng.range(0.24, 0.38) },
      hydrology: { rivers: { density: 1.25, liquid: true }, lakes: { enabled: true, polar: 0 } },
      surface: {
        vegetation: 0.32, snow: 0.55, snowTemperature: -14, seaIce: 0.12, rockiness: 1.6, variation: 1.15,
        volcanicColor: 1.1, lavaGlow: 0.9,
        palette: {
          soil: hex('#28323E'), soilDark: hex('#1A222A'), laterite: hex('#8A5230'),
          sand: hex('#9AB0C0'), sandPale: hex('#B8CCD8'), sandRed: hex('#6E5238'),
          rock: hex('#28323E'), rockDark: hex('#1A2028'), rockLight: hex('#9AB0C0'),
          basalt: hex('#28323E'), scree: hex('#5E6E7E'), limestone: hex('#9AB0C0'),
          volcanicRock: hex('#1A2028'), ash: hex('#9AB0C0'), sulfur: hex('#B89440'),
          rainforest: hex('#1E8A70'), forest: hex('#1C8068'), grass: hex('#1E8A70'),
          moss: hex('#1A8A7E'), wetland: hex('#168078'), shrub: hex('#1C8068'),
          snow: hex('#9AB0C0'), snowDirty: hex('#7A8C9C'), ice: hex('#9AB0C0'),
          glacierIce: hex('#B8CCD8'), seaIce: hex('#9AB0C0'), iceBlue: hex('#6A90A8'),
          beach: hex('#9AB0C0'), seabedShallow: hex('#1C8A70'), seabedDeep: hex('#124A52'),
          lakeBed: hex('#168078'), riverBed: hex('#1C8A70'),
        },
      },
      clouds: {
        coverage: 0.28, style: 'water', cyclones: 0.6, stratocumulus: 0.8, cumulus: 0.5,
        cirrus: 0.85, streaks: 0.7, storminess: 0.4,
        amount: 0.6, opacity: 0.7, color: hex('#9AB0C0'), highColor: hex('#6A8A88'), shadow: 0.8,
      },
      atmosphere: {
        preset: 'steam', density: 0.78, haziness: 0.9, tint: [0.65, 1.0, 1.05],
        rayleigh: { tau: [0.012, 0.028, 0.034], H: 0.007 },
        aerosol: { tau: 0.022, albedo: hex('#9AB0C0') }, absorption: { tau: [0, 0, 0] },
        airglow: { color: hex(minerals.emerald), strength: 0.4 }, aerial: 0.5,
      },
      night: { lights: 0.5, glow: 0.95, ambient: 1.1, pulse: 0.08, scatter: 0.35 },
      aurora: { intensity: 0.4, color: hex(minerals.emerald), color2: hex(minerals.turquoise), color3: hex('#9AB0C0') },
      rings: { enabled: false },
    });
  });

  // --------------------------------------------------------------------------------- bioluminescent
  // Dim indigo world, glowing coasts, cyan / magenta / emerald light floods the bright night side.
  preset('bioluminescent', (spec, rng) => {
    const bloom = rng.chance(0.5) ? '#00F0E0' : '#30FF90';
    const accent = rng.chance(0.5) ? '#C048F0' : '#00F0E0';
    // The limb glow hue belongs to the seed; the coastal / delta / forest glows stay bright.
    const limb = rng.pick(['#7FA6E0', '#D078E0', '#68C8B8', '#8A90E8', '#5AB0D8']);
    merge(spec, {
      star: { temperature: Math.round(rng.range(4300, 5000)), intensity: 0.62 },
      display: { exposure: 0.96, adaptation: 2.0 },
      sky: { nebula: 0.1, milkyWay: 0.35, tint: hex('#201848') },
      terrain: {
        heightScale: 0.006,
        continents: { fraction: rng.range(0.32, 0.4), count: rng.int(10, 16), size: 0.5, fragmentation: 0.94, shelf: 0.04 },
        islands: { density: rng.range(0.75, 0.95), archipelago: rng.range(0.75, 0.95) },
        tectonics: { mountains: 0.25, ridges: 0.5, transforms: 0.6 },
        relief: { hills: 0.45, highlands: 0.4, roughness: 0.8 },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, activity: 0 },
        glaciers: { amount: 0.1 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0 },
        atolls: { density: 0.65 }, canyons: { strength: 0.08 },
        // Living colonies glow along coasts, reefs, deltas and forest patches.  The plugin, not
        // a city grid, is the night-side hero; ranges/variety come from its defaults + this rng.
        features: [{
          name: 'bioluminescent',
          patchScale: rng.int(6, 12), accent: rng.range(0.6, 0.9), pattern: rng.range(0.55, 0.9),
          coast: rng.range(0.85, 1.0), delta: rng.range(0.85, 1.0), forest: rng.range(0.6, 0.85),
          dayGlow: rng.range(0.06, 0.09), nightGain: rng.range(0.95, 1.35),
        }],
      },
      ocean: {
        enabled: true, coverage: rng.range(0.6, 0.68), liquid: 'water',
        optics: {
          deep: hex('#060A30'), sediment: hex('#00F0E0'), foamColor: hex('#00F0E0'),
          emissive: scale(hex('#060A30'), 0.01), plankton: 0.85, planktonColor: hex(bloom),
          waves: 0.6, wind: 4,
        },
      },
      climate: { equatorTemp: rng.range(10, 16), poleTemp: -rng.range(4, 10), humidity: rng.range(0.72, 0.88) },
      hydrology: { rivers: { density: 1.2, liquid: true }, lakes: { enabled: true } },
      surface: {
        vegetation: 0.7, snow: 0.03, snowTemperature: -24, seaIce: 0, rockiness: 0.45, variation: 1.25,
        // Keep civic lamps faint: the plugin's coastal / delta / forest glow owns the night side.
        reefs: 1.5, sediment: 0.7, civilization: rng.range(0.12, 0.24), urbanisation: 0.7, roads: 0.8,
        lightColor: hex(accent),
        palette: {
          soil: hex('#141040'), soilDark: hex('#0A0828'), laterite: hex('#2A1858'),
          mud: hex('#141040'), clay: hex('#2A1858'), dust: hex('#3A2A70'),
          sand: hex('#2A1858'), sandPale: hex('#4A3A80'), sandRed: hex('#502078'),
          rock: hex('#2A1858'), rockDark: hex('#141040'), rockLight: hex('#4A2A80'),
          basalt: hex('#141040'), scree: hex('#3A2A70'), limestone: hex('#4A3A80'),
          rainforest: hex('#2A1858'), forestTropical: hex('#2A1858'), forest: hex('#141040'),
          forestDry: hex('#3A2A70'), boreal: hex('#141040'), grass: hex('#2A1858'),
          grassDry: hex('#3A2A70'), savanna: hex('#2A1858'), shrub: hex('#2A1858'),
          tundra: hex('#2A1858'), moss: hex('#1A1A4A'), wetland: hex('#2A1A58'), crop: hex('#2A1858'),
          snow: hex('#8A80C0'), ice: hex('#6A60A8'), seaIce: hex('#4A3A80'),
          urban: hex('#2A1858'),
          beach: hex('#00F0E0'), seabedShallow: hex(accent), seabedDeep: hex('#060A30'),
          reef: hex('#00F0E0'), carbonate: hex('#30FF90'), lakeBed: hex('#060A30'),
          lightWarm: hex(accent), lightWhite: hex('#30FF90'), lightCool: hex('#00F0E0'),
        },
      },
      clouds: {
        coverage: 0.15, style: 'water', cyclones: 0.4, stratocumulus: 0.5, cumulus: 0.4,
        cirrus: 0.5, storminess: 0.3,
        amount: 0.45, opacity: 0.55, color: hex('#6A6090'), highColor: hex('#9A70C0'),
      },
      atmosphere: {
        preset: 'violet', density: 0.9, haziness: 0.55, tint: [0.42, 0.3, 0.95],
        rayleigh: { tau: [0.026, 0.02, 0.12], H: 0.009 },
        aerosol: { tau: 0.022, albedo: hex('#8060C0') },
        absorption: { tau: [0.02, 0.06, 0.004], alt: 0.018, width: 0.012 },
        airglow: { color: hex(limb), strength: 1.35 }, aerial: 0.7,
      },
      night: { lights: 2.5, glow: 1.7, ambient: 1.15, pulse: 0.65, scatter: 0.65 },
      aurora: { intensity: 1.15, color: hex('#00F0E0'), color2: hex(accent), color3: hex('#30FF90') },
      rings: { enabled: false },
    });
  });

  // ---------------------------------------------------------------------------------------- fungal
  // Wine / umber / ochre mycelium carpets under a muted bone-spore haze; no stamped pink decals.
  preset('fungal', (spec, rng) => {
    merge(spec, {
      star: { temperature: Math.round(rng.range(4600, 5200)), intensity: 1.0 },
      display: { exposure: 1.2, adaptation: 1.4 },
      sky: { nebula: 0.12, milkyWay: 0.4, tint: hex('#3A1840') },
      terrain: {
        heightScale: 0.007,
        continents: { fraction: 0.55, count: rng.int(5, 8), fragmentation: 0.8, shelf: 0.03 },
        tectonics: { mountains: 0.45, rifts: 0.5, plates: rng.int(10, 16) },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, activity: 0 },
        glaciers: { amount: 0 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0.1 },
        atolls: { density: 0 }, canyons: { strength: 0.2 }, craters: { density: 0.03 },
        // Branching mycelium colonies, wine / umber / ochre carpets and soft bone spore dust.
        features: [{
          name: 'fungal',
          ringScale: rng.int(5, 9), rings: rng.int(3, 7), jitter: rng.range(0.45, 0.95),
          colonies: rng.range(0.5, 0.88), height: rng.range(0.05, 0.1),
          coverage: rng.range(0.72, 0.95), spores: rng.range(0.6, 0.95),
          sporeScale: rng.int(50, 90), dayGlow: rng.range(0.005, 0.01),
          nightGain: rng.range(0.06, 0.13),
          plum: '#5A3446', magenta: '#8A4A5E', ochre: '#B08A48',
          sporeColor: '#D8C8AC', ringColor: '#7A4A5A', pink: '#C87A96',
        }],
      },
      ocean: {
        enabled: true, coverage: rng.range(0.42, 0.5), liquid: 'water',
        optics: {
          deep: hex('#2E2226'), sediment: hex('#8A6A4A'), foamColor: hex('#E8D8C0'),
          plankton: 0.3, planktonColor: hex('#B08A48'), waves: 0.7,
        },
      },
      climate: { equatorTemp: rng.range(22, 28), poleTemp: rng.range(2, 8), humidity: rng.range(0.7, 0.85) },
      surface: {
        vegetation: 1.45, snow: 0, seaIce: 0, rockiness: 0.55, variation: 1.3,
        reefs: 0.4, sediment: 0.5,
        palette: {
          soil: hex('#6A4A3E'), soilDark: hex('#3A2A26'), laterite: hex('#8A5A3E'),
          mud: hex('#4A362E'), clay: hex('#7A5240'), dust: hex('#D8C8A4'),
          sand: hex('#C8B896'), sandPale: hex('#E8DCC4'), sandRed: hex('#9A6242'),
          rock: hex('#6A5246'), rockDark: hex('#3A2C28'), rockLight: hex('#B09A7C'),
          basalt: hex('#332A2A'), scree: hex('#8A7460'), limestone: hex('#D8C8A4'),
          rainforest: hex('#7A4238'), forestTropical: hex('#8A4C3C'), forest: hex('#6A4034'),
          forestDry: hex('#A06A44'), boreal: hex('#5A3A30'), grass: hex('#A67E4C'),
          grassDry: hex('#C6A470'), savanna: hex('#A8784C'), shrub: hex('#7A4636'),
          steppe: hex('#B08A54'), tundra: hex('#6A5246'), moss: hex('#7E5038'),
          wetland: hex('#3A302A'), crop: hex('#A8784C'), stubble: hex('#D8C8A4'),
          snow: hex('#EDE4D0'), ice: hex('#D8C8AC'), seaIce: hex('#D8C8A4'),
          beach: hex('#C8B896'), seabedShallow: hex('#6A5040'), seabedDeep: hex('#2E2226'),
          reef: hex('#8A5A3E'), carbonate: hex('#D8C8A4'),
        },
      },
      clouds: {
        coverage: 0.42, style: 'spore', cyclones: rng.range(1.2, 2.0), hurricanes: rng.int(1, 3),
        stratocumulus: 0.8, cumulus: 1.0, cirrus: 0.7, storminess: 0.7,
        amount: 0.9, opacity: 0.85, color: hex('#D8C0B0'), highColor: hex('#E8D8C0'),
      },
      atmosphere: {
        preset: 'fungal', density: 1.0, haziness: 1.1, tint: [1.1, 0.86, 0.78],
        aerosol: { tau: 0.11, albedo: hex('#D8B8A0'), H: 0.004, g: 0.7 },
        airglow: { color: hex('#C88AA0'), strength: 0.6 },
      },
      night: { lights: 0.7, glow: 0.35, ambient: 1.25, pulse: 0.25, scatter: 0.35 },
      aurora: { intensity: 0.4, color: hex('#C88AA0'), color2: hex('#B08A48'), color3: hex('#8A4A5E') },
      rings: { enabled: false },
    });
  });

  // ------------------------------------------------------------------------------------- tomb-world
  // Ash-olive ruins, dark basins, a dirty brown-yellow sky and fallout light whose hue and reach
  // are chosen per seed, so the limb glow is never the same vivid green on every world.
  preset('tomb-world', (spec, rng) => {
    // Muted fallout tints: the limb and cracks stay coloured but never a vivid yellow-green blotch.
    const fallout = rng.pick([
      { crack: '#9CC848', light: '#C8DE9C', haze: '#9C9060' },
      { crack: '#B8BC58', light: '#D6D8A8', haze: '#A89868' },
      { crack: '#7AC070', light: '#B4D4A8', haze: '#8E9A70' },
      { crack: '#C8AC58', light: '#DDD0A0', haze: '#AFA05C' },
    ]);
    merge(spec, {
      star: { temperature: Math.round(rng.range(4100, 4700)), intensity: 0.9 },
      display: { exposure: 0.98, adaptation: 1.4 },
      sky: { nebula: 0.14, milkyWay: 0.4, tint: hex('#4A2E14') },
      terrain: {
        heightScale: rng.range(0.009, 0.015),
        continents: { fraction: rng.range(0.55, 0.78), count: rng.int(4, 8), fragmentation: rng.range(0.6, 0.88) },
        relief: { hills: rng.range(0.7, 1.3), highlands: rng.range(0.5, 1.1), roughness: rng.range(0.9, 1.5) },
        tectonics: { mountains: rng.range(0.3, 0.6), plates: rng.int(8, 13), oldOrogens: 1.4 },
        volcanoes: { hotspots: rng.int(1, 2), arcs: 0.2, activity: 0.06 },
        craters: { density: rng.range(0.1, 0.22), basins: rng.int(1, 3), rays: 0.1, degradation: rng.range(0.7, 0.92), depth: rng.range(0.6, 0.9) },
        canyons: { strength: 0.55, mesas: 0.7, terraces: 0.45, strata: 0.6, rifts: 1 },
        dunes: { coverage: 0.45, scale: 1.2 }, saltFlats: { coverage: 0.4 },
        glaciers: { amount: 0.2 }, atolls: { density: 0 },
        // Dead city districts broken by decay and rimmed craters; fallout glow varies per seed (§3).
        features: [{
          name: 'tomb-world',
          districtScale: rng.int(7, 11), blockScale: rng.int(22, 32),
          broken: rng.range(0.62, 0.85), gridBreak: rng.range(0.68, 0.92),
          height: rng.range(0.05, 0.075),
          crackScale: rng.int(13, 20), crackWidth: rng.range(0.25, 0.5),
          crackDensity: rng.range(0.65, 0.85), rubble: rng.range(0.45, 0.7),
          craterDensity: rng.range(0.55, 0.9), ruinContrast: rng.range(1.35, 1.9),
          glowCover: rng.range(0.5, 0.85), glowIntensity: rng.range(0.8, 1.25),
          crack: fallout.crack, stain: fallout.haze,
          dayGlow: rng.range(0.007, 0.013), nightGain: rng.range(0.85, 1.2),
        }],
      },
      ocean: {
        enabled: true, coverage: rng.range(0.3, 0.38), liquid: 'water',
        optics: {
          deep: hex('#101C10'), sediment: hex('#6F6A48'), foamColor: hex(fallout.crack),
          plankton: 0.1, planktonColor: hex(fallout.crack),
        },
      },
      climate: { equatorTemp: rng.range(10, 16), poleTemp: -rng.range(14, 22), humidity: rng.range(0.2, 0.32) },
      hydrology: { rivers: { density: 0.7, liquid: false }, lakes: { enabled: false } },
      surface: {
        vegetation: 0.35, snow: 0.1, snowTemperature: -24, seaIce: 0.15, rockiness: 1.5, variation: 1.25,
        darkTerrain: rng.range(0.38, 0.65), volcanicColor: 1.0, craterContrast: rng.range(1.2, 1.6),
        civilization: rng.range(0.3, 0.45), urbanisation: 1.3, roads: 1.0,
        lightColor: hex(fallout.crack),
        palette: {
          soil: hex('#3E3A30'), soilDark: hex('#24221C'), laterite: hex('#6F6A48'),
          mud: hex('#3E3A30'), clay: hex('#6F6A48'), dust: hex('#8A8460'),
          sand: hex('#6F6A48'), sandPale: hex('#A8A47A'), sandRed: hex('#5A5028'),
          rock: hex('#6F6A48'), rockDark: hex('#3E3A30'), rockLight: hex('#9A9668'),
          basalt: hex('#3E3A30'), scree: hex('#6F6A48'), limestone: hex('#A8A47A'),
          strata1: hex('#3E3A30'), strata2: hex('#6F6A48'), strata3: hex('#4E4A34'), strata4: hex(fallout.crack),
          volcanicRock: hex('#3E3A30'), ash: hex('#6F6A48'), sulfur: hex(fallout.crack), lavaCrust: hex('#24221C'),
          rainforest: hex('#3E3A30'), forest: hex('#4A5030'), forestDry: hex('#6F6A48'),
          grass: hex('#6F6A48'), grassDry: hex('#8A8460'), savanna: hex('#6F6A48'),
          shrub: hex('#4A5030'), steppe: hex('#6F6A48'), tundra: hex('#4A5030'),
          moss: hex('#4A5030'), wetland: hex('#101C10'), crop: hex('#4A5030'),
          snow: hex('#A8A47A'), snowDirty: hex('#8A8460'), ice: hex('#7A7848'), seaIce: hex('#6F6A48'),
          urban: hex('#3E3A30'), lightWarm: hex(fallout.crack), lightWhite: hex(fallout.light), lightCool: hex(fallout.crack),
          beach: hex('#8A8460'), seabedShallow: hex('#6F6A48'), seabedDeep: hex('#101C10'),
        },
      },
      clouds: {
        coverage: 0.36, style: 'ash', cyclones: 0.6, stratocumulus: 0.7, cumulus: 0.6,
        cirrus: 0.55, storminess: 0.6, hurricanes: 0,
        amount: 0.9, opacity: 0.9, color: hex('#6A6240'), highColor: hex('#8A8058'),
      },
      atmosphere: {
        preset: 'tomb', density: 1.15, haziness: 1.3, tint: [1.05, 0.85, 0.5],
        rayleigh: { tau: [0.022, 0.05, 0.07], H: 0.009 },
        aerosol: { tau: 0.3, albedo: hex(fallout.haze), H: 0.005, g: 0.64 },
        absorption: { tau: [0.006, 0.02, 0.04] },
        airglow: { color: hex(fallout.crack), strength: 0.8 }, aerial: 0.8,
      },
      night: { lights: 1.2, glow: 0.9, ambient: 1.05, pulse: 0.06, scatter: 0.5, lightning: 0.5, lightningColor: hex(fallout.crack) },
      aurora: { intensity: 0.45, color: hex(fallout.crack), color2: hex(fallout.haze), color3: hex('#4A5030') },
      rings: { enabled: false },
    });
  });

  // ------------------------------------------------------------------------------------ relic-world
  // Precursor ruins on a crust whose rock / vegetation / sea palette is chosen per seed, so every
  // world has its own identity instead of the same gold-and-teal stamp field.
  preset('relic-world', (spec, rng) => {
    const crusts = [
      { rock: '#6A4A20', rockDark: '#3A2814', rockLight: '#C09A3C', sand: '#C09A3C',
        veg: '#1F7A66', sea: '#0E4E5E', seaBed: '#1F7A66', metal: '#FFC85A', haze: '#FFD278' },
      { rock: '#4A4034', rockDark: '#2A241E', rockLight: '#BCA47C', sand: '#C0AA84',
        veg: '#4E6850', sea: '#123E56', seaBed: '#3E6A72', metal: '#E8C878', haze: '#EED3A0' },
      { rock: '#46382A', rockDark: '#282018', rockLight: '#A07C48', sand: '#9A7C50',
        veg: '#5E7044', sea: '#123E52', seaBed: '#2E6A72', metal: '#D8A850', haze: '#ECC078' },
      { rock: '#3A4248', rockDark: '#1E262C', rockLight: '#84909A', sand: '#84909A',
        veg: '#2E665C', sea: '#0E3448', seaBed: '#1E6A78', metal: '#C8B078', haze: '#C8D8D8' },
    ];
    const crust = rng.pick(crusts);
    merge(spec, {
      star: { temperature: Math.round(rng.range(5400, 6000)), intensity: 1.06 },
      display: { exposure: 1.18, adaptation: 1.5 },
      sky: { nebula: 0.09, milkyWay: 0.32, tint: hex('#18383E') },
      terrain: {
        heightScale: 0.0085, normalStrength: 1.15,
        continents: { fraction: rng.range(0.38, 0.68), count: rng.int(3, 7), fragmentation: rng.range(0.3, 0.7) },
        relief: { hills: rng.range(0.6, 1.2), highlands: rng.range(0.5, 1.1), roughness: rng.range(0.8, 1.3) },
        tectonics: { mountains: rng.range(0.3, 0.7), plateaus: rng.range(1.0, 1.8), oldOrogens: 1.4, plates: rng.int(8, 14) },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, activity: 0 },
        craters: { density: 0.04, degradation: 0.9, rays: 0.1 },
        canyons: { strength: 0.52, mesas: 0.9, terraces: 0.85, strata: 1.0 },
        dunes: { coverage: 0.18 }, saltFlats: { coverage: 0.15 },
        glaciers: { amount: 0 }, atolls: { density: 0 },
        // Eroded precursor remains; overgrowth and crack-light intensity vary per seed (§3).
        features: [{
          name: 'relic-world',
          siteScale: rng.int(3, 7), density: rng.range(0.6, 0.95),
          inland: rng.range(0.2, 0.7), jitter: rng.range(0.6, 1.0),
          ringRadius: rng.range(0.24, 0.42), radiusVariation: rng.range(0.55, 0.95),
          ringWidth: rng.range(0.015, 0.038),
          spokes: rng.int(4, 11), spokeWidth: rng.range(0.008, 0.022),
          plazaRadius: rng.range(0.06, 0.15), height: rng.range(0.06, 0.13),
          growth: rng.range(0.35, 0.75), glyphs: rng.range(0.5, 0.95),
          glyphBright: rng.range(0.95, 1.5), glyphVisibility: rng.range(1.1, 1.8),
          overgrowthMix: rng.range(0.5, 0.88), dayGlow: rng.range(0.022, 0.04),
          bronze: crust.rockLight, bronzeDark: crust.rockDark,
          gold: crust.metal, teal: crust.veg, growthDark: crust.seaBed,
          nightGain: rng.range(0.95, 1.35),
        }],
      },
      ocean: {
        enabled: true, coverage: rng.range(0.42, 0.58), liquid: 'water',
        optics: {
          deep: hex(crust.sea), sediment: hex(crust.sand), foamColor: hex(crust.metal),
          plankton: 0.2, planktonColor: hex(crust.veg),
        },
      },
      climate: { equatorTemp: rng.range(26, 30), poleTemp: rng.range(0, 6), humidity: rng.range(0.45, 0.6) },
      surface: {
        vegetation: 0.5, snow: 0, seaIce: 0, rockiness: rng.range(1.15, 1.6), variation: rng.range(1.15, 1.65), metalness: rng.range(0.6, 0.85),
        civilization: rng.range(0.28, 0.42), urbanisation: 1.4, roads: 1.1,
        lightColor: hex(crust.metal),
        palette: {
          soil: hex(crust.rock), soilDark: hex(crust.rockDark), laterite: hex(crust.rockLight),
          mud: hex(crust.rock), clay: hex(crust.rockLight), dust: hex(crust.sand),
          sand: hex(crust.sand), sandPale: hex(crust.rockLight), sandRed: hex(crust.rock),
          rock: hex(crust.rock), rockDark: hex(crust.rockDark), rockLight: hex(crust.rockLight),
          basalt: hex(crust.rockDark), scree: hex(crust.rock), limestone: hex(crust.sand),
          strata1: hex(crust.rockDark), strata2: hex(crust.rockLight), strata3: hex(crust.rock), strata4: hex(crust.metal),
          rainforest: hex(crust.veg), forestTropical: hex(crust.veg), forest: hex(crust.veg),
          forestDry: hex(crust.veg), boreal: hex(crust.veg), grass: hex(crust.veg),
          grassDry: hex(crust.veg), savanna: hex(crust.veg), shrub: hex(crust.veg),
          tundra: hex(crust.veg), moss: hex(crust.veg), wetland: hex(crust.sea),
          snow: hex(crust.rockLight), ice: hex(crust.seaBed), seaIce: hex(crust.veg),
          urban: hex(crust.rockLight), lightWarm: hex(crust.metal), lightWhite: hex(crust.veg), lightCool: hex(crust.seaBed),
          beach: hex(crust.sand), seabedShallow: hex(crust.seaBed), seabedDeep: hex(crust.sea),
          reef: hex(crust.veg), carbonate: hex(crust.sand),
        },
      },
      clouds: {
        coverage: 0.2, style: 'water', cyclones: 0.4, stratocumulus: 0.5, cumulus: 0.6,
        cirrus: 0.4, storminess: 0.3,
        amount: 0.75, opacity: 0.8, color: hex(crust.haze), highColor: hex(crust.metal),
      },
      atmosphere: {
        preset: 'relic', density: 1.05, haziness: 1.1, tint: [1.3, 1.04, 0.56],
        rayleigh: { tau: [0.068, 0.052, 0.022], H: 0.008 },
        aerosol: { tau: 0.1, albedo: hex(crust.haze), H: 0.0038, g: 0.72 },
        airglow: { color: hex(crust.metal), strength: 0.85 }, aerial: 0.65,
      },
      night: { lights: 1.1, glow: 0.85, ambient: 1.45, pulse: 0.05, scatter: 0.65 },
      aurora: { intensity: 0.7, color: hex(crust.veg), color2: hex(crust.metal), color3: hex(crust.rockLight) },
      rings: { enabled: false },
    });
  });

  // ----------------------------------------------------------------------------------- ecumenopolis
  // Graphite-umber city planet, steel reservoirs, smoggy orange sky, dense amber and white lights.
  preset('ecumenopolis', (spec, rng) => {
    merge(spec, {
      star: { temperature: Math.round(rng.range(4900, 5500)), intensity: 1.05 },
      display: { exposure: 1.12, adaptation: 1.75 },
      sky: { nebula: 0.08, milkyWay: 0.3, tint: hex('#182232') },
      terrain: {
        heightScale: 0.005, normalStrength: 1.45,
        continents: { fraction: rng.range(0.75, 0.82), count: rng.int(3, 6), fragmentation: 0.35, shelf: 0.014 },
        tectonics: { mountains: 0.08, plates: rng.int(6, 10), rifts: 0.25, oldOrogens: 0.2 },
        relief: { hills: 0.25, highlands: 0.25, oceanDepth: 0.25, roughness: 0.65 },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, activity: 0 },
        canyons: { strength: 0.12, mesas: 0.55, terraces: 0.8, strata: 0.5 },
        glaciers: { amount: 0 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0.02 },
        atolls: { density: 0 }, craters: { density: 0 },
        // The megacity itself: one continuous city over every land texel.  Ranges/variety from
        // the plugin defaults, with a few per-seed choices here (docs/FEATURES.md §3).
        features: [{
          name: 'ecumenopolis',
          districts: rng.int(3, 5), blocks: rng.int(26, 40), height: rng.range(0.08, 0.12),
          trench: rng.range(0.6, 0.85), avenue: rng.range(0.5, 0.75),
          reservoirs: rng.range(0.35, 0.6), dayGlow: rng.range(0.02, 0.04),
          nightGain: rng.range(0.7, 0.9),
        }],
      },
      ocean: {
        enabled: true, coverage: rng.range(0.18, 0.25), liquid: 'water',
        optics: { deep: hex('#12303E'), sediment: hex('#2C5A70'), foamColor: hex('#CFE4FF'), plankton: 0, waves: 0.4 },
      },
      climate: { equatorTemp: rng.range(20, 25), poleTemp: rng.range(4, 10), humidity: rng.range(0.55, 0.7) },
      hydrology: { rivers: { density: 1.4, liquid: true }, lakes: { enabled: true } },
      surface: {
        vegetation: 0.08, snow: 0, seaIce: 0, rockiness: 1.1, variation: 1.1, metalness: 0.45,
        civilization: 0.5, urbanisation: 1.0, roads: 0.8,
        lightColor: hex('#FFB44A'),
        palette: {
          soil: hex('#4A423C'), soilDark: hex('#2A2420'), laterite: hex('#8A7A68'),
          mud: hex('#3A322C'), clay: hex('#8A7A68'), dust: hex('#7A6C5C'),
          sand: hex('#8A7A68'), sandPale: hex('#A89884'), sandRed: hex('#6A5644'),
          rock: hex('#4A423C'), rockDark: hex('#2A2420'), rockLight: hex('#8A7A68'),
          basalt: hex('#2A2420'), scree: hex('#6A5E54'), limestone: hex('#A89884'),
          strata1: hex('#2A2420'), strata2: hex('#4A423C'), strata3: hex('#8A7A68'), strata4: hex('#A89884'),
          rainforest: hex('#4A4C38'), forest: hex('#5A5A40'), forestDry: hex('#6A6248'),
          grass: hex('#666446'), grassDry: hex('#8A8060'), savanna: hex('#6A6248'),
          shrub: hex('#5A5A40'), steppe: hex('#6A6248'), tundra: hex('#5A5A40'),
          snow: hex('#B8B8B0'), ice: hex('#98A8B0'), seaIce: hex('#6A6058'),
          urban: hex('#8A7A68'), lightWarm: hex('#FFB44A'), lightWhite: hex('#CFE4FF'), lightCool: hex('#CFE4FF'),
          beach: hex('#8A7A68'), seabedShallow: hex('#2C5A70'), seabedDeep: hex('#12303E'),
        },
      },
      clouds: {
        coverage: 0.24, style: 'ash', cyclones: 0.3, stratocumulus: 0.85, cumulus: 0.4,
        cirrus: 0.75, streaks: 0.7, storminess: 0.35,
        amount: 0.72, opacity: 0.62, color: hex('#C89E78'), highColor: hex('#E2B88E'),
      },
      atmosphere: {
        preset: 'smog', density: 1.12, haziness: 1.25, tint: [1.35, 0.84, 0.44],
        rayleigh: { tau: [0.058, 0.044, 0.024], H: 0.008 },
        aerosol: { tau: 0.22, albedo: hex('#E89850'), H: 0.0045, g: 0.72 },
        absorption: { tau: [0.002, 0.015, 0.05] },
        airglow: { color: hex('#FFB44A'), strength: 0.85 }, aerial: 0.78,
      },
      night: { lights: 1.2, glow: 0.4, ambient: 0.85, pulse: 0, scatter: 0.45 },
      aurora: { intensity: 0.35, color: hex('#CFE4FF'), color2: hex('#FFB44A'), color3: hex('#8A7A68') },
      rings: { enabled: false },
    });
  });

  // ------------------------------------------------------------------------------------- hive-world
  // Wet crimson-purple flesh, glowing amber pustules and dark ichor under a maroon spore mist.
  preset('hive-world', (spec, rng) => {
    merge(spec, {
      star: { temperature: Math.round(rng.range(3900, 4500)), intensity: 0.98 },
      display: { exposure: 1.12, adaptation: 1.6 },
      sky: { nebula: 0.11, milkyWay: 0.38, tint: hex('#30101C') },
      terrain: {
        heightScale: 0.008,
        continents: { fraction: rng.range(0.42, 0.5), count: rng.int(4, 7), fragmentation: 0.82, shelf: 0.025 },
        tectonics: { mountains: 0.4, rifts: 0.6, plates: rng.int(9, 14) },
        volcanoes: { hotspots: rng.int(1, 3), arcs: 0.15, count: rng.int(12, 28), size: 0.65, height: 0.7, activity: 0.15 },
        glaciers: { amount: 0 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0 },
        atolls: { density: 0 }, canyons: { strength: 0.3 },
        // One Voronoi network gives branching veins and clustered amber pustules; the wet flesh
        // covers the land while the dark ichor sea is left to the ocean renderer.
        features: [{
          name: 'hive-world',
          veinScale: rng.int(10, 14), veinWidth: rng.range(0.025, 0.045),
          branch: rng.range(0.6, 0.9), pustules: rng.range(0.18, 0.3),
          domeRadius: rng.range(0.35, 0.5), height: rng.range(0.08, 0.12),
          jitter: rng.range(0.9, 1.0), wet: rng.range(0.65, 0.9),
          dayGlow: rng.range(0.015, 0.025), nightGain: rng.range(1.1, 1.5),
        }],
      },
      ocean: {
        enabled: true, coverage: rng.range(0.5, 0.58), liquid: 'blood',
        optics: {
          deep: hex('#240612'), sediment: hex('#4A0E26'), foamColor: hex('#7A1832'),
          plankton: 0.08, planktonColor: hex('#5A1030'), waves: 0.5, roughness: 0.45,
        },
      },
      climate: { equatorTemp: rng.range(27, 33), poleTemp: rng.range(4, 10), humidity: rng.range(0.72, 0.85) },
      surface: {
        vegetation: 1.3, snow: 0, seaIce: 0, rockiness: 0.55, variation: 1.3, volcanicColor: 0.25, lavaGlow: 0.3,
        lightColor: hex('#FFB030'),
        palette: {
          soil: hex('#4A1648'), soilDark: hex('#2A0C2E'), laterite: hex('#7A1832'),
          mud: hex('#3A0A1E'), clay: hex('#7A1832'), dust: hex('#8A2A42'),
          sand: hex('#6A1634'), sandPale: hex('#9E3050'), sandRed: hex('#5A1030'),
          rock: hex('#4A1648'), rockDark: hex('#2A0C2E'), rockLight: hex('#8A2A42'),
          basalt: hex('#3A0A1E'), scree: hex('#6A1640'), limestone: hex('#9E3050'),
          rainforest: hex('#6A1634'), forestTropical: hex('#7A1832'), forest: hex('#4A1648'),
          forestDry: hex('#7A1832'), boreal: hex('#4A1648'), grass: hex('#7A1832'),
          grassDry: hex('#9E3050'), savanna: hex('#7A1832'), shrub: hex('#6A1634'),
          tundra: hex('#4A1648'), moss: hex('#6A1634'), wetland: hex('#3A0A1E'),
          snow: hex('#E0B8A0'), ice: hex('#C090A0'), seaIce: hex('#7A1832'),
          urban: hex('#4A1648'), lightWarm: hex('#FFB030'), lightWhite: hex('#FFD8A0'), lightCool: hex('#FFB030'),
          beach: hex('#8A2A42'), seabedShallow: hex('#7A1832'), seabedDeep: hex('#3A0A1E'),
          reef: hex('#FFB030'), carbonate: hex('#9E3050'), sulfur: hex('#FFB030'),
        },
      },
      clouds: {
        coverage: 0.36, style: 'spore', cyclones: 0.7, stratocumulus: 0.8, cumulus: 0.85,
        cirrus: 0.6, storminess: 0.5,
        amount: 0.85, opacity: 0.8, color: hex('#B86E82'), highColor: hex('#D896A8'),
      },
      atmosphere: {
        preset: 'hive', density: 1.05, haziness: 1.15, tint: [1.2, 0.55, 0.75],
        rayleigh: { tau: [0.06, 0.025, 0.055], H: 0.008 },
        aerosol: { tau: 0.14, albedo: hex('#C07888'), H: 0.004, g: 0.66 },
        absorption: { tau: [0.006, 0.04, 0.016] },
        airglow: { color: hex('#902048'), strength: 0.9 }, aerial: 0.85,
      },
      night: { lights: 1.2, glow: 1.2, ambient: 1.1, pulse: 0.25, scatter: 0.35 },
      aurora: { intensity: 0.55, color: hex('#FFB030'), color2: hex('#7A1832'), color3: hex('#4A1648') },
      rings: { enabled: false },
    });
  });

  // ---------------------------------------------------------------------------------- machine-world
  // Blue-black gunmetal, cold cyan and red power lines, faint steel limb, exhaust haze.
  preset('machine-world', (spec, rng) => {
    merge(spec, {
      star: { temperature: Math.round(rng.range(6800, 7800)), intensity: 1.08 },
      display: { exposure: 1.02, adaptation: 1.6 },
      sky: { nebula: 0.06, milkyWay: 0.28, tint: hex('#101C28') },
      terrain: {
        heightScale: 0.006, normalStrength: 1.35,
        continents: { fraction: rng.range(0.87, 0.92), count: rng.int(5, 8), fragmentation: 0.35, shelf: 0.012 },
        tectonics: { mountains: 0.2, plates: rng.int(8, 14), rifts: 1.2, transforms: 1.6 },
        relief: { hills: 0.35, highlands: 0.35, oceanDepth: 0.25, roughness: 0.8 },
        volcanoes: { hotspots: 3, arcs: 0, count: rng.int(35, 65), size: 0.45, height: 0.3, activity: 0.85 },
        canyons: { strength: 0.42, rifts: 2.2, depth: 1.2, terraces: 0.85, mesas: 0.6, strata: 0.5 },
        glaciers: { amount: 0 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0 },
        atolls: { density: 0 }, craters: { density: 0 },
        // Nested gunmetal plating, geometric coolant and day-lit power conduits.  No ocean and
        // no hydrology below, so the only "water" is the plugin's canals: no natural coastlines.
        features: [{
          name: 'machine-world',
          plateScale: rng.int(14, 20), height: rng.range(0.13, 0.19),
          recess: rng.range(0.6, 0.85), metal: rng.range(0.9, 1),
          coolant: rng.range(0.55, 0.85), conduit: rng.range(0.8, 1.2),
          nightGain: rng.range(0.5, 0.8),
        }],
      },
      ocean: {
        enabled: false, coverage: rng.range(0.08, 0.13), liquid: 'water',
        optics: { deep: hex('#0A3048'), sediment: hex('#1A2028'), foamColor: hex('#20C8FF'), plankton: 0, waves: 0.25, roughness: 0.4 },
      },
      climate: { equatorTemp: rng.range(12, 18), poleTemp: -rng.range(12, 20), humidity: rng.range(0.4, 0.55) },
      hydrology: { enabled: false, rivers: { density: 1.2, liquid: true }, lakes: { enabled: true } },
      surface: {
        vegetation: 0, snow: 0, seaIce: 0, rockiness: 1.5, variation: 1.2, metalness: 1.0, lavaGlow: 2.2,
        civilization: 0.25, urbanisation: 0.5, roads: 0.2,
        lightColor: hex('#20C8FF'),
        palette: {
          soil: hex('#1A2028'), soilDark: hex('#0E1418'), laterite: hex('#4A5868'),
          mud: hex('#1A2028'), clay: hex('#4A5868'), dust: hex('#6A7888'),
          sand: hex('#3A4654'), sandPale: hex('#6A7888'), sandRed: hex('#2A3440'),
          rock: hex('#2C3642'), rockDark: hex('#0E1418'), rockLight: hex('#4A5868'),
          basalt: hex('#1A2028'), scree: hex('#3A4654'), limestone: hex('#5A6A7A'),
          strata1: hex('#0E1418'), strata2: hex('#1A2028'), strata3: hex('#4A5868'), strata4: hex('#6A7888'),
          volcanicRock: hex('#0E1418'), ash: hex('#4A5868'), sulfur: hex('#FF2838'), lavaCrust: hex('#1A2028'),
          rainforest: hex('#1A2028'), forest: hex('#1A2028'), grass: hex('#2A3848'),
          grassDry: hex('#4A5868'), savanna: hex('#2A3848'), shrub: hex('#1A2028'),
          tundra: hex('#1A2028'), moss: hex('#1A2028'), wetland: hex('#0A3048'),
          snow: hex('#6A7888'), ice: hex('#4A5868'), seaIce: hex('#2A3848'),
          urban: hex('#4A5868'), lightWarm: hex('#FF2838'), lightWhite: hex('#FF4050'), lightCool: hex('#20C8FF'),
          beach: hex('#4A5868'), seabedShallow: hex('#1A2028'), seabedDeep: hex('#0A3048'),
        },
      },
      clouds: {
        coverage: 0.18, style: 'ash', cyclones: 0.2, stratocumulus: 0.8, cumulus: 0.3,
        cirrus: 0.7, streaks: 0.9, storminess: 0.3,
        amount: 0.6, opacity: 0.55, color: hex('#5A6878'), highColor: hex('#3A4654'),
      },
      atmosphere: {
        preset: 'machine', density: 0.75, haziness: 0.7, tint: [0.85, 0.92, 1.0],
        rayleigh: { tau: [0.012, 0.018, 0.028], H: 0.007 },
        aerosol: { tau: 0.045, albedo: hex('#5A6878'), H: 0.003, g: 0.68 },
        absorption: { tau: [0, 0, 0] },
        airglow: { color: hex('#20C8FF'), strength: 0.65 }, aerial: 0.6,
      },
      night: { lights: 1.2, glow: 1.2, ambient: 1.15, pulse: 0.15, scatter: 0.4 },
      aurora: { intensity: 0.85, color: hex('#FF2838'), color2: hex('#20C8FF'), color3: hex('#CFE4FF') },
      rings: { enabled: false },
    });
  });

  // ----------------------------------------------------------------------------------- nanite-world
  // Liquid-chrome silver, oil-slick iridescence, no liquid, cool silver limb and night shimmer.
  preset('nanite-world', (spec, rng) => {
    merge(spec, {
      star: { temperature: Math.round(rng.range(6800, 7800)), intensity: 1.12 },
      display: { exposure: 1.24, adaptation: 1.55 },
      sky: { nebula: 0.07, milkyWay: 0.3, tint: hex('#1C2834') },
      terrain: {
        heightScale: 0.004, normalStrength: 0.6,
        continents: { enabled: false }, tectonics: { enabled: false },
        relief: { hills: 0.4, highlands: 0.3, dichotomy: rng.range(0.12, 0.25), roughness: 0.4 },
        craters: { density: 0, basins: 0 },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, activity: 0 },
        glaciers: { amount: 0 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0 },
        atolls: { density: 0 }, canyons: { strength: 0 },
      },
      ocean: { enabled: false }, hydrology: { enabled: false },
      climate: { equatorTemp: rng.range(18, 24), poleTemp: rng.range(4, 10), humidity: 0.5 },
      surface: {
        vegetation: 0.36, snow: 0, seaIce: 0, rockiness: 0.55, variation: 1.8, metalness: 1.0, regolith: 0,
        civilization: rng.range(0.28, 0.42), urbanisation: 0.4, roads: 0, lightColor: hex('#7FF0E0'),
        palette: {
          soil: hex('#C8D0D8'), soilDark: hex('#808A96'), laterite: hex('#7FF0E0'),
          clay: hex('#E0A0FF'), dust: hex('#7FF0E0'),
          sand: hex('#C8D0D8'), sandPale: hex('#E8F8FF'), sandRed: hex('#E0A0FF'),
          rock: hex('#B0BCC8'), rockDark: hex('#707C88'), rockLight: hex('#E8EFF5'),
          basalt: hex('#808A96'), scree: hex('#B8A8E8'), limestone: hex('#D8F8F4'),
          rainforest: hex('#7FF0E0'), forestTropical: hex('#98F0E4'), forest: hex('#B8C8D8'),
          forestDry: hex('#A8C8F0'), boreal: hex('#B8C8D8'), grass: hex('#E0A0FF'),
          grassDry: hex('#C8B8EC'), savanna: hex('#E0A0FF'), shrub: hex('#98F0E4'),
          tundra: hex('#C8D0D8'), moss: hex('#7FF0E0'),
          snow: hex('#E8EFF5'), ice: hex('#C8D0D8'), seaIce: hex('#C8D0D8'),
          urban: hex('#D8E0E8'), lightWarm: hex('#E0A0FF'), lightWhite: hex('#E8EFF5'), lightCool: hex('#7FF0E0'),
        },
      },
      clouds: {
        coverage: 0.22, style: 'water', cyclones: 0.25, stratocumulus: 0.3, cumulus: 0.2,
        cirrus: 1.1, streaks: 1.3, storminess: 0.2,
        amount: 0.75, opacity: 0.65, color: hex('#DCE4EC'), highColor: hex('#E0A0FF'),
      },
      atmosphere: {
        preset: 'nanite', density: 0.72, haziness: 0.8, tint: [0.95, 0.98, 1.05],
        rayleigh: { tau: [0.04, 0.048, 0.065], H: 0.008 },
        aerosol: { tau: 0.06, albedo: hex('#D8E0E8'), H: 0.003, g: 0.62 },
        absorption: { tau: [0, 0, 0] },
        airglow: { color: hex('#7FF0E0'), strength: 0.75 }, aerial: 0.65,
      },
      night: { lights: 0.65, glow: 0.9, ambient: 1.35, pulse: 0.9, scatter: 0.35 },
      aurora: { intensity: 0.65, color: hex('#7FF0E0'), color2: hex('#E0A0FF'), color3: hex('#C8D0D8') },
      rings: { enabled: false },
    });
  });

  // -------------------------------------------------------------------------------------- cybernetic
  // Teal-green land fused with bronze circuitry, emerald circuits and a teal limb / light clouds.
  preset('cybernetic', (spec, rng) => {
    merge(spec, {
      star: { temperature: Math.round(rng.range(5800, 6400)), intensity: 1.05 },
      display: { exposure: 1.14, adaptation: 1.5 },
      sky: { nebula: 0.08, milkyWay: 0.32, tint: hex('#0E2A28') },
      terrain: {
        heightScale: 0.007, normalStrength: 1.25,
        continents: { fraction: rng.range(0.62, 0.7), count: rng.int(5, 8), fragmentation: 0.55 },
        tectonics: { mountains: 0.3, plates: rng.int(10, 15), rifts: 1.0, transforms: 1.4 },
        volcanoes: { hotspots: 0, arcs: 0, count: 0, activity: 0 },
        canyons: { strength: 0.35, rifts: 1.4, terraces: 0.75, strata: 0.6 },
        glaciers: { amount: 0 }, dunes: { coverage: 0 }, saltFlats: { coverage: 0 },
        atolls: { density: 0 }, craters: { density: 0 },
        // Orthogonal circuits fused into the living land; rivers are kept so the main
        // conduits can follow them, with the rest of the look varied per seed.
        features: [{
          name: 'cybernetic',
          traceScale: rng.int(22, 34), height: rng.range(0.032, 0.055),
          trace: rng.range(0.62, 0.85), padScale: rng.int(7, 11),
          riverBoost: rng.range(0.9, 1.0), bioFloor: rng.range(0.18, 0.28),
          dayGlow: rng.range(0.06, 0.1), nightGain: rng.range(0.9, 1.2),
        }],
      },
      ocean: {
        enabled: true, coverage: rng.range(0.3, 0.38), liquid: 'water',
        optics: {
          deep: hex('#0A3C5A'), sediment: hex('#B8863C'), foamColor: hex('#30FFD0'),
          plankton: 0.25, planktonColor: hex('#30FFD0'), waves: 0.65,
        },
      },
      climate: { equatorTemp: rng.range(24, 29), poleTemp: rng.range(-2, 4), humidity: rng.range(0.55, 0.7) },
      hydrology: { rivers: { density: 1.2, liquid: true }, lakes: { enabled: true } },
      surface: {
        vegetation: 0.9, snow: 0, seaIce: 0, rockiness: 0.95, variation: 1.2, metalness: 0.75,
        civilization: 0.35, urbanisation: 0.8, roads: 0.5,
        lightColor: hex('#30FFD0'),
        palette: {
          soil: hex('#1E7A5E'), soilDark: hex('#0E4A3A'), laterite: hex('#B8863C'),
          mud: hex('#0E4A3A'), clay: hex('#B8863C'), dust: hex('#D8A860'),
          sand: hex('#B8863C'), sandPale: hex('#E0C080'), sandRed: hex('#8A6428'),
          rock: hex('#0E4A3A'), rockDark: hex('#082E24'), rockLight: hex('#B8863C'),
          basalt: hex('#082E24'), scree: hex('#4A8A6A'), limestone: hex('#D8A860'),
          strata1: hex('#0E4A3A'), strata2: hex('#B8863C'), strata3: hex('#1E7A5E'), strata4: hex('#30FFD0'),
          rainforest: hex('#1E7A5E'), forestTropical: hex('#1E7A5E'), forest: hex('#1E7A5E'),
          forestDry: hex('#2A8A5E'), boreal: hex('#1E7A5E'), grass: hex('#2A9A76'),
          grassDry: hex('#5A9A60'), savanna: hex('#2A8A74'), shrub: hex('#1E7A5E'),
          tundra: hex('#1E7A5E'), moss: hex('#30FFD0'), wetland: hex('#0A3C5A'),
          snow: hex('#D8F0E8'), ice: hex('#A8D8C8'), seaIce: hex('#1E7A5E'),
          urban: hex('#B8863C'), lightWarm: hex('#30FFD0'), lightWhite: hex('#E0F8F0'), lightCool: hex('#30FFD0'),
          beach: hex('#B8863C'), seabedShallow: hex('#1E7A5E'), seabedDeep: hex('#0A3C5A'),
          reef: hex('#30FFD0'), carbonate: hex('#D8A860'),
        },
      },
      clouds: {
        coverage: 0.18, style: 'water', cyclones: 0.4, stratocumulus: 0.5, cumulus: 0.55,
        cirrus: 0.4, storminess: 0.3,
        amount: 0.65, opacity: 0.75, color: hex('#D8F0E8'), highColor: hex('#A8E0D0'),
      },
      atmosphere: {
        preset: 'cyber', density: 1.0, haziness: 0.9, tint: [0.72, 1.1, 0.95],
        rayleigh: { tau: [0.03, 0.075, 0.1], H: 0.008 },
        aerosol: { tau: 0.06, albedo: hex('#A8E0D0'), H: 0.003, g: 0.7 },
        absorption: { tau: [0.03, 0.004, 0.008], alt: 0.018, width: 0.012 },
        airglow: { color: hex('#30FFD0'), strength: 0.9 }, aerial: 0.66,
      },
      night: { lights: 1.2, glow: 1.0, ambient: 1.25, pulse: 0.25, scatter: 0.35 },
      aurora: { intensity: 0.75, color: hex('#30FFD0'), color2: hex('#B8863C'), color3: hex('#1E7A5E') },
      rings: { enabled: false },
    });
  });
})();
