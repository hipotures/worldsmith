// Palette variants for the cold types; format in src/gen/palettes.js, model in src/gen/palette-variants.js.
// Ice, rock and vegetation stay natural: saturation is reserved for ice optics and irradiation chemistry.
(function () {
  'use strict';
  const WS = window.WS;

  // ----------------------------------------------------------------------------------------------- arctic
  // White pack ice and navy leads in every variant; the age of the ice and the shelf water change.
  WS.gen.paletteVariants('arctic', [
    { // wind-polished first-year pack: a brilliant white cap over deep navy water
      name: 'beaufort pack ice',
      surface: { palette: {
        snow: '#F5F9FD', seaIce: '#E9F3FB', ice: '#BCD7EC', glacierIce: '#CDE5F4', iceBlue: '#86B2D6',
        seabedShallow: '#6888A6', seabedDeep: '#06204A', lakeBed: '#193A60', beach: '#D5E5F2',
        rock: '#6B7D90', rockDark: '#46586C',
      } },
      ocean: { optics: { deep: '#06204A', foamColor: '#DCEBFA' } },
      clouds: { amount: 0.72 },
      provinces: ['#D8EAF8', '#98B6D2', '#5E7892'],
    },
    { // shallow Siberian shelf: silty leads, green-grey old floes and pale teal water
      name: 'siberian shelf',
      surface: { palette: {
        snow: '#EDF2F3', seaIce: '#D3DFE2', ice: '#A9C4D2', glacierIce: '#BCD5DF', iceBlue: '#769DAE',
        seabedShallow: '#6C909A', seabedDeep: '#0D2E44', lakeBed: '#234A5A', beach: '#C2CEC9',
        rock: '#707B78', rockDark: '#4C5A5C',
      } },
      ocean: { optics: { deep: '#0D2E44', sediment: '#6E8B8A' } },
      clouds: { amount: 0.85 },
      provinces: ['#BCCCD0', '#8BA3A6', '#5A7074'],
    },
    { // multi-year drift ice: dirty grey floes, exposed islands and a slate-coloured sea
      name: 'old drift ice',
      surface: { palette: {
        snow: '#E2E9ED', seaIce: '#BECBD2', ice: '#9EB6C4', glacierIce: '#AFCCD8', iceBlue: '#718FA2',
        seabedShallow: '#4C6678', seabedDeep: '#0A1E34', lakeBed: '#142C44', beach: '#AABAC4',
        rock: '#5C6672', rockDark: '#39434E',
      } },
      ocean: { optics: { deep: '#0A1E34', foamColor: '#CFDCE4' } },
      clouds: { amount: 1.0 },
      provinces: ['#AFC0CB', '#788C99', '#4B5D6B'],
    },
    { // coastal polynyas: dark open water and bright ice rims around bare rock
      name: 'polynya coast',
      surface: { palette: {
        snow: '#F7FAFC', seaIce: '#E6F1F6', ice: '#C4DCED', glacierIce: '#D2E9F6', iceBlue: '#83B4D9',
        seabedShallow: '#4A8AA0', seabedDeep: '#06204A', lakeBed: '#163A52', beach: '#D0DFEA',
        rock: '#5F7486', rockDark: '#3B4F62',
      } },
      ocean: { optics: { deep: '#06204A', foamColor: '#E2EFF8' } },
      clouds: { amount: 0.6 },
      provinces: ['#DCECF7', '#8FB3CB', '#536B80'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- tundra
  // Permafrost soils, lichen and dwarf shrubs under low overcast; snow is a patch, not a sheet.
  WS.gen.paletteVariants('tundra', [
    { // mauve-brown moss and lichen yellow, snow only in patches, many small dark thermokarst lakes
      name: 'lichen heath',
      surface: { snow: 0.08, seaIce: 0, vegetation: 1.2, palette: {
        soil: '#795744', soilDark: '#4E3B34', tundra: '#8C6A5A', moss: '#A8A04A', shrub: '#A8A04A',
        forest: '#6E544A', forestDry: '#806052', boreal: '#5E483F', wetland: '#5A4A46',
        steppe: '#A8A04A', grass: '#A89E4A', grassDry: '#B0A44E', snow: '#E8ECEE', snowDirty: '#D8D8D2',
        lakeBed: '#0A1A28', seabedShallow: '#54707A', seabedDeep: '#102A3A', beach: '#A89884',
        rock: '#77766A', rockDark: '#55544A',
      } },
      provinces: ['#A8A04A', '#8C6A5A', '#4E3B34'],
    },
    { // russet dwarf birch and willow scrub on freely drained, iron-brown soil
      name: 'dwarf birch scrub',
      surface: { palette: {
        soil: '#6B4A3C', soilDark: '#3F2E28', tundra: '#8A5F50', moss: '#7E7444', shrub: '#8A5C44',
        forest: '#5C3E34', forestDry: '#6E4A3A', boreal: '#4A332C', wetland: '#54483E',
        steppe: '#9A7A5C', grass: '#937A52', grassDry: '#A78B63', snow: '#EBEDEE', snowDirty: '#D6CEC6',
        lakeBed: '#1E3442', seabedShallow: '#5C757B', seabedDeep: '#344A54', beach: '#B39A84',
        rock: '#746459', rockDark: '#4C4038',
      } },
      clouds: { amount: 0.86 },
      provinces: ['#8A5C44', '#A3906B', '#615245'],
    },
    { // calcareous ground: pale marl, grey-green lichen and clear blue-grey ponds
      name: 'karst limestone tundra',
      surface: { palette: {
        soil: '#7E7769', soilDark: '#58544A', tundra: '#AEA89A', moss: '#9AA382', shrub: '#929A7B',
        forest: '#657062', forestDry: '#737C6A', boreal: '#556254', wetland: '#797E72',
        steppe: '#B6B59B', grass: '#A9AC8A', grassDry: '#BDBBA0', snow: '#EFF1F0', snowDirty: '#DBDBD4',
        lakeBed: '#223E48', seabedShallow: '#6C8A8E', seabedDeep: '#3A5860', beach: '#C2C0AE',
        rock: '#9A988C', rockDark: '#6C6B60',
      } },
      ocean: { optics: { deep: '#3A5860', sediment: '#6C8A8E' } },
      clouds: { amount: 0.92 },
      provinces: ['#B4B49F', '#8F9B80', '#6E7068'],
    },
    { // ashfall tundra: dark tephra soils, muted olive moss and dingy snow
      name: 'ashfall tundra',
      surface: { palette: {
        soil: '#4A4741', soilDark: '#2E2D2A', tundra: '#5E5C54', moss: '#6E7450', shrub: '#646A4E',
        forest: '#394038', forestDry: '#45483C', boreal: '#2E342E', wetland: '#41443E',
        steppe: '#747A60', grass: '#6C7355', grassDry: '#8A8A6C', snow: '#E2E8E8', snowDirty: '#C4C8C2',
        lakeBed: '#142A34', seabedShallow: '#4A646C', seabedDeep: '#233E48', beach: '#8D8D84',
        rock: '#575A55', rockDark: '#383B36',
      } },
      atmosphere: { haziness: 1.25 },
      clouds: { amount: 1.05 },
      provinces: ['#6E7450', '#4E5050', '#2E3030'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- alpine
  // Granite, limestone, basalt and quartzite highlands; snow crests and cold valley lakes in every variant.
  WS.gen.paletteVariants('alpine', [
    { // pale dolomite walls, bright scree slopes and sparse cool conifers
      name: 'dolomite massif',
      surface: { palette: {
        rock: '#A6A8A2', rockLight: '#C6C7BF', rockDark: '#6E756F', scree: '#B4B5AE', gravel: '#97978E',
        soil: '#7A7A70', soilDark: '#55564F', sand: '#B3B0A4', dust: '#A9A79C',
        strata1: '#8E8D82', strata2: '#B5B3A6', strata3: '#9B9B90', strata4: '#CBC8BA',
        snow: '#F7FAFC', snowDirty: '#DEE3E2', ice: '#DEE9EE', glacierIce: '#C2D8E2',
        forest: '#38504C', boreal: '#2A3E3C', grass: '#66746A', steppe: '#889489',
        lakeBed: '#163E5C', seabedDeep: '#163E5C', seabedShallow: '#346E88', beach: '#C4C7BE',
      } },
      clouds: { amount: 0.8 },
      provinces: ['#C4C6BC', '#8D9990', '#5F6A66'],
    },
    { // dark volcanic shield: black scree, small glaciers and dense shadow-green valleys
      name: 'basalt shield range',
      surface: { palette: {
        rock: '#4A4E52', rockLight: '#777C80', rockDark: '#2E3236', scree: '#60666A', gravel: '#54585B',
        soil: '#43464A', soilDark: '#2C2F32', sand: '#777A7D', dust: '#6C6F72',
        strata1: '#34383C', strata2: '#5A6064', strata3: '#454A4E', strata4: '#71767A',
        snow: '#F7FAFC', snowDirty: '#CDD5D9', ice: '#D3E0E8', glacierIce: '#B4CDDA',
        forest: '#2A3E3A', boreal: '#1F302E', grass: '#55635A', steppe: '#748075',
        lakeBed: '#0E324E', seabedDeep: '#0E324E', seabedShallow: '#2A5F78', beach: '#949A9D',
      } },
      clouds: { amount: 0.7 },
      provinces: ['#4C5256', '#6E7478', '#30353A'],
    },
    { // rusty quartzite ridges with warm scree and pale snow in the shaded gullies
      name: 'quartzite red range',
      surface: { palette: {
        rock: '#8A7868', rockLight: '#B0A79A', rockDark: '#5C534A', scree: '#9B8D7E', gravel: '#8C8172',
        soil: '#6E6156', soilDark: '#4A423B', sand: '#A89C8C', dust: '#9C9184',
        strata1: '#6E4C3C', strata2: '#9A6E52', strata3: '#805A46', strata4: '#BBA084',
        snow: '#F7FAFC', snowDirty: '#E0DAD4', ice: '#DCE7EC', glacierIce: '#BFD4DE',
        forest: '#3D4740', boreal: '#2C3731', grass: '#6E745F', steppe: '#948E73',
        lakeBed: '#1C3C54', seabedDeep: '#1C3C54', seabedShallow: '#3C6A80', beach: '#C0AA94',
      } },
      clouds: { amount: 0.9 },
      provinces: ['#9B8D80', '#726B62', '#4A4E50'],
    },
    { // banded gneiss: pink-grey metamorphic walls and rounded, snow-streaked summits
      name: 'gneiss banded range',
      surface: { palette: {
        rock: '#827E7C', rockLight: '#A9A5A2', rockDark: '#575452', scree: '#928D88', gravel: '#857E78',
        soil: '#6E6B66', soilDark: '#4B4945', sand: '#A29B92', dust: '#968F87',
        strata1: '#6E666A', strata2: '#A49796', strata3: '#847A7E', strata4: '#B8AEA8',
        snow: '#FCFDFE', snowDirty: '#D6DADD', ice: '#D8E5EC', glacierIce: '#B7D0DD',
        forest: '#32483E', boreal: '#25382F', grass: '#5E6F5E', steppe: '#808C78',
        lakeBed: '#153A56', seabedDeep: '#153A56', seabedShallow: '#316A84', beach: '#B3AEA5',
      } },
      clouds: { amount: 0.75 },
      provinces: ['#A79B96', '#7A7276', '#52565A'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- glacial
  // Snowball oceans and tidal glaciers; the blue of dense ice and rock flour is real, not neon.
  WS.gen.paletteVariants('glacial', [
    { // blue-white ice cap with calm navy fjords
      name: 'blue-white ice cap',
      surface: { palette: {
        snow: '#EAF6FA', snowDirty: '#BCD9E4', ice: '#9FD9EA', glacierIce: '#A7DCEC', iceBlue: '#4A9CBF',
        seaIce: '#8FD3E8', seabedDeep: '#073047', seabedShallow: '#27637E', lakeBed: '#073047',
        beach: '#B9D9E4', rock: '#5E7C88', rockDark: '#34505C',
      } },
      ocean: { optics: { deep: '#073047', foamColor: '#D8F2FA' } },
      clouds: { amount: 0.6 },
      provinces: ['#C9E7F0', '#6FAFC9', '#3A6E88'],
    },
    { // tidewater glaciers grinding rock flour into turquoise fjords
      name: 'tidewater glacier',
      surface: { palette: {
        snow: '#E4F4F4', snowDirty: '#B0D4D6', ice: '#7ED2D6', glacierIce: '#8CD9DC', iceBlue: '#318FA0',
        seaIce: '#7ACCD2', seabedDeep: '#06323E', seabedShallow: '#226A78', lakeBed: '#06323E',
        beach: '#ADD2D3', rock: '#587A7C', rockDark: '#2E4E52',
      } },
      ocean: { optics: { deep: '#06323E', sediment: '#79B5B0', foamColor: '#D2F2EF' } },
      clouds: { amount: 0.7 },
      provinces: ['#BEE3E3', '#69B8BE', '#3A747C'],
    },
    { // ablation zone: cyan glacier snouts, grey rock flour and narrow dark meltwater fjords
      name: 'ablation ice',
      surface: { palette: {
        snow: '#D8F6FF', snowDirty: '#7FE0F0', ice: '#7FE0F0', glacierIce: '#7FE0F0', iceBlue: '#2A8AB0',
        seaIce: '#7FE0F0', seabedDeep: '#04304A', seabedShallow: '#1E5A7A', lakeBed: '#04304A',
        beach: '#A8D8E4', rock: '#707A82', rockDark: '#44505A',
      } },
      ocean: { optics: { deep: '#04304A', sediment: '#6FAFAE' } },
      atmosphere: { haziness: 1.05 },
      clouds: { amount: 0.75 },
      provinces: ['#7FE0F0', '#D8F6FF', '#2A8AB0'],
    },
    { // a rare blue-ice region: deep sapphire fractures in otherwise pale ice
      name: 'crevasse field', weight: 0.8,
      surface: { palette: {
        snow: '#DCEFF8', snowDirty: '#9FC6DC', ice: '#67B8DB', glacierIce: '#74C4E4', iceBlue: '#216E9E',
        seaIce: '#6CB8DC', seabedDeep: '#052A4A', seabedShallow: '#1E5878', lakeBed: '#052A4A',
        beach: '#A4C9DC', rock: '#526F82', rockDark: '#2C4759',
      } },
      ocean: { optics: { deep: '#052A4A', foamColor: '#D2EAFA' } },
      clouds: { amount: 0.55 },
      provinces: ['#B6DDF0', '#5B9EC4', '#2F5E80'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- boreal
  // Dark conifer taiga with mirror lakes; muted spruce, larch and bog greens, never bright foliage.
  WS.gen.paletteVariants('boreal', [
    { // black spruce and peat muskeg, almost black from orbit
      name: 'black spruce muskeg',
      surface: { palette: {
        boreal: '#0E3229', forest: '#1A5040', moss: '#0A2018', forestDry: '#153228', shrub: '#132820',
        wetland: '#081A14', grass: '#122820', steppe: '#1E3E32', soil: '#0A120E', soilDark: '#060B08',
        lakeBed: '#0E2A4A', seabedDeep: '#0E2A4A', seabedShallow: '#2E5870', beach: '#5A7068',
        snow: '#E8EEF2', snowDirty: '#B8C4C4', rock: '#1E2A26', rockDark: '#121A17',
      } },
      provinces: ['#1A5040', '#0E3229', '#24463A'],
    },
    { // larch taiga: dark olive-green crowns over dark humus
      name: 'larch taiga',
      surface: { palette: {
        boreal: '#20402E', forest: '#2A5038', moss: '#324A2C', forestDry: '#2A4028', shrub: '#30452C',
        wetland: '#1E3424', grass: '#3A5434', steppe: '#3E5A40', soil: '#1A281C', soilDark: '#101A12',
        lakeBed: '#0E2A4A', seabedDeep: '#0E2A4A', seabedShallow: '#3E6574', beach: '#7C8A78',
        snow: '#EBEFEE', snowDirty: '#C4C8BE', rock: '#2C3C32', rockDark: '#1C2A22',
      } },
      clouds: { amount: 0.85 },
      provinces: ['#2A5038', '#20402E', '#3E5A40'],
    },
    { // iron-rich bogs: rust-stained water and muffled dark conifers
      name: 'iron bog taiga',
      surface: { palette: {
        boreal: '#16342A', forest: '#204636', moss: '#2A4830', forestDry: '#26382A', shrub: '#253A2A',
        wetland: '#14281E', grass: '#2E4432', steppe: '#2E4A38', soil: '#1C2A1E', soilDark: '#101A14',
        lakeBed: '#3A3324', seabedDeep: '#0E2A4A', seabedShallow: '#4E6266', beach: '#6E7864',
        snow: '#E6EAE8', snowDirty: '#B9BDB4', rock: '#28362E', rockDark: '#1A241E',
      } },
      ocean: { optics: { sediment: '#5A4028' } },
      clouds: { amount: 1.05 },
      provinces: ['#204636', '#2E4A38', '#14281E'],
    },
    { // limestone pine barrens: pale rock accents, dark thin pines and clearer lakes
      name: 'limestone pine barrens',
      surface: { palette: {
        boreal: '#204434', forest: '#2A5240', moss: '#35563C', forestDry: '#2E4836', shrub: '#3A5A42',
        wetland: '#2E4638', grass: '#46634A', steppe: '#5A7458', soil: '#2A3628', soilDark: '#1A241A',
        lakeBed: '#0E2A4A', seabedDeep: '#0E2A4A', seabedShallow: '#4A8A94', beach: '#8A9688',
        snow: '#F0F2F2', snowDirty: '#D0D2CC', rock: '#4A5C52', rockDark: '#2E3E36',
      } },
      ocean: { optics: { deep: '#2C5E70' } },
      clouds: { amount: 0.9 },
      provinces: ['#2A5240', '#46634A', '#2E3E36'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- snow
  // Cream to ivory snow with dark pine speckle; the ground showing through changes with the terrain.
  WS.gen.paletteVariants('snow', [
    { // warm cream snow over dark pine stands and cool grey bedrock
      name: 'cream pine snow',
      surface: { vegetation: 1.3, palette: {
        snow: '#FBF2DF', snowDirty: '#D6DDDE', ice: '#C9D8E2', glacierIce: '#A8C0CC', seaIce: '#A8C8D8',
        forest: '#2E4A3A', boreal: '#1F352A', shrub: '#33453A', grassDry: '#7A8064',
        steppe: '#C6CFC8', tundra: '#B8C0B8', lakeBed: '#7FA8C0', seabedDeep: '#7FA8C0',
        seabedShallow: '#9AB8C8', beach: '#D4D2CA', rock: '#6A6E68', rockDark: '#4A504A', soil: '#585A50',
      } },
      provinces: ['#E0DED6', '#B9C4C2', '#8A9A94'],
    },
    { // wind-scoured steppe snow: sparse pines over pale, cool drifts
      name: 'wind-scoured steppe snow',
      surface: { vegetation: 0.15, palette: {
        snow: '#FCF8F0', snowDirty: '#D9DEDC', ice: '#CCD9DE', glacierIce: '#ACC3CB', seaIce: '#B4CCD4',
        forest: '#2E4A3A', boreal: '#1F352A', shrub: '#39493E', grassDry: '#8A8E72',
        steppe: '#CDD4CC', tundra: '#BCC5BE', lakeBed: '#86A9BC', seabedDeep: '#86A9BC',
        seabedShallow: '#A2BCC8', beach: '#DAD8D0', rock: '#747A72', rockDark: '#505850', soil: '#646A5C',
      } },
      clouds: { amount: 0.8 },
      provinces: ['#E6E4DC', '#BCC7C2', '#929E96'],
    },
    { // cool ivory snow on pale granite shelves, pine clusters in sheltered valleys
      name: 'granite-shelf snow',
      surface: { vegetation: 1.5, palette: {
        snow: '#EAF4FA', snowDirty: '#CFCFC8', ice: '#C2D6E2', glacierIce: '#A2BDCC', seaIce: '#AEC9D6',
        forest: '#2E4A3A', boreal: '#1F352A', shrub: '#38453A', grassDry: '#848C78',
        steppe: '#C4CBC6', tundra: '#B3BDB8', lakeBed: '#6F9CB8', seabedDeep: '#6F9CB8',
        seabedShallow: '#8FB4C6', beach: '#CACCC5', rock: '#8C8D88', rockDark: '#5F625E', soil: '#5E6058',
      } },
      clouds: { amount: 0.85 },
      provinces: ['#D0D1C9', '#9CA093', '#656A63'],
    },
    { // ash-dusted snow: cool grey tephra on the drifts and dark pine in the valleys
      name: 'ash-dusted snow',
      surface: { vegetation: 0.7, palette: {
        snow: '#D8E0E2', snowDirty: '#C2C8C6', ice: '#BCCBD2', glacierIce: '#95ADB8', seaIce: '#9EBBC6',
        forest: '#2E4A3A', boreal: '#1F352A', shrub: '#37453C', grassDry: '#757C68',
        steppe: '#B4BDB6', tundra: '#A6B0A8', lakeBed: '#6A8EA4', seabedDeep: '#6A8EA4',
        seabedShallow: '#88A8B6', beach: '#BABEB6', rock: '#545A56', rockDark: '#343A36', soil: '#4A5048',
      } },
      atmosphere: { haziness: 1.35 },
      clouds: { amount: 1.0 },
      provinces: ['#BFC6C2', '#8A9692', '#5C6662'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- ice
  // Airless shells: no ocean and no cloud, only crust colour and the chemistry of the cracks.
  WS.gen.paletteVariants('ice', [
    { // clean water ice: pale blue crust and sapphire-blue lineae
      name: 'water-ice shell',
      surface: { palette: {
        iceShell: '#DFEEFC', lineae: '#2A4CA8', chaos: '#7FAEE6', ice: '#DFEEFC', iceBlue: '#7FAEE6',
        snow: '#ECF6FF', snowDirty: '#C5D8EA', glacierIce: '#A2C8EE', rock: '#9DB4CC', rockDark: '#6E88A4',
        highland: '#BCCEDF', mare: '#5878A0', ejecta: '#EAF4FF',
      } },
      provinces: ['#7FAEE6', '#5878A0', '#BCCEDF'],
    },
    { // ammonia-water frost: paler blue-white shell with deep blue cracks and muted blue chaos
      name: 'ammonia frost crust', weight: 0.8,
      surface: { palette: {
        iceShell: '#D6E8F6', lineae: '#3A5AA8', chaos: '#9BBBD8', ice: '#D6E8F6', iceBlue: '#7FAEE6',
        snow: '#EAF4FF', snowDirty: '#C5D8EA', glacierIce: '#A2C8EE', rock: '#A6BACE', rockDark: '#768EA6',
        highland: '#C8DEEE', mare: '#7490AE', ejecta: '#EAF4FF',
      } },
      provinces: ['#C8DEEE', '#9DBBD4', '#7A96B0'],
    },
    { // dust-mantled ice: pale blue crust under a thin dusting, sapphire crevasses, cold grey rock
      name: 'dust-mantled ice',
      surface: { palette: {
        iceShell: '#DCEBFA', lineae: '#2A4CA8', chaos: '#8FB4DC', ice: '#DCEBFA', iceBlue: '#7AA6E8',
        snow: '#EAF4FF', snowDirty: '#C6D4DE', glacierIce: '#9EC4EC', rock: '#9DB4CC', rockDark: '#6E88A4',
        highland: '#C8DCEC', mare: '#6889AA', ejecta: '#E8F2FF',
      } },
      atmosphere: { haziness: 0.55 },
      provinces: ['#C5D8E8', '#9BB8D2', '#6E8AAA'],
    },
    { // saline crust: pale blue salt ice with sapphire cracks and a faint cool-green chaos tint
      name: 'saline crust', weight: 0.8,
      surface: { palette: {
        iceShell: '#DCEBFA', lineae: '#2A4CA8', chaos: '#9BBEC6', ice: '#DCEBFA', iceBlue: '#7AA6E8',
        snow: '#EAF4FF', snowDirty: '#C8DCE6', glacierIce: '#9EC4EC', rock: '#A4B8CC', rockDark: '#748EA6',
        highland: '#C6DCEE', mare: '#7892A8', ejecta: '#E8F2FF',
      } },
      provinces: ['#E4F0FA', '#B8D4EB', '#82A6CC'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- frozen
  // Nitrogen plains; tholin hue follows the irradiation chemistry, and stays the only strong colour.
  WS.gen.paletteVariants('frozen', [
    { // dark brick tholin over cream nitrogen plains
      name: 'red tholin plains',
      surface: { palette: {
        n2Ice: '#F6E6D0', tholin: '#8A3418', ice: '#F6E6D0', iceBlue: '#B89A80', hydrocarbon: '#47311E',
        snow: '#F6E6D0', snowDirty: '#D8C8B4', soil: '#4A1A0C', soilDark: '#32130A',
        rock: '#7A5238', rockDark: '#4A2218', basalt: '#32130A', scree: '#6E4A34',
        regolith: '#F6E6D0', highland: '#F6E6D0', mare: '#4A2218', ejecta: '#F8EDDC',
      } },
      clouds: { amount: 0.55 },
      provinces: ['#8A3418', '#F6E6D0', '#4A1A0C'],
    },
    { // dark umber tholin dunes and warmer, dustier nitrogen ice
      name: 'caramel tholin flats',
      surface: { palette: {
        n2Ice: '#F6E6D0', tholin: '#7A3A18', ice: '#EBD8B8', iceBlue: '#B89A80', hydrocarbon: '#5A3A20',
        snow: '#F6E6D0', snowDirty: '#D2BC9C', soil: '#4A2210', soilDark: '#321408',
        rock: '#806048', rockDark: '#543426', basalt: '#321408', scree: '#7A5A44',
        regolith: '#D2BC9C', highland: '#E0C9A8', mare: '#5A2C18', ejecta: '#F4E8D4',
      } },
      clouds: { amount: 0.65 },
      provinces: ['#7A3A18', '#F6E6D0', '#4A1A0C'],
    },
    { // sooty highlands: charcoal tholins in sharp contrast with clean cream ice
      name: 'charcoal tholin highlands', weight: 0.7,
      surface: { palette: {
        n2Ice: '#EFE3CF', tholin: '#4A2A20', ice: '#E2D6C2', iceBlue: '#A89886', hydrocarbon: '#2E2118',
        snow: '#EFE3CF', snowDirty: '#C4B7A6', soil: '#5E4030', soilDark: '#35241C',
        rock: '#A89886', rockDark: '#553C2E', basalt: '#35241C', scree: '#8E7A68',
        regolith: '#C4B7A6', highland: '#DCCDB6', mare: '#3E2A20', ejecta: '#F2E8D8',
      } },
      atmosphere: { haziness: 1.25 },
      clouds: { amount: 0.5 },
      provinces: ['#4A2A20', '#B5A48E', '#2E2118'],
    },
    { // harder irradiation: dark plum tholins over pale nitrogen frost
      name: 'violet tholin chemistry', weight: 0.5,
      surface: { palette: {
        n2Ice: '#EFDCC8', tholin: '#7A3050', ice: '#E6D2BE', iceBlue: '#B48C92', hydrocarbon: '#4A2A38',
        snow: '#EFDCC8', snowDirty: '#CBB3A8', soil: '#7A3C4E', soilDark: '#4E2434',
        rock: '#B48C92', rockDark: '#6A3E52', basalt: '#4E2434', scree: '#9E7C80',
        regolith: '#CBB3A8', highland: '#DBC2B0', mare: '#622E44', ejecta: '#F2E4D6',
      } },
      clouds: { amount: 0.6 },
      provinces: ['#7A3050', '#CBB3A8', '#4E2434'],
    },
  ]);

  // ----------------------------------------------------------------------------------------------- subsurface-ocean
  // Ivory shells over a hidden ocean; lineae and chaos record what the plumes bring up from below.
  WS.gen.paletteVariants('subsurface-ocean', [
    { // iron-rich plumes: classic rust-red lineae and slate-blue chaos
      name: 'rust lineae shell',
      surface: { palette: {
        iceShell: '#E8DCC4', lineae: '#9A3C1E', chaos: '#B8CBD8', ice: '#E8DCC4', iceBlue: '#B8CBD8',
        snow: '#F1E6D6', snowDirty: '#C9B8A2', glacierIce: '#B8CAD2',
        rock: '#D0D8DE', rockDark: '#9AAAB6', highland: '#E8DCC4', ejecta: '#F4EADC',
      } },
      clouds: { amount: 0.7 },
      provinces: ['#9A3C1E', '#B8CBD8', '#E8DCC4'],
    },
    { // salty chaos: orange brine stains and green-grey refrozen ground
      name: 'salty chaos shell',
      surface: { palette: {
        iceShell: '#EDE2CC', lineae: '#9A3C1E', chaos: '#B8CBD8', ice: '#EDE2CC', iceBlue: '#B8CBD8',
        snow: '#F5ECDF', snowDirty: '#D2C4AE', glacierIce: '#C0CED0',
        rock: '#D0D8DE', rockDark: '#9AAAB6', highland: '#DFD4BE', ejecta: '#F6EDE0',
      } },
      clouds: { amount: 0.8 },
      provinces: ['#9A3C1E', '#AFC8C4', '#EDE2CC'],
    },
    { // basaltic fractures: dark cracks from a young, brittle shell
      name: 'basaltic fracture shell',
      surface: { palette: {
        iceShell: '#D6D0C4', lineae: '#9A3C1E', chaos: '#B8CBD8', ice: '#D6D0C4', iceBlue: '#B8CBD8',
        snow: '#E8E4DA', snowDirty: '#BAB6A8', glacierIce: '#A9BCC6',
        rock: '#D0D8DE', rockDark: '#9AAAB6', highland: '#C6C2B4', ejecta: '#EAE6DA',
      } },
      atmosphere: { haziness: 0.6 },
      clouds: { amount: 0.65 },
      provinces: ['#9A3C1E', '#B8CBD8', '#D6D0C4'],
    },
    { // warm plume fallout: copper-ochre stains and a thicker, dustier haze
      name: 'warm plume shell',
      surface: { palette: {
        iceShell: '#F0E4D0', lineae: '#9A3C1E', chaos: '#B8CBD8', ice: '#F0E4D0', iceBlue: '#B8CBD8',
        snow: '#F6EDDF', snowDirty: '#D6C6B2', glacierIce: '#C6D0D2',
        rock: '#D0D8DE', rockDark: '#9AAAB6', highland: '#E2D5C0', ejecta: '#F8F0E4',
      } },
      atmosphere: { haziness: 0.75 },
      clouds: { amount: 0.9 },
      provinces: ['#9A3C1E', '#AEBFB8', '#F0E4D0'],
    },
  ]);
})();
