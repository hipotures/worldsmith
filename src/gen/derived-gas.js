// Recipes for the derived gas giants.  The base type's preset still walks its structural variants by seed (belts, jets,
// storms); each recipe recolours that structure with one of three ramps and adjusts air and flow.
(function () {
  'use strict';
  const WS = window.WS;
  const { resolve } = WS.gen.lookKit;
  const profile = (id, base, more) => { WS.gen.stats.profiles[id] = Object.assign({}, WS.gen.stats.profiles[base], more); };

  function giant(id, ramps, recipe, opts = {}) {
    WS.gen.derive(id, (spec, rng) => {
      const ramp = ramps[(spec.seed + (WS.core.rng.hashString(id) >>> 0)) % ramps.length];
      const parts = recipe(rng, spec);
      WS.gen.deepMerge(spec, resolve(parts));
      spec.gas.ramp = resolve(ramp);
      // most of these read best bare; a few seeds keep the base type's rings, tinted to the new colours
      const keep = spec.gas.rings.enabled && rng.chance(opts.rings ?? 0.25);
      if (keep) {
        const mid = spec.gas.ramp[Math.floor(spec.gas.ramp.length / 2)], grey = [0.32, 0.3, 0.29];
        spec.gas.rings.tint = mid.map((v, i) => 0.45 * v + 0.55 * grey[i]);
        spec.gas.rings.tint2 = spec.gas.rings.tint.map((v) => v * 0.55);
      } else if (spec.gas.rings.enabled) {
        spec.gas.rings.enabled = false;
        Object.assign(spec.camera, { distance: 4.25, pitch: 0.12 });
      }
    });
  }

  giant('azure-giant', [
    ['#2a56c4', '#3d70dc', '#5a8ce8', '#7aa8f0'],
    ['#2478c0', '#3896dc', '#58b2ea', '#86cef2'],
    ['#3446b4', '#4a62d0', '#6882e0', '#8ca4ec'],
  ], (rng) => ({
    sky: { nebula: 0.06, milkyWay: 0.35 }, star: { temperature: Math.round(rng.range(6000, 6800)) },
    gas: {
      flow: { turbulence: rng.range(0.3, 0.55), billows: 0.15 }, look: { contrast: rng.range(0.4, 0.65), cells: 0.02, streak: 0.6 },
      clouds: { upper: 0.15 }, cirrus: { amount: 0.1 }, optics: { rayleigh: 1.8, hazeColor: [0.55, 0.62, 1.0], absorb: [0.22, 0.12, 0.0] },
    },
  }));
  profile('azure-giant', 'ice-giant', {
    t: [80, 450],
    hooks: ['Too warm for cloud, its clear air scatters a flawless blue to the very limb',
      'A cloudless giant, its azure depths are broken only by the faintest bands',
      'Starlight sinks far into this clear atmosphere and returns pure blue'],
  });

  giant('alkali-giant', [
    ['#140a0e', '#2e171c', '#4c262a', '#6c3a36', '#8a5448'],
    ['#10080c', '#241228', '#3c1e3a', '#583048', '#76485a'],
    ['#140c08', '#2e1a10', '#4c2c18', '#6c4224', '#8c5c36'],
  ], (rng) => ({
    sky: { nebula: 0.06, milkyWay: 0.35 }, star: { temperature: Math.round(rng.range(5300, 6000)), intensity: 0.95 },
    gas: { thermal: { intensity: rng.range(0.12, 0.28) } },
  }));
  profile('alkali-giant', 'hot-gas-giant', {
    hooks: ['Sodium and potassium vapour swallow the starlight, leaving a sombre plum-brown face',
      'One of the darkest giants of its kind, it glows faintly with its own heat',
      'Murky alkali hazes band this hot giant in wine and umber'],
  });

  giant('rose-giant', [
    ['#2a0a24', '#5c1648', '#93306c', '#bf5a8c', '#e39cbc'],
    ['#32101a', '#6a2036', '#a23c52', '#cc6a74', '#ecaaa8'],
    ['#1c0c30', '#3e1c64', '#663494', '#9460b4', '#c8a0d8'],
  ], (rng) => ({
    sky: { nebula: 0.04, milkyWay: 0.5 }, gas: { thermal: { intensity: rng.range(0.08, 0.18) } },
  }));
  profile('rose-giant', 'gas-giant', {
    t: [120, 320],
    hooks: ['Still glowing from its formation, this young giant wears deep magenta bands',
      'Rose and plum cloud decks swirl around a world that has not yet cooled',
      'Its rare pink hue marks a giant barely out of the nursery'],
  });

  giant('cobalt-giant', [
    ['#08183f', '#12357a', '#2059a8', '#4f86c4', '#a8c4e0'],
    ['#0c0c3a', '#1c2270', '#323ea0', '#6068c0', '#b0b4e0'],
    ['#061c30', '#0e3a5c', '#1c5e86', '#4a8aaa', '#a4c8d4'],
  ], (rng) => ({
    sky: { nebula: 0.06, milkyWay: 0.35 }, star: { temperature: Math.round(rng.range(4800, 5600)) },
    gas: {
      thermal: { intensity: 0.06 },
      optics: { hazeColor: [0.45, 0.65, 1.0], hazeTau: 0.12, rayleighTau: [0.015, 0.05, 0.16], absorb: [0.05, 0.02, 0] },
    },
  }));
  profile('cobalt-giant', 'hot-gas-giant', {
    hooks: ['Silicate haze paints this hot giant a deep cobalt, torn by supersonic winds',
      'Its blue is no ocean: glass-grain clouds scatter the light as they race around it',
      'Pale storm ovals ride dense turbulence across a cobalt face'],
  });

  giant('furnace-giant', [
    ['#3a1006', '#8a2c0a', '#d0621a', '#f6a748', '#ffe2b0'],
    ['#2c0c04', '#701c04', '#b4400a', '#e8801c', '#ffc864'],
    ['#46180c', '#9a4a24', '#d88c50', '#f8c48c', '#fff0dc'],
  ], (rng) => ({
    sky: { nebula: 0.06, milkyWay: 0.4 }, star: { temperature: Math.round(rng.range(8200, 10500)), intensity: 1.2 },
    gas: { thermal: { intensity: rng.range(0.75, 1.0), dayT: Math.round(rng.range(2900, 3400)), nightT: 1600, offset: 0.15, tint: [1.0, 2.4, 3.0], cloudMix: 0.35 } },
  }), { rings: 0 });
  profile('furnace-giant', 'hot-jupiter', {
    t: [2300, 3900],
    hooks: ['Its dayside is hot enough to tear molecules apart and glows orange to white',
      'Orbiting almost within its star\'s grasp, this giant blazes like an ember',
      'Few stars run cooler than the daylit face of this furnace world'],
  });

  giant('verdant-giant', [
    ['#06200c', '#0e4a1c', '#1f7a32', '#4cb050', '#b4e690'],
    ['#04221c', '#084c3c', '#128064', '#3cb48c', '#a0e8c8'],
    ['#182006', '#34480c', '#5a741c', '#8ca63c', '#d4e48c'],
  ], (rng) => ({
    sky: { nebula: 0.06, milkyWay: 0.35 },
    gas: { thermal: { intensity: 0 }, aurora: { intensity: rng.range(0.9, 1.3), color: '#6cff9a', color2: '#2ec8a0' } },
  }));
  profile('verdant-giant', 'gas-methane', {
    hooks: ['A rare luminous green sets this giant apart from every other in its sector',
      'Bright aurora crown emerald bands that explorers cross light-years to see',
      'Unusual cloud chemistry dyes this giant a vivid green'],
  });

  giant('haze-dwarf', [
    ['#6f8494', '#8ba0ad', '#a9bac2', '#ccd6d8'],
    ['#8a8478', '#a49e90', '#bcb8aa', '#d8d6ca'],
    ['#78809a', '#949cb4', '#b2b8cc', '#d4d8e6'],
  ], (rng) => ({
    sky: { nebula: 0.06, milkyWay: 0.35 }, star: { temperature: Math.round(rng.range(4600, 5600)) },
    gas: {
      flow: { turbulence: rng.range(0.25, 0.45) }, look: { contrast: rng.range(0.35, 0.55), detail: 0.35 },
      optics: { haze: 2.2, hazeTau: 0.2, hazeColor: [0.82, 0.9, 0.98] },
    },
  }), { rings: 0.1 });
  profile('haze-dwarf', 'ice-giant', {
    r: [13000, 21000], t: [120, 400],
    hooks: ['Thick bright haze hides everything beneath this small giant\'s smooth face',
      'A steamy mini-giant, wrapped in haze that no probe has seen through',
      'Soft grey-blue layers smother a world midway between rock and giant'],
  });

  giant('biosphere-giant', [
    ['#1e2a1a', '#4a5a3e', '#7a8666', '#9ea88a', '#c8ccb4'],
    ['#2a2414', '#5a4e30', '#887a54', '#ac9e78', '#d2c8a8'],
    ['#142a2a', '#345a58', '#5c8682', '#86a8a0', '#bcd0c6'],
  ], (rng) => ({
    sky: { nebula: 0.06, milkyWay: 0.35 },
    gas: { flow: { stormScale: rng.range(0.65, 0.85), turbulence: rng.range(1.05, 1.35) }, look: { popups: 1, cells: rng.range(0.75, 1) } },
  }));
  profile('biosphere-giant', 'temperate-gas-giant', {
    res: [['Organic Precursors', 4, 5], ['Hydrogen Fuel', 3, 5, 0.85], ['Research Anomalies', 2, 4, 0.7], ['Helium-3', 2, 3, 0.5], ['Noble Gases', 1, 3, 0.3]],
    hooks: ['Drifting life freckles the sage cloud bands of this temperate giant',
      'Vast blooms ride the water clouds where the air is mild and rich',
      'Living things float for a lifetime in these warm decks and never find ground'],
  });
})();
