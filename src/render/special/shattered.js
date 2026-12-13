// Shattered world renderer ('shattered' family): a molten core remnant, ~30 solid crust/mantle fragments carved from a
// warped 3D power diagram (signed distance fields evaluated on the GPU, meshed with surface nets), molten strands,
// thousands of cooling shards on a shock shell and a spreading ring, embers, and a half-resolution volumetric dust
// and plasma medium lit by the core (cube shadow map -> light shafts) and the star.
// Everything is a pure function of spec + uTime. Uses WS.render.debrisKit (asteroids.js).
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m3, m4, clamp, lerp, DEG } = WS.core.math;
  const C = WS.core.color;
  const G = WS.core.geometry;
  const rngCreate = WS.core.rng.create;
  const smooth = WS.core.math.smoothstep;
  const Kit = WS.render.debrisKit;

  const MAX_SEEDS = 64;
  const CORE_R = 0.4;
  const INNER_R = 0.55;
  const BOUND_R = 4.4;

  // =================================================================================================================
  // Shared GLSL
  // =================================================================================================================
  WS.glsl.dbrHeat = `
#include "color"
uniform vec4 uGlowTint;   // rgb tint, strength (0 when unset)
// incandescence with an art-directed luminance ramp (linear HDR, 1 ~ sunlit white). The hue is taken from a somewhat
// cooler temperature because the display transform desaturates highlights.
vec3 dbrHeat(float T) {
  float k = max(T - 850.0, 0.0) / 2400.0;
  vec3 c = blackbodyChroma(850.0 + max(T - 850.0, 0.0) * 0.62);
  c = pow(c, vec3(1.25));
  c = mix(c, uGlowTint.rgb * dot(c, vec3(0.3, 0.55, 0.15)) * 1.25, uGlowTint.a);
  return c * (k * k * (0.3 + 0.7 * k) * 1.35);
}
`;

  // the original planet: continents and relief, shared by the crust bake and the fragment SDFs
  WS.glsl.dbrPlanet = `
#include "noise"
uniform uint uPlanetSeed; uniform float uSea;
float dbrContinent(vec3 n) {
  vec3 w = fbmVec(n * 1.9, 3, uPlanetSeed + 5u) * 0.42;
  return fbm(n * 1.5 + w, 6, 0.56, uPlanetSeed) - (uSea - 0.5) * 0.55;
}
float dbrPlanetHeight(vec3 n, float c) {
  float land = smoothstep(-0.012, 0.04, c);
  float m = ridged(n * 4.4, 5, 0.55, uPlanetSeed + 9u);
  return land * (0.0035 + max(c, 0.0) * 0.024 + m * m * 0.02 * smoothstep(0.02, 0.22, c));
}
`;

  // =================================================================================================================
  // Bakes
  // =================================================================================================================
  const SDF_FS = `
#include "dbrPlanet"
uniform vec4 uSeeds[${MAX_SEEDS}]; uniform int uCount, uSelf;
uniform vec3 uBoxMin; uniform float uVoxel; uniform ivec3 uDim;
uniform uint uSeed; uniform float uInner, uGap;
layout(location = 0) out vec4 oSdf;
layout(location = 1) out vec4 oCell;
vec2 sdf(vec3 p) {
  vec3 w = fbmVec(p * 1.5 + 3.0, 3, uSeed) * 0.2 + fbmVec(p * 4.1, 3, uSeed + 31u) * 0.07 + fbmVec(p * 11.0, 2, uSeed + 47u) * 0.022;
  vec3 q = p + w;
  vec4 s = uSeeds[uSelf];
  float di = dot(q - s.xyz, q - s.xyz) - s.w;
  float cell = -10.0;
  for (int j = 0; j < uCount; j++) {
    if (j == uSelf) continue;
    vec4 o = uSeeds[j];
    float dj = dot(q - o.xyz, q - o.xyz) - o.w;
    cell = max(cell, (di - dj) / (2.0 * max(length(o.xyz - s.xyz), 1e-3)));
  }
  cell += uGap;
  float r = length(p);
  vec3 n = p / max(r, 1e-4);
  float h = r > 0.94 ? dbrPlanetHeight(n, dbrContinent(n)) : 0.0;
  float outer = r - (1.0 + h);
  float inner = uInner * (1.0 + 0.16 * gnoise(n * 2.6, uSeed + 7u)) + 0.045 * gnoise(p * 9.0, uSeed + 8u) - r;
  float rough = gnoise(p * 15.0, uSeed + 11u) * 0.012 + gnoise(p * 33.0, uSeed + 13u) * 0.0055;
  float terrace = abs(gnoise(vec3(r * 21.0) + p * 2.5, uSeed + 17u)) * 0.016 - 0.004;
  float d = max(max(cell + rough + terrace, outer), inner + rough * 2.0);
  return vec2(d, cell);
}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  int y = t.y % uDim.y, zb = t.y / uDim.y;
  vec4 s = vec4(0.0), c = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    int z = zb * 4 + k;
    vec2 v = sdf(uBoxMin + vec3(float(t.x), float(y), float(z)) * uVoxel);
    s[k] = v.x; c[k] = v.y;
  }
  oSdf = s; oCell = c;
}`;

  const CRUST_FS = `
#include "dbrPlanet"
#include "cube"
uniform int uFace; uniform float uFaceSize;
uniform vec3 uOcean, uShallow, uLow, uHigh, uRock, uIce;
uniform float uIceLat, uCities, uClouds;
uniform vec3 uImpact;
layout(location = 0) out vec4 oAlbedo;   // linear colour (sRGB target), a = ocean mask
layout(location = 1) out vec4 oAux;      // r height / 0.06, g city lights, b scorch, a cloud
void main() {
  vec3 n = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  float c = dbrContinent(n);
  float h = dbrPlanetHeight(n, c);
  float lat = abs(n.y) + 0.09 * fbm(n * 4.0, 4, 0.55, uPlanetSeed + 61u);
  float fine = fbm(n * 17.0, 5, 0.58, uPlanetSeed + 21u);
  float land = smoothstep(-0.006, 0.006, c + fine * 0.012);
  float swirl = fbm(n * 11.0 + fbmVec(n * 4.0, 3, uPlanetSeed + 23u) * 0.6, 4, 0.55, uPlanetSeed + 22u);
  vec3 sea = mix(uShallow, uOcean, smoothstep(0.0, 0.07, -c + fine * 0.025)) * (0.8 + 0.55 * saturate(0.5 + swirl * 1.4));
  float moist = fbm(n * 3.1 + 7.0, 5, 0.55, uPlanetSeed + 31u);
  vec3 ground = mix(uLow, uHigh, smoothstep(-0.08, 0.14, -moist + (abs(n.y) - 0.3) * 0.12 + fine * 0.12));
  ground = mix(ground, uRock, smoothstep(0.008, 0.022, h + fine * 0.004));
  ground *= 0.82 + 0.5 * fbm(n * 44.0, 4, 0.6, uPlanetSeed + 41u);
  vec3 col = mix(sea, ground, land);
  float ice = smoothstep(uIceLat - 0.04, uIceLat + 0.03, lat + h * 1.8 + fine * 0.05);
  ice = max(ice, smoothstep(0.02, 0.032, h + fine * 0.006) * step(0.45, uIceLat) * 0.8);
  col = mix(col, uIce * (0.9 + 0.2 * fine), ice);
  // civilisation: coastal and valley clusters with road filaments
  float coast = exp(-abs(c - 0.025) * 22.0);
  float region = smoothstep(0.02, 0.3, fbm(n * 5.5, 4, 0.55, uPlanetSeed + 52u) + coast * 0.16);
  region *= region;
  vec4 w = worley(n * 48.0, uPlanetSeed + 51u, 1.0);
  vec4 w2 = worley(n * 180.0, uPlanetSeed + 56u, 1.0);
  float city = step(1.0 - 0.4 * uCities * region, w.z) * exp(-w.x * w.x * 7.0);
  float towns = step(1.0 - 0.35 * uCities * region, w2.z) * exp(-w2.x * w2.x * 14.0);
  float roads = pow(max(1.0 - abs(gnoise(n * 30.0 + noiseVec(n * 9.0, uPlanetSeed + 57u) * 0.8, uPlanetSeed + 53u)) * 11.0, 0.0), 2.0) * region;
  float grain = smoothstep(0.0, 0.55, gnoise(n * 300.0, uPlanetSeed + 55u));
  float lights = land * (1.0 - ice) * saturate((city * (0.25 + 1.1 * grain) + towns * 0.4 + roads * 0.3 * (0.4 + grain)) * (0.35 + coast)) * step(0.001, uCities);
  // the weapon strike scorched one side
  float sc = smoothstep(0.3, 0.92, dot(n, uImpact) + 0.18 * fbm(n * 5.0, 4, 0.55, uPlanetSeed + 71u));
  col = mix(col, vec3(0.018, 0.012, 0.01) * (1.0 + fine), sc * 0.85);
  lights *= 1.0 - sc;
  // torn cloud remnants
  vec3 q = n + fbmVec(n * 2.3, 3, uPlanetSeed + 81u) * 0.45;
  float cloud = saturate(fbm(q * vec3(3.2, 7.5, 3.2), 6, 0.58, uPlanetSeed + 83u) * 2.4 - 0.15) * uClouds * (1.0 - sc);
  oAlbedo = vec4(max(col, 0.0), 1.0 - land);
  oAux = vec4(saturate(h / 0.06), lights, sc, saturate(cloud));
}`;

  // =================================================================================================================
  // Geometry shaders
  // =================================================================================================================
  const CORE_LIGHT = `
uniform samplerCube uCoreShadow;
uniform vec3 uCoreColor; uniform float uCoreI;
float dbrCoreVis(vec3 p, float bias) {
  float r = length(p); vec3 d = p / r;
  vec3 e = vec3(d.z, d.x, -d.y) * 0.0045;
  float s = smoothstep(-0.016, 0.016, textureLod(uCoreShadow, d + e, 0.0).r - r + bias);
  s += smoothstep(-0.016, 0.016, textureLod(uCoreShadow, d - e, 0.0).r - r + bias);
  return s * 0.5;
}
// irradiance of the core at distance r (it is an extended source)
vec3 dbrCoreE(float r) { return uCoreColor * uCoreI * 0.95 / (0.3 + r * r * 1.1); }
`;

  const FRAG_VS = `
#include "frame"
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal; layout(location = 3) in vec4 aX;
uniform mat3 uRot; uniform vec3 uOrigin, uPivot;
#ifdef SHADOW
uniform mat4 uShadowMatrix;
#endif
out vec3 vP0, vN0, vWorld; out vec2 vX;
void main() {
  vec3 world = uRot * (aPos - uPivot) + uOrigin;
  vP0 = aPos; vN0 = aNormal; vWorld = world; vX = aX.xy;
#ifdef SHADOW
  gl_Position = uShadowMatrix * vec4(world, 1.0);
#else
  gl_Position = uViewProj * vec4(world, 1.0);
#endif
}`;

  const CUBEDIST_FS = `
in vec3 vWorld; out vec4 o;
void main() { o = vec4(length(vWorld), 0.0, 0.0, 1.0); }`;
  const EMPTY_FS = `void main() {}`;

  const FRAG_FS = `
#include "frame"
#include "dbr"
#include "dbrTri"
#include "dbrHeat"
#include "dbrShadow"
#include "dither"
#include "pbr"
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
in vec3 vP0, vN0, vWorld; in vec2 vX;
uniform mat3 uRot;
uniform samplerCube uCrust, uAux;
uniform sampler2D uDetailA, uDetailB;
uniform sampler3D uNoise3;
uniform float uCooling, uCities, uAtmo, uHeat, uFragSeed;
uniform vec3 uAtmoColor, uAmbient;
` + CORE_LIGHT + `
// thin meandering crack: isoline of a smooth noise value, widened to at least a pixel
float dbrIso(float v, float level, float w) {
  float aa = max(fwidth(v) * 0.9, 1e-4);
  float e = abs(v - level);
  return (1.0 - smoothstep(max(w - aa, 0.0), w + aa, e)) * min(1.0, w / aa + 0.35);
}
void main() {
  vec3 p0 = vP0; float r = length(p0); vec3 nh = p0 / r;
  vec3 n0 = normalize(vN0);
  vec4 aux = texture(uAux, nh);
  float surfR = 1.0 + aux.r * 0.06;
  float facing = dot(n0, nh);
  float outer = smoothstep(surfR - 0.017, surfR - 0.007, r) * smoothstep(0.1, 0.55, facing);
  float ao = vX.x, cell = vX.y;
  // detail relief in the fragment's own frame
  vec3 g1, g2;
  vec4 t1 = dbrTri(uDetailB, DBR_R1 * p0 * 1.9 + uFragSeed, dbrTriW(DBR_R1 * n0), g1);
  vec4 t2 = dbrTri(uDetailA, DBR_R2 * p0 * 6.7 - uFragSeed, dbrTriW(DBR_R2 * n0), g2);
  vec3 grad = (g1 * DBR_R1) * mix(0.5, 0.18, outer) + (g2 * DBR_R2) * mix(0.62, 0.15, outer);
  vec3 n = normalize(n0 - (grad - n0 * dot(grad, n0)));
  if (outer > 0.0) {
    // crust relief from the height cube
    vec3 e1 = normalize(abs(nh.y) < 0.99 ? cross(nh, vec3(0.0, 1.0, 0.0)) : cross(nh, vec3(1.0, 0.0, 0.0))), e2 = cross(nh, e1);
    const float e = 0.004;
    float h0 = textureLod(uAux, nh, 0.0).r;
    vec3 hg = (e1 * (textureLod(uAux, nh + e1 * e, 0.0).r - h0) + e2 * (textureLod(uAux, nh + e2 * e, 0.0).r - h0)) * (0.06 / e) * 1.6;
    n = normalize(mix(n, normalize(nh - hg + (n - nh) * 0.25), outer));
  }
  vec3 N = normalize(uRot * n), Ng = normalize(uRot * n0);
  vec3 V = normalize(uCamPos - vWorld);
  float dcore = length(vWorld);
  vec3 Lc = -vWorld / dcore;
  float NoLc = saturate((dot(N, Lc) + 0.3) / 1.3);
  float cvis = NoLc > 0.0 ? dbrCoreVis(vWorld + Ng * 0.012, 0.012) : 0.0;
  vec3 coreE = dbrCoreE(dcore) * NoLc * cvis;
  float sunNoL = dot(N, uSunDir);
  float sh = sunNoL > 0.0 ? dbrShadowMap(vWorld + Ng * 0.012, fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034)) : 0.0;
  vec3 sunE = uSunColor * max(sunNoL, 0.0) * sh;
  float cavity = mix(0.35, 1.0, ao);
  vec3 col = vec3(0.0);

  // ---- fractured interior: layered mantle, incandescent --------------------------------------------------
  if (outer < 0.999) {
    vec4 nz = texture(uNoise3, p0 * 0.9 + uFragSeed);
    vec4 nz2 = texture(uNoise3, p0 * 2.9 - uFragSeed);
    vec4 nz3 = texture(uNoise3, p0 * 8.3 + 0.27);
    float rw = r + (nz.g - 0.5) * 0.07 + (nz2.g - 0.5) * 0.022 + (t1.r - 0.5) * 0.02;
    float T = 3300.0;
    T = mix(T, 2350.0, smoothstep(0.56, 0.645, rw));
    T = mix(T, 1820.0, smoothstep(0.645, 0.75, rw));
    T = mix(T, 1380.0, smoothstep(0.75, 0.85, rw));
    T = mix(T, 960.0, smoothstep(0.85, 0.935, rw));
    T = mix(T, 450.0, smoothstep(0.945, 0.985, rw));
    // strata: concentric banding warped by the flow
    float band = texture(uNoise3, vec3(rw * 3.7, nz.r * 0.22, nz2.r * 0.1)).g;
    float band2 = texture(uNoise3, vec3(rw * 13.0, nz2.g * 0.16, 0.37)).g;
    float strata = (band - 0.5) * 1.8 + (band2 - 0.5) * 1.1;
    // cooling skin: dark plates broken by glowing cracks
    vec4 nc = texture(uNoise3, p0 * 2.2 + vec3(0.0, 0.0, uFragSeed) + (nz2.rgb - 0.5) * 0.1);
    float ridge = nc.b;
    float ridgeF = nz3.b;
    float cracks = max(dbrIso(nc.g, 0.55, 0.012 + 0.032 * smoothstep(0.55, 0.9, ridge)), smoothstep(0.74, 0.92, ridge * 0.78 + ridgeF * 0.34) * 0.7);
    float fineCracks = dbrIso(nz3.g, 0.54, 0.016) * smoothstep(0.3, 0.75, ridge + nz.r - 0.4);
    float plate = smoothstep(0.38, 0.62, nz2.r + (rw - 0.75) * 0.9 + uCooling - 0.35);
    float skin = saturate(plate * 1.25) * (1.0 - max(cracks, fineCracks * 0.7)) * saturate(uCooling * 2.6);
    float patches = smoothstep(0.3, 0.75, nz.r) - 0.55;
    float Te = T * (1.0 + strata * 0.17 + patches * 0.22) * (1.0 - 0.44 * skin);
    Te += (cracks * 760.0 + fineCracks * 320.0) * smoothstep(0.6, 0.82, rw) * (1.0 - smoothstep(0.9, 0.97, rw));
    // layer boundaries: dark seams and one hot transition zone
    Te *= 1.0 - 0.2 * exp(-pow2((rw - 0.75 - (band - 0.5) * 0.03) / 0.008)) - 0.16 * exp(-pow2((rw - 0.855 - (band2 - 0.5) * 0.025) / 0.006));
    Te += 380.0 * exp(-pow2((rw - 0.655 - (band2 - 0.5) * 0.02) / 0.007));
    // slow convection of exposed melt
    float flow = texture(uNoise3, p0 * 3.6 + vec3(uTime * 0.004, -uTime * 0.006, uTime * 0.003)).r;
    Te += (flow - 0.45) * 800.0 * (1.0 - smoothstep(0.62, 0.8, rw));
    // faces looking away from the centre of mass radiate their heat away faster
    Te *= mix(1.0, 0.86, saturate(facing));
    // fine blocky texture of the broken face: chilled facets and hairline joints
    vec4 nz4 = texture(uNoise3, p0 * 19.0 + nz3.rgb * 0.3 + uFragSeed);
    Te *= 0.93 + 0.2 * (nz4.b - 0.3) + 0.12 * (nz4.g - 0.5);
    Te -= dbrIso(nz4.g, 0.53, 0.022) * 320.0 * smoothstep(0.35, 0.65, nz3.g);
    vec3 emit = dbrHeat(Te) * (0.35 + 1.3 * t1.a) * uHeat;
    emit *= 0.4 + 0.6 * cavity + (1.0 - cavity) * 0.9 * smoothstep(0.62, 0.9, rw) * (1.0 - smoothstep(0.92, 0.98, rw));
    // rock colour by depth
    vec3 alb = mix(vec3(0.016, 0.013, 0.012), vec3(0.05, 0.043, 0.032), smoothstep(0.62, 0.84, rw));
    alb = mix(alb, vec3(0.085, 0.062, 0.045), smoothstep(0.92, 0.965, rw));
    alb = mix(alb, vec3(0.12, 0.085, 0.06), smoothstep(0.975, 0.992, rw));
    alb *= saturate(1.0 + strata * 0.65) * (0.55 + 0.9 * t1.a) * (0.7 + 0.6 * t2.a);
    vec3 lit = alb * (sunE + coreE * 1.4 + uAmbient * cavity);
    // glassy sheen of fresh melt
    if (sunNoL > 0.0) { vec3 H = normalize(V + uSunDir); lit += pow(saturate(dot(N, H)), 40.0) * 0.08 * sunE * (1.0 - skin); }
    col += (lit + emit) * (1.0 - outer);
  }
  // ---- original surface ------------------------------------------------------------------------------------
  if (outer > 0.0) {
    vec4 alb = texture(uCrust, nh);
    vec3 base = alb.rgb * (0.75 + 0.5 * t2.a);
    float cloud = aux.a;
    base = mix(base, vec3(0.65, 0.66, 0.68), cloud * 0.85);
    vec3 lit = base * (sunE + coreE * 0.35 + uAmbient * 0.6);
    float ocean = alb.a * (1.0 - cloud);
    if (ocean > 0.05 && sunNoL > 0.0) {
      vec3 H = normalize(V + uSunDir);
      float NoH = saturate(dot(N, H)), NoV = max(dot(N, V), 1e-3);
      lit += D_GGX(NoH, 0.045) * V_SmithGGX(NoV, sunNoL, 0.045) * F_Schlick(saturate(dot(V, H)), vec3(0.02)) * PI * sunE * ocean * 0.6;
    }
    // last of the atmosphere clinging to the surface
    vec3 Nr = uRot * nh;
    float NoVg = dot(Nr, V);
    lit += uAtmoColor * uAtmo * pow(1.0 - saturate(NoVg), 3.0) * smoothstep(-0.12, 0.2, NoVg) * smoothstep(-0.15, 0.5, dot(Nr, uSunDir)) * uSunColor * 0.4;
    // surviving city lights on the night side
    float night = 1.0 - smoothstep(-0.12, 0.12, dot(uRot * nh, uSunDir));
    float flick = 0.75 + 0.25 * sin(uTime * 2.3 + dot(nh, vec3(311.0, 173.0, 257.0)));
    vec3 cities = vec3(1.0, 0.62, 0.28) * aux.g * uCities * night * flick * 1.6 * smoothstep(-0.012, -0.05, cell);
    // fissures torn open by the shock: along the broken edges and as a global network
    vec4 f1 = texture(uNoise3, p0 * 3.3 + 0.11), f2 = texture(uNoise3, p0 * 9.7 + 0.53);
    float edge = smoothstep(-0.034, -0.004, cell + (f2.g - 0.5) * 0.05);
    float zone = saturate(smoothstep(0.45, 0.9, f1.r) * 0.45 + aux.b * 0.75 + edge * 0.9);
    float fis = max(dbrIso(f1.g, 0.56, 0.003 + 0.026 * zone * zone), dbrIso(f2.g, 0.55, 0.003 + 0.018 * zone) * 0.8) * smoothstep(0.1, 0.55, zone);
    vec3 hot = dbrHeat(1250.0 + 900.0 * saturate(edge * 0.5 + zone * 0.4)) * (fis * 1.25 + edge * edge * smoothstep(0.35, 0.8, f1.r) * 0.35) * uHeat;
    vec3 scorched = dbrHeat(1100.0) * aux.b * smoothstep(0.66, 0.92, f2.r * 0.7 + f1.g * 0.4) * 0.22 * uHeat;
    col += (lit * (1.0 - fis * 0.85) + cities + hot + scorched) * outer;
  }
  oColor = vec4(col, 1.0);
  oDist = vec2(length(vWorld - uCamPos), 1.0);
}`;

  // ---- molten core ------------------------------------------------------------------------------------------------
  const CORE_VS = `
#include "frame"
layout(location = 0) in vec3 aDir;
uniform sampler3D uNoise3; uniform float uRadius, uCoreTurb; uniform vec3 uCoreSeed;
out vec3 vDir, vWorld;
void main() {
  vec3 d = aDir;
  vec3 so = uCoreSeed;
  // several independent octaves break the sphere into asymmetric lobes and torn plates; the broad octave
  // is seeded per world so two cores never share the same silhouette
  float n1 = textureLod(uNoise3, d * 0.8 + so + vec3(0.0, uTime * 0.006, 0.0), 0.0).r;
  float n2 = textureLod(uNoise3, d * 2.1 - so * 1.3 - vec3(uTime * 0.009), 0.0).g;
  float ridge = textureLod(uNoise3, d * 4.3 + so * 0.7, 0.0).b;
  float lump = textureLod(uNoise3, d * 1.35 - so * 0.6, 0.0).a;
  float disp = (n1 - 0.5) * 0.26 + (n2 - 0.5) * 0.13 + (ridge - 0.42) * 0.15 + (lump - 0.5) * 0.17;
  float r = uRadius * (1.0 + disp * uCoreTurb);
  vDir = d; vWorld = d * r;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;
  const CORE_FS = `
#include "frame"
#include "hash"
#include "dbrHeat"
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
in vec3 vDir, vWorld;
uniform sampler3D uNoise3; uniform float uTemp, uCoreI, uAdapt, uCoreTurb; uniform vec3 uCoreSeed;

// cellular plates: x = distance to the nearest plate boundary, y = distance to the plate centre, z = random per plate
vec3 plates(vec3 x) {
  vec3 f = fract(x); ivec3 i = ivec3(floor(x)), best = i;
  float d1 = 9.0, d2 = 9.0; vec3 r1 = vec3(0.0), r2 = vec3(1.0);
  for (int c = -1; c <= 1; c++) for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
    ivec3 o = ivec3(a, b, c);
    vec3 r = vec3(o) + 0.15 + 0.7 * hash3(i + o, 0x51u) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; r2 = r1; d1 = d; r1 = r; best = i + o; }
    else if (d < d2) { d2 = d; r2 = r; }
  }
  return vec3(max(dot(0.5 * (r1 + r2), normalize(r2 - r1)), 0.0), sqrt(d1), hash3(best, 0x95u).x);
}
// thinner secondary fractures: the eight nearest cells are enough here
float fractures(vec3 x) {
  ivec3 i = ivec3(floor(x - 0.5)); vec3 f = x - vec3(i);
  float d1 = 9.0, d2 = 9.0; vec3 r1 = vec3(0.0), r2 = vec3(1.0);
  for (int k = 0; k < 8; k++) {
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2);
    vec3 r = vec3(o) + 0.2 + 0.6 * hash3(i + o, 0xa7u) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; r2 = r1; d1 = d; r1 = r; }
    else if (d < d2) { d2 = d; r2 = r; }
  }
  return max(dot(0.5 * (r1 + r2), normalize(r2 - r1)), 0.0);
}
void main() {
  vec3 d = normalize(vDir);
  float t = uTime;
  vec3 so = uCoreSeed;
  vec4 nl = texture(uNoise3, d * 0.8 + so + vec3(t * 0.0022, -t * 0.0015, t * 0.0018));
  vec4 nm = texture(uNoise3, d * 2.4 - so * 1.3 + nl.gbr * 0.12 + vec3(0.0, t * 0.0035, 0.0));
  vec4 nb = texture(uNoise3, d * 0.42 + so * 0.7 + vec3(0.31, 0.77, 0.12) - vec3(t * 0.0008));
  // the broad warp stretches and shrinks the plates so that no two are alike
  vec3 pw = d + (nb.gbr - 0.5) * 0.2 + (nl.gar - 0.5) * 0.13 + (nm.gar - 0.5) * 0.045;
  vec4 nf = texture(uNoise3, pw * 7.0 - vec3(0.0, t * 0.006, 0.0));
  vec4 ng = texture(uNoise3, pw * 21.0 + vec3(t * 0.004, 0.0, 0.0));
  // quench crust: drifting plates over the magma ocean, fractured again at a finer scale
  float fp = length(fwidth(d));                        // footprint of a pixel on the unit sphere
  vec3 k = plates(pw * 3.4 + vec3(t * 0.0023, t * 0.0035, 0.0));
  float edge = max(k.x + (nf.g - 0.5) * 0.07 + (ng.g - 0.5) * 0.035, 0.0);
  float aa1 = fp * 3.0, aa2 = fp * 9.5;                // cells per pixel
  float W1 = mix(0.0, 0.095, smoothstep(0.36, 0.88, nm.a * 0.6 + nl.g * 0.5));     // healed seams to open lava channels
  float crack1 = 1.0 - smoothstep(W1 - aa1, W1 + aa1, edge);
  float halo = exp(-edge / (W1 * 0.9 + 0.026 + aa1));
  float where2 = smoothstep(0.4, 0.68, nm.g * 0.6 + nl.a * 0.4);
  float crack2 = 0.0;
  if (aa2 < 0.3) {
    float e2 = fractures(pw * 10.5 + 3.7) + (ng.g - 0.5) * 0.06;
    crack2 = 1.0 - smoothstep(max(0.028 - aa2, 0.0), 0.028 + aa2, e2);
  }
  crack2 = mix(crack2, 0.1, smoothstep(0.12, 0.3, aa2)) * where2;
  // plates: each has its own age, is coolest in the middle, grainy and wrinkled
  float T = 0.37 + (k.z - 0.5) * 0.17 + (k.y - 0.45) * 0.08 + (nm.g - 0.5) * 0.1 + (nf.g - 0.5) * 0.14 + (ng.g - 0.5) * 0.13;
  T += smoothstep(0.5, 0.85, nf.b + (ng.b - 0.4) * 0.35) * 0.11;
  T = mix(T, 0.71 + (nm.g - 0.5) * 0.14, halo * halo);
  T = mix(T, max(T, 0.74 + (ng.r - 0.3) * 0.2), crack2);
  // the channels run hot and cool along their length, white only in the middle of the widest ones
  float mid = 1.0 - smoothstep(0.0, max(W1, 0.01), edge);
  T = mix(T, 0.9 + (nm.g - 0.5) * 0.3 + mid * 0.14 + (nf.g - 0.5) * 0.18 + (ng.g - 0.5) * 0.14, crack1);
  // upwellings where the crust has foundered: churning open magma
  float open = smoothstep(0.66, 0.86, nb.r * 0.5 + nl.r * 0.6 + nm.r * 0.3 + (nf.g - 0.5) * 0.24);
  float churn = 1.0 - smoothstep(0.015, 0.075 + fwidth(nf.g), abs(nf.g - 0.53 + (ng.g - 0.5) * 0.1));
  T = mix(T, max(T, 0.7 + (nm.g - 0.5) * 0.22 + (ng.g - 0.5) * 0.18 + churn * 0.28), open);
  T *= uTemp;
  // the displaced surface has its own facets: light breaks across the turbulence instead of a dimpled ball
  T += (nl.b - 0.5) * 260.0 * uCoreTurb + (nb.a - 0.5) * 190.0 * uCoreTurb;
  vec3 V = normalize(uCamPos - vWorld);
  vec3 Ng = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(Ng, d) < 0.0) Ng = -Ng;
  vec3 N = normalize(mix(d, Ng, 0.6 * clamp(uCoreTurb, 0.0, 1.6)));
  float mu = saturate(abs(dot(N, V)));
  vec3 col = dbrHeat(T) * (0.55 + 0.45 * mu) * uCoreI * 0.9;
  col += dbrHeat(uTemp * 0.74) * pow(1.0 - mu, 4.0) * uCoreI * 0.4 * uAdapt * uAdapt;
  col *= uAdapt;
  oColor = vec4(col, 1.0);
  oDist = vec2(length(vWorld - uCamPos), 1.0);
}`;

  // ---- molten strands from the core to the fragments -----------------------------------------------------------------
  const STRAND_VS = `
#include "frame"
layout(location = 0) in vec3 aUV;          // along, around
uniform sampler3D uNoise3;
uniform vec3 uP0, uP1, uP2, uP3; uniform vec4 uRad;   // r0, rMid, r1, seed
out vec3 vWorld, vNormal; out vec2 vS;
vec3 bez(float s) { float a = 1.0 - s; return a * a * a * uP0 + 3.0 * a * a * s * uP1 + 3.0 * a * s * s * uP2 + s * s * s * uP3; }
void main() {
  float s = aUV.x, an = aUV.y * 6.2831853;
  vec3 p = bez(s);
  vec3 tg = normalize(bez(min(s + 0.01, 1.0)) - bez(max(s - 0.01, 0.0)));
  vec3 n1 = normalize(cross(tg, abs(tg.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 n2 = cross(tg, n1);
  float sw = sin(3.14159265 * s);
  vec4 wob = textureLod(uNoise3, vec3(s * 1.1 + uRad.w, uRad.w * 0.37, uTime * 0.002), 0.0);
  vec4 wob2 = textureLod(uNoise3, vec3(s * 3.7 - uTime * 0.006, uRad.w * 0.91, 0.5), 0.0);
  p += (n1 * (wob.g - 0.5) + n2 * (wob.r - 0.5)) * 0.2 * sw + (n1 * (wob2.g - 0.5) + n2 * (wob2.b - 0.3)) * 0.05 * sw;
  float rad = mix(uRad.x, uRad.y, smoothstep(0.0, 0.42, s));
  rad = mix(rad, uRad.z, smoothstep(0.62, 1.0, s));
  float bead = textureLod(uNoise3, vec3(s * 5.3 - uTime * 0.012, uRad.w * 1.7, 0.21), 0.0).r;
  rad *= mix(0.85, 0.35 + 1.5 * bead * bead + 0.55 * wob2.g, smoothstep(0.08, 0.4, s));
  vec3 nr = n1 * cos(an) + n2 * sin(an);
  float rough = textureLod(uNoise3, vec3(s * 8.0, aUV.y * 1.4, uRad.w), 0.0).g;
  p += nr * rad * (0.7 + 0.6 * rough);
  vWorld = p; vNormal = nr; vS = vec2(s, aUV.y);
  gl_Position = uViewProj * vec4(p, 1.0);
}`;
  const STRAND_FS = `
#include "frame"
#include "dbrHeat"
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
in vec3 vWorld, vNormal; in vec2 vS;
uniform sampler3D uNoise3; uniform vec4 uRad; uniform float uTemp, uCoreI, uAdapt;
// glowing joint in the chilled skin: isoline of a noise value, widened to at least a pixel
float joinLine(float v, float level, float w) {
  float aa = max(fwidth(v) * 0.9, 1e-4);
  return (1.0 - smoothstep(max(w - aa, 0.0), w + aa, abs(v - level))) * min(1.0, w / aa + 0.35);
}
void main() {
  float s = vS.x;
  float breakup = texture(uNoise3, vec3(s * 3.4 - uTime * 0.008, uRad.w * 2.3 + vS.y * 0.35, 0.63)).r;
  float mid = smoothstep(0.2, 0.55, s);
  if (breakup < 0.3 * mid + 0.08 * smoothstep(0.8, 1.0, s)) discard;
  // streaming melt: noise slightly stretched along the flow, wrapped seamlessly around the tube
  float an = vS.y * 6.2831853;
  vec3 q = vec3(s * 1.6 - uTime * 0.006, cos(an) * 0.09 + uRad.w, sin(an) * 0.09);
  vec4 n = texture(uNoise3, q * 2.0);
  vec4 n2 = texture(uNoise3, q * 6.0 + n.rgb * 0.12);
  vec4 n3 = texture(uNoise3, q * 17.0 + n2.rgb * 0.05);
  float crust = smoothstep(0.42, 0.58, n.g * 0.45 + n2.g * 0.55 + (n3.g - 0.5) * 0.35) * smoothstep(-0.06, 0.2, s);
  float joint = max(joinLine(n2.g, 0.52, 0.03), joinLine(n3.g, 0.5, 0.022) * 0.6);
  float T = mix(uTemp * 0.68, 1650.0, smoothstep(0.0, 0.7, s)) + (n3.g - 0.5) * 780.0 + (n2.g - 0.5) * 640.0;
  T = mix(T, 950.0 + (n3.b - 0.4) * 500.0 + joint * 1750.0, crust);
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float mu = saturate(abs(dot(N, V)));
  vec3 col = dbrHeat(T) * (0.3 + 0.8 * mu) * uCoreI * 0.8 * uAdapt + vec3(0.012, 0.007, 0.005) * (0.4 + 0.6 * mu);
  oColor = vec4(col, 1.0);
  oDist = vec2(length(vWorld - uCamPos), 1.0);
}`;

  // ---- shards ------------------------------------------------------------------------------------------------------
  const SHARD_VS = `
#include "frame"
#include "dbr"
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal;
layout(location = 4) in vec4 aA; layout(location = 5) in vec4 aB; layout(location = 6) in vec4 aC; layout(location = 7) in vec4 aD;
uniform mat3 uRingBasis; uniform float uExpansion, uTumble, uRingScale;
out vec3 vWorld, vObj, vN; flat out vec2 vInfo;
void main() {
  int type = int(aC.z + 0.5);
  float t = uTime;
  vec3 center;
  if (type == 1) {            // ring: orbiting in the debris plane
    float th = aA.x + aA.y * t;
    float rr = aA.z;
    center = uRingBasis * vec3(cos(th) * rr, aA.w, sin(th) * rr) * (0.86 + 0.14 * uExpansion);
  } else {                    // shell: drifting outward, decelerating
    float r = aA.w * (0.55 + 0.45 * uExpansion) + aD.w * 420.0 * (1.0 - exp(-t / 420.0));
    center = aA.xyz * r;
  }
  mat3 R = dbrRotMat(aB.xyz, aC.w + aB.w * t * uTumble);
  vec3 q = aPos * aD.xyz;
  vec3 world = center + R * q * aC.x * (type == 1 ? uRingScale : 1.0);
  vWorld = world; vObj = aPos + vec3(aC.w); vN = R * normalize(aNormal / aD.xyz);
  vInfo = vec2(aC.y, aC.w);
  gl_Position = uViewProj * vec4(world, 1.0);
}`;
  const SHARD_FS = `
#include "frame"
#include "dbr"
#include "dbrHeat"
#include "dbrShadow"
#include "dither"
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
in vec3 vWorld, vObj, vN; flat in vec2 vInfo;
uniform sampler3D uNoise3; uniform float uHeat; uniform vec3 uAmbient;
` + CORE_LIGHT + `
void main() {
  vec3 fn = cross(dFdx(vWorld), dFdy(vWorld));
  vec3 N = normalize(mix(normalize(vN), fn * inversesqrt(max(dot(fn, fn), 1e-30)), 0.55));
  vec3 V = normalize(uCamPos - vWorld);
  float dcore = length(vWorld);
  vec3 Lc = -vWorld / dcore;
  vec4 nz = texture(uNoise3, vObj * 0.55);
  vec4 nz2 = texture(uNoise3, vObj * 1.9);
  vec4 nz3 = texture(uNoise3, vObj * 5.3);
  N = normalize(N + (nz2.rgb - 0.5) * 0.7 + (nz3.gbr - 0.5) * 0.45);
  float cracks = max(1.0 - smoothstep(0.012, 0.05, abs(nz.g - 0.55)), smoothstep(0.7, 0.9, nz.b * 0.7 + nz2.b * 0.45));
  float T = vInfo.x * (0.78 + 0.34 * nz.g + 0.3 * cracks);
  float body = smoothstep(1750.0, 2900.0, vInfo.x);
  vec3 emit = dbrHeat(T) * mix(cracks, 0.7 + 0.3 * nz2.g, body) * uHeat * 0.85;
  vec3 alb = mix(vec3(0.03, 0.024, 0.021), vec3(0.11, 0.083, 0.06), saturate(nz2.g * 0.7 + nz3.g * 0.7 - 0.2));
  float NoLc = saturate((dot(N, Lc) + 0.2) / 1.2);
  vec3 coreE = dbrCoreE(dcore) * NoLc * (NoLc > 0.0 ? textureLod(uCoreShadow, -Lc, 0.0).r > dcore - 0.03 ? 1.0 : 0.12 : 0.0);
  float sunNoL = dot(N, uSunDir);
  float sh = sunNoL > 0.0 && dcore < 3.1 ? dbrShadowMap(vWorld + N * 0.01, fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034)) : 1.0;
  vec3 col = alb * (uSunColor * max(sunNoL, 0.0) * sh + coreE * 1.5 + uAmbient) + emit;
  // light scattered around the silhouette by the surrounding incandescent dust
  float rim = pow(1.0 - saturate(dot(N, V)), 3.0) * saturate(0.35 - dot(V, Lc));
  col += uCoreColor * uCoreI * rim * 0.12 / (0.4 + dcore * dcore);
  oColor = vec4(col, 1.0);
  oDist = vec2(length(vWorld - uCamPos), 1.0);
}`;

  // ---- embers: glowing streaks flung out of the core ------------------------------------------------------------------
  const EMBER_VS = `
#include "frame"
#include "dbr"
#include "dbrHeat"
layout(location = 0) in vec2 aQ;
layout(location = 4) in vec4 aA; layout(location = 5) in vec4 aB;
uniform mat3 uRingBasis; uniform float uExpansion, uAmount;
out vec2 vQ; out vec3 vC;
vec3 emberAt(float u, vec3 dir, float swirl) {
  float r = ${CORE_R.toFixed(3)} * 1.02 + aA.w * u * (0.5 + 0.5 * uExpansion);
  vec3 d = dbrRotate(dir, uRingBasis[1], swirl * u);
  return d * r;
}
void main() {
  vec3 dir = aA.xyz;
  float speed = aB.x, phase = aB.y, size = aB.z, seed = aB.w;
  float u = fract(phase + uTime * speed);
  float swirl = (seed - 0.35) * 1.3;
  vec3 p1 = emberAt(u, dir, swirl);
  vec3 p0 = emberAt(max(u - 0.012 - speed * 0.5, 0.0), dir, swirl);
  float camD = length(p1 - uCamPos);
  float px = pixelAngle() * camD;
  float s = clamp(size, px * 0.75, px * 2.2);
  float fade = min(size / s, 1.0) * smoothstep(0.12, 0.7, camD);
  // the streak never spans more than a small part of the screen; lengths differ so they do not read as a pattern
  float lim = px * (10.0 + 46.0 * fract(seed * 7.31) * fract(seed * 7.31)); vec3 tr = p1 - p0; float tl = length(tr);
  if (tl > lim) p0 = p1 - tr * (lim / tl);
  vec3 axis = p1 - p0; float len = length(axis);
  vec3 ad = len > 1e-6 ? axis / len : uCamRight;
  vec3 view = normalize(p1 - uCamPos);
  vec3 side = cross(ad, view);
  side *= inversesqrt(max(dot(side, side), 1e-12));
  vec3 pos = mix(p0 - ad * s, p1 + ad * s, aQ.x * 0.5 + 0.5) + side * aQ.y * s;
  float flick = 0.6 + 0.4 * sin(uTime * (3.0 + seed * 7.0) + seed * 40.0);
  float T = mix(3500.0, 1250.0, pow(u, 0.6)) * (0.85 + 0.3 * seed);
  float life = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.7, 1.0, u));
  vC = dbrHeat(T) * life * fade * flick * min(uAmount, 1.0) * 4.0 * step(seed, uAmount);
  vQ = vec2(aQ.x, aQ.y);
  gl_Position = uViewProj * vec4(pos, 1.0);
}`;
  const EMBER_FS = `
in vec2 vQ; in vec3 vC;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDist;
void main() {
  float a = max(exp(-vQ.y * vQ.y * 4.0) - exp(-4.0), 0.0) * smoothstep(-1.0, 0.55, vQ.x) * (1.0 - smoothstep(0.75, 1.0, vQ.x));
  oColor = vec4(vC * a, 0.0);
  oDist = vec4(0.0);   // additive blend: leaves the distance buffer unchanged
}`;

  // ---- volumetric dust, gas and plasma -------------------------------------------------------------------------------
  const VOL_FS = `
#include "frame"
#include "common"
#include "dbrHeat"
#include "dither"
uniform sampler2D uDist;
uniform sampler3D uNoise3;
uniform vec2 uFull, uHalf;
uniform vec3 uDustColor, uPlasmaColor, uImpact;
uniform mat3 uRingBasis;
uniform vec4 uMedium;     // dust, plasma, expansion, ring
uniform float uTemp, uAdapt;
uniform int uSteps;
out vec4 o;
` + CORE_LIGHT + `
float hg(float mu, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5)); }
float coreVisFast(vec3 p, float r) { return smoothstep(-0.07, 0.04, textureLod(uCoreShadow, p, 0.0).r - r); }
void medium(vec3 p, float r, out vec3 emit, out float ext, out vec3 alb) {
  vec3 d = p / r;
  float E = 0.55 + 0.45 * uMedium.z;
  emit = vec3(0.0); ext = 0.0; alb = vec3(0.0);
  float re = r / E;
  if (re > 4.05) return;
  vec3 q = p / E - d * (uTime * 0.0035);
  vec4 n1 = textureLod(uNoise3, q * 0.23, 0.0);
  float prox = saturate(dot(d, uImpact) * 0.5 + 0.5);
  float c = dot(d, uImpact);
  float k = uMedium.x;
  // analytic envelopes of every component: empty space costs a single noise lookup
  float Rs = 1.62 * (0.82 + 0.38 * prox) + (n1.g - 0.5) * 1.15;
  float sh = exp(-pow2((re - Rs) / 0.27));
  float smokeEnv = smoothstep(${(CORE_R + 0.1).toFixed(3)}, ${(CORE_R + 0.45).toFixed(3)}, re) * (1.0 - smoothstep(1.35, 2.35, re)) * smoothstep(0.22, 0.4, n1.r);
  float jetEnv = smoothstep(0.58, 0.85, c) * smoothstep(0.55, 1.15, re) * (1.0 - smoothstep(2.1, 3.9, re));
  float outerEnv = exp(-pow2((re - 2.55 - (n1.b - 0.5) * 0.8) / 0.5)) * smoothstep(0.25, 0.45, n1.r);
  vec3 side = p - uImpact * c * r;
  float beamEnv = uMedium.y > 0.001 && c > 0.4 ? 1.0 - smoothstep(0.2, 0.45, length(side)) : 0.0;
  // fine haze that picks up the core light and casts shafts
  float haze = exp(-re * 1.5) * (0.55 + 0.9 * n1.g) + 0.016 * smoothstep(3.4, 1.6, re) * n1.r;
  if (max(max(sh, smokeEnv), max(jetEnv, max(outerEnv, beamEnv))) < 0.04) {
    ext = haze * 0.18 * k; alb = uDustColor * 0.9; return;
  }
  vec4 n2 = textureLod(uNoise3, q * 0.71 + n1.rgb * 0.17 + 0.31, 0.0);
  vec4 n3 = textureLod(uNoise3, q * 1.9 + 0.57, 0.0);
  // shock shell: filaments of glowing gas
  float fil = smoothstep(0.52, 0.9, n2.b * 0.68 + n3.b * 0.44 + (n1.r - 0.5) * 0.45);
  float shell = sh * fil * fil * (0.35 + 1.9 * prox * prox) * 1.35;
  // cold outer smoke, seen against space and lit by the star
  float outerS = outerEnv * smoothstep(0.6, 0.92, n1.r * 0.62 + n2.r * 0.55 + (n3.g - 0.5) * 0.3) * (0.4 + 0.8 * prox);
  // dark billowing smoke between core and shell: silhouettes against the glow
  float billow = n1.r * 0.62 + n2.r * 0.5 + (n3.r - 0.5) * 0.3;
  float smoke = smoothstep(0.62, 0.86, billow) * smokeEnv;
  // ejecta jet thrown out along the strike axis
  float jet = smoothstep(0.7, 0.99, c + (n2.g - 0.5) * 0.4) * smoothstep(0.55, 1.15, re) * (1.0 - smoothstep(2.1, 3.9, re)) * smoothstep(0.45, 0.82, n2.r + (n3.g - 0.5) * 0.5);
  ext = (shell * 1.4 + smoke * 4.6 + jet * 1.3 + haze * 0.18 + outerS * 1.5) * k;
  alb = mix(uDustColor, uDustColor * 0.16, saturate(smoke * 2.0)) * 0.9;
  alb = mix(alb, vec3(luma(uDustColor)) * vec3(0.95, 1.0, 1.08), saturate(outerS * 3.0) * 0.8);
  float tk = 0.45 + 0.55 * uTemp / 4400.0;
  float Ts = mix(2650.0, 1250.0, smoothstep(0.9, 2.5, re)) * (0.84 + 0.36 * prox) * (0.85 + 0.35 * n3.g) * tk;
  emit = dbrHeat(Ts) * shell * 0.75 + dbrHeat(mix(2300.0, 1150.0, smoothstep(1.0, 3.2, re)) * tk) * jet * 0.3 + dbrHeat(1500.0) * smoke * 0.03 * (1.0 - smoothstep(0.5, 1.4, re));
  emit *= k;
  // residual weapon plasma threading the wound
  if (uMedium.y > 0.001) {
    vec3 wob = (n2.rgb - 0.5) * 0.5 + (n3.rgb - 0.5) * 0.16;
    float ax = length(side + wob * smoothstep(0.3, 1.5, r));
    float beam = exp(-ax * ax / 0.0014) * 1.1 + 0.12 * exp(-ax * ax / 0.03);
    float span = smoothstep(0.38, 0.75, c * r) * (1.0 - smoothstep(2.2 * E, 4.0 * E, r));
    float pulse = 0.6 + 0.4 * sin(r * 11.0 - uTime * 2.2 + n2.g * 9.0);
    // ionised gas along the strike axis (the discharges themselves are drawn as crisp arcs)
    float ion = smoothstep(0.55, 0.9, c) * shell * smoothstep(0.5, 0.8, n2.r);
    emit += uPlasmaColor * uMedium.y * (beam * span * pulse * 3.4 + ion * 0.9);
  }
}
// thin debris ring, integrated analytically through its plane
vec4 ringLayer(vec3 ro, vec3 rd, out float tHit) {
  vec3 n = uRingBasis[1];
  float den = dot(rd, n);
  tHit = -dot(ro, n) / (abs(den) < 1e-4 ? 1e-4 : den);
  if (tHit <= 0.0 || uMedium.w <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  vec3 p = ro + rd * tHit;
  vec2 q = vec2(dot(p, uRingBasis[0]), dot(p, uRingBasis[2]));
  float E = 0.86 + 0.14 * uMedium.z;
  float rr = length(q) / E;
  if (rr < 1.45 || rr > 4.4) return vec4(0.0, 0.0, 0.0, 1.0);
  float ang = atan(q.y, q.x + 1e-5) + uTime * 0.016 / pow(rr / 2.5, 1.5);
  vec2 cs = vec2(cos(ang), sin(ang));
  // a young, disturbed ring: warped and sheared lanes, clumps and gaps
  vec4 wrp = textureLod(uNoise3, vec3(cs * 0.45, rr * 0.16) + 0.71, 0.0);
  vec2 sh = vec2(cos(ang + rr * 1.7), sin(ang + rr * 1.7));
  float arms = textureLod(uNoise3, vec3(sh * 0.62, rr * 0.33), 0.0).r;
  float clumps = textureLod(uNoise3, vec3(sh * 2.3, rr * 1.3) + 0.37, 0.0).r;
  float rw = rr + (wrp.g - 0.5) * 0.9 + (arms - 0.5) * 0.45;
  float lanes = textureLod(uNoise3, vec3(rw * 0.83, 0.13, 0.4), 0.0).g;
  float lanes2 = textureLod(uNoise3, vec3(rw * 2.9, 0.61 + ang * 0.013, 0.2), 0.0).g;
  float dens = smoothstep(1.5, 2.15, rw) * (1.0 - smoothstep(2.8, 4.2, rw));
  float patchy = smoothstep(0.32, 0.82, arms * 0.62 + clumps * 0.55);
  dens *= smoothstep(0.25, 0.8, lanes * 0.55 + lanes2 * 0.4 + clumps * 0.18) * (0.08 + 2.1 * patchy * patchy + 0.35 * wrp.r);
  float thick = 0.035 + 0.02 * (rr - 1.5);
  float tau = dens * uMedium.w * uMedium.x * thick * 13.0 / max(abs(den), 0.11);
  float r = length(p);
  float vis = coreVisFast(p, r);
  vec3 toCore = -p / r;
  float mu = dot(-toCore, -rd);
  vec3 lit = uDustColor * (dbrCoreE(r) * vis * (0.5 + 2.4 * hg(mu, 0.5)) * 1.1 + uSunColor * (0.12 + 0.5 * hg(dot(rd, uSunDir), 0.55)));
  vec3 glow = dbrHeat(mix(2050.0, 700.0, smoothstep(1.6, 2.8, rr))) * (0.35 + clumps) * 0.5;
  float a = 1.0 - exp(-tau);
  return vec4((lit + glow) * a, 1.0 - a);
}
// the corona: a fine march in the flame envelope around the core
vec3 corona(vec3 ro, vec3 rd, float tScene, float jit) {
  float R = ${CORE_R.toFixed(3)};
  float b = dot(ro, rd); vec3 qc = ro - b * rd; float h = (R + 0.42) * (R + 0.42) - dot(qc, qc);
  if (h <= 0.0) return vec3(0.0);
  h = sqrt(h);
  float t0 = max(-b - h, 0.0), t1 = min(-b + h, tScene);
  if (t1 <= t0) return vec3(0.0);
  const int N = 10;
  float dt = (t1 - t0) / float(N);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < N; i++) {
    vec3 p = ro + rd * (t0 + dt * (float(i) + jit));
    float r = length(p); float alt = r - R * 0.99;
    if (alt < 0.0) continue;
    vec3 d = p / r;
    vec4 f = textureLod(uNoise3, d * 1.6 - vec3(0.0, 0.0, 0.0) + d * (alt * 1.3 - uTime * 0.012), 0.0);
    float tongue = smoothstep(0.42, 0.85, f.r * 0.7 + f.b * 0.45);
    float dens = exp(-alt / (0.035 + 0.17 * tongue * tongue));
    sum += dbrHeat(uTemp * (0.72 - 0.42 * saturate(alt * 2.2))) * dens * (0.2 + 1.7 * tongue) * dt;
  }
  // seen against the core itself the flames only add a thin veil
  float onDisc = smoothstep(R * 1.04, R * 0.9, sqrt(max(dot(qc, qc), 0.0)));
  return sum * uCoreI * 2.4 * (1.0 - (1.0 - 0.3 * uAdapt) * onDisc) * uAdapt * uAdapt;
}
void main() {
  ivec2 fp = min(ivec2(gl_FragCoord.xy * uFull / uHalf), textureSize(uDist, 0) - 1);
  vec2 dd = texelFetch(uDist, fp, 0).rg;
  float scene = dd.g > 0.002 ? dd.r / dd.g : 6e4;
  vec3 ro = uCamPos, rd = cameraRay(vec2(fp) + 0.5);
  float jit = fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034);
  vec3 S = vec3(0.0); float T = 1.0;
  float b = dot(ro, rd); vec3 qc = ro - b * rd; float h = ${(BOUND_R * BOUND_R).toFixed(2)} - dot(qc, qc);
  float tRing; vec4 ring = ringLayer(ro, rd, tRing);
  bool ringDone = tRing <= 0.0 || tRing >= scene;
  bool coronaDone = false;
  float tCore = max(-b, 0.0);
  if (h > 0.0) {
    h = sqrt(h);
    float t0 = max(-b - h, 0.0), t1 = min(-b + h, scene);
    if (t1 > t0) {
      float muS = dot(rd, uSunDir);
      float sunPhase = 0.6 * hg(muS, 0.55) + 0.4 * hg(muS, -0.1);
      float prev = t0;
      for (int i = 0; i < uSteps; i++) {
        // denser sampling toward the middle of the system
        float s = float(i + 1) / float(uSteps);
        float w = s + 0.11 * sin(6.2831853 * s);
        float next = mix(t0, t1, w);
        float dt = next - prev;
        float t = prev + dt * jit;
        prev = next;
        if (!ringDone && t > tRing) { S += T * ring.rgb; T *= ring.a; ringDone = true; }
        if (!coronaDone && t > tCore) { S += T * corona(ro, rd, scene, jit); coronaDone = true; }
        vec3 p = ro + rd * t;
        float r = max(length(p), 1e-3);
        if (r > ${BOUND_R.toFixed(2)} || r < ${CORE_R.toFixed(3)}) continue;
        vec3 emit, alb; float ext;
        medium(p, r, emit, ext, alb);
        if (ext < 1e-4 && dot(emit, vec3(1.0)) < 1e-4) continue;
        float tr = exp(-ext * dt);
        float vis = coreVisFast(p, r);
        vec3 d = p / r;
        float mu = dot(d, -rd);
        vec3 Li = dbrCoreE(r) * vis * (0.35 + 1.5 * hg(mu, 0.45)) + uSunColor * sunPhase * 0.32;
        S += T * (emit * dt + alb * Li * (1.0 - tr));
        T *= tr;
        if (T < 0.012) break;
      }
    }
  }
  if (!ringDone) { S += T * ring.rgb; T *= ring.a; }
  if (!coronaDone && tCore < scene + 0.5) { S += T * corona(ro, rd, scene, jit); }
  o = vec4(S, T);
}`;

  // =================================================================================================================
  // Surface nets
  // =================================================================================================================
  function surfaceNets(f, nx, ny, nz) {
    const cx = nx - 1, cy = ny - 1, cz = nz - 1;
    const vid = new Int32Array(cx * cy * cz).fill(-1);
    const pos = [], idx = [];
    const off = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
    const edges = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
    const v = new Float64Array(8);
    const stride = [1, cx, cx * cy];
    let count = 0;
    for (let z = 0; z < cz; z++) for (let y = 0; y < cy; y++) {
      let i = nx * (y + ny * z);
      for (let x = 0; x < cx; x++, i++) {
        let mask = 0;
        for (let k = 0; k < 8; k++) { const s = f[i + off[k]]; v[k] = s; if (s < 0) mask |= 1 << k; }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (let e = 0; e < 24; e += 2) {
          const a = edges[e], b = edges[e + 1];
          if ((v[a] < 0) === (v[b] < 0)) continue;
          const t = v[a] / (v[a] - v[b]);
          sx += (a & 1) + t * ((b & 1) - (a & 1));
          sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
          sz += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1));
          n++;
        }
        pos.push(x + sx / n, y + sy / n, z + sz / n);
        const ci = x + cx * (y + cy * z);
        vid[ci] = count++;
        const c = [x, y, z];
        for (let a = 0; a < 3; a++) {
          const inside = mask & 1;
          if (inside === ((mask >> (1 << a)) & 1)) continue;
          const u = (a + 1) % 3, w = (a + 2) % 3;
          if (c[u] === 0 || c[w] === 0) continue;
          const du = stride[u], dw = stride[w];
          const q0 = vid[ci], q1 = vid[ci - du], q2 = vid[ci - du - dw], q3 = vid[ci - dw];
          if (q1 < 0 || q2 < 0 || q3 < 0) continue;
          if (inside) idx.push(q0, q1, q2, q0, q2, q3); else idx.push(q0, q2, q1, q0, q3, q2);
        }
      }
    }
    return { pos, idx };
  }

  /** trilinear sample of a grid (clamped) */
  function trilinear(f, nx, ny, nz, x, y, z) {
    x = clamp(x, 0, nx - 1.001); y = clamp(y, 0, ny - 1.001); z = clamp(z, 0, nz - 1.001);
    const x0 = x | 0, y0 = y | 0, z0 = z | 0, fx = x - x0, fy = y - y0, fz = z - z0;
    const i = x0 + nx * (y0 + ny * z0), j = i + nx, k = i + nx * ny, l = k + nx;
    const a = f[i] + (f[i + 1] - f[i]) * fx, b = f[j] + (f[j + 1] - f[j]) * fx;
    const c = f[k] + (f[k + 1] - f[k]) * fx, d = f[l] + (f[l + 1] - f[l]) * fx;
    const e = a + (b - a) * fy, g = c + (d - c) * fy;
    return e + (g - e) * fz;
  }

  // =================================================================================================================
  // Instance
  // =================================================================================================================
  class ShatteredWorld {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.spec = spec;
      this.ready = false;
      this.disposed = false;
      this.needsRedraw = false;
      this.stepsDone = 0;
      this.stepsTotal = 1;
      this.textures = [];
      this.meshes = [];
      this.fragments = [];
      this.qid = ctx.quality.id;
      this.shadowKey = '';
      this.shadowTime = -1e9;
      this.shadowCursor = 0;
    }

    async init() {
      const { glu } = this.ctx;
      const prog = (vs, fs, name, defines) => WS.core.Passes.program(glu, vs, fs, { name, defines });
      this.programs = {
        frag: prog(FRAG_VS, FRAG_FS, 'shatter-fragment'),
        fragSun: prog(FRAG_VS, EMPTY_FS, 'shatter-fragment-shadow', { SHADOW: 1 }),
        fragCube: prog(FRAG_VS, CUBEDIST_FS, 'shatter-fragment-cube', { SHADOW: 1 }),
        core: prog(CORE_VS, CORE_FS, 'shatter-core'),
        strand: prog(STRAND_VS, STRAND_FS, 'shatter-strand'),
        shard: prog(SHARD_VS, SHARD_FS, 'shatter-shard'),
        ember: prog(EMBER_VS, EMBER_FS, 'shatter-ember'),
        vol: WS.core.Passes.screen(glu, VOL_FS, { name: 'shatter-volume' }),
        composite: Kit.compositeProgram(glu),
        volFilter: Kit.volumeFilterProgram(glu),
      };
      this.bakePrograms = {
        sdf: WS.core.Passes.screen(glu, SDF_FS, { name: 'shatter-sdf' }),
        crust: WS.core.Passes.screen(glu, CRUST_FS, { name: 'shatter-crust' }),
      };
      this.layout();
      this.noise = Kit.noise3D(this.ctx, Math.min(128, glu.max3DSize), (this.spec.noiseSeed ^ 0x7ee1) >>> 0);
      this.detail = Kit.detailMaps(this.ctx, (this.spec.noiseSeed >>> 7) & 0xffffff, Math.min(this.qid === 'low' ? 512 : 1024, this.ctx.glu.maxTextureSize));
      await WS.core.Passes.ready(glu, [...Object.values(this.programs), ...Object.values(this.bakePrograms), this.noise.program, this.detail.program]);
      if (this.disposed) return;
      this.queueBakes();
    }

    // ---- layout ---------------------------------------------------------------------------------------------------
    layout() {
      const s = this.spec.shatter;
      const rng = rngCreate((this.spec.noiseSeed ^ Math.imul(s.seed | 0, 2654435761)) >>> 0);
      this.rng = rng;
      this.impact = v3.fromAzEl(s.impactAzimuth * DEG, s.impactElevation * DEG);
      const ringN = v3.normalize(v3.rotate([0, 1, 0], v3.fromAzEl(s.ringAzimuth * DEG, 0), s.ringTilt * DEG));
      const rx = v3.perp(ringN);
      this.ringBasis = m3.fromColumns(rx, ringN, v3.cross(rx, ringN));
      this.layoutSeeds(rng.fork('seeds'));
    }

    layoutSeeds(rng) {
      const s = this.spec.shatter;
      const I = this.impact;
      const target = clamp(Math.round(s.fragments), 8, 44);
      const seeds = [];
      // three continental slabs that frame the default view and keep their oceans and cities
      const camDir = v3.fromAzEl(this.spec.camera.yaw, this.spec.camera.pitch);
      const right = v3.normalize(v3.cross(v3.scale(camDir, -1), [0, 1, 0]));
      const up = v3.cross(right, v3.scale(camDir, -1));
      const frameDir = (x, y, z) => v3.normalize(v3.add(v3.add(v3.scale(right, x), v3.scale(up, y)), v3.scale(camDir, z)));
      const side = rng.chance(0.5) ? 1 : -1;
      for (const d0 of [frameDir(-0.95 * side, -0.12, 0.18), frameDir(0.6 * side, -0.74, 0.02), frameDir(0.3 * side, 0.55, -0.76)]) {
        const d = v3.normalize(v3.add(d0, v3.scale(rng.unitVector(), 0.14)));
        seeds.push({ dir: d, p: v3.scale(d, rng.range(0.86, 0.94)), w: rng.range(0.07, 0.1), interior: false, slab: true });
      }
      // surface seeds: small pieces around the strike, larger ones on the far side
      for (let tries = 0; tries < 6000 && seeds.length < target; tries++) {
        const d = rng.unitVector();
        const prox = v3.dot(d, I) * 0.5 + 0.5;
        const spacing = lerp(1.05, 0.28, Math.pow(prox, 1.3)) * rng.range(0.75, 1.25);
        let ok = true;
        for (const o of seeds) {
          const ang = Math.acos(clamp(v3.dot(d, o.dir), -1, 1));
          const other = lerp(1.05, 0.28, Math.pow(v3.dot(o.dir, I) * 0.5 + 0.5, 1.3));
          if (ang < (o.slab ? 0.74 : Math.min(spacing, other) * (tries > 3000 ? 0.75 : 1))) { ok = false; break; }
        }
        if (!ok) continue;
        const r = rng.range(0.8, 0.93);
        seeds.push({ dir: d, p: v3.scale(d, r), w: rng.range(-0.03, 0.05) * (1.2 - prox), interior: false });
      }
      const inner = 5 + rng.int(0, 3);
      for (let i = 0; i < inner; i++) {
        let d = v3.normalize(v3.add(rng.unitVector(), v3.scale(I, 0.45)));
        const f = v3.dot(d, camDir);
        if (f > 0.35) d = v3.normalize(v3.sub(d, v3.scale(camDir, (f - 0.35) * 1.4)));
        seeds.push({ dir: d, p: v3.scale(d, rng.range(0.58, 0.7)), w: rng.range(-0.006, 0.004), interior: true });
      }
      this.seeds = seeds.slice(0, MAX_SEEDS);
      // bounding boxes from a coarse sampling of the unwarped diagram
      const boxes = this.seeds.map(() => ({ min: [9, 9, 9], max: [-9, -9, -9], n: 0 }));
      const N = 56;
      for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x = -1.06 + (2.12 * i) / (N - 1), y = -1.06 + (2.12 * j) / (N - 1), z = -1.06 + (2.12 * k) / (N - 1);
        const r2 = x * x + y * y + z * z;
        if (r2 > 1.1 || r2 < (INNER_R - 0.08) ** 2) continue;
        let best = 0, bd = 1e9;
        for (let q = 0; q < this.seeds.length; q++) {
          const p = this.seeds[q].p;
          const d = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2 - this.seeds[q].w;
          if (d < bd) { bd = d; best = q; }
        }
        const b = boxes[best]; b.n++;
        b.min[0] = Math.min(b.min[0], x); b.min[1] = Math.min(b.min[1], y); b.min[2] = Math.min(b.min[2], z);
        b.max[0] = Math.max(b.max[0], x); b.max[1] = Math.max(b.max[1], y); b.max[2] = Math.max(b.max[2], z);
      }
      this.boxes = boxes;
    }

    // ---- bakes ------------------------------------------------------------------------------------------------------
    queueBakes() {
      const { glu, queue } = this.ctx;
      const s = this.spec.shatter;
      let steps = 0;
      const step = (fn, cost = 1) => { steps++; queue.push(() => { fn(); this.stepsDone++; }, { owner: this, cost }); };
      step(() => this.detail.bake(0), 3);
      step(() => this.detail.bake(1), 3);
      for (let z = 0; z < this.noise.size; z += 16) step(() => this.noise.slices(z, z + 16), 1.2);
      step(() => this.noise.finish(), 0.2);
      const size = Math.min(this.qid === 'low' ? 512 : this.qid === 'ultra' ? 2048 : this.qid === 'max' ? 6144 : 1024, glu.maxCubeSize);
      const cube = (sz, format, mipmaps) => { const t = glu.textureCube({ size: sz, format, mipmaps }); this.textures.push(t); return t; };
      this.crust = { albedo: cube(size, 'srgb8a8', true), aux: cube(size, 'rgba8', true) };
      const col = s.colors;
      this.planetSeed = (this.spec.noiseSeed ^ 0x3c6ef372) >>> 0;
      steps++;
      glu.bakeCube({
        queue, owner: this, program: this.bakePrograms.crust, targets: [this.crust.albedo, this.crust.aux], tile: 256, cost: 1.5,
        uniforms: {
          uPlanetSeed: this.planetSeed, uSea: s.seaLevel, uOcean: col.ocean, uShallow: col.shallow, uLow: col.low, uHigh: col.high, uRock: col.rock, uIce: col.ice,
          uIceLat: s.iceLatitude, uCities: s.cities, uClouds: s.clouds, uImpact: this.impact,
        },
        onDone: () => { this.stepsDone++; },
      });
      // fragment SDFs
      const Nmax = this.qid === 'low' ? 52 : this.qid === 'medium' ? 68 : this.qid === 'ultra' ? 120 : this.qid === 'max' ? 240 : 88;
      let sdfN = Nmax;
      while (sdfN > 8 && sdfN * Math.ceil(sdfN / 4) > glu.maxTextureSize) sdfN--;
      sdfN = Math.floor(sdfN / 4) * 4;
      this.sdfTex = null;
      const seedData = new Float32Array(MAX_SEEDS * 4);
      this.seeds.forEach((sd, i) => seedData.set([...sd.p, sd.w], i * 4));
      step(() => {
        const h = sdfN * Math.ceil(sdfN / 4);
        this.sdfTex = [glu.texture2D({ width: sdfN, height: h, format: 'rgba16f', filter: 'nearest' }), glu.texture2D({ width: sdfN, height: h, format: 'rgba16f', filter: 'nearest' })];
      }, 0.1);
      this.seeds.forEach((sd, i) => {
        const box = this.boxes[i];
        if (box.n < 4) return;
        step(() => this.buildFragment(i, box, seedData, sdfN), 7);
      });
      step(() => this.finishAssets(), 4);
      this.stepsTotal = steps;
    }

    buildFragment(i, box, seedData, Nmax) {
      const { glu } = this.ctx;
      const pad = 0.17;
      const lo = box.min.map((v) => Math.max(-1.09, v - pad)), hi = box.max.map((v) => Math.min(1.09, v + pad));
      const ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
      const voxel = Math.max(Math.max(...ext) / (Nmax - 1), 0.0075 * (96 / Nmax));
      const dim = ext.map((e) => Math.min(Nmax, Math.max(8, Math.ceil(e / voxel) + 1)));
      dim[2] = Math.min(Nmax, Math.ceil(dim[2] / 4) * 4);
      const [nx, ny, nz] = dim;
      const th = ny * (nz / 4);
      const [sdfT, cellT] = this.sdfTex;
      glu.framebuffer([sdfT, cellT]);
      glu.resetState();
      const gl = this.ctx.gl;
      gl.viewport(0, 0, nx, th);
      this.bakePrograms.sdf.use().set({
        uSeeds: seedData, uCount: this.seeds.length, uSelf: i, uBoxMin: lo, uVoxel: voxel, uDim: dim,
        uPlanetSeed: this.planetSeed, uSea: this.spec.shatter.seaLevel, uSeed: (this.spec.noiseSeed ^ 0x51d7) >>> 0, uInner: INNER_R, uGap: 0.0042,
      });
      glu.drawFullscreen();
      const a = glu.readFloat(sdfT, { width: nx, height: th });
      const b = glu.readFloat(cellT, { width: nx, height: th });
      const total = nx * ny * nz;
      const f = new Float32Array(total), cell = new Float32Array(total);
      for (let z = 0; z < nz; z++) {
        const zb = z >> 2, c = z & 3;
        for (let y = 0; y < ny; y++) {
          let src = ((y + ny * zb) * nx) * 4 + c, dst = nx * (y + ny * z);
          for (let x = 0; x < nx; x++, src += 4, dst++) { f[dst] = a[src]; cell[dst] = b[src]; }
        }
      }
      // close the surface at the box faces
      for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) { const k = x + nx * (y + ny * z); if (f[k] < 0.002) f[k] = 0.002; }
      }
      const mesh = surfaceNets(f, nx, ny, nz);
      const nv = mesh.pos.length / 3;
      if (nv < 30) return;
      const positions = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), extra = new Float32Array(nv * 4);
      const g = mesh.pos;
      const centroid = [0, 0, 0];
      let maxR = 0, outerCount = 0;
      for (let v = 0; v < nv; v++) {
        const x = g[v * 3], y = g[v * 3 + 1], z = g[v * 3 + 2];
        const px = lo[0] + x * voxel, py = lo[1] + y * voxel, pz = lo[2] + z * voxel;
        positions[v * 3] = px; positions[v * 3 + 1] = py; positions[v * 3 + 2] = pz;
        centroid[0] += px; centroid[1] += py; centroid[2] += pz;
        let gx = trilinear(f, nx, ny, nz, x + 0.8, y, z) - trilinear(f, nx, ny, nz, x - 0.8, y, z);
        let gy = trilinear(f, nx, ny, nz, x, y + 0.8, z) - trilinear(f, nx, ny, nz, x, y - 0.8, z);
        let gz = trilinear(f, nx, ny, nz, x, y, z + 0.8) - trilinear(f, nx, ny, nz, x, y, z - 0.8);
        const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
        normals[v * 3] = gx; normals[v * 3 + 1] = gy; normals[v * 3 + 2] = gz;
        let occ = 0, w = 0;
        for (const [d, k] of [[0.018, 0.45], [0.045, 0.35], [0.095, 0.2]]) {
          const s = trilinear(f, nx, ny, nz, x + (gx * d) / voxel, y + (gy * d) / voxel, z + (gz * d) / voxel);
          occ += k * clamp(1 - s / d, 0, 1); w += k;
        }
        extra[v * 4] = clamp(1 - (occ / w) * 1.25, 0, 1);
        extra[v * 4 + 1] = trilinear(cell, nx, ny, nz, x, y, z);
        if (Math.hypot(px, py, pz) > 0.985) outerCount++;
      }
      centroid[0] /= nv; centroid[1] /= nv; centroid[2] /= nv;
      for (let v = 0; v < nv; v++) maxR = Math.max(maxR, Math.hypot(positions[v * 3] - centroid[0], positions[v * 3 + 1] - centroid[1], positions[v * 3 + 2] - centroid[2]));
      const geo = { positions, normals, uvs: new Float32Array(nv * 2), extra, indices: new Uint32Array(mesh.idx) };
      const gpu = G.upload(glu, geo);
      this.meshes.push(gpu);
      // coarse proxy for the shadow passes
      const sx = ((nx - 1) >> 1) + 1, sy = ((ny - 1) >> 1) + 1, sz = ((nz - 1) >> 1) + 1;
      const f2 = new Float32Array(sx * sy * sz);
      for (let z = 0; z < sz; z++) for (let y = 0; y < sy; y++) for (let x = 0; x < sx; x++) {
        const border = x === 0 || y === 0 || z === 0 || x === sx - 1 || y === sy - 1 || z === sz - 1;
        const val = f[Math.min(nx - 1, x * 2) + nx * (Math.min(ny - 1, y * 2) + ny * Math.min(nz - 1, z * 2))] + 0.002;
        f2[x + sx * (y + sy * z)] = border ? Math.max(val, 0.002) : val;
      }
      const low = surfaceNets(f2, sx, sy, sz);
      let proxy = gpu;
      if (low.pos.length > 90) {
        const lp = new Float32Array(low.pos.length);
        for (let v = 0; v < low.pos.length; v++) lp[v] = lo[v % 3] + low.pos[v] * voxel * 2;
        proxy = this.ctx.glu.mesh({ attributes: [{ loc: 0, data: lp, size: 3 }], indices: new Uint32Array(low.idx) });
        this.meshes.push(proxy);
      }
      this.fragments.push({ index: i, seed: this.seeds[i], mesh: gpu, proxy, centroid, radius: maxR, volume: box.n, crust: outerCount / nv, triangles: mesh.idx.length / 3 });
    }

    /** displacement and tumble of every fragment (computed once, animated in fragmentTransform) */
    motionSetup() {
      const rng = rngCreate((this.spec.noiseSeed ^ 0x6d0f) >>> 0);
      const I = this.impact;
      const maxVol = Math.max(...this.fragments.map((f) => f.volume), 1);
      const camDir = v3.fromAzEl(this.spec.camera.yaw, this.spec.camera.pitch);
      const camRight = v3.normalize(v3.cross(v3.scale(camDir, -1), [0, 1, 0]));
      const camUp = v3.cross(camRight, v3.scale(camDir, -1));
      const roll = rng.range(-0.55, 0.55);
      const cleaveAxis = v3.normalize(v3.add(v3.add(v3.scale(camRight, Math.cos(roll)), v3.scale(camUp, Math.sin(roll))), v3.scale(camDir, rng.range(-0.15, 0.15))));
      this.cleaveAxis = cleaveAxis;
      // some fields are stretched along an axis: the same explosion seen from a different symmetry
      const shear = clamp(this.spec.shatter.shear ?? 0, 0, 1);
      const spreadAxis = v3.normalize(v3.add(v3.scale(camRight, Math.cos(roll + 1.1)), v3.scale(camUp, Math.sin(roll + 1.1))));
      for (const f of this.fragments) {
        const c = f.centroid;
        const cd = v3.normalize(c);
        const prox = clamp(v3.dot(cd, I) * 0.5 + 0.5, 0, 1);
        const small = 1 - Math.sqrt(f.volume / maxVol);
        const asym = this.spec.shatter.asymmetry ?? 0.8;
        let d = f.seed.interior ? rng.range(0.04, 0.34) + 0.25 * prox * prox
          : (0.1 + asym * (0.95 * Math.pow(prox, 2.2) + 0.55 * small * prox) + rng.range(0, 0.4)) * rng.range(0.72, 1.3) + (rng.chance(0.14) ? rng.range(0.35, 0.9) : 0);
        let dir = v3.normalize(v3.add(v3.add(cd, v3.scale(rng.unitVector(), 0.26)), v3.scale(I, 0.22 * asym * prox)));
        if (f.seed.slab) { d = rng.range(0.3, 0.58); dir = cd; }
        // keep a window toward the default viewpoint so the exposed core stays visible (a few small pieces may cross it)
        const facing = v3.dot(cd, camDir);
        const heavy = f.volume > maxVol * 0.2;
        if (facing > 0.66 && (heavy || rng.chance(0.7))) {
          const side = v3.normalize(v3.sub(cd, v3.scale(camDir, facing)));
          dir = v3.normalize(v3.add(dir, v3.scale(side, (facing - 0.66) * rng.range(1.3, heavy ? 3.6 : 2.4))));
          d += (facing - 0.66) * rng.range(0.2, 1.7);
        }
        const pattern = this.spec.shatter.pattern || 'burst';
        let tumbleScale = 1;
        if (pattern === 'cleave') {
          // two hemispheres drifting apart across the view, the core blazing in the gap
          const side = v3.dot(cd, cleaveAxis) >= 0 ? 1 : -1;
          const k = Math.abs(v3.dot(cd, cleaveAxis));
          dir = v3.normalize(v3.add(v3.add(v3.scale(cleaveAxis, side * 1.0), v3.scale(cd, f.seed.interior ? 0.6 : 0.28)), v3.scale(rng.unitVector(), 0.12 + 0.3 * small)));
          d = (f.seed.interior ? rng.range(0.1, 0.5) : 0.42 + 0.12 * (1 - k) + 0.35 * small + rng.range(0, 0.16)) * (rng.chance(0.08) ? 1.7 : 1);
          tumbleScale = 0.45;
        } else if (pattern === 'jet') {
          const j = Math.pow(clamp(v3.dot(cd, I) * 0.62 + 0.38, 0, 1), 3);
          d = d * 0.6 + j * rng.range(0.6, 1.9) * (0.5 + small);
          dir = v3.normalize(v3.add(dir, v3.scale(I, j * 1.1)));
        }
        if (shear > 0.001) {
          const along = v3.dot(dir, spreadAxis);
          dir = v3.normalize(v3.add(dir, v3.scale(spreadAxis, along * shear * 1.5)));
          d *= 1.0 + 0.5 * Math.abs(along) * shear;
        }
        f.dir = dir;
        f.dist = d;
        f.axis = rng.unitVector();
        f.angle = rng.range(-1, 1) * (0.14 + 0.5 * prox * prox + 0.45 * small * prox) * (f.seed.interior ? 1.8 : 1) * tumbleScale;
        if (f.seed.slab) {
          // tip the slab so its old surface turns toward the viewer
          const a = v3.cross(cd, camDir);
          if (v3.len(a) > 1e-3) { f.axis = v3.normalize(a); f.angle = rng.range(0.28, 0.5); }
        }
        f.spin = rng.range(-1, 1) * (0.0025 + 0.01 * small);
        f.drift = 0.0012 * (0.4 + d);
        f.rnd = rng.next();
      }
    }

    fragmentTransform(f, t) {
      const s = this.spec.shatter;
      const E = s.expansion ?? 1;
      const dist = f.dist * E + f.drift * 500 * (1 - Math.exp(-t / 500));
      const angle = f.angle * Math.min(1.5, 0.25 + 0.75 * E) + f.spin * (s.tumble ?? 1) * t;
      const rot = m3.axisAngle(f.axis, angle);
      const origin = v3.add(f.centroid, v3.scale(f.dir, dist));
      return { rot, origin };
    }

    finishAssets() {
      const { glu } = this.ctx;
      if (this.sdfTex) { this.sdfTex.forEach((t) => t.dispose()); this.sdfTex = null; }
      this.motionSetup();
      const rng = rngCreate((this.spec.noiseSeed ^ 0x2ac7) >>> 0);
      // molten core
      const ico = Kit.icosphere(this.qid === 'low' ? 5 : 6);
      this.coreMesh = glu.mesh({ attributes: [{ loc: 0, data: ico.positions, size: 3 }], indices: ico.indices });
      this.meshes.push(this.coreMesh);
      const crng = rngCreate((this.spec.noiseSeed ^ 0x3c2fa1) >>> 0);
      this.coreSeed = [crng.range(0, 5), crng.range(0, 5), crng.range(0, 5)];
      this.buildStrands(rng.fork('strands'));
      this.buildArcs(rng.fork('arcs'));
      this.sprites = new Kit.Sprites(this.ctx, 3200);
      this.buildShards(rng.fork('shards'));
      this.buildEmbers(rng.fork('embers'));
      const size = Math.min(this.qid === 'low' ? 256 : this.qid === 'ultra' ? 1024 : this.qid === 'max' ? 3072 : 512, glu.maxCubeSize);
      this.coreShadow = glu.textureCube({ size, format: 'r16f' });
      this.textures.push(this.coreShadow);
      this.coreDepth = glu.depthBuffer(size, size);
      this.ready = true;
      this.needsRedraw = true;
    }

    buildStrands(rng) {
      const { glu } = this.ctx;
      const verts = [], idx = [];
      const NU = 144, NV = 22;
      for (let j = 0; j <= NU; j++) for (let i = 0; i <= NV; i++) verts.push(j / NU, i / NV, 0);
      for (let j = 0; j < NU; j++) for (let i = 0; i < NV; i++) {
        const a = j * (NV + 1) + i, b = a + 1, c = a + NV + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      this.strandMesh = glu.mesh({ attributes: [{ loc: 0, data: new Float32Array(verts), size: 3 }], indices: new Uint32Array(idx) });
      this.meshes.push(this.strandMesh);
      // connect the core to nearby large fragments, preferring those away from the viewer
      const candidates = this.fragments.filter((f) => !f.seed.interior).sort((a, b) => b.volume / (0.3 + b.dist) - a.volume / (0.3 + a.dist));
      this.strands = [];
      const used = [];
      for (const f of candidates) {
        if (this.strands.length >= 8) break;
        const d = v3.normalize(f.centroid);
        if (used.some((u) => v3.dot(u, d) > 0.8)) continue;
        used.push(d);
        const start = v3.normalize(v3.add(d, v3.scale(rng.unitVector(), 0.35)));
        this.strands.push({
          f, start, anchor: v3.scale(d, 0.66), bend: rng.unitVector(), bend2: rng.unitVector(),
          r0: rng.range(0.035, 0.062), rMid: rng.range(0.011, 0.022), r1: rng.range(0.016, 0.036), seed: rng.next() * 5,
        });
      }
      // free tongues flung toward the strike side
      for (let i = 0; i < 4; i++) {
        const start = v3.normalize(v3.add(this.impact, v3.scale(rng.unitVector(), 0.9)));
        const end = v3.scale(v3.normalize(v3.add(start, v3.scale(rng.unitVector(), 0.5))), rng.range(0.9, 1.45));
        this.strands.push({ f: null, start, end, bend: rng.unitVector(), bend2: rng.unitVector(), r0: rng.range(0.025, 0.045), rMid: rng.range(0.008, 0.016), r1: 0.002, seed: rng.next() * 5 });
      }
    }

    /** forked discharges between the core and the wounded side: a few precomputed jagged variants per arc */
    buildArcs(rng) {
      const I = this.impact;
      const jag = (a, b, amp, depth, out) => {
        if (depth === 0) { out.push(b); return; }
        const m = v3.add(v3.lerp(a, b, rng.range(0.4, 0.6)), v3.scale(rng.unitVector(), amp));
        jag(a, m, amp * 0.55, depth - 1, out);
        jag(m, b, amp * 0.55, depth - 1, out);
      };
      this.arcs = [];
      for (let k = 0; k < 7; k++) {
        const d0 = v3.normalize(v3.add(I, v3.scale(rng.unitVector(), 0.7)));
        const start = v3.scale(d0, CORE_R * 1.02);
        const end = v3.scale(v3.normalize(v3.add(I, v3.scale(rng.unitVector(), 0.75))), rng.range(0.95, 2.1));
        const variants = [];
        for (let v = 0; v < 4; v++) {
          const main = [start];
          jag(start, end, v3.len(v3.sub(end, start)) * 0.17, 6, main);
          const forks = [];
          for (let f = 0; f < 3; f++) {
            const from = main[rng.int(10, main.length - 10)];
            const to = v3.add(from, v3.add(v3.scale(rng.unitVector(), rng.range(0.12, 0.35)), v3.scale(I, 0.1)));
            const br = [from];
            jag(from, to, v3.len(v3.sub(to, from)) * 0.22, 4, br);
            forks.push(br);
          }
          variants.push({ main, forks });
        }
        this.arcs.push({ variants, phase: rng.next(), rate: rng.range(5, 9) });
      }
    }

    drawArcs(frame) {
      const s = this.spec.shatter;
      if (!(s.plasma > 0.01)) return;
      const sp = this.sprites;
      sp.clear();
      const t = frame.time;
      const col = s.plasmaColor;
      const E = 0.75 + 0.25 * (s.expansion ?? 1);
      this.arcs.forEach((arc, k) => {
        const tick = Math.floor(t * arc.rate + arc.phase * 13);
        const hash = ((Math.sin(tick * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
        // roughly two thirds of the arcs are alight at any instant
        if (t > 0 && hash < 0.34) return;
        const v = arc.variants[((tick % 4) + 4) % 4];
        const power = clamp(s.plasma, 0, 2) * (0.55 + 0.75 * (t > 0 ? hash : (arc.phase)));
        const scale = (p) => v3.scale(p, v3.len(p) > 0.5 ? E : 1);
        const near = clamp((v3.len(frame.camera.pos) - 0.4) / 5, 0.22, 1);
        const line = (pts, width, gain) => {
          const w = width * near;
          for (let i = 0; i < pts.length - 1; i++) {
            const a = scale(pts[i]), b = scale(pts[i + 1]);
            const f0 = 1 - (i / pts.length) * 0.65, f1 = 1 - ((i + 1) / pts.length) * 0.65;
            sp.add(a, w * f0, v3.scale([col[0] + 0.35, col[1] + 0.35, col[2] + 0.35], gain * f0 * power), 1, 1, b, clamp(f1 / f0, 0, 0.99));
            sp.add(a, w * f0 * 4.5, v3.scale(col, gain * 0.12 * f0 * power), 1, 1, b, clamp(f1 / f0, 0, 0.99));
          }
        };
        line(v.main, 0.0046, 3.4);
        for (const fk of v.forks) line(fk, 0.0026, 1.8);
        sp.add(scale(v.main[0]), 0.11 * near, v3.scale(col, 0.9 * power * near), 1, 0);
      });
      sp.draw(frame, this.msaa.dist);
    }

    strandPoints(st, t) {
      const s = this.spec.shatter;
      const p0 = v3.scale(st.start, CORE_R * 0.78);       // rooted well inside the core: the open end never shows
      let p3;
      if (st.f) {
        const { rot, origin } = this.fragmentTransform(st.f, t);
        p3 = v3.add(origin, m3.apply(rot, v3.sub(st.anchor, st.f.centroid)));
      } else p3 = v3.scale(st.end, 0.7 + 0.3 * (s.expansion ?? 1));
      const len = v3.len(v3.sub(p3, p0));
      const p1 = v3.add(v3.scale(st.start, CORE_R + len * 0.4), v3.scale(st.bend, len * 0.18));
      const p2 = v3.add(v3.lerp(p0, p3, 0.72), v3.scale(st.bend2, len * 0.22));
      return { p0, p1, p2, p3 };
    }

    buildShards(rng) {
      const { glu } = this.ctx;
      const I = this.impact;
      // angular base shapes
      const shapes = [];
      for (let k = 0; k < 6; k++) {
        const srng = rng.fork('shape' + k);
        const planes = [];
        for (let i = 0; i < 9; i++) planes.push({ n: srng.unitVector(), o: srng.range(0.45, 0.9) });
        const lods = [2, 1].map((sub) => {
          const ico = Kit.icosphere(sub);
          const pos = new Float32Array(ico.positions.length);
          const jr = rngCreate((k * 977 + sub * 13 + 5) >>> 0);
          for (let v = 0; v < pos.length; v += 3) {
            const d = [ico.positions[v], ico.positions[v + 1], ico.positions[v + 2]];
            let r = 1.15;
            for (const p of planes) { const c = v3.dot(d, p.n); if (c > 0.15) r = Math.min(r, p.o / c); }
            r *= 1 + (jr.next() - 0.5) * 0.08 + 0.13 * Math.sin(d[0] * 5.1 + k) * Math.sin(d[1] * 4.3 + 2 * k) * Math.sin(d[2] * 4.7 + 3 * k) + 0.06 * Math.sin(d[0] * 11 + d[1] * 9 + k) * Math.sin(d[2] * 10 - d[0] * 7);
            pos[v] = d[0] * r; pos[v + 1] = d[1] * r; pos[v + 2] = d[2] * r;
          }
          const geo = G.computeNormals({ positions: pos, indices: ico.indices });
          return { positions: pos, normals: geo.normals, indices: ico.indices };
        });
        shapes.push(lods);
      }
      const total = this.qid === 'low' ? 4000 : this.qid === 'medium' ? 7000 : this.qid === 'ultra' ? 20000 : this.qid === 'max' ? 40000 : 11000;
      const streams = [];
      for (let i = 0; i < 46; i++) {
        const biased = rng.chance(0.6);
        const d = biased ? v3.normalize(v3.add(I, v3.scale(rng.unitVector(), rng.range(0.35, 1.1)))) : rng.unitVector();
        streams.push({ d, spread: rng.range(0.04, 0.26), r: rng.range(1.05, 2.1) + (biased ? 0.35 : 0), speed: rng.range(0.001, 0.006) });
      }
      const buckets = Array.from({ length: 12 }, () => []);
      const camDir = v3.fromAzEl(this.spec.camera.yaw, this.spec.camera.pitch);
      const camPos = v3.scale(camDir, this.spec.camera.distance);
      const budget = Math.round(total * 1.5);
      for (let n = 0; n < budget; n++) {
        const u = rng.next();
        let a, d4w = 0, type = 0;
        let size = Math.min(0.12, 0.0065 * Math.pow(Math.max(1e-5, rng.next()), -0.43));
        let radius;
        if (u < 0.06) {              // the ejecta plume blasted out along the strike axis
          const d = v3.normalize(v3.add(I, v3.scale([rng.gauss(), rng.gauss(), rng.gauss()], 0.2 + 0.2 * rng.next())));
          radius = 1.5 + 2.4 * Math.pow(rng.next(), 1.3);
          a = [d[0], d[1], d[2], radius];
          d4w = rng.range(0.003, 0.009);
          size = Math.min(0.1, size * (1.0 + 1.2 * rng.next() * rng.next()));
        } else if (u < 0.46) {       // streams on the shock shell
          const st = rng.pick(streams);
          const d = v3.normalize(v3.add(st.d, v3.scale([rng.gauss(), rng.gauss(), rng.gauss()], st.spread * 0.6)));
          radius = Math.max(0.62, st.r + rng.gauss(0, 0.28) - size * 2);
          a = [d[0], d[1], d[2], radius];
          d4w = st.speed * rng.range(0.6, 1.5);
        } else if (u < 0.62) {       // fine rubble between the fragments
          const d = v3.normalize(v3.add(rng.unitVector(), v3.scale(I, 0.35)));
          radius = rng.range(0.56, 1.7);
          a = [d[0], d[1], d[2], radius];
          d4w = rng.range(0.0003, 0.002);
          size *= 0.8;
        } else {                     // the spreading ring
          type = 1;
          let rr = 2.45 + rng.gauss(0, 0.5);
          if (rng.chance(0.2)) rr = rng.range(1.65, 4.1);
          rr = clamp(rr, 1.6, 4.2);
          const clumpy = rng.chance(0.55);
          let th = rng.range(0, Math.PI * 2);
          if (clumpy) th = Math.round(th * 2.2) / 2.2 + rng.gauss(0, 0.16) + rr * 0.9;
          radius = rr;
          a = [th, (-0.016 / Math.pow(rr / 2.5, 1.5)), rr, rng.gauss(0, 0.03 + 0.025 * (rr - 1.6))];
          size = Math.min(0.05, size * 0.65);
        }
        // temperature: hot close to the core and in the fresh ejecta, mostly dark far out
        const heatBias = Math.exp(-(radius - 0.6) * 1.15);
        const hotRoll = rng.next();
        let T = hotRoll < 0.28 * heatBias + 0.03 ? rng.range(1850, 3100) : hotRoll < 0.75 * heatBias + 0.16 ? rng.range(1250, 1850) : rng.range(500, 1150);
        if (type === 0 && radius < 1.15) T = Math.max(T, rng.range(1500, 2400));
        if (type === 1 && a[2] > 2.6) T *= 0.82;
        // keep large pieces away from the default camera
        if (type === 1) {
          const p = m3.apply(this.ringBasis, [Math.cos(a[0]) * a[2], a[3], Math.sin(a[0]) * a[2]]);
          if (v3.dot(v3.normalize(p), camDir) > 0.72) size = Math.min(size, 0.017);
        }
        if (type === 0) {
          const p = v3.scale([a[0], a[1], a[2]], radius);
          const dc = v3.len(v3.sub(p, camPos));
          if (dc < 1.6 + size * 18) continue;
          const facing = v3.dot([a[0], a[1], a[2]], camDir);
          if (facing > 0.8 && size > 0.018) size = 0.01 + (size - 0.018) * 0.15;
        }
        const axis = rng.unitVector();
        const big = size > 0.022 ? 0 : 1;
        const shape = rng.int(0, 5);
        const st = [rng.range(0.8, 1.35), rng.range(0.45, 0.95), rng.range(0.7, 1.1)];
        buckets[big * 6 + shape].push([
          a[0], a[1], a[2], a[3],
          axis[0], axis[1], axis[2], rng.range(-1, 1) * (0.03 + 0.012 / (size * 8 + 0.1)),
          size, T, type, rng.range(0, 6.28),
          st[0], st[1], st[2], d4w,
        ]);
      }
      this.shards = [];
      for (let b = 0; b < 12; b++) {
        const list = buckets[b];
        if (!list.length) continue;
        const data = new Float32Array(list.length * 16);
        list.forEach((row, i) => data.set(row, i * 16));
        const big = b < 6 ? 0 : 1, shape = b % 6;
        const geo = shapes[shape][big];
        const mesh = glu.mesh({
          attributes: [
            { loc: 0, data: geo.positions, size: 3 }, { loc: 1, data: geo.normals, size: 3 },
            { loc: 4, data: data, size: 4, stride: 64, offset: 0, divisor: 1 },
          ],
          indices: geo.indices,
        });
        // the remaining instance attributes live in the same buffer as location 4
        const gl = this.ctx.gl;
        gl.bindVertexArray(mesh.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffers[2]);
        for (const [loc, offset] of [[5, 16], [6, 32], [7, 48]]) {
          gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 64, offset); gl.vertexAttribDivisor(loc, 1);
        }
        gl.bindVertexArray(null);
        this.meshes.push(mesh);
        this.shards.push({ mesh, count: list.length });
      }
    }

    buildEmbers(rng) {
      const { glu } = this.ctx;
      const count = this.qid === 'low' ? 2500 : this.qid === 'medium' ? 4500 : this.qid === 'ultra' ? 12000 : this.qid === 'max' ? 24000 : 7000;
      const data = new Float32Array(count * 8);
      const I = this.impact;
      const jets = [];
      for (let i = 0; i < 26; i++) jets.push({ d: rng.chance(0.6) ? v3.normalize(v3.add(I, v3.scale(rng.unitVector(), rng.range(0.3, 1.0)))) : rng.unitVector(), s: rng.range(0.03, 0.2) });
      for (let i = 0; i < count; i++) {
        let d;
        if (rng.chance(0.75)) { const j = rng.pick(jets); d = v3.normalize(v3.add(j.d, v3.scale([rng.gauss(), rng.gauss(), rng.gauss()], j.s * 0.6))); }
        else d = rng.unitVector();
        const span = 0.25 + 2.3 * Math.pow(rng.next(), 1.6);
        data.set([d[0], d[1], d[2], span, rng.range(0.012, 0.05) / (0.5 + span), rng.next(), rng.range(0.0024, 0.0068) * (rng.chance(0.04) ? 2.2 : 1), rng.next()], i * 8);
      }
      const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
      this.emberMesh = glu.mesh({ attributes: [{ loc: 0, data: quad, size: 2 }, { loc: 4, data, size: 4, stride: 32, offset: 0, divisor: 1 }], count: 6 });
      const gl = this.ctx.gl;
      gl.bindVertexArray(this.emberMesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.emberMesh.buffers[1]);
      gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(5, 1);
      gl.bindVertexArray(null);
      this.meshes.push(this.emberMesh);
      this.emberCount = count;
    }

    // ---- per frame ----------------------------------------------------------------------------------------------
    ensureTargets(frame) {
      const q = frame.quality;
      const w = frame.width, h = frame.height;
      const samples = Kit.qualitySamples(q);
      const scale = q.id === 'low' ? 0.33 : q.id === 'medium' ? 0.38 : q.id === 'ultra' ? 0.5 : q.id === 'max' ? 1.0 : 0.4;
      if (!this.msaa || this.msaa.width !== w || this.msaa.height !== h || this.msaaWant !== samples) {
        this.msaa?.dispose(); this.vol?.dispose(); this.volSmooth?.dispose();
        this.msaa = new Kit.MsaaTarget(this.ctx, w, h, samples);
        this.msaaWant = samples;
        const half = { width: Math.max(1, Math.ceil(w * scale)), height: Math.max(1, Math.ceil(h * scale)), format: 'rgba16f' };
        this.vol = this.ctx.glu.texture2D(half);
        this.volSmooth = this.ctx.glu.texture2D(half);
      }
      const sm = Math.min(q.id === 'low' ? 1024 : q.id === 'ultra' ? 4096 : q.id === 'max' ? 8192 : 2048, this.ctx.glu.maxTextureSize);
      if (!this.shadow || this.shadow.size !== sm) { this.shadow?.dispose(); this.shadow = new Kit.ShadowMap(this.ctx, sm); this.shadowKey = ''; }
    }

    coreLook() {
      const s = this.spec.shatter;
      const T = s.coreTemperature;
      const tintV = s.glowTint || [1, 1, 1, 0];
      let chroma = C.blackbody(Math.max(1700, T * 0.72));
      chroma = [chroma[0] * 1.0, chroma[1] * 0.95, chroma[2] * 0.9];
      const l = C.luma(chroma) * 1.2;
      chroma = C.mix(chroma, [tintV[0] * l, tintV[1] * l, tintV[2] * l], tintV[3] * 0.8);
      return { color: chroma, intensity: s.coreIntensity * clamp((T / 4300) ** 1.2, 0.45, 1.8), T: Math.min(T, 5600), tint: tintV };
    }

    /**
     * Shadow maps are rebuilt completely whenever the scene is edited or time jumps; while animating (fragments move
     * very slowly) one cube face or the sun map is refreshed per frame.
     */
    renderShadows(frame, transforms) {
      const { gl, glu } = this.ctx;
      const P = this.programs;
      const s = this.spec.shatter;
      const key = [s.expansion, s.tumble, ...frame.sunDir.map((v) => v.toFixed(5)), this.shadow.size].join('|');
      const full = key !== this.shadowKey || Math.abs(frame.time - this.shadowTime) > 0.5;
      if (!full && frame.time === this.shadowTime) return;
      this.shadowKey = key;
      this.shadowTime = frame.time;
      this.shadowCursor = full ? 0 : (this.shadowCursor + 1) % 7;
      const faces = full ? [0, 1, 2, 3, 4, 5] : this.shadowCursor < 6 ? [this.shadowCursor] : [];
      const sunToo = full || this.shadowCursor === 6;
      // distance seen from the core, per cube face
      const dirs = [[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
      const proj = m4.perspective(Math.PI / 2, 1, 0.08, 14);
      for (const face of faces) {
        glu.framebuffer([this.coreShadow], { face, depth: this.coreDepth });
        glu.resetState();
        gl.clearBufferfv(gl.COLOR, 0, [60, 0, 0, 1]);
        gl.depthMask(true);
        gl.clearBufferfv(gl.DEPTH, 0, [1]);
        glu.depth(true, true);
        const [fwd, up] = dirs[face];
        const vp = m4.mul(proj, m4.lookAt([0, 0, 0], fwd, up));
        P.fragCube.use().set(frame.uniforms).set({ uShadowMatrix: vp });
        const axis = face >> 1, sign = face & 1 ? -1 : 1;
        for (const { f, rot, origin } of transforms) {
          const major = origin[axis] * sign;
          const o1 = Math.abs(origin[(axis + 1) % 3]), o2 = Math.abs(origin[(axis + 2) % 3]);
          const pad = f.radius * 1.42;
          if (major < -f.radius || o1 - major > pad || o2 - major > pad) continue;
          P.fragCube.set({ uRot: rot, uOrigin: origin, uPivot: f.centroid });
          f.proxy.draw();
        }
      }
      if (!sunToo) { glu.resetState(); return; }
      // sun shadow map
      this.shadowMatrix = this.shadow.matrix(frame.sunDir, [0, 0, 0], 3.2, 6);
      this.shadow.begin();
      P.fragSun.use().set(frame.uniforms).set({ uShadowMatrix: this.shadowMatrix });
      for (const { f, rot, origin } of transforms) { P.fragSun.set({ uRot: rot, uOrigin: origin, uPivot: f.centroid }); f.proxy.draw(); }
      this.shadow.end();
      glu.resetState();
    }

    renderOpaque(frame, transforms) {
      const { gl, glu } = this.ctx;
      const P = this.programs;
      const s = this.spec.shatter;
      const t = frame.time;
      const msaa = this.msaa;
      msaa.bind();
      msaa.clear();
      glu.depth(true, true);
      const core = this.coreLook();
      const planes = Kit.frustum(frame.camera.viewProj);
      const shadowU = { uShadow: this.shadow, uShadowMatrix: this.shadowMatrix, uShadowParams: [1 / this.shadow.size, 0.0012] };
      const coreU = { uCoreShadow: this.coreShadow, uCoreColor: core.color, uCoreI: core.intensity };
      const ambient = v3.add(v3.scale(core.color, 0.012 * core.intensity), [0.003, 0.0035, 0.005]);
      // core
      const tintV = core.tint;
      const rockTint = [tintV[0], tintV[1], tintV[2], tintV[3] * 0.22];
      // eye adaptation: close to the molten core its radiance is compressed so the convection stays readable
      const adapt = 0.42 + 0.58 * smooth(1.2, 5.0, v3.len(frame.camera.pos));
      this.adapt = adapt;
      P.core.use().set(frame.uniforms).set({ uNoise3: this.noise.handle, uRadius: CORE_R, uTemp: core.T, uCoreI: s.coreIntensity,
        uGlowTint: tintV, uAdapt: adapt, uCoreSeed: this.coreSeed, uCoreTurb: clamp(s.coreTurb ?? 1, 0, 2) });
      this.coreMesh.draw();
      // fragments
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
      const atmo = { terran: 1, ocean: 1, ice: 0.7, desert: 0.5, volcanic: 0.25, barren: 0 }[s.crust] ?? 0.5;
      const atmoColor = s.crust === 'desert' ? [0.55, 0.35, 0.2] : s.crust === 'volcanic' ? [0.4, 0.2, 0.12] : [0.18, 0.4, 0.95];
      P.frag.use().set(frame.uniforms).set(shadowU).set(coreU).set({
        uCrust: this.crust.albedo, uAux: this.crust.aux, uDetailA: this.detail.regolith, uDetailB: this.detail.fracture, uNoise3: this.noise.handle,
        uCooling: s.cooling, uCities: s.cities > 0.01 ? 1 : 0, uAtmo: atmo, uAtmoColor: atmoColor, uAmbient: ambient, uHeat: clamp(0.55 + 0.45 * s.coreIntensity, 0, 2) * (0.5 + 0.5 * adapt), uGlowTint: rockTint,
      });
      let tris = 0, drawn = 0;
      const cp = frame.camera.pos;
      const dist2 = (o) => (o[0] - cp[0]) ** 2 + (o[1] - cp[1]) ** 2 + (o[2] - cp[2]) ** 2;
      const ordered = transforms.slice().sort((a, b) => dist2(a.origin) - dist2(b.origin));
      for (const { f, rot, origin } of ordered) {
        if (!Kit.visible(planes, origin[0], origin[1], origin[2], f.radius * 1.02)) continue;
        P.frag.set({ uRot: rot, uOrigin: origin, uPivot: f.centroid, uFragSeed: f.rnd * 7.0 });
        f.mesh.draw();
        tris += f.triangles; drawn++;
      }
      gl.disable(gl.CULL_FACE);
      // molten strands
      P.strand.use().set(frame.uniforms).set({ uNoise3: this.noise.handle, uTemp: core.T, uCoreI: s.coreIntensity, uGlowTint: tintV, uAdapt: adapt });
      for (const st of this.strands) {
        const { p0, p1, p2, p3 } = this.strandPoints(st, t);
        P.strand.set({ uP0: p0, uP1: p1, uP2: p2, uP3: p3, uRad: [st.r0, st.rMid, st.r1, st.seed] });
        this.strandMesh.draw();
      }
      // shards
      const amount = clamp(s.debris ?? 1, 0, 1.5) / 1.5;
      if (amount > 0) {
        gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
        P.shard.use().set(frame.uniforms).set(shadowU).set(coreU).set({
          uNoise3: this.noise.handle, uRingBasis: this.ringBasis, uExpansion: s.expansion, uTumble: s.tumble, uRingScale: 1, uHeat: clamp(0.6 + 0.4 * s.coreIntensity, 0, 2), uAmbient: ambient, uGlowTint: rockTint,
        });
        for (const sh of this.shards) {
          const n = Math.round(sh.count * amount);
          if (n > 0) sh.mesh.draw(n);
        }
        gl.disable(gl.CULL_FACE);
      }
      this.stats = { fragments: drawn, triangles: Math.round(tris) };
      // embers: additive light
      if ((s.embers ?? 1) > 0) {
        glu.depth(true, false);
        glu.blend('additive');
        P.ember.use().set(frame.uniforms).set({ uRingBasis: this.ringBasis, uExpansion: s.expansion, uAmount: clamp(s.embers, 0, 1) * (1 + Math.max(0, s.embers - 1)), uGlowTint: [tintV[0], tintV[1], tintV[2], tintV[3] * 0.6] });
        this.emberMesh.draw(this.emberCount);
      }
      glu.resetState();
      msaa.resolve();
    }

    renderVolume(frame) {
      const { glu } = this.ctx;
      const s = this.spec.shatter;
      const core = this.coreLook();
      glu.framebuffer([this.vol]);
      glu.resetState();
      const q = frame.quality;
      const steps = Math.round(clamp(q.marchSteps * 0.42, 20, 144));
      this.programs.vol.use().set(frame.uniforms).set({
        uDist: this.msaa.dist, uNoise3: this.noise.handle, uCoreShadow: this.coreShadow, uCoreColor: core.color, uCoreI: core.intensity, uTemp: core.T,
        uFull: [frame.width, frame.height], uHalf: [this.vol.width, this.vol.height], uDustColor: s.dustColor, uPlasmaColor: s.plasmaColor,
        uImpact: this.impact, uRingBasis: this.ringBasis, uMedium: [s.dust, s.plasma, s.expansion, s.ring], uSteps: steps, uAdapt: this.adapt ?? 1,
        uGlowTint: [core.tint[0], core.tint[1], core.tint[2], core.tint[3] * 0.7],
      });
      glu.drawFullscreen();
    }

    // ---- instance contract ----------------------------------------------------------------------------------------
    get progress() { return this.ready ? 1 : Math.min(0.98, this.stepsDone / Math.max(1, this.stepsTotal)); }
    isReady() { return this.ready; }
    isComplete() { return this.ready; }
    update() {}
    render(frame) {
      if (!this.ready) return;
      const { glu } = this.ctx;
      this.ensureTargets(frame);
      const transforms = this.fragments.map((f) => ({ f, ...this.fragmentTransform(f, frame.time) }));
      this.renderShadows(frame, transforms);
      this.renderOpaque(frame, transforms);
      this.renderVolume(frame);
      const vol = frame.accumIndex === 0 ? Kit.filterVolume(this.ctx, this.programs.volFilter, this.msaa, this.vol, this.volSmooth) : this.vol;
      frame.bindTarget();
      glu.resetState();
      Kit.composite(this.ctx, this.programs.composite, this.msaa, vol);
      glu.resetState();
      this.drawArcs(frame);
      glu.resetState();
      this.coreFlare(frame);
    }

    /** lens flare of the exposed core (the post stage handles occlusion); the star keeps it while it is in view */
    coreFlare(frame) {
      const cam = frame.camera;
      const sz = v3.dot(frame.sunDir, cam.forward);
      const onScreen = sz > 0.3 && Math.abs(v3.dot(frame.sunDir, cam.up) / (sz * cam.tanHalfFov)) < 1.15 && Math.abs(v3.dot(frame.sunDir, cam.right) / (sz * cam.tanHalfFov * cam.aspect)) < 1.15;
      if (onScreen && frame.spec.star.visible !== false) return;
      const dist = v3.len(cam.pos);
      if (dist < 1.4) { frame.flareSource = null; return; }
      const core = this.coreLook();
      const radiance = v3.scale(core.color, 3.0 * this.spec.shatter.coreIntensity);
      frame.flareSource = { direction: v3.scale(cam.pos, -1 / dist), angularRadius: Math.asin(Math.min(0.9, (CORE_R * 0.8) / dist)), color: core.color, radiance, intensity: 0.22 * this.spec.shatter.coreIntensity, size: 0.006 };
    }

    cameraDefaults() {
      const c = this.spec.camera;
      return { distance: c.distance, yaw: c.yaw, pitch: c.pitch, fov: c.fov, minDistance: c.minDistance, maxDistance: c.maxDistance, surfaceRadius: c.surfaceRadius, target: [0, 0, 0], far: 600 };
    }

    onSpecChange(spec, paths) {
      const live = /^(shatter\.(expansion|tumble|coreIntensity|coreTemperature|cooling|dust|debris|embers|ring|plasma|plasmaColor|dustColor)$|display\.|star\.|sky\.|camera\.)/;
      if (!paths.length || !paths.every((p) => live.test(p))) return false;
      this.spec = spec;
      this.needsRedraw = true;
      return true;
    }

    controls() {
      return [
        { path: 'shatter.expansion', label: 'Expansion', group: 'Cataclysm', min: 0.3, max: 1.8, step: 0.02 },
        { path: 'shatter.tumble', label: 'Tumbling', group: 'Cataclysm', min: 0, max: 3, step: 0.1 },
        { path: 'shatter.debris', label: 'Shard density', group: 'Cataclysm', min: 0, max: 1.5, step: 0.05 },
        { path: 'shatter.ring', label: 'Debris ring', group: 'Cataclysm', min: 0, max: 2, step: 0.05 },
        { path: 'shatter.fragments', label: 'Fragments', group: 'Cataclysm', min: 12, max: 44, step: 1 },
        { path: 'shatter.coreIntensity', label: 'Core brightness', group: 'Core', min: 0.2, max: 2.5, step: 0.05 },
        { path: 'shatter.coreTemperature', label: 'Core temperature (K)', group: 'Core', min: 2600, max: 6500, step: 50 },
        { path: 'shatter.cooling', label: 'Surface cooling', group: 'Core', min: 0, max: 1, step: 0.02 },
        { path: 'shatter.dust', label: 'Dust and gas', group: 'Atmospherics', min: 0, max: 2.5, step: 0.05 },
        { path: 'shatter.dustColor', label: 'Dust colour', group: 'Atmospherics', type: 'color' },
        { path: 'shatter.embers', label: 'Embers', group: 'Atmospherics', min: 0, max: 2, step: 0.05 },
        { path: 'shatter.plasma', label: 'Weapon plasma', group: 'Atmospherics', min: 0, max: 2, step: 0.05 },
        { path: 'shatter.plasmaColor', label: 'Plasma colour', group: 'Atmospherics', type: 'color' },
      ];
    }

    getMaps() {
      if (!this.ready) return [];
      return [
        { name: 'former_surface_albedo', texture: this.crust.albedo, kind: 'color' },
        { name: 'former_surface_aux', texture: this.crust.aux, kind: 'data' },
      ];
    }

    dispose() {
      this.disposed = true;
      this.ctx.queue.clear(this);
      this.msaa?.dispose(); this.vol?.dispose(); this.volSmooth?.dispose(); this.shadow?.dispose();
      this.noise?.dispose(); this.detail?.dispose(); this.sprites?.dispose();
      this.sdfTex?.forEach((t) => t.dispose());
      for (const t of this.textures) t.dispose();
      this.coreDepth?.dispose();
      for (const m of this.meshes) m.dispose();
      this.textures = []; this.meshes = []; this.fragments = [];
      this.ready = false;
    }
  }

  WS.registerFamily('shattered', {
    async create(ctx, spec) {
      const inst = new ShatteredWorld(ctx, spec);
      await inst.init();
      return inst;
    },
  });
})();
