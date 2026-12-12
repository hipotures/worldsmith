// The moon system model: moon records, the eight kinds of moon, orbits, tidal locking, the light a giant throws on its moons,
// eclipse geometry, the system generator and the conversion between the two views (the giant with its moons, and one moon
// world with the giant in its sky).  Pure maths: no DOM, no WebGL, no Math.random (test/system.test.mjs runs it in Node).
//
//   WS.gen.system.generate(giant, rng, {mode, count, worlds})   a list of moon records for a giant
//   WS.gen.system.normalizeMoon(record, giantKm)                 a clean copy (clamped, only known fields)
//   WS.gen.system.orbitPosition(record, t, clock)                position in the giant's equatorial frame (giant radii)
//   WS.gen.system.moonRotation(...)                              object -> world matrix of a moon (locked to the giant or free)
//   WS.gen.system.giantSky(P, s, tint, sunRadius)                what the giant is like in the moon's sky: size, phase, light
//   WS.gen.system.nextEvent(...)                                 the next eclipse or transit of a moon
//   WS.gen.system.visit(...) / leave(...)                        the two views of one system
//
// Units: lengths of an orbit are in giant radii, sizes of moons in km, angles in radians, time in animation seconds.  A moon
// record is plain JSON; a record without `v: 2` is a legacy airless body (spec.gas.moons.list as presets write it) and is left
// exactly as it is.
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen = WS.gen || {};
  const { v3, m3, clamp } = WS.core.math;
  const hex = WS.core.color.hex;
  const DEG = Math.PI / 180, TAU = Math.PI * 2;

  // ------------------------------------------------------------------------------------------------------------ limits
  const R_EARTH = 6371;
  const LIMITS = {
    giantKm: [20000, 160000],
    moonKm: [300, 25500],        // up to four Earths across: super-Earths of any habitable kind can be moons of a large giant
    moonShare: 0.5,              // but never more than half the giant's own radius
    orbit: [2.4, 40],            // giant radii; the lower end is the limit inside which a moon is torn apart
    ecc: [0, 0.35],
    incl: [-30 * DEG, 30 * DEG],
    tilt: [0, 60 * DEG],
    spinHours: [6, 200],
    clock: [0, 400],
    shine: [0, 3],
    moons: 16,                   // records in a giant's list (each is edited on its own card)
    featured: 8,                 // the largest of them are drawn as spheres; the rest, and the swarm, as points of light
    worlds: 6,                   // the most moons of a giant that are worlds (the rest are balls); the interactive giant view draws two at a time as real worlds, a film or a visit any of them
    // a swarm of minor moons described by its statistics: count, size and orbit ranges, how eccentric, how inclined, how many retrograde
    swarm: { count: [0, 200], orbit: [2.4, 40], km: [5, 1500], ecc: [0, 0.35], incl: [0, 30 * DEG], retro: [0, 1], glow: [1, 120] },
  };
  const ROCHE = LIMITS.orbit[0];
  const LOCK_WITHIN = 14;        // moons inside this many giant radii are locked to their giant unless told otherwise
  const RATE0 = 0.011, ORBIT0 = 2.6;   // animation pace of an orbit at 2.6 giant radii (legacy moons share it)

  // -------------------------------------------------------------------------------------------------------- body looks
  // the airless balls of today: [colour, second colour, crater strength]
  const BODY_TYPES = {
    rock: ['#8f8880', '#6a625b', 1.0], ice: ['#d6dde2', '#9aa7b2', 0.55], sulfur: ['#e0c066', '#b0622e', 0.25],
    dark: ['#6a5d52', '#3e352e', 1.0], rust: ['#a86e4f', '#6c4535', 1.0], tholin: ['#c28e5a', '#7d5337', 1.0],
  };

  // ------------------------------------------------------------------------------------------------------------ kinds
  // Eight kinds of moon.  A kind sets defaults for size, air, orbit and spin; every one stays editable.
  const KINDS = [
    {
      id: 'verdant', name: 'Verdant', blurb: 'Living worlds with canopy, seas and cloud.',
      types: ['terran', 'continental', 'tropical', 'jungle', 'forest', 'mediterranean', 'monsoon', 'prairie', 'swamp', 'boreal', 'highland', 'gaia-world', 'bioluminescent', 'fungal', 'crimson-forest', 'emerald-world', 'super-earth'],
      size: [2800, 25500], air: 'standard', orbit: [3.4, 6], body: null,
    },
    {
      id: 'ocean', name: 'Ocean', blurb: 'Seas under deep cloud.',
      types: ['ocean', 'pelagic', 'archipelago', 'atoll', 'haze-ocean'],
      size: [2800, 25500], air: 'standard', orbit: [4, 7], body: null,
    },
    {
      id: 'arid', name: 'Arid', blurb: 'Dry worlds of dune, mesa and salt.',
      types: ['desert', 'arid', 'savannah', 'dune', 'badlands', 'salt-flat', 'steppes', 'rust-desert', 'jasper-marble', 'storm-marble', 'olive-marble'],
      size: [2500, 21500], air: 'thin', orbit: [4, 9], body: 'rust',
    },
    {
      id: 'frozen', name: 'Frozen', blurb: 'Ice worlds, from snowball to cracked shell.',
      types: ['arctic', 'tundra', 'alpine', 'glacial', 'snow', 'ice', 'frozen', 'subsurface-ocean', 'eyeball', 'dark-ice-moon', 'grooved-ice-moon', 'ochre-fracture', 'tholin-mosaic', 'sage-ice', 'teal-ice', 'ash-rust', 'rose-slate'],
      size: [1300, 17800], air: 'none', orbit: [5, 14], body: 'ice',
    },
    {
      id: 'volcanic', name: 'Volcanic', blurb: 'Tidally heated worlds that glow on their own.',
      types: ['lava', 'molten', 'sulfuric', 'ash', 'geothermal', 'ember-ice', 'crimson-ember'],
      size: [1800, 14000], air: 'thin', orbit: [2.4, 4.5], body: 'sulfur',
    },
    {
      id: 'airless', name: 'Airless', blurb: 'Bare rock and metal under black sky.',
      types: ['barren', 'metallic', 'carbon', 'two-tone-moon'],
      size: [400, 11500], air: 'none', orbit: [2.6, 30], body: 'rock',
    },
    {
      id: 'exotic', name: 'Exotic air', blurb: 'Thick haze, strange chemistry, crystal.',
      types: ['hydrocarbon', 'ammonia', 'toxic', 'greenhouse', 'crystalline', 'irradiated', 'tidally-locked'],
      size: [2200, 25500], air: 'dense', orbit: [6, 16], body: 'tholin',
    },
    {
      id: 'built', name: 'Built', blurb: 'Worlds remade by someone: cities, circuits, hives.',
      types: ['ecumenopolis', 'machine-world', 'cybernetic', 'hive-world', 'nanite-world', 'relic-world', 'tomb-world', 'industrial-wasteland'],
      size: [2800, 22000], air: 'standard', orbit: [3.6, 12], body: 'dark',
    },
  ];
  // How big a world moon is: radius classes in Earth radii, with weights, by kind.  The type decides nothing here: a jungle, a desert
  // or an ocean moon can be a small world, an Earth-sized one or a super-Earth of several times its radius; only the 'super-earth'
  // type is always a large one.
  const SIZE_MIX = {
    verdant: [[[0.45, 0.9], 3], [[0.9, 1.25], 3.5], [[1.25, 2.2], 2.5], [[2.2, 4], 0.9]],
    ocean: [[[0.45, 0.9], 2.5], [[0.9, 1.25], 3.5], [[1.25, 2.2], 3], [[2.2, 4], 1]],
    arid: [[[0.4, 0.9], 3.5], [[0.9, 1.25], 3], [[1.25, 2.2], 1.8], [[2.2, 3.4], 0.4]],
    frozen: [[[0.2, 0.5], 3], [[0.5, 0.95], 3], [[0.95, 1.6], 1.5], [[1.6, 2.8], 0.4]],
    volcanic: [[[0.28, 0.5], 3], [[0.5, 0.95], 3], [[0.95, 1.5], 1.2], [[1.5, 2.2], 0.2]],
    airless: [[[0.06, 0.3], 4], [[0.3, 0.6], 3], [[0.6, 1.1], 1.2], [[1.1, 1.8], 0.15]],
    exotic: [[[0.35, 0.9], 3], [[0.9, 1.4], 2.5], [[1.4, 2.6], 1.6], [[2.6, 4], 0.4]],
    built: [[[0.45, 0.9], 3], [[0.9, 1.3], 3.5], [[1.3, 2.2], 2], [[2.2, 3.5], 0.5]],
  };
  const SIZE_BY_TYPE = { 'super-earth': [[[1.3, 2.4], 3], [[2.4, 4], 1.2]] };
  const kindById = new Map(KINDS.map((k) => [k.id, k]));
  const kindOfType = new Map();
  for (const k of KINDS) for (const t of k.types) kindOfType.set(t, k.id);
  /** the kind a world type belongs to ('built' for anything unlisted that is a terrestrial type) */
  const kindOf = (typeId) => kindOfType.get(typeId) || 'airless';
  // the mean colour of a kind of world, for a moon too small to be drawn as a world: [colour, second colour]
  const KIND_TINT = {
    verdant: ['#4d7f62', '#2d5878'], ocean: ['#2f6197', '#8aa6c2'], arid: ['#b58a5c', '#7a5638'], frozen: ['#d4e0e8', '#8ea3b4'],
    volcanic: ['#6a3a2c', '#2a1a16'], airless: ['#8c867e', '#5a554f'], exotic: ['#c79a62', '#8a6a46'], built: ['#8a8c8e', '#b09a6a'],
  };
  // The size of a world (physical.radiusKm): the range a control offers and named classes to start from.  A world's own picture is
  // always radius 1; its size says how large it is next to its giant, its moons and its sky, and gives the data tab its mass and gravity.
  const WORLD_KM = { terrestrial: [300, 40000], gas: [15000, 160000] };
  const SIZE_CLASSES = {
    terrestrial: [['Dwarf world', 1500], ['Mars-sized', 3390], ['Earth-sized', 6371], ['Super-Earth', 9500], ['Large super-Earth', 14000], ['Mega-Earth', 22000], ['Huge rocky world', 32000]],
    gas: [['Neptune-sized', 24600], ['Saturn-sized', 58200], ['Jupiter-sized', 69900], ['Super-Jupiter', 100000], ['Huge giant', 130000], ['Colossal giant', 160000]],
  };
  const AIR = ['auto', 'none', 'thin', 'standard', 'dense'];
  /** the overrides a quick dial writes into a world: [path, value] pairs */
  const AIR_PATCH = {
    none: { 'atmosphere.preset': 'none', 'clouds.amount': 0 },
    thin: { 'atmosphere.density': 0.4 },
    standard: { 'atmosphere.density': 1 },
    dense: { 'atmosphere.density': 1.9 },
  };

  // The thermal class of a giant decides which kinds suit its moons, as heat from the star and from tides would.
  const GIANT_ZONE = {
    'hot-gas-giant': 'hot', 'hot-jupiter': 'hot', 'furnace-giant': 'hot', 'alkali-giant': 'hot', 'cobalt-giant': 'hot', 'azure-giant': 'hot',
    'gas-giant': 'temperate', 'temperate-gas-giant': 'temperate', 'biosphere-giant': 'temperate', 'rose-giant': 'temperate', 'gas-hydrogen': 'temperate',
    'cold-gas-giant': 'cold', 'ice-giant': 'cold', 'gas-methane': 'cold', 'gas-helium': 'cold', 'haze-dwarf': 'cold', 'verdant-giant': 'cold',
  };
  const zoneOf = (giantTypeId) => GIANT_ZONE[giantTypeId] || 'temperate';
  const ZONE_KINDS = {
    hot: [['volcanic', 4], ['airless', 3], ['arid', 3], ['exotic', 1], ['frozen', 0.2]],
    temperate: [['verdant', 3], ['ocean', 2], ['arid', 2], ['frozen', 2], ['volcanic', 1.5], ['airless', 1.5], ['exotic', 0.6]],
    cold: [['frozen', 4], ['airless', 2], ['exotic', 1.5], ['volcanic', 1], ['ocean', 0.4], ['verdant', 0.2]],
  };
  const LIVING = new Set(['verdant', 'ocean']);

  // ------------------------------------------------------------------------------------------------------ small helpers
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const round = (v, p = 0) => { const k = Math.pow(10, p); return Math.round(v * k) / k; };
  const wrap = (a) => ((a % TAU) + TAU) % TAU;
  const isPlain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  const rgb = (v, d) => (Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && x >= 0) ? v.slice() : d ? d.slice() : null);
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /** nested overrides -> a flat map of dotted paths (arrays and colours are leaves); the sanitizer walks only so deep */
  function flatten(obj, prefix = '', out = {}) {
    for (const k of Object.keys(obj || {})) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const v = obj[k], p = prefix ? `${prefix}.${k}` : k;
      if (isPlain(v)) flatten(v, p, out); else out[p] = v;
    }
    return out;
  }
  function expand(flat) {
    const out = {};
    for (const p of Object.keys(flat || {})) {
      if (p.split('.').some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) continue;
      WS.gen.setPath(out, p, flat[p]);
    }
    return out;
  }
  /** a list an override may hold (a colour, a list of regions): plain JSON, no nulls, not deep */
  const jsonValue = (v, depth) => (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' ? v.length <= 120 : typeof v === 'boolean'
    || (depth < 4 && v !== null && typeof v === 'object' && Object.values(v).every((x) => jsonValue(x, depth + 1))));
  const cleanFlat = (flat) => {
    const out = {};
    let n = 0;
    // room for every control a world has (about 150); a longer map than that did not come from the app
    for (const p of Object.keys(isPlain(flat) ? flat : {})) {
      if (++n > 600) break;
      if (p.length > 60) continue;
      const v = flat[p];
      if (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' ? v.length <= 120 : typeof v === 'boolean' || (Array.isArray(v) && v.length <= 64 && jsonValue(v, 0))) out[p] = v;
    }
    return out;
  };

  // ------------------------------------------------------------------------------------------------------------ records
  const isV2 = (m) => !!m && m.v === 2;
  const radiusOf = (m, giantKm) => (isV2(m) && m.sizeKm ? m.sizeKm / Math.max(giantKm || 70000, 1) : num(m.radius, 0.03));
  const kmOf = (m, giantKm) => (isV2(m) && m.sizeKm ? m.sizeKm : num(m.radius, 0.03) * (giantKm || 70000));

  /** a clean, bounded copy of a moon record. Legacy records pass through with their own fields only. */
  function normalizeMoon(m, giantKm = 70000) {
    if (!isPlain(m)) return null;
    const out = {};
    const body = BODY_TYPES[m.type] ? m.type : 'rock';
    out.type = body;
    out.orbit = clamp(num(m.orbit, 4), LIMITS.orbit[0], LIMITS.orbit[1]);
    out.phase = num(m.phase, 0);
    out.incl = clamp(num(m.incl, 0), LIMITS.incl[0], LIMITS.incl[1]);
    out.node = num(m.node, 0);
    const tint = isV2(m) && m.kind === 'world' && isPlain(m.world) ? KIND_TINT[kindOf(m.world.typeId)] : null;
    out.color = rgb(m.color, hex(tint ? tint[0] : BODY_TYPES[body][0])) || hex(tint ? tint[0] : BODY_TYPES[body][0]);
    out.color2 = rgb(m.color2, hex(tint ? tint[1] : BODY_TYPES[body][1])) || hex(tint ? tint[1] : BODY_TYPES[body][1]);
    out.craters = clamp(num(m.craters, BODY_TYPES[body][2]), 0, 2);
    out.seed = Math.max(1, Math.round(num(m.seed, 1)));
    if (!isV2(m)) out.radius = clamp(num(m.radius, 0.03), 0.005, 0.5);
    if (m.transit) out.transit = true;
    if (isV2(m)) {
      out.v = 2;
      out.kind = m.kind === 'world' ? 'world' : 'body';
      out.sizeKm = clamp(num(m.sizeKm, kmOf(m, giantKm)), LIMITS.moonKm[0], Math.min(LIMITS.moonKm[1], LIMITS.moonShare * giantKm));
      out.ecc = clamp(num(m.ecc, 0), LIMITS.ecc[0], LIMITS.ecc[1]);
      out.peri = num(m.peri, 0);
      if (m.retro) out.retro = true;
      if (typeof m.lock === 'boolean') out.lock = m.lock;
      out.spinHours = clamp(num(m.spinHours, 24), LIMITS.spinHours[0], LIMITS.spinHours[1]);
      out.tilt = clamp(num(m.tilt, 0), LIMITS.tilt[0], LIMITS.tilt[1]);
      if (typeof m.name === 'string' && m.name) out.name = m.name.slice(0, 40);
      if (m.visible === false) out.visible = false;
      if (m.external) out.external = true;                 // drawn by another renderer: the giant only lets it cast its shadow
      if (out.kind === 'world') {
        const w = isPlain(m.world) ? m.world : {};
        const type = WS.gen.type?.(w.typeId);
        const typeId = type && type.family === 'terrestrial' && !type.hidden ? type.id : (KINDS[0].types[0]);
        out.world = {
          typeId, seed: Math.max(1, Math.round(num(w.seed, out.seed))),
          overrides: cleanFlat(w.overrides),
        };
        if (typeof w.look === 'string' && w.look.length <= 40) out.world.look = w.look;
        if (AIR.includes(w.air) && w.air !== 'auto') out.world.air = w.air;
        if (Number.isFinite(w.clouds)) out.world.clouds = clamp(w.clouds, 0, 1);
        if (Number.isFinite(w.sea)) out.world.sea = clamp(w.sea, 0, 1);
      }
    }
    return out;
  }

  /** the orbit of a moon is locked to its giant: explicit, else by distance */
  const isLocked = (m) => (typeof m.lock === 'boolean' ? m.lock : m.orbit < LOCK_WITHIN);

  // ----------------------------------------------------------------------------------------------------------- orbits
  const meanMotion = (a) => RATE0 * Math.pow(ORBIT0 / a, 1.5);

  /** eccentric anomaly E from the mean anomaly M (E - e sin E = M) */
  function solveKepler(M, e) {
    M = wrap(M);
    if (M > Math.PI) M -= TAU;
    let E = e < 0.8 ? M : Math.PI;
    for (let i = 0; i < 9; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    return E;
  }
  /** direction angle and distance of a moon on its orbit (the plane's own frame, before inclination) */
  function orbitAngle(m, t, clock = 1) {
    const e = m.ecc || 0, dir = m.retro ? 1 : -1;
    const M = (m.phase || 0) + dir * meanMotion(m.orbit) * clock * t;
    const E = solveKepler(M, e);
    const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
    return { theta: nu + (m.peri || 0), r: m.orbit * (1 - e * Math.cos(E)) };
  }
  /** position in the giant's equatorial frame (y = its spin axis), giant radii.  A prograde moon circles the way the giant turns. */
  function orbitPosition(m, t, clock = 1) {
    const { theta, r } = orbitAngle(m, t, clock);
    let p = [r * Math.cos(theta), 0, r * Math.sin(theta)];
    if (m.incl) p = v3.rotate(p, [Math.cos(m.node || 0), 0, Math.sin(m.node || 0)], m.incl);
    return p;
  }
  /** unit normal of the orbit plane, pointing to the giant's north: the equator's normal turned by the inclination about the node (time and clock do not matter) */
  function orbitNormal(m) {
    const n = m.incl ? v3.rotate([0, 1, 0], [Math.cos(m.node || 0), 0, Math.sin(m.node || 0)], m.incl) : [0, 1, 0];
    return n[1] < 0 ? v3.scale(n, -1) : n;
  }
  /** the orbital period in hours from the giant's mass (for readouts: the animation runs at its own pace) */
  function periodHours(orbit, giantKm, giantMassEarth) {
    const GM = 3.986004e14 * Math.max(giantMassEarth || 300, 1), a = orbit * giantKm * 1000;
    return (TAU * Math.sqrt((a * a * a) / GM)) / 3600;
  }

  /**
   * Object -> world rotation of a moon at time t.  `pos` is its position from the giant's centre in the world frame.
   * Locked: +X faces the giant, +Y is the orbit's north tilted by `tilt` about X.  Free: spins about a tilted axis,
   * `spinHours` against the orbital period given by `periodH` (so a moon whose day is its year is locked).
   */
  function moonRotation(m, posWorld, normalWorld, t, clock, periodH) {
    const toGiant = v3.normalize(v3.scale(posWorld, -1));
    let n = normalWorld;
    n = v3.normalize(v3.sub(n, v3.scale(toGiant, v3.dot(n, toGiant))));
    if (isLocked(m)) {
      const y = v3.normalize(v3.rotate(n, toGiant, m.tilt || 0));
      return m3.fromColumns(toGiant, y, v3.cross(toGiant, y));
    }
    const y = v3.normalize(v3.rotate(n, toGiant, m.tilt || 0));
    // the frame below already turns with the giant, so only the spin beyond one turn per orbit is added: a day that is a year is locked
    const rate = meanMotion(m.orbit) * clock * (periodH / Math.max(m.spinHours || 24, 1e-3) - 1) * (m.retro ? -1 : 1);
    const x0 = v3.normalize(v3.sub(toGiant, v3.scale(y, v3.dot(toGiant, y))));
    const x = v3.rotate(x0, y, (m.phase || 0) + rate * t);
    return m3.fromColumns(x, y, v3.cross(x, y));
  }

  /** the giant's equatorial frame -> world (what the gas renderer calls `equator`): y is the spin axis */
  function equatorOf(display, gas, sunDir) {
    if (display && display.tidallyLocked) {
      const s = sunDir || [0, 0, 1];
      const up = Math.abs(s[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
      const z = v3.normalize(v3.cross(s, up));
      return m3.fromColumns(s, v3.cross(z, s), z);
    }
    return m3.mul(m3.rotZ(display?.axialTilt || 0), m3.rotX(gas?.tiltX || 0));
  }

  // ------------------------------------------------------------------------------------------------- light and shadow
  /** P: a moon's position from the giant's centre (giant radii), s: unit vector to the star */
  function geometry(P, s) {
    const d = v3.len(P), along = v3.dot(P, s), perp = Math.sqrt(Math.max(d * d - along * along, 0));
    return { d, along, perp, inShadow: along < 0 && perp < 1, transiting: along > 0 && perp < 1 };
  }
  /** a Lambert sphere seen at phase angle alpha: the fraction of its full-disc light it sends toward the viewer */
  const lambertPhase = (alpha) => (Math.sin(alpha) + (Math.PI - alpha) * Math.cos(alpha)) / Math.PI;

  /**
   * The giant as the moon sees it.  `tint` is the giant's mean albedo (rgb), `sunRadius` the star's angular radius.
   * sky.light is the radiance of a white Lambert surface facing the giant, in units of the star's own: a Lambert sphere of
   * albedo A at phase angle alpha lights the moon with A * (2/3) sin^2(theta) * phase(alpha) of the star's irradiance.
   */
  function giantSky(P, s, tint = [0.6, 0.55, 0.45], sunRadius = 0.0047) {
    const d = Math.max(v3.len(P), 1e-6);
    const sinTheta = Math.min(1 / d, 1), theta = Math.asin(sinTheta);
    const toGiant = v3.scale(P, -1 / d);
    const sep = Math.acos(clamp(v3.dot(toGiant, s), -1, 1));       // star to giant's centre, seen from the moon
    const alpha = Math.PI - sep;                                    // phase angle at the giant
    const phase = lambertPhase(alpha);
    const k = (2 / 3) * sinTheta * sinTheta * phase;
    // how much of the star's disc the giant leaves visible (a straight limb across a small disc)
    const visible = clamp((sep - theta + sunRadius) / (2 * sunRadius), 0, 1);
    return {
      dist: d, theta, sinTheta, sep, alpha, phase, k, light: tint.map((c) => c * k), toGiant,
      lit: (1 - Math.cos(sep)) / 2,           // the lit fraction of the giant's disc as seen from the moon
      sunVisible: visible,
    };
  }
  /** angular width of a giant seen from a moon at `orbit` giant radii, in degrees */
  const giantWidthDeg = (orbit) => 2 * Math.asin(Math.min(1, 1 / Math.max(orbit, 1))) / DEG;

  /**
   * The next eclipse (the giant hides the star from the moon) or transit (the moon's shadow lands on the giant) after t0.
   * `eq` is the giant's equator -> world matrix, `s` the star's direction.  Returns {t, kind} or null within `span` orbits.
   */
  function nextEvent(m, eq, s, t0 = 0, kind = 'eclipse', clock = 1, span = 1.2) {
    const n = meanMotion(m.orbit) * Math.max(clock, 1e-3);
    const test = (t) => {
      const g = geometry(m3.apply(eq, orbitPosition(m, t, clock)), s);
      return kind === 'eclipse' ? g.inShadow : g.transiting;
    };
    const step = 0.01 / n, end = t0 + (span * TAU) / n;
    let prev = test(t0);
    if (!prev) {
      for (let t = t0 + step; t <= end; t += step) {
        if (test(t)) {
          let lo = t - step, hi = t;
          for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (test(mid)) hi = mid; else lo = mid; }
          return { t: hi, kind };
        }
      }
      return null;
    }
    // inside one now: leave it, then find the next entry
    let t = t0;
    while (t <= end && test(t)) t += step;
    return t > end ? null : nextEvent(m, eq, s, t, kind, clock, span);
  }

  // ----------------------------------------------------------------------------------------------------------- framing
  /** how badly a moon at world position p (giant radii) spoils the opening view of the giant (0 = fine) */
  function framingPenalty(p, radius, view) {
    const V = v3, cam = view;
    const dir = V.fromAzEl(cam.yaw, cam.pitch), eye = V.scale(dir, cam.distance);
    const forward = V.scale(dir, -1), right = V.normalize(V.cross(forward, [0, 1, 0])), up = V.cross(right, forward);
    const rel = V.sub(p, eye), depth = V.dot(rel, forward), dist = V.len(rel);
    let penalty = Math.max(0, radius / Math.max(0.05, dist) - 0.017) * 100;
    if (depth > 0.1) {
      const t = Math.tan((cam.fov * DEG) / 2), aspect = cam.aspect || 1.6;
      const x = V.dot(rel, right) / (depth * t * aspect), y = V.dot(rel, up) / (depth * t);
      const edge = Math.max(Math.abs(x), Math.abs(y));
      if (edge > 0.86 && edge < 1.1) penalty += 0.5;
      if (dist < cam.distance && Math.hypot(x * aspect, y) * depth * t < 1.15) penalty += 0.4;
    } else penalty += 0.3;
    return penalty;
  }

  /** where a point (giant radii, world) falls in the opening view: x, y in the frame's own units (-1..1 across the height), depth */
  function screenOf(p, view) {
    const V = v3, dir = V.fromAzEl(view.yaw, view.pitch), eye = V.scale(dir, view.distance);
    const forward = V.scale(dir, -1), right = V.normalize(V.cross(forward, [0, 1, 0])), up = V.cross(right, forward);
    const rel = V.sub(p, eye), depth = V.dot(rel, forward), t = Math.tan((view.fov * DEG) / 2);
    return { x: V.dot(rel, right) / (Math.max(depth, 1e-3) * t), y: V.dot(rel, up) / (Math.max(depth, 1e-3) * t), depth, dist: V.len(rel) };
  }
  /**
   * Walks moons along their orbits (their phases) until each shows in the opening view: inside the frame, clear of the others and
   * of the frame's edge, not looming at the camera.  `eq` is the giant's equator -> world matrix.  Deterministic; moons it cannot
   * place keep their phase.  A moon that already shows well is left alone.
   */
  function placeInView(list, view, eq, giantKm, opts = {}) {
    const aspect = view.aspect || 1.6, keep = opts.apart ?? 0.28, placed = [];
    return list.map((m) => {
      if (!isV2(m)) return m;
      const radius = radiusOf(m, giantKm);
      let best = null;
      for (let k = 0; k < 36; k++) {
        const phase = wrap((m.phase || 0) + (k * TAU) / 36);
        const p = m3.apply(eq, orbitPosition({ ...m, phase }, 0, 1));
        const sc = screenOf(p, view);
        let cost = framingPenalty(p, radius, view) + k * 0.004;
        // a moon behind the giant's disc is not in the picture: it is hidden by the giant (all of it, or the part that matters)
        if (sc.depth > view.distance) {
          const tanHalf = Math.tan(((view.fov || 40) * DEG) / 2), disc = Math.tan(Math.asin(Math.min(0.95, 1 / Math.max(view.distance, 1.05)))) / tanHalf, own = radius / Math.max(sc.depth, 0.1) / tanHalf, off = Math.hypot(sc.x, sc.y);
          if (off < disc - own * 0.5) cost += 3; else if (off < disc + own) cost += 0.7;
        }
        const edge = Math.max(Math.abs(sc.x) / aspect, Math.abs(sc.y));
        if (sc.depth < 0.2 || edge > 1) cost += 2 + Math.max(0, edge - 1);        // not in the frame
        else if (edge > 0.82) cost += 0.6;
        for (const q of placed) cost += Math.max(0, keep - Math.hypot(sc.x - q.x, sc.y - q.y)) * 6;
        if (!best || cost < best.cost) best = { cost, phase, sc };
      }
      placed.push(best.sc);
      return { ...m, phase: round(best.phase, 4) };
    });
  }

  /**
   * The opening camera for a moon with a giant in its sky: yaw and pitch (like the orbit camera) that put the giant behind
   * the moon, filling a chosen share of the frame, with the moon showing a lit crescent to gibbous face.  A small search
   * over the camera's directions, scored by what the picture would hold; no randomness.
   */
  function frameMoonView(toGiant, theta, sunDir, opts = {}) {
    const fov = opts.fov || 40, aspect = opts.aspect || 1.6, dist = opts.distance || 5, want = opts.coverage ?? 0.3, wantLit = opts.lit ?? 0.45;
    const tanY = Math.tan((fov * DEG) / 2), tanX = tanY * aspect, halfX = Math.atan(tanX);
    const moonR = Math.asin(Math.min(1, 1 / dist)), starDir = opts.star || sunDir;
    // the star in the picture (not behind the moon) is worth having: its glare and the way it meets the giant's limb
    const starSeen = (fwd, right, up) => {
      const z = v3.dot(starDir, fwd);
      if (z <= 0.2) return false;
      const x = v3.dot(starDir, right) / z, y = v3.dot(starDir, up) / z;
      return Math.abs(x) < tanX * 0.9 && Math.abs(y) < tanY * 0.9 && Math.acos(clamp(z, -1, 1)) > moonR + 0.03;
    };
    // sample the frame on a grid of view directions
    const grid = [];
    for (let j = 0; j < 9; j++) for (let i = 0; i < 15; i++) grid.push([((i + 0.5) / 15 * 2 - 1) * tanX, ((j + 0.5) / 9 * 2 - 1) * tanY]);
    let best = null;
    for (let yaw = -180; yaw < 180; yaw += 6) {
      for (let pitch = -12; pitch <= 30; pitch += 6) {
        const c = v3.fromAzEl(yaw * DEG, pitch * DEG), fwd = v3.scale(c, -1);
        const right = v3.normalize(v3.cross(fwd, [0, 1, 0])), up = v3.cross(right, fwd);
        let seen = 0, whole = 0;
        for (const [x, y] of grid) {
          const d = v3.normalize(v3.add(fwd, v3.add(v3.scale(right, x), v3.scale(up, y))));
          if (Math.acos(clamp(v3.dot(d, toGiant), -1, 1)) >= theta) continue;
          whole++;
          if (Math.acos(clamp(v3.dot(d, fwd), -1, 1)) >= moonR) seen++;       // the moon covers the middle of the frame
        }
        const coverage = seen / grid.length, hidden = whole ? 1 - seen / whole : 0;
        const lit = (1 + v3.dot(c, sunDir)) / 2;                       // lit share of the face the camera sees
        const off = Math.acos(clamp(v3.dot(fwd, toGiant), -1, 1));     // how far the giant's centre is from the middle of the frame
        // the giant beside the moon (not behind it), filling a good share of the frame, the moon showing a crescent to gibbous face
        const score = -Math.abs(coverage - want) * 5 - Math.max(0, hidden - 0.35) * 2 - Math.abs(lit - wantLit) * 1.4
          - (v3.dot(fwd, toGiant) < 0.2 ? 2 : 0) - Math.max(0, off - halfX) * 4 - Math.max(0, moonR + 0.4 * theta - off) * 2 - Math.abs(pitch - 8) / 140
          + (starSeen(fwd, right, up) ? 0.3 : 0)
          // the giant's light on the face the camera sees: a giant at the edge of the frame lights the moon, one behind it lights the far side
          + Math.min(1, (opts.shine || 0) * 40) * ((1 + v3.dot(c, toGiant)) / 2) * 0.8;
        if (!best || score > best.score) best = { yaw: yaw * DEG, pitch: pitch * DEG, coverage, hidden, lit, score };
      }
    }
    return best;
  }

  // --------------------------------------------------------------------------------------------------------- generator
  const INNER = 3.4, OUTER = 8;      // giant radii: inside the first the tides heat a moon, outside the second it is cold (the generator's orbits lie mostly between them)
  const REACH = 13;                  // giant radii: a long list is packed to lie inside this
  const pickKind = (rng, zone, orbit, wantWorld) => {
    const w = ZONE_KINDS[zone].map(([k, x]) => {
      let f = x;
      if (orbit < INNER) f *= k === 'volcanic' ? 3 : k === 'frozen' ? 0.5 : 1;
      if (orbit > OUTER) f *= k === 'frozen' || k === 'airless' ? 1.5 : k === 'volcanic' ? 0.1 : k === 'verdant' || k === 'ocean' ? 0.3 : 1;
      if (!wantWorld && LIVING.has(k)) f = 0;                  // a body is airless: living kinds are worlds only
      return [k, f];
    });
    return rng.weighted(w);
  };

  /**
   * The tilt of a generated moon's orbit from a number u in -1..1: about a third of the moons lie close to the giant's equator (up to 3 degrees), where its rings are, and the
   * rest are tilted from 4 to 20 degrees, either way (about nodes of their own), so that the moons are not one flat sheet.
   */
  function inclOf(u) {
    const m = Math.abs(u), a = m < 0.34 ? 0.05 * (m / 0.34) : 0.07 + 0.28 * ((m - 0.34) / 0.66);
    return Math.sign(u) * a;
  }
  /** one moon of a kind: a body (an airless ball) or a world of that kind */
  function makeMoon(rng, kindId, orbit, world, giantKm = 70000, forced = null) {
    const kind = kindById.get(kindId) || KINDS[5];
    const phase = rng.range(0, TAU);
    const base = { v: 2, orbit: round(clamp(orbit, LIMITS.orbit[0], LIMITS.orbit[1]), 3), phase: round(phase, 4), incl: round(inclOf(rng.range(-1, 1)), 4), node: round(rng.range(0, TAU), 4), seed: rng.int(1, 999999), ecc: round(rng.chance(0.3) ? rng.range(0.01, 0.06) : 0, 3), tilt: round(rng.range(0, 0.09), 3), spinHours: round(rng.range(14, 60), 1) };
    if (world) {
      const pick = rng.pick(kind.types), typeId = forced && WS.gen.type(forced) ? forced : pick, mix = SIZE_BY_TYPE[typeId] || SIZE_MIX[kind.id];   // (a chosen type is still one draw, so that the rest of the record is what it would have been)
      const [lo, hi] = rng.weighted(mix);
      return { ...base, kind: 'world', sizeKm: round(rng.range(lo, hi) * R_EARTH, -1), type: kind.body || 'rock', world: { typeId, seed: rng.int(1, 999999), overrides: {} } };
    }
    const type = kind.body || 'rock', [c0, c1, cr] = BODY_TYPES[type];
    const jit = (c) => c.map((x) => clamp(x * (1 + rng.range(-0.1, 0.1)), 0, 1));
    return { ...base, kind: 'body', type, sizeKm: round(rng.range(600, 3200), -1), color: jit(hex(c0)), color2: jit(hex(c1)), craters: cr };
  }

  /**
   * A list of moon records for a giant.  giant = {typeId, radiusKm, ringOuter}.  mode: 'auto' spaces the orbits the way
   * resonance chains do and picks each kind from the heat it would get (the star, the tides of the moons inside it);
   * 'showcase' makes one large world with a few small companions.  `typeId`: the world type the first world has (a viewer who adds a world chooses it),
   * with the kind and the sizes that go with it, instead of one by the heat.  Deterministic in `rng`.
   */
  function generate(giant, rng, opts = {}) {
    const zone = zoneOf(giant.typeId), km = giant.radiusKm || 70000;
    const count = clamp(Math.round(opts.count ?? rng.int(3, 4)), 0, LIMITS.moons), worlds = clamp(Math.round(opts.worlds ?? 1), 0, Math.min(count, LIMITS.worlds));
    const mode = opts.mode === 'showcase' ? 'showcase' : 'auto';
    const ringEdge = giant.ringOuter ? giant.ringOuter + 0.3 : 0;
    const list = [];
    let chosen = false;
    // (close in: the first moon just outside the rings, and each next one a quarter or so farther out, so that most of the moons lie within a few ring radii)
    let a = Math.max(rng.range(2.6, 3.3), ringEdge, opts.minOrbit || 0);
    for (let i = 0; i < count; i++) {
      const world = i < worlds;
      let kind;
      if (mode === 'showcase' && world) kind = zone === 'hot' ? rng.pick(['arid', 'volcanic']) : zone === 'cold' ? rng.pick(['frozen', 'ocean']) : rng.pick(['verdant', 'ocean', 'verdant']);
      else kind = pickKind(rng, zone, a, world);
      const forced = world && !chosen && opts.typeId && WS.gen.type(opts.typeId) ? opts.typeId : null;
      if (forced) { kind = kindOf(forced); chosen = true; }
      if (mode === 'showcase' && world) a = Math.max(a, rng.range(3.2, 4.4));
      const m = makeMoon(rng, kind, a, world, km, forced);
      if (mode === 'showcase' && !world) m.sizeKm = round(rng.range(500, 1600), -1);
      list.push(m);
      // resonance-like spacing, but never wider than leaves the moons still to come inside the outer limit: a long list is packed closer
      const left = count - i - 1, room = left > 0 ? Math.pow(REACH / a, 1 / left) : 2;
      a *= Math.max(1.12, Math.min(rng.range(1.16, 1.34), room));
      if (a > LIMITS.orbit[1]) break;
    }
    return list.map((m) => normalizeMoon(m, km));
  }

  // ------------------------------------------------------------------------------------------------------- minor moons
  /** how many featured moons and how many minor ones a giant of this size has by default: the larger the giant, the more */
  function moonCounts(giantKm) {
    const km = clamp(giantKm || 70000, LIMITS.giantKm[0], LIMITS.giantKm[1]);
    return { featured: clamp(Math.round(2 + km / 25000), 3, LIMITS.featured), swarm: Math.round(clamp((km - 25000) / 1000, 0, 150)) };
  }
  /** the statistics of a swarm of minor moons, made safe */
  function normalizeSwarm(w) {
    const L = LIMITS.swarm, o = isPlain(w) ? w : {};
    const inner = clamp(num(o.inner, 8), L.orbit[0], L.orbit[1]);
    const minKm = clamp(num(o.minKm, 20), L.km[0], L.km[1]);
    return {
      count: Math.round(clamp(num(o.count, 0), L.count[0], L.count[1])), seed: Math.max(1, Math.round(num(o.seed, 1))),
      inner, outer: clamp(num(o.outer, 40), inner, L.orbit[1]), minKm, maxKm: clamp(num(o.maxKm, 260), minKm, L.km[1]),
      ecc: clamp(num(o.ecc, 0.2), L.ecc[0], L.ecc[1]), incl: clamp(num(o.incl, 0.35), L.incl[0], L.incl[1]), retro: clamp(num(o.retro, 0.4), L.retro[0], L.retro[1]),
      glow: clamp(num(o.glow, 30), L.glow[0], L.glow[1]),       // how much brighter than the truth the dots are drawn: tiny moons reflect almost nothing
    };
  }
  /** swarm parameters that suit a giant (the same seed gives the same swarm) */
  function generateSwarm(giant, rng, opts = {}) {
    const km = giant.radiusKm || 70000, n = opts.count ?? moonCounts(km).swarm;
    return normalizeSwarm({ count: n, seed: rng.int(1, 999999), inner: rng.range(2.8, 4.6), outer: rng.range(12, 22), minKm: rng.range(12, 30), maxKm: rng.range(160, 420), ecc: rng.range(0.12, 0.3), incl: rng.range(0.2, 0.5), retro: rng.range(0.25, 0.55) });
  }
  /**
   * The minor moons a swarm stands for: one record per moon, from the seed alone.  Orbits are spread evenly in the logarithm of
   * the distance, sizes fall off steeply (many small ones, a few larger), and the more distant a moon, the more eccentric and
   * inclined it is, as the irregular satellites of the real giants are; a share of them run against the giant's turning.
   */
  function swarmMoons(swarm, giantKm = 70000) {
    const w = normalizeSwarm(swarm), rng = WS.core.rng.create((w.seed * 2654435761) >>> 0), out = [];
    for (let i = 0; i < w.count; i++) {
      const u = rng.next(), far = (u - 0.0) ** 1.0;
      const orbit = w.inner * Math.pow(w.outer / w.inner, u);
      const lean = 0.25 + 0.75 * far;
      const km = w.minKm * Math.pow(w.maxKm / w.minKm, Math.pow(rng.next(), 3));
      const shade = rng.range(0.55, 1.15);
      out.push({
        orbit, phase: rng.range(0, TAU), ecc: w.ecc * lean * rng.range(0.3, 1), peri: rng.range(0, TAU), incl: (rng.next() < 0.5 ? -1 : 1) * w.incl * lean * rng.range(0.2, 1), node: rng.range(0, TAU),
        retro: rng.next() < w.retro * (0.4 + 0.6 * far), sizeKm: km, radius: km / giantKm, tint: [shade, shade * rng.range(0.92, 1), shade * rng.range(0.85, 1)],
      });
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------------ starting systems
  /**
   * Six systems to begin from.  Each is only a set of the options above (a type and seed with overrides), so any of them can be
   * taken apart.  `view` says which world opens: 'moon' (a world with the giant in its sky) or 'giant' (the giant with its moons).
   * make(seed) -> {type, seed, overrides}; deterministic in the seed.
   */
  const star = (az, el, temperature) => ({ azimuth: az, elevation: el, ...(temperature ? { temperature } : {}) });
  /** an opening camera that looks at a moon with the giant behind it: yaw, pitch and distance around the giant's centre */
  function viewOnMoon(P, gap = 1.6, turn = 0.3) {
    const d = v3.len(P), dir = v3.rotate(v3.scale(P, 1 / d), [0, 1, 0], turn);
    return { yaw: Math.atan2(dir[0], dir[2]), pitch: Math.asin(clamp(dir[1], -1, 1)) + 0.08, distance: d + gap };
  }
  /** a giant view's moons put where the opening camera sees them (the giant's own tilt and the star decide the equator) */
  function placeIn(typeId, seed, km, starOverride, view, list) {
    const g = WS.gen.createSpec(typeId, seed, { physical: { radiusKm: km }, star: starOverride });
    const sun = v3.fromAzEl(g.star.azimuth * DEG, g.star.elevation * DEG);
    return placeInView(list, { yaw: g.camera.yaw, pitch: g.camera.pitch, ...view }, equatorOf(g.display, g.gas, sun), km).map((m) => normalizeMoon(m, km));
  }
  /** the camera that frames the first world moon of a list against its giant */
  function onFirstMoon(typeId, seed, km, starOverride, list, gap, turn) {
    const g = WS.gen.createSpec(typeId, seed, { physical: { radiusKm: km }, star: starOverride });
    const sun = v3.fromAzEl(g.star.azimuth * DEG, g.star.elevation * DEG);
    const m = list.find((x) => x.kind === 'world') || list[0];
    const c = viewOnMoon(m3.apply(equatorOf(g.display, g.gas, sun), orbitPosition(m, 0, 1)), gap, turn);
    return { yaw: round(c.yaw, 4), pitch: round(c.pitch, 4), distance: round(c.distance, 3) };
  }
  const PRESETS = [
    {
      id: 'verdant-colossus', view: 'moon', name: 'Verdant moon, huge giant',
      blurb: 'A banded giant of 130,000 km radius fills the sky above a locked verdant moon; the star is low and to one side.',
      make: (seed) => {
        const r = WS.core.rng.create(seed ^ 0x51a3), type = r.pick(['jungle', 'terran', 'tropical', 'continental']);
        return { type, seed, overrides: { star: star(58, 6), physical: { radiusKm: Math.round(r.range(5600, 6900)) }, system: { giant: { enabled: true, typeId: r.pick(['gas-giant', 'temperate-gas-giant', 'rose-giant']), seed: r.int(1, 99999), overrides: { 'physical.radiusKm': 130000 } }, moon: { orbit: 3.8, lock: true }, position: 72 } } };
      },
    },
    {
      id: 'ocean-ring-arc', view: 'moon', name: 'Ocean moon, ring arc',
      blurb: 'A ringed giant seen from an ocean moon: the ring plane is a thin bright arc across the sky.',
      make: (seed) => {
        const r = WS.core.rng.create(seed ^ 0x77c1), type = r.pick(['ocean', 'archipelago', 'pelagic']);
        return { type, seed, overrides: { star: star(40, 14), physical: { radiusKm: Math.round(r.range(6200, 8200)) }, system: { giant: { enabled: true, typeId: 'cold-gas-giant', seed: r.int(1, 99999), overrides: { 'gas.rings.enabled': true, 'gas.rings.style': 'saturn', 'physical.radiusKm': 90000 } }, moon: { orbit: 5, incl: 8 * DEG }, position: 70 } } };
      },
    },
    {
      id: 'frozen-trio', view: 'giant', name: 'Frozen trio',
      blurb: 'Three ice worlds on a resonant chain, their shadows crossing the cloud tops, each crescent lit on its dark half by the giant.',
      make: (seed) => {
        const r = WS.core.rng.create(seed ^ 0x3b19), km = 70000, mk = (orbit, kmSize, typeId, world, tilt) => normalizeMoon({ v: 2, kind: world ? 'world' : 'body', type: 'ice', sizeKm: kmSize, orbit, phase: r.range(0, TAU), incl: tilt + r.range(-0.02, 0.02), node: r.range(0, TAU), seed: r.int(1, 99999), lock: true, world: world ? { typeId, seed: r.int(1, 99999), overrides: {} } : undefined }, km);
        const list0 = [mk(3.4, 4000, r.pick(['glacial', 'ice', 'subsurface-ocean']), true, 0.12), mk(5, 2600, r.pick(['frozen', 'grooved-ice-moon', 'teal-ice']), true, -0.2), mk(7.4, 1800, null, false, 0.28)];
        const cam = onFirstMoon('cold-gas-giant', seed, km, star(52, 10), list0, 2.4, 0.1);
        return { type: 'cold-gas-giant', seed, overrides: { star: star(52, 10), physical: { radiusKm: km }, gas: { moons: { visible: true, list: list0, swarm: normalizeSwarm({ count: 18, seed: r.int(1, 99999), inner: 3.3, outer: 15 }) } }, camera: { ...cam, fov: 40 } } };
      },
    },
    {
      id: 'ringed-colossus', view: 'giant', name: 'Ringed colossus',
      blurb: 'A turquoise giant of 118,000 km radius (1.65 Jupiters) with a ring system more than three radii wide, under one sun, and four living worlds close in beyond the rings, on orbits tilted this way and that: jungle, a forest that glows by night, an emerald world and an archipelago ocean.',
      make: (seed) => {
        const r = WS.core.rng.create(seed ^ 0x2c71), km = 118000;
        const mk = (orbit, kmSize, typeId, tilt) => normalizeMoon({ v: 2, kind: 'world', type: 'rock', sizeKm: Math.round(kmSize * r.range(0.97, 1.03)), orbit, phase: r.range(0, TAU), incl: tilt + r.range(-0.012, 0.012), node: r.range(0, TAU), seed: r.int(1, 99999), lock: true, world: { typeId, seed: r.int(1, 99999), overrides: {} } }, km);
        const ball = (orbit, kmSize, type, tilt) => normalizeMoon({ v: 2, kind: 'body', type, sizeKm: kmSize, orbit, phase: r.range(0, TAU), incl: tilt + r.range(-0.03, 0.03), node: r.range(0, TAU), seed: r.int(1, 99999) }, km);
        // (close in, round the rings that end at 3.15 radii: the first world at 4.2, the last at 7.2, and the orbits tilted from 5 to 18 degrees either way, each about a node of its own)
        const list0 = [mk(4.2, 6800, 'jungle', 0.17), mk(5, 5400, 'bioluminescent', -0.24), mk(6, 6200, 'emerald-world', 0.09), mk(7.2, 7600, 'archipelago', -0.31), ball(3.5, 1200, 'rock', 0.03), ball(8.6, 1800, 'ice', 0.36)];
        const sun = star(36, 14), base = { physical: { radiusKm: km }, star: sun, display: { axialTilt: -0.42 }, gas: { variant: 'aqua', rings: { enabled: true, style: 'saturn', inner: 1.14, outer: 3.15, brightness: 1.2, opacity: 1 }, render: { saturation: 1.3, contrast: 1.18, brightness: 1.05, detail: 1.3 }, aurora: { intensity: 1.4 }, look: { chroma: 0.8 }, flow: { stormScale: 1.3, turbulence: 1.3 } } };
        const g = WS.gen.createSpec('gas-methane', seed, base), sunDir = v3.fromAzEl(g.star.azimuth * DEG, g.star.elevation * DEG);
        const view = { yaw: 0.35, pitch: 0.33, distance: 11.5, fov: 40 };
        const list = placeInView(list0, view, equatorOf(g.display, g.gas, sunDir), km).map((m) => normalizeMoon(m, km));
        return { type: 'gas-methane', seed, overrides: { ...base, gas: { ...base.gas, moons: { visible: true, list, swarm: normalizeSwarm({ count: 36, seed: r.int(1, 99999), inner: 3.4, outer: 14, minKm: 5, maxKm: 400 }) } }, camera: { ...view, maxDistance: 90 } } };
      },
    },
    {
      id: 'furnace-pair', view: 'giant', name: 'Furnace pair',
      blurb: 'Two volcanic moons on tight orbits round a hot orange giant; the inner one glows from tidal heating.',
      make: (seed) => {
        const r = WS.core.rng.create(seed ^ 0x6d2f), km = 110000, mk = (orbit, kmSize, typeId, tilt) => normalizeMoon({ v: 2, kind: 'world', type: 'sulfur', sizeKm: kmSize, orbit, phase: r.range(0, TAU), incl: tilt, seed: r.int(1, 99999), lock: true, world: { typeId, seed: r.int(1, 99999), overrides: {} } }, km);
        const list0 = [mk(2.7, 2600, r.pick(['lava', 'molten']), 0.06), mk(4.3, 3400, r.pick(['sulfuric', 'geothermal', 'ash']), -0.19)];
        const cam = onFirstMoon('furnace-giant', seed, km, star(50, 12), list0, 1.5, 0.3);
        return { type: 'furnace-giant', seed, overrides: { star: star(50, 12), physical: { radiusKm: km }, gas: { moons: { visible: true, list: list0 } }, camera: { ...cam, fov: 40 } } };
      },
    },
    {
      id: 'eclipse-season', view: 'moon', name: 'Eclipse season',
      blurb: 'The moon is inside the giant\'s shadow: the star hangs at the giant\'s limb as a gold ring.',
      make: (seed) => {
        const r = WS.core.rng.create(seed ^ 0x1e5d), type = r.pick(['terran', 'continental', 'forest', 'jungle']);
        return { type, seed, overrides: { star: star(60, 4), physical: { radiusKm: Math.round(r.range(5800, 6800)) }, system: { giant: { enabled: true, typeId: 'gas-giant', seed: r.int(1, 99999), overrides: { 'physical.radiusKm': 100000 } }, moon: { orbit: 4.4, lock: true }, position: 166.5, clock: 0 } } };
      },
    },
  ];
  const presetById = new Map(PRESETS.map((p) => [p.id, p]));

  // ------------------------------------------------------------------------------------------------------ the giant itself
  /** the mean albedo of a giant's cloud decks (rgb): what the light it reflects is tinted by */
  function meanTint(spec) {
    let acc = [0, 0, 0], w = 0;
    for (const b of spec?.gas?.bands || []) {
      const k = Math.max(0, Math.sin(Math.min(90, b.b) * DEG) - Math.sin(Math.max(-90, b.a) * DEG));
      acc = [acc[0] + b.c[0] * k, acc[1] + b.c[1] * k, acc[2] + b.c[2] * k];
      w += k;
    }
    return w > 0 ? acc.map((v) => v / w) : [0.6, 0.55, 0.45];
  }
  /** the angle (in the giant's equatorial plane) at which a moon is on the star's side of the giant */
  const starSidePhase = (eq, sunDir) => { const e = m3.apply(m3.transpose(eq), sunDir); return Math.atan2(e[2], e[0]); };
  /**
   * The moon of a moon view with its orbit position applied.  `system.position` (degrees from the star's side) is the slider; it
   * wins over a phase carried from the giant view, and it stays relative to the star when the star is moved.
   */
  function resolveMoon(sys, eq, sunDir) {
    const m = { ...sys.moon };
    if (Number.isFinite(sys.position)) m.phase = round(wrap(starSidePhase(eq, sunDir) + sys.position * DEG), 5);
    return m;
  }
  const giantCache = new Map();
  /** the giant a system names, made safe: explicit overrides are restored after the finalizers, so a bad type can still arrive */
  function resolveGiant(g) {
    const type = WS.gen.type?.(g?.typeId);
    return { typeId: type && type.family === 'gas' && !type.hidden ? type.id : 'gas-giant', seed: Math.max(1, Math.round(num(g?.seed, 1))), overrides: cleanFlat(g?.overrides) };
  }
  /** the spec of the giant a system names, with its size, tint and tilt (cached: building a giant is not free) */
  function giantInfo(g0) {
    const g = resolveGiant(g0);
    const key = `${g.typeId}|${g.seed}|${JSON.stringify(g.overrides)}`;
    let hit = giantCache.get(key);
    if (!hit) {
      const spec = WS.gen.createSpec(g.typeId, g.seed, expand(g.overrides));
      hit = { spec, giant: g, km: clamp(num(spec.physical?.radiusKm, 70000), LIMITS.giantKm[0], LIMITS.giantKm[1]), tint: meanTint(spec), massEarth: num(spec.physical?.massEarth, 300) };
      if (giantCache.size > 6) giantCache.delete(giantCache.keys().next().value);
      giantCache.set(key, hit);
    }
    return hit;
  }

  // -------------------------------------------------------------------------------------------------- the moon's sky
  /** The system a moon world sits in, filled where it is missing.  Called by the spec finalizer; deterministic in `rng`. */
  function fillMoonView(spec, rng, own) {
    const sys = spec.system;
    if (!isPlain(sys) || !isPlain(sys.giant) || sys.giant.enabled === false) return;
    const kind = kindById.get(kindOf(spec.typeId)) || KINDS[0];
    const g = sys.giant;
    if (!WS.gen.type?.(g.typeId) || WS.gen.type(g.typeId).family !== 'gas') g.typeId = pickGiant(kind.id, rng.fork('giant'));
    g.seed = Math.max(1, Math.round(num(g.seed, rng.fork('giant-seed').int(1, 999999))));
    g.enabled = true;
    g.overrides = cleanFlat(g.overrides);
    sys.v = 1;
    const info = giantInfo(g);
    const mr = rng.fork('moon');
    const m = isPlain(sys.moon) ? sys.moon : (sys.moon = {});
    m.orbit = clamp(num(m.orbit, round(mr.range(kind.orbit[0], Math.min(kind.orbit[1], kind.orbit[0] + 1.4)), 2)), LIMITS.orbit[0], LIMITS.orbit[1]);
    m.ecc = clamp(num(m.ecc, 0), LIMITS.ecc[0], LIMITS.ecc[1]);
    m.peri = num(m.peri, 0);
    m.incl = clamp(num(m.incl, 0), LIMITS.incl[0], LIMITS.incl[1]);
    m.node = num(m.node, 0);
    m.retro = !!m.retro;
    m.lock = typeof m.lock === 'boolean' ? m.lock : m.orbit < LOCK_WITHIN;
    m.tilt = clamp(num(m.tilt, 0), LIMITS.tilt[0], LIMITS.tilt[1]);
    m.spinHours = clamp(num(m.spinHours, 36), LIMITS.spinHours[0], LIMITS.spinHours[1]);
    sys.index = clamp(Math.round(num(sys.index, 0)), 0, LIMITS.moons - 1);
    sys.shine = clamp(num(sys.shine, 1), LIMITS.shine[0], LIMITS.shine[1]);
    sys.clock = clamp(num(sys.clock, 1), LIMITS.clock[0], LIMITS.clock[1]);
    sys.eclipses = sys.eclipses !== false;
    sys.siblings = (Array.isArray(sys.siblings) ? sys.siblings : []).slice(0, LIMITS.moons - 1).map((x) => normalizeMoon(x)).filter(Boolean);
    // no sibling: the moon keeps company (two small bodies, placed by rule) unless the system says it is alone
    if (sys.siblings.length === 0 && sys.companions !== false && !Array.isArray(own?.system?.siblings)) {
      sys.siblings = generate({ typeId: g.typeId, radiusKm: info.km }, rng.fork('companions'), { mode: 'auto', count: 2, worlds: 0, minOrbit: m.orbit * 1.5 });
    }
    // where the moon is on its orbit, as an angle from the star's side (0: between the star and the giant, so the giant is full;
    // 180: behind it, in its shadow); an orbit position nobody gave is a gibbous giant
    const sunDir = v3.fromAzEl((spec.star?.azimuth ?? 48) * DEG, (spec.star?.elevation ?? 12) * DEG);
    const eq = equatorOf(info.spec.display, info.spec.gas, sunDir);
    // with no phase and no position given, the giant is gibbous
    const side = starSidePhase(eq, sunDir);
    if (!Number.isFinite(m.phase)) m.phase = round(wrap(side + 55 * DEG), 4);
    const moon0 = resolveMoon(sys, eq, sunDir);
    // the opening camera: the giant beside the moon, filling about a third of the frame
    if (spec.camera) {
      if (!Number.isFinite(own?.camera?.fov)) spec.camera.fov = 46;
      if (!Number.isFinite(own?.camera?.distance)) spec.camera.distance = 5;
      spec.camera.maxDistance = Math.max(spec.camera.maxDistance || 0, 60);
      if (!Number.isFinite(own?.camera?.yaw) && !Number.isFinite(own?.camera?.pitch)) {
        const P = m3.apply(eq, orbitPosition(moon0, 0, sys.clock));
        const sky = giantSky(P, sunDir, info.tint);
        const view = frameMoonView(sky.toGiant, sky.theta, sunDir, { fov: spec.camera.fov, distance: spec.camera.distance, shine: sky.k });
        if (view) { spec.camera.yaw = round(view.yaw, 4); spec.camera.pitch = round(view.pitch, 4); }
      }
    }
    sys.showSiblings = sys.showSiblings !== false;
  }
  /** a giant that suits a kind of moon (the heat the moon would need) */
  function pickGiant(kindId, rng) {
    const pool = { verdant: ['gas-giant', 'temperate-gas-giant', 'biosphere-giant', 'rose-giant'], ocean: ['gas-giant', 'temperate-gas-giant', 'gas-hydrogen'], arid: ['hot-gas-giant', 'gas-giant', 'gas-hydrogen'], frozen: ['cold-gas-giant', 'ice-giant', 'gas-methane', 'gas-helium'], volcanic: ['hot-gas-giant', 'furnace-giant', 'gas-giant'], airless: ['gas-giant', 'cold-gas-giant', 'gas-hydrogen'], exotic: ['gas-methane', 'cold-gas-giant', 'ice-giant'], built: ['gas-giant', 'temperate-gas-giant', 'gas-hydrogen'] }[kindId] || ['gas-giant'];
    return rng.pick(pool);
  }

  // ----------------------------------------------------------------------------------------------------- the two views
  /**
   * The moon world a giant's record describes, as arguments for createSpec / app.show: {type, seed, overrides}.  The
   * overrides carry the system, so the view can say where the giant is, and the way back.
   * giant = {type, seed, overrides} of the giant as the app holds it (its overrides may carry the moon list: it is
   * taken out here and travels in system.siblings instead).
   */
  function worldOverrides(rec, giantSpec) {
    const w = rec.world;
    const air = w.air && AIR_PATCH[w.air] ? expand(AIR_PATCH[w.air]) : {};
    const overrides = WS.gen.deepMerge(WS.gen.deepMerge({}, air), expand(w.overrides));
    if (w.look) overrides.look = w.look;
    if (Number.isFinite(w.clouds)) WS.gen.setPath(overrides, 'clouds.coverage', w.clouds);
    if (Number.isFinite(w.sea)) WS.gen.setPath(overrides, 'ocean.coverage', w.sea);
    WS.gen.setPath(overrides, 'physical.radiusKm', rec.sizeKm);
    // the same sky: the giant's own star (and its companion, where it has one) and backdrop come with the world
    if (giantSpec) {
      overrides.star = WS.gen.clone(giantSpec.star);
      overrides.sky = WS.gen.clone(giantSpec.sky);
      if (giantSpec.star2) overrides.star2 = WS.gen.clone(giantSpec.star2);
    }
    return overrides;
  }

  /** a record of a giant's list as a version 2 record: a record of today's presets is a body of the size its radius gives */
  function asV2(rec, giantKm = 70000) {
    if (!isPlain(rec)) return null;
    return normalizeMoon(isV2(rec) ? rec : { ...rec, v: 2, kind: 'body', sizeKm: kmOf(rec, giantKm) }, giantKm);
  }
  /** the world a body is when it is visited: a world of the kind whose airless ball its surface is (a rock: an airless world), with the body's own seed */
  function worldOfBody(rec, giantKm = 70000) {
    const r = asV2(rec, giantKm);
    if (!r || (r.kind === 'world' && r.world)) return r;
    const types = (KINDS.find((k) => k.body === r.type) || kindById.get('airless')).types;
    return normalizeMoon({ ...r, kind: 'world', world: { typeId: types[(r.seed - 1) % types.length], seed: r.seed, overrides: {} } }, giantKm);
  }

  /**
   * Go to a moon: the world of the moon with this index in the giant's list becomes the world on screen, with the giant in its sky.  Every moon can
   * be visited: a body (an airless ball, or a moon of today's presets) is visited as the world it would be (worldOfBody), and goes back as it was
   * if nothing of the world was touched (see leave).
   */
  function visit(giant, list, index, giantSpec) {
    const goverrides = WS.gen.clone(giant.overrides || {});
    const kept = {};                                       // the moons' clock, shine and eclipse switches: the system's own in the moon view
    const gm = goverrides.gas && goverrides.gas.moons;
    if (isPlain(gm)) {
      for (const k of ['clock', 'shine', 'eclipses']) if (gm[k] !== undefined) { kept[k] = gm[k]; delete gm[k]; }
      delete gm.list;                                      // the list travels as the siblings; the swarm and the rest stay with the giant
      if (!Object.keys(gm).length) delete goverrides.gas.moons;
      if (!Object.keys(goverrides.gas).length) delete goverrides.gas;
    }
    const flat = cleanFlat(flatten(goverrides));
    const km = giantInfo({ typeId: giant.type, seed: giant.seed, overrides: flat }).km;
    const orig = list[index];
    let rec = asV2(orig, km), asBody = null;
    if (!rec) return null;
    if (rec.kind !== 'world' || !rec.world) { asBody = WS.gen.clone(orig); rec = worldOfBody(rec, km); }
    const w = rec.world;
    const overrides = worldOverrides(rec, giantSpec);
    overrides.system = {
      v: 1,
      giant: { enabled: true, typeId: giant.type, seed: giant.seed, overrides: flat },
      index,
      moon: { orbit: rec.orbit, ecc: rec.ecc || 0, peri: rec.peri || 0, phase: rec.phase || 0, incl: rec.incl || 0, node: rec.node || 0, retro: !!rec.retro, lock: isLocked(rec), tilt: rec.tilt || 0, spinHours: rec.spinHours || 36 },
      siblings: list.filter((_, i) => i !== index),
      ...(asBody ? { fromBody: asBody } : {}),
      ...kept,
    };
    return { type: w.typeId, seed: w.seed, overrides };
  }

  /**
   * Go from the moon world on screen to another moon of its giant (`index` in system.siblings) in one step: back to the giant and into that moon.
   * moon and giantSpec as for leave and visit.
   */
  function hop(spec, moon, index, giantSpec) {
    const sys = spec.system, back = leave(spec, moon);
    if (!back || !sys || !Array.isArray(sys.siblings) || !sys.siblings[index]) return null;
    const list = back.overrides.gas && back.overrides.gas.moons && back.overrides.gas.moons.list;
    if (!Array.isArray(list)) return null;
    const at = clamp(Math.round(num(sys.index, 0)), 0, sys.siblings.length);       // where leave put the moon it is leaving
    return visit({ type: back.type, seed: back.seed, overrides: back.overrides }, list, index < at ? index : index + 1, giantSpec || spec);
  }

  /**
   * The way back: the giant {type, seed, overrides} whose moon list is this system's, with the moon the app is showing
   * written back as a world record (so what you changed in it comes with you).
   * moon = {type, seed, overrides} of the moon as the app holds it; spec is its created spec (system, physical).
   */
  function leave(spec, moon) {
    const sys = spec.system;
    if (!sys || !sys.giant) return null;
    const own = flatten(WS.gen.clone(moon.overrides || {}));
    const carried = {};
    for (const k of Object.keys(own)) {
      if (/^(star2?|sky)\./.test(k)) { carried[k] = own[k]; delete own[k]; }          // the giant's sky is the same sky
      else if (k === 'system' || k.startsWith('system.') || k === 'moons' || k.startsWith('moons.') || k.startsWith('physical.radiusKm') || k.startsWith('camera.')) delete own[k];
    }
    const info = giantInfo(sys.giant);
    // what the moon view carries of the sky is the giant's own unless the viewer changed it there: only a change is written back, so that a giant that is
    // gone back to is the one that was left (and a kept world, see Engine.load's hold, can still serve it)
    const valueAt = (obj, path) => path.split('.').reduce((o, k) => (o === undefined || o === null ? undefined : o[k]), obj);
    for (const k of Object.keys(carried)) if (JSON.stringify(valueAt(info.spec, k)) === JSON.stringify(carried[k])) delete carried[k];
    // the star as it stands now (a sun moved in the moon view), not the one the spec was made with
    const sun = v3.fromAzEl((carried['star.azimuth'] ?? spec.star?.azimuth ?? 48) * DEG, (carried['star.elevation'] ?? spec.star?.elevation ?? 12) * DEG);
    const m = resolveMoon(sys, equatorOf(info.spec.display, info.spec.gas, sun), sun);
    const sizeKm = clamp(num(spec.physical?.radiusKm, 5000), LIMITS.moonKm[0], LIMITS.moonKm[1]);
    let rec = {
      v: 2, kind: 'world', type: (kindById.get(kindOf(moon.type)) || KINDS[5]).body || 'rock', sizeKm, seed: moon.seed,
      orbit: m.orbit, ecc: m.ecc, peri: m.peri, phase: m.phase, incl: m.incl, node: m.node, retro: !!m.retro, lock: m.lock, tilt: m.tilt, spinHours: m.spinHours,
      world: { typeId: moon.type, seed: moon.seed, overrides: cleanFlat(own) },
    };
    // a body that was visited goes back as it was, unless its world was touched (a world is what the viewer made of it): nothing of its own, the world it
    // was made as, and the orbit it came with; a record of today's presets then goes back exactly as it was
    if (isPlain(sys.fromBody)) {
      const r0 = asV2(sys.fromBody, info.km), w0 = r0 && worldOfBody(r0, info.km).world, near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;
      const same = (a, b) => near(wrap(a - b + Math.PI), Math.PI);
      const world = !!w0 && (moon.type !== w0.typeId || moon.seed !== w0.seed || Object.keys(cleanFlat(own)).length > 0);
      if (r0 && !world) {
        const orbit = near(m.orbit, r0.orbit) && near(m.ecc, r0.ecc || 0) && same(m.phase, r0.phase || 0) && near(m.incl, r0.incl || 0) && same(m.node, r0.node || 0) && !!m.retro === !!r0.retro
          && m.lock === isLocked(r0) && near(m.tilt, r0.tilt || 0) && near(m.spinHours, r0.spinHours || 24) && near(sizeKm, r0.sizeKm, 0.5);
        rec = orbit ? WS.gen.clone(sys.fromBody) : { ...r0, sizeKm, orbit: m.orbit, ecc: m.ecc, peri: m.peri, phase: m.phase, incl: m.incl, node: m.node, retro: !!m.retro, lock: m.lock, tilt: m.tilt, spinHours: m.spinHours };
      }
    }
    const list = sys.siblings.slice();
    list.splice(clamp(sys.index, 0, list.length), 0, rec);
    const overrides = expand(sys.giant.overrides);
    for (const k of Object.keys(carried)) WS.gen.setPath(overrides, k, carried[k]);
    WS.gen.setPath(overrides, 'gas.moons.list', list.map((x) => normalizeMoon(x, info.km)).filter(Boolean));
    if (overrides.gas && overrides.gas.moons && overrides.gas.moons.visible === false) WS.gen.setPath(overrides, 'gas.moons.visible', true);     // the moons were switched off: a way back shows them (left alone otherwise, so that a giant that is gone back to is the one that was left)
    if (sys.clock !== undefined && sys.clock !== 1) WS.gen.setPath(overrides, 'gas.moons.clock', sys.clock);
    if (sys.shine !== undefined && sys.shine !== 1) WS.gen.setPath(overrides, 'gas.moons.shine', sys.shine);
    if (sys.eclipses === false) WS.gen.setPath(overrides, 'gas.moons.eclipses', false);
    return { type: sys.giant.typeId, seed: sys.giant.seed, overrides };
  }

  // ----------------------------------------------------------------------------------------------------------- export
  WS.gen.system = {
    LIMITS, ROCHE, LOCK_WITHIN, KINDS, BODY_TYPES, AIR, AIR_PATCH, SIZE_BY_TYPE,
    resolveGiant, giantInfo, meanTint, starSidePhase, resolveMoon,
    kindOf, kindById: (id) => kindById.get(id) || null, zoneOf, pickGiant, isV2, isLocked, radiusOf, kmOf,
    flatten, expand, normalizeMoon, meanMotion, solveKepler, orbitAngle, orbitPosition, orbitNormal, periodHours, moonRotation, equatorOf,
    geometry, lambertPhase, giantSky, giantWidthDeg, nextEvent, framingPenalty, frameMoonView,
    PRESETS, preset: (id, seed = 1) => (presetById.get(id) ? presetById.get(id).make(seed >>> 0 || 1) : null),
    WORLD_KM, SIZE_CLASSES, SIZE_MIX, R_EARTH, moonCounts, normalizeSwarm, generateSwarm, swarmMoons, worldOverrides,
    screenOf, placeInView, viewOnMoon, makeMoon, inclOf, generate, fillMoonView, asV2, worldOfBody, visit, leave, hop,
  };

  // a world with a system gets it completed once the overrides are in
  WS.gen.finalizer((spec, rng, given, own) => {
    if (spec.family === 'terrestrial' && spec.system) fillMoonView(spec, rng.fork('system'), own);
  });
})();
