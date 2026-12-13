// Gas / ice giant bake pipeline (cube maps, tiled through ctx.queue).
//   1. velocity cube: divergence-free flow v = p x grad(psi) from zonal jets (meandering, optional polar
//      hexagon), anisotropic curl turbulence, a field of coherent eddies and analytic vortices.
//   2. colour pass: every texel is traced backwards through that flow (RK2); colour, cloud height and the
//      aux masks are synthesised at the origin of the trajectory, with line-integral streaks along it.
//   3. warp cube: short-trace displacement used by the renderer to grow flow-aligned detail in close-ups.
//
// textures.color    srgb8a8  rgb = linear disc-centre albedo, a = cloud-top height 0..1
// textures.aux      rgba8    r = high haze/cirrus density, g = storm (lightning) mask,
//                            b = turbulence (close-up detail strength), a = advected patchiness (thermal)
// textures.warp     rgba16f  xyz = advected origin minus direction, w = streak value
// textures.velocity rgba16f  xyz = tangential velocity (fastest jet ~1), w = turbulence
(function () {
  'use strict';
  const WS = window.WS;
  const M = WS.core.math;
  const G = WS.glsl;
  const DEG = Math.PI / 180;
  const MAX_VORTEX = 96;
  const WIND_N = 1024;
  WS.gen.gas = WS.gen.gas || {};

  // =========================================================================
  // GLSL
  // =========================================================================
  G.gasFlow = `
#include "noise"
uniform uint uSeed;
uniform highp sampler2D uWind;     // 1024x1: u, psi, turbulence, 0 (indexed by latitude)
uniform highp sampler2D uVortex;   // MAX_VORTEX x 7
uniform int uVortexCount;
uniform vec4 uMeander;             // amplitude (rad), frequency, wave amplitude, wave number
uniform vec4 uHexParam;            // on, latitude of the jet (rad), phase, 0
uniform vec4 uWake[8];             // centre direction, east radius
uniform vec4 uWakeB[8];            // north radius, boost, 0, 0
uniform int uWakeCount;

vec4 windAt(float lat) {
  float x = clamp(lat / PI + 0.5, 0.0, 1.0) * float(${WIND_N - 1});
  int i = int(floor(x)); float f = x - float(i);
  return mix(texelFetch(uWind, ivec2(i, 0), 0), texelFetch(uWind, ivec2(min(i + 1, ${WIND_N - 1}), 0), 0), f);
}
float latOf(vec3 p) { return atan(p.y, length(p.xz) + 1e-9); }
float lonOf(vec3 p) { return atan(-p.z, p.x + 1e-7); }
float wrapAngle(float a) { return a - TAU * floor((a + PI) / TAU); }
// latitude used by the winds and the band palette: meandering jets, equatorial waves, polar hexagon
float latWarp(vec3 p) {
  float lat = latOf(p);
  float f = uMeander.y;
  lat += uMeander.x * (gnoise(p * vec3(f, f * 2.1, f), uSeed + 11u) * 1.6 + gnoise(p * vec3(f, f * 2.1, f) * 2.37 + 4.1, uSeed + 12u) * 0.7);
  if (uMeander.z > 0.0) {
    float ph = 2.5 * gnoise(p * 2.1 + 3.0, uSeed + 13u);
    lat += uMeander.z * sin(lonOf(p) * uMeander.w + ph) * exp(-p.y * p.y * 22.0);
  }
  if (uHexParam.x > 0.5 && p.y > 0.75) {
    float colat = HALF_PI - latOf(p);
    float cj = HALF_PI - uHexParam.y;
    float tri = 0.5235988 * 0.5 * (1.0 + asin(0.945 * cos(6.0 * (lonOf(p) + uHexParam.z))) / asin(0.945));
    float win = smoothstep(0.2 * cj, 0.7 * cj, colat) * (1.0 - smoothstep(1.35 * cj, 2.1 * cj, colat));
    float warped = colat * cos(tri) / 0.955;
    lat += (colat - mix(colat, warped, win));
  }
  return clamp(lat, -HALF_PI, HALF_PI);
}
vec4 vtx(int i, int k) { return texelFetch(uVortex, ivec2(i, k), 0); }
void vortexFrame(vec3 c, float ang, out vec3 E, out vec3 N) {
  E = normalize(cross(vec3(0.0, 1.0, 0.0), c) + vec3(0.0, 0.0, -1e-6)); N = cross(c, E);
  float cs = cos(ang), sn = sin(ang); vec3 e2 = E * cs + N * sn; N = N * cs - E * sn; E = e2;
}
// turbulent wake weight and its gradient
float wakeAt(vec3 p, out vec3 grad) {
  float m = 0.0; grad = vec3(0.0);
  for (int k = 0; k < 8; k++) {
    if (k >= uWakeCount) break;
    vec3 c = uWake[k].xyz;
    if (dot(p, c) < 0.55) continue;
    vec3 E, N; vortexFrame(c, 0.0, E, N);
    vec3 d = p - c;
    float x = dot(d, E) / uWake[k].w, y = dot(d, N) / uWakeB[k].x;
    float g = uWakeB[k].y * exp(-(x * x * x * x + y * y));
    m += g;
    grad += g * (-4.0 * x * x * x / uWake[k].w * E - 2.0 * y / uWakeB[k].x * N);
  }
  return m;
}
`;

  const VELOCITY_FS = `
#define HALF_PI 1.5707963267949
#include "gasFlow"
#include "cube"
uniform int uFace;
uniform float uFaceSize;
uniform vec4 uTurb;   // speed, zonal stretch, polar boost, polar start (rad)
uniform vec4 uEddy;   // speed, frequency, stretch, 0
uniform vec4 uBillow[10];  // latitude (rad), wave number, amplitude, half width (rad)
uniform int uBillowCount;
out vec4 o;
void main() {
  vec3 p = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  vec3 t1 = normalize(cross(abs(p.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), p)), t2 = cross(p, t1);
  // zonal jets along the warped latitude
  const float e = 0.0016;
  float lw = latWarp(p);
  vec3 gradLat = (t1 * (latWarp(normalize(p + t1 * e)) - latWarp(normalize(p - t1 * e)))
                + t2 * (latWarp(normalize(p + t2 * e)) - latWarp(normalize(p - t2 * e)))) / (2.0 * e);
  vec4 w = windAt(lw);
  float psi = w.g;
  vec3 grad = -w.r * gradLat;
  // turbulence mask (belts, poles, wakes) and its gradient, so the field stays divergence free
  float lat = latOf(p);
  vec3 north = normalize(vec3(0.0, 1.0, 0.0) - p * p.y + vec3(1e-6, 0.0, 0.0));
  float m = 0.16 + windAt(lat).b;
  vec3 gm = north * (windAt(lat + 0.012).b - windAt(lat - 0.012).b) / 0.024;
  float pa = smoothstep(uTurb.w - 0.08, uTurb.w + 0.3, abs(lat));
  m += uTurb.z * pa;
  gm += north * sign(lat) * uTurb.z * (smoothstep(uTurb.w - 0.08, uTurb.w + 0.3, abs(lat) + 0.01) - pa) / 0.01;
  vec3 gw; float wake = wakeAt(p, gw);
  m += wake; gm += gw;
  // multi-octave curl turbulence, stretched along latitude circles
  float psiT = 0.0; vec3 gradT = vec3(0.0);
  float f = 5.5, amp = uTurb.x, s = uTurb.y;
  for (int i = 0; i < 4; i++) {
    vec3 sc = vec3(f, f * s, f);
    vec4 n = gnoised(p * sc + float(i) * 17.31, uSeed + 31u + uint(i));
    float k = amp / (f * s * 0.62);
    psiT += k * n.x; gradT += k * n.yzw * sc;
    f *= 2.17; amp *= i < 2 ? 0.74 : 0.62;
  }
  // coherent eddies on two scales (compact vortices on a jittered lattice)
  for (int j = 0; j < 2; j++) {
    float F = uEddy.y * (j == 0 ? 1.0 : 2.35);
    vec3 sc = vec3(F, F * uEddy.z, F);
    vec3 g = p * sc;
    ivec3 base = ivec3(floor(g - 0.5));
    for (int c = 0; c < 8; c++) {
      ivec3 cell = base + ivec3(c & 1, (c >> 1) & 1, (c >> 2) & 1);
      vec3 h = hash3(cell, uSeed + 131u + uint(j) * 7u);
      vec3 d = g - (vec3(cell) + 0.5 + (h - 0.5) * 0.7);
      float r2 = dot(d, d) / 0.49;
      if (r2 >= 1.0) continue;
      vec3 h2 = hash3(cell, uSeed + 177u + uint(j) * 7u);
      if (h2.z > 0.62) continue;
      float v = uEddy.x * (h2.x < 0.5 ? -1.0 : 1.0) * (0.55 + 1.1 * h2.y) * (j == 0 ? 1.0 : 0.7);
      float k = v * 0.41 / (F * uEddy.z);
      float q = 1.0 - r2;
      psiT += k * q * q * q;
      gradT += k * 3.0 * q * q * (-2.0 * d / 0.49) * sc;
    }
  }
  psi += m * psiT;
  grad += m * gradT + psiT * gm;
  // shear billows: Kelvin-Helmholtz wave trains riding the jet boundaries
  for (int k = 0; k < 10; k++) {
    if (k >= uBillowCount) break;
    float wd = uBillow[k].w, dl = lw - uBillow[k].x;
    if (abs(dl) > 3.5 * wd) continue;
    float waves = uBillow[k].y, A = uBillow[k].z;
    vec4 n = gnoised(p * 6.0 + float(k) * 3.17, uSeed + 241u);
    vec4 n2 = gnoised(p * 2.6 + float(k) * 5.71, uSeed + 243u);
    float phase = waves * lonOf(p) + 3.0 * n.x;
    vec3 gradPhase = waves * vec3(p.z, 0.0, -p.x) / max(dot(p.xz, p.xz), 1e-5) + 18.0 * n.yzw;
    float patchy = clamp(0.45 + 2.0 * n2.x, 0.0, 1.4);
    vec3 gradPatchy = (patchy > 0.0 && patchy < 1.4) ? 5.2 * n2.yzw : vec3(0.0);
    float env = exp(-pow2(dl / wd)), sn = sin(phase), cs = cos(phase);
    psi += A * patchy * env * sn;
    grad += A * (patchy * env * cs * gradPhase + sn * env * (gradPatchy - patchy * 2.0 * dl / (wd * wd) * gradLat));
  }
  // vortices: replace the background locally and add their own swirl
  for (int i = 0; i < ${MAX_VORTEX}; i++) {
    if (i >= uVortexCount) break;
    vec4 t0 = vtx(i, 0), t6 = vtx(i, 6);
    if (dot(p, t0.xyz) < t6.z) continue;
    vec4 t1v = vtx(i, 1);
    vec3 E, N; vortexFrame(t0.xyz, t6.x, E, N);
    vec3 d = p - t0.xyz;
    float x = dot(d, E), y = dot(d, N), a = t0.w, b = t1v.x, rm = t1v.z;
    float rho = length(vec2(x / a, y / b));
    vec3 gradRho = (x / (a * a) * E + y / (b * b) * N) / max(rho, 1e-4);
    float xr = rho / rm, ex = exp(1.5 * (1.0 - xr * xr));
    float Phi = ex * (xr * xr / 3.0 + 2.0 / 9.0);
    vec3 gradPhi = -(xr * xr * xr) * ex * gradRho / rm;
    float rn = rho / 1.25, wgt = exp(-pow(rn, 6.0));
    vec3 gradW = -wgt * 6.0 * pow(rn, 5.0) / 1.25 * gradRho;
    float psiC = windAt(t6.w).g;
    float amp2 = t1v.y * rm * b;
    grad = grad * (1.0 - wgt) + gradW * (psiC - psi) - amp2 * gradPhi;
    psi = mix(psi, psiC, wgt) - amp2 * Phi;
  }
  grad -= p * dot(grad, p);
  o = vec4(cross(p, grad), m);
}
`;

  const TRACE_COMMON = `
#define HALF_PI 1.5707963267949
#include "gasFlow"
#include "cube"
uniform int uFace;
uniform float uFaceSize;
uniform samplerCube uVel;
uniform int uSteps;
uniform float uTravel;
uniform float uFreq;   // source frequency scale (follows the texture resolution)
uniform float uStreakMix; // 1 = legacy line-integral streaks; lower for hot worlds with brushed paint
float wisp(vec3 x) {
  return gnoise(x * vec3(30.0, 86.0, 30.0) * uFreq, uSeed + 201u) + 0.55 * gnoise(x * vec3(66.0, 178.0, 66.0) * uFreq + 7.0, uSeed + 202u);
}
`;

  const COLOR_FS = TRACE_COMMON + `
uniform sampler2D uPalette;
uniform vec4 uLook;      // edge noise, chroma, detail, streak
uniform vec4 uLook2;     // cells, cell frequency, pop-ups, filament
uniform vec4 uPolar;     // start (rad), blend, contrast, zone ribbon strength
uniform vec3 uCellColor, uPolarColor, uPolarAccent;
uniform vec4 uCirrus;    // amount, frequency, contrast, frequency / authored frequency
uniform vec4 uFest;      // latitude (rad), count, tail length (rad), strength
uniform float uFestStyle; // 1 = broken, short hot spots; 0 = legacy long tails
uniform float uFestLon[16];
uniform vec3 uFestColor, uFestBright;
uniform vec4 uTail;      // latitude, longitude, length, strength
uniform vec3 uTailColor;
uniform vec4 uCompanion; // centre direction, strength
uniform vec2 uCompanionSize;
uniform vec4 uHood;      // signed latitude of the hood edge (rad), strength, 0, 0
uniform vec3 uHoodColor;
uniform vec3 uHexColor;
uniform int uSamples;
uniform float uThreads;   // gas.look.threads: long fine filaments drawn along the belts (0 = off)
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oAux;

vec4 pal(int row, float lat) {
  float u = clamp(lat / PI + 0.5, 0.0, 1.0) * (1023.0 / 1024.0) + 0.5 / 1024.0;
  return textureLod(uPalette, vec2(u, (float(row) + 0.5) / 3.0), 0.0);
}
float fb(vec3 q, int oct, float gain, uint s, float fp) { return fbmAA(q, oct, gain, uSeed + s, fp); }

void synthesize(vec3 p, float texel, out vec4 outColor, out vec4 outAux) {
  // ---- backward trace --------------------------------------------------------
  vec3 x = p, xs = p;
  float ds = uTravel / float(uSteps);
  int shortAt = max(1, uSteps / 4);
  float streak = 0.0, wsum = 0.0;
  for (int i = 0; i < 352; i++) {
    if (i >= uSteps) break;
    vec3 v = textureLod(uVel, x, 0.0).xyz;
    vec3 mid = normalize(x - 0.5 * ds * v);
    x = normalize(x - ds * textureLod(uVel, mid, 0.0).xyz);
    if (i + 1 == shortAt) xs = x;
    if ((i % 5) == 2) { float w = 1.0 - 0.75 * float(i) / float(uSteps); streak += w * wisp(x); wsum += w; }
  }
  streak = streak / max(wsum, 1e-3) * 2.6;
  if (uStreakMix < 0.999) streak *= uStreakMix; // gated: other types keep the exact legacy value
  // footprint used to band-limit the sources. A smooth estimate from the local shear: screen derivatives of
  // the traced position are constant per 2x2 quad and would print saw-tooth edges.
  vec3 north = normalize(vec3(0.0, 1.0, 0.0) - p * p.y + vec3(1e-5, 0.0, 0.0));
  float shear = length(textureLod(uVel, normalize(p + north * 0.012), 0.0).xyz - textureLod(uVel, normalize(p - north * 0.012), 0.0).xyz) / 0.024;
  float stretch = min(shear * uTravel * 0.12, 1.3);
  float fp = texel * (0.9 + stretch);
  float fps = texel * (0.85 + stretch * 0.4);
  vec3 vHere = textureLod(uVel, p, 0.0).xyz;
  float lat = latOf(p);

  // ---- band coordinate ---------------------------------------------------------
  float lat0 = latWarp(x), latS = latWarp(xs);
  float turbL = windAt(latS).b;
  float e1 = fb(x * vec3(4.6, 12.0, 4.6) + 3.1, 5, 0.55, 41u, fp * 12.0);
  float e2 = fb(xs * vec3(15.0, 36.0, 15.0) + 9.7, 4, 0.55, 43u, fps * 36.0);
  float latC = mix(latS, lat0, 0.6) + uLook.x * (0.017 * e1 + 0.0075 * e2) * (0.45 + turbL);

  // where the flow is strongly sheared the band coordinate varies below texel scale: average the palette
  float spread = texel * stretch * 0.7;
  vec4 A = (pal(0, latC - spread) + pal(0, latC) + pal(0, latC + spread)) / 3.0;
  vec4 B = pal(1, latC), C = pal(2, latC);
  vec3 col = A.rgb;
  float h = A.a;
  float turb = B.a, upperB = C.r, stormB = C.g, det = C.b, belt = C.a;

  // ---- chromophore patches, structure and streaks ------------------------------
  float ch = fb(x * vec3(3.0, 9.5, 3.0) + 11.0, 4, 0.56, 51u, fp * 9.5);
  float ch2 = fb(x * vec3(8.5, 27.0, 8.5) + 5.0, 4, 0.56, 53u, fp * 27.0);
  float acc = smoothstep(-0.04, 0.4, ch + 0.65 * ch2 + 0.1 * (turb - 0.5));
  col = mix(col, B.rgb, acc * uLook.y);
  float d1 = fb(x * vec3(13.0, 35.0, 13.0) * uFreq, 5, 0.6, 57u, fp * 35.0 * uFreq);
  float d2 = fb(xs * vec3(44.0, 96.0, 44.0) * uFreq, 3, 0.55, 59u, fps * 96.0 * uFreq);
  float dstr = uLook.z * det;
  col *= 1.0 + dstr * (0.2 * d1 + 0.13 * d2 * (0.4 + turb));
  float st = clamp(streak, -1.0, 1.0);
  col *= 1.0 + uLook.w * det * 0.17 * st;
  // lighter filaments lean white, darker ones lean toward the accent colour
  col = mix(col, vec3(dot(col, vec3(0.33))) * 1.16 + col * 0.12, saturate(st * 0.9 - 0.15) * 0.22 * uLook.w * det);
  col = mix(col, B.rgb * 0.85, saturate(-st * 0.9 - 0.2) * 0.3 * uLook.w * det * (0.3 + turb));
  // threads: noise stretched along the belts, read where the air was a short while ago (far enough back to curl into the storms,
  // near enough to stay whole lines: after the long trace it is shredded into grain).  They weave in the neighbouring bands' colours
  if (uThreads > 0.001) {
    float tr = fb(xs * vec3(6.0, 40.0, 6.0) * uFreq + 4.0, 3, 0.62, 301u, fps * 40.0 * uFreq)
             + 0.75 * fb(xs * vec3(13.0, 96.0, 13.0) * uFreq + 8.0, 3, 0.6, 303u, fps * 96.0 * uFreq)
             + 0.5 * fb(xs * vec3(32.0, 220.0, 32.0) * uFreq + 2.0, 2, 0.6, 305u, fps * 220.0 * uFreq);
    tr = clamp(tr * 2.4, -1.0, 1.0);
    float kt = uThreads * (0.15 + 0.85 * smoothstep(0.3, 1.0, turb)) * det;   // (in calm zones level threads read as brush strokes)
    col = mix(col, pal(0, latC + tr * 0.035).rgb, saturate(kt * 0.8));
    col *= 1.0 + 0.36 * kt * tr;
    h += 0.04 * kt * tr;
  }
  // fine folded lanes (ridged noise through the long trace) in turbulent belts
  float ln = fb(x * vec3(10.0, 30.0, 10.0) + vec3(0.0, 3.0 * d1, 0.0), 4, 0.55, 61u, fp * 30.0) * 2.4;
  float lanes = exp(-pow2(ln / (0.3 + 0.3 * stretch)));
  float laneAmt = saturate(turb - 0.35) * uLook2.w;
  col = mix(col, mix(B.rgb, uCellColor, smoothstep(-0.14, 0.14, ch2)), lanes * laneAmt * (0.3 - 0.1 * stretch));
  h += dstr * (0.07 * d1 + 0.05 * d2) + 0.05 * st * det + 0.07 * lanes * laneAmt;
  // calm zones carry pale ribbons and faint darker veins
  float calm = saturate(1.15 - turb) * det * uPolar.w;
  float zw = fb(x * vec3(7.0, 62.0, 7.0) * uFreq + vec3(0.0, 2.2 * d1, 0.0), 4, 0.58, 66u, fp * 62.0 * uFreq);
  float zv = fb(x * vec3(21.0, 90.0, 21.0) * uFreq + vec3(1.7 * zw, 0.0, 0.0), 3, 0.55, 67u, fp * 90.0 * uFreq);
  col = mix(col, uCellColor, smoothstep(0.04, 0.3, zw + 0.5 * zv) * calm * 0.46);
  col = mix(col, B.rgb * 0.9, smoothstep(0.05, 0.3, -zw - 0.4 * zv) * calm * 0.42);
  h += (zw + 0.5 * zv) * 0.08 * calm;

  float stormMask = stormB * saturate(0.45 + 1.4 * ch2 + 0.8 * d2);
  float upperAdd = 0.0;
  // small bright convective puffs scattered through the deck
  if (uLook2.z > 0.01) {
    vec4 wq = worley(normalize(mix(xs, x, 0.2)) * 58.0 * uFreq + d2 * 0.9, uSeed + 69u, 1.0);
    float on = step(1.0 - 0.07 * uLook2.z * (0.35 + turb), wq.z);
    float pp = on * smoothstep(0.34, 0.05, wq.x + 0.3 * d2 + 0.1 * st) * (0.5 + 0.5 * wq.w);
    col = mix(col, uCellColor, pp * 0.7);
    h += pp * 0.22;
    upperAdd += pp * 0.25;
  }

  // ---- turbulent wakes ----------------------------------------------------------
  vec3 gwk; float wake = wakeAt(xs, gwk);
  if (wake > 0.02) {
    float wn = fb(x * vec3(19.0, 30.0, 19.0) + 2.0, 5, 0.58, 63u, fp * 30.0);
    float wr = 1.0 - abs(fb(x * 14.0 + wn * 1.7, 4, 0.55, 65u, fp * 14.0) * 2.2);
    float k = saturate(wake * 0.75);
    col = mix(col, uCellColor, k * smoothstep(0.45, 0.95, wr) * 0.62);
    // folded darker lanes: tinted toward the belt colour, never a flat dark patch
    col = mix(col, mix(B.rgb, col, 0.45) * 0.96, k * smoothstep(-0.02, 0.42, -wn) * 0.55);
    h += k * (wr - 0.55) * 0.11;
    stormMask += k * smoothstep(0.7, 1.0, wr);
  }

  // ---- hexagon ---------------------------------------------------------------------
  if (uHexParam.x > 0.5 && p.y > 0.75) {
    float edge = uHexParam.y;
    float inHex = smoothstep(edge - 0.004, edge + 0.014, mix(latS, latWarp(p), 0.65));
    vec3 hc = uHexColor * (1.0 + 0.12 * d1 + 0.1 * st);
    col = mix(col, hc, inHex * 0.8);
    float lw2 = latWarp(p) + 0.003 * e2;
    col *= 1.0 - 0.22 * exp(-pow2((lw2 - edge + 0.006) / 0.006));
    col = mix(col, uHexColor * 1.5, 0.3 * exp(-pow2((lw2 - edge + 0.022) / 0.008)));
  }

  // ---- polar regions: banding gives way to folded filaments and small storms -------------
  float apol = abs(lat);
  float pm = smoothstep(uPolar.x - 0.06, uPolar.x + 0.3, apol + 0.07 * e1) * uPolar.y;
  if (pm > 0.001) {
    float f1 = fb(x * 13.0 + 1.0, 5, 0.58, 71u, fp * 13.0);
    float f2 = fb(x * 29.0 + f1 * 2.5, 4, 0.55, 73u, fp * 29.0);
    float ridge = pow(saturate(1.0 - abs(f2 * 2.3)), 2.0);
    vec3 pc = mix(uPolarColor, uPolarAccent, smoothstep(-0.18, 0.28, f1 + 0.25 * ch));
    pc *= 1.0 + uPolar.z * (0.34 * (ridge - 0.35) + 0.22 * f1) + 0.12 * st;
    pc = mix(pc, uPolarColor * 1.35, smoothstep(0.55, 0.95, ridge) * 0.35 * uPolar.z);
    vec4 wc = worley(x * 46.0, uSeed + 75u, 1.0);
    float pop = step(1.0 - 0.1 * uLook2.z, wc.z) * smoothstep(0.42, 0.08, wc.x + 0.2 * d2);
    pc = mix(pc, uCellColor, pop * 0.8);
    // keep a hint of banding that dissolves toward the pole
    col = mix(col, mix(pc, pc * (col / max(dot(col, vec3(0.33)), 0.05)), 0.12), pm * 0.9);
    h = mix(h, 0.45 + 0.25 * ridge + pop * 0.3, pm * 0.8);
    stormMask += pop * pm;
    upperAdd += pop * pm * 0.5;
  }
  if (uHood.y > 0.0) {
    float hs = sign(uHood.x);
    float hm = smoothstep(abs(uHood.x) - 0.12, abs(uHood.x) + 0.2, hs * latC) * uHood.y;
    col = mix(col, uHoodColor * (1.0 + 0.04 * d1), hm);
  }

  // ---- hot spots and festoons --------------------------------------------------------
  if (uFest.y > 0.5 && abs(lat - uFest.x) < 0.3) {
    vec3 xf = normalize(mix(xs, x, 0.22));
    float lonX = lonOf(xf), latX = mix(latWarp(xf), latOf(xf), 0.5);
    float spot = 0.0, fest = 0.0, plume = 0.0;
    float strands = fb(x * vec3(22.0, 74.0, 22.0) + vec3(0.0, 2.0 * d1, 0.0), 4, 0.6, 68u, fp * 74.0);
    for (int k = 0; k < 16; k++) {
      if (float(k) >= uFest.y) break;
      float dx = wrapAngle(lonX - uFestLon[k]) * cos(uFest.x) + 0.016 * e2;
      float dy = latX - uFest.x + 0.014 * e1 + 0.005 * strands;
      if (dx > 0.24 || dx < -uFest.z * 1.4) continue;
      float jx = hash1(ivec3(k, 3, 1), uSeed);
      float sa = 0.05 + 0.04 * jx, sb = 0.019 + 0.011 * jx;
      vec2 qs = vec2(dx / sa, (dy - 0.1 * dx * dx / sa) / sb);
      float rs = length(qs) * (1.0 + 0.5 * d1 + 0.35 * d2);
      spot = max(spot, (1.0 - smoothstep(0.45, 1.3, rs)) * (0.7 + 0.3 * jx));
      float u = -(dx + sa * 0.35) / (uFest.z * (0.7 + 0.65 * jx));
      if (u > -0.1 && u < 1.1) {
        float uu = max(u, 0.0);
        float yc = -(0.06 + 0.04 * jx) * pow(uu, 0.68) + 0.016 * sin(uu * (9.0 + 7.0 * jx) + float(k) * 2.3) * uu - 0.005;
        if (uFestStyle > 0.5) yc += 0.011 * sin(uu * (21.0 + 5.0 * jx) + float(k) * 1.7 + 2.0 * d1) * uu;
        float wdt = 0.024 * (1.0 - 0.7 * uu) * (0.7 + 0.6 * jx) + 0.003;
        float ff = exp(-pow2((dy - yc) / wdt)) * smoothstep(-0.1, 0.08, u) * (1.0 - smoothstep(0.4, 1.08, u));
        ff += 0.55 * exp(-pow2((dy - yc * 1.6 - 0.012) / (wdt * 0.6))) * smoothstep(0.1, 0.3, u) * (1.0 - smoothstep(0.35, 0.8, u));
        if (uFestStyle > 0.5) {
          float br = fb(x * vec3(26.0, 78.0, 26.0) + float(k) * 2.7, 3, 0.58, 125u, fp * 78.0);
          ff *= smoothstep(-0.24, 0.38, br + 0.55 * strands) * (1.0 - smoothstep(0.5, 1.0, u));
        }
        fest = max(fest, ff * (0.7 + 0.3 * jx) * saturate(0.8 + 1.7 * strands));
      }
      vec2 qp = vec2((dx + sa * 2.1) / (sa * 2.0), (dy - 0.02 + 0.06 * (dx + sa * 2.1)) / 0.013);
      plume = max(plume, exp(-dot(qp, qp)) * (0.45 + 0.55 * jx));
    }
    spot *= uFest.w; fest *= uFest.w; plume *= uFest.w;
    col = mix(col, uFestColor * (0.8 + 0.4 * d2 + 0.14 * st), saturate(spot * 0.9));
    col = mix(col, mix(uFestColor * 1.12, B.rgb, 0.18) * (1.0 + 0.25 * st), saturate(fest * 0.84));
    col = mix(col, uFestBright, saturate(plume * (0.6 + 1.1 * strands + 0.5 * d2)));
    h += plume * 0.22 - spot * 0.28 - fest * 0.08;
    upperAdd += plume * 0.35;
    stormMask += plume * 0.6;
  }

  // ---- convective towers (thunderheads) --------------------------------------------
  if (uLook2.x > 0.01) {
    float cf = uLook2.y;
    float gate = saturate(stormB * 1.2 + wake * 0.7) * uLook2.x;
    if (gate > 0.02) {
      vec4 wc = worley(xs * vec3(cf, cf * 1.45, cf) + d2 * 0.7, uSeed + 81u, 1.0);
      float on = step(1.0 - 0.17 * gate, wc.z);
      float blob = on * smoothstep(0.62, 0.08, wc.x + 0.5 * d2 + 0.25 * st) * (0.55 + 0.45 * wc.w);
      vec4 wc2 = worley(xs * cf * 2.6 + e2 * 0.6, uSeed + 83u, 1.0);
      float small = step(1.0 - 0.07 * gate, wc2.z) * smoothstep(0.46, 0.06, wc2.x + 0.4 * d2);
      float tw = max(blob, small * 0.75);
      col = mix(col, uCellColor, tw * 0.82);
      h += tw * 0.32;
      stormMask += tw;
      upperAdd += blob * 0.45;
    }
  }

  // ---- vortices ------------------------------------------------------------------------
  for (int i = 0; i < ${MAX_VORTEX}; i++) {
    if (i >= uVortexCount) break;
    vec4 t0 = vtx(i, 0), t6 = vtx(i, 6);
    if (dot(xs, t0.xyz) < t6.z) continue;
    vec4 t1v = vtx(i, 1);
    int kind = int(t1v.w + 0.5);
    if (kind == 6) continue;
    vec3 E, N; vortexFrame(t0.xyz, t6.x, E, N);
    float a = t0.w, b = t1v.x;
    vec3 d = mix(xs, p, 0.3) - t0.xyz;
    vec2 q = vec2(dot(d, E) / a, dot(d, N) / b);
    float r = length(q);
    if (r > 1.95) continue;
    vec3 dl = x - t0.xyz;
    vec2 ql = vec2(dot(dl, E) / a, dot(dl, N) / b);
    float rl = min(length(ql), 2.2);
    vec4 t2 = vtx(i, 2), t3 = vtx(i, 3), t4 = vtx(i, 4), t5 = vtx(i, 5);
    float seed = t6.y, spin = t1v.y < 0.0 ? -1.0 : 1.0;
    float th = atan(ql.y, ql.x + 1e-6) - spin * t3.w * log(rl + 0.16);
    vec2 sq = vec2(cos(th), sin(th));
    float n1 = fbm(vec3(sq * (1.1 + 1.5 * rl), rl * 4.2 + fract(seed * 0.00371) * 31.0), 4, 0.56, uSeed + 301u);
    float n2 = fbm(vec3(sq * (2.8 + 4.2 * rl), rl * 12.0 - fract(seed * 0.00213) * 17.0), 4, 0.56, uSeed + 303u);
    float op = t4.w, fil = t5.w;
    float rr = r * (1.0 + 0.14 * n1 * fil + 0.06 * e2);
    vec3 core = t2.rgb, body = t3.rgb, collar = t4.rgb, moat = t5.rgb;
    float vh = t2.w;
    if (kind == 0) {          // great anticyclone
      // material stirred inside the vortex: noise at the advected origin keeps the flow's own spiral shear
      float stir = fb(x * vec3(23.0, 44.0, 23.0) + vec3(0.0, 1.5 * n1, 0.0), 4, 0.6, 305u, fp * 44.0);
      rr += 0.05 * stir * fil;
      vec3 c = mix(core, body, smoothstep(0.05, 0.75, rr + 0.34 * n1 + 0.22 * n2));
      float arm = sin(th * 2.0 + rr * 10.0 + n1 * 5.5 + n2 * 3.0);
      c = mix(c, collar, smoothstep(0.15, 0.85, arm * 0.45 + n2 * 1.7) * 0.5 * smoothstep(0.12, 0.45, rr));
      c = mix(c, moat, smoothstep(0.1, 0.5, -arm * 0.25 - n1 * 1.2 + 0.7 * n2) * 0.42 * smoothstep(0.3, 0.75, rr));
      c = mix(c, mix(collar, moat, smoothstep(-0.12, 0.2, stir)), saturate(abs(stir) * 1.6) * 0.45 * fil);
      c *= 1.0 + fil * (0.16 * n1 + 0.2 * n2 + 0.07 * st + 0.12 * stir);
      float cw = exp(-pow2((rr - 0.84) / (0.11 + 0.05 * n2)));
      c = mix(c, collar * (1.0 + 0.3 * n2 + 0.2 * stir), cw * 0.75);
      float inside = 1.0 - smoothstep(0.9, 1.08, rr + 0.12 * n2);
      float mw = exp(-pow2((rr - 1.25) / 0.2)) * (1.0 - inside);
      col = mix(col, moat * (1.0 + 0.26 * n2 + 0.2 * stir), saturate(mw * 0.92 * op));
      col = mix(col, c, inside * op);
      h = mix(h, vh - 0.2 * cw + 0.12 * n1 + 0.1 * n2 + 0.08 * stir, inside * op);
      h = mix(h, 0.36 + 0.1 * stir, mw * 0.7);
      upperAdd += inside * 0.1;
      stormMask += mw * 0.4;
    } else if (kind == 1) {   // white oval
      float stir = fb(x * 40.0 + vec3(1.5 * n1), 3, 0.6, 311u, fp * 40.0);
      rr *= 1.0 + 0.16 * n2 + 0.1 * stir;
      vec3 c = mix(core, body, smoothstep(0.1, 0.85, rr + 0.34 * n1 + 0.2 * stir));
      c *= 1.0 + 0.16 * n1 + 0.12 * n2 + 0.14 * stir;
      float rim = exp(-pow2((rr - 0.98) / 0.12));
      c = mix(c, collar, rim * 0.42 * saturate(0.8 + 2.0 * n2));
      // faint spiral lanes wound by the rotation
      float lanes1 = sin(rr * 13.0 + th * 2.0 + n1 * 6.0 + stir * 3.0);
      c = mix(c, collar, smoothstep(0.1, 1.0, lanes1 + 1.2 * n2) * 0.24 * smoothstep(0.12, 0.45, rr));
      c *= 1.0 + 0.07 * lanes1;
      float inside = 1.0 - smoothstep(0.92, 1.2, rr);
      float mw = exp(-pow2((rr - 1.36) / 0.2)) * (1.0 - inside);
      col = mix(col, moat, mw * 0.4 * op);
      col = mix(col, c, inside * op);
      h = mix(h, vh + 0.08 * n1, inside * op);
      upperAdd += inside * 0.1 * op;
    } else if (kind == 2) {   // brown barge
      vec3 c = mix(core, body, smoothstep(0.1, 0.9, rr + 0.35 * n1)) * (1.0 + 0.2 * n2);
      float inside = 1.0 - smoothstep(0.74, 1.14, rr + 0.16 * n2);
      col = mix(col, moat, exp(-pow2((rr - 1.34) / 0.2)) * 0.45 * op);
      col = mix(col, c, inside * op);
      h = mix(h, vh + 0.1 * n2, inside * op);
    } else if (kind == 3) {   // polar cyclone: ragged spiral arms of stirred cloud
      float stir = fb(x * 52.0 + vec3(2.0 * n1), 4, 0.62, 309u, fp * 52.0);
      float r3 = r * (1.0 + 0.42 * n1 + 0.2 * n2 + 0.14 * stir);
      float arms = 0.5 + 0.5 * sin(th * 2.0 + 2.1 * log(rl + 0.12) * spin + n1 * 8.0 + n2 * 4.0);
      vec3 c = mix(collar, body, smoothstep(0.1, 0.95, arms * 0.7 + 0.75 * n2 + 0.9 * stir + 0.12));
      c = mix(c, core * (1.0 + 0.35 * n2 + 0.3 * stir), (1.0 - smoothstep(0.08, 0.7, r3 + 0.25 * n1)) * 0.75);
      c *= 1.0 + 0.28 * n2 + 0.22 * stir;
      float eye = 1.0 - smoothstep(0.02, 0.12, r3);
      c = mix(c, collar * 0.62, eye * 0.7);
      float inside = 1.0 - smoothstep(0.62, 1.32, r3);
      col = mix(col, moat * (1.0 + 0.25 * stir), exp(-pow2((r3 - 1.16) / 0.3)) * 0.34 * op);
      col = mix(col, c, inside * op);
      h = mix(h, vh * (0.72 + 0.5 * arms) + 0.2 * n2 + 0.2 * stir - 0.2 * eye, inside * op);
      stormMask += inside * 0.45 * arms;
    } else if (kind == 8) {   // bright high-altitude cloud patch (methane cirrus)
      vec2 qw = q + vec2(0.45 * n1, 0.3 * n2);
      float streaks = fb(vec3(qw.x * 1.5 + 0.8 * n2, qw.y * 6.0, fract(seed * 0.0131) * 40.0), 4, 0.62, 307u, 0.04);
      float m = exp(-dot(qw, qw) * 1.35) * smoothstep(-0.22, 0.3, streaks) * op;
      col = mix(col, body, m * 0.45);
      upperAdd += m * 1.1;
      h = max(h, mix(h, 0.9, m));
    } else if (kind == 4) {   // dark spot
      vec3 c = mix(core, body, smoothstep(0.1, 1.0, rr + 0.2 * n1));
      float inside = 1.0 - smoothstep(0.7, 1.2, rr + 0.12 * n1);
      col = mix(col, c * (1.0 + 0.09 * n2), inside * op);
      col = mix(col, collar, exp(-pow2((rr - 1.3) / 0.2)) * 0.22 * op);
      h = mix(h, vh, inside * op);
    } else if (kind == 5) {   // spiral white megastorm
      float arm = 0.5 + 0.5 * sin(th * 2.0 + spin * 3.2 * log(rl + 0.08) + 2.4 * n1);
      float cloud = smoothstep(0.22, 0.82, arm + 0.6 * n2 + 0.25 * (1.0 - rr) - 0.05);
      vec3 c = mix(moat * (1.0 + 0.15 * n2), body, cloud);
      c = mix(c, collar, smoothstep(0.06, 0.4, n2) * 0.45);
      float dense = 1.0 - smoothstep(0.16, 0.6, rr + 0.22 * n1);
      c = mix(c, body * (1.03 + 0.12 * n2), dense);
      float eye = 1.0 - smoothstep(0.045, 0.11, rr + 0.03 * n2);
      c = mix(c, core, eye);
      float inside = 1.0 - smoothstep(0.62, 1.6, rr + 0.45 * n1 - 0.2 * arm);
      col = mix(col, c, saturate(inside * op * (0.55 + 0.6 * max(cloud, dense))));
      h = mix(h, 0.5 + 0.38 * max(cloud * (1.0 - 0.4 * rr), dense) + 0.12 * n2 - 0.35 * eye, inside * op);
      upperAdd += inside * cloud * 0.22;
      stormMask += inside * cloud;
    } else {                  // turbulent knot / swirl
      float arm = 0.5 + 0.5 * sin(th * 2.0 + spin * 1.7 * log(rl + 0.1) + 4.5 * n1 + 2.5 * n2);
      vec3 c = mix(core, body, smoothstep(0.2, 0.85, arm + 0.55 * n2));
      c = mix(c, collar, exp(-pow2((rr - 0.9) / 0.2)) * 0.45);
      c *= 1.0 + 0.16 * n2;
      float inside = 1.0 - smoothstep(0.45, 1.35, rr + 0.36 * n1);
      col = mix(col, c, inside * op);
      col = mix(col, moat, exp(-pow2((rr - 1.38) / 0.25)) * 0.22 * op);
      h = mix(h, vh + 0.18 * (arm - 0.5) + 0.1 * n2, inside * op);
      stormMask += inside * 0.15;
    }
  }

  // ---- great white storm tail ----------------------------------------------------------
  if (uTail.w > 0.0) {
    float dl = mod(uTail.y - lonOf(xs) + 0.15, TAU) - 0.15;
    float prog = dl / uTail.z;
    if (prog > -0.05 && prog < 1.0) {
      float spread = 0.05 + 0.05 * prog;
      float tm = exp(-pow2((latS - uTail.x + 0.03 * e1) / spread)) * (1.0 - smoothstep(0.35, 1.0, prog)) * smoothstep(-0.05, 0.08, prog);
      float tn = fb(x * vec3(16.0, 26.0, 16.0) + 4.0, 5, 0.6, 91u, fp * 26.0);
      float clumps = smoothstep(-0.12, 0.32, tn + 0.3 * d2);
      col = mix(col, uTailColor, saturate(tm * (0.25 + 0.95 * clumps) * uTail.w));
      h += tm * (clumps - 0.35) * 0.35;
      upperAdd += tm * clumps * 0.35;
      stormMask += tm * clumps;
    }
  }

  // ---- high haze and cirrus layer ---------------------------------------------------------
  vec3 xu = normalize(mix(p, xs, 0.45));
  float ff = uCirrus.y * uFreq;
  float c1 = fb(xu * vec3(5.5, 40.0, 5.5) * ff + vec3(0.0, 0.0, 5.0), 5, 0.58, 101u, fps * 40.0 * ff);
  float c2 = fb(xu * vec3(17.0, 24.0, 17.0) * ff + c1 * 2.0, 4, 0.55, 103u, fps * 24.0 * ff);
  float patchy = fb(p * vec3(2.4, 5.0, 2.4) + 21.0, 3, 0.55, 105u, texel * 5.0);
  float cirrus = pow(saturate((c1 + 0.45 * c2) * 1.8 * uCirrus.z + 0.08 + patchy * 0.9 - 0.3), 1.6);
  float upper = saturate(cirrus * upperB * uCirrus.x * 2.2 * (1.0 + 0.15 * (uCirrus.w - 1.0)) + upperAdd * (0.6 + 0.8 * c2) * min(uCirrus.x * 1.6, 1.0));
  if (uCompanion.w > 0.0 && dot(p, uCompanion.xyz) > 0.8) {
    vec3 E, N; vortexFrame(uCompanion.xyz, 0.0, E, N);
    vec3 d = xu - uCompanion.xyz;
    vec2 q = vec2(dot(d, E) / uCompanionSize.x, dot(d, N) / uCompanionSize.y);
    q.y += q.x * q.x * 0.9 * sign(uCompanion.y);
    float rc = length(q);
    float streaks = fb(vec3(q.x * 2.2, q.y * 9.0, 1.7), 4, 0.6, 111u, texel / uCompanionSize.y * 9.0);
    float cm = exp(-rc * rc * 1.1) * smoothstep(-0.25, 0.35, streaks + 0.35 * c2) * uCompanion.w;
    upper = saturate(upper + cm * 1.25);
    col = mix(col, uCellColor, cm * 0.35);
    h = max(h, cm * 0.9);
  }

  // ---- outputs -----------------------------------------------------------------------------
  float patches = saturate(0.5 + 0.95 * fb(x * vec3(4.2, 11.0, 4.2) + 31.0, 5, 0.62, 121u, fp * 11.0) + 0.3 * st + 0.35 * d1);
  outColor = vec4(clamp(col, 0.0, 1.0), saturate(h));
  outAux = vec4(upper, saturate(stormMask), saturate(0.18 + turb * 0.55 + wake * 0.5 + pm * 0.4 + length(vHere) * 0.05), patches);
}

// sub-texel supersampling keeps thin sheared filaments from breaking into beads
void main() {
  float texel = 2.0 / uFaceSize;
  vec4 c = vec4(0.0), a = vec4(0.0);
  for (int s = 0; s < 4; s++) {
    if (s >= uSamples) break;
    vec2 off = uSamples < 2 ? vec2(0.0) : s == 0 ? vec2(-0.25) : s == 1 ? vec2(0.25) : s == 2 ? vec2(0.25, -0.25) : vec2(-0.25, 0.25);
    vec4 ci, ai;
    synthesize(cubeDir(uFace, (gl_FragCoord.xy + off) / uFaceSize), texel / sqrt(float(uSamples)), ci, ai);
    c += ci; a += ai;
  }
  oColor = c / float(uSamples);
  oAux = a / float(uSamples);
}
`;

  const WARP_FS = TRACE_COMMON + `
out vec4 o;
void main() {
  vec3 p = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  vec3 x = p;
  float ds = uTravel / float(uSteps);
  float streak = 0.0, wsum = 0.0;
  for (int i = 0; i < 256; i++) {
    if (i >= uSteps) break;
    vec3 v = textureLod(uVel, x, 0.0).xyz;
    vec3 mid = normalize(x - 0.5 * ds * v);
    x = normalize(x - ds * textureLod(uVel, mid, 0.0).xyz);
    if ((i % 4) == 1) { streak += wisp(x); wsum += 1.0; }
  }
  float sv = streak / max(wsum, 1.0) * 2.4;
  if (uStreakMix < 0.999) sv *= uStreakMix;
  o = vec4(x - p, clamp(sv, -1.0, 1.0));
}
`;

  // =========================================================================
  // CPU data textures
  // =========================================================================
  /** monotone cubic interpolation through the jet control points */
  function interpolator(pts) {
    const n = pts.length;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const d = [];
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
    const m = new Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    return (x) => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0;
      while (i < n - 2 && x > xs[i + 1]) i++;
      const h = Math.max(1e-6, xs[i + 1] - xs[i]), t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }
  function blur(a, sigma) {
    const r = Math.ceil(sigma * 2.5), out = new Float32Array(a.length), k = [];
    let sum = 0;
    for (let i = -r; i <= r; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(w); sum += w; }
    for (let i = 0; i < a.length; i++) {
      let v = 0;
      for (let j = -r; j <= r; j++) v += a[M.clamp(i + j, 0, a.length - 1)] * k[j + r];
      out[i] = v / sum;
    }
    return out;
  }
  const sstep = M.smoothstep;
  function sortedBands(spec) {
    const bands = spec.gas.bands.slice().sort((p, q) => p.a - q.a);
    return bands.map((b, i) => ({ ...b, a: i === 0 ? -95 : b.a, b: i === bands.length - 1 ? 95 : bands[i + 1].a }));
  }
  /** value noise along latitude for the fine concentric structure */
  function noise1D(rng) {
    const v = new Float32Array(1024);
    for (let i = 0; i < v.length; i++) v[i] = rng.next() * 2 - 1;
    return (x) => { const i = Math.floor(x), f = x - i, t = f * f * (3 - 2 * f); return M.lerp(v[i & 1023], v[(i + 1) & 1023], t); };
  }

  function buildTables(spec) {
    const g = spec.gas;
    const rng = WS.core.rng.create(spec.noiseSeed).fork('gas-palette');
    const n1 = noise1D(rng.fork('a')), n2 = noise1D(rng.fork('b')), n3 = noise1D(rng.fork('c'));
    const bands = sortedBands(spec);
    const N = WIND_N;
    const jet = interpolator(g.flow.jets);
    let u = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const la = (i / (N - 1) - 0.5) * 180;
      u[i] = jet(la) * (1 - sstep(80, 89.5, Math.abs(la)));
    }
    u = blur(u, 2.2);
    const pal = new Float32Array(N * 3 * 4);
    const turb = new Float32Array(N);
    const fine = g.look.fine;
    const bandSoft = g.look.bandSoft || 0; // extra degrees of latitude per band edge; 0 for every legacy type
    for (let i = 0; i < N; i++) {
      const la = (i / (N - 1) - 0.5) * 180;
      let W = 0;
      const acc = new Float32Array(11);
      for (const b of bands) {
        const s = Math.min(0.55, (b.b - b.a) * 0.22) + bandSoft;
        const w = sstep(b.a - s, b.a + s, la) * (1 - sstep(b.b - s, b.b + s, la));
        if (w <= 0) continue;
        const v = [b.c[0], b.c[1], b.c[2], b.h, b.c2[0], b.c2[1], b.c2[2], b.t, b.up, b.s, b.d];
        for (let k = 0; k < 11; k++) acc[k] += v[k] * w;
        W += w;
      }
      for (let k = 0; k < 11; k++) acc[k] /= W || 1;
      const belt = sstep(0.56, 0.46, acc[3]);
      const f = n1(la * 0.62 + 11.3) * 0.55 + n2(la * 1.55 + 3.7) * 0.32 + n3(la * 3.9 + 7.1) * 0.2;
      const hue = n2(la * 0.9 + 40.1) * 0.5 + n3(la * 2.3 + 1.9) * 0.3;
      const bright = 1 + fine * f * 1.8;
      const o = i * 4;
      pal[o] = acc[0] * bright * (1 + fine * hue * 0.7); pal[o + 1] = acc[1] * bright; pal[o + 2] = acc[2] * bright * (1 - fine * hue * 0.9); pal[o + 3] = M.clamp(acc[3] + fine * f * 0.7, 0, 1);
      const o1 = (N + i) * 4;
      pal[o1] = acc[4] * (1 + fine * n3(la * 2.1) ); pal[o1 + 1] = acc[5]; pal[o1 + 2] = acc[6]; pal[o1 + 3] = acc[7];
      const o2 = (2 * N + i) * 4;
      pal[o2] = acc[8]; pal[o2 + 1] = acc[9]; pal[o2 + 2] = acc[10]; pal[o2 + 3] = belt;
      turb[i] = acc[7];
    }
    const t = blur(turb, 4.5);
    const wind = new Float32Array(N * 4);
    let psi = 0;
    const dLat = Math.PI / (N - 1);
    for (let i = 0; i < N; i++) {
      if (i > 0) psi -= 0.5 * (u[i] + u[i - 1]) * dLat;
      wind[i * 4] = u[i]; wind[i * 4 + 1] = psi; wind[i * 4 + 2] = t[i]; wind[i * 4 + 3] = 0;
    }
    return { wind, pal };
  }

  const VKIND_EXTENT = [2.45, 2.2, 2.2, 2.2, 2.2, 2.2, 2.3, 2.2, 2.2];
  function buildVortices(spec) {
    const list = (spec.gas.storms || []).slice(0, MAX_VORTEX);
    const scale = spec.gas.flow.stormScale ?? 1;
    const data = new Float32Array(MAX_VORTEX * 7 * 4);
    list.forEach((s, i) => {
      const la = s.lat * DEG;
      const c = [Math.cos(la) * Math.cos(s.lon), Math.sin(la), -Math.cos(la) * Math.sin(s.lon)];
      const polar = Math.abs(s.lat) > 75;
      const k = polar ? 1 : scale;
      const a = Math.max(0.004, s.a * k), b = Math.max(0.003, s.b * k);
      const reach = Math.min(1.4, Math.max(a, b) * (VKIND_EXTENT[s.kind] || 2.2));
      const rows = [
        [c[0], c[1], c[2], a],
        [b, s.spin * s.v * (spec.gas.flow.turbulence > 0 ? 1 : 0.7), 0.78, s.kind],
        [...s.core, s.h],
        [...s.body, s.twist],
        [...s.collar, s.opacity],
        [...s.moat, s.filament],
        [s.angle, s.seed, Math.cos(reach), la],
      ];
      rows.forEach((r, row) => data.set(r, (row * MAX_VORTEX + i) * 4));
    });
    return { data, count: list.length };
  }

  const dirOf = (latDeg, lon) => {
    const la = latDeg * DEG;
    return [Math.cos(la) * Math.cos(lon), Math.sin(la), -Math.cos(la) * Math.sin(lon)];
  };

  /** latitudes where the zonal wind changes fastest carry trains of billows */
  function billows(spec) {
    const f = spec.gas.flow;
    const jet = interpolator(f.jets);
    const rng = WS.core.rng.create(spec.noiseSeed).fork('billows');
    const found = [];
    for (let la = -60; la <= 60; la += 0.5) {
      const s = Math.abs(jet(la + 0.5) - jet(la - 0.5));
      if (Math.abs(la) > 4 && s > Math.abs(jet(la) - jet(la - 1)) && s >= Math.abs(jet(la + 1) - jet(la))) found.push([la, s]);
    }
    found.sort((a, b) => b[1] - a[1]);
    const out = [];
    for (const [la] of found) {
      if (out.length >= 10) break;
      if (out.some((o) => Math.abs(o[0] - la) < 5)) continue;
      out.push([la]);
    }
    const data = new Float32Array(40);
    const strength = (f.billows ?? 1) * f.turbulence;
    out.forEach(([la], i) => {
      const lat = (la + rng.range(-0.6, 0.6)) * DEG;
      const waves = Math.round((Math.PI * 2 * Math.cos(lat)) / rng.range(0.1, 0.22));
      const speed = 0.055 * strength * rng.range(0.5, 1.4);
      data.set([lat, waves, (speed * Math.cos(lat)) / Math.max(4, waves), rng.range(0.011, 0.018)], i * 4);
    });
    return { data, count: strength > 0 ? out.length : 0 };
  }

  function bakeUniforms(spec, tables, vort, glu) {
    const g = spec.gas, f = g.flow, k = g.look;
    const freqRef = Number.isFinite(g.cirrus.freqRef) && g.cirrus.freqRef > 0 ? g.cirrus.freqRef : g.cirrus.freq;
    const cirrusFreqRatio = freqRef > 0 ? g.cirrus.freq / freqRef : 1;
    const bill = billows(spec);
    const wake = new Float32Array(32), wakeB = new Float32Array(32);
    const wakes = (g.wakes || []).slice(0, 8);
    wakes.forEach((w, i) => { wake.set([...dirOf(w.lat, w.lon), w.rx], i * 4); wakeB.set([w.ry, w.boost, 0, 0], i * 4); });
    const fest = g.festoons;
    const festLon = new Float32Array(16);
    if (fest) fest.lons.slice(0, 16).forEach((l, i) => { festLon[i] = l; });
    const comp = g.companion;
    const hood = g.hood;
    let hoodSign = 1;
    if (hood) {
      const sun = M.v3.fromAzEl(spec.star.azimuth * DEG, spec.star.elevation * DEG);
      const axis = M.m3.apply(M.m3.rotZ(spec.display.axialTilt), [0, 1, 0]);
      hoodSign = M.v3.dot(sun, axis) >= 0 ? 1 : -1;
    }
    const rng = WS.core.rng.create(spec.noiseSeed).fork('gas-bake');
    return {
      flow: {
        uSeed: spec.noiseSeed,
        uStreakMix: k.streakMix ?? 1,
        uMeander: [f.meander, f.meanderFreq, f.wave, f.waveNumber],
        uHexParam: [f.hexagon, f.hexLat * DEG, rng.range(0, 1), 0],
        uVortexCount: vort.count,
        uWake: wake, uWakeB: wakeB, uWakeCount: wakes.length,
      },
      velocity: {
        uTurb: [f.turbSpeed * f.turbulence, f.stretch, f.polar * 0.75, f.polarStart * DEG],
        uEddy: [f.eddies * f.turbulence, f.eddyFreq, 1.65, 0],
        uBillow: bill.data, uBillowCount: bill.count,
      },
      color: {
        uLook: [k.edge, k.chroma, k.detail * k.contrast, k.streak * k.contrast],
        uLook2: [k.cells, k.cellFreq, k.popups, k.filament],
        uPolar: [f.polarStart * DEG, k.polarBlend, k.contrast, k.ribbons],
        uThreads: k.threads || 0,
        uCellColor: k.cellColor, uPolarColor: k.polarColor, uPolarAccent: k.polarAccent,
        uCirrus: [g.cirrus.amount, g.cirrus.freq, g.cirrus.contrast, cirrusFreqRatio],
        uFest: fest ? [fest.lat * DEG, Math.min(16, fest.lons.length), fest.length, fest.strength] : [0, 0, 0.3, 0],
        uFestStyle: fest && fest.style === 'broken' ? 1 : 0,
        uFestLon: festLon,
        uFestColor: fest ? fest.color : [0.2, 0.2, 0.2], uFestBright: fest ? fest.bright : [0.8, 0.8, 0.8],
        uTail: g.tail ? [g.tail.lat * DEG, g.tail.lon, g.tail.length, g.tail.strength] : [0, 0, 1, 0],
        uTailColor: g.tail ? g.tail.color : [1, 1, 1],
        uCompanion: comp ? [...dirOf(comp.lat, comp.lon), comp.strength] : [1, 0, 0, 0],
        uCompanionSize: comp ? [comp.a, comp.b] : [0.1, 0.02],
        uHood: hood ? [hoodSign * hood.lat * DEG, hood.strength, 0, 0] : [0, 0, 0, 0],
        uHoodColor: hood ? hood.color : [0.5, 0.5, 0.5],
        uHexColor: g.hexColor || k.polarColor,
      },
    };
  }

  // =========================================================================
  // Baker
  // =========================================================================
  const STEPS = { low: 72, medium: 104, high: 132, ultra: 176, max: 352 };
  const SAMPLES = { low: 1, medium: 1, high: 2, ultra: 3, max: 4 };
  class Baker {
    constructor(ctx, spec, owner) {
      this.ctx = ctx;
      this.glu = ctx.glu;
      this.owner = owner;
      this.spec = spec;
      this.progress = 0;
      this.previewReady = false;
      this.done = false;
      this.version = 0;
      this.textures = null;
      this.sets = [];
      this.stats = { previewMs: 0, fullMs: 0 };
      this.disposed = false;
      const glu = this.glu;
      this.programs = {
        velocity: WS.core.Passes.screen(glu, VELOCITY_FS, { name: 'gas-velocity' }),
        color: WS.core.Passes.screen(glu, COLOR_FS, { name: 'gas-color' }),
        warp: WS.core.Passes.screen(glu, WARP_FS, { name: 'gas-warp' }),
      };
      const tables = buildTables(spec);
      const vort = buildVortices(spec);
      this.data = {
        wind: glu.texture2D({ width: WIND_N, height: 1, format: 'rgba32f', filter: 'nearest', data: tables.wind }),
        palette: glu.texture2D({ width: WIND_N, height: 3, format: 'rgba16f', data: tables.pal }),
        vortex: glu.texture2D({ width: MAX_VORTEX, height: 7, format: 'rgba32f', filter: 'nearest', data: vort.data }),
      };
      this.uniforms = bakeUniforms(spec, tables, vort, glu);
      this.state = 'compile';
    }
    alloc(size, velSize, warpSize) {
      const glu = this.glu;
      const set = {
        velocity: glu.textureCube({ size: velSize, format: 'rgba16f' }),
        color: glu.textureCube({ size, format: 'srgb8a8', mipmaps: true }),
        aux: glu.textureCube({ size, format: 'rgba8', mipmaps: true }),
        warp: glu.textureCube({ size: warpSize, format: 'rgba16f' }),
      };
      this.sets.push(set);
      return set;
    }
    queueSet(set, steps, samples, onDone) {
      const { glu, owner } = this;
      const queue = this.ctx.queue;
      const U = this.uniforms;
      const base = { ...U.flow, uWind: this.data.wind, uVortex: this.data.vortex };
      const travel = this.spec.gas.flow.travel;
      glu.bakeCube({ queue, owner, program: this.programs.velocity, targets: [set.velocity], uniforms: { ...base, ...U.velocity }, tile: 256, cost: 1.2 });
      const freq = M.clamp(set.color.width / 1024, 0.5, 1.5);
      glu.bakeCube({
        queue, owner, program: this.programs.color, targets: [set.color, set.aux], tile: samples > 1 ? 128 : 256, cost: 3.2 * samples,
        uniforms: { ...base, ...U.color, uVel: set.velocity, uPalette: this.data.palette, uSteps: steps, uTravel: travel, uFreq: freq, uSamples: samples },
        onDone: () => {}, // bakeCube generates the mip chains before calling this
      });
      glu.bakeCube({
        queue, owner, program: this.programs.warp, targets: [set.warp], tile: 256, cost: 1,
        uniforms: { ...base, uVel: set.velocity, uSteps: Math.round(steps * 0.34), uTravel: travel * 0.34, uFreq: freq },
        onDone,
      });
    }
    start() {
      const q = this.ctx.quality;
      const size = Math.min(q.gasSize || 1024, this.glu.maxCubeSize);
      const steps = STEPS[q.id] || 120;
      const t0 = performance.now();
      const preview = this.alloc(Math.min(256, size), Math.min(192, size), 128);
      this.queueSet(preview, 44, 1, () => {
        this.textures = preview;
        this.previewReady = true;
        this.version++;
        this.stats.previewMs = Math.round(performance.now() - t0);
        const full = this.alloc(size, M.clamp(Math.round(size * 0.75), 256, 768), M.clamp(size >> 1, 256, 768));
        this.queueSet(full, steps, SAMPLES[q.id] || 1, () => {
          this.textures = full;
          this.done = true;
          this.version++;
          this.stats.fullMs = Math.round(performance.now() - t0);
          this.release(preview);
        });
        this.total = Math.max(1, this.ctx.queue.pending(this.owner));
      });
      this.total = Math.max(1, this.ctx.queue.pending(this.owner));
    }
    release(set) {
      const i = this.sets.indexOf(set);
      if (i >= 0) this.sets.splice(i, 1);
      for (const t of Object.values(set)) t.dispose();
    }
    update() {
      if (this.disposed) return;
      if (this.state === 'compile') {
        const list = Object.values(this.programs);
        if (!list.every((p) => p.ready())) { this.progress = 0.02; return; }
        list.forEach((p) => p.check());
        this.state = 'bake';
        this.start();
      }
      if (this.done) { this.progress = 1; return; }
      const left = this.ctx.queue.pending(this.owner) / (this.total || 1);
      this.progress = this.previewReady ? 0.2 + 0.79 * (1 - left) : 0.05 + 0.14 * (1 - left);
    }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.ctx.queue.clear(this.owner);
      for (const set of this.sets.slice()) this.release(set);
      for (const t of Object.values(this.data)) t.dispose();
      this.textures = null;
    }
  }

  // =========================================================================
  // Ring radial profile (radius in planet radii)
  // =========================================================================
  function ringProfile(rings) {
    const rng = WS.core.rng.create(rings.seed >>> 0);
    const W = 4096;
    const r0 = Math.max(1.03, rings.inner - 0.03), r1 = rings.outer + 0.05;
    const tau = new Float32Array(W), color = new Float32Array(W * 3), dust = new Float32Array(W);
    const radius = (i) => r0 + ((i + 0.5) / W) * (r1 - r0);
    const noiseA = noise1D(rng.fork('a')), noiseB = noise1D(rng.fork('b')), noiseC = noise1D(rng.fork('c'));
    /** multi-scale ringlet noise, wavelengths from ~0.08 R down to two texels */
    const ringlet = (r, off) => noiseA(r * 23 + off) * 0.5 + noiseB(r * 97 + off * 3) * 0.42 + noiseC(r * 340 + off * 7) * 0.34 + noiseA(r * 1150 + off * 11) * 0.22;
    const smooth = noise1D(rng.fork('d'));
    const edge = (r, a, b, soft) => sstep(a - soft, a + soft, r) * (1 - sstep(b - soft, b + soft, r));
    const T1 = rings.tint, T2 = rings.tint2;
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const seg = [];       // {a, b, tau: [lo, hi], c, dust, sigma, soft}
    const gaps = [];      // {a, b}
    const ringlets = [];  // {r, w, tau, c}
    const waves = [];     // {r, amp, len}
    const span = rings.outer - rings.inner;
    const S = (km) => rings.inner + ((km / 60268 - 1.11) / (2.34 - 1.11)) * span;  // Saturn radii -> this system
    if (rings.style === 'saturn') {
      const j = () => rng.range(0.82, 1.2);
      const cDark = T2, cMid = mix(T2, T1, 0.65), cBright = T1;
      seg.push({ a: S(66900), b: S(74490), tau: [0.001, 0.004], c: cDark, dust: 0.9, sigma: 0.5 });
      seg.push({ a: S(74490), b: S(84000), tau: [0.04, 0.12 * j()], c: mix(cDark, [0.2, 0.16, 0.13], 0.3), dust: 0.2, sigma: 0.55 });
      seg.push({ a: S(84000), b: S(91975), tau: [0.08, 0.3 * j()], c: cDark, dust: 0.18, sigma: 0.5 });
      seg.push({ a: S(91975), b: S(99000), tau: [0.75 * j(), 1.35], c: mix(cMid, cDark, 0.25), dust: 0.05, sigma: 0.38 });
      seg.push({ a: S(99000), b: S(104000), tau: [1.6, 3.8 * j()], c: mix(cBright, [1, 0.93, 0.78], 0.12), dust: 0.03, sigma: 0.3 });
      seg.push({ a: S(104000), b: S(110000), tau: [1.4, 4.2 * j()], c: mix(cBright, [0.95, 0.9, 0.8], 0.3), dust: 0.03, sigma: 0.34 });
      seg.push({ a: S(110000), b: S(116500), tau: [1.9, 3.0 * j()], c: cBright, dust: 0.04, sigma: 0.2 });
      seg.push({ a: S(116500), b: S(117570), tau: [0.6, 3.5 * j()], c: mix(cBright, cMid, 0.5), dust: 0.04, sigma: 0.45 });
      seg.push({ a: S(117570), b: S(122050), tau: [0.025, 0.12 * j()], c: mix(cDark, [0.2, 0.18, 0.17], 0.25), dust: 0.2, sigma: 0.45 });
      seg.push({ a: S(122050), b: S(127000), tau: [0.55, 0.95 * j()], c: mix(cMid, cBright, 0.4), dust: 0.07, sigma: 0.16 });
      seg.push({ a: S(127000), b: S(136770), tau: [0.38, 0.65 * j()], c: mix(cMid, cBright, 0.2), dust: 0.08, sigma: 0.13 });
      gaps.push({ a: S(77748), b: S(77926) }, { a: S(87343), b: S(87610) }, { a: S(117500), b: S(117960) }, { a: S(118188), b: S(118300) }, { a: S(119845), b: S(120100) }, { a: S(133410), b: S(133750) }, { a: S(136470), b: S(136530) });
      ringlets.push({ r: S(77875), w: 0.0007, tau: 2.5, c: cMid }, { r: S(87470), w: 0.0006, tau: 1.4, c: cMid }, { r: S(117815), w: 0.0006, tau: 1.2, c: cMid }, { r: S(133580), w: 0.00025, tau: 0.35, c: cMid });
      const f = S(140180);
      ringlets.push({ r: f, w: 0.0016, tau: 0.45, c: mix(cBright, [0.8, 0.77, 0.72], 0.5), dust: 0.7 }, { r: f - 0.0075, w: 0.0006, tau: 0.08, c: cBright, dust: 0.9 }, { r: f + 0.006, w: 0.0008, tau: 0.06, c: cBright, dust: 0.9 });
      waves.push({ r: S(122700), amp: 0.5, len: 0.018 }, { r: S(125300), amp: 0.35, len: 0.012 }, { r: S(128900), amp: 0.45, len: 0.014 }, { r: S(132300), amp: 0.5, len: 0.012 }, { r: S(96400), amp: 0.2, len: 0.02 });
    } else if (rings.style === 'narrow') {
      const pos = [0.17, 0.21, 0.24, 0.41, 0.47, 0.6, 0.635, 0.69, 0.79, 0.965];
      pos.forEach((u, i) => {
        const eps = i === pos.length - 1;
        ringlets.push({ r: rings.inner + (u + rng.range(-0.012, 0.012)) * span, w: eps ? 0.0075 : rng.range(0.0009, 0.0028), tau: eps ? 1.7 : rng.range(0.35, 1.1), c: mix(T2, T1, rng.next()), dust: 0.05 });
      });
      seg.push({ a: rings.inner, b: rings.inner + span * 0.85, tau: [0.002, 0.012], c: T2, dust: 0.85, sigma: 0.8 });
      seg.push({ a: rings.inner + span * 0.09, b: rings.inner + span * 0.15, tau: [0.015, 0.05], c: T2, dust: 0.7, sigma: 0.5 });
    } else if (rings.style === 'pearls') {
      // a necklace of slender brilliant ringlets over a gauzy sheet
      const n = rng.int(16, 26);
      let u = 0.02;
      for (let i = 0; i < n && u < 0.98; i++) {
        const w = rng.range(0.0022, 0.0085) * (rng.chance(0.18) ? 2.2 : 1);
        ringlets.push({ r: rings.inner + u * span, w, tau: rng.range(0.22, 1.5), c: mix(T2, T1, M.clamp(rng.range(0.25, 1.15), 0, 1)), dust: 0.12 });
        u += (w * 1.6) / span + rng.range(0.012, 0.07);
      }
      seg.push({ a: rings.inner, b: rings.outer, tau: [0.008, 0.06], c: mix(T1, T2, 0.35), dust: 0.45, sigma: 0.7, soft: 0.01 });
    } else if (rings.style === 'dusty') {
      // tenuous dust: nearly invisible front-lit, glowing against the light
      seg.push({ a: rings.inner, b: rings.inner + span * 0.42, tau: [0.0008, 0.003], c: T2, dust: 1, sigma: 0.6, soft: 0.05 });
      seg.push({ a: rings.inner + span * 0.42, b: rings.inner + span * 0.55, tau: [0.005, 0.015], c: T1, dust: 0.93, sigma: 0.45, soft: 0.012 });
      seg.push({ a: rings.inner + span * 0.55, b: rings.outer, tau: [0.0003, 0.0015], c: mix(T1, T2, 0.5), dust: 1, sigma: 0.7, soft: 0.07 });
      ringlets.push({ r: rings.inner + span * 0.56, w: 0.004, tau: 0.018, c: T1, dust: 0.88 });
      ringlets.push({ r: rings.inner + span * rng.range(0.66, 0.8), w: 0.0022, tau: 0.009, c: T1, dust: 0.9 });
    } else {
      const bright = rings.style === 'bright';
      const n = rng.int(bright ? 5 : 4, bright ? 8 : 7);
      let x = rings.inner;
      const widths = Array.from({ length: n }, () => rng.range(0.4, 1.6));
      const total = widths.reduce((a, b) => a + b, 0);
      widths.forEach((w, i) => {
        const y = x + (w / total) * span;
        // the inner region is usually thin and translucent, like Saturn's C ring
        const inner = i === 0;
        const t = inner ? rng.range(0.05, 0.2) : Math.exp(rng.range(Math.log(bright ? 0.1 : 0.03), Math.log(bright ? 2.0 : 2.2)));
        const faint = !bright && rng.chance(0.2);
        seg.push({ a: x, b: y, tau: [t * 0.5, t * (faint ? 0.2 : 1.5)], c: mix(T2, T1, M.clamp(rng.next() * 0.8 + (t > 0.4 ? 0.35 : 0) - (inner ? 0.3 : 0), 0, 1)), dust: faint ? 0.6 : inner ? 0.2 : 0.08, sigma: rng.range(0.4, 0.8), soft: rng.range(0.001, 0.008) });
        if (i < n - 1 && rng.chance(0.75)) gaps.push({ a: y - rng.range(0.002, 0.022), b: y + rng.range(0.001, 0.008) });
        x = y;
      });
      for (let k = rng.int(4, 9); k > 0; k--) ringlets.push({ r: rings.inner + span * rng.next(), w: rng.range(0.0006, 0.003), tau: rng.range(0.15, 0.9), c: mix(T2, T1, rng.next()), dust: 0.15 });
      for (let k = rng.int(2, 5); k > 0; k--) { const c = rings.inner + span * rng.range(0.1, 0.95); gaps.push({ a: c, b: c + rng.range(0.0015, 0.006) }); }
      ringlets.push({ r: rings.outer + 0.025, w: 0.0014, tau: 0.25, c: T1, dust: 0.6 });
      for (let k = 0; k < 5; k++) waves.push({ r: rings.inner + span * rng.range(0.3, 0.95), amp: rng.range(0.2, 0.6), len: rng.range(0.008, 0.022) });
    }
    for (let i = 0; i < W; i++) {
      const r = radius(i);
      let t = 0, d = 0, W2 = 0;
      const c = [0, 0, 0];
      seg.forEach((s, k) => {
        const w = edge(r, s.a, s.b, s.soft ?? 0.0012);
        if (w <= 0) return;
        const u = M.clamp((r - s.a) / (s.b - s.a), 0, 1);
        const m = 0.5 + 0.5 * smooth(r * 17 + k * 5.3);
        let tv = M.lerp(s.tau[0], s.tau[1], M.clamp(m * 0.8 + 0.2 * Math.sin(u * 3.1), 0, 1));
        tv *= Math.exp(s.sigma * ringlet(r, k * 13.7) * 1.6);
        t += tv * w;
        const shade = 1 + 0.13 * smooth(r * 19 + 3.1) + 0.11 * smooth(r * 57 + 7.7) + 0.07 * smooth(r * 160 + 2.2);
        const warm = 0.07 * smooth(r * 11 + 51.3) + 0.04 * smooth(r * 33 + 9.4);
        c[0] += s.c[0] * w * shade * (1 + warm); c[1] += s.c[1] * w * shade; c[2] += s.c[2] * w * shade * (1 - warm * 1.3);
        d += s.dust * w;
        W2 += w;
      });
      if (W2 > 0) { c[0] /= W2; c[1] /= W2; c[2] /= W2; d /= W2; if (W2 > 1) t /= W2; }
      for (const g of gaps) { const w = edge(r, g.a, g.b, 0.0006); t *= 1 - 0.985 * w; d = M.lerp(d, 0.5, w * 0.5); }
      for (const w of waves) {
        const x = r - w.r;
        if (x > 0 && x < w.len * 4) t *= 1 + w.amp * Math.exp(-x / w.len) * Math.cos((x * x) / (2 * Math.pow(w.len * 0.14, 2)));
      }
      for (const q of ringlets) {
        const x = (r - q.r) / q.w;
        if (Math.abs(x) > 3) continue;
        const w = Math.exp(-x * x * x * x * 0.7);
        const add = q.tau * w * (1 + 0.3 * ringlet(r, 91));
        const share = add / Math.max(t + add, 1e-6);
        for (let j = 0; j < 3; j++) c[j] = M.lerp(c[j], q.c[j], W2 > 0 ? share : 1);
        d = W2 > 0 ? M.lerp(d, q.dust ?? 0.2, share) : q.dust ?? 0.2;
        t += add;
        if (w > 0.02) W2 = Math.max(W2, 1e-3);
      }
      const fade = sstep(r0, r0 + 0.012, r) * (1 - sstep(r1 - 0.012, r1, r));
      tau[i] = Math.max(0, t * fade);
      color[i * 3] = c[0] * rings.brightness; color[i * 3 + 1] = c[1] * rings.brightness; color[i * 3 + 2] = c[2] * rings.brightness;
      dust[i] = d;
    }
    return { r0, r1, width: W, tau, color, dust };
  }

  Object.assign(WS.gen.gas, { Baker, ringProfile, MAX_VORTEX });
})();
