// Cloud art direction: every cloud bearing terrestrial type gets weather of its own (docs/COLOR-BIBLE.md), composed
// from the base cloud style plus the systems of gen/terrain/cloud-systems.js.  Runs after the type preset (and before
// user overrides) through WS.gen.extendPreset.  Seeds pick a weather regime ("mood") and vary counts, scales and
// latitudes inside the identity.  Terran stays the Earth reference and is not touched.
// Worlds whose weather is tied to the ground (plumes, valley fog, mountain waves) keep clouds.drift close to zero so
// that it never slides off its source; their motion comes from churn, eddies, spinning vortices and glow pulses.
(function () {
  'use strict';
  const WS = window.WS;
  const hex = WS.core.color.hex;

  // the Earth template of the water style switched off: types add back only what belongs to them
  const BARE = { weather: 0, cyclones: 0, hurricanes: 0, itcz: 0, subtropics: 1, stratocumulus: 0, cumulus: 0, cirrus: 0, banding: 0 };

  /** fn(r, mood, spec) returns { ...spec.clouds keys, color: '#hex', systems: {...}, lightning } */
  const sky = (id, moods, fn) => WS.gen.extendPreset(id, (spec, rng) => {
    const r = (a, b) => Math.round(rng.range(a, b) * 10000) / 10000;
    r.int = (a, b) => rng.int(a, b);
    r.pick = (list) => list[rng.int(0, list.length - 1)];
    r.sign = () => (rng.chance(0.5) ? 1 : -1);
    const mood = rng.int(0, moods - 1);
    const { lightning, lightningColor, ...c } = fn(r, mood, spec);
    for (const k of ['color', 'highColor', 'color2', 'darkColor', 'glowColor']) if (typeof c[k] === 'string') c[k] = hex(c[k]);
    Object.assign(spec.clouds, { density: 1, amount: 1, mood }, c);
    spec.clouds.coverageRef = spec.clouds.coverage;       // the cover control scales the systems around this value
    if (lightning !== undefined) spec.night = Object.assign(spec.night || {}, { lightning });
    if (lightningColor) spec.night = Object.assign(spec.night || {}, { lightningColor });
  });
  const water = (o) => Object.assign({ style: 'water', coverage: 0.5 }, BARE, o);
  const clear = (o) => Object.assign({ style: 'clear', coverage: 0.4, opacity: 1 }, o);

  // ============================================================================================== wet and fertile
  // big white systems: wide honeycomb decks over the open sea and one or two great spiral storms
  sky('ocean', 3, (r, m) => water({
    weather: r(0.18, 0.32), cyclones: m === 0 ? 0.35 : 0.6, cumulus: 0.3, cirrus: r(0.3, 0.55), opacity: 1,
    color: '#f4f8fb', thickness: r(0.0095, 0.011),
    systems: {
      cells: { lat: r(26, 40), width: r(22, 30), size: r(1.5, 2.1), open: m === 1 ? 0.8 : r(0.25, 0.6), ocean: 1, patch: m === 1 ? 0.5 : 0.28, amount: 0.95 },
      megastorm: { count: m === 2 ? 2 : 1, size: r(0.36, 0.48) * (m === 1 ? 0.7 : 1), lat: r(16, 28), arms: r.int(2, 3), tight: r(1.1, 1.7), eye: r(0.07, 0.11) },
    },
  }));

  // continental weather: frontal squall arcs, summer thunderheads inland, lee waves, jet cirrus
  sky('continental', 3, (r, m) => {
    const summer = r.sign();
    return water({
      weather: r(0.55, 0.75), cyclones: r(0.6, 0.9), hurricanes: m === 2 ? 1 : 0, stratocumulus: 0.5, cirrus: r(0.35, 0.55),
      drift: 0.0004, highDrift: 2.5, color: '#eef2f4',
      systems: {
        fronts: { count: r.int(7, 9), lat: r(32, 46), width: 14, length: r(0.34, 0.55), curve: r(0.5, 0.9), trail: r(0.09, 0.15), veil: 0.6, land: 1, amount: 1.1 },
        thunder: { lat: r(18, 32), width: 18, hemi: summer, land: 0.95, size: r(2.0, 2.4), density: m === 1 ? 0.75 : 0.55, cluster: 0.7, anvil: 1.1, popcorn: 0.7 },
        orographic: { height: 0.4, cap: 0.35, waves: 0.9 },
        tails: { lat: r(42, 55), width: 14, hemi: -summer, density: 0.4, size: r(1.2, 1.7) },
      },
    });
  });

  // heavy cumulus: a broad belt of anvil topped cloud clusters, trade streets and popcorn
  sky('tropical', 3, (r, m) => water({
    weather: r(0.28, 0.38), hurricanes: m === 2 ? 1 : 0, itcz: 0.75, cirrus: 0.4, optical: 14, color: '#ffffff', thickness: r(0.013, 0.015),
    drift: r(0.0016, 0.0022),
    systems: {
      thunder: { lat: r(4, 14), width: r(24, 32), size: r(2.4, 2.8), density: m === 1 ? 0.88 : r(0.68, 0.78), cluster: r(0.65, 0.8), anvil: r(1, 1.35), popcorn: 0.75, amount: 1.2 },
      streets: { lat: r(26, 34), width: 9, spacing: r(0.019, 0.026), angle: r(18, 32) * r.sign(), beads: 0.85, ocean: 0.85, patch: 0.4, amount: 0.85 },
      cells: { lat: r(36, 44), width: 12, size: 0.9, open: 0.9, ocean: 0.8, patch: 0.4, amount: 0.85 },
    },
  }));

  // monsoon: massive slate-grey spiral systems and long sweeping rain arcs
  sky('monsoon', 3, (r, m) => water({
    weather: r(0.3, 0.5), cyclones: 0.35, itcz: 0.4, cirrus: 0.4,
    color: '#cfd8db', highColor: '#aebbc2', color2: '#8c9aa6', darkColor: '#4e5a66', thickness: r(0.012, 0.0145),
    drift: r(0.0018, 0.0024), spin: 1.3, lightning: 1.5,
    systems: {
      fronts: { count: m === 1 ? 6 : r.int(3, 4), lat: r(8, 18), width: 10, length: r(0.55, 0.75), curve: r(0.6, 0.9), trail: r(0.18, 0.28), wall: 0.75, veil: 0.8, lobes: 1.1, land: 0, heading: r(55, 100) * r.sign(), tint: 0.5, dark: 0.15 },
      megastorm: { count: m === 2 ? 3 : 2, size: r(0.42, 0.54), lat: r(18, 26), arms: r.int(4, 5), tight: r(0.8, 1.2), texture: 1.4, eye: r(0.03, 0.06), tint: 0.55, dark: 0.35, ocean: 0.5 },
      thunder: { lat: r(10, 18), width: 12, size: 1.5, density: 0.55, cluster: 0.95, anvil: 0.8, popcorn: 0.2, tint: 0.25 },
    },
  }));

  // pelagic: a waterworld of giant violet-grey cyclones
  sky('pelagic', 3, (r, m) => water({
    weather: r(0.16, 0.24), cyclones: m === 1 ? 0.95 : 0.7, optical: 18, cirrus: r(0.04, 0.1), streaks: 0.2, turbulence: 1.35,
    color: '#eae9f4', highColor: '#c8c2e2', color2: '#b2abd0', darkColor: '#6a6690', thickness: r(0.012, 0.0145), altitude: 0.0064,
    drift: r(0.0022, 0.003), spin: 1.5,
    systems: {
      megastorm: { count: m === 1 ? 2 : r.int(3, 4), size: r(0.54, 0.68), lat: r(18, 30), width: 12, arms: r.int(3, 5), tight: r(1.0, 1.5), eye: r(0.06, 0.11), texture: 1.65, tint: 0.7, dark: 0.35, ocean: 0, amount: 1.1 },
      jets: { amount: m === 2 ? 0.35 : 0, bands: r.int(3, 4), lat: 58, width: 16, contrast: 0.8, eddies: 0.35, wave: 1, tint: 0.7 },
      cells: { lat: 12, width: 30, size: r(1, 1.4), open: 0.55, ocean: 0, patch: 0.42, amount: 0.85, tint: 0.4 },
      thunder: { lat: 6, width: 20, size: r(1.3, 1.7), density: 0.3, cluster: 0.8, anvil: 0.7, popcorn: 0.8, tint: 0.3, amount: 0.8 },
    },
  }));

  // scattered puffs: bead streets in the trades, fields of small fair weather cumulus, small island towers
  sky('archipelago', 3, (r, m) => water({
    weather: r(0.2, 0.32), itcz: 0.4, cirrus: r(0.25, 0.4), cumulus: 0.25, color: '#fbfcfd', optical: 18, thickness: r(0.0085, 0.01),
    systems: {
      streets: { lat: r(14, 24), width: r(18, 26), spacing: r(0.022, 0.032), angle: r(20, 38) * r.sign(), beads: 1, ocean: 0.9, patch: m === 0 ? 0.65 : 0.45, amount: 1.1 },
      cells: { lat: r(34, 46), width: 18, size: r(0.65, 0.9), puffs: 0.85, ocean: 0.9, patch: m === 1 ? 0.7 : 0.5, amount: 1.1 },
      thunder: { lat: 8, width: 18, size: r(1.1, 1.4), density: m === 2 ? 0.6 : 0.35, cluster: 0.8, anvil: 0.35, popcorn: 1, land: 0.4 },
    },
  }));

  // light: flower shaped (actinoform) cloud clusters drifting over the lagoons
  sky('atoll', 3, (r, m) => water({
    cirrus: 0.15, color: '#ffffff', thickness: 0.008, opacity: 1, drift: r(0.0008, 0.0012), optical: 18,
    systems: {
      cells: { lat: r(14, 28), width: r(24, 34), size: r(2.4, 3), open: 0.3, ocean: 1, rosette: 1, patch: m === 0 ? 0.45 : 0.28, amount: 1.15 },
      tails: { lat: r(35, 50), width: 18, density: m === 2 ? 0.55 : 0.3, size: r(0.8, 1.2), hook: 1.1 },
    },
  }));

  // soft: delicate golden spirals and hooked cirrus, nothing violent
  sky('gaia-world', 3, (r, m) => water({
    weather: r(0.08, 0.16), cirrus: 0.2, color: '#fff8ee', highColor: '#ffe6cc', color2: '#ffdccb', thickness: 0.0085,
    drift: r(0.0008, 0.0013), spin: 0.7, optical: 17,
    systems: {
      gyres: { count: m === 1 ? 10 : r.int(16, 20), size: m === 1 ? r(0.22, 0.27) : r(0.13, 0.17), lat: r(20, 34), width: 30, arms: 2, twist: r(3, 4), thin: r(0.55, 0.7), alternate: 0.45, tint: 0.85, amount: 0.88 },
      cells: { lat: 8, width: 28, size: r(0.7, 0.95), puffs: 1, ocean: 0.4, patch: 0.4, amount: 0.8 },
      tails: { lat: r(12, 30), width: 34, density: r(0.65, 0.8), size: r(1.3, 1.8), hook: r(0.9, 1.4), tint: 0.5, amount: 1.2 },
      streets: { lat: 55, width: 12, spacing: 0.026, angle: 20, beads: 0.8, patch: 0.35, amount: 0.8 },
    },
  }));

  // dense banded: tight zonal jets, rolled up eddies and ovals under a thick air
  sky('super-earth', 3, (r, m) => water({
    coverage: 0.62, weather: r(0.62, 0.76), cyclones: 0.85, stratocumulus: 0.5, cirrus: 0.1, streaks: 0.2, turbulence: 1.3, color: '#e8f0f6', highColor: '#dfeaf2', color2: '#e6cfa6', darkColor: '#8aa0ac',
    thickness: 0.009, altitude: 0.006, drift: r(0.002, 0.003), highDrift: 2.1,
    systems: {
      jets: { bands: m === 0 ? r.int(3, 4) : r.int(4, 6), contrast: r(0.8, 0.9), eddies: r(0.1, 0.2), wave: m === 2 ? 1.7 : r(1.2, 1.5), tint: 0.65, dark: 0.2, amount: 0.38, lat: r(40, 50), width: 22 },
      cells: { lat: r(30, 44), width: 24, size: r(0.8, 1.1), open: 0.75, ocean: 0, patch: 0.4, amount: 0.8 },
      thunder: { lat: 8, width: 24, size: r(1.4, 1.9), density: 0.4, cluster: 0.8, anvil: 0.9, popcorn: 0.8, amount: 0.9 },
      sheet: { lat: r(52, 60), width: 18, breaks: 0.85, size: 1.1, stretch: 1.4, grain: 0.8, amount: 0.95 },
      megastorm: { amount: m === 1 ? 1 : 0, count: 1, size: r(0.24, 0.3), lat: r(20, 34), arms: 2, tight: 2.4, eye: 0.14, tint: 0.5 },
    },
  }));

  // heavy white convection and low mist: pale steam over the canopy, a rash of small thunderstorms
  sky('jungle', 3, (r, m) => water({
    cirrus: 0.2, drift: 0.00015, highDrift: 2.5, color: '#f4f6f2', highColor: '#dfe7e8', color2: '#bcc6bc', thickness: 0.009, altitude: 0.0036, opacity: 1, lightning: 1.2, optical: 13,
    systems: {
      fog: { level: r(0.02, 0.1), size: r(0.5, 0.75), amount: m === 1 ? 0.62 : 0.45, sea: 0.06, tint: 0.95 },
      thunder: { lat: 4, width: r(30, 42), size: r(1.6, 1.95), density: m === 2 ? 0.88 : 0.72, cluster: r(0.5, 0.7), anvil: 0.8, popcorn: 0.9, land: 0.75, tint: 0.1, amount: 1.15 },
      gyres: { amount: m === 0 ? 0.8 : 0, count: 3, size: 0.2, lat: 22, width: 14, arms: 3, thin: 0.5, tint: 0.3 },
    },
  }));

  // flat fog banks: broad grey-olive sheets with crisp edges lying in the marshes
  sky('swamp', 3, (r, m) => water({
    cirrus: 0.12, drift: 8e-05, highDrift: 2.5, color: '#d9dccb', highColor: '#a7ae90', color2: '#a9ae92', thickness: 0.0058, altitude: 0.0032, eddy: 0.4, shadow: 0.7,
    systems: {
      fog: { level: r(0.07, 0.16), size: m === 1 ? 1.7 : r(1.05, 1.35), amount: m === 2 ? 0.55 : 0.66, sea: r(0.25, 0.4), tint: 0.55 },
      sheet: { lat: r(48, 62), width: 18, breaks: 0.35, size: 1.7, stretch: r(3, 4.5), grain: 0.2, amount: 0.8, tint: 0.7 },
    },
  }));

  // moderate: cumulus streets breathing off the forests and a few autumn fronts
  sky('forest', 3, (r, m) => water({
    weather: r(0.18, 0.32), cyclones: m === 2 ? 0.9 : 0.4, cirrus: 0.2, color: '#f2f6f6',
    systems: {
      streets: { lat: r(32, 44), width: r(24, 32), spacing: r(0.024, 0.034), angle: r(35, 55) * r.sign(), beads: 0.9, ocean: -1, patch: 0.75, amount: 1.15 },
      cells: { lat: 6, width: 22, size: r(0.7, 0.95), open: 0.85, ocean: -1, patch: 0.5, amount: 0.9 },
      fronts: { count: m === 1 ? 5 : 2, lat: 52, width: 10, length: r(0.35, 0.5), curve: 0.7, trail: 0.1, veil: 0.6, land: 0, amount: 0.9 },
    },
  }));

  // few and crisp: mountain wind clouds, a tight little storm over the sea
  sky('mediterranean', 3, (r, m) => water({
    cirrus: 0.1, drift: 0.00012, highDrift: 2.5, color: '#fbfbf8', thickness: 0.008,
    systems: {
      orographic: { height: r(0.28, 0.36), waves: r(1.1, 1.4), cap: 0.35, spacing: r(0.018, 0.024), reach: 0.2 },
      megastorm: { count: m === 2 ? 2 : 1, size: r(0.14, 0.19), lat: r(30, 40), width: 6, arms: 2, tight: 2.2, eye: r(0.13, 0.18), ocean: 1 },
      streets: { lat: r(34, 42), width: 8, spacing: 0.017, angle: r(55, 70) * r.sign(), beads: 0.5, ocean: 1, patch: m === 1 ? 0.45 : 0.2, amount: 0.8 },
      tails: { lat: 22, width: 14, density: 0.22, size: 1.2, hook: 0.5 },
    },
  }));

  // ============================================================================================== dry
  // sparse cream: a few haboob walls and high wisps
  sky('desert', 3, (r, m) => ({
    style: 'dust', coverage: r(0.1, 0.16), weather: m === 2 ? 0.55 : 0.28, veil: 0.35, cirrus: 0.4, opacity: 1,
    color: '#fbe6c2', highColor: '#f6e2c4', color2: '#e9bd82', optical: 15, brightness: 0.95, thickness: 0.0085,
    systems: {
      fronts: { count: m === 1 ? 11 : r.int(7, 9), lat: r(20, 30), width: 22, length: r(0.22, 0.36), curve: r(0.4, 0.75), trail: r(0.12, 0.2), lobes: 0.45, veil: 0.55, storm: 0.1, tint: 0.35, amount: 1.1 },
      tails: { lat: r(28, 44), width: 24, density: m === 0 ? 0.55 : 0.36, size: r(1.1, 1.5), hook: 0.8 },
    },
  }));

  // thin tan: long dust streaks drawn out along the wind and a drifting front or two
  sky('arid', 3, (r, m) => ({
    style: 'dust', coverage: r(0.14, 0.2), weather: 0.3, veil: 0.55, cirrus: 0.55, opacity: 0.95,
    drift: 0.0003, highDrift: 2.5, color: '#f6e2c4', highColor: '#ecd6bc', color2: '#d2a676', optical: 16, brightness: 1.0,
    systems: {
      streets: { lat: r(18, 34), width: r(24, 34), spacing: r(0.04, 0.056), angle: r(8, 22) * r.sign(), beads: 0.15, ocean: -1, patch: m === 1 ? 0.65 : 0.45, tint: 0.75, amount: 0.85 },
      fronts: { count: m === 2 ? 7 : r.int(3, 4), lat: r(26, 40), width: 18, length: r(0.2, 0.32), curve: 0.4, trail: 0.16, wall: 0.7, veil: 0.7, tint: 0.7, storm: 0 },
      orographic: { height: 0.35, cap: 0.25, waves: 0.8, spacing: 0.026, tint: 0.4 },
    },
  }));

  // dust storms ochre: huge haboob walls, regional storms swallowing whole sand seas
  sky('dune', 3, (r, m) => ({
    style: 'dust', coverage: m === 1 ? r(0.42, 0.52) : r(0.22, 0.3), weather: m === 1 ? 0.9 : 0.55, veil: 0.75, cirrus: 0.55, opacity: 1,
    color: '#eeb070', highColor: '#dc9458', color2: '#cc7c3c', darkColor: '#8a4820', optical: 9, brightness: 0.98, thickness: 0.0115, altitude: 0.0062,
    drift: r(0.0022, 0.0032), churn: 0.02, shadow: 1,
    systems: {
      streets: { lat: r(8, 22), width: 24, spacing: r(0.05, 0.065), angle: r(10, 24) * r.sign(), beads: 0.1, ocean: 0, patch: 0.32, tint: 0.85, amount: 0.75 },
      gyres: { amount: m === 2 ? 1.1 : 0, count: r.int(3, 5), size: r(0.18, 0.26), lat: 40, width: 16, arms: 2, twist: 2.2, thin: 0.25, alternate: 0.5, tint: 0.7 },
      fronts: { count: r.int(9, 12), lat: r(14, 30), width: 24, length: r(0.34, 0.55), curve: r(0.35, 0.65), trail: r(0.26, 0.38), lobes: 0.2, wall: 0.8, veil: 0.8, storm: 0.15, tint: 0.35, dark: 0.1, amount: 1.25 },
    },
  }));

  // almost none: a handful of dust devil tails and stray wisps
  sky('badlands', 2, (r, m) => ({
    style: 'dust', coverage: r(0.04, 0.08), weather: 0.25, veil: 0.3, cirrus: 0.25, opacity: 0.9,
    drift: 0.00012, highDrift: 2.5, color: '#f2d0b0', highColor: '#e8cbb8', color2: '#d59a76', optical: 22,
    systems: {
      plumes: { count: r.int(7, 12), source: 1, length: r(0.1, 0.17), size: r(0.007, 0.01), spread: 0.8, curl: 1.3, puff: 0.5, veil: 0.2, tint: 0.8 },
      tails: { lat: r(20, 45), width: 20, density: m ? 0.3 : 0.15, size: 0.9, hook: 1.3 },
    },
  }));

  // wisps: nothing but hooked white cirrus over the blinding flats
  sky('salt-flat', 3, (r, m) => clear({
    color: '#ffffff', highColor: '#f4fbff', opacity: 1, highOptical: 3.2,
    systems: {
      tails: { lat: r(14, 34), width: r(32, 46), density: r(0.65, 0.82), size: m === 1 ? 2.3 : r(1.2, 1.5), hook: m === 2 ? 0.5 : r(1.1, 1.5), strands: 1, amount: 1.4 },
      ripples: { amount: m === 2 ? 0.7 : 0, count: 3, size: 0.18, spacing: 0.02, layer: 1, arcs: 1, sharp: 3 },
    },
  }));

  // towering white: tall anvil thunderheads in the wet season belt, squall arcs, clear dry season
  sky('savannah', 3, (r, m) => {
    const wet = r.sign();
    return water({
      weather: 0.1, cirrus: 0.22, color: '#fdfdfc', thickness: r(0.013, 0.015), opacity: 0.95, optical: 13, lightning: 1.4,
      systems: {
        thunder: { lat: r(7, 15), width: 22, hemi: m === 2 ? 0 : wet, size: r(2.6, 2.8), density: m === 1 ? 0.88 : 0.72, cluster: 0.65, anvil: r(1.2, 1.5), popcorn: 0.65, land: 0.55, amount: 1.25 },
        fronts: { count: m === 0 ? 4 : 2, lat: r(14, 22), width: 8, length: r(0.32, 0.5), curve: r(0.7, 1), trail: 0.07, veil: 0.7, storm: 1, wall: 1.2, land: 1 },
        streets: { lat: 30, width: 8, hemi: -wet, spacing: 0.026, angle: 30, beads: 1, ocean: -1, patch: 0.4, amount: 0.7 },
      },
    });
  });

  // streaked cirrus: very long jet stream streaks, combed and straight, with mare's tails
  sky('steppes', 3, (r, m) => water({
    cirrus: r(0.85, 1.0), streaks: 0.8, veil: 0.95, turbulence: 0.95, color: '#e8eef2', highColor: '#ffffff', highOptical: 3.0, highDrift: 2.6, drift: r(0.002, 0.0028),
    systems: {
      jets: { layer: 1, bands: r.int(6, 9), lat: r(34, 48), width: m === 1 ? 24 : 15, contrast: 1, eddies: 0, wave: m === 2 ? 1.2 : 0.8, amount: 0.38 },
      tails: { lat: r(26, 44), width: 28, density: r(0.42, 0.55), size: r(1.7, 2.3), hook: r(0.1, 0.5), strands: 1, amount: 1.3 },
      cells: { lat: r(48, 60), width: 22, size: r(0.8, 1.1), puffs: 0.9, ocean: -0.5, patch: 0.45, amount: 0.95 },
    },
  }));

  // fair weather: patchwork cumulus fields over the plains and a few huge solitary supercells
  sky('prairie', 3, (r, m) => water({
    cirrus: 0.12, color: '#fcfcfa', opacity: 1, lightning: 1.3,
    systems: {
      cells: { lat: r(32, 44), width: r(26, 32), size: r(0.7, 0.95), ocean: -0.85, patch: m === 1 ? 0.85 : 0.65, puffs: 1, amount: 1.15 },
      thunder: { lat: r(30, 42), width: 14, size: r(2.5, 2.8), density: m === 2 ? 0.34 : 0.2, cluster: 0.4, anvil: 1.5, popcorn: 0, land: 1, amount: 1.2 },
      fronts: { amount: m === 0 ? 1 : 0, count: 3, lat: 46, width: 8, length: 0.45, curve: 0.8, trail: 0.06, storm: 1, land: 1 },
    },
  }));

  // valley mist: pale fog filling the valleys between plateaus, caps on the heights
  sky('highland', 3, (r, m) => water({
    cirrus: 0.3, drift: 8e-05, highDrift: 2.5, color: '#edf0ec', highColor: '#cbd2e0', thickness: 0.0068, altitude: 0.0036, optical: 16,
    systems: {
      fog: { valley: 1, level: 0.8, amount: m === 1 ? 0.95 : r(0.7, 0.82), size: r(0.9, 1.3), sea: 0 },
      streets: { lat: r(30, 44), width: 20, spacing: r(0.03, 0.04), angle: 30, beads: 0.8, ocean: 0, patch: 0.35, amount: 0.7 },
      orographic: { height: r(0.32, 0.4), cap: r(0.7, 1), waves: m === 2 ? 1.2 : 0.7, spacing: r(0.018, 0.024) },
      gyres: { amount: m === 2 ? 0.7 : 0, count: 3, size: 0.18, lat: 55, width: 12, arms: 2, thin: 0.5 },
    },
  }));

  // ============================================================================================== cold
  // grey sheets: broad dull stratus decks with long leads
  sky('boreal', 3, (r, m) => water({
    weather: r(0.12, 0.25), cyclones: m === 2 ? 0.9 : 0.4, cirrus: 0.12, color: '#bcc8c8', highColor: '#9aaaa8', color2: '#8fa0a4', thickness: 0.007,
    drift: r(0.0008, 0.0014),
    systems: {
      sheet: { lat: r(36, 48), width: r(26, 32), breaks: r(0.35, 0.6), size: m === 1 ? 2.2 : r(1.3, 1.7), stretch: r(2.4, 3.6), grain: 0.25, amount: 1.15, tint: 0.35 },
      polar: { size: r(0.45, 0.6), arms: 2, ring: 0.45, hood: 0.5, amount: 0.8 },
    },
  }));

  // low overcast: a broken granular deck, closed cells and scraps of ground fog
  sky('tundra', 3, (r, m) => water({
    weather: r(0.12, 0.24), cyclones: 0.35, cirrus: 0.35, optical: 14, color: '#d4d8d8', highColor: '#aab4b6', color2: '#b2bab8', thickness: 0.0065, altitude: 0.0038, drift: r(0.0006, 0.001),
    systems: {
      sheet: { lat: r(42, 54), width: 32, breaks: 0.75, size: r(0.65, 0.9), stretch: 1.6, grain: 0.85, amount: m === 1 ? 1.2 : 1.05 },
      cells: { lat: r(42, 52), width: 17, size: r(1.1, 1.5), open: 0.1, ocean: 0, patch: m === 2 ? 0.7 : 0.5, amount: 0.95 },
      fog: { lat: 30, width: 20, level: 0.15, size: 0.7, amount: 0.7, sea: 0.4, tint: 0.6 },
    },
  }));

  // thin: cold air outbreaks combing parallel streets off the ice, a ragged polar spiral
  sky('arctic', 3, (r, m) => water({
    cyclones: m === 2 ? 0.6 : 0.15, cirrus: 0.12, color: '#e2f0ff', highColor: '#b4d0f8', thickness: 0.012, opacity: 1,
    systems: {
      streets: { lat: r(26, 40), width: 20, spacing: r(0.032, 0.042), angle: r(55, 70) * r.sign(), beads: r(0.45, 0.7), ocean: 0.15, patch: 0.65, amount: 1.2 },
      polar: { size: r(0.7, 0.85), arms: r.int(4, 5), ring: m === 1 ? 0.9 : 0.6, hood: 0.1, amount: 1 },
    },
  }));

  // snow bands: broad warm cream rolls marching across the mid latitudes
  sky('snow', 3, (r, m) => water({
    cyclones: 0, cirrus: 0.25, color: '#fff0de', highColor: '#e8c4ac', color2: '#e6c8c0', thickness: 0.009,
    systems: {
      streets: { lat: r(32, 46), width: r(22, 30), spacing: r(0.042, 0.058), angle: r(28, 48) * r.sign(), beads: 0.45, ocean: 0.1, patch: m === 1 ? 0.8 : 0.62, amount: 1.25, tint: 0.2 },
      fronts: { count: m === 2 ? 6 : 4, lat: r(52, 62), width: 12, length: r(0.26, 0.4), curve: 0.35, trail: 0.22, wall: 0.4, veil: 0.65, storm: 0, land: 0, tint: 0.4 },
    },
  }));

  // summit streaks: banner clouds and long lee wave trains off the ranges, thin high air
  sky('alpine', 3, (r, m) => water({
    cirrus: 0.15, drift: 0.0001, highDrift: 2.5, color: '#f4f9ff', highColor: '#c8dcec', thickness: 0.0075, altitude: 0.0068,
    systems: {
      orographic: { height: r(0.22, 0.3), cap: r(0.4, 0.65), waves: r(1.35, 1.5), spacing: m === 1 ? 0.04 : r(0.026, 0.032), reach: r(0.2, 0.28), amount: 1.2 },
      tails: { lat: r(34, 52), width: 24, density: m === 2 ? 0.65 : 0.38, size: r(1.5, 2), hook: 0.2, strands: 1 },
    },
  }));

  // light: vast polar vortices with katabatic streaks combed off the ice caps
  sky('glacial', 3, (r, m) => water({
    cirrus: 0.1, color: '#dcf6ff', highColor: '#a8e4ff', color2: '#9ad8f4', thickness: 0.008, opacity: 0.95, spin: 1,
    systems: {
      polar: { size: r(0.85, 0.9), arms: r.int(3, 6), polygon: m === 1 ? 0.8 : 0, ring: r(0.9, 1.15), hood: 0.12, tint: 0.5, amount: 1.15 },
      streets: { lat: r(34, 46), width: 14, spacing: r(0.03, 0.04), angle: r(66, 78) * r.sign(), beads: 0.15, ocean: 0, patch: m === 2 ? 0.55 : 0.32, amount: 0.8, tint: 0.4 },
      tails: { lat: 14, width: 18, density: 0.3, size: 1.6, hook: 0.3 },
    },
  }));

  // haze layers: thin concentric hazes and the dark drift of nitrogen geysers
  sky('frozen', 2, (r, m) => ({
    style: 'methane', coverage: 0.12, weather: 0.25, veil: 0.45, cirrus: 0.6, opacity: 0.8,
    drift: 8e-05, highDrift: 2.5, color: '#dcc8b4', highColor: '#a8c4e4', color2: '#3c2028', highOptical: 1.3,
    systems: {
      jets: { layer: 1, bands: r.int(7, 10), contrast: 1, eddies: 0, wave: m ? 0.9 : 0.25, amount: 0.62 },
      plumes: { count: r.int(7, 12), source: 2, lat: 48, width: 24, hemi: r.sign(), length: r(0.18, 0.3), size: r(0.007, 0.01), straight: 0.9, curl: 0.25, puff: 0.25, spread: 0.7, veil: 0, tint: 1 },
    },
  }));

  // plumes: cryovolcanic fountains fanning out of the southern fractures
  sky('subsurface-ocean', 3, (r, m) => clear({
    color: '#cfe6ff', highColor: '#6fa8ee', color2: '#8cc4ff', opacity: 1, thickness: 0.018, altitude: 0.0055, drift: 0, eddy: 0, highOptical: 2.4, glowColor: '#6ab8ff', glow: 0.12, glowDay: 0.1,
    systems: {
      plumes: { count: m === 0 ? r.int(4, 5) : r.int(7, 10), source: 2, lat: r(18, 44), width: 24, hemi: m === 2 ? -1 : 0, length: r(0.18, 0.3), size: r(0.026, 0.038), umbrella: r(1, 1.3), halo: 1, straight: 0.85, curl: 0.2, puff: 0.6, veil: 0.8, tint: 0.7, glow: 0.8 },
    },
  }));

  // ============================================================================================== volcanic and exotic
  // smoke plumes: dozens of eruption columns, black at the vent, greying downwind
  sky('ash', 3, (r, m) => ({
    style: 'ash', coverage: r(0.2, 0.3), weather: m === 1 ? 0.55 : 0.22, veil: 0.4, cirrus: 0.5, opacity: 0.92, optical: 16,
    drift: 0.0001, highDrift: 2.5, color: '#c9bdb0', highColor: '#a2968a', color2: '#7c6454', darkColor: '#2a201a', brightness: 0.9, thickness: 0.0125, altitude: 0.0055, churn: 0.022, shadow: 1, lightning: 1.8, lightningColor: [1, 0.75, 0.55], glowColor: '#ff6a20', glow: 0.35,
    systems: {
      plumes: { count: m === 2 ? r.int(10, 13) : r.int(18, 26), source: 0, length: m === 2 ? r(0.75, 0.9) : r(0.55, 0.7), size: r(0.048, 0.062), curl: r(0.7, 1), puff: 0.55, umbrella: r(0.4, 0.7), veil: 0.85, tint: 0.65, dark: 0.3, glow: 0.8, amount: 1.35 },
    },
  }));

  // smoke: black pyrocumulus over the lava fields, lit orange from below
  sky('lava', 3, (r, m) => ({
    style: 'ash', coverage: r(0.12, 0.2), weather: 0.2, veil: 0.25, cirrus: 0.35, opacity: 0.95,
    drift: 8e-05, highDrift: 2.5, color: '#d2bcb2', highColor: '#9a7a6c', color2: '#5a443a', darkColor: '#1c100a', brightness: 1.0, optical: 14, thickness: 0.0135, churn: 0.024, lightning: 1.6, lightningColor: [1, 0.62, 0.4], glowColor: '#ff5410', glow: 0.55, glowDay: 0.2, glowPulse: 0.4,
    systems: {
      plumes: { count: r.int(14, 20), source: 0, length: r(0.38, 0.55), size: r(0.036, 0.05), curl: 1.25, puff: 0.7, umbrella: m === 1 ? 0.8 : 0.35, veil: 0.55, tint: 0.65, dark: 0.2, glow: 1, amount: 1.35 },
      thunder: { lat: 0, width: 50, size: r(1.5, 2), density: m === 2 ? 0.4 : 0.2, cluster: 0.95, anvil: 0.5, popcorn: 0.1, land: 0, tint: 0.7, glow: 0.35 },
    },
  }));

  // vapour: incandescent rock vapour rolling in ragged jets and towering bursts
  sky('molten', 3, (r, m) => clear({
    color: '#d9c0b0', highColor: '#c4917a', color2: '#d8845a', darkColor: '#3c140a', opacity: 0.85, brightness: 0.95, optical: 15, highOptical: 1.2, thickness: 0.012,
    drift: r(0.003, 0.0045), churn: 0.035, highDrift: 2.2, glowColor: '#ff7a1a', glow: 0.35, glowDay: 0.05, lightning: 0.8, lightningColor: [1, 0.7, 0.45],
    systems: {
      jets: { layer: m === 1 ? 0 : 0.2, bands: r.int(3, 4), contrast: 1, eddies: 1, wave: r(1.3, 2), amount: 0.88, tint: 0.2, lat: r(28, 40), width: 26 },
      gyres: { count: r.int(3, 5), size: r(0.24, 0.32), lat: 14, width: 22, arms: 3, twist: 2.2, thin: 0.35, alternate: 0.3, tint: 0.3, glow: 0.2, amount: 1.15 },
      thunder: { lat: 0, width: r(26, 36), size: r(2.2, 2.7), density: m === 2 ? 0.75 : 0.5, cluster: 0.8, anvil: 1.4, popcorn: 0.3, tint: 0.1, glow: 0.3, amount: 1.2 },
    },
  }));

  // plumes: umbrella eruptions with fallout rings, sulphur hazes swirling between them
  sky('sulfuric', 3, (r, m) => clear({
    drift: 0.0001, highDrift: 2.5, color: '#fff8d8', highColor: '#fff09a', color2: '#f2a01c', darkColor: '#b83a18', highOptical: 1.7, opacity: 0.95, turbulence: 0.6, optical: 15, thickness: 0.0135, brightness: 0.95, lightning: 0.8, lightningColor: [1, 0.9, 0.55],
    systems: {
      jets: { layer: 1, bands: r.int(4, 6), contrast: 1, eddies: 0.25, wave: r(0.4, 0.7), amount: m === 1 ? 0.45 : 0.28, tint: 0.7 },
      cells: { lat: 25, width: 40, size: r(1.2, 1.7), open: 0.6, ocean: 0, patch: 0.22, amount: 0.55, tint: 0.5 },
      plumes: { count: m === 0 ? r.int(5, 7) : r.int(10, 15), source: 0, length: m === 2 ? r(0.4, 0.55) : r(0.18, 0.3), size: m === 0 ? r(0.042, 0.055) : r(0.025, 0.038), umbrella: r(1, 1.35), halo: 1, curl: 0.7, puff: 0.75, veil: 0.65, tint: 0.55, dark: 0.12 },
    },
  }));

  // banded chemical haze: one muted family per seed and strong cloud/land contrast
  sky('toxic', 4, (r, m) => {
    const tints = [
      { c: '#8a9450', hi: '#b4b46a', c2: '#d0cc8a', dk: '#2a3218' }, // muted olive
      { c: '#c4a44c', hi: '#e0c46e', c2: '#eee0a0', dk: '#4a3818' }, // sulphur ochre
      { c: '#a88054', hi: '#c8a072', c2: '#e0c090', dk: '#38261a' }, // rust brown
      { c: '#98a283', hi: '#bcc4a0', c2: '#d8dcc0', dk: '#2a3228' }, // grey-green
    ];
    const t = r.pick(tints);
    return {
      style: 'overcast', coverage: r(0.72, 0.9), weather: r(0.45, 0.75), veil: r(0.3, 0.55), cirrus: 0.7, opacity: 1,
      color: t.c, highColor: t.hi, color2: t.c2, darkColor: t.dk, highOptical: 0.7, thickness: 0.009, altitude: 0.0095,
      drift: r(0.0022, 0.0032), highDrift: 1.9, lightning: r(1.5, 2.3), lightningColor: [0.88, 0.92, 0.62],
      systems: {
        chevrons: { count: r.int(3, 6), slope: r(0.5, 1.6), gaps: r(0.55, 0.8), turbulence: r(0.7, 1.1), storm: r(0.6, 1.0), tint: r(0.6, 0.9), dark: r(0.5, 0.9), amount: m === 2 ? 0.8 : 1.1 },
        polar: { size: r(0.4, 0.7), arms: r.int(2, 4), ring: r(0.4, 0.9), hood: r(0.1, 0.35), polygon: 0, tint: r(0.45, 0.75), dark: r(0.4, 0.75), amount: m === 1 ? 0.6 : 0.95 },
      },
    };
  });

  // ion storms: electric violet vortices and glowing towers, flickering constantly
  sky('irradiated', 3, (r, m) => clear({
    color: '#a58ed0', highColor: '#9a7ae0', color2: '#8aa6d8', darkColor: '#3a2252', opacity: 0.8, thickness: 0.012, optical: 14, veil: 1, brightness: 0.85,
    drift: r(0.0025, 0.0036), churn: 0.045, spin: 2.2, lightning: 3, lightningColor: [0.75, 0.55, 1], glowColor: '#9a52ff', glow: 0.45, glowDay: 0.12, glowPulse: 0.8,
    systems: {
      gyres: { count: m === 1 ? 7 : r.int(10, 13), size: m === 1 ? r(0.42, 0.5) : r(0.34, 0.4), amount: 1.3, lat: r(28, 44), width: 28, arms: r.int(3, 4), twist: r(2.4, 3.4), thin: 0.55, alternate: 0.35, tint: 0.7, dark: 0.3, glow: 0.8 },
      thunder: { lat: r(10, 25), width: 30, size: r(2.4, 2.8), density: m === 2 ? 0.6 : 0.42, cluster: 0.85, anvil: 1.45, popcorn: 0.25, tint: 0.2, dark: 0.4, glow: 0.5, amount: 0.85 },
    },
  }));

  // haze: detached layers, a dark polar hood, white methane storms at the summer pole and an arrow shaped squall
  sky('hydrocarbon', 3, (r, m) => {
    const summer = r.sign();
    return {
      style: 'methane', coverage: 0.2, weather: 0.35, veil: 0.8, cirrus: 0.7, opacity: 1,
      color: '#f0c488', highColor: '#dca058', color2: '#fbe3ba', darkColor: '#6a3408', thickness: 0.011, optical: 17, brightness: 1.05, drift: r(0.0006, 0.001),
      systems: {
        polar: { hemi: -summer, size: r(0.55, 0.72), arms: r.int(2, 3), ring: 0.85, hood: 0.75, dark: 0.55 },
        thunder: { lat: r(55, 68), width: 13, hemi: summer, size: r(1.6, 2.1), density: m === 1 ? 0.75 : 0.5, cluster: 0.85, anvil: 0.9, popcorn: 0.5, tint: 0.9 },
        fronts: { count: m === 2 ? 4 : 2, lat: r(4, 14), width: 8, length: r(0.24, 0.36), curve: -r(0.35, 0.6), trail: 0.24, wall: 0.45, veil: 0.85, storm: 0.3, tint: 0.3, land: 0, amount: 0.7 },
      },
    };
  });

  // pale bands: mint and lilac zonal jets with white ovals
  sky('ammonia', 3, (r, m) => clear({
    color: '#f2fbf6', highColor: '#d8ccf6', color2: '#bcaaf0', darkColor: '#6cb8a6', opacity: 0.86, thickness: 0.0085, turbulence: 0.3,
    drift: r(0.0018, 0.0028), highDrift: 2,
    systems: {
      jets: { bands: m === 0 ? r.int(4, 5) : r.int(7, 10), contrast: r(0.8, 0.9), eddies: r(0.25, 0.45), wave: m === 2 ? 0.6 : r(0.15, 0.3), tint: 0.7, dark: 0.3, amount: 0.9 },
      cells: { lat: 20, width: 40, size: r(0.75, 1), open: 0.7, ocean: 0, patch: 0.42, amount: 0.85, tint: 0.4 },
      megastorm: { amount: m === 1 ? 1 : 0, count: 1, size: r(0.22, 0.3), lat: r(24, 40), arms: 3, tight: 2.6, eye: 0.18, tint: 0.7, ocean: 0 },
    },
  }));

  // dark soot: heavy brown-black smoke banks and long sooty streamers
  sky('carbon', 3, (r, m) => clear({
    drift: 0.0001, highDrift: 2.5, color: '#7a6656', highColor: '#6a5848', color2: '#30221a', darkColor: '#0c0806', opacity: 0.92, brightness: 0.7, thickness: 0.01, lightning: 0.7, lightningColor: [1, 0.65, 0.35],
    systems: {
      jets: { bands: r.int(3, 4), contrast: 1, eddies: 0.5, wave: r(1.4, 2), amount: m === 1 ? 0.8 : 0.55, tint: 0.6, dark: 0.7, lat: r(20, 45), width: 24 },
      plumes: { count: m === 2 ? r.int(16, 22) : r.int(8, 13), source: 2, length: r(0.5, 0.8), size: r(0.016, 0.026), curl: 1.3, puff: 0.8, straight: 0.55, veil: 0.8, tint: 0.9, dark: 0.55 },
    },
  }));

  // thin, glinting: nacreous halos and lenticular facets in the seed's own mineral hue
  sky('crystalline', 4, (r, m) => {
    const tints = [
      { c: '#c6d6e0', hi: '#e0eaf0', c2: '#8a9bb0', glow: '#9cb4c8' }, // slate blue
      { c: '#d4c2e2', hi: '#e8dcf0', c2: '#a184b8', glow: '#b899d0' }, // amethyst
      { c: '#e8ccd4', hi: '#f2e0e4', c2: '#d0a0ae', glow: '#dcb0be' }, // rose quartz
      { c: '#c2d8d4', hi: '#e0eeea', c2: '#7ca5a1', glow: '#96bdb8' }, // teal grey
    ];
    const t = r.pick(tints);
    return clear({
      color: t.c, highColor: t.hi, color2: t.c2, opacity: 1, highOptical: 2.6, thickness: r(0.009, 0.014),
      drift: r(0.0006, 0.0014), glowColor: t.glow, glow: r(0.18, 0.32), glowDay: r(0.18, 0.32),
      systems: {
        ripples: { count: r.int(3, 8), size: r(0.18, 0.55), spacing: r(0.045, 0.1), sides: r.pick([0, 4, 5, 6, 8]), sharp: r(1.1, 2.2), arcs: r(0.4, 0.9), layer: r(0.25, 0.65), lat: r(8, 32), width: r(35, 70), tint: r(0.35, 0.7), glow: r(0.15, 0.4), amount: r(0.9, 1.3) },
        tails: { lat: r(32, 55), width: r(20, 40), density: r(0.18, 0.42), size: r(0.85, 1.5), hook: r(0.9, 1.7), tint: r(0.35, 0.6) },
      },
    });
  });

  // substellar storm and terminator weather.  The star-facing geometry stays fixed, but the storm
  // is a ragged, seed-shaped system (no clean stuck-on white dot) and the rest of the weather,
  // colours and cloud cover differ per mood, so every seed has a real, distinct atmosphere.
  sky('tidally-locked', 3, (r, m) => ({
    style: 'water', coverage: r(0.32, 0.52), ...BARE, weather: r(0.16, 0.42), cirrus: r(0.1, 0.35),
    color: r.pick(['#f6e4d2', '#ebd3b0', '#dcd6c4', '#f0d6b4']),
    highColor: r.pick(['#9cc0e8', '#b8cee4', '#a8bed2', '#9cb6e0']),
    color2: r.pick(['#a8c4ec', '#b0bfd0', '#c2c8d4', '#aebed8']),
    thickness: r(0.009, 0.013), spin: r(0.5, 1.0),
    lightning: r(0.8, 1.7), optical: r(14, 20),
    systems: {
      megastorm: { substellar: 1, count: 1, size: r(0.42, 0.62), arms: r.int(3, 6), tight: r(0.7, 1.6), eye: r(0.0, 0.025), texture: r(1.3, 2.0), ocean: 0, amount: r(0.7, 1.0) },
      thunder: { lat: r(4, 14), width: r(20, 40), size: r(1.4, 2.6), density: r(0.3, 0.6), cluster: r(0.7, 1.0), anvil: r(0.8, 1.3), popcorn: r(0.2, 0.5), amount: r(0.6, 0.95) },
      fronts: { count: r.int(3, 7), lat: r(30, 56), width: r(10, 22), length: r(0.26, 0.5), curve: r(0.4, 0.9), trail: r(0.1, 0.2), veil: 0.6, tint: 0.6, amount: 0.8 },
      cells: { lat: r(0, 10), width: r(60, 90), size: r(0.7, 1.2), open: r(0.7, 0.92), ocean: 0.4, patch: r(0.2, 0.4), amount: r(0.5, 0.8) },
    },
  }));

  // steam: a seed-chosen number of short vent plumes and mist pooled in the warm valleys
  sky('geothermal', 3, (r, m) => clear({
    drift: 6e-05, highDrift: 2.5,
    color: r.pick(['#e4fbf6', '#e8f6ec', '#e6f4f0']),
    highColor: r.pick(['#8cc0c4', '#a8bcb0', '#94b8b8']),
    color2: r.pick(['#8ce0d4', '#b2c884', '#c8a870']),
    opacity: 0.9, thickness: 0.011, altitude: 0.0038, churn: 0.03, shadow: 1,
    systems: {
      fog: { valley: 0.85, level: 0.6, amount: m === 1 ? 1.05 : r(0.6, 0.9), size: r(0.65, 1.0), sea: 0.1, tint: 0.6 },
      plumes: { count: r.int(18, 42), source: 0, length: m === 2 ? r(0.32, 0.44) : r(0.16, 0.3), size: r(0.012, 0.024), curl: r(0.6, 1.1), puff: 0.9, straight: 0.7, umbrella: r(0.2, 0.5), veil: 0.25, amount: 1.2 },
    },
  }));

  // ============================================================================================== biological and special
  // thin, glowing: gossamer spore threads that light up the night side
  sky('bioluminescent', 3, (r, m) => clear({
    color: '#7888c8', highColor: '#5a48a0', color2: '#e060e8', opacity: 0.65, thickness: 0.0075, drift: r(0.0006, 0.001), spin: 0.8,
    glowColor: '#20ffd8', glow: 0.3, glowDay: 0.04, glowPulse: 0.6, lightning: 0.2,
    systems: {
      gyres: { count: m === 1 ? 8 : r.int(14, 18), size: m === 1 ? r(0.3, 0.36) : r(0.18, 0.23), lat: 22, width: 36, arms: 2, twist: r(3.2, 4.4), thin: 1, alternate: 0.45, tint: 0.85, glow: 0.7 },
      streets: { amount: m === 2 ? 0.75 : 0, lat: 8, width: 14, spacing: 0.02, angle: 30, beads: 1, patch: 0.4, glow: 0.6 },
    },
  }));

  // drifting spore haze: broken irregular patches and ragged fronts, never stamped spiral gyres.
  // Coverage, latitude, tint and system counts all depend on the seed's weather mood.
  sky('fungal', 3, (r, m) => ({
    style: 'spore', coverage: r(0.16, 0.3), weather: r(0.12, 0.26), veil: r(0.3, 0.5), cirrus: r(0.35, 0.6), opacity: 0.9,
    color: m === 1 ? '#d8c8b8' : '#e0d0c0', highColor: '#efe2d2', color2: '#c8a878',
    thickness: 0.0095, drift: r(0.0005, 0.001), spin: r(0.5, 1.0),
    systems: {
      cells: { lat: r(16, 32), width: r(28, 42), size: r(1.1, 1.7), open: r(0.6, 0.85), ocean: 0.3, patch: r(0.22, 0.45), amount: 0.85, tint: 0.55 },
      fronts: { count: r.int(3, 6), lat: r(8, 26), width: r(16, 26), length: r(0.2, 0.38), curve: r(0.4, 0.85), trail: r(0.08, 0.18), veil: 0.5, patch: 0.4, tint: 0.5, amount: 0.8 },
    },
  }));

  // spore mist: a breathing membrane of huge pores over the living world
  sky('hive-world', 3, (r, m) => clear({
    color: '#d89aa8', highColor: '#b06478', color2: '#f0b458', darkColor: '#5a1830', opacity: 0.82, thickness: 0.0085, drift: r(0.0004, 0.0007), churn: 0.03,
    glowColor: '#ffa828', glow: 0.22, glowDay: 0.05, glowPulse: 1,
    systems: {
      cells: { lat: 0, width: 90, size: r(2.4, 3), open: 0.6, ocean: 0, patch: m === 0 ? 0.36 : 0.22, amount: 0.78, tint: 0.2, dark: 0.15, glow: 0.35 },
      gyres: { count: m === 2 ? r.int(8, 10) : r.int(4, 5), size: r(0.17, 0.24), lat: 35, width: 30, arms: 5, twist: 1.6, thin: 0.25, alternate: 0.6, tint: 0.85, glow: 0.4 },
    },
  }));

  // fallout clouds: dirty mushroom caps, old blast rings and drifting brown streamers.  The fallout
  // glow hue is seed-chosen to match the surface cracks, so no two worlds share a vivid green limb.
  sky('tomb-world', 3, (r, m) => ({
    style: 'ash', coverage: r(0.14, 0.28), weather: r(0.22, 0.4), veil: r(0.35, 0.55), cirrus: r(0.4, 0.6), opacity: 0.92,
    drift: 0.0001, highDrift: 2.5, color: r.pick(['#b8a484', '#c2b494', '#a89c7c']),
    highColor: r.pick(['#948462', '#a89870', '#887c5c']), color2: '#5c5030', darkColor: '#241e10', brightness: r(0.74, 0.88), thickness: 0.011,
    glowColor: r.pick(['#9cc848', '#b8bc58', '#7ac070', '#c8ac58']),
    glow: r(0.16, 0.3), glowDay: 0.04, glowPulse: r(0.15, 0.3),
    systems: {
      ripples: { count: r.int(3, 9), size: r(0.13, 0.26), spacing: r(0.035, 0.06), sharp: r(1.8, 2.8), arcs: r(0.2, 0.5), layer: 0.15, land: 1, tint: 0.6, glow: 0.3 },
      plumes: { count: r.int(7, 19), source: 1, length: r(0.3, 0.55), size: r(0.032, 0.05), amount: 1.15, umbrella: r(0.9, 1.45), halo: 0.85, curl: r(0.6, 1.1), puff: 0.9, veil: 0.7, tint: 0.8, dark: 0.3, glow: 0.55 },
    },
  }));

  // thin, engineered haze: broken fronts and scattered cells instead of stamped polygon halos.
  // Haze tint and glow are seed-chosen to match the crust palette of the same world.
  sky('relic-world', 3, (r, m) => clear({
    color: r.pick(['#fff0c8', '#e8dcbc', '#d8dce0', '#e6d0b0']),
    highColor: r.pick(['#ffd070', '#d0ac5c', '#b8c8c8', '#c8a860']),
    color2: r.pick(['#ffb040', '#8a9a78', '#7aa094', '#a07c48']),
    opacity: r(0.78, 0.92), thickness: r(0.0065, 0.0085), drift: r(0.0004, 0.001),
    glowColor: r.pick(['#ffc85a', '#e0b860', '#c8b078', '#d8a850']),
    glow: r(0.16, 0.3), glowDay: 0.08, lightning: 0.35,
    systems: {
      fronts: { count: r.int(3, 7), lat: r(24, 46), width: r(14, 26), length: r(0.22, 0.44), curve: r(0.4, 0.9), trail: r(0.08, 0.16), veil: 0.55, tint: 0.6, amount: 0.85 },
      cells: { lat: r(8, 26), width: r(24, 40), size: r(0.8, 1.4), open: r(0.55, 0.85), ocean: 0.2, patch: r(0.25, 0.45), tint: 0.4, amount: 0.8 },
      lines: { count: r.int(5, 11), length: r(0.3, 0.6), size: 0.0045, grid: r(0.3, 0.8), layer: 0.4, spread: 0.12, land: 0, tint: 0.45 },
    },
  }));

  // industrial haze: brown smog banks, hundreds of stacks streaming downwind and a web of contrails
  sky('ecumenopolis', 3, (r, m) => clear({
    drift: 0.0001, highDrift: 2.5, color: '#d4b490', highColor: '#fff0e0', color2: '#a87040', darkColor: '#4a2c18', opacity: 0.82, thickness: 0.008, brightness: 0.85,
    glowColor: '#ffab42', glow: 0.3, glowDay: 0.02,
    systems: {
      fog: { level: 0.45, size: m === 1 ? 1.5 : 1.0, amount: m === 2 ? 0.95 : 0.7, sea: 0.05, tint: 0.85, glow: 0.4 },
      plumes: { count: r.int(26, 32), source: 1, length: r(0.26, 0.4), size: r(0.018, 0.026), curl: 0.55, puff: 0.7, veil: 0.9, tint: 0.7, dark: 0.15, glow: 0.7, amount: 1.1 },
      lines: { count: r.int(14, 22), length: r(0.2, 0.4), size: 0.0044, grid: r(0.1, 0.35), layer: 1, spread: 1.6, lat: 30, width: 40, amount: 0.65 },
    },
  }));

  // exhaust: regimented parallel exhaust lanes, every stack leaning the same way
  sky('machine-world', 3, (r, m) => clear({
    drift: 0.0001, highDrift: 2.5, color: '#cad2da', highColor: '#aab8c8', color2: '#58646f', darkColor: '#1c242c', opacity: 0.85, thickness: 0.009, brightness: 0.85, eddy: 0.25,
    glowColor: '#28c8ff', glow: 0.22, glowDay: 0.02, lightning: 0.3, lightningColor: [0.45, 0.85, 1],
    systems: {
      plumes: { count: 32, source: 1, length: r(0.3, 0.46) * (m === 1 ? 1.4 : 1), size: r(0.018, 0.025), straight: 0.8, curl: 0.65, puff: 0.9, spread: 1.0, veil: 0.8, tint: 0.7, dark: 0.2, glow: 0.8 },
      lines: { count: m === 2 ? 30 : r.int(12, 18), length: r(0.4, 0.75), size: 0.0046, grid: 0.8, layer: 0.85, spread: 0.7, lat: 20, width: 55, tint: 0.5, glow: 0.3, amount: 0.8 },
    },
  }));

  // shimmer: a lace of near-regular lattice cells and iridescent hexagonal interference
  sky('nanite-world', 3, (r, m) => clear({
    color: '#f2fbff', highColor: '#e4f0ff', color2: '#b060ff', darkColor: '#20c8b4', opacity: 0.85, thickness: 0.009, drift: r(0.0009, 0.0014), eddy: 0.15,
    glowColor: '#7ff0e0', glow: 0.18, glowDay: 0.12, glowPulse: 0.7, highOptical: 1.7, lightning: 0.3,
    systems: {
      cells: { lat: 0, width: 90, size: r(2, 2.8), open: 0.85, ocean: 0, regular: r(0.35, 0.5), patch: m === 0 ? 0.35 : 0.2, amount: 1.05, tint: 0.35, dark: 0.7, glow: 0.4 },
      ripples: { count: m === 1 ? 7 : r.int(3, 5), size: r(0.2, 0.34), spacing: r(0.028, 0.038), sides: 6, sharp: 2, arcs: 0.6, layer: 1, tint: 1, amount: 0.9 },
    },
  }));

  // light, controlled: gridded wave trains and ruled lines of managed weather
  sky('cybernetic', 3, (r, m) => clear({
    color: '#d8fff2', highColor: '#a0f0d8', color2: '#40e8c0', opacity: 0.82, thickness: 0.0075, drift: r(0.0012, 0.0016), eddy: 0.2,
    glowColor: '#30ffd0', glow: 0.25, glowDay: 0.04, glowPulse: 0.5,
    systems: {
      streets: { lat: r(26, 40), width: 20, spacing: r(0.032, 0.042), angle: 45 * r.sign(), beads: 0.35, ocean: 0.5, patch: m === 1 ? 0.65 : 0.48, tint: 0.3 },
      cells: { lat: 14, width: 36, size: r(0.9, 1.25), puffs: 0.9, ocean: 0, patch: 0.45, amount: 0.9, tint: 0.2 },
      lines: { count: r.int(18, 28), length: r(0.35, 0.65), size: 0.0042, grid: 1, layer: 0.8, spread: 0, lat: 15, width: 45, tint: 0.7, glow: 0.5 },
      ripples: { count: m === 2 ? 5 : 3, size: r(0.16, 0.24), spacing: 0.03, sides: 4, sharp: 5, arcs: 0.1, layer: 0.4, tint: 0.6, glow: 0.6 },
    },
  }));
})();
