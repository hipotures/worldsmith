// Geological and ecological provinces: broad, irregular regions that tint land toward other soils and rocks and mottle
// its value, so a world has depth instead of one flat paint per material. Added by src/gen/palettes.js.
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen.terrain.feature('provinces', {
    description: 'Broad provinces of other soils and rocks that give the land colour depth.',
    params: { strength: 0.45, scale: null, a: null, b: null, c: null },
    uniforms(spec, rng, p) {
      const hex = WS.core.color.hex;
      return {
        strength: p.strength, scale: p.scale || rng.range(1.5, 2.8),
        a: p.a || hex('#7f4f34'), b: p.b || hex('#6e6a3c'), c: p.c || hex('#3a342e'),
      };
    },
    glsl: `
uniform float $strength, $scale;
uniform vec3 $a, $b, $c;
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean || $strength <= 0.0) return;
  vec3 q = c.p * $scale;
  vec3 w = vec3(fbm(q * 1.4 + 11.3, 3, 0.5, $seed), fbm(q * 1.4 + 37.1, 3, 0.5, $seed + 1u), fbm(q * 1.4 + 71.7, 3, 0.5, $seed + 2u));
  float f1 = fbm(q + w * 1.2, 5, 0.55, $seed + 3u);
  float f2 = fbm(q * 1.9 - w, 5, 0.55, $seed + 4u);
  float f3 = fbm(q * 4.6 + w * 0.7, 4, 0.6, $seed + 5u);
  float wa = smoothstep(0.03, 0.26, f1);
  float wb = smoothstep(0.03, 0.26, f2) * (1.0 - wa);
  float wc = smoothstep(0.06, 0.3, -f1) * (1.0 - wb);
  float L = max(luma(s.albedo), 1e-4);
  vec3 t = s.albedo;
  t = mix(t, $a * (L / max(luma($a), 1e-4)), wa);                       // hue shifts that keep the brightness
  t = mix(t, $b * (L / max(luma($b), 1e-4)), wb);
  t = mix(t, mix($c * (L / max(luma($c), 1e-4)), $c, 0.45), wc);        // darker, older ground
  t *= 1.0 + 0.34 * clamp(f3, -0.45, 0.45) + 0.16 * clamp(f2, -0.45, 0.45);
  float k = $strength * (1.0 - s.water) * (1.0 - 0.92 * s.ice) * mix(1.0, 0.6, s.mask);
  s.albedo = mix(s.albedo, t, saturate(k));
}
`,
  });
})();
