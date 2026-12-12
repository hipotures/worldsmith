// Mosaic ground for icy and rocky-ice bodies: colour provinces whose margins feather at every scale, families of fine
// curved fractures, and small stains.  Enabled by spec.surface.mosaic:
//   { colors: [base, second, dark, accent], paint: { base, second, dark, accent } (picked colours, which win over the
//     list), second, dark, accent (share of the ground, 0..1),
//     scale, warp, streak (elongation of the provinces), soft (edge width), filigree, grain, flecks,
//     mottle (small patches of the other colours inside each province), keep (how much of the base ground's craters and
//     rays shows through), pits (0..1, small craters),
//     lean [x, y, z] + leanBy (the dark ground gathers toward this side; the seed turns it a little),
//     streakAxis [x, y, z], branch (thin tendrils of dark ground),
//     fractures (0..1), fractureColor, fractureStrength, fractureWidth, fractureLength, groove, doubled (share of
//     fractures with a fainter companion alongside), dense (0..1, a second set of the same families elsewhere),
//     glow (0..4), glowColor, glowShare (molten ground seen day and night) }
(function () {
  'use strict';
  const WS = window.WS;
  const ARCS = 128;
  const SPREAD = 0.17;   // standard deviation of the province fields: turns a share of ground into a threshold

  const colour = (v, fallback) => (Array.isArray(v) ? v.slice(0, 3) : WS.core.color.hex(/^#[0-9a-f]{6}$/i.test(v) ? v : fallback));
  const num = (v, d, lo, hi) => (v !== null && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);

  /** the threshold that leaves about `share` of a normally distributed field above it */
  function threshold(share) {
    const c = Math.min(0.998, Math.max(0.002, share));
    const t = Math.sqrt(-2 * Math.log(Math.min(c, 1 - c)));
    const z = t - (2.30753 + 0.27061 * t) / (1 + 0.99229 * t + 0.04481 * t * t);
    return (c < 0.5 ? z : -z) * SPREAD;
  }

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const mix = (a, b, t) => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];
  const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  // Fractures come in families: neighbours with about the same heading, so they cluster and cross like real lineae
  // instead of covering the globe evenly.  Each is a piece of a small circle (so it curves) that tapers to its tips.
  // They travel as an ARCS x 3 float texture (row 0 the circle, row 1 the middle and half length, row 2 width and twin):
  // 384 vec4 uniforms would be far past the 224 that WebGL2 promises a fragment shader.
  function fractures(rng, p) {
    const data = new Float32Array(ARCS * 3 * 4);
    const axis = data.subarray(0, ARCS * 4), centre = data.subarray(ARCS * 4, ARCS * 8), shape = data.subarray(ARCS * 8);
    const count = Math.round(ARCS * num(p.fractures, 0, 0, 1));
    const length = num(p.fractureLength, 1, 0.2, 2.5), width = num(p.fractureWidth, 1, 0.2, 4);
    let family = null, left = 0;
    for (let i = 0; i < count; i++) {
      if (left <= 0) {
        family = { at: rng.unitVector(), heading: rng.range(0, Math.PI * 2), spread: rng.range(0.18, 0.62) };
        left = rng.int(2, 10);
      }
      left--;
      const c = unit(mix(family.at, rng.unitVector(), family.spread));
      const east = unit(cross(Math.abs(c[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], c)), north = cross(c, east);
      const h = family.heading + rng.range(-0.28, 0.28);
      const along = unit(mix(mix([0, 0, 0], east, Math.cos(h)), north, Math.sin(h)));
      const a = unit(mix(unit(cross(c, along)), c, rng.range(-0.55, 0.55)));
      const long = rng.next();
      const halfLength = Math.min(1.4, length * (0.07 + 0.75 * long * long));
      const w = rng.next();
      axis.set([...a, dot(c, a)], i * 4);
      centre.set([...c, Math.cos(halfLength)], i * 4);
      const half = width * (0.0021 + 0.0044 * w * w);
      const twin = rng.next() < num(p.doubled, 0.3, 0, 1) ? half * rng.range(2.6, 5.5) * (rng.next() < 0.5 ? -1 : 1) : 0;
      shape.set([half, rng.range(0.35, 1), twin, 0], i * 4);
    }
    return { count, data };
  }

  WS.gen.terrain.feature('mosaic', {
    description: 'Colour provinces with feathered margins, families of fine fractures and stains, for icy bodies.',
    params: {},
    uniforms(spec, hookRng, p, bake) {
      // its own stream, so the elevation and surface stages draw the same fractures
      const rng = WS.core.rng.create(spec.noiseSeed >>> 0).fork('mosaic');
      const arcs = fractures(rng.fork('fractures'), p), glu = bake?.baker?.glu;
      const listed = Array.isArray(p.colors) ? p.colors : [];
      // colours picked in the Tune panel (paint) win over the list the type or its colour variant gave
      const paint = p.paint && typeof p.paint === 'object' ? p.paint : {};
      const colors = ['base', 'second', 'dark', 'accent'].map((k, i) => paint[k] ?? listed[i]);
      const ground = WS.gen.terrain.defaultPalette().regolith;
      const ref = spec.surface?.palette?.regolith || ground;
      // a direction given by the style, turned a little by the seed; without one the seed chooses freely
      const toward = (v, spread, label) => {
        const r = rng.fork(label);
        return Array.isArray(v) ? unit(mix(unit(v), r.unitVector(), spread)) : r.unitVector();
      };
      return Object.assign({
        base: colour(colors[0], '#c8c0b8'), second: colour(colors[1], '#968c86'), dark: colour(colors[2], '#4a4440'), accent: colour(colors[3], '#b47a5a'),
        level: [threshold(num(p.second, 0.25, 0, 1)), threshold(num(p.dark, 0.25, 0, 1)), threshold(num(p.accent, 0.05, 0, 1))],
        shape: [num(p.scale, 1.5, 0.4, 6), num(p.warp, 1, 0, 2), num(p.streak, 1.5, 1, 5), num(p.soft, 0.025, 0.004, 0.3)],
        look: [num(p.grain, 0.8, 0, 2), num(p.keep, 0.5, 0, 1), num(p.filigree, 0.6, 0, 2), num(p.flecks, 0.4, 0, 1)],
        axis: toward(p.streakAxis, 0.25, 'axis'), off: rng.fork('offset').unitVector().map((v) => v * 17),
        lean: toward(p.lean, 0.45, 'lean').map((v) => v * num(p.leanBy, 0, -0.6, 0.6)),
        fill: [num(p.mottle, 0.6, 0, 1.5), num(p.pits, 0.4, 0, 1)],
        glow: [num(p.glow, 0, 0, 4), threshold(num(p.glowShare, 0.2, 0, 1)), num(p.branch, 0, 0, 1)],
        glowColor: colour(p.glowColor, '#ff3a12'),
        crackColor: colour(p.fractureColor, '#342a26'),
        crack: [num(p.fractureStrength, 0.85, 0, 1), num(p.groove, 0.6, 0, 3), num(p.dense, 0, 0, 1)],
        ref: 0.2126 * ref[0] + 0.7152 * ref[1] + 0.0722 * ref[2],
        count: arcs.count,
        // the baker disposes the texture after the pass; without WebGL (Node tools) the raw table stands in
        arcs: glu ? glu.texture2D({ width: ARCS, height: 3, format: 'rgba32f', filter: 'nearest', data: arcs.data }) : arcs.data,
      });
    },
    glsl: `
uniform vec3 $base, $second, $dark, $accent, $axis, $off, $crackColor, $level, $lean, $glow, $glowColor;
uniform vec4 $shape, $look;
uniform vec3 $crack;
uniform vec2 $fill;
uniform float $ref;
uniform int $count;
uniform sampler2D $arcs;   // ${ARCS} x 3: circle followed, middle and cosine of the half length, width and twin
// coverage of the fracture network at p
float $cracks(vec3 p, float fp) {
  if ($count <= 0) return 0.0;
  // the ground wanders at three scales, so no fracture runs ruled
  vec3 q = normalize(p + fbmVec(p * 4.3 + $off, 3, $seed + 21u) * 0.055 + fbmVec(p * 17.0, 3, $seed + 22u) * 0.012
    + fbmVec(p * 63.0, 2, $seed + 23u) * 0.0022);
  float cover = 0.0;
  // ragged lips and a broken floor, so a wide fracture never reads as a brush stroke close up
  float jag = tfbm(q + $off.yzx, 120.0, 4, 0.62, $seed + 25u), crumb = tfbm(q, 260.0, 3, 0.65, $seed + 26u);
  for (int i = 0; i < ${ARCS}; i++) {
    if (i >= $count) break;
    vec4 B = texelFetch($arcs, ivec2(i, 1), 0);         // middle of the fracture, cosine of its half length
    vec4 A = texelFetch($arcs, ivec2(i, 0), 0);         // circle it follows
    vec4 S = texelFetch($arcs, ivec2(i, 2), 0);         // half width, strength, offset of a fainter twin
    for (int k = 0; k < 2; k++) {                       // dense ground: the same arcs again, turned a third round
      if (k == 1 && $crack.z <= 0.0) break;
      vec3 at = k == 0 ? q : q.yzx;
      float near = dot(at, B.xyz);
      if (near <= B.w) continue;
      float t = saturate((near - B.w) / max(1.0 - B.w, 1e-5));   // 0 at the tips, 1 in the middle
      float w = S.x * (0.3 + 0.7 * smoothstep(0.0, 0.55, t));
      float off = dot(at, A.xyz) - A.w + jag * w * 1.7;
      float line = lineCoverage(abs(off), w * (1.0 + 0.9 * jag), fp);
      if (S.z != 0.0) line = max(line, 0.55 * lineCoverage(abs(off - S.z), w * 0.6, fp) * smoothstep(0.1, 0.5, t));
      cover = max(cover, line * S.y * smoothstep(0.0, 0.14, t) * (k == 0 ? 1.0 : $crack.z));
    }
  }
  if (cover <= 0.0) return 0.0;
  // stretches fade out and come back
  return saturate(cover * (0.3 + 0.7 * smoothstep(-0.22, 0.12, fbm(q * 11.0, 3, 0.55, $seed + 24u))) * (0.85 + 0.9 * crumb));
}
// small impact pits of very unequal size: x = depth inside the bowl (0..1), y = raised rim (0..1)
vec2 $pits(vec3 p, float fp) {
  vec2 out2 = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    float f = k == 0 ? 17.0 : 43.0;
    float fade = 1.0 - smoothstep(0.12, 0.34, fp * f);
    if (fade <= 0.0) continue;
    vec4 w = worley(p * f + float(k) * 7.7, $seed + 31u + uint(k), 0.95);
    if (w.w > $fill.y * (k == 0 ? 0.5 : 0.75)) continue;
    float radius = 0.1 + 0.36 * w.z * w.z;
    float d = w.x / radius;
    float edge = max(fp * f / radius, 0.08);
    float bowl = (1.0 - smoothstep(0.75 - edge, 0.95 + edge, d)) * (1.0 - 0.45 * d * d);
    float rim = exp(-pow2((d - 1.08) / (0.18 + edge)));   // pow() of a negative base is undefined in GLSL
    out2 = max(out2, vec2(bowl, rim) * fade * (k == 0 ? 1.0 : 0.75));
  }
  return out2;
}
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  if ($crack.y > 0.0) t.h -= $cracks(g.p, g.footprint) * $crack.y * 0.022;
  if ($fill.y > 0.0) { vec2 pit = $pits(g.p, g.footprint); t.h += pit.y * 0.012 - pit.x * 0.026; }
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  vec3 p = c.p;
  float scale = $shape.x, warp = $shape.y, soft = $shape.w;
  // two rounds of broad drift and one of feathering
  vec3 q = p + fbmVec(p * 1.6 + $off, 4, $seed + 1u) * 0.45 * warp;
  q += fbmVec(q * 4.4 + $off.zxy, 4, $seed + 2u) * 0.15 * warp;
  q += fbmVec(q * 14.0, 3, $seed + 3u) * 0.035 * warp;
  vec3 st = q + $axis * dot(q, $axis) * (1.0 / $shape.z - 1.0);    // elongate the provinces along one axis
  float broad = tfbm(st + $off, scale, 8, 0.55, $seed + 4u);
  float mid = tfbm(st + $off.yzx, scale * 2.7, 8, 0.6, $seed + 5u);
  float web = tfbm(st, scale * 9.0, 7, 0.68, $seed + 6u);           // filigree along the margins
  float fine = tfbm(p, 48.0, 5, 0.7, $seed + 7u);
  float patchy = tfbm(st + $off.zyx, scale * 12.0, 6, 0.64, $seed + 11u);   // streaked small patches
  float a = broad + 0.34 * mid + $look.z * 0.34 * web + 0.12 * fine;
  float b = tfbm(st + $off.zxy, scale * 1.25, 8, 0.57, $seed + 8u) + 0.45 * mid + $look.z * 0.46 * web + 0.16 * fine + dot(p, $lean);
  // tendrils reaching out of the dark ground
  if ($glow.z > 0.0) b += $glow.z * 0.55 * (tridged(st + $off.xzy, scale * 5.5, 6, 0.62, $seed + 12u) - 0.5) * smoothstep(-0.3, 0.05, b - $level.y);
  float ac = tfbm(q + $off.yxz, scale * 4.0, 6, 0.6, $seed + 9u) + 0.3 * web + 0.14 * fine;
  float hb = b - $level.y;
  float m2 = smoothstep(-soft * 2.5, soft * 2.5, a - $level.x);
  float md = smoothstep(-soft, soft, hb);
  float halo = smoothstep(-0.17, 0.0, hb + 0.35 * patchy) * (1.0 - md);   // broken fringe around dark ground
  float ma = smoothstep(-soft * 2.0, soft * 2.0, ac - $level.z + 0.1 * smoothstep(-0.2, 0.0, hb) * (1.0 - md));
  vec3 col = mix($base, $second, m2 * (0.75 + 0.25 * smoothstep(-0.15, 0.15, patchy)));
  col = mix(col, mix($second, $dark, 0.4), halo * 0.65);
  col = mix(col, $dark, md * (0.8 + 0.2 * smoothstep(-0.18, 0.12, mid)));
  col = mix(col, $accent, ma * (1.0 - 0.45 * md));
  // each province carries small patches of the others
  col = mix(col, $second, saturate($fill.x * smoothstep(0.1, 0.3, patchy) * (1.0 - md) * (1.0 - 0.5 * m2)));
  col = mix(col, mix($base, $second, 0.5), saturate($fill.x * 0.8 * smoothstep(0.12, 0.32, -patchy + 0.3 * web) * md));
  col = mix(col, $dark, saturate($fill.x * 0.7 * smoothstep(0.2, 0.36, patchy * 0.6 + web * 0.7) * (1.0 - md)));
  col *= 1.0 + $look.x * (0.17 * mid + 0.22 * web + 0.34 * fine);
  // small stains and frost, thickest where provinces meet
  float margin = saturate(1.0 - abs(hb) * 5.0);
  float f = tfbm(q, 80.0, 4, 0.64, $seed + 10u);
  col = mix(col, $dark, $look.w * 0.8 * smoothstep(0.17, 0.3, f + 0.12 * margin));
  col = mix(col, $base * 1.14, $look.w * 0.7 * smoothstep(0.18, 0.33, -f + 0.1 * margin));
  // keep the shading the ground already has: crater floors, rims, ejecta and rays
  col *= mix(1.0, clamp(luma(s.albedo) / max($ref, 0.02), 0.55, 1.65), $look.y);
  if ($fill.y > 0.0) { vec2 pit = $pits(p, c.footprint); col *= 1.0 - 0.46 * pit.x + 0.34 * pit.y; }
  float cr = $cracks(p, c.footprint);
  col = mix(col, $crackColor, cr * $crack.x);
  if ($glow.x > 0.0) {
    // molten ground: ragged fields broken by cooler rafts, brightest along their own seams
    float field = tfbm(q + $off.zzx, scale * 2.6, 8, 0.6, $seed + 13u) + 0.3 * web + 0.1 * fine - $glow.y;
    float hot = smoothstep(-0.02, 0.1, field);
    float seam = 1.0 - smoothstep(0.015, 0.11, abs(tfbm(q, scale * 15.0, 6, 0.62, $seed + 14u)));
    float raft = smoothstep(-0.05, 0.22, patchy);
    float crust = smoothstep(-0.02, 0.07, tfbm(p + $off.zyx, 38.0, 6, 0.64, $seed + 15u));   // cooled plates riding on the melt
    float heat = saturate(hot * (0.2 + 0.8 * seam) * (1.0 - 0.75 * raft) + 0.35 * hot * hot * smoothstep(0.05, 0.25, mid) + 0.5 * cr * hot) * (1.0 - 0.82 * crust);
    col = mix(col, $glowColor * 0.1, hot * 0.55);
    s.emissive += $glowColor * $glow.x * heat * (0.55 + 0.9 * smoothstep(0.0, 0.25, field)) + vec3(0.6, 0.28, 0.05) * $glow.x * heat * heat * smoothstep(0.12, 0.3, field);
  }
  s.albedo = clamp(col, 0.0, 0.95);
}
`,
  });

  WS.gen.finalizer((spec) => {
    const m = spec.surface?.mosaic;
    if (spec.family !== 'terrestrial' || !m || !spec.terrain) return;
    const list = (spec.terrain.features || []).filter((f) => (f.name || f) !== 'mosaic');
    list.push(Object.assign({ name: 'mosaic' }, WS.gen.clone(m)));
    spec.terrain.features = list;
  });
})();
