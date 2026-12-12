// Palette variants per planet type, natural first (docs/COLOR-BIBLE.md); format in src/gen/palettes.js.
// These jungle variants are the model for the files in src/gen/variants/: each is a believable world of the
// same class, clearly different from its siblings, that overrides only what changes.
(function () {
  'use strict';
  const WS = window.WS;

  WS.gen.paletteVariants('jungle', [
    { // iron-rich basins: red soils and brick-brown rivers under olive canopy
      name: 'laterite basin',
      surface: { palette: {
        soil: '#6a3e24', laterite: '#8e4a2a', mud: '#7a5636', riverBed: '#7e5a38', sediment: '#9a6e44',
        rainforest: '#202e17', forestTropical: '#2e3e1e', savanna: '#7a6a36', rock: '#5e4638', rockLight: '#85664e',
      } },
      ocean: { optics: { sediment: '#9c7048' } },
      provinces: ['#8e4a2a', '#6f6a38', '#2e2a20'],
    },
    { // tannin-dark water and peat swamps, a colder blue-green canopy
      name: 'blackwater peat',
      surface: { palette: {
        rainforest: '#15261d', forestTropical: '#1d3126', forest: '#243528', wetland: '#2b3327', moss: '#31432f',
        riverBed: '#24190f', lakeBed: '#19130b', mud: '#3a2e1e', soil: '#35291a', sediment: '#4c3622', beach: '#8d8266',
      } },
      ocean: { optics: { sediment: '#4e3c24' } },
      atmosphere: { haziness: 1.35 },
      provinces: ['#22302a', '#3b3a22', '#1e1a14'],
    },
    { // high, cool cloud forest: grey-green crowns, mossy plateaus, pale rock
      name: 'cloud forest',
      surface: { palette: {
        rainforest: '#27362c', forestTropical: '#35452f', forest: '#3b4b37', moss: '#4f5d41', grass: '#5e6a45',
        rock: '#6b685f', rockDark: '#45433d', rockLight: '#8b857a', soil: '#51463a', beach: '#b0a48a',
      } },
      provinces: ['#5b6350', '#2f3b2b', '#787060'],
    },
    { // foliage adapted to a dim red sun: wine-dark and umber, still organic and muted
      name: 'dim-sun flora', weight: 0.55, maxStarTemperature: 4500,   // only under a red sun
      surface: { palette: {
        rainforest: '#2b1a1d', forestTropical: '#3a2327', forest: '#3e2a25', forestDry: '#56382a', grass: '#5a3f31',
        savanna: '#704c32', moss: '#3b2529', wetland: '#2d2020', soil: '#4a3426',
      } },
      provinces: ['#4b2830', '#5a4030', '#271a1c'],
    },
  ]);
})();
