// src/gen/features/land.js — procedural detail for the land family.
// Three band-limited surface effects: wind-aligned dune slip faces, exposed strata bands and
// clustered brine pans.  All are tied to masks from the elevation bake and fade out below ~2 texels.
// See docs/FEATURES.md for the plugin contract.
(function () {
  'use strict';
  const WS = window.WS;
  const T = WS.gen.terrain = WS.gen.terrain || {};
  const hex = WS.core.color.hex;

  // -------------------------------------------------------------------------------- dune lee shadows
  // A broad field of dune trains (noise ridges drawn out across the wind) is sampled twice along the wind: where it
  // falls away downwind lies the dark slip face, where it climbs lies the paler stoss side.  (The wind is tangent to
  // the sphere, so a phase such as dot(p, wind) is zero everywhere and cannot make stripes.)
  T.feature('landDuneLee', {
    description: 'Deep crimson-brown slip faces on the lee side of wind-aligned dune trains.',
    params: { strength: 1.0, freq: 20, scale: 1.0, shadow: '#5E1C0C' },
    uniforms(spec, rng, p) {
      return { strength: p.strength, freq: p.freq, scale: p.scale, shadow: hex(p.shadow || '#5E1C0C') };
    },
    glsl: `
uniform float $strength, $freq, $scale;
uniform vec3 $shadow;
float $train(vec3 p, float f) {
  // latitude is squeezed less than longitude, so crests run across the mostly zonal winds
  vec3 q = p * vec3(1.0, 0.55, 1.0);
  return 1.0 - abs(tfbm(q, f, 2, 0.4, $seed) * 1.6);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean || $strength <= 0.0) return;
  float sandMask = saturate(c.t.sand * 1.6 + 0.15) * (1.0 - smoothstep(0.25, 0.6, c.slope));
  if (sandMask <= 0.05) return;
  float freq = $freq / max($scale, 0.25);
  float fade = 1.0 - smoothstep(0.25, 0.6, c.footprint * freq);
  if (fade <= 0.0) return;
  float wl = length(c.wind);
  if (wl < 1e-4) return;
  vec3 w = c.wind / wl;
  float h0 = $train(c.p, freq);
  float h1 = $train(normalize(c.p + w * (0.22 / freq)), freq);
  float fall = (h0 - h1) * 3.8;                    // > 0: the ground drops downwind
  float erg = smoothstep(-0.32, 0.08, tfbm(c.p, 2.4, 3, 0.5, $seed + 37u));
  float k = sandMask * erg * fade * $strength;
  float lee = smoothstep(0.04, 0.55, fall) * k;
  float stoss = smoothstep(0.04, 0.55, -fall) * k;
  s.albedo = mix(s.albedo, mix(s.albedo * 0.5, $shadow, 0.6), saturate(lee));
  s.albedo *= 1.0 + 0.24 * stoss;
}
`,
  });

  // --------------------------------------------------------------------------------- strata banding
  // Elevation bands on exposed rock / canyon walls, using each variant's own strata palette so the
  // brick-red / cream / maroon identity survives every colourway.
  T.feature('landStrataBands', {
    description: 'Legible brick-red, cream and maroon strata bands on exposed badlands rock.',
    params: { strength: 0.9, freq: 18, slant: 1.1 },
    uniforms(spec, rng, p) {
      const pal = (spec.surface && spec.surface.palette) || {};
      return {
        strength: p.strength, freq: p.freq, slant: p.slant,
        a: pal.strata1 || hex('#B2391F'),
        b: pal.strata2 || hex('#E8CDA4'),
        c: pal.strata3 || hex('#5E1F22'),
        d: pal.strata4 || hex('#C86A4A'),
      };
    },
    glsl: `
uniform float $strength, $freq, $slant;
uniform vec3 $a, $b, $c, $d;
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean || $strength <= 0.0) return;
  float freq = $freq;
  float fade = 1.0 - smoothstep(0.25, 0.6, c.footprint * freq);
  if (fade <= 0.0) return;
  float exposed = saturate(c.t.strata * 0.9 + smoothstep(0.09, 0.35, c.slope) * 0.55 + c.t.mountain * 0.25);
  if (exposed <= 0.05) return;
  float n = tfbm(c.p, 3.2, 3, 0.55, $seed);
  float ph = fract(c.h * freq + (n - 0.5) * 1.4 + c.lat * $slant);
  vec3 col = mix($c, $a, smoothstep(0.02, 0.20, ph));
  col = mix(col, $b, smoothstep(0.24, 0.44, ph));
  col = mix(col, $d, smoothstep(0.48, 0.66, ph));
  col = mix(col, $c, smoothstep(0.72, 0.94, ph));
  float w = exposed * fade * $strength;
  s.albedo = mix(s.albedo, col * (0.88 + 0.22 * n), clamp(w, 0.0, 0.92));
}
`,
  });

  // ----------------------------------------------------------------------------------- brine pools
  // Broad evaporation ponds in salt lows.  A fixed set of well-spread cluster sites is rotated and jittered per
  // seed.  Each site anchors a cluster of ragged, domain-warped noise pools of mixed sizes, plus one guaranteed core
  // pool, so every seed has the same stable set of clusters.  Some clusters are stretched along the local drainage
  // direction.  Each cluster gets a single mineral hue (with only a slight shift between clusters) and a pale,
  // grainy salt-crust margin; every edge widens by the screen-space footprint.  There is no lattice to clip a pool.
  // Every colourway prefers other brines.
  const BRINES = {
    'blush halite pans': ['#E07892', '#C9586E', '#E9A08A', '#58C9BC'],
    'ochre saline margins': ['#C98A2E', '#9C9A34', '#B8582A', '#4FB5A4'],
    'iron-red salar': ['#B23A22', '#D0662A', '#7E2230', '#D9788A'],
    'gypsum mirror': ['#4FC8C2', '#7FD6C4', '#3E8FB0', '#D8A0B0'],
  };
  const BRINE = ['#3FC4B4', '#58D6C8', '#2F8FA0', '#E0708C'];

  // 16 well-spread cluster seeds.  The shader rotates and jitters this set per seed, so every seed always has
  // the same guaranteed number of clusters.  Each cluster is a group of separate, ragged pools, not a cell of a
  // visible lattice.  Values are a deterministic Fibonacci-sphere distribution (no randomness at load time).
  const BRINE_POINTS = (() => {
    const n = 16, ga = Math.PI * (3 - Math.sqrt(5)), out = [];
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * i + 1) / n;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * ga;
      out.push(`vec3(${(Math.cos(a) * r).toFixed(6)}, ${y.toFixed(6)}, ${(Math.sin(a) * r).toFixed(6)})`);
    }
    return out.join(',\n    ');
  })();

  T.feature('landBrinePools', {
    description: 'Clusters of ragged, domain-warped brine pools of mixed sizes, with salt-crust margins and one hue per cluster.',
    params: { strength: 1.0, freq: 1.5 },
    uniforms(spec, rng, p) {
      const pal = (spec.surface && spec.surface.palette) || {};
      const set = BRINES[spec.colorway && spec.colorway.variant] || BRINE;
      return {
        strength: p.strength, freq: p.freq,
        brineA: hex(set[0]), brineB: hex(set[1]), brineC: hex(set[2]), brineD: hex(set[3]),
        rim: pal.salt || hex('#F7F3EA'),
      };
    },
    glsl: `
uniform float $strength, $freq;
uniform vec3 $brineA, $brineB, $brineC, $brineD, $rim;
const vec3 $brinePoints[16] = vec3[16](
    ${BRINE_POINTS}
);
void $ponds(inout Surface s, vec3 p, float fp, float freq, float wet, vec3 flow, uint sd) {
  float fade = 1.0 - smoothstep(0.22, 0.5, fp * 32.0);
  if (fade <= 0.0 || wet <= 0.01) return;

  // Domain-warp the surface so cluster footprints and pool shorelines are organic.
  vec3 east, north; tangentFrame(p, east, north);
  float wx = tfbm(p, 1.1, 2, 0.5, sd + 31u);
  float wy = tfbm(p, 1.1, 2, 0.5, sd + 43u);
  vec3 q = normalize(p + (east * wx + north * wy) * 0.07);

  // Rotate the fixed cluster set and jitter each site by the seed.  The sites stay well separated, so the clusters
  // never meet; the count is fixed and cannot be wiped out by a quiet noise threshold on one seed.
  vec3 ah = hash3(ivec3(91, 3, 7), sd) - 0.5;
  vec3 axis = length(ah) > 1e-3 ? normalize(ah) : vec3(0.0, 1.0, 0.0);
  float ang = hash1(ivec3(5, 8, 1), sd) * 6.2831853;
  float ca = cos(ang), sa = sin(ang);
  float best = 4.0;
  vec3 bestC = vec3(0.0, 0.0, 1.0);
  int bestI = 0;
  for (int i = 0; i < 16; i++) {
    vec3 b = $brinePoints[i];
    vec3 c = b * ca + cross(axis, b) * sa + axis * dot(axis, b) * (1.0 - ca);
    vec3 hj = hash3(ivec3(i, 11, 3), sd) - 0.5;
    c = normalize(c + hj * 0.16);
    float dd = dot(q - c, q - c);
    if (dd < best) { best = dd; bestC = c; bestI = i; }
  }
  float clusterD = sqrt(max(best, 0.0));

  // Per-cluster character: a few big clusters, mostly small; one hue with only a slight shift; some elongated.
  vec3 hc = hash3(ivec3(bestI, 7, 5), sd + 5u);
  float big = smoothstep(0.72, 0.97, hc.y);
  float hs = hc.x;
  vec3 base = mix($brineA, $brineB, 0.20 + 0.60 * hs);
  base = mix(base, $brineC, 0.30 * smoothstep(0.45, 0.95, hs));
  if (hs > 0.95) base = mix(base, $brineD, 0.50);
  base *= 0.92 + 0.12 * hc.y;

  float clusterR = mix(0.18, 0.26, big) * (0.92 + 0.08 * hc.z);

  // Local drainage frame at the cluster, stretched for elongated pools.
  vec3 rel = q - bestC;
  vec3 relT = rel - bestC * dot(rel, bestC);
  vec3 fT = flow - bestC * dot(flow, bestC);
  fT = length(fT) > 1e-4 ? normalize(fT) : normalize(cross(vec3(0.0, 1.0, 0.0), bestC) + vec3(1e-4));
  vec3 side = cross(bestC, fT);
  float elong = 1.0 + 1.5 * smoothstep(0.30, 0.85, hc.z);
  float along = dot(relT, fT);
  float across = dot(relT, side);

  // A broad noise field gives many ragged pools of mixed sizes; the core bias guarantees one pool per cluster.
  float poolFreq = mix(11.0, 7.0, big);
  vec3 qn = normalize(bestC + fT * (along / elong) + side * across);
  float nf = tfbm(qn, poolFreq, 4, 0.55, sd + 3u);
  float clusterMask = 1.0 - smoothstep(clusterR * 0.55, clusterR, clusterD + nf * 0.03);
  float coreD = length(vec2(along / elong, across));
  float coreR = mix(0.055, 0.14, big) * (0.85 + 0.30 * hc.z);
  coreR = min(coreR, clusterR * 0.78 / max(elong, 1.0));   // keep the stretched core inside its cluster
  float coreBias = (1.0 - smoothstep(0.0, coreR, coreD)) * (1.8 + 0.4 * big);
  float thr = mix(0.44, 0.30, big) + 0.06 * (hs - 0.5);
  float field = nf + coreBias;

  // Screen-space widths of the water and crust transitions.
  float soft = min(0.06 + fp * 30.0, 0.22);
  float band = 0.16 + soft;

  float water = smoothstep(thr, thr + soft, field) * clusterMask * fade;
  float crust = smoothstep(thr - band, thr - soft, field)
              * (1.0 - smoothstep(thr - soft, thr + soft, field))
              * clusterMask * fade;
  float grain = 0.80 + 0.20 * tfbm(p, 10.0 * freq, 2, 0.5, sd + 11u)
              * (1.0 - smoothstep(0.12, 0.30, fp * 12.0 * freq));
  crust *= grain;
  s.albedo = mix(s.albedo, mix($rim, base, 0.22), crust * 0.80 * wet);

  // Brine: a pale shallow margin and a darker centre, in the cluster's hue.
  float depth = smoothstep(thr, thr + 0.45, field);
  vec3 waterCol = mix(mix(base, $rim, 0.30), base * 0.55, depth);
  s.albedo = mix(s.albedo, waterCol, water * 0.97 * wet);
  s.roughness = mix(s.roughness, 0.26, water * 0.8 * wet);

  // A pale encrusted shallow band inside the waterline.
  float inner = smoothstep(thr, thr + 0.08, field) * (1.0 - smoothstep(thr + 0.08, thr + 0.22, field))
              * clusterMask * fade;
  s.albedo = mix(s.albedo, mix($rim, base, 0.28), inner * 0.40 * wet);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean || $strength <= 0.0) return;
  float low = 1.0 - smoothstep(0.0, 0.4, c.h);
  float flatness = 1.0 - smoothstep(0.08, 0.26, c.slope);
  float basin = saturate(c.t.salt * 1.05 + c.playa * 0.9 + low * 0.45) * flatness;
  float field = tfbm(c.p, 2.6, 3, 0.55, $seed + 5u);
  // marbled crust: blush, cream and grey-brown washes give the white pans depth
  float wash = smoothstep(-0.25, 0.3, tfbm(c.p, 6.0, 4, 0.55, $seed + 9u));
  s.albedo = mix(s.albedo, s.albedo * mix(vec3(0.80, 0.70, 0.60), vec3(1.02, 0.86, 0.84), wash), 0.5 * smoothstep(-0.05, 0.3, -field));
  if (basin <= 0.01) return;
  // The fixed cluster set guarantees the pools; the broad field only varies how wet they read.  No threshold can
  // remove the feature from a seed.
  float wet = clamp(smoothstep(0.0, 0.18, basin) * (0.78 + 0.22 * smoothstep(-0.35, 0.25, field)) * $strength, 0.0, 1.0);
  float detail = clamp($freq, 0.8, 3.0);
  vec3 wdir = normalize(c.wind + vec3(1e-4));
  float fl = length(c.grad);
  vec3 gdir = fl > 1e-5 ? c.grad / fl : wdir;
  vec3 flow = normalize(mix(wdir, gdir, smoothstep(0.0, 0.02, fl)));
  $ponds(s, c.p, c.footprint, detail, wet, flow, $seed + 13u);
}
`,
  });
})();
