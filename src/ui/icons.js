// Interface line icons (24x24, 1.6 stroke) and procedurally painted miniature worlds, one per planet type.
// The miniatures are a tiny deterministic software renderer: no assets, cached as data URLs, painted lazily.
(function () {
  'use strict';
  const WS = window.WS;

  const path = (d) => `<path d="${d}"/>`;
  const ICONS = {
    logo: '<circle cx="12" cy="12" r="4.3" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="10.6" ry="3.9" transform="rotate(-24 12 12)" stroke-width="1.3"/>',
    chevronLeft: path('M14.5 5.5 8 12l6.5 6.5'),
    chevronRight: path('M9.5 5.5 16 12l-6.5 6.5'),
    chevronDown: path('M5.5 9 12 15.5 18.5 9'),
    minus: path('M6 12h12'),
    plus: path('M12 6v12M6 12h12'),
    close: path('M6.5 6.5l11 11M17.5 6.5l-11 11'),
    check: path('M5 12.5l4.4 4.4L19 7.3'),
    search: '<circle cx="10.5" cy="10.5" r="6.3"/><path d="M15.2 15.2 20 20"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3.6"/><g fill="currentColor" stroke="none"><circle cx="8.7" cy="8.7" r="1.4"/><circle cx="15.3" cy="8.7" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="8.7" cy="15.3" r="1.4"/><circle cx="15.3" cy="15.3" r="1.4"/></g>',
    grid: '<rect x="4" y="4" width="6.6" height="6.6" rx="1.2"/><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.2"/><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.2"/><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.2"/>',
    list: path('M4.5 6.5h1.5M9.5 6.5h10M4.5 12h1.5M9.5 12h10M4.5 17.5h1.5M9.5 17.5h10'),
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.5a2.4 2.4 0 1 1 3.4 2.6c-.7.4-1.1.9-1.1 1.8v.3"/><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"/>',
    expand: path('M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15'),
    shrink: path('M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5'),
    eye: '<path d="M2.8 12S6.1 5.8 12 5.8 21.2 12 21.2 12 17.9 18.2 12 18.2 2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.8"/>',
    eyeOff: path('M4 4l16 16M9.9 6.1c.7-.2 1.4-.3 2.1-.3 5.9 0 9.2 6.2 9.2 6.2a15 15 0 0 1-2.6 3.3M6.6 7.7A15 15 0 0 0 2.8 12S6.1 18.2 12 18.2c1.4 0 2.7-.3 3.8-.9M10.1 10.1a2.7 2.7 0 0 0 3.8 3.8'),
    camera: '<path d="M3.5 8.6c0-.9.7-1.6 1.6-1.6h2.5l1.5-2.2h5.8L16.4 7h2.5c.9 0 1.6.7 1.6 1.6v8.8c0 .9-.7 1.6-1.6 1.6H5.1c-.9 0-1.6-.7-1.6-1.6Z"/><circle cx="12" cy="12.8" r="3.4"/>',
    download: path('M12 4v10.5M7.6 10.4 12 14.8l4.4-4.4M4.5 19.5h15'),
    upload: path('M12 15V4.5M7.6 8.9 12 4.5l4.4 4.4M4.5 19.5h15'),
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="1.8"/><path d="M15.5 5.6V5.4c0-.7-.6-1.3-1.3-1.3H5.4c-.7 0-1.3.6-1.3 1.3v8.8c0 .7.6 1.3 1.3 1.3h.2"/>',
    link: path('M10.2 13.8a4 4 0 0 0 5.9.4l2.7-2.7a4 4 0 0 0-5.7-5.7l-1.4 1.4M13.8 10.2a4 4 0 0 0-5.9-.4l-2.7 2.7a4 4 0 0 0 5.7 5.7l1.4-1.4'),
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    data: path('M4.5 19.5V11M9.5 19.5V5M14.5 19.5v-6M19.5 19.5V8.5'),
    export: path('M12 14.5V4M8.2 7.6 12 3.8l3.8 3.8M7.5 10.5h-2v9h13v-9h-2'),
    sun: '<circle cx="12" cy="12" r="3.9"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>',
    reset: path('M5 12a7 7 0 1 0 2.2-5.1M6.9 3.5v3.6h3.6'),
    play: '<path d="M8 5.5 18 12 8 18.5Z" fill="currentColor"/>',
    record: '<circle cx="12" cy="12" r="5.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="8.5"/>',
    pause: path('M9 6v12M15 6v12'),
    stop: '<rect x="6.6" y="6.6" width="10.8" height="10.8" rx="1.6" fill="currentColor" stroke="none"/>',
    film: '<rect x="4.5" y="3.5" width="15" height="17" rx="1.8"/><path d="M8.7 3.5v17M15.3 3.5v17M4.5 8h4.2M4.5 12h4.2M4.5 16h4.2M15.3 8h4.2M15.3 12h4.2M15.3 16h4.2"/>',
    music: '<path d="M9.2 17.4V6.3l9-1.8v10.9"/><circle cx="6.9" cy="17.5" r="2.3"/><circle cx="15.9" cy="15.6" r="2.3"/>',
    alert: '<path d="M10.8 4.7a1.4 1.4 0 0 1 2.4 0l7.6 13.2a1.4 1.4 0 0 1-1.2 2.1H4.4a1.4 1.4 0 0 1-1.2-2.1Z"/><path d="M12 9.8v4.3"/><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none"/>',
    viewOrbit: '<circle cx="12" cy="12" r="4.4"/><ellipse cx="12" cy="12" rx="10" ry="3.6" transform="rotate(-20 12 12)" stroke-dasharray="3 2.6"/>',
    viewClose: '<path d="M3.5 19.5C6 12.5 12 9.5 20.5 9.5"/><path d="M7 20c1.8-4.6 6.2-7 13.5-7"/><circle cx="8" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="16" cy="4.5" r=".8" fill="currentColor" stroke="none"/>',
    viewPole: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="4.6" ry="4.2"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><path d="M12 3.5v4.3M12 16.2v4.3M3.5 12h3.9M16.6 12h3.9"/>',
    viewCrescent: '<circle cx="12" cy="12" r="8.5" opacity=".35"/><path d="M12 3.5a8.5 8.5 0 1 1 0 17 11.2 11.2 0 0 0 0-17Z" fill="currentColor"/>',
    file: path('M7 3.8h7l4 4v12.4H7a1 1 0 0 1-1-1V4.8a1 1 0 0 1 1-1ZM14 3.8v4h4'),
    cube: path('M12 3.5 20 8v8l-8 4.5L4 16V8ZM4.3 8.2 12 12.5l7.7-4.3M12 12.5v8'),
    globe: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.8" ry="8.5"/><path d="M3.7 9.4h16.6M3.7 14.6h16.6"/>',
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';
  /** an <svg> element for a named line icon */
  function icon(name, cls) {
    const el = document.createElementNS(SVG_NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: cls ? 'ws-ico ' + cls : 'ws-ico', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) el.setAttribute(k, v);
    el.innerHTML = ICONS[name] || ICONS.info;
    return el;
  }

  // ------------------------------------------------------------------ miniature worlds
  // [style, colour a, colour b, colour c, options]. Colours are sRGB hex (these are tiny paintings, not shading data).
  const WORLDS = {
    'ochre-fracture': ['rock', '#c4845c', '#e0ac84', '#45413f'],
    'tholin-mosaic': ['rock', '#a8745a', '#e6bc98', '#3a1c19'],
    'sage-ice': ['rock', '#b4c2bc', '#e4e8e4', '#496562'],
    'teal-ice': ['rock', '#74a6a2', '#d8e4ea', '#386864'],
    'ash-rust': ['rock', '#8e8a86', '#c2beba', '#302e34'],
    'rose-slate': ['rock', '#ab9db4', '#e2ced4', '#55658c'],
    'jasper-marble': ['land', '#8a5040', '#b0a094', '#5c2c26', { sea: '#3c4c62', cover: 0.55, clouds: 0.4, atm: '#a8b8e0' }],
    'crimson-ember': ['rock', '#3c2220', '#e0361c', '#140c0c', { atm: '#b05040' }],
    'storm-marble': ['land', '#6a5040', '#8a6c56', '#2b2120', { sea: '#4a3830', cover: 0.6, clouds: 0.6, atm: '#b8b0a8' }],
    'olive-marble': ['land', '#74724a', '#a29c76', '#363c26', { sea: '#565a38', cover: 0.55, clouds: 0.35, atm: '#c0c8a8' }],
    'rust-desert': ['rock', '#b8683c', '#dca274', '#684030', { atm: '#d9a47a', caps: 0.84 }],
    'two-tone-moon': ['rock', '#7a6a5c', '#d4ccc0', '#2e2620'],
    'dark-ice-moon': ['rock', '#665646', '#d8d2c6', '#3a3026'],
    'grooved-ice-moon': ['rock', '#928880', '#cac4ba', '#564c42'],
    greenhouse: ['gas', '#e4d4ac', '#f4ecd6', '#b49c70', { atm: '#f0e2c0', calm: 1 }],
    eyeball: ['ocean', '#0c3860', '#d8e6ec', '#2a6a9a', { atm: '#90c8e8', gloss: 1 }],
    'crimson-forest': ['land', '#6a2c20', '#9a5034', '#3a1814', { sea: '#1a3450', cover: 0.46, clouds: 0.34, atm: '#a8b8f0', gloss: 1 }],
    'emerald-world': ['land', '#1f8f56', '#6cb85e', '#0f5a38', { sea: '#0d8a72', cover: 0.5, clouds: 0.4, atm: '#8af0c8', gloss: 1 }],
    'haze-ocean': ['ocean', '#4a74a8', '#cfe0ee', '#8ab0d0', { clouds: 0.7, atm: '#c8e0f8' }],
    'ember-ice': ['rock', '#c8d0d8', '#eef2f4', '#e0702a', { atm: '#a8c8f0' }],
    'industrial-wasteland': ['land', '#7c6a58', '#a8947c', '#4c4034', { sea: '#2a3430', cover: 0.85, clouds: 0.3, atm: '#c0a890' }],
    'azure-giant': ['gas', '#4a7ce0', '#80a8f0', '#2a50b0', { atm: '#90b8ff', calm: 1 }],
    'alkali-giant': ['gas', '#5c3034', '#8a5448', '#221014', { atm: '#a06058' }],
    'rose-giant': ['gas', '#b44c84', '#e39cbc', '#5c1648', { atm: '#f0a0c8' }],
    'cobalt-giant': ['gas', '#2058a8', '#6898cc', '#0c2050', { atm: '#70a8f0', storm: '#a8c4e0' }],
    'furnace-giant': ['hotgas', '#d0621a', '#ffd890', '#5a1c08', { atm: '#ffa040' }],
    'verdant-giant': ['gas', '#2c9040', '#8cd878', '#0c3c1c', { atm: '#70f098' }],
    'haze-dwarf': ['gas', '#9aaeba', '#ccd6d8', '#6f8494', { atm: '#d0e0e8', calm: 1 }],
    'biosphere-giant': ['gas', '#8a9a76', '#c8ccb4', '#3c4c30', { atm: '#c0d8c0', storm: '#2a3a22' }],
    desert: ['dunes', '#c98b46', '#ebc07e', '#8a5530', { atm: '#f0b878' }],
    arid: ['rock', '#a97852', '#d0a276', '#684430', { atm: '#d9a47a' }],
    savannah: ['land', '#a98f44', '#cdb266', '#5f6a2c', { sea: '#27536f', cover: 0.74, atm: '#a8c8e8' }],
    dune: ['dunes', '#d59440', '#f6c874', '#9c5c24', { atm: '#ffc070', stretch: 1.7 }],
    badlands: ['strata', '#a4492f', '#da8c58', '#5e2c20', { atm: '#e09070' }],
    'salt-flat': ['salt', '#c9bba4', '#f7f3ea', '#a07c5c', { atm: '#e8e0d0' }],
    ocean: ['land', '#47774a', '#a9a06c', '#123f7c', { sea: '#164c8c', cover: 0.09, clouds: 0.42, atm: '#6ab4ff', gloss: 1 }],
    continental: ['land', '#4c7e4c', '#a58d62', '#33603a', { sea: '#1c5088', cover: 0.47, clouds: 0.34, caps: 0.86, atm: '#7ab8ff', gloss: 1 }],
    terran: ['land', '#3d7742', '#b09765', '#2b5a32', { sea: '#17518f', cover: 0.43, clouds: 0.5, caps: 0.83, atm: '#72baff', gloss: 1 }],
    tropical: ['land', '#1e8650', '#3aa766', '#0f5f38', { sea: '#13807f', cover: 0.34, clouds: 0.56, atm: '#7ee0e0', gloss: 1 }],
    jungle: ['land', '#25682a', '#44903a', '#12441c', { sea: '#17484f', cover: 0.78, clouds: 0.34, atm: '#9ad8a0' }],
    swamp: ['land', '#526139', '#7b8250', '#35432a', { sea: '#2e4238', cover: 0.62, clouds: 0.5, atm: '#b0c090' }],
    archipelago: ['islands', '#4c9a56', '#e0d094', '#1b6f8f', { sea: '#1c829c', clouds: 0.34, atm: '#80d8f0', gloss: 1 }],
    pelagic: ['ocean', '#0d325f', '#1d5b94', '#2f7a72', { clouds: 0.6, atm: '#5a9ce8', gloss: 1 }],
    arctic: ['ice', '#d4e6f1', '#fbfdff', '#82aecb', { sea: '#2d5678', cover: 0.7, atm: '#c0e0ff' }],
    tundra: ['land', '#7f866a', '#b9bba8', '#58624a', { sea: '#33586a', cover: 0.66, caps: 0.62, clouds: 0.3, atm: '#b8ccd8' }],
    alpine: ['mountains', '#6f8290', '#f4f8fb', '#3f5148', { atm: '#b0d0f0' }],
    glacial: ['crackice', '#b5dcea', '#eef8fc', '#4f8cb4', { atm: '#c0e8ff' }],
    forest: ['land', '#33652d', '#528242', '#1f4a24', { sea: '#1e4c6c', cover: 0.66, clouds: 0.3, atm: '#8ec0ff', gloss: 1 }],
    atoll: ['atoll', '#e8d9a0', '#62dccb', '#16849a', { atm: '#8ae8f0', clouds: 0.26, gloss: 1 }],
    mediterranean: ['land', '#7d9250', '#caaa70', '#4f6e38', { sea: '#1f5e90', cover: 0.46, clouds: 0.22, atm: '#8cc4ff', gloss: 1 }],
    boreal: ['land', '#2d5142', '#8fa098', '#1d3a30', { sea: '#254860', cover: 0.68, caps: 0.6, clouds: 0.34, atm: '#a8c8e0' }],
    monsoon: ['land', '#35885a', '#a99c5e', '#215c3c', { sea: '#175e72', cover: 0.46, clouds: 0.72, swirl: 1, atm: '#7ad0d8' }],
    steppes: ['land', '#a49462', '#c8b886', '#77703e', { sea: '#35586c', cover: 0.78, clouds: 0.24, atm: '#c0d0e8' }],
    snow: ['ice', '#dfe9f1', '#ffffff', '#98aec2', { sea: '#4b6c88', cover: 0.84, clouds: 0.45, atm: '#e0f0ff' }],
    prairie: ['land', '#9ea64a', '#cdbd68', '#6a7e34', { sea: '#2b5c7e', cover: 0.7, clouds: 0.3, atm: '#9cc8ff' }],
    highland: ['mountains', '#728a60', '#c6cbae', '#43543a', { atm: '#a8c8d8' }],
    ash: ['ash', '#625d5a', '#938d89', '#2b2928', { atm: '#a8a09a' }],
    ice: ['crackice', '#bfdeec', '#ffffff', '#6a92ae', { atm: '#d0ecff' }],
    lava: ['lava', '#2c1a13', '#ff5e14', '#ffbd55', { atm: '#ff6a20', heat: 0.42 }],
    molten: ['lava', '#43180a', '#ff7a14', '#ffdc7a', { atm: '#ff8a20', heat: 0.8 }],
    barren: ['craters', '#8c8782', '#bab4ac', '#4d4a47'],
    frozen: ['craters', '#bdafa7', '#eee6e0', '#75665f', { atm: '#d8d0cc' }],
    toxic: ['thick', '#a49e36', '#ddd670', '#605f22', { atm: '#e0e060' }],
    sulfuric: ['spots', '#d6b236', '#f6e074', '#9a4c16', { atm: '#ffe060' }],
    hydrocarbon: ['haze', '#c57f2e', '#eaa956', '#62390f', { atm: '#ffa030' }],
    ammonia: ['land', '#9fb8ac', '#d5e4da', '#6f9288', { sea: '#4c969c', cover: 0.5, clouds: 0.46, atm: '#b0f0ea' }],
    carbon: ['carbon', '#2e2a28', '#7d736a', '#0f0e0e', { atm: '#6a5a50', gloss: 1 }],
    crystalline: ['crystal', '#5aa8e8', '#e4f6ff', '#37569c', { atm: '#a0dcff', gloss: 1 }],
    metallic: ['metal', '#a09a90', '#e6dece', '#58524a', { gloss: 1 }],
    'tidally-locked': ['tidal', '#bd7449', '#e9f1f6', '#372620', { atm: '#e0a888' }],
    'subsurface-ocean': ['lineae', '#d2d8d8', '#965436', '#f7f9f9', { atm: '#d8e8f0' }],
    geothermal: ['geothermal', '#78858e', '#4fb078', '#ff9a4c', { atm: '#a0e0c8' }],
    bioluminescent: ['glow', '#0c1a2a', '#2fe8d6', '#a366ff', { atm: '#30d0e0' }],
    fungal: ['glow', '#3a2340', '#c07ad0', '#f2b0ff', { atm: '#c080e0', veins: 1 }],
    'gaia-world': ['land', '#35a452', '#a8d474', '#1f7a3c', { sea: '#14689e', cover: 0.5, clouds: 0.44, atm: '#80ffd0', gloss: 1 }],
    'tomb-world': ['ruins', '#6e6448', '#a4935c', '#27231a', { atm: '#a89860' }],
    'relic-world': ['grid', '#6f7448', '#d4bc74', '#3a4028', { atm: '#d0c088', lights: 0.35 }],
    irradiated: ['craters', '#505c34', '#8aa050', '#26301a', { atm: '#a8ff40', glow: '#b4ff50' }],
    'super-earth': ['land', '#6c8a60', '#bba878', '#3f6a48', { sea: '#2d6a8c', cover: 0.3, clouds: 0.64, atm: '#8ad0ff', gloss: 1, big: 1 }],
    ecumenopolis: ['city', '#32303a', '#ffc46a', '#6c6470', { atm: '#ffb060' }],
    'hive-world': ['hive', '#481a33', '#c44a7c', '#ff9cc0', { atm: '#e05090' }],
    'machine-world': ['grid', '#3d4752', '#98c4e8', '#1a2026', { atm: '#8ac0e8', lights: 0.55 }],
    'nanite-world': ['swirl', '#a4b0b8', '#eef6fa', '#515c64', { atm: '#d0e8f0', gloss: 1 }],
    cybernetic: ['circuit', '#22443a', '#4ff0b8', '#6c7c7a', { atm: '#50e0b8' }],
    'ring-world': ['ringworld', '#79b8ff', '#4f9160', '#fff0c8'],
    'orbital-habitat': ['station', '#c4d4ea', '#5a6a84', '#ffd48a'],
    'noetic-loom': ['loom', '#c58bff', '#5a3490', '#f4e4ff'],
    'dyson-swarm': ['dyson', '#ffb04a', '#fff4cc', '#8c561a'],
    'gas-giant': ['gas', '#d6b288', '#f4e2c6', '#97623f', { atm: '#f0d0a8', storm: '#b4543a' }],
    'hot-gas-giant': ['gas', '#db7044', '#f8b482', '#742614', { atm: '#ff9060' }],
    'temperate-gas-giant': ['gas', '#d6cab0', '#f8f2e4', '#92816a', { atm: '#f0e8d8', storm: '#c8946c' }],
    'cold-gas-giant': ['gas', '#c4b48a', '#ebe3c6', '#7f6e48', { atm: '#e0d4a8', ring: '#d8c8a0' }],
    'ice-giant': ['gas', '#4a8cd0', '#7ab4ea', '#2a5e9c', { atm: '#80c8ff', ring: '#a8c8e8', calm: 1 }],
    'hot-jupiter': ['hotgas', '#6c1c17', '#d0492c', '#1f0707', { atm: '#ff4a30' }],
    'gas-methane': ['gas', '#58b2c6', '#a6e2ea', '#2a6c84', { atm: '#90f0ff', calm: 1 }],
    'gas-hydrogen': ['gas', '#c59c72', '#ead0ac', '#7c5236', { atm: '#f0c898', ring: '#c8a886' }],
    'gas-helium': ['gas', '#e2d4be', '#fcf6ea', '#ab9676', { atm: '#fff4e0', calm: 1 }],
    asteroids: ['asteroids', '#9c8b7a', '#d4c2ac', '#3e342c'],
    crescent: ['crescent', '#7ff0e0', '#e0fffa', '#12383a'],
    broken: ['broken', '#8b6957', '#ff8636', '#37231a', { atm: '#ff8040' }],
    shattered: ['shattered', '#ff8a46', '#ffd6a0', '#4e2a1c'],
    shrouded: ['shroud', '#2e1150', '#9d4cff', '#ecd0ff', { atm: '#a050ff' }],
  };

  const rgb = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smooth = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  function lattice(x, y, z, s) {
    let h = (Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593) ^ s) | 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  }
  function noise(x, y, z, s) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    const a = lattice(xi, yi, zi, s), b = lattice(xi + 1, yi, zi, s), c = lattice(xi, yi + 1, zi, s), d = lattice(xi + 1, yi + 1, zi, s);
    const e = lattice(xi, yi, zi + 1, s), f = lattice(xi + 1, yi, zi + 1, s), g = lattice(xi, yi + 1, zi + 1, s), k = lattice(xi + 1, yi + 1, zi + 1, s);
    const x0 = a + (b - a) * u, x1 = c + (d - c) * u, x2 = e + (f - e) * u, x3 = g + (k - g) * u;
    const y0 = x0 + (x1 - x0) * v, y1 = x2 + (x3 - x2) * v;
    return y0 + (y1 - y0) * w;
  }
  function fbm(x, y, z, s, oct = 4) {
    let sum = 0, amp = 0.5, total = 0;
    for (let i = 0; i < oct; i++) {
      sum += amp * noise(x, y, z, s + i * 1013);
      total += amp; amp *= 0.55;
      const nx = 1.6 * y + 1.2 * z, ny = -1.6 * x + 0.72 * y - 0.96 * z, nz = -1.2 * x - 0.96 * y + 1.28 * z;
      x = nx + 1.7; y = ny + 9.2; z = nz + 3.4;
    }
    return sum / total;
  }
  const ridge = (x, y, z, s) => 1 - Math.abs(2 * fbm(x, y, z, s, 4) - 1);

  function scatter(rng, n, rMin, rMax) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const u = rng.range(-1, 1), a = rng.range(0, Math.PI * 2), r = Math.sqrt(1 - u * u);
      out.push([r * Math.cos(a), u, r * Math.sin(a), rMin + (rMax - rMin) * Math.pow(rng.next(), 2.2)]);
    }
    return out;
  }

  /** surface styles: fill s.c (albedo) and s.e (emissive) for object-space point p */
  const SURFACE = {
    land(s, x, y, z, k, o, seed) {
      const w = fbm(x * 2.2, y * 2.2, z * 2.2, seed + 5, 3) - 0.5;
      const h = fbm(x * 1.65 + w, y * 1.65 + w, z * 1.65 - w, seed, 5);
      const sea = rgb(o.sea || '#1b4f86');
      const level = 0.5 + (0.5 - (o.cover ?? 0.45)) * 0.36;
      if (h < level) s.c = mix(mix(sea, [1, 1, 1], 0.16), mix(sea, [0, 0, 0], 0.28), smooth(0, 0.1, level - h));
      else {
        const t = fbm(x * 4.1, y * 4.1, z * 4.1, seed + 9, 3);
        s.c = mix(mix(k[2], k[0], smooth(0.34, 0.55, t)), k[1], smooth(0.52, 0.72, t + (h - level) * 0.5));
        s.gloss = 0;
      }
    },
    islands(s, x, y, z, k, o, seed) {
      const h = fbm(x * 3.6, y * 3.6, z * 3.6, seed, 5);
      const sea = rgb(o.sea);
      s.c = mix(k[2], sea, smooth(0.4, 0.58, h));
      if (h > 0.6) { s.c = mix(k[1], k[0], smooth(0.62, 0.67, h)); s.gloss = 0; } else if (h > 0.57) s.c = mix(s.c, [0.35, 0.85, 0.8], 0.6);
    },
    ocean(s, x, y, z, k, o, seed) {
      const w = fbm(x * 2, y * 5, z * 2, seed + 2, 3);
      const t = fbm(x * 1.4 + w * 1.6, y * 4.2 + w, z * 1.4, seed, 4);
      s.c = mix(mix(k[0], k[1], smooth(0.35, 0.65, t)), k[2], smooth(0.62, 0.78, t) * 0.7);
    },
    atoll(s, x, y, z, k, o, seed, ctx) {
      s.c = mix(k[2], mix(k[2], k[1], 0.45), smooth(0.4, 0.7, fbm(x * 3, y * 3, z * 3, seed, 4)));
      for (const r of ctx.rings) {
        const d = Math.hypot(x - r[0], y - r[1], z - r[2]) + (noise(x * 7, y * 7, z * 7, seed + 4) - 0.5) * r[3] * 0.55;
        if (d < r[3] * 1.3) {
          if (d < r[3] * 0.66) s.c = mix(k[1], [1, 1, 1], 0.08);
          else if (d < r[3]) { s.c = mix(k[0], [0.35, 0.55, 0.3], noise(x * 13, y * 13, z * 13, seed + 6) > 0.55 ? 0.7 : 0); s.gloss = 0; } else s.c = mix(k[1], s.c, 0.55);
        }
      }
    },
    dunes(s, x, y, z, k, o, seed) {
      const w = fbm(x * 2.4, y * 2.4, z * 2.4, seed, 4);
      const st = o.stretch || 1;
      const band = Math.sin((y * 11 * st + x * 3 + (w - 0.5) * 13));
      const big = fbm(x * 1.5, y * 1.5, z * 1.5, seed + 7, 3);
      s.c = mix(k[0], k[1], smooth(-0.5, 0.9, band) * smooth(0.3, 0.6, w));
      s.c = mix(s.c, k[2], smooth(0.52, 0.72, big) * 0.85);
    },
    rock(s, x, y, z, k, o, seed) {
      const a = fbm(x * 2.1, y * 2.1, z * 2.1, seed, 5), b = fbm(x * 5, y * 5, z * 5, seed + 1, 3);
      s.c = mix(mix(k[2], k[0], smooth(0.34, 0.52, a)), k[1], smooth(0.5, 0.7, a + (b - 0.5) * 0.6));
    },
    strata(s, x, y, z, k, o, seed) {
      const w = fbm(x * 1.8, y * 1.8, z * 1.8, seed, 4);
      const t = noise(0.5, (y + (w - 0.5) * 0.9) * 12, 0.5, seed + 3);
      s.c = mix(mix(k[2], k[0], smooth(0.2, 0.45, t)), k[1], smooth(0.55, 0.8, t));
      const canyon = ridge(x * 2.6, y * 2.6, z * 2.6, seed + 8);
      if (canyon > 0.92) s.c = mix(s.c, k[2], smooth(0.92, 0.99, canyon));
    },
    salt(s, x, y, z, k, o, seed) {
      const a = fbm(x * 2.3, y * 2.3, z * 2.3, seed, 5);
      s.c = mix(k[2], k[0], smooth(0.34, 0.47, a));
      s.c = mix(s.c, k[1], smooth(0.47, 0.55, a));
      const crack = ridge(x * 5.5, y * 5.5, z * 5.5, seed + 5);
      if (crack > 0.93 && a > 0.5) s.c = mix(s.c, k[0], 0.5);
    },
    mountains(s, x, y, z, k, o, seed) {
      const r = ridge(x * 2.7, y * 2.7, z * 2.7, seed), b = fbm(x * 1.7, y * 1.7, z * 1.7, seed + 4, 4);
      s.c = mix(k[2], k[0], smooth(0.35, 0.6, b));
      s.c = mix(s.c, k[1], smooth(0.8, 0.94, r + (b - 0.5) * 0.35 + Math.abs(y) * 0.12));
    },
    ice(s, x, y, z, k, o, seed) {
      const a = fbm(x * 2, y * 2, z * 2, seed, 5);
      const sea = o.sea ? rgb(o.sea) : k[2];
      if (a < 0.5 - ((o.cover ?? 0.7) - 0.5) * 0.4) s.c = mix(sea, k[2], smooth(0.32, 0.4, a));
      else { s.c = mix(mix(k[2], k[0], smooth(0.36, 0.5, a)), k[1], smooth(0.5, 0.68, fbm(x * 4.5, y * 4.5, z * 4.5, seed + 6, 3))); s.gloss = 0; }
    },
    crackice(s, x, y, z, k, o, seed) {
      const a = fbm(x * 1.7, y * 1.7, z * 1.7, seed, 4);
      s.c = mix(k[0], k[1], smooth(0.4, 0.66, a));
      const c = Math.max(ridge(x * 2.4, y * 2.4, z * 2.4, seed + 3), ridge(x * 4.2, y * 4.2, z * 4.2, seed + 11) - 0.025);
      s.c = mix(s.c, k[2], smooth(0.9, 0.985, c) * 0.9);
    },
    ash(s, x, y, z, k, o, seed) {
      const w = fbm(x * 2, y * 4, z * 2, seed + 2, 3);
      const a = fbm(x * 2.4 + w, y * 3 + w, z * 2.4, seed, 5);
      s.c = mix(mix(k[2], k[0], smooth(0.34, 0.54, a)), k[1], smooth(0.55, 0.74, a));
      const ember = ridge(x * 3.2, y * 3.2, z * 3.2, seed + 9);
      if (ember > 0.955 && a < 0.5) s.e = [0.75 * (ember - 0.955) * 22, 0.22 * (ember - 0.955) * 22, 0.02];
    },
    lava(s, x, y, z, k, o, seed) {
      const heat = o.heat ?? 0.4;
      const crust = fbm(x * 2.2, y * 2.2, z * 2.2, seed, 5);
      s.c = mix([0.07, 0.045, 0.035], k[0], smooth(0.35, 0.7, crust));
      const crack = Math.max(ridge(x * 2.1, y * 2.1, z * 2.1, seed + 4), ridge(x * 4.4, y * 4.4, z * 4.4, seed + 8) - 0.03);
      const sea = smooth(0.5 - heat * 0.12, 0.36 - heat * 0.12, crust) * (heat > 0.6 ? 1 : 0.85);
      const hot = Math.max(smooth(0.93 - heat * 0.1, 0.995, crack), heat > 0.6 ? smooth(0.62, 0.34, crust) : sea * 0.8);
      if (hot > 0) {
        const glow = mix(k[1], k[2], smooth(0.5, 1, hot));
        s.e = [glow[0] * hot, glow[1] * hot, glow[2] * hot];
        s.c = mix(s.c, [0.12, 0.03, 0.01], hot);
      }
    },
    craters(s, x, y, z, k, o, seed, ctx) {
      const a = fbm(x * 2.3, y * 2.3, z * 2.3, seed, 5);
      let c = mix(mix(k[2], k[0], smooth(0.3, 0.52, a)), k[1], smooth(0.56, 0.76, a));
      for (const r of ctx.craters) {
        const d = Math.hypot(x - r[0], y - r[1], z - r[2]) / r[3];
        if (d >= 1.45) continue;
        if (d < 0.82) c = mix(c, k[2], 0.5 * smooth(0.1, 0.82, d) + 0.12);
        else if (d < 1.06) {
          c = mix(c, k[1], 0.78 * smooth(1.06, 0.9, d));
          if (o.glow && r[3] > 0.16) { const g = rgb(o.glow); const q = smooth(1.06, 0.9, d) * 0.25; s.e = [g[0] * q, g[1] * q, g[2] * q]; }
        } else c = mix(c, k[1], 0.2 * smooth(1.45, 1.06, d));
        if (o.glow && r[3] > 0.2 && d < 0.5) { const g = rgb(o.glow); const q = smooth(0.5, 0, d) * 0.7; s.e = [g[0] * q, g[1] * q, g[2] * q]; }
      }
      s.c = c;
    },
    thick(s, x, y, z, k, o, seed) {
      const w = fbm(x * 1.5, y * 3.4, z * 1.5, seed + 2, 4);
      const t = fbm(x * 1.2 + w * 2.2, y * 3.6 + w * 1.4, z * 1.2, seed, 4);
      s.c = mix(mix(k[2], k[0], smooth(0.3, 0.52, t)), k[1], smooth(0.52, 0.74, t));
    },
    haze(s, x, y, z, k, o, seed) {
      const w = fbm(x * 2.6, y * 2.6, z * 2.6, seed + 2, 4);
      s.c = mix(k[0], k[1], smooth(0.3, 0.75, fbm(x * 0.8, y * 3.2, z * 0.8, seed, 3)));
      s.c = mix(s.c, k[2], smooth(0.56, 0.72, w) * 0.55);
    },
    spots(s, x, y, z, k, o, seed, ctx) {
      const a = fbm(x * 2.5, y * 2.5, z * 2.5, seed, 5);
      s.c = mix(k[0], k[1], smooth(0.42, 0.66, a));
      s.c = mix(s.c, mix(k[2], [0.95, 0.5, 0.1], 0.35), smooth(0.45, 0.3, a));
      for (const r of ctx.craters.slice(0, 9)) {
        const d = Math.hypot(x - r[0], y - r[1], z - r[2]) / (r[3] * 0.9);
        if (d < 1.2) { s.c = mix(s.c, d < 0.45 ? [0.18, 0.08, 0.03] : k[2], smooth(1.2, 0.3, d)); if (d < 0.28) s.e = [0.9, 0.35, 0.05]; }
      }
    },
    carbon(s, x, y, z, k, o, seed) {
      const a = fbm(x * 2.8, y * 2.8, z * 2.8, seed, 5);
      s.c = mix(k[2], k[0], smooth(0.3, 0.6, a));
      s.c = mix(s.c, k[1], smooth(0.64, 0.8, a) * 0.8);
      if (noise(x * 22, y * 22, z * 22, seed + 5) > 0.86) s.e = [0.35, 0.38, 0.42];
    },
    crystal(s, x, y, z, k, o, seed, ctx) {
      let best = 9, second = 9, id = 0;
      for (let i = 0; i < ctx.cells.length; i++) {
        const r = ctx.cells[i], d = (x - r[0]) ** 2 + (y - r[1]) ** 2 + (z - r[2]) ** 2;
        if (d < best) { second = best; best = d; id = i; } else if (d < second) second = d;
      }
      const t = lattice(id, 7, 3, seed);
      s.c = t < 0.5 ? mix(k[2], k[0], t * 2) : mix(k[0], k[1], t * 2 - 1);
      if (Math.sqrt(second) - Math.sqrt(best) < 0.028) { s.c = mix(s.c, k[1], 0.8); s.e = [0.1, 0.2, 0.26]; }
    },
    metal(s, x, y, z, k, o, seed, ctx) {
      SURFACE.craters(s, x, y, z, k, {}, seed, ctx);
      const sheen = fbm(x * 1.4, y * 4, z * 1.4, seed + 3, 3);
      s.c = mix(s.c, [0.78, 0.62, 0.45], smooth(0.56, 0.74, sheen) * 0.5);
    },
    swirl(s, x, y, z, k, o, seed) {
      const w = fbm(x * 2, y * 2, z * 2, seed + 2, 4), w2 = fbm(x * 2 + 5, y * 2, z * 2, seed + 4, 4);
      const t = fbm(x + w * 3.2, y + w2 * 3.2, z + w * 1.6, seed, 4);
      s.c = mix(mix(k[2], k[0], smooth(0.32, 0.5, t)), k[1], smooth(0.52, 0.68, t));
    },
    tidal(s, x, y, z, k, o, seed, ctx) {
      const d = x * ctx.sub[0] + y * ctx.sub[1] + z * ctx.sub[2] + (fbm(x * 3.5, y * 3.5, z * 3.5, seed, 4) - 0.5) * 0.5;
      const desert = mix(k[0], k[2], smooth(0.5, 0.95, d) * 0.6);
      const green = [0.27, 0.46, 0.27], ice = mix(k[1], [0.45, 0.6, 0.75], smooth(-0.2, -0.8, d));
      s.c = d > 0.12 ? mix(green, desert, smooth(0.12, 0.34, d)) : mix(ice, green, smooth(-0.16, 0.04, d));
    },
    lineae(s, x, y, z, k, o, seed, ctx) {
      s.c = mix(k[0], k[2], smooth(0.4, 0.68, fbm(x * 2.4, y * 2.4, z * 2.4, seed, 5)));
      const m = fbm(x * 3, y * 3, z * 3, seed + 7, 3);
      s.c = mix(s.c, mix(k[1], k[0], 0.4), smooth(0.58, 0.74, m) * 0.7);
      const w = (fbm(x * 3.5, y * 3.5, z * 3.5, seed + 2, 3) - 0.5) * 0.24;
      for (let i = 0; i < ctx.cells.length && i < 11; i++) {
        const n = ctx.cells[i], d = Math.abs(x * n[0] + y * n[1] + z * n[2] + w * (i % 3 === 0 ? 1.4 : 0.8));
        const width = i % 4 === 0 ? 0.036 : 0.018;
        if (d < width) s.c = mix(s.c, k[1], 0.85 * smooth(width, width * 0.3, d));
      }
    },
    geothermal(s, x, y, z, k, o, seed, ctx) {
      const a = fbm(x * 2.5, y * 2.5, z * 2.5, seed, 5);
      s.c = mix(mix(k[0], [0.15, 0.18, 0.22], 0.35), mix(k[0], [1, 1, 1], 0.45), smooth(0.4, 0.66, a));
      for (const r of ctx.craters.slice(0, 12)) {
        const d = Math.hypot(x - r[0], y - r[1], z - r[2]) + (a - 0.5) * 0.35;
        const R = 0.14 + r[3] * 0.8;
        if (d < R) { s.c = mix(s.c, k[1], smooth(R, R * 0.55, d)); if (d < R * 0.22) s.e = [k[2][0] * 0.8, k[2][1] * 0.8, k[2][2] * 0.8]; }
      }
    },
    glow(s, x, y, z, k, o, seed) {
      const a = fbm(x * 2.2, y * 2.2, z * 2.2, seed, 5);
      s.c = mix(mix(k[0], [0, 0, 0], 0.25), mix(k[0], k[1], 0.3), smooth(0.4, 0.7, a));
      const v = ridge(x * 2.8, y * 2.8, z * 2.8, seed + 5), patch = smooth(0.46, 0.7, fbm(x * 2.4, y * 2.4, z * 2.4, seed + 8, 3));
      const lines = smooth(o.veins ? 0.86 : 0.9, 0.99, v) * (0.35 + patch);
      const spots = smooth(0.7, 0.84, noise(x * 9, y * 9, z * 9, seed + 3)) * patch;
      const c = mix(k[1], k[2], smooth(0.4, 0.62, fbm(x * 1.6, y * 1.6, z * 1.6, seed + 12, 3)));
      const q = Math.min(1, lines * 0.85 + spots);
      s.e = [c[0] * q, c[1] * q, c[2] * q];
    },
    ruins(s, x, y, z, k, o, seed, ctx) {
      SURFACE.craters(s, x, y, z, [k[0], k[1], k[2]], {}, seed, ctx);
      const g = Math.max(Math.abs(Math.sin(x * 21)), Math.abs(Math.sin(y * 21)));
      const m = fbm(x * 3, y * 3, z * 3, seed + 5, 3);
      if (m > 0.56 && g > 0.9) s.c = mix(s.c, k[2], 0.7);
      if (m > 0.6 && noise(x * 17, y * 17, z * 17, seed + 6) > 0.82) s.e = [0.55, 0.42, 0.12];
    },
    grid(s, x, y, z, k, o, seed) {
      const a = fbm(x * 2.1, y * 2.1, z * 2.1, seed, 4);
      s.c = mix(k[2], k[0], smooth(0.34, 0.62, a));
      const lat = Math.asin(Math.max(-1, Math.min(1, y))), lon = Math.atan2(x, z);
      const gx = Math.abs(((lon * 5.2 + 100) % 1) - 0.5), gy = Math.abs(((lat * 6.5 + 100) % 1) - 0.5);
      const m = fbm(x * 3.4, y * 3.4, z * 3.4, seed + 5, 3);
      if ((gx > 0.43 || gy > 0.43) && m > 0.46) s.c = mix(s.c, k[1], 0.5);
      if (noise(x * 13, y * 13, z * 13, seed + 6) > 1 - (o.lights || 0.3) * 0.34 && m > 0.5) s.e = [k[1][0] * 0.75, k[1][1] * 0.75, k[1][2] * 0.75];
    },
    city(s, x, y, z, k, o, seed) {
      const a = fbm(x * 2.6, y * 2.6, z * 2.6, seed, 4);
      s.c = mix(k[0], k[2], smooth(0.38, 0.7, fbm(x * 6, y * 6, z * 6, seed + 1, 3)));
      const road = ridge(x * 3.4, y * 3.4, z * 3.4, seed + 3);
      const dots = noise(x * 19, y * 19, z * 19, seed + 5);
      let q = smooth(0.62, 0.85, dots) * smooth(0.34, 0.6, a) + smooth(0.93, 0.995, road) * 0.7;
      q = Math.min(1, q);
      s.e = [k[1][0] * q * 0.9, k[1][1] * q * 0.9, k[1][2] * q * 0.9];
    },
    hive(s, x, y, z, k, o, seed, ctx) {
      let best = 9, second = 9;
      const w = (fbm(x * 4, y * 4, z * 4, seed + 2, 3) - 0.5) * 0.34;
      for (const r of ctx.cells) {
        const d = (x + w - r[0]) ** 2 + (y - w - r[1]) ** 2 + (z + w - r[2]) ** 2;
        if (d < best) { second = best; best = d; } else if (d < second) second = d;
      }
      const edge = Math.sqrt(second) - Math.sqrt(best);
      s.c = mix(k[0], mix(k[0], k[1], 0.55), smooth(0.4, 0.66, fbm(x * 5, y * 5, z * 5, seed, 3)));
      s.c = mix(k[1], s.c, smooth(0.02, 0.11, edge));
      const q = smooth(0.06, 0.0, edge) * 0.55 + (Math.sqrt(best) < 0.09 ? 0.7 : 0);
      s.e = [k[2][0] * q * 0.7, k[2][1] * q * 0.55, k[2][2] * q * 0.6];
    },
    circuit(s, x, y, z, k, o, seed) {
      const a = fbm(x * 1.9, y * 1.9, z * 1.9, seed, 5);
      const metal = smooth(0.48, 0.56, fbm(x * 2.6, y * 2.6, z * 2.6, seed + 8, 3));
      s.c = mix(mix(k[0], [0.1, 0.3, 0.2], smooth(0.4, 0.7, a)), k[2], metal);
      const q = (v) => Math.abs((((v * 6.5 + fbm(x * 2, y * 2, z * 2, seed + 2, 2) * 1.2) % 1) + 1) % 1 - 0.5);
      if ((q(x) > 0.455 || q(y) > 0.455) && metal > 0.4) s.e = [k[1][0] * 0.65, k[1][1] * 0.65, k[1][2] * 0.65];
    },
    gas(s, x, y, z, k, o, seed) {
      const calm = o.calm ? 0.35 : 1;
      const w = (fbm(x * 3.2, y * 7, z * 3.2, seed + 2, 4) - 0.5) * 0.2 * calm;
      const t = y + w;
      const a = noise(0.3, t * 6.2, 0.7, seed), b = noise(1.3, t * 14, 2.1, seed + 5);
      let c = mix(k[0], k[1], smooth(0.42, 0.68, a));
      c = mix(c, k[2], smooth(0.5, 0.78, b) * (o.calm ? 0.35 : 0.72));
      c = mix(c, k[2], smooth(0.66, 0.95, Math.abs(t)) * 0.6);
      if (o.storm) {
        const dx = x - 0.28, dy = (y + 0.3) * 2.1, dz = z - 0.9, d = Math.hypot(dx, dy, dz * 0.6);
        if (d < 0.32) c = mix(c, rgb(o.storm), smooth(0.32, 0.1, d) * (0.75 + 0.25 * Math.sin(d * 44)));
      }
      s.c = c;
    },
    hotgas(s, x, y, z, k, o, seed) {
      const w = (fbm(x * 3, y * 6, z * 3, seed + 2, 4) - 0.5) * 0.3;
      const a = noise(0.3, (y + w) * 7, 0.7, seed);
      s.c = mix(k[2], k[0], smooth(0.3, 0.7, a));
      const q = smooth(0.55, 0.82, fbm(x * 2 + w * 4, y * 8, z * 2, seed + 4, 4)) * smooth(-0.2, 0.7, -x * 0.5 + z * 0.4 + y * 0.2 + 0.2);
      s.e = [k[1][0] * q * 0.9, k[1][1] * q * 0.75, k[1][2] * q * 0.6];
    },
    shroud(s, x, y, z, k, o, seed) {
      const w = fbm(x * 2.2, y * 2.2, z * 2.2, seed + 2, 4), w2 = fbm(x * 2.2 + 4, y * 2.2, z * 2.2, seed + 3, 4);
      const t = ridge(x * 1.6 + w * 2.6, y * 1.6 + w2 * 2.6, z * 1.6, seed);
      s.c = mix([0.04, 0.01, 0.09], k[0], smooth(0.4, 0.9, t));
      const q = smooth(0.86, 0.995, t);
      const c = mix(k[1], k[2], smooth(0.95, 1, t));
      s.e = [c[0] * q, c[1] * q, c[2] * q];
    },
  };

  const LIGHT = (() => { const v = [-0.58, 0.46, 0.67], l = Math.hypot(...v); return v.map((c) => c / l); })();

  function context(style, rng) {
    const ctx = {};
    if (['craters', 'metal', 'ruins', 'spots', 'geothermal'].includes(style)) ctx.craters = scatter(rng, 34, 0.07, 0.34);
    if (style === 'crystal') ctx.cells = scatter(rng, 70, 0, 0);
    if (style === 'hive') ctx.cells = scatter(rng, 34, 0, 0);
    if (style === 'lineae') ctx.cells = scatter(rng, 12, 0, 0);
    if (style === 'atoll') ctx.rings = scatter(rng, 17, 0.17, 0.34);
    if (style === 'tidal') ctx.sub = [-0.75, 0.15, 0.64];
    return ctx;
  }

  /** shaded sphere, optionally ringed, painted into an ImageData buffer */
  function paintSphere(data, S, style, k, o, seed, rng, special) {
    const R = o.ring ? 0.57 : o.big ? 0.88 : 0.83;
    const atm = o.atm ? rgb(o.atm) : null;
    const ctx = context(style, rng);
    const fn = SURFACE[style] || SURFACE.rock;
    const spin = rng.range(0, 6.28), tilt = rng.range(0.18, 0.42) * (rng.chance(0.5) ? 1 : -1);
    const yaw = o.storm ? 0.12 : style === 'tidal' ? 0 : spin; // keep storms and the terminator facing the viewer
    const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(0.36), st = Math.sin(0.36), cr = Math.cos(tilt), sr = Math.sin(tilt);
    const ringN = (() => { const v = [Math.sin(tilt) * 0.55, 0.9, 0.42]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
    const ringColor = o.ring ? rgb(o.ring) : null;
    const px = 2 / S;
    const s = { c: [0, 0, 0], e: null, gloss: 0 };
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const x = ((i + 0.5) / S) * 2 - 1, y = 1 - ((j + 0.5) / S) * 2;
        let r = 0, g = 0, b = 0, a = 0;
        const d = Math.hypot(x, y);
        const cover = sat((R - d) / px + 0.5);
        if (atm && cover < 1) {
          const lit = sat(0.55 + 0.75 * ((x * LIGHT[0] + y * LIGHT[1]) / (d || 1)));
          const halo = Math.exp(-Math.max(0, d - R) * 19) * 0.62 * lit;
          r = atm[0]; g = atm[1]; b = atm[2]; a = halo;
        }
        let nz = 0;
        if (cover > 0) {
          const k2 = d > R ? R / d : 1;
          const nx = (x * k2) / R, ny = (y * k2) / R;
          nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
          // view-space normal -> object space (roll, tilt, spin)
          const ax = nx * cr + ny * sr, ay = -nx * sr + ny * cr;
          const by = ay * ct + nz * st, bz = -ay * st + nz * ct;
          const ox = ax * cy + bz * sy, oz = -ax * sy + bz * cy;
          s.e = null; s.gloss = o.gloss || 0;
          fn(s, ox, by, oz, k, o, seed, ctx);
          if (o.caps) { // polar caps over any style
            const cap = smooth(o.caps - 0.05, o.caps + 0.04, Math.abs(by) + (fbm(ox * 5, by * 5, oz * 5, seed + 3, 3) - 0.5) * 0.28);
            if (cap > 0) { s.c = mix(s.c, [0.93, 0.96, 0.99], cap); s.gloss *= 1 - cap; }
          }
          let c = s.c;
          if (o.clouds) {
            const w = fbm(ox * 2.4, by * (o.swirl ? 4.5 : 2.4), oz * 2.4, seed + 71, 3);
            const q = smooth(0.62 - o.clouds * 0.17, 0.82 - o.clouds * 0.12, fbm(ox * 2.1 + w * 1.7, by * 4.1 + w, oz * 2.1, seed + 33, 5));
            if (q > 0) { c = mix(c, [0.96, 0.97, 0.99], q * 0.92); s.gloss *= 1 - q; }
          }
          const ndl = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
          const day = Math.pow(sat((ndl + 0.12) / 1.12), 0.82);
          const shade = 0.045 + day * 1.12;
          let cr2 = c[0] * shade, cg = c[1] * shade, cb = c[2] * shade;
          if (s.gloss) {
            const rz = 2 * ndl * nz - LIGHT[2];
            const spec = Math.pow(sat(rz), 34) * 0.55 * sat(ndl * 3);
            cr2 += spec; cg += spec * 0.97; cb += spec * 0.9;
          }
          if (s.e) { const boost = 1.05 - day * 0.25; cr2 += s.e[0] * boost; cg += s.e[1] * boost; cb += s.e[2] * boost; }
          if (atm) {
            const rim = Math.pow(1 - nz, 2.2) * sat(ndl * 1.5 + 0.42);
            cr2 = cr2 * (1 - rim * 0.5) + atm[0] * rim * 0.95; cg = cg * (1 - rim * 0.5) + atm[1] * rim * 0.95; cb = cb * (1 - rim * 0.5) + atm[2] * rim * 0.95;
          }
          if (special) { const q = special(x / R, y / R, nz, [cr2, cg, cb]); cr2 = q[0]; cg = q[1]; cb = q[2]; }
          const na = cover + a * (1 - cover);
          r = (sat(cr2) * cover + r * a * (1 - cover)) / (na || 1);
          g = (sat(cg) * cover + g * a * (1 - cover)) / (na || 1);
          b = (sat(cb) * cover + b * a * (1 - cover)) / (na || 1);
          a = na;
        }
        if (ringColor) {
          const z = -(ringN[0] * x + ringN[1] * y) / ringN[2];
          const rr = Math.hypot(x, y, z) / R;
          if (rr > 1.32 && rr < 1.74) {
            const behind = d < R && z < Math.sqrt(R * R - d * d);
            if (!behind) {
              const band = noise(rr * 17, 0.5, 0.5, seed + 90);
              let q = (0.35 + 0.65 * band) * smooth(1.32, 1.37, rr) * smooth(1.74, 1.68, rr);
              if (rr > 1.55 && rr < 1.585) q *= 0.2;
              const ldot = x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2];
              const perp = Math.hypot(x - ldot * LIGHT[0], y - ldot * LIGHT[1], z - ldot * LIGHT[2]);
              const lit = ldot < 0 && perp < R ? 0.22 : 1;
              const alpha = q * 0.88;
              const na = alpha + a * (1 - alpha);
              r = (ringColor[0] * lit * alpha + r * a * (1 - alpha)) / (na || 1);
              g = (ringColor[1] * lit * alpha + g * a * (1 - alpha)) / (na || 1);
              b = (ringColor[2] * lit * alpha + b * a * (1 - alpha)) / (na || 1);
              a = na;
            }
          }
        }
        const q = (j * S + i) * 4;
        data[q] = r * 255; data[q + 1] = g * 255; data[q + 2] = b * 255; data[q + 3] = sat(a) * 255;
      }
    }
  }

  const css = (c, a = 1) => `rgba(${Math.round(sat(c[0]) * 255)},${Math.round(sat(c[1]) * 255)},${Math.round(sat(c[2]) * 255)},${a})`;
  function glowDisc(g, x, y, r, stops) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    for (const [t, c] of stops) gr.addColorStop(t, c);
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  /** irregular lit boulder */
  function boulder(g, rng, x, y, r, k, glow) {
    const n = 9, pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rng.range(-0.2, 0.2); const q = r * rng.range(0.66, 1.18); pts.push([x + Math.cos(a) * q, y + Math.sin(a) * q * 0.86]); }
    const gr = g.createLinearGradient(x - r, y - r, x + r * 0.8, y + r * 0.9);
    gr.addColorStop(0, css(k[1])); gr.addColorStop(0.45, css(k[0])); gr.addColorStop(1, css(mix(k[2], [0, 0, 0], 0.45)));
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
    g.fillStyle = gr; g.fill();
    if (glow) { g.strokeStyle = glow; g.lineWidth = Math.max(1, r * 0.14); g.stroke(); }
  }

  /** vector-drawn worlds that are not spheres */
  const SHAPES = {
    ringworld(g, S, k, rng) {
      g.translate(S / 2, S / 2); g.rotate(-0.34);
      const rx = S * 0.44, ry = S * 0.2;
      const seg = (from, to, front) => {
        const n = 44;
        for (let i = 0; i < n; i++) {
          const a0 = from + ((to - from) * i) / n, a1 = from + ((to - from) * (i + 1.35)) / n;
          const t = noise(Math.cos(a0) * 4.4, Math.sin(a0) * 4.4, 1.5, 77);
          g.beginPath(); g.ellipse(0, 0, rx, ry, 0, a0, Math.min(a1, to));
          g.lineWidth = S * (front ? 0.075 : 0.092);
          g.strokeStyle = front ? css(mix([0.1, 0.15, 0.24], k[0], 0.1 + 0.16 * t)) : css(t > 0.52 ? mix(k[1], [0.75, 0.68, 0.45], smooth(0.62, 0.8, t)) : mix(k[0], [0.05, 0.25, 0.55], 0.55));
          g.stroke();
        }
        g.beginPath(); g.ellipse(0, front ? S * 0.037 : -S * 0.046, rx, ry, 0, from, to); g.lineWidth = 1.1; g.strokeStyle = css(k[0], front ? 0.9 : 0.55); g.stroke();
      };
      seg(Math.PI, Math.PI * 2, false);
      glowDisc(g, 0, 0, S * 0.25, [[0, '#ffffff'], [0.22, css(k[2])], [0.45, 'rgba(255,205,120,0.45)'], [1, 'rgba(255,170,80,0)']]);
      seg(0, Math.PI, true);
    },
    station(g, S, k, rng) {
      g.translate(S / 2, S / 2); g.rotate(0.38);
      const rx = S * 0.4, ry = S * 0.19;
      g.lineCap = 'round';
      const wheel = (from, to) => {
        g.beginPath(); g.ellipse(0, 0, rx, ry, 0, from, to); g.lineWidth = S * 0.085; g.strokeStyle = css(from >= Math.PI ? mix(k[1], k[0], 0.2) : k[0]); g.stroke();
        g.beginPath(); g.ellipse(0, S * 0.03, rx, ry, 0, from, to); g.lineWidth = S * 0.022; g.strokeStyle = css(k[1]); g.stroke();
      };
      wheel(Math.PI, Math.PI * 2);
      g.strokeStyle = css(mix(k[0], k[1], 0.55)); g.lineWidth = S * 0.026;
      for (let i = 0; i < 4; i++) { const a = i * 1.5708 + 0.55; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * rx, Math.sin(a) * ry); g.stroke(); }
      const gr = g.createLinearGradient(-S * 0.08, 0, S * 0.08, 0);
      gr.addColorStop(0, css(k[0])); gr.addColorStop(1, css(mix(k[1], [0, 0, 0], 0.4)));
      g.fillStyle = gr; g.beginPath(); g.roundRect(-S * 0.065, -S * 0.27, S * 0.13, S * 0.54, S * 0.05); g.fill();
      g.fillStyle = css(k[1]); g.fillRect(-S * 0.2, -S * 0.25, S * 0.4, S * 0.028);
      wheel(0, Math.PI);
      g.fillStyle = css(k[2]);
      for (let i = 0; i < 11; i++) { const a = 0.15 + (i / 11) * 2.9; g.fillRect(Math.cos(a) * rx - 0.8, Math.sin(a) * ry - 0.8, 1.7, 1.7); }
      for (let i = 0; i < 4; i++) g.fillRect(-1, -S * 0.16 + i * S * 0.095, 2, 2);
    },
    loom(g, S, k, rng) {
      g.translate(S / 2, S / 2);
      glowDisc(g, 0, 0, S * 0.46, [[0, css(k[0], 0.55)], [0.45, css(k[1], 0.25)], [1, css(k[1], 0)]]);
      for (let i = 0; i < 3; i++) {
        const a = i * 1.0472 + 0.25;
        g.beginPath(); g.ellipse(0, 0, S * 0.43, S * 0.145, a, 0, Math.PI * 2); g.lineWidth = S * 0.026; g.strokeStyle = css(mix(k[0], k[1], i * 0.3)); g.stroke();
        for (let j = 0; j < 3; j++) {
          const t = rng.range(0, 6.28), x = Math.cos(t) * S * 0.43, y = Math.sin(t) * S * 0.145;
          const X = x * Math.cos(a) - y * Math.sin(a), Y = x * Math.sin(a) + y * Math.cos(a);
          glowDisc(g, X, Y, S * 0.055, [[0, '#fff'], [0.35, css(k[2], 0.9)], [1, css(k[0], 0)]]);
        }
      }
      glowDisc(g, 0, 0, S * 0.19, [[0, '#fff'], [0.35, css(k[2])], [0.7, css(k[0], 0.7)], [1, css(k[0], 0)]]);
    },
    dyson(g, S, k, rng) {
      g.translate(S / 2, S / 2);
      glowDisc(g, 0, 0, S * 0.48, [[0, '#fffdf2'], [0.3, css(k[1])], [0.42, css(k[0], 0.85)], [0.62, css(k[0], 0.2)], [1, css(k[0], 0)]]);
      for (let ring = 0; ring < 3; ring++) {
        const a = [-0.45, 0.55, 1.55][ring], rx = S * (0.33 + ring * 0.055), ry = S * (0.11 + ring * 0.03);
        for (let i = 0; i < 30; i++) {
          const t = (i / 30) * 6.283 + rng.range(-0.07, 0.07), x = Math.cos(t) * rx, y = Math.sin(t) * ry;
          const X = x * Math.cos(a) - y * Math.sin(a), Y = x * Math.sin(a) + y * Math.cos(a);
          const front = Math.sin(t) > 0, w = S * rng.range(0.028, 0.045);
          g.save(); g.translate(X, Y); g.rotate(a + rng.range(-0.3, 0.3));
          g.fillStyle = front ? css(mix(k[2], [0, 0, 0], 0.55)) : css(mix(k[0], [1, 1, 1], 0.2), 0.95);
          g.fillRect(-w / 2, -w * 0.32, w, w * 0.64);
          g.fillStyle = css(k[1], front ? 0.85 : 1); g.fillRect(-w / 2, -w * 0.32, w, 0.9);
          g.restore();
        }
      }
    },
    asteroids(g, S, k, rng) {
      for (let i = 0; i < 70; i++) {
        const t = rng.range(-1, 1), x = S * (0.5 + t * 0.48 + rng.range(-0.06, 0.06)), y = S * (0.54 - t * 0.2 + rng.range(-0.15, 0.15));
        g.fillStyle = css(mix(k[2], k[1], rng.next()), rng.range(0.45, 0.95)); g.fillRect(x, y, 1.2, 1.2);
      }
      const rocks = [[0.4, 0.52, 0.21], [0.69, 0.37, 0.13], [0.2, 0.69, 0.1], [0.74, 0.62, 0.08], [0.22, 0.34, 0.065], [0.57, 0.76, 0.075], [0.86, 0.22, 0.05], [0.56, 0.22, 0.045]];
      for (const [x, y, r] of rocks) boulder(g, rng, x * S, y * S, r * S, k);
      g.fillStyle = css(mix(k[2], [0, 0, 0], 0.2), 0.6);
      for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(S * (0.4 + rng.range(-0.12, 0.12)), S * (0.52 + rng.range(-0.1, 0.1)), rng.range(0.8, 2.6), 0, 6.3); g.fill(); }
    },
    shattered(g, S, k, rng) {
      g.translate(S / 2, S / 2);
      glowDisc(g, 0, 0, S * 0.47, [[0, '#fff4dc'], [0.16, css(k[1])], [0.4, css(k[0], 0.55)], [1, css(k[0], 0)]]);
      for (let i = 0; i < 17; i++) {
        const a = (i / 17) * 6.283 + rng.range(-0.25, 0.25), d = S * rng.range(0.15, 0.42), r = S * rng.range(0.035, 0.105) * (1 - d / S);
        boulder(g, rng, Math.cos(a) * d, Math.sin(a) * d * 0.9, r, [mix(k[2], [0.2, 0.16, 0.15], 0.4), mix(k[0], k[2], 0.35), k[2]], css(k[0], 0.75));
      }
      for (let i = 0; i < 60; i++) { const a = rng.range(0, 6.283), d = S * rng.range(0.06, 0.47); g.fillStyle = css(mix(k[0], k[1], rng.next()), rng.range(0.3, 0.9)); g.fillRect(Math.cos(a) * d, Math.sin(a) * d, 1.1, 1.1); }
    },
    crescent(g, S, k, rng) {
      const c = S / 2, R = S * 0.38;
      glowDisc(g, c, c, S * 0.5, [[0.45, css(k[0], 0.2)], [0.75, css(k[0], 0.07)], [1, css(k[0], 0)]]);
      g.beginPath(); g.arc(c, c, R, 0, 6.283); g.fillStyle = css(mix(k[2], [0, 0, 0], 0.55), 0.85); g.fill();
      const layer = document.createElement('canvas'); layer.width = layer.height = S;
      const l = layer.getContext('2d');
      const gr = l.createLinearGradient(c - R, c - R, c + R, c + R);
      gr.addColorStop(0, css(k[1])); gr.addColorStop(0.55, css(k[0])); gr.addColorStop(1, css(mix(k[0], k[2], 0.6)));
      l.fillStyle = gr; l.beginPath(); l.arc(c, c, R, 0, 6.283); l.fill();
      l.globalCompositeOperation = 'destination-out';
      l.beginPath(); l.arc(c + R * 0.46, c - R * 0.34, R * 0.96, 0, 6.283); l.fill();
      g.shadowColor = css(k[0], 0.9); g.shadowBlur = S * 0.09; g.drawImage(layer, 0, 0); g.shadowBlur = 0;
      g.fillStyle = css(k[1]);
      for (const [x, y, w] of [[0.66, 0.4, 0.045], [0.74, 0.55, 0.027], [0.58, 0.28, 0.02]]) {
        g.save(); g.translate(x * S, y * S); g.rotate(0.785); g.fillRect(-w * S / 2, -w * S / 2, w * S, w * S); g.restore();
      }
    },
  };

  function paintBroken(g, S, k, o, seed, rng) {
    const whole = document.createElement('canvas'); whole.width = whole.height = S;
    const w = whole.getContext('2d');
    const img = w.createImageData(S, S);
    paintSphere(img.data, S, 'rock', k, { atm: o.atm }, seed, rng);
    w.putImageData(img, 0, 0);
    const c = S / 2;
    glowDisc(g, c, c, S * 0.3, [[0, '#fff2d0'], [0.3, css(k[1], 0.9)], [1, css(k[1], 0)]]);
    const crack = [[0.64, -0.05], [0.52, 0.2], [0.6, 0.36], [0.43, 0.52], [0.5, 0.66], [0.36, 0.84], [0.4, 1.05]];
    for (const side of [-1, 1]) {
      g.save();
      g.translate(side * S * 0.055, side * S * 0.026);
      g.beginPath();
      crack.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S)));
      g.lineTo(side < 0 ? -S * 0.2 : S * 1.2, S * 1.1); g.lineTo(side < 0 ? -S * 0.2 : S * 1.2, -S * 0.1); g.closePath();
      g.save(); g.clip(); g.drawImage(whole, 0, 0); g.restore();
      g.beginPath(); crack.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S)));
      g.save(); g.beginPath(); g.arc(c, c, S * 0.4, 0, 6.283); g.clip();
      g.beginPath(); crack.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S)));
      g.strokeStyle = css(k[1]); g.lineWidth = S * 0.035; g.shadowColor = css(k[1]); g.shadowBlur = S * 0.07; g.stroke();
      g.restore(); g.restore();
    }
    for (const [x, y, r] of [[0.53, 0.43, 0.035], [0.47, 0.61, 0.024], [0.58, 0.18, 0.027], [0.41, 0.74, 0.016]]) boulder(g, rng, x * S, y * S, r * S, [k[0], k[1], k[2]]);
  }

  /** paint one type into a fresh canvas */
  function render(typeId, S = 72) {
    const type = WS.gen.type(typeId);
    const def = WORLDS[typeId] || ['rock', type?.swatch || '#8899aa', '#c8d4e0', '#404a56'];
    const [style, a, b, c, o = {}] = def;
    const k = [rgb(a), rgb(b), rgb(c)];
    const seed = WS.core.rng.hashString('mini:' + typeId) | 0;
    const rng = WS.core.rng.create(seed >>> 0);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
    const g = canvas.getContext('2d');
    if (style === 'broken') paintBroken(g, S, k, o, seed, rng);
    else if (SHAPES[style]) SHAPES[style](g, S, k, rng);
    else {
      const img = g.createImageData(S, S);
      paintSphere(img.data, S, style, k, o, seed, rng);
      g.putImageData(img, 0, 0);
    }
    return canvas;
  }

  const cache = new Map();
  const waiting = new Map();
  let scheduled = false;
  function url(typeId) {
    let u = cache.get(typeId);
    if (!u) {
      try { u = render(typeId).toDataURL('image/png'); } catch (e) { WS.reportError('mini planet ' + typeId, e); u = placeholder(typeId); }
      cache.set(typeId, u);
    }
    return u;
  }
  function placeholder(typeId) {
    const c = WS.gen.type(typeId)?.swatch || '#8899aa';
    return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="${c}" opacity="0.35"/></svg>`);
  }
  function work() {
    const t0 = performance.now();
    for (const [id, set] of waiting) {
      const u = url(id);
      for (const el of set) if (el.dataset.world === id) el.src = u;
      waiting.delete(id);
      if (performance.now() - t0 > 11) break;
    }
    scheduled = false;
    if (waiting.size) schedule();
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(work, 0);
  }
  /** point an <img> at the miniature of a type (painted lazily) */
  function setWorld(el, typeId) {
    el.dataset.world = typeId;
    const u = cache.get(typeId);
    if (u) { el.src = u; return el; }
    el.src = placeholder(typeId);
    if (!waiting.has(typeId)) waiting.set(typeId, new Set());
    waiting.get(typeId).add(el);
    schedule();
    return el;
  }
  function worldImage(typeId, cls) {
    const el = document.createElement('img');
    el.alt = ''; el.draggable = false;
    if (cls) el.className = cls;
    return setWorld(el, typeId);
  }

  WS.ui.icons = { el: icon, names: Object.keys(ICONS), world: worldImage, setWorld, worldURL: url, renderWorld: render, hasWorld: (id) => !!WORLDS[id] };
})();
