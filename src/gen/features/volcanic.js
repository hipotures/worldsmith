// src/gen/features/volcanic.js — surface details for the volcanic / exotic terrestrial team.
// All globals are prefixed by the instance prefix; every small detail is band-limited against c.footprint.
// Contract: docs/FEATURES.md §3. No clouds, no shared engine files, no finalizers.
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen.terrain = WS.gen.terrain || {};
  const T = WS.gen.terrain;
  const hex = WS.core.color.hex;
  const vec = (v, fallback) => (Array.isArray(v) ? v : hex(v || fallback));

  // ---------------------------------------------------------------- incandescent depth (lava + molten)
  // The core lava baker supplies the hot mask (t.heat). This plugin gives it temperature structure:
  // bright cores, cooling red margins, dark crust, hairline cracks in young rock and rare eruption spots.
  // On molten worlds it also cuts discrete dark rafts out of the magma sea.
  T.feature('volcanicGlow', {
    description: 'Layered incandescence with cooling margins, young-crust hairlines and crust rafts.',
    params: {
      hot: '#FF6A18', core: '#FFD898', cool: '#861A08',
      raft: 0, raftFreq: 8, crack: 0.6, crackFreq: 24, spots: 0.4,
      glow: 1, dark: 0.8, temp: 1,
    },
    uniforms(spec, rng, p) {
      const lava = (spec.terrain && spec.terrain.lava) || {};
      const surface = spec.surface || {};
      const ref = Number.isFinite(surface.lavaGlowRef) && surface.lavaGlowRef > 0 ? surface.lavaGlowRef : 1;
      const temperature = Number.isFinite(lava.temperature) ? lava.temperature : 1;
      return {
        hot: vec(p.hot, '#FF6A18'), core: vec(p.core, '#FFD898'), cool: vec(p.cool, '#861A08'),
        raft: p.raft, raftFreq: p.raftFreq, crack: p.crack, crackFreq: p.crackFreq,
        spots: p.spots, glow: p.glow, dark: p.dark,
        lavaGlow: (Number.isFinite(surface.lavaGlow) ? surface.lavaGlow : ref) / ref,
        temp: p.temp * Math.max(0.55, Math.min(1.35, temperature)),
      };
    },
    glsl: `
uniform vec3 $hot, $core, $cool;
uniform float $raft, $raftFreq, $crack, $crackFreq, $spots, $glow, $dark, $temp, $lavaGlow;
// Broad, band-limited cooling field: slow enough to read from orbit, no fine noise.
float $cooling(vec3 p) { return 0.5 + 0.5 * tfbm(p, 4.0, 3, 0.55, $seed); }
struct $Cell { float edge; float f1; float id; float id2; };
// One 3x3x3 Voronoi neighbourhood, returning F2-F1 (the distance to the nearest cell edge,
// in radians) instead of a border flag. F2-F1 grows away from edges, so a cell cannot fill.
$Cell $cells(vec3 p, float freq, uint s, float jitter) {
  vec3 x = p * freq, ip0 = floor(x), f = x - ip0; ivec3 ip = ivec3(ip0);
  ivec3 mg = ivec3(0), mg2 = ivec3(0);
  float md = 64.0, md2 = 64.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 g = ivec3(i, j, k);
    vec3 r = vec3(g) + 0.5 + (hash3(ip + g, s) - 0.5) * jitter - f;
    float d = dot(r, r);
    if (d < md) { md2 = md; mg2 = mg; md = d; mg = g; }
    else if (d < md2) { md2 = d; mg2 = g; }
  }
  return $Cell((sqrt(md2) - sqrt(md)) / freq, sqrt(md) / freq, hash1(ip + mg, s), hash1(ip + mg2, s));
}
struct $Field { vec3 dir; float a; float b; float c; };
// One noise sample set is reused for the domain warp, the regional density mask, the fragment
// threshold and the per-segment width. No extra noise fields are sampled downstream.
$Field $field(vec3 p, float freq, uint s) {
  vec3 east, north; tangentFrame(p, east, north);
  float a = tfbm(p, 3.0, 3, 0.55, s);
  float b = tfbm(p.yzx, 6.4, 3, 0.50, s + 3u);
  float c = tfbm(p, 18.0, 3, 0.50, s + 7u);
  vec3 d = (east * (a + c * 0.55) + north * (b + c * 0.35)) / max(freq, 1.0);
  return $Field(d, a, b, c);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float cool = $cooling(c.p);
  float t = saturate(saturate(c.t.heat) * mix(0.66, 1.28, cool) * $temp);
  // Fresh basalt stays genuinely dark; only the thin margins pick up a warm stain.
  float cold = 1.0 - smoothstep(0.08, 0.34, t);
  s.albedo *= mix(1.0, mix(0.34, 0.70, cool), cold * $dark);
  float margin = smoothstep(0.02, 0.16, t) * (1.0 - smoothstep(0.44, 0.86, t));
  s.albedo = mix(s.albedo, $cool * 0.5 + s.albedo * 0.5, margin * 0.7);
  // Blackbody-like ramp: cooling red -> orange -> near-white cores, never a flat wash.
  vec3 col = mix($cool, $hot, smoothstep(0.12, 0.52, t));
  col = mix(col, $core, smoothstep(0.52, 0.88, t));
  float live = smoothstep(0.04, 0.38, t);
  s.emissive = mix(s.emissive, col * $glow * $lavaGlow, live);
  s.emissive += $cool * margin * 0.22 * $glow * $lavaGlow;
  // Molten crust rafts: irregular, soft-edged dark islands with incandescent seams.
  float fadeR = 1.0 - smoothstep(0.25, 0.6, c.footprint * $raftFreq);
  if ($raft > 0.001 && fadeR > 0.001) {
    Voro v = voronoiSphere(c.p, $raftFreq, $seed + 17u, 0.9);
    float rad = (0.18 + 0.22 * v.id) / $raftFreq;
    float inside = 1.0 - smoothstep(rad * 0.68, rad * 1.18, v.f1);
    float raft = inside * smoothstep(0.14, 0.58, v.id2) * $raft * fadeR;
    s.emissive *= 1.0 - raft * 0.97;
    s.albedo = mix(s.albedo, s.albedo * 0.30 + $cool * 0.05, raft * 0.9);
    float seam = lineCoverage(v.border, 0.0020, c.footprint) * smoothstep(0.16, 0.56, v.id) * $raft * fadeR;
    s.emissive += $hot * seam * 0.55 * $lavaGlow;
    s.albedo = mix(s.albedo, $hot * 0.28, seam * 0.55);
    float halo = smoothstep(rad * 1.05, rad * 1.28, v.f1) * (1.0 - smoothstep(rad * 1.28, rad * 1.55, v.f1)) * smoothstep(0.14, 0.58, v.id2) * $raft * fadeR;
    s.emissive += $cool * halo * 0.5 * $lavaGlow;
  }
  // Young crust hairlines and a handful of eruption spots, reused from the same cell set.
  float fadeC = 1.0 - smoothstep(0.25, 0.6, c.footprint * $crackFreq);
  if ($crack > 0.001 && fadeC > 0.001) {
    $Field fld = $field(c.p, $crackFreq, $seed + 41u);
    vec3 q = normalize(c.p + fld.dir * 0.75);
    $Cell hi = $cells(q, $crackFreq, $seed + 41u, 0.95);
    float crust = 1.0 - smoothstep(0.38, 0.82, t);
    float young = crust * mix(0.35, 1.0, smoothstep(0.08, 0.45, c.t.volcanic));
    // Cracks widen and brighten as they approach the lava, so the field joins the seas.
    float shore = smoothstep(0.22, 0.50, t) * (1.0 - smoothstep(0.86, 1.0, t));
    // Signed noise: broad provinces fade in and out; gaps keep the edges broken.
    float density = smoothstep(-0.30, 0.48, fld.a * 0.7 + fld.b * 0.3);
    float split = smoothstep(-0.22, 0.32, fld.c);
    float widthMod = mix(0.75, 1.45, smoothstep(-0.40, 0.40, fld.b));
    float hiDist = 0.5 * hi.edge;
    float hiCore = smoothstep(0.02, 0.12, hi.f1 * $crackFreq);
    // Old tier: the zero contour of the mid/low-frequency noise, not a second Voronoi set. It is
    // organic and low-frequency, so it crosses and breaks the cell edges instead of echoing them.
    float oldDist = abs(fld.b) * 0.14;
    float oldW = (0.0014 + 0.0014 * (0.5 + 0.5 * fld.b)) * mix(0.80, 1.25, density);
    float nearOld = 1.0 - smoothstep(0.0, 0.050, oldDist);
    float hiPick = fract((hi.id + hi.id2) * 43.73 + 0.37);
    float hiAge = fract((hi.id + hi.id2) * 91.17 + 0.11);
    float oldPick = smoothstep(-0.40, 0.40, fld.a);
    float wHi = (0.0012 + 0.0013 * hiAge) * widthMod * (1.0 + 0.35 * shore);
    // Broad old scars: dim but persistent, with a soft halo so they read at night from orbit.
    float oldMask = oldPick * smoothstep(-0.05, 0.45, density) * split * crust;
    float oldLine = lineCoverage(oldDist, oldW, c.footprint) * oldMask;
    float oldHalo = lineCoverage(oldDist, oldW * 3.0, c.footprint) * oldMask;
    // Mid-generation network: the main field, broken into irregular runs of varying width.
    float midMask = smoothstep(0.20, 0.56, hiPick) * hiCore * split
                  * smoothstep(0.05, 0.55, density) * young;
    float midLine = lineCoverage(hiDist, wHi, c.footprint) * midMask;
    float midHalo = lineCoverage(hiDist, wHi * 3.0, c.footprint) * midMask;
    // Sparse fresh breaks, biased near old scars so they read as branches off the main cracks.
    float youngGate = smoothstep(0.60, 0.88, hiAge) * (0.35 + 0.65 * nearOld)
                    * smoothstep(0.20, 0.65, density);
    float youngLine = lineCoverage(hiDist, wHi * 1.25, c.footprint) * hiCore * split * youngGate * young;
    // A short splay peeled off a primary edge; the noise offset makes it merge and split again.
    float off = wHi * (1.2 + 1.8 * (0.5 + 0.5 * fld.b));
    float branchLine = lineCoverage(abs(hiDist - off), wHi * 0.85, c.footprint)
                     * hiCore * split * young * nearOld * smoothstep(0.25, 0.60, density)
                     * smoothstep(0.35, 0.75, hiAge);
    float gain = fadeC * $crack;
    oldLine *= gain; oldHalo *= gain; midLine *= gain; midHalo *= gain;
    youngLine *= gain; branchLine *= gain;
    vec3 oldCol = mix($cool * 1.10, $hot * 0.55, 0.32);
    vec3 midCol = mix($cool * 1.25, $hot, smoothstep(0.15, 0.75, hiAge));
    midCol = mix(midCol, $core, smoothstep(0.85, 0.98, hiAge) * 0.45);
    vec3 youngCol = mix($hot, $core, smoothstep(0.60, 0.95, hiAge));
    float feed = 0.85 + 0.45 * shore;
    s.emissive += oldCol * (oldLine * 0.90 + oldHalo * 0.20) * $lavaGlow;
    s.emissive += midCol * (midLine * (0.55 + 0.55 * hiAge) * 1.55 + midHalo * 0.22) * feed * $lavaGlow;
    s.emissive += youngCol * youngLine * 2.10 * feed * $lavaGlow;
    s.emissive += midCol * branchLine * 0.90 * feed * $lavaGlow;
    s.albedo = mix(s.albedo, oldCol * 0.42, oldLine * 0.40);
    s.albedo = mix(s.albedo, midCol * 0.34, (midLine + branchLine) * 0.50);
    s.albedo = mix(s.albedo, youngCol * 0.32, youngLine * 0.55);
    float spot = (1.0 - smoothstep(0.08, 0.30, hi.f1 * $crackFreq)) * step(0.975, hi.id) * fadeC * $spots;
    s.emissive += mix($hot, $core, spot) * spot * 1.4 * $lavaGlow;
  }
}
`,
  });

  // ---------------------------------------------------------------- ash ember fissures
  // Thin glowing fissures, restricted to a few broad hot provinces. Warm lines by day, clear at night.
  T.feature('emberFissures', {
    description: 'Sparse band-limited ember fissures and hot spots in hot ash provinces.',
    params: { ember: '#FF5A1A', freq: 26, density: 0.55, glow: 1 },
    uniforms(spec, rng, p) {
      const surface = spec.surface || {};
      const ref = Number.isFinite(surface.lavaGlowRef) && surface.lavaGlowRef > 0 ? surface.lavaGlowRef : 1;
      const glow = (Number.isFinite(surface.lavaGlow) ? surface.lavaGlow : ref) / ref;
      return {
        ember: vec(p.ember, '#FF5A1A'), freq: p.freq, density: p.density, glow: p.glow * glow,
      };
    },
    glsl: `
uniform vec3 $ember;
uniform float $freq, $density, $glow;
float $province(vec3 p) { return 0.5 + 0.5 * tfbm(p, 2.6, 3, 0.5, $seed); }
struct $Field { float a; float b; float c; };
// Long, low-frequency fracture contours (a), a finer branch family (b), and a hot-spot/break
// signal (c). No Voronoi is needed, so the fracture field stays cheap to sample.
$Field $field(vec3 p, uint s) {
  float a = tfbm(p, 3.4, 3, 0.55, s);
  float b = tfbm(p.zxy, 7.0, 3, 0.50, s + 5u);
  float c = tfbm(p, 20.0, 3, 0.50, s + 11u);
  return $Field(a, b, c);
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float province = smoothstep(0.38, 0.72, $province(c.p));
  if (province <= 0.001) return;
  // Broad warm staining marks the hot province even between individual fissures.
  s.albedo = mix(s.albedo, $ember * 0.14 + s.albedo * 0.86, province * 0.4);
  float fade = 1.0 - smoothstep(0.25, 0.6, c.footprint * $freq);
  if (fade <= 0.001) return;
  $Field fld = $field(c.p, $seed + 23u);
  // Signed noise: patch density, fracture gaps, width and hot spots.
  float density = smoothstep(-0.28, 0.50, fld.a * 0.65 + fld.b * 0.35);
  float split = smoothstep(-0.40, 0.28, fld.b);
  float widthMod = mix(0.75, 1.30, smoothstep(-0.40, 0.40, fld.b));
  float gate = province * mix(0.15, 1.0, density) * fade * $density;
  // Long main fractures: a single low-frequency contour family, so lines run far and curve.
  float mainDist = abs(fld.a) * 0.24;
  float mainW = (0.0013 + 0.0010 * (0.5 + 0.5 * fld.b)) * widthMod * mix(0.80, 1.10, province);
  float mainLine = lineCoverage(mainDist, mainW, c.footprint) * split * gate;
  float mainHalo = lineCoverage(mainDist, mainW * 3.2, c.footprint) * split * gate;
  // Sparser secondary contours near the main fractures read as branches, not a cell network.
  float secDist = abs(fld.b) * 0.13;
  float nearMain = 1.0 - smoothstep(0.0, 0.075, mainDist);
  float secMask = smoothstep(-0.25, 0.35, fld.a) * split * gate * nearMain;
  float secLine = lineCoverage(secDist, 0.0010 * widthMod, c.footprint) * secMask;
  float secHalo = lineCoverage(secDist, 0.0030 * widthMod, c.footprint) * secMask;
  // Rare hot beads along the fracture: bright young breaks in an otherwise cooling scar.
  float hot = smoothstep(0.40, 0.82, fld.c);
  float young = smoothstep(0.15, 0.65, fld.c);
  vec3 oldCol = mix($ember * 0.32, vec3(0.10, 0.035, 0.022), 0.50);
  vec3 midCol = mix($ember * 0.65, $ember, smoothstep(0.20, 0.85, fld.b));
  vec3 hotCol = mix($ember, $ember * 1.25, hot);
  s.albedo = mix(s.albedo, midCol * 0.50, saturate(mainLine) * 0.55);
  s.albedo = mix(s.albedo, oldCol * 0.50, saturate(secLine) * 0.50);
  s.albedo = mix(s.albedo, hotCol * 0.55, saturate(mainLine * hot) * 0.35);
  s.emissive += midCol * (mainLine * 0.90 + mainHalo * 0.20) * $glow;
  s.emissive += oldCol * (secLine * 0.70 + secHalo * 0.14) * $glow * 0.9;
  s.emissive += hotCol * mainLine * (hot * 0.90 + young * 0.35) * $glow;
  s.emissive += hotCol * mainHalo * hot * 0.35 * $glow;
  s.lights += midCol * (mainLine * 0.80 + mainHalo * 0.17) * $glow;
  s.lights += oldCol * (secLine * 0.60 + secHalo * 0.12) * $glow * 0.9;
  s.lights += hotCol * mainLine * hot * 0.90 * $glow;
}
`,
  });

  // ---------------------------------------------------------------- facet glints (carbon + crystalline)
  // Facet brightness follows the local terrain slope/aspect and a per-cell tilt: there is no view vector in
  // the surface hook, so the mirror-like variation is baked into albedo / metal / roughness instead.
  T.feature('facetGlints', {
    description: 'Clustered mirror facets with lighter edges and a very sparse dim sparkle.',
    params: {
      facet: '#DDEBFF', edge: '#FFFFFF', density: 0.3, freq: 44,
      sparkle: 0.14, seaRough: 0.7, metal: 0.85, mixBase: 0.3,
    },
    uniforms(spec, rng, p) {
      return {
        facet: vec(p.facet, '#DDEBFF'), edge: vec(p.edge, '#FFFFFF'),
        density: p.density, freq: p.freq, sparkle: p.sparkle,
        seaRough: p.seaRough, metal: p.metal, mixBase: p.mixBase,
      };
    },
    glsl: `
uniform vec3 $facet, $edge;
uniform float $density, $freq, $sparkle, $seaRough, $metal, $mixBase;
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) { s.roughness = max(s.roughness, $seaRough); return; }
  float fade = 1.0 - smoothstep(0.25, 0.6, c.footprint * $freq);
  if (fade <= 0.001) return;
  float field = 0.5 + 0.5 * tfbm(c.p, 3.0, 3, 0.5, $seed);
  float cluster = smoothstep(0.44, 0.62, field);
  if (cluster <= 0.001) return;
  Voro v = voronoiSphere(c.p, $freq, $seed + 31u, 0.75);
  float pick = smoothstep(1.0 - $density, 1.0 - $density + 0.22, v.id);
  if (pick <= 0.001) return;
  float r = v.f1 * $freq;
  float core = 1.0 - smoothstep(0.16, 0.34, r);
  float rim = smoothstep(0.22, 0.30, r) * (1.0 - smoothstep(0.34, 0.44, r));
  float tilt = saturate(0.5 + 0.5 * (c.slope * 0.45 * cos(v.id * 6.28318) + c.aspect * 0.35 * sin(v.id2 * 6.28318)));
  float bright = 0.8 + 0.7 * tilt;
  vec3 tint = mix($facet, s.albedo * 1.7, $mixBase);
  float k = core * pick * cluster * fade;
  s.albedo = mix(s.albedo, mix(tint * bright, $edge, rim * 0.7), k);
  s.roughness = mix(s.roughness, 0.06, k);
  s.metal = mix(s.metal, $metal, k);
  float sp = step(0.96, v.id) * core * cluster * fade * $sparkle;
  s.emissive += $facet * sp * 0.45;
}
`,
  });

  // ---------------------------------------------------------------- brimstone rings (sulfuric)
  // Soft red-vitriol annuli on young volcanic ground; complements the palettes, no hard decals.
  T.feature('brimstoneRings', {
    description: 'Iron-red fumarole ring deposits around sparse volcanic centres.',
    params: { ring: '#B82E18', light: '#D45220', freq: 11, density: 0.38, width: 0.022 },
    uniforms(spec, rng, p) {
      return {
        ring: vec(p.ring, '#B82E18'), light: vec(p.light, '#D45220'),
        freq: p.freq, density: p.density, width: p.width,
      };
    },
    glsl: `
uniform vec3 $ring, $light;
uniform float $freq, $density, $width;
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float fade = 1.0 - smoothstep(0.25, 0.6, c.footprint * $freq);
  if (fade <= 0.001) return;
  float field = smoothstep(0.50, 0.68, 0.5 + 0.5 * tfbm(c.p, 3.0, 3, 0.5, $seed));
  float young = max(max(smoothstep(0.18, 0.58, c.t.volcanic), smoothstep(0.25, 0.70, c.t.ejecta) * 0.7), field * 0.7);
  if (young <= 0.001) return;
  Voro v = voronoiSphere(c.p, $freq, $seed + 53u, 0.85);
  float pick = smoothstep(1.0 - $density, 1.0 - $density + 0.2, v.id2);
  if (pick <= 0.001) return;
  float rr = v.f1 * $freq;
  float lo = max(0.06, 0.24 - $width);
  float ring = smoothstep(lo, 0.24, rr) * (1.0 - smoothstep(0.24 + $width * 0.5, 0.24 + $width * 1.6, rr));
  float floorMask = 1.0 - smoothstep(0.02, 0.16, rr);
  float k = ring * pick * young * fade;
  s.albedo = mix(s.albedo, $ring * (0.75 + 0.35 * v.id), k);
  s.albedo = mix(s.albedo, $light * 0.7, floorMask * pick * young * fade * 0.55);
  s.roughness = mix(s.roughness, 0.86, k * 0.5);
}
`,
  });
})();
