// Shared helpers for looks (named starting points inside a type) and for derived types.
//   look(typeId, id, name, overrides, extra)  registers a look; '#rrggbb' strings in it are colours, and its painted
//   regions move with the seed so two seeds never place the same markings.
(function () {
  'use strict';
  const WS = window.WS;
  const HEX = /^#[0-9a-f]{6}$/i;
  const clamp = WS.core.math.clamp;

  const resolve = (v) => {
    if (typeof v === 'string') return HEX.test(v) ? WS.core.color.hex(v) : v;
    if (Array.isArray(v)) return v.map(resolve);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)]));
    return v;
  };

  /**
   * Painted regions placed by the seed: the whole arrangement turns and tilts together (so a composite shape keeps its
   * form), each patch changes size a little, and polar caps stay at their pole.
   */
  const scatter = (regions, rng, turn = 40) => {
    const lon = rng.range(-turn, turn), lat = rng.range(-9, 9);
    return regions.map((s) => {
      const polar = Math.abs(s.lat) >= 75;
      return Object.assign({}, s, {
        lat: polar ? s.lat : clamp(s.lat + lat, -74, 74), lon: s.lon + (polar ? 0 : lon),
        radius: s.radius * rng.range(0.86, 1.15),
      });
    });
  };

  /** longitude that faces the opening view of a world with display.spin 0 */
  const FRONT = -90;
  /** airless rock and ice: one palette from three tones and a bright ejecta colour */
  const rocks = (mid, light, dark, ejecta = light) => ({
    regolith: mid, highland: light, mare: dark, ejecta, rock: mid, rockDark: dark, rockLight: light, basalt: dark,
    sand: mid, sandPale: light, sandRed: mid, soil: mid, soilDark: dark, gravel: mid,
  });
  const ice = (shell, lineae, chaos, bright = shell) => ({
    iceShell: shell, lineae, chaos, ice: shell, iceBlue: lineae, snow: bright, snowDirty: chaos, n2Ice: bright, tholin: chaos,
    salt: lineae, saltDirty: chaos, rock: chaos, rockDark: chaos, rockLight: bright,
  });

  const look = (typeId, id, name, overrides, extra = {}) => WS.gen.look(typeId, Object.assign({
    id, name,
    make(rng) {
      const out = resolve(overrides);
      if (out.surface?.regions) out.surface.regions = scatter(out.surface.regions, rng);
      return out;
    },
  }, extra));

  WS.gen.lookKit = { resolve, scatter, rocks, ice, look, FRONT };
})();
