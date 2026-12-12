// Painted surface regions for derived types and looks: dark albedo markings, polar caps, tholin stains, deposit rings.
// A spec lists them in spec.surface.regions (at most 12, painted in order):
//   { lat, lon (degrees, east positive), radius (degrees), color, strength 0..1, soft 0..1 (edge width),
//     ragged 0..1.5 (how far the outline breaks up), ring 0..1 (inner edge as a share of the radius: a deposit ring),
//     solid 0..1 (0 = tint that keeps the ground's own relief shading, 1 = cover it, as frost does), stretch 1..4
//     (east-west elongation), glow 0..4 (molten ground: branching incandescent seams, seen day and night) }
(function () {
  'use strict';
  const WS = window.WS;
  const MAX = 12;
  const DEG = Math.PI / 180;
  // spots arrive from links and files as well as from looks: anything that is not a spot is skipped, numbers are clamped
  const num = (v, d, lo, hi) => (v !== null && v !== '' && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  const spotsOf = (p) => (Array.isArray(p.spots) ? p.spots : []).filter((s) => s && typeof s === 'object' && !Array.isArray(s)).slice(0, MAX);
  WS.gen.terrain.regionSpots = spotsOf;

  WS.gen.terrain.feature('regions', {
    description: 'Hand-placed albedo regions: dark markings, caps and deposit rings.',
    params: { spots: [] },
    uniforms(spec, rng, p) {
      const centre = new Float32Array(MAX * 4), colour = new Float32Array(MAX * 4), shape = new Float32Array(MAX * 4);
      const list = spotsOf(p);
      list.forEach((s, i) => {
        const la = num(s.lat, 0, -90, 90) * DEG, lo = num(s.lon, 0, -360, 360) * DEG;
        centre.set([Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo), num(s.radius, 20, 0.5, 180) * DEG], i * 4);
        // a link or an imported file may carry '#rrggbb' here, which looks and derived types convert on the way in
        const rgb = Array.isArray(s.color) && s.color.length >= 3 && s.color.slice(0, 3).every(Number.isFinite) ? s.color.slice(0, 3) : null;
        const c = typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? WS.core.color.hex(s.color) : rgb || [0.1, 0.1, 0.1];
        colour.set([...c, num(s.strength, 0.8, 0, 1)], i * 4);
        shape.set([num(s.soft, 0.3, 0, 1), num(s.ragged, 0.7, 0, 1.5), num(s.ring, 0, 0, 1), num(s.solid, 0, 0, 1)], i * 4);
      });
      const P = Object.assign(WS.gen.terrain.defaultPalette(), spec.surface?.palette || {});
      // the ground tone that tints are measured against
      const base = (spec.surface?.regolith || 0) > 0.3 ? P.regolith : spec.terrain?.iceShell?.enabled ? P.iceShell : P.sand;
      const per = (key, or, lo, hi) => new Float32Array(Array.from({ length: MAX }, (_, i) => (list[i] ? num(list[i][key], or, lo, hi) || or : or)));
      return { count: list.length, centre, colour, shape, base: base || [0.2, 0.2, 0.2], stretch: per('stretch', 1, 1, 4), glow: per('glow', 0, 0, 4) };
    },
    glsl: `
uniform int $count;
uniform vec4 $centre[${MAX}], $colour[${MAX}], $shape[${MAX}];
uniform float $stretch[${MAX}], $glow[${MAX}];
uniform vec3 $base;
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean || $count <= 0) return;
  // one shared set of noises, large to fine, so outlines are fractal and never read as circles
  vec3 w = vec3(fbm(c.p * 2.1 + 5.2, 4, 0.55, $seed), fbm(c.p * 2.1 + 19.7, 4, 0.55, $seed + 1u), fbm(c.p * 2.1 + 43.1, 4, 0.55, $seed + 2u));
  float mid = fbm(c.p * 7.0 + w * 1.3, 5, 0.6, $seed + 3u);
  float fine = tfbm(c.p, 31.0, 5, 0.62, $seed + 4u);
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= $count) break;
    vec4 sh = $shape[i];
    float radius = $centre[i].w;
    vec3 axis = $centre[i].xyz;
    vec3 q = normalize(c.p + w * sh.y * 0.62 * min(radius, 0.9));
    // elongate along the parallel: shrink the east-west part of the offset
    vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), axis) + vec3(1e-5, 0.0, 0.0));
    vec3 off = q - axis;
    off -= east * dot(off, east) * (1.0 - 1.0 / max($stretch[i], 1.0));
    float d = 2.0 * asin(clamp(length(off) * 0.5, 0.0, 1.0)) / radius;
    d += (mid * 0.75 + fine * 0.4) * sh.y;
    float soft = 0.03 + sh.x * 0.6;
    float m = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, d);
    if (sh.z > 0.0) m *= smoothstep(sh.z - soft, sh.z + soft, d);
    // patchy inside as well as ragged outside
    m *= saturate(1.0 + sh.y * (0.55 * mid + 0.35 * fine) * (1.0 - 0.7 * sh.w));
    float k = saturate(m * $colour[i].w) * (1.0 - s.water);
    if (k <= 0.0) continue;
    vec3 col = $colour[i].rgb;
    vec3 tinted = s.albedo * clamp(col / max($base, vec3(0.02)), vec3(0.0), vec3(6.0));
    vec3 covered = col * clamp(1.0 + 0.5 * fine + 0.25 * mid, 0.75, 1.25);
    s.albedo = clamp(mix(s.albedo, mix(tinted, covered, sh.w), k), 0.0, 0.95);
    s.roughness = mix(s.roughness, 0.7, k * sh.w * 0.5);
    if ($glow[i] > 0.0) {
      // seams follow the zero lines of two noise fields: branching and uneven, never a cell lattice
      float a = tfbm(c.p, 46.0, 4, 0.55, $seed + 5u), b = tfbm(c.p, 112.0, 3, 0.55, $seed + 6u);
      float seam = 1.0 - smoothstep(0.006, 0.045, abs(a + 0.35 * mid));
      float vein = 1.0 - smoothstep(0.004, 0.03, abs(b));
      float heart = 1.0 - smoothstep(0.05, 0.75, d);
      // only stretches of each seam are open, and a few small lakes pool near the middle
      float open = smoothstep(-0.05, 0.28, tfbm(c.p, 17.0, 4, 0.6, $seed + 7u) + 0.35 * heart - 0.12);
      float lake = smoothstep(0.2, 0.34, tfbm(c.p, 38.0, 4, 0.55, $seed + 8u) + 0.22 * heart - 0.12) * heart;
      float hot = saturate((seam + 0.45 * vein * heart) * open + lake);
      s.emissive += $glow[i] * saturate(m * 1.3) * hot * mix(vec3(0.42, 0.035, 0.003), vec3(1.0, 0.3, 0.045), saturate(heart * 0.8 + lake));
    }
  }
}
`,
  });

  // A look cannot edit a type's feature list through overrides without also removing what the finalizers add to it,
  // so it says what to change instead: spec.terrain.without lists type features to leave out, and
  // spec.terrain.tune = { featureName: { param: value } } adjusts the parameters of the ones that stay.
  WS.gen.finalizer((spec) => {
    if (spec.family !== 'terrestrial' || !spec.terrain) return;
    const spots = spec.surface?.regions;
    const has = Array.isArray(spots) && spots.length > 0;
    const drop = Array.isArray(spec.terrain.without) ? spec.terrain.without : [];
    const tune = spec.terrain.tune || {};
    if (!has && !drop.length && !Object.keys(tune).length) return;
    const list = (spec.terrain.features || [])
      .filter((f) => (f.name || f) !== 'regions' && !drop.includes(f.name || f))
      .map((f) => (tune[f.name || f] ? Object.assign({ name: f.name || f }, typeof f === 'object' ? f : null, WS.gen.clone(tune[f.name || f])) : f));
    if (has) list.push({ name: 'regions', spots: WS.gen.clone(spots) });
    spec.terrain.features = list;
  });
})();
