// Shrouded worlds ('shrouded' family): a planet consumed by extradimensional psionic storms.
//
// Layers, planet radius = 1:
//   scarred crust (r = 1)     glowing fissures and precursor sigils, glimpsed through vortex eyes and thin cloud
//   deep deck  (h < 0.015)    a second, independently swirled charge layer under the storm (parallax)
//   storm deck (h < ~0.065)   towering cloud with spiral vortices and funnel eyes: a ray-marched height-field volume
//                             with relief, self-shadowing, an inner magenta glow, filament veins and lightning in it
//   psionic veil              thin streamers drifting faster than the storm
//   violet haze, auroral curtains, corona streamers, lightning crawling over the cloud tops, tendrils and motes
//   reaching into space, and (some seeds) a rift into elsewhere that drinks them.
// The storm is baked once into cube maps: every texel is traced backwards through a flow of vortices and curl noise,
// so filaments and cloud features are genuinely wound into the eddies. Rendering is a pure function of spec + time
// (flow-map advection, drifting layers, a deterministic lightning schedule).
//
// "storm space" = object space turned about +Y by the slow drift of the storm over the ground.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m3, clamp } = WS.core.math;
  const rngCreate = WS.core.rng.create;
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------------ layer constants (altitudes above radius 1)
  const H_LOW = 0.014;    // lowest storm top (funnel floors)
  const H_SPAN = 0.046;   // range of storm top heights
  const H_DEEP = 0.0135;  // top of the deep deck
  const R_AUR1 = 1.2;     // top of the auroral shell
  const R_OUT = 1.205;
  const MAXV = 28;        // vortices in the bake
  const MAXF = 14;        // light sources inside the storm
  const MAXB = 18;        // tendril bundles
  const SEG = 112;        // segments per tendril strand
  const ADV_STEPS = 26;

  // ------------------------------------------------------------------ palettes: linear radiance of diffuse dust.
  // These are deliberately desaturated and modest in peak radiance: a shrouded world reads as back-lit dust and
  // cloud, not as neon paint. Each named palette keeps its own muted identity (violet, teal-slate, rose, amber,
  // slate, mauve), so neighbouring seeds of the same type remain easy to tell apart in a contact sheet.
  const TEAL = [0.012, 0.64, 0.54];
  const PALETTES = {
    amethyst: {                       // muted violet dust
      deep: [0.010, 0.009, 0.014], base: [0.030, 0.025, 0.040], mid: [0.075, 0.062, 0.100], bright: [0.22, 0.20, 0.28],
      fil: [0.30, 0.25, 0.38], core: [0.80, 0.62, 1.10], glow: [0.10, 0.075, 0.15], haze: [0.11, 0.095, 0.16], crust: [0.045, 0.046, 0.042],
      accent: [0.06, 0.20, 0.19],
    },
    magenta: {                        // rose dust
      deep: [0.014, 0.010, 0.012], base: [0.040, 0.028, 0.034], mid: [0.10, 0.070, 0.083], bright: [0.26, 0.20, 0.22],
      fil: [0.34, 0.25, 0.27], core: [1.10, 0.72, 0.72], glow: [0.15, 0.085, 0.09], haze: [0.16, 0.10, 0.11], crust: [0.05, 0.047, 0.045],
      accent: [0.20, 0.13, 0.10],
    },
    ultraviolet: {                    // cool slate-violet dust
      deep: [0.009, 0.009, 0.014], base: [0.027, 0.027, 0.042], mid: [0.068, 0.068, 0.100], bright: [0.19, 0.19, 0.26],
      fil: [0.25, 0.24, 0.34], core: [0.75, 0.72, 1.05], glow: [0.08, 0.08, 0.14], haze: [0.09, 0.09, 0.15], crust: [0.044, 0.047, 0.05],
      accent: [0.06, 0.16, 0.20],
    },
    indigo: {                         // teal-slate dust
      deep: [0.008, 0.012, 0.014], base: [0.023, 0.033, 0.038], mid: [0.055, 0.080, 0.090], bright: [0.16, 0.23, 0.25],
      fil: [0.20, 0.30, 0.31], core: [0.60, 0.95, 1.00], glow: [0.06, 0.13, 0.14], haze: [0.08, 0.15, 0.16], crust: [0.044, 0.050, 0.050],
      accent: [0.30, 0.15, 0.06],
    },
    ashen: {                          // warm amber-grey dust
      deep: [0.013, 0.011, 0.008], base: [0.038, 0.031, 0.022], mid: [0.095, 0.074, 0.050], bright: [0.26, 0.21, 0.15],
      fil: [0.34, 0.26, 0.18], core: [1.15, 0.78, 0.40], glow: [0.17, 0.10, 0.045], haze: [0.17, 0.13, 0.08], crust: [0.05, 0.047, 0.042],
      accent: [0.30, 0.14, 0.05],
    },
    orchid: {                         // dusty mauve
      deep: [0.012, 0.009, 0.012], base: [0.034, 0.025, 0.034], mid: [0.088, 0.060, 0.086], bright: [0.25, 0.19, 0.25],
      fil: [0.32, 0.23, 0.31], core: [1.00, 0.66, 0.95], glow: [0.13, 0.08, 0.13], haze: [0.15, 0.10, 0.15], crust: [0.048, 0.046, 0.044],
      accent: [0.16, 0.11, 0.18],
    },
  };
  const paletteOf = (spec) => PALETTES[spec.shrouded?.palette] || PALETTES.amethyst;
  const accentOf = (spec) => paletteOf(spec).accent || TEAL;

  const glf = (x) => { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; };

  // ================================================================== bake shaders
  const FLOW = `
#define MAXV ${MAXV}
uniform int uCount;
uniform vec4 uVA[MAXV];      // vortex centre, angular radius
uniform vec4 uVB[MAXV];      // spin (signed strength), inflow, arms (integer), spiral twist
uniform vec4 uVC[MAXV];      // eye radius (fraction of radius), eye depth, phase, teal
uniform float uTurb;
uniform vec3 uOff;
uniform uint uSeed;
uniform float uTear;
uniform float uBand;        // latitudinal banding (the ashen-violet world)
vec3 flowAt(vec3 q) {
  vec3 v = vec3(0.0);
  for (int i = 0; i < uCount; i++) {
    vec3 c = uVA[i].xyz; float R = uVA[i].w;
    float cd = dot(q, c);
    float x = 2.0 * (1.0 - cd) / (R * R);        // ~ (angle / radius)^2
    if (x > 9.0) continue;
    vec3 t = cross(c, q); float s = length(t);
    if (s < 1e-5) continue;
    t /= s;
    vec3 away = (q * cd - c) / s;
    float prof = sqrt(x) * exp(0.5 * (1.0 - x)) * R;
    v += (t * uVB[i].x - away * (uVB[i].y * abs(uVB[i].x))) * prof;
  }
  vec4 n1 = gnoised(q * 2.3 + uOff, uSeed + 1u);
  v += cross(q, n1.yzw) * (0.075 * uTurb);
  vec4 n2 = gnoised(q * 5.7 + uOff.zxy, uSeed + 2u);
  v += cross(q, n2.yzw) * (0.036 * uTurb);
  vec4 n3 = gnoised(q * 13.0 + uOff.yzx, uSeed + 4u);
  v += cross(q, n3.yzw) * (0.014 * uTurb);
  return v;
}
`;

  // oA: storm top height, cover, charge (inner glow), vortex filaments (arm edges, eye walls)
  // oB: two filament fields stored as level sets (crisp lines at any zoom: the line is where the value is 0.5),
  //     filament strength, upper veil
  // oC: lightning channel net, flare knots, otherworld (teal) mask, large-scale tone
  const DECK_FS = `
#include "cube"
#include "noise"
uniform int uFace;
uniform float uFaceSize;
${FLOW}
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
layout(location = 2) out vec4 oC;
float ridgeLine(float n, float k) { return pow(max(0.0, 1.0 - abs(n) * 2.2), k); }
void main() {
  vec3 dir = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  float fine = smoothstep(230.0, 460.0, uFaceSize);   // finest features only where the map can hold them
  // 1. trace backwards through the flow, integrating fine noise along the path (silk streaks)
  vec3 q = dir, qm = dir; float lic = 0.0, licW = 0.0;
  for (int s = 0; s < ${ADV_STEPS}; s++) {
    if (s == ${Math.round(ADV_STEPS * 0.3)}) qm = q;          // a younger, rounder stage of the same eddies
    q = normalize(q - flowAt(q) * ${glf(1.72 / ADV_STEPS)});
    float w = 1.0 - 0.5 * float(s) / ${glf(ADV_STEPS)};
    if ((s & 1) == 0) { lic += gnoise(q * 38.0 + uOff.zyx, uSeed + 71u) * w; licW += w; }
  }
  lic = lic / licW * 2.2;
  // 2. patterns evaluated at the advected position
  vec3 wq = q + noiseVec(q * 3.1 + uOff, uSeed + 5u) * 0.085;
  float big = fbm(wq * 2.0 + uOff, 4, 0.55, uSeed + 11u);
  vec3 mq = qm + noiseVec(qm * 6.0 + uOff, uSeed + 9u) * 0.05;
  float mid = fbm(mq * 5.5 - uOff.yzx, 4, 0.55, uSeed + 17u);
  float bil = billow(mq * 10.0 + uOff.zxy, fine > 0.5 ? 4 : 2, 0.55, uSeed + 23u);
  vec3 w1 = noiseVec(q * 4.1 + uOff, uSeed + 31u);
  vec3 w2 = noiseVec(dir * 9.0 - uOff, uSeed + 35u);       // not advected: keeps the veins from combing flat
  float n1 = gnoise(q * 6.0 + w1 * 0.9 + w2 * 0.32, uSeed + 37u) + 0.18 * gnoise(q * 17.0 - w1, uSeed + 39u);
  float n2 = gnoise(q * 12.5 + w1 * 1.7 + w2 * 0.5 + uOff, uSeed + 41u) + 0.14 * gnoise(q * 33.0 + w1, uSeed + 43u) * fine;
  float patchy = smoothstep(-0.24, 0.26, fbm(wq * 2.4 + 7.3, 3, 0.5, uSeed + 47u));
  // puffy storm cells carried by the flow
  vec4 cells = worley(mq * 13.0 + w1 * 0.35, uSeed + 49u, 0.9);
  vec4 cells2 = worley(mq * 29.0 + w1 * 0.9, uSeed + 51u, 0.9);
  float puff = clamp(1.0 - cells.x * 1.15, 0.0, 1.0);
  puff = mix(0.35, mix(puff, clamp(1.0 - cells2.x * 1.15, 0.0, 1.0), 0.32 * fine), 0.4 + 0.6 * fine);
  // 3. structure of the vortices themselves (spiral arms, funnel eyes, eye walls)
  float vh = 0.0, ve = 0.0, vf = 0.0, hole = 0.0, eyeDeep = 0.0, knots = 0.0;
  vec3 dw = normalize(dir + noiseVec(dir * 5.0 + uOff, uSeed + 53u) * 0.028 + noiseVec(dir * 13.0 - uOff, uSeed + 55u) * 0.009);
  for (int i = 0; i < uCount; i++) {
    vec3 c = uVA[i].xyz; float R = uVA[i].w;
    float cd = clamp(dot(dw, c), -1.0, 1.0);
    if (cd < cos(min(2.7 * R, 3.0))) continue;
    float rn = acos(cd) / R;
    vec3 e1 = normalize(cross(abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), c)), e2 = cross(c, e1);
    float th = atan(dot(dw, e2), dot(dw, e1));
    float arms = uVB[i].z, twist = uVB[i].w * sign(uVB[i].x);
    // wrap the spiral in independent noise fields so it reads as eddying cloud, not a printed template
    float psi = arms * th - twist * log(rn + 0.07) + uVC[i].z + mid * 3.6 + lic * 1.4 + big * 1.8 + n1 * 0.45;
    float weight = min(1.0, R / 0.17 + 0.2);
    float fall = smoothstep(2.6, 0.5, rn) * weight;
    float ca = cos(psi);
    float arm = pow(0.5 + 0.5 * ca, 1.4);
    float trough = pow(0.5 - 0.5 * ca, 3.0);
    float eye = uVC[i].x, depth = uVC[i].y;
    vh += fall * (arm - 0.44) * 0.30;
    ve += fall * trough * smoothstep(1.9, 0.4, rn) * 0.55;
    float psi2 = arms * th - twist * log(rn + 0.07) + uVC[i].z + big * 2.6;
    float lead = pow(max(0.0, cos(psi2 - 1.15)), 26.0);
    vf = max(vf, fall * lead * smoothstep(eye * 1.4, eye * 2.8, rn) * smoothstep(-0.25, 0.25, mid + big * 0.5));
    float funnel = exp(-pow(rn / (eye * 1.3), 2.0)) * depth;
    vh -= funnel * 1.35;                         // the eye sinks well below the surrounding towers
    eyeDeep = max(eyeDeep, exp(-pow(rn / (eye * 1.1), 2.0)) * depth * weight);
    // an eye is a thinner patch of cloud, never an open black hole in the shroud
    hole = max(hole, smoothstep(eye * 1.45, eye * 0.6, rn) * smoothstep(0.45, 0.85, depth) * 0.6);
    float wall = exp(-sqf((rn - eye * 2.05) / (eye * 0.62)));
    vh += wall * depth * 0.3;
    ve += exp(-pow(rn / (eye * 1.55), 2.0)) * depth * 0.9;
    vf = max(vf, depth * weight * exp(-sqf((rn - eye * 1.42) / (eye * 0.1))) * (0.6 + 0.4 * sin(th * 3.0 + uVC[i].z + big * 4.0)));
    knots = max(knots, wall * depth * weight * smoothstep(0.28, 0.62, gnoise(vec3(cos(th) * 2.6, sin(th) * 2.6, rn * 7.0 + float(i) * 3.7), uSeed + 61u)));
  }
  float thin = clamp(smoothstep(0.02, 0.36, fbm(wq * 3.1 - uOff, 4, 0.55, uSeed + 67u)) * uTear, 0.0, 1.0);
  // long tears in the storm that follow the flow, down to the ground
  float tear = ridgeLine(gnoise(wq * 2.3 + uOff.yxz, uSeed + 69u), 12.0) * smoothstep(0.02, 0.3, fbm(wq * 1.7 + 19.0, 3, 0.5, uSeed + 70u)) * min(1.6, uTear);
  // broad latitude bands with wavy edges: a different storm GEOMETRY, not a different hue
  float band = uBand * (0.5 + 0.5 * sin(wq.y * 10.0 + fbm(wq * 1.4 + 5.0, 3, 0.5, uSeed + 66u) * 3.0));
  float height = 0.46 + big * 0.62 + mid * 0.4 + (bil + 0.02) * 0.22 + (puff - 0.38) * 0.42 * (0.55 + big) + lic * 0.035 + vh - tear * 0.35 + band * 0.11;
  // a firm threshold opens real abysses between the decks instead of a uniformly veiled ball
  float cv = 0.93 + big * 0.52 + mid * 0.42 + (puff - 0.35) * 0.4 + lic * 0.08 - thin * 1.05 - tear * 1.5 + band * 0.16;
  float cover = smoothstep(0.14, 0.7, cv) * (1.0 - hole * 0.55) * (1.0 - eyeDeep * 0.22);
  float charge = clamp(0.24 + fbm(wq * 2.5 + 31.0, 3, 0.55, uSeed + 73u) * 0.72 + ve + (0.48 - height) * 0.5 + thin * 0.2 + tear * 0.3, 0.0, 1.0);
  float strength = clamp((0.14 + 0.86 * patchy) * (0.66 + 0.6 * clamp(ve, 0.0, 1.0) + max(lic, 0.0) * 0.5), 0.0, 1.0);
  // lightning channels: a warped network of fine cracks
  vec3 vb1 = voronoiBorder(q * 7.5 + w1 * 1.35, uSeed + 81u, 1.0);
  float net = exp(-vb1.x * vb1.x * 800.0);
  if (fine > 0.0) { vec3 vb2 = voronoiBorder(q * 19.0 + w1 * 2.3, uSeed + 83u, 1.0); net = max(net, 0.62 * exp(-vb2.x * vb2.x * 520.0) * fine); }
  float flare = clamp(smoothstep(0.24, 0.5, fbm(wq * 4.4 + 11.0, 3, 0.5, uSeed + 89u)) * charge * 0.9 + knots, 0.0, 1.0);
  float other = clamp(smoothstep(0.34, 0.55, fbm(wq * 2.1 - 9.0, 3, 0.5, uSeed + 97u)) * 0.45, 0.0, 1.0);
  float veil = smoothstep(0.0, 0.52, fbm(wq * vec3(3.0, 5.0, 3.0) + vec3(lic * 2.2), 4, 0.6, uSeed + 101u) + lic * 0.55);
  oA = vec4(clamp(height, 0.0, 1.0), cover, charge, clamp(vf, 0.0, 1.0));
  oB = vec4(clamp(0.5 + n1 * 1.25, 0.0, 1.0), clamp(0.5 + n2 * 1.25, 0.0, 1.0), strength, veil);
  float tone = clamp(0.5 + fbm((q * 0.65 + qm * 0.35) * 1.5 + uOff.zxy * 0.7, 3, 0.5, uSeed + 103u) * 1.5 + clamp(ve, 0.0, 1.0) * 0.32, 0.0, 1.0);
  oC = vec4(net, flare, other, tone);
}
`;

  const FLOWMAP_FS = `
#include "cube"
#include "noise"
uniform int uFace;
uniform float uFaceSize;
${FLOW}
out vec4 o;
void main() {
  vec3 d = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  vec3 v = flowAt(d) / 0.5;
  float m = length(v);
  v *= min(1.0, 1.0 / max(m, 1e-4));
  o = vec4(v * 0.5 + 0.5, clamp(m, 0.0, 1.0));
}
`;

  // r: relief, g: glowing fissures, b: unused, a: albedo variation
  const SURFACE_FS = `
#include "cube"
#include "noise"
uniform int uFace;
uniform float uFaceSize;
uniform uint uSeed;
uniform vec3 uOff;
out vec4 o;
void main() {
  vec3 d = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  vec3 w = fbmVec(d * 2.7 + uOff, 4, uSeed + 3u);
  float h = fbm(d * 3.0 + w * 0.5, 6, 0.55, uSeed + 5u) * 0.55 + ridged(d * 6.5 + w, 5, 0.55, uSeed + 7u) * 0.5;
  vec4 cr = worley(d * 11.0 + w * 0.2, uSeed + 11u, 1.0);
  float has = step(0.62, cr.z), rad = 0.18 + 0.26 * cr.w;
  h += has * (exp(-sqf((cr.x - rad) / 0.05)) * 0.1 - smoothstep(rad, 0.0, cr.x) * 0.14);
  vec3 vb = voronoiBorder(d * 5.0 + w * 0.9, uSeed + 13u, 1.0);
  float mask = smoothstep(-0.12, 0.3, fbm(d * 2.3 + 4.0, 3, 0.5, uSeed + 17u));
  float fiss = exp(-pow(vb.x / 0.022, 2.0)) * mask;
  vec3 vb2 = voronoiBorder(d * 17.0 + w * 2.0, uSeed + 19u, 1.0);
  fiss = max(fiss, exp(-pow(vb2.x / 0.028, 2.0)) * mask * 0.55);
  h -= fiss * 0.14;
  o = vec4(clamp(h * 0.8 + 0.34, 0.0, 1.0), fiss, 0.0, clamp(0.5 + fbm(d * 15.0 + w, 4, 0.55, uSeed + 23u), 0.0, 1.0));
}
`;

  // tileable 3D noise: r, b = gradient fbm at two scales, g, a = inverted cellular noise at two scales
  const NOISE3D_FS = `
#include "hash"
uniform float uZ;
uniform uint uSeed;
out vec4 o;
vec3 grad(ivec3 c, int per, uint s) { return hash3(ivec3((c.x + per) % per, (c.y + per) % per, (c.z + per) % per), s) * 2.0 - 1.0; }
float pnoise(vec3 x, int per, uint s) {
  x *= float(per);
  vec3 p = floor(x), w = x - p; ivec3 i = ivec3(p);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  float a = dot(grad(i, per, s), w), b = dot(grad(i + ivec3(1, 0, 0), per, s), w - vec3(1, 0, 0));
  float c = dot(grad(i + ivec3(0, 1, 0), per, s), w - vec3(0, 1, 0)), d = dot(grad(i + ivec3(1, 1, 0), per, s), w - vec3(1, 1, 0));
  float e = dot(grad(i + ivec3(0, 0, 1), per, s), w - vec3(0, 0, 1)), f = dot(grad(i + ivec3(1, 0, 1), per, s), w - vec3(1, 0, 1));
  float g = dot(grad(i + ivec3(0, 1, 1), per, s), w - vec3(0, 1, 1)), h = dot(grad(i + ivec3(1, 1, 1), per, s), w - vec3(1, 1, 1));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, f, u.x), mix(g, h, u.x), u.y), u.z);
}
float pcell(vec3 x, int per, uint s) {
  x *= float(per);
  vec3 p = floor(x), f = x - p; ivec3 i = ivec3(p);
  float d = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int xx = -1; xx <= 1; xx++) {
    ivec3 q = i + ivec3(xx, y, z);
    vec3 h = hash3(ivec3((q.x + per) % per, (q.y + per) % per, (q.z + per) % per), s);
    vec3 r = vec3(ivec3(xx, y, z)) + h - f;
    d = min(d, dot(r, r));
  }
  return sqrt(d);
}
void main() {
  vec3 q = vec3(gl_FragCoord.xy / 64.0, uZ);
  float a = pnoise(q, 4, uSeed) * 0.62 + pnoise(q, 8, uSeed + 1u) * 0.3 + pnoise(q, 16, uSeed + 2u) * 0.16;
  float b = 1.0 - pcell(q, 5, uSeed + 3u);
  float c = pnoise(q, 8, uSeed + 4u) * 0.66 + pnoise(q, 16, uSeed + 5u) * 0.36;
  float d = 1.0 - pcell(q, 11, uSeed + 6u);
  o = clamp(vec4(0.5 + a * 0.95, b * 1.15, 0.5 + c * 0.95, d * 1.15), 0.0, 1.0);
}
`;

  // ================================================================== render shaders
  const LAYERS = `
#define H_LOW ${glf(H_LOW)}
#define H_SPAN ${glf(H_SPAN)}
#define H_DEEP ${glf(H_DEEP)}
uniform vec4 uStorm;     // density, tower height, surface glimpses, inner glow
float topAlt(float a) { return H_LOW + smoothstep(0.06, 0.96, a) * H_SPAN * uStorm.y; }
float coverOf(vec4 A) { return clamp((A.g - 0.84 * uStorm.z + 0.06) * (1.3 + 1.35 * uStorm.z), 0.0, 1.0) * uStorm.x; }
// intensity of a filament lying where the stored field crosses 0.5; w is the half width in field units
float levelLine(float v, float w) { float x = (v - 0.5) / w; return exp(-x * x) + 0.2 * exp(-abs(x) * 0.34); }
// both filament fields; pix is the pixel footprint in radians
float filaments(vec4 B, float pix) {
  float w1 = max(0.026, pix * 13.0), w2 = max(0.03, pix * 26.0);
  float a = levelLine(B.r, w1) * pow(0.026 / w1, 0.45), b = levelLine(B.g, w2) * pow(0.03 / w2, 0.55);
  return max(a, 0.62 * b) * B.b;
}
`;

  const VOLUME_FS = `
#include "frame"
#include "intersect"
#include "dither"
#include "hash"
#define MAXF ${MAXF}
${LAYERS}
uniform samplerCube uDeck, uDetail, uExtra, uFlowMap, uSurface;
uniform highp sampler3D uNoise;
uniform mat3 uToStorm, uStormToObj, uLowRot, uVeilRot, uAurFrame;
uniform vec3 uDeep, uBase, uMid, uBright, uFil, uCore, uGlow, uHazeCol, uTeal, uCrust;
uniform vec4 uShell;     // storm shell radius, veil radius, aurora base radius, unused
uniform vec4 uLook;      // filaments, ground glow, haze, corona
uniform vec4 uAur;       // intensity, oval colatitude, curtain width, teal share
uniform vec4 uFlowK;     // flow offsets of phase A and B, weights A and B
uniform vec4 uMaw;       // centre of the great vortex (storm space), angular radius
uniform vec4 uMisc;      // resonance, teal accent, deck texel angle, sunlight gain
uniform float uGroundTexel;
uniform vec4 uFlashP[MAXF];   // position (storm space), 1 / radius^2
uniform vec4 uFlashC[MAXF];   // radiance
uniform int uFlashN;
out vec4 oColor;

vec3 flashLight(vec3 p) {
  vec3 s = vec3(0.0);
  for (int i = 0; i < uFlashN; i++) {
    vec3 q = p - uFlashP[i].xyz;
    float x = dot(q, q) * uFlashP[i].w;
    if (x < 24.0) { float g = 1.0 / (1.0 + x); s += uFlashC[i].rgb * (g * g * (1.0 - x / 24.0)); }
  }
  return s;
}

float lodDeck(float t) { return max(0.0, log2(t * pixelAngle() / uMisc.z)); }

// thin streamers above the storm
void veilLayer(vec3 p, vec3 rd, vec3 sunS, float t, inout vec3 L, inout float T) {
  vec3 d = normalize(p);
  float v = textureLod(uDetail, uVeilRot * d, lodDeck(t) + 0.5).a;
  float ca = abs(dot(d, rd));
  float a = clamp(v * 2.1 - 0.95, 0.0, 1.0) * 0.34 * uStorm.x;
  a = min(a / max(ca, 0.4), 0.55) * smoothstep(0.0, 0.3, ca);
  if (a <= 0.002) return;
  float day = smoothstep(-0.05, 0.5, dot(d, sunS));
  vec3 c = uBright * 0.06 * day + uFil * uSunColor * (day * 0.3) + flashLight(p) * (0.12 + 0.5 * (1.0 - day));
  L += T * a * c;
  T *= 1.0 - a;
}


// Ruins under the storm: irregular, worn patches of old settlement. No rings, spokes or hexagons --
// those read as decals. Only a faint glow survives in the abyss seen through an eye.
uniform vec4 uSites[8];
uniform uint uSigilSeed;
float sigilInk(vec3 d, float pix) {
  vec3 q = normalize(d);
  float a = textureLod(uNoise, q * 6.0 + 0.31, 0.0).r;
  float b = textureLod(uNoise, q * 21.0 - 0.17, 1.0).b;
  float c = textureLod(uNoise, q * 47.0 + 0.63, 1.0).g;
  float worn = smoothstep(0.58, 0.84, a * 0.62 + b * 0.5 + c * 0.18);
  return worn * 0.16;
}

vec3 groundColor(vec3 ps, vec3 sunS, float t) {
  vec3 d = normalize(ps);
  vec3 od = uStormToObj * d;
  float lod = max(0.0, log2(t * pixelAngle() / uGroundTexel));
  vec4 G = textureLod(uSurface, od, lod);
  vec3 up = abs(od.y) < 0.93 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 tx = normalize(cross(up, od)), ty = cross(od, tx);
  float e = max(uGroundTexel * 1.4, t * pixelAngle() * 1.4);
  float hx = textureLod(uSurface, normalize(od + tx * e), lod).r, hy = textureLod(uSurface, normalize(od + ty * e), lod).r;
  vec3 N = normalize(od - (tx * (hx - G.r) + ty * (hy - G.r)) * (0.03 / e));
  vec4 grit = textureLod(uNoise, od * 44.0, max(0.0, log2(t * pixelAngle() * 44.0 * 64.0)));
  N = normalize(N + (grit.rgb - 0.5) * 0.45);
  G.a = clamp(G.a + (grit.a - 0.5) * 0.4, 0.0, 1.0);
  vec3 sunO = uStormToObj * sunS;
  // sunlight reaching the floor between the storm walls
  float occ = 0.0, wall = 0.0;
  for (int k = 0; k < 3; k++) {
    float reach = k == 0 ? 0.012 : k == 1 ? 0.03 : 0.062;
    vec3 qs = d + sunS * reach;
    float rq = length(qs);
    vec4 As = textureLod(uDeck, qs / rq, lodDeck(t) + 1.0);
    occ += clamp((topAlt(As.r) - (rq - 1.0)) / 0.012, 0.0, 1.0) * coverOf(As);
    wall += As.b;
  }
  float open = exp(-2.3 * occ);
  float day = smoothstep(-0.04, 0.42, dot(od, sunO));
  float night = 1.0 - day;
  vec3 alb = uCrust * (0.25 + 1.0 * G.a) * (0.09 + 1.4 * G.r * G.r);
  vec3 c = alb * uSunColor * (max(dot(N, sunO), 0.0) * day * (0.04 + 0.96 * open) * 0.8);
  c += alb * uMid * 0.10 * day + alb * uGlow * (wall * wall * 0.05);
  // diffuse dust settled in the abyss: an eye still shows cloud, not a black void
  c += uHazeCol * 0.018 * (0.3 + 0.7 * day);
  c += alb * flashLight(ps) * (0.4 + 1.9 * night);
  // a dim, variant-coloured inner light deep below the eyewalls, never a teal disc
  float pulse = 0.72 + 0.28 * sin(uTime * 1.1 + G.a * 17.0);
  c += mix(uGlow * 0.9, uMid * 0.30, G.g * G.g * G.g) * (G.g * G.g * pulse * uLook.y);
  float other = textureLod(uExtra, d, lod + 1.0).b;
  float breath = 0.5 + 0.3 * sin(uTime * 0.8 + G.r * 12.0);
  c += uGlow * 1.4 * (sigilInk(od, t * pixelAngle()) * breath * uLook.y);
  c += uGlow * ((G.g * other * 0.3 + other * other * 0.06) * uLook.y);
  return c;
}

// violet haze above the storm tops: veils the disc a little and burns at the limb
vec3 hazeSeg(vec3 o, vec3 rd, float a, float b, vec3 sunS, float jit, out float Th) {
  Th = 1.0;
  vec3 s = vec3(0.0);
  if (b <= a) return s;
  float ds = (b - a) / float(HAZE_STEPS);
  float mu = max(dot(rd, sunS), 0.0);
  float phase = 0.75 + 2.6 * pow(mu, 9.0) + 1.3 * mu * mu * mu;
  for (int i = 0; i < HAZE_STEPS; i++) {
    vec3 p = o + rd * (a + (float(i) + jit) * ds);
    float r = length(p), h = r - 1.0;
    float swell = textureLod(uNoise, p * 2.6 + vec3(0.0, uTime * 0.009, 0.0), 1.0).r;
    float rho = exp(-max(h - 0.054 - 0.02 * swell, 0.0) / 0.0085) * smoothstep(0.036, 0.064, h) * (1.0 - smoothstep(0.15, 0.2, h));
    rho *= 0.35 + 1.3 * swell;
    float day = smoothstep(-0.08, 0.55, dot(p / r, sunS));
    vec3 tint = mix(uHazeCol * 0.75 + uFil * 0.35, uHazeCol * 0.8, smoothstep(0.058, 0.092, h));
    vec3 src = tint * (0.006 + 0.38 * day * phase);
    float Tr = exp(-rho * ds * 1.8 * uLook.z);
    s += Th * (1.0 - Tr) * src;
    Th *= Tr;
  }
  return s;
}

// auroral curtains around two tilted magnetic ovals
vec3 auroraAt(vec3 p) {
  float r = length(p);
  float hh = (r - uShell.z) / (${glf(R_AUR1)} - uShell.z);
  if (hh <= 0.0 || hh >= 1.0) return vec3(0.0);
  vec3 m = (p / r) * uAurFrame;       // components in the magnetic frame
  float hemi = m.z > 0.0 ? 1.0 : -1.0;
  float colat = acos(clamp(abs(m.z), 0.0, 1.0));
  if (abs(colat - uAur.y - 0.03) > 0.22) return vec3(0.0);
  float phi = atan(m.y, m.x);
  float wig = 0.045 * sin(3.0 * phi + uTime * 0.11 + hemi * 1.7) + 0.026 * sin(7.0 * phi - uTime * 0.17 + 2.1 * hemi) + 0.011 * sin(19.0 * phi + uTime * 0.31);
  float x = (colat - uAur.y - wig) / uAur.z;
  float x2 = (colat - uAur.y - 0.082 - wig * 1.7 - 0.022 * sin(5.0 * phi - uTime * 0.21)) / (uAur.z * 0.75);
  float curtain = exp(-x * x) + 0.55 * exp(-x2 * x2);
  if (curtain < 0.012) return vec3(0.0);
  float n = textureLod(uNoise, vec3(phi * (4.0 / 6.2831853), 0.13 + hemi * 0.21 + uTime * 0.008, 0.37), 0.0).r;
  float n2 = textureLod(uNoise, vec3(phi * (13.0 / 6.2831853), 0.71 - hemi * 0.17 - uTime * 0.013, hh * 0.18), 0.0).b;
  float rays = 0.06 + 1.6 * pow(clamp(n * 0.7 + n2 * 0.75 - 0.36, 0.0, 1.0), 2.5);
  float prof = smoothstep(0.0, 0.12, hh) * exp(-hh * 3.6) * 1.1;
  // faint curtains in the palette's own hue; no green fringe at the poles
  vec3 col = mix(uGlow * 0.8 + uFil * 0.16, uBright * 0.4, smoothstep(0.04, 0.34, hh));
  col = mix(col, uFil * 0.35, smoothstep(0.26, 0.7, hh) * uAur.w);
  return col * (curtain * rays * prof);
}
vec3 auroraSeg(vec3 o, vec3 rd, float a, float b, float jit) {
  if (b <= a || uAur.x <= 0.0) return vec3(0.0);
  float ds = (b - a) / float(AUR_STEPS);
  vec3 s = vec3(0.0);
  for (int i = 0; i < AUR_STEPS; i++) s += auroraAt(o + rd * (a + (float(i) + jit) * ds));
  return s * (ds * 5.0 * uAur.x);
}

// the outermost breath of the storm: a soft halo with streamers lifting off the limb
vec3 corona(vec3 o, vec3 rd, vec3 sunS) {
  float tc = -dot(o, rd);
  if (tc <= 0.0 || uLook.w <= 0.0) return vec3(0.0);
  vec3 pc = o + rd * tc;
  float b = length(pc);
  if (b > 1.62 || b < 1.0) return vec3(0.0);
  vec3 dc = pc / b;
  float edge = smoothstep(1.0, 1.085, b);
  float halo = exp(-max(b - 1.068, 0.0) / 0.012) * 0.22 + exp(-max(b - 1.072, 0.0) / 0.1) * 0.045;
  float rad = b - 1.0;
  // streamers: noise that varies quickly around the limb and slowly outward, drifting away from the world
  float n = textureLod(uNoise, dc * 2.9 + vec3(rad * 0.3 - uTime * 0.007), 0.0).r;
  float n2 = textureLod(uNoise, dc * 7.3 - vec3(rad * 0.55 - uTime * 0.012) + 0.37, 0.0).b;
  float clump = textureLod(uNoise, dc * 1.05 + vec3(0.61, uTime * 0.004, 0.17), 0.0).r;
  float streak = smoothstep(0.55, 1.08, n * 0.72 + n2 * 0.6) * smoothstep(0.4, 0.72, clump);
  float wisps = streak * streak * exp(-max(b - 1.1, 0.0) / 0.12) * smoothstep(1.04, 1.15, b);
  float day = 0.18 + 0.82 * smoothstep(-0.25, 0.6, dot(dc, sunS));
  return (uHazeCol * (halo * (0.45 + 1.1 * clump) * day * 0.16) + mix(uBright, uFil, streak) * (wisps * 0.34)) * (edge * uLook.w * smoothstep(1.62, 1.35, b));
}

void main() {
  vec3 rdW = cameraRay(gl_FragCoord.xy);
  vec3 o = uToStorm * uCamPos;
  vec3 rd = uToStorm * rdW;
  vec3 sunS = uToStorm * uSunDir;
  float jit = fract(ign(gl_FragCoord.xy) + 0.61803398875 * float(uAccum));
  vec3 cor = corona(o, rd, sunS);
  vec2 tO = raySphere(o, rd, ${glf(R_OUT)});
  if (tO.x > tO.y || tO.y <= 0.0) {
    if (max(cor.r, max(cor.g, cor.b)) < 2e-5) discard;
    oColor = vec4(cor, 1.0);
    return;
  }
  float t0 = max(tO.x, 0.0);
  vec2 tS = raySphere(o, rd, 1.0);
  bool ground = tS.x < tS.y && tS.x > 0.0;
  vec2 tD = raySphere(o, rd, uShell.x);
  float pix = pixelAngle();
  vec3 L = vec3(0.0);
  float T = 1.0, tHit = -1.0;

  if (tD.x < tD.y && tD.y > 0.0) {
    float tEnd = ground ? tS.x : tD.y;
    vec2 tV = raySphere(o, rd, uShell.y);
    bool veiled = tV.x < tV.y;
    if (veiled && tV.x > 0.0) veilLayer(o + rd * tV.x, rd, sunS, tV.x, L, T);
    float t = max(tD.x, 0.0) + jit * STEP_FINE;
    bool shaded = false, spent = true, sheet = false;
    vec3 N = vec3(0.0), vein = vec3(0.0);
    float vis = 1.0, net = 0.0, micro = 0.0, sheetAlt = 0.0, tone = 0.5;
    bool deepSeen = false;
    vec3 deepVein = vec3(0.0);
    for (int i = 0; i < STEPS; i++) {
      if (t >= tEnd || T < 0.012) { spent = false; break; }
      vec3 p = o + rd * t;
      float r = length(p), h = r - 1.0;
      vec3 d = p / r;
      float lod = lodDeck(t);
      vec4 A = textureLod(uDeck, d, lod);
      float top = topAlt(A.r);
      float above = h - max(top, H_DEEP) - 0.0095;
      if (above > 0.0) { t += clamp(above * 0.55, STEP_FINE, 0.04); continue; }
      float ds = STEP_FINE * (1.0 + float(i) * 0.018) * (1.0 + 1.4 * (1.0 - T));
      // billows: volume noise displaces and erodes the storm tops
      vec3 np = p * 7.5 + vec3(0.0, uTime * 0.0065, 0.0);
      float nl = max(0.0, log2(t * pix * 7.5 * 64.0));
      vec4 n0 = textureLod(uNoise, np, nl);
      vec4 n1 = textureLod(uNoise, p * 23.0 - vec3(uTime * 0.011, 0.0, uTime * 0.007) + (n0.rgb - 0.5) * 0.6, max(0.0, nl + 1.6));
      float topN = top + (n0.r - 0.5) * 0.015 + (n1.g - 0.55) * 0.0085;
      float base = max(topN - 0.021, H_DEEP + 0.001);
      float dm = coverOf(A) * smoothstep(base - 0.004, base + 0.005, h) * (1.0 - smoothstep(topN - 0.0055, topN + 0.0008, h));
      dm = clamp(dm * 1.4 - (n1.b * 0.36 + n0.a * 0.22 - 0.18) * (1.0 - dm) * 1.1, 0.0, 1.0);
      float dl = 0.0, ds2 = 0.0;
      vec4 A2 = vec4(0.0);
      if (h < H_DEEP + 0.02) {
        A2 = textureLod(uDeck, uLowRot * d, lod + 0.6);
        float c2 = clamp(A2.g * 1.6 - 0.45 - 0.6 * (uStorm.z - 0.5), 0.0, 1.0) * uStorm.x;
        c2 *= smoothstep(0.45 * uStorm.z, 0.5 + 0.45 * uStorm.z, A.g);   // eyes and tears stay open down to the ground
        float ht = H_DEEP + (n0.g - 0.5) * 0.007;
        dl = c2 * smoothstep(0.0035, 0.0065, h) * (1.0 - smoothstep(ht - 0.004, ht + 0.001, h));
        // a third deck: an independently swirled shelf between the abyss and the tall towers
        float hs = H_DEEP + 0.0105 + (n0.b - 0.5) * 0.006;
        float c3 = clamp(A2.g * 1.35 - 0.42 - 0.5 * (uStorm.z - 0.5), 0.0, 1.0) * uStorm.x * 0.55;
        ds2 = c3 * smoothstep(hs - 0.0035, hs + 0.0015, h) * (1.0 - smoothstep(hs + 0.0025, hs + 0.007, h));
      }
      float wm = dm * 215.0, wl = dl * 150.0, ws = ds2 * 120.0, sig = wm + wl + ws;
      if (sig < 0.5) { t += ds; continue; }
      if (!shaded && dm > 0.03) {
        shaded = true;
        vec3 up = abs(d.y) < 0.93 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 tx = normalize(cross(up, d)), ty = cross(d, tx);
        float e = max(uMisc.z * 1.5, t * pix * 1.5);
        float l2 = lod + 0.4;
        float h0 = textureLod(uDeck, d, l2).r;
        float hx = textureLod(uDeck, normalize(d + tx * e), l2).r;
        float hy = textureLod(uDeck, normalize(d + ty * e), l2).r;
        vec2 slope = vec2(hx - h0, hy - h0) * (H_SPAN * uStorm.y / e);
        N = normalize(d - (tx * slope.x + ty * slope.y) * 1.9);
        // how much of the sun reaches this storm top past the surrounding towers
        float occ = 0.0;
        for (int k = 0; k < SHADOW_TAPS; k++) {
          float reach = 0.008 * float((k + 1) * (k + 2)) * 0.5;
          vec3 qs = p + sunS * reach;
          float rq = length(qs);
          vec4 As = textureLod(uDeck, qs / rq, l2 + float(k) * 0.5);
          occ += clamp((topAlt(As.r) - (rq - 1.0)) / 0.009, 0.0, 1.0) * coverOf(As);
        }
        vis = exp(-2.3 * occ);
        // filament veins riding the flow (two cross-faded phases)
        vec3 V = textureLod(uFlowMap, d, 0.0).xyz * 2.0 - 1.0;
        vec3 da = normalize(d - V * uFlowK.x), db = normalize(d - V * uFlowK.y);
        float fp = t * pix;
        // close range: the level sets are wrinkled by volume noise so they never turn soft
        float near = smoothstep(0.0022, 0.0008, fp);
        vec3 wr = vec3(0.0);
        float hair = 0.0;
        if (near > 0.0) {
          vec3 mq = p * 30.0 + V * 1.6;
          vec4 m0 = textureLod(uNoise, mq, max(0.0, log2(fp * 30.0 * 64.0)));
          float m1 = textureLod(uNoise, mq * 2.4 + m0.rgb * 1.3, max(0.0, log2(fp * 72.0 * 64.0))).r;
          wr = (m0.rgb - 0.5) * (0.004 * near);
          hair = pow(clamp(1.0 - abs(m1 - 0.5) * 7.0, 0.0, 1.0), 3.0) * near;
        }
        float f = filaments(textureLod(uDetail, normalize(da + wr), lod), fp) * uFlowK.z
                + filaments(textureLod(uDetail, normalize(db + wr), lod), fp) * uFlowK.w;
        float arms = textureLod(uDeck, da, lod).a * uFlowK.z + textureLod(uDeck, db, lod).a * uFlowK.w;
        f = max(f, arms * 0.88);
        vec4 C = textureLod(uExtra, da, lod);
        net = C.r;
        tone = smoothstep(0.12, 0.88, C.a);
        micro = hair;
        float charge = 0.22 + 1.35 * A.b * A.b;
        vec3 col = mix(uBright, uFil, smoothstep(0.25, 0.85, f));
        vein = col * (f * 2.5 * charge + hair * (0.1 + f) * 0.6);
        vein += uCore * (pow(clamp((f - 0.66) / 0.4, 0.0, 1.0), 2.0) * 0.2 * charge) + uFil * (arms * arms * 0.7);
        vein += uCore * (pow(C.g, 3.0) * 0.45 * (0.75 + 0.25 * sin(uTime * 1.7 + C.r * 25.0)));      // flare knots
        vein += uGlow * (C.b * C.b * uMisc.y * (0.02 + 0.22 * f * f));                            // faint inner light
        float ang = acos(clamp(dot(d, uMaw.xyz), -1.0, 1.0)) / uMaw.w;
        if (ang < 1.9) {
          // the eye glows softly from within, with no concentric line pattern
          vein += uGlow * (exp(-ang * ang * 1.8) * smoothstep(0.3, 0.75, n1.r) * 0.16 * uMisc.x);
        }
        float dayV = smoothstep(-0.05, 0.42, dot(d, sunS));
        vein *= uLook.x * (0.55 + 0.22 * (1.0 - dayV)) * (0.45 + 1.1 * tone);
        sheetAlt = topN - 0.0035;
      }
      // the veins form a sheet just beneath the storm tops: emitted once where the ray reaches it
      if (shaded && !sheet && h < sheetAlt && dm > 0.02) {
        sheet = true;
        L += T * vein * (clamp(dm * 2.5, 0.0, 1.0) / max(abs(dot(d, rd)), 0.55));
      }
      vec3 flash = flashLight(p);
      vec3 S = vec3(0.0);
      if (wm > 0.0) {
        float depth = clamp((topN - h) / 0.0145, 0.0, 1.0);
        float tall = clamp((topN - 0.018) / 0.04, 0.0, 1.0);
        float day = smoothstep(-0.04, 0.44, dot(d, sunS));
        float night = 1.0 - day;
        float ndl = clamp(dot(N, sunS) * 0.94 + 0.06, 0.0, 1.0);
        vec3 albedo = mix(uBase * 0.85, uMid, smoothstep(0.1, 0.6, tall));
        albedo = mix(albedo, uBright * 0.9 + uFil * 0.05, smoothstep(0.55, 1.0, tall) * 0.8);
        float ao = 0.32 + 0.68 * smoothstep(0.0, 0.55, tall);
        float forward = 1.0 + 1.05 * pow(max(dot(rd, sunS), 0.0), 2.5);   // soft back-lit haze, not a burned rim
        float value = 0.3 + 1.4 * tone;
        // deep self-shadowing: steep towers stay dark even on the lit hemisphere
        float shade = mix(0.24, 1.0, vis);
        vec3 sunTerm = albedo * uSunColor * (day * ndl * shade * ao * forward * value * (1.0 - 0.74 * depth) * uMisc.w);
        vec3 body = mix(uDeep * 0.45, uBase * 0.28, smoothstep(0.1, 1.0, tall) * (1.0 - 0.85 * depth)) * (0.35 + 1.15 * tone);
        body *= mix(0.13, 1.0, day);                                    // the night side is nearly black
        float charge = A.b * A.b * A.b;
        vec3 inner = mix(uGlow * 0.7, uMid * 0.22, depth) * (charge * (0.04 + 1.05 * depth * depth) * uStorm.w) * (0.12 + 0.9 * night);
        float band = exp(-sqf((h - (topN - 0.0045)) / 0.0058));
        S += (body + sunTerm + inner + flash * (0.2 + 1.3 * night) * ((0.28 + 0.5 * tall) * (1.0 - 0.5 * depth) + 1.7 * net * band + 0.8 * micro * band)) * wm;
        // pale lilac rim where a tall tower catches the grazing sun
        S += uBright * (pow(ndl, 9.0) * day * vis * (1.0 - depth) * 0.05) * wm;
      }
      if (wl > 0.0) {
        float charge = A2.b * A2.b;
        if (!deepSeen) {
          deepSeen = true;
          float deepF = filaments(textureLod(uDetail, normalize(uLowRot * d + (n1.rgb - 0.5) * 0.006), lod + 0.3), t * pix * 1.2);
          deepVein = uBright * (deepF * smoothstep(0.25, 0.75, n0.g) * 0.85 * uLook.x);
        }
        vec3 deepS = (uDeep * 0.4 + deepVein + flash * 0.3) * mix(0.25, 1.0, smoothstep(-0.04, 0.44, dot(d, sunS)))
          + uGlow * ((0.05 + 1.0 * charge) * uStorm.w) * (0.2 + 0.9 * (1.0 - smoothstep(-0.04, 0.44, dot(d, sunS))));
        S += deepS * wl;
      }
      if (ws > 0.0) {
        float charge = A2.b * A2.b;
        float dayS = smoothstep(-0.04, 0.44, dot(d, sunS));
        vec3 shelf = mix(uDeep * 0.9, uBase * 0.5, smoothstep(0.0, 0.5, A2.r)) * (0.3 + 0.9 * charge) * mix(0.2, 1.0, dayS)
          + uGlow * ((0.05 + 0.55 * charge * charge) * uStorm.w) * (0.2 + 0.8 * (1.0 - dayS)) + flash * 0.25;
        S += shelf * ws;
      }
      S /= sig;
      float Tr = exp(-sig * ds);
      L += T * (1.0 - Tr) * S;
      T *= Tr;
      if (tHit < 0.0) tHit = t;
      t += ds;
    }
    if (ground && T > 0.004) { L += T * groundColor(o + rd * tS.x, sunS, tS.x); T = 0.0; }
    else if (!ground) {
      if (spent && t < tEnd && T > 0.012) { L += T * 0.7 * (uMid * 0.32 + uHazeCol * 0.08); T *= 0.3; }
      if (veiled && tV.y > 0.0 && T > 0.02) veilLayer(o + rd * tV.y, rd, sunS, tV.y, L, T);
    }
  }

  float Th;
  float hazeEnd = tHit >= 0.0 ? tHit : (ground ? tS.x : tO.y);
  vec3 hz = hazeSeg(o, rd, t0, hazeEnd, sunS, jit, Th);
  L = hz + Th * L;
  T *= Th;
  vec2 tA = raySphere(o, rd, uShell.z);
  bool inner = tA.x < tA.y && tA.y > 0.0;
  L += auroraSeg(o, rd, t0, inner ? max(tA.x, t0) : tO.y, jit);
  if (inner && !ground && T > 0.02) L += T * auroraSeg(o, rd, max(tA.y, t0), tO.y, jit);
  L += cor;
  oColor = vec4(max(L, vec3(0.0)), clamp(T, 0.0, 1.0));
}
`;

  // ------------------------------------------------------------------ lightning crawling over the storm tops
  const BOLT_VS = `
#include "frame"
${LAYERS}
layout(location = 4) in vec4 aA;      // local x, y, z, distance along the discharge
layout(location = 5) in vec4 aB;
layout(location = 6) in vec2 aM;      // width, branch level
uniform samplerCube uDeck;
uniform vec3 uC, uTx, uTy;            // site on the sphere (storm space)
uniform vec4 uBolt;                   // angular size, intensity, reveal front, lift
uniform mat3 uStormToWorld;
out float vSide, vI, vCore;
vec3 place(vec4 q) {
  vec3 d = normalize(uC + (uTx * q.x + uTy * q.y) * uBolt.x);
  float top = topAlt(textureLod(uDeck, d, 2.0).r);
  return uStormToWorld * d * (1.0 + top + uBolt.w + q.z * uBolt.x * 0.2);
}
void main() {
  vec3 A = place(aA), B = place(aB);
  float side = (gl_VertexID & 1) == 0 ? -1.0 : 1.0;
  float end = float(gl_VertexID >> 1);
  vec4 ca = uViewProj * vec4(A, 1.0), cb = uViewProj * vec4(B, 1.0);
  vec2 pa = ca.xy / ca.w * uResolution * 0.5, pb = cb.xy / cb.w * uResolution * 0.5;
  vec2 dir = pb - pa;
  dir = dot(dir, dir) > 1e-6 ? normalize(dir) : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec3 P = mix(A, B, end);
  float dist = length(P - uCamPos);
  float pxPer = uResolution.y / (2.0 * uTanHalfFov * dist);
  float wpx = aM.x * uBolt.x * pxPer;
  float w = max(wpx, 0.7) * 6.5 + 1.0;
  vec4 c = mix(ca, cb, end);
  c.xy += (nrm * side * w + dir * (end * 2.0 - 1.0) * min(w * 0.3, 1.5)) / (uResolution * 0.5) * c.w;
  gl_Position = c;
  float along = mix(aA.w, aB.w, end);
  float reveal = smoothstep(uBolt.z, uBolt.z - 0.12, along);
  float facing = smoothstep(-0.02, 0.28, dot(normalize(P), normalize(uCamPos - P)));
  vSide = side;
  float patchiness = 0.62 + 0.38 * sin(along * 31.0 + uBolt.x * 170.0) * sin(along * 12.0 + uC.x * 40.0);
  vI = uBolt.y * reveal * facing * clamp(wpx / 0.7, 0.3, 1.0) * (1.0 - 0.55 * along) * (1.0 - 0.3 * aM.y) * patchiness;
  vCore = max(wpx, 0.7) / w;
}
`;
  const BOLT_FS = `
uniform vec3 uColor, uHot;
in float vSide, vI, vCore;
out vec4 o;
void main() {
  float x = vSide / max(vCore, 0.02);
  float core = exp(-x * x * 1.4);
  float glow = exp(-abs(vSide) * 3.6) * (1.0 - abs(vSide));
  o = vec4((uHot * core + uColor * glow * 0.26) * vI, 0.0);
}
`;

  // ------------------------------------------------------------------ tendrils and motes reaching into space
  const SPINE = `
#define MAXB ${MAXB}
uniform vec3 uB[MAXB * 4];            // cubic Bezier control points per bundle (storm space)
uniform mat3 uStormToWorld;
vec3 bez(int b, float s) {
  float u = 1.0 - s; int k = b * 4;
  return uB[k] * (u * u * u) + uB[k + 1] * (3.0 * u * u * s) + uB[k + 2] * (3.0 * u * s * s) + uB[k + 3] * (s * s * s);
}
// strand: x wander rate, y phase, z radius, w seed. A wisp is an open, ragged sheet of dust: the old
// constant-turn helix was a stamped spiral template, so the sweep is now a seed-dependent sum of slow
// waves. Every strand thins to nothing at its tip and sags by its own amount, so silhouettes differ by seed.
vec3 strandPos(int b, float s, vec4 st, float loose) {
  vec3 p = bez(b, s);
  vec3 tg = normalize(bez(b, min(s + 0.012, 1.0)) - bez(b, max(s - 0.012, 0.0)) + 1e-6);
  vec3 up = normalize(uB[b * 4]);
  vec3 n1 = normalize(cross(tg, up) + vec3(1.3e-4, 0.7e-4, 2.1e-4)), n2 = cross(tg, n1);
  float seed = st.w, sway = float(b) * 2.399;
  float free = smoothstep(0.0, 0.22, s) * (0.65 + 0.35 * sin(seed * 21.0));
  float a = st.y * 6.2831853 + seed * 0.7 + st.x * (1.9 * sin(s * 2.7 + seed * 5.1) + 0.8 * sin(s * 6.3 - seed * 3.3)) - uTime * 0.22;
  float taper = pow(1.0 - s, 1.0 + 0.7 * fract(seed * 7.0));
  float R = st.z * (0.03 + taper * (0.5 + 0.5 * free * loose) * (0.75 + 0.35 * sin(s * 4.1 + seed * 6.0)));
  vec3 off = (n1 * cos(a) + n2 * sin(a)) * R;
  off += n1 * ((sin(s * 7.0 + seed * 17.0 - uTime * 0.5) * 0.018 + sin(s * 17.0 + seed * 5.0 - uTime * 0.9) * 0.006) * free);
  off += n2 * ((sin(s * 4.0 + sway + uTime * 0.3) * 0.045 + sin(s * 11.0 + seed * 11.0 - uTime * 0.7) * 0.009) * free);
  off += up * (-0.06 * s * s * (0.5 + 0.9 * fract(seed * 3.7)));  // each wisp droops by its own amount
  return p + off;
}
`;

  const OCCLUDE = `
// how much of a point in space is visible past the storm-wrapped planet
float pastPlanet(vec3 w) {
  vec3 d = w - uCamPos;
  float len = length(d);
  d /= len;
  float tc = clamp(-dot(uCamPos, d), 0.0, len);
  return smoothstep(1.012, 1.062, length(uCamPos + d * tc));
}
`;

  const TENDRIL_VS = `
#include "frame"
${SPINE}
layout(location = 4) in vec4 aP;      // bundle, turns, phase, width
layout(location = 5) in vec4 aQ;      // radius, intensity, seed, kind (0 strand, 1 sheath)
layout(location = 6) in float aL;     // 1 = loose end (streamer), 0 = loop
out vec3 vW;
out float vS, vSide, vKind, vI, vSeed, vLoose, vPx;
void main() {
  int b = int(aP.x + 0.5);
  float side = (gl_VertexID & 1) == 0 ? -1.0 : 1.0;
  float s = float(gl_VertexID >> 1) / ${glf(SEG)};
  vec4 st = vec4(aP.y, aP.z, aQ.x, aQ.z);
  vec3 P = uStormToWorld * strandPos(b, s, st, aL);
  vec3 Pa = uStormToWorld * strandPos(b, max(s - ${glf(1 / SEG)}, 0.0), st, aL);
  vec3 Pb = uStormToWorld * strandPos(b, min(s + ${glf(1 / SEG)}, 1.0), st, aL);
  vec3 tg = Pb - Pa;
  vec3 view = uCamPos - P;
  float dist = length(view);
  vec3 across = cross(view, tg);
  across = dot(across, across) > 1e-12 ? normalize(across) : uCamRight;
  float px = 2.0 * uTanHalfFov * dist / uResolution.y;
  float taper = pow(1.0 - s, 1.0 + 0.55 * fract(vI * 3.7)) + 0.012;
  float w = aP.w * taper;
  float grow = 1.0, gain = 1.0;
  if (aQ.w < 0.5) { grow = max(1.0, px * 1.5 / max(w, 1e-6)); gain = 1.0 / pow(grow, 0.75); }
  vec3 world = P + across * (side * w * grow);
  gl_Position = uViewProj * vec4(world, 1.0);
  vW = world; vS = s; vSide = side; vI = aQ.y * gain; vKind = aQ.w; vSeed = aQ.z; vLoose = aL;
  vPx = w * grow / px;
}
`;
  const TENDRIL_FS = `
#include "frame"
${OCCLUDE}
uniform highp sampler3D uNoise;
uniform vec3 uBright, uFil, uCore, uGlow, uTeal;
uniform float uTendril;
in vec3 vW;
in float vS, vSide, vKind, vI, vSeed, vLoose, vPx;
out vec4 o;
void main() {
  float vis = pastPlanet(vW);
  float rr = length(vW);
  vis *= smoothstep(1.03, 1.085, rr);
  if (vis <= 0.001) discard;
  float s = vS, x = vSide;
  float rootDist = mix(min(s, 1.0 - s) * 2.0, s, vLoose);   // 0 at a root .. 1 far from it
  vec3 nq = vW * 8.5 - vec3(0.0, uTime * 0.11, 0.0) + vec3(vSeed * 3.1);
  float n = textureLod(uNoise, nq, 0.0).r, n2 = textureLod(uNoise, nq * 2.9 + 0.3, 0.0).b;
  float wisp = smoothstep(0.3, 0.74, n * 0.68 + n2 * 0.5 - 0.09);
  float fade = smoothstep(0.0, 0.05, s) * mix(smoothstep(1.0, 0.95, s), 1.0 - smoothstep(0.55, 1.0, s), vLoose);
  // real shading of the dust sheet: sun-facing side is lit, the far side gathers forward-scattered light
  vec3 N = normalize(cross(dFdx(vW), dFdy(vW)) + 1e-6);
  vec3 V = normalize(uCamPos - vW);
  if (dot(N, V) < 0.0) N = -N;
  N = normalize(N + (vec3(n, n2, n * n2) - 0.5) * 0.7);   // dust clumps tilt the local surface normal
  float diffuse = 0.28 + 0.72 * max(dot(N, uSunDir), 0.0);
  float backlit = pow(max(-dot(uSunDir, V), 0.0), 3.0);
  vec3 col; float prof;
  if (vKind < 0.5) {
    float braid = textureLod(uNoise, vec3(x * 0.55 + vSeed * 7.0, s * 3.2 - uTime * 0.05, vSeed), 0.0).r;
    float tight = clamp(vPx * 0.8, 5.0, 55.0);   // broad, soft dust rather than a hair-thin neon core
    prof = exp(-x * x * tight) * (0.5 + 0.7 * braid) + 0.18 * exp(-x * x * 1.6 * sqrt(tight / 6.0)) * (1.0 - x * x)
         + 0.3 * pow(clamp(1.0 - abs(braid - 0.5) * 9.0, 0.0, 1.0), 3.0) * exp(-x * x * sqrt(tight) * 0.5) * (6.0 / tight);
    vec3 dust = mix(uGlow * 1.1 + uBright * 0.6, uFil * 0.9 + uBright * 0.25, smoothstep(0.05, 0.65, rootDist)) + uCore * 0.02;
    col = dust * (0.22 + 0.78 * diffuse + backlit * 0.85) * (0.32 + 1.05 * wisp);
    col += uTeal * (smoothstep(0.72, 0.9, n2) * wisp * 0.05);
  } else {
    prof = exp(-x * x * 3.2) * (1.0 - x * x);
    col = mix(uBright * 0.6, uGlow, rootDist) * (0.12 + wisp * wisp) * (0.2 + 0.6 * diffuse + backlit * 0.35) * 0.16;
  }
  o = vec4(col * (prof * fade * vis * vI * uTendril), 0.0);
}
`;
  const MOTE_VS = `
#include "frame"
${SPINE}
layout(location = 4) in vec4 aM;      // bundle, start, radial spread, angle
layout(location = 5) in vec4 aN;      // speed, size, seed, brightness
layout(location = 6) in float aL;
out vec2 vQ;
out vec3 vW;
out float vI, vS;
void main() {
  int b = int(aM.x + 0.5);
  float s = fract(aM.y + uTime * aN.x);
  vec3 p = strandPos(b, s, vec4(1.0 + aN.z, aN.z, aM.z * 0.6, aN.z * 31.0), aL);
  vec3 dirv = vec3(cos(aM.w), sin(aM.w * 1.7), sin(aM.w));
  p += normalize(dirv) * aM.z * (0.35 + s);
  vec3 W = uStormToWorld * p;
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  float dist = length(uCamPos - W);
  float px = 2.0 * uTanHalfFov * dist / uResolution.y;
  float size = max(aN.y, px * 1.2);
  vec3 world = W + (uCamRight * c.x + uCamUp * c.y) * size;
  gl_Position = uViewProj * vec4(world, 1.0);
  vQ = c; vW = W; vS = s;
  float tw = 0.55 + 0.45 * sin(uTime * (2.0 + aN.z * 5.0) + aN.z * 40.0);
  vI = aN.w * tw * smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(0.7, 1.0, s)) * min(1.0, (aN.y * aN.y) / (size * size) + 0.12);
}
`;
  const MOTE_FS = `
#include "frame"
${OCCLUDE}
uniform vec3 uFil, uCore, uTeal;
uniform float uTendril;
in vec2 vQ;
in vec3 vW;
in float vI, vS;
out vec4 o;
void main() {
  float r2 = dot(vQ, vQ);
  if (r2 > 1.0) discard;
  float vis = pastPlanet(vW) * smoothstep(1.04, 1.09, length(vW));
  vec3 col = mix(uCore * 0.06 + uFil * 0.65, uFil * 0.55, vS) + uTeal * 0.05 * step(0.8, fract(vS * 7.0));
  o = vec4(col * (exp(-r2 * 5.0) * vI * vis * uTendril), 0.0);
}
`;

  // ------------------------------------------------------------------ the rift: a tear into elsewhere
  const RIFT_VS = `
#include "frame"
uniform vec3 uRiftPos, uRiftY;
uniform vec2 uRiftSize;
out vec2 vQ;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec3 toCam = normalize(uCamPos - uRiftPos);
  vec3 X = normalize(cross(uRiftY, toCam));
  vec3 Y = normalize(cross(toCam, X));
  vec3 P = uRiftPos + X * c.x * uRiftSize.x + Y * c.y * uRiftSize.y;
  vQ = c * vec2(uRiftSize.x / uRiftSize.y, 1.0);
  gl_Position = uViewProj * vec4(P, 1.0);
}
`;
  const RIFT_FS = `
#include "frame"
#include "hash"
uniform highp sampler3D uNoise;
uniform vec3 uBright, uFil, uCore, uGlow, uTeal;
uniform vec4 uRiftP;                  // intensity, seed, quad aspect, form (0 tear, 1 spiral gate)
in vec2 vQ;
out vec4 o;
float nz(vec2 q, float k) { return textureLod(uNoise, vec3(q, k + uRiftP.y), 0.0).r; }
float nzb(vec2 q, float k) { return textureLod(uNoise, vec3(q, k + uRiftP.y), 0.0).b; }
// hard foreign stars seen through the opening
vec3 farStars(vec2 q) {
  vec2 cell = floor(q * 90.0);
  vec3 hs = vec3(pcg3d(uvec3(ivec3(cell, 7) + 1000)) >> 8u) / 16777216.0;
  return mix(uTeal, uFil, hs.y) * (step(0.972, hs.x) * (1.0 - smoothstep(0.1, 0.45, length(fract(q * 90.0) - 0.5))) * 2.5);
}
// a tilted whirlpool in space: spiral streamers wound around a bright rim and a window into elsewhere
void gate() {
  vec2 q = vQ / vec2(uRiftP.z, 1.0);
  vec2 e = vec2(q.x, q.y * 1.75);
  float r = length(e), th = atan(e.y, e.x), t = uTime;
  vec2 warp = vec2(nzb(q * 0.8 + vec2(0.0, t * 0.01), 0.11), nzb(q * 0.8 - vec2(t * 0.008, 0.0), 0.47)) - 0.5;
  r *= 1.0 + warp.x * 0.24;
  float sw = th + 3.2 * log(r + 0.04) - t * 0.16;
  vec2 ring = vec2(cos(sw), sin(sw));
  float s1 = nz(ring * 0.46 + vec2(r * 0.55 - t * 0.03, 0.0), 0.2), s2 = nzb(ring * 1.1 + vec2(0.0, r * 1.2 - t * 0.05), 0.6);
  float streak = pow(clamp(s1 * 0.75 + s2 * 0.75 - 0.48, 0.0, 1.0) * 1.5, 2.2);
  float fine = pow(clamp(1.0 - abs(nzb(ring * 2.1 + vec2(r * 2.0 - t * 0.09), 0.35) - 0.5) * 8.0, 0.0, 1.0), 2.0);
  float body = exp(-pow(max(r - 0.27, 0.0) / 0.3, 1.5)) * smoothstep(0.2, 0.31, r);
  float rim = exp(-sqf((r - 0.255) / 0.011)) * (0.55 + 0.9 * nz(ring * 0.9 + vec2(t * 0.1), 0.85)) + 0.25 * exp(-abs(r - 0.255) / 0.04);
  vec3 col = mix(uGlow * 1.6, uFil, smoothstep(0.25, 0.9, streak)) * (body * (streak * 1.5 + fine * 0.35 + 0.03));
  col += (uCore * 0.32 + uFil * 0.5) * rim;
  col += uBright * (exp(-r / 0.34) * 0.1) + uTeal * (0.3 * exp(-sqf((r - 0.31) / 0.05)) * s2);
  float window = 1.0 - smoothstep(0.225, 0.255, r);
  vec2 deep = e * 2.4 + warp * 1.2;
  float neb = nz(deep * 0.55 + vec2(0.0, t * 0.012) + ring * 0.06, 0.75);
  vec3 inner = uGlow * (0.9 * smoothstep(0.45, 0.78, neb)) + uTeal * (0.28 * smoothstep(0.55, 0.8, nzb(deep * 0.9, 0.05))) + vec3(0.002, 0.0, 0.006) + farStars(q);
  inner *= 0.35 + 0.65 * smoothstep(0.02, 0.2, r);
  float fade = smoothstep(1.0, 0.72, max(abs(q.x), abs(q.y)));
  float alpha = max(window * 0.98, body * streak * 0.25);
  o = vec4((col * fade + inner * window) * uRiftP.x, alpha * min(uRiftP.x, 1.0));
}
void main() {
  if (uRiftP.w > 0.5) { gate(); return; }
  vec2 q = vQ;
  float t = uTime, y = q.y;
  vec2 warp = vec2(nzb(q * 0.9 + vec2(0.0, t * 0.011), 0.11), nzb(q * 0.9 - vec2(t * 0.009, 0.0), 0.47)) - 0.5;
  float xc = (nz(vec2(y * 0.42, 0.13), 0.2) - 0.5) * 0.34 + (nz(vec2(y * 1.35 + t * 0.008, 0.71), 0.6) - 0.5) * 0.11 + (nzb(vec2(y * 2.6, 0.37), 0.9) - 0.5) * 0.045;
  float env = clamp(1.0 - pow(y / 0.8, 2.0), 0.0, 1.0);
  float w = 0.105 * pow(env, 1.35) * (0.45 + 1.25 * nz(vec2(y * 1.9 - t * 0.017, 0.53), 0.3));
  float dx = q.x - xc + warp.x * 0.05;
  float ed = abs(dx) - w;
  float tip = smoothstep(0.92, 0.55, abs(y));
  float inside = smoothstep(0.004, -0.012, ed) * smoothstep(0.0, 0.01, w);
  // what lies beyond: swirling depths and hard foreign stars
  vec2 sw = q * vec2(2.4, 1.1) + warp * 1.4;
  float neb = nz(sw * 0.8 + vec2(0.0, t * 0.012), 0.75), neb2 = nzb(sw * 1.9 - vec2(0.0, t * 0.02), 0.05);
  vec3 inner = uGlow * (0.8 * smoothstep(0.46, 0.76, neb)) + uTeal * (0.22 * smoothstep(0.58, 0.82, neb2)) + vec3(0.002, 0.0, 0.006);
  inner += farStars(q);
  inner += uCore * (0.05 * exp(-pow(dx / (w * 0.35 + 0.004), 2.0)) * env);
  // the burning rim, a soft bloom around it and fine cracks spreading into space
  float flick = 0.7 + 0.6 * nz(vec2(y * 5.0 - t * 0.35, dx * 3.0), 0.8);
  float rim = (exp(-pow(ed / 0.0052, 2.0)) + 0.22 * exp(-abs(ed) / 0.022)) * tip;
  float glow = (exp(-max(ed, 0.0) / 0.075) * 0.16 + exp(-length(q * vec2(2.6, 1.15)) * 2.7) * 0.07) * smoothstep(1.0, 0.45, abs(y));
  vec2 cq = q * vec2(1.4, 0.9) + warp * 0.55;
  float c1 = pow(clamp(1.0 - abs(nzb(cq * 0.85, 0.33) - 0.5) * 14.0, 0.0, 1.0), 3.0);
  float cracks = c1 * exp(-max(ed, 0.0) / 0.075) * smoothstep(0.25, 0.55, nz(cq * 1.7, 0.1)) * smoothstep(0.95, 0.6, abs(y));
  float arcs = pow(clamp(1.0 - abs(nz(vec2(atan(q.y, q.x * 2.2) * 0.8, length(q * vec2(2.2, 1.0)) * 2.4 - t * 0.12), 0.45) - 0.5) * 9.0, 0.0, 1.0), 2.0)
             * exp(-sqf((length(q * vec2(2.1, 0.95)) - 0.55) / 0.2));
  vec3 col = (uCore * 0.3 + uFil * 0.5) * (rim * flick) + uBright * glow + uFil * (cracks * 0.7) + uBright * (arcs * 0.14);
  vec2 box = abs(q / vec2(uRiftP.z, 1.0));
  float frame_ = smoothstep(1.0, 0.7, box.x) * smoothstep(1.0, 0.78, box.y);
  float alpha = inside * 0.97 * tip;
  o = vec4((col * frame_ + inner * alpha) * uRiftP.x, alpha * min(uRiftP.x, 1.0));
}
`;

  // ------------------------------------------------------------------ export maps (made on first request)
  const MAP_FS = `
#include "cube"
${LAYERS}
uniform samplerCube uDeck, uDetail, uExtra;
uniform int uFace;
uniform float uFaceSize;
uniform vec3 uDeep, uBase, uMid, uBright, uFil, uCore, uGlow, uTeal;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oHeight;
layout(location = 2) out vec4 oGlow;
void main() {
  vec3 d = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  vec4 A = textureLod(uDeck, d, 0.0), B = textureLod(uDetail, d, 0.0), C = textureLod(uExtra, d, 0.0);
  float tall = clamp((topAlt(A.r) - 0.018) / 0.04, 0.0, 1.0);
  vec3 albedo = mix(uBase * 0.9, uMid, smoothstep(0.1, 0.6, tall));
  albedo = mix(albedo, uBright * 0.9, smoothstep(0.55, 1.0, tall) * 0.8);
  float cov = coverOf(A);
  float f = max(filaments(B, 1.5708 / uFaceSize), A.a * 0.85);
  float tone = smoothstep(0.12, 0.88, C.a);
  albedo *= 0.4 + 1.2 * tone;
  vec3 glow = uGlow * A.b * A.b * A.b * 0.5 + mix(uBright, uFil, smoothstep(0.25, 0.85, f)) * f * (0.5 + 1.2 * tone) + uCore * pow(C.g, 3.0) * 0.25 + uGlow * C.b * C.b * 0.12;
  oColor = vec4(mix(uDeep, albedo * 1.5 + glow * 0.7, cov), 1.0);
  oHeight = vec4(topAlt(A.r) * cov, 0.0, 0.0, 1.0);
  oGlow = vec4(glow * cov, 1.0);
}
`;

  // ================================================================== CPU generation
  const angleBetween = (a, b) => Math.acos(clamp(v3.dot(a, b), -1, 1));
  const tangentFrame = (n) => { const t = v3.normalize(v3.cross(Math.abs(n[1]) < 0.93 ? [0, 1, 0] : [1, 0, 0], n)); return [t, v3.cross(n, t)]; };
  /** point at angular distance `ang` from unit vector c, at position angle `pa` */
  const around = (c, ang, pa) => {
    const [t, b] = tangentFrame(c);
    return v3.normalize(v3.add(v3.scale(c, Math.cos(ang)), v3.scale(v3.add(v3.scale(t, Math.cos(pa)), v3.scale(b, Math.sin(pa))), Math.sin(ang))));
  };
  /** screen basis of the default view, in world space */
  function viewBasis(spec) {
    const view = v3.fromAzEl(spec.camera.yaw, spec.camera.pitch); // planet -> camera
    const right = v3.normalize(v3.cross(v3.scale(view, -1), [0, 1, 0]));
    return { view, right, up: v3.cross(right, v3.scale(view, -1)) };
  }

  /** vortex list in storm space; the great vortex is composed for the default view */
  function buildStorm(spec, B, toStorm) {
    const S = spec.shrouded;
    const rng = rngCreate(spec.noiseSeed).fork('storm');
    const list = [];
    const s0 = (w) => v3.normalize(m3.apply(toStorm, w));
    const mix3 = (x, y, z) => v3.normalize(v3.add(v3.add(v3.scale(B.view, z), v3.scale(B.right, x)), v3.scale(B.up, y)));
    const ch = S.chirality < 0 ? -1 : 1;
    const pattern = S.pattern || 'maelstrom';
    const side = rng.chance(0.5) ? 1 : -1;
    // the rift world has one colossal eye dead centre; the spiral has a small eye and overwhelming arms
    const mawWorld = pattern === 'rift' ? mix3(rng.range(-0.07, 0.07), rng.range(-0.06, 0.06), 1)
      : mix3(side * rng.range(0.06, 0.52), rng.range(-0.28, 0.4), 1);
    list.push({
      c: s0(mawWorld), R: S.heroSize, spin: 1.15 * ch, inflow: 0.46, arms: Math.round(S.heroArms),
      twist: pattern === 'spiral' ? rng.range(3.1, 4.1) : rng.range(2.4, 3.3),
      eye: pattern === 'rift' ? 0.24 : pattern === 'spiral' ? 0.11 : 0.19,
      depth: pattern === 'spiral' ? 0.62 : 1.0, phase: rng.range(0, TAU), teal: S.teal,
    });
    if (S.pattern === 'binary') { // a counter-rotating twin locked with the great eye, toward the middle of the disc
      const to = s0(mix3(-side * rng.range(0.15, 0.4), rng.range(-0.3, 0.3), 1));
      const maw = list[0].c, along = v3.normalize(v3.sub(to, v3.scale(maw, v3.dot(to, maw))));
      const R = S.heroSize * rng.range(0.8, 0.95), d = (S.heroSize + R) * rng.range(0.9, 1.05);
      list.push({ c: v3.normalize(v3.add(v3.scale(maw, Math.cos(d)), v3.scale(along, Math.sin(d)))), R, spin: -1.1 * ch, inflow: 0.4, arms: Math.round(S.heroArms), twist: rng.range(2.4, 3.3), eye: 0.17, depth: 0.95, phase: rng.range(0, TAU), teal: S.teal * 0.7 });
    }
    const place = (R, spacing, test) => {
      for (let k = 0; k < 80; k++) {
        const c = rng.unitVector();
        if (test && k < 60 && !test(c)) continue;
        if (list.every((v) => angleBetween(v.c, c) > (v.R + R) * spacing)) return c;
      }
      return rng.unitVector();
    };
    const spinFor = (c, k) => (c[1] >= 0 ? 1 : -1) * ch * (rng.chance(0.16) ? -1 : 1) * k;
    const front = (c) => v3.dot(m3.apply(m3.transpose(toStorm), c), B.view) > 0.1;
    const banded = (c) => Math.abs(Math.abs(c[1]) - 0.52) < 0.2;
    const bigCount = pattern === 'spiral' || pattern === 'rift' ? 2 : 3;
    for (let i = list.length - 1; i < bigCount; i++) {
      const R = rng.range(0.2, 0.3) * (pattern === 'maelstrom' || pattern === 'rift' ? 0.85 : 1);
      const c = place(R, 1.15, pattern === 'banded' ? banded : i < 2 ? front : null);
      list.push({ c, R, spin: spinFor(c, rng.range(1.15, 1.5)), inflow: 0.3, arms: rng.int(2, 5), twist: rng.range(2.6, 4.4), eye: rng.range(0.12, 0.18), depth: rng.range(0.68, 0.9), phase: rng.range(0, TAU), teal: i === 0 && S.teal > 0.45 ? S.teal * 0.55 : 0 });
    }
    const mediums = clamp(Math.round(S.vortices) - 4 - (pattern === 'spiral' ? 4 : 0), 0, 12);
    for (let i = 0; i < mediums; i++) {
      const R = rng.range(0.11, 0.185), c = place(R, 0.95, pattern === 'banded' ? banded : null);
      list.push({ c, R, spin: spinFor(c, rng.range(0.9, 1.3)), inflow: 0.25, arms: rng.int(2, 4), twist: rng.range(2.0, 3.8), eye: rng.range(0.12, 0.22), depth: rng.range(0.36, 0.7), phase: rng.range(0, TAU), teal: rng.chance(0.2) ? S.teal * 0.4 : 0 });
    }
    // a few large structures must stay readable: fewer small eddies over the spiral and rift worlds
    const smallTarget = pattern === 'spiral' || pattern === 'rift' ? 7 : pattern === 'shredded' ? 16 : 12;
    while (list.length < Math.min(MAXV, mediums + 4 + smallTarget)) {
      const R = rng.range(0.045, 0.092), c = place(R, 0.75);
      list.push({ c, R, spin: spinFor(c, rng.range(0.75, 1.15)), inflow: 0.18, arms: rng.int(1, 3), twist: rng.range(1.4, 3.0), eye: 0.2, depth: rng.range(0.15, 0.45), phase: rng.range(0, TAU), teal: 0 });
    }
    const uVA = new Float32Array(MAXV * 4), uVB = new Float32Array(MAXV * 4), uVC = new Float32Array(MAXV * 4);
    list.forEach((v, i) => {
      uVA.set([v.c[0], v.c[1], v.c[2], v.R], i * 4);
      uVB.set([v.spin, v.inflow, v.arms, v.twist], i * 4);
      uVC.set([v.eye, v.depth, v.phase, v.teal], i * 4);
    });
    // precursor sigil sites: one under the great eye (just off centre), others under deep eyes and at random
    const sites = new Float32Array(32);
    const srng = rngCreate(spec.noiseSeed).fork('sites');
    const maw = list[0];
    sites.set([...around(maw.c, maw.R * 0.07, srng.range(0, TAU)), maw.R * srng.range(0.2, 0.26)], 0);
    for (let i = 1; i < 8; i++) {
      const v = i < (S.pattern === 'binary' ? 2 : 4) ? list[i] : null;
      const c = v ? around(v.c, v.R * 0.05, srng.range(0, TAU)) : srng.unitVector();
      sites.set([...c, v ? v.R * 0.22 : srng.range(0.04, 0.11)], i * 4);
    }
    return { list, uVA, uVB, uVC, sites, mawWorld, side };
  }

  /** places and clocks of the discharges (storm space); the first ones are lit in the default view at time 0 */
  function buildLightning(spec, storm, B, toStorm) {
    const rng = rngCreate(spec.noiseSeed).fork('lightning');
    const toWorld = m3.transpose(toStorm);
    const spots = [];
    storm.list.slice(0, 12).forEach((v) => {
      for (let k = 0; k < 5; k++) spots.push(around(v.c, v.R * rng.range(v.eye * 2.0, 1.25), rng.range(0, TAU)));
    });
    for (let i = 0; i < 36; i++) spots.push(rng.unitVector());
    const facing = (c) => v3.dot(m3.apply(toWorld, c), B.view);
    const visible = spots.map((c, i) => [i, facing(c)]).filter((e) => e[1] > 0.35 && e[1] < 0.97).map((e) => e[0]);
    const chosen = [];
    for (let k = 0; k < 400 && chosen.length < 5 && visible.length; k++) {
      const i = visible[Math.floor(rng.next() * visible.length)];
      if (chosen.every((j) => angleBetween(spots[i], spots[j]) > (k < 200 ? 0.5 : 0.25))) chosen.push(i);
    }
    const slots = [];
    for (let i = 0; i < 8; i++) {
      const period = rng.range(1.9, 4.6);
      slots.push({
        period,
        offset: i < 5 ? rng.range(0.006, 0.045) : rng.range(0.5, period),
        first: i < 5 && chosen[i] !== undefined ? chosen[i] : -1,
        sigma: rng.range(0.045, 0.085), strength: rng.range(0.75, 1.35), warm: rng.next(), key: rng.int(1, 1e9), bolt: i < 6 || rng.chance(0.5),
      });
    }
    // standing charge knots on the eye wall of the great vortex and of the next storm
    const knots = [];
    for (let i = 0; i < 3; i++) {
      const v = storm.list[i === 2 ? 1 : 0];
      knots.push({ c: around(v.c, v.R * v.eye * rng.range(1.8, 2.4), rng.range(0, TAU)), sigma: rng.range(0.024, 0.036), strength: rng.range(0.8, 1.2), rate: rng.range(0.7, 2.2), phase: rng.range(0, TAU) });
    }
    return { spots, slots, knots };
  }

  const hashInt = (a, b) => { let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x85ebca6b)) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return (h ^ (h >>> 15)) >>> 0; };
  /** brightness of a discharge `age` seconds after it starts: three return strokes and an afterglow */
  const strokes = (age) => {
    const f = (t0, tau, a) => (age >= t0 ? a * Math.exp(-(age - t0) / tau) : 0);
    return f(0, 0.075, 1) + f(0.12, 0.05, 0.7) + f(0.26, 0.04, 0.45) + 0.09 * Math.exp(-age / 0.55) * (age < 1.6 ? 1 : 0);
  };

  /** fractal branching discharge templates in a local tangent frame (unit length) */
  function buildBolt(rng) {
    const segs = [];
    const path = (a, b, levels, jag) => {
      let pts = [a, b];
      for (let l = 0; l < levels; l++) {
        const out = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i - 1], q = pts[i];
          const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
          const k = (rng.next() - 0.5) * jag * len;
          out.push([(p[0] + q[0]) / 2 - (dy / (len || 1)) * k, (p[1] + q[1]) / 2 + (dx / (len || 1)) * k, (p[2] + q[2]) / 2 + (rng.next() - 0.5) * len * 0.25], q);
        }
        pts = out;
      }
      return pts;
    };
    const emit = (pts, along0, along1, width, level) => {
      for (let i = 1; i < pts.length; i++) {
        const u0 = (i - 1) / (pts.length - 1), u1 = i / (pts.length - 1);
        const w = width * (1 - 0.65 * u0);
        segs.push([...pts[i - 1], along0 + (along1 - along0) * u0, ...pts[i], along0 + (along1 - along0) * u1, w, level]);
      }
    };
    const main = path([-0.5, 0, 0], [0.5, rng.range(-0.22, 0.22), 0], 6, 0.62);
    emit(main, 0, 0.75, 0.0085, 0);
    const forks = rng.int(4, 7);
    for (let f = 0; f < forks; f++) {
      const i = rng.int(4, main.length - 12);
      const p = main[i], q = main[i + 6];
      const base = Math.atan2(q[1] - p[1], q[0] - p[0]) + (rng.chance(0.5) ? 1 : -1) * rng.range(0.45, 1.15);
      const len = rng.range(0.16, 0.48) * (1 - (i / main.length) * 0.4);
      const end = [p[0] + Math.cos(base) * len, p[1] + Math.sin(base) * len, p[2] + rng.range(-0.1, 0.25)];
      const br = path(p, end, 5, 0.65);
      const a0 = (i / (main.length - 1)) * 0.75;
      emit(br, a0, a0 + len * 0.8, 0.005, 1);
      for (let g = rng.int(0, 2); g > 0; g--) {
        const j = rng.int(3, br.length - 8);
        const s = br[j], t = br[j + 4];
        const ang = Math.atan2(t[1] - s[1], t[0] - s[0]) + (rng.chance(0.5) ? 1 : -1) * rng.range(0.5, 1.2);
        const l2 = len * rng.range(0.25, 0.5);
        emit(path(s, [s[0] + Math.cos(ang) * l2, s[1] + Math.sin(ang) * l2, s[2] + rng.range(-0.06, 0.12)], 4, 0.7), a0 + (j / br.length) * len * 0.8, a0 + len, 0.0028, 2);
      }
    }
    const n = segs.length;
    const A = new Float32Array(n * 4), B = new Float32Array(n * 4), M = new Float32Array(n * 2);
    segs.forEach((s, i) => { A.set(s.slice(0, 4), i * 4); B.set(s.slice(4, 8), i * 4); M.set(s.slice(8, 10), i * 2); });
    return { A, B, M, n };
  }

  /** the rift, if this world has one, placed against the dark side of the default view (world space) */
  function buildRift(spec, B, sunDir) {
    const S = spec.shrouded;
    const rng = rngCreate(spec.noiseSeed).fork('rift');
    const side = v3.dot(sunDir, B.right) > 0 ? -1 : 1;
    const high = rng.chance(0.7) ? 1 : -1;
    const x = side * rng.range(1.56, 1.76), y = high * rng.range(0.52, 0.86), z = -rng.range(0.4, 0.7);
    const at = (a, b, c) => v3.add(v3.add(v3.scale(B.right, a), v3.scale(B.up, b)), v3.scale(B.view, c));
    const gate = S.riftForm === 'gate', k = rng.range(0.88, 1.16);
    return {
      on: false, // no floating rift sticker; S.rift now only deepens the eye glow
      pos: at(x, y, z),
      axis: v3.normalize(at(-side * high * rng.range(0.35, 0.9), 1, rng.range(-0.15, 0.15))),
      size: gate ? [0.52 * k, 0.5 * k] : [0.34 * k, 0.54 * k],
      form: gate ? 1 : 0,
      seed: rng.next(),
      side,
    };
  }

  /** tendril bundles: arcs and streamers, several silhouetted at the limb of the default view */
  function buildTendrils(spec, storm, B, toStorm, rift) {
    const S = spec.shrouded;
    const rng = rngCreate(spec.noiseSeed).fork('tendrils');
    const s0 = (w) => m3.apply(toStorm, w);
    const bundles = [];
    const base = 1.028;
    const make = (dir, loop, reach) => {
      const [t, b] = tangentFrame(dir);
      const a = rng.range(0, TAU);
      const t1 = v3.add(v3.scale(t, Math.cos(a)), v3.scale(b, Math.sin(a)));
      const t2 = v3.cross(dir, t1);
      const mix = (r, u, v) => v3.add(v3.add(v3.scale(dir, r), v3.scale(t1, u)), v3.scale(t2, v));
      if (loop) {
        const span = rng.range(0.2, 0.74), end = v3.normalize(v3.add(v3.scale(dir, Math.cos(span)), v3.scale(t1, Math.sin(span))));
        const h = reach * rng.range(0.65, 1.15), lean = rng.range(-0.24, 0.24);
        return { loose: 0, reach: h, p: [v3.scale(dir, base), mix(base + h * rng.range(1.1, 1.6), -h * 0.12, lean), v3.add(v3.scale(end, base + h * rng.range(1.1, 1.6)), v3.scale(t2, lean)), v3.scale(end, base)] };
      }
      return {
        loose: 1, reach,
        p: [v3.scale(dir, base), mix(base + reach * 0.5, reach * 0.04, 0), mix(base + reach * 0.86, reach * 0.34, reach * rng.range(-0.2, 0.2)),
          mix(base + reach * rng.range(0.86, 1.1), reach * rng.range(0.7, 1.05), reach * rng.range(-0.35, 0.35))],
      };
    };
    // silhouette profile is its own seed fork: two seeds with the same tendril-count control still grow
    // a different crown (height, curl and where the tall wisps sit around the limb).
    const profile = rngCreate(spec.noiseSeed).fork('wisp-profile');
    const reachBias = profile.range(0.75, 1.35), curlBias = profile.range(0.7, 1.5), tallSide = profile.range(0.3, 0.7);
    const count = clamp(Math.round(S.tendrilCount), 0, MAXB - 5);
    const pa0 = rng.range(0, TAU);
    for (let i = 0; i < count; i++) {
      const pa = pa0 + ((i + rng.range(-0.28, 0.28)) / Math.max(1, count)) * TAU;
      const th = rng.range(1.04, 1.76) + 0.06 * (curlBias - 1); // angle from the view axis: near the limb
      const w = v3.add(v3.scale(B.view, Math.cos(th)), v3.scale(v3.add(v3.scale(B.right, Math.cos(pa)), v3.scale(B.up, Math.sin(pa))), Math.sin(th)));
      const loop = rng.chance(0.10);
      const tall = (i + 0.5) / Math.max(1, count) < tallSide ? 1.22 : 0.82;
      bundles.push(make(v3.normalize(s0(w)), loop, (loop ? rng.range(0.1, 0.27) : rng.range(0.2, 0.55)) * S.reach * reachBias * tall));
    }
    // one great prominence lifting far off the limb, away from the rift
    let great = -1;
    if (count > 0) {
      const pa = (rift.side > 0 ? Math.PI : 0) + rng.range(-0.75, 0.35) * (rift.side > 0 ? -1 : 1);
      const th = rng.range(1.32, 1.68);
      const w = v3.add(v3.scale(B.view, Math.cos(th)), v3.scale(v3.add(v3.scale(B.right, Math.cos(pa)), v3.scale(B.up, Math.sin(pa))), Math.sin(th)));
      great = bundles.length;
      bundles.push({ ...make(v3.normalize(s0(w)), rng.chance(0.15), rng.range(0.38, 0.68) * S.reach), great: true });
    }
    // two rising from the great vortex, one from the far side
    const maw = storm.list[0];
    if (count > 0) {
      for (let i = 0; i < 2; i++) bundles.push(make(around(maw.c, maw.R * rng.range(0.28, 0.5), rng.range(0, TAU)), false, rng.range(0.1, 0.2) * S.reach));
      bundles.push(make(rng.unitVector(), false, rng.range(0.3, 0.55) * S.reach));
    }
    if (rift.on && count > 0) {
      for (let i = 0; i < 2; i++) {
        const w = v3.normalize(v3.add(v3.add(v3.scale(B.right, rift.side * rng.range(0.7, 0.95)), v3.scale(B.up, rng.range(0.25, 0.75) + i * 0.15)), v3.scale(B.view, rng.range(-0.1, 0.35))));
        const dir = v3.normalize(s0(w));
        const mid = v3.add(v3.scale(w, 1.45 + i * 0.12), v3.scale(B.up, rng.range(-0.05, 0.25) - i * 0.22));
        const end = v3.add(rift.pos, v3.scale(rift.axis, rng.range(-0.18, 0.18)));
        bundles.push({ loose: 0, reach: 1, toRift: true, mid: v3.add(v3.scale(mid, 0.35), v3.scale(end, 0.65)), end, p: [v3.scale(dir, base), v3.scale(dir, base + rng.range(0.35, 0.55)), s0(mid), s0(end)] });
      }
    }
    const strands = [], motes = [];
    bundles.forEach((bd, b) => {
      const toR = !!bd.toRift;
      const n = toR ? 7 : bd.great ? 17 : 6 + rng.int(0, 3);
      const spread = (toR ? 0.045 : bd.great ? 0.06 + bd.reach * 0.04 : 0.016 + bd.reach * 0.055) * rng.range(0.8, 1.3);
      const bright = toR ? 0.7 : bd.great ? 1.2 : rng.range(0.75, 1.15);
      for (let i = 0; i < n; i++) {
        const lead = i === 0;
        strands.push([b, rng.range(0.5, 1.9) * curlBias * (rng.chance(0.5) ? 1 : -1), rng.next(), lead ? rng.range(0.0072, 0.0105) : rng.range(0.0028, 0.0062),
          lead ? spread * 0.25 : spread * rng.range(0.45, 1.5), (lead ? 1.25 : rng.range(0.4, 1.0)) * bright, rng.next(), 0, bd.loose]);
      }
      strands.push([b, 0.2, rng.next(), toR ? 0.075 : bd.great ? 0.13 : 0.045 + bd.reach * 0.1, 0.004, (bd.great ? 1.1 : 0.8) * bright, rng.next(), 1, bd.loose]);
      const m = Math.round(46 + bd.reach * 90 + (bd.great ? 160 : 0));
      for (let i = 0; i < m; i++) motes.push([b, rng.next(), Math.pow(rng.next(), 1.6) * spread * 2.6, rng.range(0, TAU), rng.range(0.012, 0.055), rng.range(0.0012, 0.0042), rng.next(), Math.pow(rng.next(), 2.2) * 1.5 + 0.12, bd.loose]);
    });
    return { bundles, strands, motes };
  }

  // ================================================================== renderer
  class ShroudedRenderer {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.glu = ctx.glu;
      this.spec = spec;
      const q = ctx.quality;
      const detail = clamp(q.cloudDetail ?? 2, 0, 3);
      this.sizes = {
        deck: Math.min(clamp(q.cubeSize, 256, q.id === 'max' ? 4608 : 1536), this.glu.maxCubeSize),
        preview: Math.min(clamp(q.previewSize, 128, 256), this.glu.maxCubeSize),
      };
      this.defines = {
        STEPS: [44, 64, 92, 140][detail],
        STEP_FINE: ['0.0046', '0.0034', '0.0026', '0.0019'][detail],
        SHADOW_TAPS: [1, 2, 3, 4][detail],
        HAZE_STEPS: [4, 5, 6, 9][detail],
        AUR_STEPS: [14, 18, 26, 38][detail],
      };
      this.textures = null;
      this.noiseTex = null;
      this.stage = 'compile';
      this.stepsDone = 0;
      this.needsRedraw = false;
      this.maps = null;
      this.programsReady = false;
      this.lightP = new Float32Array(MAXF * 4);
      this.lightC = new Float32Array(MAXF * 4);
      this.bundleData = new Float32Array(MAXB * 12);
      this.layout();
      const g = this.glu;
      this.bakePrograms = {
        noise: g.screen(NOISE3D_FS, { name: 'shrouded-noise' }),
        deck: g.screen(DECK_FS, { name: 'shrouded-deck' }),
        flow: g.screen(FLOWMAP_FS, { name: 'shrouded-flow' }),
        ground: g.screen(SURFACE_FS, { name: 'shrouded-ground' }),
      };
      this.programs = {
        volume: g.screen(VOLUME_FS, { name: 'shrouded-volume', defines: this.defines }),
        bolt: g.program(BOLT_VS, BOLT_FS, { name: 'shrouded-bolt' }),
        tendril: g.program(TENDRIL_VS, TENDRIL_FS, { name: 'shrouded-tendril' }),
        mote: g.program(MOTE_VS, MOTE_FS, { name: 'shrouded-mote' }),
        rift: g.program(RIFT_VS, RIFT_FS, { name: 'shrouded-rift' }),
      };
      this.buildBoltMeshes();
    }

    /** CPU side of the world: storm, lightning, rift and tendrils (all from the spec) */
    layout() {
      const spec = this.spec;
      const sun = this.ctx.engine.sunDirection(spec);
      this.basis = viewBasis(spec);
      this.toStorm0 = m3.transpose(this.ctx.engine.rotationFor(spec, 0, sun));
      this.storm = buildStorm(spec, this.basis, this.toStorm0);
      this.lightning = buildLightning(spec, this.storm, this.basis, this.toStorm0);
      this.sunAtLayout = sun;
      this.layoutReach();
    }
    layoutReach() {
      this.rift = buildRift(this.spec, this.basis, this.sunAtLayout);
      this.tendrils = buildTendrils(this.spec, this.storm, this.basis, this.toStorm0, this.rift);
      this.tendrils.bundles.forEach((b, i) => b.p.forEach((p, k) => this.bundleData.set(p, (i * 4 + k) * 3)));
      this.buildTendrilMeshes();
    }
    buildBoltMeshes() {
      const gl = this.glu.gl;
      const rng = rngCreate(this.spec.noiseSeed).fork('bolts');
      this.bolts = [];
      for (let i = 0; i < 8; i++) {
        const b = buildBolt(rng);
        this.bolts.push({
          n: b.n,
          mesh: this.glu.mesh({ attributes: [{ loc: 4, data: b.A, size: 4, divisor: 1 }, { loc: 5, data: b.B, size: 4, divisor: 1 }, { loc: 6, data: b.M, size: 2, divisor: 1 }], count: 4, mode: gl.TRIANGLE_STRIP }),
        });
      }
    }
    buildTendrilMeshes() {
      const gl = this.glu.gl;
      this.strandMesh?.dispose();
      this.moteMesh?.dispose();
      this.strandMesh = this.moteMesh = null;
      const pack = (rows, from, size) => { const a = new Float32Array(rows.length * size); rows.forEach((r, i) => a.set(r.slice(from, from + size), i * size)); return a; };
      const st = this.tendrils.strands, mo = this.tendrils.motes;
      // sheaths first so strands add on top of them (order is irrelevant for additive blending, but keeps it stable)
      if (st.length) {
        this.strandMesh = this.glu.mesh({
          attributes: [{ loc: 4, data: pack(st, 0, 4), size: 4, divisor: 1 }, { loc: 5, data: pack(st, 4, 4), size: 4, divisor: 1 }, { loc: 6, data: pack(st, 8, 1), size: 1, divisor: 1 }],
          count: (SEG + 1) * 2, mode: gl.TRIANGLE_STRIP,
        });
      }
      if (mo.length) {
        this.moteMesh = this.glu.mesh({
          attributes: [{ loc: 4, data: pack(mo, 0, 4), size: 4, divisor: 1 }, { loc: 5, data: pack(mo, 4, 4), size: 4, divisor: 1 }, { loc: 6, data: pack(mo, 8, 1), size: 1, divisor: 1 }],
          count: 4, mode: gl.TRIANGLE_STRIP,
        });
      }
    }

    // ---------------------------------------------------------------- baking
    bakeNoise() {
      const glu = this.glu, gl = glu.gl, N = Math.min(64, glu.max3DSize);
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, tex);
      gl.texStorage3D(gl.TEXTURE_3D, Math.floor(Math.log2(N)) + 1, gl.RGBA8, N, N, N);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.REPEAT);
      const fbo = gl.createFramebuffer();
      const prog = this.bakePrograms.noise;
      prog.use().set({ uSeed: this.spec.noiseSeed >>> 0 });
      glu.resetState();
      for (let z = 0; z < N; z++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
        gl.viewport(0, 0, N, N);
        prog.set({ uZ: (z + 0.5) / N });
        glu.drawFullscreen();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, tex);
      gl.generateMipmap(gl.TEXTURE_3D);
      this.noiseTex = { handle: tex };
    }
    bakeUniforms() {
      const S = this.spec.shrouded, st = this.storm;
      const rng = rngCreate(this.spec.noiseSeed).fork('offsets');
      const tear = S.pattern === 'shredded' || S.pattern === 'torn' ? 1.75 : S.pattern === 'rift' ? 0.85 : 1.0;
      return {
        uCount: st.list.length, uVA: st.uVA, uVB: st.uVB, uVC: st.uVC, uTurb: S.turbulence, uTear: tear,
        uBand: S.pattern === 'banded' ? 1 : 0,
        uOff: [rng.range(-9, 9), rng.range(-9, 9), rng.range(-9, 9)], uSeed: this.spec.noiseSeed >>> 0,
      };
    }
    /** queue one full set of cube maps at the given deck resolution */
    bake(size, done) {
      const glu = this.glu, queue = this.ctx.queue;
      const cube = (s) => glu.textureCube({ size: s, format: 'rgba8', mipmaps: true });
      const set = { deck: cube(size), detail: cube(size), extra: cube(size), flow: cube(Math.min(256, size)), ground: cube(size) };
      this.baking = set;
      const uniforms = this.bakeUniforms();
      const step = () => { this.stepsDone++; };
      glu.bakeCube({ queue, owner: this, program: this.bakePrograms.deck, targets: [set.deck, set.detail, set.extra], uniforms, tile: 256, cost: 4, onDone: step });
      glu.bakeCube({ queue, owner: this, program: this.bakePrograms.flow, targets: [set.flow], uniforms, tile: 256, cost: 1, onDone: step });
      glu.bakeCube({ queue, owner: this, program: this.bakePrograms.ground, targets: [set.ground], uniforms, tile: 256, cost: 2, onDone: () => { step(); this.baking = null; done(set); } });
    }
    swap(set) {
      if (this.textures) Object.values(this.textures).forEach((t) => t.dispose());
      this.textures = set;
      this.disposeMaps();
      this.needsRedraw = true;
    }
    get progress() {
      if (this.stage === 'done') return 1;
      const base = this.stage === 'compile' ? 0 : this.stage === 'preview' ? 0.05 : 0.3;
      if (this.stage !== 'full') return base + this.stepsDone * 0.06;
      return base + 0.69 * Math.max(0, 1 - this.ctx.queue.pending(this) / Math.max(1, this.fullTasks));
    }
    update() {
      if (this.stage === 'compile') {
        if (!Object.values(this.bakePrograms).every((p) => p.ready())) return;
        Object.values(this.bakePrograms).forEach((p) => p.check());
        this.stage = 'preview';
        this.ctx.queue.push(() => this.bakeNoise(), { owner: this, cost: 1, barrier: true });
        this.bake(this.sizes.preview, (set) => {
          this.swap(set);
          if (this.sizes.deck <= this.sizes.preview) { this.stage = 'done'; return; }
          this.stage = 'full';
          this.bake(this.sizes.deck, (full) => { this.swap(full); this.stage = 'done'; });
          this.fullTasks = this.ctx.queue.pending(this);
        });
      }
      if (!this.programsReady && this.textures && Object.values(this.programs).every((p) => p.ready())) this.needsRedraw = true;
    }
    isReady() {
      if (!this.textures || !this.noiseTex) return false;
      if (!this.programsReady) {
        if (!Object.values(this.programs).every((p) => p.ready())) return false;
        Object.values(this.programs).forEach((p) => p.check());
        this.programsReady = true;
      }
      return true;
    }
    isComplete() { return this.stage === 'done' && this.isReady(); }

    // ---------------------------------------------------------------- per frame
    /** lights inside the storm and the discharges to draw at animation time t */
    discharges(t) {
      const S = this.spec.shrouded, L = this.lightning, pal = paletteOf(this.spec);
      const P = this.lightP, C = this.lightC;
      const bolts = [];
      let n = 0;
      const add = (c, h, sigma, rgb, k) => {
        if (n >= MAXF || k <= 0.004) return;
        P.set([c[0] * (1 + h), c[1] * (1 + h), c[2] * (1 + h), 1 / (sigma * sigma)], n * 4);
        C.set([rgb[0] * k, rgb[1] * k, rgb[2] * k, 0], n * 4);
        n++;
      };
      const mixc = (a, b, t2) => [a[0] + (b[0] - a[0]) * t2, a[1] + (b[1] - a[1]) * t2, a[2] + (b[2] - a[2]) * t2];
      const white = [pal.core[0] * 0.34, pal.core[1] * 0.34, pal.core[2] * 0.34];
      const tc = t * Math.max(0, S.stormRate);
      L.slots.forEach((slot, i) => {
        const clock = tc + slot.offset;
        const k = Math.floor(clock / slot.period);
        const age = clock - k * slot.period;
        const e = strokes(age) * slot.strength * S.lightning;
        const h = hashInt(slot.key, k);
        const spot = L.spots[k === 0 && slot.first >= 0 ? slot.first : h % L.spots.length];
        add(spot, 0.033, slot.sigma, mixc(white, pal.fil, 0.3 + 0.5 * slot.warm), e * 2.3);
        if (slot.bolt && e > 0.06 && age < 0.9) {
          const [tx, ty] = tangentFrame(spot);
          const a = ((h >>> 8) % 6283) / 1000;
          const ca = Math.cos(a), sa = Math.sin(a);
          bolts.push({
            template: (h >>> 3) % this.bolts.length, c: spot,
            tx: v3.add(v3.scale(tx, ca), v3.scale(ty, sa)), ty: v3.add(v3.scale(tx, -sa), v3.scale(ty, ca)),
            size: 0.13 + (((h >>> 17) % 1000) / 1000) * 0.2, intensity: Math.min(1.25, e), front: Math.min(1.2, 0.35 + age * 16),
          });
        }
      });
      L.knots.forEach((kn) => {
        const k = 0.72 + 0.28 * Math.sin(t * kn.rate + kn.phase) * Math.sin(t * kn.rate * 2.7 + kn.phase * 1.9);
        add(kn.c, 0.037, kn.sigma, mixc(white, pal.fil, 0.25), kn.strength * k * 1.8 * S.lightning);
      });
      // faint glow where tendrils leave the storm
      for (let i = 0; i < this.tendrils.bundles.length && n < MAXF; i += 3) {
        const p = this.tendrils.bundles[i].p[0];
        add(v3.normalize(p), 0.036, 0.03, pal.fil, 0.28 * S.tendrils * (0.8 + 0.2 * Math.sin(t * 1.3 + i)));
      }
      return { count: n, bolts };
    }

    render(frame) {
      if (!this.isReady()) return;
      const glu = this.glu, S = this.spec.shrouded, pal = paletteOf(this.spec), tex = this.textures;
      const t = frame.time;
      const flow = Math.max(0, S.flow);
      const Q = m3.rotY(0.0075 * t * flow);
      const toStorm = m3.mul(m3.transpose(Q), frame.invRotation);
      const stormToWorld = m3.mul(frame.rotation, Q);
      const lights = this.discharges(t);
      const shellVeil = 1 + H_LOW + H_SPAN * S.height + 0.0065;
      const stormU = [S.density, S.height, S.gaps, S.glow];
      // flow-map phases: at time 0 only the unshifted phase shows, so stills are crisp
      const period = 17, ph = (t * flow) / period;
      const phA = ph - Math.floor(ph), phB = ph + 0.5 - Math.floor(ph + 0.5);
      const wA = 1 - Math.abs(2 * phA - 1);
      const flowK = [(phA - 0.5) * 0.11, (phB - 0.5) * 0.11, wA, 1 - wA];
      // magnetic frame of the aurora, fixed to the ground and seen from storm space
      const tilt = S.auroraTilt * Math.PI / 180;
      const mag = this.magnetic || (this.magnetic = (() => { const r = rngCreate(this.spec.noiseSeed).fork('magnetic'); return r.range(0, TAU); })());
      const axisObj = [Math.sin(tilt) * Math.cos(mag), Math.cos(tilt), Math.sin(tilt) * Math.sin(mag)];
      const axis = m3.apply(m3.transpose(Q), axisObj);
      const [e1, e2] = tangentFrame(axis);
      const deckSize = tex.deck.width;

      glu.resetState();
      frame.bindTarget();
      glu.depth(false, false);
      // No detached lens/gate quad: the "rift" is now the eye's inner glow on the surface itself.
      // The rift program and spec field are kept so existing controls/fields still load, but nothing is drawn.

      glu.blend('transmit');
      const maw = this.storm.list[0];
      this.programs.volume.use().set(frame.uniforms).set({
        uDeck: tex.deck, uDetail: tex.detail, uExtra: tex.extra, uFlowMap: tex.flow, uSurface: tex.ground, uNoise: this.noiseTex,
        uToStorm: toStorm, uStormToObj: Q,
        uLowRot: m3.axisAngle(v3.normalize([0.32, 0.9, -0.29]), 0.83 - 0.0042 * t * flow),
        uVeilRot: m3.axisAngle(v3.normalize([0.18, 0.97, 0.15]), 2.1 + 0.011 * t * flow),
        uAurFrame: m3.fromColumns(e1, e2, axis),
        uDeep: pal.deep, uBase: pal.base, uMid: pal.mid, uBright: pal.bright, uFil: pal.fil, uCore: pal.core, uGlow: pal.glow, uHazeCol: pal.haze, uTeal: accentOf(this.spec), uCrust: pal.crust,
        uStorm: stormU,
        uShell: [shellVeil + 0.0035, shellVeil, shellVeil + 0.006, 0],
        uLook: [S.filaments, S.surface, S.haze, S.corona],
        uAur: [S.aurora, S.auroraOval * Math.PI / 180, 0.02, 0.12 + 0.12 * S.teal],
        uFlowK: flowK,
        uMaw: [maw.c[0], maw.c[1], maw.c[2], maw.R],
        uMisc: [S.resonance + 0.5 * Math.max(0, S.rift), 0.12 + 0.25 * S.teal, Math.PI / 2 / deckSize, 2.7],
        uGroundTexel: Math.PI / 2 / tex.ground.width,
        uSites: this.storm.sites, uSigilSeed: this.spec.noiseSeed >>> 0,
        uFlashP: this.lightP, uFlashC: this.lightC, uFlashN: lights.count,
      });
      glu.drawFullscreen();

      glu.blend('additive');
      if (lights.bolts.length && S.lightning > 0) {
        const bolt = this.programs.bolt;
        bolt.use().set(frame.uniforms).set({
          uDeck: tex.deck, uStorm: stormU, uStormToWorld: stormToWorld,
          uColor: pal.fil, uHot: [pal.core[0] * 0.36 + pal.fil[0] * 0.4, pal.core[1] * 0.36 + pal.fil[1] * 0.4, pal.core[2] * 0.36 + pal.fil[2] * 0.4],
        });
        for (const b of lights.bolts) {
          bolt.set({ uC: b.c, uTx: b.tx, uTy: b.ty, uBolt: [b.size, b.intensity * 1.15, b.front, 0.0012] });
          this.bolts[b.template].mesh.draw(this.bolts[b.template].n);
        }
      }
      if (S.tendrils > 0 && this.strandMesh) {
        // bundles bound to the rift follow it while the world turns underneath
        this.tendrils.bundles.forEach((bd, i) => {
          if (!bd.toRift) return;
          this.bundleData.set(m3.apply(toStorm, bd.mid), (i * 4 + 2) * 3);
          this.bundleData.set(m3.apply(toStorm, bd.end), (i * 4 + 3) * 3);
        });
        this.programs.tendril.use().set(frame.uniforms).set({
          uB: this.bundleData, uStormToWorld: stormToWorld, uNoise: this.noiseTex,
          uBright: pal.bright, uFil: pal.fil, uCore: pal.core, uGlow: pal.glow, uTeal: accentOf(this.spec), uTendril: S.tendrils,
        });
        this.strandMesh.draw(this.tendrils.strands.length);
        if (this.moteMesh) {
          this.programs.mote.use().set(frame.uniforms).set({ uB: this.bundleData, uStormToWorld: stormToWorld, uFil: pal.fil, uCore: pal.core, uTeal: accentOf(this.spec), uTendril: S.tendrils });
          this.moteMesh.draw(this.tendrils.motes.length);
        }
      }
      glu.resetState();
    }

    // ---------------------------------------------------------------- instance contract
    cameraDefaults() { return { ...this.spec.camera, target: [0, 0, 0] }; }
    onSpecChange(spec, paths) {
      const rebuild = (p) => /^(typeId|seed|noiseSeed|shrouded$|shrouded\.(variant|pattern|vortices|turbulence|heroSize|heroArms|chirality|teal))/.test(p);
      if (paths.some(rebuild)) return false;
      this.spec = spec;
      if (paths.some((p) => /^shrouded\.(tendrilCount|reach|rift|riftForm)/.test(p))) this.layoutReach();
      if (paths.some((p) => /^shrouded\.(palette|density|height|gaps)/.test(p))) this.disposeMaps();
      this.needsRedraw = true;
      return true;
    }
    controls() {
      const s = (path, label, group, min, max, step = 0.01) => ({ path: `shrouded.${path}`, label, group, min, max, step });
      return [
        { path: 'shrouded.palette', label: 'Storm hue', group: 'Storm', type: 'select', options: [['amethyst', 'Amethyst'], ['indigo', 'Void indigo'], ['magenta', 'Wine magenta'], ['ashen', 'Ashen violet'], ['ultraviolet', 'Ultraviolet'], ['orchid', 'Orchid']] },
        s('density', 'Storm density', 'Storm', 0.35, 1.5),
        s('height', 'Tower height', 'Storm', 0.4, 1.35),
        s('gaps', 'Surface glimpses', 'Storm', 0, 1),
        { path: 'shrouded.pattern', label: 'Storm pattern', group: 'Storm', type: 'select', options: [['maelstrom', 'Great eye'], ['binary', 'Twin eyes'], ['spiral', 'Spiral'], ['banded', 'Banded'], ['rift', 'Central rift'], ['shredded', 'Shredded veil'], ['swarm', 'Swarm'], ['torn', 'Torn veil']] },
        s('vortices', 'Vortices', 'Storm', 4, 16, 1),
        s('heroSize', 'Great vortex size', 'Storm', 0.2, 0.7),
        s('heroArms', 'Spiral arms', 'Storm', 1, 6, 1),
        s('turbulence', 'Turbulence', 'Storm', 0, 2.2, 0.05),
        s('glow', 'Inner glow', 'Psionic energy', 0, 2.5, 0.05),
        s('filaments', 'Filaments', 'Psionic energy', 0, 2.5, 0.05),
        s('resonance', 'Resonance rings', 'Psionic energy', 0, 2.5, 0.05),
        s('teal', 'Otherworld teal', 'Psionic energy', 0, 1),
        s('surface', 'Ground glow', 'Psionic energy', 0, 3, 0.05),
        s('lightning', 'Lightning', 'Weather', 0, 2.5, 0.05),
        s('stormRate', 'Strike rate', 'Weather', 0, 3, 0.05),
        s('aurora', 'Aurora', 'Weather', 0, 2.5, 0.05),
        s('auroraOval', 'Auroral oval (deg)', 'Weather', 10, 45, 1),
        s('auroraTilt', 'Magnetic tilt (deg)', 'Weather', 0, 60, 1),
        s('haze', 'Limb haze', 'Weather', 0, 3, 0.05),
        s('corona', 'Corona', 'Weather', 0, 2.5, 0.05),
        s('tendrils', 'Tendril glow', 'Reach', 0, 2.5, 0.05),
        s('tendrilCount', 'Tendrils', 'Reach', 0, 13, 1),
        s('reach', 'Tendril reach', 'Reach', 0.4, 1.8, 0.05),
        s('flow', 'Storm speed', 'Motion', 0, 4, 0.05),
        { path: 'display.rotationSpeed', label: 'Rotation', group: 'Motion', min: 0, max: 0.06, step: 0.001 },
        { path: 'display.axialTilt', label: 'Axial tilt', group: 'Motion', min: -1.2, max: 1.2, step: 0.01 },
      ];
    }
    /** colour, storm-top height and emission maps for export and survey views, plus the raw bake */
    getMaps() {
      const tex = this.textures;
      if (!tex || this.stage !== 'done') return [];
      if (!this.maps) {
        const glu = this.glu, S = this.spec.shrouded, pal = paletteOf(this.spec);
        const size = Math.min(1024, tex.deck.width);
        const cube = (format) => glu.textureCube({ size, format, mipmaps: true });
        const maps = { color: cube('srgb8a8'), height: cube('r16f'), glow: cube('rgba16f') };
        const prog = WS.core.Passes.screen(glu, MAP_FS, { name: 'shrouded-maps' });
        glu.resetState();
        for (let face = 0; face < 6; face++) {
          glu.framebuffer([maps.color, maps.height, maps.glow], { face });
          prog.use().set({
            uDeck: tex.deck, uDetail: tex.detail, uExtra: tex.extra, uFace: face, uFaceSize: size, uStorm: [S.density, S.height, S.gaps, S.glow],
            uDeep: pal.deep, uBase: pal.base, uMid: pal.mid, uBright: pal.bright, uFil: pal.fil, uCore: pal.core, uGlow: pal.glow, uTeal: accentOf(this.spec),
          });
          glu.drawFullscreen();
        }
        this.ctx.gl.bindFramebuffer(this.ctx.gl.FRAMEBUFFER, null);
        Object.values(maps).forEach((m) => m.generateMipmaps());
        this.maps = maps;
      }
      return [
        { name: 'albedo', label: 'Storm-top colour', texture: this.maps.color, kind: 'color' },
        { name: 'height', label: 'Storm-top height', texture: this.maps.height, kind: 'height' },
        { name: 'emissive', label: 'Psionic emission', texture: this.maps.glow, kind: 'color' },
        { name: 'storm', label: 'Storm field (height, cover, charge, vortex filaments)', texture: tex.deck, kind: 'data' },
        { name: 'flow', label: 'Storm flow field', texture: tex.flow, kind: 'data' },
        { name: 'surface', label: 'Ground relief and fissures', texture: tex.ground, kind: 'data' },
      ];
    }
    disposeMaps() {
      if (!this.maps) return;
      Object.values(this.maps).forEach((m) => m.dispose());
      this.maps = null;
    }
    dispose() {
      this.ctx.queue.clear(this);
      this.disposeMaps();
      if (this.textures) Object.values(this.textures).forEach((t) => t.dispose());
      if (this.baking) Object.values(this.baking).forEach((t) => t.dispose());
      this.textures = this.baking = null;
      if (this.noiseTex) { this.ctx.gl.deleteTexture(this.noiseTex.handle); this.noiseTex = null; }
      this.bolts?.forEach((b) => b.mesh.dispose());
      this.strandMesh?.dispose();
      this.moteMesh?.dispose();
      this.bolts = this.strandMesh = this.moteMesh = null;
    }
  }

  WS.registerFamily('shrouded', { async create(ctx, spec) { return new ShroudedRenderer(ctx, spec); } });
})();
