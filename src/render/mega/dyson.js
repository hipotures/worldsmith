// Dyson Swarm (family 'dyson') — a star wrapped in tens of thousands of collector mirrors on inclined orbital
// shells: granulated photosphere with spot groups, prominence arcades, streamer corona, habitats, hub collectors
// and power beams. Everything is lit by the star at the origin (radius 1).
//
// Frame: [MSAA] photosphere + stations + resolved collectors -> resolve -> low-res dust (shell shadows)
//        -> composite with corona (writes depth) -> sub-pixel collectors (coverage-filtered, never shimmer)
//        -> prominences -> beams, glints and lamps.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m3, m4, clamp, lerp } = WS.core.math;
  const GEO = WS.core.geometry;
  const C = WS.core.color;
  const TAU = Math.PI * 2, DEG = Math.PI / 180;
  const MAX_BANDS = 16;
  const MAX_SPOTS = 40;

  /* ================================================================== GLSL: star surface bake */
  const SURFACE_BAKE_FS = `
#include "noise"
#include "cube"
uniform int uFace;
uniform float uFaceSize, uGranScale;
uniform uint uSeed;
uniform vec4 uSpots[${MAX_SPOTS}];
uniform int uSpotCount;
out vec4 o;
// bright convective cells with dark lanes; returns [0,1]
float granules(vec3 d, uint seed) {
  vec3 w = d + 0.0075 * noiseVec(d * 57.0, seed + 3u) + 0.019 * noiseVec(d * 17.0, seed + 5u);
  vec4 c = worley(w * uGranScale, seed, 1.0);
  float edge = c.y - c.x;
  float cell = smoothstep(0.0, 0.34, edge + 0.12 * gnoise(w * uGranScale * 1.9, seed + 11u));
  float bright = 0.7 + 0.34 * (c.z - 0.5) * 2.0;
  float dome = 1.0 - 0.34 * c.x * c.x;
  float frag = 0.2 * gnoise(w * uGranScale * 2.3, seed + 7u) + 0.11 * gnoise(w * uGranScale * 5.1, seed + 9u);
  return clamp(0.14 + 0.86 * cell * bright * dome + frag * (0.45 + 0.7 * cell), 0.0, 1.0);
}
void main() {
  vec3 d = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  float a = granules(d, uSeed), b = granules(d, uSeed + 101u);
  // supergranulation: a faint large network that brightens its borders
  vec3 ws = d + 0.03 * noiseVec(d * 7.0, uSeed + 17u);
  vec4 sg = worley(ws * 8.5, uSeed + 23u, 1.0);
  float network = 1.0 - smoothstep(0.02, 0.16, sg.y - sg.x);
  float spot = 0.0, fac = network * 0.16 * smoothstep(0.1, 0.5, 0.5 + 0.5 * gnoise(d * 30.0, uSeed + 29u));
  for (int i = 0; i < ${MAX_SPOTS}; i++) {
    if (i >= uSpotCount) break;
    vec3 s = uSpots[i].xyz;
    float r = uSpots[i].w;
    float c = dot(d, s);
    if (c < cos(min(r * 5.5, 1.2))) continue;
    float ang = acos(clamp(c, -1.0, 1.0));
    float irr = 1.0 + 0.24 * gnoise(d / r * 1.3 + float(i), uSeed + 31u) + 0.12 * gnoise(d / r * 3.7, uSeed + 37u);
    float q = ang * irr / r;
    // facular plage surrounding the group
    float plage = (1.0 - smoothstep(1.2, 4.8, ang / r)) * smoothstep(0.9, 1.35, q);
    float grainy = smoothstep(0.0, 0.55, gnoise(d * 95.0, uSeed + 41u) + 0.7 * gnoise(d * 34.0, uSeed + 43u) + 0.25);
    fac = max(fac, plage * grainy);
    if (q < 1.25) {
      vec3 t1 = normalize(cross(s, abs(s.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), t2 = cross(s, t1);
      vec3 u = d - s * c;
      float phi = atan(dot(u, t2), dot(u, t1) + 1e-6);
      float bend = 0.25 * gnoise(vec3(cos(phi) * 3.0, sin(phi) * 3.0, q * 2.0 + float(i)), uSeed + 61u);
      float ph = phi + bend;
      float fil = gnoise(vec3(cos(ph) * 21.0, sin(ph) * 21.0, q * 1.3 + float(i) * 3.1), uSeed + 47u)
        + 0.55 * gnoise(vec3(cos(ph) * 43.0, sin(ph) * 43.0, q * 2.6), uSeed + 53u);
      float pen = 1.0 - smoothstep(0.88, 1.08, q + 0.16 * fil);
      float umb = 1.0 - smoothstep(0.4, 0.53, q + 0.07 * fil + 0.05 * gnoise(d / r * 6.0, uSeed + 59u));
      float dark = max(umb * 0.97, pen * clamp(0.46 + 0.66 * fil + 0.18 * (1.0 - q), 0.14, 0.78));
      spot = max(spot, dark);
      fac *= 1.0 - pen;
    }
  }
  o = vec4(a, b, spot, clamp(fac, 0.0, 1.0));
}`;

  /* corona noise over directions: r broad streamers, g fine rays, b spicules, a turbulence */
  const CORONA_BAKE_FS = `
#include "noise"
#include "cube"
uniform int uFace;
uniform float uFaceSize;
uniform uint uSeed;
out vec4 o;
void main() {
  vec3 d = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  vec3 w = d + 0.25 * noiseVec(d * 2.0, uSeed + 1u);
  float broad = clamp(0.5 + 0.95 * fbm(w * 1.7, 4, 0.55, uSeed + 3u), 0.0, 1.0);
  vec3 w2 = d + 0.08 * noiseVec(d * 6.0, uSeed + 5u);
  float rays = clamp(0.5 + 0.9 * fbm(w2 * 8.0, 4, 0.6, uSeed + 7u), 0.0, 1.0);
  float spic = clamp(0.5 + 1.1 * gnoise(d * 95.0, uSeed + 9u) + 0.4 * gnoise(d * 41.0, uSeed + 11u), 0.0, 1.0);
  float turb = clamp(0.5 + 0.9 * fbm(w * 4.0, 5, 0.6, uSeed + 13u), 0.0, 1.0);
  o = vec4(broad, rays, spic, turb);
}`;

  /* ================================================================== GLSL: shared swarm maths */
  WS.glsl.dyson_lib = `
#include "megab"
#define MAX_BANDS ${MAX_BANDS}
uniform mat3 uBandRot[MAX_BANDS];
uniform vec4 uBandOrbit[MAX_BANDS];  // radius, angular speed, radial width, thickness
uniform vec4 uBandShade[MAX_BANDS];  // covering fraction, half thickness for shadows
uniform int uBandCount;
uniform vec3 uStarTint, uSurfTint;
uniform float uStarPower;
// position and travel direction on a band orbit: o = (anomaly at t=0, radial offset, normal offset)
vec3 orbitPos(int k, float u0, float dr, float dh, out vec3 tangent) {
  float u = u0 + uBandOrbit[k].y * uTime;
  float r = uBandOrbit[k].x + dr;
  tangent = uBandRot[k] * vec3(-sin(u), 0.0, cos(u));
  return uBandRot[k] * vec3(cos(u) * r, dh, sin(u) * r);
}
// fraction of starlight reaching p after passing the inner shells
float shellShadow(vec3 p, int self) {
  float r = length(p); vec3 d = p / r;
  float vis = 1.0;
  for (int k = 0; k < MAX_BANDS; k++) {
    if (k >= uBandCount) break;
    float a = uBandOrbit[k].x;
    if (k == self || a > r - 0.06) continue;
    float lat = abs(dot(d, uBandRot[k][1]));
    float hw = uBandShade[k].y / a;
    vis *= 1.0 - uBandShade[k].x * (1.0 - smoothstep(hw * 0.55, hw * 1.5 + 0.006, lat));
  }
  return vis;
}
vec3 starIrradiance(float r) { return uStarTint * (uStarPower / pow(max(r, 1.0), 1.35)); }
`;

  /* panel optics shared by both LODs */
  WS.glsl.dyson_panel = `
uniform vec3 uMirrorCol, uFrameCol, uBackCol, uRadCol;
// radiance of the star-facing mirror: reflects the photosphere itself when geometry allows (a true specular flash)
vec3 mirrorFront(vec3 p, vec3 n, vec3 V, float shadow, float soft) {
  float r = length(p);
  vec3 S = -p / r;
  vec3 R = reflect(-V, n);
  float cs = clamp(dot(R, S), -1.0, 1.0);
  float starAng = asin(min(0.999, 1.0 / r));
  float ang = acos(cs);
  float disc = 1.0 - smoothstep(starAng - soft - 0.015, starAng + soft + 0.015, ang);
  float limb = mix(0.55, 1.0, sqrt(max(1.0 - pow2(min(ang / starAng, 1.0)), 0.0)));
  vec3 E = starIrradiance(r);
  float lobe = pow(max(cs, 0.0), 5.0);
  float wide = 0.5 + 0.5 * cs;
  vec3 col = uMirrorCol * (E * (0.2 + 0.42 * wide * wide + 1.3 * lobe) + uSurfTint * disc * limb * 3.2 + uStarTint * 0.14 * pow(max(cs, 0.0), 40.0));
  return col * shadow + uMirrorCol * 0.006;
}
// night side: nearly black, a dull red radiator, light leaking round the rim when the star is behind
vec3 panelBack(vec3 p, vec3 V, float shadow) {
  vec3 S = -normalize(p);
  vec3 E = starIrradiance(length(p));
  float bounce = 0.35 + 0.65 * max(dot(V, -S), 0.0);
  return uBackCol * (0.24 + 0.2 * bounce) + uBackCol * E * 0.05 + vec3(0.0007, 0.0011, 0.0024);
}
float radiatorHeat(float seed) { return step(0.68, fract(seed * 5.3)); }
// share of panels whose polished rim catches the star along one edge when seen from behind
float edgeCatch(float seed) { return step(0.62, fract(seed * 11.37)); }
float rimGlint(vec3 p, vec3 V, float seed) {
  float back = max(dot(V, normalize(p)), 0.0);                 // viewer on the night side, star behind
  // a share of the frames are polished enough to catch the star along their rim
  float catchLight = step(0.72, fract(seed * 3.91)) * (0.18 + 0.5 * pow(back, 6.0));
  return 0.035 + 0.08 * back * back + catchLight + pow(back, 48.0) * 0.9 * step(0.45, fract(seed * 7.77)) + pow(max(1.0 - abs(dot(V, normalize(p))), 0.0), 4.0) * 0.45;
}
`;

  /* ================================================================== GLSL: collectors */
  const PANEL_COMMON = `
#include "dyson_lib"
#include "dyson_panel"
layout(location = 0) in vec3 aPos;
layout(location = 4) in vec4 i0;   // anomaly, radial offset, normal offset, size
layout(location = 5) in vec4 i1;   // band, seed, type, tilt
void panelFrame(out vec3 p, out vec3 n, out vec3 e1, out vec3 e2) {
  int k = int(i1.x + 0.5);
  vec3 tang;
  p = orbitPos(k, i0.x, i0.y, i0.z, tang);
  float s = i1.y;
  vec3 inward = -normalize(p);
  vec3 bin = normalize(cross(inward, tang));
  float wobCode = floor((i1.w + 5.0) / 10.0);
  float cant = i1.w - wobCode * 10.0;
  float wob = 0.02 + wobCode * 0.01;
  vec3 base = inward * cos(cant) + tang * sin(cant);
  n = normalize(base + (tang * sin(uTime * (0.11 + 0.17 * s) + s * 40.0) + bin * sin(uTime * (0.07 + 0.13 * fract(s * 7.0)) + s * 91.0)) * wob);
  e1 = normalize(tang - n * dot(tang, n));
  e2 = cross(n, e1);
}
`;

  const NEAR_VS = `
${PANEL_COMMON}
uniform float uLodPixels;
out vec3 vWorld, vNormal, vCenter;
out vec2 vLocal;
out vec4 vInfo;   // seed, type, shadow, pixel radius
void main() {
  vec3 p, n, e1, e2; panelFrame(p, n, e1, e2);
  float size = i0.w;
  float zv = dot(p - uCamPos, uCamForward);
  float px = size / max(zv * pixelAngle(), 1e-6);
  vec3 w = p + (e1 * aPos.x + e2 * aPos.y) * size;
  vWorld = w; vNormal = n; vCenter = p; vLocal = aPos.xy;
  vInfo = vec4(i1.y, i1.z, shellShadow(p, int(i1.x + 0.5)), px);
  gl_Position = (px < uLodPixels || zv <= 0.0) ? vec4(0.0) : uViewProj * vec4(w, 1.0);
}`;

  const NEAR_FS = `
#include "dyson_lib"
#include "dyson_panel"
in vec3 vWorld, vNormal, vCenter;
in vec2 vLocal;
in vec4 vInfo;
out vec4 o;
float boxCov(float x, float h, float f) { return clamp((h - abs(x)) / max(f, 1e-6) + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / max(f, 1e-6) + 0.001); }
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float seed = vInfo.x; int type = int(vInfo.y + 0.5); float shadow = vInfo.z;
  vec2 q = vLocal, fw = max(fwidth(q), vec2(1e-5));
  float f = max(fw.x, fw.y);
  // distance to the outline (unit shape) for the structural frame and struts
  float edge, strut, cell;
  if (type == 0) {
    vec2 a = abs(q);
    edge = 0.866 - max(a.y, a.x * 0.866 + a.y * 0.5);
    float ang = atan(q.y, q.x + 1e-5), sect = floor(ang / 1.0471976);
    float sa = ang - (sect + 0.5) * 1.0471976;
    strut = max(boxCov(sin(abs(sa) - 0.5236) * length(q), 0.018, f), boxCov(length(q) - 0.45, 0.014, f));
    N = normalize(N + (normalize(cross(N, vec3(0.21, 0.93, 0.31)) + 1e-5) * sin(sect * 2.4 + seed * 33.0) + normalize(cross(N, vec3(0.93, 0.11, -0.35)) + 1e-5) * cos(sect * 1.7 + seed * 17.0)) * 0.012);
    strut = max(strut, 1.0 - smoothstep(0.1, 0.12 + f, length(q)));
    cell = boxCov(fract(q.x * 7.0) - 0.5, 0.04, f * 7.0) + boxCov(fract(q.y * 7.0) - 0.5, 0.04, f * 7.0);
  } else if (type == 1) {
    vec2 a = abs(q);
    edge = 0.72 - max(a.x, a.y);
    strut = max(boxCov((q.x - q.y) * 0.7071, 0.022, f), boxCov((q.x + q.y) * 0.7071, 0.022, f));
    strut = max(strut, 1.0 - smoothstep(0.09, 0.11 + f, length(q)));
    N = normalize(N + vec3(q.x, q.y * 0.5, -q.x * q.y) * 0.015);
    cell = boxCov(fract(q.x * 5.0) - 0.5, 0.03, f * 5.0);
  } else {
    float ax = abs(q.x);
    bool bus = ax < 0.13;
    edge = bus ? 0.2 - abs(q.y) : min(min(ax - 0.17, 1.0 - ax), 0.44 - abs(q.y));
    strut = bus ? 1.0 : boxCov(fract(ax * 3.6) - 0.5, 0.05, f * 3.6);
    cell = boxCov(fract(q.y * 9.0) - 0.5, 0.05, f * 9.0) + boxCov(fract(q.x * 14.4) - 0.5, 0.07, f * 14.4);
  }
  float frameCov = max(1.0 - clamp((edge - 0.075) / f + 0.5, 0.0, 1.0), strut);
  frameCov = mix(frameCov, 0.26, smoothstep(0.12, 0.4, f));
  float cells = min(cell, 1.0) * (1.0 - smoothstep(0.03, 0.12, f));
  bool front = dot(N, V) > 0.0;
  vec3 col;
  float variation = 0.82 + 0.36 * fract(seed * 13.7);
  if (front) {
    vec3 m = mirrorFront(vCenter, N, V, shadow, f * 0.02) * variation;
    if (type == 2) m *= vec3(0.55, 0.7, 1.0);
    m *= 1.0 - 0.35 * cells;
    vec3 fr = uFrameCol * starIrradiance(length(vCenter)) * (0.12 + 0.3 * max(dot(N, -normalize(vCenter)), 0.0)) * shadow;
    col = mix(m, fr, frameCov);
  } else {
    vec3 b = panelBack(vCenter, V, shadow) * variation * (1.0 - 0.3 * cells);
    // radiator loops glowing dull red
    float tubes = boxCov(fract(q.y * 4.0 + 0.1) - 0.5, 0.07, f * 4.0);
    tubes = mix(tubes, 0.14, smoothstep(0.05, 0.2, f));
    b += uRadCol * (0.0012 + radiatorHeat(seed) * (0.006 + 0.085 * tubes));
    b += uBackCol * starIrradiance(length(vCenter)) * 0.25 * strut + uBackCol * 0.12 * (1.0 - cells) * step(0.5, fract(seed * 9.1));
    vec3 fr = uFrameCol * (starIrradiance(length(vCenter)) * rimGlint(vCenter, V, seed) * shadow + 0.018);
    col = mix(b, fr, frameCov);
    float arc = clamp((0.1 - edge) / f + 0.5, 0.0, 1.0) * min(1.0, 0.2 / f);
    vec2 side = vec2(cos(seed * 40.0), sin(seed * 40.0));
    float facing = max(dot(q * inversesqrt(max(dot(q, q), 1e-4)), side), 0.0);
    col += uFrameCol * starIrradiance(length(vCenter)) * shadow * edgeCatch(seed) * arc * facing * facing * 2.6;
    // a few panels carry crewed service modules with lit windows
    if (fract(seed * 31.7) < 0.06) {
      float lamp = 1.0 - smoothstep(0.05, 0.07 + f * 1.5, length(q - vec2(0.2, -0.15)));
      col += vec3(1.0, 0.78, 0.5) * lamp * 1.1;
    }
  }
  o = vec4(col, 0.0);
}`;

  const FAR_VS = `
${PANEL_COMMON}
uniform float uLodPixels;
out vec4 vColor;       // premultiplied radiance, coverage
out vec2 vQuad;        // position inside the footprint in pixels
out vec2 vHalf;
void main() {
  vec3 p, n, e1, e2; panelFrame(p, n, e1, e2);
  float size = i0.w;
  vec4 c = uViewProj * vec4(p, 1.0);
  float zv = dot(p - uCamPos, uCamForward);
  float pxr = size / max(zv * pixelAngle(), 1e-6);
  gl_Position = vec4(0.0);
  if (pxr >= uLodPixels || c.w <= 0.0) return;
  // projected panel axes in pixels
  vec4 c1 = uViewProj * vec4(p + e1 * size, 1.0), c2 = uViewProj * vec4(p + e2 * size, 1.0);
  vec2 s0 = c.xy / c.w;
  vec2 a1 = (c1.xy / c1.w - s0) * 0.5 * uResolution, a2 = (c2.xy / c2.w - s0) * 0.5 * uResolution;
  int type = int(i1.z + 0.5);
  float shapeArea = type == 0 ? 2.6 : type == 1 ? 2.07 : 1.6;
  float area = abs(a1.x * a2.y - a1.y * a2.x) * shapeArea;
  // footprint rectangle: long axis of the projected panel, never thinner than a pixel
  vec2 major = dot(a1, a1) > dot(a2, a2) ? a1 : a2;
  float len = length(major);
  vec2 ax = len > 1e-4 ? major / len : vec2(1.0, 0.0), ay = vec2(-ax.y, ax.x);
  float hl = max(len * 0.9, 0.6);
  float hw = max(area / (4.0 * hl), 0.6);
  hl = max(hl, hw);
  float cover = clamp(area / (4.0 * hl * hw), 0.0, 1.0);
  vec2 corner = aPos.xy;   // quad corners in [-1,1]
  vec2 ext = vec2(hl, hw) + 0.75;
  vec2 off = ax * corner.x * ext.x + ay * corner.y * ext.y;
  gl_Position = vec4(c.xy + off * 2.0 / uResolution * c.w, c.z, c.w);
  vQuad = corner * ext; vHalf = vec2(hl, hw);
  vec3 V = normalize(uCamPos - p);
  float shadow = shellShadow(p, int(i1.x + 0.5));
  vec3 col;
  float variation = 0.82 + 0.36 * fract(i1.y * 13.7);
  if (dot(n, V) > 0.0) {
    vec3 m = mirrorFront(p, n, V, shadow, 0.02) * variation * mix(1.0, 1.5, (1.0 - smoothstep(0.35, 1.3, pxr)));
    if (type == 2) m *= vec3(0.55, 0.7, 1.0);
    vec3 fr = uFrameCol * starIrradiance(length(p)) * 0.32 * shadow;
    col = mix(m * 0.93, fr, 0.26);
  } else {
    vec3 b = panelBack(p, V, shadow) * variation + uRadCol * (0.0012 + radiatorHeat(i1.y) * 0.016);
    vec3 fr = uFrameCol * (starIrradiance(length(p)) * rimGlint(p, V, i1.y) * shadow + 0.018);
    col = mix(b, fr, 0.26) + uFrameCol * starIrradiance(length(p)) * shadow * edgeCatch(i1.y) * 0.085;
    if (fract(i1.y * 31.7) < 0.06) col += vec3(1.0, 0.78, 0.5) * 0.012;
  }
  vColor = vec4(col, cover);
}`;

  const FAR_FS = `
in vec4 vColor;
in vec2 vQuad;
in vec2 vHalf;
out vec4 o;
void main() {
  // box-filtered coverage of the footprint rectangle
  vec2 c = clamp(min(vQuad + 0.5, vHalf) - max(vQuad - 0.5, -vHalf), 0.0, 1.0);
  float a = vColor.a * c.x * c.y;
  if (a < 0.002) discard;
  o = vec4(vColor.rgb * a, 1.0 - a);
}`;

  /* glints: brief sharp flashes as individual mirrors sweep their reflection across the viewer */
  const GLINT_VS = `
${PANEL_COMMON}
layout(location = 1) in vec2 aCorner;
uniform float uFlash;
out vec2 vC;
out vec3 vColor;
void main() {
  gl_Position = vec4(0.0);
  float s = i1.y;
  if (fract(s * 57.31) > 0.028 * uFlash) return;
  float T = 5.0 + 13.0 * fract(s * 3.7);
  float x = (fract(uTime / T + s * 11.0) - 0.5) * T;
  float I = exp(-x * x / 0.09);
  if (I < 0.02) return;
  vec3 p, n, e1, e2; panelFrame(p, n, e1, e2);
  vec3 V = normalize(uCamPos - p);
  float facing = dot(n, V);
  float shadow = shellShadow(p, int(i1.x + 0.5));
  vec3 E = starIrradiance(length(p));
  vec3 col = facing > 0.0 ? uMirrorCol * E * 9.0 * (0.35 + 0.65 * facing) : uFrameCol * E * 1.6 * (0.2 + 3.0 * rimGlint(p, V, s));
  float cov;
  vec3 q = spritePoint(p, vec2(0.0), i0.w, 1.0, cov);
  vec4 c = uViewProj * vec4(p, 1.0);
  float sizePx = 5.0 + 7.0 * fract(s * 19.0) * step(0.0, facing);
  gl_Position = vec4(c.xy + aCorner * sizePx * 2.0 / uResolution * c.w, c.z, c.w);
  vC = aCorner; vColor = col * I * shadow;
}`;

  const GLINT_FS = `
in vec2 vC;
in vec3 vColor;
out vec4 o;
void main() {
  float r2 = dot(vC, vC);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 28.0);
  float rays = exp(-abs(vC.x) * 28.0) * exp(-abs(vC.y) * 3.4) + exp(-abs(vC.y) * 28.0) * exp(-abs(vC.x) * 3.4);
  o = vec4(vColor * (core + 0.22 * rays) * (1.0 - r2), 1.0);
}`;

  /* ================================================================== GLSL: stations (habitats, hubs, forges) */
  const STATION_VS = `
#include "dyson_lib"
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aExtra;
layout(location = 4) in vec4 i0;   // anomaly, radial offset, normal offset, scale
layout(location = 5) in vec4 i1;   // band, seed, spin rate, kind
out vec3 vWorld, vNormal, vObj, vCenter;
out vec2 vUv;
out vec4 vInfo;   // material, seed, shadow, kind
void main() {
  int k = int(i1.x + 0.5);
  vec3 tang;
  vec3 c = orbitPos(k, i0.x, i0.y, i0.z, tang);
  vec3 up = -normalize(c);                         // stations face the star along their +Y axis
  if (i1.w < 1.5) {                                // habitats keep their own spin axes
    vec3 own = vec3(sin(i1.y * 91.0), sin(i1.y * 53.0 + 2.0), sin(i1.y * 17.0 + 4.0));
    up = normalize(uBandRot[k][1] + up * 0.35 + own * 0.75);
  }
  vec3 x = normalize(tang - up * dot(tang, up)), z = cross(x, up);
  float a = uTime * i1.z + i1.y * 6.283;
  bool spins = aExtra.y > 0.5;
  vec3 lp = aPos, ln = aNormal;
  if (spins) {
    float ca = cos(a), sa = sin(a);
    lp = vec3(ca * aPos.x - sa * aPos.z, aPos.y, sa * aPos.x + ca * aPos.z);
    ln = vec3(ca * aNormal.x - sa * aNormal.z, aNormal.y, sa * aNormal.x + ca * aNormal.z);
  }
  vec3 w = c + (x * lp.x + up * lp.y + z * lp.z) * i0.w;
  vWorld = w; vNormal = x * ln.x + up * ln.y + z * ln.z; vObj = aPos; vCenter = c; vUv = aUv;
  vInfo = vec4(aExtra.x, i1.y, shellShadow(c, k), i1.w);
  float zv = dot(c - uCamPos, uCamForward);
  gl_Position = i0.w < 0.35 * zv * pixelAngle() ? vec4(0.0) : uViewProj * vec4(w, 1.0);
}`;

  const STATION_FS = `
#include "dyson_lib"
#include "pbr"
#include "hash"
in vec3 vWorld, vNormal, vObj, vCenter;
in vec2 vUv;
in vec4 vInfo;
uniform vec3 uMirrorCol, uFrameCol, uBeamCol;
out vec4 o;
float boxCov(float x, float h, float f) { return clamp((h - abs(x)) / max(f, 1e-6) + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / max(f, 1e-6) + 0.001); }
void main() {
  int mat = int(vInfo.x + 0.5);
  float seed = vInfo.y, shadow = vInfo.z;
  vec3 N = normalize(vNormal), V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  vec3 S = -normalize(vCenter);
  vec3 E = starIrradiance(length(vCenter)) * shadow;
  vec2 uv = vUv, fw = max(fwidth(uv), vec2(1e-6));
  vec3 albedo = mix(vec3(0.12, 0.13, 0.15), vec3(0.19, 0.16, 0.13), step(0.6, fract(seed * 4.7))); float rough = 0.5, metal = 0.45;
  vec3 emit = vec3(0.0);
  if (mat == 0 || mat == 1) {
    vec2 cell = vec2(0.16, 0.11);
    vec2 id = floor(uv / cell);
    float h = hash1(ivec3(int(id.x), int(id.y), int(seed * 100.0)), 3u);
    albedo *= 0.75 + 0.5 * h;
    // plate seams, filtered to the pixel footprint
    vec2 edgeDist = min(fract(uv / cell), 1.0 - fract(uv / cell)) * cell;
    vec2 seam = clamp((0.0022 - edgeDist) / fw + 0.5, 0.0, 1.0) * min(vec2(1.0), 0.0044 / fw);
    albedo *= 1.0 - 0.45 * max(seam.x, seam.y);
    if (mat == 1) {
      // rows of habitat windows
      vec2 wc = vec2(0.07, 0.055);
      vec2 cid = floor(uv / wc);
      float on = step(0.42, hash1(ivec3(int(cid.x), int(cid.y), int(seed * 300.0)), 7u));
      float shape = boxCov(fract(uv.x / wc.x) - 0.5, 0.25, fw.x / wc.x) * boxCov(fract(uv.y / wc.y) - 0.5, 0.2, fw.y / wc.y);
      float far = smoothstep(0.35, 1.0, max(fw.x / wc.x, fw.y / wc.y));
      float lit = mix(shape * on, 0.11, far);
      vec3 wcol = fract(seed * 7.0) < 0.65 ? vec3(1.0, 0.72, 0.42) : vec3(0.6, 0.82, 1.0);
      emit += wcol * lit * 2.2;
      albedo = mix(albedo, vec3(0.02), mix(shape, 0.2, far));
      rough = 0.3;
    }
  } else if (mat == 2) {
    // mirror petals of hubs and colony reflectors
    vec2 g = uv * 15.0, gw = fw * 15.0;
    float cellId = hash1(ivec3(int(floor(g.x)), int(floor(g.y)), int(seed * 77.0)), 11u);
    albedo = uMirrorCol * (0.45 + 0.4 * cellId); rough = 0.18; metal = 1.0;
    float grid = max(boxCov(fract(g.x) - 0.5, 0.07, gw.x), boxCov(fract(g.y) - 0.5, 0.07, gw.y));
    grid = mix(grid, 0.24, smoothstep(0.25, 0.8, max(gw.x, gw.y)));
    albedo = mix(albedo, uFrameCol * 0.16, grid);
    vec3 R = reflect(-V, N);
    float cs = dot(R, S);
    float starAng = asin(min(0.999, 1.0 / length(vCenter)));
    emit += uMirrorCol * uSurfTint * (1.0 - smoothstep(starAng - 0.03, starAng + 0.03, acos(clamp(cs, -1.0, 1.0)))) * (0.55 + 0.9 * cellId) * shadow * (1.0 - grid);
    emit += uMirrorCol * E * 0.08 * max(dot(N, S), 0.0) * (1.0 - grid);
  } else if (mat == 3) {
    albedo = vec3(0.05, 0.055, 0.065); rough = 0.45; metal = 0.5;
  } else if (mat == 4) {
    // radiators: fine hot tubes in separated panels, cooling toward the tips
    albedo = vec3(0.02); rough = 0.4;
    float tube = boxCov(fract(uv.x * 22.0) - 0.5, 0.1, fw.x * 22.0);
    tube = mix(tube, 0.2, smoothstep(0.3, 1.0, fw.x * 22.0));
    float seg = boxCov(fract(uv.y * 7.0) - 0.5, 0.05, fw.y * 7.0);
    float cool = 0.45 + 0.55 * (1.0 - smoothstep(0.0, 0.62, uv.y));
    emit += mix(vec3(0.6, 0.05, 0.006), vec3(1.0, 0.22, 0.04), cool) * (0.03 + 0.42 * tube) * cool * (1.0 - 0.9 * seg);
    albedo += vec3(0.05) * seg;
  } else if (mat == 5) {
    // furnaces and floodlights behind grilles
    float gx = fract(vObj.x * 38.0 + vObj.z * 19.0), gy = fract(vObj.y * 38.0);
    float grill = mix(step(0.35, gx) * step(0.3, gy), 0.45, smoothstep(0.15, 0.6, length(fwidth(vObj)) * 38.0));
    emit += vec3(1.0, 0.62, 0.3) * (0.25 + 2.4 * grill) * (0.8 + 0.2 * sin(uTime * 3.0 + seed * 40.0));
    albedo = vec3(0.02);
  } else if (mat == 6) {
    // receivers drinking the power beams
    emit += uBeamCol * (3.2 + 1.5 * sin(uTime * 5.0 + seed * 25.0 + uv.y * 20.0));
    albedo = vec3(0.02);
  } else if (mat == 7) {
    albedo = uFrameCol * 0.8; rough = 0.3; metal = 0.9;
  }
  vec3 col = brdf(N, V, S, albedo, rough, metal, E);
  // fill: light bounced around the swarm, a warm rim from the star behind
  col += albedo * uStarTint * (0.012 + 0.025 * max(dot(N, -S), 0.0));
  col += uStarTint * pow5(1.0 - max(dot(N, V), 0.0)) * pow(max(dot(V, -S), 0.0), 2.0) * 0.35 * shadow;
  o = vec4(col + emit, 0.0);
}`;

  /* ================================================================== GLSL: photosphere */
  const STAR_VS = `
#include "frame"
layout(location = 0) in vec3 aPos;
out vec3 vDir;
void main() { vDir = aPos; gl_Position = uViewProj * vec4(aPos, 1.0); }`;

  WS.glsl.dyson_star = `
uniform mat3 uStarRot;
// differential rotation: the equator turns faster than the poles
vec3 starObject(vec3 world, float time) {
  vec3 d = transpose(uStarRot) * world;
  float a = -time * 0.011 * (1.0 - 0.22 * d.y * d.y);
  float c = cos(a), s = sin(a);
  return vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
}
`;

  const STAR_FS = `
#include "frame"
#include "noise"
#include "intersect"
#include "dyson_star"
uniform samplerCube uSurface;
uniform float uPower;
uniform vec3 uHot, uCool, uSpotCol;
in vec3 vDir;
out vec4 o;
void main() {
  vec3 rd = cameraRay(gl_FragCoord.xy);
  vec2 hit = raySphere(uCamPos, rd, 1.0);
  vec3 n = hit.x <= hit.y ? normalize(uCamPos + rd * hit.x) : normalize(vDir);
  float mu = clamp(dot(n, -rd), 0.0, 1.0);
  vec3 d = starObject(n, uTime);
  float footprint = pixelAngle() * length(uCamPos - n) / max(mu, 0.25);
  // boiling: a slow flow distortion and a cross-fade between two granule populations
  vec3 flow = vec3(gnoise(d * 38.0 + vec3(0.0, uTime * 0.09, 0.0), 11u), gnoise(d * 38.0 + vec3(7.1, 0.0, uTime * 0.08), 12u), gnoise(d * 38.0 + vec3(uTime * 0.085, 3.3, 0.0), 13u));
  vec3 look = d + flow * 0.0032;
  vec4 s = texture(uSurface, look);
  float x = fract(uTime / 11.0 + 0.5 * gnoise(d * 6.0, 17u));
  float k = smoothstep(0.0, 1.0, abs(x * 2.0 - 1.0));
  float g = mix(s.r, s.g, k);
  g = 0.55 + (g - 0.55) / sqrt(k * k + (1.0 - k) * (1.0 - k));
  // detail beyond the texture when close
  float magnify = 1.0 - smoothstep(0.0006, 0.0022, footprint);
  if (magnify > 0.0) g += magnify * (0.16 * gnoise(look * 260.0 + vec3(0.0, uTime * 0.25, 0.0), 19u) + 0.09 * gnoise(look * 610.0, 23u));
  float aa = 1.0 - smoothstep(0.004, 0.012, footprint);
  g = mix(0.62, g, aa * mix(0.78, 1.0, 1.0 - smoothstep(0.0016, 0.0042, footprint)));
  float meso = gnoise(d * 9.0 + vec3(uTime * 0.012), 29u) + 0.55 * gnoise(d * 23.0 - vec3(uTime * 0.02), 31u) + 0.35 * gnoise(d * 51.0, 37u) * aa;
  float giant = gnoise(d * 3.3 + vec3(0.0, uTime * 0.004, 0.0), 41u);
  float spot = texture(uSurface, d + flow * 0.0008).b;
  float fac = s.a;
  // colour from local temperature: dark red-orange lanes to pale granule crests
  float t = clamp(0.5 + (g - 0.62) * 1.15 + 0.3 * meso + 0.2 * giant, 0.0, 1.2);
  vec3 col = mix(uCool, uHot, smoothstep(-0.02, 1.02, t)) * (0.42 + 0.86 * t);
  col += uHot * uHot * 0.28 * smoothstep(0.78, 1.15, t);
  // limb darkening (stronger toward the blue), faculae shining near the limb
  vec3 ld = pow(vec3(max(mu, 0.04)), vec3(0.42, 0.56, 0.76));
  col *= ld;
  col *= 1.0 + fac * (0.22 + 1.5 * pow(1.0 - mu, 1.6)) * (0.6 + 0.8 * g);
  float pen = smoothstep(0.05, 0.3, spot), umb = smoothstep(0.72, 0.93, spot);
  vec3 quiet = mix(uCool, uHot, 0.55) * 0.92 * ld;
  col = mix(col, quiet * (1.15 - 1.05 * spot) * mix(vec3(1.0), uSpotCol, 0.75 * smoothstep(0.1, 0.7, spot)), pen);
  col = mix(col, uSpotCol * ld * 0.055 * (0.5 + 1.1 * g), umb);
  o = vec4(col * uPower, 0.0);
}`;

  /* ================================================================== GLSL: dust lit through the swarm */
  const DUST_FS = `
#include "dyson_lib"
#include "intersect"
#include "dither"
uniform sampler2D uDepth;
uniform samplerCube uCoronaTex;
uniform vec2 uNearFar, uVolToFull;
uniform vec3 uAxis;
uniform float uDust;
out vec4 o;
// like shellShadow, but with wider penumbrae so the thin shadow sheets survive coarse sampling
float sheetShadow(vec3 p) {
  float r = length(p); vec3 d = p / r;
  float vis = 1.0;
  for (int k = 0; k < MAX_BANDS; k++) {
    if (k >= uBandCount) break;
    float a = uBandOrbit[k].x;
    if (a > r) continue;
    float lat = abs(dot(d, uBandRot[k][1]));
    float hw = uBandShade[k].y / a;
    float soft = 1.0 - smoothstep(hw * 0.5, hw * 2.4 + 0.014, lat);
    vis *= 1.0 - min(0.96, uBandShade[k].x * 1.7) * soft * smoothstep(a - 0.02, a + 0.05, r);
  }
  return vis;
}
void main() {
  vec2 full = gl_FragCoord.xy * uVolToFull;
  vec3 ro = uCamPos, rd = cameraRay(full);
  float tScene = sceneDistance(texelFetch(uDepth, ivec2(full), 0).r, rd, uNearFar);
  vec2 hit = raySphere(ro, rd, 5.6);
  float t0 = max(hit.x, 0.0), t1 = min(hit.y, tScene);
  float acc = 0.0;
  if (t1 > t0) {
    float tca = -dot(ro, rd);
    float D = sqrt(max(dot(ro, ro) - tca * tca, 0.0) + 0.3);
    float th0 = atan((t0 - tca) / D), th1 = atan((t1 - tca) / D);
    float jitter = ign(gl_FragCoord.xy + 5.588 * float(uAccum));
    for (int i = 0; i < DUST_STEPS; i++) {
      float th = mix(th0, th1, (float(i) + jitter) / float(DUST_STEPS));
      float t = tca + D * tan(th);
      vec3 p = ro + rd * t;
      float r = length(p);
      if (r < 1.03) continue;
      vec3 d = p / r;
      float lat = dot(d, uAxis);
      // grains thin out close to the star (sublimation) and linger in a flattened cloud among the shells
      float dens = (0.25 + 0.75 * exp(-lat * lat * 5.0)) * exp(-(r - 1.0) * 0.55) * smoothstep(1.1, 2.1, r);
      float mu = dot(d, -rd);                         // star -> grain -> viewer
      float g = 0.45;
      float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
      float w = (D * D + (t - tca) * (t - tca)) / D;  // inverse pdf of the equi-angular samples
      float sh = sheetShadow(p);
      // radial shafts: starlight escaping through the gaps of the swarm
      float c = cos(uTime * 0.006), sn = sin(uTime * 0.006);
      vec3 dr = vec3(c * d.x - sn * d.z, d.y, sn * d.x + c * d.z);
      float gap = textureLod(uCoronaTex, dr, 1.0).g * textureLod(uCoronaTex, dr.zxy, 2.0).a;
      float shaft = 0.18 + 5.2 * gap * gap * gap;
      acc += dens * phase * sh * sh * shaft * w / r;
    }
    acc *= (th1 - th0) / float(DUST_STEPS);
  }
  // keep the veil off the face of the star itself
  float disc = dot(ro, ro) - pow2(dot(ro, rd));
  acc *= mix(0.3, 1.0, smoothstep(0.7, 1.5, disc));
  o = vec4(uStarTint * mix(vec3(1.0), vec3(1.0, 0.82, 0.62), 0.6) * (acc * uDust * 0.08), 1.0);
}`;

  /* ================================================================== GLSL: composite with corona */
  const COMPOSITE_FS = `
#include "megab"
#include "noise"
#include "dyson_star"
uniform sampler2D uScene, uDepth, uDustTex;
uniform samplerCube uCoronaTex;
uniform vec2 uNearFar;
uniform vec3 uCoronaCol, uChromoCol, uAxis;
uniform float uCorona, uPower;
out vec4 o;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uScene, px, 0);
  float depth = texelFetch(uDepth, px, 0).r;
  vec3 ro = uCamPos, rd = cameraRay(gl_FragCoord.xy);
  float tca = -dot(ro, rd);
  vec3 q = ro + rd * tca;
  float b = length(q);
  vec3 add = vec3(0.0);
  float veil = 0.0;
  if (tca > 0.0 && b < 7.0) {
    float tScene = sceneDistance(depth, rd, uNearFar);
    float pxw = pixelAngle() * tca;
    vec3 qn = q / max(b, 1e-5);
    float h = max(b - 1.0, 0.0);
    vec3 d = transpose(uStarRot) * qn;
    // slow drift and a gentle swirl of the streamers with distance
    float tw = uTime * 0.004 + h * 0.09;
    vec3 d1 = vec3(cos(tw) * d.x - sin(tw) * d.z, d.y, sin(tw) * d.x + cos(tw) * d.z);
    float lod = clamp(h * 1.6, 0.0, 5.0);
    vec4 c1 = textureLod(uCoronaTex, d1, lod);
    vec4 c2 = textureLod(uCoronaTex, normalize(d1.zxy + vec3(0.0, h * 0.35 - uTime * 0.006, 0.0)), max(lod - 0.5, 0.0));
    float equator = exp(-pow2(dot(qn, uAxis)) * 3.2);
    float streamer = pow(smoothstep(0.46, 0.84, c1.r), 1.5) * (0.35 + 0.95 * equator);
    vec4 c3 = textureLod(uCoronaTex, normalize(d1 * vec3(1.0, 1.0, -1.0) + vec3(h * 0.12 + uTime * 0.002, 0.0, 0.0)), max(lod - 1.0, 0.0));
    float rays = pow(clamp(0.2 + 1.7 * c1.g * c3.g, 0.0, 1.6), 1.7) + 0.25 * c2.g;
    float polar = (1.0 - equator) * smoothstep(0.55, 0.9, c3.g);
    float inner = exp(-h * 15.0) * 0.36 + exp(-h * 5.5) * 0.1 * (0.5 + rays);
    float mid = exp(-h * 2.3) * (0.008 + 0.26 * streamer + 0.05 * polar) * rays;
    float far = exp(-h * 0.85) * streamer * streamer * 0.09 * (0.3 + 1.2 * c3.r * c2.a) + 0.01 / (b * b * b);
    float cor = (inner * (0.75 + 0.5 * c1.a) + mid + far) * uCorona;
    // chromosphere: a thin ragged red rim of spicules
    float spic = textureLod(uCoronaTex, normalize(d + vec3(0.0, uTime * 0.0015, 0.0)), 0.0).b;
    float chromo = exp(-h / (0.0035 + 0.011 * spic * spic)) * (0.35 + 0.9 * spic);
    float outside = clamp((b - 1.0) / max(pxw, 1e-5) + 0.6, 0.0, 1.0);
    // everything nearer than the plane through the star's centre hides the corona behind it
    float vis = smoothstep(tca - 0.12, tca - 0.02, tScene);
    add = (uCoronaCol * cor + uChromoCol * chromo * 1.3) * outside * vis * uPower;
    // faint limb haze over the disc itself
    if (b < 1.0 && tScene < tca) add += uCoronaCol * 0.05 * pow(clamp(b, 0.0, 1.0), 12.0) * uPower * uCorona * step(tScene, tca - 0.8 * sqrt(max(1.0 - b * b, 0.0)) + 0.02);
    veil = clamp(cor * 2.4, 0.0, 0.85) * outside;
  }
  add += texture(uDustTex, gl_FragCoord.xy / uResolution).rgb;
  o = vec4(s.rgb + add, s.a * (1.0 - veil));
  gl_FragDepth = depth;
}`;

  /* ================================================================== GLSL: prominences */
  const PROM_VS = `
#include "megab"
#include "dyson_star"
layout(location = 0) in vec2 aST;
layout(location = 1) in vec4 p0;   // foot A (star object space), apex height
layout(location = 2) in vec4 p1;   // foot B, width
layout(location = 3) in vec4 p2;   // seed, brightness, twist, speed
uniform float uProm;
out vec2 vST;
out vec3 vData;   // intensity, coverage, on-disc factor
out float vSeed;
vec3 starWorld(vec3 d) {
  float a = uTime * 0.011 * (1.0 - 0.22 * d.y * d.y);
  float c = cos(a), s = sin(a);
  return uStarRot * vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
}
vec3 arc(float s) {
  vec3 A = p0.xyz, B = p1.xyz;
  float om = acos(clamp(dot(A, B), -1.0, 1.0));
  vec3 dir = om > 1e-3 ? (sin((1.0 - s) * om) * A + sin(s * om) * B) / sin(om) : A;
  float bulge = pow(max(sin(3.14159265 * s), 0.0), 0.75);
  float seed = p2.x;
  vec3 side = normalize(cross(A, B) + vec3(1e-4));
  vec3 along = normalize(B - A);
  float tm = uTime * 0.13 * p2.w;
  float wig = sin(s * (7.0 + 5.0 * fract(seed * 3.1)) + seed * 40.0 + tm) * 0.35 + sin(s * 17.0 + seed * 91.0 - tm * 1.7) * 0.15;
  float twist = sin(s * 9.42 * p2.z + seed * 6.28 + tm * 0.5);
  float height = p0.w * bulge * (1.0 + 0.16 * wig * bulge);
  vec3 off = side * (twist * 0.2 + wig * 0.12) * p0.w * bulge + along * cos(s * 9.42 * p2.z + seed * 6.28) * 0.07 * p0.w * bulge;
  return starWorld(normalize(dir + off)) * (0.995 + height);
}
void main() {
  float s = aST.x;
  vec3 P = arc(s);
  vec3 T = arc(min(s + 0.02, 1.0)) - arc(max(s - 0.02, 0.0));
  float cov;
  vec3 Q = ribbonPoint(P, T, aST.y, p1.w, 0.7, cov);
  gl_Position = uViewProj * vec4(Q, 1.0);
  // seen against the bright disc a prominence turns into a faint dark filament
  vec3 rd = normalize(P - uCamPos);
  float tca = -dot(uCamPos, rd), imp = sqrt(max(dot(uCamPos, uCamPos) - tca * tca, 0.0));
  float disc = (1.0 - smoothstep(0.985, 1.0, imp)) * step(length(P - uCamPos), tca);
  vST = aST; vData = vec3(p2.y * uProm, cov, disc); vSeed = p2.x;
}`;

  const PROM_FS = `
#include "noise"
uniform float uTime, uPower;
uniform vec3 uPromHot, uPromCool;
in vec2 vST;
in vec3 vData;
in float vSeed;
out vec4 o;
void main() {
  float prof = exp(-vST.y * vST.y * 2.8) - 0.06;
  if (prof <= 0.0) discard;
  float s = vST.x;
  // plasma blobs draining along the field lines
  float flow = gnoise(vec3(s * 9.0 - uTime * 0.22 * (fract(vSeed * 7.0) > 0.5 ? 1.0 : -1.0), vSeed * 31.0, uTime * 0.04), 5u);
  float knot = gnoise(vec3(s * 31.0 - uTime * 0.5, vSeed * 77.0, 0.0), 9u);
  float density = clamp(0.62 + 0.85 * flow + 0.35 * knot, 0.0, 1.4);
  float foot = 1.0 - smoothstep(0.0, 0.07, min(s, 1.0 - s));
  vec3 col = mix(uPromCool, uPromHot, clamp(density - 0.35 + foot, 0.0, 1.0)) * (density + foot * 0.8);
  float a = prof * vData.y;
  float em = vData.x * (1.0 - 0.93 * vData.z);
  float absorb = a * vData.z * 0.35 * density * min(vData.x * 2.0, 1.0);
  o = vec4(col * a * em * uPower, 1.0 - absorb);
}`;

  /* ================================================================== GLSL: power beams */
  const BEAM_VS = `
#include "dyson_lib"
layout(location = 0) in vec2 aST;
layout(location = 1) in vec4 s0;   // source: anomaly, radial offset, normal offset, band
layout(location = 2) in vec4 s1;   // target: same
layout(location = 3) in vec4 s2;   // width, phase, intensity, kind (0 feed, 1 export, 2 relay)
out vec2 vST;
out vec4 vData;   // length, phase, intensity * coverage, kind
void main() {
  vec3 t;
  vec3 A = orbitPos(int(s0.w + 0.5), s0.x, s0.y, s0.z, t);
  vec3 B = s2.w > 0.5 && s2.w < 1.5 ? A * 2.3 : orbitPos(int(s1.w + 0.5), s1.x, s1.y, s1.z, t);
  float s = aST.x;
  vec3 P = mix(A, B, s);
  float cov;
  float w = s2.x * (s2.w > 0.5 && s2.w < 1.5 ? mix(1.0, 1.9, s) : 1.0);
  vec3 Q = ribbonPoint(P, B - A, aST.y, w * 3.0, 1.5, cov);
  gl_Position = uViewProj * vec4(Q, 1.0);
  // dust only lights up a beam that crosses real distance; nearby the swarm shadows it a little
  vST = aST; vData = vec4(length(B - A), s2.y, s2.z * cov * mix(0.6, 1.0, shellShadow(P, -1)), s2.w);
}`;

  const BEAM_FS = `
uniform float uTime, uBeams;
uniform vec3 uBeamCol;
in vec2 vST;
in vec4 vData;
out vec4 o;
void main() {
  float y = abs(vST.y) * 3.0;
  float core = exp(-y * y * 3.2), halo = exp(-y * y * 0.55) * 0.12 - 0.001;
  float s = vST.x * vData.x;
  float pulse = pow(max(0.5 + 0.5 * sin(s * 26.0 - uTime * 9.0 + vData.y * 6.283), 0.0), 10.0);
  float fade = vData.w > 0.5 && vData.w < 1.5 ? exp(-vST.x * 4.5) * (1.0 - vST.x) : smoothstep(0.0, 0.04, vST.x) * (0.3 + 0.7 * vST.x * vST.x);
  vec3 c = mix(uBeamCol, vec3(1.0), core * 0.3) * (core * (0.22 + 1.0 * pulse) + max(halo, 0.0) * (0.3 + 0.6 * pulse));
  o = vec4(c * vData.z * fade * uBeams, 1.0);
}`;

  /* navigation lamps and furnace glows on stations */
  const LAMP_VS = `
#include "dyson_lib"
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 l0;   // anomaly, radial offset, normal offset, band
layout(location = 2) in vec4 l1;   // colour, size
layout(location = 3) in vec4 l2;   // period, phase, blink, intensity
out vec2 vC;
out vec3 vColor;
void main() {
  vec3 t;
  vec3 P = orbitPos(int(l0.w + 0.5), l0.x, l0.y, l0.z, t);
  float I = l2.w;
  if (l2.z > 0.5) { float x = fract(uTime / l2.x + l2.y); I *= 0.05 + exp(-x * 16.0) + 0.5 * exp(-abs(x - 0.16) * 24.0); }
  else I *= 0.85 + 0.15 * sin(uTime * 6.283 / l2.x + l2.y * 6.283);
  float cov;
  vec3 Q = spritePoint(P, aCorner, l1.w, 1.8, cov);
  gl_Position = uViewProj * vec4(Q, 1.0);
  vC = aCorner; vColor = l1.rgb * I * cov;
}`;

  const GLOW_FS = `
in vec2 vC;
in vec3 vColor;
out vec4 o;
void main() {
  float r2 = dot(vC, vC);
  if (r2 > 1.0) discard;
  float g = exp(-r2 * 12.0) + 0.14 * exp(-r2 * 3.0) - 0.007;
  o = vec4(vColor * max(g, 0.0), 1.0);
}`;

  /* ================================================================== geometry */
  function panelShape(type) {
    const pos = [], idx = [];
    const quad = (x0, y0, x1, y1) => { const b = pos.length / 3; pos.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
    if (type === 0) {
      pos.push(0, 0, 0);
      for (let i = 0; i < 6; i++) pos.push(Math.cos((i / 6) * TAU), Math.sin((i / 6) * TAU), 0);
      for (let i = 0; i < 6; i++) idx.push(0, 1 + i, 1 + ((i + 1) % 6));
    } else if (type === 1) quad(-0.72, -0.72, 0.72, 0.72);
    else { quad(-1, -0.44, -0.17, 0.44); quad(0.17, -0.44, 1, 0.44); quad(-0.13, -0.2, 0.13, 0.2); quad(-0.17, -0.035, 0.17, 0.035); }
    return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
  }

  /** station meshes (unit radius ~1). material: extra.x, spinning parts: extra.y = 1 */
  function stationMeshes() {
    const B = WS.render.megaKit.Builder;
    const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const spin = (m, from) => { for (let i = from; i < m.ex.length / 4; i++) m.ex[i * 4 + 1] = 1; };
    const torus = (m, R, r, mat, y = 0, nu = 64, nv = 10) => {
      const g = GEO.torus(R, r, nu, nv);
      m.add(g, I[0], I[1], I[2], [0, y, 0], mat);
    };
    // 0: wheel habitat — rotating torus with spokes around a still hub with solar wings
    const wheel = new B();
    wheel.tube([0, -0.62, 0], [0, 0.62, 0], 0.1, 0.1, 0, 12);
    wheel.tube([0, 0.62, 0], [0, 0.8, 0], 0.07, 0.02, 7, 10);
    wheel.tube([0, -0.62, 0], [0, -0.74, 0], 0.15, 0.11, 3, 12);
    for (const s of [-1, 1]) {
      wheel.tube([0, -0.45, 0], [s * 1.25, -0.45, 0], 0.016, 0.016, 3, 6);
      wheel.box([s * 0.98, -0.45, 0], I[0], I[1], I[2], 0.55, 0.012, 0.34, 2, 0.4);
    }
    let from = wheel.p.length / 3;
    torus(wheel, 1.0, 0.115, 1);
    torus(wheel, 1.0, 0.126, 0, 0.0, 64, 3);
    torus(wheel, 0.62, 0.03, 7);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      wheel.tube([Math.cos(a) * 0.09, 0, Math.sin(a) * 0.09], [Math.cos(a) * 0.93, 0, Math.sin(a) * 0.93], 0.022, 0.022, 0, 6);
      const mx = Math.cos(a) * 1.14, mz = Math.sin(a) * 1.14, radial = [Math.cos(a), 0, Math.sin(a)], tang = [-Math.sin(a), 0, Math.cos(a)];
      wheel.box([mx, 0, mz], radial, I[1], tang, 0.07, 0.12, 0.2, i % 2 ? 1 : 3, i);
      if (i % 2 === 0) wheel.box([mx * 1.045, 0.075, mz * 1.045], radial, I[1], tang, 0.018, 0.018, 0.018, 5, i);
    }
    spin(wheel, from);
    // 1: colony cylinder — spinning drum with window strips, caps and three long mirrors
    const drum = new B();
    from = drum.p.length / 3;
    drum.add(GEO.cylinder(0.36, 0.36, 1.7, 28, false, 1), I[0], I[1], I[2], [0, 0, 0], 1, 0.3);
    for (const y of [-0.86, -0.3, 0.3, 0.86]) torus(drum, 0.37, 0.03, 0, y, 40, 6);
    drum.tube([0, 0.85, 0], [0, 1.04, 0], 0.36, 0.14, 0, 24);
    drum.tube([0, -1.04, 0], [0, -0.85, 0], 0.14, 0.36, 0, 24);
    drum.tube([0, 1.04, 0], [0, 1.28, 0], 0.05, 0.05, 3, 8);
    drum.tube([0, -1.28, 0], [0, -1.04, 0], 0.05, 0.05, 3, 8);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      const d = [Math.cos(a), 0, Math.sin(a)], t = [-Math.sin(a), 0, Math.cos(a)];
      const tilt = 0.55;
      const up = v3.normalize(v3.add(v3.scale([0, 1, 0], Math.cos(tilt)), v3.scale(d, Math.sin(tilt))));
      const nrm = v3.cross(t, up);
      const base = [d[0] * 0.42, -0.85, d[2] * 0.42];
      drum.box(v3.add(base, v3.scale(up, 0.78)), t, up, nrm, 0.3, 1.5, 0.012, 2, i);
      drum.tube(base, v3.add(base, v3.scale(up, 1.55)), 0.012, 0.012, 7, 5);
    }
    spin(drum, from);
    drum.tube([0, 1.28, 0], [0, 1.44, 0], 0.12, 0.1, 0, 14);
    torus(drum, 0.125, 0.008, 5, 1.31, 32, 5);
    torus(drum, 0.1, 0.006, 6, 1.45, 28, 5);
    // 2: hub collector — a great segmented dish facing the star, receiver spire and radiator petals behind
    const hub = new B();
    for (let ring = 0; ring < 3; ring++) {
      const r0 = 0.24 + ring * 0.27, r1 = r0 + 0.235, n = 8 + ring * 5;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * TAU + 0.025 / (ring + 1), a1 = ((i + 1) / n) * TAU - 0.025 / (ring + 1);
        const h = (r) => r * r * 0.34;
        const g = GEO.surface(3, 2, (u, v) => {
          const a = lerp(a0, a1, u), r = lerp(r0, r1, v);
          const nn = v3.normalize([-0.68 * r * Math.cos(a), 1, -0.68 * r * Math.sin(a)]);
          return { p: [Math.cos(a) * r, h(r), Math.sin(a) * r], n: nn, uv: [u * (a1 - a0) * r, v * (r1 - r0)] };
        });
        hub.add(g, I[0], I[1], I[2], [0, 0, 0], 2, i * 0.1 + ring);
      }
    }
    for (const r of [0.22, 0.49, 0.77, 1.07]) torus(hub, r, 0.012, 7, r * r * 0.34, 64, 5);
    hub.tube([0, -0.35, 0], [0, 0.12, 0], 0.13, 0.17, 0, 16);
    hub.tube([0, 0.12, 0], [0, 0.78, 0], 0.045, 0.025, 7, 8);
    torus(hub, 0.1, 0.028, 6, 0.8, 32, 8);
    hub.add(GEO.transform(GEO.icosphere(2), m4.scaling([0.065, 0.065, 0.065])), I[0], I[1], I[2], [0, 0.86, 0], 6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.3;
      const d = [Math.cos(a), 0, Math.sin(a)], t = [-Math.sin(a), 0, Math.cos(a)];
      hub.tube([0, 0.62, 0], [d[0] * 0.86, 0.25, d[2] * 0.86], 0.008, 0.008, 3, 5);
      const dn = v3.normalize([d[0], -0.75, d[2]]);
      const c = v3.add([0, -0.26, 0], v3.scale(dn, 0.55));
      hub.box(c, t, dn, v3.cross(t, dn), 0.2, 0.62, 0.01, 4, i);
    }
    hub.tube([0, -0.7, 0], [0, -0.35, 0], 0.04, 0.09, 3, 10);
    hub.tube([0, -0.78, 0], [0, -0.7, 0], 0.09, 0.085, 0, 20);
    torus(hub, 0.065, 0.007, 6, -0.785, 40, 6);
    hub.tube([0, -0.81, 0], [0, -0.78, 0], 0.024, 0.032, 5, 12);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.6; hub.tube([Math.cos(a) * 0.08, -0.74, Math.sin(a) * 0.08], [Math.cos(a) * 0.2, -0.9, Math.sin(a) * 0.2], 0.006, 0.003, 3, 5); }
    // 3: construction forge — a long gantry with half-built mirrors, cranes and glowing furnaces
    const forge = new B();
    const rails = [[0.16, 0.16], [-0.16, 0.16], [0.16, -0.16], [-0.16, -0.16]];
    for (const [y, z] of rails) forge.tube([-1.5, y, z], [1.5, y, z], 0.014, 0.014, 0, 5);
    for (let i = 0; i <= 12; i++) {
      const x = -1.5 + i * 0.25, x2 = x + 0.25;
      forge.tube([x, 0.16, 0.16], [x, -0.16, -0.16], 0.008, 0.008, 3, 4);
      forge.tube([x, 0.16, -0.16], [x, -0.16, 0.16], 0.008, 0.008, 3, 4);
      if (i < 12) { forge.tube([x, 0.16, 0.16], [x2, 0.16, -0.16], 0.007, 0.007, 3, 4); forge.tube([x, -0.16, 0.16], [x2, 0.16, 0.16], 0.007, 0.007, 3, 4); }
    }
    for (let i = 0; i < 7; i++) {
      const x = -1.3 + i * 0.42;
      if (i % 3 === 1) forge.box([x, -0.28, 0], I[0], I[1], I[2], 0.22, 0.2, 0.3, 1, i);
      else if (i % 3 === 2) { forge.box([x, 0.24, 0], I[0], I[1], I[2], 0.12, 0.12, 0.12, 5, i); forge.tube([x, 0.28, 0], [x + 0.18, 0.62, 0.12], 0.012, 0.006, 7, 4); }
      else {
        for (let k = 0; k < 6; k++) {
          if ((k + i) % 4 === 0) continue;
          const a = (k / 6) * TAU;
          const g = GEO.surface(1, 1, (u, v) => { const aa = a + (u - 0.5) * 0.98, r = 0.12 + v * 0.34; return { p: [x + Math.cos(aa) * r, 0.46, Math.sin(aa) * r], n: [0, 1, 0], uv: [u, v] }; });
          forge.add(g, I[0], I[1], I[2], [0, 0, 0], 2, k);
        }
        forge.tube([x, 0.16, 0], [x, 0.46, 0], 0.01, 0.01, 7, 5);
      }
    }
    forge.box([1.62, 0, 0], I[0], I[1], I[2], 0.24, 0.42, 0.42, 0, 9);
    forge.box([-1.62, 0, 0], I[0], I[1], I[2], 0.22, 0.3, 0.3, 4, 8);
    return [wheel, drum, hub, forge].map((m) => m.geometry());
  }

  /* ================================================================== swarm layout */
  function bandMatrix(b) { return m3.mul(m3.rotY(b.node * DEG), m3.rotX(b.inc * DEG)); }

  /** lays out every shell as lanes of collectors; panel size follows from the budget so each band reads as a
   *  continuous woven ribbon, and many lanes are canted like heliostats toward the hubs ahead of them */
  function buildCollectors(bands, total, rng) {
    const types = [WS.render.megaKit.records(2), WS.render.megaKit.records(2), WS.render.megaKit.records(2)];
    const weights = bands.map((b) => b.weight * Math.pow(b.a * b.arc, 0.75) * Math.pow(b.halo ? 0.22 : b.width, 0.6));
    const sum = weights.reduce((s, w) => s + w, 0) || 1;
    const info = [];
    bands.forEach((b, k) => {
      const br = rng.fork('band' + k);
      const count = Math.round((total * weights[k]) / sum);
      const area = TAU * b.a * b.arc * b.width;
      // loose halo collectors are small membranes: they read as a haze of glitter, never as blotches on the star
      const size = b.halo ? b.size * clamp(1.3 - 0.2 * b.a, 0.62, 0.95) : clamp(Math.sqrt(area / (Math.max(count, 50) * 5.4)), 0.0058, b.size * 2.2);
      const lanes = b.halo ? 6 : Math.round(clamp(b.width / (size * (2.7 + 0.45 * Math.max(0, b.a - 2))), 1, 30));
      const span = b.arc * TAU;
      let covered = 0;
      // broad lanes are grouped: a few empty divisions run along the whole shell
      const division = lanes > 5 ? br.int(2, lanes - 3) : -1;
      for (let j = 0; j < lanes; j++) {
        if (j === division) continue;
        const t = lanes > 1 ? j / (lanes - 1) - 0.5 : 0;
        const radial = t * b.width + br.range(-0.1, 0.1) * (b.width / lanes);
        const vert = b.halo ? 0 : br.gauss(0, b.thick * 0.35);
        const n = Math.max(8, Math.round(count / Math.max(1, lanes - (division >= 0 ? 1 : 0))));
        // gaps break each lane into trains
        const gaps = [];
        const ng = br.int(2, 5);
        for (let g = 0; g < ng; g++) gaps.push([br.range(0, span), br.range(0.012, 0.09)]);
        const du = span / n;
        const phase = br.next() * du;
        const laneType = br.chance(0.14) ? br.int(0, 2) : b.kind;
        const cant = br.chance(0.6) ? br.range(0.35, 0.95) * (br.chance(0.5) ? 1 : -1) : br.range(-0.08, 0.08);
        for (let i = 0; i < n; i++) {
          const along = phase + i * du;
          if (gaps.some(([g, w]) => along > g && along < g + w)) continue;
          if (br.chance(0.02)) continue;
          const u = b.phase * DEG + along + br.range(-0.07, 0.07) * du;
          const big = br.chance(0.004) && !b.halo;
          // collectors never overlap their neighbours along the lane
          const maxSize = du * (b.a + radial) * 0.56;
          const sz = Math.min(size * br.range(0.9, 1.1), maxSize) * (big ? 2.3 : 1);
          const wander = br.chance(0.025) ? br.range(0.2, 0.7) : br.range(0, 0.025);
          const dr = b.halo ? br.range(-0.5, 0.5) * b.width : radial + br.gauss(0, 0.0015);
          const dh = b.halo ? br.gauss(0, b.thick * 0.5) : vert + br.gauss(0, b.thick * 0.12);
          const c = b.halo ? br.range(-1.1, 1.1) : cant + (br.next() - 0.5) * 0.06;
          const type = b.halo ? br.int(0, 2) : laneType;
          types[type].push([u, dr, dh, sz], [k, br.next(), type, c + 10 * Math.round(wander * 100)]);
          covered += 2.4 * sz * sz;
        }
      }
      info.push({ cover: clamp(covered / Math.max(area, 1e-3), 0.05, 0.8), size });
    });
    return { types, info };
  }

  const starRotation = (spec) => m3.mul(m3.rotZ(0.12), m3.rotY((spec.noiseSeed % 628) / 100));
  /** default view basis expressed in star object space, so the best features face the opening shot */
  function viewBasis(spec) {
    const c = spec.camera;
    const toCam = v3.fromAzEl(c.yaw, c.pitch);
    const right = v3.normalize(v3.cross(v3.scale(toCam, -1), [0, 1, 0])), up = v3.cross(right, v3.scale(toCam, -1));
    const inv = m3.transpose(starRotation(spec));
    return { toCam: m3.apply(inv, toCam), right: m3.apply(inv, right), up: m3.apply(inv, up) };
  }

  /* spot groups in star object space; prominence feet share them */
  function buildSpots(rng, activity, view) {
    const spots = [], regions = [];
    const groups = Math.round(clamp(2 + activity * 4.2, 1, 9));
    // one prominent group sits just off the centre of the opening view
    const a0 = rng.range(0, TAU), off = rng.range(0.3, 0.62);
    const hero = v3.normalize(v3.add(v3.scale(view.toCam, Math.cos(off)), v3.add(v3.scale(view.right, Math.sin(off) * Math.cos(a0)), v3.scale(view.up, Math.sin(off) * Math.sin(a0) * 0.7))));
    for (let g = 0; g < groups; g++) {
      let lat = rng.range(7, 34) * (rng.chance(0.5) ? 1 : -1) * DEG, lon = (g / groups) * TAU + rng.range(-0.4, 0.4);
      if (g === 0) { lat = Math.asin(clamp(hero[1], -0.75, 0.75)); lon = Math.atan2(hero[0], hero[2]); }
      const c = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
      const east = v3.normalize([Math.cos(lon), 0, -Math.sin(lon)]), north = v3.cross(c, east);
      const main = (g === 0 ? rng.range(0.078, 0.11) : rng.range(0.03, 0.075)) * Math.sqrt(Math.max(activity, 0.25));
      const at = (dx, dy) => v3.normalize(v3.add(c, v3.add(v3.scale(east, dx), v3.scale(north, dy))));
      const add = (d, r) => { if (spots.length < MAX_SPOTS) spots.push([d[0], d[1], d[2], r]); };
      add(c, main);
      const lead = rng.range(0.08, 0.17);
      const tail = at(-lead, rng.range(-0.04, 0.04));
      add(tail, main * rng.range(0.45, 0.8));
      const pores = rng.int(1, 4);
      for (let i = 0; i < pores; i++) add(at(-rng.range(0.0, lead), rng.range(-0.05, 0.05)), main * rng.range(0.14, 0.33));
      regions.push({ a: c, b: tail, east, north, size: main, lead });
    }
    return { spots, regions };
  }

  function buildProminences(rng, regions, amount, view) {
    const rec = WS.render.megaKit.records(3);
    const strand = (A, B, height, width, bright, twist, spread, count) => {
      for (let i = 0; i < count; i++) {
        const j = () => v3.scale(rng.unitVector(), spread * rng.next());
        const a = v3.normalize(v3.add(A, j())), b = v3.normalize(v3.add(B, j()));
        const h = height * rng.range(0.72, 1.18);
        const wide = i % 9 === 0;
        rec.push([a[0], a[1], a[2], h], [b[0], b[1], b[2], width * (wide ? 4.2 : rng.range(0.55, 1.5))], [rng.next(), bright * (wide ? 0.16 : rng.range(0.45, 1.25)), twist * rng.range(0.7, 1.3), rng.range(0.6, 1.5)]);
      }
    };
    // loop arcades over the active regions
    regions.forEach((r, i) => {
      if (i % 4 === 3) return;
      strand(r.a, r.b, r.lead * rng.range(0.45, 0.95), 0.0022, 0.85, rng.range(0.5, 1.4), 0.025, Math.round(26 * amount));
    });
    // large prominences: an erupting giant and two quiescent ones on the limb of the opening view, more elsewhere
    const big = 7;
    const base = rng.range(0, TAU);
    for (let i = 0; i < big; i++) {
      let c, t;
      if (i < 3) {
        const pa = base + (i * TAU) / 3 + rng.range(-0.45, 0.45), toward = rng.range(-0.06, 0.12);
        c = v3.normalize(v3.add(v3.add(v3.scale(view.right, Math.cos(pa)), v3.scale(view.up, Math.sin(pa))), v3.scale(view.toCam, toward)));
        t = v3.normalize(v3.cross(view.toCam, c));                  // lies along the limb: seen in profile
        t = v3.normalize(v3.add(t, v3.scale(rng.unitVector(), 0.3)));
      } else {
        const lat = rng.range(-55, 55) * DEG, lon = rng.range(0, TAU);
        c = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
        t = v3.normalize(v3.cross(c, rng.unitVector()));
      }
      const erupt = i === 0;
      const span = erupt ? rng.range(0.34, 0.5) : rng.range(0.16, 0.42);
      const A = v3.normalize(v3.add(c, v3.scale(t, -span * 0.5))), B = v3.normalize(v3.add(c, v3.scale(t, span * 0.5)));
      strand(A, B, erupt ? rng.range(0.3, 0.46) : rng.range(0.08, 0.19), erupt ? 0.0036 : 0.0028, erupt ? 1.15 : 1.0, erupt ? 1.6 : rng.range(0.3, 1.1), erupt ? 0.045 : 0.032, Math.round((erupt ? 110 : 56) * amount));
    }
    return rec;
  }

  /* ================================================================== instance */
  class Dyson {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.spec = spec;
      this.glu = ctx.glu;
      this.meshes = [];
      this.target = new WS.render.megaKit.MSTarget(ctx.glu);
      this.baked = { corona: false, preview: false, full: false };
      this.done = 0; this.total = 1;
      this.needsRedraw = false;
    }

    programs() {
      const glu = this.glu;
      this.p = {
        surfaceBake: WS.core.Passes.screen(glu, SURFACE_BAKE_FS, { name: 'dyson-surface-bake' }),
        coronaBake: WS.core.Passes.screen(glu, CORONA_BAKE_FS, { name: 'dyson-corona-bake' }),
        star: WS.core.Passes.program(glu, STAR_VS, STAR_FS, { name: 'dyson-star' }),
        near: WS.core.Passes.program(glu, NEAR_VS, NEAR_FS, { name: 'dyson-panel-near' }),
        far: WS.core.Passes.program(glu, FAR_VS, FAR_FS, { name: 'dyson-panel-far' }),
        glint: WS.core.Passes.program(glu, GLINT_VS, GLINT_FS, { name: 'dyson-glint' }),
        station: WS.core.Passes.program(glu, STATION_VS, STATION_FS, { name: 'dyson-station' }),
        composite: WS.core.Passes.screen(glu, COMPOSITE_FS, { name: 'dyson-composite' }),
        dust: WS.core.Passes.screen(glu, DUST_FS, { name: 'dyson-dust', defines: { DUST_STEPS: Math.round(clamp(this.ctx.quality.marchSteps * 0.22, 12, 72)) } }),
        prom: WS.core.Passes.program(glu, PROM_VS, PROM_FS, { name: 'dyson-prominence' }),
        beam: WS.core.Passes.program(glu, BEAM_VS, BEAM_FS, { name: 'dyson-beam' }),
        lamp: WS.core.Passes.program(glu, LAMP_VS, GLOW_FS, { name: 'dyson-lamp' }),
      };
      return Object.values(this.p);
    }

    bandList() {
      const D = this.spec.dyson;
      let bands = D.bands;
      if (D.bandsStyle && D.bandsStyle !== D.style && WS.gen.megaB) bands = WS.gen.megaB.makeBands(D.style, WS.core.rng.create(this.spec.noiseSeed).fork('layout'));
      return (bands || []).slice(0, MAX_BANDS);
    }

    build() {
      const Kit = WS.render.megaKit;
      const glu = this.glu, spec = this.spec, D = spec.dyson;
      const rng = WS.core.rng.create((spec.noiseSeed ^ 0xd750) >>> 0);
      const detail = clamp(this.ctx.quality.meshDetail, 0.5, 3.0);
      const keep = (m) => { this.meshes.push(m); return m; };
      const bands = this.bandList();
      this.bands = bands;

      this.star = keep(GEO.upload(glu, GEO.icosphere(6)));

      const total = Math.round(clamp(D.collectors, 2000, 180000) * lerp(0.65, 1.0, clamp((detail - 0.5) * 2, 0, 1)) * Math.max(1, detail * 0.85));
      const layout = buildCollectors(bands, total, rng.fork('collectors'));
      const lists = layout.types;
      this.collectorCount = 0;
      const corners = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
      this.panels = lists.map((rec, type) => {
        if (!rec.count) return null;
        this.collectorCount += rec.count;
        const attrs = rec.attrs(4);
        const shape = panelShape(type);
        const near = keep(glu.mesh({ attributes: [{ loc: 0, data: shape.positions, size: 3 }, ...attrs.map((a) => ({ ...a, divisor: 1 }))], indices: shape.indices }));
        // far and glint passes read the very same instance buffers
        const shared = attrs.map((a, i) => ({ loc: a.loc, size: 4, divisor: 1, buffer: near.buffers[1 + i] }));
        const far = keep(glu.mesh({ attributes: [{ loc: 0, data: corners, size: 3 }, ...shared], indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }));
        const glint = keep(glu.mesh({
          attributes: [{ loc: 0, data: corners, size: 3 }, { loc: 1, data: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), size: 2 }, ...shared],
          indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
        }));
        return { near, far, glint, count: rec.count };
      });
      // each shell throws a soft dark stripe onto the shells outside it
      this.shade = bands.map((b, k) => ({ cover: clamp(layout.info[k].cover * 1.2, 0.15, 0.78), half: b.thick + layout.info[k].size * 1.5 }));

      /* stations: habitats scattered through the shells, hubs with power beams, a few construction forges */
      const sm = stationMeshes();
      const recs = sm.map(() => Kit.records(2));
      const lamps = Kit.records(3), beams = Kit.records(3);
      const st = rng.fork('stations');
      const beamCol = Kit.colour(D.beamColor);
      const pickBand = (maxA = 9) => { const list = bands.map((b, i) => i).filter((i) => bands[i].a <= maxA && !bands[i].halo); return list.length ? list[st.int(0, list.length - 1)] : 0; };
      const anomaly = (b) => b.phase * DEG + st.range(0.02, b.arc * TAU - 0.02);
      this.landmarks = [];
      const place = (kind, k, scale, spinRate, u, dr, dh) => {
        recs[kind].push([u, dr, dh, scale], [k, st.next(), spinRate, kind]);
        if (kind >= 2 || scale > 0.044) this.landmarks.push({ kind, k, u, dr, dh, scale });
        const sz = scale * 1.25;
        const blink = (du, h, color, size, intensity, mode, period) => lamps.push([u + du / bands[k].a, dr, dh + h, k], [color[0], color[1], color[2], size], [period, st.next(), mode, intensity]);
        const accents = D.lampColors || [[1, 0.18, 0.1], [0.4, 1, 0.55], [1, 0.5, 0.18]];
        blink(sz, 0, accents[0], scale * 0.1, 3.2, 1, st.range(1.4, 3));
        blink(-sz, 0, accents[1], scale * 0.1, 2.2, 1, st.range(1.4, 3));
        if (kind === 3) blink(0, scale * 0.3, accents[2], scale * 0.45, 3.0, 0, st.range(0.4, 0.9));
      };
      const nHab = Math.round(clamp(D.habitats, 0, 600));
      for (let i = 0; i < nHab; i++) {
        const k = pickBand(), b = bands[k];
        const kind = st.chance(0.62) ? 0 : 1;
        const scale = Math.pow(st.next(), 2.2) * 0.034 + 0.016;
        place(kind, k, scale, st.range(0.2, 0.6) * (st.chance(0.5) ? 1 : -1), anomaly(b), st.range(-0.5, 0.5) * b.width, (st.chance(0.5) ? 1 : -1) * st.range(1.2, 2.8) * (b.thick + scale));
      }
      const hubs = [];
      const nHubs = Math.round(clamp(D.hubs, 0, 40));
      for (let i = 0; i < nHubs; i++) {
        const solid = bands.map((_, j) => j).filter((j) => !bands[j].halo);
        const k = solid[i % Math.max(1, Math.min(solid.length, 7))] ?? 0, b = bands[k];
        const u = b.phase * DEG + ((i * 0.618 + st.range(0, 0.08)) % 1) * b.arc * TAU;
        const scale = st.range(0.05, 0.085);
        const dh = (st.chance(0.5) ? 1 : -1) * (b.thick * 1.5 + scale * 1.1);
        place(2, k, scale, 0, u, 0, dh);
        hubs.push({ k, u, dr: 0, dh, scale });
        lamps.push([u, 0, dh, k], [beamCol[0], beamCol[1], beamCol[2], scale * 0.75], [st.range(0.7, 1.4), st.next(), 0, 1.4]);
        // collectors of the same shell feed the hub
        const feeds = st.int(9, 18);
        for (let f = 0; f < feeds; f++) {
          const du = st.range(0.06, 0.55) * (st.chance(0.5) ? 1 : -1);
          beams.push([u + du, st.range(-0.5, 0.5) * b.width, st.gauss(0, b.thick * 0.4), k], [u, 0, dh, k], [st.range(0.0009, 0.0018), st.next(), st.range(0.35, 0.8), 0]);
        }
        if (st.chance(0.3)) beams.push([u, 0, dh, k], [u, 0, dh, k], [st.range(0.004, 0.0065), st.next(), st.range(0.7, 1.1), 1]);
      }
      // relay trunks linking hubs that share a shell
      for (let i = 0; i < hubs.length; i++) {
        for (let j = i + 1; j < hubs.length; j++) {
          const a = hubs[i], b = hubs[j];
          if (a.k !== b.k) continue;
          const d = Math.abs(Math.atan2(Math.sin(a.u - b.u), Math.cos(a.u - b.u)));
          if (d < 2.2) beams.push([a.u, a.dr, a.dh, a.k], [b.u, b.dr, b.dh, b.k], [0.0028, st.next(), 0.55, 2]);
        }
      }
      const nForge = D.style === 'nascent' ? 22 : 5;
      for (let i = 0; i < nForge; i++) {
        const solid = bands.map((_, j) => j).filter((j) => !bands[j].halo);
        const k = D.style === 'nascent' ? solid[solid.length - 1 - st.int(0, Math.min(3, solid.length - 1))] : pickBand(3.2), b = bands[k];
        // forges sit at the growing end of unfinished arcs
        const u = D.style === 'nascent' && b.arc < 1 ? b.phase * DEG + b.arc * TAU + st.range(-0.05, 0.12) : anomaly(b);
        place(3, k, st.range(0.04, 0.07), 0, u, st.range(-0.4, 0.4) * b.width, st.range(-1, 1) * 0.03);
      }
      this.stations = sm.map((g, i) => (recs[i].count ? { mesh: keep(GEO.upload(glu, g, recs[i].attrs(4))), count: recs[i].count } : null)).filter(Boolean);
      this.lamps = lamps.count ? { mesh: keep(Kit.quad(glu, lamps.attrs(1))), count: lamps.count } : null;
      this.beams = beams.count ? { mesh: keep(Kit.ribbon(glu, 24, beams.attrs(1))), count: beams.count } : null;

      const view = viewBasis(spec);
      const spots = buildSpots(rng.fork('spots'), clamp(D.activity, 0, 2), view);
      this.spots = spots;
      const prom = buildProminences(rng.fork('prominences'), spots.regions, clamp(detail, 0.7, 1.3), view);
      this.prom = { mesh: keep(Kit.ribbon(glu, 48, prom.attrs(1))), count: prom.count };
    }

    bake() {
      const glu = this.glu, q = this.ctx.quality, D = this.spec.dyson;
      const spotData = new Float32Array(MAX_SPOTS * 4);
      this.spots.spots.forEach((s, i) => spotData.set(s, i * 4));
      const full = Math.min(clamp(q.cubeSize, 256, q.id === 'max' ? 6144 : 2048), glu.maxCubeSize), preview = Math.min(256, glu.maxCubeSize);
      const seed = this.spec.noiseSeed >>> 0;
      const uniforms = { uSeed: seed, uSpots: spotData, uSpotCount: this.spots.spots.length, uGranScale: 58 };
      this.corona = glu.textureCube({ size: Math.min(512, q.cubeSize, glu.maxCubeSize), format: 'rgba8', mipmaps: true });
      this.previewTex = glu.textureCube({ size: preview, format: 'rgba8', mipmaps: true });
      const tiles = (s, t) => 6 * Math.ceil(s / t) ** 2;
      this.total = tiles(this.corona.size, 256) + tiles(preview, 256) + (full > preview ? tiles(full, 256) : 0);
      const count = (n) => () => { this.done += n; };
      glu.bakeCube({ queue: this.ctx.queue, owner: this, program: this.p.coronaBake, targets: [this.corona], uniforms: { uSeed: seed ^ 0x55 }, tile: 256, cost: 0.35, onDone: () => { this.baked.corona = true; count(tiles(this.corona.size, 256))(); this.needsRedraw = true; } });
      glu.bakeCube({ queue: this.ctx.queue, owner: this, program: this.p.surfaceBake, targets: [this.previewTex], uniforms, tile: 256, cost: 0.8, onDone: () => {
        this.baked.preview = true; this.surface = this.previewTex; count(tiles(preview, 256))(); this.needsRedraw = true;
        if (full <= preview) this.baked.full = true;
      } });
      if (full > preview) {
        this.fullTex = glu.textureCube({ size: full, format: 'rgba8', mipmaps: true });
        glu.bakeCube({ queue: this.ctx.queue, owner: this, program: this.p.surfaceBake, targets: [this.fullTex], uniforms, tile: 256, cost: 0.8, onDone: () => {
          this.baked.full = true; this.surface = this.fullTex; count(tiles(full, 256))(); this.needsRedraw = true;
          this.previewTex.dispose(); this.previewTex = null;
        } });
      }
    }

    /** world position of a station landmark at a given time (handy for camera tours) */
    landmarkPosition(i, time) {
      const m = this.landmarks[i % this.landmarks.length], b = this.bands[m.k];
      const u = m.u + 0.052 * Math.pow(b.a, -1.5) * this.spec.dyson.speed * time, r = b.a + m.dr;
      return m3.apply(bandMatrix(b), [Math.cos(u) * r, m.dh, Math.sin(u) * r]);
    }

    get progress() { return this.baked.full ? 1 : clamp(0.1 + 0.9 * (this.done / this.total), 0, 0.99); }
    isReady() { return this.baked.corona && this.baked.preview; }
    isComplete() { return this.baked.corona && this.baked.full; }
    update() {}

    getMaps() {
      return this.surface ? [{ name: 'photosphere', texture: this.surface, kind: 'data' }, { name: 'corona', texture: this.corona, kind: 'data' }] : [];
    }

    cameraDefaults() {
      const c = this.spec.camera;
      return { distance: c.distance, yaw: c.yaw, pitch: c.pitch, fov: c.fov, minDistance: c.minDistance, maxDistance: c.maxDistance, surfaceRadius: c.surfaceRadius, far: 600, target: [0, 0, 0], pan: true };
    }

    controls() {
      const c = (path, label, group, min, max, step) => ({ path, label, group, min, max, step });
      return [
        { path: 'dyson.style', label: 'Swarm layout', group: 'Swarm', type: 'select', options: ['orbital', 'cage', 'disk', 'nascent', 'shell', 'polar', 'broken'] },
        c('dyson.collectors', 'Collectors', 'Swarm', 6000, 160000, 1000),
        c('dyson.habitats', 'Habitats', 'Swarm', 0, 400, 5),
        c('dyson.hubs', 'Hub collectors', 'Swarm', 0, 32, 1),
        c('dyson.speed', 'Orbital speed', 'Swarm', 0, 6, 0.1),
        c('dyson.beams', 'Power beams', 'Swarm', 0, 3, 0.05),
        c('dyson.glints', 'Mirror flashes', 'Swarm', 0, 3, 0.05),
        c('star.temperature', 'Star temperature (K)', 'Star', 3200, 7800, 50),
        c('dyson.activity', 'Sunspot activity', 'Star', 0, 1.8, 0.05),
        c('dyson.corona', 'Corona', 'Star', 0, 2.5, 0.05),
        c('dyson.dust', 'Swarm dust shafts', 'Swarm', 0, 3, 0.05),
        c('dyson.prominences', 'Prominences', 'Star', 0, 2.5, 0.05),
        c('dyson.starPower', 'Star brightness', 'Star', 0.4, 2, 0.05),
        { path: 'dyson.mirror', label: 'Mirror tint', group: 'Palette', type: 'color' },
        { path: 'dyson.frame', label: 'Frame tint', group: 'Palette', type: 'color' },
        { path: 'dyson.beamColor', label: 'Beam colour', group: 'Palette', type: 'color' },
      ];
    }

    onSpecChange(spec, paths) {
      const live = ['dyson.speed', 'dyson.beams', 'dyson.glints', 'dyson.corona', 'dyson.dust', 'dyson.prominences', 'dyson.starPower', 'dyson.mirror', 'dyson.frame', 'dyson.back', 'dyson.radiator', 'star.temperature', 'star.color', 'display'];
      if (!paths.length || !paths.every((p) => live.some((l) => p === l || p.startsWith(l + '.')))) return false;
      this.spec = spec;
      this.needsRedraw = true;
      return true;
    }

    /** colours derived from the stellar temperature */
    palette() {
      const T = this.spec.star.temperature;
      const warm = lerp(0.66, 0.9, clamp((T - 5700) / 1500));
      const base = C.blackbody(T * warm);
      const hot = [base[0], Math.pow(base[1], 1.4), Math.pow(base[2], 1.95)];
      const cool = [base[0] * 0.66, Math.pow(base[1], 3.0) * 0.55, Math.pow(base[2], 5.0) * 0.45];
      const tint = C.mix(C.blackbody(T * lerp(0.82, 1.0, clamp((T - 4500) / 2500))), [1, 1, 1], 0.12);
      return {
        hot, cool,
        spot: [0.8, 0.34 * base[1], 0.14 * base[2]],
        tint, surf: C.scale(C.mix(hot, tint, 0.4), 1.0),
        corona: C.mix(tint, hot, 0.22),
        chromo: T > 6400 ? [1.0, 0.3, 0.38] : [1.0, 0.16, 0.07],
        promHot: [1.0, 0.3, 0.035], promCool: [0.55, 0.03, 0.004],
      };
    }

    render(frame) {
      const glu = this.glu, gl = glu.gl, spec = this.spec, D = spec.dyson;
      const Kit = WS.render.megaKit;
      const W = frame.width, H = frame.height, t = frame.time;
      this.target.ensure(W, H, this.ctx.quality.cubeSize <= 256 ? 2 : 4);
      const pal = this.palette();
      const power = D.starPower ?? 1;
      const n = this.bands.length;
      const rot = new Float32Array(MAX_BANDS * 9), orb = new Float32Array(MAX_BANDS * 4), shade = new Float32Array(MAX_BANDS * 4);
      this.bands.forEach((b, k) => {
        rot.set(bandMatrix(b), k * 9);
        orb.set([b.a, 0.052 * Math.pow(b.a, -1.5) * D.speed, b.width, b.thick], k * 4);
        shade.set([this.shade[k].cover, this.shade[k].half, 0, 0], k * 4);
      });
      const swarm = { uBandRot: rot, uBandOrbit: orb, uBandShade: shade, uBandCount: n, uStarTint: pal.tint, uSurfTint: C.scale(pal.surf, power), uStarPower: 1.35 * power };
      const panelU = { uMirrorCol: Kit.colour(D.mirror), uFrameCol: Kit.colour(D.frame), uBackCol: Kit.colour(D.back), uRadCol: Kit.colour(D.radiator) };
      const starRot = starRotation(spec);
      const nearFar = [frame.camera.near, frame.camera.far];
      const lodPixels = 1.9;
      const surface = this.surface || this.previewTex;

      /* ---- 1. multisampled opaque pass */
      this.target.begin([0, 0, 0, 1]);
      glu.depth(true, true);
      this.p.star.use().set(frame.uniforms).set({ uStarRot: starRot, uSurface: surface, uPower: 1.5 * power, uHot: pal.hot, uCool: pal.cool, uSpotCol: pal.spot });
      this.star.draw();
      this.p.station.use().set(frame.uniforms).set(swarm).set(panelU).set({ uBeamCol: Kit.colour(D.beamColor) });
      for (const s of this.stations) s.mesh.draw(s.count);
      this.p.near.use().set(frame.uniforms).set(swarm).set(panelU).set({ uLodPixels: lodPixels });
      for (const g of this.panels) if (g) g.near.draw(g.count);
      this.target.resolve();

      /* ---- 2. low-resolution dust: shadow sheets cast by the shells (very soft, so it is cheap to march) */
      const dustRes = this.ctx.quality.cubeSize >= 4096 ? 1.0 : this.ctx.quality.cubeSize >= 2048 ? 0.5 : 0.4;
      const hw = Math.max(1, Math.ceil(W * dustRes)), hh = Math.max(1, Math.ceil(H * dustRes));
      if (!this.dustTex || this.dustTex.width !== hw || this.dustTex.height !== hh) {
        if (this.dustTex) this.dustTex.dispose();
        this.dustTex = glu.texture2D({ width: hw, height: hh, format: 'rgba16f' });
      }
      glu.resetState();
      glu.framebuffer([this.dustTex]);
      this.p.dust.use().set(frame.uniforms).set(swarm).set({ uDepth: this.target.depth, uCoronaTex: this.corona, uNearFar: nearFar, uVolToFull: [W / hw, H / hh], uAxis: m3.apply(starRot, [0, 1, 0]), uDust: D.dust ?? 1 });
      glu.drawFullscreen();

      /* ---- 3. composite with the corona onto the engine target */
      frame.bindTarget();
      glu.resetState();
      glu.blend('transmit');
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true);
      this.p.composite.use().set(frame.uniforms).set({
        uScene: this.target.color, uDepth: this.target.depth, uDustTex: this.dustTex, uCoronaTex: this.corona, uNearFar: nearFar, uStarRot: starRot,
        uCoronaCol: pal.corona, uChromoCol: pal.chromo, uAxis: m3.apply(starRot, [0, 1, 0]), uCorona: D.corona, uPower: power,
      });
      glu.drawFullscreen();

      /* ---- 4. sub-pixel collectors, filtered coverage */
      glu.depth(true, false);
      glu.blend('transmit');
      this.p.far.use().set(frame.uniforms).set(swarm).set(panelU).set({ uLodPixels: lodPixels });
      for (const g of this.panels) if (g) g.far.draw(g.count);

      /* ---- 5. prominences */
      if (D.prominences > 0) {
        this.p.prom.use().set(frame.uniforms).set({ uStarRot: starRot, uProm: D.prominences, uPower: 0.95 * power, uPromHot: pal.promHot, uPromCool: pal.promCool });
        this.prom.mesh.draw(this.prom.count);
      }

      /* ---- 6. power beams, glints, lamps */
      glu.blend('additive');
      if (this.beams && D.beams > 0) {
        this.p.beam.use().set(frame.uniforms).set(swarm).set({ uBeams: D.beams, uBeamCol: Kit.colour(D.beamColor) });
        this.beams.mesh.draw(this.beams.count);
      }
      if ((D.glints ?? 1) > 0) {
        this.p.glint.use().set(frame.uniforms).set(swarm).set(panelU).set({ uFlash: D.glints ?? 1 });
        for (const g of this.panels) if (g) g.glint.draw(g.count);
      }
      if (this.lamps) {
        this.p.lamp.use().set(frame.uniforms).set(swarm);
        this.lamps.mesh.draw(this.lamps.count);
      }
      glu.resetState();
      gl.depthFunc(gl.LEQUAL);

      // lens flare for our own star (the post stage measures how much of the disc the swarm leaves visible)
      const dist = v3.len(frame.camera.pos);
      const ang = Math.asin(Math.min(0.99, 1 / dist));
      const onScreen = ang / frame.camera.tanHalfFov;           // disc radius in half-screen heights
      const small = clamp((0.34 - onScreen) / 0.22);
      frame.flareSource = small > 0 ? {
        direction: v3.scale(frame.camera.pos, -1 / dist),
        angularRadius: ang,
        size: 0.012,
        radiance: C.scale(pal.surf, 1.3 * power),
        color: pal.tint,
        intensity: 0.3 * power * small * small,
      } : null;
    }

    dispose() {
      this.ctx.queue.clear(this);
      this.meshes.forEach((m) => m.dispose());
      this.meshes = [];
      this.target.dispose();
      for (const k of ['previewTex', 'fullTex', 'corona', 'dustTex']) if (this[k]) { this[k].dispose(); this[k] = null; }
      this.surface = null;
    }
  }

  WS.registerFamily('dyson', {
    async create(ctx, spec) {
      const inst = new Dyson(ctx, spec);
      const programs = inst.programs();
      try {
        await WS.core.Passes.ready(ctx.glu, programs);
        inst.build();
        inst.bake();
      } catch (e) {
        inst.dispose();
        throw e;
      }
      return inst;
    },
  });
})();
