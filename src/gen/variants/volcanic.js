// Palette variants for the volcanic / exotic terrestrial types; format in src/gen/palettes.js,
// model in src/gen/palette-variants.js.  Each variant is a believable world of its own class,
// recognisable from orbit yet clearly different from its siblings; only the colours that make
// the difference are overridden.
(function () {
  'use strict';
  const WS = window.WS;

  // Charcoal and pale ash: a pale pumice fall, a red cinder cone, a wet mudflow, a welded tuff plateau.
  WS.gen.paletteVariants('ash', [
    { // rhyolite fallout: silver-grey pumice over glassy black rock
      name: 'rhyolite fallout',
      surface: { palette: {
        ash: '#cfc9c2', dust: '#ded8d0', sand: '#b8b1a9', sandPale: '#e2dcd4', sandRed: '#8e7a6e',
        clay: '#c4bdb5', gravel: '#948c85', limestone: '#dcd6ce', salt: '#e8e2da', saltDirty: '#bdb5ac',
        rock: '#46413e', rockDark: '#221f1e', rockLight: '#9e9690', rockRed: '#6a5146', basalt: '#2a2624', scree: '#948c85',
        soil: '#3a3532', soilDark: '#1d1a19', laterite: '#6a5146', mud: '#3a3532',
        volcanicRock: '#3a3532', lavaCrust: '#2a1e18',
        strata1: '#3a3532', strata2: '#6e6660', strata3: '#a69e96', strata4: '#d8d2ca',
      } },
      atmosphere: { haziness: 0.2, aerial: 0.18 },
      provinces: ['#d6d0c8', '#8c847d', '#322e2c'],
    },
    { // scoria cone field: rust-red cinders and ember-lit black ash
      name: 'scoria cones',
      surface: { palette: {
        ash: '#4a3e38', dust: '#63534a', sand: '#6e5244', sandPale: '#a88b78', sandRed: '#8a4030',
        clay: '#5a4438', gravel: '#59433a', limestone: '#8e7564',
        rock: '#241c1a', rockDark: '#120e0d', rockLight: '#6a4a3c', rockRed: '#8a3a22', basalt: '#1e1817', scree: '#6a4e3e',
        soil: '#33241e', soilDark: '#170f0c', laterite: '#8a4026', mud: '#2e201b',
        volcanicRock: '#2a1e1a', lavaCrust: '#6e2a12',
        strata1: '#2a1f1b', strata2: '#52352a', strata3: '#7e5240', strata4: '#a87a62',
      } },
      atmosphere: { haziness: 0.3, aerial: 0.3 },
      provinces: ['#7a4e3c', '#3a2a24', '#8e3822'],
    },
    { // lahar flats: silty brown mudflows banked against grey tuff
      name: 'lahar flats',
      surface: { palette: {
        ash: '#8e8276', dust: '#a39688', sand: '#988c7c', sandPale: '#c4b6a4', sandRed: '#846a56',
        clay: '#9a8b79', gravel: '#7e7264', limestone: '#b4a794',
        rock: '#4a443e', rockDark: '#27231f', rockLight: '#877c6e', rockRed: '#6a5344', basalt: '#39342f', scree: '#7e7264',
        soil: '#544a3e', soilDark: '#2c261f', laterite: '#7a5e42', mud: '#4e4438',
        volcanicRock: '#49423b', lavaCrust: '#33261e',
        strata1: '#453d34', strata2: '#6e6254', strata3: '#9a8c7a', strata4: '#c6b6a2',
      } },
      atmosphere: { haziness: 0.26 },
      provinces: ['#a89a88', '#6e6254', '#39322b'],
    },
    { // welded tuff: ochre-cream compacted ash benches over dark fissures
      name: 'welded tuff',
      surface: { palette: {
        ash: '#b8ac99', dust: '#c8bda9', sand: '#aa9c86', sandPale: '#dcd2bc', sandRed: '#927458',
        clay: '#b6a88f', gravel: '#8e816d', limestone: '#d0c4aa',
        rock: '#5a5448', rockDark: '#302c26', rockLight: '#9a8f7c', rockRed: '#84644a', basalt: '#3a362e', scree: '#8e816d',
        soil: '#625a4c', soilDark: '#332e27', laterite: '#8c6a48', mud: '#585044',
        volcanicRock: '#514b40', lavaCrust: '#3a2a20',
        strata1: '#4a4438', strata2: '#776d5b', strata3: '#a89a80', strata4: '#d4c8b0',
      } },
      atmosphere: { haziness: 0.24 },
      provinces: ['#c2b49a', '#847966', '#403a30'],
    },
  ]);

  // Black basalt cut by incandescent rivers: olive flood basalt, warm trachyte, cool rift basalt, glassy obsidian.
  WS.gen.paletteVariants('lava', [
    { // komatiite flood: near-black olivine basalt, yellow-orange fissures
      name: 'komatiite flood',
      surface: { palette: {
        rock: '#14140f', rockDark: '#080806', rockLight: '#3a382a', rockRed: '#5a4218', basalt: '#17170f', scree: '#363424',
        soil: '#2c2a1c', soilDark: '#131208', sand: '#3a3826', laterite: '#7a4810',
        volcanicRock: '#1a1912', lavaCrust: '#5a340e', ash: '#26241a',
      } },
      terrain: { lava: { seas: 0.12, fissures: 0.38, plates: 1.35, temperature: 1.2 } },
      atmosphere: { tint: [1.3, 0.85, 0.5], haziness: 0.5 },
      provinces: ['#3a382a', '#191810', '#6a3e14'],
    },
    { // trachyte flows: warm brown-black lava with red crust
      name: 'trachyte flows',
      surface: { palette: {
        rock: '#1c1715', rockDark: '#0c0a09', rockLight: '#4a3228', rockRed: '#7e2c14', basalt: '#1e1816', scree: '#423026',
        soil: '#38241c', soilDark: '#170f0c', sand: '#4a2e22', laterite: '#94340e',
        volcanicRock: '#241a16', lavaCrust: '#7a2a10', ash: '#2c1e18',
      } },
      terrain: { lava: { seas: 0.18, fissures: 0.5, plates: 1.2, temperature: 1.0 } },
      atmosphere: { tint: [1.15, 0.5, 0.25], haziness: 0.56 },
      provinces: ['#4a3026', '#1e1614', '#8a3210'],
    },
    { // rift basalt: cold blue-black shield lava, dull ember-red cracks
      name: 'rift basalt',
      surface: { palette: {
        rock: '#14161a', rockDark: '#08090c', rockLight: '#363a40', rockRed: '#4e2e20', basalt: '#121418', scree: '#30343a',
        soil: '#22262b', soilDark: '#0d0f12', sand: '#30343a', laterite: '#5a2e18',
        volcanicRock: '#16181c', lavaCrust: '#4a2410', ash: '#202226',
      } },
      terrain: { lava: { seas: 0.08, fissures: 0.32, plates: 1.6, temperature: 0.78 } },
      atmosphere: { tint: [1.0, 0.3, 0.18], haziness: 0.46 },
      provinces: ['#333840', '#14171b', '#55301e'],
    },
    { // obsidian dome: glassy neutral black with deep red flow bands
      name: 'obsidian dome',
      surface: { palette: {
        rock: '#100d0e', rockDark: '#060506', rockLight: '#2e2020', rockRed: '#5a1e12', basalt: '#120e0f', scree: '#2a2020',
        soil: '#241618', soilDark: '#0e0809', sand: '#2e1e1e', laterite: '#6e2210',
        volcanicRock: '#160e10', lavaCrust: '#62200e', ash: '#1e1415',
      } },
      terrain: { lava: { seas: 0.06, fissures: 0.26, plates: 1.8, temperature: 0.7 } },
      atmosphere: { tint: [0.88, 0.22, 0.14], haziness: 0.42 },
      provinces: ['#2e2020', '#0e0a0b', '#6a2812'],
    },
  ]);

  // Incandescent magma seas: dark rafts, hotter upwellings, a cooled crust archipelago, an iron ocean.
  WS.gen.paletteVariants('molten', [
    { // basalt raft sea: black basalt rafts on deep red magma
      name: 'basalt raft sea',
      surface: { palette: {
        rock: '#2e100a', rockDark: '#160704', rockLight: '#5a1e0c', basalt: '#24100a', scree: '#52200e',
        soil: '#260d08', soilDark: '#120604', sand: '#4a180c', laterite: '#7a260c',
        volcanicRock: '#220c08', lavaCrust: '#3a1208', ash: '#3a160e',
      } },
      terrain: { lava: { seas: 0.58, plates: 1.15, temperature: 0.85 } },
      atmosphere: { tint: [1.2, 0.34, 0.12], haziness: 0.64 },
      provinces: ['#581e0c', '#24100a', '#7e2c0e'],
    },
    { // ultramafic upwelling: hotter, paler orange crust and clinkers
      name: 'ultramafic upwelling',
      surface: { palette: {
        rock: '#4a1a08', rockDark: '#220b04', rockLight: '#8c3410', basalt: '#3a1408', scree: '#78300e',
        soil: '#3e1608', soilDark: '#1c0a04', sand: '#66240c', laterite: '#a83c0a',
        volcanicRock: '#361408', lavaCrust: '#5a2208', ash: '#5a2a14',
      } },
      terrain: { lava: { seas: 0.8, plates: 0.5, temperature: 1.3 } },
      atmosphere: { tint: [1.35, 0.9, 0.45], haziness: 0.58 },
      provinces: ['#8a3410', '#3a1408', '#b0460c'],
    },
    { // cooled crust archipelago: mostly solid dark rafts with a few glowing seams
      name: 'cooled crust archipelago',
      surface: { palette: {
        rock: '#241a16', rockDark: '#120c0a', rockLight: '#4a2c1e', basalt: '#1e1410', scree: '#3e281e',
        soil: '#2a1c14', soilDark: '#140d09', sand: '#3e261a', laterite: '#6e3214',
        volcanicRock: '#1a1210', lavaCrust: '#2a160e', ash: '#342218',
      } },
      terrain: { lava: { seas: 0.34, plates: 1.7, temperature: 0.78 } },
      atmosphere: { tint: [1.05, 0.32, 0.16], haziness: 0.72 },
      provinces: ['#4a2c1e', '#1e1410', '#7a3212'],
    },
    { // iron magma ocean: coppery red crust, deep garnet magma
      name: 'iron magma ocean',
      surface: { palette: {
        rock: '#3a1410', rockDark: '#1a0806', rockLight: '#6e2a1a', rockRed: '#8c2e14', basalt: '#2a100c', scree: '#5e2416',
        soil: '#30100c', soilDark: '#150705', sand: '#522018', laterite: '#96320e',
        volcanicRock: '#28100c', lavaCrust: '#5a1e0e', ash: '#461c14',
      } },
      terrain: { lava: { seas: 0.72, plates: 0.8, temperature: 1.0 } },
      atmosphere: { tint: [1.25, 0.5, 0.2], haziness: 0.66 },
      provinces: ['#702a18', '#2a100c', '#9a3810'],
    },
  ]);

  // Airless lunar greys: chalky highlands, dark mare plains, ferric regolith, a bright rayed crater terrain.
  WS.gen.paletteVariants('barren', [
    { // anorthosite highlands: chalk-white crater rims and pale grey plains
      name: 'anorthosite highlands',
      surface: { palette: {
        regolith: '#9e9b96', highland: '#e0ddd6', mare: '#4c4a48', ejecta: '#e8e5de',
        rock: '#9e9b96', rockDark: '#4c4a48', rockLight: '#d6d3cc', basalt: '#363432', scree: '#b4b1aa',
      } },
      provinces: ['#dcd8d0', '#8e8a84', '#3e3c3a'],
    },
    { // mare basalt plains: charcoal floods with bright rays
      name: 'mare basalt plains',
      surface: { palette: {
        regolith: '#5e5c5a', highland: '#a8a5a0', mare: '#2e2d2d', ejecta: '#cac6c0',
        rock: '#5e5c5a', rockDark: '#2e2d2d', rockLight: '#a8a5a0', basalt: '#262525', scree: '#777470',
      } },
      provinces: ['#c2beb8', '#6d6a66', '#292827'],
    },
    { // ferric regolith: warm taupe dust over dark iron-rich bedrock
      name: 'ferric regolith',
      surface: { palette: {
        regolith: '#8a8076', highland: '#c6bcb0', mare: '#443c36', ejecta: '#dcd2c6',
        rock: '#877c71', rockDark: '#403832', rockLight: '#c2b8ac', basalt: '#38322e', scree: '#a89a8a',
      } },
      provinces: ['#baae9f', '#7a6e62', '#38322e'],
    },
    { // rayed impact terrain: cool blue-grey ejecta blankets
      name: 'rayed impact terrain',
      surface: { palette: {
        regolith: '#7e8288', highland: '#c6cad0', mare: '#3a3e44', ejecta: '#e2e6ea',
        rock: '#80848a', rockDark: '#3a3e44', rockLight: '#c2c6cc', basalt: '#2e3238', scree: '#9aa0a6',
      } },
      provinces: ['#ccd0d6', '#7e8288', '#34383e'],
    },
  ]);

  // Four distinct, muted chemical worlds: olive scrub, sulphur ochre flats, rust-brown bogs
  // and grey-green tailings. Each keeps a dark canopy and pale mineral flats for surface
  // contrast; none uses saturated green.
  WS.gen.paletteVariants('toxic', [
    { // muted olive: olive scrub and mustard silt over dark olive acid
      name: 'muted olive',
      surface: { palette: {
        rainforest: '#28331a', forestTropical: '#354222', forest: '#3e4a26', forestDry: '#61682f',
        grass: '#79803c', grassDry: '#888844', savanna: '#828440', shrub: '#646c30', steppe: '#737a3c', wetland: '#222c16', moss: '#4c5624',
        soil: '#33301c', soilDark: '#1a1a0e', laterite: '#6a6028', mud: '#2b2814',
        rock: '#34382a', rockDark: '#1c2016', rockLight: '#5a5e3e', basalt: '#282c1e', scree: '#4e5238',
        beach: '#a8a45c', seabedShallow: '#84883e', seabedDeep: '#1c2410',
      } },
      ocean: { optics: { deep: '#5a7020', sediment: '#808a2e' } },
      atmosphere: {
        tint: [0.82, 0.94, 0.36], haziness: 0.34,
        aerosol: { albedo: [0.86, 0.9, 0.6] },
        haze: { tau: [0.05, 0.065, 0.08], albedo: [0.82, 0.9, 0.58] },
      },
      provinces: ['#3e4a26', '#737a3c', '#2b2814'],
    },
    { // sulphur ochre: pale ochre crust and mustard flats under a yellow haze
      name: 'sulphur ochre',
      surface: { palette: {
        rainforest: '#3a3418', forestTropical: '#4a4020', forest: '#544826', forestDry: '#8a7438',
        grass: '#b09a48', grassDry: '#c0a858', savanna: '#b89844', shrub: '#907c38', steppe: '#c0ac54', wetland: '#3a3218', moss: '#7a6828',
        soil: '#7a5a24', soilDark: '#443014', laterite: '#a8802e', mud: '#604620',
        rock: '#4a4630', rockDark: '#2a281a', rockLight: '#7a7048', basalt: '#383420', scree: '#6e643e',
        beach: '#d8c472', seabedShallow: '#b8a449', seabedDeep: '#3a3214',
      } },
      ocean: { optics: { deep: '#9a8a28', sediment: '#c0ac48' } },
      atmosphere: {
        tint: [1.06, 0.92, 0.34], haziness: 0.3,
        aerosol: { albedo: [0.98, 0.88, 0.5] },
        haze: { tau: [0.075, 0.09, 0.08], albedo: [1.0, 0.88, 0.44] },
      },
      provinces: ['#b89844', '#7a5a24', '#4a4630'],
    },
    { // rust brown: iron-stained bogs with ochre grass and dark brown water
      name: 'rust brown',
      surface: { palette: {
        rainforest: '#30251c', forestTropical: '#3e2e20', forest: '#4a3524', forestDry: '#77563a',
        grass: '#967048', grassDry: '#a67c50', savanna: '#8e6840', shrub: '#7a5838', steppe: '#a88452', wetland: '#2c2118', moss: '#664c30',
        soil: '#6a3e22', soilDark: '#3a2212', laterite: '#945a2e', mud: '#52301c',
        rock: '#3e3830', rockDark: '#221e18', rockLight: '#6a5c48', basalt: '#302a22', scree: '#5c5040',
        beach: '#c09a64', seabedShallow: '#9a7848', seabedDeep: '#2e2418',
      } },
      ocean: { optics: { deep: '#5a5220', sediment: '#8a7440' } },
      atmosphere: {
        tint: [0.98, 0.72, 0.42], haziness: 0.4,
        aerosol: { albedo: [0.92, 0.72, 0.5] },
        haze: { tau: [0.07, 0.08, 0.09], albedo: [0.94, 0.78, 0.56] },
      },
      provinces: ['#8e6840', '#6a3e22', '#3e3830'],
    },
    { // grey-green: sage regrowth and pale grey rock over grey-green acid
      name: 'grey-green',
      surface: { palette: {
        rainforest: '#28352a', forestTropical: '#354236', forest: '#3e4a3e', forestDry: '#616a56',
        grass: '#7b8468', grassDry: '#8b9274', savanna: '#828a6c', shrub: '#687058', steppe: '#8e9578', wetland: '#222e24', moss: '#555f48',
        soil: '#46402c', soilDark: '#262418', laterite: '#6e6440', mud: '#383424',
        rock: '#4a5046', rockDark: '#282e28', rockLight: '#747c6c', basalt: '#383e36', scree: '#666e5e',
        beach: '#b0ac84', seabedShallow: '#88906a', seabedDeep: '#202a20',
      } },
      ocean: { optics: { deep: '#5a7050', sediment: '#84906a' } },
      atmosphere: {
        tint: [0.86, 0.94, 0.6], haziness: 0.26,
        aerosol: { albedo: [0.86, 0.9, 0.7] },
        haze: { tau: [0.03, 0.045, 0.04], albedo: [0.84, 0.9, 0.7] },
      },
      provinces: ['#7b8468', '#46402c', '#4a5046'],
    },
  ]);

  // Brimstone: bright sulfur stacks, iron-red ring strata, white vitriol plains, dull sulfur scree.
  WS.gen.paletteVariants('sulfuric', [
    { // brimstone stacks: orange sulfur fields, cream ash and red vents
      name: 'brimstone stacks',
      surface: { palette: {
        sulfur: '#e8a010', sand: '#d88a18', sandPale: '#f2d68c', sandRed: '#9c320e',
        salt: '#f4e2b0', saltDirty: '#dab058',
        soil: '#b05a10', soilDark: '#7a3008', laterite: '#d87814', mud: '#94400c',
        rock: '#c26a12', rockDark: '#7e3008', rockLight: '#e8b028', rockRed: '#9c320e', basalt: '#5e200c', scree: '#e8a010',
        strata1: '#7e2808', strata2: '#b45410', strata3: '#d88a18', strata4: '#f2d68c',
        volcanicRock: '#9c380c', lavaCrust: '#c25410',
      } },
      ocean: { optics: { deep: '#a8500c', sediment: '#d87814' } },
      atmosphere: {
        tint: [1.3, 0.78, 0.3], haziness: 0.62,
        aerosol: { albedo: [1.0, 0.78, 0.36] },
      },
      provinces: ['#e2c040', '#b85e14', '#eee4c8'],
    },
    { // iron-red rings: rust-red mesas banded with ochre sulfur
      name: 'iron-red rings',
      surface: { palette: {
        sulfur: '#9a3a18', sand: '#8c3010', sandPale: '#c25a28', sandRed: '#6e1c08',
        salt: '#d87640', saltDirty: '#9a4020',
        soil: '#6e2410', soilDark: '#4a1408', laterite: '#a63c14', mud: '#64200c',
        rock: '#8a2e14', rockDark: '#521608', rockLight: '#b85618', rockRed: '#7a2410', basalt: '#42120a', scree: '#9a3a18',
        strata1: '#5a1408', strata2: '#9a2e12', strata3: '#b85618', strata4: '#d88a3a',
        volcanicRock: '#78200c', lavaCrust: '#a83812',
      } },
      ocean: { optics: { deep: '#7a200c', sediment: '#b45414' } },
      atmosphere: {
        tint: [1.32, 0.55, 0.3], haziness: 0.7,
        aerosol: { albedo: [0.96, 0.58, 0.34] },
      },
      provinces: ['#a63c14', '#d2902a', '#6e2a16'],
    },
    { // white vitriol plains: pale sulfate crust with lemon-yellow dunes
      name: 'white vitriol plains',
      surface: { palette: {
        sulfur: '#f2e89a', sand: '#efe6c8', sandPale: '#fcf8ec', sandRed: '#d2c49a',
        salt: '#fcf8ec', saltDirty: '#e8dfc0',
        soil: '#dcd4b8', soilDark: '#a89f84', laterite: '#e8dcae', mud: '#c8bf9c',
        rock: '#d2cbb4', rockDark: '#8e8874', rockLight: '#f2ecdc', rockRed: '#c4b89a', basalt: '#7a7462', scree: '#eee7d2',
        strata1: '#b4ac92', strata2: '#d8d0b8', strata3: '#eee6d0', strata4: '#fcf8ec',
        volcanicRock: '#b8b09a', lavaCrust: '#e0d4a8',
      } },
      ocean: { optics: { deep: '#a89450', sediment: '#d6c274' } },
      clouds: { coverage: 0.18 },
      atmosphere: {
        tint: [1.1, 1.1, 0.78], haziness: 0.5,
        aerosol: { albedo: [1.0, 0.98, 0.88] },
      },
      provinces: ['#e8debc', '#cbbe96', '#7e7666'],
    },
    { // sulfur scree: dark brimstone talus over weathered basalt
      name: 'sulfur scree',
      surface: { palette: {
        sulfur: '#8a6a2a', sand: '#6e5830', sandPale: '#a99460', sandRed: '#5c3418',
        salt: '#b8a878', saltDirty: '#8e7c50',
        soil: '#4a3a22', soilDark: '#2e2416', laterite: '#7a5a28', mud: '#3e3020',
        rock: '#3e3428', rockDark: '#241e16', rockLight: '#7a6a4e', rockRed: '#6e4020', basalt: '#2a241c', scree: '#7a6a4e',
        strata1: '#2e261c', strata2: '#57482e', strata3: '#8a7650', strata4: '#bca878',
        volcanicRock: '#4a3c28', lavaCrust: '#7a5418',
      } },
      ocean: { optics: { deep: '#8a7438', sediment: '#b6a25c' } },
      atmosphere: {
        tint: [0.88, 0.72, 0.42], haziness: 0.85,
        aerosol: { albedo: [0.8, 0.68, 0.44] },
      },
      provinces: ['#b9a472', '#7e6c4c', '#4a4032'],
    },
  ]);

  // Scorched crust and impact glass: teal craters, violet glass, charred melt, rust-red fallout.
  WS.gen.paletteVariants('irradiated', [
    { // teal glass craters: brown scorched regolith with bright sea-green ejecta
      name: 'teal glass craters',
      surface: { palette: {
        regolith: '#3a241c', highland: '#6a4a2a', mare: '#1a1008', ejecta: '#25c9a8',
        rock: '#3a241c', rockDark: '#1a1008', rockLight: '#6a4a2a', basalt: '#25c9a8', scree: '#5a4030',
      } },
      provinces: ['#2e1e16', '#5a4226', '#1e7a68'],
    },
    { // violet glass field: charred brown soil with lavender-blue impact melt
      name: 'violet glass field',
      surface: { palette: {
        regolith: '#3a2e2a', highland: '#64544a', mare: '#1e1614', ejecta: '#7a6cc8',
        rock: '#38302c', rockDark: '#1c1614', rockLight: '#6a5c50', basalt: '#564a9e', scree: '#4a403a',
      } },
      provinces: ['#4a3c34', '#6e5e52', '#5a4e9e'],
    },
    { // charred impact melt: dark brown ash with pale grey-green glass veins
      name: 'charred impact melt',
      surface: { palette: {
        regolith: '#2e2622', highland: '#54463c', mare: '#120e0c', ejecta: '#b8c8c4',
        rock: '#2e2622', rockDark: '#120e0c', rockLight: '#584a40', basalt: '#7fa8a0', scree: '#423832',
      } },
      provinces: ['#3a2e28', '#63554a', '#89b0a6'],
    },
    { // rust-red fallout: red-brown scorched plains with green glass splashes
      name: 'rust-red fallout',
      surface: { palette: {
        regolith: '#4a2a1e', highland: '#7a4a2e', mare: '#25120c', ejecta: '#3fa88a',
        rock: '#46281c', rockDark: '#23120c', rockLight: '#7c4c30', basalt: '#319c80', scree: '#623a26',
      } },
      provinces: ['#633722', '#8a5534', '#2e8c76'],
    },
  ]);

  // Amber haze and black methane seas: orange tholin dunes, pale golden hazes, dark flats, red tar.
  WS.gen.paletteVariants('hydrocarbon', [
    { // tholin dune sea: deep orange dunes and near-black methane sea
      name: 'tholin dune sea',
      surface: { palette: {
        sand: '#c8842a', sandPale: '#e0a244', sandRed: '#9e5418',
        soil: '#7e4a1e', soilDark: '#38200c', laterite: '#9e5418',
        rock: '#5e3618', rockDark: '#241206', rockLight: '#c28430', basalt: '#241206', scree: '#9e5418',
        hydrocarbon: '#c8842a', tholin: '#804c1e', lakeBed: '#060402', riverBed: '#060402',
        seabedDeep: '#060402', seabedShallow: '#180e06', beach: '#663c16',
      } },
      ocean: { optics: { deep: '#040302', sediment: '#160e06' } },
      atmosphere: {
        haziness: 0.32, tint: [1.15, 0.72, 0.28],
        haze: { tau: [0.4, 0.6, 0.9], albedo: [0.96, 0.78, 0.45] },
      },
      provinces: ['#c28a38', '#7e4a1c', '#241408'],
    },
    { // pale amber haze: light golden dunes under a thicker orange veil
      name: 'pale amber haze',
      surface: { palette: {
        sand: '#d8b070', sandPale: '#efd4a0', sandRed: '#ac7840',
        soil: '#98744e', soilDark: '#4e3822', laterite: '#ac7840',
        rock: '#6e5a42', rockDark: '#34261a', rockLight: '#c8ac84', basalt: '#34261a', scree: '#a88a5e',
        hydrocarbon: '#d8b070', tholin: '#9e7a50', lakeBed: '#0c0804', riverBed: '#0c0804',
        seabedDeep: '#0c0804', seabedShallow: '#241608', beach: '#a88456',
      } },
      ocean: { optics: { deep: '#080604', sediment: '#301c0c' } },
      atmosphere: {
        haziness: 0.42, tint: [1.12, 0.85, 0.42],
        haze: { tau: [0.7, 1.05, 1.6], albedo: [0.98, 0.84, 0.52] },
      },
      clouds: { coverage: 0.28 },
      provinces: ['#dcc298', '#967450', '#40301e'],
    },
    { // dark tholin flats: tar-dark dunes with a copper-brown haze
      name: 'dark tholin flats',
      surface: { palette: {
        sand: '#7a4a24', sandPale: '#a66c30', sandRed: '#5c2e14',
        soil: '#4e2e14', soilDark: '#241206', laterite: '#6e421e',
        rock: '#3a2010', rockDark: '#160a04', rockLight: '#7e4e24', basalt: '#160a04', scree: '#5c3818',
        hydrocarbon: '#7a4a24', tholin: '#492a12', lakeBed: '#040302', riverBed: '#040302',
        seabedDeep: '#040302', seabedShallow: '#120a04', beach: '#523016',
      } },
      ocean: { optics: { deep: '#020101', sediment: '#0c0804' } },
      atmosphere: {
        haziness: 0.24, tint: [0.95, 0.6, 0.3],
        haze: { tau: [0.2, 0.3, 0.45], albedo: [0.9, 0.68, 0.36] },
      },
      provinces: ['#925a28', '#4a2a14', '#1c0e06'],
    },
    { // red tar dunes: rust-red dunes above black bitumen lakes
      name: 'red tar dunes',
      surface: { palette: {
        sand: '#b86228', sandPale: '#d68a44', sandRed: '#8a3212',
        soil: '#783618', soilDark: '#301408', laterite: '#9e4820',
        rock: '#5c2c14', rockDark: '#201006', rockLight: '#a65a24', basalt: '#201006', scree: '#8a4a20',
        hydrocarbon: '#b86228', tholin: '#8a421c', lakeBed: '#080402', riverBed: '#080402',
        seabedDeep: '#080402', seabedShallow: '#1e1006', beach: '#7a421e',
      } },
      ocean: { optics: { deep: '#050302', sediment: '#241206' } },
      atmosphere: {
        haziness: 0.36, tint: [1.2, 0.66, 0.24],
        haze: { tau: [0.5, 0.8, 1.2], albedo: [0.98, 0.72, 0.38] },
      },
      provinces: ['#b86228', '#78381a', '#201006'],
    },
  ]);

  // Ammonia seas and pale ice: lilac caps, deep mint oceans, blue-white glaciers, grey-green shores.
  WS.gen.paletteVariants('ammonia', [
    { // lilac ice caps: lavender snow over mint water
      name: 'lilac ice caps',
      surface: { palette: {
        snow: '#f4eeff', snowDirty: '#d2c8ee', ice: '#d2c8ee', glacierIce: '#e6f2ea',
        seaIce: '#eaf2ec', iceBlue: '#a8d8f0',
        rock: '#c4bedc', rockDark: '#6e6886', rockLight: '#eeeaf8', basalt: '#6e6886', scree: '#e6e2f2',
        soil: '#9a98b4', soilDark: '#5a6078', sand: '#e8f0e6', sandPale: '#f4f2fa',
      } },
      ocean: { optics: { deep: '#4fc7a8', sediment: '#74dcc0' } },
      provinces: ['#dcd4f0', '#afaacb', '#7a7592'],
    },
    { // deep teal seas: wide mint ocean with grey-white ice at the poles
      name: 'deep teal seas',
      surface: { palette: {
        snow: '#e6f0f2', snowDirty: '#b8ced6', ice: '#b8ced6', glacierIce: '#d6eae6',
        seaIce: '#dbeae8', iceBlue: '#8cc8c4',
        rock: '#a8b2ba', rockDark: '#5e6c74', rockLight: '#dde6e8', basalt: '#5e6c74', scree: '#c6d4d4',
        soil: '#8c9a9e', soilDark: '#58666a', sand: '#d8e4de', sandPale: '#e8f0ec',
      } },
      ocean: { optics: { deep: '#2faf9e', sediment: '#5cccb4' } },
      clouds: { coverage: 0.34 },
      provinces: ['#c6d8da', '#8fa4ac', '#5e727a'],
    },
    { // blue-white glaciers: cold blue ice and deeper turquoise water
      name: 'blue-white glaciers',
      surface: { palette: {
        snow: '#eaf4ff', snowDirty: '#c2d6e8', ice: '#b8d8e8', glacierIce: '#d6ecf4',
        seaIce: '#dceef4', iceBlue: '#8cc2e0',
        rock: '#b0bed0', rockDark: '#66788c', rockLight: '#e2ecf8', basalt: '#66788c', scree: '#d2e0ee',
        soil: '#8e9cb0', soilDark: '#58687c', sand: '#dce8f0', sandPale: '#eef4fa',
      } },
      ocean: { optics: { deep: '#3aa8c0', sediment: '#6eccdc' } },
      provinces: ['#d8e8f4', '#a6bccc', '#6e8296'],
    },
    { // grey-green shorelines: muted mineral islands in a pale mint sea
      name: 'grey-green shorelines',
      surface: { palette: {
        snow: '#e8efe6', snowDirty: '#c4cbc0', ice: '#c6d6cc', glacierIce: '#dceae0',
        seaIce: '#dfebe2', iceBlue: '#9cc8be',
        rock: '#a8b2a8', rockDark: '#64706a', rockLight: '#d6ded4', basalt: '#64706a', scree: '#c2ccc2',
        soil: '#8e9688', soilDark: '#58625a', sand: '#d6e0d2', sandPale: '#e8eee2',
      } },
      ocean: { optics: { deep: '#48baa4', sediment: '#80d4bc' } },
      provinces: ['#cdd8cc', '#98a69a', '#626e66'],
    },
  ]);

  // Graphite and tar: neutral graphite, indigo tar, brown chondrite, diamond-dust glints.
  WS.gen.paletteVariants('carbon', [
    { // graphite shield: near-black graphite with cool grey glints
      name: 'graphite shield',
      surface: { metalness: 0.55, darkTerrain: 0.42, palette: {
        rock: '#1a191c', rockDark: '#0c0b0d', rockLight: '#464248', rockRed: '#302c34', basalt: '#1a191c', scree: '#333038', limestone: '#3a3840',
        soil: '#201e22', soilDark: '#0d0c10', laterite: '#2e2a32', mud: '#0f0e12',
        sand: '#1e1c20', sandRed: '#2a2630', sandPale: '#38343c',
        strata1: '#0f0e12', strata2: '#201e26', strata3: '#302c38', strata4: '#46424e',
        regolith: '#1e1c22', highland: '#35313a', mare: '#0b0a0e', ejecta: '#c8c8d8',
        salt: '#4a4654', saltDirty: '#2e2a34', volcanicRock: '#1a181e', ash: '#222026', lavaCrust: '#0f0e12',
        beach: '#1a181e', seabedShallow: '#121018', seabedDeep: '#07060c', sediment: '#171422',
        lakeBed: '#08070c', riverBed: '#0f0d14', riverDry: '#24202a',
      } },
      ocean: { optics: { deep: '#07060c', sediment: '#171422' } },
      provinces: ['#2e2b34', '#15141a', '#4a4554'],
    },
    { // indigo tar belt: violet-black graphite above an indigo tar sea
      name: 'indigo tar belt',
      surface: { metalness: 0.4, darkTerrain: 0.55, palette: {
        rock: '#171525', rockDark: '#0a0912', rockLight: '#393352', rockRed: '#2a2442', basalt: '#151322', scree: '#2c2640', limestone: '#332c4a',
        soil: '#1e1a30', soilDark: '#0c0a16', laterite: '#2c2542', mud: '#100e1c',
        sand: '#1a1728', sandRed: '#26203a', sandPale: '#322a48',
        strata1: '#0c0a16', strata2: '#19152a', strata3: '#2a2440', strata4: '#423858',
        regolith: '#18152a', highland: '#2e2844', mare: '#080710', ejecta: '#d8d4f0',
        salt: '#3a3252', saltDirty: '#26203a', volcanicRock: '#17142a', ash: '#1d1a2e', lavaCrust: '#0c0a16',
        beach: '#171427', seabedShallow: '#100c1e', seabedDeep: '#06040e', sediment: '#1a1334',
        lakeBed: '#06040e', riverBed: '#0d0a18', riverDry: '#1e1930',
      } },
      ocean: { optics: { deep: '#06040e', sediment: '#1a1334' } },
      provinces: ['#2a2442', '#100e1c', '#42386a'],
    },
    { // carbonaceous chondrite: brown-black rock and warm dust
      name: 'carbonaceous chondrite',
      surface: { metalness: 0.3, darkTerrain: 0.6, palette: {
        rock: '#201c18', rockDark: '#0e0c0a', rockLight: '#443a30', rockRed: '#3a2a20', basalt: '#1c1814', scree: '#382e26', limestone: '#453c30',
        soil: '#262018', soilDark: '#100c09', laterite: '#3c3024', mud: '#16110d', dust: '#3a3026', gravel: '#2e2620',
        sand: '#2a241c', sandRed: '#3a2c20', sandPale: '#4a4034',
        strata1: '#15110d', strata2: '#2a221a', strata3: '#3c3024', strata4: '#544535',
        regolith: '#241f1a', highland: '#3d342a', mare: '#0e0b09', ejecta: '#c8bca8',
        salt: '#524535', saltDirty: '#3a3024', volcanicRock: '#1e1a16', ash: '#281f1a', lavaCrust: '#120e0a',
        beach: '#2a241c', seabedShallow: '#1c1610', seabedDeep: '#08060c', sediment: '#2a2018',
        lakeBed: '#0a0806', riverBed: '#15110c', riverDry: '#302820',
      } },
      ocean: { optics: { deep: '#08060c', sediment: '#2a2018' } },
      provinces: ['#3a3026', '#18140f', '#514436'],
    },
    { // diamond dust: dark terrain scattered with pale blue-white glints
      name: 'diamond dust',
      surface: { metalness: 0.68, darkTerrain: 0.3, palette: {
        rock: '#14181c', rockDark: '#08090c', rockLight: '#3a4654', rockRed: '#2a3640', basalt: '#12161a', scree: '#2e3842', limestone: '#465562',
        soil: '#1a2028', soilDark: '#0a0c10', laterite: '#2c3842', mud: '#0e1218',
        sand: '#202a32', sandRed: '#2c3840', sandPale: '#3e4c58',
        strata1: '#0a0e12', strata2: '#182028', strata3: '#2a3642', strata4: '#465462',
        regolith: '#161c22', highland: '#303c48', mare: '#080a0e', ejecta: '#e8f2ff',
        salt: '#c8dcf0', saltDirty: '#7e94a8', volcanicRock: '#14181e', ash: '#1c242c', lavaCrust: '#0c1014',
        beach: '#202a32', seabedShallow: '#101820', seabedDeep: '#06080c', sediment: '#18242e',
        lakeBed: '#080a0e', riverBed: '#0e141a', riverDry: '#26323c',
      } },
      ocean: { optics: { deep: '#06080c', sediment: '#18242e' } },
      provinces: ['#2c3844', '#10151a', '#9eb8d0'],
    },
  ]);

  // Four muted but clearly different mineral families: slate blue, amethyst, rose quartz and
  // teal grey. Moderate saturation keeps them plausible while giving each seed its own hue.
  WS.gen.paletteVariants('crystalline', [
    { // slate blue: cool blue-grey crystal terraces and pale frost
      name: 'slate blue',
      surface: { palette: {
        regolith: '#5c7488', highland: '#aec2ce', mare: '#344a5e', ejecta: '#aec2ce',
        rock: '#5c7488', rockDark: '#344a5e', rockLight: '#aec2ce', rockRed: '#8a9bb0', basalt: '#40586c', scree: '#7992a4', limestone: '#bccdd6',
        soil: '#647c8e', soilDark: '#3b5064', laterite: '#8a9bb0', mud: '#4e6476',
        sand: '#7992a4', sandPale: '#bccdd6', sandRed: '#8a9bb0', salt: '#aec2ce', saltDirty: '#7992a4',
        snow: '#aec2ce', snowDirty: '#7992a4',
        strata1: '#344a5e', strata2: '#5c7488', strata3: '#8a9bb0', strata4: '#aec2ce',
        riverDry: '#344a5e', riverBed: '#5c7488', lakeBed: '#344a5e',
      } },
      clouds: { coverage: 0.06 },
      provinces: ['#8a9bb0', '#5c7488', '#344a5e'],
    },
    { // amethyst: violet spires over dark purple bedrock
      name: 'amethyst',
      surface: { palette: {
        regolith: '#8a6aa8', highland: '#c8b4d8', mare: '#5a4278', ejecta: '#c8b4d8',
        rock: '#8a6aa8', rockDark: '#5a4278', rockLight: '#c8b4d8', rockRed: '#b088c0', basalt: '#6c528a', scree: '#a184b8', limestone: '#d2c2de',
        soil: '#8a6aa8', soilDark: '#5a4278', laterite: '#b088c0', mud: '#6e548e',
        sand: '#a184b8', sandPale: '#d2c2de', sandRed: '#b088c0', salt: '#c8b4d8', saltDirty: '#a184b8',
        snow: '#c8b4d8', snowDirty: '#a184b8',
        strata1: '#5a4278', strata2: '#8a6aa8', strata3: '#b088c0', strata4: '#c8b4d8',
        riverDry: '#6c528a', riverBed: '#8a6aa8', lakeBed: '#5a4278',
      } },
      clouds: { coverage: 0.08 },
      provinces: ['#b088c0', '#8a6aa8', '#5a4278'],
    },
    { // rose quartz: dusty rose facets and warm rose-tinted dust
      name: 'rose quartz',
      surface: { palette: {
        regolith: '#c08598', highland: '#e4c4cc', mare: '#8a586c', ejecta: '#e4c4cc',
        rock: '#c08598', rockDark: '#8a586c', rockLight: '#e4c4cc', rockRed: '#d49eb0', basalt: '#a06c80', scree: '#d0a0ae', limestone: '#e8ccd4',
        soil: '#c08598', soilDark: '#8a586c', laterite: '#d49eb0', mud: '#9c687c',
        sand: '#d0a0ae', sandPale: '#e8ccd4', sandRed: '#d49eb0', salt: '#e4c4cc', saltDirty: '#d0a0ae',
        snow: '#e4c4cc', snowDirty: '#d0a0ae',
        strata1: '#8a586c', strata2: '#c08598', strata3: '#d49eb0', strata4: '#e4c4cc',
        riverDry: '#a06c80', riverBed: '#c08598', lakeBed: '#8a586c',
      } },
      clouds: { coverage: 0.07 },
      provinces: ['#d49eb0', '#c08598', '#8a586c'],
    },
    { // teal grey: blue-green quartz with dark green-grey bedrock
      name: 'teal grey',
      surface: { palette: {
        regolith: '#5e8a88', highland: '#acc8c4', mare: '#365c5c', ejecta: '#acc8c4',
        rock: '#5e8a88', rockDark: '#365c5c', rockLight: '#acc8c4', rockRed: '#8aa8a4', basalt: '#44706e', scree: '#7ca5a1', limestone: '#bed4d0',
        soil: '#5e8a88', soilDark: '#365c5c', laterite: '#8aa8a4', mud: '#49726f',
        sand: '#7ca5a1', sandPale: '#bed4d0', sandRed: '#8aa8a4', salt: '#acc8c4', saltDirty: '#7ca5a1',
        snow: '#acc8c4', snowDirty: '#7ca5a1',
        strata1: '#365c5c', strata2: '#5e8a88', strata3: '#8aa8a4', strata4: '#acc8c4',
        riverDry: '#44706e', riverBed: '#5e8a88', lakeBed: '#365c5c',
      } },
      clouds: { coverage: 0.05 },
      provinces: ['#8aa8a4', '#5e8a88', '#365c5c'],
    },
  ]);

  // Four base metals: pale nickel-steel, blue-black gunmetal, warm bronze with verdigris,
  // dark iron with rust. Oxidation colour and strata contrast make the vein/weathering read distinct.
  WS.gen.paletteVariants('metallic', [
    { // pale nickel-steel: bright silver body, dull gold oxidation, lightly weathered
      name: 'pale nickel-steel',
      surface: { metalness: 0.88, darkTerrain: 0.3, variation: 1.2, palette: {
        rock: '#a7aeb4', rockLight: '#d6dce0', rockDark: '#424a50', rockRed: '#a98a4a', basalt: '#465058', scree: '#a7aeb4',
        soil: '#9aa2a8', soilDark: '#424a50', sand: '#959da4', sandPale: '#c6ccd0', sandRed: '#a28650',
        laterite: '#a98a4a', mud: '#424a50', clay: '#949ca2', dust: '#80888e', gravel: '#a0a8ae',
        strata1: '#424a50', strata2: '#727c84', strata3: '#a7aeb4', strata4: '#d6dce0',
        regolith: '#a7aeb4', highland: '#c2c8cc', mare: '#424a50', ejecta: '#dee4e6',
      } },
      provinces: ['#cbd0d4', '#949ba0', '#424a50'],
    },
    { // gunmetal foundry: blue-black steel, dull bronze oxidation, heavy weathering
      name: 'gunmetal foundry',
      surface: { metalness: 0.92, darkTerrain: 0.7, variation: 1.6, palette: {
        rock: '#59636e', rockLight: '#949ea8', rockDark: '#232b34', rockRed: '#7a5230', basalt: '#2b363f', scree: '#59636e',
        soil: '#525c66', soilDark: '#232b34', sand: '#4c5660', sandPale: '#7e8892', sandRed: '#715034',
        laterite: '#7a5230', mud: '#28313a', clay: '#4e5862', dust: '#3e4852', gravel: '#626c76',
        strata1: '#232b34', strata2: '#4a5660', strata3: '#78848e', strata4: '#aeb8c0',
        regolith: '#59636e', highland: '#828c96', mare: '#232b34', ejecta: '#b8c2ca',
      } },
      provinces: ['#949ea8', '#5e6872', '#232b34'],
    },
    { // bronze crust: warm bronze / copper, muted verdigris oxidation, veined strata
      name: 'bronze crust',
      surface: { metalness: 0.7, darkTerrain: 0.45, variation: 1.4, palette: {
        rock: '#9c7d50', rockLight: '#cbaa72', rockDark: '#4a3a26', rockRed: '#5e8068', basalt: '#50412e', scree: '#9c7d50',
        soil: '#8e7048', soilDark: '#42362a', sand: '#a08055', sandPale: '#d2b482', sandRed: '#6a846e',
        laterite: '#5e8068', mud: '#42362a', clay: '#7e6444', dust: '#72583a', gravel: '#9c7d50',
        strata1: '#4a3a26', strata2: '#7e6440', strata3: '#ad8d5c', strata4: '#dcc094',
        regolith: '#9c7d50', highland: '#c2a26e', mare: '#403224', ejecta: '#e2cca0',
      } },
      provinces: ['#cbae7e', '#8e6c42', '#403224'],
    },
    { // dark iron: near-black iron, rust-red oxidation, sparse pale veins
      name: 'dark iron',
      surface: { metalness: 0.82, darkTerrain: 0.65, variation: 1.5, palette: {
        rock: '#41454a', rockLight: '#747b82', rockDark: '#1b1e21', rockRed: '#844726', basalt: '#262a2e', scree: '#41454a',
        soil: '#3a3e42', soilDark: '#1b1e21', sand: '#3e4246', sandPale: '#6b7278', sandRed: '#774426',
        laterite: '#844726', mud: '#1f2225', clay: '#3e4448', dust: '#34393d', gravel: '#454b50',
        strata1: '#1b1e21', strata2: '#383e44', strata3: '#5e666d', strata4: '#8a9298',
        regolith: '#41454a', highland: '#6b7278', mare: '#1b1e21', ejecta: '#9aa2a8',
      } },
      provinces: ['#787f86', '#444a50', '#1b1e21'],
    },
  ]);
})();
