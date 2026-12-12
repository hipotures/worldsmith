// Anomalous worlds: 'crescent' (a phased sanctuary) and 'shrouded'.
// familyDefaults hold the structural parameters (geometry, controls); the type preset composes the view
// (camera, star, sky). Every random choice comes from the spec rng, so type + seed => same scene.
//
// Both types use the same art-direction scheme as solid worlds (src/gen/palettes.js): a short list of named
// variants, walked by seed from a per-type start so neighbouring seeds never share a look. The selection is
// recorded on spec.<block>.variant and re-applied by a finalizer, so an explicit variant override (deep-merged
// after presets AND after finalizers) still changes the whole look, not just the name.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, DEG } = WS.core.math;
  const hashString = WS.core.rng.hashString;

  /** walk the art-directed list by seed (rare variants may pass their turn to one neither neighbour uses) */
  function pickVariant(list, typeId, seed, rng) {
    const i = (seed + (hashString(typeId) >>> 0)) % list.length;
    let v = list[i];
    if ((v.weight ?? 1) < 1 && rng.fork('rare').range(0, 1) > v.weight) v = list[(i + 2) % list.length];
    return v;
  }
  const jitter = (r, value, frac) => (frac ? value * (1 + (r.next() * 2 - 1) * frac) : value);
  /** small, independent per-seed variation layered on top of the chosen variant */
  const variantRng = (spec) => WS.core.rng.create(spec.noiseSeed >>> 0).fork('variant');

  // =================================================================================================================
  // CRESCENT  ('crescent' family, renderer src/render/special/crescent.js)
  // =================================================================================================================
  // Angles in the "composition frame" of the default camera: x = screen right, y = screen up, z = toward the camera.
  //   litAngle  screen position angle (deg) of the planet's luminous crescent
  //   arcOffset the sanctuary arc is centred opposite the lit crescent, plus this offset (deg)
  //   push/roll tilt of the sanctuary plane (deg): push the arc centre away from the viewer / roll about its axis
  // Rebuild parameters (geometry): span, radius, width, thickness, bend, spires, spireHeight, harmonics, arcs,
  // cathedral, hexFreq, ribs, rings, ribbons, moonlet. All others are applied live.

  const SKY_TINTS = {
    aurora: [0.46, 0.2, 1.0], orchid: [0.2, 0.52, 1.0], moonlit: [0.42, 0.36, 1.0],
    abyssal: [0.1, 0.55, 0.85], verdant: [0.55, 0.24, 1.0],
    amber: [0.85, 0.42, 0.16], rose: [0.72, 0.22, 0.48],
  };

  // Each entry is a different sanctuary, not merely a different hue: arc span and count, plane tilt,
  // spire choir, habitat-patch scale/coverage, ring count and the presence of a moonlet all change.
  const CRESCENT_VARIANTS = [
    { name: 'teal choir', palette: 'aurora', span: 222, width: 0.41, thickness: 0.118, bend: 0.07, arcs: 3, ribs: 2, rings: 3, ribbons: 3,
      crown: 'pipes', harmonics: 5, spires: 1.0, spireHeight: 0.98, hexFreq: 22, phase: 0.46, cathedral: 0.2,
      arcOffset: -8, push: 16, roll: 22, patchScale: 1.0, patchCoverage: 1.0, moonlet: 0, moonletSize: 0.1, moonletOrbit: 2.5 },
    { name: 'orchid veil', palette: 'orchid', span: 186, width: 0.36, thickness: 0.105, bend: 0.11, arcs: 4, ribs: 1, rings: 4, ribbons: 4,
      crown: 'lancet', harmonics: 7, spires: 0.85, spireHeight: 1.12, hexFreq: 19, phase: 0.52, cathedral: -0.24,
      arcOffset: 14, push: 22, roll: -28, patchScale: 0.78, patchCoverage: 0.75, moonlet: 0, moonletSize: 0.09, moonletOrbit: 2.6 },
    { name: 'pearl crescent', palette: 'moonlit', span: 248, width: 0.45, thickness: 0.128, bend: 0.03, arcs: 2, ribs: 3, rings: 2, ribbons: 2,
      crown: 'halo', harmonics: 3, spires: 1.15, spireHeight: 0.86, hexFreq: 27, phase: 0.4, cathedral: 0.34,
      arcOffset: 6, push: 10, roll: 30, patchScale: 1.3, patchCoverage: 1.15, moonlet: 0, moonletSize: 0.1, moonletOrbit: 2.7 },
    { name: 'amber sanctuary', palette: 'amber', span: 205, width: 0.39, thickness: 0.115, bend: 0.08, arcs: 5, ribs: 0, rings: 4, ribbons: 3,
      crown: 'swept', harmonics: 4, spires: 0.95, spireHeight: 1.05, hexFreq: 24, phase: 0.48, cathedral: -0.1,
      arcOffset: -16, push: 26, roll: -18, patchScale: 0.9, patchCoverage: 0.9, moonlet: 1, moonletSize: 0.13, moonletOrbit: 2.25 },
    { name: 'deep rose', palette: 'rose', span: 172, width: 0.35, thickness: 0.102, bend: 0.13, arcs: 4, ribs: 2, rings: 3, ribbons: 4,
      crown: 'swept', harmonics: 6, spires: 1.05, spireHeight: 1.22, hexFreq: 21, phase: 0.55, cathedral: 0.28,
      arcOffset: 19, push: 18, roll: -34, patchScale: 0.72, patchCoverage: 0.62, moonlet: 1, moonletSize: 0.11, moonletOrbit: 2.35 },
    { name: 'abyssal reach', palette: 'abyssal', span: 232, width: 0.43, thickness: 0.122, bend: 0.06, arcs: 2, ribs: 1, rings: 5, ribbons: 2,
      crown: 'pipes', harmonics: 8, spires: 0.75, spireHeight: 0.92, hexFreq: 18, phase: 0.58, cathedral: -0.3,
      arcOffset: -4, push: 12, roll: 26, patchScale: 1.15, patchCoverage: 0.8, moonlet: 0, moonletSize: 0.1, moonletOrbit: 2.6 },
    { name: 'verdigris ark', palette: 'verdant', span: 196, width: 0.4, thickness: 0.11, bend: 0.09, arcs: 3, ribs: 2, rings: 3, ribbons: 3,
      crown: 'halo', harmonics: 5, spires: 1.0, spireHeight: 1.0, hexFreq: 23, phase: 0.44, cathedral: 0.12,
      arcOffset: 10, push: 20, roll: -24, patchScale: 1.05, patchCoverage: 1.05, moonlet: 0, moonletSize: 0.1, moonletOrbit: 2.5 },
  ];

  /** apply one art-directed sanctuary; called by the defaults and again by the finalizer if the variant is overridden */
  function applyCrescentVariant(spec, v, r) {
    const cr = spec.crescent || (spec.crescent = {});
    cr.variant = v.name;
    cr.palette = v.palette;
    const num = (k, frac = 0) => { if (v[k] != null) cr[k] = jitter(r, v[k], frac); };
    num('span', 0.035); num('width', 0.06); num('thickness', 0.06); num('bend', 0.16);
    num('arcs'); num('ribs'); num('rings'); num('ribbons'); num('hexFreq'); num('harmonics');
    num('spires', 0.09); num('spireHeight', 0.07); num('phase', 0.08); num('cathedral', 0.12);
    num('arcOffset', 0.12); num('push', 0.12); num('roll', 0.12);
    num('patchScale', 0.1); num('patchCoverage', 0.1);
    num('moonlet'); num('moonletSize', 0.12); num('moonletOrbit', 0.05);
    if (v.crown) cr.crown = v.crown;
    cr.variantApplied = v.name;
    spec.sky.tint = SKY_TINTS[v.palette] || SKY_TINTS.aurora;
  }

  WS.gen.familyDefaults('crescent', (spec, rng) => {
    const r = rng.fork('base');
    const want = spec.crescent?.variant || null;   // honoured when a spec is assembled by hand before presets run
    const mirror = r.chance(0.35);
    const strong = r.range(0.7, 1.0), weak = r.range(0.25, 0.65);
    spec.crescent = {
      variant: want,
      mirror,
      litAngle: 40, arcOffset: 0, push: 0, roll: 0,
      radius: r.range(1.65, 1.74),                   // outer radius of the keel (planet radius = 1)
      span: 215, width: 0.4, thickness: 0.115, bend: 0.07,
      spires: 1, spireHeight: 1, harmonics: 4, crown: 'pipes', arcs: 3, ribs: 2,
      cathedral: 0, heartFacets: r.int(5, 9),
      dissolve: r.chance(0.5) ? [strong, weak] : [weak, strong],
      hexFreq: 22, phase: 0.48, patchScale: 1, patchCoverage: 1,
      moonlet: 0, moonletSize: 0.1, moonletOrbit: 2.3,
      shimmer: r.range(0.85, 1.15), erosion: 1, lights: 1, heart: 1, choir: 1,
      aurora: r.range(0.85, 1.15), motes: 1, glow: 1,
      rings: 3, ribbons: 3,
    };
    const v = (want && CRESCENT_VARIANTS.find((x) => x.name === want)) || pickVariant(CRESCENT_VARIANTS, spec.typeId, spec.seed, r);
    applyCrescentVariant(spec, v, variantRng(spec));
  });

  WS.gen.preset('crescent', (spec, rng) => {
    const cr = spec.crescent;
    const yaw = rng.range(-0.1, 0.1), pitch = rng.range(0.08, 0.18);
    cr.litAngle = cr.mirror ? rng.range(114, 154) : rng.range(26, 66);

    // The star sits behind the world, just outside the frame: a razor-thin luminous crescent.
    const B = v3.fromAzEl(yaw, pitch);
    const R = v3.normalize(v3.cross([0, 1, 0], B));
    const U = v3.cross(B, R);
    const alpha = rng.range(141, 150) * DEG, beta = cr.litAngle * DEG;
    const comp = (x, y, z) => v3.add(v3.add(v3.scale(R, x), v3.scale(U, y)), v3.scale(B, z));
    const sun = v3.normalize(comp(Math.sin(alpha) * Math.cos(beta), Math.sin(alpha) * Math.sin(beta), Math.cos(alpha)));
    spec.star.azimuth = Math.atan2(sun[0], sun[2]) / DEG;
    spec.star.elevation = Math.asin(sun[1]) / DEG;
    spec.star.temperature = Math.round(rng.range(6200, 8800));
    spec.star.intensity = 1.35;
    spec.star.angularRadius = 0.0042;

    // frame the sanctuary: aim slightly toward the cradle so the whole crescent fits
    const arc = (cr.litAngle + 180) * DEG;
    const target = comp(Math.cos(arc) * 0.13, Math.sin(arc) * 0.13, 0);
    Object.assign(spec.camera, {
      distance: 6.72 + (cr.radius - 1.695) * 3.0, yaw, pitch, fov: 33, minDistance: 1.16, maxDistance: 30, surfaceRadius: 1.0, target,
    });
    Object.assign(spec.display, {
      exposure: 1.0, bloom: 1.1,
      rotationSpeed: rng.range(0.006, 0.012), axialTilt: rng.range(-0.35, 0.35), spin: rng.range(0, Math.PI * 2),
    });
    Object.assign(spec.sky, {
      nebula: rng.range(0.42, 0.66), milkyWay: rng.range(0.3, 0.7), starDensity: rng.range(0.9, 1.15),
      tint: SKY_TINTS[cr.palette] || SKY_TINTS.aurora,
    });
  });

  // =================================================================================================================
  // SHROUDED  ('shrouded' family, renderer src/render/special/shrouded.js)
  // =================================================================================================================
  // A world drowned in psionic storms. Rebuild parameters (baked into the cube maps): variant, pattern, vortices,
  // turbulence, heroSize, heroArms, chirality, teal. All others are applied live (tendril geometry is re-laid on
  // the CPU). Purple stays dominant; the variants differ in structure (eye, rift, spiral, band, shreds) as much
  // as in hue. Accent 'teal' is the lightning/otherworld accent: cyan for void-indigo, ember for ashen violet.

  const SHROUD_TINTS = {
    amethyst: [0.20, 0.18, 0.30], magenta: [0.30, 0.18, 0.20], ultraviolet: [0.22, 0.21, 0.30],
    indigo: [0.14, 0.26, 0.28], orchid: [0.25, 0.19, 0.26], ashen: [0.30, 0.24, 0.16],
  };

  const SHROUD_VARIANTS = [
    { name: 'amethyst eye', palette: 'amethyst', pattern: 'maelstrom', vortices: 10, heroSize: 0.5, heroArms: 3,
      turbulence: 0.95, density: 1.0, height: 1.0, gaps: 0.5, glow: 1.0, filaments: 1.0, resonance: 1.0,
      teal: 0.55, surface: 1.0, lightning: 1.0, stormRate: 1.0, aurora: 1.0, haze: 0.65, corona: 1.0,
      tendrils: 1.0, tendrilCount: 7, reach: 1.0, rift: 0, riftForm: 'tear' },
    { name: 'void indigo', palette: 'indigo', pattern: 'binary', vortices: 12, heroSize: 0.42, heroArms: 2,
      turbulence: 1.15, density: 1.05, height: 1.15, gaps: 0.72, glow: 1.15, filaments: 1.2, resonance: 0.8,
      teal: 0.95, surface: 1.2, lightning: 1.25, stormRate: 1.2, aurora: 1.3, haze: 0.5, corona: 1.2,
      tendrils: 0.9, tendrilCount: 8, reach: 1.15, rift: 0.7, riftForm: 'tear' },
    { name: 'wine magenta', palette: 'magenta', pattern: 'spiral', vortices: 9, heroSize: 0.56, heroArms: 4,
      turbulence: 0.9, density: 0.98, height: 0.95, gaps: 0.42, glow: 0.95, filaments: 1.1, resonance: 1.2,
      teal: 0.12, surface: 0.9, lightning: 0.9, stormRate: 0.9, aurora: 0.9, haze: 0.7, corona: 1.0,
      tendrils: 1.0, tendrilCount: 6, reach: 0.95, rift: 0, riftForm: 'tear' },
    { name: 'ashen violet', palette: 'ashen', pattern: 'banded', vortices: 11, heroSize: 0.38, heroArms: 3,
      turbulence: 1.05, density: 0.92, height: 1.05, gaps: 0.62, glow: 0.85, filaments: 0.9, resonance: 0.7,
      teal: 0.12, surface: 1.1, lightning: 1.0, stormRate: 1.0, aurora: 0.7, haze: 0.55, corona: 0.9,
      tendrils: 0.85, tendrilCount: 7, reach: 1.05, rift: 0.55, riftForm: 'gate' },
    { name: 'ultraviolet rift', palette: 'ultraviolet', pattern: 'rift', vortices: 8, heroSize: 0.66, heroArms: 2,
      turbulence: 1.0, density: 1.15, height: 1.2, gaps: 0.78, glow: 1.3, filaments: 1.3, resonance: 1.4,
      teal: 0.3, surface: 1.2, lightning: 1.35, stormRate: 1.3, aurora: 1.4, haze: 0.45, corona: 1.3,
      tendrils: 1.15, tendrilCount: 9, reach: 1.25, rift: 1.2, riftForm: 'gate' },
    { name: 'shredded lilac', palette: 'amethyst', pattern: 'shredded', vortices: 14, heroSize: 0.3, heroArms: 2,
      turbulence: 1.35, density: 0.78, height: 0.9, gaps: 0.85, glow: 1.05, filaments: 1.4, resonance: 1.0,
      teal: 0.4, surface: 1.0, lightning: 0.8, stormRate: 1.1, aurora: 0.8, haze: 0.6, corona: 0.85,
      tendrils: 1.3, tendrilCount: 10, reach: 1.35, rift: 0, riftForm: 'tear', weight: 0.7 },
  ];

  /** apply one art-directed storm system; called by the defaults and again by the finalizer if the variant is overridden */
  function applyShroudVariant(spec, v, r) {
    const S = spec.shrouded || (spec.shrouded = {});
    S.variant = v.name;
    S.palette = v.palette;
    S.pattern = v.pattern;
    S.riftForm = v.riftForm;
    const num = (k, frac = 0) => { if (v[k] != null) S[k] = jitter(r, v[k], frac); };
    num('vortices'); num('heroSize', 0.07); num('heroArms'); num('turbulence', 0.1);
    num('density', 0.08); num('height', 0.08); num('gaps', 0.08); num('glow', 0.1);
    num('filaments', 0.1); num('resonance', 0.12); num('teal', 0.1); num('surface', 0.1);
    num('lightning', 0.1); num('stormRate', 0.1); num('aurora', 0.12); num('haze', 0.12); num('corona', 0.12);
    num('tendrils', 0.1); num('tendrilCount'); num('reach', 0.1); num('rift', 0.12);
    S.variantApplied = v.name;
    spec.sky.tint = SHROUD_TINTS[v.palette] || SHROUD_TINTS.amethyst;
  }

  WS.gen.familyDefaults('shrouded', (spec, rng) => {
    const r = rng.fork('base');
    const want = spec.shrouded?.variant || null;   // honoured when a spec is assembled by hand before presets run
    spec.shrouded = {
      variant: want, palette: 'amethyst', pattern: 'maelstrom', riftForm: 'tear',
      chirality: r.chance(0.5) ? 1 : -1,
      auroraOval: r.range(19, 31), auroraTilt: r.range(12, 36),
      flow: r.range(0.8, 1.25),
    };
    const v = (want && SHROUD_VARIANTS.find((x) => x.name === want)) || pickVariant(SHROUD_VARIANTS, spec.typeId, spec.seed, r);
    applyShroudVariant(spec, v, variantRng(spec));
  });

  WS.gen.preset('shrouded', (spec, rng) => {
    const yaw = rng.range(-0.18, 0.18), pitch = rng.range(0.08, 0.2);
    Object.assign(spec.camera, { distance: 4.2, yaw, pitch, fov: 34, minDistance: 1.14, maxDistance: 30, surfaceRadius: 1.0 });
    spec.star.temperature = Math.round(rng.range(6600, 10500));
    spec.star.intensity = rng.range(1.05, 1.25);
    // three-quarter light from one side: a day side for the relief, a night side that glows by itself
    spec.star.azimuth = yaw / DEG + (rng.chance(0.5) ? 1 : -1) * rng.range(52, 82);
    spec.star.elevation = rng.range(8, 28);
    Object.assign(spec.display, {
      exposure: 1.0, bloom: 1.25,
      rotationSpeed: rng.range(0.004, 0.009), axialTilt: rng.range(-0.38, 0.38), spin: rng.range(0, Math.PI * 2),
    });
    Object.assign(spec.sky, {
      nebula: rng.range(0.16, 0.28), milkyWay: rng.range(0.22, 0.5), starDensity: rng.range(0.9, 1.1),
      tint: SHROUD_TINTS[spec.shrouded.palette] || SHROUD_TINTS.amethyst,
    });
  });

  // Overrides are deep-merged after presets and again after finalizers: if `variant` alone was overridden,
  // re-apply the whole art direction so palette, structure and sky agree. Explicit field overrides still win
  // because createSpec merges them a second time after this finalizer.
  WS.gen.finalizer((spec, rng) => {
    if (spec.typeId === 'crescent' && spec.crescent && spec.crescent.variant !== spec.crescent.variantApplied) {
      const v = CRESCENT_VARIANTS.find((x) => x.name === spec.crescent.variant)
        || pickVariant(CRESCENT_VARIANTS, spec.typeId, spec.seed, rng.fork('variant'));
      applyCrescentVariant(spec, v, rng.fork('variant'));
    }
    if (spec.typeId === 'shrouded' && spec.shrouded && spec.shrouded.variant !== spec.shrouded.variantApplied) {
      const v = SHROUD_VARIANTS.find((x) => x.name === spec.shrouded.variant)
        || pickVariant(SHROUD_VARIANTS, spec.typeId, spec.seed, rng.fork('variant'));
      applyShroudVariant(spec, v, rng.fork('variant'));
    }
  });
})();
