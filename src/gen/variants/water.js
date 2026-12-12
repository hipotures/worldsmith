// Palette variants for the water types; format in src/gen/palettes.js, model in src/gen/palette-variants.js.
// Each entry is one believable world of its class: muted, natural materials, strong hue only where geology or
// biology earns it, and a different story from its siblings. Only the keys that change are overridden.
(function () {
  'use strict';
  const WS = window.WS;

  // ------------------------------------------------------------------------------------------------ ocean
  // Almost all sea: the variants read through deep-water colour, shelf tone, ice and the tiny islands.
  WS.gen.paletteVariants('ocean', [
    { // cold open water, small granite islets, ice-capped rocks
      name: 'granite islet seas',
      surface: { palette: {
        soil: '#5c5a44', soilDark: '#3e3e30', sand: '#c0b696', sandPale: '#ded5b8', beach: '#d6cbaa',
        grass: '#577844', forest: '#2f6038', forestTropical: '#326a3e', rainforest: '#295836',
        rock: '#6c6960', rockDark: '#46443e', rockLight: '#99947f',
        seabedShallow: '#5D9FA0', seabedDeep: '#17355E', reef: '#6A9A86', sediment: '#7A8068',
        snow: '#eff4f6', seaIce: '#dce9ee', ice: '#c8dce4', iceBlue: '#8db8cc',
      } },
      ocean: { optics: { absorb: [700, 90, 30], deep: '#0B3A78', sediment: '#5A7060' } },
      provinces: ['#4a6a3a', '#8a8468', '#586070'],
    },
    { // warm shallow banks, pale coral sand and low green cays
      name: 'coral shelf seas',
      surface: { palette: {
        soil: '#6a6a48', soilDark: '#4a4a32', sand: '#e0d3aa', sandPale: '#eee4c6', beach: '#eadfbc',
        grass: '#5c8a46', forest: '#307044', forestTropical: '#347a4a', rainforest: '#2a6640',
        rock: '#7c7964', rockDark: '#555246', rockLight: '#a8a68a', carbonate: '#e4efe2',
        seabedShallow: '#2AB8C0', seabedDeep: '#123F78', reef: '#7ACAB8', sediment: '#96AC82',
        snow: '#f2f6f8', seaIce: '#deeaf0', ice: '#cce0e6',
      } },
      ocean: { optics: { absorb: [800, 55, 20], deep: '#0A55A0', sediment: '#7D9C80' } },
      clouds: { amount: 1.05 },
      provinces: ['#9aa878', '#2f6a42', '#c8bd98'],
    },
    { // overcast temperate water, kelp beds and dull olive islands
      name: 'kelp temperate seas',
      surface: { palette: {
        soil: '#4e5240', soilDark: '#333a2c', sand: '#a89e82', sandPale: '#c8c0a6', beach: '#bcb49a',
        grass: '#5a7048', forest: '#33543c', forestTropical: '#365c40', rainforest: '#2c5038',
        rock: '#66645a', rockDark: '#44423c', rockLight: '#908c7c',
        seabedShallow: '#4D8F88', seabedDeep: '#142F5A', reef: '#5A8F78', sediment: '#62705C',
        snow: '#eef2f4', seaIce: '#dae6ea', ice: '#c4d8de',
      } },
      ocean: { optics: { absorb: [640, 100, 35], deep: '#124A7E', sediment: '#4A6254' } },
      atmosphere: { haziness: 1.08 },
      clouds: { amount: 1.1 },
      provinces: ['#4a6244', '#3a4050', '#8a8a72'],
    },
    { // young volcanic seamounts with dark sand and iron-stained rock
      name: 'seamount basalt seas',
      surface: { palette: {
        soil: '#584636', soilDark: '#3b3026', sand: '#9a8c74', sandPale: '#bcae94', beach: '#8e8574',
        grass: '#5a6a3c', forest: '#315234', forestTropical: '#355a38', rainforest: '#2a4a30',
        rock: '#53504a', rockDark: '#34322e', rockLight: '#7d796f', volcanicRock: '#353330',
        seabedShallow: '#3F7E8E', seabedDeep: '#12305E', reef: '#58786A', sediment: '#6A5E4C',
        snow: '#eef2f4', seaIce: '#d8e4e8', ice: '#c2d6dc',
      } },
      ocean: { optics: { absorb: [620, 120, 45], deep: '#0E3F70', sediment: '#5C5040' } },
      atmosphere: { haziness: 0.98 },
      provinces: ['#4a4032', '#2e4e34', '#6a6254'],
    },
  ]);

  // ------------------------------------------------------------------------------------------ continental
  // Green and tan land in all four, but loam, red beds, loess and karst read very differently from orbit.
  WS.gen.paletteVariants('continental', [
    { // classic brown earth and mixed woodland
      name: 'temperate loam',
      surface: { palette: {
        soil: '#7E6A50', soilDark: '#554634', sand: '#BFAE8A', sandPale: '#D8CAA8', beach: '#DED2B4',
        grass: '#748848', forest: '#3C7C36', forestTropical: '#2E783A', forestDry: '#7E8248', savanna: '#B2A066',
        rock: '#807466', rockDark: '#524A40', rockLight: '#A8A08E', limestone: '#C2B8A2',
        seabedShallow: '#A8C0B0', seabedDeep: '#123C68', reef: '#6AA890', sediment: '#9A8C6E',
        snow: '#e9eef2', seaIce: '#d8e4ea', ice: '#c6dce4',
      } },
      ocean: { optics: { absorb: [680, 110, 38], deep: '#15507E' } },
      provinces: ['#6e5b3a', '#4a5636', '#9a8a6a'],
    },
    { // iron-rich red beds and sandstone, olive woodland, warmer shelf
      name: 'iron red beds',
      surface: { palette: {
        soil: '#8e4e32', soilDark: '#5a3424', laterite: '#9c5634', mud: '#6a4630',
        sand: '#c28a5c', sandPale: '#dcb082', beach: '#dcc49c',
        grass: '#7d8444', forest: '#3a6e34', forestTropical: '#2c6e38', forestDry: '#7a7440', savanna: '#b08a52',
        rock: '#8c5c44', rockDark: '#573c2e', rockLight: '#b88a68', strata1: '#8a5034', strata2: '#b47a4e',
        seabedShallow: '#C8AC8C', seabedDeep: '#123E6A', reef: '#7A9C7A', sediment: '#A07048',
        snow: '#e9eef2', seaIce: '#d8e4ea',
      } },
      ocean: { optics: { absorb: [760, 130, 45], deep: '#123E6A', sediment: '#A07048' } },
      atmosphere: { tint: [1.05, 1.0, 0.96] },
      provinces: ['#94563a', '#6b6a42', '#55463a'],
    },
    { // pale windblown silt and dry steppe grasslands
      name: 'loess steppe',
      surface: { palette: {
        soil: '#a89060', soilDark: '#6f5c3e', sand: '#cfb688', sandPale: '#e4d2ac', beach: '#ddd0b0',
        grass: '#8e8a52', forest: '#567840', forestTropical: '#4a7844', forestDry: '#7e7c48',
        savanna: '#b0a068', shrub: '#938a52', steppe: '#ab9c68',
        rock: '#97876e', rockDark: '#655b48', rockLight: '#bcae90',
        seabedShallow: '#D2C8A2', seabedDeep: '#1A4A7A', reef: '#7EA288', sediment: '#B8A678',
        snow: '#ecefe8', seaIce: '#dce6e6',
      } },
      ocean: { optics: { absorb: [650, 100, 35], deep: '#1A4A7A', sediment: '#B8A678' } },
      atmosphere: { tint: [1.04, 1.02, 0.96], haziness: 1.05 },
      provinces: ['#b0a072', '#7a7a50', '#8a7050'],
    },
    { // limestone plateaus, pale rock and deep green valleys, limestone shelf
      name: 'karst plateau',
      surface: { palette: {
        soil: '#6b6348', soilDark: '#48432f', sand: '#d2c3a0', sandPale: '#e6dcc0', beach: '#e0d4b4',
        grass: '#668050', forest: '#345a38', forestTropical: '#2c603c', forestDry: '#5c7040', savanna: '#8d9254',
        rock: '#79746a', rockDark: '#4d4a44', rockLight: '#a8a294', limestone: '#c8c0aa',
        seabedShallow: '#B8D8C8', seabedDeep: '#0E4E86', reef: '#7AB0A0', sediment: '#9AA88A',
        snow: '#eef1f0', seaIce: '#dae6e8',
      } },
      ocean: { optics: { absorb: [600, 95, 45], deep: '#0E4E86', sediment: '#9AA88A' } },
      atmosphere: { tint: [0.98, 1.04, 1.02] },
      provinces: ['#b7b09c', '#3f6040', '#7c7460'],
    },
  ]);

  // ------------------------------------------------------------------------------------------------ terran
  // Earth-reference variants: all still blue seas, brown-green land and white ice, with different ground geology.
  WS.gen.paletteVariants('terran', [
    { // old continental shield, sandy coasts, mixed forest
      name: 'granite craton',
      surface: { palette: {
        soil: '#6a5a44', soilDark: '#453a2c', sand: '#c2ae8a', sandPale: '#dcd0b0', beach: '#d8cbaa',
        grass: '#5c7a3e', forest: '#2f5a30', forestTropical: '#316038', forestDry: '#6a6e42', boreal: '#26462e',
        savanna: '#8d8a4e', rock: '#757065', rockDark: '#4c4842', rockLight: '#a29b8d',
        seabedShallow: '#7aa8a2', seabedDeep: '#1b3450', reef: '#6c9a90', sediment: '#8a7c5e',
        snow: '#eef2f4', seaIce: '#dce6ea', ice: '#c6dce4',
      } },
      ocean: { optics: { deep: '#14508c' } },
      provinces: ['#6f6a52', '#3f5a34', '#a39a80'],
    },
    { // silty floodplains, wetlands and dark alluvium
      name: 'alluvial delta',
      surface: { palette: {
        soil: '#5b4a34', soilDark: '#3b3022', mud: '#4a3e2c', clay: '#9a8a6c',
        sand: '#b6a482', sandPale: '#d4c6a4', beach: '#c8bb9a',
        grass: '#5a7a3c', forest: '#34532c', forestTropical: '#365a32', wetland: '#384a30', moss: '#475430',
        rock: '#6e6556', rockDark: '#47423a', rockLight: '#9a9182',
        seabedShallow: '#8ab0a0', seabedDeep: '#17344e', reef: '#6c9a86', sediment: '#8a7752',
        snow: '#eef2f4', seaIce: '#dce6ea',
      } },
      provinces: ['#4c402e', '#5c7440', '#9a8a6c'],
    },
    { // dark lava fields, iron soil and dry scrub
      name: 'basaltic provinces',
      surface: { palette: {
        soil: '#5a4638', soilDark: '#3a2f26', laterite: '#7a5038',
        sand: '#9a8c74', sandPale: '#bcb09a', beach: '#a89e8e',
        grass: '#66703c', forest: '#345234', forestTropical: '#375638', forestDry: '#74703e', savanna: '#8a804a',
        rock: '#4a4642', rockDark: '#2f2d2a', rockLight: '#746f68', basalt: '#33312e', volcanicRock: '#2e2c2a',
        seabedShallow: '#709c96', seabedDeep: '#173049', reef: '#688c7e', sediment: '#756a54',
        snow: '#eef2f4', seaIce: '#d8e4e8',
      } },
      ocean: { optics: { deep: '#103f72' } },
      provinces: ['#4a3c32', '#5c6240', '#777064'],
    },
    { // buff loess blankets and dry grassland
      name: 'loess belts',
      surface: { palette: {
        soil: '#9a8260', soilDark: '#6f5c40', sand: '#cbb38a', sandPale: '#e2d2b0', beach: '#d6c7a4',
        grass: '#7a844e', forest: '#456a38', forestTropical: '#4a7040', forestDry: '#78804c',
        savanna: '#a89a62', steppe: '#9e9468',
        rock: '#8f8572', rockDark: '#605a4c', rockLight: '#b8ae98',
        seabedShallow: '#8cb0a6', seabedDeep: '#193650', reef: '#7a9c88', sediment: '#ab9872',
        snow: '#eef2f4', seaIce: '#dce6ea',
      } },
      atmosphere: { haziness: 1.05 },
      provinces: ['#a89876', '#6d7647', '#847056'],
    },
  ]);

  // ---------------------------------------------------------------------------------------------- tropical
  // Jade canopy and warm shelves throughout, but the ground under it changes from basalt to karst to peat.
  WS.gen.paletteVariants('tropical', [
    { // young volcanic arc, dark sand, steep green slopes
      name: 'volcanic island arc',
      surface: { palette: {
        soil: '#4a3c2a', soilDark: '#2e251a', sand: '#9a8a68', sandPale: '#bfb294', beach: '#8a8068',
        grass: '#527C3A', forest: '#1E5E40', forestTropical: '#22684A', rainforest: '#185238', wetland: '#2a5a3a',
        rock: '#4a4640', rockDark: '#2e2c29', rockLight: '#786f62', volcanicRock: '#2d2b28',
        seabedShallow: '#24A8A8', seabedDeep: '#0a6f8e', reef: '#4abfb0', sediment: '#7a8a52', carbonate: '#d8e8dc',
      } },
      ocean: { optics: { absorb: [880, 20, 45], deep: '#0A6F8E', sediment: '#6A7A50' } },
      provinces: ['#4a3c2c', '#1c5038', '#6a6a4a'],
    },
    { // raised limestone, clear bright water, pale strand
      name: 'karst limestone',
      surface: { palette: {
        soil: '#6b5c3c', soilDark: '#443c28', sand: '#e0ce9e', sandPale: '#eee0bc', beach: '#eee0ba',
        grass: '#567E3C', forest: '#225E40', forestTropical: '#206848', rainforest: '#1a5238', wetland: '#2c5a3c',
        rock: '#8a8270', rockDark: '#575246', rockLight: '#c0b9a2', limestone: '#d2cbb4', carbonate: '#e6f2e4',
        seabedShallow: '#38BEB8', seabedDeep: '#0a7292', reef: '#62d2c2', sediment: '#9aab72',
      } },
      ocean: { optics: { absorb: [820, 18, 42], deep: '#0A7292', sediment: '#9AAB72' } },
      atmosphere: { tint: [0.94, 1.06, 1.04] },
      provinces: ['#c9c2a8', '#20523a', '#8a7a56'],
    },
    { // deeply weathered red earth and brown rivers
      name: 'laterite lowlands',
      surface: { palette: {
        soil: '#7a4a2e', soilDark: '#4a2e1c', laterite: '#9a5a34', mud: '#6a4a30',
        sand: '#b09264', sandPale: '#cdb58e', beach: '#b8a47e',
        grass: '#5f7a38', forest: '#2e5a32', forestTropical: '#33663a', rainforest: '#224a2e',
        forestDry: '#4e5830', savanna: '#7c7840',
        rock: '#6a5844', rockDark: '#413628', rockLight: '#9c8768', riverBed: '#7a5638',
        seabedShallow: '#2a9a9c', seabedDeep: '#0c6a86', reef: '#6aa88c', sediment: '#a07448',
      } },
      ocean: { optics: { absorb: [900, 22, 46], deep: '#0C6A86', sediment: '#A07448' } },
      provinces: ['#94583a', '#3a5c34', '#6a6238'],
    },
    { // tidal wetland, tannin water and grey mudflats
      name: 'mangrove coast',
      surface: { palette: {
        soil: '#4a4028', soilDark: '#30291b', mud: '#3d3220', sand: '#a89a72', sandPale: '#c2b698', beach: '#a49c78',
        grass: '#507044', forest: '#2e5034', forestTropical: '#205039', rainforest: '#1a442f',
        wetland: '#2f4a30', shrub: '#3d5630',
        rock: '#625e4e', rockDark: '#3e3b32', rockLight: '#8b8570', riverBed: '#4a3a28',
        seabedShallow: '#3d8f8a', seabedDeep: '#0a5f7c', reef: '#4a8a78', carbonate: '#c6d6c2', sediment: '#6a6240',
      } },
      ocean: { optics: { absorb: [820, 24, 48], deep: '#0A5F7C', sediment: '#4A3824' } },
      atmosphere: { haziness: 1.15 },
      clouds: { amount: 1.05 },
      provinces: ['#2e4432', '#5c5034', '#3a3020'],
    },
  ]);

  // ------------------------------------------------------------------------------------------------- jungle
  // Dark olive canopy in each; the difference comes from exposed granite, basalt, sandstone or white sand.
  WS.gen.paletteVariants('jungle', [
    { // ancient granite domes breaking a closed canopy
      name: 'granite inselberg',
      surface: { palette: {
        soil: '#56462f', soilDark: '#382e20', sand: '#b0a07c', sandPale: '#c8bd9e', beach: '#beb090',
        rainforest: '#283820', forestTropical: '#30442a', forest: '#374a2c', forestDry: '#505232',
        grass: '#666c38', moss: '#465432',
        rock: '#6e6656', rockDark: '#463f34', rockLight: '#9a8f7a', riverBed: '#755838',
        sediment: '#806a4c', laterite: '#8a5034',
      } },
      clouds: { amount: 0.9 },
      provinces: ['#8a5034', '#33452a', '#b0a07c'],
    },
    { // cool basalt uplands, mossy forest and smoky air
      name: 'basalt plateau',
      surface: { palette: {
        soil: '#4a4030', soilDark: '#302820',
        rainforest: '#26361e', forestTropical: '#304228', forest: '#35462a', moss: '#465632',
        wetland: '#38442a', grass: '#5e683a',
        rock: '#4c4840', rockDark: '#302e2a', rockLight: '#726e62', riverBed: '#4a3a2c', sediment: '#6a5e46',
        seabedShallow: '#3e6258', laterite: '#6e462e',
      } },
      atmosphere: { haziness: 1.15 },
      clouds: { amount: 0.9 },
      provinces: ['#3e3c34', '#2e4028', '#6a5438'],
    },
    { // layered sandstone tablelands with dry forest on the rims
      name: 'sandstone massif',
      surface: { palette: {
        soil: '#5a4228', soilDark: '#33281a',
        rainforest: '#2e3a20', forestTropical: '#384626', forest: '#3e4a2c', forestDry: '#565034',
        savanna: '#7a6a3e', grass: '#6a6a40',
        rock: '#6f5a44', rockDark: '#463a2c', rockLight: '#9a7f60',
        strata1: '#7a4e34', strata2: '#a0714a', strata3: '#8a6346', strata4: '#c0a67e',
        sand: '#b8a47c', riverBed: '#7a5a3a', sediment: '#8a6648',
      } },
      provinces: ['#8a5c3c', '#344426', '#6a6242'],
    },
    { // podzolised white sand, stunted olive canopy, silty brown streams, red clearings
      name: 'white-sand rainforest',
      surface: { palette: {
        soil: '#6A5C44', soilDark: '#473E2E', sand: '#D2C4A0', sandPale: '#E2D6B4', beach: '#D8CAA6',
        rainforest: '#3E4A2C', forestTropical: '#4A5632', forest: '#4E5A34', moss: '#5C663C',
        wetland: '#4A5434', grass: '#7A7A44', forestDry: '#6A6238', savanna: '#837448',
        rock: '#6E6554', rockDark: '#484236', rockLight: '#9A9080',
        riverBed: '#8A6A44', lakeBed: '#5A462C', sediment: '#9A7A50', laterite: '#9A5A38',
      } },
      ocean: { optics: { absorb: [640, 120, 40], sediment: '#8A6A48' } },
      provinces: ['#C8B896', '#4A5632', '#9A5A38'],
    },
  ]);

  // ------------------------------------------------------------------------------------------------- swamp
  // Flat olive lowlands and tea water in every variant; peat, silt, mangrove or iron gives each its own cast.
  WS.gen.paletteVariants('swamp', [
    { // sphagnum mats, dark peat and still black-brown water
      name: 'sphagnum peat bog',
      surface: { palette: {
        soil: '#4a4028', soilDark: '#302818', mud: '#342a18', clay: '#625a38', sand: '#786c40', beach: '#887c4e',
        grass: '#6e6a34', forest: '#3e4c28', forestDry: '#5e5830', rainforest: '#364420',
        wetland: '#525626', moss: '#5e6832', shrub: '#565a2e',
        rock: '#676644', rockDark: '#43422e', rockLight: '#888664',
        lakeBed: '#261e0e', riverBed: '#342a16', sediment: '#3c2c18',
      } },
      ocean: { optics: { absorb: [120, 280, 680], deep: '#2a1c0c', sediment: '#3c2c18' } },
      atmosphere: { haziness: 1.3, tint: [1.05, 1.03, 0.8] },
      provinces: ['#525626', '#302818', '#6e6a34'],
    },
    { // flooded forest with silt levees and tea-brown water, clearer olive/grey separation
      name: 'cypress floodplain',
      surface: { palette: {
        soil: '#625A36', soilDark: '#3E3820', mud: '#4E4226', clay: '#887C4C',
        sand: '#9A8C5C', beach: '#A69864',
        grass: '#7A743C', forest: '#44522C', forestDry: '#6E6A34', rainforest: '#3C4A26',
        wetland: '#5E6030', moss: '#5A6432',
        rock: '#6E6850', rockDark: '#484434', rockLight: '#948C70',
        riverBed: '#4E4428', lakeBed: '#382E18', sediment: '#5E5436',
      } },
      ocean: { optics: { absorb: [110, 290, 700], deep: '#3E2A0E', sediment: '#66502E' } },
      atmosphere: {
        haziness: 1.25, tint: [1.01, 1.01, 0.95], aerosol: { albedo: [0.72, 0.72, 0.68] },
        airglow: { color: '#7E9A76', strength: 0.1 },
      },
      clouds: { amount: 1.0 },
      provinces: ['#887C4C', '#44522C', '#5A4426'],
    },
    { // brackish mangrove channels and salt-stained mud
      name: 'mangrove delta',
      surface: { palette: {
        soil: '#525434', soilDark: '#363a26', mud: '#403a26', clay: '#8a7e52',
        sand: '#a8a276', beach: '#b0a880', salt: '#c8c2aa',
        grass: '#68703c', forest: '#36502c', forestDry: '#585a32', rainforest: '#32482a',
        wetland: '#405430', moss: '#4a5832',
        rock: '#666850', rockDark: '#424434', rockLight: '#8c8c70',
        riverBed: '#463e28', sediment: '#585c40',
      } },
      ocean: { optics: { absorb: [130, 290, 690], deep: '#2e2812', sediment: '#585c40' } },
      atmosphere: { haziness: 1.2, tint: [1.03, 1.05, 0.86] },
      provinces: ['#a8a27a', '#36502c', '#4a442c'],
    },
    { // rust-stained water, ochre reeds and iron-rich soil
      name: 'iron marsh',
      surface: { palette: {
        soil: '#704c2c', soilDark: '#46301e', laterite: '#90562f', mud: '#604026', clay: '#8e6e48',
        sand: '#a08c5c', beach: '#b09c6c',
        grass: '#826e38', forest: '#46522a', forestDry: '#6e6632', rainforest: '#3a4422',
        wetland: '#62582c', moss: '#5b5b2e', shrub: '#705e30',
        rock: '#6e5e46', rockDark: '#483e2e', rockLight: '#988264',
        riverBed: '#60422a', lakeBed: '#422e1a', sediment: '#8a5a34',
      } },
      ocean: { optics: { absorb: [150, 290, 680], deep: '#3a2410', sediment: '#8a5a34' } },
      atmosphere: { haziness: 1.35, tint: [1.07, 1.02, 0.8] },
      clouds: { amount: 0.95 },
      provinces: ['#8a5430', '#5c5a2e', '#3e3020'],
    },
  ]);

  // ------------------------------------------------------------------------------------------- archipelago
  // Bright aqua sea and many small isles; coral, basalt, granite and salt-spray give four distinct island sets.
  WS.gen.paletteVariants('archipelago', [
    { // low coral islands with pale carbonate beaches
      name: 'coral isle chain',
      surface: { palette: {
        soil: '#a89a70', soilDark: '#766a48', sand: '#e6d4a0', sandPale: '#f2e6c4', beach: '#eee0b4',
        carbonate: '#ede2c4', grass: '#6aa858', forest: '#3e8a50', forestTropical: '#3a8c4a',
        rainforest: '#2e7440', savanna: '#a6ba66',
        rock: '#a6a088', rockDark: '#746d5c', rockLight: '#cfc7ac', limestone: '#d8d0b8',
        seabedShallow: '#3FD6C4', seabedDeep: '#0B76A0', reef: '#45CCB8', sediment: '#B8CDA4',
      } },
      ocean: { optics: { absorb: [480, 18, 42], deep: '#0B76A0', sediment: '#C8E0CC' } },
      provinces: ['#E2D2AC', '#3D8749', '#9A9478'],
    },
    { // steep volcanic arcs, black sand and bright green pockets
      name: 'basalt arc',
      surface: { palette: {
        soil: '#5a4c34', soilDark: '#3b3224', sand: '#8a8068', sandPale: '#b0a890', beach: '#6e6a5e',
        grass: '#4c9a48', forest: '#2e7a42', forestTropical: '#2c8046', rainforest: '#25663a',
        rock: '#504a42', rockDark: '#302d29', rockLight: '#7d7568', volcanicRock: '#2f2c2a', basalt: '#33302c',
        seabedShallow: '#33BEB0', seabedDeep: '#0B6E9C', reef: '#47BEB0', sediment: '#7A8260',
      } },
      ocean: { optics: { absorb: [500, 20, 44], deep: '#0B6E9C', sediment: '#7A8260' } },
      atmosphere: { haziness: 1.0, tint: [1.02, 1.03, 1.0] },
      provinces: ['#4a463c', '#2f7040', '#6a5c42'],
    },
    { // older grey granite islands with pale sand and calmer water
      name: 'granite isles',
      surface: { palette: {
        soil: '#7a7054', soilDark: '#544c3a', sand: '#d2c4a0', sandPale: '#e6dcc0', beach: '#ddd0b0',
        grass: '#5e8a4a', forest: '#2f6a44', forestTropical: '#30704a', rainforest: '#26583c',
        rock: '#8a8478', rockDark: '#5a554c', rockLight: '#b6ae9e',
        seabedShallow: '#38A8B0', seabedDeep: '#0A6894', reef: '#5CB0A8', sediment: '#98A284',
      } },
      ocean: { optics: { absorb: [520, 20, 42], deep: '#0A6894', sediment: '#98A284' } },
      atmosphere: { tint: [0.99, 1.02, 1.04] },
      provinces: ['#9a927c', '#356b45', '#6a624a'],
    },
    { // low windswept islets, salt crust and sparse scrub
      name: 'salt-spray isles',
      surface: { palette: {
        soil: '#94845c', soilDark: '#665a40', sand: '#e0d0a6', sandPale: '#f0e4c4', beach: '#eee2bc', salt: '#ded9c8',
        grass: '#83904e', forest: '#5a7a40', forestTropical: '#56803e', rainforest: '#3e6a34', savanna: '#b0ae66',
        rock: '#9a9078', rockDark: '#6a6252', rockLight: '#c2b8a0',
        seabedShallow: '#3AB0BC', seabedDeep: '#0A6898', reef: '#52B6B0', sediment: '#AEBC9C',
      } },
      ocean: { optics: { absorb: [500, 18, 40], deep: '#0A6898', sediment: '#B8D0C4' } },
      clouds: { amount: 0.9 },
      provinces: ['#d6caa8', '#6d7d47', '#9a8c6e'],
    },
  ]);

  // ------------------------------------------------------------------------------------------------ pelagic
  // No land: the variants read through abyss hue, kelp or plankton swirls, ice and storm cover.
  WS.gen.paletteVariants('pelagic', [
    { // indigo abyss with drifting olive kelp rafts
      name: 'kelp raft oceans',
      surface: { palette: {
        soil: '#16302a', soilDark: '#0d1e18', sand: '#34564c', beach: '#5a7a68',
        grass: '#1f5a3a', forest: '#174a34', forestTropical: '#1e5a40', rainforest: '#143a2a',
        shrub: '#7a8a2a', reef: '#7a8a2a', sediment: '#1f5a3a',
        rock: '#2a3a48', rockDark: '#16222c', rockLight: '#4a5a68',
        seabedShallow: '#1E5A9A', seabedDeep: '#07305C', lakeBed: '#061018',
        snow: '#e8f2f4', seaIce: '#c8dce4', ice: '#a8c8d8',
      } },
      ocean: { optics: { absorb: [700, 130, 30], deep: '#07305C', plankton: '#2E7642', sediment: '#1F4A38' } },
      clouds: { amount: 1.1 },
      provinces: ['#1a3e34', '#6a7c2e', '#12304a'],
    },
    { // broad yellow-green plankton blooms over blue water
      name: 'bloom belt',
      surface: { palette: {
        soil: '#1d3028', soilDark: '#101e18', sand: '#47604c', beach: '#6a8060',
        grass: '#335f36', forest: '#1f5238', forestTropical: '#245a3c', rainforest: '#163a2c',
        shrub: '#9a9a34', reef: '#9aa23a', sediment: '#3a6238',
        rock: '#33404a', rockDark: '#1d2832', rockLight: '#586472',
        seabedShallow: '#2A5C9A', seabedDeep: '#132A5C',
        snow: '#e8f2f4', seaIce: '#ccdce4',
      } },
      ocean: { optics: { absorb: [680, 120, 28], deep: '#132A5C', plankton: '#7F9A2E', planktonColor: '#8AA832', sediment: '#3A6238' } },
      clouds: { amount: 1.05 },
      provinces: ['#58622c', '#153a5c', '#2e4a34'],
    },
    { // cold slate water, drifting ice and dim low skies
      name: 'polar abyss',
      surface: { palette: {
        soil: '#16242a', soilDark: '#0d171c', sand: '#334650', beach: '#5a6e74',
        grass: '#24483c', forest: '#1a3e36', forestTropical: '#1e443c', rainforest: '#142e2a',
        shrub: '#5c7060', reef: '#5c7060', sediment: '#243c40',
        rock: '#2a3640', rockDark: '#18222a', rockLight: '#4a5862',
        seabedShallow: '#125A7E', seabedDeep: '#04263E',
        snow: '#e6f0f4', seaIce: '#c2d8e0', ice: '#a4c4d2', iceBlue: '#86b0c2',
      } },
      ocean: { optics: { absorb: [660, 150, 40], deep: '#04263E', plankton: '#245248' } },
      atmosphere: { haziness: 1.15 },
      clouds: { amount: 1.15 },
      provinces: ['#384c56', '#182f42', '#a8c0cc'],
    },
    { // violet-blue deep water with sparse pale drifters
      name: 'violet deep',
      surface: { palette: {
        soil: '#1e2432', soilDark: '#121622', sand: '#3c4050', beach: '#5a5868',
        grass: '#2a4436', forest: '#203c30', forestTropical: '#244036', rainforest: '#18302a',
        shrub: '#6a5a6e', reef: '#6f6276', sediment: '#2c3446',
        rock: '#33304a', rockDark: '#1f1d30', rockLight: '#55506e',
        seabedShallow: '#3A3AA0', seabedDeep: '#150A50',
        snow: '#e8f2f4', seaIce: '#cbd4e8',
      } },
      ocean: { optics: { absorb: [740, 110, 22], deep: '#150A50', plankton: '#5A4A7A' } },
      atmosphere: { tint: [0.90, 0.84, 1.12], haziness: 1.1 },
      clouds: { amount: 1.2 },
      provinces: ['#34424E', '#16405A', '#4A4A42'],
    },
  ]);

  // -------------------------------------------------------------------------------------------------- forest
  // Four forest types: autumn woodland, dark taiga, wet evergreen and pale beech limestone, all with winter caps.
  WS.gen.paletteVariants('forest', [
    { // oak woodland turning russet in autumn
      name: 'oak and russet autumn',
      surface: { palette: {
        soil: '#5e4c34', soilDark: '#3e3222', sand: '#c2a674', sandPale: '#d8c6a2', beach: '#dccba8',
        grass: '#5a8f30', forest: '#30702c', forestTropical: '#306a34', forestDry: '#b86428',
        boreal: '#23462c', savanna: '#b0602c', shrub: '#8e4024', steppe: '#a85e2c',
        rock: '#6e6452', rockDark: '#484032', rockLight: '#918672',
        seabedShallow: '#24607a', seabedDeep: '#0e2a44', reef: '#4a8a9a', sediment: '#8a7a50',
        snow: '#edf2f4', seaIce: '#d8e6ec', ice: '#c0d8e4',
      } },
      ocean: { optics: { deep: '#0e2a44', sediment: '#8a7a50' } },
      provinces: ['#b0602c', '#30702c', '#6a6350'],
    },
    { // dark conifers, mossy floor and mirror lakes, a few rusty larch stands
      name: 'boreal taiga',
      surface: { palette: {
        soil: '#4e4332', soilDark: '#322c22', sand: '#a89c7c', sandPale: '#c6ba98', beach: '#bdb39a',
        grass: '#527238', forest: '#245840', forestTropical: '#2a5a3e', forestDry: '#8a6630',
        boreal: '#1a4436', savanna: '#82663a', shrub: '#6a5634', steppe: '#7e6a42',
        rock: '#5e5c54', rockDark: '#3c3e38', rockLight: '#8d8b80',
        seabedShallow: '#24607a', seabedDeep: '#0d2a42', reef: '#4a8290', sediment: '#7a7452',
        snow: '#f0f4f6', seaIce: '#d6e4ea', ice: '#bcd4de',
      } },
      ocean: { optics: { deep: '#0d2a42', sediment: '#7a7452' } },
      clouds: { amount: 1.05 },
      provinces: ['#334a38', '#1b3f34', '#8a6630'],
    },
    { // wet evergreen forest, grey rock, russet deciduous pockets and low cloud
      name: 'temperate rainforest',
      surface: { palette: {
        soil: '#453C2C', soilDark: '#2B2518', mud: '#393020', sand: '#A89A78', sandPale: '#C6B89A', beach: '#C4B79A',
        grass: '#50783C', forest: '#2A5A34', forestTropical: '#30643A', rainforest: '#22502E',
        moss: '#4A5C34', wetland: '#3A4E30', forestDry: '#A85C2C', savanna: '#A86030',
        shrub: '#8A4628', steppe: '#946034', laterite: '#965A34',
        rock: '#6A6458', rockDark: '#464038', rockLight: '#948C7C',
        seabedShallow: '#2E6E86', seabedDeep: '#0E2A44', reef: '#5A8E9A', sediment: '#7A6E50',
        snow: '#edf2f4', seaIce: '#d8e6ec',
      } },
      ocean: { optics: { absorb: [700, 110, 40], deep: '#0E2A44', sediment: '#7A6E50' } },
      atmosphere: { haziness: 1.15 },
      clouds: { amount: 1.1 },
      provinces: ['#3F5232', '#A85C2C', '#6A5A3A'],
    },
    { // beech woods on pale limestone with honey autumn
      name: 'limestone beechwood',
      surface: { palette: {
        soil: '#6a5a40', soilDark: '#473c2a', sand: '#cbba92', sandPale: '#dfd0ac', beach: '#d8cbab',
        grass: '#638a42', forest: '#356a34', forestTropical: '#366e3c', forestDry: '#a88438',
        boreal: '#2d5634', savanna: '#a8803e', shrub: '#7a7040', steppe: '#98874c',
        rock: '#847d6e', rockDark: '#565046', rockLight: '#b6ad98', limestone: '#c4bca6',
        seabedShallow: '#22586e', seabedDeep: '#102c46', reef: '#5c9096', sediment: '#93845e',
        snow: '#edf2f4', seaIce: '#d8e6ec',
      } },
      ocean: { optics: { deep: '#102c46', sediment: '#93845e' } },
      provinces: ['#b9af98', '#3c6a38', '#a88438'],
    },
  ]);

  // -------------------------------------------------------------------------------------------------- atoll
  // Pale lagoons and white ring reefs throughout; sand colour and lagoon tint separate the four.
  WS.gen.paletteVariants('atoll', [
    { // near-white coral sand cays with a pale mint-turquoise lagoon
      name: 'white sand cays',
      surface: { palette: {
        soil: '#c8bd9c', soilDark: '#948a6c', sand: '#f4ead2', sandPale: '#fffdf4', beach: '#fffcf0',
        carbonate: '#fffdf6', grass: '#68b85e', forest: '#3a8a4a', forestTropical: '#3e9050', rainforest: '#3a8a4a',
        savanna: '#c4cc84', rock: '#c4bba4', rockDark: '#948c76', rockLight: '#f2ecdc', limestone: '#f2ead8',
        seabedShallow: '#62F2DE', seabedDeep: '#0C6FA6', reef: '#F5E6C2', sediment: '#E0F4E8',
        snow: '#f4f8f8', seaIce: '#dcebec',
      } },
      ocean: { optics: { absorb: [60, 9, 14], deep: '#0C6FA6', sediment: '#E0F4E8' } },
      provinces: ['#F5E6C2', '#4A9A54', '#C6D8C0'],
    },
    { // raised reef rim with brown soil and a deeper, greener lagoon
      name: 'raised coral island',
      surface: { palette: {
        soil: '#8a7050', soilDark: '#5e4c34', sand: '#e8d6ae', sandPale: '#f2e8cc', beach: '#efe2c0',
        carbonate: '#e8e2cc', grass: '#5aa452', forest: '#2f7a42', forestTropical: '#3d8e4c',
        rainforest: '#307e46', savanna: '#b0b874',
        rock: '#b0a68e', rockDark: '#807660', rockLight: '#e0d6bd', limestone: '#e2d6b8',
        seabedShallow: '#46D8C4', seabedDeep: '#0A67A4', reef: '#F5E6C2', sediment: '#C8E6D6',
      } },
      ocean: { optics: { absorb: [80, 10, 15], deep: '#0A67A4', sediment: '#C8E6D6' } },
      provinces: ['#D8C9A4', '#357A42', '#F5E6C2'],
    },
    { // rose-tinted foraminifera sand and a soft, warmer lagoon
      name: 'pink sand cays',
      surface: { palette: {
        soil: '#c0a68c', soilDark: '#8e7864', sand: '#f0d8c8', sandPale: '#f8eae0', beach: '#f6ded0',
        carbonate: '#f6e0d6', grass: '#72b86a', forest: '#448a52', forestTropical: '#4e9660',
        rainforest: '#468c58', savanna: '#d0c48c',
        rock: '#cbb8a4', rockDark: '#9a8874', rockLight: '#f2e4d4', limestone: '#f0dfd0',
        seabedShallow: '#7CE8DC', seabedDeep: '#0D78AC', reef: '#F5E6C2', sediment: '#E4DCD0',
      } },
      ocean: { optics: { absorb: [75, 10, 15], deep: '#0D78AC', sediment: '#E6DCD2' } },
      provinces: ['#F0D8C8', '#4D9054', '#F5E6C2'],
    },
    { // phosphate rock, guano soil and very clear, slightly bluer water
      name: 'phosphate isles',
      surface: { palette: {
        soil: '#c8c09e', soilDark: '#948c70', sand: '#f0e8cc', sandPale: '#fbf4e2', beach: '#f6eed8',
        carbonate: '#f4eeda', salt: '#e8e4d8', grass: '#7ab25e', forest: '#489048', forestTropical: '#4e9a52',
        rainforest: '#469050', savanna: '#c6c68e',
        rock: '#d2ccb4', rockDark: '#9c9480', rockLight: '#f4eedc', limestone: '#f2ead4',
        seabedShallow: '#58E8F0', seabedDeep: '#0A72AA', reef: '#F5E6C2', sediment: '#E0EFE4',
      } },
      ocean: { optics: { absorb: [65, 8, 16], deep: '#0A72AA', sediment: '#E0EFE4' } },
      clouds: { amount: 0.85 },
      provinces: ['#EEE6CC', '#5C9A50', '#F5E6C2'],
    },
  ]);

  // ---------------------------------------------------------------------------------------------- gaia-world
  // Hyperfertile green land and golden light in all four; the strong blossom accents are botanical, not paint.
  WS.gen.paletteVariants('gaia-world', [
    { // emerald grassland with rose-flowered scrub, violet-blue sea
      name: 'rose blossom savanna',
      surface: { palette: {
        soil: '#8a7850', soilDark: '#5c5034', sand: '#e8d4a0', beach: '#f0e2bc',
        grass: '#56A84A', forest: '#219A60', forestTropical: '#1C9664', rainforest: '#1CA068',
        savanna: '#B87A50', shrub: '#A86E48', steppe: '#C6A47C', crop: '#B8885A', moss: '#5CAC4C',
        rock: '#7c8a62', rockDark: '#566145', rockLight: '#aeb996',
        seabedShallow: '#38D0DC', seabedDeep: '#1458B8', reef: '#62D8C8', sediment: '#C8B070',
        snow: '#f8f6f0', seaIce: '#e0f0f0',
      } },
      ocean: { optics: { deep: '#1458B8' } },
      atmosphere: { tint: [1.08, 1.0, 0.98] },
      provinces: ['#B87A50', '#2A9C5C', '#8C8050'],
    },
    { // amber blossoms over deep green groves, green-gold shelf
      name: 'amber grove',
      surface: { palette: {
        soil: '#8a7648', soilDark: '#5c4e30', sand: '#ecd8a0', beach: '#f2e4bc',
        grass: '#68A848', forest: '#26945A', forestTropical: '#1F9A64', rainforest: '#1DA86C',
        savanna: '#D0A24A', shrub: '#C8983E', steppe: '#C8A45C', crop: '#D8AE50', moss: '#70B04C',
        rock: '#7e8858', rockDark: '#566047', rockLight: '#adb48b',
        seabedShallow: '#40D8C4', seabedDeep: '#0A62B8', reef: '#5cd8c4', sediment: '#c2a85e',
      } },
      ocean: { optics: { deep: '#0a62b8', sediment: '#c2a85e' } },
      atmosphere: { tint: [1.14, 1.02, 0.9] },
      provinces: ['#d0a044', '#2c9a5c', '#88764a'],
    },
    { // lilac-flowered plateaus on verdant highland, cool blue shelves
      name: 'lilac highland',
      surface: { palette: {
        soil: '#7e7258', soilDark: '#544c3a', sand: '#ded0a8', beach: '#eae0c0',
        grass: '#58A850', forest: '#28925E', forestTropical: '#22965E', rainforest: '#209C64',
        savanna: '#A89A5C', shrub: '#9A8A50', steppe: '#C0B080', crop: '#A89A62', moss: '#5CAB52',
        rock: '#8c8a80', rockDark: '#626057', rockLight: '#b8b4a8',
        seabedShallow: '#48C8E0', seabedDeep: '#1E58B8', reef: '#60D8C8', sediment: '#B0A078',
        snow: '#f6f5f2', seaIce: '#e2eeee',
      } },
      ocean: { optics: { deep: '#1E58B8', sediment: '#B0A078' } },
      atmosphere: { tint: [1.04, 1.01, 1.0] },
      provinces: ['#A89A62', '#2E9A5E', '#8A8068'],
    },
    { // lush river basin with small coral-red flower belts
      name: 'verdant river basin',
      surface: { palette: {
        soil: '#7e6c46', soilDark: '#54462e', mud: '#5c5034', sand: '#e4d2a2', beach: '#eee0ba',
        grass: '#52B044', forest: '#1A9A5A', forestTropical: '#149C64', rainforest: '#16A46A',
        savanna: '#A86848', shrub: '#9A6044', steppe: '#C09678', crop: '#B07858', moss: '#58AC48',
        rock: '#78845a', rockDark: '#505d42', rockLight: '#a8b28c', riverBed: '#7a6244',
        seabedShallow: '#2ACCC8', seabedDeep: '#0E67B4', reef: '#60D8CC', sediment: '#A89060',
      } },
      ocean: { optics: { deep: '#0E67B4', sediment: '#9C8A60' } },
      provinces: ['#A86848', '#1C9C60', '#7E6C46'],
    },
  ]);

  // -------------------------------------------------------------------------------------------- super-earth
  // Heavy air, teal seas and flat land in all four; ochre, basalt, salt and ice make the continents differ.
  WS.gen.paletteVariants('super-earth', [
    { // ochre flat islands under thick, warm milky air
      name: 'ochre island sea',
      surface: { palette: {
        soil: '#AE8C3A', soilDark: '#6E5620', sand: '#C4A048', sandPale: '#DFC980', beach: '#CBB468',
        grass: '#7C7C36', forest: '#557038', forestTropical: '#476C3C', forestDry: '#A88638',
        shrub: '#746C32', steppe: '#A88638', savanna: '#B08E3C',
        rock: '#7E6C40', rockDark: '#463C26', rockLight: '#A89058',
        seabedShallow: '#4C9C9A', seabedDeep: '#1C5A68', reef: '#5A9A90', sediment: '#7A7E50',
        snow: '#DCE0D8', seaIce: '#C8D4D0', ice: '#B0C6C2',
      } },
      ocean: { optics: { deep: '#1C5A68', sediment: '#7A7E50' } },
      atmosphere: {
        haziness: 1.16, tint: [1.02, 0.99, 0.92], aerosol: { albedo: [0.78, 0.72, 0.58] },
        airglow: { color: '#7AA8A0', strength: 0.1 },
      },
      clouds: { amount: 1.05 },
      provinces: ['#B0944C', '#5C763C', '#8A7C50'],
    },
    { // dark basalt mesas with olive scrub, steel-teal shelves
      name: 'basalt mesas',
      surface: { palette: {
        soil: '#6A5638', soilDark: '#453622', sand: '#9A8A62', sandPale: '#BCAE86', beach: '#A89C78',
        grass: '#6e7440', forest: '#526a38', forestTropical: '#486a3a', forestDry: '#8a7842',
        shrub: '#6e6840', steppe: '#97844c', savanna: '#8c7a46',
        rock: '#4C4438', rockDark: '#2A2620', rockLight: '#7E7564', basalt: '#24221F', volcanicRock: '#201E1B',
        seabedShallow: '#46989A', seabedDeep: '#17525F', reef: '#52948A', sediment: '#6A6E58',
        snow: '#DCE2DC', seaIce: '#C8D4D0',
      } },
      ocean: { optics: { deep: '#17525F', sediment: '#6A6E58' } },
      atmosphere: {
        haziness: 1.2, tint: [0.93, 1.0, 1.02], aerosol: { albedo: [0.66, 0.72, 0.72] },
        airglow: { color: '#7AA8A0', strength: 0.1 },
      },
      clouds: { amount: 1.1 },
      provinces: ['#6B5A40', '#596D3E', '#87806A'],
    },
    { // pale salt basins and buff dunes inland
      name: 'saline interior',
      surface: { palette: {
        soil: '#B09A62', soilDark: '#7E6A40', sand: '#CBB582', sandPale: '#DED0A8', beach: '#C8B98E', salt: '#DDD8C6',
        grass: '#7f8046', forest: '#5e7240', forestTropical: '#506e3e', forestDry: '#a89450',
        shrub: '#807a46', steppe: '#B2A05C', savanna: '#A89854',
        rock: '#8A7C62', rockDark: '#5E563E', rockLight: '#BAAC88',
        seabedShallow: '#4E9C96', seabedDeep: '#1D5866', reef: '#5E9A8C', sediment: '#9A905E',
        snow: '#E2E4DC', seaIce: '#CED8D2',
      } },
      ocean: { optics: { deep: '#1D5866', sediment: '#9A905E' } },
      atmosphere: {
        haziness: 1.22, tint: [1.02, 1.0, 0.94], aerosol: { albedo: [0.80, 0.76, 0.64] },
        airglow: { color: '#7AA8A0', strength: 0.1 },
      },
      clouds: { amount: 1.0 },
      provinces: ['#CEB98A', '#6F7C42', '#9A8E70'],
    },
    { // cold slate highlands with ice caps and steel-blue sea
      name: 'glacial highland',
      surface: { palette: {
        soil: '#7A7048', soilDark: '#4E4832', sand: '#B8A878', sandPale: '#D0C4A4', beach: '#C4B898',
        grass: '#60744C', forest: '#3E5C42', forestTropical: '#3C6046', forestDry: '#7A7044',
        shrub: '#6C744E', steppe: '#8A8458', savanna: '#867C4E',
        rock: '#6A6558', rockDark: '#3E3A34', rockLight: '#968E7C', basalt: '#2A2823',
        seabedShallow: '#4C9C9A', seabedDeep: '#1C5A68', reef: '#5A9A90', sediment: '#748068',
        snow: '#E2E8E6', seaIce: '#C8D8D4', ice: '#B0CCC8', iceBlue: '#8DB2BC',
      } },
      ocean: { optics: { deep: '#1C5A68', sediment: '#748068' } },
      atmosphere: {
        haziness: 1.14, tint: [0.94, 1.0, 1.03], aerosol: { albedo: [0.70, 0.75, 0.76] },
        airglow: { color: '#7AA8A0', strength: 0.1 },
      },
      clouds: { amount: 1.1 },
      provinces: ['#8A8458', '#456048', '#A0A898'],
    },
  ]);
})();
