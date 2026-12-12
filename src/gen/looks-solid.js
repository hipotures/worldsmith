// Looks for solid worlds: named starting points inside a type, chosen in the Look list.  Registered with
// WS.gen.lookKit.look(type, id, name, overrides); a new seed gives new geography in the same look.
(function () {
  'use strict';
  const { look } = window.WS.gen.lookKit;

  look('barren', 'dark-seas', 'Dark Seas', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.03, milkyWay: 0.3 }, display: { axialTilt: 0.05, spin: 0 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.18, tones: ['#77726c', '#6a6c72', '#57524d'] },
    terrain: { craters: { density: 1.05, basins: 10, mare: 0.85, rays: 0.85, degradation: 0.6 }, relief: { dichotomy: 0.3 } },
    surface: {
      craterContrast: 1.5,
      palette: {
        regolith: '#918d87', highland: '#b5b0a8', mare: '#4e4c4a', ejecta: '#e2ded6', rock: '#918d87', rockDark: '#4e4c4a', rockLight: '#b5b0a8',
        basalt: '#4e4c4a',
      },
      regions: [
        { lat: 33, lon: -106, radius: 19, color: '#5a5855', strength: 0.9, soft: 0.28, ragged: 1 },
        { lat: 27, lon: -73, radius: 11, color: '#56534f', strength: 0.9, soft: 0.28, ragged: 0.95 },
        { lat: 9, lon: -60, radius: 12, color: '#55514f', strength: 0.85, soft: 0.28, ragged: 1.15 },
        { lat: 15, lon: -140, radius: 26, color: '#5d5a56', strength: 0.8, soft: 0.28, ragged: 1.35 },
        { lat: -18, lon: -110, radius: 13, color: '#625f5b', strength: 0.75, soft: 0.28, ragged: 1.25 },
        { lat: -6, lon: -42, radius: 9, color: '#575450', strength: 0.8, soft: 0.28, ragged: 1.15 },
        { lat: 3, lon: -96, radius: 8, color: '#676460', strength: 0.65, soft: 0.28, ragged: 1.35 },
      ],
    },
  });

  look('barren', 'bright-rays', 'Bright Rays', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.03, milkyWay: 0.3 }, display: { axialTilt: 0.08, spin: 0 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.35, tones: ['#8a7d70', '#6f7078', '#5f5750'] },
    terrain: { craters: { density: 1.3, basins: 5, mare: 0.12, rays: 0.55, degradation: 0.5 }, relief: { dichotomy: 0.04, highlands: 0.6 } },
    surface: {
      craterContrast: 1.7,
      palette: {
        regolith: '#80786f', highland: '#958e85', mare: '#645d57', ejecta: '#d6d0c7', rock: '#80786f', rockDark: '#645d57', rockLight: '#958e85',
        basalt: '#645d57',
      },
    },
  });

  look('barren', 'salt-spots', 'Salt Spots', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.03, milkyWay: 0.3 }, display: { axialTilt: 0.08, spin: 0 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.2, tones: ['#5d5954', '#53565a', '#4a4541'] },
    terrain: { heightScale: 0.013, craters: { density: 1.2, basins: 3, mare: 0, rays: 0.35, degradation: 0.55 } },
    surface: {
      craterContrast: 0.9,
      palette: {
        regolith: '#625e59', highland: '#77726c', mare: '#4c4945', ejecta: '#9a958d', rock: '#625e59', rockDark: '#4c4945', rockLight: '#77726c',
        basalt: '#4c4945',
      },
      regions: [
        { lat: 20, lon: -82, radius: 2.4, color: '#eeece6', strength: 0.95, soft: 0.8, ragged: 1.4, solid: 1 },
        { lat: 21.5, lon: -77.5, radius: 1.2, color: '#e8e5dd', strength: 0.9, soft: 0.5, ragged: 1, solid: 1 },
        { lat: -26, lon: -124, radius: 1.4, color: '#d9d5cd', strength: 0.8, soft: 0.5, ragged: 1, solid: 1 },
      ],
    },
  });

  look('barren', 'battered-rubble', 'Battered Rubble', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.03, milkyWay: 0.3 }, display: { axialTilt: 0.2, spin: 0 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.4, tones: ['#8c8272', '#66635e', '#4f4a42'] },
    terrain: {
      heightScale: 0.019, relief: { hills: 1.1, highlands: 1.2, roughness: 1.4 },
      craters: { density: 1.25, basins: 4, mare: 0, rays: 0.5, degradation: 0.35, depth: 1.5 },
    },
    surface: {
      craterContrast: 1.1,
      palette: {
        regolith: '#8d877c', highland: '#a9a294', mare: '#635d54', ejecta: '#c4bdae', rock: '#8d877c', rockDark: '#635d54', rockLight: '#a9a294',
        basalt: '#635d54',
      },
    },
  });

  look('barren', 'patchwork', 'Patchwork', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.03, milkyWay: 0.3 }, display: { axialTilt: 0.25, spin: 0 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.2, tones: ['#8c8f92', '#a7a9aa', '#6f7274'] },
    terrain: {
      heightScale: 0.021, craters: { density: 0.8, basins: 1, mare: 0, rays: 0.25, degradation: 0.55 },
      canyons: { strength: 0.8, rifts: 6, depth: 1.8, terraces: 0.5 }, relief: { hills: 0.8, highlands: 1.1, roughness: 1.2 },
    },
    hydrology: { rivers: { liquid: false, density: 0.2 } },
    surface: {
      craterContrast: 0.9,
      palette: {
        regolith: '#a2a4a5', highland: '#bfc0c0', mare: '#77797b', ejecta: '#d9d9d8', rock: '#a2a4a5', rockDark: '#77797b', rockLight: '#bfc0c0',
        basalt: '#77797b',
      },
      regions: [
        { lat: -26, lon: -78, radius: 25, color: '#737577', strength: 0.7, soft: 0.08, ragged: 0.45, stretch: 1.4 },
        { lat: -24, lon: -82, radius: 13, color: '#b8b9b8', strength: 0.55, soft: 0.1, ragged: 0.8, stretch: 2 },
        { lat: -31, lon: -75, radius: 6, color: '#dcdcda', strength: 0.75, soft: 0.1, ragged: 0.7, stretch: 3 },
        { lat: 28, lon: -128, radius: 19, color: '#7a7c7f', strength: 0.55, soft: 0.1, ragged: 0.55, stretch: 1.8 },
        { lat: 24, lon: -120, radius: 8, color: '#b2b3b3', strength: 0.5, soft: 0.1, ragged: 0.9, stretch: 2.6 },
      ],
    },
  });

  look('barren', 'red-cap', 'Red Cap', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.03, milkyWay: 0.3 }, display: { axialTilt: 0.35, spin: 0 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.15, tones: ['#8d8884', '#9a9795', '#6d6864'] },
    terrain: {
      heightScale: 0.014, craters: { density: 0.75, basins: 2, mare: 0.15, rays: 0.5, degradation: 0.55 },
      canyons: { strength: 0.5, rifts: 3, depth: 1.5 }, relief: { dichotomy: 0.2 },
    },
    hydrology: { rivers: { liquid: false, density: 0.2 } },
    surface: {
      craterContrast: 1.1,
      palette: {
        regolith: '#95908c', highland: '#aea9a4', mare: '#6f6a66', ejecta: '#d2cfca', rock: '#95908c', rockDark: '#6f6a66', rockLight: '#aea9a4',
        basalt: '#6f6a66',
      },
      regions: [
        { lat: 80, lon: -90, radius: 36, color: '#6e382a', strength: 0.95, soft: 0.45, ragged: 0.6, solid: 0.5 },
        { lat: 84, lon: -50, radius: 17, color: '#4a251c', strength: 0.7, soft: 0.4, ragged: 0.8, solid: 0.4 },
      ],
    },
  });

  look('barren', 'red-sun-basalt', 'Red-Sun Basalt', {
    sky: { nebula: 0.05, milkyWay: 0.35 }, moons: [], rings: { enabled: false }, star: { temperature: 2900, intensity: 1.25 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.3, tones: ['#3c332e', '#55453b', '#241f1c'] },
    terrain: { craters: { density: 0.6, basins: 5, mare: 0.75, rays: 0.25 }, volcanoes: { count: 30, shields: 2, activity: 0 } },
    surface: {
      craterContrast: 0.9,
      palette: {
        regolith: '#554a43', highland: '#716259', mare: '#2c2623', ejecta: '#8a7a6c', rock: '#554a43', rockDark: '#2c2623', rockLight: '#716259',
        basalt: '#2c2623', sand: '#554a43', sandPale: '#716259', sandRed: '#554a43', soil: '#554a43', soilDark: '#2c2623', gravel: '#554a43',
      },
    },
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, display: { tidallyLocked: true, exposure: 1.15 },
  });

  look('barren', 'mottled-rock', 'Mottled Rock', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [], display: { spin: 0 },
    sky: { nebula: 0.06, milkyWay: 0.35 }, colorway: { variant: 'classic', strength: 0, provinces: 0.75, tones: ['#7a6250', '#a9aeb2', '#33353a'] },
    terrain: { craters: { density: 0.85, basins: 4, mare: 0.35, rays: 0.35 } },
    surface: {
      palette: {
        regolith: '#827e78', highland: '#a8a39a', mare: '#4b4845', ejecta: '#cfcac0', rock: '#827e78', rockDark: '#4b4845', rockLight: '#a8a39a',
        basalt: '#4b4845', sand: '#827e78', sandPale: '#a8a39a', sandRed: '#827e78', soil: '#827e78', soilDark: '#4b4845', gravel: '#827e78',
      },
      regions: [
        { lat: 4, lon: -96, radius: 22, color: '#8a6a50', strength: 0.7, soft: 0.4, ragged: 1.25, stretch: 1.5 },
        { lat: 28, lon: -128, radius: 40, color: '#e2e6ea', strength: 0.85, soft: 0.5, ragged: 1 },
        { lat: -20, lon: -66, radius: 30, color: '#33302f', strength: 0.9, soft: 0.35, ragged: 1.2 },
      ],
    },
  });

  look('barren', 'olive-metal', 'Olive Metal', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.06, milkyWay: 0.35 }, colorway: { variant: 'classic', strength: 0, provinces: 0.55, tones: ['#4e4424', '#7e7040', '#37321f'] },
    terrain: { craters: { density: 0.45, basins: 6, mare: 0.6, rays: 0.1, degradation: 0.85 }, relief: { highlands: 1.1 } },
    surface: {
      metalness: 0.2, craterContrast: 0.7,
      palette: {
        regolith: '#6c6038', highland: '#8c7d4c', mare: '#3d3720', ejecta: '#a8986a', rock: '#6c6038', rockDark: '#3d3720', rockLight: '#8c7d4c',
        basalt: '#3d3720', sand: '#6c6038', sandPale: '#8c7d4c', sandRed: '#6c6038', soil: '#6c6038', soilDark: '#3d3720', gravel: '#6c6038',
      },
    },
  });

  look('barren', 'rose-dust', 'Rose Dust', {
    sky: { nebula: 0.12, milkyWay: 0.4 }, moons: [], rings: { enabled: false },
    colorway: { variant: 'classic', strength: 0, provinces: 0.7, tones: ['#94503c', '#c0a088', '#583c32'] },
    terrain: { craters: { density: 0.5, basins: 4, mare: 0.4, rays: 0.15, degradation: 0.85 }, canyons: { strength: 0.4, rifts: 3 } },
    hydrology: { rivers: { liquid: false, density: 0.3 } },
    surface: {
      craterContrast: 0.6,
      palette: {
        regolith: '#977260', highland: '#bc9e88', mare: '#5c4038', ejecta: '#bc9e88', rock: '#977260', rockDark: '#5c4038', rockLight: '#bc9e88',
        basalt: '#5c4038', sand: '#977260', sandPale: '#bc9e88', sandRed: '#977260', soil: '#977260', soilDark: '#5c4038', gravel: '#977260',
      },
    },
    atmosphere: { preset: 'mars', density: 0.22, haziness: 0.6 }, clouds: { coverage: 0, opacity: 0 },
  });

  look('frozen', 'rose-cap', 'Rose Cap', {
    sky: { nebula: 0.03, milkyWay: 0.3 }, moons: [], rings: { enabled: false }, display: { axialTilt: 0.3, spin: 0 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.35, tones: ['#8f9a9c', '#b8a89c', '#757a7e'] },
    terrain: { convection: { enabled: true, coverage: 0.16, scale: 0.45 }, craters: { density: 0.12, basins: 0 }, canyons: { rifts: 3, strength: 0.25 } },
    surface: {
      palette: {
        iceShell: '#a9acab', lineae: '#8f8a86', chaos: '#8e8f8e', ice: '#a9acab', iceBlue: '#8f8a86', snow: '#d9d2ca', snowDirty: '#8e8f8e',
        n2Ice: '#c2bdb6', rock: '#8d8a86', rockDark: '#8e8f8e', rockLight: '#d9d2ca', tholin: '#a5826c', regolith: '#9d9c98', highland: '#bdb6ac',
        mare: '#7d7f80', basalt: '#6b6a6a',
      },
      regions: [
        { lat: -48, lon: -90, radius: 58, color: '#d8a58e', strength: 0.95, soft: 0.15, ragged: 0.6, solid: 0.75 },
        { lat: -38, lon: -106, radius: 9, color: '#5a4a44', strength: 0.75, soft: 0.5, ragged: 0.7, stretch: 3.5 },
        { lat: -52, lon: -68, radius: 7, color: '#54443e', strength: 0.75, soft: 0.5, ragged: 0.8, stretch: 3.5 },
        { lat: -27, lon: -76, radius: 5, color: '#5f504a', strength: 0.7, soft: 0.5, ragged: 0.8, stretch: 3.5 },
        { lat: 2, lon: -90, radius: 40, color: '#8aa0a2', strength: 0.5, soft: 0.5, ragged: 0.9, stretch: 3 },
      ],
    },
    atmosphere: { preset: 'frozen', density: 0.35, haziness: 0.5 }, clouds: { coverage: 0, opacity: 0 },
  });

  look('frozen', 'violet-frost', 'Violet Frost', {
    sky: { nebula: 0.24, milkyWay: 0.55, tint: '#6a4cc0' },
    colorway: { variant: 'classic', strength: 0, provinces: 0.5, tones: ['#4a3a78', '#9a8cc4', '#241c44'] },
    star: { temperature: 14000, intensity: 1.05 },
    rings: { enabled: true, style: 'icy', color: '#a8a0d8', color2: '#5a5088', inner: 1.42, outer: 2.1, opacity: 1 },
    camera: { distance: 4.6, pitch: 0.26 }, display: { axialTilt: -0.3 },
    surface: {
      palette: {
        regolith: '#7a6ca8', highland: '#b8aede', mare: '#3a2e66', ejecta: '#b8aede', rock: '#7a6ca8', rockDark: '#3a2e66', rockLight: '#b8aede',
        basalt: '#3a2e66', sand: '#7a6ca8', sandPale: '#b8aede', sandRed: '#7a6ca8', soil: '#7a6ca8', soilDark: '#3a2e66', gravel: '#7a6ca8',
        n2Ice: '#cfc8ee', tholin: '#4c2a6c', ice: '#d4cef0', snow: '#e0dcf6', iceBlue: '#8a80c0',
      },
    },
    atmosphere: { preset: 'frozen', density: 0.8, tint: [0.95, 0.85, 1.2] },
  });

  look('ice', 'ochre-ice', 'Ochre Ice', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.06, milkyWay: 0.35 }, colorway: { variant: 'classic', strength: 0, provinces: 0.35, tones: ['#a5702e', '#c8975a', '#74502e'] },
    terrain: { without: ['cold-sapphire-crevasses'], iceShell: { lineae: 110, chaos: 0.15, fractures: 0.8 }, craters: { density: 0.25, basins: 1 } },
    surface: {
      palette: {
        iceShell: '#bd8544', lineae: '#85542c', chaos: '#a06d38', ice: '#bd8544', iceBlue: '#85542c', snow: '#dcae6c', snowDirty: '#a06d38',
        n2Ice: '#dcae6c', tholin: '#a06d38', salt: '#85542c', saltDirty: '#a06d38', rock: '#a06d38', rockDark: '#a06d38', rockLight: '#dcae6c',
      },
    },
    shading: { iceStain: [0.78, 0.62, 0.48] },
  });

  look('metallic', 'burnished-iron', 'Burnished Iron', {
    atmosphere: { preset: 'none', density: 0 }, clouds: { coverage: 0, opacity: 0 }, rings: { enabled: false }, moons: [],
    sky: { nebula: 0.06, milkyWay: 0.35 }, colorway: { variant: 'classic', strength: 0, provinces: 0.6, tones: ['#8e3a14', '#d08a48', '#5a2410'] },
    terrain: { craters: { density: 0.3, basins: 4, degradation: 0.85, rays: 0.15 } }, star: { temperature: 5200 },
    surface: {
      metalness: 0.4,
      palette: {
        regolith: '#b0622e', highland: '#d89256', mare: '#6c3218', ejecta: '#ecc08c', rock: '#b0622e', rockDark: '#6c3218', rockLight: '#d89256',
        basalt: '#6c3218', sand: '#b0622e', sandPale: '#d89256', sandRed: '#b0622e', soil: '#b0622e', soilDark: '#6c3218', gravel: '#b0622e',
      },
    },
  });

  look('carbon', 'obsidian-mirror', 'Obsidian Mirror', {
    sky: { nebula: 0.18, milkyWay: 0.6 }, colorway: { variant: 'classic', strength: 0, provinces: 0.35, tones: ['#141416', '#2a2830', '#060608'] },
    moons: [], rings: { enabled: true, style: 'thin', color: '#5a5660', color2: '#26242c', inner: 1.42, outer: 2.25, opacity: 0.9 },
    camera: { distance: 4.6, pitch: 0.28 }, display: { axialTilt: -0.32, exposure: 1.15 },
    ocean: { coverage: 0.55, optics: { wind: 2, roughness: 0.35 } },
    surface: {
      palette: {
        regolith: '#2c2b30', highland: '#55525c', mare: '#101014', ejecta: '#55525c', rock: '#2c2b30', rockDark: '#101014', rockLight: '#55525c',
        basalt: '#101014', sand: '#2c2b30', sandPale: '#55525c', sandRed: '#2c2b30', soil: '#2c2b30', soilDark: '#101014', gravel: '#2c2b30',
      },
    },
    atmosphere: { preset: 'thin', density: 0.35 }, clouds: { coverage: 0.08 },
  });

  look('lava', 'magma-dayside', 'Magma Dayside', {
    sky: { nebula: 0.05, milkyWay: 0.35 }, star: { temperature: 5200, intensity: 1.15 }, colorway: { variant: 'classic', strength: 0, provinces: 0 },
    moons: [], rings: { enabled: false }, terrain: { lava: { seas: 0.55, fissures: 0.9, temperature: 1.12 }, volcanoes: { activity: 0.8 } },
    atmosphere: { preset: 'lava', density: 0.8 }, surface: { lavaGlow: 1.35 },
  });

  look('lava', 'cinder-crust', 'Cinder Crust', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, moons: [], rings: { enabled: false }, colorway: { variant: 'classic', strength: 0, provinces: 0 },
    terrain: {
      lava: { seas: 0.015, fissures: 0.16, temperature: 0.8, plates: 0.6 }, craters: { density: 0.35, basins: 2, rays: 0.1 },
      volcanoes: { activity: 0.3 },
    },
    surface: {
      lavaGlow: 0.75,
      palette: {
        regolith: '#2e2b2a', highland: '#55504c', mare: '#151313', ejecta: '#7a726a', rock: '#2e2b2a', rockDark: '#151313', rockLight: '#55504c',
        basalt: '#151313', sand: '#2e2b2a', sandPale: '#55504c', sandRed: '#2e2b2a', soil: '#2e2b2a', soilDark: '#151313', gravel: '#2e2b2a',
      },
    },
    atmosphere: { preset: 'thin', density: 0.3 }, clouds: { style: 'ash', coverage: 0.1 },
  });

  look('molten', 'slag-skin', 'Slag Skin', {
    rings: { enabled: false },
    sky: { nebula: 0.06, milkyWay: 0.35 }, moons: [], colorway: { variant: 'classic', strength: 0, provinces: 0 },
    terrain: { lava: { seas: 0.35, fissures: 1, plates: 0.75, temperature: 0.82 } },
    surface: {
      lavaGlow: 1.1,
      palette: {
        regolith: '#1c1512', highland: '#3c2c24', mare: '#0c0908', ejecta: '#3c2c24', rock: '#1c1512', rockDark: '#0c0908', rockLight: '#3c2c24',
        basalt: '#0c0908', sand: '#1c1512', sandPale: '#3c2c24', sandRed: '#1c1512', soil: '#1c1512', soilDark: '#0c0908', gravel: '#1c1512',
      },
    },
    atmosphere: { preset: 'molten', density: 0.5 }, clouds: { coverage: 0.06 },
  });

  look('sulfuric', 'orange-furnace', 'Orange Furnace', {
    sky: { nebula: 0.12, milkyWay: 0.4 }, moons: [], rings: { enabled: false },
    colorway: { variant: 'classic', strength: 0, provinces: 0.7, tones: ['#b45a0c', '#e8a020', '#5c2a08'] },
    terrain: { without: ['brimstoneRings'] }, ocean: { enabled: false },
    surface: {
      palette: {
        regolith: '#c87c14', highland: '#eab03a', mare: '#6c340a', ejecta: '#eab03a', rock: '#c87c14', rockDark: '#6c340a', rockLight: '#eab03a',
        basalt: '#6c340a', sand: '#c87c14', sandPale: '#eab03a', sandRed: '#c87c14', soil: '#c87c14', soilDark: '#6c340a', gravel: '#c87c14',
        sulfur: '#f0b828', volcanicRock: '#3a1c08',
      },
    },
    atmosphere: { preset: 'sulfur', density: 0.45 }, clouds: { coverage: 0.06 },
  });

  look('toxic', 'pale-venom', 'Pale Venom', {
    sky: { nebula: 0.12, milkyWay: 0.4 }, moons: [], rings: { enabled: false }, colorway: { variant: 'classic', strength: 0, provinces: 0 },
    ocean: { enabled: false }, surface: { vegetation: 0, palette: { sand: '#d4e078', rock: '#c8d46c', rockDark: '#b8c45c', soil: '#ccd870' } },
    atmosphere: { preset: 'toxic', density: 0.8, tint: [1, 1.15, 0.75] },
    clouds: {
      style: 'overcast', coverage: 1, density: 1.4, amount: 1.4, color: '#dce88a', highColor: '#e8f0b0', color2: '#a8c050', darkColor: '#8aa038',
      optical: 50, weather: 0.6, systems: { chevrons: { amount: 0.3, tint: 0.5 } },
    },
  });

  look('toxic', 'green-brine', 'Green Brine', {
    sky: { nebula: 0.1, milkyWay: 0.45 }, moons: [], rings: { enabled: false },
    colorway: { variant: 'classic', strength: 0, provinces: 0.4, tones: ['#8a7a42', '#a8925c', '#5c5230'] },
    ocean: { enabled: true, liquid: 'acid', coverage: 0.22, optics: { deep: '#2c5a1c', sediment: '#8aa83a' } },
    surface: {
      palette: {
        regolith: '#a08c58', highland: '#c4b07c', mare: '#6a5a36', ejecta: '#c4b07c', rock: '#a08c58', rockDark: '#6a5a36', rockLight: '#c4b07c',
        basalt: '#6a5a36', sand: '#a08c58', sandPale: '#c4b07c', sandRed: '#a08c58', soil: '#a08c58', soilDark: '#6a5a36', gravel: '#a08c58',
        beach: '#c8c070', seabedShallow: '#94b448', seabedDeep: '#243c12',
      },
    },
    atmosphere: { preset: 'desert', density: 0.7, tint: [0.95, 1.08, 0.85] },
    clouds: { style: 'water', coverage: 0.1, color: '#d8d4b0', systems: { chevrons: { amount: 0 }, polar: { amount: 0 } } },
    aurora: { intensity: 0 },
  });

  look('hydrocarbon', 'mustard-moon', 'Mustard Moon', {
    sky: { nebula: 0.12, milkyWay: 0.4 }, moons: [], rings: { enabled: false },
    colorway: { variant: 'classic', strength: 0, provinces: 0.5, tones: ['#a8862c', '#d4b450', '#6a541c'] }, ocean: { enabled: false },
    terrain: { craters: { density: 0.8, basins: 4, rays: 0.1, depth: 0.8 } },
    surface: {
      palette: {
        regolith: '#b89838', highland: '#dcc068', mare: '#7a621e', ejecta: '#dcc068', rock: '#b89838', rockDark: '#7a621e', rockLight: '#dcc068',
        basalt: '#7a621e', sand: '#b89838', sandPale: '#dcc068', sandRed: '#b89838', soil: '#b89838', soilDark: '#7a621e', gravel: '#b89838',
        hydrocarbon: '#8a6c20', tholin: '#a07a24',
      },
    },
    atmosphere: { preset: 'sulfur', density: 0.35, tint: [1.1, 1, 0.7] }, clouds: { coverage: 0.05 },
  });

  look('ammonia', 'olive-seas', 'Olive Seas', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, moons: [], rings: { enabled: false },
    colorway: { variant: 'classic', strength: 0, provinces: 0.4, tones: ['#4c4a2e', '#6a6648', '#8a8672'] },
    ocean: { coverage: 0.62, optics: { deep: '#18200f', sediment: '#4a4a2c' } },
    surface: {
      vegetation: 0,
      palette: {
        regolith: '#6f6a4a', highland: '#918c70', mare: '#423e2a', ejecta: '#918c70', rock: '#6f6a4a', rockDark: '#423e2a', rockLight: '#918c70',
        basalt: '#423e2a', sand: '#6f6a4a', sandPale: '#918c70', sandRed: '#6f6a4a', soil: '#6f6a4a', soilDark: '#423e2a', gravel: '#6f6a4a',
        ice: '#b9b8a4', snow: '#c8c6b4', tundra: '#6c6a46',
      },
    },
    atmosphere: { preset: 'smog', density: 1.1, tint: [0.95, 1.05, 0.8] },
    clouds: {
      coverage: 0.5, color: '#b4b092', highColor: '#bcb89c', color2: '#9c9870', darkColor: '#6e6a46', glow: 0,
      systems: { jets: { amount: 0.5, tint: 0.3 }, cells: { tint: 0 }, megastorm: { tint: 0.3 } },
    },
  });

  look('arid', 'ferrous-crust', 'Ferrous Crust', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, rings: { enabled: false },
    colorway: { variant: 'classic', strength: 0, provinces: 0.55, tones: ['#6e2f1e', '#a8623c', '#c9a584'] }, ocean: { enabled: false },
    terrain: { craters: { density: 0.4, basins: 3, rays: 0.15, depth: 0.6 }, saltFlats: { coverage: 0.35 }, canyons: { strength: 0.45, rifts: 1 } },
    hydrology: { rivers: { liquid: false } }, climate: { equatorTemp: 34, poleTemp: -40, humidity: 0.03 },
    surface: {
      vegetation: 0, snow: 0, darkTerrain: 0.35, metalness: 0.15,
      palette: {
        regolith: '#94553a', highland: '#bd8a68', mare: '#533026', ejecta: '#bd8a68', rock: '#94553a', rockDark: '#533026', rockLight: '#bd8a68',
        basalt: '#533026', sand: '#94553a', sandPale: '#bd8a68', sandRed: '#94553a', soil: '#94553a', soilDark: '#533026', gravel: '#94553a',
        salt: '#d9c6b4', saltDirty: '#b89a84', strata1: '#6a2c1e', strata2: '#a35a38', strata3: '#7c4430', strata4: '#c89a76',
      },
    },
    atmosphere: { preset: 'mars', density: 0.5 }, clouds: { style: 'dust', coverage: 0.06 },
  });

  look('dune', 'ringed-erg', 'Ringed Erg', {
    sky: { nebula: 0.1, milkyWay: 0.45 }, colorway: { variant: 'classic', strength: 0, provinces: 0.55, tones: ['#a87a38', '#d8b878', '#4a321c'] },
    rings: { enabled: true, style: 'dusty', color: '#b8aea0', color2: '#6e665e', inner: 1.42, outer: 2.25, opacity: 0.85 },
    camera: { distance: 4.6, pitch: 0.3 }, display: { axialTilt: -0.35 },
    terrain: { canyons: { strength: 1.1, rifts: 6, depth: 1.8 }, dunes: { coverage: 0.35 } },
    hydrology: { rivers: { liquid: false, density: 2.4, width: 1.7 } },
    surface: {
      palette: { sand: '#c29a58', sandRed: '#a8743c', sandPale: '#e0c48c', riverDry: '#2a1c12', rock: '#8c6a44', rockDark: '#4e3a26', rockLight: '#c8a874' },
    },
    clouds: { coverage: 0.08 },
  });

  look('salt-flat', 'cream-halo', 'Cream Halo', {
    sky: { nebula: 0.1, milkyWay: 0.45 }, moons: [{ radius: 0.07, distance: 4.8, type: 'regolith', azimuth: 70, elevation: 14 }],
    colorway: { variant: 'classic', strength: 0, provinces: 0.35, tones: ['#b8a478', '#d8ccaa', '#8a7a5a'] },
    rings: { enabled: true, style: 'pale', color: '#d8d0bc', color2: '#8e8676', inner: 1.35, outer: 2.4, opacity: 1 },
    camera: { distance: 5, pitch: 0.28 }, display: { axialTilt: -0.4 }, ocean: { coverage: 0.03 },
    surface: { palette: { salt: '#e2d8bc', saltDirty: '#c4b28c', sand: '#c8b488', sandPale: '#e0d2ac', rock: '#9a8662', rockDark: '#6e5c42' } },
    atmosphere: { preset: 'desert', density: 0.65, tint: [1, 0.98, 0.95] },
  });

  look('salt-flat', 'teal-brine', 'Teal Brine', {
    sky: { nebula: 0.12, milkyWay: 0.4 }, colorway: { variant: 'classic', strength: 0, provinces: 0.6, tones: ['#b0684c', '#3c9a96', '#d8a890'] },
    ocean: { coverage: 0.3, optics: { deep: '#0a4c52', sediment: '#3cb0a8' } },
    surface: {
      palette: {
        salt: '#b8ded4', saltDirty: '#7cbcb2', sand: '#c4846a', sandPale: '#e0b49a', sandRed: '#a85a40', rock: '#8a5c4c', beach: '#c8e0d4',
        seabedShallow: '#58c8bc',
      },
    },
    rings: { enabled: true, style: 'pale', color: '#b8ccc8', color2: '#788884', inner: 1.5, outer: 1.95, opacity: 0.7 },
    camera: { distance: 4.4, pitch: 0.24 }, clouds: { coverage: 0.2 },
  });

  // terran's geology bake stands in for soil provinces (terrain/geology.js), so its looks name none
  look('terran', 'inhabited-continents', 'Inhabited Continents', {
    sky: { nebula: 0.03, milkyWay: 0.3 }, display: { axialTilt: 0.41, spin: 0 },
    colorway: { variant: 'classic', strength: 0 }, rings: { enabled: false },
    moons: [{ radius: 0.12, distance: 7.5, type: 'regolith', azimuth: 62, elevation: 10 }], ocean: { coverage: 0.7, optics: { deep: '#06142e' } },
    terrain: { continents: { count: 6, fragmentation: 0.45 } }, surface: { civilization: 0.45 }, clouds: { coverage: 0.54 },
  });

  look('terran', 'storm-garden', 'Storm Garden', {
    rings: { enabled: false },
    sky: { nebula: 0.12, milkyWay: 0.4 }, colorway: { variant: 'classic', strength: 0 },
    ocean: { coverage: 0.6, optics: { deep: '#06284c' } }, climate: { humidity: 0.85 }, surface: { vegetation: 1.3 },
    clouds: { coverage: 0.66, cyclones: 1.8, hurricanes: 2, storminess: 1.8 },
  });

  look('super-earth', 'ochre-uplands', 'Ochre Uplands', {
    rings: { enabled: false },
    sky: { nebula: 0.05, milkyWay: 0.35 }, star: { temperature: 5750, intensity: 1 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.45, tones: ['#8f6a45', '#6a6248', '#b09a74'] },
    ocean: { coverage: 0.5, optics: { deep: '#0b2434' } }, climate: { equatorTemp: 28, humidity: 0.42 },
    surface: {
      vegetation: 0.35,
      palette: { sand: '#b08e64', soil: '#7a5c40', rock: '#7c6c5c', rockDark: '#4e443c', forest: '#454a30', grass: '#7a7248', savanna: '#97804e' },
    },
    clouds: { coverage: 0.5 },
  });

  look('ocean', 'dim-sun-isles', 'Dim-Sun Isles', {
    rings: { enabled: false },
    sky: { nebula: 0.05, milkyWay: 0.35 }, star: { temperature: 3480, intensity: 1.15 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.3, tones: ['#6a5a48', '#44513f', '#8a8478'] }, display: { tidallyLocked: true },
    ocean: { coverage: 0.82, optics: { deep: '#08243c' } }, climate: { equatorTemp: 17, poleTemp: -46 },
    terrain: { continents: { count: 9, size: 0.6, fragmentation: 0.8 } }, clouds: { coverage: 0.58 },
    surface: {
      vegetation: 0.35,
      palette: {
        rainforest: '#2c2a1e', forestTropical: '#34301f', forest: '#38321f', forestDry: '#4c3e2a', boreal: '#2a2a1e', grass: '#524a2c',
        grassDry: '#6a5838', savanna: '#625030', shrub: '#4a3c28', steppe: '#6c5a40', wetland: '#26241a', moss: '#34321f',
      },
    },
  });

  look('ocean', 'ember-sea', 'Ember Sea', {
    rings: { enabled: false },
    sky: { nebula: 0.06, milkyWay: 0.35 }, star: { temperature: 2750, intensity: 1.2 },
    colorway: { variant: 'classic', strength: 0, provinces: 0.3, tones: ['#5a2e22', '#3c2a24', '#7a5646'] },
    ocean: { coverage: 0.9, optics: { deep: '#1c0f14', sediment: '#6a3a2c' } }, atmosphere: { preset: 'humid', density: 1.4, haziness: 1.7 },
    clouds: { coverage: 0.5, color: '#d9c8be' },
    surface: {
      vegetation: 0,
      palette: { sand: '#8a5a44', rock: '#5e4038', soil: '#6a4636', beach: '#a8806a', seabedShallow: '#6a3a38', reef: '#7a4a40', carbonate: '#a07860' },
    },
  });

  look('pelagic', 'cyclone-chains', 'Cyclone Chains', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, rings: { enabled: false }, colorway: { variant: 'classic', strength: 0, provinces: 0 },
    ocean: { optics: { deep: '#0b2350', plankton: 0.1 } }, clouds: { coverage: 0.62, cyclones: 2, hurricanes: 3, scale: 1.4, cirrus: 1 },
  });

  look('pelagic', 'teal-storms', 'Teal Storms', {
    sky: { nebula: 0.05, milkyWay: 0.35 }, star: { temperature: 5520, intensity: 1 }, colorway: { variant: 'classic', strength: 0, provinces: 0 },
    rings: { enabled: false }, ocean: { optics: { deep: '#0a3a3e', plankton: 0.9, planktonColor: '#2f8a6c' } },
    atmosphere: { preset: 'ocean', density: 1.3, tint: [0.85, 1.05, 1] }, clouds: { coverage: 0.6, cyclones: 1.6, cirrus: 1.1 },
  });

  look('tidally-locked', 'rust-terminator', 'Rust Terminator', {
    rings: { enabled: false },
    sky: { nebula: 0.05, milkyWay: 0.35 }, star: { temperature: 3050, intensity: 1.15 }, moons: [],
    colorway: { variant: 'classic', strength: 0, provinces: 0.5, tones: ['#8a4a2c', '#6a5a4a', '#3c2a22'] }, ocean: { coverage: 0.08 },
    climate: { equatorTemp: 38, poleTemp: -95, humidity: 0.04 },
    terrain: { craters: { density: 0.25, basins: 2, depth: 0.5, rays: 0 }, canyons: { strength: 0.4, rifts: 2 } },
    surface: {
      vegetation: 0, snow: 0.55, snowTemperature: -32, seaIce: 0.7,
      palette: {
        regolith: '#8c5e44', highland: '#b08565', mare: '#4a332a', ejecta: '#b08565', rock: '#8c5e44', rockDark: '#4a332a', rockLight: '#b08565',
        basalt: '#4a332a', sand: '#8c5e44', sandPale: '#b08565', sandRed: '#8c5e44', soil: '#8c5e44', soilDark: '#4a332a', gravel: '#8c5e44',
        tundra: '#7a6252', snow: '#d9d2cc',
      },
    },
    atmosphere: { density: 0.45 }, clouds: { coverage: 0.14 }, aurora: { intensity: 1.4 },
  });

  look('arctic', 'aurora-harbours', 'Aurora Harbours', {
    rings: { enabled: false },
    sky: { nebula: 0.12, milkyWay: 0.55 }, colorway: { variant: 'classic', strength: 0, provinces: 0.3, tones: ['#5a5e48', '#8a8a78', '#3c4234'] },
    star: { azimuth: 112 }, ocean: { coverage: 0.6 }, climate: { equatorTemp: 10, poleTemp: -40 }, surface: { civilization: 0.75, vegetation: 0.55 },
    night: { lights: 1.7 }, aurora: { intensity: 2.2, latitude: 66, width: 1.5 }, display: { axialTilt: 0.42 }, camera: { pitch: 0.42 },
    clouds: { coverage: 0.46, cyclones: 1.4 },
  });

  look('glacial', 'whiteout', 'Whiteout', {
    rings: { enabled: false },
    sky: { nebula: 0.1, milkyWay: 0.45 }, colorway: { variant: 'classic', strength: 0, provinces: 0 },
    ocean: { coverage: 0.07, optics: { deep: '#0e5a74' } }, climate: { equatorTemp: -12, poleTemp: -55 },
    surface: { snow: 1, seaIce: 0.6, palette: { snow: '#f6f9fb', snowDirty: '#dfe8ee', ice: '#e4eef4', glacierIce: '#c8e0ea', rock: '#a8b4bc' } },
    terrain: { glaciers: { amount: 1.2, fjords: 0.6 } }, clouds: { coverage: 0.26 }, star: { temperature: 6800 },
  });

  look('snow', 'research-snowfields', 'Research Snowfields', {
    rings: { enabled: false },
    sky: { nebula: 0.12, milkyWay: 0.4 }, colorway: { variant: 'classic', strength: 0, provinces: 0.2 },
    ocean: { coverage: 0.4, optics: { deep: '#0a2c48' } }, climate: { equatorTemp: 3, poleTemp: -48 },
    surface: { civilization: 0.2, snow: 1, palette: { snow: '#eef3f7', boreal: '#22352e', forest: '#2a3c30', rock: '#68707a' } },
    night: { lights: 1 }, clouds: { coverage: 0.5 }, star: { temperature: 6600 },
  });

  look('tundra', 'sage-overcast', 'Sage Overcast', {
    rings: { enabled: false },
    sky: { nebula: 0.12, milkyWay: 0.4 }, colorway: { variant: 'classic', strength: 0, provinces: 0.4, tones: ['#6c7a60', '#8a8c80', '#454c40'] },
    ocean: { coverage: 0.3, optics: { deep: '#16302e' } },
    surface: { palette: { tundra: '#6e7c62', moss: '#586c4a', steppe: '#8a8e70', rock: '#80827a', rockDark: '#565852' } },
    atmosphere: { preset: 'cold', density: 1.15, haziness: 1.8, tint: [0.92, 1.03, 0.98] }, clouds: { coverage: 0.7, color: '#d0d6d0' },
  });

  look('greenhouse', 'white-overcast', 'White Overcast', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, moons: [], rings: { enabled: false }, colorway: { variant: 'classic', strength: 0, provinces: 0 },
    ocean: { enabled: false }, aurora: { intensity: 0 }, surface: { vegetation: 0 },
    atmosphere: { preset: 'thin', density: 1.1, haziness: 1.3, tint: [0.95, 1, 1.05] },
    clouds: {
      style: 'overcast', coverage: 1, density: 1.5, amount: 1.4, color: '#d6dadf', highColor: '#eef0f2', optical: 45, weather: 1, turbulence: 1.6,
      color2: '#9aa6b4', darkColor: '#7a8494',
      systems: {
        chevrons: { amount: 0.7, tint: 0.7, dark: 0.4 }, polar: { amount: 0.6 },
        jets: { amount: 0.5, bands: 4, contrast: 0.7, eddies: 1, tint: 0.5 },
      },
    },
    night: { lightning: 0.4 },
  });

  look('eyeball', 'warm-eye', 'Warm Eye', {
    rings: { enabled: false },
    sky: { nebula: 0.1, milkyWay: 0.45 }, colorway: { variant: 'classic', strength: 0, provinces: 0 }, star: { temperature: 5200, intensity: 1.05 },
    moons: [], ocean: { coverage: 0.94, optics: { deep: '#062a4a' } }, climate: { equatorTemp: 28, poleTemp: -95, noise: 2 },
    surface: { seaIce: 1.5, palette: { snow: '#e8edf0', ice: '#b8d0de', seaIce: '#d4e0e6' } }, clouds: { coverage: 0.42 },
  });
})();
