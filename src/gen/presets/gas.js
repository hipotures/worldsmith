// Gas and ice giant presets (family 'gas'): jets, band palettes, storms, optics, aurora, rings and moons.
// All latitudes are degrees, longitudes radians (east positive), colours linear RGB (authored with hex()).
// Velocities are normalised: the fastest zonal jet is ~1. Vortex spin +1 = counter-clockwise seen from outside.
(function () {
  'use strict';
  const WS = window.WS;
  const { hex } = WS.core.color;
  const M = WS.core.math;
  const DEG = Math.PI / 180;

  // ---- colour helpers ------------------------------------------------------
  const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  /** saturation, brightness and warm/cool shift in linear space */
  function tone(c, { sat = 1, val = 1, warm = 0, green = 0 } = {}) {
    const l = luma(c);
    return [
      Math.max(0, (l + (c[0] - l) * sat) * val * (1 + warm)),
      Math.max(0, (l + (c[1] - l) * sat) * val * (1 + green)),
      Math.max(0, (l + (c[2] - l) * sat) * val * (1 - warm)),
    ];
  }
  const jit = (c, rng, amt = 0.08) => tone(c, { val: rng.jitter(1, amt), sat: rng.jitter(1, amt * 1.5), warm: (rng.next() - 0.5) * amt * 0.6 });
  const mixC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const hexes = (list) => list.map(hex);

  // ---- art-directed variants --------------------------------------------------
  // As with solid-world palettes (gen/palettes.js), each gas type walks its own list by seed from a
  // per-type start: all variants stay reachable and consecutive seeds never land on the same look.
  // A weight below 1 lets a rare variant pass its turn to the variant two places along (neither neighbour).
  const VARIANTS = {
    'gas-giant': ['jovian', 'ochre', 'slate', 'rose', 'umber', 'honey', 'faded'],
    'cold-gas-giant': ['gold', 'butterscotch', 'champagne', 'winter', 'copper', 'ivory'],
    'temperate-gas-giant': ['azure', 'sage', 'sand', 'storm', 'cream', 'bluebrown'],
    'ice-giant': ['neptune', 'cobalt', 'uranus', 'slate', 'lagoon'],
    'hot-gas-giant': ['rust', 'amber', 'plum', 'sulfide', 'saffron', 'smoke'],
    'hot-jupiter': ['crimson', 'garnet', 'cinnabar', 'violet', 'soot'],
    'gas-methane': ['teal', 'aqua', 'emerald', 'indigo', 'celadon', 'petrol'],
    'gas-hydrogen': ['amber', 'copper', 'steel', 'rosegold', 'bronze', 'frost'],
    'gas-helium': ['pearl', 'champagne', 'lilac', 'silver', 'blush', 'mist'],
  };
  // Remember the cirrus frequency each type was authored at, before overrides: the fill control scales around it.
  WS.gen.referenceHook((spec) => {
    if (spec.gas && spec.gas.cirrus) spec.gas.cirrus.freqRef = spec.gas.cirrus.freq;
  });
  /** Seed walk with an optional `{variant: weight}` map; an explicit spec.gas.variant wins when present. */
  let forced = null; // set while the finalizer rebuilds a world for an overridden variant
  function pickVariant(spec, rng, typeId, rare) {
    const options = VARIANTS[typeId];
    const want = forced && forced.typeId === typeId ? forced.name : spec.gas && spec.gas.variant;
    let variant;
    if (want && options.includes(want)) {
      variant = want;
    } else {
      const i = (spec.seed + (WS.core.rng.hashString(typeId) >>> 0)) % options.length;
      variant = options[i];
      const weight = rare && rare[variant] !== undefined ? rare[variant] : 1;
      if (weight < 1 && rng.fork('rare-variant').range(0, 1) > weight) variant = options[(i + 2) % options.length];
    }
    spec.gas.variant = spec.gas.builtVariant = variant;
    return variant;
  }
  // Overrides merge after the preset has already built bands and storms, so a different spec.gas.variant means
  // rebuilding the gas world in that variant (createSpec merges the caller's other overrides again afterwards).
  WS.gen.finalizer((spec, rng, overrides) => {
    if (spec.family !== 'gas' || forced) return;
    const { variant, builtVariant } = spec.gas;
    if (variant === builtVariant) return;
    if (!(VARIANTS[spec.typeId] || []).includes(variant)) { spec.gas.variant = builtVariant; return; }
    forced = { typeId: spec.typeId, name: variant };
    try {
      // the same type with nothing of a look in it; the caller's look and overrides are merged again afterwards
      const id = spec.derivedType || spec.typeId;
      const built = WS.gen.createSpec(id, spec.seed, WS.gen.looks(id).some((l) => l.isDefault) ? { look: 'classic' } : null);
      if (built.family !== 'gas') { spec.gas.variant = builtVariant; return; }
      for (const k of ['gas', 'star', 'display', 'camera']) spec[k] = built[k];
      // the rebuilt star brings its own colour; a temperature asked for alone must light the world in its own colour
      const t = overrides?.star?.temperature;
      if (Number.isFinite(t) && overrides.star.color == null) Object.assign(spec.star, { temperature: t, color: WS.gen.starColor(t) });
    } finally { forced = null; }
  });
  // Looks and derived types recolour a gas world with spec.gas.ramp = [darkest, ..., lightest] (linear RGB or '#rrggbb',
  // 2 to 8 stops): every cloud colour moves to the ramp by its own brightness, so belts, zones and storms keep their
  // structure and contrast in a new palette.  spec.gas.rampMix (0..1) blends with the original colours.  A world being
  // rebuilt for another variant is ramped once, after the rebuild, never inside it as well.
  const rgb3 = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? hex(c)
    : Array.isArray(c) && c.length >= 3 && c.slice(0, 3).every(Number.isFinite) ? c.slice(0, 3) : null);
  WS.gen.finalizer((spec, rng, overrides) => {
    if (spec.family !== 'gas' || forced) return;
    const given = overrides?.gas?.ramp ?? spec.gas.ramp;
    const ramp = Array.isArray(given) ? given.map(rgb3) : [];
    if (ramp.length < 2 || !ramp.every(Boolean)) return;
    const share = +(overrides?.gas?.rampMix ?? spec.gas.rampMix ?? 1);
    const amount = Number.isFinite(share) ? M.clamp(share, 0, 1) : 1;
    const g = spec.gas;
    const colour = (c) => Array.isArray(c) && c.length >= 3 && c.slice(0, 3).every(Number.isFinite);
    const bands = (Array.isArray(g.bands) ? g.bands : []).filter((b) => b && colour(b.c) && colour(b.c2));
    const lumas = bands.flatMap((b) => [luma(b.c), luma(b.c2)]).sort((a, b) => a - b);
    if (!lumas.length) return;
    const lo = lumas[Math.floor(lumas.length * 0.04)], hi = lumas[Math.ceil(lumas.length * 0.96) - 1];
    const map = (c) => {
      if (!colour(c)) return c;
      const t = M.clamp((luma(c) - lo) / Math.max(hi - lo, 1e-4), 0, 1) * (ramp.length - 1);
      const i = Math.min(ramp.length - 2, Math.floor(t));
      return mixC(c, mixC(ramp[i], ramp[i + 1], t - i), amount);
    };
    for (const b of bands) { b.c = map(b.c); b.c2 = map(b.c2); }
    for (const s of Array.isArray(g.storms) ? g.storms : []) if (s && typeof s === 'object') for (const k of ['core', 'body', 'collar', 'moat']) s[k] = map(s[k]);
    if (g.look) for (const k of ['cellColor', 'polarColor', 'polarAccent']) g.look[k] = map(g.look[k]);
    if (g.festoons) for (const k of ['color', 'bright']) g.festoons[k] = map(g.festoons[k]);
    for (const k of ['hood', 'tail']) if (g[k]?.color) g[k].color = map(g[k].color);
    if (g.hexColor !== undefined) g.hexColor = map(g.hexColor);
    if (g.clouds) g.clouds.color = map(g.clouds.color);
  });

  // ---- colour identity (CIELAB, D65) ------------------------------------------
  // Palette colours are linear RGB. Seed jitter happens before the final grade, so each type
  // re-clamps hue/chroma afterwards; L stays seed-dependent (roughly +/- 8).
  // The XYZ matrix takes linear RGB directly (no sRGB transfer curve).
  const LAB_E = 6 / 29, LAB_K = 24389 / 27, LAB_E3 = LAB_E * LAB_E * LAB_E;
  function toLab(c) {
    const r = M.clamp(c[0], 0, 1), g = M.clamp(c[1], 0, 1), b = M.clamp(c[2], 0, 1);
    const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
    const y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
    const z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
    const f = (t) => t > LAB_E3 ? Math.cbrt(t) : t * (LAB_K / 116) + 4 / 29;
    const fx = f(x), fy = f(y), fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function fromLab(L, a, b) {
    const fi = (t) => t > LAB_E ? t * t * t : (t - 4 / 29) * 116 / LAB_K;
    const fx = fi(L / 116 + a / 500), fy = fi(L / 116), fz = fi(L / 116 - b / 200);
    const x = fx * 0.95047, y = fy, z = fz * 1.08883;
    const r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
    const g = -0.9692660 * x + 1.8760108 * y + 0.0415560 * z;
    const bb = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
    return [M.clamp(r, 0, 1), M.clamp(g, 0, 1), M.clamp(bb, 0, 1)];
  }
  function labClamp(c, hMin, hMax, cMin, cMax) {
    const [L, a, b] = toLab(c);
    const h = M.clamp(Math.atan2(b, a) * 180 / Math.PI, hMin, hMax) * DEG;
    const C = M.clamp(Math.hypot(a, b), cMin, cMax);
    return fromLab(L, C * Math.cos(h), C * Math.sin(h));
  }
  /**
   * Applied after all seed jitter so only storms/belts etc. move with the seed.
   * `ranges` is { variant: [hMin,hMax,cMin,cMax] | { zones: [...], belts: [...] }, _: fallback };
   * a clamp is PER VARIANT so a cool variant keeps its own hue/chroma. A split range lets zones and
   * belts of one body sit in different hue families (e.g. blue-grey zones, tan-grey belts).
   */
  function lockIdentity(spec, ranges, o = {}) {
    const g = spec.gas;
    const r = ranges[g.variant] || ranges._;
    if (!r) return;
    const split = !Array.isArray(r) && r.zones && r.belts;
    const zones = split ? r.zones : r, belts = split ? r.belts : r;
    const [hMin, hMax, cMin, cMax] = zones;
    for (const b of g.bands) {
      const range = split && b.h < (o.beltH ?? 0.36) ? belts : zones;
      b.c = labClamp(b.c, ...range); b.c2 = labClamp(b.c2, ...range);
    }
    if (o.polar !== false) {
      g.look.polarColor = labClamp(g.look.polarColor, hMin, hMax, cMin, cMax);
      g.look.polarAccent = labClamp(g.look.polarAccent, hMin, hMax, cMin, cMax);
    }
    if (o.cells) g.look.cellColor = labClamp(g.look.cellColor, hMin, hMax, cMin, cMax);
    if (o.hood && g.hood) g.hood.color = labClamp(g.hood.color, hMin, hMax, cMin, cMax);
  }

  // ---- geometry helpers ----------------------------------------------------
  /** object-space direction facing the default camera, so showpiece storms start in view */
  function viewLon(spec) {
    const p = spec.camera.pitch, y = spec.camera.yaw;
    let c = M.v3.fromAzEl(y, p);
    const R = M.m3.mul(M.m3.rotZ(spec.display.axialTilt), M.m3.mul(M.m3.rotX(spec.gas.tiltX), M.m3.rotY(spec.display.spin)));
    c = M.m3.apply(M.m3.transpose(R), c);
    return Math.atan2(-c[2], c[0]);
  }
  const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  function storm(o) {
    return Object.assign({
      lat: 0, lon: 0, a: 0.06, b: 0.04, spin: 1, v: 0.5, kind: 6,
      core: [0.5, 0.4, 0.3], body: [0.5, 0.4, 0.3], collar: [0.4, 0.3, 0.2], moat: [0.7, 0.65, 0.6],
      twist: 1.5, h: 0.6, opacity: 1, filament: 1, angle: 0, seed: 1,
    }, o);
  }
  /** rejection sampling so vortices do not sit on top of each other */
  function fits(list, lat, lon, r) {
    const p = dir(lat, lon);
    return list.every((s) => {
      const q = dir(s.lat, s.lon);
      const d = Math.acos(M.clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1));
      return d > (r + Math.max(s.a, s.b)) * 1.15;
    });
  }
  function dir(latDeg, lon) {
    const la = latDeg * DEG;
    return [Math.cos(la) * Math.cos(lon), Math.sin(la), -Math.cos(la) * Math.sin(lon)];
  }

  // ---- zonal winds -----------------------------------------------------------
  function finishJets(pts) {
    pts.sort((a, b) => a[0] - b[0]);
    if (pts[0][0] > -89.9) pts.unshift([-90, 0]);
    if (pts[pts.length - 1][0] < 89.9) pts.push([90, 0]);
    const m = Math.max(1e-6, ...pts.map((p) => Math.abs(p[1])));
    return pts.map(([la, u]) => [la, u / m]);
  }
  function jupiterJets(rng) {
    const n = [[0, 85], [7, 110], [12, 0], [17.5, -25], [23.7, 145], [28, 0], [31.5, -20], [35.5, 30], [39, -10], [43, 35], [48, -5], [55, 20], [62, -5], [68, 20], [76, -6], [82, 8]];
    const s = [[-7, 130], [-13, 0], [-19.7, -62], [-26, 50], [-32, -15], [-36.5, 35], [-40, -5], [-43, 35], [-49, -5], [-53, 30], [-58, -5], [-63, 20], [-70, -6], [-78, 10]];
    const pts = [...n, ...s].map(([la, u]) => [la === 0 ? 0 : la + rng.range(-1.2, 1.2), u * rng.range(0.78, 1.22)]);
    return finishJets(pts);
  }
  function saturnJets(rng) {
    const base = [[0, 430], [10, 380], [20, 220], [30, 50], [36, -5], [47, 135], [55, 5], [61, 95], [70, -5], [78, 150], [85, 20]];
    const pts = [];
    for (const [la, u] of base) {
      pts.push([la === 0 ? 0 : la + rng.range(-1, 1), u * rng.range(0.85, 1.15)]);
      if (la > 0) pts.push([-(la === 78 ? 73 : la) + rng.range(-1.5, 1.5), (la === 78 ? 95 : u) * rng.range(0.8, 1.15)]);
    }
    return finishJets(pts);
  }
  /** alternating jets with a random equatorial jet; used for the exotic types */
  function randomJets(rng, o) {
    const pts = [[0, o.eq * rng.range(0.85, 1.15)]];
    if (o.eqShoulder) { const w = o.eqWidth * 0.55; pts.push([w, o.eq * o.eqShoulder], [-w, o.eq * o.eqShoulder * rng.range(0.85, 1.15)]); }
    for (const h of [1, -1]) {
      let la = o.eqWidth * rng.range(0.9, 1.15);
      let sign = -Math.sign(o.eq || 1);
      while (la < (o.polarLimit || 72)) {
        const fall = 1 - 0.55 * (la / 90);
        pts.push([h * la, sign * o.mid * rng.range(0.55, 1.35) * fall]);
        la += o.spacing * rng.range(0.75, 1.35);
        sign = -sign;
      }
    }
    return finishJets(pts);
  }
  const windAt = (jets, la) => {
    for (let i = 0; i < jets.length - 1; i++) {
      if (la >= jets[i][0] && la <= jets[i + 1][0]) {
        const t = (la - jets[i][0]) / Math.max(1e-6, jets[i + 1][0] - jets[i][0]);
        return M.lerp(jets[i][1], jets[i + 1][1], t * t * (3 - 2 * t));
      }
    }
    return 0;
  };
  /** true where the shear is cyclonic (belts) */
  function isBelt(jets, la) {
    if (Math.abs(la) < 6) return false;
    const du = (windAt(jets, la + 0.8) - windAt(jets, la - 0.8)) / (1.6 * DEG);
    const zeta = -du + windAt(jets, la) * Math.tan(la * DEG);
    return zeta * Math.sign(la) > 0;
  }

  // ---- bands -----------------------------------------------------------------
  const band = (a, b, c, c2, o = {}) => ({ a, b, c, c2, h: 0.55, t: 0.5, up: 0.2, s: 0.2, d: 1, ...o });
  /**
   * Bands between the jet extrema: cyclonic intervals become belts, anticyclonic ones zones.
   * pal = { zones, belts, zoneAccent, beltAccent } (arrays of linear colours)
   */
  function bandsFromJets(rng, jets, pal, o = {}) {
    const edges = [-90];
    for (let i = 1; i < jets.length - 1; i++) {
      const [la, u] = jets[i];
      const ext = (u - jets[i - 1][1]) * (jets[i + 1][1] - u) <= 0; // local extremum of u
      if (ext && Math.abs(la) < 80 && la - edges[edges.length - 1] > 2.2) edges.push(la);
    }
    edges.push(90);
    const out = [];
    let lastColor = null;
    for (let i = 0; i < edges.length - 1; i++) {
      const a = edges[i], b = edges[i + 1];
      const mid = (a + b) / 2;
      const eq = a < 0 && b > 0;
      const belt = eq ? false : isBelt(jets, mid);
      const split = o.split ?? 2;
      const parts = b - a > 7 ? rng.int(1, split + 1) : 1;
      let x = a;
      for (let k = 0; k < parts; k++) {
        const y = k === parts - 1 ? b : a + ((b - a) * (k + 1 + rng.range(-0.25, 0.25))) / parts;
        const sub = parts > 1 && k % 2 === 1;
        let c = rng.pick(belt ? pal.belts : pal.zones);
        if (c === lastColor) c = rng.pick(belt ? pal.belts : pal.zones);
        lastColor = c;
        if (sub) c = mixC(c, rng.pick(belt ? pal.zones : pal.belts), rng.range(0.2, 0.5));
        if (o.soften && belt) c = mixC(c, rng.pick(pal.zones), rng.range(o.soften[0], o.soften[1]));
        c = jit(c, rng, o.jitter ?? 0.07);
        const c2 = jit(rng.pick(belt ? pal.beltAccent : pal.zoneAccent), rng, 0.08);
        const polar = Math.max(0, (Math.abs(mid) - 50) / 30);
        out.push(band(x, y, c, c2, {
          h: (belt ? 0.38 : 0.66) + rng.range(-0.06, 0.06),
          t: M.clamp((belt ? (o.beltTurb ?? 0.9) : (o.zoneTurb ?? 0.35)) * rng.range(0.75, 1.25) + polar * 0.35, 0, 1.4),
          up: (belt ? (o.beltUp ?? 0.1) : (o.zoneUp ?? 0.35)) * rng.range(0.6, 1.4),
          s: belt ? (o.beltStorm ?? 0.6) * rng.range(0.4, 1.2) : (o.zoneStorm ?? 0.15),
          d: belt ? 1.15 : 0.85,
        }));
        x = y;
      }
    }
    return out;
  }

  // ---- moons & rings ---------------------------------------------------------
  const MOON_TYPES = {
    rock: ['#8f8880', '#6a625b'], ice: ['#d6dde2', '#9aa7b2'], sulfur: ['#e0c066', '#b0622e'],
    dark: ['#6a5d52', '#3e352e'], rust: ['#a86e4f', '#6c4535'], tholin: ['#c28e5a', '#7d5337'],
  };
  function moons(spec, rng, n, o = {}) {
    const list = [];
    const transit = o.transit ?? rng.chance(0.7);
    let r = (o.minOrbit ?? 2.6) + rng.range(0, 0.4);
    const ringOuter = spec.gas.rings.enabled ? spec.gas.rings.outer + 0.25 : 0;
    r = Math.max(r, ringOuter);
    const planes = rng.fork('moon-planes');   // (a stream of its own: what is drawn after the moons is what it was)
    for (let i = 0; i < n; i++) {
      const type = rng.pick(o.types || ['rock', 'ice', 'dark', 'rust', 'sulfur']);
      const [c0, c1] = MOON_TYPES[type];
      list.push({
        // the transiting moon stays small so its shadow reads as a crisp dot
        type, radius: i === 0 && transit ? rng.range(0.019, 0.029) : rng.range(0.022, 0.05),
        orbit: r, phase: rng.range(0, Math.PI * 2), incl: rng.range(-0.06, 0.06), node: rng.range(0, Math.PI * 2),
        color: jit(hex(c0), rng, 0.1), color2: jit(hex(c1), rng, 0.1),
        craters: type === 'sulfur' ? 0.25 : type === 'ice' ? 0.55 : 1.0,
        seed: rng.int(1, 100000), transit: i === 0 && transit,
      });
      // the moon that crosses the giant's disc keeps to the equator, where its shadow falls on the cloud tops; the others are tilted by a few degrees to twenty, as the generator's are
      const tilt = planes.range(-1, 1), S = WS.gen.system;
      if (!(i === 0 && transit) && S && S.inclOf) list[i].incl = S.inclOf(tilt);
      r += rng.range(0.55, 1.35);
    }
    spec.gas.moons.list = list;
  }
  function rings(spec, rng, style, o = {}) {
    const base = {
      saturn: { inner: 1.11, outer: 2.34 }, bright: { inner: 1.35, outer: 2.2 }, narrow: { inner: 1.55, outer: 2.05 },
      dusty: { inner: 1.35, outer: 2.6 }, broad: { inner: 1.28, outer: 2.3 }, pearls: { inner: 1.36, outer: 2.24 },
    }[style];
    spec.gas.rings = {
      enabled: true, style, seed: rng.int(1, 1000000), opacity: 1,
      inner: base.inner * rng.range(0.98, 1.03), outer: base.outer * rng.range(0.96, 1.04),
      tint: o.tint || hex('#d6c6aa'), tint2: o.tint2 || hex('#8f8175'), brightness: o.brightness ?? (style === 'bright' ? 0.9 : 1),
    };
  }

  // ---- family defaults -------------------------------------------------------
  WS.gen.familyDefaults('gas', (spec, rng) => {
    spec.star.azimuth = rng.range(44, 62);
    spec.star.elevation = rng.range(7, 17);
    spec.star.angularRadius = 0.0047;
    spec.display.rotationSpeed = 0.01;
    spec.display.axialTilt = rng.range(-0.3, 0.3);
    spec.camera = { distance: 4.25, yaw: 0, pitch: 0.12, fov: 35, minDistance: 1.12, maxDistance: 60, surfaceRadius: 1.0 };
    spec.gas = {
      flattening: 0.06, tidalStretch: 0, tiltX: 0,
      flow: {
        jets: [[-90, 0], [0, 1], [90, 0]],
        meander: 0.009, meanderFreq: 5.0, wave: 0, waveNumber: 12,
        turbulence: 1, turbSpeed: 0.13, stretch: 2.3, eddies: 0.07, eddyFreq: 17, polar: 1,
        polarStart: 55, travel: 0.62, hexagon: 0, hexLat: 78, billows: 1, stormScale: 1,
      },
      bands: [],
      look: {
        edge: 1, chroma: 0.55, detail: 1, streak: 1, cells: 0.35, cellColor: hex('#fbf6ea'), cellFreq: 34,
        polarColor: hex('#8d8c89'), polarAccent: hex('#6c7380'), polarBlend: 1, fine: 0.035,
        contrast: 1, filament: 1, popups: 0.4, ribbons: 1,
        bandSoft: 0, streakMix: 1, // bake gates; legacy types keep their original maps
      },
      storms: [], wakes: [], festoons: null,
      cirrus: { amount: 0.3, freq: 1, contrast: 1 },
      clouds: { upper: 0.8, color: hex('#f2efe8'), height: 0.0045, drift: 0.0012 },
      optics: {
        minnaert: [0.95, 0.9, 0.86], limbDarkening: 1, absorb: [0, 0, 0],
        haze: 1, hazeColor: [0.92, 0.88, 0.8], hazeTau: 0.08, hazeG: 0.65, hazeHeight: 0.0055,
        rayleigh: 1, rayleighTau: [0.015, 0.036, 0.09], rayleighHeight: 0.0075,
        terminator: 0.045, relief: 1, ambient: 0.0016,
      },
      render: { saturation: 1, contrast: 1, brightness: 1, detail: 1, fineBands: 0.35 },
      animation: { speed: 1, period: 9 },
      aurora: { intensity: 0.5, color: hex('#8f6cff'), color2: hex('#ff6aa8'), colat: 15, width: 2.0, tilt: 10, lon: rng.range(0, Math.PI * 2), double: 0, day: 0.16 },
      // `night` switches the flashes on the dark side on; they are off unless asked for (they read as blinking dots from a distance)
      lightning: { rate: 0.5, color: hex('#cdd9ff'), night: false },
      thermal: { mode: 0, intensity: 0, dayT: 1600, nightT: 800, cloudT: 1500, offset: 0.45, cloudColor: hex('#8a7c76'), cloudMix: 0.82, tint: [1, 1, 1] },
      // used when the viewer switches rings on for a world that was generated without them
      rings: { enabled: false, style: 'broad', seed: 1 + rng.int(1, 999999), opacity: 1, inner: 1.32, outer: 2.2, tint: hex('#c9b9a0'), tint2: hex('#7c7064'), brightness: 1 },
      moons: { visible: true, list: [] },
    };
  });

  /** final grade, calibrated against the AgX output stage */
  function grade(spec, saturation, contrast, exposure = 1, brightness = 1) {
    Object.assign(spec.gas.render, { saturation, contrast, brightness });
    spec.display.exposure = exposure;
  }
  /** per-type camera framing once rings are known */
  function frameCamera(spec, rng) {
    const r = spec.gas.rings;
    if (!r.enabled) return;
    if (r.style === 'dusty') {
      spec.camera.distance = 4.5;
      spec.camera.pitch = rng.range(0.14, 0.24);
    } else {
      spec.camera.distance = Math.max(4.6, r.outer * 2.72);
      spec.camera.pitch = rng.range(0.17, 0.27);
    }
    // lean the pole away from the star so the camera and the light see the same face of the rings
    spec.display.axialTilt = -Math.sign(Math.sin(spec.star.azimuth * DEG) || 1) * Math.abs(spec.display.axialTilt);
    const axis = () => M.m3.apply(M.m3.mul(M.m3.rotZ(spec.display.axialTilt), M.m3.rotX(spec.gas.tiltX)), [0, 1, 0]);
    const sunUp = () => M.v3.dot(axis(), M.v3.fromAzEl(spec.star.azimuth * DEG, spec.star.elevation * DEG));
    const camUp = () => M.v3.dot(axis(), M.v3.fromAzEl(spec.camera.yaw, spec.camera.pitch));
    for (let i = 0; i < 20 && camUp() < 0.19; i++) spec.camera.pitch += 0.015;
    const want = rng.chance(0.74) ? M.clamp(camUp() * rng.range(1.9, 2.4), 0.38, 0.62) : M.clamp(camUp() * rng.range(0.55, 0.65), 0.12, 0.18);
    let best = spec.star.elevation, err = Infinity;
    for (let el = -12; el <= 55; el += 0.5) {
      spec.star.elevation = el;
      const e = Math.abs(sunUp() - want);
      if (e < err) { err = e; best = el; }
    }
    spec.star.elevation = best;
  }
  /** storm anchored near the default view centre (offset in radians) */
  const atView = (spec, off) => wrapPi(viewLon(spec) + off);

  function polarClusterRing(spec, rng, hemi, o) {
    const out = spec.gas.storms;
    const lat = hemi * (o.lat ?? 83.2);
    const n = o.count;
    const r = o.radius ?? 0.047;
    const base = rng.range(0, Math.PI * 2);
    const mk = (la, lo, size) => storm({
      lat: la, lon: lo, a: size, b: size * rng.range(0.82, 1), spin: hemi, v: (o.v ?? 0.28) * rng.range(0.75, 1.15), kind: 3,
      core: jit(o.core, rng, 0.12), body: jit(o.body, rng, 0.1), collar: jit(o.collar, rng, 0.1), moat: o.moat,
      twist: rng.range(1.2, 3.4), h: rng.range(0.52, 0.75), opacity: (o.opacity ?? 1) * rng.range(0.82, 1), filament: 1, angle: rng.range(-1.5, 1.5), seed: rng.int(1, 9999),
    });
    out.push(mk(hemi * 89.2, base, r * 1.1));
    for (let i = 0; i < n; i++) {
      out.push(mk(lat + rng.range(-0.8, 0.8), base + (i / n) * Math.PI * 2 + rng.range(-0.09, 0.09), r * rng.range(0.8, 1.14)));
    }
  }


  /**
   * The polar cyclones of a Jupiter-class giant: one near the pole and a loose cluster round it.  They are not a ring of equals: they differ in size (a few large, a few
   * small), in shape (stretched, seldom round), in how dense and how bright they are, in kind (some are ragged knots, not ordered spirals) and in where they sit (the latitude
   * of each wanders a few degrees and the gaps between them are not equal), where they used to be near-identical stamps at equal spacing round a ring.
   */
  function polarCluster(spec, rng, hemi, o) {
    // (the stream the old ring drew from goes on exactly as it did, so that nothing else about the world moves: that ring is drawn into a list that is dropped, and the
    // cluster that is kept has a stream of its own)
    polarClusterRing({ gas: { storms: [] } }, rng, hemi, o);
    const g = rng.fork(`polar-cluster:${hemi}`), out = spec.gas.storms, r = o.radius ?? 0.047, lat0 = o.lat ?? 83.2;
    const make = (la, lo, a, kind) => storm({
      lat: la, lon: lo, a, b: a * g.range(0.66, 1), spin: hemi, v: (o.v ?? 0.28) * g.range(0.6, 1.3), kind,
      core: jit(o.core, g, 0.2), body: jit(o.body, g, 0.14), collar: jit(o.collar, g, 0.16), moat: o.moat,
      twist: g.range(1.0, 3.8), h: g.range(0.46, 0.78), opacity: (o.opacity ?? 1) * g.range(0.62, 1), filament: g.range(0.8, 1.3), angle: g.range(-1.57, 1.57), seed: g.int(1, 9999),
    });
    out.push(make(hemi * (88.3 + g.range(0, 1.5)), g.range(-Math.PI, Math.PI), r * g.range(0.85, 1.35), 3));
    const n = Math.max(2, Math.round(o.count * g.range(0.4, 0.62)));        // (a handful: a crowd of spirals reads as a pattern)
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 40; k++) {
        const big = g.chance(0.2), small = !big && g.chance(0.4);
        const a = r * (big ? g.range(1.25, 1.7) : small ? g.range(0.35, 0.62) : g.range(0.62, 1.05));
        const la = hemi * (lat0 + g.range(-12, 3)), lo = g.range(-Math.PI, Math.PI);
        if (!fits(out, la, lo, a * 1.1)) continue;
        const st = make(la, lo, a, small || g.chance(0.25) ? 7 : 3);
        if (small) st.opacity *= g.range(0.6, 0.9);
        out.push(st);
        break;
      }
    }
  }

  function scatter(spec, rng, n, make, tries = 30) {
    const list = spec.gas.storms;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < tries; k++) {
        const s = make(i, k);
        if (fits(list, s.lat, s.lon, Math.max(s.a, s.b))) { list.push(storm(s)); break; }
      }
    }
  }
  /** place anticyclones in anticyclonic shear (zones), cyclones in belts */
  function latWithShear(rng, jets, wantBelt, lo, hi) {
    for (let k = 0; k < 40; k++) {
      const la = rng.range(lo, hi) * (rng.chance(0.5) ? 1 : -1);
      if (isBelt(jets, la) === wantBelt) return la;
    }
    return rng.range(lo, hi);
  }

  // ==========================================================================
  // Gas Giant — Jupiter-class: ammonia zones and chromophore belts, great red oval,
  // pearls, barges, festoons, polar cyclone clusters.
  // ==========================================================================
  WS.gen.preset('gas-giant', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'gas-giant');
    g.render.fineBands = 0.4;
    grade(spec, 1.12, 1.12, 1.08);
    const vr = rng.fork('variant-structure');
    // depth, turbulence and storm population change with the variant, not only the hue
    const P = {
      jovian: { look: { sat: 1.3, warm: 0, val: 1.0 }, depth: [0.84, 1.12], turb: 1, jet: 1, fade: 0.14, accent: 0.45, spot: 0.9, spotSize: [0.1, 0.21], junior: 0.55, pearls: 0.85, ovals: [4, 9], knots: [8, 14], ring: 0.16, polar: [5, 8] },
      ochre: { look: { sat: 1.5, warm: 0.07, val: 0.96 }, depth: [0.9, 1.18], turb: 1.1, jet: 1.05, fade: 0.1, accent: 0.6, spot: 0.85, spotSize: [0.12, 0.22], junior: 0.4, pearls: 0.7, ovals: [3, 7], knots: [10, 16], ring: 0.12, polar: [5, 7] },
      slate: { look: { sat: 0.44, warm: -0.11, green: -0.09, val: 0.98 }, depth: [0.58, 0.78], turb: 0.65, jet: 0.8, fade: 0.35, accent: 0.3, spot: 0.5, spotSize: [0.08, 0.14], junior: 0.25, pearls: 0.35, ovals: [6, 11], knots: [4, 9], ring: 0.3, polar: [6, 9] },
      rose: { look: { sat: 1.32, warm: 0.04, val: 0.94, green: -0.08 }, depth: [0.8, 1.05], turb: 0.95, jet: 0.95, fade: 0.08, accent: 0.5, spot: 0.95, spotSize: [0.09, 0.17], junior: 0.7, pearls: 0.75, ovals: [3, 6], knots: [7, 12], ring: 0.08, polar: [4, 6] },
      umber: { look: { sat: 1.12, warm: 0.03, val: 0.92 }, depth: [0.66, 0.78], turb: 1.2, jet: 1.1, fade: 0.05, accent: 0.7, spot: 0.7, spotSize: [0.13, 0.24], junior: 0.45, pearls: 0.6, ovals: [5, 10], knots: [12, 18], ring: 0.2, polar: [7, 10] },
      honey: { look: { sat: 0.95, warm: 0.05, val: 1.08 }, depth: [0.72, 0.92], turb: 0.8, jet: 0.9, fade: 0.2, accent: 0.35, spot: 0.6, spotSize: [0.08, 0.14], junior: 0.35, pearls: 0.9, ovals: [8, 13], knots: [5, 9], ring: 0.14, polar: [4, 6] },
      faded: { look: { sat: 0.7, warm: -0.02, val: 1.03 }, depth: [0.5, 0.68], turb: 0.55, jet: 0.7, fade: 0.55, accent: 0.25, spot: 0.35, spotSize: [0.06, 0.11], junior: 0.2, pearls: 0.3, ovals: [3, 7], knots: [4, 8], ring: 0.35, polar: [3, 5] },
    }[variant];
    const look = P.look;
    // how strongly belts stand out against the zones this season
    const beltDepth = vr.range(P.depth[0], P.depth[1]);
    g.flattening = rng.range(0.058, 0.07);
    spec.display.axialTilt = rng.range(-0.14, 0.14);
    g.flow.jets = jupiterJets(rng).map(([la, u]) => [la, u * P.jet]);
    // research band table (sRGB disc-centre colours), jittered edges and tone per seed
    const T = [[-90, '#8f9093', 0], [-68, '#b4aea2', 0], [-52, '#d3cfc2', 1], [-43, '#e8e6da', 0], [-37, '#bfae98', 1], [-34, '#ebe9dd', 0], [-31, '#b89f85', 1], [-27, '#f6f4ea', 0], [-20, '#b6987c', 1], [-15, '#e2d5c0', 0], [-11, '#ab8e74', 1], [-7, '#f2eddc', 0], [7, '#b7ac9b', 1], [10, '#a8876a', 1], [18, '#f5f2e6', 0], [24, '#bea68d', 1], [31, '#e9e6da', 0], [35, '#c1b8a8', 1], [40, '#d8d3c5', 0], [48, '#aca89e', 1], [68, '#93949a', 0]];
    const fadedSEB = vr.chance(P.fade);
    // one of the belts may be swollen or darkened
    const accentBelt = vr.chance(P.accent) ? vr.pick([-37, -31, 10, 24, 35]) : null;
    const bands = [];
    let prev = -90;
    for (let i = 0; i < T.length; i++) {
      const [a0, col, beltFlag] = T[i];
      const next = i < T.length - 1 ? T[i + 1][0] : 90;
      const jitterDeg = Math.min(2.2, Math.max(0.4, (next - a0) * 0.28));
      const a = i === 0 ? -90 : Math.max(prev + 1.2, a0 + rng.range(-jitterDeg, jitterDeg));
      prev = a;
      let c = tone(hex(col), look);
      const belt = beltFlag === 1;
      if (belt) c = tone(c, { val: beltDepth * (a0 === accentBelt ? 0.76 : 1), sat: a0 === accentBelt ? 1.18 : 1 });
      if (fadedSEB && a0 >= -20 && a0 < -7 && belt) c = mixC(c, tone(hex('#eee6d4'), look), 0.7);
      c = jit(c, rng, 0.07);
      const c2 = belt
        ? jit(tone(hex(rng.pick(['#8a573c', '#9b6a4e', '#6f625c', '#a5704a'])), look), rng, 0.08)
        : jit(tone(hex(rng.pick(['#cfc4b2', '#dcd0ba', '#c3c4c4', '#e8d7bc'])), look), rng, 0.05);
      const eq = a0 === -7;
      const polar = Math.max(0, (Math.abs(a0) - 40) / 40);
      bands.push(band(a, 90, c, c2, {
        h: belt ? rng.range(0.34, 0.46) : rng.range(0.6, 0.72),
        t: belt ? rng.range(0.85, 1.15) : eq ? 0.5 : rng.range(0.22, 0.42) + polar * 0.5,
        up: belt ? 0.08 : eq ? 0.45 : 0.25,
        s: belt ? rng.range(0.4, 0.9) : 0.1, d: belt ? 1.2 : eq ? 1.0 : 0.75,
      }));
    }
    for (let i = 0; i < bands.length - 1; i++) bands[i].b = bands[i + 1].a;
    for (const b of bands) { b.t *= P.turb; b.up *= P.turb; }
    g.bands = bands;
    Object.assign(g.look, {
      polarColor: tone(hex('#85868a'), look), polarAccent: tone(hex(variant === 'slate' ? '#55616f' : '#665f66'), look),
      cellColor: hex('#fbf7ec'), cells: rng.range(0.35, 0.55), chroma: rng.range(0.5, 0.7), streak: 1.05, popups: 0.55,
    });
    g.flow.turbSpeed = rng.range(0.12, 0.15);
    g.flow.eddies = rng.range(0.06, 0.09);
    g.flow.travel = rng.range(0.58, 0.72);
    // Great spot, with its pale hollow and a chaotic wake
    const south = rng.chance(0.82) ? -1 : 1;
    if (vr.chance(P.spot)) {
      const lat = south * vr.range(18.5, 24);
      const lon = atView(spec, vr.range(-0.35, 0.55));
      const a = vr.range(P.spotSize[0], P.spotSize[1]);
      const red = tone(hex(rng.pick(['#b96a4c', '#ac5a42', '#c27c56', '#a96250'])), { sat: 0.92 + (look.sat - 1) * 0.35, warm: look.warm });
      g.storms.push(storm({
        lat, lon, a, b: a * rng.range(0.56, 0.66), spin: south < 0 ? 1 : -1, v: rng.range(0.62, 0.8), kind: 0,
        core: tone(red, { val: 0.9 }), body: mixC(red, hex('#d9ab84'), 0.55), collar: tone(red, { val: 0.78, sat: 1.05 }),
        moat: tone(hex('#f1ecdf'), look), twist: rng.range(1.8, 2.8), h: 0.78, seed: rng.int(1, 9999),
      }));
      g.wakes.push({ lat: lat - south * 2.5, lon: wrapPi(lon - a * 2.1), rx: a * 2.3, ry: 0.09, boost: rng.range(1.1, 1.6) });
    }
    // red junior (Oval BA)
    if (vr.chance(P.junior)) {
      scatter(spec, rng, 1, () => ({
        lat: south * rng.range(31, 35), lon: atView(spec, rng.range(-1.4, 1.4)), a: rng.range(0.055, 0.075), b: 0.04, spin: south < 0 ? 1 : -1,
        v: 0.42, kind: rng.chance(0.5) ? 0 : 1, core: tone(hex('#d9a183'), look), body: tone(hex('#e7c4a8'), look), collar: tone(hex('#a86a52'), look), moat: tone(hex('#efe7d6'), look), twist: 1.6, h: 0.72, seed: rng.int(1, 9999),
      }));
    }
    // string of pearls
    if (vr.chance(P.pearls)) {
      const n = rng.int(6, 9), la = -rng.range(39.5, 42), lo = atView(spec, rng.range(-1.2, -0.4)), step = rng.range(0.22, 0.3);
      for (let i = 0; i < n; i++) {
        g.storms.push(storm({ lat: la + rng.range(-0.7, 0.7), lon: wrapPi(lo + i * step + rng.range(-0.04, 0.04)), a: rng.range(0.026, 0.036), b: rng.range(0.019, 0.025), spin: 1, v: 0.22, kind: 1, core: hex('#f7f4ec'), body: hex('#efeae0'), collar: tone(hex('#9c8b7a'), look), moat: hex('#d8d0c0'), twist: 1.2, h: 0.74, seed: rng.int(1, 9999) }));
      }
    }
    // white ovals in anticyclonic shear
    scatter(spec, rng, vr.int(P.ovals[0], P.ovals[1]), () => {
      const lat = latWithShear(rng, g.flow.jets, false, 9, 55);
      const a = rng.range(0.018, 0.045);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a, b: a * rng.range(0.55, 0.75), spin: lat > 0 ? -1 : 1, v: rng.range(0.16, 0.32), kind: 1, core: hex('#f6f3ea'), body: hex('#ece6da'), collar: tone(hex('#a28e7a'), look), moat: hex('#dcd5c6'), twist: rng.range(0.8, 1.8), h: 0.72, seed: rng.int(1, 9999) };
    });
    // brown barges on the north equatorial belt
    scatter(spec, rng, rng.int(2, 5), () => {
      const a = rng.range(0.05, 0.1);
      return { lat: -south * rng.range(13.5, 17), lon: rng.range(-Math.PI, Math.PI), a, b: a * rng.range(0.2, 0.3), spin: -south < 0 ? -1 : 1, v: rng.range(0.12, 0.2), kind: 2, core: tone(hex('#74493a'), look), body: tone(hex('#8f6a54'), look), collar: tone(hex('#654536'), look), moat: tone(hex('#d9cfbd'), look), twist: 0.9, h: 0.43, opacity: rng.range(0.75, 0.95), angle: rng.range(-0.08, 0.08), seed: rng.int(1, 9999) };
    });
    // small cyclonic knots in belts
    scatter(spec, rng, vr.int(P.knots[0], P.knots[1]), () => {
      const lat = latWithShear(rng, g.flow.jets, true, 12, 62);
      const a = rng.range(0.012, 0.028);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a: a * 1.4, b: a, spin: lat > 0 ? 1 : -1, v: rng.range(0.07, 0.15), kind: 7, core: tone(hex('#8c6a52'), look), body: tone(hex('#d6c6ac'), look), collar: tone(hex('#8a6650'), look), moat: hex('#e6dccb'), twist: rng.range(1.2, 2.4), h: 0.45, opacity: rng.range(0.4, 0.7), angle: rng.range(-0.4, 0.4), seed: rng.int(1, 9999) };
    });
    // hot spots and festoons along the north edge of the equatorial zone
    {
      const count = rng.int(8, 12), lons = [];
      const off = rng.range(0, 1);
      for (let i = 0; i < count; i++) lons.push(wrapPi((i + off + rng.range(-0.22, 0.22)) * (Math.PI * 2 / count)));
      g.festoons = { lat: rng.range(6.2, 8.2), lons, color: tone(hex('#687686'), { sat: 1, warm: look.warm * 0.3 }), bright: hex('#fbf8ee'), length: rng.range(0.3, 0.46), strength: rng.range(0.75, 1.0) };
    }
    polarCluster(spec, rng, 1, { count: vr.int(P.polar[0], P.polar[1]), radius: 0.068 * P.turb, lat: 80.6, core: tone(hex('#a8705c'), look), body: hex('#e2d8c8'), collar: tone(hex('#625e6e'), look), moat: hex('#7c808e') });
    polarCluster(spec, rng, -1, { count: vr.int(P.polar[0], P.polar[1]), radius: 0.092 * P.turb, lat: 79.8, core: tone(hex('#a46a58'), look), body: hex('#e4dac8'), collar: tone(hex('#5e5c6a'), look), moat: hex('#7a808a') });
    g.cirrus = { amount: 0.28, freq: 1, contrast: 1 };
    g.clouds.upper = 0.55;
    Object.assign(g.optics, { rayleighTau: [0.012, 0.03, 0.08], hazeTau: 0.07, hazeColor: [0.9, 0.86, 0.78], minnaert: [0.98, 0.93, 0.88] });
    g.aurora.intensity = rng.range(0.55, 0.85);
    g.lightning.rate = rng.range(0.45, 0.7);
    // keep each variant's own hue family and chroma; never push the cool/slate looks warm
    lockIdentity(spec, {
      jovian: [64, 84, 18, 40], ochre: [65, 86, 22, 44],
      slate: { zones: [225, 260, 2, 14], belts: [55, 90, 3, 17] }, // blue-grey zones, tan-grey belts, no teal
      rose: [15, 42, 18, 44], umber: [52, 82, 14, 36], honey: [72, 96, 16, 38], faded: [60, 95, 4, 24],
    }, { beltH: 0.5 });
    if (vr.chance(P.ring)) rings(spec, rng, variant === 'slate' ? 'narrow' : 'dusty', { tint: hex(variant === 'slate' ? '#9aa2aa' : variant === 'faded' ? '#c0bcb2' : '#b09878'), tint2: hex(variant === 'slate' ? '#626a70' : '#7c6a58') });
    frameCamera(spec, rng);
    moons(spec, rng, rng.int(2, 4), { types: ['sulfur', 'ice', 'rock', 'dark'], minOrbit: 2.4 });
  });

  // ==========================================================================
  // Cold Gas Giant — Saturn-class: golden haze, fine low-contrast banding, polar hexagon,
  // great white storm, and a magnificent ring system.
  // ==========================================================================
  WS.gen.preset('cold-gas-giant', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'cold-gas-giant');
    g.render.fineBands = 1.0;
    grade(spec, 1.1, 1.12, 1.06);
    const vr = rng.fork('variant-structure');
    // sub-band density, hexagon, storms and rings move together with the colourway
    const P = {
      gold: { look: { sat: 1.1 }, sub: [1, 3], hex: 0.82, gws: 0.4, ovals: [4, 9], ring: 0.93, style: 'saturn', haze: [0.2, 0.28], polar: null, fine: 0.07, jet: 1 },
      butterscotch: { look: { sat: 1.38, warm: 0.04 }, sub: [2, 4], hex: 0.9, gws: 0.55, ovals: [6, 11], ring: 0.88, style: 'saturn', haze: [0.24, 0.32], polar: null, fine: 0.08, jet: 1.1 },
      champagne: { look: { sat: 0.68, val: 1.03 }, sub: [1, 2], hex: 0.7, gws: 0.25, ovals: [3, 6], ring: 0.96, style: 'pearls', haze: [0.16, 0.22], polar: ['#c8cecf', '#dcd7c9'], fine: 0.05, jet: 0.85 },
      winter: { look: { sat: 1.05, warm: -0.05 }, sub: [1, 2], hex: 0.85, gws: 0.3, ovals: [4, 8], ring: 0.9, style: 'saturn', haze: [0.18, 0.24], polar: ['#7f98ad', '#a9b3b4'], fine: 0.06, jet: 0.9 },
      copper: { look: { sat: 1.3, warm: 0.08, val: 0.93 }, sub: [2, 4], hex: 0.95, gws: 0.65, ovals: [7, 12], ring: 0.75, style: 'broad', haze: [0.26, 0.34], polar: ['#8a6b5a', '#b39782'], fine: 0.09, jet: 1.15 },
      ivory: { look: { sat: 0.5, val: 1.08, warm: -0.02 }, sub: [0, 2], hex: 0.6, gws: 0.18, ovals: [2, 5], ring: 0.97, style: 'bright', haze: [0.14, 0.2], polar: ['#dfe3e4', '#b9c5cb'], fine: 0.04, jet: 0.75 },
    }[variant];
    const look = P.look;
    g.flattening = rng.range(0.085, 0.102) * (variant === 'ivory' ? 0.85 : 1);
    spec.display.axialTilt = rng.range(0.18, 0.46) * (rng.chance(0.5) ? 1 : -1);
    g.flow.jets = saturnJets(rng).map(([la, u]) => [la, u * P.jet]);
    const T = [[-90, '#9a9586'], [-75, '#c2b59f'], [-60, '#d8c29f'], [-47, '#e9d0ac'], [-40, '#d3b690'], [-28, '#f3dcb8'], [-18, '#ddc29c'], [-8, '#f6e0bd'], [8, '#f9edcd'], [18, '#f2d9b2'], [28, '#d9bb95'], [40, '#f0d9b7'], [47, '#d3b892'], [60, '#e4caa6'], [72, '#c2ad90'], [80, '#a9a392']];
    const bands = [];
    const polarTones = P.polar && P.polar.map(hex);
    for (let i = 0; i < T.length; i++) {
      const [a0, col] = T[i];
      const a = i === 0 ? -90 : a0 + rng.range(-1.5, 1.5);
      let c = tone(hex(col), look);
      if (polarTones && a0 > 30) c = mixC(c, polarTones[a0 > 55 ? 0 : 1], M.clamp((a0 - 28) / 30, 0, 1) * (variant === 'ivory' ? 0.5 : 0.85));
      c = jit(c, rng, 0.045);
      const dark = i % 2 === 0;
      const c2 = jit(tone(hex(dark ? '#c7a57c' : '#f7e8cc'), look), rng, 0.06);
      bands.push(band(a, 90, c, c2, { h: dark ? 0.46 : 0.62, t: dark ? 0.35 : 0.18, up: 0.25, s: 0.1, d: 0.55 }));
      // thin sub-bands: the fine concentric structure of Saturn
      const next = i < T.length - 1 ? T[i + 1][0] : 90;
      const n = vr.int(P.sub[0], P.sub[1]);
      for (let k = 1; k <= n; k++) {
        const la = a0 + ((next - a0) * k) / (n + 1) + rng.range(-1, 1);
        const cc = jit(tone(c, { val: rng.pick([0.9, 0.94, 1.06, 1.08]) }), rng, 0.04);
        bands.push(band(la, 90, cc, c2, { h: rng.range(0.45, 0.62), t: rng.range(0.15, 0.4), up: 0.2, s: 0.08, d: 0.5 }));
      }
    }
    bands.sort((p, q) => p.a - q.a);
    for (let i = 0; i < bands.length - 1; i++) bands[i].b = bands[i + 1].a;
    g.bands = bands;
    Object.assign(g.flow, { turbSpeed: 0.07, eddies: 0.03, meander: 0.005, travel: 0.55, stretch: 3.0, polarStart: 66, hexagon: vr.chance(P.hex) ? 1 : 0, hexLat: vr.range(75.5, 78), billows: 0.45 * P.jet });
    Object.assign(g.look, {
      edge: 0.55, chroma: 0.35, detail: 0.55, streak: 0.8, cells: 0.08, fine: P.fine, popups: 0.12, contrast: 0.9,
      polarColor: polarTones ? polarTones[1] : hex('#9c9889'), polarAccent: polarTones ? polarTones[0] : hex('#7d7c72'), polarBlend: 0.7, ribbons: 0.6,
    });
    // hexagon interior and eye wall
    g.hexColor = polarTones ? polarTones[0] : tone(hex(vr.pick(['#bea57f', '#a9a48f', '#8a9ba8'])), look);
    g.storms.push(storm({ lat: 89.3, lon: 0, a: 0.045, b: 0.045, spin: 1, v: 0.45, kind: 3, core: hex('#4d5560'), body: hex('#a5a8a0'), collar: hex('#6d6b62'), moat: g.hexColor, twist: 2.2, h: 0.4, seed: rng.int(1, 9999) }));
    g.storms.push(storm({ lat: -89.3, lon: 0, a: 0.055, b: 0.055, spin: -1, v: 0.45, kind: 3, core: hex('#6b5a47'), body: hex('#c9b08a'), collar: hex('#8c7458'), moat: hex('#b6a186'), twist: 2.2, h: 0.42, seed: rng.int(1, 9999) }));
    // great white spot with a turbulent tail wrapping its latitude
    if (vr.chance(P.gws)) {
      const lat = rng.range(28, 42) * (rng.chance(0.75) ? 1 : -1);
      const lon = atView(spec, rng.range(-0.3, 0.35));
      g.storms.push(storm({ lat, lon, a: 0.1, b: 0.062, spin: lat > 0 ? -1 : 1, v: 0.5, kind: 5, core: hex('#fffbef'), body: hex('#f8f1df'), collar: hex('#e6d5b4'), moat: hex('#d9c29e'), twist: 2.4, h: 0.85, seed: rng.int(1, 9999) }));
      for (let i = 1; i <= 5; i++) g.wakes.push({ lat: lat + rng.range(-3, 3), lon: wrapPi(lon - i * 0.33), rx: 0.26, ry: 0.07, boost: 2.4 - i * 0.33 });
      g.tail = { lat, lon, length: rng.range(1.8, 4.5), color: hex('#fbf4e4'), strength: rng.range(0.7, 1.0) };
    }
    // small pale and dark ovals
    scatter(spec, rng, vr.int(P.ovals[0], P.ovals[1]), () => {
      const lat = latWithShear(rng, g.flow.jets, rng.chance(0.4), 20, 66);
      const bright = rng.chance(0.65);
      const a = rng.range(0.015, 0.032);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a, b: a * 0.68, spin: lat > 0 ? -1 : 1, v: 0.14, kind: 1, core: bright ? hex('#faf0d8') : hex('#b39a79'), body: bright ? hex('#f1e2c2') : hex('#c4ac8a'), collar: hex('#c3ac8a'), moat: hex('#e3cda8'), twist: 1, h: bright ? 0.66 : 0.42, opacity: rng.range(0.4, 0.65), angle: rng.range(-0.15, 0.15), seed: rng.int(1, 9999) };
    });
    g.cirrus = { amount: 0.35, freq: 0.8, contrast: 0.8 };
    g.clouds = { upper: 0.45, color: hex('#f4ead3'), height: 0.005, drift: 0.001 };
    Object.assign(g.optics, {
      rayleighTau: [0.012, 0.028, 0.075], hazeTau: vr.range(P.haze[0], P.haze[1]), hazeColor: polarTones ? [0.9, 0.92, 0.94] : [0.98, 0.86, 0.64], hazeG: 0.68, hazeHeight: 0.007,
      minnaert: [0.98, 0.92, 0.86], relief: 0.7,
    });
    g.aurora = { ...g.aurora, intensity: rng.range(0.14, 0.28), color: hex('#7f9cff'), color2: hex('#ff7aa0'), colat: 14, width: 1.5, tilt: 1.5 };
    g.lightning.rate = rng.range(0.15, 0.35);
    if (vr.chance(P.ring)) {
      const tints = { champagne: '#dedbd0', copper: '#c2a58a', ivory: '#e6e7e5', winter: '#cfd5d9' };
      const tint = tints[variant] || vr.pick(['#d6cbb8', '#d8d2c6', '#cdbea6', '#d0cbc2', '#c9bcb0']);
      rings(spec, rng, P.style, { tint: hex(tint), tint2: hex(vr.pick(['#8a837b', '#7f7a75', '#8f8378'])) });
    }
    frameCamera(spec, rng);
    moons(spec, rng, rng.int(2, 4), { types: ['ice', 'ice', 'rock', 'tholin', 'dark'], minOrbit: 2.7 });
  });

  // ==========================================================================
  // Temperate Gas Giant — water-cloud deck: brilliant white convective zones, slate-blue belts,
  // towering thunderheads and hurricane-like megastorms.
  // ==========================================================================
  WS.gen.preset('temperate-gas-giant', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'temperate-gas-giant');
    g.render.fineBands = 0.35;
    grade(spec, 1.12, 1.14, 1.02);
    const vr = rng.fork('variant-structure');
    const P = {
      azure: { eq: [10, 14], spacing: [8, 11], mid: 0.62, split: 2, mega: [1, 3], ovals: [6, 12], ring: 0.28, cirrus: 0.55, clouds: 0.9, haze: 0.06 },
      sage: { eq: [12, 17], spacing: [9, 13], mid: 0.55, split: 2, mega: [1, 2], ovals: [4, 9], ring: 0.18, cirrus: 0.45, clouds: 0.8, haze: 0.05 },
      sand: { eq: [9, 12], spacing: [7, 10], mid: 0.58, split: 3, mega: [1, 2], ovals: [5, 10], ring: 0.4, cirrus: 0.35, clouds: 0.7, haze: 0.075 },
      storm: { eq: [14, 18], spacing: [7, 10], mid: 0.72, split: 3, mega: [3, 5], ovals: [8, 14], ring: 0.15, cirrus: 0.7, clouds: 1.05, haze: 0.045 },
      cream: { eq: [11, 16], spacing: [10, 13], mid: 0.5, split: 2, mega: [1, 2], ovals: [7, 12], ring: 0.35, cirrus: 0.5, clouds: 0.85, haze: 0.055 },
      bluebrown: { eq: [8, 12], spacing: [8, 11], mid: 0.66, split: 3, mega: [2, 4], ovals: [5, 11], ring: 0.22, cirrus: 0.6, clouds: 0.95, haze: 0.065 },
    }[variant];
    const pal = {
      azure: { zones: hexes(['#f2f4f4', '#e7eef2', '#f6f3ec', '#dfe9ef']), belts: hexes(['#93acc2', '#a8bfd0', '#7590aa', '#b5c3c8']), zoneAccent: hexes(['#c9dbe6', '#ffffff', '#b9cfdc']), beltAccent: hexes(['#56728e', '#d9e4ea', '#6e8c9e']) },
      sage: { zones: hexes(['#eef2ec', '#e4ece4', '#f4f1e6']), belts: hexes(['#98ab9c', '#b3bfae', '#7c9288', '#a9b6a0']), zoneAccent: hexes(['#cfddd2', '#ffffff']), beltAccent: hexes(['#5f786e', '#dfe6d8', '#8c8a6c']) },
      sand: { zones: hexes(['#f6f1e6', '#eee6d6', '#faf6ee']), belts: hexes(['#c3b299', '#ad9e8c', '#d0c0a4', '#9aa0a8']), zoneAccent: hexes(['#e2d7c2', '#ffffff']), beltAccent: hexes(['#8a7664', '#9db2c2', '#e8dcc4']) },
      storm: { zones: hexes(['#e9eef2', '#dae2ea', '#f4f4f2']), belts: hexes(['#67809a', '#8298b0', '#50667e', '#9aaabb']), zoneAccent: hexes(['#b2c4d6', '#ffffff']), beltAccent: hexes(['#394e66', '#cfdae6']) },
      cream: { zones: hexes(['#f8f4ea', '#f0ece2', '#faf7f0', '#eae5d8']), belts: hexes(['#c9c2b4', '#d8d0be', '#b3ada2', '#ddd8cb']), zoneAccent: hexes(['#fffdf6', '#e6ded0']), beltAccent: hexes(['#9c9385', '#efe8d8', '#b8b2a4']) },
      bluebrown: { zones: hexes(['#e8e6df', '#dfe3e2', '#f0ece2', '#d9dcd6']), belts: hexes(['#7b857f', '#6a7480', '#8c8478', '#989a90']), zoneAccent: hexes(['#c4cecb', '#f8f6f0']), beltAccent: hexes(['#525f66', '#a9aaa0', '#75726a']) },
    }[variant];
    g.flattening = rng.range(0.048, 0.065);
    g.flow.jets = randomJets(rng, { eq: 0.85, eqWidth: vr.range(P.eq[0], P.eq[1]), spacing: vr.range(P.spacing[0], P.spacing[1]), mid: P.mid, eqShoulder: 1.05, polarLimit: 72 });
    g.bands = bandsFromJets(rng, g.flow.jets, pal, { beltTurb: 1.05 * P.mid / 0.62, zoneTurb: 0.55, zoneUp: 0.45, beltStorm: 0.85, zoneStorm: 0.45, split: P.split, jitter: 0.05 });
    Object.assign(g.flow, { turbSpeed: rng.range(0.15, 0.19), eddies: rng.range(0.09, 0.12), eddyFreq: 19, meander: 0.016, travel: 0.55, stretch: 1.9 });
    Object.assign(g.look, {
      cells: rng.range(0.85, 1.0), cellColor: hex('#ffffff'), cellFreq: 30, chroma: 0.55, detail: 1.15, streak: 1.0, popups: 1.0, edge: 1.3,
      polarColor: tone(pal.belts[2], { val: 0.95, sat: 0.8 }), polarAccent: tone(pal.belts[0], { val: 0.7 }), fine: 0.025,
    });
    // hurricane megastorms
    const nStorm = vr.int(P.mega[0], P.mega[1]);
    {
      const south = rng.chance(0.5) ? -1 : 1;
      const lat = south * rng.range(17, 30), a = rng.range(0.15, 0.21);
      g.storms.push(storm({ lat, lon: atView(spec, rng.range(-0.15, 0.45)), a, b: a * rng.range(0.74, 0.86), spin: south > 0 ? 1 : -1, v: rng.range(0.55, 0.7), kind: 5, core: hex('#6f8ba4'), body: hex('#fbfdfd'), collar: hex('#e3edf2'), moat: tone(pal.belts[0], { val: 1.05 }), twist: rng.range(3.0, 4.2), h: 0.88, seed: rng.int(1, 9999) }));
      g.wakes.push({ lat: lat - south * 4, lon: atView(spec, -0.45), rx: 0.4, ry: 0.12, boost: 1.2 });
    }
    scatter(spec, rng, nStorm, () => {
      const lat = rng.range(10, 55) * (rng.chance(0.5) ? 1 : -1), a = rng.range(0.055, 0.11);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a, b: a * rng.range(0.7, 0.9), spin: lat > 0 ? 1 : -1, v: rng.range(0.35, 0.5), kind: 5, core: hex('#7d97ad'), body: hex('#f7fafb'), collar: hex('#dbe7ee'), moat: tone(pal.belts[1], { val: 1.05 }), twist: rng.range(2.6, 4.0), h: 0.82, seed: rng.int(1, 9999) };
    });
    scatter(spec, rng, vr.int(P.ovals[0], P.ovals[1]), () => {
      const lat = latWithShear(rng, g.flow.jets, rng.chance(0.4), 8, 62);
      const a = rng.range(0.018, 0.04);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a, b: a * 0.7, spin: lat > 0 ? -1 : 1, v: rng.range(0.15, 0.3), kind: 1, core: hex('#ffffff'), body: hex('#eef4f6'), collar: tone(pal.belts[0], { val: 0.85 }), moat: hex('#dfe8ec'), twist: rng.range(1, 2.4), h: 0.76, opacity: 0.9, seed: rng.int(1, 9999) };
    });
    polarCluster(spec, rng, 1, { count: rng.int(4, 6), radius: 0.085, lat: 79.5, core: hex('#4e6a82'), body: hex('#f4f8f8'), collar: hex('#6c8498'), moat: tone(pal.belts[2], {}) });
    polarCluster(spec, rng, -1, { count: rng.int(3, 5), radius: 0.1, lat: 78.5, core: hex('#4e6a82'), body: hex('#f4f8f8'), collar: hex('#6c8498'), moat: tone(pal.belts[2], {}) });
    g.cirrus = { amount: P.cirrus, freq: 1.1, contrast: 1.1 };
    g.clouds = { upper: P.clouds, color: hex('#ffffff'), height: 0.0055, drift: 0.0016 };
    Object.assign(g.optics, { rayleighTau: [0.03, 0.07, 0.17], hazeTau: P.haze, hazeColor: [0.94, 0.96, 1.0], minnaert: [0.92, 0.9, 0.88], relief: 1.35 });
    g.aurora = { ...g.aurora, intensity: rng.range(0.2, 0.38), color: hex('#5fe6c8'), color2: hex('#8c7cff'), colat: 16, tilt: 11 };
    g.lightning.rate = rng.range(0.9, 1.4);
    if (vr.chance(P.ring)) rings(spec, rng, variant === 'bluebrown' ? 'broad' : 'bright', { tint: hex(variant === 'cream' || variant === 'sand' ? '#ded7c8' : variant === 'bluebrown' ? '#b8c2c0' : '#d6d9da'), tint2: hex('#8f959a') });
    frameCamera(spec, rng);
    moons(spec, rng, rng.int(2, 4), { types: ['rock', 'ice', 'dark', 'rust'] });
  });

  // ==========================================================================
  // Ice Giant — Neptune / Uranus class: methane-blue decks, subtle banding, dark spots with
  // bright companion cirrus; pale tilted variant with narrow dark rings.
  // ==========================================================================
  WS.gen.preset('ice-giant', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'ice-giant');
    g.render.fineBands = 0.55;
    const vr = rng.fork('variant-structure');
    // Each variant owns its own hue family, band population and storm/haze recipe (natural, low chroma).
    const P = {
      neptune: { sat: 1.12, contrast: 0.85, jets: 'active', lats: [-90, -68, -55, -45, -33, -22, -12, -4, 6, 15, 27, 39, 51, 63, 74], t: [0.25, 0.55], up: [0.1, 0.35], d: 0.55, extra: true, eddies: 0.028, turb: 0.08, billows: 0.3, spot: 1, spotSize: [0.14, 0.2], scooter: [1, 4], cirrus: [0.85, 1.05], clouds: 1.35, absorb: [0.3, 0.075, 0.012], rayleigh: [0.035, 0.09, 0.23], haze: 0.055, hazeColor: [0.86, 0.95, 1.0], chroma: 0.55, detail: 0.55, streak: 1.15, cells: 0.12, blend: 0.6, fine: 0.022, ribbons: 0.35, aurora: '#5ab4ff', ring: 0.3, ringStyle: 'narrow', hood: 0 },
      cobalt: { sat: 1.08, contrast: 0.95, jets: 'active', lats: [-90, -70, -52, -38, -25, -12, 0, 13, 26, 40, 55, 70], t: [0.3, 0.6], up: [0.12, 0.35], d: 0.65, extra: true, eddies: 0.035, turb: 0.095, billows: 0.4, spot: 1, spotSize: [0.1, 0.16], scooter: [2, 5], cirrus: [0.9, 1.15], clouds: 1.5, absorb: [0.33, 0.085, 0.015], rayleigh: [0.04, 0.1, 0.25], haze: 0.045, hazeColor: [0.84, 0.92, 1.0], chroma: 0.6, detail: 0.65, streak: 1.3, cells: 0.16, blend: 0.65, fine: 0.026, ribbons: 0.4, aurora: '#6a9cff', ring: 0.35, ringStyle: 'dusty', hood: 0 },
      uranus: { sat: 0.9, contrast: 0.24, jets: 'uran', lats: [-90, -60, -30, -8, 8, 30, 60], t: [0.08, 0.14], up: [0.05, 0.1], d: 0.2, extra: false, eddies: 0.012, turb: 0.04, billows: 0.1, spot: 0.2, spotSize: [0.07, 0.12], scooter: [0, 2], cirrus: [0.1, 0.16], clouds: 0.35, absorb: [0.22, 0.05, 0.008], rayleigh: [0.03, 0.075, 0.18], haze: 0.12, hazeColor: [0.92, 0.97, 0.98], chroma: 0.22, detail: 0.22, streak: 0.4, cells: 0.04, blend: 0.35, fine: 0.008, ribbons: 0.06, aurora: '#7aa8ff', ring: 0.92, ringStyle: 'narrow', hood: 0.85 },
      slate: { sat: 0.95, contrast: 0.42, jets: 'soft', lats: [-90, -72, -56, -40, -22, -6, 10, 28, 46, 64, 80], t: [0.16, 0.34], up: [0.08, 0.2], d: 0.4, extra: false, eddies: 0.018, turb: 0.055, billows: 0.18, spot: 0.3, spotSize: [0.1, 0.17], scooter: [0, 2], cirrus: [0.55, 0.75], clouds: 0.85, absorb: [0.24, 0.06, 0.012], rayleigh: [0.032, 0.08, 0.2], haze: 0.16, hazeColor: [0.9, 0.88, 0.98], chroma: 0.38, detail: 0.4, streak: 0.75, cells: 0.08, blend: 0.45, fine: 0.014, ribbons: 0.18, aurora: '#9a7cff', ring: 0.45, ringStyle: 'dusty', hood: 0.5 },
      lagoon: { sat: 1.0, contrast: 0.55, jets: 'soft', lats: [-90, -66, -48, -32, -16, -4, 8, 22, 36, 50, 64, 76], t: [0.22, 0.45], up: [0.1, 0.28], d: 0.5, extra: true, eddies: 0.024, turb: 0.07, billows: 0.25, spot: 0.75, spotSize: [0.11, 0.18], scooter: [2, 5], cirrus: [0.7, 0.95], clouds: 1.05, absorb: [0.26, 0.065, 0.01], rayleigh: [0.032, 0.085, 0.21], haze: 0.07, hazeColor: [0.82, 0.96, 0.96], chroma: 0.45, detail: 0.5, streak: 0.95, cells: 0.1, blend: 0.55, fine: 0.018, ribbons: 0.28, aurora: '#5ac8d8', ring: 0.3, ringStyle: 'narrow', hood: 0 },
    }[variant];
    grade(spec, P.sat, 1.14, 1.05);
    const uran = variant === 'uranus';
    const base = {
      neptune: ['#547fb8', '#628dc4', '#456fa8', '#7ba0cd', '#93b8d8'],
      cobalt: ['#3c5f9f', '#496cad', '#314e8c', '#5c80b4', '#7a9bc3'],
      uranus: ['#a9ced0', '#b6d9d9', '#a3c6cc', '#c6deda', '#d4e8e4'],
      slate: ['#8b87a5', '#9a95b1', '#7b7794', '#aca7bd', '#c0bbcd'],
      lagoon: ['#82a8ad', '#92b6b8', '#748f99', '#a8c6c4', '#bcd4d0'],
    }[variant].map(hex);
    g.flattening = rng.range(0.017, 0.028);
    spec.display.axialTilt = uran ? vr.range(0.9, 1.35) * (vr.chance(0.5) ? 1 : -1) : vr.range(-0.45, 0.45);
    const JETS = {
      active: [[0, -1], [18, -0.78], [36, -0.35], [52, 0], [70, 0.62], [80, 0.3], [-17, -0.8], [-34, -0.38], [-50, 0.02], [-68, 0.66], [-80, 0.3]],
      uran: [[0, -0.35], [22, -0.1], [38, 0.45], [58, 0.95], [75, 0.35], [-22, -0.08], [-40, 0.5], [-60, 1], [-76, 0.35]],
      soft: [[0, -0.55], [24, -0.28], [46, 0.18], [68, 0.55], [-24, -0.3], [-48, 0.22], [-70, 0.6]],
    };
    g.flow.jets = finishJets(JETS[P.jets].map(([la, u]) => [la + vr.range(-1.2, 1.2), u * vr.range(0.87, 1.13)]));
    const lats = P.lats;
    const bands = [];
    const contrast = P.contrast;
    const pattern = [3, 1, 0, 2, 1, 0, 3, 1, 0, 2, 0, 1, 2, 0, 3];
    for (let i = 0; i < lats.length; i++) {
      const a = i === 0 ? -90 : lats[i] + vr.range(-2.5, 2.5);
      const c = jit(mixC(base[0], base[pattern[i] % 5], contrast), rng, 0.03 * contrast + 0.01);
      const c2 = jit(mixC(base[0], base[(pattern[i] + 2) % 5], contrast), rng, 0.03);
      bands.push(band(a, 90, c, c2, { h: 0.5 + rng.range(-0.08, 0.08), t: vr.range(P.t[0], P.t[1]), up: vr.range(P.up[0], P.up[1]), s: 0.06, d: P.d }));
    }
    if (P.extra) {
      // darker mid-latitude band, bright polar collar
      bands.push(band(-vr.range(58, 62), 90, tone(base[2], { val: 0.86 }), base[2], { h: 0.45, t: 0.5, up: 0.12, d: 0.7 }));
      bands.push(band(-vr.range(52, 55), 90, base[0], base[1], { h: 0.5, t: 0.3, up: 0.15, d: 0.6 }));
    }
    bands.sort((p, q) => p.a - q.a);
    for (let i = 0; i < bands.length - 1; i++) bands[i].b = bands[i + 1].a;
    g.bands = bands;
    if (P.hood) {
      // bright polar hood on the sunlit pole of the pale, nearly featureless world
      g.hood = { lat: vr.range(48, 58), color: tone(base[4], { sat: 0.7 }), strength: P.hood };
    }
    Object.assign(g.flow, { turbSpeed: P.turb, eddies: P.eddies, eddyFreq: 12, meander: uran ? 0.008 : 0.012, travel: uran ? 0.4 : 0.5, stretch: 3.2, polarStart: 68, billows: P.billows });
    Object.assign(g.look, {
      edge: 1.2, chroma: P.chroma, detail: P.detail, streak: P.streak, cells: P.cells,
      cellColor: mixC(hex('#ffffff'), base[4], 0.3),
      polarColor: base[uran ? 4 : 3], polarAccent: base[uran ? 1 : 2], polarBlend: uran ? 0.35 : P.blend, fine: P.fine,
      popups: uran ? 0 : 0.08, filament: 0.6, ribbons: P.ribbons,
    });
    if (vr.chance(P.spot)) {
      const south = vr.chance(0.75) ? -1 : 1;
      const lat = south * vr.range(17, 28);
      const lon = atView(spec, vr.range(-0.35, 0.35));
      const a = vr.range(P.spotSize[0], P.spotSize[1]) * (uran ? 0.6 : 1);
      g.storms.push(storm({ lat, lon, a, b: a * vr.range(0.46, 0.56), spin: south < 0 ? 1 : -1, v: 0.42, kind: 4, core: tone(base[2], { val: 0.52, sat: 1.05 }), body: tone(base[2], { val: 0.72 }), collar: tone(base[3], { val: 1.03 }), moat: base[3], twist: 1.4, h: 0.35, seed: rng.int(1, 9999) }));
      g.companion = { lat: lat + south * a * 0.66 / DEG, lon, a: a * 1.1, b: a * 0.2, strength: vr.range(0.8, 1.0) };
      if (vr.chance(0.55)) {
        scatter(spec, rng, 1, () => ({ lat: -south * vr.range(35, 55), lon: atView(spec, vr.range(-1.4, 1.4)), a: 0.05, b: 0.032, spin: south, v: 0.25, kind: 4, core: tone(base[2], { val: 0.65 }), body: tone(base[2], { val: 0.82 }), collar: base[4], moat: base[3], twist: 1.2, h: 0.4, seed: rng.int(1, 9999) }));
      }
    }
    // bright methane storms (the "Scooter")
    scatter(spec, rng, vr.int(P.scooter[0], P.scooter[1]), () => {
      const lat = vr.range(28, 62) * (vr.chance(0.65) ? -1 : 1), a = vr.range(0.025, 0.055);
      return { lat, lon: vr.chance(0.6) ? atView(spec, vr.range(-1, 1)) : rng.range(-Math.PI, Math.PI), a: a * 2.4, b: a * 0.7, spin: lat > 0 ? -1 : 1, v: 0.06, kind: 8, core: mixC(hex('#f6fafc'), base[4], 0.3), body: mixC(hex('#f0f8fa'), base[1], 0.45), collar: base[1], moat: base[3], twist: 0.8, h: 0.8, opacity: rng.range(0.8, 1), angle: rng.range(-0.12, 0.12), seed: rng.int(1, 9999) };
    });
    g.cirrus = { amount: uran ? 0.12 : vr.range(P.cirrus[0], P.cirrus[1]), freq: 1, contrast: 1.4 };
    g.clouds = { upper: uran ? 0.35 : P.clouds, color: mixC(hex('#ffffff'), base[4], 0.35), height: 0.006, drift: 0.002 };
    Object.assign(g.optics, {
      absorb: P.absorb, rayleighTau: P.rayleigh, hazeTau: P.haze, hazeColor: P.hazeColor,
      hazeHeight: 0.007, minnaert: [0.92, 0.9, 0.9], relief: 0.8,
    });
    g.aurora = { ...g.aurora, intensity: vr.range(0.08, 0.16), color: hex(P.aurora), color2: hex('#8a78ff'), colat: 22, width: 2.4, tilt: vr.range(18, 34) };
    g.lightning.rate = rng.range(0.05, 0.15);
    // per-variant identity: azure, cobalt, pale cyan-grey, lavender haze and muted teal-grey all survive
    lockIdentity(spec, {
      neptune: [248, 282, 24, 48], cobalt: [255, 285, 28, 52], uranus: [170, 235, 2, 20],
      slate: [272, 320, 5, 26], lagoon: [180, 218, 8, 28],
    }, { hood: true });
    if (vr.chance(P.ring)) {
      const tints = { neptune: ['#8c8c90', '#56545a'], cobalt: ['#8e9298', '#555960'], uranus: ['#8c8c90', '#56545a'], slate: ['#a09aa6', '#6b6572'], lagoon: ['#9aaeb0', '#6a7f82'] };
      if (vr.chance(0.55)) rings(spec, rng, P.ringStyle, { tint: hex(tints[variant][0]), tint2: hex(tints[variant][1]) });
      else rings(spec, rng, 'dusty', { tint: hex('#9fb0c0'), tint2: hex('#70808c') });
    }
    frameCamera(spec, rng);
    if (uran && spec.gas.rings.enabled) spec.camera.pitch = rng.range(0.16, 0.28);
    moons(spec, rng, rng.int(1, 3), { types: ['ice', 'ice', 'dark', 'rock'] });
  });

  // ==========================================================================
  // Hot Gas Giant — warm Jupiter under extreme winds: sulfide and alkali clouds in rust,
  // amber and plum, violently sheared jets, glowing deep layers on the night side.
  // ==========================================================================
  WS.gen.preset('hot-gas-giant', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'hot-gas-giant');
    g.render.fineBands = 0.25;
    const vr = rng.fork('variant-structure');
    const P = {
      rust: { grade: [1.06, 1.08, 1.06, 1.0], eq: [16, 24], spacing: [13, 18], mid: 0.72, split: 3, turb: 1.25, storm: 0.95, stormSize: [0.17, 0.25], vort: [4, 8], ring: 0.08, intensity: [0.75, 1.0], day: [1200, 1350], night: [950, 1050], star: [5200, 6400], cloud: '#f2dcc0', haze: [0.97, 0.68, 0.46], tint: [1, 1, 1] },
      amber: { grade: [1.06, 1.08, 1.06, 1.0], eq: [20, 28], spacing: [11, 16], mid: 0.8, split: 4, turb: 1.45, storm: 1.0, stormSize: [0.2, 0.3], vort: [6, 10], ring: 0.05, intensity: [0.85, 1.1], day: [1300, 1450], night: [1000, 1100], star: [5600, 6800], cloud: '#f5e0bd', haze: [0.99, 0.76, 0.5], tint: [1, 0.98, 0.9] },
      plum: { grade: [0.92, 1.08, 1.04, 0.86], eq: [14, 20], spacing: [16, 21], mid: 0.6, split: 2, turb: 0.95, storm: 0.9, stormSize: [0.13, 0.2], vort: [3, 6], ring: 0.12, intensity: [0.65, 0.9], day: [1150, 1280], night: [900, 1000], star: [4800, 5800], cloud: '#c8a8ae', haze: [0.78, 0.72, 0.7], tint: [0.92, 0.82, 0.78] },
      sulfide: { grade: [1.0, 1.12, 1.04, 0.82], eq: [10, 16], spacing: [18, 24], mid: 0.55, split: 2, turb: 0.8, storm: 0.85, stormSize: [0.11, 0.18], vort: [3, 6], ring: 0.18, intensity: [1.3, 1.6], day: [1500, 1650], night: [880, 970], star: [4900, 6000], cloud: '#b99c7c', cloudUpper: 0.42, cirrus: 0.4, haze: [0.94, 0.72, 0.52], tint: [1, 0.78, 0.62] },
      saffron: { grade: [1.1, 1.1, 1.06, 1.0], eq: [22, 30], spacing: [9, 14], mid: 0.85, split: 4, turb: 1.5, storm: 1.0, stormSize: [0.22, 0.32], vort: [7, 12], ring: 0.04, intensity: [0.9, 1.15], day: [1350, 1500], night: [1050, 1150], star: [5800, 7000], cloud: '#f8e8c6', haze: [0.99, 0.82, 0.58], tint: [1, 1, 0.94] },
      smoke: { grade: [0.98, 1.12, 1.03, 0.72], eq: [12, 18], spacing: [15, 20], mid: 0.62, split: 3, turb: 1.1, storm: 0.9, stormSize: [0.14, 0.22], vort: [4, 8], ring: 0.15, intensity: [1.5, 1.8], day: [1450, 1600], night: [850, 950], star: [4700, 5700], cloud: '#8e725f', cloudUpper: 0.32, cirrus: 0.3, haze: [0.82, 0.6, 0.52], tint: [1, 0.68, 0.58] },
    }[variant];
    grade(spec, ...P.grade);
    const pal = {
      rust: { zones: hexes(['#e3a878', '#d68c5e', '#eec19a', '#c8744e']), belts: hexes(['#8c3f28', '#6c2a20', '#a8532f', '#5a2a2c']), zoneAccent: hexes(['#f6ddb8', '#b85c34', '#e8b07c']), beltAccent: hexes(['#3b1820', '#c46a3c', '#7a2f1e']) },
      amber: { zones: hexes(['#f0c477', '#e3a455', '#f6dca4', '#d68e44']), belts: hexes(['#9c5420', '#733c18', '#b06c2a', '#5e3220']), zoneAccent: hexes(['#fbecc4', '#c2772e']), beltAccent: hexes(['#45220f', '#e0963e', '#8a4a1c']) },
      plum: { zones: hexes(['#ab7d86', '#9c6f7a', '#bd9094', '#8c6370']), belts: hexes(['#42243a', '#33182c', '#552a42', '#402038']), zoneAccent: hexes(['#cba9a4', '#804355']), beltAccent: hexes(['#1c101e', '#96504a', '#4d2440']) },
      sulfide: { zones: hexes(['#c0aa89', '#ab9273', '#d3c1a4', '#9d8369']), belts: hexes(['#5e3628', '#42241c', '#7a4228', '#331a18']), zoneAccent: hexes(['#ddc9a8', '#9a6a44']), beltAccent: hexes(['#2a150f', '#b06838', '#6a3820']) },
      saffron: { zones: hexes(['#ecd39a', '#dcb877', '#f5e4ba', '#c99a55']), belts: hexes(['#8d5828', '#6d3e1c', '#a76c30', '#59331e']), zoneAccent: hexes(['#f9edcb', '#c28838']), beltAccent: hexes(['#3d2412', '#d8953e', '#7d4a1e']) },
      smoke: { zones: hexes(['#a99084', '#94796d', '#bca697', '#7d665e']), belts: hexes(['#4a2c24', '#321e1a', '#65392c', '#261816']), zoneAccent: hexes(['#c9b2a0', '#8a6048']), beltAccent: hexes(['#1e120e', '#a46038', '#513028']) },
    }[variant];
    g.flattening = rng.range(0.035, 0.055);
    spec.display.axialTilt = rng.range(-0.2, 0.2);
    g.flow.jets = randomJets(rng, { eq: 1, eqWidth: vr.range(P.eq[0], P.eq[1]), spacing: vr.range(P.spacing[0], P.spacing[1]), mid: P.mid, eqShoulder: 0.9, polarLimit: 66 });
    // keep the softened edges, but retain the palette contrast and small-scale structure that make
    // the belts read as weather: a narrow belt->zone mix and a modest extra latitude ramp only
    g.bands = bandsFromJets(rng, g.flow.jets, pal, { beltTurb: P.turb, zoneTurb: 0.75, zoneUp: 0.45, beltUp: 0.18, beltStorm: 0.8, zoneStorm: 0.3, split: P.split, soften: [0.08, 0.2], jitter: 0.08 });
    Object.assign(g.flow, { turbSpeed: rng.range(0.16, 0.2), eddies: rng.range(0.1, 0.13), eddyFreq: 13, meander: 0.03, meanderFreq: 3.5, wave: rng.range(0.015, 0.035), waveNumber: rng.int(5, 9), travel: rng.range(0.6, 0.72), stretch: 2.4 });
    Object.assign(g.look, {
      cells: 0.4, cellColor: tone(pal.zoneAccent[0], { val: 1.05 }), chroma: 0.75, detail: 1.2, streak: 1.15, edge: 1.35, popups: 0.42, filament: 1.3,
      bandSoft: rng.range(0.5, 0.9), streakMix: 0.75,
      polarColor: tone(pal.belts[3], { val: 0.9 }), polarAccent: tone(pal.belts[1], { val: 0.75 }), fine: 0.035,
    });
    // giant sheared vortices. Longitude slots come from the world seed so neighbouring seeds
    // never reuse the same oval position; both ovals stay inside the default view.
    if (vr.chance(P.storm)) {
      const south = vr.chance(0.5) ? -1 : 1;
      const a = vr.range(P.stormSize[0], P.stormSize[1]);
      const place = rng.fork('giant-storm');
      const slot = ((spec.seed % 6) + 6) % 6;
      const lonSlot = [-0.7, -0.4, -0.1, 0.2, 0.5, 0.78][slot];
      const lat = south * place.range(15, 34);
      const lon = atView(spec, lonSlot + place.range(-0.1, 0.1));
      g.storms.push(storm({ lat, lon, a, b: a * rng.range(0.4, 0.55), spin: south < 0 ? 1 : -1, v: rng.range(0.75, 0.95), kind: 0, core: tone(pal.belts[1], { val: 0.8 }), body: tone(pal.belts[2], { val: 1.0 }), collar: tone(pal.zones[0], { val: 1.02 }), moat: tone(pal.zoneAccent[0], {}), twist: rng.range(2.6, 3.8), h: 0.72, angle: rng.range(-0.12, 0.12), seed: rng.int(1, 9999) }));
      // a second, smaller vortex on the opposite hemisphere keeps every seed rich in storms
      if (place.chance(0.85)) {
        const a2 = a * place.range(0.55, 0.75);
        const lat2 = -south * place.range(16, 36);
        const lon2 = atView(spec, wrapPi(lonSlot + place.range(-0.55, 0.55) + (place.chance(0.5) ? 0.35 : -0.35)));
        g.storms.push(storm({
          lat: lat2, lon: lon2, a: a2, b: a2 * place.range(0.42, 0.6),
          spin: south < 0 ? -1 : 1, v: place.range(0.5, 0.7), kind: place.chance(0.5) ? 0 : 7,
          core: tone(pal.belts[2], { val: 0.85 }), body: tone(pal.zones[1], {}),
          collar: tone(pal.zones[0], { val: 1.04 }), moat: tone(pal.zoneAccent[0], {}),
          twist: place.range(2.2, 3.4), h: 0.6, angle: place.range(-0.12, 0.12), seed: place.int(1, 9999),
        }));
      }
    }
    scatter(spec, rng, vr.int(P.vort[0], P.vort[1]), () => {
      const lat = vr.range(8, 58) * (vr.chance(0.5) ? 1 : -1), a = vr.range(0.05, 0.12);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a, b: a * rng.range(0.3, 0.55), spin: rng.chance(0.5) ? 1 : -1, v: rng.range(0.3, 0.55), kind: rng.chance(0.5) ? 7 : 2, core: tone(pal.belts[rng.int(0, 3)], { val: 0.8 }), body: tone(pal.zones[rng.int(0, 3)], {}), collar: tone(pal.belts[1], {}), moat: tone(pal.zoneAccent[0], {}), twist: rng.range(2, 3.5), h: rng.range(0.35, 0.7), seed: rng.int(1, 9999) };
    });
    polarCluster(spec, rng, 1, { count: rng.int(3, 5), radius: 0.115, lat: 77, v: 0.35, core: pal.belts[1], body: pal.zones[2], collar: pal.belts[3], moat: pal.belts[0] });
    polarCluster(spec, rng, -1, { count: rng.int(3, 5), radius: 0.115, lat: 77, v: 0.35, core: pal.belts[1], body: pal.zones[2], collar: pal.belts[3], moat: pal.belts[0] });
    g.cirrus = { amount: Math.max(0.45, P.cirrus ?? 0.6), freq: 0.8, contrast: 1.25 };
    g.clouds = { upper: Math.max(0.45, P.cloudUpper ?? 0.75), color: tone(hex(P.cloud), {}), height: 0.006, drift: 0.003 };
    Object.assign(g.optics, {
      rayleighTau: [0.02, 0.035, 0.06], hazeTau: vr.range(0.16, 0.24), hazeColor: P.haze,
      hazeG: 0.7, hazeHeight: 0.0075, minnaert: [0.9, 0.92, 0.94], relief: 1.2,
    });
    g.thermal = { ...g.thermal, mode: 1, intensity: vr.range(P.intensity[0], P.intensity[1]), dayT: Math.round(vr.range(P.day[0], P.day[1])), nightT: Math.round(vr.range(P.night[0], P.night[1])), cloudT: 1100, tint: P.tint };
    // faint sodium/alkali airglow only; no magenta rim on the night-side limb
    g.aurora = { ...g.aurora, intensity: rng.range(0.12, 0.24), color: hex('#c25a38'), color2: hex('#7c3e44'), colat: rng.range(15, 20), width: 1.5, tilt: rng.range(8, 18), day: 0.08 };
    g.lightning.rate = rng.range(0.5, 0.9);
    // rust/amber/plum stay warm, never a pale Gas Giant and never the dark crimson of a Hot Jupiter
    lockIdentity(spec, {
      rust: [40, 60, 28, 55], amber: [60, 85, 26, 55], plum: [330, 360, 14, 36],
      sulfide: [45, 88, 22, 46], saffron: [70, 95, 22, 48], smoke: [25, 58, 18, 40],
    });
    spec.star.intensity = 1.18;
    spec.star.angularRadius = vr.range(0.022, 0.032);
    spec.star.temperature = Math.round(vr.range(P.star[0], P.star[1]));
    g.animation.speed = vr.range(1.5, 1.9);
    if (vr.chance(P.ring)) rings(spec, rng, 'dusty', { tint: hex('#a06a50'), tint2: hex('#704a3a') });
    frameCamera(spec, rng);
    if (rng.chance(0.6)) moons(spec, rng, 1, { types: ['rust', 'sulfur', 'dark'] });
  });

  // ==========================================================================
  // Hot Jupiter — tidally locked inferno: dark absorbing mineral/soot decks, muted ochre and slate
  // zones, an eastward-shifted thermal hotspot, silicate clouds on the night side and limbs, one broad jet.
  // ==========================================================================
  WS.gen.preset('hot-jupiter', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'hot-jupiter');
    g.render.fineBands = 0.2;
    const vr = rng.fork('variant-structure');
    const sf = rng.fork('hot-structure'); // per-seed temperature, deck height, band angle and wave structure
    // Mineral/soot decks: dark absorbing belts, muted ochre or slate zones. No saturated red paint —
    // deep red belongs only to the night-side thermal glow set on g.thermal below.
    const pal = {
      crimson: { zones: hexes(['#6b554a', '#785e50', '#856a58']), belts: hexes(['#191512', '#221c18', '#110e0c']), zoneAccent: hexes(['#987c60', '#a98a6a']), beltAccent: hexes(['#3a2a24', '#947458']), cloud: '#5d4a42' },
      garnet: { zones: hexes(['#504047', '#5d4a50', '#6a5559']), belts: hexes(['#171317', '#20191e', '#100c10']), zoneAccent: hexes(['#856962', '#96766e']), beltAccent: hexes(['#2b2025', '#856356']), cloud: '#493a3c' },
      cinnabar: { zones: hexes(['#8e7757', '#9c8360', '#aa906d']), belts: hexes(['#2e261e', '#3b3026', '#221b16']), zoneAccent: hexes(['#b99a72', '#c8ab83']), beltAccent: hexes(['#4a3828', '#ac8a63']), cloud: '#877055' },
      violet: { zones: hexes(['#5d5b66', '#6a6773', '#76737f']), belts: hexes(['#191820', '#22202a', '#121116']), zoneAccent: hexes(['#8a8492', '#9c95a4']), beltAccent: hexes(['#2d2a35', '#847989']), cloud: '#565361' },
      soot: { zones: hexes(['#4c4844', '#59544f', '#665f58']), belts: hexes(['#100e0d', '#181513', '#0b0908']), zoneAccent: hexes(['#7d746a', '#90857a']), beltAccent: hexes(['#28231f', '#746556']), cloud: '#443e3a' },
    }[variant];
    const P = {
      crimson: { grade: [0.94, 1.02, 1.04, 0.84], latScale: 1, jet: 1, eqJet: 1, split: 3, turb: 1.0, gyre: [0.34, 0.44], vort: [3, 6], spots: [3, 6], festLon: 0, fest: '#7c523c', bright: '#a88260', day: [1050, 1250], night: [700, 820], offset: [0.35, 0.65], shift: [-0.08, 0.02], cloudMix: 0.9, intensity: [0.45, 0.62], star: [4800, 6100], cloudUpper: 0.42, haze: [0.56, 0.5, 0.47], tint: [0.94, 0.2, 0.16], waves: [3, 5], aurora: 0.6, spin: 1.8 },
      garnet: { grade: [0.9, 1.0, 1.02, 0.8], latScale: 0.82, jet: 0.86, eqJet: 1.15, split: 4, turb: 0.82, gyre: [0.3, 0.42], vort: [2, 5], spots: [2, 4], festLon: 1.2, fest: '#654244', bright: '#95736d', day: [980, 1150], night: [620, 730], offset: [1.15, 1.4], shift: [0.0, 0.06], cloudMix: 0.92, intensity: [0.4, 0.56], star: [4600, 5600], cloudUpper: 0.32, haze: [0.5, 0.45, 0.47], tint: [0.88, 0.18, 0.18], waves: [2, 4], aurora: 0.25, spin: 1.6, cloudT: 1050 },
      cinnabar: { grade: [0.96, 1.04, 1.06, 0.9], latScale: 1.18, jet: 1.2, eqJet: 0.9, split: 4, turb: 1.3, gyre: [0.38, 0.5], vort: [5, 9], spots: [5, 9], festLon: -0.25, fest: '#98714c', bright: '#c5a078', day: [1150, 1350], night: [820, 950], offset: [0.2, 0.45], shift: [-0.02, 0.06], cloudMix: 0.88, intensity: [0.5, 0.7], star: [5400, 6500], cloudUpper: 0.55, haze: [0.6, 0.53, 0.45], tint: [0.98, 0.24, 0.18], waves: [5, 8], aurora: 0.5, spin: 1.95 },
      violet: { grade: [0.88, 0.98, 1.02, 0.8], latScale: 0.9, jet: 1.05, eqJet: 0.8, split: 3, turb: 0.7, gyre: [0.28, 0.36], vort: [3, 6], spots: [3, 5], festLon: 0.4, fest: '#6d6376', bright: '#a096a6', day: [1020, 1200], night: [680, 780], offset: [0.45, 0.7], shift: [-0.06, 0.02], cloudMix: 0.9, intensity: [0.42, 0.6], star: [5000, 6000], cloudUpper: 0.4, haze: [0.52, 0.5, 0.56], tint: [0.84, 0.2, 0.28], waves: [3, 6], aurora: 0.75, spin: 1.7 },
      soot: { grade: [0.9, 1.0, 1.02, 0.78], latScale: 1.05, jet: 0.95, eqJet: 0.85, split: 3, turb: 0.9, gyre: [0.36, 0.48], vort: [4, 7], spots: [4, 7], festLon: Math.PI, fest: '#6b5c50', bright: '#9c8c7d', festStrength: [0.45, 0.65], day: [1040, 1230], night: [640, 750], offset: [-1.35, -1.05], shift: [-0.1, -0.02], cloudMix: 0.9, cloudT: 1000, intensity: [0.42, 0.58], star: [4700, 5800], cloudUpper: 0.24, cloudColor: '#6e584c', haze: [0.48, 0.45, 0.43], tint: [0.9, 0.2, 0.16], waves: [4, 7], aurora: 0.15, spin: 1.55 },
    }[variant];
    // grade brightness controls the albedo only, so the thermal glow survives on a near-black deck
    grade(spec, ...P.grade);
    g.flattening = vr.range(0.0, 0.015);
    g.tidalStretch = vr.range(0.012, 0.035);
    spec.display.tidallyLocked = true;
    spec.display.axialTilt = 0;
    const jets = [[0, 1], [14, 0.86], [28, 0.42], [42, -0.06], [55, -0.28], [70, 0.08], [-14, 0.86], [-28, 0.42], [-42, -0.06], [-55, -0.28], [-70, 0.08]];
    const temp = sf.range(-0.12, 0.12);       // thermal deck temperature offset
    const cloudH = sf.range(0.0045, 0.0095);  // silicate/soot cloud-top height
    g.tiltX = sf.range(-0.13, 0.13);          // band angle as seen from the default camera
    const latScale = P.latScale * sf.range(0.96, 1.04);
    g.flow.jets = finishJets(jets.map(([la, u]) => [la * latScale + vr.range(-1.2, 1.2), u * P.jet * (Math.abs(la) < 30 ? P.eqJet : 1)]));
    g.bands = bandsFromJets(rng, g.flow.jets, pal, { beltTurb: P.turb, zoneTurb: 0.7, zoneUp: 0.3, beltUp: 0.15, split: P.split, soften: [0.08, 0.18], jitter: 0.08 });
    Object.assign(g.flow, { turbSpeed: vr.range(0.13, 0.17), eddies: 0.09, eddyFreq: 10, meander: sf.range(0.028, 0.058), meanderFreq: sf.range(2.4, 5.2), wave: sf.range(0.012, 0.055), waveNumber: sf.int(P.waves[0], P.waves[1]), travel: sf.range(0.74, 0.92), stretch: sf.range(1.8, 2.6), polarStart: 62 });
    Object.assign(g.look, {
      cells: 0.25, cellColor: tone(pal.zoneAccent[1], { val: 1.05 }), chroma: 0.6, detail: 1.0,
      streak: 0.6, edge: 1.25, popups: 0.28, filament: 1.0,
      bandSoft: sf.range(0.4, 0.8), streakMix: 0.38,
      polarColor: tone(pal.belts[0], { val: 0.95 }), polarAccent: tone(pal.belts[1], { val: 0.85 }), fine: 0.028,
    });
    // Rossby gyres flanking the substellar point (Matsuno-Gill pattern)
    for (const h of [1, -1]) {
      g.storms.push(storm({ lat: h * vr.range(34, 42), lon: vr.range(-0.85, -0.5), a: vr.range(P.gyre[0], P.gyre[1]), b: vr.range(0.16, 0.2), spin: -h, v: vr.range(0.4, 0.55), kind: 7, core: pal.zoneAccent[0], body: pal.zones[0], collar: pal.belts[0], moat: pal.zones[1], twist: 2.4, h: 0.55, opacity: 0.5, seed: rng.int(1, 9999) }));
    }
    scatter(spec, rng, vr.int(P.vort[0], P.vort[1]), () => {
      const lat = vr.range(25, 65) * (vr.chance(0.5) ? 1 : -1), a = vr.range(0.06, 0.13);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a, b: a * 0.55, spin: vr.chance(0.5) ? 1 : -1, v: 0.35, kind: 7, core: pal.zoneAccent[0], body: pal.zones[2], collar: pal.belts[1], moat: pal.zones[1], twist: 2.5, h: 0.6, opacity: 0.6, seed: rng.int(1, 9999) };
    });
    // compact equatorial hot spots: short, broken and locally glowing, never long straight red streaks
    {
      const count = vr.int(P.spots[0], P.spots[1]), lons = [], off = vr.range(0, 1);
      for (let i = 0; i < count; i++) lons.push(wrapPi(P.festLon + (i + off + vr.range(-0.18, 0.18)) * (Math.PI * 2 / count)));
      g.festoons = {
        lat: vr.range(-6, 6), lons,
        color: hex(P.fest), bright: hex(P.bright), length: vr.range(0.07, 0.12),
        strength: vr.range(...(P.festStrength || [0.45, 0.6])), emissive: 1.0, style: 'broken',
      };
    }
    g.cirrus = { amount: 0.55, freq: 0.7, contrast: 1.2 };
    g.clouds = { upper: Math.max(0.32, P.cloudUpper), color: hex(pal.cloud), height: cloudH, drift: 0.0 };
    Object.assign(g.optics, {
      rayleighTau: [0.012, 0.015, 0.022], hazeTau: vr.range(0.07, 0.1),
      hazeColor: P.haze, hazeG: 0.78, hazeHeight: Math.min(0.0095, cloudH + 0.002),
      minnaert: [0.92, 0.92, 0.92], relief: 0.9, ambient: 0.0004,
      terminator: 0.05, // thermal red dies quickly across the terminator instead of streaking into day
    });
    // Day side is muted reflected mineral colour; the only hot red is this weak, offset thermal
    // contribution, which peaks at the shifted hot spot and on the night side.
    g.thermal = {
      mode: 2, intensity: vr.range(P.intensity[0], P.intensity[1]),
      cloudMix: P.cloudMix,
      dayT: Math.round(M.clamp(vr.range(P.day[0], P.day[1]) * (1 + temp), 900, 1400)),
      nightT: Math.round(M.clamp(vr.range(P.night[0], P.night[1]) * (1 + temp), 600, 1000)),
      cloudT: Math.round(M.clamp((P.cloudT || 1250) * (1 + 0.5 * temp), 950, 1250)),
      offset: vr.range(P.offset[0], P.offset[1]), shift: vr.range(P.shift[0], P.shift[1]),
      cloudColor: hex(P.cloudColor || pal.cloud), tint: P.tint,
    };
    g.aurora = { ...g.aurora, intensity: vr.chance(0.6) ? vr.range(0.02, 0.06) * P.aurora / 0.6 : 0.0, color: hex(variant === 'violet' ? '#6b567a' : '#8a4638'), color2: hex('#5a2e2a'), colat: 22, width: 2.2, tilt: 14, day: 0.06 };
    // keep the dark haze out of the clamp; each muted variant keeps its own oxidised/slate family
    lockIdentity(spec, {
      crimson: [25, 65, 4, 18], garnet: [0, 60, 2, 16], cinnabar: [40, 80, 5, 20],
      violet: [250, 320, 2, 14], soot: [25, 75, 2, 12],
    }, { polar: false });
    g.lightning.rate = 0;
    g.animation.speed = P.spin;
    spec.display.rotationSpeed = 0.0;
    spec.star.intensity = 1.12;
    spec.star.angularRadius = vr.range(0.055, 0.085);
    spec.star.temperature = Math.round(vr.range(P.star[0], P.star[1]));
    spec.star.azimuth = -rng.range(58, 78);
    spec.star.elevation = rng.range(4, 12);
    spec.display.exposure = Math.max(spec.display.exposure, 1.0);
    spec.display.bloom = 0.9;
    spec.camera.pitch = rng.range(0.1, 0.2);
  });

  // ==========================================================================
  // Gas Methane — turquoise world: dark teal belts, brilliant methane-ice streaks and storms.
  // ==========================================================================
  WS.gen.preset('gas-methane', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'gas-methane');
    g.render.fineBands = 0.55;
    grade(spec, 1.12, 1.14, 1.04);
    const vr = rng.fork('variant-structure');
    const P = {
      teal: { eq: -0.9, eqWidth: [11, 17], spacing: [9, 13], mid: 0.68, split: 3, turb: 1.0, spot: [0.12, 0.18], oval: [3, 7], knots: [5, 10], cirrus: [0.7, 0.9], clouds: 1.0, ring: 0.38, style: 'broad', absorb: [0.26, 0.05, 0.03], rayleigh: [0.025, 0.1, 0.2], haze: [0.78, 0.97, 0.97], tint: '#a9c6c8' },
      aqua: { eq: 0.9, eqWidth: [13, 19], spacing: [8, 12], mid: 0.74, split: 4, turb: 1.15, spot: [0.14, 0.2], oval: [4, 9], knots: [7, 12], cirrus: [0.8, 1.05], clouds: 1.1, ring: 0.3, style: 'bright', absorb: [0.24, 0.055, 0.025], rayleigh: [0.028, 0.105, 0.21], haze: [0.8, 0.95, 1.0], tint: '#b3ccd6' },
      emerald: { eq: -0.85, eqWidth: [10, 14], spacing: [10, 15], mid: 0.58, split: 2, turb: 0.8, spot: [0.1, 0.15], oval: [2, 5], knots: [4, 8], cirrus: [0.55, 0.75], clouds: 0.85, ring: 0.25, style: 'narrow', absorb: [0.22, 0.07, 0.02], rayleigh: [0.022, 0.085, 0.18], haze: [0.82, 0.98, 0.9], tint: '#a6c7bb' },
      indigo: { eq: 0.95, eqWidth: [15, 21], spacing: [7, 11], mid: 0.8, split: 4, turb: 1.25, spot: [0.16, 0.22], oval: [5, 10], knots: [8, 14], cirrus: [0.75, 1.0], clouds: 1.15, ring: 0.4, style: 'broad', absorb: [0.3, 0.06, 0.035], rayleigh: [0.03, 0.11, 0.25], haze: [0.75, 0.85, 1.0], tint: '#aeb8cf' },
      celadon: { eq: 0.8, eqWidth: [17, 23], spacing: [12, 17], mid: 0.45, split: 2, turb: 0.6, spot: [0.08, 0.13], oval: [2, 5], knots: [3, 7], cirrus: [0.5, 0.7], clouds: 0.8, ring: 0.45, style: 'pearls', absorb: [0.18, 0.04, 0.016], rayleigh: [0.02, 0.07, 0.16], haze: [0.93, 0.97, 0.9], tint: '#d2dbca' },
      petrol: { eq: -0.95, eqWidth: [8, 12], spacing: [6, 10], mid: 0.9, split: 4, turb: 1.35, spot: [0.18, 0.25], oval: [5, 9], knots: [10, 16], cirrus: [0.65, 0.85], clouds: 0.9, ring: 0.22, style: 'narrow', absorb: [0.32, 0.07, 0.04], rayleigh: [0.035, 0.12, 0.27], haze: [0.7, 0.82, 0.9], tint: '#9aafb4' },
    }[variant];
    const pal = {
      teal: { zones: hexes(['#a9d8d3', '#c2e7e1', '#90cbcb', '#d3ece4']), belts: hexes(['#376f78', '#285c6c', '#4b8990', '#214f60']), zoneAccent: hexes(['#e8f7f3', '#68aeb5']), beltAccent: hexes(['#1b4459', '#76b5ad', '#2e6267']) },
      aqua: { zones: hexes(['#b2dce7', '#cdeaf1', '#97cadb']), belts: hexes(['#417f9b', '#2d6583', '#5295aa', '#27546d']), zoneAccent: hexes(['#ebf8fa', '#6eaac4']), beltAccent: hexes(['#1d4863', '#86bfcb']) },
      emerald: { zones: hexes(['#add9c4', '#c9e5d5', '#93c8b1']), belts: hexes(['#397c69', '#2a6157', '#4b8f78', '#254b46']), zoneAccent: hexes(['#e8f6ed', '#6eae99']), beltAccent: hexes(['#183d37', '#8dbfa0']) },
      indigo: { zones: hexes(['#98c3db', '#b6d8ea', '#7fb0cc']), belts: hexes(['#34558a', '#27406c', '#436b9a', '#22345e']), zoneAccent: hexes(['#e2f0f8', '#6798c3']), beltAccent: hexes(['#1d2d53', '#6eabb8']) },
      celadon: { zones: hexes(['#e2eee0', '#edf4e8', '#d7e7dc', '#f3f6eb']), belts: hexes(['#93ad9a', '#7d9a8b', '#a9bfa9', '#6f8d83']), zoneAccent: hexes(['#fafcf5', '#c4d7c6']), beltAccent: hexes(['#5f7b6e', '#d9e6d7']) },
      petrol: { zones: hexes(['#9fc0c9', '#b6d0d4', '#87aab8', '#c9dade']), belts: hexes(['#14394b', '#1d4a5c', '#0d2b3d', '#2b5666']), zoneAccent: hexes(['#d7ecef', '#4f818d']), beltAccent: hexes(['#0a202f', '#5d92a0']) },
    }[variant];
    g.flattening = rng.range(0.035, 0.055);
    g.flow.jets = randomJets(rng, { eq: P.eq, eqWidth: vr.range(P.eqWidth[0], P.eqWidth[1]), spacing: vr.range(P.spacing[0], P.spacing[1]), mid: P.mid, polarLimit: 70 });
    g.bands = bandsFromJets(rng, g.flow.jets, pal, { beltTurb: P.turb, zoneTurb: 0.4, zoneUp: 0.55, beltUp: 0.15, beltStorm: 0.5, split: P.split, jitter: 0.07 });
    Object.assign(g.flow, { turbSpeed: rng.range(0.13, 0.17), eddies: rng.range(0.07, 0.1), eddyFreq: 15, meander: 0.022, meanderFreq: 4, wave: rng.range(0, 0.02), travel: rng.range(0.68, 0.82), stretch: 2.8 });
    Object.assign(g.look, { cells: 0.3, cellColor: hex('#f2fffc'), chroma: 0.6, detail: 0.95, streak: 1.35, edge: 1.1, popups: 0.45, filament: 1.2, polarColor: tone(pal.belts[2], { val: 0.95, sat: 0.85 }), polarAccent: pal.belts[3], fine: 0.045 });
    {
      const south = rng.chance(0.5) ? -1 : 1;
      const a = vr.range(P.spot[0], P.spot[1]);
      g.storms.push(storm({ lat: south * vr.range(18, 32), lon: atView(spec, vr.range(-0.35, 0.35)), a, b: a * vr.range(0.5, 0.62), spin: south < 0 ? 1 : -1, v: rng.range(0.55, 0.75), kind: rng.chance(0.55) ? 0 : 4, core: tone(pal.belts[3], { val: 0.75 }), body: pal.belts[1], collar: tone(pal.zones[1], { val: 1.05 }), moat: pal.zones[3] || pal.zones[1], twist: rng.range(2, 3.2), h: 0.5, seed: rng.int(1, 9999) }));
      if (rng.chance(0.7)) g.companion = { lat: g.storms[0].lat + (south * a * 0.7) / DEG, lon: g.storms[0].lon, a: a * 0.95, b: a * 0.17, strength: 0.8 };
    }
    scatter(spec, rng, vr.int(P.oval[0], P.oval[1]), () => {
      const lat = latWithShear(rng, g.flow.jets, false, 10, 58), a = rng.range(0.025, 0.065);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a, b: a * rng.range(0.45, 0.65), spin: lat > 0 ? -1 : 1, v: rng.range(0.18, 0.35), kind: 1, core: hex('#f4fffd'), body: pal.zoneAccent[0], collar: pal.belts[0], moat: pal.zones[0], twist: rng.range(1.2, 2.4), h: 0.76, seed: rng.int(1, 9999) };
    });
    scatter(spec, rng, vr.int(P.knots[0], P.knots[1]), () => {
      const lat = latWithShear(rng, g.flow.jets, true, 8, 64), a = rng.range(0.018, 0.045);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a: a * 1.3, b: a * 0.75, spin: lat > 0 ? 1 : -1, v: rng.range(0.15, 0.3), kind: 7, core: pal.belts[3], body: pal.zones[2], collar: pal.belts[1], moat: pal.zones[1], twist: rng.range(1.5, 3), h: 0.45, opacity: 0.7, seed: rng.int(1, 9999) };
    });
    polarCluster(spec, rng, 1, { count: rng.int(3, 6), radius: 0.085, lat: 79.5, core: pal.belts[3], body: pal.zones[1], collar: pal.belts[1], moat: pal.belts[2] });
    polarCluster(spec, rng, -1, { count: rng.int(3, 5), radius: 0.095, lat: 79, core: pal.belts[3], body: pal.zones[1], collar: pal.belts[1], moat: pal.belts[2] });
    g.cirrus = { amount: vr.range(P.cirrus[0], P.cirrus[1]), freq: 0.9, contrast: 1.35 };
    g.clouds = { upper: P.clouds, color: mixC(hex('#f7fcfb'), pal.zones[0], 0.25), height: 0.0058, drift: 0.0022 };
    Object.assign(g.optics, { absorb: P.absorb, rayleighTau: P.rayleigh, hazeTau: 0.07, hazeColor: P.haze, hazeHeight: 0.0065, minnaert: [0.94, 0.9, 0.88] });
    g.aurora = { ...g.aurora, intensity: vr.range(0.28, 0.45), color: hex('#7a62ff'), color2: hex('#40d0ff'), colat: 17, tilt: vr.range(8, 20) };
    g.lightning.rate = rng.range(0.3, 0.55);
    // turquoise, aqua, emerald, indigo, pale celadon and deep petrol keep their own hue/chroma
    lockIdentity(spec, {
      teal: [170, 205, 20, 50], aqua: [190, 225, 18, 48], emerald: [135, 175, 16, 45],
      indigo: [245, 285, 20, 52], celadon: [105, 150, 4, 24], petrol: [200, 242, 28, 56],
    });
    if (vr.chance(P.ring)) rings(spec, rng, P.style, { tint: hex(P.tint), tint2: hex('#5f7d82') });
    frameCamera(spec, rng);
    moons(spec, rng, rng.int(1, 3), { types: ['ice', 'dark', 'rock', 'tholin'] });
  });

  // ==========================================================================
  // Gas Hydrogen — a colossus: very oblate, dozens of narrow jets, amber and slate decks under
  // a deep blue Rayleigh atmosphere, immense auroral ovals and constant lightning.
  // ==========================================================================
  WS.gen.preset('gas-hydrogen', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'gas-hydrogen');
    g.render.fineBands = 0.75;
    grade(spec, 1.02, 1.12, 1.06);
    const vr = rng.fork('variant-structure');
    const P = {
      amber: { eqWidth: [7.5, 10], spacing: [4.6, 6.2], mid: 0.7, split: 2, jet: 1, spot: [0.08, 0.13], small: [14, 22], polar: [7, 9], cirrus: 0.3, clouds: 0.5, rayleigh: [0.04, 0.11, 0.3], aurora: [1.8, 2.3], ring: 0.3, style: 'broad', tint: '#d8c8ac' },
      copper: { eqWidth: [8, 11], spacing: [5.2, 7], mid: 0.78, split: 3, jet: 1.15, spot: [0.1, 0.16], small: [18, 26], polar: [8, 10], cirrus: 0.38, clouds: 0.6, rayleigh: [0.045, 0.12, 0.32], aurora: [2.0, 2.5], ring: 0.2, style: 'dusty', tint: '#c6a88e' },
      steel: { eqWidth: [9, 13], spacing: [6, 8], mid: 0.62, split: 2, jet: 0.85, spot: [0.07, 0.11], small: [10, 17], polar: [5, 7], cirrus: 0.25, clouds: 0.42, rayleigh: [0.05, 0.13, 0.34], aurora: [1.5, 2.0], ring: 0.45, style: 'broad', tint: '#c4c8cf' },
      rosegold: { eqWidth: [10, 14], spacing: [7, 9], mid: 0.68, split: 3, jet: 0.95, spot: [0.09, 0.14], small: [12, 20], polar: [6, 8], cirrus: 0.34, clouds: 0.55, rayleigh: [0.042, 0.115, 0.31], aurora: [1.6, 2.1], ring: 0.35, style: 'pearls', tint: '#d8bdb2' },
      bronze: { eqWidth: [6, 9], spacing: [3.8, 5.4], mid: 0.82, split: 4, jet: 1.25, spot: [0.12, 0.18], small: [22, 30], polar: [9, 12], cirrus: 0.45, clouds: 0.7, rayleigh: [0.048, 0.13, 0.35], aurora: [2.2, 2.7], ring: 0.15, style: 'narrow', tint: '#b89a76' },
      frost: { eqWidth: [12, 16], spacing: [8, 11], mid: 0.55, split: 2, jet: 0.75, spot: [0.06, 0.1], small: [8, 14], polar: [4, 6], cirrus: 0.22, clouds: 0.38, rayleigh: [0.055, 0.14, 0.36], aurora: [1.3, 1.8], ring: 0.5, style: 'bright', tint: '#dbe4e8' },
    }[variant];
    const pal = {
      amber: { zones: hexes(['#ecd09a', '#d8b476', '#f4e2b8', '#aeb4c8']), belts: hexes(['#8c5c30', '#565a7c', '#a87a44', '#46405e']), zoneAccent: hexes(['#fcf0d0', '#9cb0dc', '#c8964e']), beltAccent: hexes(['#32305a', '#7c96cc', '#9a5c28']) },
      copper: { zones: hexes(['#dcae82', '#c8885c', '#ead0b0', '#98a6c4']), belts: hexes(['#7c3c2c', '#44486e', '#9a5434', '#3c2a40']), zoneAccent: hexes(['#f4dcc0', '#8ea4d0']), beltAccent: hexes(['#261c3c', '#c07448', '#566ca4']) },
      steel: { zones: hexes(['#ded2b4', '#aab6ca', '#ece6d4', '#c2bcae']), belts: hexes(['#4c5a7c', '#34405e', '#6e6c88', '#80664a']), zoneAccent: hexes(['#f8f2de', '#7a98c8']), beltAccent: hexes(['#202c4a', '#c09860']) },
      rosegold: { zones: hexes(['#ecc2ae', '#d6a294', '#f6dccc', '#b0aed0']), belts: hexes(['#8a4a62', '#52426e', '#a86a66', '#40345a']), zoneAccent: hexes(['#fcece0', '#9aa0d2']), beltAccent: hexes(['#2a1c40', '#c8906c']) },
      bronze: { zones: hexes(['#e0c49a', '#c9a474', '#efe0bd', '#b6b6bd']), belts: hexes(['#70482e', '#4a425f', '#8d6038', '#3a3452']), zoneAccent: hexes(['#f6e8cc', '#a8b6cf']), beltAccent: hexes(['#2b2a48', '#b88652']) },
      frost: { zones: hexes(['#e6eef2', '#cddbe6', '#f4f3ea', '#bccbd8']), belts: hexes(['#6a7e9c', '#485a7c', '#8a93a8', '#8c7258']), zoneAccent: hexes(['#fafbf7', '#8fb0d0']), beltAccent: hexes(['#2c3f61', '#c5b392']) },
    }[variant];
    g.flattening = rng.range(0.082, 0.1);
    spec.display.axialTilt = rng.range(-0.25, 0.25);
    g.flow.jets = randomJets(rng, { eq: 0.9 * P.jet, eqWidth: vr.range(P.eqWidth[0], P.eqWidth[1]), spacing: vr.range(P.spacing[0], P.spacing[1]), mid: P.mid, eqShoulder: 1.08, polarLimit: 74 });
    g.bands = bandsFromJets(rng, g.flow.jets, pal, { beltTurb: P.jet, zoneTurb: 0.38, zoneUp: 0.2, beltUp: 0.08, beltStorm: 0.9, zoneStorm: 0.25, split: P.split, jitter: 0.07, soften: [0.05, 0.55] });
    Object.assign(g.flow, { turbSpeed: rng.range(0.11, 0.14), eddies: rng.range(0.08, 0.1), eddyFreq: 26, meander: 0.007, meanderFreq: 7, travel: rng.range(0.6, 0.72), stretch: 2.5 });
    Object.assign(g.look, { cells: 0.5, cellColor: hex('#fff8e8'), cellFreq: 44, chroma: 0.6, detail: 1.1, streak: 1.15, edge: 0.7, popups: 0.7, polarColor: hex('#6d7a96'), polarAccent: hex('#46506c'), fine: 0.05 });
    const south = rng.chance(0.5) ? -1 : 1;
    {
      const a = vr.range(P.spot[0], P.spot[1]);
      g.storms.push(storm({ lat: south * vr.range(20, 34), lon: atView(spec, rng.range(-0.3, 0.45)), a, b: a * rng.range(0.55, 0.7), spin: south < 0 ? 1 : -1, v: 0.65, kind: 0, core: tone(pal.belts[1], { val: 0.9, warm: 0.08 }), body: mixC(pal.belts[2], pal.zones[1], 0.35), collar: pal.belts[1], moat: pal.zones[2], twist: 2.6, h: 0.76, seed: rng.int(1, 9999) }));
      g.wakes.push({ lat: south * 22, lon: atView(spec, -0.35), rx: 0.28, ry: 0.07, boost: 1.1 });
    }
    scatter(spec, rng, vr.int(P.small[0], P.small[1]), () => {
      const anti = rng.chance(0.6);
      const lat = latWithShear(rng, g.flow.jets, !anti, 8, 66), a = rng.range(0.012, 0.032);
      return { lat, lon: rng.chance(0.5) ? atView(spec, rng.range(-1.5, 1.5)) : rng.range(-Math.PI, Math.PI), a: a * (anti ? 1 : 1.5), b: a * 0.7, spin: anti ? (lat > 0 ? -1 : 1) : lat > 0 ? 1 : -1, v: rng.range(0.14, 0.28), kind: anti ? 1 : 7, core: anti ? hex('#fff4e0') : pal.belts[1], body: anti ? pal.zoneAccent[0] : pal.zones[1], collar: pal.belts[0], moat: pal.zones[0], twist: rng.range(1, 2.6), h: anti ? 0.74 : 0.45, opacity: anti ? 0.95 : 0.7, seed: rng.int(1, 9999) };
    });
    polarCluster(spec, rng, 1, { count: vr.int(P.polar[0], P.polar[1]), radius: 0.062, lat: 81.2, core: tone(pal.belts[0], { sat: 0.9 }), body: pal.zones[3], collar: pal.belts[1], moat: pal.belts[3] });
    polarCluster(spec, rng, -1, { count: vr.int(P.polar[0] - 2, P.polar[1] - 2), radius: 0.075, lat: 80.4, core: tone(pal.belts[0], { sat: 0.9 }), body: pal.zones[3], collar: pal.belts[1], moat: pal.belts[3] });
    g.cirrus = { amount: P.cirrus, freq: 1.3, contrast: 1.0 };
    g.clouds = { upper: P.clouds, color: hex('#eef0f6'), height: 0.005, drift: 0.0018 };
    Object.assign(g.optics, { rayleighTau: P.rayleigh, hazeTau: 0.04, hazeColor: [0.86, 0.9, 1.0], rayleighHeight: 0.009, minnaert: [0.96, 0.92, 0.86] });
    g.aurora = { ...g.aurora, intensity: vr.range(P.aurora[0], P.aurora[1]), color: hex('#b04cff'), color2: hex('#4a7cff'), colat: vr.range(16, 20), width: 1.8, tilt: vr.range(10, 15), double: 1, day: 0.55 };
    g.lightning = { rate: rng.range(1.25, 1.7), color: hex('#d2d8ff') };
    // framed toward the night side, where the auroral crowns and the storms live
    spec.star.azimuth = rng.range(66, 80);
    spec.camera.pitch = rng.range(0.2, 0.3);
    g.tiltX = rng.range(0.14, 0.26);
    if (vr.chance(P.ring)) {
      rings(spec, rng, P.style, { tint: hex(P.tint), tint2: hex('#8a8290') });
      if (spec.gas.rings.style !== 'dusty') spec.star.azimuth -= 16;
    }
    frameCamera(spec, rng);
    spec.camera.distance = Math.max(spec.camera.distance, 4.2);
    moons(spec, rng, rng.int(3, 4), { types: ['sulfur', 'ice', 'rock', 'rust', 'dark'] });
  });

  // ==========================================================================
  // Gas Helium — pearl world: soft white and champagne marbling under a luminous haze.
  // ==========================================================================
  WS.gen.preset('gas-helium', (spec, rng) => {
    const g = spec.gas;
    const variant = pickVariant(spec, rng, 'gas-helium');
    g.render.fineBands = 0.4;
    grade(spec, 1.08, 1.16, 0.98);
    const vr = rng.fork('variant-structure');
    const P = {
      pearl: { eq: [14, 22], spacing: [13, 19], mid: 0.55, split: 3, spot: [0.18, 0.27], small: [3, 6], cirrus: 0.65, clouds: 0.65, haze: [0.16, 0.22], ring: 0.45, tint: '#eef0f4', tint2: '#a8a0c0', aurora: [0.14, 0.28] },
      champagne: { eq: [12, 18], spacing: [15, 21], mid: 0.5, split: 2, spot: [0.15, 0.22], small: [2, 5], cirrus: 0.55, clouds: 0.6, haze: [0.18, 0.25], ring: 0.52, tint: '#f2e6cc', tint2: '#c4a888', aurora: [0.12, 0.24] },
      lilac: { eq: [16, 24], spacing: [11, 16], mid: 0.6, split: 4, spot: [0.2, 0.29], small: [4, 8], cirrus: 0.72, clouds: 0.72, haze: [0.2, 0.27], ring: 0.35, tint: '#eae0f4', tint2: '#a8a0c0', aurora: [0.2, 0.34] },
      silver: { eq: [10, 16], spacing: [17, 23], mid: 0.48, split: 3, spot: [0.16, 0.24], small: [2, 5], cirrus: 0.6, clouds: 0.58, haze: [0.15, 0.21], ring: 0.5, tint: '#eef0f4', tint2: '#a8aab0', aurora: [0.1, 0.2] },
      blush: { eq: [18, 26], spacing: [12, 17], mid: 0.58, split: 4, spot: [0.22, 0.3], small: [5, 9], cirrus: 0.78, clouds: 0.75, haze: [0.22, 0.3], ring: 0.3, tint: '#f0e2de', tint2: '#b6a3a0', aurora: [0.16, 0.3] },
      mist: { eq: [9, 14], spacing: [19, 25], mid: 0.45, split: 2, spot: [0.14, 0.2], small: [2, 4], cirrus: 0.5, clouds: 0.52, haze: [0.24, 0.32], ring: 0.55, tint: '#e6ecee', tint2: '#a4aeb2', aurora: [0.08, 0.18] },
    }[variant];
    const pal = {
      pearl: { zones: hexes(['#f2ece0', '#e6e2e4', '#f7f2ea', '#dcdcd8']), belts: hexes(['#cdbab4', '#b6b0cc', '#dcc8ac', '#a8c0be']), zoneAccent: hexes(['#bcdcd6', '#e8cce0', '#fffaf0']), beltAccent: hexes(['#9c88bc', '#cca486', '#84b0b0']) },
      champagne: { zones: hexes(['#f4ead4', '#ecdfc4', '#f8f1e0']), belts: hexes(['#d2bc9a', '#c2aa8c', '#ddcab0', '#b8a8a0']), zoneAccent: hexes(['#fff8e8', '#dcc8c0']), beltAccent: hexes(['#a88c70', '#c0b4c0']) },
      lilac: { zones: hexes(['#ece6f0', '#e2dcea', '#f4f0f6']), belts: hexes(['#c2b4d0', '#afa8c6', '#d0bccc', '#a8b4c8']), zoneAccent: hexes(['#fbf6ff', '#cadce0']), beltAccent: hexes(['#8c80a8', '#c89ab0']) },
      silver: { zones: hexes(['#eceef0', '#e0e3e6', '#f4f5f6']), belts: hexes(['#bcc2ca', '#a8b0ba', '#cbcdd0', '#b6b0ac']), zoneAccent: hexes(['#ffffff', '#c4d2de']), beltAccent: hexes(['#8c96a4', '#c0b4a4']) },
      blush: { zones: hexes(['#f4e8e6', '#ece0dd', '#faf2ee', '#e4d8d5']), belts: hexes(['#d3bab6', '#c4b0bf', '#dfc8bc', '#b8b3c2']), zoneAccent: hexes(['#fff8f2', '#e6d8d8']), beltAccent: hexes(['#a88a8e', '#d2b8c6']) },
      mist: { zones: hexes(['#eaeff0', '#dee5e7', '#f4f6f6', '#d6dddf']), belts: hexes(['#bcc6c9', '#aab6bb', '#ccd2d2', '#b4bab6']), zoneAccent: hexes(['#ffffff', '#d8e2e4']), beltAccent: hexes(['#8c9aa2', '#c7c2b8']) },
    }[variant];
    g.flattening = rng.range(0.025, 0.045);
    g.flow.jets = randomJets(rng, { eq: 0.7, eqWidth: vr.range(P.eq[0], P.eq[1]), spacing: vr.range(P.spacing[0], P.spacing[1]), mid: P.mid, polarLimit: 64 });
    g.bands = bandsFromJets(rng, g.flow.jets, pal, { beltTurb: 0.8, zoneTurb: 0.6, zoneUp: 0.5, beltUp: 0.3, beltStorm: 0.15, zoneStorm: 0.05, split: P.split, jitter: 0.035 });
    Object.assign(g.flow, { turbSpeed: rng.range(0.15, 0.2), eddies: 0.05, eddyFreq: 8, meander: 0.05, meanderFreq: 2.4, wave: rng.range(0.012, 0.03), waveNumber: rng.int(3, 6), travel: rng.range(0.82, 0.98), stretch: 1.8, polarStart: 60, billows: 0.55 });
    Object.assign(g.look, { cells: 0.03, cellColor: hex('#ffffff'), chroma: 0.75, detail: 0.55, streak: 0.85, edge: 2.2, popups: 0.05, filament: 1.1, contrast: 0.92, polarColor: tone(pal.belts[1], { val: 1.0 }), polarAccent: pal.beltAccent[0], polarBlend: 0.65, fine: 0.012, ribbons: 0.8 });
    {
      const south = rng.chance(0.5) ? -1 : 1;
      const a = vr.range(P.spot[0], P.spot[1]);
      g.storms.push(storm({ lat: south * vr.range(18, 32), lon: atView(spec, rng.range(-0.3, 0.4)), a, b: a * rng.range(0.55, 0.7), spin: south < 0 ? 1 : -1, v: rng.range(0.5, 0.65), kind: 7, core: mixC(pal.beltAccent[0], pal.zones[0], 0.45), body: pal.zones[2], collar: pal.belts[0], moat: pal.zones[0], twist: rng.range(1.8, 2.8), h: 0.66, opacity: 0.6, seed: rng.int(1, 9999) }));
    }
    scatter(spec, rng, vr.int(P.small[0], P.small[1]), () => {
      const lat = vr.range(10, 58) * (vr.chance(0.5) ? 1 : -1), a = vr.range(0.07, 0.14);
      return { lat, lon: rng.range(-Math.PI, Math.PI), a, b: a * rng.range(0.55, 0.75), spin: rng.chance(0.5) ? 1 : -1, v: rng.range(0.25, 0.45), kind: 7, core: rng.pick(pal.beltAccent), body: rng.pick(pal.zones), collar: rng.pick(pal.belts), moat: pal.zones[1], twist: rng.range(2.4, 4), h: 0.6, opacity: 0.65, seed: rng.int(1, 9999) };
    });
    g.cirrus = { amount: P.cirrus, freq: 0.6, contrast: 0.9 };
    g.clouds = { upper: P.clouds, color: hex('#fdfbf8'), height: 0.0065, drift: 0.001 };
    Object.assign(g.optics, { rayleighTau: [0.028, 0.045, 0.085], hazeTau: vr.range(P.haze[0], P.haze[1]), hazeColor: [0.97, 0.95, 0.98], hazeG: 0.76, hazeHeight: 0.0085, minnaert: [0.96, 0.95, 0.94], relief: 0.65 });
    g.aurora = { ...g.aurora, intensity: vr.range(P.aurora[0], P.aurora[1]), color: hex('#c8a8ff'), color2: hex('#8cd8ff'), colat: 18, width: 2.2 };
    g.lightning.rate = rng.range(0.08, 0.2);
    if (vr.chance(P.ring)) rings(spec, rng, 'pearls', { tint: hex(P.tint), tint2: hex(P.tint2), brightness: 1.05 });
    frameCamera(spec, rng);
    moons(spec, rng, rng.int(1, 3), { types: ['ice', 'rock', 'dark'] });
  });

  WS.gen.gas = WS.gen.gas || {};
  WS.gen.gas.variants = Object.fromEntries(Object.entries(VARIANTS).map(([id, names]) => [id, names.slice()]));
  WS.gen.gas.helpers = { windAt, isBelt, viewLon, dir };
  // palette-check QA: fixed nine seeds per type for the identity contact sheets
  WS.gen.gas.helpers.paletteSeeds = [1, 2, 3, 5, 11, 19, 27, 42, 73];
  WS.gen.gas.helpers.paletteTypes = [
    'gas-giant', 'cold-gas-giant', 'temperate-gas-giant', 'ice-giant',
    'hot-gas-giant', 'hot-jupiter', 'gas-methane', 'gas-hydrogen', 'gas-helium',
  ];
})();
