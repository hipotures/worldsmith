// Non-terrestrial families: the parameters each renderer reads, grouped by what they shape.  A type's own
// defining handful of numbers lives in its signature group; cost mirrors that renderer's onSpecChange.
(function () {
  'use strict';
  const WS = window.WS;
  const CT = WS.controls;
  const hex = WS.core.color.hex;

  // Only gas uses the schema's cost list, so every control here declares its own cost.
  const num = (cost) => (path, label, min, max, step, hint, extra) => Object.assign({
    path, label, min, max, step, hint, cost,
    random: [min + (max - min) * 0.2, min + (max - min) * 0.8],
  }, extra);
  const live = num('live'), rebuild = num('rebuild');
  const toggle = (cost) => (path, label, hint, extra) => Object.assign({ path, label, type: 'toggle', hint, cost, random: false }, extra);
  // the flashes on a giant's dark side are off unless asked for (gas.lightning.night); their strength and colour appear with the switch
  const nightLightning = (s) => !!s.gas?.lightning?.night;
  const select = (cost) => (path, label, options, hint, extra) => Object.assign({ path, label, type: 'select', options, hint, cost, random: false }, extra);
  const color = (cost) => (path, label, hint, extra) => Object.assign({ path, label, type: 'color', hint, cost, random: false }, extra);
  const seed = (cost) => (path, label, hint, extra) => Object.assign({ path, label, type: 'seed', hint, cost, random: false }, extra);
  const PCT = { format: 'pct' }, DEG = { format: 'deg' }, X = { format: 'x' }, INT = { format: 'int' };
  const title = (k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (m) => m.toUpperCase());
  // the shared heat model can now be switched per world; gate signature knobs by the mode that reads them
  const thermalOn = (s) => (s.gas?.thermal?.mode || 0) > 0;
  const thermal2 = (s) => (s.gas?.thermal?.mode || 0) === 2;

  // ------------------------------------------------------------------------------------- gas giants
  // rebuild: flow, look, bands, storms, wakes, festoons, cirrus, flattening, tiltX, thermal.mode.
  CT.register('gas', () => {
    const ringsOn = (s) => !!s.gas?.rings?.enabled;
    const heatOn = (s) => (s.gas?.thermal?.mode || 0) > 0;
    const heat2 = (s) => (s.gas?.thermal?.mode || 0) === 2;
    const locked = (s) => !!s.display?.tidallyLocked, free = (s) => !locked(s);
    const ringStyles = [['broad', 'Broad'], ['bright', 'Bright'], ['narrow', 'Narrow'], ['dusty', 'Dusty'], ['saturn', 'Saturn-like'], ['pearls', 'Pearls']];
    const shape = [
      rebuild('gas.flattening', 'Oblateness', 0, 0.15, 0.002, 'How squashed the poles are.', { format: 'x', random: [0.02, 0.11] }),
      live('gas.tidalStretch', 'Tidal stretching', 0, 0.08, 0.002, 'Pulls the world into a teardrop when tidally locked.', { when: locked }),
      rebuild('gas.tiltX', 'Spin-axis lean', -0.5, 0.5, 0.01, 'Tips the spin axis toward or away from the viewer.'),
      toggle('live')('display.tidallyLocked', 'Tidally locked', 'Keeps one face turned toward the star.'),
      live('display.axialTilt', 'Axial tilt', -1.5, 1.5, 0.01, 'Tilts the whole planet and repositions the moons.', { when: free }),
      live('display.rotationSpeed', 'Rotation speed', 0, 0.08, 0.001, 'How quickly the cloud deck turns.', { when: free }),
      live('gas.animation.speed', 'Wind animation', 0, 5, 0.05, 'Speed of the drifting cloud phases.', { format: 'x', random: [0.6, 2] }),
      live('gas.animation.period', 'Flow period', 2, 20, 0.5, 'Seconds for one cloud phase to cross the disc.', { random: [6, 12] }),
    ];
    const jets = [
      rebuild('gas.flow.turbulence', 'Turbulence', 0, 2, 0.05, 'Strength of the eddies that churn the belts.', { format: 'x' }),
      rebuild('gas.flow.turbSpeed', 'Eddy speed', 0, 0.3, 0.005, 'How quickly the small eddies evolve.'),
      rebuild('gas.flow.stretch', 'Jet shearing', 1, 4, 0.05, 'Stretches storms out along the jets.', { format: 'x' }),
      rebuild('gas.flow.eddies', 'Eddy amount', 0, 0.2, 0.005, 'How many small vortices fill the flow.'),
      rebuild('gas.flow.eddyFreq', 'Eddy scale', 5, 35, 1, 'Frequency of the eddies; higher means smaller.', INT),
      rebuild('gas.flow.meander', 'Jet meander', 0, 0.08, 0.002, 'Side-to-side wobble of the jets.'),
      rebuild('gas.flow.meanderFreq', 'Meander wavelength', 1, 10, 0.5, 'Number of bends along each jet.'),
      rebuild('gas.flow.wave', 'Planetary wave', 0, 0.06, 0.002, 'Large standing waves riding the jets.'),
      rebuild('gas.flow.waveNumber', 'Wave number', 2, 16, 1, 'How many waves fit around the planet.', INT),
      rebuild('gas.flow.polar', 'Polar swirl strength', 0, 2, 0.05, 'Strength of the vortices over each pole.', X),
      rebuild('gas.flow.polarStart', 'Polar cap latitude', 35, 80, 1, 'Latitude where the polar flow takes over.', DEG),
      rebuild('gas.flow.travel', 'Jet travel', 0.2, 1.4, 0.02, 'How far clouds drift along the jets.', X),
      rebuild('gas.flow.billows', 'Billows', 0, 2, 0.05, 'Soft rolling texture along the belts.', X),
      rebuild('gas.flow.stormScale', 'Storm size', 0.4, 1.8, 0.05, 'Scales every storm in the cloud deck.', X),
    ];
    const bands = [
      rebuild('gas.look.edge', 'Band edge definition', 0, 2.5, 0.05, 'How crisp the borders between belts and zones are.', X),
      rebuild('gas.look.chroma', 'Band colour variation', 0, 1.4, 0.02, 'Colour difference between belts and zones.', X),
      rebuild('gas.look.detail', 'Fine band detail', 0, 2.5, 0.05, 'Small-scale texture inside each band.', X),
      rebuild('gas.look.fine', 'Micro-banding', 0, 0.1, 0.002, 'Very fine concentric striping; strong on Saturn.'),
      rebuild('gas.look.contrast', 'Band contrast', 0, 1.6, 0.02, 'How strongly the belts stand out.', X),
      rebuild('gas.look.streak', 'Streak length', 0, 2.5, 0.05, 'Draws cloud texture out along the wind.', X),
      rebuild('gas.look.filament', 'Filament strength', 0, 2.5, 0.05, 'Wispy threads at the band edges.', X),
      rebuild('gas.look.ribbons', 'Ribbon blending', 0, 1.5, 0.02, 'Smooth ribbons between neighbouring belts.', X),
      rebuild('gas.look.cells', 'Convective cells', 0, 1, 0.02, 'Round bright tufts inside the zones.', PCT),
      rebuild('gas.look.cellFreq', 'Cell frequency', 10, 60, 1, 'How many convective cells fit across a band.', INT),
      color('rebuild')('gas.look.cellColor', 'Cell colour', 'Linear colour of the convective tufts.'),
      rebuild('gas.look.popups', 'Storm popups', 0, 1, 0.02, 'Bright cloud tops punched through the deck.', PCT),
      color('rebuild')('gas.look.polarColor', 'Polar colour', 'Linear colour of the polar caps.'),
      color('rebuild')('gas.look.polarAccent', 'Polar accent', 'Second linear colour in the polar swirls.'),
      rebuild('gas.look.polarBlend', 'Polar blending', 0, 1, 0.02, 'How far the polar colour reaches toward the equator.', PCT),
      rebuild('gas.flow.hexagon', 'Polar hexagon', 0, 1, 0.02, 'Turns the north polar vortex into a hexagon.', PCT),
      rebuild('gas.flow.hexLat', 'Hexagon latitude', 65, 85, 1, 'Latitude of the polar hexagon.', DEG),
      rebuild('gas.cirrus.amount', 'High cirrus', 0, 1.5, 0.05, 'Thin bright haze above the cloud tops.', X),
      rebuild('gas.cirrus.freq', 'Cirrus scale', 0.2, 2, 0.05, 'Frequency of the high cirrus streaks.', { ...X, when: (s) => (s.gas?.cirrus?.amount ?? 0) > 0 }),
      rebuild('gas.cirrus.contrast', 'Cirrus contrast', 0, 2, 0.05, 'How visible the high cirrus is.', { ...X, when: (s) => (s.gas?.cirrus?.amount ?? 0) > 0 }),
    ];
    const weather = [
      live('gas.aurora.intensity', 'Aurora brightness', 0, 3, 0.05, 'Strength of the polar light curtains.', X),
      color('live')('gas.aurora.color', 'Aurora base colour', 'Linear colour where the curtains begin.'),
      color('live')('gas.aurora.color2', 'Aurora upper colour', 'Linear colour at the top of the curtains.', { when: (s) => (s.gas?.aurora?.intensity ?? 0) > 0 }),
      live('gas.aurora.colat', 'Aurora latitude', 8, 35, 1, 'Colatitude of the auroral oval.', DEG),
      live('gas.aurora.width', 'Aurora width', 0.5, 4, 0.1, 'Width of the oval in degrees.', DEG),
      live('gas.aurora.tilt', 'Aurora tilt', 0, 40, 1, 'Tips the magnetic axis.', DEG),
      live('gas.aurora.lon', 'Aurora longitude', 0, 6.28, 0.01, 'Where the magnetic pole sits around the planet.'),
      toggle('live')('gas.aurora.double', 'Second oval', 'Adds a fainter inner auroral ring.'),
      live('gas.aurora.day', 'Daytime aurora', 0, 1, 0.02, 'How much aurora survives on the sunlit side.', PCT),
      toggle('live')('gas.lightning.night', 'Night-side lightning', 'Flashes in the storms on the dark side. Off by default: from a distance they read as tiny blinking dots.'),
      live('gas.lightning.rate', 'Lightning', 0, 2.5, 0.05, 'Frequency of the storms that flash.', { ...X, when: nightLightning }),
      color('live')('gas.lightning.color', 'Lightning colour', 'Linear colour of the flashes.', { when: (s) => nightLightning(s) && (s.gas?.lightning?.rate || 0) > 0 }),
    ];
    const atmosphere = [
      live('gas.optics.haze', 'Haze strength', 0, 3, 0.05, 'Thickness of the high photochemical haze.', X),
      color('live')('gas.optics.hazeColor', 'Haze colour', 'Linear tint of the haze.'),
      live('gas.optics.hazeTau', 'Haze optical depth', 0, 0.4, 0.005, 'How much light the haze blocks.'),
      live('gas.optics.hazeG', 'Haze forward scatter', 0, 0.9, 0.01, 'How strongly the haze scatters light forward.'),
      live('gas.optics.hazeHeight', 'Haze height', 0.002, 0.02, 0.0005, 'Scale height of the haze layer.'),
      live('gas.optics.rayleigh', 'Blue scattering', 0, 3, 0.05, 'Strength of the Rayleigh scattering.', X),
      color('live')('gas.optics.rayleighTau', 'Scattering depth (RGB)', 'Linear per-channel Rayleigh depth.', { def: [0.015, 0.036, 0.09] }),
      color('live')('gas.optics.absorb', 'Gas absorption (RGB)', 'Linear absorption; methane makes ice giants blue.', { def: [0, 0, 0] }),
      live('gas.optics.rayleighHeight', 'Scattering height', 0.002, 0.02, 0.0005, 'Scale height of the scattering atmosphere.'),
      color('live')('gas.optics.minnaert', 'Limb exponents (RGB)', 'Linear RGB triplet of limb-darkening exponents.', { def: [0.95, 0.9, 0.86] }),
      live('gas.optics.limbDarkening', 'Limb darkening', 0.4, 1.4, 0.01, 'How much the limb fades toward the edge.', X),
      live('gas.optics.terminator', 'Terminator softening', 0, 0.3, 0.005, 'Softens the day-to-night line.'),
      live('gas.optics.relief', 'Cloud relief', 0, 3, 0.05, 'Strength of the cloud-top shadows.', X),
      live('gas.optics.ambient', 'Ambient light', 0, 0.01, 0.0002, 'Light reaching the unlit cloud tops.'),
      live('gas.clouds.upper', 'Upper cloud opacity', 0, 2, 0.02, 'Opacity of the thin high cloud shell.', X),
      color('live')('gas.clouds.color', 'Upper cloud colour', 'Linear colour of the high cloud shell.'),
      live('gas.clouds.height', 'Upper cloud height', 0.002, 0.015, 0.0005, 'Altitude of the high cloud shell.'),
      live('gas.clouds.drift', 'Cloud drift', 0, 0.01, 0.0002, 'Rotation of the high cloud shell.'),
      live('gas.render.saturation', 'Saturation', 0, 2, 0.02, 'Colour saturation of the final grade.', X),
      live('gas.render.contrast', 'Contrast', 0.5, 1.6, 0.02, 'Contrast of the final grade.', X),
      live('gas.render.brightness', 'Brightness', 0.5, 1.5, 0.02, 'Brightness of the final grade.', X),
      live('gas.render.detail', 'Close-up detail', 0, 2, 0.05, 'Extra cloud synthesis when zoomed in.', X),
      live('gas.render.fineBands', 'Fine band strength', 0, 1.5, 0.02, 'Extra concentric striping at close range.', X),
    ];
    const heat = [
      select('rebuild')('gas.thermal.mode', 'Heat model', [[0, 'None'], [1, 'Warm glow'], [2, 'Tidally locked inferno']], 'Which glow shader the renderer compiles.'),
      live('gas.thermal.intensity', 'Thermal glow', 0, 3, 0.05, 'Brightness of the light coming from deep inside.', { when: heatOn, format: 'x' }),
      live('gas.thermal.dayT', 'Dayside temperature', 800, 3400, 10, 'Temperature of the glowing dayside in kelvin.', { when: heatOn }),
      live('gas.thermal.nightT', 'Nightside temperature', 400, 1600, 10, 'Temperature of the faintly glowing night in kelvin.', { when: heatOn }),
      color('live')('gas.thermal.tint', 'Heat tint', 'Linear tint over the thermal emission.', { when: heatOn }),
      live('gas.thermal.cloudT', 'Cloud cut-off temperature', 900, 2400, 10, 'Clouds condense below this temperature.', { when: heat2 }),
      live('gas.thermal.offset', 'Hotspot shift', -1.5, 1.5, 0.01, 'Moves the hottest point east or west of the substellar point.', { when: heat2 }),
      live('gas.thermal.shift', 'Heat ramp shift', -0.4, 0.4, 0.01, 'Slides the colour of the glow along the heat ramp.', { when: heat2, def: 0 }),
      live('gas.thermal.cloudMix', 'Silicate cloud cover', 0, 1, 0.02, 'How much of the hot deck is covered by cloud.', { when: heat2, format: 'pct' }),
      color('live')('gas.thermal.cloudColor', 'Silicate cloud colour', 'Linear colour of the hot cloud deck.', { when: heat2 }),
    ];
    const rings = [
      toggle('live')('gas.rings.enabled', 'Rings', 'Turns the ring system on or off.'),
      select('live')('gas.rings.style', 'Ring profile', ringStyles, 'Radial structure of the rings.', { when: ringsOn }),
      seed('live')('gas.rings.seed', 'Ring seed', 'Rerolls the radial ring pattern.', { when: ringsOn }),
      live('gas.rings.opacity', 'Ring density', 0, 1, 0.01, 'How opaque the rings are.', { when: ringsOn, format: 'pct' }),
      live('gas.rings.inner', 'Inner edge', 1.05, 2, 0.01, 'Inner radius in planet radii.', { when: ringsOn }),
      live('gas.rings.outer', 'Outer edge', 1.5, 3.5, 0.02, 'Outer radius in planet radii.', { when: ringsOn }),
      color('live')('gas.rings.tint', 'Ring colour', 'Linear colour of the ring particles.', { when: ringsOn }),
      color('live')('gas.rings.tint2', 'Ring shade colour', 'Linear colour of the dusty ring lanes.', { when: ringsOn }),
      live('gas.rings.brightness', 'Ring brightness', 0, 2, 0.02, 'Brightness of the ring particles.', { when: ringsOn, format: 'x' }),
      toggle('live')('gas.moons.visible', 'Moons', 'Draws the orbiting moons and their shadows.', { when: (s) => !!s.gas?.moons?.list?.length }),
    ];
    return [
      { id: 'gas-shape', title: 'Shape and spin', order: 18, controls: shape },
      { id: 'gas-jets', title: 'Jets and turbulence', order: 24, controls: jets },
      { id: 'gas-bands', title: 'Bands and cloud structure', order: 28, controls: bands },
      { id: 'gas-weather', title: 'Aurora and lightning', order: 38, controls: weather },
      { id: 'gas-atmosphere', title: 'Atmosphere and colour', order: 46, controls: atmosphere },
      { id: 'gas-heat', title: 'Thermal glow', order: 58, controls: heat },
      { id: 'gas-rings', title: 'Rings and moons', order: 70, controls: rings },
    ];
  });

  // Nine gas types: each signature leads with the knobs the preset actually uses to make that world.
  CT.register('type:gas-giant', () => [{
    id: 'signature', controls: [
      live('gas.render.fineBands', 'Jovian band detail', 0, 1.5, 0.02, 'Fine belts versus broad Jupiter-like bands.', X),
      rebuild('gas.look.contrast', 'Belt contrast', 0, 1.6, 0.02, 'How dark the chromophore belts are.', X),
      rebuild('gas.flow.turbulence', 'Belt turbulence', 0, 2, 0.05, 'Churn of the belts around the Great Spot.', X),
      rebuild('gas.flow.stormScale', 'Spot size', 0.4, 1.8, 0.05, 'Scales the Great Red Spot and its pearls.', X),
      rebuild('gas.look.popups', 'White ovals', 0, 1, 0.02, 'How many bright ovals break the zones.', PCT),
      live('gas.optics.hazeTau', 'Ammonia haze', 0, 0.4, 0.005, 'High ammonia haze over the belts.'),
      live('gas.aurora.intensity', 'Polar aurora', 0, 3, 0.05, 'Brightness of the polar curtains.', X),
      toggle('live')('gas.rings.enabled', 'Rings', 'Turns the faint dusty rings on.'),
      live('gas.rings.opacity', 'Ring dust', 0, 1, 0.01, 'Opacity of the thin rings.', { when: (s) => !!s.gas?.rings?.enabled, format: 'pct' }),
      live('display.axialTilt', 'Axial tilt', -1.5, 1.5, 0.01, 'Leans the rotation axis in the frame.', { when: (s) => !s.display?.tidallyLocked }),
    ],
  }]);

  CT.register('type:cold-gas-giant', () => [{
    id: 'signature', controls: [
      live('gas.render.fineBands', 'Saturnian fine bands', 0, 1.5, 0.02, 'The many narrow rings of cloud in Saturn-like belts.', X),
      rebuild('gas.flow.hexagon', 'Polar hexagon', 0, 1, 0.02, 'Turns the north polar vortex into a hexagon.', PCT),
      rebuild('gas.flow.hexLat', 'Hexagon latitude', 65, 85, 1, 'Latitude of the polar hexagon.', DEG),
      rebuild('gas.flattening', 'Oblateness', 0, 0.15, 0.002, 'How strongly Saturn is squashed.', X),
      live('gas.optics.hazeTau', 'Golden haze', 0, 0.4, 0.005, 'Thick photochemical haze that softens the bands.'),
      rebuild('gas.look.cells', 'Convective cells', 0, 1, 0.02, 'Bright tufts breaking through the zones.', PCT),
      toggle('live')('gas.rings.enabled', 'Ring system', 'Turns on the great ring system.'),
      live('gas.rings.opacity', 'Ring opacity', 0, 1, 0.01, 'Density of the rings.', { when: (s) => !!s.gas?.rings?.enabled, format: 'pct' }),
      live('gas.aurora.intensity', 'Polar aurora', 0, 3, 0.05, 'Subtle Saturnian aurora.', X),
      live('display.axialTilt', 'Axial tilt', -1.5, 1.5, 0.01, 'Leans the ring plane in the frame.', { when: (s) => !s.display?.tidallyLocked }),
    ],
  }]);

  CT.register('type:temperate-gas-giant', () => [{
    id: 'signature', controls: [
      rebuild('gas.look.cells', 'Water-cloud cells', 0, 1, 0.02, 'Bright convective towers in the white zones.', PCT),
      rebuild('gas.look.popups', 'Thunderheads', 0, 1, 0.02, 'Tall cloud tops punching through the deck.', PCT),
      rebuild('gas.cirrus.amount', 'High cirrus', 0, 1.5, 0.05, 'Thin haze above the water-cloud deck.', X),
      live('gas.clouds.upper', 'Upper cloud deck', 0, 2, 0.02, 'Opacity of the bright upper clouds.', X),
      color('live')('gas.optics.absorb', 'Absorption (RGB)', 'Linear absorption; the water deck scatters strongly.', { def: [0, 0, 0] }),
      live('gas.optics.rayleigh', 'Blue scattering', 0, 3, 0.05, 'Blue cast of the deep atmosphere.', X),
      live('gas.aurora.intensity', 'Aurora', 0, 3, 0.05, 'Polar light show.', X),
      live('gas.lightning.rate', 'Storm lightning', 0, 2.5, 0.05, 'Flashes in the hurricane towers.', { ...X, when: nightLightning }),
      rebuild('gas.flow.travel', 'Jet travel', 0.2, 1.4, 0.02, 'How far the water clouds drift.', X),
      live('gas.animation.speed', 'Wind speed', 0, 5, 0.05, 'Animation speed of the cloud flow.', X),
    ],
  }]);

  CT.register('type:ice-giant', () => [{
    id: 'signature', controls: [
      live('display.axialTilt', 'Uranus-like tilt', -1.5, 1.5, 0.01, 'Rolls the ice giant almost onto its side.', { when: (s) => !s.display?.tidallyLocked }),
      color('live')('gas.optics.absorb', 'Methane absorption (RGB)', 'Linear absorption that makes the world deep blue.', { def: [0.3, 0.075, 0.012] }),
      live('gas.optics.haze', 'Methane haze', 0, 3, 0.05, 'Pale haze above the methane deck.', X),
      live('gas.clouds.upper', 'Upper cloud opacity', 0, 2, 0.02, 'Opacity of the high methane clouds.', X),
      rebuild('gas.cirrus.amount', 'Bright cirrus', 0, 1.5, 0.05, 'High methane-ice streaks.', X),
      live('gas.render.fineBands', 'Subtle banding', 0, 1.5, 0.02, 'How visible the faint belts are.', X),
      rebuild('gas.look.edge', 'Band edges', 0, 2.5, 0.05, 'Crispness of the band boundaries.', X),
      rebuild('gas.look.streak', 'Jet streaks', 0, 2.5, 0.05, 'Supersonic jet streams drawn into streaks.', X),
      toggle('live')('gas.rings.enabled', 'Narrow rings', 'Turns on the thin dark rings.'),
      live('gas.rings.opacity', 'Ring opacity', 0, 1, 0.01, 'Density of the narrow rings.', { when: (s) => !!s.gas?.rings?.enabled, format: 'pct' }),
      rebuild('gas.flow.meander', 'Jet meander', 0, 0.08, 0.002, 'Wobble of the high-speed jets.'),
    ],
  }]);

  CT.register('type:hot-gas-giant', () => [{
    id: 'signature', controls: [
      // mode 1 ignores offset/cloudT and the one-option model select offers no choice; the shared
      // heat group supplies the real three-way model select and keeps those two gated on mode 2
      live('gas.thermal.intensity', 'Thermal glow', 0, 3, 0.05, 'Heat leaking through the cloud gaps.', { ...X, when: thermalOn }),
      live('gas.thermal.dayT', 'Dayside temperature', 800, 3400, 10, 'Glow temperature in kelvin.', { when: thermalOn }),
      live('gas.tidalStretch', 'Tidal stretch', 0, 0.08, 0.002, 'Pulls the world out toward its star.', { when: (s) => !!s.display?.tidallyLocked }),
      toggle('live')('display.tidallyLocked', 'Tidally locked', 'Keeps the same hemisphere facing the star.'),
      rebuild('gas.flow.wave', 'Shear waves', 0, 0.06, 0.002, 'Standing waves in the violent jets.'),
      live('gas.optics.terminator', 'Soft terminator', 0, 0.3, 0.005, 'Blurs the day-night boundary.'),
      live('gas.animation.speed', 'Wind speed', 0, 5, 0.05, 'Speed of the super-rotating winds.', X),
      color('live')('gas.clouds.color', 'Cloud colour', 'Linear colour of the sulphide cloud deck.'),
    ],
  }]);

  CT.register('type:hot-jupiter', () => [{
    id: 'signature', controls: [
      live('gas.thermal.intensity', 'Dayside incandescence', 0, 3, 0.05, 'Heat of the glowing dayside.', { ...X, when: thermalOn }),
      live('gas.thermal.dayT', 'Dayside temperature', 800, 3400, 10, 'Temperature of the hot spot in kelvin.', { when: thermalOn }),
      live('gas.thermal.offset', 'Hotspot shift', -1.5, 1.5, 0.01, 'Moves the hotspot east of the substellar point.', { when: thermal2 }),
      live('gas.thermal.shift', 'Heat colour shift', -0.4, 0.4, 0.01, 'Slides the glow from crimson toward amber.', { def: 0, when: thermal2 }),
      color('live')('gas.thermal.cloudColor', 'Silicate cloud colour', 'Linear colour of the silicate rain clouds.', { when: thermal2 }),
      color('live')('gas.thermal.tint', 'Heat tint', 'Linear tint over the incandescence.', { when: thermalOn }),
      live('gas.tidalStretch', 'Tidal stretch', 0, 0.08, 0.002, 'Teardrop distortion toward the star.', { when: (s) => !!s.display?.tidallyLocked }),
      toggle('live')('display.tidallyLocked', 'Tidally locked', 'One face always toward the star.'),
      rebuild('gas.flow.wave', 'Eastward jet waves', 0, 0.06, 0.002, 'Waves carrying heat around the equator.'),
      live('gas.optics.terminator', 'Red haze at dusk', 0, 0.3, 0.005, 'Softens the crimson haze across the terminator.'),
      live('gas.animation.speed', 'Wind speed', 0, 5, 0.05, 'Speed of the supersonic jet.', X),
    ],
  }]);

  CT.register('type:gas-methane', () => [{
    id: 'signature', controls: [
      color('live')('gas.optics.absorb', 'Methane absorption (RGB)', 'Linear absorption behind the turquoise colour.', { def: [0.26, 0.05, 0.03] }),
      color('live')('gas.optics.hazeColor', 'Haze colour', 'Linear tint of the methane haze.'),
      live('gas.clouds.upper', 'Methane cloud cover', 0, 2, 0.02, 'Opacity of the bright methane-ice clouds.', X),
      rebuild('gas.cirrus.amount', 'Ice streaks', 0, 1.5, 0.05, 'Bright cirrus above the belts.', X),
      live('gas.aurora.intensity', 'Aurora', 0, 3, 0.05, 'Blue-violet polar aurora.', X),
      live('gas.lightning.rate', 'Lightning', 0, 2.5, 0.05, 'Flashes in the teal belts.', { ...X, when: nightLightning }),
      rebuild('gas.look.streak', 'Cloud streaks', 0, 2.5, 0.05, 'Long streaks along the methane jets.', X),
      rebuild('gas.flow.travel', 'Jet travel', 0.2, 1.4, 0.02, 'Drift of the cloud bands.', X),
      toggle('live')('gas.rings.enabled', 'Rings', 'Turns on the rings of this world.'),
      color('rebuild')('gas.look.cellColor', 'Cell colour', 'Linear colour of the bright methane cells.'),
    ],
  }]);

  CT.register('type:gas-hydrogen', () => [{
    id: 'signature', controls: [
      rebuild('gas.flattening', 'Colossal oblateness', 0, 0.15, 0.002, 'Strong flattening of this huge world.', X),
      rebuild('gas.tiltX', 'Spin-axis lean', -0.5, 0.5, 0.01, 'Tips the axis toward the viewer.'),
      live('gas.optics.rayleigh', 'Deep blue scattering', 0, 3, 0.05, 'Rayleigh scattering through metallic hydrogen.', X),
      live('gas.aurora.intensity', 'Immense aurora', 0, 3, 0.05, 'Bright auroral crowns.', { random: [1.6, 2.5], format: 'x' }),
      toggle('live')('gas.aurora.double', 'Double oval', 'Adds the second auroral ring.'),
      live('gas.lightning.rate', 'Constant lightning', 0, 2.5, 0.05, 'Almost continuous flashes.', { random: [1, 2], format: 'x', when: nightLightning }),
      rebuild('gas.flow.travel', 'Jet drift', 0.2, 1.4, 0.02, 'Drift along the narrow jets.', X),
      live('gas.animation.speed', 'Wind speed', 0, 5, 0.05, 'Speed of the many narrow jets.', X),
      toggle('live')('gas.rings.enabled', 'Rings', 'Turns on the broad rings.'),
    ],
  }]);

  CT.register('type:gas-helium', () => [{
    id: 'signature', controls: [
      rebuild('gas.look.edge', 'Pearl band edges', 0, 2.5, 0.05, 'Soft marbling between bands.', X),
      live('gas.optics.hazeTau', 'Luminous haze', 0, 0.4, 0.005, 'Bright haze that gives the pearl look.'),
      color('live')('gas.optics.hazeColor', 'Haze colour', 'Linear tint of the luminous haze.'),
      live('gas.clouds.upper', 'Upper cloud opacity', 0, 2, 0.02, 'Opacity of the pale cloud shell.', X),
      rebuild('gas.cirrus.amount', 'High cirrus', 0, 1.5, 0.05, 'Fine bright cirrus above the deck.', X),
      rebuild('gas.look.polarBlend', 'Polar blending', 0, 1, 0.02, 'How far the pale poles reach.', PCT),
      rebuild('gas.look.filament', 'Marble filaments', 0, 2.5, 0.05, 'Fine threads in the pale marbling.', X),
      live('gas.render.contrast', 'Pearl contrast', 0.5, 1.6, 0.02, 'Contrast of the final grade.', X),
      rebuild('gas.flow.travel', 'Slow drift', 0.2, 1.4, 0.02, 'Slow drift of the soft ribbons.', X),
      toggle('live')('gas.rings.enabled', 'Rings', 'Turns on the pearl-coloured rings.'),
    ],
  }]);

  // --------------------------------------------------------------------------------- ring world
  CT.register('ringworld', () => {
    const PAL_KEYS = ['deep', 'ocean', 'shallow', 'beach', 'sand', 'sandRed', 'gravel', 'steppe', 'savanna', 'grass', 'forest', 'rainforest', 'taiga', 'tundra', 'rock', 'rockDark', 'snow', 'wetland', 'river', 'urban'];
    const biomes = WS.gen.megaA?.BIOMES?.temperate || {};
    return [
      { id: 'rw-structure', title: 'Ring structure', order: 20, controls: [
        rebuild('ring.width', 'Ring width', 0.1, 0.3, 0.005, 'Circumference of the habitable band.'),
        live('ring.wallHeight', 'Rim wall height', 0.02, 0.06, 0.001, 'Height of the retaining walls.'),
        rebuild('ring.wallThickness', 'Wall thickness', 0.002, 0.015, 0.0005, 'Thickness of the rim walls.'),
        rebuild('ring.hullThickness', 'Floor thickness', 0.003, 0.02, 0.0005, 'Thickness of the ring floor.'),
        rebuild('ring.terrainScale', 'Terrain height scale', 0.001, 0.008, 0.0002, 'How tall the inner landscape is.'),
        live('hull.ribs', 'Hull ribs', 24, 140, 2, 'Number of ribs around the rim.', INT),
        live('hull.ribWidth', 'Rib width', 0.002, 0.02, 0.0005, 'Width of each rib.'),
        live('hull.ribHeight', 'Rib height', 0.001, 0.015, 0.0005, 'How far the ribs stand proud.'),
      ] },
      { id: 'rw-surface', title: 'Inner surface and climate', order: 28, controls: [
        rebuild('terrain.oceanCoverage', 'Ocean coverage', 0.05, 0.9, 0.01, 'Share of the floor covered by water.', PCT),
        rebuild('terrain.continentFreq', 'Continent frequency', 4, 20, 0.5, 'How broken up the land is.'),
        rebuild('terrain.mountains', 'Mountain relief', 0, 1.8, 0.05, 'Height of the uplands.', X),
        rebuild('terrain.spill', 'Spill mountains', 0, 1.6, 0.05, 'Rugged terrain where the sea spills over.', X),
        rebuild('terrain.warp', 'Coast warp', 0, 1.5, 0.05, 'How much the coastlines meander.', X),
        rebuild('terrain.greatOcean', 'Great ocean bias', 0, 1, 0.02, 'Tendency toward one broad ocean.', PCT),
        rebuild('terrain.hills', 'Hills', 0, 2, 0.05, 'Small-scale relief of the land.', X),
        rebuild('terrain.islands', 'Islands', 0, 1, 0.02, 'Abundance of offshore islands.', PCT),
        rebuild('terrain.rivers', 'Rivers', 0, 2, 0.05, 'Density of river channels.', X),
        toggle('rebuild')('terrain.lakes', 'Lakes', 'Scatters inland lakes over the land.'),
        rebuild('climate.temperature', 'Temperature', 0, 1, 0.01, 'Warmth of the inner surface.', PCT),
        rebuild('climate.moisture', 'Moisture', 0.1, 0.85, 0.01, 'Humidity available to the land.', PCT),
        rebuild('climate.desert', 'Deserts', 0, 1, 0.02, 'How much dry country spreads.', PCT),
      ] },
      { id: 'rw-sky', title: 'Sky and weather', order: 40, controls: [
        live('clouds.coverage', 'Cloud cover', 0, 0.85, 0.01, 'Fraction of the sky with clouds.', PCT),
        live('clouds.speed', 'Cloud drift', 0, 0.006, 0.0002, 'Speed at which weather crosses the floor.'),
        rebuild('clouds.storms', 'Storm systems', 0, 4, 1, 'Number of large spiral storms.', INT),
        live('atmosphere.density', 'Air density', 0, 2.5, 0.05, 'Density of the inner atmosphere.', X),
        live('atmosphere.scaleHeight', 'Scale height', 0.001, 0.01, 0.0002, 'How high the air reaches.'),
        color('live')('atmosphere.rayleigh', 'Rayleigh scattering (RGB)', 'Linear RGB scattering coefficients of the air.'),
        live('atmosphere.mie', 'Mie scattering', 0, 0.08, 0.001, 'Haze scattering in the lower air.'),
        live('atmosphere.multiScatter', 'Multiple scattering', 0, 0.5, 0.01, 'Soft fill light in the air.', PCT),
        live('atmosphere.cloudAlt', 'Cloud altitude', 0.002, 0.015, 0.0005, 'Height of the cloud layer.'),
        live('atmosphere.cirrusAlt', 'Cirrus altitude', 0.004, 0.02, 0.0005, 'Height of the high cirrus.'),
      ] },
      { id: 'rw-star', title: 'Central star and shadow squares', order: 46, controls: [
        live('starBody.radius', 'Star size', 0.035, 0.12, 0.002, 'Apparent radius of the central star.'),
        live('starBody.intensity', 'Star intensity', 1, 15, 0.1, 'Brightness of the central star.', X),
        live('starBody.corona', 'Corona', 0, 2.5, 0.05, 'Glow around the central star.', X),
        live('star.temperature', 'Star temperature', 3200, 7800, 50, 'Colour temperature of the central star in kelvin.'),
        live('shadows.count', 'Shadow squares', 0, 30, 1, 'Number of orbiting shade panels.', INT),
        live('shadows.radius', 'Square radius', 0.2, 0.6, 0.01, 'Orbital radius of the shade panels.'),
        live('shadows.size', 'Night fraction', 0.05, 0.7, 0.01, 'How much of each orbit is shaded.', PCT),
        live('shadows.speed', 'Shadow speed', -0.05, 0.05, 0.001, 'Orbital speed of the shades; negative reverses them.'),
        live('shadows.phase', 'Shadow phase', -180, 180, 1, 'Where the shades start in their orbit.', DEG),
        live('shadows.height', 'Shadow altitude', 0.03, 0.2, 0.002, 'Height of the shade panels above the floor.'),
        live('shadows.damage', 'Missing squares', 0, 0.8, 0.01, 'Fraction of shades lost or damaged.', PCT),
      ] },
      { id: 'rw-lights', title: 'City lights and hull', order: 54, controls: [
        rebuild('lights.cityAmount', 'Settlement density', 0, 1.6, 0.05, 'How much of the floor is built up.', X),
        live('lights.cities', 'City lights', 0, 3, 0.05, 'Brightness of the settlements at night.', X),
        live('lights.hull', 'Hull lights', 0, 3, 0.05, 'Brightness of the structural lighting.', X),
        color('rebuild')('lights.colorA', 'City lamp colour', 'Linear colour of the main city lamps.'),
        color('rebuild')('lights.colorB', 'Accent lamp colour', 'Linear colour of the secondary lamps.'),
        color('live')('hull.color', 'Hull colour', 'Linear colour of the hull plating.'),
        color('live')('hull.accent', 'Hull accent', 'Linear accent colour of the hull.'),
        color('live')('hull.wall', 'Wall colour', 'Linear colour of the rim walls.'),
        color('live')('hull.light', 'Wall light colour', 'Linear colour of the wall lighting.'),
      ] },
      { id: 'rw-palette', title: 'Surface palette', order: 62, controls: PAL_KEYS.map((k) =>
        color('rebuild')('palette.' + k, title(k) + ' colour', 'Linear albedo of this surface material.', { def: hex(biomes[k] || '#808080') })) },
      { id: 'rw-view', title: 'View and orientation', order: 70, controls: [
        live('view.shift', 'Landing site', -180, 180, 1, 'Slides the ground-level landing site around the ring.', DEG),
        live('display.tiltZ', 'Ring tilt', -0.8, 0.8, 0.01, 'Tips the ring plane about the view axis.'),
        live('display.tiltX', 'Ring pitch', -0.5, 0.5, 0.01, 'Tips the near edge of the ring.'),
        live('display.spin', 'Spin phase', 0, 6.28, 0.01, 'Starting rotation of the band.'),
        live('display.rotationSpeed', 'Rotation speed', 0, 0.04, 0.001, 'Speed at which the band turns.'),
      ] },
    ];
  });

  CT.register('type:ring-world', () => [{
    id: 'signature', controls: [
      rebuild('ring.width', 'Habitable band width', 0.1, 0.3, 0.005, 'Width of the living surface.'),
      live('ring.wallHeight', 'Rim walls', 0.02, 0.06, 0.001, 'Height of the walls that hold the air in.'),
      rebuild('terrain.oceanCoverage', 'Ocean coverage', 0.05, 0.9, 0.01, 'How much of the floor is sea.', PCT),
      rebuild('terrain.mountains', 'Mountain relief', 0, 1.8, 0.05, 'Height of the land.', X),
      rebuild('climate.temperature', 'Climate warmth', 0, 1, 0.01, 'Warmth of the inner surface.', PCT),
      live('clouds.coverage', 'Cloud cover', 0, 0.85, 0.01, 'How cloudy the sky is.', PCT),
      live('atmosphere.density', 'Air density', 0, 2.5, 0.05, 'Thickness of the air.', X),
      live('shadows.count', 'Shadow squares', 0, 30, 1, 'Number of orbiting sun shades.', INT),
      live('shadows.size', 'Night fraction', 0.05, 0.7, 0.01, 'Share of the orbit spent in shade.', PCT),
      live('shadows.damage', 'Damaged squares', 0, 0.8, 0.01, 'Fraction of shades missing.', PCT),
      live('lights.cities', 'City lights', 0, 3, 0.05, 'Brightness of settlements.', X),
      live('view.shift', 'Landing site', -180, 180, 1, 'Where the ground view is placed.', DEG),
    ],
  }]);

  // -------------------------------------------------------------------------------- noetic loom
  CT.register('loom', () => [
    { id: 'loom-core', title: 'Neural core', order: 20, controls: [
      live('loom.coreIntensity', 'Core luminosity', 0.2, 2.5, 0.05, 'Brightness of the thinking core.', X),
      live('loom.activity', 'Neural activity', 0, 2.5, 0.05, 'Rate of firing across the cortex.', X),
      live('loom.pulseRate', 'Thought tempo', 0.2, 3, 0.05, 'Speed of the pulses of light.', X),
      live('loom.shafts', 'Light shafts', 0, 2.5, 0.05, 'Strength of the beams rising from the core.', X),
      live('loom.coreYaw', 'Core orientation', 0, 6.28, 0.01, 'Starting spin of the central brain.'),
    ] },
    { id: 'loom-structure', title: 'Rings and structure', order: 28, controls: [
      rebuild('loom.rings.count', 'Gimbal rings', 3, 5, 1, 'How many concentric rings carry the minds.', INT),
      live('loom.rings.speed', 'Ring rotation', 0, 5, 0.1, 'Speed of the gimbals.', X),
      rebuild('loom.pods', 'Mind-pod density', 0.2, 1.5, 0.1, 'Pods attached to each ring.', X),
      rebuild('loom.dendrites', 'Dendrite density', 0, 2, 0.1, 'Threads trailing between the rings.', X),
      toggle('rebuild')('loom.styli', 'Writing styli', 'Shows the fine styli writing on the core.'),
      live('loom.lightsIntensity', 'Window lights', 0, 3, 0.05, 'Brightness of the structure windows.', X),
      live('loom.traffic', 'Shuttle traffic', 0, 1, 0.05, 'How many shuttles fly the lanes.', PCT),
    ] },
    { id: 'loom-palette', title: 'Colours and hull', order: 40, controls: [
      color('live')('loom.colors.core', 'Cortex colour', 'Linear glow colour of the core.'),
      color('live')('loom.colors.accent', 'Accent colour', 'Linear colour of the second firing pattern.'),
      color('live')('loom.colors.fibre', 'Fibre colour', 'Linear colour of the deep white matter.'),
      color('rebuild')('loom.colors.synapse', 'Synapse colour', 'Linear colour of firing synapses.'),
      color('rebuild')('loom.colors.window', 'Window colour', 'Linear colour of the lit windows.'),
      color('rebuild')('loom.colors.heart', 'Heart colour', 'Linear colour of the central reliquary.'),
      select('rebuild')('loom.hull.theme', 'Hull theme', [['graphite', 'Graphite'], ['obsidian', 'Obsidian'], ['pearl', 'Pearl'], ['bronze', 'Bronze']], 'Base metal palette of the machine.'),
      color('live')('loom.hull.dark', 'Hull shadow', 'Linear dark colour of the plating.'),
      color('live')('loom.hull.light', 'Hull highlight', 'Linear light colour of the plating.'),
      color('live')('loom.hull.gold', 'Hull trim', 'Linear colour of the gold trim.'),
    ] },
    { id: 'loom-backdrop', title: 'Backdrop world', order: 52, controls: [
      select('live')('loom.planet.type', 'Backdrop type', [['gas', 'Gas giant'], ['jade', 'Jade'], ['azure', 'Azure'], ['rust', 'Rust'], ['rime', 'Rime']], 'Which kind of world hangs behind the loom.'),
      live('loom.planet.angular', 'Backdrop size', 0, 28, 0.5, 'Angular size of the backdrop world in degrees.', DEG),
      live('loom.planet.distance', 'Backdrop distance', 30, 160, 5, 'How far away the backdrop sits.'),
      toggle('live')('loom.planet.rings', 'Backdrop rings', 'Shows rings around the backdrop world.'),
      live('loom.planet.ringTilt', 'Ring tilt', 0, 1.2, 0.02, 'Tilt of the backdrop rings.'),
      live('loom.planet.ringRoll', 'Ring roll', -1.5, 1.5, 0.02, 'Roll of the backdrop rings on screen.'),
      seed('live')('loom.planet.seed', 'Backdrop seed', 'Rerolls the backdrop world detail.'),
      color('live')('loom.planet.atmo', 'Backdrop air glow', 'Linear colour of the backdrop atmosphere.'),
    ] },
  ]);

  CT.register('type:noetic-loom', () => [{
    id: 'signature', controls: [
      live('loom.coreIntensity', 'Cortex luminosity', 0.2, 2.5, 0.05, 'Glow of the living processor.', X),
      live('loom.activity', 'Neural activity', 0, 2.5, 0.05, 'Firing rate of the mind.', X),
      live('loom.pulseRate', 'Thought tempo', 0.2, 3, 0.05, 'Pulse rate of the cortex.', X),
      live('loom.shafts', 'Light shafts', 0, 2.5, 0.05, 'Light rising from the core.', X),
      rebuild('loom.rings.count', 'Gimbal rings', 3, 5, 1, 'Number of mind-bearing rings.', INT),
      live('loom.rings.speed', 'Ring rotation', 0, 5, 0.1, 'Speed of the gimbals.', X),
      rebuild('loom.pods', 'Mind pods', 0.2, 1.5, 0.1, 'Density of the pods.', X),
      rebuild('loom.dendrites', 'Dendrites', 0, 2, 0.1, 'Threads between the rings.', X),
      color('live')('loom.colors.core', 'Cortex colour', 'Linear colour of the core glow.'),
      color('rebuild')('loom.colors.synapse', 'Synapse colour', 'Linear colour of firing synapses.'),
      live('loom.planet.angular', 'Backdrop world size', 0, 28, 0.5, 'Angular size of the world behind.', DEG),
    ],
  }]);

  // ------------------------------------------------------------------------------------ dyson swarm
  CT.register('dyson', () => [
    { id: 'dyson-swarm', title: 'Swarm geometry', order: 20, controls: [
      select('rebuild')('dyson.style', 'Swarm layout', [['orbital', 'Orbital shells'], ['cage', 'Woven cage'], ['disk', 'Flat disk'], ['nascent', 'Half built'], ['shell', 'Closed shell'], ['broken', 'Broken swarm'], ['polar', 'Polar rings']], 'Overall arrangement of the collector shells.'),
      rebuild('dyson.collectors', 'Collector count', 6000, 160000, 1000, 'Total number of mirrors in the swarm.', INT),
      rebuild('dyson.habitats', 'Habitats', 0, 400, 5, 'Number of habitat stations.', INT),
      rebuild('dyson.hubs', 'Hub collectors', 0, 32, 1, 'Relay hubs that gather the power.', INT),
    ] },
    { id: 'dyson-motion', title: 'Motion and effects', order: 32, controls: [
      live('dyson.speed', 'Orbital speed', 0, 6, 0.1, 'How fast the shells orbit.', X),
      live('dyson.beams', 'Power beams', 0, 3, 0.05, 'Strength of the beams between stations.', X),
      live('dyson.glints', 'Mirror flashes', 0, 3, 0.05, 'Frequency of mirror glints.', X),
      live('dyson.dust', 'Dust shafts', 0, 3, 0.05, 'Strength of the shadows between shells.', X),
    ] },
    { id: 'dyson-star', title: 'Central star', order: 40, controls: [
      live('star.temperature', 'Star temperature', 3200, 7800, 50, 'Colour temperature of the star in kelvin.'),
      rebuild('dyson.activity', 'Sunspot activity', 0, 1.8, 0.05, 'How mottled the stellar surface is.', X),
      live('dyson.corona', 'Corona', 0, 2.5, 0.05, 'Glow around the star.', X),
      live('dyson.prominences', 'Prominences', 0, 2.5, 0.05, 'Arching flames off the surface.', X),
      live('dyson.starPower', 'Star brightness', 0.4, 2, 0.05, 'Overall output of the star.', X),
    ] },
    { id: 'dyson-palette', title: 'Collector palette', order: 54, controls: [
      color('live')('dyson.mirror', 'Mirror colour', 'Linear colour of the reflective faces.'),
      color('live')('dyson.frame', 'Frame colour', 'Linear colour of the panel frames.'),
      color('live')('dyson.back', 'Backing colour', 'Linear colour of the shaded backs.'),
      color('live')('dyson.radiator', 'Radiator colour', 'Linear colour of the hot radiators.'),
      color('rebuild')('dyson.beamColor', 'Beam colour', 'Linear colour of the power beams.'),
    ] },
  ]);

  CT.register('type:dyson-swarm', () => [{
    id: 'signature', controls: [
      select('rebuild')('dyson.style', 'Swarm arrangement', [['orbital', 'Orbital shells'], ['cage', 'Woven cage'], ['disk', 'Flat disk'], ['nascent', 'Half built'], ['shell', 'Closed shell'], ['broken', 'Broken swarm'], ['polar', 'Polar rings']], 'Sets the whole shell layout.'),
      rebuild('dyson.collectors', 'Mirror count', 6000, 160000, 1000, 'How dense the swarm is.', INT),
      rebuild('dyson.habitats', 'Habitat stations', 0, 400, 5, 'Number of inhabited stations.', INT),
      rebuild('dyson.hubs', 'Power hubs', 0, 32, 1, 'Number of collecting hubs.', INT),
      live('dyson.speed', 'Orbital speed', 0, 6, 0.1, 'Speed of the shells.', X),
      live('dyson.beams', 'Power beams', 0, 3, 0.05, 'Visible energy transfer.', X),
      live('dyson.glints', 'Mirror glints', 0, 3, 0.05, 'Flashes off the mirrors.', X),
      live('dyson.dust', 'Dust shafts', 0, 3, 0.05, 'Shadow sheets in the swarm.', X),
      live('star.temperature', 'Star temperature', 3200, 7800, 50, 'Colour of the central star in kelvin.'),
      live('dyson.corona', 'Corona', 0, 2.5, 0.05, 'Stellar corona.', X),
      live('dyson.prominences', 'Prominences', 0, 2.5, 0.05, 'Solar prominences.', X),
      color('live')('dyson.mirror', 'Mirror colour', 'Linear colour of the collector faces.'),
    ],
  }]);

  // ------------------------------------------------------------------------------------ asteroid belt
  CT.register('asteroids', () => {
    const shapes = ['potato', 'shard', 'rubble', 'binary', 'cratered', 'slab', 'ridged', 'lumpy'].map((v) => [v, title(v)]);
    const kinds = [['jovian', 'Banded giant'], ['saturnine', 'Ringed giant'], ['ice', 'Ice giant'], ['rust', 'Hot rust giant'], ['violet', 'Methane giant']];
    return [
      { id: 'ast-belt', title: 'Belt and dust', order: 20, controls: [
        live('belt.density', 'Rock density', 0.1, 1.5, 0.05, 'How many rocks are drawn.', X),
        live('belt.dust', 'Dust haze', 0, 3, 0.05, 'Thickness of the dust sheet.', X),
        color('live')('belt.dustColor', 'Dust colour', 'Linear colour of the dust.'),
        live('belt.veins', 'Ore veins', 0, 1, 0.02, 'Strength of the coloured ore veins.', PCT),
        color('live')('belt.veinColor', 'Ore colour', 'Linear colour of the exposed veins.'),
        live('belt.thickness', 'Dust layer height', 0.8, 6, 0.1, 'Vertical thickness of the dust.'),
        live('belt.width', 'Belt width', 10, 60, 1, 'Radial width of the dust band.'),
        live('belt.hero.spinRate', 'Central rock spin', -0.05, 0.05, 0.001, 'Rotation rate of the hero asteroid.'),
      ] },
      { id: 'ast-hero', title: 'Central rock and materials', order: 28, controls: [
        select('rebuild')('belt.hero.shape', 'Hero shape', shapes, 'Shape of the featured asteroid.'),
        select('rebuild')('belt.hero.material', 'Hero material', [[0, 'Carbonaceous'], [1, 'Silicate'], [2, 'Metallic'], [3, 'Special']], 'Which material slot the hero rock uses.', INT),
        rebuild('belt.hero.brightness', 'Hero brightness', 0.5, 3, 0.05, 'Lifts the hero rock so it reads clearly.', X),
        seed('rebuild')('belt.hero.seed', 'Hero seed', 'Rerolls the hero rock surface.'),
        rebuild('belt.roll', 'Belt roll', -11, 11, 0.5, 'Twists the whole belt about the view axis.'),
        select('rebuild')('belt.mirror', 'Belt side', [[-1, 'Left'], [1, 'Right']], 'Which side the star and set pieces sit on.'),
      ] },
      { id: 'ast-colony', title: 'Mining colony', order: 40, controls: [
        toggle('live')('belt.outposts', 'Mining outposts', 'Builds the surface stations and launch pads.'),
        live('belt.lights', 'Colony lights', 0, 2, 0.05, 'Brightness of the outpost lamps.', X),
        live('belt.activity', 'Ship traffic', 0, 1.5, 0.05, 'How many haulers and shuttles fly.', X),
        color('live')('belt.paint', 'Station paint', 'Linear colour of the outpost structures.'),
        color('live')('belt.lightColor', 'Station lamps', 'Linear colour of the colony lights.'),
      ] },
      { id: 'ast-planet', title: 'Backdrop planet', order: 52, controls: [
        toggle('live')('belt.planet.visible', 'Distant planet', 'Shows the planet behind the belt.'),
        select('live')('belt.planet.kind', 'Planet type', kinds, 'Which family of banded world hangs behind the belt.'),
        live('belt.planet.angularRadius', 'Planet size', 3, 22, 0.5, 'Angular radius in degrees.', DEG),
        live('belt.planet.azimuth', 'Planet bearing', 0, 360, 1, 'Bearing of the planet in the view.', DEG),
        live('belt.planet.elevation', 'Planet height', -40, 40, 0.5, 'Elevation of the planet in the view.', DEG),
        live('belt.planet.tilt', 'Planet axis tilt', -45, 45, 1, 'Tilt of the planet spin axis.', DEG),
        live('belt.planet.bands', 'Band count', 4, 24, 1, 'Number of cloud bands.', INT),
        live('belt.planet.turbulence', 'Storm turbulence', 0, 2, 0.05, 'Strength of the background storms.', X),
        seed('live')('belt.planet.seed', 'Planet seed', 'Rerolls the backdrop planet detail.'),
      ] },
      { id: 'ast-planetlook', title: 'Planet colour and rings', order: 58, controls: [
        color('live')('belt.planet.zone', 'Zone colour', 'Linear colour of the bright bands.'),
        color('live')('belt.planet.belt', 'Belt colour', 'Linear colour of the dark bands.'),
        color('live')('belt.planet.dark', 'Deep belt colour', 'Linear colour of the darkest bands.'),
        color('live')('belt.planet.storm', 'Storm colour', 'Linear colour of the great spot.'),
        color('live')('belt.planet.polar', 'Polar colour', 'Linear colour of the polar caps.'),
        color('live')('belt.planet.haze', 'Haze colour', 'Linear colour of the atmospheric haze.'),
        toggle('live')('belt.planet.ring.enabled', 'Planet rings', 'Shows rings around the backdrop planet.'),
        live('belt.planet.ring.inner', 'Ring inner edge', 1.1, 2, 0.01, 'Inner radius of the backdrop rings.', { when: (s) => !!s.belt?.planet?.ring?.enabled }),
        live('belt.planet.ring.outer', 'Ring outer edge', 1.4, 3, 0.02, 'Outer radius of the backdrop rings.', { when: (s) => !!s.belt?.planet?.ring?.enabled }),
        live('belt.planet.ring.opacity', 'Ring opacity', 0, 1, 0.01, 'Density of the backdrop rings.', { when: (s) => !!s.belt?.planet?.ring?.enabled, format: 'pct' }),
        seed('live')('belt.planet.ring.seed', 'Ring seed', 'Rerolls the backdrop ring pattern.', { when: (s) => !!s.belt?.planet?.ring?.enabled }),
        color('live')('belt.planet.ring.color', 'Ring colour', 'Linear colour of the backdrop rings.', { when: (s) => !!s.belt?.planet?.ring?.enabled }),
      ] },
    ];
  });

  CT.register('type:asteroids', () => [{
    id: 'signature', controls: [
      live('belt.density', 'Rock density', 0.1, 1.5, 0.05, 'How crowded the belt is.', X),
      live('belt.dust', 'Dust haze', 0, 3, 0.05, 'Thickness of the dust clouds.', X),
      color('live')('belt.dustColor', 'Dust colour', 'Linear colour of the dust.'),
      live('belt.thickness', 'Dust layer height', 0.8, 6, 0.1, 'Vertical depth of the belt.'),
      select('rebuild')('belt.hero.shape', 'Central rock shape', [['potato', 'Potato'], ['cratered', 'Cratered'], ['rubble', 'Rubble'], ['binary', 'Binary'], ['slab', 'Slab'], ['shard', 'Shard'], ['ridged', 'Ridged'], ['lumpy', 'Lumpy']], 'Shape of the dominant asteroid.'),
      live('belt.hero.spinRate', 'Rock spin', -0.05, 0.05, 0.001, 'Rotation of the central rock.'),
      toggle('live')('belt.outposts', 'Mining colony', 'Shows the mining outposts.'),
      live('belt.activity', 'Ship traffic', 0, 1.5, 0.05, 'Amount of traffic.', X),
      toggle('live')('belt.planet.visible', 'Distant planet', 'Shows the planet beyond the belt.'),
      live('belt.planet.angularRadius', 'Planet size', 3, 22, 0.5, 'Apparent size of the planet.', DEG),
      toggle('live')('belt.planet.ring.enabled', 'Planet rings', 'Shows rings on the distant planet.'),
    ],
  }]);

  // -------------------------------------------------------------------------------------- broken world
  CT.register('broken', () => [
    { id: 'brk-fracture', title: 'Fracture', order: 20, controls: [
      select('rebuild')('broken.style', 'Failure pattern', [['cleft', 'Great rift'], ['wedge', 'Ejected wedge'], ['sunder', 'Sundered']], 'How the crust came apart.'),
      rebuild('broken.chunks', 'Chunks', 5, 12, 1, 'Number of large fragments.', INT),
      rebuild('broken.splinters', 'Splinters', 0, 8, 1, 'Small shards along the fracture.', INT),
      rebuild('broken.innerRadius', 'Inner shell radius', 0.42, 0.72, 0.02, 'How deep the fracture cuts.'),
      live('broken.separation', 'Separation', 0.35, 1.8, 0.02, 'How far the chunks have drifted apart.', X),
      live('broken.tumble', 'Chunk tilt', 0, 2, 0.05, 'How much the fragments have rotated.', X),
      live('broken.drift', 'Drift speed', 0, 5, 0.1, 'Speed of the slow relative motion.', X),
      live('broken.roughness', 'Fracture roughness', 0.3, 1.6, 0.05, 'Raggedness of the broken edges.', X),
    ] },
    { id: 'brk-core', title: 'Interior and core', order: 32, controls: [
      select('live')('broken.glow', 'Cataclysm colour', [['tectonic', 'Tectonic'], ['frozen', 'Frozen glow'], ['metal', 'Metal core'], ['violet', 'Weapon: violet'], ['cyan', 'Weapon: cyan'], ['green', 'Weapon: green']], 'Colour ramp of the exposed interior.'),
      live('broken.coreIntensity', 'Core brightness', 0.25, 2.2, 0.05, 'How brightly the interior shines.', X),
      live('broken.coreTemperature', 'Core temperature', 1800, 6500, 50, 'Colour temperature of the core in kelvin.'),
      live('broken.coreRadius', 'Core radius', 0.22, 0.44, 0.01, 'Size of the exposed molten core.'),
      live('broken.fissures', 'Surface fissures', 0, 2, 0.05, 'Glowing cracks across the crust.', X),
      live('broken.tendrils', 'Magma tendrils', 0, 1.6, 0.05, 'Streams of molten rock reaching out.', X),
    ] },
    { id: 'brk-debris', title: 'Debris and gas', order: 44, controls: [
      live('broken.debris', 'Rock debris', 0, 1.5, 0.05, 'Number of loose rocks in the gaps.', X),
      live('broken.dust', 'Dust and gas', 0, 2.5, 0.05, 'Clouds rising out of the interior.', X),
      live('broken.embers', 'Embers', 0, 1.6, 0.05, 'Glowing sparks over the fractures.', X),
    ] },
    { id: 'brk-surface', title: 'Former surface', order: 56, controls: [
      select('rebuild')('broken.world', 'Former world', [['terran', 'Temperate'], ['continental', 'Continental'], ['ocean', 'Ocean'], ['jungle', 'Jungle'], ['savannah', 'Savannah'], ['desert', 'Desert'], ['badlands', 'Badlands'], ['arid', 'Arid'], ['tundra', 'Tundra'], ['arctic', 'Arctic']], 'Which terran world the crust was baked from.'),
      seed('rebuild')('broken.worldSeed', 'Surface seed', 'Rerolls the former surface.'),
      live('broken.atmosphere', 'Atmosphere remnant', 0, 2.5, 0.05, 'Haze still clinging to the chunks.', X),
      live('broken.clouds', 'Cloud remnant', 0, 1.5, 0.05, 'Clouds left over from the old world.', X),
    ] },
  ]);

  CT.register('type:broken', () => [{
    id: 'signature', controls: [
      select('rebuild')('broken.style', 'Fracture pattern', [['cleft', 'Great rift'], ['wedge', 'Ejected wedge'], ['sunder', 'Sundered']], 'How the planet was split.'),
      rebuild('broken.chunks', 'Fragment count', 5, 12, 1, 'Number of large pieces.', INT),
      live('broken.separation', 'Fragment separation', 0.35, 1.8, 0.02, 'How far apart the pieces float.', X),
      live('broken.tumble', 'Fragment tilt', 0, 2, 0.05, 'Rotation of the pieces.', X),
      live('broken.roughness', 'Break roughness', 0.3, 1.6, 0.05, 'Jaggedness of the fracture faces.', X),
      select('live')('broken.glow', 'Interior glow', [['tectonic', 'Tectonic'], ['frozen', 'Frozen'], ['metal', 'Metal'], ['violet', 'Violet'], ['cyan', 'Cyan'], ['green', 'Green']], 'Colour of the light from inside.'),
      live('broken.coreIntensity', 'Core brightness', 0.25, 2.2, 0.05, 'Glow of the core.', X),
      live('broken.coreTemperature', 'Core temperature', 1800, 6500, 50, 'Heat colour in kelvin.'),
      live('broken.coreRadius', 'Core size', 0.22, 0.44, 0.01, 'Radius of the molten interior.'),
      live('broken.tendrils', 'Magma tendrils', 0, 1.6, 0.05, 'Flowing molten threads.', X),
      select('rebuild')('broken.world', 'Former crust', [['terran', 'Temperate'], ['continental', 'Continental'], ['ocean', 'Ocean'], ['jungle', 'Jungle'], ['savannah', 'Savannah'], ['desert', 'Desert'], ['badlands', 'Badlands'], ['arid', 'Arid'], ['tundra', 'Tundra'], ['arctic', 'Arctic']], 'The world that was broken.'),
      live('broken.clouds', 'Old cloud cover', 0, 1.5, 0.05, 'Clouds left on the fragments.', X),
    ],
  }]);

  // ------------------------------------------------------------------------------------ shattered world
  CT.register('shattered', () => [
    { id: 'sht-cataclysm', title: 'Cataclysm', order: 20, controls: [
      live('shatter.expansion', 'Expansion', 0.3, 1.8, 0.02, 'How far the fragments have spread.', X),
      live('shatter.tumble', 'Tumbling', 0, 3, 0.05, 'Rotation of the flying fragments.', X),
      live('shatter.debris', 'Shard density', 0, 1.5, 0.05, 'Number of small shards.', X),
      live('shatter.ring', 'Debris ring', 0, 2, 0.05, 'Strength of the settled ring.', X),
      rebuild('shatter.fragments', 'Large fragments', 12, 44, 1, 'How many big pieces were blasted out.', INT),
      select('rebuild')('shatter.pattern', 'Break pattern', [['burst', 'Radial burst'], ['cleave', 'Cleaved in two'], ['jet', 'One-sided jet']], 'How the world was torn apart.'),
      rebuild('shatter.asymmetry', 'Asymmetry', 0.2, 1.4, 0.02, 'How uneven the fracture is.', X),
      seed('rebuild')('shatter.seed', 'Fracture seed', 'Rerolls the fragment layout.'),
    ] },
    { id: 'sht-impact', title: 'Impact geometry', order: 26, controls: [
      rebuild('shatter.impactAzimuth', 'Impact bearing', -180, 180, 1, 'Direction the striking blow came from.', DEG),
      rebuild('shatter.impactElevation', 'Impact elevation', -60, 60, 1, 'Height of the strike above the equator.', DEG),
      rebuild('shatter.ringAzimuth', 'Ring bearing', 0, 360, 1, 'Direction of the settled debris ring.', DEG),
      rebuild('shatter.ringTilt', 'Ring tilt', 0, 45, 1, 'Tilt of the debris ring.', DEG),
    ] },
    { id: 'sht-core', title: 'Exposed core', order: 36, controls: [
      live('shatter.coreIntensity', 'Core brightness', 0.2, 2.5, 0.05, 'Radiance of the exposed centre.', X),
      live('shatter.coreTemperature', 'Core temperature', 2600, 6500, 50, 'Heat colour of the core in kelvin.'),
      live('shatter.cooling', 'Surface cooling', 0, 1, 0.02, 'How fast the broken crust has cooled.', PCT),
    ] },
    { id: 'sht-crust', title: 'Former crust', order: 48, controls: [
      select('rebuild')('shatter.crust', 'Crust type', [['terran', 'Living'], ['desert', 'Desert'], ['ice', 'Frozen'], ['barren', 'Barren'], ['ocean', 'Ocean'], ['volcanic', 'Volcanic']], 'Which world the fragments came from.'),
      rebuild('shatter.seaLevel', 'Sea level', 0, 0.95, 0.01, 'Sea level on the former surface.', PCT),
      rebuild('shatter.iceLatitude', 'Ice cap latitude', 0.2, 1, 0.02, 'How far the ice caps reach from the poles.', PCT),
      rebuild('shatter.cities', 'Ruined cities', 0, 1, 0.02, 'Lights of the former civilisation.', PCT),
      rebuild('shatter.clouds', 'Old clouds', 0, 0.8, 0.02, 'Clouds left on the crust.', PCT),
      color('rebuild')('shatter.colors.ocean', 'Ocean colour', 'Linear colour of the old seas.'),
      color('rebuild')('shatter.colors.shallow', 'Shallow sea colour', 'Linear colour of the shallow seas.'),
      color('rebuild')('shatter.colors.low', 'Lowland colour', 'Linear colour of the lowlands.'),
      color('rebuild')('shatter.colors.high', 'Highland colour', 'Linear colour of the highlands.'),
      color('rebuild')('shatter.colors.rock', 'Rock colour', 'Linear colour of the bare rock.'),
      color('rebuild')('shatter.colors.ice', 'Ice colour', 'Linear colour of the ice caps.'),
    ] },
    { id: 'sht-atmo', title: 'Atmospherics', order: 58, controls: [
      live('shatter.dust', 'Dust and gas', 0, 2.5, 0.05, 'Cloud of dust released by the strike.', X),
      color('live')('shatter.dustColor', 'Dust colour', 'Linear colour of the dust cloud.'),
      live('shatter.embers', 'Embers', 0, 2, 0.05, 'Glowing fragments in the cloud.', X),
      live('shatter.plasma', 'Weapon plasma', 0, 2, 0.05, 'Energy left by the weapon.', X),
      color('live')('shatter.plasmaColor', 'Plasma colour', 'Linear colour of the weapon plasma.'),
    ] },
  ]);

  CT.register('type:shattered', () => [{
    id: 'signature', controls: [
      live('shatter.expansion', 'Debris spread', 0.3, 1.8, 0.02, 'How wide the debris field is.', X),
      live('shatter.tumble', 'Fragment tumble', 0, 3, 0.05, 'Spinning of the pieces.', X),
      live('shatter.debris', 'Shard density', 0, 1.5, 0.05, 'Number of small shards.', X),
      live('shatter.ring', 'Settled ring', 0, 2, 0.05, 'Strength of the debris ring.', X),
      rebuild('shatter.fragments', 'Large fragments', 12, 44, 1, 'How many big fragments remain.', INT),
      select('rebuild')('shatter.pattern', 'Break pattern', [['burst', 'Radial burst'], ['cleave', 'Cleaved in two'], ['jet', 'One-sided jet']], 'How the world came apart.'),
      live('shatter.coreIntensity', 'Core glow', 0.2, 2.5, 0.05, 'Radiance of the exposed core.', X),
      live('shatter.coreTemperature', 'Core temperature', 2600, 6500, 50, 'Heat colour in kelvin.'),
      live('shatter.cooling', 'Cooling', 0, 1, 0.02, 'How cooled the surface is.', PCT),
      live('shatter.dust', 'Dust cloud', 0, 2.5, 0.05, 'Dust released by the impact.', X),
      live('shatter.plasma', 'Weapon plasma', 0, 2, 0.05, 'Residual energy glow.', X),
      select('rebuild')('shatter.crust', 'Former world', [['terran', 'Living'], ['desert', 'Desert'], ['ice', 'Frozen'], ['barren', 'Barren'], ['ocean', 'Ocean'], ['volcanic', 'Volcanic']], 'The crust the pieces came from.'),
    ],
  }]);

  // ----------------------------------------------------------------------------------------- crescent
  CT.register('crescent', () => [
    { id: 'cr-sanctuary', title: 'Sanctuary and phase', order: 20, controls: [
      select('rebuild')('crescent.palette', 'Sanctuary palette', [['aurora', 'Aurora'], ['orchid', 'Orchid'], ['moonlit', 'Moonlit'], ['abyssal', 'Abyssal'], ['verdant', 'Verdigris'], ['amber', 'Amber'], ['rose', 'Deep rose']], 'Colour scheme of the phased sanctuary.'),
      live('crescent.phase', 'Phased matter', 0, 1, 0.01, 'How much of the world is out of phase.', PCT),
      live('crescent.shimmer', 'Phase shimmer', 0, 2.5, 0.05, 'Instability of the phased edge.', X),
      live('crescent.erosion', 'Horn dissolution', 0, 1.4, 0.05, 'How far the crescent tips dissolve.', X),
      live('crescent.lights', 'Interior lights', 0, 2.5, 0.05, 'Light spilling from the sanctuary.', X),
      live('crescent.heart', 'Heart radiance', 0, 2.5, 0.05, 'Brightness of the reliquary heart.', X),
      live('crescent.arcOffset', 'Arc offset', -90, 90, 1, 'Moves the sanctuary arc around the world.', DEG),
      rebuild('crescent.push', 'Plane tilt', -30, 36, 1, 'Tilts the sanctuary plane away from the viewer.', DEG),
      rebuild('crescent.roll', 'Plane roll', -45, 45, 1, 'Rolls the sanctuary plane about its axis.', DEG),
      rebuild('crescent.litAngle', 'Crescent bearing', 0, 180, 1, 'Screen angle of the luminous crescent.', DEG),
    ] },
    { id: 'cr-choir', title: 'Choir and radiance', order: 32, controls: [
      live('crescent.choir', 'Choir resonance', 0, 2.5, 0.05, 'Strength of the singing rings.', X),
      live('crescent.aurora', 'Aurora ribbons', 0, 2.5, 0.05, 'Brightness of the drifting ribbons.', X),
      live('crescent.motes', 'Drifting motes', 0, 2.5, 0.05, 'Floating lights around the sanctuary.', X),
      live('crescent.glow', 'Limb radiance', 0, 2.5, 0.05, 'Glow at the edge of the world.', X),
    ] },
    { id: 'cr-architecture', title: 'Architecture', order: 44, controls: [
      rebuild('crescent.span', 'Crescent span', 150, 270, 1, 'Degrees of arc covered by the great crescent.', DEG),
      rebuild('crescent.radius', 'Keel radius', 1.4, 2, 0.01, 'Outer radius of the main structure.'),
      rebuild('crescent.width', 'Keel width', 0.2, 0.5, 0.005, 'Radial width of the main structure.'),
      rebuild('crescent.thickness', 'Keel thickness', 0.06, 0.2, 0.002, 'Thickness of the crescent decks.'),
      rebuild('crescent.bend', 'Horn bend', 0, 0.25, 0.005, 'Lifts the tips out of the plane.'),
      rebuild('crescent.spires', 'Spire density', 0.2, 1.6, 0.05, 'How many spires line the cradle.', X),
      rebuild('crescent.spireHeight', 'Spire height', 0.4, 1.8, 0.05, 'Height of those spires.', X),
      rebuild('crescent.harmonics', 'Choir harmonics', 1, 9, 1, 'Number of waves in the spire crown.', INT),
      select('rebuild')('crescent.crown', 'Crown style', [['pipes', 'Pipes'], ['swept', 'Swept'], ['lancet', 'Lancet'], ['halo', 'Halo']], 'Shape of the spire crowns.'),
      rebuild('crescent.arcs', 'Habitat arcs', 0, 6, 1, 'Secondary arcs around the sanctuary.', INT),
      rebuild('crescent.ribs', 'Crescent ribs', 0, 3, 1, 'Slender ribs arching out of the plane.', INT),
    ] },
    { id: 'cr-reliquary', title: 'Reliquary and rings', order: 52, controls: [
      rebuild('crescent.cathedral', 'Cathedral position', -0.5, 0.5, 0.01, 'Where the reliquary sits along the flank.'),
      rebuild('crescent.heartFacets', 'Heart facets', 4, 12, 1, 'Facets of the reliquary crystal.', INT),
      rebuild('crescent.hexFreq', 'Lattice frequency', 10, 40, 1, 'Frequency of the half-phased world lattice.', INT),
      rebuild('crescent.rings', 'Choir rings', 0, 6, 1, 'Rings of singers around the world.', INT),
      rebuild('crescent.ribbons', 'Aurora ribbons', 0, 6, 1, 'Number of glowing aurora ribbons.', INT),
    ] },
  ]);

  CT.register('type:crescent', () => [{
    id: 'signature', controls: [
      select('rebuild')('crescent.palette', 'Choir colourway', [['aurora', 'Aurora'], ['orchid', 'Orchid'], ['moonlit', 'Moonlit'], ['abyssal', 'Abyssal'], ['verdant', 'Verdigris'], ['amber', 'Amber'], ['rose', 'Deep rose']], 'The faction colour scheme.'),
      live('crescent.phase', 'Phased matter', 0, 1, 0.01, 'Share of the world phased away.', PCT),
      live('crescent.shimmer', 'Shimmer', 0, 2.5, 0.05, 'Flicker of the phased edge.', X),
      live('crescent.erosion', 'Horn erosion', 0, 1.4, 0.05, 'How far the tips dissolve.', X),
      rebuild('crescent.span', 'Crescent span', 150, 270, 1, 'Arc covered by the sanctuary.', DEG),
      rebuild('crescent.width', 'Keel width', 0.2, 0.5, 0.005, 'Width of the great arc.'),
      rebuild('crescent.spires', 'Spire density', 0.2, 1.6, 0.05, 'Spires along the arc.', X),
      rebuild('crescent.spireHeight', 'Spire height', 0.4, 1.8, 0.05, 'Height of the spires.', X),
      rebuild('crescent.harmonics', 'Choir waves', 1, 9, 1, 'Waves in the spire crown.', INT),
      rebuild('crescent.arcs', 'Habitat arcs', 0, 6, 1, 'Secondary habitat arcs.', INT),
      live('crescent.choir', 'Choir resonance', 0, 2.5, 0.05, 'Glow of the singing rings.', X),
      live('crescent.heart', 'Heart radiance', 0, 2.5, 0.05, 'Light from the reliquary.', X),
    ],
  }]);

  // --------------------------------------------------------------------------------------- shrouded
  CT.register('shrouded', () => [
    { id: 'sh-storm', title: 'Storm bake', order: 20, controls: [
      select('rebuild')('shrouded.pattern', 'Storm pattern', [['maelstrom', 'Great eye'], ['binary', 'Twin eyes'], ['spiral', 'Spiral'], ['banded', 'Banded'], ['rift', 'Central rift'], ['shredded', 'Shredded veil'], ['swarm', 'Swarm'], ['torn', 'Torn veil']], 'Overall layout of the psionic storms.', { def: 'swarm' }),
      rebuild('shrouded.vortices', 'Vortices', 4, 16, 1, 'Number of great and middling storms.', INT),
      rebuild('shrouded.turbulence', 'Turbulence', 0, 2.2, 0.05, 'Fine structure of the storm map.', X),
      rebuild('shrouded.heroSize', 'Great vortex size', 0.2, 0.7, 0.01, 'Angular radius of the main eye.'),
      rebuild('shrouded.heroArms', 'Spiral arms', 1, 6, 1, 'Arms of the main vortex.', INT),
      select('rebuild')('shrouded.chirality', 'Spin direction', [[-1, 'Clockwise'], [1, 'Anticlockwise']], 'Direction the storms rotate.'),
      rebuild('shrouded.teal', 'Otherworld teal', 0, 1.1, 0.02, 'How much cold teal enters the storm colour.', PCT),
    ] },
    { id: 'sh-look', title: 'Shroud and colour', order: 34, controls: [
      select('live')('shrouded.palette', 'Storm hue', [['amethyst', 'Amethyst'], ['magenta', 'Magenta'], ['ultraviolet', 'Ultraviolet'], ['indigo', 'Indigo'], ['orchid', 'Orchid'], ['ashen', 'Ashen violet']], 'Base hue of the shroud.'),
      live('shrouded.density', 'Storm density', 0.35, 1.5, 0.01, 'How much of the world is shrouded.', X),
      live('shrouded.height', 'Tower height', 0.4, 1.35, 0.01, 'Height of the storm towers.', X),
      live('shrouded.gaps', 'Surface glimpses', 0, 1, 0.01, 'Openings that reveal the ground.', PCT),
      live('shrouded.glow', 'Inner glow', 0, 2.5, 0.05, 'Light from inside the shroud.', X),
      live('shrouded.filaments', 'Filaments', 0, 2.5, 0.05, 'Bright threads through the storms.', X),
      live('shrouded.resonance', 'Resonance rings', 0, 2.5, 0.05, 'Rings of energy around the storms.', X),
      live('shrouded.surface', 'Ground glow', 0, 3, 0.05, 'How much the surface glows through.', X),
      live('shrouded.haze', 'Limb haze', 0, 3, 0.05, 'Haze at the edge of the world.', X),
      live('shrouded.corona', 'Corona', 0, 2.5, 0.05, 'Outer halo of the shroud.', X),
    ] },
    { id: 'sh-weather', title: 'Weather and energy', order: 44, controls: [
      live('shrouded.lightning', 'Lightning', 0, 2.5, 0.05, 'Brightness of the discharges.', X),
      live('shrouded.stormRate', 'Strike rate', 0, 3, 0.05, 'How often lightning fires.', X),
      live('shrouded.aurora', 'Aurora', 0, 2.5, 0.05, 'Strength of the polar glow.', X),
      live('shrouded.auroraOval', 'Auroral oval', 10, 45, 1, 'Colatitude of the auroral oval.', DEG),
      live('shrouded.auroraTilt', 'Magnetic tilt', 0, 60, 1, 'Tilt of the magnetic axis.', DEG),
    ] },
    { id: 'sh-reach', title: 'Tendrils and reach', order: 56, controls: [
      live('shrouded.tendrils', 'Tendril glow', 0, 2.5, 0.05, 'Brightness of the reaching strands.', X),
      live('shrouded.tendrilCount', 'Tendril count', 0, 12, 1, 'Number of bundles reaching out.', INT),
      live('shrouded.reach', 'Tendril reach', 0.4, 1.8, 0.05, 'How far the tendrils extend.', X),
      live('shrouded.flow', 'Storm speed', 0, 4, 0.05, 'Speed at which the storms flow.', X),
    ] },
    { id: 'sh-motion', title: 'Motion and view', order: 70, controls: [
      live('display.rotationSpeed', 'Rotation speed', 0, 0.06, 0.001, 'How fast the world turns.'),
      live('display.axialTilt', 'Axial tilt', -1.2, 1.2, 0.01, 'Tips the spin axis.'),
    ] },
  ]);

  CT.register('type:shrouded', () => [{
    id: 'signature', controls: [
      select('live')('shrouded.palette', 'Storm colour', [['amethyst', 'Amethyst'], ['magenta', 'Magenta'], ['ultraviolet', 'Ultraviolet'], ['indigo', 'Indigo'], ['orchid', 'Orchid'], ['ashen', 'Ashen violet']], 'The psionic colour scheme.'),
      select('rebuild')('shrouded.pattern', 'Storm structure', [['maelstrom', 'Great eye'], ['binary', 'Twin eyes'], ['spiral', 'Spiral'], ['banded', 'Banded'], ['rift', 'Central rift'], ['shredded', 'Shredded veil'], ['swarm', 'Swarm'], ['torn', 'Torn veil']], 'How the storms are arranged.', { def: 'swarm' }),
      rebuild('shrouded.vortices', 'Vortex count', 4, 16, 1, 'Number of major storms.', INT),
      rebuild('shrouded.heroSize', 'Great eye size', 0.2, 0.7, 0.01, 'Radius of the dominant vortex.'),
      rebuild('shrouded.heroArms', 'Spiral arms', 1, 6, 1, 'Arms of the great vortex.', INT),
      rebuild('shrouded.turbulence', 'Storm turbulence', 0, 2.2, 0.05, 'Fine detail in the storm bake.', X),
      live('shrouded.density', 'Shroud density', 0.35, 1.5, 0.01, 'How thick the shroud is.', X),
      live('shrouded.gaps', 'Surface glimpses', 0, 1, 0.01, 'Openings in the shroud.', PCT),
      live('shrouded.glow', 'Inner glow', 0, 2.5, 0.05, 'Light from within.', X),
      live('shrouded.filaments', 'Filaments', 0, 2.5, 0.05, 'Bright threads in the storms.', X),
      live('shrouded.tendrilCount', 'Tendril count', 0, 12, 1, 'Number of reaching bundles.', INT),
    ],
  }]);
})();
