// New default looks of existing types.  Each is what the type now opens as; 'classic' in the Look list brings back the
// earlier one exactly.  Unlike other looks these vary their colours by seed, as a type's default should.
(function () {
  'use strict';
  const WS = window.WS;
  const { resolve } = WS.gen.lookKit;
  const byDefault = (typeId, id, name, make) => WS.gen.look(typeId, { id, name, isDefault: true, make: (rng) => resolve(make(rng)) });

  byDefault('hydrocarbon', 'haze-veil', 'Haze Veil', (rng) => {
    const [deck, ground] = rng.pick([['#d6a54a', '#c39445'], ['#cc9040', '#b87e3a'], ['#d8b45e', '#c8a252'], ['#c4803c', '#b07036']]);
    const sand = ['sand', 'sandRed', 'sandPale', 'soil', 'soilDark', 'rock', 'rockDark', 'rockLight', 'basalt', 'gravel', 'dust', 'clay', 'mud', 'hydrocarbon', 'tholin'];
    return {
      moons: [], rings: { enabled: false }, colorway: { variant: 'classic', strength: 0, provinces: 0 }, ocean: { enabled: false },
      terrain: { dunes: { coverage: 0 } }, surface: { palette: Object.fromEntries(sand.map((k) => [k, ground])) },
      atmosphere: {
        preset: 'titan', density: rng.range(0.45, 0.6), haziness: rng.range(0.7, 0.9), tint: [1.15, 1.05, 0.8],
        strata: { strength: rng.range(1.0, 1.5), count: 2, altitude: 0.045, color: '#8fa6d8' },
      },
      clouds: {
        style: 'overcast', coverage: 1, density: 1.5, amount: 1.5, weather: rng.range(0.02, 0.1), veil: 1.2, color: deck, highColor: deck,
        color2: deck, darkColor: ground, optical: 70, billow: 0, turbulence: rng.range(0.15, 0.35), brightness: 0.85, storminess: 0,
        systems: { fronts: { amount: 0 } },
      },
      aurora: { intensity: 0 },
    };
  });

  // The megacity plugin's district grid and radiating avenues read as a drawn lattice over the whole globe, so the
  // default leaves it out and builds the city from fractal sprawl (features/sprawl.js) plus the settlement network.
  byDefault('ecumenopolis', 'city-lights', 'City Lights', (rng) => ({
    terrain: { without: ['ecumenopolis'], continents: { fraction: rng.range(0.84, 0.9) } },
    ocean: { coverage: rng.range(0.07, 0.14) },
    surface: { sprawl: rng.range(0.85, 1), civilization: 1, urbanisation: 2, roads: rng.range(1.4, 1.8), lightColor: rng.pick(['#ff9c34', '#ffae48', '#ff8828']), palette: { urban: rng.pick(['#9a9084', '#8c8c90', '#a49480']) } },
    night: { lights: rng.range(1.15, 1.4) }, star: { azimuth: rng.range(100, 118) },
    atmosphere: { density: rng.range(0.75, 0.95) }, clouds: { coverage: rng.range(0.08, 0.18), opacity: 0.8 },
  }));
})();
