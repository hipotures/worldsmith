// Looks for gas giants (see looks-solid.js).  A ramp recolours the world while its belts and storms still vary by seed.
// A look that takes the rings away also takes the camera the preset framed for them: the bare planet's framing, the
// same as a derived giant's (derived-gas.js).
(function () {
  'use strict';
  const { look, resolve } = window.WS.gen.lookKit;

  // Painted Belts: white zones against strong belts, bigger curls, fine threads drawn along them and less blue haze.
  // The palette goes with the seed; each seed keeps its own bands and storms.  (After Lanternfall's gas giant.)
  const PAINTED = [
    ['#321408', '#7c3312', '#b8642a', '#dea45e', '#f2dab0', '#fbf5e4'],   // rust and cream
    ['#2a0a0c', '#661c18', '#a2402a', '#d08a5c', '#ecd4bc', '#faf6f0'],   // crimson and ivory
    ['#251605', '#5e3a10', '#9c6a22', '#d2a044', '#eed9a0', '#fbf6e6'],   // umber and gold
  ];
  window.WS.gen.look('gas-giant', {
    id: 'painted-belts', name: 'Painted Belts',
    make: (rng) => resolve({
      gas: {
        ramp: rng.pick(PAINTED),
        flow: { eddies: 0.2, eddyFreq: 9, turbulence: 0.8, travel: 0.65 },
        look: { threads: 1.2, edge: 0.3, chroma: 0.9, popups: 0.6, cells: 0.6 },
        render: { detail: 0.25, contrast: 1.1, saturation: 1.22 },
        optics: { rayleigh: 0.35, haze: 0.6 },
      },
    }),
  });

  look('rose-giant', 'pink-cream', 'Pink Cream', {
    sky: { nebula: 0.12, milkyWay: 0.4 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: {
      variant: 'faded', ramp: ['#8a5a62', '#b8828a', '#d8aca8', '#ecd2c4', '#f8f0e4'], rings: { enabled: false }, cirrus: { amount: 0.9 },
      flow: { turbulence: 1.25 },
    },
  });

  look('gas-giant', 'umber-belts', 'Umber Belts', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: {
      ramp: ['#2f2318', '#5c4630', '#8a7050', '#b39a78', '#d8c8a8'], rings: { enabled: false }, flow: { turbulence: 1.3 },
      look: { popups: 1, cells: 0.8 },
    },
  });

  look('cold-gas-giant', 'murky-olive', 'Murky Olive', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: { ramp: ['#0a0b06', '#181a0c', '#2c2c14', '#463f1c', '#665a2a'], rings: { enabled: false }, flow: { turbulence: 1.35 } },
  });

  look('temperate-gas-giant', 'great-rings', 'Great Rings', {
    sky: { nebula: 0.1, milkyWay: 0.45 }, camera: { distance: 6.4, pitch: 0.42 }, display: { axialTilt: -0.45 },
    gas: { variant: 'azure', rings: { enabled: true, style: 'saturn', inner: 1.15, outer: 2.45, tint: '#cfd4da', tint2: '#8a8e98' } },
  });

  look('hot-gas-giant', 'pale-escape', 'Pale Escape', {
    sky: { nebula: 0.05, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.12 }, star: { temperature: 6075, intensity: 1.05 },
    gas: {
      ramp: ['#26343f', '#4a6272', '#7592a0', '#a8bcc2', '#dde2dc'], thermal: { intensity: 0.12 }, rings: { enabled: false },
      optics: { rayleigh: 2, rayleighTau: [0.02, 0.05, 0.13], hazeColor: [0.75, 0.86, 1] },
    },
  });

  look('hot-gas-giant', 'brick-belts', 'Brick Belts', {
    sky: { nebula: 0.12, milkyWay: 0.4 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: {
      ramp: ['#2a0a08', '#6c1a14', '#a83224', '#d0604a', '#e8a890'], rings: { enabled: false }, thermal: { intensity: 0 },
      optics: { hazeColor: [0.8, 0.82, 0.95] },
    },
  });

  look('hot-jupiter', 'coal-black', 'Coal Black', {
    sky: { nebula: 0.03, milkyWay: 0.5 }, star: { temperature: 5850, intensity: 1 },
    gas: {
      variant: 'soot', ramp: ['#080606', '#100b0a', '#1a110f', '#2a1a15'], thermal: { intensity: 0.1, cloudColor: '#0c0808', cloudMix: 0.3 },
      rings: { enabled: false }, optics: { haze: 0.08, hazeTau: 0.01, rayleigh: 0.15 }, render: { brightness: 0.85 }, clouds: { upper: 0 },
      cirrus: { amount: 0 },
    },
  });

  look('hot-jupiter', 'stretched-ember', 'Stretched Ember', {
    sky: { nebula: 0.05, milkyWay: 0.35 }, star: { temperature: 6350, intensity: 1.1 },
    gas: {
      tidalStretch: 0.08, ramp: ['#0c0605', '#24100a', '#4a2010', '#8a4018', '#c8782c'],
      thermal: { intensity: 0.5, dayT: 2400, nightT: 950, tint: [1, 1.5, 1.2] }, rings: { enabled: false },
    },
  });

  look('hot-jupiter', 'bronze-storms', 'Bronze Storms', {
    sky: { nebula: 0.05, milkyWay: 0.35 }, star: { temperature: 6250, intensity: 1.1 },
    gas: {
      ramp: ['#2a1208', '#6a3010', '#a85c1c', '#d49038', '#f0c474'], thermal: { intensity: 0.4, dayT: 2200, nightT: 1100, tint: [1, 1.5, 1.1] },
      rings: { enabled: false },
    },
  });

  look('gas-helium', 'bright-white', 'Bright White', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: { ramp: ['#a29a92', '#c0bab2', '#d8d4cc', '#efede8'], rings: { enabled: false }, look: { contrast: 0.8 }, render: { brightness: 1.12 } },
  });

  look('gas-helium', 'dim-ringed', 'Dim Ringed', {
    sky: { nebula: 0.06, milkyWay: 0.35 },
    gas: { ramp: ['#17100c', '#32241a', '#4a3c26', '#5e5438', '#7a7050'], rings: { enabled: true, style: 'broad', tint: '#8f8a80', tint2: '#57524c' } },
    camera: { distance: 6, pitch: 0.28 },
  });

  look('gas-methane', 'navy-deep', 'Navy Deep', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: {
      ramp: ['#040a26', '#081342', '#0e2062', '#1c3a8c', '#6a8ac8'], rings: { enabled: false },
      optics: { hazeColor: [0.35, 0.42, 1], absorb: [0.3, 0.2, 0], rayleigh: 0.7 }, render: { brightness: 0.8, saturation: 1.15 },
    },
  });

  // Green giants.  The Biosphere Giant opens in sage and grey-teal; these two keep its belts and zones and make the
  // whole planet green: jade and leaf-green belts under pale green zones, or teal belts over sage ones.  Both keep the
  // white ovals, which sit at the top of the ramp.
  look('biosphere-giant', 'jade-bands', 'Jade Bands', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: {
      ramp: ['#0a3624', '#1b7048', '#4f9a4c', '#8cc47c', '#eaf6de'], rings: { enabled: false },
      optics: { hazeColor: [0.82, 1, 0.9] }, aurora: { color: '#6cff9a', color2: '#2ec8a0' },
    },
  });

  look('biosphere-giant', 'teal-bands', 'Teal Bands', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: {
      ramp: ['#08323a', '#0e6c64', '#2ca28e', '#8cc4a4', '#e4f0d8'], rings: { enabled: false },
      optics: { hazeColor: [0.82, 0.98, 0.96] },
    },
  });

  // The Verdant Giant is green already, in vivid emerald, teal-green or lime; these two are its quiet and its bright ends:
  // milky jade under white storms, or a deep emerald planet seen from above its north pole, under a great auroral oval.
  look('verdant-giant', 'milk-jade', 'Milk Jade', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.12 },
    gas: { ramp: ['#1a5a44', '#3c9a72', '#84c8a0', '#c4e6c2', '#f4faee'], rings: { enabled: false } },
  });

  look('verdant-giant', 'aurora-crown', 'Aurora Crown', {
    sky: { nebula: 0.06, milkyWay: 0.35 }, camera: { distance: 4.25, pitch: 0.5 },
    gas: {
      ramp: ['#04200e', '#0a4a22', '#157a38', '#38b058', '#a4ec9c'], rings: { enabled: false },
      optics: { hazeColor: [0.75, 1, 0.85], rayleighTau: [0.03, 0.05, 0.09] }, aurora: { intensity: 2.2 },
    },
  });
})();
