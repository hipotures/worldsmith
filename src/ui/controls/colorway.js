// Colourway controls (gen/palettes.js): the palette variant of a solid world, how far the seed shifts it, the soil
// provinces, and hue, chroma and lightness per material.
(function () {
  'use strict';
  const WS = window.WS;
  const CT = WS.controls;
  const MATERIALS = [
    ['vegetation', 'Vegetation', (s) => (s.surface?.vegetation ?? 0) > 0.02],
    ['soil', 'Soil and dust', null],
    ['sand', 'Sand', null],
    ['rock', 'Rock', null],
    ['water', 'Liquid', (s) => !!s.ocean?.enabled || !!s.hydrology?.rivers?.enabled],
    ['ice', 'Snow, ice and salt', null],
    ['mineral', 'Sulfur and organics', (s) => ['sulfuric', 'hydrocarbon', 'toxic', 'ammonia', 'frozen', 'lava', 'molten'].includes(WS.gen.baseOf(s))],
  ];
  const title = (name) => String(name).replace(/(^|\s)\S/, (m) => m.toUpperCase());

  // a mosaic world paints its ground from its own colours, so the palette shifts have nothing to move there; the
  // geology bake replaces the soil provinces on the worlds that have one
  const painted = (s) => !!s.surface?.mosaic;
  CT.register('terrestrial', ({ spec }) => {
    const cw = spec.colorway;
    if (!cw) return [];
    const controls = [
      { path: 'colorway.variant', label: 'Palette variant', type: 'select', options: (cw.variants || []).map((v) => [v, title(v)]), hint: 'A different natural colouring of this class of world.' },
      { path: 'colorway.strength', label: 'Seed colour shift', min: 0, max: 2, step: 0.05, def: 1, format: 'x', hint: 'How far the seed moves the variant away from its base colours.', random: [0.5, 1.5], when: (s) => !painted(s) },
      { path: 'colorway.provinces', label: 'Soil provinces', min: 0, max: 1, step: 0.02, def: 0.4, format: 'pct', hint: 'Large regions of other soils and rocks.', random: [0.15, 0.7], when: (s) => !painted(s) && !s.surface?.geology },
    ];
    for (const [id, label, when] of MATERIALS) {
      const base = `colorway.shifts.${id}.`;
      const show = (s) => !painted(s) && (!when || when(s));
      controls.push(
        { path: base + 'h', label: `${label}: hue`, hint: 'Turns this material\'s hue around the colour wheel.', min: -45, max: 45, step: 1, def: 0, format: 'deg', when: show, random: [-14, 14] },
        { path: base + 'c', label: `${label}: richness`, hint: 'Greyer or richer colour of this material.', min: 0.3, max: 1.8, step: 0.02, def: 1, format: 'x', when: show, random: [0.8, 1.2] },
        { path: base + 'l', label: `${label}: lightness`, hint: 'Darker or lighter tone of this material.', min: -0.12, max: 0.12, step: 0.005, def: 0, when: show, random: [-0.03, 0.03] },
      );
    }
    return [{ id: 'colourway', controls }];
  });
})();
