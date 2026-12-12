// A world-spanning city without a grid: dense fractal districts over all land, branching arterials that follow noise
// rather than a lattice, brighter shores, and a mottled built-up surface by day.  Enabled by spec.surface.sprawl (0..1).
(function () {
  'use strict';
  const WS = window.WS;

  WS.gen.terrain.feature('sprawl', {
    description: 'Planet-wide urban sprawl: fractal districts and branching arterials, no lattice.',
    params: { density: 1 },
    uniforms(spec, rng, p) {
      const hex = WS.core.color.hex, P = spec.surface?.palette || {};
      return { density: p.density, lamp: spec.surface?.lightColor || hex('#ffb04a'), white: hex('#cfe0ff'), built: P.urban || hex('#8a7a68') };
    },
    glsl: `
uniform float $density;
uniform vec3 $lamp, $white, $built;
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean || s.water > 0.5 || $density <= 0.0) return;
  vec3 w = vec3(fbm(c.p * 3.1 + 7.7, 4, 0.55, $seed), fbm(c.p * 3.1 + 29.3, 4, 0.55, $seed + 1u), fbm(c.p * 3.1 + 53.9, 4, 0.55, $seed + 2u));
  vec3 q = normalize(c.p + w * 0.035);
  float metro = tfbm(q, 6.0, 5, 0.58, $seed + 3u);          // metropolitan regions, hundreds of km across
  float town = tfbm(q, 26.0, 5, 0.62, $seed + 4u);          // districts inside them
  float grain = tfbm(c.p, 150.0, 4, 0.65, $seed + 5u);      // blocks of streets, fading out below the texel size
  float high = smoothstep(0.35, 1.1, c.h);                   // mountains stay darker
  float dens = saturate((0.4 + 1.5 * metro + 0.9 * town + 0.35 * c.coast) * $density) * (1.0 - 0.75 * high);
  // parks, reservoirs and empty ground break the glow into districts
  float open = smoothstep(-0.2, 0.04, tfbm(q + w * 0.05, 11.0, 5, 0.6, $seed + 8u));
  dens *= mix(0.22, 1.0, open);
  // arterials run along the zero lines of warped noise, so they branch and curve like grown roads
  float a = tfbm(q + w * 0.03, 15.0, 4, 0.55, $seed + 6u), b = tfbm(q - w * 0.04, 44.0, 4, 0.55, $seed + 7u);
  float road = (1.0 - smoothstep(0.003, 0.018, abs(a))) * smoothstep(0.1, 0.55, dens) + 0.6 * (1.0 - smoothstep(0.003, 0.022, abs(b))) * dens * dens;
  float core = smoothstep(0.16, 0.38, metro + 0.6 * town);
  float spark = smoothstep(0.04, 0.36, grain), glint = smoothstep(0.12, 0.34, tfbm(c.p, 330.0, 3, 0.7, $seed + 9u));
  // towns as points of light, of very unequal size; below the texel size they fade into their average
  float fade = 1.0 - smoothstep(0.18, 0.45, uFootprint * 110.0);
  vec4 cell = worley(c.p * 110.0 + w * 2.0, $seed + 10u, 1.0);
  float town1 = (1.0 - smoothstep(0.08, 0.16 + 0.42 * cell.z * cell.z, cell.x)) * step(cell.w, 0.15 + 0.8 * dens);
  float points = mix(0.16 * dens, town1, fade);
  float lit = dens * dens * (0.012 + 0.09 * spark + 0.1 * glint + 0.1 * core * core) + points * dens * 0.75 + road * (0.03 + 0.24 * dens);
  vec3 tint = mix($lamp, $white, saturate(core * smoothstep(0.14, 0.32, grain)) * 0.7);
  s.lights = max(s.lights, tint * saturate(lit));
  // by day: pale and dark roofs at block scale, darker corridors
  vec3 roof = mix($built, vec3(luma($built)), 0.55) * clamp(1.0 + 1.2 * grain + 0.7 * (glint - 0.35) + 0.3 * town, 0.45, 1.75);
  roof *= 1.0 - 0.35 * saturate(road);
  s.albedo = mix(s.albedo, roof, saturate(dens * 1.35) * (1.0 - s.ice));
  s.mask *= 1.0 - dens;
}
`,
  });

  WS.gen.finalizer((spec) => {
    const density = spec.surface?.sprawl;
    if (spec.family !== 'terrestrial' || !(density > 0) || !spec.terrain) return;
    const list = (spec.terrain.features || []).filter((f) => (f.name || f) !== 'sprawl');
    list.push({ name: 'sprawl', density });
    spec.terrain.features = list;
  });
})();
