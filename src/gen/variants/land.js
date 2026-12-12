// Palette variants for the eleven dry / temperate land types; format in src/gen/palettes.js, model in
// src/gen/palette-variants.js. Each variant is a believable world of the same class, different from its siblings
// at a glance from orbit, and overrides only the palette keys that type actually paints.
(function () {
  'use strict';
  const WS = window.WS;

  // ------------------------------------------------------------------------------------------------ desert
  WS.gen.paletteVariants('desert', [
    { // warm orange-gold erg with smaller pale gypsum fields
      name: 'gypsum erg',
      surface: { palette: {
        sand: '#DEA048', sandPale: '#F2C57C', sandRed: '#A85A24', soil: '#C5853E', soilDark: '#7A3F18',
        dust: '#D9A055', gravel: '#A8703E', laterite: '#9E5020', clay: '#B87A3A',
        rock: '#8A5228', rockDark: '#543016', rockLight: '#C08A50', scree: '#9A6A3E', basalt: '#4A2A18', limestone: '#E6CFA4',
        strata1: '#8F4E1E', strata2: '#DEA048', strata3: '#A85A24', strata4: '#F2C57C',
        shrub: '#8F7A45', grassDry: '#B08A4A', beach: '#E6B874', riverDry: '#9A5F30',
        salt: '#EFE3CB', saltDirty: '#D8C3A2', lakeBed: '#4F6A5A', seabedShallow: '#7C8F80',
      } },
      ocean: { optics: { deep: '#293A32', sediment: '#5A4A36' } },
      atmosphere: { haziness: 1.08 },
      provinces: ['#F2C57C', '#C5853E', '#8A5228'],
    },
    { // iron-stained sands and russet hamada, deeper red but still ochre
      name: 'hematite ochres',
      surface: { palette: {
        sand: '#CC8038', sandPale: '#F0B468', sandRed: '#963F1E', soil: '#A95428', soilDark: '#6E3018',
        dust: '#D08A50', gravel: '#9A5834', laterite: '#8E3C1E', clay: '#BC7A4A',
        rock: '#8C4A2C', rockDark: '#5A2A18', rockRed: '#A8522C', rockLight: '#B88250', scree: '#9A6240', basalt: '#4A2818', limestone: '#D8AE7A',
        strata1: '#8E4A2A', strata2: '#CC8038', strata3: '#6E3018', strata4: '#F0B468',
        shrub: '#8A7444', grassDry: '#A68048', beach: '#E0B478', riverDry: '#B4703C',
        salt: '#EAD3AC', saltDirty: '#CFAE8C', lakeBed: '#4F6A5A', seabedShallow: '#7C8F80',
      } },
      ocean: { optics: { deep: '#293A32', sediment: '#5A4A36' } },
      atmosphere: { haziness: 1.18 },
      provinces: ['#F0B468', '#963F1E', '#8C4A2C'],
    },
    { // silky honey-gold sand sea with amber ridge shadows
      name: 'honey dunes',
      surface: { palette: {
        sand: '#E39A3B', sandPale: '#F2C57C', sandRed: '#A85A24', soil: '#C97E33', soilDark: '#7A3F18',
        dust: '#D9A055', gravel: '#A8703E', laterite: '#9E5020', clay: '#B87A3A',
        rock: '#8A5228', rockDark: '#543016', rockRed: '#A85A24', rockLight: '#C08A50', scree: '#9A6A3E', basalt: '#4A2A18', limestone: '#C9A268',
        strata1: '#8F4E1E', strata2: '#E39A3B', strata3: '#A85A24', strata4: '#F2C57C',
        shrub: '#8F7A45', grassDry: '#B08A4A', beach: '#E0B46A', riverDry: '#9A5F30',
        salt: '#ECD8B0', saltDirty: '#D2B68E', lakeBed: '#4F6A5A', seabedShallow: '#7C8F80',
      } },
      ocean: { optics: { deep: '#293A32', sediment: '#5A4A36' } },
      clouds: { amount: 0.75 },
      provinces: ['#F2C57C', '#E39A3B', '#A85A24'],
    },
    { // stony serir: ochre gravel plains, dark rock varnish, little loose sand
      name: 'gravel serir', weight: 0.8,
      surface: { palette: {
        sand: '#C08A42', sandPale: '#E0B06A', sandRed: '#92501F', soil: '#A87A46', soilDark: '#6E4A26',
        dust: '#BF9152', gravel: '#8C6A42', laterite: '#9A5E30', clay: '#B08C60',
        rock: '#7E5A34', rockDark: '#4E321B', rockLight: '#A98A5E', scree: '#8E704C', basalt: '#46301E', limestone: '#C9AC7C',
        strata1: '#7E5A34', strata2: '#C08A42', strata3: '#6E4A26', strata4: '#E0B06A',
        shrub: '#8A7A48', grassDry: '#A68E54', beach: '#DFB878', riverDry: '#A87A46',
        salt: '#E4DAC4', saltDirty: '#C8BAA4', lakeBed: '#4F6A5A', seabedShallow: '#7C8F80',
      } },
      ocean: { optics: { deep: '#293A32', sediment: '#5A4A36' } },
      atmosphere: { haziness: 1.3 },
      provinces: ['#E0B06A', '#A87A46', '#7E5A34'],
    },
  ]);

  // --------------------------------------------------------------------------------------------------- arid
  WS.gen.paletteVariants('arid', [
    { // warm ochre sandstone mesas over dry tawny grass
      name: 'ochre mesas',
      surface: { palette: {
        soil: '#A8664A', soilDark: '#7E4634', sand: '#C99A72', sandPale: '#DBB894', sandRed: '#9E5A3E',
        laterite: '#8C4A32', clay: '#B98A6A', dust: '#C9A080', gravel: '#9A7A66',
        rock: '#8A5A48', rockDark: '#5C3A30', rockRed: '#A8664A', rockLight: '#B08870', scree: '#9E7660', basalt: '#4A3028', limestone: '#C9A88C',
        strata1: '#8A4E3A', strata2: '#C99A72', strata3: '#7C5A48', strata4: '#D8C0A0',
        shrub: '#7C7A45', grassDry: '#9A8A55', steppe: '#8C7A50', salt: '#DCCCB4',
        lakeBed: '#4F6A5A', seabedShallow: '#7A8570', sediment: '#8A7358', mud: '#8A7058',
      } },
      ocean: { optics: { deep: '#293A32', sediment: '#463A2C' } },
      provinces: ['#C99A72', '#8C4A32', '#7C7A45'],
    },
    { // dusty rose-brown scrub with olive sage in the wadis
      name: 'sage scrublands',
      surface: { palette: {
        soil: '#A8664A', soilDark: '#6E4232', sand: '#C99A72', sandPale: '#D8B994', sandRed: '#96543C',
        laterite: '#8C4A32', clay: '#B28668', dust: '#C09A7C', gravel: '#957662',
        rock: '#8A5A48', rockDark: '#54362E', rockLight: '#B08870', scree: '#9E7660', basalt: '#4A3028', limestone: '#C9A88C',
        strata1: '#8A4E3A', strata2: '#C99A72', strata3: '#6E4232', strata4: '#D8C0A0',
        shrub: '#7C7A45', grassDry: '#938B58', steppe: '#847950', salt: '#D8D0BC',
        lakeBed: '#4F6A5A', seabedShallow: '#7A8570', sediment: '#8A7358', mud: '#81755E',
      } },
      ocean: { optics: { deep: '#293A32', sediment: '#463A2C' } },
      atmosphere: { haziness: 1.1 },
      provinces: ['#C99A72', '#7C7A45', '#8A5A48'],
    },
    { // terracotta clay pans and red silt, iron-rich but earthy not garish
      name: 'cinnabar flats',
      surface: { palette: {
        soil: '#A65E48', soilDark: '#74402F', sand: '#C89A7C', sandPale: '#DEBE9E', sandRed: '#A2563C',
        laterite: '#9A4E34', clay: '#BE8062', dust: '#C48C72', gravel: '#9E6A54',
        rock: '#92543E', rockDark: '#62362A', rockRed: '#A65E48', rockLight: '#B48870', scree: '#9A7058', basalt: '#482E26', limestone: '#D8AC90',
        strata1: '#9A4E34', strata2: '#C89A7C', strata3: '#74402F', strata4: '#DEBE9E',
        shrub: '#78784A', grassDry: '#978A58', steppe: '#8E7752', salt: '#E2CDBA',
        lakeBed: '#4F6A5A', seabedShallow: '#7A8570', sediment: '#8A7358', mud: '#826E54',
      } },
      ocean: { optics: { deep: '#293A32', sediment: '#463A2C' } },
      provinces: ['#DEBE9E', '#A2563C', '#78784A'],
    },
    { // narrow gypsum washes over rose-brown scrub, not a pale grey world
      name: 'gypsum wadis',
      surface: { palette: {
        soil: '#A8664A', soilDark: '#704636', sand: '#C99A72', sandPale: '#EBDCC2', sandRed: '#98563C',
        laterite: '#8C4A32', clay: '#C2A080', dust: '#C8A888', gravel: '#9C7A62',
        rock: '#8A5A48', rockDark: '#5A3C30', rockLight: '#B08870', scree: '#9E7660', basalt: '#4A3028', limestone: '#E8DCC4',
        strata1: '#8A4E3A', strata2: '#C99A72', strata3: '#704636', strata4: '#EBDCC2',
        shrub: '#7C7A45', grassDry: '#978C5E', steppe: '#8A7C58', salt: '#EDE2CE',
        lakeBed: '#4F6A5A', seabedShallow: '#7A8570', sediment: '#8A7358', mud: '#847458',
      } },
      ocean: { optics: { deep: '#293A32', sediment: '#463A2C' } },
      clouds: { amount: 0.7 },
      provinces: ['#D8B994', '#A8664A', '#7C7A45'],
    },
  ]);

  // ---------------------------------------------------------------------------------------------- savannah
  WS.gen.paletteVariants('savannah', [
    { // reddish laterite under miombo woodland belts and tawny grass
      name: 'miombo woodland',
      surface: { palette: {
        grass: '#C6A23E', grassDry: '#D6B556', savanna: '#7E8A34', forest: '#4E5E28', forestDry: '#64702E',
        shrub: '#727A32', soil: '#A85E30', laterite: '#A85E30', soilDark: '#7E421F', mud: '#74462A',
        sand: '#C69A52', sandPale: '#DCB872', dust: '#BC9454', rock: '#8A6242', rockRed: '#A6542E',
        limestone: '#C9B080', riverBed: '#847044', lakeBed: '#1E6F78', salt: '#E2D4B4',
      } },
      ocean: { optics: { deep: '#124A50', sediment: '#8A6638' } },
      provinces: ['#D6B556', '#7E8A34', '#A85E30'],
    },
    { // pale straw grassland with scattered acacia and light sandy soil
      name: 'straw grassland',
      surface: { palette: {
        grass: '#D2AE45', grassDry: '#E2C670', savanna: '#9AA048', forest: '#5E6E30', forestDry: '#737C38',
        shrub: '#818A3E', soil: '#B87A40', laterite: '#B87A40', soilDark: '#8A542C', mud: '#825A34',
        sand: '#D2AA62', sandPale: '#E6C782', dust: '#C8A25C', rock: '#92704E', limestone: '#D2BC8C',
        riverBed: '#8C794E', lakeBed: '#247C83',
      } },
      ocean: { optics: { deep: '#164F55', sediment: '#967440' } },
      clouds: { amount: 1.15 },
      provinces: ['#D2AE45', '#9AA048', '#B87A40'],
    },
    { // cooler russet veld: umber grasses and darker earth, transitional but warm
      name: 'russet veld',
      surface: { palette: {
        grass: '#B99650', grassDry: '#C9A862', savanna: '#7C7E3A', forest: '#4A5A2C', forestDry: '#5E6A30',
        shrub: '#6C7440', soil: '#9A5E34', laterite: '#9A5E34', soilDark: '#6E4024', mud: '#6C4A2E',
        sand: '#B99054', sandPale: '#D0AE70', dust: '#AC8C58', rock: '#805C40', limestone: '#BCA47C',
        riverBed: '#7C6C4A', lakeBed: '#226D76',
      } },
      ocean: { optics: { deep: '#14474E', sediment: '#84663C' } },
      atmosphere: { haziness: 1.05 },
      provinces: ['#C9A862', '#6C7440', '#9A5E34'],
    },
    { // wetter floodplain: golden canopy, dark olive river belts, silty soil
      name: 'floodplain grasslands', weight: 0.85,
      surface: { palette: {
        grass: '#C2A848', grassDry: '#D2B45E', savanna: '#6E8236', forest: '#42562A', forestDry: '#53662C',
        shrub: '#5F7440', wetland: '#4A6440', moss: '#5A7042', soil: '#8E6238', laterite: '#9A6638',
        soilDark: '#684426', mud: '#6E5032', sand: '#C0A268', sandPale: '#D6BA82', dust: '#B29458',
        rock: '#846648', riverBed: '#6A7450', lakeBed: '#226E75', salt: '#DCD2B4',
      } },
      ocean: { optics: { deep: '#14474C', sediment: '#806A44' } },
      provinces: ['#D2B45E', '#6E8236', '#8E6238'],
    },
  ]);

  // --------------------------------------------------------------------------------------------------- dune
  WS.gen.paletteVariants('dune', [
    { // deep burnt-orange sand seas with crimson shadow slopes
      name: 'burnt orange erg',
      surface: { palette: {
        sand: '#C85A1E', sandPale: '#E88638', sandRed: '#762812', soil: '#AE481A', soilDark: '#6E2410',
        dust: '#DC7840', gravel: '#96421E', laterite: '#8C3416', clay: '#B45E2A',
        rock: '#80331A', rockDark: '#4E180C', rockRed: '#9E3E1C', basalt: '#702A14',
        strata1: '#762812', strata2: '#C85A1E', strata3: '#9C3E18', strata4: '#E88638',
        beach: '#D27434', riverDry: '#AE521F', salt: '#E4BC92', saltDirty: '#C0926C',
      } },
      atmosphere: { haziness: 1.0 },
      provinces: ['#E88638', '#762812', '#80331A'],
    },
    { // rich rose-gold dunes with crimson slip faces, still a hot sand sea
      name: 'rose quartz dunes',
      surface: { palette: {
        sand: '#D97646', sandPale: '#EFA46A', sandRed: '#9E3E22', soil: '#BE6038', soilDark: '#7A3220',
        dust: '#D98A56', gravel: '#9E5A3C', laterite: '#8E4028', clay: '#C27852',
        rock: '#8A4638', rockDark: '#52281E', rockRed: '#9E5030', limestone: '#DFAE86',
        strata1: '#9E3E22', strata2: '#D97646', strata3: '#7A3220', strata4: '#EFA46A',
        beach: '#DF9258', riverDry: '#B85A34', salt: '#E8C8A2', saltDirty: '#C8A07C',
      } },
      clouds: { amount: 0.6 },
      provinces: ['#EFA46A', '#9E3E22', '#8A4638'],
    },
    { // light ochre dunes with rust shadows, not a pale salt crust
      name: 'chalk dune sea', weight: 0.85,
      surface: { palette: {
        sand: '#D8A960', sandPale: '#EDC98B', sandRed: '#9E6038', soil: '#BE945C', soilDark: '#7A5234',
        dust: '#D9AE70', gravel: '#9E7848', laterite: '#9A6234', clay: '#C59A62',
        rock: '#977044', rockDark: '#5E422E', rockLight: '#C5A272', limestone: '#E8CFA4',
        strata1: '#9E6038', strata2: '#D8A960', strata3: '#7A5234', strata4: '#EDC98B',
        beach: '#DCAC70', riverDry: '#B48450', salt: '#ECD6B0', saltDirty: '#CDB28E',
      } },
      atmosphere: { haziness: 1.15 },
      provinces: ['#EDC98B', '#BE945C', '#9E6038'],
    },
    { // rusty basalt sand erg, dark but warm, not flat charcoal
      name: 'basalt sand erg', weight: 0.6,
      surface: { palette: {
        sand: '#8A5338', sandPale: '#B57C52', sandRed: '#8C3F26', soil: '#6E4534', soilDark: '#432820',
        dust: '#9A6B4E', gravel: '#6E4C3C', laterite: '#7A3C26', clay: '#8E6044',
        rock: '#665046', rockDark: '#382A26', rockRed: '#8C4230', basalt: '#4A362E',
        strata1: '#5E3426', strata2: '#8A5338', strata3: '#382A26', strata4: '#B57C52',
        beach: '#AC7650', riverDry: '#8A5438', salt: '#C9B6A2', saltDirty: '#A89484',
      } },
      clouds: { amount: 0.7 },
      atmosphere: { haziness: 1.1 },
      provinces: ['#B57C52', '#8C3F26', '#4A362E'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- badlands
  WS.gen.paletteVariants('badlands', [
    { // brick-red and cream canyon strata with maroon shadow bands
      name: 'canyon strata',
      surface: { palette: {
        soil: '#A83A24', soilDark: '#5E1F22', laterite: '#982E1C', clay: '#C26A48',
        sand: '#D29668', sandPale: '#E8CDA4', sandRed: '#B2391F', dust: '#BE5836', gravel: '#A05A40',
        rock: '#842E20', rockDark: '#48181C', rockRed: '#B2391F', limestone: '#E8CDA4', scree: '#985844',
        basalt: '#5E1F22', strata1: '#B2391F', strata2: '#E8CDA4', strata3: '#5E1F22', strata4: '#C86A4A',
        beach: '#D8B090', riverDry: '#C08A70', salt: '#EFE2CE', saltDirty: '#D8C4A8',
      } },
      clouds: { amount: 0.6 },
      provinces: ['#E8CDA4', '#B2391F', '#5E1F22'],
    },
    { // mauve-tinted shale around unmistakable red / cream / maroon bands
      name: 'purple shale',
      surface: { palette: {
        soil: '#8E4A46', soilDark: '#4E2430', laterite: '#843844', clay: '#A87084',
        sand: '#D29668', sandPale: '#E8CDA4', sandRed: '#B2391F', dust: '#A8707E', gravel: '#8E6370',
        rock: '#7E3A38', rockDark: '#452430', rockRed: '#B2391F', limestone: '#E8CDA4', scree: '#985844',
        basalt: '#5E1F22', strata1: '#B2391F', strata2: '#E8CDA4', strata3: '#5E1F22', strata4: '#C26A48',
        beach: '#C7B2AC', riverDry: '#AE8E88', salt: '#E6DAD2', saltDirty: '#CBBCC0',
      } },
      provinces: ['#E8CDA4', '#B2391F', '#5E1F22'],
    },
    { // golden ochre and rust escarpments, paler and warmer than classic
      name: 'ochre escarpments',
      surface: { palette: {
        soil: '#B26A34', soilDark: '#70401E', laterite: '#A25A2C', clay: '#CE9058',
        sand: '#DEAC74', sandPale: '#EFD6AE', sandRed: '#BA6A32', dust: '#CC9254', gravel: '#AC744A',
        rock: '#966038', rockDark: '#60401E', rockRed: '#B26A34', limestone: '#EFD6AE', scree: '#B08158',
        strata1: '#B26A34', strata2: '#EFD6AE', strata3: '#70401E', strata4: '#CE9058',
        beach: '#DAC29C', riverDry: '#C09A74', salt: '#F0E4D0', saltDirty: '#DCC8AE',
      } },
      provinces: ['#EFD6AE', '#B2391F', '#5E1F22'],
    },
    { // verdigris only as a minor tint between red and cream strata
      name: 'verdigris clays', weight: 0.7,
      surface: { palette: {
        soil: '#8E6E54', soilDark: '#4C4034', laterite: '#86583E', clay: '#929A72',
        sand: '#D29668', sandPale: '#E8CDA4', sandRed: '#B2391F', dust: '#A88668', gravel: '#868A6C',
        rock: '#8A4634', rockDark: '#52342C', rockRed: '#B2391F', limestone: '#E8CDA4', scree: '#949888',
        basalt: '#5E1F22', strata1: '#B2391F', strata2: '#E8CDA4', strata3: '#5E1F22', strata4: '#C86A4A',
        beach: '#BCBAA0', riverDry: '#A2A288', salt: '#E2E2D2', saltDirty: '#C6C6B4',
      } },
      provinces: ['#E8CDA4', '#B2391F', '#5E1F22'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- salt-flat
  WS.gen.paletteVariants('salt-flat', [
    { // pink-tinged halite pans with aqua brine
      name: 'blush halite pans',
      surface: { palette: {
        salt: '#F8F0E8', saltDirty: '#E4CCC0', carbonate: '#F0C9C4', soil: '#EED6CC', soilDark: '#CBB9A8',
        mud: '#DFC8C0', laterite: '#E2BEB6', sand: '#EBDDD0', sandPale: '#F8F0E8', sandRed: '#EFCBC4',
        clay: '#EFCBC4', dust: '#F2E6DA', gravel: '#D6C0B0', rock: '#D8C4B4', rockDark: '#B89E90',
        limestone: '#F7F3EA', strata1: '#E4CCC0', strata2: '#F8F0E8', strata3: '#CBB9A8', strata4: '#F2E6DA',
        beach: '#EED6CC', lakeBed: '#58D6C8', seabedShallow: '#8AECE0', reef: '#E78AA0',
      } },
      ocean: { optics: { deep: '#5A9990', sediment: '#9A606A' } },
      provinces: ['#F8F0E8', '#EFCBC4', '#CBB9A8'],
    },
    { // white-grey gypsum mirror with cooler palest brine, few wisps
      name: 'gypsum mirror',
      surface: { palette: {
        salt: '#FAF8F2', saltDirty: '#DCD8CC', carbonate: '#E6EDE8', soil: '#E8E6DC', soilDark: '#C4C2B4',
        mud: '#DCDAD0', laterite: '#D6D2C4', sand: '#EEECE2', sandPale: '#FAF8F2', sandRed: '#DEDDD0',
        clay: '#E2E0D4', dust: '#F0EEE6', gravel: '#CBC8BC', rock: '#D2D0C4', rockDark: '#ADA99C',
        limestone: '#FAF8F2', strata1: '#DCD8CC', strata2: '#FAF8F2', strata3: '#C4C2B4', strata4: '#F0EEE6',
        beach: '#E8E6DC', lakeBed: '#9BD8D2', seabedShallow: '#BADCD4', reef: '#D2DCD6',
      } },
      ocean: { optics: { deep: '#7AAFA8', sediment: '#8E8C82' } },
      clouds: { amount: 0.6 },
      provinces: ['#FAF8F2', '#D2D0C4', '#C4BDB2'],
    },
    { // bright white centre ringed by ochre mudflats, warmer salar margins
      name: 'ochre saline margins',
      surface: { palette: {
        salt: '#F2EAD8', saltDirty: '#D6C2A4', carbonate: '#EAD8BE', soil: '#D8BE9A', soilDark: '#AE9470',
        mud: '#C6AA86', laterite: '#BE9C72', sand: '#DFC9A6', sandPale: '#F0E2C6', sandRed: '#CDA980',
        clay: '#D4B892', dust: '#E4D2B4', gravel: '#BCA586', rock: '#C4AF92', rockDark: '#9C866A',
        limestone: '#F2EAD8', strata1: '#D6C2A4', strata2: '#F2EAD8', strata3: '#AE9470', strata4: '#E4D2B4',
        beach: '#DFC9A6', lakeBed: '#BFD0A0', seabedShallow: '#D2DCC0', reef: '#D9A894',
      } },
      ocean: { optics: { deep: '#8AA47E', sediment: '#947A5C' } },
      provinces: ['#F2EAD8', '#D8BE9A', '#9C866A'],
    },
    { // iron-rich hypersaline salar: rust-red mud rims and deep pink brine
      name: 'iron-red salar', weight: 0.75,
      surface: { palette: {
        salt: '#F2E8DE', saltDirty: '#DCC0B0', carbonate: '#EAC0B4', soil: '#CE9A84', soilDark: '#9E6A58',
        mud: '#C08C76', laterite: '#B47860', sand: '#DBB49E', sandPale: '#ECD8C8', sandRed: '#C98E76',
        clay: '#D3A08A', dust: '#E0C4B2', gravel: '#B89884', rock: '#BC9380', rockDark: '#8E6A5A',
        limestone: '#F2E8DE', strata1: '#DCC0B0', strata2: '#F2E8DE', strata3: '#9E6A58', strata4: '#EAC0B4',
        beach: '#DBB49E', lakeBed: '#C88084', seabedShallow: '#E8A6A8', reef: '#D8707C',
      } },
      ocean: { optics: { deep: '#9A5E68', sediment: '#906064' } },
      provinces: ['#F2E8DE', '#C98E76', '#8E6A5A'],
    },
  ]);

  // --------------------------------------------------------------------------------------- mediterranean
  WS.gen.paletteVariants('mediterranean', [
    { // pale karst limestone and olive garrigue above a cobalt sea
      name: 'karst limestone',
      surface: { palette: {
        limestone: '#E3D3A6', clay: '#C9B48A', soil: '#B97F45', soilDark: '#8C5A30',
        sand: '#E0D0A2', sandPale: '#E8D8B0', dust: '#C9B08A', gravel: '#B09A78',
        rock: '#9A8A70', rockDark: '#6E6250', rockLight: '#D8C8A8', rockRed: '#B97F45',
        strata1: '#A87A50', strata2: '#D8C090', strata3: '#8C6A48', strata4: '#E3D3A6',
        grass: '#8A9A45', grassDry: '#A8A050', shrub: '#6E7A38', forestDry: '#4F5A2C', crop: '#A8A050',
        beach: '#E8D8B0', seabedShallow: '#3FC0E0', reef: '#3FC0E0', lakeBed: '#0E5FB4',
        riverBed: '#7A8A70', salt: '#E8E0CC',
      } },
      ocean: { optics: { deep: '#0E5FB4', sediment: '#AFA080' } },
      provinces: ['#E3D3A6', '#8A9A45', '#9A8A70'],
    },
    { // dark volcanic islands with sparse olive scrub and a deep blue sea
      name: 'volcanic islands',
      surface: { palette: {
        limestone: '#C8C4B0', clay: '#9A8E78', soil: '#6E6252', soilDark: '#464038',
        sand: '#A89C84', sandPale: '#C6BA9E', dust: '#B0A48C', gravel: '#8C8270',
        rock: '#5E5A54', rockDark: '#3A3834', rockLight: '#8E8880', basalt: '#4A4642',
        volcanicRock: '#3E3A36', scree: '#776E64', rockRed: '#8A7058',
        strata1: '#6E6252', strata2: '#C8C4B0', strata3: '#464038', strata4: '#9A8E78',
        grass: '#77864A', grassDry: '#96934E', shrub: '#5E6E3C', forestDry: '#43502E',
        beach: '#C6BA9E', seabedShallow: '#2BA6C8', reef: '#2FA8B4', lakeBed: '#0A4F9A',
        riverBed: '#5E6658', salt: '#E0D8C4',
      } },
      ocean: { optics: { deep: '#0A4F9A', sediment: '#8FA8A0' } },
      atmosphere: { haziness: 0.6 },
      provinces: ['#5E5A54', '#77864A', '#C8C4B0'],
    },
    { // warm terra rossa hills over pale limestone, olive groves
      name: 'terra rossa hills',
      surface: { palette: {
        limestone: '#E0CBA6', clay: '#B98258', soil: '#A85E36', soilDark: '#7E4228',
        sand: '#D8B88C', sandPale: '#E8CFA6', dust: '#C79A70', gravel: '#A88462',
        rock: '#9C6E4E', rockDark: '#6E4834', rockLight: '#C9AC8A', rockRed: '#A85E36',
        strata1: '#B98258', strata2: '#E0CBA6', strata3: '#7E4228', strata4: '#C9AC8A',
        grass: '#849246', grassDry: '#A29A50', shrub: '#68763A', forestDry: '#4C5830', crop: '#A29A50',
        beach: '#E8CFA6', seabedShallow: '#35B4D2', reef: '#35B4D2', lakeBed: '#145AA8',
        riverBed: '#7C7458', salt: '#E6DACA',
      } },
      ocean: { optics: { deep: '#145AA8', sediment: '#C09A72' } },
      clouds: { amount: 0.8 },
      provinces: ['#E0CBA6', '#A85E36', '#68763A'],
    },
    { // pale dolomite cliffs, grey-green turf and a cooler steel-blue sea
      name: 'dolomite coast',
      surface: { palette: {
        limestone: '#DCDCD0', clay: '#B2B0A0', soil: '#8E8878', soilDark: '#625E54',
        sand: '#C6C4B4', sandPale: '#DCDACE', dust: '#C4C2B4', gravel: '#A6A496',
        rock: '#98968A', rockDark: '#6A685E', rockLight: '#C6C4B4', rockRed: '#9C8A70',
        strata1: '#B2B0A0', strata2: '#DCDCD0', strata3: '#6A685E', strata4: '#C4C2B4',
        grass: '#808C58', grassDry: '#9A9A62', shrub: '#64704A', forestDry: '#495640',
        beach: '#DCDACE', seabedShallow: '#4FA8C0', reef: '#4FA8C0', lakeBed: '#1A548E',
        riverBed: '#707A6A', salt: '#E8E6DC',
      } },
      ocean: { optics: { deep: '#17568C', sediment: '#A8B0A0' } },
      provinces: ['#DCDCD0', '#808C58', '#98968A'],
    },
  ]);

  // ---------------------------------------------------------------------------------------------- monsoon
  WS.gen.paletteVariants('monsoon', [
    { // flooded rice terraces, olive-teal canopy and silty brown rivers
      name: 'rice terraces',
      surface: { palette: {
        rainforest: '#124E40', forestTropical: '#1A624E', forest: '#3E8240', forestDry: '#688639',
        savanna: '#78883E', grass: '#54883E', grassDry: '#8C9042', shrub: '#3E684A',
        wetland: '#205C4C', moss: '#3C704C', crop: '#6E9244', stubble: '#A8A258',
        soil: '#5E6034', soilDark: '#3A3C24', laterite: '#7A4E2C', clay: '#8C7E54',
        sand: '#B0A070', rock: '#5A6A5A', rockDark: '#3A463C', limestone: '#A8B098',
        beach: '#C8C8A0', riverBed: '#5A7A60', lakeBed: '#124A64', salt: '#D8D8C0',
      } },
      ocean: { optics: { deep: '#124A64', sediment: '#8A6E48' } },
      provinces: ['#6E9244', '#205C4C', '#7A4E2C'],
    },
    { // peat delta: blue-green swamp forest and tea-dark water under low cloud
      name: 'peat delta',
      surface: { palette: {
        rainforest: '#1A4238', forestTropical: '#245048', forest: '#365C4A', forestDry: '#506A46',
        shrub: '#2E5040', wetland: '#2A4A3E', moss: '#405A42', grass: '#5A7448', grassDry: '#82884E',
        soil: '#4A422E', soilDark: '#2E2C20', laterite: '#684628', clay: '#7A6C50',
        sand: '#A89878', rock: '#58635C', rockDark: '#38443F', limestone: '#98A296',
        riverBed: '#4A5A48', lakeBed: '#28484C', sediment: '#6A5840', beach: '#B8B49A',
      } },
      ocean: { optics: { deep: '#1A4250', sediment: '#6A5840' } },
      atmosphere: { haziness: 1.4 },
      provinces: ['#365C4A', '#4A422E', '#58635C'],
    },
    { // basalt coast with dense green growth and dark volcanic cliffs
      name: 'basalt monsoon coast',
      surface: { palette: {
        rainforest: '#183E38', forestTropical: '#22564A', forest: '#3C7446', forestDry: '#5C8042',
        shrub: '#345C48', wetland: '#1E5044', moss: '#3A6048', grass: '#4E7C42', grassDry: '#7C8646',
        soil: '#524A38', soilDark: '#343026', laterite: '#6E4A2E', clay: '#786C54',
        sand: '#A0947C', rock: '#4E5450', rockDark: '#303634', basalt: '#3A4040', rockLight: '#787C74',
        limestone: '#98A094', beach: '#B0AB98', riverBed: '#4C5E50', lakeBed: '#144252',
      } },
      ocean: { optics: { deep: '#103C50', sediment: '#7A7460' } },
      provinces: ['#3C7446', '#4E5450', '#6E4A2E'],
    },
    { // drier monsoon edge: ochre laterite with teal-green scrub, still wet-season green
      name: 'laterite monsoon scrub', weight: 0.85,
      surface: { palette: {
        rainforest: '#22503C', forestTropical: '#2E6246', forest: '#4C7C42', forestDry: '#748A3E',
        savanna: '#849042', grass: '#62823C', grassDry: '#969046', shrub: '#4E7042',
        wetland: '#34604A', moss: '#526E44', soil: '#845A34', soilDark: '#5C3C24',
        laterite: '#845A34', clay: '#9A7E56', sand: '#B6A674', rock: '#726650', rockDark: '#4A4236',
        limestone: '#AEAE96', riverBed: '#6E7454', lakeBed: '#1A4A5A', beach: '#C4BE98',
      } },
      ocean: { optics: { deep: '#1A4A5A', sediment: '#A88A60' } },
      clouds: { amount: 1.1 },
      provinces: ['#849042', '#845A34', '#34604A'],
    },
  ]);

  // ------------------------------------------------------------------------------------------------ steppes
  WS.gen.paletteVariants('steppes', [
    { // pale khaki grass, russet steppe and sage swathes
      name: 'khaki steppe',
      surface: { palette: {
        grass: '#B3A66A', grassDry: '#C6AE60', steppe: '#A5603A', shrub: '#687A50',
        savanna: '#9E6A40', forest: '#566444', forestDry: '#5E6C48', tundra: '#8C6A4A',
        crop: '#B8A866', stubble: '#AE9458', soil: '#A5603A', laterite: '#A5603A', soilDark: '#754026',
        mud: '#825438', sand: '#B8A46C', sandPale: '#CBB882', sandRed: '#9A5230', dust: '#B4986A',
        gravel: '#968262', rock: '#8A745E', rockDark: '#5A463A', limestone: '#BFA980',
        beach: '#C2B07E', seabedShallow: '#6A98AC', lakeBed: '#3D6E86', riverBed: '#7A7454',
      } },
      ocean: { optics: { deep: '#3D6E86', sediment: '#A88E60' } },
      provinces: ['#C6AE60', '#687A50', '#A5603A'],
    },
    { // warmer copper-russet grasses over red-brown earth, very dry
      name: 'copper russet steppe',
      surface: { palette: {
        grass: '#B99658', grassDry: '#C9A868', steppe: '#9E5636', shrub: '#707A50',
        savanna: '#945E3E', forest: '#5A6244', forestDry: '#646C4A', tundra: '#8E6A48',
        crop: '#B6A263', stubble: '#A89058', soil: '#9E6238', laterite: '#9E6238', soilDark: '#6E4028',
        mud: '#7E5236', sand: '#BA9E6A', sandPale: '#D0B882', sandRed: '#965032', dust: '#B08E62',
        gravel: '#947C5E', rock: '#8A6E52', rockDark: '#584438', limestone: '#BDA986',
        riverBed: '#7A7050', lakeBed: '#3B6A80', beach: '#C6B27E',
      } },
      ocean: { optics: { deep: '#3B6A80', sediment: '#B29668' } },
      atmosphere: { haziness: 0.75 },
      provinces: ['#C9A868', '#9E5636', '#707A50'],
    },
    { // cooler sage-grey grassland and pale straw, more continental
      name: 'sage-grey steppe',
      surface: { palette: {
        grass: '#A8A878', grassDry: '#BCB884', steppe: '#8E8560', shrub: '#6E7C60',
        savanna: '#948A5E', forest: '#546350', forestDry: '#5E6B54', tundra: '#8A8870',
        crop: '#B0AE7A', stubble: '#A29E70', soil: '#8C7A5C', laterite: '#8C7A5C', soilDark: '#605440',
        mud: '#746A52', sand: '#B0A888', sandPale: '#C6C0A2', sandRed: '#927A5C', dust: '#B4AC8C',
        gravel: '#8E8874', rock: '#847E6E', rockDark: '#575248', limestone: '#B8B6A2',
        riverBed: '#747660', lakeBed: '#385F72', beach: '#C2BCA2',
      } },
      ocean: { optics: { deep: '#385F72', sediment: '#A6A082' } },
      clouds: { amount: 1.15 },
      provinces: ['#BCB884', '#6E7C60', '#847E6E'],
    },
    { // frost-brown grasses at the cold margin, near tundra but still steppe
      name: 'frost-brown steppe', weight: 0.85,
      surface: { palette: {
        grass: '#A89E70', grassDry: '#B8AE80', steppe: '#8A7050', shrub: '#68745A',
        savanna: '#8E7A56', forest: '#52604C', forestDry: '#5E6854', tundra: '#9A8E74',
        crop: '#ABA276', stubble: '#9C9270', soil: '#82705A', laterite: '#82705A', soilDark: '#5A4E40',
        mud: '#6E6250', sand: '#AEA48A', sandPale: '#C4BCA4', sandRed: '#8E7456', dust: '#B2A98E',
        gravel: '#8E8572', rock: '#827C6E', rockDark: '#565048', limestone: '#B6B2A2',
        riverBed: '#6E7060', lakeBed: '#365A6C', beach: '#BDB5A0',
      } },
      ocean: { optics: { deep: '#365A6C', sediment: '#AEA58C' } },
      atmosphere: { haziness: 0.7 },
      provinces: ['#B8AE80', '#68745A', '#82705A'],
    },
  ]);

  // ------------------------------------------------------------------------------------------------ prairie
  WS.gen.paletteVariants('prairie', [
    { // golden wheat patchwork over black earth
      name: 'wheat belt',
      surface: { palette: {
        crop: '#E0C84A', stubble: '#D8BC44', grass: '#7DB334', grassDry: '#E2CA4C',
        savanna: '#A8C43A', steppe: '#D6BC48', forest: '#569428', forestDry: '#68A430',
        shrub: '#649C30', wetland: '#487D2C', moss: '#68A034', soil: '#4A3422', soilDark: '#2C1E14',
        mud: '#3D2B1D', laterite: '#6E4428', clay: '#8A6C44', sand: '#D4BC62', sandPale: '#E2CF82',
        dust: '#C8B46C', rock: '#7A6C54', limestone: '#C8BA88', riverBed: '#4A7038', beach: '#E0CC82',
      } },
      ocean: { optics: { deep: '#2468A0', sediment: '#C9B070' } },
      provinces: ['#E2CA4C', '#7DB334', '#4A3422'],
    },
    { // greener corn-belt fields, lush but still dark soil
      name: 'corn belt',
      surface: { palette: {
        crop: '#9EA83E', stubble: '#BCAE4A', grass: '#6CA636', grassDry: '#C6BE4A',
        savanna: '#8AB83C', steppe: '#A8A844', forest: '#4C8C2C', forestDry: '#5E9A30',
        shrub: '#5C9434', wetland: '#3E7530', moss: '#5E9638', soil: '#3E2C20', soilDark: '#241A12',
        mud: '#322318', laterite: '#66402A', clay: '#7E6240', sand: '#C8B46A', sandPale: '#DAC886',
        dust: '#BCAA68', rock: '#726650', limestone: '#C2B684', riverBed: '#42683A', beach: '#D4C27A',
      } },
      ocean: { optics: { deep: '#2A709C', sediment: '#C2AE72' } },
      clouds: { amount: 1.1 },
      provinces: ['#9EA83E', '#C6BE4A', '#3E2C20'],
    },
    { // tallgrass black earth, natural prairie with few fields
      name: 'tallgrass black earth',
      surface: { palette: {
        crop: '#BCA84C', stubble: '#B09C48', grass: '#6E9E38', grassDry: '#C4AE4E',
        savanna: '#8CA83C', steppe: '#B0A048', forest: '#4E8430', forestDry: '#609034',
        shrub: '#588C34', wetland: '#3C7030', moss: '#5C8C38', tundra: '#78903E', soil: '#3A2A1E',
        soilDark: '#20160F', mud: '#2E2016', laterite: '#604026', clay: '#7A6040', sand: '#C0AA60',
        sandPale: '#D2BE78', dust: '#B49E60', rock: '#6E6250', limestone: '#BEB08A',
        riverBed: '#406438', beach: '#D6C47A',
      } },
      ocean: { optics: { deep: '#276A98', sediment: '#C4AC6C' } },
      atmosphere: { haziness: 0.6 },
      provinces: ['#6E9E38', '#C4AE4E', '#3A2A1E'],
    },
    { // silty riverine floodplain, dendritic waterways through green-gold fields
      name: 'riverine prairie', weight: 0.9,
      surface: { palette: {
        crop: '#D6C052', stubble: '#C8B24E', grass: '#78AC38', grassDry: '#D4BC54',
        savanna: '#98B840', steppe: '#BCAE50', forest: '#548E30', forestDry: '#669934',
        shrub: '#609630', wetland: '#40782E', moss: '#629638', soil: '#463024', soilDark: '#2A1C14',
        mud: '#3A281C', laterite: '#70472C', clay: '#8E7048', sand: '#D0B868', sandPale: '#E0CC80',
        dust: '#C4AE68', rock: '#786C56', limestone: '#C8BA8C', riverBed: '#4A6E3C',
        beach: '#DCC87E', salt: '#DCD4B6',
      } },
      ocean: { optics: { deep: '#236A9A', sediment: '#C6AE70' } },
      clouds: { amount: 1.15 },
      provinces: ['#D4BC54', '#78AC38', '#463024'],
    },
  ]);

  // ------------------------------------------------------------------------------------------------ highland
  WS.gen.paletteVariants('highland', [
    { // deep cool sage plateaus above plum escarpments, not pale ice
      name: 'sage plateau',
      surface: { palette: {
        grass: '#4E6E54', grassDry: '#687C5E', steppe: '#5C7058', shrub: '#405C48',
        forestDry: '#34503E', tundra: '#66685C', moss: '#405C46', soil: '#5C5060', soilDark: '#30282F',
        clay: '#7C746C', sand: '#888C82', sandPale: '#A0AA9E', dust: '#9AA49A', gravel: '#68645C',
        rock: '#66486A', rockDark: '#38283A', rockLight: '#8A7C8A', limestone: '#A6B0A6', scree: '#726672',
        basalt: '#2E2B36',
        strata1: '#5E4A58', strata2: '#8E7290', strata3: '#423444', strata4: '#B2BCB0',
        beach: '#9E9E90', seabedShallow: '#7895A0', lakeBed: '#2E4A5C', riverBed: '#5A6A60',
      } },
      ocean: { optics: { deep: '#2E4A5C', sediment: '#949E90' } },
      provinces: ['#4E6E54', '#66486A', '#A0AA9E'],
    },
    { // darker basalt cliffs with sage benches and deep valley mist
      name: 'basalt mesa highlands',
      surface: { palette: {
        grass: '#4C6A56', grassDry: '#667C5C', steppe: '#5C6C56', shrub: '#405C4A',
        forestDry: '#3E5C48', tundra: '#747868', moss: '#4C6C54', soil: '#5E5860', soilDark: '#35313A',
        clay: '#868286', sand: '#92908A', sandPale: '#AAA9A0', dust: '#A6A69C', gravel: '#72706C',
        rock: '#3E3A48', rockDark: '#2A2732', rockLight: '#646270', basalt: '#2A2732', scree: '#585660',
        rockRed: '#6E5868', strata1: '#4E4A58', strata2: '#AAA9A0', strata3: '#322F3A', strata4: '#868286',
        beach: '#9A9A90', seabedShallow: '#728C98', lakeBed: '#283F50', riverBed: '#54645E',
      } },
      ocean: { optics: { deep: '#283F50', sediment: '#8C968C' } },
      clouds: { amount: 1.15 },
      provinces: ['#4C6A56', '#3E3A48', '#98988E'],
    },
    { // shaded dolomite cliffs and grey-green turf, cool without reading as snow
      name: 'karst highlands',
      surface: { palette: {
        grass: '#5E7C68', grassDry: '#74846E', steppe: '#687462', shrub: '#4C6454',
        forestDry: '#48644F', tundra: '#86887A', moss: '#58745A', soil: '#847E74', soilDark: '#565248',
        clay: '#9E9A8E', sand: '#B4B2A4', sandPale: '#C6C4B6', dust: '#BEBCAE', gravel: '#949286',
        rock: '#7A786E', rockDark: '#504E46', rockLight: '#A6A69C', limestone: '#A8B2A8', scree: '#8E8E82',
        strata1: '#9E9A8E', strata2: '#C6C8B8', strata3: '#605E54', strata4: '#BEBCAE',
        beach: '#B6B4A4', seabedShallow: '#849AA2', lakeBed: '#345466', riverBed: '#6A786C',
      } },
      ocean: { optics: { deep: '#345466', sediment: '#9EA498' } },
      provinces: ['#5E7C68', '#7A786E', '#A8B2A8'],
    },
    { // colder alpine benches with lichen, muted rock and small snow patches
      name: 'alpine tundra highlands', weight: 0.85,
      surface: { palette: {
        grass: '#5A705E', grassDry: '#6C7A66', steppe: '#64705E', shrub: '#465C4A',
        tundra: '#88887A', moss: '#566E56', forestDry: '#425C4A', soil: '#746E74', soilDark: '#443E46',
        clay: '#92908A', sand: '#A4A096', sandPale: '#BAB8AE', dust: '#B4B0A6', gravel: '#86827C',
        rock: '#78747C', rockDark: '#504C54', rockLight: '#A6A2AA', limestone: '#BABAB2', scree: '#929096',
        strata1: '#746E74', strata2: '#BABAB2', strata3: '#443E46', strata4: '#929096',
        beach: '#A6A49A', seabedShallow: '#8096A0', lakeBed: '#2E4A5C', riverBed: '#606E66',
        snow: '#CDD4D2', snowDirty: '#B0B4AE',
      } },
      ocean: { optics: { deep: '#2E4A5C', sediment: '#9CA298' } },
      atmosphere: { haziness: 0.8 },
      provinces: ['#6A7868', '#78747C', '#B8BEBA'],
    },
  ]);
})();
