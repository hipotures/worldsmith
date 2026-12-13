// THE CRESCENT — a phased sanctuary ('crescent' family).
//
// A dark world that only partly exists: a lattice of hexagonal plates dissolving into a hollow, luminous interior,
// lit from behind so that one razor-thin crescent burns on its limb. Cradling it, an immense crescent-shaped
// sanctuary: a terraced keel, curved habitat arcs, a choir of needle spires, a reliquary with a suspended heart,
// horns that dissolve into the phase, a ghost echo, resonant choir rings, aurora ribbons and drifting motes.
//
// Rendering: everything is drawn into a private 4x multisampled HDR buffer (premultiplied colour, alpha = coverage)
// so the thin architecture stays razor sharp while animating, then resolved and composited over the sky.
//   0. sun shadow map of the sanctuary (only when the sun moves)
//   1. opaque architecture (keel + arcs + bridges, instanced spires, lifting hex plates, heart)
//   2. the half-phased world, ray traced: solid pass (writes depth), then translucent + atmosphere pass
//   3. additive light: ghost echo, choir rings, heart ripples, aurora ribbons, motes, beacons
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m3, m4, clamp, lerp, DEG } = WS.core.math;
  const C = WS.core.color;
  const Geo = WS.core.geometry;
  const TAU = Math.PI * 2;

  // ===============================================================================================================
  // palettes (authored in sRGB, converted to linear)
  // ===============================================================================================================
  const PALETTES = {
    aurora: { label: 'Aurora', teal: '#3ef0d0', violet: '#7c52ff', ivory: '#f1e8d6', warm: '#ffcd92', deep: '#140b32', crustA: '#0b0a15', crustB: '#2c2844', atmoA: '#86efe4', atmoB: '#7446ff' },
    orchid: { label: 'Orchid', teal: '#74dcff', violet: '#b14cff', ivory: '#f5e5ea', warm: '#ffae90', deep: '#1c0828', crustA: '#110913', crustB: '#37223d', atmoA: '#dba4ff', atmoB: '#8a35ff' },
    moonlit: { label: 'Moonlit', teal: '#a4ddff', violet: '#6d6cff', ivory: '#f3f1ec', warm: '#ffd9a8', deep: '#0a0e24', crustA: '#0a0c13', crustB: '#262d3e', atmoA: '#cde4ff', atmoB: '#5556ff' },
    abyssal: { label: 'Abyssal', teal: '#16d6c0', violet: '#4038d4', ivory: '#e8dac0', warm: '#ff9b48', deep: '#03121d', crustA: '#050b10', crustB: '#16272e', atmoA: '#5ce6ff', atmoB: '#3844c4' },
    verdant: { label: 'Verdigris', teal: '#68ffad', violet: '#6c48de', ivory: '#eee6cd', warm: '#ffcf86', deep: '#071a15', crustA: '#07100d', crustB: '#1d2e27', atmoA: '#a4ffd4', atmoB: '#5a45c6' },
    amber: { label: 'Amber sanctuary', teal: '#86cfc2', violet: '#a4685a', ivory: '#f4e6cc', warm: '#f0c078', deep: '#241408', crustA: '#0e0906', crustB: '#33241a', atmoA: '#e6c894', atmoB: '#b47846' },
    rose: { label: 'Deep rose', teal: '#c890b0', violet: '#8a4d78', ivory: '#f2dce4', warm: '#eaa884', deep: '#1a0a16', crustA: '#120812', crustB: '#33202f', atmoA: '#e2a4c4', atmoB: '#7a3e70' },
  };

  // One habitat hue family per variant (no rainbow districts).
  const DISTRICT_HUE = { aurora: 'teal', orchid: 'violet', moonlit: 'ivory', amber: 'warm', rose: 'violet', abyssal: 'teal', verdant: 'teal' };

  // ===============================================================================================================
  // GLSL chunks
  // ===============================================================================================================
  WS.glsl.crCommon = `
#include "frame"
#include "common"
#include "hash"
uniform vec3 uTeal, uViolet, uIvory, uWarm, uDeep;
uniform mat3 uStructRot, uStructInv;
uniform vec3 uHeartPos;      // world
uniform vec3 uCorePos;       // world: light spilling out of the phased interior
uniform vec3 uFillDir;       // world: soft nebula key light
uniform vec3 uUpDir;         // composition up (world)
uniform vec2 uPatch;         // habitat patch scale / coverage (art-directed per variant)
uniform vec3 uDistrict;      // one habitat hue family per variant
uniform float uLights, uShimmer, uHeartI, uCoreI;
uniform uint uSeed;
// soft shadow cast by the world (radius 1) toward the star
float crPlanetShadow(vec3 p) {
  float t = -dot(p, uSunDir);
  if (t <= 0.0) return 1.0;
  float d = length(p + uSunDir * t);
  return smoothstep(0.986, 1.022, d);
}
// thin-film interference tint
vec3 crFilm(float x) { return mix(vec3(0.84), 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.31, 0.64) + x)), 0.2); }
// what polished ivory reflects: the nebula and the star
vec3 crEnv(vec3 r) {
  float u = dot(r, uUpDir);
  float f = max(dot(r, uFillDir), 0.0);
  vec3 c = mix(uViolet * 0.026, uTeal * 0.016, saturate(u * 0.5 + 0.5)) + uDeep * 0.12 + mix(uViolet, uTeal, 0.35) * f * f * f * 0.07;
  float s = max(dot(r, uSunDir), 0.0);
  c += uSunColor * (pow(s, 30.0) * 0.14 + pow(s, 400.0) * 1.6);
  return c;
}
`;

  // Goldberg (hexagonal) tiling of the unit sphere from an icosahedron subdivided N times
  WS.glsl.crHex = `
#include "hash"
#define CR_PHI 1.618033988749895
// edge: 0 on a cell border, 1 at the cell centre (units of the cell inradius); crHexVert: 0 at a cell corner
float crHexVert;
void crIcoHex(vec3 n, float N, out vec3 center, out float edge, out float id) {
  vec3 s = mix(vec3(-1.0), vec3(1.0), step(vec3(0.0), n));
  vec3 a = abs(n);
  float d0 = a.x + a.y + a.z;
  float d1 = a.x / CR_PHI + a.z * CR_PHI;
  float d2 = a.y * CR_PHI + a.z / CR_PHI;
  float d3 = a.x * CR_PHI + a.y / CR_PHI;
  vec3 v0, v1, v2;
  if (d0 >= d1 && d0 >= d2 && d0 >= d3) { v0 = vec3(0.0, 1.0, CR_PHI); v1 = vec3(1.0, CR_PHI, 0.0); v2 = vec3(CR_PHI, 0.0, 1.0); }
  else if (d1 >= d2 && d1 >= d3) { v0 = vec3(0.0, 1.0, CR_PHI); v1 = vec3(0.0, -1.0, CR_PHI); v2 = vec3(CR_PHI, 0.0, 1.0); }
  else if (d2 >= d3) { v0 = vec3(1.0, CR_PHI, 0.0); v1 = vec3(-1.0, CR_PHI, 0.0); v2 = vec3(0.0, 1.0, CR_PHI); }
  else { v0 = vec3(CR_PHI, 0.0, 1.0); v1 = vec3(CR_PHI, 0.0, -1.0); v2 = vec3(1.0, CR_PHI, 0.0); }
  v0 *= s; v1 *= s; v2 *= s;
  vec3 w = vec3(dot(n, cross(v1, v2)), dot(n, cross(v2, v0)), dot(n, cross(v0, v1)));
  w /= (w.x + w.y + w.z);
  vec3 x = w * N, f = floor(x), r = x - f;
  vec3 A, B, C;
  if (r.x + r.y + r.z < 1.5) { A = f + vec3(1.0, 0.0, 0.0); B = f + vec3(0.0, 1.0, 0.0); C = f + vec3(0.0, 0.0, 1.0); }
  else { A = f + vec3(0.0, 1.0, 1.0); B = f + vec3(1.0, 0.0, 1.0); C = f + vec3(1.0, 1.0, 0.0); }
  float da = dot(x - A, x - A), db = dot(x - B, x - B), dc = dot(x - C, x - C);
  vec3 best = A; float m0 = da, m1 = min(db, dc);
  if (db < m0) { best = B; m0 = db; m1 = min(da, dc); }
  if (dc < m0) { best = C; m0 = dc; m1 = min(da, db); }
  edge = (m1 - m0) * 0.5;
  crHexVert = (max(da, max(db, dc)) - m0) * 0.5;
  vec3 P = (best.x * v0 + best.y * v1 + best.z * v2) / N;
  center = normalize(P);
  id = hash1(ivec3(floor(center * 512.0 + 0.37)), 4177u);
}
`;

  // which parts of the world are phased out (shared by the world shader and the lifting plates)
  WS.glsl.crPhase = `
uniform samplerCube uMapM;  // baked masks; r = warp of the phase front
uniform vec3 uPhaseAxis;    // world direction at the heart of the phased region
uniform float uPhaseT;      // threshold on the phase field
float crPhaseField(vec3 w, vec3 q) { return dot(w, uPhaseAxis) + textureLod(uMapM, q, 0.0).r - 0.5; }
// 1 = fully solid, 0 = gone
float crSolid(float s, float jitter) { return clamp((uPhaseT - s) / 0.2 + 0.5 + jitter, 0.0, 1.0); }
`;

  // sun shadow map of the sanctuary
  WS.glsl.crShadow = `
#include "dither"
uniform highp sampler2DShadow uShadowTex;
uniform mat4 uShadowMat;      // structure-local -> shadow clip space
uniform float uShadowTexel;
const vec2 CR_DISK[6] = vec2[6](vec2(-0.613, 0.617), vec2(0.170, -0.040), vec2(-0.299, -0.875), vec2(0.645, 0.493),
  vec2(-0.751, -0.178), vec2(0.521, -0.690));
float crSunVisibility(vec3 local, vec3 nl) {
  vec3 Ll = uStructInv * uSunDir;
  float graze = 1.0 - saturate(abs(dot(nl, Ll)));
  float side = dot(nl, Ll) < 0.0 ? -1.0 : 1.0;
  vec4 c = uShadowMat * vec4(local + nl * side * (0.003 + 0.008 * graze) + Ll * 0.002, 1.0);
  vec3 s = c.xyz / c.w * 0.5 + 0.5;
  if (any(lessThan(s.xy, vec2(0.0))) || any(greaterThan(s.xy, vec2(1.0))) || s.z > 1.0) return 1.0;
  float a = ign(gl_FragCoord.xy + float(uAccum) * 17.31) * 6.2831853;
  mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  float v = 0.0;
  for (int i = 0; i < 6; i++) v += texture(uShadowTex, vec3(s.xy + R * CR_DISK[i] * uShadowTexel * 1.8, s.z - 0.0005));
  return v / 6.0;
}
`;

  // crystalline dissolve of the horns (rhombic-dodecahedral lattice -> hexagonal cuts on surfaces)
  WS.glsl.crDissolve = `
uniform vec2 uDissolve;    // strength for the +horn and the -horn
vec4 crFcc(vec3 p) {
  vec3 q = floor(p + 0.5);
  if (mod(q.x + q.y + q.z, 2.0) > 0.5) {
    vec3 d = p - q, ad = abs(d);
    if (ad.x >= ad.y && ad.x >= ad.z) q.x += d.x > 0.0 ? 1.0 : -1.0;
    else if (ad.y >= ad.z) q.y += d.y > 0.0 ? 1.0 : -1.0;
    else q.z += d.z > 0.0 ? 1.0 : -1.0;
  }
  vec3 d = abs(p - q);
  float m = max(max(d.x + d.y, d.y + d.z), d.x + d.z);
  return vec4(q, (1.0 - m) * 0.7071);   // w: distance to the cell border
}
float crDissolveAmount(float u) {
  float a = u > 0.0 ? uDissolve.x : uDissolve.y;
  return a <= 0.001 ? 0.0 : smoothstep(1.0 - 0.52 * a, 1.03, abs(u));
}
// true when this point has phased out; glow lights the edges of the surviving cells
bool crDissolved(vec3 local, float u, float time, out float glow) {
  glow = 0.0;
  float amt = crDissolveAmount(u);
  if (amt <= 0.0) return false;
  vec4 c = crFcc(local * 44.0);
  float h = hash1(ivec3(c.xyz), 977u);
  h += 0.05 * sin(time * 0.6 + h * 57.0);
  float k = h - amt * 1.06 + 0.02;
  if (k < 0.0) return true;
  float near = 1.0 - smoothstep(0.0, 0.2, k);
  glow = near * (exp(-c.w * c.w * 160.0) + 0.06);
  return false;
}
`;

  // material shading of the architecture
  WS.glsl.crShade = `
#include "pbr"
float crBox(vec2 f, vec2 h, vec2 w) { vec2 c = clamp((h - abs(f)) / w + 0.5, 0.0, 1.0); return c.x * c.y; }
// anti-aliased seam lines every 'P' units, half width hw; returns coverage
float crSeam(float x, float P, float hw, float fw) {
  float d = abs(fract(x / P + 0.5) - 0.5) * P;
  float line = clamp((hw + 0.5 * fw - d) / max(fw, 1e-6), 0.0, 1.0) * min(1.0, 2.0 * hw / max(fw, 1e-6));
  return mix(line, 2.0 * hw / P, smoothstep(0.25, 0.6, fw / P));
}
// procedural lit windows; returns radiance
vec3 crWindows(vec2 uv, vec2 cell, float occ, uint seed) {
  vec2 g = uv / cell;
  vec2 fw = max(fwidth(g), vec2(1e-4));
  vec2 id = floor(g), f = g - id - 0.5;
  vec3 h = hash3(ivec3(ivec2(id), 7), seed);
  float district = hash1(ivec3(ivec2(floor(id / vec2(13.0, 2.0))), 3), seed ^ 91u);
  float o = clamp(occ * smoothstep(0.12, 0.62, district) * 1.7, 0.0, 1.0);
  float lit = step(1.0 - o, h.x) * (0.25 + 0.75 * h.y * h.y);
  vec2 sz = vec2(0.26, 0.34);
  float cov = crBox(f, sz, fw);
  float k = smoothstep(0.3, 0.8, max(fw.x, fw.y));
  // seen from afar the windows merge into uneven clusters of rooms, never into solid bars
  vec2 g2 = g / vec2(3.0, 1.0) + vec2(0.37, 0.0);
  vec2 f2 = fract(g2) - 0.5;
  float h2 = hash1(ivec3(ivec2(floor(g2)), 11), seed ^ 53u);
  float k2 = smoothstep(0.3, 0.8, max(fw.x / 3.0, fw.y));
  float cluster = step(0.42, h2) * (0.35 + 1.9 * h2 * h2) * crBox(f2, vec2(0.34, 0.4), fw / vec2(3.0, 1.0));
  float v = mix(cov * lit, 4.0 * sz.x * sz.y * o * 0.5 * mix(cluster * 2.2, 1.0, k2), k);
  float zone = hash1(ivec3(ivec2(floor(id / vec2(29.0, 3.0))), 5), seed ^ 17u);
  vec3 col = zone < 0.82 ? mix(uWarm, uIvory, 0.1 + 0.3 * h2) : (zone < 0.95 ? mix(uTeal, uIvory, 0.2) : uViolet * 1.2);
  return mix(col, uIvory, 0.25 * h.z * (1.0 - k)) * v;
}
// glowing thin line with travelling "song" pulses
float crSong(float u, float t, float seed) {
  float w = 0.5 + 0.5 * sin(u * 23.0 - t * 1.3 + seed * 6.0);
  float w2 = 0.5 + 0.5 * sin(u * 7.0 + t * 0.55 + seed * 11.0);
  return 0.35 + 0.65 * pow(w, 6.0) + 0.5 * pow(w2, 12.0);
}

vec3 crShadeStructure(vec3 local, vec3 nl, vec2 uv, vec4 ex, float hf, float variant) {
  float glow;
  crDissolved(local, ex.y, uTime, glow);   // the depth pre-pass has already removed the phased-out cells
  vec3 P = uStructRot * local;
  vec3 N = normalize(uStructRot * nl);
  vec3 V = normalize(uCamPos - P);
  if (dot(N, V) < -0.2) N = reflect(N, V);   // thin shells seen from behind
  int mat = int(ex.x + 0.5);
  vec2 fw = max(fwidth(uv), vec2(1e-6));
  uint sd = uSeed + uint(mat) * 131u;

  vec3 alb = uIvory * 0.5; float rough = 0.38, metal = 0.0, ao = 1.0;
  vec3 em = vec3(0.0);
  float segLen = ex.z, hv = hash1(ivec3(ivec2(floor(uv / vec2(0.045, 0.02))), mat), sd);

  if (mat == 0) {                       // ivory hull plating
    float seam = max(crSeam(uv.x, 0.052, 0.00045, fw.x), crSeam(uv.y, 0.019, 0.00035, fw.y));
    float fine = crSeam(uv.x + 0.013, 0.013, 0.00018, fw.x) * step(0.55, hv);
    float filig = crSeam(uv.y * 1.0 + 0.0042 * sin(uv.x * 190.0), 0.0095, 0.00022, max(fw.y, fw.x * 0.8)) * step(0.62, hv);
    alb = uIvory * (0.34 + 0.22 * hv) * (1.0 - 0.65 * seam - 0.3 * fine - 0.3 * filig);
    rough = 0.3 + 0.22 * hv;
    em += uTeal * filig * 0.05;
    vec2 bg = uv / vec2(0.115, 0.033) + vec2(0.0, 0.37);
    vec3 bh = hash3(ivec3(ivec2(floor(bg)), 3), sd ^ 41u);
    alb *= 0.82 + 0.34 * bh.x;
    rough = mix(rough, 0.14, step(0.8, bh.y));
    if (bh.z > 0.86) {
      vec2 bf = fract(bg) - 0.5, bw = max(fw / vec2(0.115, 0.033), vec2(1e-4));
      float inner = crBox(bf, vec2(0.36, 0.3), bw);
      float frame_ = max(crBox(bf, vec2(0.38, 0.33), bw) - inner, 0.0);
      alb = mix(alb, vec3(0.014, 0.018, 0.03), inner); rough = mix(rough, 0.1, inner);
      em += uTeal * frame_ * 0.5;
    }
    em += crWindows(uv, vec2(0.0062, 0.009), 0.07 * step(0.6, hv), sd) * 2.2;
  } else if (mat == 1) {                // recessed channel with a light seam
    alb = vec3(0.018, 0.016, 0.028); rough = 0.55;
    float mid = abs(uv.y - segLen * 0.5);
    float lw = 0.0009;
    float line = clamp((lw + 0.5 * fw.y - mid) / fw.y, 0.0, 1.0) * min(1.0, 2.0 * lw / fw.y);
    em += uTeal * line * crSong(uv.x, uTime, ex.w) * 1.3;
    em += uViolet * 0.02;
    ao = 0.35;
  } else if (mat == 2) {                // decks: engraved ivory
    vec2 g = uv / vec2(0.031, 0.031);
    float ring = crSeam(length(fract(g) - 0.5) * 0.031, 0.0085, 0.00025, max(fw.x, fw.y)) * step(0.7, hv);
    float seam = max(crSeam(uv.x, 0.031, 0.0004, fw.x), crSeam(uv.y, 0.012, 0.0003, fw.y));
    alb = uIvory * (0.3 + 0.16 * hv) * (1.0 - 0.55 * seam - 0.35 * ring);
    rough = 0.42;
    em += crWindows(uv + 0.5, vec2(0.0048, 0.0048), 0.09 * step(0.45, hv), sd) * 1.4;
    ao = 0.85;
  } else if (mat == 3) {                // terrace walls: rows of tall lit windows
    alb = uIvory * 0.14 + vec3(0.008); rough = 0.3;
    float rows = max(1.0, floor(segLen / 0.0085));
    float rh = segLen / rows;
    float pilaster = crSeam(uv.x, 0.026, 0.0011, fw.x);
    alb = mix(alb, uIvory * 0.55, pilaster);
    em += crWindows(uv, vec2(0.0046, max(rh, 0.0025)), 0.3, sd) * 3.8 * (1.0 - pilaster);
    float sill = crSeam(uv.y, max(rh, 0.0025), 0.0004, fw.y);
    alb = mix(alb, uIvory * 0.6, sill * 0.8);
    ao = 0.55;
  } else if (mat == 4) {                // terrace floors: gardens of soft lamps
    alb = mix(vec3(0.03, 0.05, 0.05), uIvory * 0.2, hv); rough = 0.6;
    vec2 g = uv / 0.0075; vec3 h = hash3(ivec3(ivec2(floor(g)), 1), sd ^ 5u);
    vec2 f = fract(g) - 0.5 - (h.xy - 0.5) * 0.4;
    float f2 = max(fw.x, fw.y) / 0.0075;
    float r = 0.1;
    float lamp = exp(-dot(f, f) / max(r * r, f2 * f2 * 0.3)) * (r * r) / max(r * r, f2 * f2 * 0.3);
    lamp = mix(lamp, 3.1416 * r * r, smoothstep(0.4, 0.9, f2));
    em += mix(uWarm, uTeal, step(0.7, h.z)) * lamp * step(0.55, h.x) * 3.0;
    ao = 0.42;
  } else if (mat == 5) {                // gilded trim
    alb = mix(uIvory, uWarm, 0.45) * 0.78; metal = 0.9; rough = 0.24 + 0.1 * hv;
    float mid = abs(uv.y - segLen * 0.5);
    float lw = 0.00045;
    float line = clamp((lw + 0.5 * fw.y - mid) / fw.y, 0.0, 1.0) * min(1.0, 2.0 * lw / fw.y);
    em += mix(uTeal, uIvory, 0.2) * line * crSong(uv.x * 0.7 + 1.7, uTime, ex.w) * 0.45;
  } else if (mat == 6) {                // spire shafts: lancet slits
    alb = uIvory * (0.24 + 0.16 * variant); rough = 0.26;
    float rib = crSeam(hf, 0.11, 0.004, fwidth(hf));
    alb *= 1.0 - 0.4 * rib;
    em += crWindows(uv, vec2(0.0034, 0.0095), 0.15 * (0.35 + variant), sd ^ uint(variant * 1000.0)) * 3.8;
    float mull = crSeam(uv.x, 0.0068, 0.00028, fw.x);
    alb *= 1.0 - 0.45 * mull;
    em += mix(uTeal, uViolet, variant) * crSeam(uv.x + 0.0034, 0.0204, 0.0002, fw.x) * crSong(hf * 3.0 + variant, uTime, ex.w) * 0.35 * step(0.6, variant);
    ao = mix(0.35, 1.0, smoothstep(0.0, 0.25, hf));
  } else if (mat == 7) {                // spire needles: pale metal with a glowing core
    alb = mix(uIvory, uTeal, 0.3) * 0.5; metal = 0.75; rough = 0.2;
    float tip = smoothstep(0.92, 1.0, hf);
    em += mix(uTeal, uIvory, 0.35) * tip * (0.8 + 0.6 * sin(uTime * 1.1 + variant * 40.0)) * 1.4;
    em += uTeal * crSeam(hf + variant, 0.07, 0.0025, fwidth(hf)) * 0.25 * variant;
  } else if (mat == 8) {                // habitat arc: staggered galleries with their own shadowing
    alb = uIvory * 0.34; rough = 0.3;
    float band = abs(uv.y - segLen * 0.5);
    float inBand = clamp((segLen * 0.32 + 0.5 * fw.y - band) / fw.y, 0.0, 1.0);
    alb = mix(alb, vec3(0.012, 0.014, 0.022), inBand);
    rough = mix(rough, 0.08, inBand);
    em += crWindows(vec2(uv.x, uv.y - segLen * 0.22), vec2(0.0055, max(segLen * 0.56, 0.003)), 0.42 * uPatch.y, sd) * 2.4 * inBand;
    // three terraces step down inside the gallery; each shades the one below and has its own rhythm of arches
    float tiers = 0.0;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float yc = segLen * (0.15 + 0.33 * fk);
      float w = max(segLen * 0.1, fw.y * 1.4);
      float deck = 1.0 - smoothstep(w * 0.55, w, abs(uv.y - yc));
      float arch = 0.4 + 0.6 * pow(abs(cos(uv.x * (150.0 + fk * 47.0) + fk * 1.9)), 6.0);
      float occ = clamp(0.3 + 0.5 * hash1(ivec3(ivec2(floor(uv.x / (0.009 * max(uPatch.x, 0.3)))), int(fk)), sd), 0.0, 1.0) * uPatch.y;
      float shade = mix(0.45, 1.0, smoothstep(-w, w, uv.y - (yc + w * 0.75)));
      tiers += deck * arch * occ * shade * (0.5 + 0.2 * fk);
    }
    em += mix(uDistrict, uIvory, 0.25) * tiers * 2.4 * inBand;
    float lw = 0.0004;
    float edge = abs(band - segLen * 0.37);
    em += uTeal * clamp((lw + 0.5 * fw.y - edge) / fw.y, 0.0, 1.0) * min(1.0, 2.0 * lw / fw.y) * 0.45 * crSong(uv.x, uTime, ex.w + 0.3);
  } else if (mat == 9) {                // habitat pods: layered terraces inside a glass dome (not flat dots)
    vec2 g = uv * vec2(38.0, 12.0) / max(uPatch.x, 0.25);
    float lat = max(crSeam(g.x, 1.0, 0.05, fwidth(g.x)), crSeam(g.y, 1.0, 0.06, fwidth(g.y)));
    alb = mix(vec3(0.02, 0.025, 0.035), uIvory * 0.55, lat); rough = mix(0.08, 0.35, lat);
    float h = hash1(ivec3(int(ex.w * 997.0), 3, 1), sd);
    vec3 c = mix(uDistrict, uIvory, 0.12 + 0.4 * h);
    float core = pow(saturate(dot(N, V)), 3.0);
    // concentric galleries of different heights, with a bright hub; galleries shadow the ones below
    vec2 cell = uv * vec2(26.0, 9.0) / max(uPatch.x, 0.25);
    vec2 fw2 = max(fwidth(cell), vec2(1e-4));
    vec2 id = floor(cell), f = fract(cell) - 0.5;
    float hs = hash1(ivec3(ivec2(id), 5), sd ^ 23u);
    f += (vec2(hs, fract(hs * 7.13)) - 0.5) * 0.22;
    float rr = length(f * vec2(1.0, 1.45));
    float fade = 1.0 - smoothstep(0.25, 0.75, max(fw2.x, fw2.y));
    float tier = 0.0;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float r0 = 0.1 + 0.1 * fk + 0.02 * hs;
      float ring = exp(-sqf((rr - r0) / max(0.018, fw2.x * 0.8)));
      float lit = step(0.55 - 0.22 * uPatch.y, hash1(ivec3(ivec2(id), int(fk) + 9), sd ^ 41u));
      float shade = mix(0.4, 1.0, smoothstep(-0.2, 0.3, f.y + 0.12 * fk));
      tier += ring * lit * shade * (1.0 - 0.18 * fk);
    }
    float hub = exp(-pow(rr / max(0.035, fw2.x), 2.0)) * step(0.3, hs);
    vec3 tc = mix(c, uIvory, 0.25 + 0.35 * hs);
    em += tc * ((1.0 - lat) * (0.01 + 0.05 * core) + (tier * 1.2 + hub * 0.8) * fade) * (0.45 + 0.8 * uPatch.y);
  } else {                              // bridges: running lights
    alb = uIvory * 0.4; rough = 0.35;
    float d = abs(fract(uv.x / 0.016) - 0.5) * 0.016;
    float r = 0.0009;
    float dot_ = clamp((r + 0.5 * fw.x - d) / fw.x, 0.0, 1.0) * min(1.0, 2.0 * r / fw.x);
    float run = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(uv.x * 60.0 - uTime * 2.2 + ex.w * 31.0), 6.0);
    em += uTeal * dot_ * run * 1.5;
  }

  float pShadow = crPlanetShadow(P);
  float vis = pShadow * crSunVisibility(local, nl);
  if (mat == 0 || mat == 2) {
    vec3 ph = hash3(ivec3(ivec2(floor(uv / vec2(0.052, 0.019))), mat), uSeed + 301u) - 0.5;
    N = normalize(N + (ph - N * dot(ph, N)) * 0.11 * (1.0 - smoothstep(0.3, 0.8, max(fw.x / 0.052, fw.y / 0.019))));
  }
  vec3 col = brdf(N, V, uSunDir, alb, rough, metal, uSunColor) * vis;
  // the nebula the sanctuary hides in: a broad key light from behind the viewer, and a hemispheric ambient
  vec3 keyCol = mix(uViolet, vec3(1.0, 0.95, 0.88), 0.7) * 0.5;
  col += brdf(N, V, uFillDir, alb, max(rough, 0.32), metal * 0.85, keyCol) * ao;
  float wrap = saturate(dot(N, uFillDir) * 0.5 + 0.5);
  vec3 amb = mix(uViolet * 0.05, uTeal * 0.028, saturate(dot(N, uUpDir) * 0.5 + 0.5)) + uDeep * 0.1 + uViolet * 0.04 * wrap * wrap;
  vec3 diffuseAlb = alb * (1.0 - metal) + alb * metal * 0.35;
  col += diffuseAlb * amb * ao;
  // light spilling from the hollow, phased interior of the world
  vec3 Lc = uCorePos - P; float dc = length(Lc); Lc /= dc;
  col += diffuseAlb * mix(uTeal, uViolet, 0.3) * uCoreI * saturate(dot(N, Lc) * 0.75 + 0.25) * 0.22 / (0.35 + dc * dc) * ao;
  // the heart of the reliquary
  vec3 Lh = uHeartPos - P; float dh = length(Lh); Lh /= dh;
  col += (diffuseAlb + 0.05) * uTeal * uHeartI * saturate(dot(N, Lh) * 0.7 + 0.3) * 0.012 / (0.008 + dh * dh);
  // reflections with a thin-film sheen
  float NoV = saturate(dot(N, V));
  vec3 f0 = mix(vec3(0.04), alb, metal);
  vec3 F = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow5(1.0 - NoV);
  vec3 film = mix(vec3(1.0), crFilm(NoV * 1.25 + 0.12 + dot(local, vec3(0.31, 0.17, 0.23))) * 1.7, 0.3);
  col += crEnv(reflect(-V, N)) * F * film * mix(0.35, 1.0, pShadow) * ao * (1.0 - rough * 0.6);
  // back light: grazing starlight wraps around silhouettes
  float back = saturate(-dot(V, uSunDir));
  col += uSunColor * film * pow(1.0 - NoV, 3.2) * back * back * 0.45 * pShadow * (1.0 - 0.5 * metal);
  col += em * uLights;
  col += mix(uTeal, uViolet, 0.35 + 0.3 * sin(local.x * 21.0)) * glow * 3.2 * uShimmer;
  return col;
}
`;

  // ===============================================================================================================
  // architecture shaders
  // ===============================================================================================================
  const STRUCT_VS = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aExtra;
uniform mat3 uStructRot;
uniform mat4 uViewProj;
invariant gl_Position;
out vec3 vLocal; out vec3 vNormal; out vec2 vUv; flat out vec4 vExtra;
void main() {
  vLocal = aPos; vNormal = aNor; vUv = aUv; vExtra = aExtra;
  gl_Position = uViewProj * vec4(uStructRot * aPos, 1.0);
}
`;

  const STRUCT_FS = `
#include "crCommon"
#include "crShadow"
#include "crDissolve"
#include "crShade"
in vec3 vLocal; in vec3 vNormal; in vec2 vUv; flat in vec4 vExtra;
layout(location = 0) out vec4 o;
void main() {
  o = vec4(crShadeStructure(vLocal, normalize(vNormal), vUv, vExtra, 1.0, 0.5), 1.0);
}
`;

  const SPIRE_COMMON_VS = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aExtra;
layout(location = 4) in vec4 iPos;    // xyz base, w height
layout(location = 5) in vec4 iAxis;   // xyz axis, w radius
layout(location = 6) in vec4 iData;   // x roll, y horn parameter, z seed, w variant
uniform mat3 uStructRot;
void spireTransform(out vec3 local, out vec3 nl, out vec3 axisPoint) {
  vec3 Y = iAxis.xyz;
  vec3 ref = abs(Y.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 X = normalize(cross(ref, Y)), Z = cross(X, Y);
  float c = cos(iData.x), s = sin(iData.x);
  vec3 X2 = X * c + Z * s, Z2 = Z * c - X * s;
  float bend = aExtra.y;                                   // curved sabres bow along X2
  axisPoint = iPos.xyz + (Y * aPos.y + X2 * bend * aPos.y * aPos.y) * iPos.w;
  local = axisPoint + X2 * aPos.x * iAxis.w + Z2 * aPos.z * iAxis.w;
  vec3 n = X2 * aNor.x / iAxis.w + Y * aNor.y / iPos.w + Z2 * aNor.z / iAxis.w;
  nl = normalize(n - Y * dot(n, X2) * 2.0 * bend * aPos.y);
}
`;

  const SPIRE_VS = SPIRE_COMMON_VS + `
invariant gl_Position;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTanHalfFov;
uniform vec2 uResolution;
out vec3 vLocal; out vec3 vNormal; out vec2 vUv; flat out vec4 vExtra; out float vH; flat out float vVariant;
void main() {
  vec3 local, nl, axisPoint; spireTransform(local, nl, axisPoint);
  // keep needles at least ~0.7 px wide so they never crawl
  vec3 off = local - axisPoint;
  float r = length(off);
  if (r > 1e-6) {
    float dist = length(uStructRot * axisPoint - uCamPos);
    float minR = 0.36 * dist * 2.0 * uTanHalfFov / uResolution.y;
    if (aPos.y < 0.999 && r < minR) local = axisPoint + off * (minR / r);
  }
  vLocal = local; vNormal = nl;
  vUv = vec2(aUv.x * 6.2831853 * iAxis.w, aUv.y * iPos.w);
  vExtra = vec4(aExtra.x, iData.y, 0.012, iData.z);
  vH = aPos.y; vVariant = iData.w;
  gl_Position = uViewProj * vec4(uStructRot * local, 1.0);
}
`;

  const SPIRE_FS = `
#include "crCommon"
#include "crShadow"
#include "crDissolve"
#include "crShade"
in vec3 vLocal; in vec3 vNormal; in vec2 vUv; flat in vec4 vExtra; in float vH; flat in float vVariant;
layout(location = 0) out vec4 o;
void main() {
  o = vec4(crShadeStructure(vLocal, normalize(vNormal), vUv, vExtra, vH, vVariant), 1.0);
}
`;

  // camera depth pre-pass: same vertex shaders as the colour passes, only the dissolve test per fragment
  const PRE_FS = `
#include "hash"
#include "crDissolve"
uniform float uTime;
in vec3 vLocal; flat in vec4 vExtra;
void main() { float g; if (crDissolved(vLocal, vExtra.y, uTime, g)) discard; }
`;

  const DEPTH_VS = `
layout(location = 0) in vec3 aPos;
layout(location = 3) in vec4 aExtra;
uniform mat4 uShadowMat;
out vec3 vLocal; flat out float vHorn;
void main() { vLocal = aPos; vHorn = aExtra.y; gl_Position = uShadowMat * vec4(aPos, 1.0); }
`;
  const DEPTH_SPIRE_VS = SPIRE_COMMON_VS + `
uniform mat4 uShadowMat;
out vec3 vLocal; flat out float vHorn;
void main() { vec3 local, nl, axisPoint; spireTransform(local, nl, axisPoint); vLocal = local; vHorn = iData.y; gl_Position = uShadowMat * vec4(local, 1.0); }
`;
  const DEPTH_FS = `
#include "hash"
#include "crDissolve"
in vec3 vLocal; flat in float vHorn;
void main() { float g; if (crDissolved(vLocal, vHorn, 0.0, g)) discard; }
`;

  // ghost echo: the sanctuary's out-of-phase double, drawn additively
  const ECHO_VS = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 3) in vec4 aExtra;
uniform mat3 uStructRot, uEcho;
uniform mat4 uViewProj;
out vec3 vLocal; out vec3 vNormal; out vec3 vWorld; flat out float vHorn;
void main() {
  vec3 p = uEcho * aPos;
  vLocal = aPos; vHorn = aExtra.y;
  vNormal = uStructRot * (uEcho * aNor);
  vWorld = uStructRot * p;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;
  const ECHO_FS = `
#include "crCommon"
#include "crDissolve"
uniform float uEchoI;
in vec3 vLocal; in vec3 vNormal; in vec3 vWorld; flat in float vHorn;
layout(location = 0) out vec4 o;
void main() {
  vec3 N = normalize(vNormal), V = normalize(uCamPos - vWorld);
  float fres = pow(1.0 - abs(dot(N, V)), 3.0);
  float horn = smoothstep(0.25, 0.95, abs(vHorn));
  vec4 c = crFcc(vLocal * 30.0);
  float fw = max(fwidth(c.w), 1e-4);
  float lattice = clamp((0.035 - c.w) / fw + 0.5, 0.0, 1.0) * min(1.0, 0.07 / fw);
  float h = hash1(ivec3(c.xyz), 5501u);
  float flick = smoothstep(0.35, 1.0, 0.5 + 0.5 * sin(uTime * 0.45 + h * 31.0 + dot(vLocal, vec3(5.0, 3.0, 2.0))));
  float fr = dot(vLocal, vec3(2.3, -1.7, 3.1)) * 150.0 - uTime * 1.6;
  float fringe = pow(0.5 + 0.5 * cos(fr), 10.0) * (1.0 - smoothstep(1.2, 2.8, fwidth(fr)));
  vec3 tint = mix(uTeal, uViolet, 0.5 + 0.5 * sin(dot(vLocal, vec3(3.0, 5.0, 7.0)) + dot(N, V) * 4.0));
  vec3 col = tint * (fres * 0.12 + lattice * flick * horn * 0.55 + fringe * horn * 0.08);
  o = vec4(col * uShimmer * uEchoI * (0.12 + horn), 0.0);
}
`;

  // ===============================================================================================================
  // static surface fields of the world, baked once into cube maps
  // ===============================================================================================================
  const BAKE_FS = `
#include "cube"
#include "noise"
uniform int uFace;
uniform float uFaceSize;
uniform uint uSeed;
uniform vec3 uCrustA, uCrustB, uIvory;
#ifdef BAKE_SURFACE
layout(location = 0) out vec4 oAlbedo;   // linear albedo (sRGB target), a = frost
layout(location = 1) out vec4 oNormal;   // object-space normal n * 0.5 + 0.5
layout(location = 2) out vec4 oDetail;   // song-line regions, broken lines, medium noise, large noise
layout(location = 3) out vec4 oLines;    // signed distances to fractures / web / hair cracks, settlement density
#else
layout(location = 0) out vec4 oMask;     // phase-front warp, fracture mask, web mask, line colour
layout(location = 1) out vec4 oWarp;     // domain warp of the nodal figures
#endif
void main() {
  vec3 q = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
#ifdef BAKE_SURFACE
  float n1 = fbm(q * 2.3 + 3.1, 5, 0.55, uSeed + 3u);
  float n2 = fbm(q * 10.5, 4, 0.55, uSeed + 7u);
  vec4 g1 = gnoised(q * 8.0, uSeed + 11u), g2 = gnoised(q * 23.0, uSeed + 12u);
  vec3 grad = g1.yzw * 8.0 * 0.011 + g2.yzw * 23.0 * 0.0042;
  grad -= q * dot(grad, q);
  float frost = smoothstep(0.08, 0.5, n2 * 0.9 + n1 * 0.55 + g2.x * 0.12);
  vec3 alb = mix(uCrustA, uCrustB, smoothstep(-0.3, 0.35, n1 + n2 * 0.6));
  alb = mix(alb, uIvory * 0.16, frost * 0.55);
  oAlbedo = vec4(alb, frost);
  oNormal = vec4(normalize(q - grad) * 0.5 + 0.5, 1.0);
  oDetail = vec4(fbm(q * 1.6 + 9.0, 3, 0.5, uSeed + 41u), gnoise(q * 8.0, uSeed + 35u), n2, n1) * 0.5 + 0.5;
  float vn = gnoise(q * 5.5 + 0.35 * noiseVec(q * 7.0, uSeed + 51u), uSeed + 53u) / 9.0;
  float web = gnoise(q * 12.0 + 0.6 * noiseVec(q * 9.0, uSeed + 45u), uSeed + 47u) / 17.0;
  float hair = gnoise(q * 31.0 + 0.4 * noiseVec(q * 23.0, uSeed + 57u), uSeed + 59u) / 50.0;
  oLines = vec4(vn / 0.02, web / 0.02, hair / 0.006, fbm(q * 5.0, 3, 0.55, uSeed + 67u)) * 0.5 + 0.5;
#else
  float warpP = 0.34 * fbm(q * 2.0 + 1.7, 3, 0.55, uSeed + 101u) + 0.08 * gnoise(q * 9.0, uSeed + 113u);
  oMask = vec4(warpP + 0.5, fbm(q * 3.0 + 2.0, 3, 0.5, uSeed + 55u) * 0.5 + 0.5,
    gnoise(q * 2.9 + 4.0, uSeed + 49u) * 0.5 + 0.5, gnoise(q * 2.7, uSeed + 43u) * 0.5 + 0.5);
  vec3 warp = 0.065 * noiseVec(q * 3.6, uSeed + 31u) + 0.016 * noiseVec(q * 15.0, uSeed + 33u);
  oWarp = vec4(warp * 5.0 + 0.5, 1.0);
#endif
}
`;

  // ===============================================================================================================
  // the half-phased world
  // ===============================================================================================================
  const PLANET_FS = `
#include "crCommon"
#include "noise"
#include "intersect"
#include "pbr"
#include "crShadow"
#include "crHex"
#include "crPhase"
uniform samplerCube uMapAlbedo, uMapNormal, uMapDetail, uMapLines, uMapWarp;
uniform float uMapSize;
uniform mat3 uPlanetRot, uPlanetInv, uCoreInv;
uniform float uHexN;
uniform vec3 uWaveDir[6];
uniform vec3 uVoice[3];
uniform vec3 uCradleDir;
uniform vec3 uCrustA, uCrustB, uAtmoA, uAtmoB;
uniform float uGlow;
layout(location = 0) out vec4 o;

#define H1 0.011
#define H2 0.036
float crHG(float mu, float g) { float g2 = g * g; return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5); }

// atmosphere along the view ray; hit: the ray ends on the surface at P, else P = closest approach
vec3 crAtmosphere(vec3 rd, bool hit, vec3 P, float dmin, float density, out float T) {
  float tau1, tau2;
  if (hit) {
    float mu = max(dot(-rd, P), 0.0);
    tau1 = H1 / (mu + sqrt(2.0 * H1 / PI)); tau2 = H2 / (mu + sqrt(2.0 * H2 / PI));
  } else {
    float b = max(dmin, 1.0);
    tau1 = sqrt(TAU * b * H1) * exp(-(b - 1.0) / H1); tau2 = sqrt(TAU * b * H2) * exp(-(b - 1.0) / H2);
  }
  tau1 *= density; tau2 *= density;
  float mus = dot(normalize(P), uSunDir);
  float lit1 = smoothstep(-0.12, 0.22, mus);
  float lit2 = smoothstep(-0.3, 0.3, mus);
  float c = dot(rd, uSunDir);
  float ph1 = 0.22 + 0.2 * crHG(c, 0.7);
  float ph2 = 0.35 + 0.25 * crHG(c, 0.45);
  vec3 s1 = mix(uAtmoA, uIvory, 0.25 * lit1) * (1.0 - exp(-tau1 * 5.0)) * lit1 * lit1 * ph1 * 0.85;
  vec3 s2 = uAtmoB * (1.0 - exp(-tau2 * 2.4)) * lit2 * ph2 * 0.26;
  T = exp(-(tau1 * 2.2 + tau2 * 0.5));
  return (s1 + s2) * uSunColor * uGlow;
}
// the razor-thin incandescent limb and the faint night airglow
vec3 crLimbLight(vec3 rd, vec3 P, float dmin, float pix, float density) {
  float mus = dot(normalize(P), uSunDir);
  float w = max(0.0022, pix * 0.75);
  float x = (dmin - 1.0018) / w;
  float rim = exp(-x * x) * (0.0022 / w);
  float lit = smoothstep(-0.08, 0.42, mus);
  float c = dot(rd, uSunDir);
  vec3 col = mix(uAtmoA, uIvory, 0.65) * uSunColor * rim * lit * lit * (0.35 + 0.42 * crHG(c, 0.62)) * 1.35;
  float w2 = max(0.0016, pix * 0.7);
  float a1 = (dmin - 1.0165) / w2, a2 = (dmin - 1.033) / (w2 * 1.6);
  float night = 1.0 - 0.6 * smoothstep(-0.3, 0.4, mus);
  col += (uTeal * exp(-a1 * a1) * 0.045 + uViolet * exp(-a2 * a2) * 0.02) * (0.0016 / w2) * night;
  return col * uGlow * mix(0.35, 1.0, density);
}

// standing waves of the Choir: nodal lines of a sum of plane waves (Chladni figures on a sphere)
float crNodal(vec3 q, float k, float ph, out float grad) {
  float f = 0.0; vec3 g = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float a = k * dot(q, uWaveDir[i]) + float(i) * 2.39996 + ph * ((i & 1) == 0 ? 1.0 : -1.0);
    f += cos(a); g -= sin(a) * k * uWaveDir[i];
  }
  g -= q * dot(g, q);
  grad = max(length(g), 0.35 * k);
  return f;
}
float crLine(float d, float w, float fp) { float ww = max(w, fp * 0.65); return exp(-d * d / (ww * ww)) * w / ww; }
float crLod(float fp) { return log2(max(fp * uMapSize * 0.5, 1.0)); }

// hex cell state at object point q: coverage of solid matter inside the pixel
float crCell(vec3 q, float fpE, out float sigma, out float edge, out float id, out float gap) {
  vec3 center;
  crIcoHex(q, uHexN, center, edge, id);
  float s = crPhaseField(uPlanetRot * center, center);
  sigma = crSolid(s, (id - 0.5) * 0.55);
  gap = (1.0 - sigma) * 1.12;
  if (sigma >= 0.999) return 1.0;
  if (sigma <= 0.001) return 0.0;
  return clamp((edge - gap) / max(fpE, 1e-4) + 0.5, 0.0, 1.0);
}

// the solid crust (returns radiance before atmosphere)
vec3 crCrust(vec3 p, vec3 q, vec3 rd, float fp, float sigma, float edge, float id, float gap, float fpE, float depthIn) {
  vec3 V = -rd;
  float lod = crLod(fp);
  vec4 A = textureLod(uMapAlbedo, q, lod);
  vec4 D = textureLod(uMapDetail, q, lod) * 2.0 - 1.0;
  vec3 nObj = textureLod(uMapNormal, q, lod).xyz * 2.0 - 1.0;
  // fine relief synthesised only where a pixel can resolve it
  float fade3 = 1.0 - smoothstep(0.2, 0.6, fp * 71.0), fade4 = 1.0 - smoothstep(0.2, 0.6, fp * 240.0);
  float g3x = 0.0, micro = 0.0;
  if (fade3 > 0.0) {
    vec4 g3 = gnoised(q * 71.0, uSeed + 13u);
    vec3 g = g3.yzw * 71.0 * 0.0012 * fade3; nObj -= g - q * dot(g, q); g3x = g3.x * fade3;
  }
  if (fade4 > 0.0) {
    vec4 g4 = gnoised(q * 240.0, uSeed + 14u);
    vec3 g = g4.yzw * 240.0 * 0.00042 * fade4; nObj -= g - q * dot(g, q); micro = g4.x * fade4;
  }
  vec3 N = normalize(uPlanetRot * nObj);
  float frost = A.a;
  vec3 alb = A.rgb * (0.82 + 0.36 * hash1(ivec3(int(id * 8191.0), 2, 3), uSeed));
  alb *= 1.0 + 0.6 * micro + 0.25 * g3x;
  float rough = mix(0.3, 0.62, frost);

  float NoLg = dot(p, uSunDir);
  float term = smoothstep(-0.03, 0.14, NoLg);
  float nearFront = exp(-max(-depthIn, 0.0) * 7.0);
  float shadow = term > 0.0 ? crSunVisibility(uStructInv * p, uStructInv * p) : 1.0;
  vec3 col = brdf(N, V, uSunDir, alb, rough, 0.0, uSunColor) * term * shadow;
  float wrapF = saturate(dot(N, uFillDir) * 0.55 + 0.45);
  col += alb * mix(uViolet, uIvory, 0.4) * wrapF * wrapF * (0.2 + 0.7 * nearFront * nearFront);
  col += alb * (uViolet * 0.03 + uDeep * 0.12) * (0.6 + 0.4 * max(dot(N, uUpDir), 0.0));
  // warm window light of the cradle washing over the facing hemisphere
  float cradle = pow(saturate(dot(N, uCradleDir) * 0.8 + 0.2), 3.0);
  col += (alb + 0.004) * (uWarm * 0.5 + uTeal * 0.5) * cradle * 0.055 * uLights;
  // grazing sheen on the glassy crust
  float NoV = saturate(dot(N, V));
  col += crEnv(reflect(-V, N)) * (0.03 + 0.5 * pow5(1.0 - NoV)) * (1.0 - frost) * 0.35;

  // crystalline flakes catching the nebula light
  float flakeFade = 1.0 - smoothstep(0.25, 0.7, fp * 420.0);
  if (flakeFade > 0.0) {
    vec3 fg = q * 420.0;
    vec3 hf3 = hash3(ivec3(floor(fg)), uSeed + 17u);
    vec3 Nf = normalize(N + (hf3 - 0.5) * 1.1);
    float glint = pow(max(dot(reflect(-V, Nf), uFillDir), 0.0), 60.0) + pow(max(dot(reflect(-V, Nf), uSunDir), 0.0), 60.0) * 3.0 * term;
    float fdisc = smoothstep(0.3, 0.12, length(fract(fg) - 0.5 - (hf3 - 0.5) * 0.4));
    col += mix(uIvory, uTeal, hf3.y) * glint * step(0.93, hf3.x) * fdisc * flakeFade * 0.7;
  }

  // song lines: nodal figures glowing through the crust, strongest at night and near the phase front
  float night = 1.0 - smoothstep(-0.12, 0.3, NoLg);
  vec4 M = textureLod(uMapM, q, 0.0) * 2.0 - 1.0;
  vec4 L = textureLod(uMapLines, q, 0.0) * 2.0 - 1.0;
  vec3 qw = normalize(q + (textureLod(uMapWarp, q, 0.0).xyz - 0.5) * 0.2);
  float gd1, gd2;
  float f1 = crNodal(qw, 13.0, uTime * 0.045, gd1);
  float f2 = crNodal(qw, 33.0, -uTime * 0.07, gd2);
  float broken = smoothstep(-0.2, 0.2, D.g);
  float l1 = crLine(abs(f1) / gd1, 0.0011, fp) * (0.25 + 0.75 * broken);
  float l2 = crLine(abs(f2) / gd2, 0.00045, fp) * (0.35 + 1.1 * (1.0 - broken));
  float region = smoothstep(-0.2, 0.35, D.r);
  float song = 0.55 + 0.45 * sin(dot(q, uWaveDir[0]) * 14.0 - uTime * 0.6);
  vec3 lineCol = mix(uDistrict, uIvory, 0.22);
  col += lineCol * (l1 * (0.45 + 0.85 * region) + l2 * (0.1 + 0.38 * region) * (0.4 + nearFront)) * song * (0.12 + 0.88 * night) * (0.8 + 1.2 * nearFront);
  // fracture veins: the crust cracks where the world loses its hold on reality
  float crack = crLine(abs(L.r) * 0.02, 0.0007, fp) * smoothstep(0.0, 0.45, M.g + nearFront * 0.5 - 0.05);
  col += mix(uViolet, uTeal, nearFront) * crack * (0.1 + 0.55 * nearFront) * night;
  if (fade3 > 0.0) col += uViolet * crLine(abs(L.b) * 0.006, 0.00016, fp) * nearFront * night * 0.45 * fade3;
  col += uViolet * exp(-max(-depthIn, 0.0) * 16.0) * 0.012 * night;
  // the fissure web: hair-fine channels threading the night side
  float webD = abs(L.g) * 0.02;
  float webMask = smoothstep(-0.05, 0.35, M.b);
  col += mix(uViolet, uTeal, webMask * 0.5) * crLine(webD, 0.0003, fp) * webMask * 0.16 * night;
  col += alb * mix(uTeal, uViolet, 0.35) * nearFront * nearFront * (0.22 + 0.2 * micro) * night * uCoreI;

  // hidden settlements: clustered districts with strongly varied structures and dark gaps; the lighting
  // follows the sphere (dimmer toward the limb and on the night side) and uses one hue family per variant.
  float cluster = smoothstep(0.0, 0.45, L.a + exp(-abs(f1) / gd1 * 60.0) * 0.2 - 0.06);
  vec3 qn = normalize(qw);
  vec2 duv = vec2(atan(qn.z, qn.x) * 0.15915494 + 0.5, asin(clamp(qn.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  vec2 dc = duv * vec2(58.0, 29.0) / max(uPatch.x, 0.4);
  vec2 di = floor(dc);
  vec3 dh = hash3(ivec3(ivec2(di), 13), uSeed + 61u);
  float district = step(0.52 - 0.16 * uPatch.y, dh.x) * cluster;
  vec2 bc = dc * 4.0;
  vec2 bi = floor(bc), bf = fract(bc) - 0.5;
  vec3 bh = hash3(ivec3(ivec2(bi), 17), uSeed + 71u);
  float rad = mix(0.045, 0.42, pow(bh.x, 2.6)) * (0.7 + 0.3 * dh.y);
  float footprint = 1.0 - smoothstep(rad * 0.75, rad + 0.035, length(bf));
  float lit = district * footprint * step(0.34 + 0.35 * bh.y, dh.y);
  float dayF = smoothstep(-0.18, 0.42, dot(N, uSunDir));
  float limb = smoothstep(0.0, 0.45, max(dot(N, V), 0.0));
  float shade = mix(0.3, 1.0, dayF) * mix(0.35, 1.0, limb);
  col += mix(uDistrict, uIvory, 0.12 + 0.45 * bh.z) * lit * 5.0 * (0.2 + 0.8 * night) * shade * uLights;

  // tile seams of the lattice, brighter where the world is about to phase out
  float seam = crLine(edge * 0.55 / uHexN, 0.00045, fp);
  col *= 1.0 - 0.35 * seam;
  col += mix(uTeal, uViolet, 0.35) * seam * (0.015 + 0.45 * exp(-max(-depthIn, 0.0) * 9.0)) * (0.35 + 0.65 * night);
  // etched inner hexagons, only visible up close
  float etch = abs(fract(edge * 3.0) - 0.5);
  float etchFade = 1.0 - smoothstep(0.08, 0.25, fpE * 3.0);
  col += uTeal * smoothstep(0.5 - fpE * 3.0 - 0.025, 0.5, etch) * etchFade * 0.025 * nearFront * (0.4 + 0.6 * night);
  // the glowing rim of a plate that is leaving
  if (sigma < 0.999) {
    float lw = fpE * 1.1 + 0.035;
    float rimG = exp(-pow2((edge - gap) / lw));
    col += mix(uTeal, uViolet, id) * rimG * (1.0 - sigma * 0.65) * (0.5 + 1.6 * id * id) * uShimmer;
    col += uViolet * (1.0 - sigma) * 0.04;
  }
  return col;
}

// everything seen through phased matter: lattice shells, the core, the far wall of the hollow world
vec4 crInterior(vec3 ro, vec3 rd, float t0, float t1, float fp) {
  vec3 acc = vec3(0.0); float T = 1.0;
  vec2 tc = raySphere(ro, rd, 0.34);
  bool core = tc.x < tc.y && tc.x > t0;
  // a finer scaffold just beneath the vanished crust
  vec2 tf = raySphere(ro, rd, 0.9);
  if (tf.x < tf.y && tf.x > t0) {
    vec3 s = normalize(ro + rd * tf.x), qs = uPlanetInv * s;
    vec3 center; float edge, id;
    float N2 = floor(uHexN * 1.7);
    crIcoHex(qs, N2, center, edge, id);
    float nv = abs(dot(s, rd)), fpS = fp / max(nv, 0.25);
    float region = smoothstep(0.0, 0.4, textureLod(uMapM, qs, 0.0).b * 2.0 - 0.9);
    float line = crLine(edge * 0.55 / N2, 0.0004, fpS);
    float node = crLine(crHexVert * 0.55 / N2, 0.0011, fpS) * step(0.8, id);
    acc += T * (uViolet * line * 0.16 + uTeal * node * 0.35) * region * uCoreI;
    T *= 1.0 - 0.18 * line * region;
  }
  vec2 ts = raySphere(ro, rd, 0.72);
  for (int k = 0; k < 2; k++) {
    float t = k == 0 ? ts.x : ts.y;
    if (ts.x > ts.y || t <= t0 || (k == 1 && core)) continue;
    vec3 s = normalize(ro + rd * t), qs = uCoreInv * s;
    vec3 center; float edge, id;
    crIcoHex(qs, 7.0, center, edge, id);
    float nv = abs(dot(s, rd));
    float fpS = fp / max(nv, 0.25);
    float line = crLine(edge * 0.55 / 7.0 * 0.72, 0.0012, fpS);
    float panel = step(0.82, id) * smoothstep(0.0, 0.15, edge - 0.12);
    float breath = 0.6 + 0.4 * sin(uTime * 0.5 + id * 17.0);
    acc += T * (mix(uTeal, uViolet, 0.55 + 0.4 * sin(id * 9.0)) * (line * 0.2 * breath + panel * 0.018 * breath) + uViolet * pow(1.0 - nv, 3.0) * 0.025) * uCoreI;
    T *= 1.0 - 0.18 * panel - 0.25 * line;
  }
  if (core) {
    vec3 c = normalize(ro + rd * tc.x), qc = uCoreInv * c;
    float gd; float f = crNodal(normalize(qc + (textureLod(uMapWarp, qc, 0.0).xyz - 0.5) * 0.24), 10.0, uTime * 0.12, gd);
    float vein = crLine(abs(f) / gd, 0.0036, fp * 2.8);
    float f2 = crNodal(qc, 27.0, -uTime * 0.16, gd);
    float vein2 = crLine(abs(f2) / gd, 0.0013, fp * 2.8);
    vec3 hc; float he, hid;
    crIcoHex(qc, 5.0, hc, he, hid);
    float hline = crLine(he * 0.55 / 5.0 * 0.34, 0.0016, fp * 2.8);
    float nv = saturate(dot(c, -rd));
    float swirl = textureLod(uMapDetail, normalize(qc.zxy + vec3(0.0, sin(uTime * 0.03) * 0.4, 0.0)), 0.0).a * 2.0 - 1.0;
    vec3 cc = mix(uViolet * 0.09, uTeal * 0.1, smoothstep(-0.2, 0.35, swirl)) * (0.3 + 1.3 * pow(1.0 - nv, 1.6));
    float pulse = 0.55 + 0.45 * sin(uTime * 0.7 + swirl * 9.0);
    cc += mix(uTeal, uIvory, 0.35) * (vein * 0.62 + vein2 * 0.2) * pulse * (0.45 + 0.55 * (1.0 - nv));
    cc += mix(uTeal, uViolet, 0.35 + 0.4 * sin(hid * 7.0)) * (hline * 0.2 + step(0.86, hid) * 0.035);
    cc += uTeal * pow(1.0 - nv, 5.0) * 0.5;
    acc += T * cc * uCoreI;
    T *= 0.04;
  }
  // light scattered in the hollow
  float tm = -dot(ro, rd);
  float D = sqrt(max(dot(ro, ro) - tm * tm, 0.0) + 0.045);
  float tEnd = core ? tc.x : t1;
  float I = max(atan((tEnd - tm) / D) - atan((t0 - tm) / D), 0.0) / D;
  acc += mix(uViolet, uTeal, 0.35) * I * 0.0065 * uCoreI;
  // the seed of the sanctuary: a hard point of light at the centre of the world
  float dr = length(cross(ro, rd));
  if (tm > t0) {
    float px = fp * 2.0;
    float w = max(0.012, px);
    acc += (uIvory * exp(-pow2(dr / w)) * 3.2 * (0.012 / w) + mix(uTeal, uIvory, 0.2) * exp(-dr / 0.055) * 0.28
      + uViolet * exp(-pow2((dr - 0.17 - 0.01 * sin(uTime * 0.8)) / max(0.0022, px))) * 0.14) * uCoreI;
  }
  if (!core) {
    vec3 p2 = ro + rd * t1, n2 = normalize(p2), q2 = uPlanetInv * n2;
    float sigma, edge, id, gap;
    float fpE = fp / max(abs(dot(n2, rd)), 0.2) / (0.55 / uHexN);
    float solid = crCell(q2, fpE, sigma, edge, id, gap);
    float gd; float f = crNodal(q2, 17.0, uTime * 0.05, gd);
    float vein = crLine(abs(f) / gd, 0.0022, fp * 1.8);
    vec3 inner = (uCrustB * 0.5 + uViolet * 0.01) * (0.4 + 2.0 * saturate(dot(n2, rd))) * 0.5
      + mix(uViolet, uTeal, smoothstep(-0.2, 0.3, textureLod(uMapM, q2.yzx, 0.0).a * 2.0 - 1.0)) * (vein * 0.22 + crLine(edge * 0.55 / uHexN, 0.0009, fp * 1.5) * 0.09) * uCoreI;
    acc += T * solid * inner;
    float lattice = crLine(edge * 0.55 / uHexN, 0.0007, fp * 1.6);
    acc += T * (1.0 - solid) * uViolet * lattice * 0.055;
    T *= (1.0 - solid * 0.97) * (1.0 - 0.1 * lattice);
    T *= 0.88;
  }
  return vec4(acc, 1.0 - T);
}

// the phased front surface: ghost lattice, interference fringes, then the interior
vec4 crPhased(vec3 ro, vec3 rd, vec3 p, vec3 q, float t0, float t1, float fp, float edge, float id, float vert, float depthIn) {
  float nv = abs(dot(p, rd));
  float fpS = fp / max(nv, 0.2);
  vec3 col = vec3(0.0);
  float fade = exp(-max(depthIn, 0.0) * 4.2);
  float flicker = 0.55 + 0.45 * sin(uTime * 0.9 + id * 43.0);
  // ghost lattice: broken struts, with a glint at each node
  float broken = smoothstep(-0.35, 0.05, (textureLod(uMapDetail, q.zxy, 0.0).b * 2.0 - 1.0) * 1.6 + 0.35 * fade);
  float strut = edge * 0.55 / uHexN;
  float lattice = (crLine(strut, 0.0003, fpS) * 1.5 + crLine(strut, 0.0012, fpS) * 0.3) * broken;
  col += mix(uTeal, uViolet, saturate(depthIn * 2.2)) * lattice * (0.4 * fade * flicker + 0.028);
  float joint = vert * 0.55 / uHexN;
  float node = crLine(joint, 0.0006, fpS) * 2.0 + crLine(joint, 0.0022, fpS) * 0.35;
  float nodeLit = smoothstep(-0.05, 0.25, textureLod(uMapDetail, q.yzx * 1.0, 0.0).g * 2.0 - 1.0);
  col += mix(uTeal, uIvory, 0.35) * node * (0.12 + 0.9 * nodeLit * flicker) * (0.1 + 0.8 * fade);
  // interference fringes between the voices of the choir
  float a = acos(clamp(dot(p, uVoice[0]), -1.0, 1.0)), b = acos(clamp(dot(p, uVoice[1]), -1.0, 1.0)), c = acos(clamp(dot(p, uVoice[2]), -1.0, 1.0));
  float psi1 = (a - b) * 190.0 - uTime * 0.8, psi2 = c * 240.0 - uTime * 1.3;
  float aaF1 = 1.0 - smoothstep(0.9, 2.2, 190.0 * 2.0 * fpS), aaF2 = 1.0 - smoothstep(0.9, 2.2, 240.0 * fpS);
  float fr1 = pow(0.5 + 0.5 * cos(psi1), 14.0) * 1.4 * aaF1 + 0.2 * (1.0 - aaF1);
  float fr2 = pow(0.5 + 0.5 * cos(psi2), 22.0) * 1.3 * aaF2 + 0.09 * (1.0 - aaF2);
  // up close each band resolves into a comb of hair-thin sub-fringes (same mean brightness)
  float fk1 = 1.0 - smoothstep(0.7, 1.8, 1520.0 * 2.0 * fpS), fk2 = 1.0 - smoothstep(0.7, 1.8, 1440.0 * fpS);
  float s1 = 0.5 + 0.5 * cos(psi1 * 8.0 + 3.0 * sin(psi2 * 0.31)), s2 = 0.5 + 0.5 * cos(psi2 * 6.0);
  fr1 *= mix(1.0, s1 * s1 * s1 * s1 * 3.6, fk1);
  fr2 *= mix(1.0, s2 * s2 * s2 * s2 * 3.6, fk2);
  float band = smoothstep(-0.04, 0.05, depthIn) * exp(-max(depthIn, 0.0) * 3.4);
  vec3 film = crFilm(psi1 * 0.012 + nv * 0.8) * mix(uDistrict, uIvory, 0.3) * 1.2;
  col += film * (fr1 * 0.17 + fr2 * 0.13 + fr1 * fr2 * 0.55) * band * uShimmer * mix(1.0, 0.72, max(fk1, fk2));
  // ghost of the missing surface at grazing angles
  col += mix(uViolet, uTeal, 0.3) * pow(1.0 - nv, 4.0) * 0.1 * uShimmer;
  vec4 inner = crInterior(ro, rd, t0, t1, fp);
  return vec4(col + inner.rgb, inner.a);
}

void main() {
  vec3 ro = uCamPos, rd = cameraRay(gl_FragCoord.xy);
  float b = dot(ro, rd), tc = -b;
  vec3 closest = ro + rd * tc;
  float dmin = length(closest);
  if (tc < 0.0 || dmin > 1.16) discard;
  float c = dot(ro, ro) - 1.0, h = b * b - c;
  bool hit = h > 0.0;
  float t0 = hit ? max(-b - sqrt(h), 0.0) : tc, t1 = hit ? -b + sqrt(h) : tc;
  float pix = pixelAngle() * tc;                              // pixel size at the limb distance
  float cov = clamp((1.0 - dmin) / max(pix, 1e-6) + 0.5, 0.0, 1.0);
  vec3 p = normalize(ro + rd * (hit ? t0 : tc));
  vec3 q = uPlanetInv * p;
  float nv = max(dot(p, -rd), 0.12);
  float fp = pixelAngle() * t0 / nv;                          // surface footprint (radians on the unit sphere)

  float sigma = 1.0, edge = 1.0, id = 0.0, gap = 0.0, solid = 1.0, sP = -10.0, cellVert = 1.0;
  float fpE = 0.0;
  if (cov > 0.0) {
    fpE = fp / (0.55 / uHexN);
    solid = crCell(q, fpE, sigma, edge, id, gap);
    cellVert = crHexVert;
  }
  // continuous phase depth (positive inside the phased region)
  vec3 pm = cov > 0.0 ? p : normalize(closest);
  sP = crPhaseField(pm, uPlanetInv * pm);
  float depthIn = sP - uPhaseT;
  float density = mix(1.0, 0.3, smoothstep(-0.05, 0.22, depthIn));

#ifdef PASS_SOLID
  if (cov <= 0.0 || solid < 0.999) discard;
  vec3 surf = crCrust(p, q, rd, fp, sigma, edge, id, gap, fpE, depthIn);
  float T; vec3 air = crAtmosphere(rd, true, p, dmin, density, T);
  vec3 col = surf * T + air;
  if (cov < 0.999) {
    float T2; vec3 air2 = crAtmosphere(rd, false, normalize(closest), dmin, density, T2);
    col = mix(air2, col, cov);
  }
  col += crLimbLight(rd, normalize(closest), dmin, pix, density);
  gl_FragDepth = worldToDepth(ro + rd * t0);
  o = vec4(col, cov);
#else
  if (cov > 0.0 && solid >= 0.999) discard;                   // solid matter (and its limb) belongs to the solid pass
  vec3 col; float alpha;
  float T; vec3 air = crAtmosphere(rd, false, normalize(closest), dmin, density, T);
  if (cov <= 0.0) {
    col = air + crLimbLight(rd, normalize(closest), dmin, pix, density);
    // where the surface has phased out, its missing limb shimmers with thin-film fringes
    float ghost = smoothstep(-0.06, 0.12, depthIn);
    if (ghost > 0.0) {
      float w = max(0.0009, pix * 0.7);
      for (int k = 0; k < 3; k++) {
        float rk = 1.006 + 0.011 * float(k) + 0.0025 * sin(uTime * 0.6 + float(k) * 2.1);
        float x = (dmin - rk) / w;
        col += crFilm(float(k) * 0.23 + dmin * 9.0 + uTime * 0.03) * mix(uTeal, uViolet, float(k) * 0.4) * exp(-x * x) * (0.0009 / w) * (0.55 - 0.13 * float(k)) * ghost * uShimmer;
      }
    }
    alpha = (1.0 - T) * 0.6;
    gl_FragDepth = worldToDepth(ro + rd * tc);
  } else {
    vec4 ph = crPhased(ro, rd, p, q, t0, t1, fp, edge, id, cellVert, depthIn);
    vec3 s = ph.rgb; float sa = ph.a;
    if (solid > 0.001) {
      vec3 surf = crCrust(p, q, rd, fp, sigma, edge, id, gap, fpE, depthIn);
      s = mix(s, surf, solid); sa = mix(sa, 1.0, solid);
    } else if (sigma > 0.001) {
      // the faint halo of plates that are almost gone
      s += mix(uTeal, uViolet, id) * exp(-pow2((edge - gap) / (fpE + 0.05))) * (1.0 - sigma) * 1.1 * uShimmer;
    }
    float T1; vec3 air1 = crAtmosphere(rd, true, p, dmin, density, T1);
    vec3 hitCol = s * T1 + air1;
    col = mix(air, hitCol, cov);
    alpha = mix((1.0 - T) * 0.6, sa, cov);
    col += crLimbLight(rd, normalize(closest), dmin, pix, density);
    gl_FragDepth = worldToDepth(ro + rd * t0);
  }
  o = vec4(col, alpha);
#endif
}
`;

  // ===============================================================================================================
  // plates lifting off the phase front
  // ===============================================================================================================
  const SHARD_VS = `
#include "frame"
#include "hash"
#include "crPhase"
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aExtra;
layout(location = 4) in vec4 iDir;     // xyz cell centre (object), w hash
layout(location = 5) in vec4 iTan;     // xyz tangent (object), w hash
uniform mat3 uPlanetRot;
uniform float uCellR;
uniform vec3 uCradleDir;
out vec3 vWorld; out vec3 vNormal; out vec2 vHex; out float vY; flat out vec3 vInfo;
mat3 rotAxis(vec3 k, float a) { float c = cos(a), s = sin(a); vec3 t = (1.0 - c) * k;
  return mat3(t.x * k.x + c, t.x * k.y + s * k.z, t.x * k.z - s * k.y,
              t.y * k.x - s * k.z, t.y * k.y + c, t.y * k.z + s * k.x,
              t.z * k.x + s * k.y, t.z * k.y - s * k.x, t.z * k.z + c); }
void main() {
  vec3 dirW = uPlanetRot * iDir.xyz;
  float s = crPhaseField(dirW, iDir.xyz);
  float d = s - uPhaseT;
  float sigma = crSolid(s, 0.0);
  float h1 = iDir.w, h2 = iTan.w;
  float cycle = fract(h1 * 7.31 + uTime * (0.012 + 0.018 * h2));
  bool leaving = d > -0.15 && d < 0.14 && h1 < 0.5;
  bool drifting = d >= 0.14 && d < 0.6 && h1 < 0.075 * (1.0 - smoothstep(0.2, 0.6, d));
  if (!leaving && !drifting) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vWorld = vec3(0.0); vNormal = vec3(0.0); vHex = vec2(0.0); vY = 0.0; vInfo = vec3(0.0); return; }
  float lift = 0.008 + cycle * (0.035 + 0.3 * h2 * h2) * (leaving ? 1.0 : 1.4);
  vec3 drift = uCradleDir * cycle * cycle * (0.06 + 0.28 * h2) * (drifting ? 1.4 : 0.8);
  vec3 C = dirW * (1.0 + lift) + drift;
  C = normalize(C) * max(length(C), 1.006 + lift * 0.5);
  vec3 T = normalize(uPlanetRot * iTan.xyz), B = cross(dirW, T);
  vec3 axis = normalize(T * cos(h1 * 40.0) + B * sin(h1 * 40.0) + dirW * (h2 - 0.5));
  float ang = cycle * cycle * (1.2 + 3.5 * h2) * (h1 < 0.2 ? 1.0 : -1.0);
  mat3 R = rotAxis(axis, ang);
  float size = uCellR * (leaving ? 0.62 + 0.36 * sigma : 0.45 + 0.4 * h2) * (1.0 - 0.7 * cycle) * smoothstep(0.0, 0.06, cycle);
  vec3 local = R * (T * aPos.x + B * aPos.z) * size + R * dirW * aPos.y * (0.0045 + 0.007 * h2);
  vY = aPos.y;
  vWorld = C + local;
  vNormal = R * (T * aNor.x + dirW * aNor.y + B * aNor.z);
  vHex = aUv;
  vInfo = vec3(cycle, h2, aExtra.x);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;
  const SHARD_FS = `
#include "crCommon"
#include "pbr"
#include "noise"
uniform vec3 uCrustB;
in vec3 vWorld; in vec3 vNormal; in vec2 vHex; in float vY; flat in vec3 vInfo;
layout(location = 0) out vec4 o;
void main() {
  vec3 N = normalize(vNormal), V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  float side = step(0.5, vInfo.z) * (1.0 - step(1.5, vInfo.z));
  vec2 q = vHex;
  float d = max(max(abs(q.x * 0.866 + q.y * 0.5), abs(q.y)), abs(q.x * 0.866 - q.y * 0.5));
  float e = 0.866 - d;
  float fw = max(fwidth(d), 1e-4);
  float rim = clamp((0.035 - e) / fw + 0.5, 0.0, 1.0) * min(1.0, 0.07 / fw);
  vec3 tex = vec3(q * 2.3, vInfo.y * 37.0);
  float fwt = max(fwidth(tex.x), 1e-4);
  float f1 = 1.0 - smoothstep(0.08, 0.3, fwt);
  float f2 = 1.0 - smoothstep(0.2, 0.6, fwt * 3.2), f3 = 1.0 - smoothstep(0.2, 0.6, fwt * 9.5);
  vec4 g1 = gnoised(tex, 511u), g2 = gnoised(tex * 3.2, 513u), g3 = gnoised(tex * 9.5, 515u);
  float relief = g1.x + 0.5 * g2.x * f2 + 0.28 * g3.x * f3;
  if (side < 0.5) {   // fractured mineral faces
    vec3 pert = g1.yzw * 0.2 * f1 + g2.yzw * 0.17 * f2 + g3.yzw * 0.11 * f3;
    N = normalize(N + (pert - N * dot(pert, N)));
  }
  float NoV = saturate(dot(N, V));
  vec3 alb = mix(uCrustB * 1.1, uIvory * 0.2, smoothstep(-0.05, 0.65, relief));
  float vis = crPlanetShadow(vWorld);
  float rough = mix(0.62, 0.28, f1);
  vec3 col = brdf(N, V, uSunDir, alb, rough, 0.0, uSunColor) * vis;
  col += brdf(N, V, uFillDir, alb, rough, 0.15, mix(uViolet, vec3(1.0, 0.95, 0.9), 0.7) * 0.6);
  vec3 film = mix(vec3(1.0), crFilm(NoV + vInfo.y) * 1.7, 0.45);
  col += alb * (uViolet * 0.05 + uTeal * 0.12) + crEnv(reflect(-V, N)) * film * (0.05 + 0.8 * pow5(1.0 - NoV));
  vec3 Lc = normalize(uCorePos - vWorld);
  col += alb * uTeal * uCoreI * saturate(dot(N, Lc) * 0.7 + 0.3) * 0.55;
  vec3 edgeCol = mix(uTeal, uViolet, smoothstep(0.1, 0.8, vInfo.x + vInfo.y * 0.3));
  float fade = 1.0 - smoothstep(0.55, 1.0, vInfo.x);
  float strata = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(vY * 17.0 + vInfo.y * 20.0), 3.0);
  float glowI = (0.4 + 0.8 * fade) * (0.45 + 0.8 * vInfo.y * vInfo.y) * uShimmer;
  col += edgeCol * (rim * 0.8 + side * 0.5 * strata) * glowI;
  col += edgeCol * exp(-max(e, 0.0) * 13.0) * (1.0 - side) * 0.12 * glowI;       // light seeping in from the break
  float crk = clamp((0.006 - abs(gnoise(tex * 0.9, 517u)) * 0.65) / fwt + 0.5, 0.0, 1.0) * min(1.0, 0.012 / fwt);
  col += edgeCol * crk * 0.25 * (1.0 - side) * smoothstep(0.3, 0.9, vInfo.y) * uShimmer;
  col += edgeCol * smoothstep(0.1, 0.45, fw) * 0.16 * glowI;
  float fr = (d * 0.6 + 0.5 * g1.x + 0.22 * g2.x) * 26.0 + q.x * 9.0 - uTime * 1.4;
  float fringe = pow(0.5 + 0.5 * cos(fr), 10.0) * (1.0 - smoothstep(1.0, 2.5, fwidth(fr))) + 0.1 * smoothstep(1.0, 2.5, fwidth(fr));
  col += crFilm(vInfo.y + NoV) * edgeCol * fringe * (0.02 + 0.3 * vInfo.x * vInfo.x) * uShimmer * (1.0 - side);
  o = vec4(col, 1.0);
}
`;

  // ===============================================================================================================
  // the heart: a suspended crystal inside counter-rotating rings
  // ===============================================================================================================
  const HEART_VS = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aExtra;
uniform mat3 uModel; uniform vec3 uCenter;
uniform mat4 uViewProj;
out vec3 vWorld; out vec3 vNormal; out vec2 vUv; flat out float vId;
void main() {
  vWorld = uCenter + uModel * aPos; vNormal = uModel * aNor; vUv = aUv; vId = aExtra.x;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;
  const HEART_FS = `
#include "crCommon"
#include "pbr"
uniform float uKind, uPulse;
in vec3 vWorld; in vec3 vNormal; in vec2 vUv; flat in float vId;
layout(location = 0) out vec4 o;
void main() {
  vec3 N = normalize(vNormal), V = normalize(uCamPos - vWorld);
  float NoV = abs(dot(N, V));
  vec3 col;
  if (uKind < 0.5) {            // crystal
    float f = hash1(ivec3(int(vId), 5, 9), 331u);
    vec3 Rr = refract(-V, N, 0.64);
    float b1 = 0.5 + 0.5 * sin(dot(vWorld + Rr * 0.05, vec3(260.0, 140.0, 190.0)) + uTime * 0.8 + f * 9.0);
    float b2 = pow(0.5 + 0.5 * sin(dot(vWorld - Rr * 0.035, vec3(-170.0, 330.0, 80.0)) - uTime * 0.6), 6.0);
    vec3 tint = mix(uTeal, mix(uViolet, uIvory, 0.35), f * f);
    col = tint * (0.28 + 0.75 * b1 * b1 + 1.2 * b2 + 1.7 * sqf(1.0 - NoV)) * uPulse;
    col += uIvory * (pow(NoV, 10.0) * 1.4 + b2 * b1 * 1.3) * uPulse;
    // facet edges drawn in light
    vec3 bc = vec3(1.0 - vUv.x - 0.5 * vUv.y, vUv.x - 0.5 * vUv.y, vUv.y);
    vec3 fwb = max(fwidth(bc), vec3(1e-5));
    float edge = 1.0 - saturate(min(min(bc.x / fwb.x, bc.y / fwb.y), bc.z / fwb.z) - 0.4);
    col += mix(uTeal, uIvory, 0.6) * edge * 1.6 * uPulse;
    col += crEnv(reflect(-V, N)) * 0.6;
  } else {                      // gyroscopic ring: gilded with light glyphs
    vec3 alb = mix(uIvory, uWarm, 0.35) * 0.75;
    col = brdf(N, V, uSunDir, alb, 0.22, 0.9, uSunColor) * crPlanetShadow(vWorld);
    col += crEnv(reflect(-V, N)) * alb * 0.8 + alb * 0.04;
    float g = vUv.x * 120.0 + vId * 37.0;
    float h = hash1(ivec3(int(floor(g * 0.2)), int(vId), 2), 77u);
    float glyph = step(0.74, h) * clamp((0.18 + 0.2 * step(0.88, h) - abs(fract(g) - 0.5)) / max(fwidth(g), 1e-4) + 0.5, 0.0, 1.0);
    float across = abs(fract(vUv.y * 90.0) - 0.5);
    col += uTeal * glyph * smoothstep(0.45, 0.2, across) * 1.1 * uPulse * uHeartI;
    float seamU = clamp(1.5 - abs(fract(vUv.y * 22.0) - 0.5) / max(fwidth(vUv.y * 22.0), 1e-4), 0.0, 1.0);
    col += mix(uTeal, uIvory, 0.4) * seamU * 0.35 * uPulse * uHeartI;
    col += uTeal * 0.3 * sqf(1.0 - NoV) * uHeartI;
  }
  o = vec4(col, 1.0);
}
`;

  // ===============================================================================================================
  // additive light: choir rings, ripples, aurora ribbons, motes, beacons
  // ===============================================================================================================
  const RING_VS = `
layout(location = 2) in vec2 aUv;
uniform mat4 uViewProj;
uniform vec3 uE1, uE2, uCenter;
uniform float uR, uW;
out vec2 vRing; out vec3 vWorld;
void main() {
  float a = aUv.x * 6.2831853;
  float r = uR + (aUv.y - 0.5) * uW;
  vWorld = uCenter + (uE1 * cos(a) + uE2 * sin(a)) * r;
  vRing = vec2(a, (aUv.y - 0.5) * uW);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;
  const RING_FS = `
#include "crCommon"
uniform vec4 uLines[2];     // offsets (x,y) and widths (z,w) for pairs of hairlines
uniform vec4 uStyle;        // harmonic, phase speed, intensity, seed
uniform float uR, uChoir;
in vec2 vRing; in vec3 vWorld;
layout(location = 0) out vec4 o;
float hairline(float v, float c, float w, float fw) { float ww = max(w, fw * 0.8); float x = (v - c) / ww; return exp(-x * x) * w / ww; }
void main() {
  float a = vRing.x, v = vRing.y;
  float fw = max(fwidth(v), 1e-6);
  float t = uTime;
  float n = uStyle.x;
  float standing = 0.22 + 0.78 * pow(abs(cos(a * n * 0.5 + t * uStyle.y)), 3.0);
  float glyphN = floor(a * 140.0 / 6.2831853);
  float gh = hash1(ivec3(int(glyphN), int(uStyle.w), 3), 9u);
  float gf = fract(a * 140.0 / 6.2831853);
  float aw = max(fwidth(a * 140.0 / 6.2831853), 1e-5);
  float glyph = step(0.45, gh) * clamp((0.38 - abs(gf - 0.5)) / aw + 0.5, 0.0, 1.0);
  glyph = mix(glyph, 0.42, smoothstep(0.3, 0.8, aw));
  float l0 = hairline(v, uLines[0].x, uLines[0].z, fw), l1 = hairline(v, uLines[0].y, uLines[0].w, fw);
  float l2 = hairline(v, uLines[1].x, uLines[1].z, fw), l3 = hairline(v, uLines[1].y, uLines[1].w, fw);
  float pulses = 0.0;
  for (int j = 0; j < 3; j++) {
    float pa = fract(float(j) / 3.0 + uStyle.w * 0.137 + t * (0.011 + 0.004 * float(j)) * (mod(uStyle.w, 2.0) < 1.0 ? 1.0 : -1.0)) * 6.2831853;
    float dd = abs(mod(a - pa + 3.14159265, 6.2831853) - 3.14159265);
    pulses += exp(-dd * dd * 140.0) + 0.22 * exp(-dd * 6.0);
  }
  float band = exp(-v * v / 0.0007) * 0.025 * (0.4 + 0.6 * standing);
  float I = l0 * (0.35 + 0.65 * standing) + l1 * 0.6 + l2 * glyph * 0.9 + l3 * standing * 0.55 + band;
  I *= 1.0 + pulses * 2.2;
  vec3 col = mix(uViolet, uTeal, 0.5 + 0.5 * sin(a * 2.0 + uStyle.w * 2.4 + t * 0.07));
  col = mix(col, uIvory, saturate(pulses * 0.6));
  // rings brighten where they cross the starlight
  vec3 dir = normalize(vWorld - uCamPos);
  float fwd = pow(max(dot(dir, uSunDir), 0.0), 6.0);
  float vis = 0.35 + 0.65 * crPlanetShadow(vWorld);
  o = vec4(col * I * uStyle.z * uChoir * (0.75 + 2.0 * fwd) * vis, 0.0);
}
`;

  const RIPPLE_FS = `
#include "crCommon"
uniform float uChoir, uR;
in vec2 vRing; in vec3 vWorld;
layout(location = 0) out vec4 o;
void main() {
  float a = vRing.x, r = uR + vRing.y;
  float fw = max(fwidth(r), 1e-6);
  vec3 col = vec3(0.0);
  for (int k = 0; k < 5; k++) {
    float ph = fract(uTime * 0.075 + float(k) / 5.0);
    float rk = 0.15 + ph * 0.38;
    float w = 0.0011;
    float ww = max(w, fw * 0.8);
    float x = (r - rk) / ww;
    float seg = 0.55 + 0.45 * smoothstep(-0.3, 0.6, cos(a * float(6 + k * 3) + uTime * 0.2 * (mod(float(k), 2.0) * 2.0 - 1.0)));
    col += mix(uTeal, uViolet, ph) * exp(-x * x) * (w / ww) * seg * (1.0 - ph) * (1.0 - ph) * smoothstep(0.0, 0.08, ph);
  }
  float edge = smoothstep(0.56, 0.4, r) * smoothstep(0.13, 0.17, r);
  o = vec4(col * edge * 0.55 * uChoir * uHeartI, 0.0);
}
`;

  const RIBBON_VS = `
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
uniform float uTime;
uniform vec3 uAxis, uE1, uE2;
uniform vec4 uPath;    // r0, r1, theta0, sweep
uniform vec4 uWave;    // height, frequency, phase, width
uniform vec3 uShift;
out vec2 vRib; out vec3 vWorld; out vec3 vNormal;
vec3 path(float u) {
  float th = uPath.z + uPath.w * u + 0.05 * sin(uTime * 0.07 + u * 5.0 + uWave.z);
  float r = mix(uPath.x, uPath.y, smoothstep(0.0, 1.0, u)) + 0.03 * sin(u * 9.0 + uWave.z * 3.0 - uTime * 0.11);
  float h = uShift.x + uWave.x * sin(u * uWave.y * 6.2831853 + uWave.z + uTime * 0.05) + 0.018 * sin(u * 23.0 - uTime * 0.17 + uWave.z);
  return (uE1 * cos(th) + uE2 * sin(th)) * r + uAxis * h;
}
vec3 widthDir(float u, vec3 P) {
  vec3 radial = normalize(P);
  float tw = 0.42 * sin(u * 4.0 + uWave.z * 2.0 + uTime * 0.06) + uShift.y;
  return normalize(uAxis * cos(tw) + radial * sin(tw));
}
void main() {
  float u = aPos.x, v = aPos.y;
  vec3 P = path(u), W = widthDir(u, P);
  float width = uWave.w * pow(max(sin(3.14159265 * u), 0.0), 0.45) * (0.75 + 0.25 * sin(u * 17.0 + uTime * 0.09));
  float curl = sin(u * 61.0 + v * 4.0 - uTime * 0.35) * 0.012 * v;
  vec3 Q = P + W * (v - 0.12) * width + normalize(P) * curl;
  float du = 0.002;
  vec3 T = path(u + du) - path(u - du);
  vNormal = normalize(cross(T, W));
  vWorld = Q; vRib = vec2(u, v);
  gl_Position = uViewProj * vec4(Q, 1.0);
}
`;
  const RIBBON_FS = `
#include "crCommon"
#include "noise"
uniform float uAurora, uRibbonSeed, uRibbonI, uLen;
in vec2 vRib; in vec3 vWorld; in vec3 vNormal;
layout(location = 0) out vec4 o;
void main() {
  float u = vRib.x, v = vRib.y;
  float t = uTime;
  float x = u * uLen;
  float shear = v * 0.05;
  float fw = max(fwidth(x), 1e-5);
  float a2 = 1.0 - smoothstep(0.2, 0.6, fw * 105.0), a1 = 1.0 - smoothstep(0.2, 0.6, fw * 34.0), a3 = 1.0 - smoothstep(0.2, 0.6, fw * 330.0);
  float n1 = gnoise(vec3((x + shear) * 34.0, uRibbonSeed * 7.0, t * 0.12), uSeed + 201u);
  float n2 = a2 > 0.0 ? gnoise(vec3((x + shear * 1.7) * 105.0, uRibbonSeed * 3.0, t * 0.21), uSeed + 203u) : 0.0;
  float n3 = a3 > 0.0 ? gnoise(vec3((x + shear * 2.2) * 330.0, uRibbonSeed * 11.0, t * 0.3), uSeed + 205u) : 0.0;
  float rays = 0.34 + a1 * 0.75 * n1 + a2 * 0.55 * n2 + a3 * 0.5 * n3;
  rays = pow(max(rays, 0.0), 2.5) * 2.3 + 0.05;
  float fold = 0.45 + 0.55 * smoothstep(-0.35, 0.4, gnoise(vec3(x * 6.0 - t * 0.05, v * 0.7, uRibbonSeed), uSeed + 207u));
  float fv = max(fwidth(v), 1e-4);
  float ends = smoothstep(0.0, 0.18, u) * smoothstep(1.0, 0.8, u) * (1.0 - smoothstep(0.85, 1.0, v));
  if (ends <= 0.0) discard;
  float lower = smoothstep(0.1 - fv, 0.13 + fv, v);
  float body = lower * exp(-max(v - 0.12, 0.0) * (3.0 + 2.5 * (1.0 - n1)));
  float ph = v * 230.0 + x * 37.0 + 2.5 * n1;
  float phk = 1.0 - smoothstep(0.7, 2.0, fwidth(ph));
  body *= 1.0 + phk * (pow(0.5 + 0.5 * cos(ph), 4.0) * 1.9 - 0.52);
  float hem = exp(-pow2((v - 0.13) / max(0.012, fv))) * min(1.0, 0.012 / fv) * 0.9;
  vec3 N = normalize(vNormal), V = normalize(uCamPos - vWorld);
  float facing = abs(dot(N, V));
  float thick = min(1.0 / (facing + 0.22), 3.0) * smoothstep(0.015, 0.12, facing);
  vec3 col = mix(uTeal, uViolet, smoothstep(0.14, 0.62, v));
  col = mix(col, uIvory, hem * 0.3);
  // hair-fine threads of song running along the curtain
  float threads = 0.0;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float vk = 0.2 + 0.17 * fk + 0.045 * sin(x * (9.0 + 4.0 * fk) + t * (0.2 + 0.07 * fk) + uRibbonSeed * 5.0) + 0.012 * sin(x * 41.0 + fk * 2.0);
    float ww = max(0.0028, fv);
    threads += exp(-pow2((v - vk) / ww)) * (0.0028 / ww) * (0.9 - 0.2 * fk) * (0.45 + 0.55 * sin(x * 3.0 - t * 0.5 + fk * 2.1));
  }
  float I = (body * rays * fold + hem * (0.35 + 0.65 * fold) * (0.5 + rays * 0.4) + max(threads, 0.0) * 1.5) * ends * thick;
  I *= smoothstep(0.18, 0.95, length(uCamPos - vWorld));
  o = vec4(col * I * uRibbonI * uAurora * 0.72, 0.0);
}
`;

  const MOTE_VS = `
#include "frame"
#include "hash"
uniform mat3 uStructRot;
uniform vec3 uTeal, uViolet, uIvory, uWarm;
uniform vec3 uHeartPos, uPhaseAxis;
uniform float uThetaMax, uMotes, uPhaseAmt;
uniform uint uSeed;
out vec2 vCorner; out vec3 vColor;
float planetShadow(vec3 p) { float t = -dot(p, uSunDir); if (t <= 0.0) return 1.0; return smoothstep(0.98, 1.03, length(p + uSunDir * t)); }
void main() {
  int id = gl_InstanceID;
  vec3 h = hash3(ivec3(id, 11, 7), uSeed), g = hash3(ivec3(id, 23, 41), uSeed ^ 0x9e3779b9u);
  float t = uTime, fam = g.z, I = 1.0;
  vec3 P, col;
  if (fam < 0.34) {                   // concentric lanes of dust in the plane of the sanctuary
    float lane0 = floor(pow(h.x, 1.4) * 9.0);
    float r = 1.2 + lane0 * 0.13 + (fract(h.x * 91.0) - 0.5) * 0.035;
    float ang = h.y * 6.2831853 + t * 0.06 / (r * sqrt(r));
    float zr = h.z - 0.5;
    float z = zr * zr * zr * 0.8 + 0.025 * sin(ang * 3.0 + r * 9.0);
    float clumps = 0.4 + 0.6 * smoothstep(-0.2, 0.6, sin(ang * 5.0 + r * 21.0) * sin(ang * 2.0 - r * 8.0));
    P = uStructRot * vec3(cos(ang) * r, sin(ang) * r, z);
    col = mix(uTeal, uIvory, g.x * g.x); I = (0.2 + 0.6 * g.y) * clumps;
  } else if (fam < 0.76) {            // matter streaming from the phase front into the cradle
    float lane = floor(g.x * 18.0);
    vec3 hl = hash3(ivec3(int(lane), 3, 5), uSeed);
    vec3 s0 = normalize(uPhaseAxis + (hl * 2.0 - 1.0) * 0.62 + (h - 0.5) * 0.12) * 1.015;
    float th = (lane / 17.0 * 2.0 - 1.0 + (g.y - 0.5) * 0.05) * uThetaMax * 0.82;
    float rr = 1.36 + 0.1 * hl.x;
    vec3 e = uStructRot * vec3(cos(th) * rr, sin(th) * rr, (hl.z - 0.5) * 0.2 + (h.z - 0.5) * 0.03);
    vec3 mid = normalize(s0 + normalize(e)) * (1.3 + 0.35 * hl.y + 0.03 * h.z);
    float f = fract(h.y + t * (0.016 + 0.022 * g.y));
    P = mix(mix(s0, mid, f), mix(mid, e, f), f);
    P += 0.012 * vec3(sin(f * 19.0 + h.x * 6.0 + t * 0.2 + lane), sin(f * 23.0 + g.y * 6.0), sin(f * 17.0 + g.y * 5.0 - t * 0.17));
    col = mix(uTeal, uViolet, smoothstep(0.15, 0.9, f)); I = sin(3.14159265 * f) * (0.5 + 1.1 * g.y * g.y) * uPhaseAmt;
  } else if (fam < 0.8) {             // a few spiralling into the heart
    float f = fract(h.x + t * (0.035 + 0.03 * h.y));
    float r = mix(0.38, 0.03, f);
    float a = f * 12.0 + floor(h.y * 3.0) * 2.0944 + h.z * 0.5 + t * 0.25;
    P = uHeartPos + uStructRot * vec3(cos(a) * r, sin(a) * r, (h.z - 0.5) * r * 0.5);
    col = mix(uViolet, uTeal, f) * 1.3; I = smoothstep(0.0, 0.2, f) * (1.0 - f * 0.4) * 0.6;
  } else {                            // ambient dust
    vec3 d = normalize(h * 2.0 - 1.0 + 1e-4);
    float r = 1.18 + g.x * g.x * 2.0;
    P = d * r + 0.035 * vec3(sin(t * 0.11 + h.x * 40.0), sin(t * 0.13 + h.y * 40.0), sin(t * 0.09 + h.z * 40.0));
    col = mix(uViolet, uIvory, g.y); I = 0.08 + g.y * g.y * 0.45;
  }
  float size = mix(0.0009, 0.0034, pow(fract(g.x * 3.7 + h.y), 5.0));
  vec3 toP = P - uCamPos; float dist = length(toP);
  float px = size / (dist * 2.0 * uTanHalfFov / uResolution.y);
  float draw = max(px, 0.85);
  I *= pow(px / draw, 1.3);
  float twinkle = 0.7 + 0.3 * sin(t * (0.6 + 2.0 * h.z) + h.x * 50.0);
  float forward = pow(max(dot(toP / dist, uSunDir), 0.0), 8.0);
  I *= twinkle * (0.55 + 0.45 * planetShadow(P) + 3.0 * forward * planetShadow(P));
  vColor = col * I * uMotes * 1.5;
  vec2 corner = vec2(float((gl_VertexID & 1) * 2 - 1), float((gl_VertexID & 2) - 1));
  vCorner = corner;
  vec4 c = uViewProj * vec4(P, 1.0);
  c.xy += corner * draw * 2.0 * 2.0 / uResolution * c.w;
  gl_Position = c;
}
`;
  const MOTE_FS = `
in vec2 vCorner; in vec3 vColor;
layout(location = 0) out vec4 o;
void main() {
  float d = dot(vCorner, vCorner);
  if (d > 1.0) discard;
  float s = exp(-d * 6.0) * (1.0 - d);
  o = vec4(vColor * s * 1.6, 0.0);
}
`;

  const SPRITE_VS = `
#include "frame"
layout(location = 4) in vec4 iA;    // position (or radius,0,z for shuttles), world size
layout(location = 5) in vec4 iC;    // colour, intensity
layout(location = 6) in vec4 iM;    // type, rate, phase, extra
uniform mat3 uStructRot;
uniform float uLights, uChoir, uHeartI;
out vec2 vCorner; out vec3 vColor; flat out float vType;
void main() {
  int type = int(iM.x + 0.5);
  float t = uTime, I = iC.a;
  vec3 P;
  if (type == 0) {                    // beacons on spire tips
    P = uStructRot * iA.xyz;
    float s = max(sin(t * iM.y + iM.z), 0.0);
    I *= (0.3 + 0.9 * pow(s, 12.0)) * uLights;
  } else if (type == 1) {             // shuttles gliding along the arcs
    float f = fract(iM.z + t * iM.y);
    float ang = mix(-iM.w, iM.w, f);
    P = uStructRot * vec3(cos(ang) * iA.x, sin(ang) * iA.x, iA.z + 0.012 * sin(ang * 7.0));
    I *= smoothstep(0.0, 0.04, f) * smoothstep(1.0, 0.96, f) * uLights;
  } else if (type == 2) {             // singers of the great choir ring
    P = iA.xyz;
    float w = pow(0.5 + 0.5 * sin(t * iM.y - iM.z), 8.0);
    I *= (0.18 + 1.2 * w) * uChoir;
  } else {                            // soft halo of the heart
    P = uStructRot * iA.xyz;
    I *= (0.85 + 0.15 * sin(t * 1.3)) * uHeartI;
  }
  float dist = length(P - uCamPos);
  float px = iA.w / (dist * 2.0 * uTanHalfFov / uResolution.y);
  float draw = max(px, 1.0);
  I *= pow(px / draw, 1.2);
  if (type == 2) draw = min(draw, 3.6);
  else if (type != 3) draw = min(draw, 6.0);
  vec2 corner = vec2(float((gl_VertexID & 1) * 2 - 1), float((gl_VertexID & 2) - 1));
  vCorner = corner; vColor = iC.rgb * I; vType = iM.x;
  float scale = type == 3 ? 1.0 : (type == 2 ? 4.0 : 3.0);
  vec4 c = uViewProj * vec4(P, 1.0);
  // pull glints slightly toward the camera so they are not cut by their own surface
  vec4 c2 = uViewProj * vec4(P + normalize(uCamPos - P) * 0.012, 1.0);
  c.z = c2.z / c2.w * c.w;
  c.xy += corner * draw * scale * 2.0 / uResolution * c.w;
  gl_Position = c;
}
`;
  const SPRITE_FS = `
in vec2 vCorner; in vec3 vColor; flat in float vType;
layout(location = 0) out vec4 o;
void main() {
  float d = dot(vCorner, vCorner);
  if (d > 1.0) discard;
  float s;
  int type = int(vType + 0.5);
  if (type == 3) s = exp(-d * 7.0) * (1.0 - d) * 0.6 + exp(-d * 40.0) * 0.4;
  else if (type == 2) {
    vec2 a = abs(vCorner);
    float diamond = clamp((0.3 - (a.x + a.y)) * 9.0, 0.0, 1.0);
    float cross_ = exp(-a.x * 40.0) * exp(-a.y * 5.0) + exp(-a.y * 40.0) * exp(-a.x * 5.0);
    s = diamond * 1.2 + cross_ * 0.35 + exp(-d * 14.0) * 0.25;
  } else s = exp(-d * 18.0) + exp(-d * 4.0) * 0.1 * (1.0 - d);
  o = vec4(vColor * s, 0.0);
}
`;

  const COMPOSITE_FS = `
uniform sampler2D uTex;
layout(location = 0) out vec4 o;
void main() { o = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0); }
`;

  // A small moonlet accompanies some sanctuaries: a quiet, terraced rock, lit by the same back-star.
  const MOON_VS = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
uniform mat4 uViewProj;
uniform mat3 uModel;
uniform vec3 uCenter;
uniform float uRadius;
out vec3 vW; out vec3 vN; out vec2 vUv;
void main() {
  vec3 p = uModel * (aPos * uRadius);
  vW = uCenter + p; vN = uModel * aNor; vUv = aUv;
  gl_Position = uViewProj * vec4(vW, 1.0);
}
`;
  const MOON_FS = `
#include "crCommon"
#include "pbr"
uniform float uMoonSeed;
uniform vec3 uCrustA, uCrustB;
in vec3 vW; in vec3 vN; in vec2 vUv;
layout(location = 0) out vec4 o;
void main() {
  vec3 N = normalize(vN), V = normalize(uCamPos - vW);
  float ndl = dot(N, uSunDir);
  float day = smoothstep(-0.3, 0.34, ndl);
  float wrap = clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
  float lat = vUv.y * 18.0 + 0.35 * sin(vUv.x * 25.0 + uMoonSeed * 11.0);
  float belt = smoothstep(0.45, 0.85, abs(sin(lat)));
  // a solid, dusty rock: crust tones lifted well above the night sky, with a little surface relief
  vec3 alb = mix(uCrustA * 3.0 + uIvory * 0.06, uCrustB * 2.6 + uIvory * 0.1, 0.3 + 0.5 * belt);
  alb = mix(alb, uIvory * 0.32, smoothstep(0.72, 0.95, belt) * 0.5);
  vec3 col = brdf(N, V, uSunDir, alb, 0.78, 0.02, uSunColor) * day;
  // nebula key light and sanctuary bounce keep the whole sphere readable even when back-lit
  col += brdf(N, V, uFillDir, alb, 0.9, 0.0, mix(uViolet, uIvory, 0.7) * 0.9) * (0.4 + 0.6 * wrap);
  vec3 Lc = normalize(uCorePos - vW);
  col += alb * uTeal * 0.32 * (0.3 + 0.7 * clamp(dot(N, Lc) * 0.6 + 0.4, 0.0, 1.0));
  col += alb * mix(uViolet, uTeal, 0.35) * 0.07;
  // a few inhabited belts in the variant's own hue
  float districts = smoothstep(0.6, 0.88, sin(lat * 3.0 + uMoonSeed * 7.0) * sin(vUv.x * 41.0 + uMoonSeed * 3.0));
  col += mix(uDistrict, uIvory, 0.2) * districts * 0.4 * uLights * (0.35 + 0.65 * day);
  o = vec4(col, 1.0);
}
`;

  // ===============================================================================================================
  // geometry construction (CPU, deterministic)
  // ===============================================================================================================
  class Mesh {
    constructor() { this.p = []; this.n = []; this.uv = []; this.e = []; this.i = []; }
    get count() { return this.p.length / 3; }
    vert(p, n, u, v, e) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.uv.push(u, v); this.e.push(e[0], e[1], e[2], e[3]); return this.count - 1; }
    quad(a, b, c, d) { this.i.push(a, b, d, a, d, c); }
    add(g, extra) {
      const base = this.count;
      for (let k = 0; k < g.positions.length; k++) { this.p.push(g.positions[k]); this.n.push(g.normals[k]); }
      for (let k = 0; k < g.uvs.length; k++) this.uv.push(g.uvs[k]);
      for (let k = 0; k < g.extra.length; k += 4) this.e.push(...(extra || [g.extra[k], g.extra[k + 1], g.extra[k + 2], g.extra[k + 3]]));
      for (let k = 0; k < g.indices.length; k++) this.i.push(g.indices[k] + base);
    }
    build() {
      return { positions: new Float32Array(this.p), normals: new Float32Array(this.n), uvs: new Float32Array(this.uv), extra: new Float32Array(this.e), indices: new Uint32Array(this.i) };
    }
  }

  const sub = v3.sub, add = v3.add, mul = v3.scale, nrm = v3.normalize, crs = v3.cross, dt = v3.dot;

  /** loft a closed profile along sections. pts[i][k]; mats[k] = material of segment k->k+1; horn[i] */
  function loft(mesh, pts, mats, horn, seed, { centroid = false, uvOffset = 0 } = {}) {
    const n = pts.length, m = pts[0].length;
    const cen = pts.map((s) => mul(s.reduce((a, p) => add(a, p), [0, 0, 0]), 1 / m));
    const len = [uvOffset];
    for (let i = 1; i < n; i++) len.push(len[i - 1] + v3.len(sub(cen[i], cen[i - 1])));
    for (let k = 0; k < m; k++) {
      const k1 = (k + 1) % m;
      const base = mesh.count;
      let lastN = [0, 0, 1];
      for (let i = 0; i < n; i++) {
        const p0 = pts[i][k], p1 = pts[i][k1];
        let dv = sub(p1, p0);
        const L = v3.len(dv);
        if (L < 1e-5) { const j = i === 0 ? 1 : i - 1; dv = sub(pts[j][k1], pts[j][k]); }
        const normalAt = (kk) => {
          const du = sub(pts[Math.min(n - 1, i + 1)][kk], pts[Math.max(0, i - 1)][kk]);
          let nn = crs(du, dv);
          if (v3.len(nn) < 1e-12) nn = lastN;
          nn = nrm(nn);
          if (centroid && dt(nn, sub(mul(add(p0, p1), 0.5), cen[i])) < 0) nn = mul(nn, -1);
          return nn;
        };
        const n0 = normalAt(k), n1 = normalAt(k1);
        lastN = n0;
        const e = [mats[k], horn[i], L, seed];
        mesh.vert(p0, n0, len[i], 0, e);
        mesh.vert(p1, n1, len[i], L, e);
      }
      for (let i = 0; i < n - 1; i++) {
        const a = base + i * 2;
        mesh.quad(a, a + 1, a + 2, a + 3);
      }
    }
    return len[n - 1];
  }

  /** revolve a spire profile [[h, r, mat], ...] with flat faces (unit height, unit radius); bend bows it along X */
  function revolve(profile, sides, squash = 1, bend = 0, turn = 0) {
    const mesh = new Mesh();
    for (let j = 0; j < profile.length - 1; j++) {
      const [h0, r0, mat] = profile[j], [h1, r1] = profile[j + 1];
      for (let s = 0; s < sides; s++) {
        const a0 = (s / sides) * TAU + turn, a1 = ((s + 1) / sides) * TAU + turn;
        const P = (a, h, r) => [Math.cos(a) * r, h, Math.sin(a) * r * squash];
        const p00 = P(a0, h0, r0), p01 = P(a1, h0, r0), p10 = P(a0, h1, r1), p11 = P(a1, h1, r1);
        let nn = nrm(crs(sub(p11, p00), sub(p10, p01)));
        const mid = mul(add(add(p00, p01), add(p10, p11)), 0.25);
        const radial = nn[0] * mid[0] + nn[2] * mid[2];
        if (Math.abs(h1 - h0) < 1e-4) nn = [0, r1 < r0 ? 1 : -1, 0];
        else if (radial < 0) nn = mul(nn, -1);
        const e = [mat, bend, 0, 0];
        const b = mesh.vert(p00, nn, s / sides, h0, e);
        mesh.vert(p01, nn, (s + 1) / sides, h0, e);
        mesh.vert(p10, nn, s / sides, h1, e);
        mesh.vert(p11, nn, (s + 1) / sides, h1, e);
        mesh.quad(b, b + 1, b + 2, b + 3);
      }
    }
    return mesh.build();
  }

  const SPIRE_TYPES = {
    lancet: () => revolve([[0, 1.3, 6], [0.035, 1.0, 6], [0.33, 0.8, 5], [0.345, 1.02, 5], [0.36, 0.7, 6], [0.6, 0.54, 5], [0.615, 0.74, 5], [0.63, 0.42, 6], [0.79, 0.3, 5], [0.8, 0.44, 7], [0.815, 0.2, 7], [1.0, 0.0, 7]], 6),
    needle: () => revolve([[0, 1.25, 6], [0.06, 0.6, 6], [0.46, 0.4, 5], [0.47, 1.15, 5], [0.485, 0.36, 6], [0.69, 0.24, 5], [0.7, 0.72, 7], [0.712, 0.18, 7], [0.9, 0.08, 7], [1.0, 0.0, 7]], 5),
    blade: () => revolve([[0, 1.0, 6], [0.18, 0.98, 6], [0.42, 0.88, 6], [0.6, 0.72, 5], [0.615, 0.74, 6], [0.76, 0.5, 6], [0.88, 0.28, 7], [1.0, 0.0, 7]], 4, 0.28),
    dome: () => revolve([[0, 1.15, 5], [0.14, 1.1, 5], [0.16, 0.98, 9], [0.45, 0.9, 9], [0.7, 0.66, 9], [0.86, 0.36, 5], [0.9, 0.12, 7], [1.0, 0.0, 7]], 8),
    block: () => revolve([[0, 1.0, 6], [0.74, 1.0, 5], [0.76, 0.86, 6], [0.98, 0.84, 5], [1.0, 0.8, 2], [1.0, 0.0, 2]], 4, 0.55, 0, Math.PI / 4),
    sabre: () => {
      const prof = [];
      for (let k = 0; k <= 16; k++) { const h = k / 16; prof.push([h, k === 16 ? 0 : 1.15 * Math.pow(1 - h, 0.75) + (k === 8 || k === 9 ? 0.12 : 0), k >= 13 ? 7 : k === 8 || k === 12 ? 5 : 6]); }
      return revolve(prof, 6, 0.42, 0.34);
    },
  };

  /** upper / lower profile of the keel: [a (0 inner .. 1 outer), b (-1..1), material of the segment from here] */
  const KEEL = [
    [1.0, 0.0, 5], [0.945, 0.23, 0], [0.835, 0.52, 3], [0.81, 0.32, 1], [0.73, 0.32, 3], [0.71, 0.78, 5], [0.668, 0.86, 2], [0.6, 0.98, 2], [0.52, 1.0, 0],
    [0.43, 0.95, 3], [0.42, 0.66, 4], [0.31, 0.64, 3], [0.3, 0.45, 4], [0.18, 0.43, 3], [0.17, 0.23, 0], [0.045, 0.1, 5], [0.0, 0.0, 5],
    [0.05, -0.12, 0], [0.22, -0.36, 3], [0.235, -0.27, 1], [0.34, -0.29, 3], [0.355, -0.52, 2], [0.55, -0.66, 0], [0.7, -0.58, 3], [0.715, -0.38, 1], [0.8, -0.4, 3], [0.815, -0.5, 0], [0.945, -0.19, 5],
  ];
  function keelDeck(a, side) {
    let best = 0;
    for (let k = 0; k < KEEL.length; k++) {
      const p = KEEL[k], q = KEEL[(k + 1) % KEEL.length];
      const lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]);
      if (a < lo || a > hi || hi - lo < 1e-4) continue;
      const b = p[1] + ((q[1] - p[1]) * (a - p[0])) / (q[0] - p[0]);
      if (side > 0 ? b > best : b < best) best = b;
    }
    return best;
  }

  /** composition frame of the default view and the orientation of the sanctuary plane inside it */
  function composition(spec) {
    const cr = spec.crescent;
    const B = v3.fromAzEl(spec.camera.yaw, spec.camera.pitch);
    const R = v3.normalize(v3.cross([0, 1, 0], B));
    const U = v3.cross(B, R);
    const arcAngle = (cr.litAngle + 180 + cr.arcOffset) * DEG;
    const flip = Math.cos(cr.litAngle * DEG) < 0 ? -1 : 1;
    const local = m3.mul(m3.rotZ(arcAngle), m3.mul(m3.rotY(cr.push * DEG), m3.rotX(cr.roll * DEG * flip)));
    const structRot = m3.mul(m3.fromColumns(R, U, B), local);
    return { R, U, B, arcAngle, flip, structRot };
  }

  /** the whole sanctuary: static lofted architecture, instanced spires, glints */
  function buildSanctuary(spec, detail) {
    const cr = spec.crescent;
    const viewL = m3.apply(m3.transpose(composition(spec).structRot), composition(spec).B);
    const root = WS.core.rng.create((spec.noiseSeed ^ 0x2c1b3a) >>> 0);
    const Theta = (cr.span / 2) * DEG;
    const R0 = cr.radius, W = cr.width, T = cr.thickness, bend = cr.bend;
    const keelShape = (u) => {
      const s = Math.max(0, 1 - u * u);
      const rO = R0 + 0.035 * s;
      return { rO, rI: rO - W * Math.pow(s, 0.9) - 0.006, H: T * Math.pow(s, 0.55) + 0.0016, z: bend * Math.pow(Math.abs(u), 3) };
    };
    const keelPoint = (u, a, b) => {
      const k = keelShape(u), th = u * Theta, r = k.rI + a * (k.rO - k.rI);
      return [Math.cos(th) * r, Math.sin(th) * r, b * k.H + k.z];
    };
    const mesh = new Mesh();
    const spires = { lancet: [], needle: [], blade: [], dome: [], sabre: [], block: [] };
    const sprites = [];
    const addSpire = (type, pos, axis, height, radius, horn, rng, variant, toward) => {
      const Y = nrm(axis);
      let roll = rng.next() * TAU;
      if (toward) {   // matches the basis built in the vertex shader
        const ref = Math.abs(Y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        const X = nrm(crs(ref, Y)), Z = crs(X, Y);
        roll = Math.atan2(dt(toward, Z), dt(toward, X));
      }
      spires[type].push(pos[0], pos[1], pos[2], height, Y[0], Y[1], Y[2], radius, roll, horn, rng.next(), variant === undefined ? rng.next() : variant);
    };
    const addGlint = (pos, size, color, intensity, type, rate = 0, phase = 0, extra = 0) => {
      sprites.push(pos[0], pos[1], pos[2], size, color[0], color[1], color[2], intensity, type, rate, phase, extra);
    };
    const pal = PALETTES[cr.palette] || PALETTES.aurora;
    const teal = C.hex(pal.teal), violet = C.hex(pal.violet), ivory = C.hex(pal.ivory), warm = C.hex(pal.warm);

    // ---- the keel ---------------------------------------------------------------------------------------------
    {
      const N = Math.round(520 * Math.max(0.6, detail));
      const pts = [], horn = [];
      for (let i = 0; i < N; i++) {
        let u = (i / (N - 1)) * 2 - 1;
        u = Math.sign(u) * (1 - Math.pow(1 - Math.abs(u), 1.12)); // denser toward the horns
        pts.push(KEEL.map((p) => keelPoint(u, p[0], p[1])));
        horn.push(u);
      }
      loft(mesh, pts, KEEL.map((p) => p[2]), horn, 0.13);
      // structural ribs: chamfered frames hugging the profile
      const rng = root.fork('ribs');
      const step = 4.7 * DEG;
      for (let th = -Theta * 0.88; th <= Theta * 0.88; th += step * rng.range(0.85, 1.15)) {
        const u = th / Theta;
        const big = rng.chance(0.3);
        const w = (big ? 0.0055 : 0.0028) / R0;
        const secs = [-1, -0.45, 0.45, 1].map((s, j) => {
          const uu = (th + s * w) / Theta;
          const grow = j === 1 || j === 2 ? (big ? 1.2 : 1.09) : 1.01;
          return KEEL.map((p) => keelPoint(uu, 0.5 + (p[0] - 0.5) * (1 + (grow - 1) * 0.35), p[1] * grow + (j === 1 || j === 2 ? Math.sign(p[1]) * 0.015 : 0)));
        });
        loft(mesh, secs, KEEL.map((p, k) => (k % 5 === 0 ? 5 : 0)), [u, u, u, u], rng.next());
      }
    }
    const uc = clamp(cr.cathedral, -0.45, 0.45);

    // ---- the spire crown: the choir -------------------------------------------------------------------------
    {
      const rng = root.fork('crown');
      const H0 = 0.47 * cr.spireHeight;
      const step = (2.35 * DEG) / Math.max(0.35, cr.spires * Math.sqrt(detail));
      let j = 0;
      for (let th = -Theta * 0.93; th <= Theta * 0.93; th += step * rng.range(0.82, 1.18), j++) {
        const u = th / Theta;
        const env = Math.pow(Math.max(0, 1 - u * u), 0.7);
        const wave = Math.abs(Math.cos((Math.PI * cr.harmonics * (u - uc)) / 2));
        let h = H0 * env * (0.22 + 0.78 * Math.pow(wave, 1.6)) * rng.range(0.75, 1.2) + 0.012;
        h *= clamp((Math.abs(u - uc) - 0.07) / 0.16, 0, 1);
        if (h < 0.01) continue;
        const r = keelPoint(u, 0.985, 0);
        const radial = nrm([r[0], r[1], 0]), tang = [-radial[1], radial[0], 0];
        const side = j % 2 === 0 ? 1 : -1;
        const lean = cr.crown === 'swept' ? 0.55 * u + 0.12 * Math.sign(u) : cr.crown === 'pipes' ? 0.1 * u : cr.crown === 'halo' ? -0.25 * (u - uc) : 0.22 * u;
        const axis = add(add(radial, mul(tang, lean)), [0, 0, side * rng.range(0.03, 0.2)]);
        // sabres sweep away from the reliquary, like a wave of song
        const sabre = cr.crown === 'swept' || cr.crown === 'halo' ? j % 3 !== 1 : cr.crown === 'pipes' ? j % 3 === 0 : j % 6 === 0;
        const type = sabre ? 'sabre' : cr.crown === 'lancet' ? (j % 3 === 0 ? 'needle' : 'lancet') : j % 4 === 1 ? 'needle' : j % 7 === 3 ? 'blade' : 'lancet';
        const radius = 0.0042 + h * (type === 'blade' ? 0.08 : type === 'sabre' ? 0.056 : type === 'needle' ? 0.03 : 0.036);
        const base = add(r, mul(radial, -0.012));
        const hh2 = (sabre ? h * 1.12 : h) * (cr.crown === 'lancet' && j % 3 !== 0 ? 1.18 : 1);
        const toward = sabre ? mul(tang, (u > uc ? 1 : -1) * (cr.crown === 'halo' ? -1 : 1)) : null;
        addSpire(type, base, axis, hh2, radius, u, rng, undefined, toward);
        if (h > 0.13 && j % 2 === 0) {
          const Y = nrm(axis), bow = sabre ? mul(nrm(sub(toward, mul(Y, dt(toward, Y)))), 0.34 * hh2) : [0, 0, 0];
          addGlint(add(add(base, mul(Y, hh2 * 1.005)), bow), 0.0045, rng.chance(0.7) ? teal : ivory, 5.0, 0, rng.range(0.3, 0.9), rng.next() * TAU);
        }
        // flanking pinnacles on the shoulders
        if (Math.abs(u - uc) < 0.13) continue;
        for (const s of [1, -1]) {
          if (!rng.chance(0.62 * Math.min(1, cr.spires))) continue;
          const a = rng.range(0.84, 0.93), uu = u + rng.range(-0.012, 0.012);
          const p = keelPoint(uu, a, keelDeck(a, s) * 0.96);
          const rad = nrm([p[0], p[1], 0]);
          const ax = add(mul(rad, 1.0), [0, 0, s * rng.range(0.35, 0.8)]);
          const hh = h * rng.range(0.18, 0.46) + 0.008;
          addSpire(rng.chance(0.5) ? 'lancet' : 'needle', p, ax, hh, 0.003 + hh * 0.04, uu, rng);
        }
      }
    }

    // ---- deck cities ---------------------------------------------------------------------------------------
    {
      const rng = root.fork('deck');
      const districts = Math.round(21 * cr.spires);
      for (let d = 0; d < districts; d++) {
        const side = rng.chance(0.66) ? 1 : -1;
        const ud = rng.range(-0.84, 0.84);
        const aBand = side > 0 ? rng.pick([[0.45, 0.66], [0.45, 0.66], [0.32, 0.4], [0.2, 0.28], [0.74, 0.8]]) : rng.pick([[0.38, 0.68], [0.24, 0.33]]);
        const baseH = rng.range(0.028, 0.11) * cr.spireHeight;
        const count = Math.round(rng.range(18, 44) * detail * Math.min(1.3, cr.spires));
        for (let k = 0; k < count; k++) {
          const u = clamp(ud + rng.gauss(0, 0.032), -0.9, 0.9);
          const a = clamp(rng.range(aBand[0], aBand[1]), 0.02, 0.98);
          const env = Math.pow(Math.max(0, 1 - u * u), 0.5);
          const p = keelPoint(u, a, keelDeck(a, side) * 0.98);
          const rad = nrm([p[0], p[1], 0]);
          const axis = add([0, 0, side], mul(rad, (a - 0.5) * 0.55 + rng.range(-0.05, 0.05)));
          const narrow = aBand[1] - aBand[0] < 0.09;
          const h = (baseH * Math.pow(rng.next(), 2.2) * (narrow ? 0.55 : 1.35) + 0.006) * env;
          const kind = rng.weighted([['lancet', 5], ['blade', 2.2], ['needle', 1.6], ['dome', h < 0.025 ? 2.4 : 0]]);
          const radius = kind === 'dome' ? h * 0.75 : 0.0024 + h * (kind === 'blade' ? 0.16 : 0.062);
          addSpire(kind, p, axis, h, radius, u, rng);
        }
      }
      // turret rows along the terraces
      for (const [a, hMax, every] of [[0.665, 0.026, 1.3], [0.425, 0.02, 1.1], [0.305, 0.016, 1.5], [0.175, 0.012, 1.7]]) {
        for (let th = -Theta * 0.9; th < Theta * 0.9; th += (every * DEG) / Math.max(0.4, detail)) {
          if (!rng.chance(0.55)) continue;
          const u = th / Theta;
          const p = keelPoint(u, a, keelDeck(a + (a > 0.5 ? -0.006 : 0.006), 1) * 0.99);
          const h = rng.range(0.006, hMax) * Math.pow(1 - u * u, 0.4);
          addSpire(rng.chance(0.7) ? 'lancet' : 'dome', p, [0, 0, 1], h, 0.0022 + h * 0.07, u, rng);
        }
      }
      // pendant needles beneath the inner edge, toward the world
      for (let th = -Theta * 0.9; th < Theta * 0.9; th += (2.4 * DEG) / Math.max(0.4, cr.spires * Math.sqrt(detail))) {
        const u = th / Theta + rng.range(-0.004, 0.004);
        if (Math.abs(u - uc) < 0.09) continue;
        const env = Math.pow(Math.max(0, 1 - u * u), 0.8);
        const p = keelPoint(u, 0.03, rng.range(-0.1, 0.05));
        const rad = nrm([p[0], p[1], 0]);
        const h = (0.012 + 0.085 * Math.pow(rng.next(), 2.5) + 0.05 * Math.pow(Math.abs(Math.sin(Math.PI * cr.harmonics * u * 1.7)), 6)) * env;
        addSpire(rng.chance(0.5) ? 'lancet' : 'needle', p, add(mul(rad, -1), [0, 0, rng.range(-0.25, 0.1)]), h, 0.0032 + h * 0.045, u, rng);
      }
    }

    // ---- the reliquary (focal landmark) and the heart -------------------------------------------------------
    // The great spires part like a crown and a heart of light floats beyond the outer edge, held in crescent claws.
    const thc = uc * Theta;
    const rhat = [Math.cos(thc), Math.sin(thc), 0], that = [-Math.sin(thc), Math.cos(thc), 0], zhat = [0, 0, 1];
    const ks = keelShape(uc);
    const heart = add(mul(rhat, ks.rO + 0.245), mul(zhat, ks.z + 0.02));
    {
      const rng = root.fork('reliquary');
      // the crown of great spires, fanning away from the heart
      const fan = [[7.4, 0.6, 3.5], [11.8, 0.47, 8], [16.5, 0.34, 12], [21.5, 0.23, 16]];
      for (const [deg, hh, lean] of fan) {
        for (const s of [1, -1]) {
          const du = (s * deg * DEG) / Theta;
          const ang = s * (lean + rng.range(-1, 1)) * DEG;
          const base = keelPoint(uc + du, 0.96, 0.0);
          const r0 = nrm([base[0], base[1], 0]), t0 = [-r0[1], r0[0], 0];
          const dir = nrm(add(add(mul(r0, Math.cos(ang)), mul(t0, Math.sin(ang))), mul(zhat, rng.range(-0.05, 0.08))));
          const h = hh * cr.spireHeight * rng.range(0.9, 1.08);
          addSpire(deg > 15 ? 'needle' : 'lancet', add(base, mul(dir, -0.02)), dir, h, 0.0055 + h * 0.03, uc + du, rng, 0.7);
          addGlint(add(base, mul(dir, h - 0.016)), deg < 10 ? 0.0075 : 0.0045, deg < 10 ? ivory : teal, deg < 10 ? 6.5 : 4.0, 0, 0.55 + deg * 0.01, s);
          // slim companions
          for (let k = 0; k < 2; k++) {
            const off = (k ? -1 : 1) * 0.011;
            const b2 = keelPoint(uc + du + off, 0.94, 0);
            addSpire('needle', b2, nrm(add(dir, mul(t0, off * 2))), h * rng.range(0.38, 0.6), 0.0036 + h * 0.012, uc + du, rng);
          }
        }
      }
      // cathedral district on both decks: a pyramid of lancets beneath the heart
      for (const side of [1, -1]) {
        const count = Math.round(130 * detail);
        for (let k = 0; k < count; k++) {
          const dth = rng.gauss(0, 0.052), da = rng.range(0.34, 0.68);
          const u = uc + dth;
          const fall = Math.exp(-dth * dth * 420) * (1 - Math.abs(da - 0.52) * 2.2);
          if (fall <= 0.03) continue;
          const p = keelPoint(u, da, keelDeck(da, side) * 0.98);
          const h = (0.012 + (side > 0 ? 0.24 : 0.15) * fall * rng.range(0.35, 1.0)) * cr.spireHeight;
          addSpire(rng.chance(0.7) ? 'lancet' : 'needle', p, [rhat[0] * 0.12, rhat[1] * 0.12, side], h, 0.0026 + h * 0.04, u, rng);
        }
        const d0 = keelPoint(uc, 0.55, keelDeck(0.55, side) * 0.9);
        addSpire('dome', d0, [0, 0, side], 0.05, 0.05, uc, rng, 0.9);
      }
      // crescent claws cradling the heart (echoes of the great crescent), opening away from the keel
      const claw = (e1, e2, sweep, radius, w0, z) => {
        const secs = [], horn = [];
        const n = 100;
        for (let i = 0; i < n; i++) {
          const v = i / (n - 1);
          const ang = 0.06 + v * sweep;
          const rr = radius * (1 - 0.14 * v);
          const c = add(add(heart, add(mul(e1, Math.cos(ang) * rr), mul(e2, Math.sin(ang) * rr))), mul(zhat, z * v));
          const outward = nrm(add(mul(e1, Math.cos(ang)), mul(e2, Math.sin(ang))));
          const side = nrm(crs(e1, e2));
          const wv = w0 * Math.pow(Math.max(0, 1 - v), 0.75) * (0.7 + 0.3 * Math.sin(v * 3.14159)) + 0.0011, hv = wv * 0.6;
          secs.push([[1, 0], [0.45, 0.8], [-0.35, 0.62], [-1, 0], [-0.35, -0.62], [0.45, -0.8]].map(([a, b]) => add(c, add(mul(outward, a * wv), mul(side, b * hv)))));
          horn.push(0);
        }
        loft(mesh, secs, [0, 5, 8, 8, 5, 0], horn, rng.next(), { centroid: true });
        const tip = secs[secs.length - 1][0];
        addGlint(tip, 0.0055, teal, 5.0, 0, 0.9, rng.next() * 6);
      };
      const inward = mul(rhat, -1);
      claw(inward, that, 2.5, 0.215, 0.021, 0.02);
      claw(inward, mul(that, -1), 2.5, 0.215, 0.021, 0.02);
      claw(inward, zhat, 1.95, 0.2, 0.012, 0.0);
      claw(inward, mul(zhat, -1), 1.75, 0.2, 0.011, 0.0);
      // pylon joining the claws to the keel
      const pylonStart = keelPoint(uc, 0.96, 0);
      const secs = [], horn = [];
      for (let i = 0; i < 16; i++) {
        const v = i / 15;
        const c = v3.lerp(pylonStart, add(heart, mul(rhat, -0.21)), v);
        const w = 0.024 - 0.012 * Math.sin(Math.PI * v);
        secs.push([[1, 0], [0, 1], [-1, 0], [0, -1]].map(([a, b]) => add(c, add(mul(that, a * w), mul(zhat, b * w * 0.7)))));
        horn.push(uc);
      }
      loft(mesh, secs, [0, 5, 0, 5], horn, 0.7, { centroid: true });
      addGlint(heart, 0.2, v3.lerp(teal, ivory, 0.2), 0.6, 3);
    }

    // ---- city blocks: streets of small buildings aligned with the arc -------------------------------------------
    {
      const rng = root.fork('blocks');
      const bands = [[0.835, 0.93, 1], [0.84, 0.93, -1], [0.55, 0.65, 1], [0.58, 0.68, -1], [0.43, 0.5, -1], [0.32, 0.4, 1], [0.2, 0.28, 1], [0.08, 0.15, 1]];
      const rows = Math.round(215 * detail * Math.min(1.4, cr.spires));
      for (let k = 0; k < rows; k++) {
        const [a0, a1, side] = rng.pick(bands);
        const ud = rng.range(-0.86, 0.86), a = rng.range(a0, a1);
        const n = rng.int(3, 12), gapU = rng.range(0.0045, 0.009);
        const baseH = rng.range(0.004, 0.015) * cr.spireHeight;
        for (let j = 0; j < n; j++) {
          const u = ud + (j - n / 2) * gapU;
          if (Math.abs(u) > 0.9 || Math.abs(u - uc) < 0.045) continue;
          const p = keelPoint(u, a, keelDeck(a, side) * 0.985);
          const th = u * Theta;
          const rad = [Math.cos(th), Math.sin(th), 0], tan = [-Math.sin(th), Math.cos(th), 0];
          const axis = a > 0.8 ? add(mul(rad, 0.65), [0, 0, side * 0.76]) : [0, 0, side];
          const env = Math.pow(Math.max(0, 1 - u * u), 0.45);
          const h = baseH * rng.range(0.45, 1.5) * env + 0.0025;
          addSpire('block', p, axis, h, rng.range(0.0032, 0.0072), u, rng, undefined, tan);
        }
      }
    }

    // ---- bastions: rhythmic clusters along the decks, the verses of the choir ---------------------------------
    {
      const rng = root.fork('bastions');
      for (let k = -5; k <= 5; k++) {
        if (k === 0) continue;
        const u = uc + k * (1.6 / (cr.harmonics + 2.5)) * rng.range(0.9, 1.1);
        if (Math.abs(u) > 0.84) continue;
        const env = Math.pow(1 - u * u, 0.6);
        for (const side of [1, -1]) {
          const a = side > 0 ? rng.range(0.5, 0.58) : rng.range(0.44, 0.6);
          const base = keelPoint(u, a, keelDeck(a, side) * 0.95);
          const rad = nrm([base[0], base[1], 0]);
          const up = [rad[0] * 0.1, rad[1] * 0.1, side];
          const H = (side > 0 ? 0.17 : 0.11) * env * cr.spireHeight * rng.range(0.75, 1.15);
          const dr = Math.min(0.034, H * 0.2 + 0.012);
          addSpire('dome', base, up, dr * 0.95, dr * 1.1, u, rng, 0.8);
          addSpire('lancet', base, up, H, 0.004 + H * 0.045, u, rng, 0.85);
          addGlint(add(base, mul(nrm(up), H - 0.008)), 0.0038, rng.chance(0.5) ? teal : ivory, 4.0, 0, rng.range(0.35, 0.8), rng.next() * TAU);
          const n = rng.int(6, 9), ring = 0.018 + H * 0.12;
          for (let j = 0; j < n; j++) {
            const phi = (j / n) * TAU;
            const uu = u + (Math.cos(phi) * ring) / (Theta * cr.radius);
            const aa = clamp(a + Math.sin(phi) * ring / cr.width, 0.04, 0.96);
            const q = keelPoint(uu, aa, keelDeck(aa, side) * 0.96);
            const h = H * (j % 2 ? 0.34 : 0.52) * rng.range(0.85, 1.15);
            addSpire(j % 2 ? 'needle' : 'blade', q, add(up, mul(nrm(sub(q, base)), 0.1)), h, j % 2 ? 0.0026 + h * 0.03 : 0.004 + h * 0.1, uu, rng);
          }
        }
      }
    }

    // ---- habitat arcs ----------------------------------------------------------------------------------------
    const arcs = [];
    {
      const rng = root.fork('arcs');
      const templates = [
        { r: -0.09, z: 0.135, lo: -0.66, hi: 0.78, w: 0.034, h: 0.011, inner: true, tx: 5 },
        { r: 0.27, z: -0.105, lo: -0.86, hi: 0.46, w: 0.044, h: 0.012, tx: -4 },
        { r: 0.075, z: 0.255, lo: -0.5, hi: 0.4, w: 0.019, h: 0.008, tx: 8 },
        { r: -0.13, z: -0.2, lo: -0.36, hi: 0.68, w: 0.017, h: 0.007, tx: -9 },
        { r: 0.47, z: 0.05, lo: -0.24, hi: 0.98, w: 0.0095, h: 0.0045, tx: 3, thin: true },
        { r: 0.37, z: 0.2, lo: -0.72, hi: -0.12, w: 0.011, h: 0.005, tx: -12, thin: true },
        { r: 0.2, z: 0.0, lo: -0.74, hi: 0.62, w: 0.015, h: 0.0065, tx: 37, thin: true, rib: true },
        { r: -0.06, z: 0.0, lo: -0.58, hi: 0.72, w: 0.012, h: 0.0055, tx: -44, thin: true, rib: true },
        { r: 0.3, z: 0.0, lo: -0.52, hi: 0.5, w: 0.009, h: 0.0045, tx: -31, thin: true, rib: true },
      ];
      const order = [0, 1, 4, 2, 3, 5];
      for (let k = 0; k < Math.round(cr.ribs); k++) order.push(6 + k);
      const lens = [[1, 0], [0.62, 0.72], [0, 1], [-0.62, 0.72], [-1, 0], [-0.62, -0.72], [0, -1], [0.62, -0.72]];
      const lensMats = [8, 2, 2, 8, 8, 0, 0, 8];
      for (let a = 0; a < order.length; a++) {
        if (a >= Math.round(cr.arcs) && a < 6) continue;
        const t = templates[order[a]];
        const mid = (keelShape(0).rI + keelShape(0).rO) / 2;
        const r = (t.rib ? (t.r > 0 ? keelShape(0).rO + t.r - 0.06 : keelShape(0).rI + t.r) : t.inner ? keelShape(0).rI + t.r : t.r < 0 ? keelShape(0).rI + t.r + 0.09 : mid + t.r) + rng.range(-0.025, 0.025);
        const z = t.z * rng.range(0.85, 1.2);
        const mirrored = rng.chance(0.5) ? -1 : 1;
        const lo = (mirrored > 0 ? t.lo : -t.hi) + rng.range(-0.07, 0.07), hi = (mirrored > 0 ? t.hi : -t.lo) + rng.range(-0.07, 0.07);
        const tiltX = t.tx * rng.range(0.6, 1.3) * DEG, tiltY = rng.range(-4, 4) * DEG;
        const rot = m3.mul(m3.rotX(tiltX), m3.rotY(tiltY));
        const wave = rng.range(0.0, 0.03), wf = rng.range(1.0, 2.4), wp = rng.next() * TAU;
        const point = (v, du = 0, dz = 0) => {
          const th = lerp(lo, hi, v) * Theta;
          const zz = z + wave * Math.sin(v * wf * Math.PI * 2 + wp);
          return m3.apply(rot, [Math.cos(th) * (r + du), Math.sin(th) * (r + du), zz + dz]);
        };
        // arcs break open around the heart, so nothing crosses it in front
        const gap = (v) => {
          const d = sub(point(v), heart);
          const along = dt(d, viewL);
          const dist = along > 0 ? v3.len(sub(d, mul(viewL, along))) : v3.len(d);
          return clamp((dist - 0.3) / 0.08, 0, 1);
        };
        const arc = { r, z, lo, hi, point, gap, w: t.w, h: t.h, thin: !!t.thin, rib: !!t.rib };
        arcs.push(arc);
        const N = Math.round(240 * Math.max(0.6, detail));
        const secs = [], horn = [];
        for (let i = 0; i < N; i++) {
          const v = i / (N - 1);
          const taper = Math.pow(Math.max(0, Math.sin(Math.PI * clamp(v, 0.001, 0.999))), 0.42) * gap(v);
          const w = t.w * taper + 0.0009 * gap(v), h = t.h * taper + 0.0007 * gap(v);
          secs.push(lens.map(([du, dz]) => point(v, du * w, dz * h)));
          horn.push(clamp(lerp(lo, hi, v), -1, 1));
        }
        loft(mesh, secs, lensMats, horn, rng.next(), { centroid: true });
        // a parallel hair-thin rail with cross ties
        if (!t.thin && rng.chance(0.45)) {
          const off = t.w * 2.1 * (rng.chance(0.5) ? 1 : -1);
          const rail = [], rh = [];
          for (let i = 0; i < N; i++) {
            const v = 0.04 + (0.92 * i) / (N - 1);
            const g = gap(v);
            rail.push([[1, 0], [0, 1], [-1, 0], [0, -1]].map(([du, dz]) => point(v, off + du * 0.0022 * g, dz * 0.0022 * g)));
            rh.push(clamp(lerp(lo, hi, v), -1, 1));
          }
          loft(mesh, rail, [5, 0, 5, 0], rh, rng.next(), { centroid: true });
          for (let v = 0.08; v < 0.92; v += 0.022 / Math.max(0.5, (hi - lo))) {
            if (gap(v) < 0.9) continue;
            const tie = [], th2 = [];
            for (let i = 0; i < 3; i++) {
              const c = point(v, lerp(0, off, i / 2), 0);
              tie.push([[1, 0], [0, 1], [-1, 0], [0, -1]].map(([du, dz]) => add(c, add(mul(nrm(sub(point(v + 0.002), point(v - 0.002))), du * 0.0014), [0, 0, dz * 0.0014]))));
              th2.push(clamp(lerp(lo, hi, v), -1, 1));
            }
            loft(mesh, tie, [10, 10, 10, 10], th2, rng.next(), { centroid: true });
          }
        }
        // pods and pinnacles beaded along the arc
        const pod = Geo.icosphere(2);
        const step = rng.range(0.045, 0.085) / Math.max(0.4, hi - lo);
        for (let v = rng.range(0.07, 0.12); v < 0.92; v += step * rng.range(0.7, 1.5)) {
          const u = clamp(lerp(lo, hi, v), -1, 1);
          const taper = Math.pow(Math.sin(Math.PI * v), 0.42);
          if (gap(v) < 0.9) continue;
          const c = point(v);
          const tang = nrm(sub(point(v + 0.003), point(v - 0.003)));
          const rad = nrm([c[0], c[1], 0]), zz = nrm(crs(rad, tang));
          if (rng.chance(t.thin ? 0.25 : 0.42)) {
            const s = Math.min(0.024, t.w * rng.range(0.4, 0.75)) * taper;
            const g = Geo.transform(pod, m4.compose(mul(rad, s * 0.9), mul(tang, s * rng.range(1.0, 2.2)), mul(zz, s * 0.62), c));
            mesh.add(g, [9, u, 0, rng.next()]);
            const ring = Geo.transform(Geo.torus(1.06, 0.09, 24, 5), m4.compose(mul(rad, s * 0.9), mul(zz, s * 0.62), mul(tang, -s * 0.5), c));
            mesh.add(ring, [5, u, 0, rng.next()]);
          } else {
            const side = rng.chance(0.6) ? 1 : -1;
            const n = rng.int(1, 4);
            for (let k = 0; k < n; k++) {
              const p = point(v + k * 0.006, rng.range(-0.5, 0.5) * t.w, side * t.h * taper * 0.8);
              const hh = rng.range(0.008, t.thin ? 0.028 : 0.05) * taper * cr.spireHeight * (k === 0 ? 1.3 : 0.7);
              addSpire(rng.chance(0.55) ? 'needle' : 'lancet', p, add(mul(zz, side), mul(rad, rng.range(-0.15, 0.15))), hh, 0.0016 + hh * 0.045, u, rng);
            }
          }
        }
        // shuttles gliding along this arc
        const sh = rng.int(2, 4);
        for (let k = 0; k < sh; k++) {
          const radius = r + rng.range(-0.05, 0.07), zs = z + rng.range(-0.03, 0.05), rate = rng.range(0.006, 0.016) * (rng.chance(0.5) ? 1 : -1), phase = rng.next();
          const span = Math.max(Math.abs(lo), Math.abs(hi)) * Theta * 0.9;
          const col = rng.chance(0.5) ? warm : ivory;
          for (let j = 0; j < 7; j++) addGlint([radius, 0, zs], 0.0042 * (1 - j * 0.1), col, 4.2 * Math.pow(0.62, j), 1, rate, phase - Math.sign(rate) * j * 0.0021, span);
        }
      }
      // keel traffic
      for (let k = 0; k < 14; k++) {
        const radius = R0 + rng.range(-0.36, 0.12), zs = rng.range(-0.18, 0.2), rate = rng.range(0.005, 0.014) * (rng.chance(0.5) ? 1 : -1), phase = rng.next();
        const col = rng.weighted([[warm, 2], [ivory, 2], [teal, 1]]);
        for (let j = 0; j < 6; j++) addGlint([radius, 0, zs], 0.0036 * (1 - j * 0.1), col, 3.6 * Math.pow(0.6, j), 1, rate, phase - Math.sign(rate) * j * 0.0024, Theta * 0.9);
      }
    }

    // ---- bridges between the keel and the arcs -----------------------------------------------------------------
    {
      const rng = root.fork('bridges');
      for (const arc of arcs) {
        if (arc.thin && !arc.rib && rng.chance(0.5)) continue;
        const count = arc.rib ? 3 : arc.thin ? 4 : rng.int(5, 9);
        for (let b = 0; b < count; b++) {
          const v = arc.rib ? clamp(-arc.lo / (arc.hi - arc.lo) + rng.range(-0.1, 0.1), 0.1, 0.9) : rng.range(0.1, 0.9);
          if (arc.gap(v) < 0.9) continue;
          const end = arc.point(v);
          const u = clamp(lerp(arc.lo, arc.hi, v) + rng.range(-0.025, 0.025), -0.9, 0.9);
          const rad = Math.hypot(end[0], end[1]);
          const ks2 = keelShape(u);
          const a = rad < ks2.rI ? 0.03 : rad > ks2.rO ? 0.97 : 0.52;
          const side = end[2] > ks2.z ? 1 : -1;
          const start = keelPoint(u, a, a === 0.52 ? keelDeck(0.52, side) : 0);
          const ctrl = add(mul(add(start, end), 0.5), [0, 0, side * rng.range(0.01, 0.05)]);
          const bez = (t) => add(add(mul(start, (1 - t) * (1 - t)), mul(ctrl, 2 * t * (1 - t))), mul(end, t * t));
          const secs = [], horn = [];
          for (let i = 0; i < 20; i++) {
            const t = i / 19;
            const c = bez(t), tg = nrm(sub(bez(Math.min(1, t + 0.01)), bez(Math.max(0, t - 0.01))));
            const nA = nrm(crs(tg, Math.abs(tg[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), nB = crs(tg, nA);
            const w = 0.0021 * (1 + 1.6 * Math.pow(Math.abs(t - 0.5) * 2, 4));
            secs.push([[1, 0], [0, 1], [-1, 0], [0, -1]].map(([x, y]) => add(c, add(mul(nA, x * w), mul(nB, y * w)))));
            horn.push(u);
          }
          loft(mesh, secs, [10, 10, 10, 10], horn, rng.next(), { centroid: true });
        }
      }
    }

    // ---- bounds (for the shadow map) ------------------------------------------------------------------------------
    let bound = 0;
    for (let k = 0; k < mesh.p.length; k += 3) bound = Math.max(bound, Math.hypot(mesh.p[k], mesh.p[k + 1], mesh.p[k + 2]));
    for (const list of Object.values(spires)) for (let k = 0; k < list.length; k += 12) bound = Math.max(bound, Math.hypot(list[k], list[k + 1], list[k + 2]) + list[k + 3]);

    const full = mesh.build();
    return { mesh: splitByHorn(full, false), horns: splitByHorn(full, true), spires, sprites, heart, heartAxis: mul(rhat, -1), rhat, that, bound, Theta, arcs };
  }

  /** the triangles near the horns (|horn parameter| >= 0.4), or all the others */
  function splitByHorn(g, horns) {
    const map = new Int32Array(g.positions.length / 3).fill(-1);
    const pos = [], nor = [], uv = [], ext = [], idx = [];
    for (let t = 0; t < g.indices.length; t += 3) {
      const tri = [g.indices[t], g.indices[t + 1], g.indices[t + 2]];
      if (tri.some((v) => Math.abs(g.extra[v * 4 + 1]) >= 0.4) !== horns) continue;
      for (const v of tri) {
        if (map[v] < 0) {
          map[v] = pos.length / 3;
          for (let k = 0; k < 3; k++) { pos.push(g.positions[v * 3 + k]); nor.push(g.normals[v * 3 + k]); }
          uv.push(g.uvs[v * 2], g.uvs[v * 2 + 1]);
          for (let k = 0; k < 4; k++) ext.push(g.extra[v * 4 + k]);
        }
        idx.push(map[v]);
      }
    }
    return { positions: new Float32Array(pos), normals: new Float32Array(nor), uvs: new Float32Array(uv), extra: new Float32Array(ext), indices: new Uint32Array(idx) };
  }

  /** hex plates (thin prisms) and one instance per cell of the Goldberg tiling */
  function hexPrism() {
    const mesh = new Mesh();
    const corner = (k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)];
    for (const [y, ny, face] of [[0.5, 1, 0], [-0.5, -1, 2]]) {
      const c = mesh.vert([0, y, 0], [0, ny, 0], 0, 0, [face, 0, 0, 0]);
      for (let k = 0; k <= 6; k++) { const [x, z] = corner(k); mesh.vert([x, y, z], [0, ny, 0], x, z, [face, 0, 0, 0]); }
      for (let k = 0; k < 6; k++) mesh.i.push(c, c + 1 + k, c + 2 + k);
    }
    for (let k = 0; k < 6; k++) {
      const [x0, z0] = corner(k), [x1, z1] = corner(k + 1);
      const n = nrm([(x0 + x1) / 2, 0, (z0 + z1) / 2]);
      const b = mesh.vert([x0, -0.5, z0], n, x0, z0, [1, 0, 0, 0]);
      mesh.vert([x1, -0.5, z1], n, x1, z1, [1, 0, 0, 0]);
      mesh.vert([x0, 0.5, z0], n, x0, z0, [1, 0, 0, 0]);
      mesh.vert([x1, 0.5, z1], n, x1, z1, [1, 0, 0, 0]);
      mesh.quad(b, b + 1, b + 2, b + 3);
    }
    return mesh.build();
  }
  function goldbergCells(N, seed) {
    const P = (1 + Math.sqrt(5)) / 2;
    const base = [
      [[0, 1, P], [1, P, 0], [P, 0, 1]], [[0, 1, P], [0, -1, P], [P, 0, 1]],
      [[1, P, 0], [-1, P, 0], [0, 1, P]], [[P, 0, 1], [P, 0, -1], [1, P, 0]],
    ];
    const seen = new Set(), faces = new Set(), out = [];
    const rng = WS.core.rng.create((seed ^ 0x77a1) >>> 0);
    for (let s = 0; s < 8; s++) {
      const sg = [s & 1 ? -1 : 1, s & 2 ? -1 : 1, s & 4 ? -1 : 1];
      for (const f of base) {
        const v = f.map((q) => q.map((c, i) => c * sg[i]));
        const key = v.map((q) => q.map((c) => Math.round(c * 100)).join(',')).sort().join('|');
        if (faces.has(key)) continue;
        faces.add(key);
        for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
          const k = N - i - j;
          const p = [0, 1, 2].map((c) => (i * v[0][c] + j * v[1][c] + k * v[2][c]) / N);
          const d = nrm(p);
          const id = d.map((c) => Math.round(c * 2000)).join(',');
          if (seen.has(id)) continue;
          seen.add(id);
          const toward = i > 0 ? [0, 1, 2].map((c) => ((i - 1) * v[0][c] + (j + 1) * v[1][c] + k * v[2][c]) / N) : [0, 1, 2].map((c) => ((i + 1) * v[0][c] + (j - 1) * v[1][c] + k * v[2][c]) / N);
          let t = sub(nrm(toward), d);
          t = nrm(sub(t, mul(d, dt(t, d))));
          t = v3.rotate(t, d, Math.PI / 6);
          out.push(d[0], d[1], d[2], rng.next(), t[0], t[1], t[2], rng.next());
        }
      }
    }
    return new Float32Array(out);
  }

  // ===============================================================================================================
  // the instance
  // ===============================================================================================================
  class CrescentWorld {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.glu = ctx.glu;
      this.gl = ctx.glu.gl;
      this.spec = spec;
      const id = ctx.quality.id;
      this.detail = { low: 0.55, medium: 0.8, high: 1.0, ultra: 1.2, max: 2.4 }[id] || 1;
      this.samples = id === 'low' ? 2 : 4;
      this.shadowSize = Math.min({ low: 1024, medium: 1536, high: 2048, ultra: 3072, max: 6144 }[id] || 2048, this.glu.maxTextureSize);
      this.moteCount = { low: 4000, medium: 6000, high: 8500, ultra: 12000, max: 24000 }[id] || 8500;
      this.needsRedraw = false;
      this.msaa = null;
      this.maps = null;
      this.baked = false;
      this.mapSize = Math.min({ low: 256, medium: 512, high: 1024, ultra: 1536, max: 4608 }[id] || 1024, this.glu.maxCubeSize);
      this.disposed = false;
      this.compile();
      this.build();
      this.derive(spec);
    }

    compile() {
      const glu = this.glu;
      const p = (vs, fs, name, defines) => WS.core.Passes.program(glu, vs, fs, { name: 'crescent-' + name, defines });
      this.programs = {
        struct: p(STRUCT_VS, STRUCT_FS, 'keel'),
        spire: p(SPIRE_VS, SPIRE_FS, 'spires'),
        preStruct: p(STRUCT_VS, PRE_FS, 'depth-keel'),
        preSpire: p(SPIRE_VS, PRE_FS, 'depth-spires'),
        depth: p(DEPTH_VS, DEPTH_FS, 'shadow'),
        depthSpire: p(DEPTH_SPIRE_VS, DEPTH_FS, 'shadow-spires'),
        echo: p(ECHO_VS, ECHO_FS, 'echo'),
        solid: WS.core.Passes.screen(glu, PLANET_FS, { name: 'crescent-world-solid', defines: { PASS_SOLID: true } }),
        phased: WS.core.Passes.screen(glu, PLANET_FS, { name: 'crescent-world-phased' }),
        shard: p(SHARD_VS, SHARD_FS, 'plates'),
        heart: p(HEART_VS, HEART_FS, 'heart'),
        ring: p(RING_VS, RING_FS, 'choir-rings'),
        ripple: p(RING_VS, RIPPLE_FS, 'ripples'),
        ribbon: p(RIBBON_VS, RIBBON_FS, 'ribbons'),
        mote: p(MOTE_VS, MOTE_FS, 'motes'),
        sprite: p(SPRITE_VS, SPRITE_FS, 'glints'),
        moon: p(MOON_VS, MOON_FS, 'moonlet'),
        composite: WS.core.Passes.screen(glu, COMPOSITE_FS, { name: 'crescent-composite' }),
        bakeSurface: WS.core.Passes.screen(glu, BAKE_FS, { name: 'crescent-bake-surface', defines: { BAKE_SURFACE: true } }),
        bakeMask: WS.core.Passes.screen(glu, BAKE_FS, { name: 'crescent-bake-masks' }),
      };
      this.programList = Object.values(this.programs);
    }

    /** queue the cube-map bake of the world's static fields (seed + palette dependent) */
    startBake() {
      const glu = this.glu, size = this.mapSize, half = Math.min(Math.max(256, size >> 1), this.glu.maxCubeSize);
      const cube = (s, format, mipmaps) => glu.textureCube({ size: s, format, mipmaps });
      this.maps = {
        albedo: cube(size, 'srgb8a8', true), normal: cube(size, 'rgb10a2', true), detail: cube(size, 'rgba8', true),
        lines: cube(size, 'rgba8', false), mask: cube(half, 'rgba8', false), warp: cube(half, 'rgb10a2', false),
      };
      const uniforms = { uSeed: this.spec.noiseSeed >>> 0, uCrustA: this.col.crustA, uCrustB: this.col.crustB, uIvory: this.col.ivory };
      const m = this.maps;
      glu.bakeCube({ queue: this.ctx.queue, owner: this, program: this.programs.bakeSurface, targets: [m.albedo, m.normal, m.detail, m.lines], uniforms, tile: 512, cost: 1.2 });
      this.ctx.queue.push(() => { m.albedo.generateMipmaps(); m.normal.generateMipmaps(); m.detail.generateMipmaps(); }, { cost: 0.5, owner: this, barrier: true });
      glu.bakeCube({ queue: this.ctx.queue, owner: this, program: this.programs.bakeMask, targets: [m.mask, m.warp], uniforms, tile: 512, cost: 0.8, onDone: () => { this.baked = true; this.needsRedraw = true; } });
      this.bakeTasks = this.ctx.queue.pending(this);
    }

    getMaps() {
      const m = this.maps;
      if (!this.baked || !m) return [];
      return [
        { name: 'albedo', label: 'Crust albedo (alpha: frost)', texture: m.albedo, kind: 'color' },
        { name: 'normal', label: 'Crust normals', texture: m.normal, kind: 'normal' },
        { name: 'crust_detail', label: 'Detail (song regions, broken lines, medium, large)', texture: m.detail, kind: 'data' },
        { name: 'crust_channels', label: 'Channels (fracture, web, crack distances, settlements)', texture: m.lines, kind: 'data' },
        { name: 'phase_masks', label: 'Phase masks (front warp, fracture, web, line colour)', texture: m.mask, kind: 'data' },
      ];
    }

    build() {
      const glu = this.glu, gl = this.gl, spec = this.spec, cr = spec.crescent;
      const san = buildSanctuary(spec, this.detail);
      this.san = san;
      this.meshes = [];
      const keep = (m) => { this.meshes.push(m); return m; };
      this.staticMesh = keep(Geo.upload(glu, san.mesh));
      this.hornMesh = keep(Geo.upload(glu, san.horns));
      // instanced spires
      this.spireSets = [];
      for (const [type, data] of Object.entries(san.spires)) {
        const count = data.length / 12;
        if (!count) continue;
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        const inst = [0, 1, 2].map((k) => ({ loc: 4 + k, buffer: buf, size: 4, stride: 48, offset: k * 16 }));
        this.spireSets.push({ mesh: keep(Geo.upload(glu, SPIRE_TYPES[type](), inst)), count });
      }
      // glints (beacons, shuttles, singers, halo) -- singers are added in derive()
      this.rings = this.makeRings();
      const sprites = san.sprites.slice();
      this.spriteStatic = sprites;
      // lifting plates
      const cells = goldbergCells(cr.hexFreq, spec.noiseSeed);
      this.shardCount = cells.length / 8;
      const sbuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, sbuf);
      gl.bufferData(gl.ARRAY_BUFFER, cells, gl.STATIC_DRAW);
      this.shardMesh = keep(Geo.upload(glu, hexPrism(), [{ loc: 4, buffer: sbuf, size: 4, stride: 32, offset: 0 }, { loc: 5, buffer: sbuf, size: 4, stride: 32, offset: 16 }]));
      // a moonlet for the sanctuaries that have one
      this.moonMesh = keep(Geo.upload(glu, Geo.icosphere(3)));
      // heart: bipyramid crystal, little satellite crystals and three gyroscopic rings
      this.crystal = keep(Geo.upload(glu, this.makeCrystal(Math.round(cr.heartFacets || 7), 0.044, 0.115)));
      this.gyros = [[0.112, 0.004], [0.14, 0.0031], [0.17, 0.0024]].map(([R, r], i) => keep(Geo.upload(glu, Geo.tag(Geo.torus(R, r, 200, 8), i))));
      // ring / ripple band and ribbon grid
      this.band = keep(Geo.upload(glu, Geo.surface(360, 1, (u, v) => ({ p: [u, v, 0], n: [0, 0, 1], uv: [u, v] }))));
      this.ribbonGrid = keep(Geo.upload(glu, Geo.surface(360, 10, (u, v) => ({ p: [u, v, 0], n: [0, 0, 1], uv: [u, v] }))));
    }

    makeCrystal(sides, r, h) {
      const mesh = new Mesh();
      let id = 0;
      const crystal = (cx, cy, cz, rr, hh, n, twist) => {
        const ring = [];
        for (let k = 0; k <= n; k++) { const a = (k / n) * TAU + twist, w = (k % n) % 2 ? 0.8 : 1; ring.push([cx + Math.cos(a) * rr * w, cy, cz + Math.sin(a) * rr * w]); }
        for (const [tip, order] of [[[cx, cy + hh, cz], 1], [[cx, cy - hh * 0.72, cz], -1]]) {
          for (let k = 0; k < n; k++) {
            const a = ring[order > 0 ? k : k + 1], b = ring[order > 0 ? k + 1 : k];
            let nn = nrm(crs(sub(tip, a), sub(b, a)));
            const mid = mul(add(add(a, b), tip), 1 / 3);
            if (dt(nn, sub(mid, [cx, cy, cz])) < 0) nn = mul(nn, -1);
            const i0 = mesh.vert(a, nn, 0, 0, [id, 0, 0, 0]);
            mesh.vert(b, nn, 1, 0, [id, 0, 0, 0]);
            mesh.vert(tip, nn, 0.5, 1, [id, 0, 0, 0]);
            mesh.i.push(i0, i0 + 1, i0 + 2);
            id++;
          }
        }
      };
      crystal(0, 0, 0, r, h, sides, 0);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * TAU;
        crystal(Math.cos(a) * 0.074, Math.sin(a * 2.0) * 0.036, Math.sin(a) * 0.074, 0.007, 0.021, 5, a);
      }
      return mesh.build();
    }

    makeRings() {
      const cr = this.spec.crescent;
      const rng = WS.core.rng.create((this.spec.noiseSeed ^ 0x51e9) >>> 0);
      const rings = [];
      const radii = [1.98, 2.17, 2.52, 2.9, 3.18];
      for (let i = 0; i < Math.min(radii.length, Math.round(cr.rings)); i++) {
        const w = i === 0 ? 0.07 : rng.range(0.035, 0.08);
        const o = () => rng.range(-0.42, 0.42) * w;
        rings.push({
          R: radii[i] + rng.range(-0.05, 0.05),
          w,
          // normal in the composition frame: tilted so each ring reads as a different ellipse
          tilt: i === 0 ? [rng.range(58, 72), rng.range(-30, 30)] : [rng.range(35, 82), rng.range(-180, 180)],
          lines: [[o(), o(), rng.range(0.0007, 0.0011), rng.range(0.0003, 0.0006)], [o(), o(), rng.range(0.0014, 0.0022), rng.range(0.0003, 0.0006)]],
          style: [rng.pick([12, 16, 18, 24, 32]), rng.range(0.12, 0.4) * (rng.chance(0.5) ? 1 : -1), [0.3, 0.2, 0.15, 0.12, 0.1][i], i + 1 + rng.int(0, 5) * 4],
          singers: i === 0 ? 48 : i === 2 ? 22 : 0,
        });
      }
      return rings;
    }

    /** everything that depends on live parameters */
    derive(spec) {
      this.spec = spec;
      const cr = spec.crescent, gl = this.gl;
      const pal = PALETTES[cr.palette] || PALETTES.aurora;
      const col = Object.fromEntries(Object.entries(pal).filter(([k]) => k !== 'label').map(([k, v]) => [k, C.hex(v)]));
      if (cr.colors) for (const k in cr.colors) col[k] = cr.colors[k];
      this.col = col;
      // composition frame of the default view
      const { R, U, B, arcAngle, flip, structRot } = composition(spec);
      this.basis = { R, U, B };
      const comp = (x, y, z) => add(add(mul(R, x), mul(U, y)), mul(B, z));
      this.structRot = structRot;
      this.structInv = m3.transpose(structRot);
      this.cradleDir = m3.apply(this.structRot, [1, 0, 0]);
      this.phaseAxis = nrm(comp(Math.cos(arcAngle) * 0.74, Math.sin(arcAngle) * 0.74, 0.68));
      this.voices = [
        nrm(add(this.phaseAxis, comp(0.55, -0.1, 0.2))),
        nrm(add(this.phaseAxis, comp(-0.3, 0.5, -0.1))),
        nrm(add(this.phaseAxis, comp(-0.1, -0.35, 0.3))),
      ];
      this.fillDir = nrm(comp(-0.42 * flip, 0.5, 0.76));
      this.upDir = U;
      // moonlet: a quiet companion in the sanctuary plane, kept near the horizontal edges of the default frame
      const maRaw = ((spec.noiseSeed >>> 0) % 6283) / 1000;
      const ma = (maRaw < Math.PI ? 0 : Math.PI) + (((maRaw * 0.6180339887) % 1) - 0.5) * 0.7;
      this.moon = {
        center: add(add(mul(R, Math.cos(ma) * (cr.moonletOrbit ?? 2.3)), mul(U, Math.sin(ma) * (cr.moonletOrbit ?? 2.3))), mul(B, -0.2)),
        angle: ma,
        seed: ma * 0.37,
        direction: maRaw < Math.PI ? 1 : -1,
      };
      this.heartWorld = m3.apply(this.structRot, this.san.heart);
      this.corePos = mul(this.phaseAxis, 0.62);
      const wr = WS.core.rng.create((spec.noiseSeed ^ 0x3d17) >>> 0);
      const waves = [];
      for (let i = 0; i < 6; i++) waves.push(...wr.unitVector());
      this.waves = new Float32Array(waves);
      // ring frames (composition space -> world)
      for (const ring of this.rings) {
        const [inc, az] = ring.tilt;
        const n = nrm(comp(Math.sin(inc * DEG) * Math.cos((az + arcAngle / DEG + 90) * DEG), Math.sin(inc * DEG) * Math.sin((az + arcAngle / DEG + 90) * DEG), Math.cos(inc * DEG)));
        const e1 = v3.perp(n);
        ring.e1 = e1; ring.e2 = crs(n, e1);
      }
      // glint buffer (static glints + the singers on the choir rings)
      const sprites = this.spriteStatic.slice();
      for (const ring of this.rings) {
        for (let j = 0; j < ring.singers; j++) {
          const a = (j / ring.singers) * TAU;
          const p = add(mul(ring.e1, Math.cos(a) * ring.R), mul(ring.e2, Math.sin(a) * ring.R));
          const c = j % 6 === 0 ? col.ivory : j % 2 ? col.teal : col.violet;
          sprites.push(p[0], p[1], p[2], j % 6 === 0 ? 0.011 : 0.007, c[0], c[1], c[2], j % 6 === 0 ? 5.0 : 3.2, 2, 0.9, (j / ring.singers) * TAU * 3, 0);
        }
      }
      if (this.spriteBuf) { gl.deleteVertexArray(this.spriteVao); gl.deleteBuffer(this.spriteBuf); }
      this.spriteCount = sprites.length / 12;
      this.spriteBuf = gl.createBuffer();
      this.spriteVao = gl.createVertexArray();
      gl.bindVertexArray(this.spriteVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sprites), gl.STATIC_DRAW);
      for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(4 + k); gl.vertexAttribPointer(4 + k, 4, gl.FLOAT, false, 48, k * 16); gl.vertexAttribDivisor(4 + k, 1); }
      gl.bindVertexArray(null);
      // aurora ribbons
      const rr = WS.core.rng.create((spec.noiseSeed ^ 0x6b21) >>> 0);
      this.ribbons = [];
      const n = Math.round(cr.ribbons);
      for (let i = 0; i < n; i++) {
        let axis, th0, sweep, r0, r1, width, intensity, height;
        if (i === 0) {        // a great arc rising from the reliquary over the top of the world
          axis = nrm(add(B, mul(this.basis.U, rr.range(-0.25, 0.25))));
          axis = nrm(add(axis, mul(R, rr.range(-0.45, 0.45))));
          th0 = Math.atan2(0, 1); sweep = rr.range(2.6, 3.6) * flip; r0 = 1.22; r1 = rr.range(1.72, 2.05); width = rr.range(0.2, 0.27); intensity = 1.0; height = -0.1;
        } else {
          const ax = rr.unitVector();
          axis = nrm(add(mul(this.basis.U, 1.0), mul(comp(ax[0], ax[1], ax[2]), 0.75)));
          th0 = rr.range(0, TAU); sweep = rr.range(1.8, 3.9) * (rr.chance(0.5) ? 1 : -1);
          r0 = rr.range(1.1, 1.45); r1 = rr.range(1.15, 1.9); width = rr.range(0.1, 0.2); intensity = rr.range(0.45, 0.85); height = rr.range(-0.55, 0.55);
        }
        let e1;
        if (i === 0) { const h = nrm(sub(this.heartWorld, mul(axis, dt(this.heartWorld, axis)))); e1 = h; }
        else e1 = v3.perp(axis);
        const e2 = crs(axis, e1);
        if (i === 0) th0 = 0.05;
        this.ribbons.push({ axis, e1, e2, path: [r0, r1, th0, sweep], wave: [rr.range(0.05, 0.15), rr.range(0.4, 0.9), rr.next() * TAU, width], shift: [height, rr.range(-0.45, 0.45), 0], seed: rr.next() * 10, intensity, len: Math.abs(sweep) * (r0 + r1) * 0.5 });
      }
      // light evaporating off the phasing horn tips
      const sx = m3.apply(structRot, [1, 0, 0]), sy = m3.apply(structRot, [0, 1, 0]), sz = m3.apply(structRot, [0, 0, 1]);
      const Theta = this.san.Theta, mid = cr.radius - cr.width * 0.3;
      const strength = this.dissolve();
      for (const [k, side] of [[0, 1], [1, -1]]) {
        const s = strength[k];
        if (s <= 0.05) continue;
        const th0 = side * Theta * (1 - 0.34 * s), sweep = side * Theta * (0.34 * s + 0.2);
        const lift = cr.bend * 0.8;
        this.ribbons.push({ axis: sz, e1: sx, e2: sy, path: [mid, mid + 0.1, th0, sweep], wave: [0.035, 1.1, rr.next() * TAU, 0.12 + 0.07 * s], shift: [lift, rr.range(-0.3, 0.3), 0], seed: rr.next() * 10, intensity: 0.45 + 0.6 * s, len: Math.abs(sweep) * mid });
      }
      this.shadowDirty = true;
    }

    // ---- contract -------------------------------------------------------------------------------------------------
    get progress() {
      if (this.isReady()) return 1;
      const compiled = this.programList.reduce((n, p) => n + (p.ready() ? 1 : 0), 0) / this.programList.length;
      const baked = this.bakeTasks ? 1 - this.ctx.queue.pending(this) / this.bakeTasks : 0;
      return 0.05 + 0.45 * compiled + 0.45 * Math.max(0, baked);
    }
    isReady() {
      if (!this.ready) this.ready = this.baked && this.programList.every((p) => p.ready());
      return this.ready;
    }
    isComplete() { return this.isReady(); }
    update() {
      if (this.disposed) return;
      if (!this.checked && this.programList.every((p) => p.ready())) {
        this.checked = true;
        for (const p of this.programList) p.check();   // surface build errors through the engine
      }
      if (this.checked && !this.maps) this.startBake();
    }

    cameraDefaults() {
      const c = this.spec.camera;
      // the default shot is composed for landscape screens: step back on narrow (portrait) ones
      const el = this.ctx.engine?.canvas, aspect = el && el.clientHeight ? el.clientWidth / el.clientHeight : 1.6;
      const distance = Math.min(c.maxDistance ?? 30, c.distance * clamp(1.12 / aspect, 1, 2));
      return { distance, yaw: c.yaw, pitch: c.pitch, fov: c.fov, minDistance: c.minDistance ?? 1.16, maxDistance: c.maxDistance ?? 30, surfaceRadius: 1.0, target: c.target || [0, 0, 0], pan: true };
    }

    controls() {
      return [
        { path: 'crescent.palette', label: 'Palette', group: 'Sanctuary', type: 'select', options: Object.entries(PALETTES).map(([value, p]) => ({ value, label: p.label })) },
        { path: 'crescent.phase', label: 'Phased matter', group: 'Sanctuary', min: 0, max: 1, step: 0.01 },
        { path: 'crescent.shimmer', label: 'Phase shimmer', group: 'Sanctuary', min: 0, max: 2.5, step: 0.05 },
        { path: 'crescent.erosion', label: 'Horn dissolution', group: 'Sanctuary', min: 0, max: 1.4, step: 0.05 },
        { path: 'crescent.lights', label: 'Interior lights', group: 'Sanctuary', min: 0, max: 2.5, step: 0.05 },
        { path: 'crescent.heart', label: 'Heart radiance', group: 'Sanctuary', min: 0, max: 2.5, step: 0.05 },
        { path: 'crescent.choir', label: 'Choir resonance', group: 'Choir', min: 0, max: 2.5, step: 0.05 },
        { path: 'crescent.aurora', label: 'Aurora ribbons', group: 'Choir', min: 0, max: 2.5, step: 0.05 },
        { path: 'crescent.motes', label: 'Drifting motes', group: 'Choir', min: 0, max: 2.5, step: 0.05 },
        { path: 'crescent.glow', label: 'Limb radiance', group: 'World', min: 0, max: 2.5, step: 0.05 },
        { path: 'crescent.span', label: 'Crescent span (deg)', group: 'Architecture', min: 150, max: 270, step: 1 },
        { path: 'crescent.width', label: 'Keel width', group: 'Architecture', min: 0.2, max: 0.5, step: 0.005 },
        { path: 'crescent.spires', label: 'Spire density', group: 'Architecture', min: 0.2, max: 1.6, step: 0.05 },
        { path: 'crescent.spireHeight', label: 'Spire height', group: 'Architecture', min: 0.4, max: 1.8, step: 0.05 },
        { path: 'crescent.harmonics', label: 'Choir harmonics', group: 'Architecture', min: 1, max: 9, step: 1 },
        { path: 'crescent.arcs', label: 'Habitat arcs', group: 'Architecture', min: 0, max: 6, step: 1 },
        { path: 'crescent.ribs', label: 'Crescent ribs', group: 'Architecture', min: 0, max: 3, step: 1 },
        { path: 'crescent.push', label: 'Plane tilt', group: 'Architecture', min: -30, max: 36, step: 1 },
        { path: 'crescent.roll', label: 'Plane roll', group: 'Architecture', min: -45, max: 45, step: 1 },
      ];
    }

    onSpecChange(spec, paths = []) {
      // palette and geometry changes rebuild (colours are baked into the maps and glints)
      // anchor each key: 'heart' must not swallow heartFacets (crystal geometry), and plane tilt/roll
      // feed the static mesh transform, so both belong on the rebuild path
      const live = /^(crescent\.(?:phase|shimmer|erosion|lights|heart|choir|aurora|motes|glow|arcOffset|dissolve)(?:\.|$)|display\.|star\.|sky\.)/;
      if (!paths.length || !paths.every((p) => live.test(p))) return false;
      this.derive(spec);
      this.needsRedraw = true;
      return true;
    }

    // ---- rendering --------------------------------------------------------------------------------------------------
    ensureTargets(w, h) {
      const gl = this.gl, glu = this.glu;
      if (this.msaa && this.msaa.w === w && this.msaa.h === h) return;
      this.disposeTargets();
      const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
      const samples = Math.min(this.samples, supported && supported.length ? supported[0] : 0);
      const rb = (format) => {
        const b = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, b);
        if (samples > 1) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
        else gl.renderbufferStorage(gl.RENDERBUFFER, format, w, h);
        return b;
      };
      const color = rb(gl.RGBA16F), depth = rb(gl.DEPTH_COMPONENT24);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('crescent: multisample target incomplete');
      const resolve = glu.texture2D({ width: w, height: h, format: 'rgba16f', filter: 'nearest' });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.msaa = { w, h, samples, color, depth, fbo, resolve };
    }
    disposeTargets() {
      const m = this.msaa;
      if (!m) return;
      const gl = this.gl;
      gl.deleteFramebuffer(m.fbo);
      gl.deleteRenderbuffer(m.color);
      gl.deleteRenderbuffer(m.depth);
      m.resolve.dispose();
      this.msaa = null;
    }
    ensureShadow() {
      if (this.shadow) return;
      const gl = this.gl;
      const size = this.shadowSize;
      const tex = this.glu.texture2D({ width: size, height: size, format: 'depth24' });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex.handle);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex.handle, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.shadow = { tex, fbo, size, matrix: null, key: '' };
    }
    renderShadow(sunDir, common) {
      this.ensureShadow();
      const gl = this.gl, glu = this.glu, s = this.shadow;
      const L = nrm(m3.apply(this.structInv, sunDir));
      const key = L.map((v) => v.toFixed(4)).join(',') + '|' + this.dissolve().join(',');
      if (!this.shadowDirty && key === s.key) return;
      s.key = key;
      this.shadowDirty = false;
      const R = this.san.bound + 0.05;
      const up = Math.abs(L[2]) < 0.95 ? [0, 0, 1] : [0, 1, 0];
      const view = m4.lookAt(mul(L, R + 1), [0, 0, 0], up);
      const proj = m4.ortho(-R, R, -R, R, 0.5, 2 * R + 1.5);
      s.matrix = m4.mul(proj, view);
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo);
      gl.viewport(0, 0, s.size, s.size);
      glu.resetState();
      glu.depth(true, true);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 3);
      const u = { ...common, uShadowMat: s.matrix };
      this.programs.depth.use().set(u);
      this.staticMesh.draw();
      this.hornMesh.draw();
      this.programs.depthSpire.use().set(u);
      for (const set of this.spireSets) set.mesh.draw(set.count);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      glu.resetState();
    }

    /** per-horn dissolve strength (seeded base x live 'erosion' control) */
    dissolve() {
      const cr = this.spec.crescent, k = cr.erosion ?? 1;
      return [clamp(cr.dissolve[0] * k, 0, 1), clamp(cr.dissolve[1] * k, 0, 1)];
    }

    uniforms(frame) {
      const cr = this.spec.crescent, col = this.col, t = frame.time;
      const rotation = frame.rotation;
      const coreRot = m3.mul(m3.rotY(-t * 0.035), m3.rotX(0.4 + t * 0.008));
      return {
        ...frame.uniforms,
        uTeal: col.teal, uViolet: col.violet, uIvory: col.ivory, uWarm: col.warm, uDeep: col.deep,
        uCrustA: col.crustA, uCrustB: col.crustB, uAtmoA: col.atmoA, uAtmoB: col.atmoB,
        uStructRot: this.structRot, uStructInv: this.structInv,
        uHeartPos: this.heartWorld, uCorePos: this.corePos, uFillDir: this.fillDir, uUpDir: this.upDir,
        uLights: cr.lights, uShimmer: cr.shimmer, uHeartI: cr.heart, uCoreI: cr.heart * 0.35 + 0.65,
        uSeed: this.spec.noiseSeed >>> 0,
        uPatch: [cr.patchScale ?? 1, cr.patchCoverage ?? 1],
        uDistrict: col[DISTRICT_HUE[cr.palette] || 'teal'],
        uDissolve: this.dissolve(),
        uPlanetRot: rotation, uPlanetInv: m3.transpose(rotation), uCoreInv: m3.transpose(coreRot),
        uMapAlbedo: this.maps.albedo, uMapNormal: this.maps.normal, uMapDetail: this.maps.detail, uMapLines: this.maps.lines,
        uMapM: this.maps.mask, uMapWarp: this.maps.warp, uMapSize: this.mapSize,
        uHexN: cr.hexFreq,
        uWaveDir: this.waves,
        uVoice: new Float32Array([...this.voices[0], ...this.voices[1], ...this.voices[2]]),
        uCradleDir: this.cradleDir,
        uPhaseAxis: this.phaseAxis, uPhaseT: 1.42 - cr.phase * 1.65,
        uGlow: cr.glow,
        uChoir: cr.choir, uAurora: cr.aurora, uMotes: cr.motes,
        uThetaMax: this.san.Theta, uPhaseAmt: Math.min(1, cr.phase * 2.5),
        uShadowTexel: 1 / this.shadowSize,
      };
    }

    render(frame) {
      if (!this.isReady() || this.disposed) return;
      const gl = this.gl, glu = this.glu, P = this.programs, cr = this.spec.crescent, t = frame.time;
      const u = this.uniforms(frame);
      this.ensureTargets(frame.width, frame.height);
      this.renderShadow(frame.sunDir, u);
      u.uShadowMat = this.shadow.matrix;
      u.uShadowTex = this.shadow.tex;
      const m = this.msaa;
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
      gl.viewport(0, 0, m.w, m.h);
      glu.resetState();
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // 1. architecture: depth first (with the dissolve), then shade only the visible surfaces
      glu.depth(true, true);
      gl.colorMask(false, false, false, false);
      P.preStruct.use().set(u);
      this.staticMesh.draw();
      this.hornMesh.draw();
      P.preSpire.use().set(u);
      for (const set of this.spireSets) set.mesh.draw(set.count);
      gl.colorMask(true, true, true, true);
      glu.depth(true, false);
      gl.depthFunc(gl.EQUAL);
      P.struct.use().set(u);
      this.staticMesh.draw();
      this.hornMesh.draw();
      P.spire.use().set(u);
      for (const set of this.spireSets) set.mesh.draw(set.count);
      glu.depth(true, true);
      P.shard.use().set(u).set({ uCellR: (1.107 / cr.hexFreq) / Math.sqrt(3) });
      this.shardMesh.draw(this.shardCount);
      this.drawHeart(u, t);
      if (cr.moonlet > 0 && this.moonMesh) {
        const a = this.moon.angle + t * 0.009 * this.moon.direction;
        const r = cr.moonletOrbit ?? 2.3;
        const center = add(add(mul(this.basis.R, Math.cos(a) * r), mul(this.basis.U, Math.sin(a) * r)), mul(this.basis.B, -0.2));
        const spin = m3.mul(m3.rotY(a * 0.4 + 0.6), m3.rotZ(0.24));
        P.moon.use().set(u).set({ uCenter: center, uModel: spin, uRadius: cr.moonletSize ?? 0.1, uMoonSeed: this.moon.seed });
        this.moonMesh.draw();
      }

      // 2. the world
      const rect = this.screenRect(frame, 1.17);
      if (rect) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...rect);
        glu.blend('premultiplied');
        glu.depth(true, true);
        P.solid.use().set(u);
        glu.drawFullscreen();
        glu.depth(true, false);
        P.phased.use().set(u);
        glu.drawFullscreen();
        gl.disable(gl.SCISSOR_TEST);
      }

      // 3. light
      glu.depth(true, false);
      glu.blend('additive');
      // ghost echo
      const echoAngle = 0.075 + 0.018 * Math.sin(t * 0.13);
      const echo = m3.mul(m3.rotZ(echoAngle), m3.rotX(0.03 + 0.008 * Math.sin(t * 0.21)));
      P.echo.use().set(u).set({ uEcho: echo.map((v) => v * 1.035), uEchoI: 1.5 });
      this.hornMesh.draw();
      // choir rings
      P.ring.use().set(u);
      for (const ring of this.rings) {
        P.ring.set({ uE1: ring.e1, uE2: ring.e2, uCenter: [0, 0, 0], uR: ring.R, uW: ring.w, uLines: new Float32Array([...ring.lines[0], ...ring.lines[1]]), uStyle: ring.style });
        this.band.draw();
      }
      // ripples around the heart
      const sx = m3.apply(this.structRot, [1, 0, 0]), sy = m3.apply(this.structRot, [0, 1, 0]);
      P.ripple.use().set(u).set({ uE1: sx, uE2: sy, uCenter: this.heartWorld, uR: 0.35, uW: 0.44 });
      this.band.draw();
      // aurora ribbons
      if (cr.aurora > 0) {
        P.ribbon.use().set(u);
        for (const r of this.ribbons) {
          P.ribbon.set({ uAxis: r.axis, uE1: r.e1, uE2: r.e2, uPath: r.path, uWave: r.wave, uShift: r.shift, uRibbonSeed: r.seed, uRibbonI: r.intensity, uLen: r.len });
          this.ribbonGrid.draw();
        }
      }
      // motes
      if (cr.motes > 0) {
        P.mote.use().set(u);
        gl.bindVertexArray(glu.emptyVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.moteCount);
        gl.bindVertexArray(null);
      }
      // glints
      if (this.spriteCount) {
        P.sprite.use().set(u);
        gl.bindVertexArray(this.spriteVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.spriteCount);
        gl.bindVertexArray(null);
      }
      glu.resetState();

      // resolve and composite over the sky (premultiplied)
      const rfb = glu.framebuffer([m.resolve]);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, m.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rfb.fbo);
      gl.blitFramebuffer(0, 0, m.w, m.h, 0, 0, m.w, m.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      frame.bindTarget();
      glu.resetState();
      glu.blend('premultiplied');
      P.composite.use().set({ uTex: m.resolve });
      glu.drawFullscreen();
      glu.resetState();
    }

    drawHeart(u, t) {
      const cr = this.spec.crescent, P = this.programs.heart;
      const breathe = 0.86 + 0.14 * Math.sin(t * 1.3) + 0.08 * Math.max(0, Math.sin(t * 0.37)) ** 8;
      const axis = m3.apply(this.structRot, this.san.heartAxis);
      const side = m3.apply(this.structRot, this.san.that);
      const z = crs(side, axis);
      const base = m3.fromColumns(side, axis, z);
      const spin = m3.mul(base, m3.rotY(t * 0.31 + 0.5));
      P.use().set(u).set({ uCenter: this.heartWorld, uPulse: breathe * Math.max(0.05, cr.heart), uKind: 0, uModel: spin });
      this.crystal.draw();
      const ph = (this.spec.noiseSeed % 628) / 100;
      const rings = [
        m3.mul(base, m3.mul(m3.rotY(t * 0.21 + ph), m3.rotX(1.42 + 0.2 * Math.sin(t * 0.07)))),
        m3.mul(base, m3.mul(m3.rotY(-t * 0.16 + ph + 2.1), m3.rotZ(1.05 + 0.3 * Math.sin(t * 0.09)))),
        m3.mul(base, m3.mul(m3.rotY(t * 0.12 + ph + 4.0), m3.rotX(-0.45 - t * 0.07))),
      ];
      P.set({ uKind: 1, uPulse: breathe });
      for (let i = 0; i < this.gyros.length; i++) { P.set({ uModel: rings[i] }); this.gyros[i].draw(); }
    }

    /** scissor rectangle covering a sphere of radius r at the origin (null if off screen) */
    screenRect(frame, r) {
      const cam = frame.camera, w = frame.width, h = frame.height;
      const rel = mul(cam.pos, -1);
      const z = dt(rel, cam.forward), x = dt(rel, cam.right), y = dt(rel, cam.up);
      const d = v3.len(rel);
      if (d < r * 1.05 || z < r) return [0, 0, w, h];
      const ang = Math.asin(Math.min(0.999, r / d));
      const f = h / 2 / cam.tanHalfFov;
      const range = (c) => {
        const a = Math.atan2(c, z), half = ang * 1.25 + 0.01;
        return [Math.tan(Math.max(-1.5, a - half)) * f, Math.tan(Math.min(1.5, a + half)) * f];
      };
      const [x0, x1] = range(x), [y0, y1] = range(y);
      const l = Math.max(0, Math.floor(w / 2 + x0 - 4)), rr = Math.min(w, Math.ceil(w / 2 + x1 + 4));
      const b = Math.max(0, Math.floor(h / 2 + y0 - 4)), t = Math.min(h, Math.ceil(h / 2 + y1 + 4));
      return rr > l && t > b ? [l, b, rr - l, t - b] : null;
    }

    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      const gl = this.gl;
      for (const m of this.meshes || []) m.dispose();
      this.meshes = [];
      if (this.spriteBuf) { gl.deleteVertexArray(this.spriteVao); gl.deleteBuffer(this.spriteBuf); this.spriteBuf = null; }
      this.disposeTargets();
      this.ctx.queue.clear(this);
      if (this.maps) { for (const t of Object.values(this.maps)) t.dispose(); this.maps = null; }
      if (this.shadow) { gl.deleteFramebuffer(this.shadow.fbo); this.shadow.tex.dispose(); this.shadow = null; }
    }
  }

  WS.registerFamily('crescent', {
    create(ctx, spec) { return new CrescentWorld(ctx, spec); },
  });
})();
