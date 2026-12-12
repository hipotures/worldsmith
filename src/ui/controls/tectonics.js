// Plate controls of the terrestrial worlds (generation: gen/terrain/shaders-elevation.js, T.TECTONIC_DEFAULTS).
(function () {
  'use strict';
  const WS = window.WS;
  const CT = WS.controls;
  const P = 'terrain.tectonics.';

  CT.register('terrestrial', () => {
    const on = (spec) => !!spec.terrain.tectonics.enabled;
    const D = WS.gen.terrain.TECTONIC_DEFAULTS;
    const r = (key, label, min, max, step, hint, extra) => Object.assign({ path: P + key, label, min, max, step, hint, def: D[key], when: on }, extra);
    const controls = [
      { path: P + 'enabled', label: 'Plate tectonics', type: 'toggle', hint: 'Off: one rigid shell, without plate-built mountains, trenches or rifts.' },
      r('seed', 'Plate seed', 1, 999999, 1, 'Rerolls the plates and their motion; continents and everything else stay.', { type: 'seed', nullable: true }),
      r('plates', 'Plate count', 2, 48, 1, 'Number of plates.', { format: 'int', def: 15, random: [6, 26] }),
      r('sizeVariation', 'Size variation', 0, 2.5, 0.05, 'Equal plates, or giant plates beside microplates.', { random: [0.4, 1.8] }),
      r('majorShare', 'Major plates', 0.05, 0.95, 0.05, 'Share of the plates that grow large.', { format: 'pct', random: [0.2, 0.7] }),
      r('jaggedness', 'Border jaggedness', 0, 2.5, 0.05, 'Smooth plate borders, or ragged ones.', { random: [0.3, 1.8] }),
      r('warp', 'Border meander', 0, 3, 0.05, 'Large sweeping bends of the borders; continents stay put.', { random: [0.4, 1.8] }),
      r('motionSeed', 'Motion seed', 1, 999999, 1, 'Rerolls only the directions of motion.', { type: 'seed', nullable: true }),
      r('speed', 'Plate speed', 0.2, 2.5, 0.05, 'Faster plates raise higher ranges and open wider rifts.', { format: 'x', random: [0.6, 1.6] }),
      r('drift', 'Drift pattern', 0, 0, 0, 'A global pattern of motion on top of the random drift.', {
        type: 'select', random: false,
        options: [['random', 'Random'], ['assembly', 'Supercontinent assembly'], ['breakup', 'Breakup'], ['zonal', 'East and west'], ['poleward', 'Toward the poles'], ['swirl', 'Rotating plates']],
      }),
      r('driftCoherence', 'Pattern strength', 0, 1, 0.05, 'How strictly the plates follow the pattern.', { format: 'pct', when: (s) => on(s) && (s.terrain.tectonics.drift || 'random') !== 'random' }),
      r('driftLat', 'Pattern centre latitude', -90, 90, 1, 'Where assembly gathers or breakup starts.', { format: 'deg', when: (s) => on(s) && ['assembly', 'breakup'].includes(s.terrain.tectonics.drift) }),
      r('driftLon', 'Pattern centre longitude', -180, 180, 1, 'Where assembly gathers or breakup starts.', { format: 'deg', when: (s) => on(s) && ['assembly', 'breakup'].includes(s.terrain.tectonics.drift) }),
      r('convergence', 'Convergent vs divergent', -1, 1, 0.05, 'Left: more rifts and ocean ridges. Right: more mountains and trenches.', { random: [-0.5, 0.5] }),
      r('transformShare', 'Transform borders', 0, 2.5, 0.05, 'How many borders merely slide past each other.', { random: [0.4, 1.7] }),
      r('collisionBias', 'Subduction vs collision', -1, 1, 0.05, 'Left: trenches and island arcs. Right: continental collisions and plateaus.', { random: [-0.6, 0.6] }),
      r('mountains', 'Mountain height', 0, 2.2, 0.05, 'Strength of the convergent belts.', { def: 1 }),
      r('mountainWidth', 'Mountain belt width', 0.4, 2.5, 0.05, 'Narrow cordilleras or broad highlands.', { random: [0.6, 1.8] }),
      r('plateaus', 'Plateaus', 0, 1.8, 0.05, 'Raised tablelands behind the ranges.', { def: 0.7 }),
      r('trenches', 'Trench depth', 0, 2, 0.05, 'Depth of the subduction trenches.', { def: 1, when: (s) => on(s) && s.ocean.enabled }),
      r('trenchWidth', 'Trench width', 0.4, 2.5, 0.05, 'Width of the subduction trenches.', { random: [0.6, 1.8], when: (s) => on(s) && s.ocean.enabled }),
      r('rifts', 'Rift depth', 0, 2.2, 0.05, 'Depth of continental rift valleys.', { def: 0.8 }),
      r('riftWidth', 'Rift width', 0.4, 2.5, 0.05, 'Width of continental rift valleys.', { random: [0.6, 1.8] }),
      r('ridges', 'Ocean ridge height', 0, 2, 0.05, 'Mid-ocean spreading ridges.', { def: 1, when: (s) => on(s) && s.ocean.enabled }),
      r('ridgeWidth', 'Ocean ridge width', 0.4, 2.5, 0.05, 'Breadth of the spreading ridges.', { random: [0.6, 1.8], when: (s) => on(s) && s.ocean.enabled }),
      r('transforms', 'Transform scarps', 0, 2, 0.05, 'Relief of the sliding borders.', { def: 1 }),
      r('oldOrogens', 'Ancient ranges', 0, 2, 0.05, 'Old, eroded mountain belts inside the continents.', { def: 1 }),
      { path: 'terrain.continents.fraction', label: 'Continental crust', min: 0, max: 0.95, step: 0.01, def: null, nullable: true, format: 'pct',
        hint: 'Share of the surface covered by continental crust; automatic follows the sea cover.', random: [0.15, 0.6], when: (s) => !!s.terrain.continents.enabled },
    ];
    return [{
      id: 'tectonics', controls,
      widget: CT.plateStudio ? (ui) => CT.plateStudio(ui) : null,
      // reroll the plates alone
      actions: [{ label: 'New plates', hint: 'A new plate layout and motion; the rest of the world stays.', when: on, run: (app) => app.patch(P + 'seed', 1 + Math.floor(Math.random() * 999999)) }],
    }];
  });
})();
