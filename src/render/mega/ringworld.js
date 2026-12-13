// Ring world: a Niven/Banks class band around a central star, ray traced analytically.
// Inner face: baked cylinder-strip maps (continents, oceans, rivers from a CPU drainage pass, climate, biomes,
// clouds) plus a high resolution landing-site patch for terrain you can fly down to. Shadow squares make night,
// rim walls hold the air, the far side arches overhead through it. Outer hull: plating, ribs, docks, lights.
//
// Units: ring floor radius R = 1, axis = +Y (object frame). Surface coordinates: theta = atan(z, x), y.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m3, clamp, smoothstep, lerp, DEG } = WS.core.math;
  const Mega = WS.render.mega;
  const TAU = Math.PI * 2;

  const PAL_KEYS = ['deep', 'ocean', 'shallow', 'beach', 'sand', 'sandRed', 'gravel', 'steppe', 'savanna', 'grass', 'forest', 'rainforest', 'taiga', 'tundra', 'rock', 'rockDark', 'snow', 'wetland', 'river', 'urban'];
  const PAL_DEFAULT = {
    deep: '#031122', ocean: '#0b2a45', shallow: '#1d7d84', beach: '#c9bd9f', sand: '#b29b7b', sandRed: '#956950', gravel: '#827463', steppe: '#85755f', savanna: '#6f6a45', grass: '#48573d', forest: '#2e3f2a', rainforest: '#243321', taiga: '#2f382a', tundra: '#5e5a47', rock: '#7f786e', rockDark: '#4e4843', snow: '#eef2f4', wetland: '#3a4534', river: '#1c3f4a', urban: '#7b776f',
  };

  // ======================================================================================== terrain GLSL ===
  WS.glsl.rwTerrain = `
#include "noise"
uniform float uW2;            // ring half width (R = 1)
uniform uint uSeed;
uniform vec4 uTerra;          // x continent frequency, y mountain amount, z spill mountain amount, w domain warp
uniform vec4 uTerra2;         // x great-ocean variation, y hills, z archipelagos, w unused
uniform float uSea;           // sea level on the continentalness field

// ridged multifractal with derivative-fed domain distortion and damping: sharp crests, eroded flanks
float erodedRidge(vec3 p, int oct, float fp, uint seed) {
  float sum = 0.0, amp = 0.5, f = 1.0, prev = 1.0;
  vec3 d = vec3(0.0);
  for (int i = 0; i < oct; i++) {
    float w = 1.0 - smoothstep(0.3, 0.8, fp * f);
    if (w <= 0.0) { sum += amp * 0.32 * prev; break; }
    vec4 n = gnoised(p + d * 0.32, seed + uint(i) * 71u);
    float r = max(1.074 - 2.1 * sqrt(n.x * n.x + 0.00125), 0.0);   // crests rounded off, no knife edges
    float r2 = r * r;
    d += amp * n.yzw * (n.x > 0.0 ? -r : r);
    float v = r2 * prev / (1.0 + 0.55 * dot(d, d));
    sum += amp * mix(0.2 * prev, v, w);
    prev = clamp(r2 * 2.0, 0.28, 1.0);
    p = NOISE_ROT * p * 2.03; f *= 2.03; amp *= 0.52;
  }
  return sum;
}
vec3 rwWarp(vec3 p) {
  float F = uTerra.x;
  vec3 a = vec3(gnoise(p * F * 0.9, uSeed + 1u), gnoise(p * F * 0.9 + vec3(37.2, 11.5, 5.1), uSeed + 2u), gnoise(p * F * 0.9 + vec3(7.7, 51.3, 19.9), uSeed + 3u));
  vec3 b = vec3(gnoise(p * F * 2.3, uSeed + 4u), gnoise(p * F * 2.3 + vec3(3.1, 8.2, 1.3), uSeed + 5u), gnoise(p * F * 2.3 + vec3(9.4, 2.2, 6.5), uSeed + 6u));
  return a + 0.5 * b;
}
// continentalness; shelf = the same field without its fine coastal fretting (tells mainland from islets)
float rwContinent(vec3 q, float fp, out float shelf) {
  float F = uTerra.x;
  float great = gnoise(q * F * 0.21 + vec3(2.7, 0.3, 5.9), uSeed + 10u) + 0.45 * gnoise(q * F * 0.47, uSeed + 11u);
  float cont = fbmAA(q * F, 5, 0.52, uSeed + 20u, fp * F);
  float coast = fbmAA(q * F * 4.1, 8, 0.6, uSeed + 30u, fp * F * 4.1);
  float isles = fbmAA(q * F * 9.0, 5, 0.55, uSeed + 31u, fp * F * 9.0);
  shelf = cont + great * uTerra2.x;
  return shelf + coast * 0.2 + uTerra2.z * max(isles - 0.1, 0.0) * 1.1;
}
// signed elevation in terrain units (0 = sea level); fp = footprint in R units
float rwHeight(vec3 p, float fp, out float mtnMask, out float spillMask) {
  float F = uTerra.x;
  vec3 w = rwWarp(p);
  vec3 q = p + w * (uTerra.w / F);
  float shelf;
  float l = rwContinent(q, fp, shelf) - uSea;
  float h = l >= 0.0 ? 0.002 + l * 1.1 : -0.012 - 0.055 * smoothstep(0.0, 0.03, -l) - max(-l - 0.03, 0.0) * 4.2;
  float inland = smoothstep(-0.004, 0.055, l);
  float massif = 0.25 + 0.75 * smoothstep(-0.07, 0.015, shelf - uSea);   // small islets carry no towering peaks
  float belt = 1.0 - smoothstep(0.0, 0.17, abs(gnoise(q * F * 0.72 + vec3(13.1, 4.2, 9.9), uSeed + 40u) + 0.35 * gnoise(q * F * 1.8, uSeed + 41u)));
  float region = smoothstep(-0.06, 0.28, gnoise(q * F * 0.5 + vec3(31.0, 2.0, 17.0), uSeed + 42u));
  mtnMask = clamp(belt * (0.25 + 0.75 * region) + 0.28 * region, 0.0, 1.0) * inland;
  if (mtnMask > 0.002) {
    float ridge = erodedRidge(q * F * 5.4 + w * 0.35, 9, fp * F * 5.4, uSeed + 50u);
    h += uTerra.y * mtnMask * massif * (0.1 * ridge + 3.3 * ridge * ridge / (1.0 + 0.8 * ridge));   // summits eased: massifs, not needles
  }
  float hills = fbmAA(q * F * 16.0, 6, 0.55, uSeed + 60u, fp * F * 16.0);
  h += inland * uTerra2.y * (0.015 + max(hills, -0.08) * 0.17);
  // spill mountains: ranges heaped against the rim walls
  float dw = uW2 - abs(p.y);
  float wob = gnoise(p * 46.0, uSeed + 70u) * 0.009 + gnoise(p * 127.0, uSeed + 71u) * 0.004;
  spillMask = (1.0 - smoothstep(0.003, 0.023, dw + wob)) * step(0.001, uTerra.z);
  if (spillMask > 0.001) {
    float sr = erodedRidge(p * 66.0, 9, fp * 66.0, uSeed + 72u);
    float rel = uTerra.z * (0.1 + 3.3 * sr * sr / (1.0 + 1.1 * sr)) * (1.0 - smoothstep(-0.004, 0.027, dw));
    h = mix(h, max(h, 0.05) + rel, spillMask);
  }
  return clamp(h, -1.8, 2.7);
}
`;

  // ========================================================================================== biome GLSL ===
  WS.glsl.rwBiome = `
#include "noise"
#define PAL_N 20
uniform vec3 uPal[PAL_N];
// land albedo from physical fields; used by the bake and (with finer footprints) by the close-up renderer
vec3 rwGround(vec3 p, float h, float slope, float temp, float moist, float coast, float river, float fp, uint seed, out float snow, out float veg, out float rock) {
  float n1 = fbmAA(p * 150.0, 3, 0.55, seed + 201u, fp * 150.0);
  float n2 = fbmAA(p * 610.0, 2, 0.6, seed + 202u, fp * 610.0);
  float n3 = fbmAA(p * 2500.0, 3, 0.62, seed + 203u, fp * 2500.0);
  float n4 = fp * 11000.0 < 0.9 ? fbmAA(p * 11000.0, 2, 0.65, seed + 204u, fp * 11000.0) : 0.0;
  float M = moist + n1 * 0.2 + n2 * 0.1;
  float T = temp + n1 * 0.05 + n2 * 0.03;
  vec3 steppe = uPal[7], savanna = uPal[8], grass = uPal[9];
  vec3 col = mix(steppe, grass, smoothstep(0.36, 0.52, M));
  col = mix(col, savanna, smoothstep(0.58, 0.72, T) * (1.0 - smoothstep(0.52, 0.68, M)) * 0.85);
  vec3 forest = mix(uPal[12], uPal[10], smoothstep(0.34, 0.46, T));
  forest = mix(forest, uPal[11], smoothstep(0.62, 0.74, T));
  float clearing = smoothstep(0.05, 0.16, n2 - n3 * 0.6);
  float fcover = smoothstep(0.47, 0.6, M + n3 * 0.55 + n4 * 0.4) * smoothstep(0.2, 0.28, T) * (1.0 - 0.7 * clearing);
  col = mix(col, forest * max(0.35, 1.0 + 1.5 * n4 + 0.9 * n3), fcover);
  vec3 desert = mix(uPal[4], uPal[5], smoothstep(-0.08, 0.14, fbmAA(p * 55.0, 3, 0.5, seed + 205u, fp * 55.0)));
  desert = mix(desert, uPal[6], smoothstep(0.04, 0.16, n2 + n1 * 0.5));
  float arid = 1.0 - smoothstep(0.2, 0.33, M);
  if (arid > 0.0) {
    float field = smoothstep(-0.05, 0.12, n1 + n2 * 0.5);
    float crest = gnoise(p * vec3(420.0, 2300.0, 420.0) + vec3(n2 * 5.0, n1 * 9.0, 0.0), seed + 207u);
    float dune = (1.0 - abs(crest) * 2.2) * (1.0 - smoothstep(0.3, 0.8, fp * 2300.0));
    desert *= 1.0 + field * 0.3 * (dune - 0.45) * (1.0 - smoothstep(0.1, 0.3, slope));
  }
  col = mix(col, desert * (1.0 + 0.25 * n3 + 0.2 * n4), arid);
  // dry country: stony pavements and branching washes
  float dry = (1.0 - smoothstep(0.34, 0.48, M)) * (1.0 - smoothstep(0.2, 0.45, slope));
  if (dry > 0.0) {
    col = mix(col, uPal[6] * (0.85 + 0.6 * n4), dry * smoothstep(0.03, 0.16, n3 + 0.4 * n2) * 0.55);
    float wf = dry * (1.0 - smoothstep(0.3, 0.8, fp * 830.0));
    if (wf > 0.0) col *= 1.0 - 0.22 * wf * (1.0 - smoothstep(0.0, 0.05, abs(fbmAA(p * 830.0 + vec3(n2 * 4.0), 2, 0.6, seed + 208u, fp * 830.0))));
  }
  float cold = 1.0 - smoothstep(0.17, 0.3, T);
  col = mix(col, uPal[13] * (1.0 + 0.6 * n3), cold);
  // riparian green belts and wetlands along rivers
  float wet = smoothstep(0.45, 0.85, river) * (1.0 - smoothstep(0.1, 0.35, slope)) * smoothstep(0.2, 0.35, T);
  col = mix(col, uPal[17] * (1.0 + 0.6 * n3), wet * 0.7);
  veg = clamp(fcover * (1.0 - arid) + wet * 0.5, 0.0, 1.0);
  // bare rock on steep and high ground
  rock = max(smoothstep(0.38, 0.8, slope + n2 * 0.35 + n3 * 0.25), smoothstep(0.62, 1.15, h + n1 * 0.45 + n3 * 0.25));
  vec3 rk = mix(uPal[14], uPal[15], smoothstep(-0.1, 0.16, n2 + 0.5 * n3));
  // rock strata: irregular beds that follow the contours (filtered by how fast height changes per pixel)
  float bed = h * 17.0 + n2 * 1.6 + n1 * 2.5;
  float strata = gnoise(vec3(bed, p.x * 30.0, p.z * 30.0), seed + 206u) + 0.6 * gnoise(vec3(bed * 2.7, p.z * 55.0, p.x * 55.0), seed + 209u);
  strata *= 1.0 - smoothstep(0.35, 0.9, fp * 5500.0 * slope);
  rk *= 1.0 + 0.34 * strata + 0.3 * n4;
  // layered bluffs: sedimentary banding shows on dry slopes too
  col *= 1.0 + 0.36 * strata * smoothstep(0.06, 0.26, slope) * (1.0 - smoothstep(0.3, 0.46, M));
  col = mix(col, rk, rock);
  veg *= 1.0 - rock;
  // beaches
  float beach = (1.0 - smoothstep(0.0025, 0.0085, h + n3 * 0.012 + n4 * 0.006)) * smoothstep(0.6, 0.88, coast) * (1.0 - smoothstep(0.2, 0.45, slope));
  col = mix(col, uPal[3] * (0.85 + 0.5 * n4 + 0.25 * n3), beach * smoothstep(0.28, 0.4, T) * smoothstep(-0.14, 0.04, n1 + n2));
  // snow and ice: cold ground and high summits, shed by steep faces
  float Ts = T - 0.42 * max(h - 0.48, 0.0);
  snow = 1.0 - smoothstep(0.1, 0.17, Ts + n2 * 0.09 + n3 * 0.05);
  snow *= 1.0 - 0.75 * smoothstep(0.65, 1.2, slope + n3 * 0.4);
  col = mix(col, uPal[16] * (1.0 + 0.06 * n3), snow);
  veg *= 1.0 - snow;
  col *= 1.0 + 0.16 * n2 + 0.12 * n3 * (1.0 - snow);
  return max(col, vec3(0.0));
}
vec3 rwWaterColor(vec3 p, float depth, float river, float fp, uint seed) {
  vec3 col = mix(uPal[0], uPal[1], exp(-depth / 0.22));
  float sandy = smoothstep(-0.12, 0.18, fbmAA(p * 38.0, 3, 0.55, seed + 211u, fp * 38.0));
  col = mix(col, uPal[2], exp(-depth / 0.022) * (0.15 + 0.85 * sandy) * (1.0 - river));
  float bloom = fbmAA(p * 90.0, 5, 0.6, seed + 210u, fp * 90.0);
  col *= 1.0 + 0.35 * bloom;
  col = mix(col, uPal[18], smoothstep(0.75, 0.95, river));
  return col;
}
`;

  // ============================================================================================ bake GLSL ===
  const MAP_COORDS = `
#ifndef PI
#define PI 3.14159265358979
#define TAU 6.28318530717959
#endif
uniform vec2 uRes;
#ifdef PATCH
uniform vec4 uPatchA;   // theta0, y0, Sx, Sy
uniform vec2 uPatchK;   // rational warp: texels crowd toward the landing site (density ratio (1+c)^2)
void mapCoords(out float th, out float y, out float fp) {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 q = uv * 2.0 - 1.0;
  vec2 k = 1.0 + uPatchK - uPatchK * abs(q);
  th = uPatchA.x + uPatchA.z * q.x / k.x;
  y = uPatchA.y + uPatchA.w * q.y / k.y;
  vec2 d = uPatchA.zw * (1.0 + uPatchK) / (k * k) * 2.0 / uRes;
  fp = max(d.x, d.y) * 0.8;
}
#else
void mapCoords(out float th, out float y, out float fp) {
  vec2 uv = gl_FragCoord.xy / uRes;
  th = uv.x * TAU;
  y = (uv.y - 0.5) * 2.0 * uW2;
  fp = max(TAU / uRes.x, 2.0 * uW2 / uRes.y) * 0.8;
}
#endif
`;

  // continentalness only (for the sea-level quantile)
  const SEA_FS = `
#include "rwTerrain"
${MAP_COORDS}
out vec4 o;
void main() {
  float th, y, fp; mapCoords(th, y, fp);
  vec3 p = vec3(cos(th), y, sin(th));
  vec3 q = p + rwWarp(p) * (uTerra.w / uTerra.x);
  float shelf;
  o = vec4(rwContinent(q, fp, shelf), 0.0, 0.0, 1.0);
}
`;

  // visible surface: x height (units, water surface where wet), y water cover, z water depth, w mountain mask.
  // HYDRO: raw terrain for the drainage solver. PATCH: warped high resolution window around the landing site.
  const HEIGHT_FS = `
#include "rwTerrain"
${MAP_COORDS}
uniform sampler2D uRiverTex, uHydroTex;
uniform float uRiverOn;
uniform float uCityAmount;
out vec4 o;
// x: lake surface of the most relevant neighbouring cell (piecewise constant), y: bilinear lake flag
vec2 lakeAt(vec2 uv) {
  ivec2 sz = textureSize(uHydroTex, 0);
  vec2 f = uv * vec2(sz) - 0.5;
  ivec2 i0 = ivec2(floor(f));
  vec2 w = f - floor(f);
  float level = -10.0, best = 0.0, flag = 0.0;
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    ivec2 c = ivec2((i0.x + i + sz.x) % sz.x, clamp(i0.y + j, 0, sz.y - 1));
    vec4 t = texelFetch(uHydroTex, c, 0);
    float bw = (i == 0 ? 1.0 - w.x : w.x) * (j == 0 ? 1.0 - w.y : w.y);
    flag += bw * t.y;
    float score = bw * (t.y + 0.05);
    if (t.x > -9.0 && score > best) { best = score; level = t.x; }
  }
  return vec2(level, flag);
}
void main() {
  float th, y, fp; mapCoords(th, y, fp);
  y = clamp(y, -uW2, uW2);
  vec3 p = vec3(cos(th), y, sin(th));
  float mtn, spill;
  float h = rwHeight(p, fp, mtn, spill);
#ifdef HYDRO
  o = vec4(h, mtn, spill, 1.0);
#else
#ifdef PATCH
  float aaH = max(fp * 22.0, 0.008);
#else
  float aaH = max(fp * 6.0, 0.0015);
#endif
  float water = 1.0 - smoothstep(-aaH, aaH, h);
  float level = 0.0;
  float depth = max(-h, 0.0);
  float river = 0.0;
  if (uRiverOn > 0.5) {
    vec2 uv = vec2(th / TAU, y / (2.0 * uW2) + 0.5);
    vec2 jit = vec2(gnoise(p * 620.0, uSeed + 80u) + 0.5 * gnoise(p * 1900.0, uSeed + 82u), gnoise(p * 620.0 + vec3(5.3, 1.1, 2.7), uSeed + 81u) + 0.5 * gnoise(p * 1900.0 + vec3(3.7), uSeed + 83u)) * 0.00042;
    float sdf = texture(uRiverTex, uv + vec2(jit.x / TAU, jit.y / (2.0 * uW2))).r;
    vec2 hy = lakeAt(uv);
    float lakeJit = 0.012 * gnoise(p * 900.0, uSeed + 84u);
    float lf = hy.y + lakeJit * 4.0;
    // lakes sit in flattened basins: compress the ground toward the water surface around them
    if (hy.x > 0.0 && lf > 0.0) h = mix(h, hy.x + (h - hy.x) * 0.22, smoothstep(0.0, 0.5, lf) * (1.0 - smoothstep(0.2, 0.45, mtn)));
    if (h < hy.x && lf > 0.42 && h > -0.5 && mtn < 0.45) {
      water = max(water, smoothstep(0.0, aaH, hy.x - h));
      level = hy.x; depth = max(hy.x - h, 0.004);
    } else if (h > 0.0) {
      float valley = 1.0 - smoothstep(0.0, 0.0042, sdf);
      float bed = h - min(h * 0.65, 0.045 + 0.12 * smoothstep(0.05, 0.6, h)) * (0.4 + 0.6 * (1.0 - smoothstep(0.0, 0.0012, sdf)));
      h = mix(h, bed, valley);
      river = clamp(0.5 - sdf / max(fp * 1.2, 1e-6), 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.1, h));
      if (river > 0.0) { water = max(water, river); depth = max(depth, 0.012 * river); if (river > 0.5) level = h; }
    }
  }
  float visible = water > 0.5 ? level : max(h, 0.0);
#ifdef PATCH
  // city blocks and towers rise on dense urban ground near the landing site
  if (uCityAmount > 0.0 && water < 0.5) {
    vec2 uv = vec2(th / TAU, y / (2.0 * uW2) + 0.5);
    float prox = texture(uHydroTex, uv).z;
    float hubs = smoothstep(0.2, 0.55, gnoise(p * 140.0, uSeed + 90u) + 0.45 * gnoise(p * 390.0, uSeed + 91u));
    float urban = hubs * smoothstep(0.25, 0.7, prox) * (1.0 - smoothstep(0.12, 0.35, h)) * uCityAmount;
    if (urban > 0.05) {
      vec2 g = vec2(th, y) / 0.00032;
      vec2 c = floor(g), f = fract(g);
      float hh = hash1(ivec3(ivec2(c), 4), uSeed + 92u);
      float inner = step(0.18, f.x) * step(f.x, 0.82) * step(0.18, f.y) * step(f.y, 0.82);
      float tower = inner * pow(hh, 6.0) * smoothstep(0.1, 0.6, urban);
      visible += tower * 0.22 * (1.0 - smoothstep(0.00003, 0.00012, fp));
    }
  }
#endif
  o = vec4(visible, water, depth, clamp(mtn + spill, 0.0, 1.0));
#endif
}
`;

  // albedo, material and climate maps
  const SURFACE_FS = `
#include "rwTerrain"
#include "rwBiome"
${MAP_COORDS}
uniform sampler2D uHeightTex, uHydroTex, uRiverTex;
uniform float uRiverOn, uTerrain;
uniform vec4 uClimate;      // temperature, moisture, city amount, desert bias
layout(location = 0) out vec4 oAlbedo;
layout(location = 1) out vec4 oMat;
layout(location = 2) out vec4 oClim;
void main() {
  float th, y, fp; mapCoords(th, y, fp);
  vec3 p = vec3(cos(th), y, sin(th));
  ivec2 sz = textureSize(uHeightTex, 0);
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 m = texelFetch(uHeightTex, c, 0);
  float hE = texelFetch(uHeightTex, ivec2((c.x + 1) % sz.x, c.y), 0).x;
  float hW = texelFetch(uHeightTex, ivec2((c.x + sz.x - 1) % sz.x, c.y), 0).x;
  float hN = texelFetch(uHeightTex, ivec2(c.x, min(c.y + 1, sz.y - 1)), 0).x;
  float hS = texelFetch(uHeightTex, ivec2(c.x, max(c.y - 1, 0)), 0).x;
  vec2 texel = vec2(TAU / float(sz.x), 2.0 * uW2 / float(sz.y));
  vec2 grad = vec2(hE - hW, hN - hS) / (2.0 * texel) * uTerrain;
  float slope = length(grad);
  float h = m.x, water = m.y, depth = m.z;
  vec2 uv = vec2(th / TAU, y / (2.0 * uW2) + 0.5);
  vec4 hy = uRiverOn > 0.5 ? texture(uHydroTex, uv) : vec4(-10.0, 0.0, 0.0, 0.0);
  float nearSea = uRiverOn > 0.5 ? hy.z : 1.0 - smoothstep(0.02, 0.2, h);
  float nearRiver = uRiverOn > 0.5 ? hy.w : 0.0;
  float F = uTerra.x;
  float dw = uW2 - abs(y);
  float temp = uClimate.x + 0.62 * gnoise(p * F * 0.3 + vec3(4.1, 9.0, 2.2), uSeed + 100u) + 0.2 * gnoise(p * F * 1.1, uSeed + 101u)
    - 0.22 * max(h - 0.1, 0.0) - 0.12 * (1.0 - smoothstep(0.0, 0.03, dw));
  float moist = uClimate.y + 0.55 * gnoise(p * F * 0.42 + vec3(17.0, 1.0, 5.0), uSeed + 102u) + 0.32 * gnoise(p * F * 1.4, uSeed + 103u)
    + 0.26 * (nearSea - 0.45) + 0.25 * nearRiver - 0.12 * smoothstep(0.3, 0.9, h) - uClimate.w * 0.2 * smoothstep(0.05, 0.25, gnoise(p * F * 0.24, uSeed + 104u));
  temp = clamp(temp, 0.0, 1.0); moist = clamp(moist, 0.0, 1.0);
  float snow, veg, rock;
  vec3 land = rwGround(p, h, slope, temp, moist, nearSea, nearRiver, fp, uSeed, snow, veg, rock);
  float riverW = water > 0.0 && h > 0.001 ? 1.0 : 0.0;
  vec3 sea = rwWaterColor(p, depth, riverW, fp, uSeed);
  // frozen water in the coldest regions
  float ice = (1.0 - smoothstep(0.06, 0.14, temp + 0.08 * fbmAA(p * 300.0, 4, 0.6, uSeed + 105u, fp * 300.0))) * water;
  sea = mix(sea, uPal[16] * 0.9, ice);
  // cities: coastal and riverside hubs, thinning inland, with connecting webs
  float city = 0.0;
  if (uClimate.z > 0.0 && water < 0.6) {
    float suit = clamp(0.15 + 0.75 * smoothstep(0.35, 0.95, nearSea) + 0.55 * smoothstep(0.4, 0.9, nearRiver), 0.0, 1.0)
      * (1.0 - smoothstep(0.1, 0.35, h)) * (1.0 - smoothstep(0.12, 0.45, slope)) * smoothstep(0.12, 0.3, temp);
    if (suit > 0.01) {
      vec4 w1 = worley(p * 44.0, uSeed + 110u, 0.9);
      float hub = exp(-pow2(w1.x / (0.12 + 0.34 * w1.z * w1.z))) * step(0.42, w1.z);
      vec4 w2 = worley(p * 150.0, uSeed + 111u, 0.9);
      float town = exp(-pow2(w2.x / (0.08 + 0.2 * w2.z))) * step(0.55, w2.z);
      float web = exp(-pow2(voronoiBorder(p * 44.0 + 0.25 * noiseVec(p * 160.0, uSeed + 112u), uSeed + 110u, 0.9).x / 0.016)) * smoothstep(0.35, 0.75, gnoise(p * 25.0, uSeed + 113u) + 0.5);
      float ragged = 0.55 + 0.9 * fbmAA(p * 420.0, 4, 0.6, uSeed + 114u, fp * 420.0) + 0.45;
      city = clamp((hub * 1.15 + town * 0.7 + web * 0.35 * smoothstep(0.02, 0.2, hub + town + 0.15)) * ragged * suit * uClimate.z, 0.0, 1.0);
    }
  }
  vec3 albedo = mix(land, sea, water);
  albedo = mix(albedo, uPal[19], smoothstep(0.08, 0.75, city) * 0.65 * (1.0 - water));
  oAlbedo = vec4(albedo, water);
  oMat = vec4(snow * (1.0 - water) + ice, city * (1.0 - water), veg * (1.0 - water), rock);
  oClim = vec4(temp, moist, nearSea, nearRiver);
}
`;

  // cloud potential, cirrus, storm systems (a few giant eye storms), detail
  const CLOUD_FS = `
#include "noise"
uniform float uW2;
uniform uint uSeed;
uniform vec4 uStorm[4];      // theta, y, radius, spin strength
uniform float uStormCount;
${MAP_COORDS}
out vec4 o;
void main() {
  float th, y, fp; mapCoords(th, y, fp);
  float storm = 0.0, eye = 1.0;
  vec2 sy = vec2(th, y);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uStormCount) break;
    vec4 s = uStorm[i];
    vec2 d = vec2(th - s.x, y - s.y);
    d.x -= TAU * floor((d.x + PI) / TAU);
    float r = length(d) / s.z;
    if (r < 3.2) {
      float fall = exp(-r * 1.15);
      float a = s.w * 3.4 * fall;
      float ca = cos(a), sa = sin(a);
      vec2 rd = vec2(ca * d.x - sa * d.y, sa * d.x + ca * d.y);
      sy += rd - d;
      float ang = atan(d.y, d.x) * sign(s.w) + log(max(r, 0.04)) * 3.2;
      float broken = gnoise(vec3(d * 140.0, float(i) + 3.0), uSeed + 7u);
      float arms = clamp(0.5 + 0.5 * cos(2.0 * ang + gnoise(vec3(d * 90.0, float(i)), uSeed + 5u) * 3.4) + broken * 1.2, 0.0, 1.0);
      float core = exp(-pow2(r / 0.75));
      float body = (core + arms * exp(-r * 0.95) * smoothstep(0.2, 0.7, r)) * (1.0 - smoothstep(1.7, 2.9, r));
      storm = max(storm, clamp(body, 0.0, 1.0));
      eye *= smoothstep(0.055, 0.15, r + 0.03 * gnoise(vec3(d * 200.0, 7.0), uSeed + 6u));
    }
  }
  vec3 p = vec3(cos(sy.x), sy.y, sin(sy.x));
  vec3 w = vec3(gnoise(p * 9.0, uSeed + 11u), gnoise(p * 9.0 + vec3(7.1, 3.3, 1.9), uSeed + 12u), gnoise(p * 9.0 + vec3(2.2, 9.7, 4.4), uSeed + 13u));
  w += 0.5 * vec3(gnoise(p * 23.0, uSeed + 14u), gnoise(p * 23.0 + vec3(1.7, 8.8, 3.1), uSeed + 15u), gnoise(p * 23.0 + vec3(6.5, 0.4, 7.3), uSeed + 16u));
  vec3 q = p + w * 0.045;
  // weather systems stretched along the direction of spin
  float sysN = fbmAA(q * vec3(6.5, 17.0, 6.5), 5, 0.58, uSeed + 20u, fp * 17.0);
  float fronts = 1.0 - smoothstep(0.0, 0.13, abs(fbmAA(q * vec3(4.0, 12.0, 4.0) + w * 0.35, 4, 0.55, uSeed + 21u, fp * 12.0)));
  float cu = fbmAA(q * 52.0 + w * 0.8, 7, 0.6, uSeed + 22u, fp * 52.0);
  vec4 wo = worley(q * 120.0 + w * 2.0, uSeed + 23u, 1.0);
  float cells = (1.0 - smoothstep(0.15, 0.75, wo.x)) * (1.0 - smoothstep(0.25, 0.7, fp * 120.0));
  float pot = 0.44 + sysN * 1.05 + fronts * 0.14 + cu * 0.62 + (cells - 0.35) * 0.14 * smoothstep(-0.05, 0.12, sysN);
  float texture_ = fbmAA(q * 190.0, 5, 0.62, uSeed + 24u, fp * 190.0);
  pot += texture_ * 0.16;
  pot = mix(pot, max(pot, 0.62 + 0.55 * storm + 0.3 * cu + 0.25 * texture_), smoothstep(0.05, 0.55, storm));
  pot *= mix(0.25, 1.0, eye);
  float cir = fbmAA(vec3(p.x * 10.0, p.y * 62.0, p.z * 10.0) + w * 1.3, 6, 0.6, uSeed + 30u, fp * 62.0);
  float cirMask = smoothstep(-0.03, 0.22, fbmAA(q * 5.0 + vec3(3.0), 3, 0.5, uSeed + 31u, fp * 5.0));
  float cirrus = clamp((cir * 1.7 + 0.12) * cirMask + storm * 0.35 * eye, 0.0, 1.0);
  float thick = clamp(0.35 + sysN * 1.2 + cu * 0.7 + storm * 0.8, 0.0, 1.0);
  o = vec4(clamp(pot, 0.0, 1.0), cirrus, thick, clamp(0.5 + texture_, 0.0, 1.0));
}
`;

  // river drainage network drawn as capsules into a signed-distance map (min blending)
  const RIVER_VS = `
layout(location = 0) in vec2 aCorner;
layout(location = 4) in vec4 aSeg;      // theta_a, y_a, theta_b, y_b
layout(location = 5) in vec2 aWidth;
uniform float uW2, uRange;
out vec2 vPos;
flat out vec4 vSeg;
flat out vec2 vWidth;
void main() {
  vec2 a = aSeg.xy, b = aSeg.zw;
  vec2 d = b - a; float l = length(d);
  d = l > 1e-9 ? d / l : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  float m = max(aWidth.x, aWidth.y) + uRange;
  vec2 base = aCorner.x < 0.5 ? a - d * m : b + d * m;
  vec2 pos = base + n * (aCorner.y < 0.5 ? -m : m);
  vPos = pos; vSeg = aSeg; vWidth = aWidth;
  gl_Position = vec4(pos.x / 6.28318530717959 * 2.0 - 1.0, (pos.y / (2.0 * uW2) + 0.5) * 2.0 - 1.0, 0.0, 1.0);
}
`;
  const RIVER_FS = `
in vec2 vPos;
flat in vec4 vSeg;
flat in vec2 vWidth;
out vec4 o;
void main() {
  vec2 a = vSeg.xy, b = vSeg.zw;
  vec2 pa = vPos - a, ba = b - a;
  float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-14), 0.0, 1.0);
  float d = length(pa - ba * t) - mix(vWidth.x, vWidth.y, t);
  o = vec4(d, 0.0, 0.0, 1.0);
}
`;

  // ========================================================================================== render GLSL ===
  const RENDER_FS = `
#include "frame"
#include "intersect"
#include "pbr"
#include "dither"
#include "mega"
#ifdef NEAR
#include "rwBiome"
#endif
out vec4 oColor;

uniform float uW2, uHw, uTw, uHull, uTerrain, uHmax;
uniform uint uSeed;
uniform sampler2D uAlbedoTex, uHeightTex, uMatTex, uClimTex, uCloudTex;
uniform vec2 uTexel;           // global map texel size (R units along theta, across y)
uniform vec3 uBetaR;
uniform float uBetaM, uHr, uHm, uAtmTop;
uniform vec3 uSkyAmb;          // sky light on a sunlit floor, relative to the star light
uniform float uMS;             // multiple scattering strength
uniform vec4 uShadow;          // count, half angle (rad), phase (rad), penumbra (rad)
uniform float uDamage;         // share of destroyed or broken shadow squares
uniform vec3 uClear;           // theta, y, radius of the calm, open sky over the landing site
uniform vec3 uShadowGeo;       // radius, half height, wire half width
uniform vec3 uStar;            // radius, surface radiance, corona strength
uniform vec3 uStarTint;
uniform vec4 uCloud;           // coverage, drift (rad), low altitude, high altitude
uniform vec3 uCityColA, uCityColB;
uniform float uCityI;
uniform vec3 uHullCol, uHullAccent, uLightCol, uWallCol;
uniform float uHullLights;
uniform vec4 uHullStyle;       // panel density, accent coverage, open-truss share, inhabited-window share
uniform float uHullFill;       // exterior fill gain: lets the hull's own colour read from orbit
uniform vec4 uRib;             // rib spacing (rad), half width (rad), height, girder height
uniform vec3 uFillDir;         // exterior fill light (object space)
uniform float uDayness;        // 1 for a camera under a daylit sky: stars and nebulae wash out
uniform highp sampler3D uNoise3D;  // tileable cloud noise: r billows, g fine cells
#define NJET 36
#define NSHIP 14
uniform vec4 uJets[NJET];          // xyz rim jet nozzle, w flicker
uniform vec4 uShips[NSHIP];        // xyz position, w blink
uniform vec4 uShipDir[NSHIP];      // xyz velocity direction, w colour class
#ifdef NEAR
uniform sampler2D uPatchTex;
uniform vec4 uPatchA;          // theta0, y0, Sx, Sy
uniform vec4 uPatchB;          // cx, cy (rational warp), cos theta0, sin theta0
uniform float uNearBlend;      // fades ground relief and detail in as the camera comes down
#endif

#define K_NONE 0
#define K_FLOOR 1
#define K_WALLIN 2
#define K_WALLTOP 3
#define K_HULL 4
#define K_SIDE 5
#define K_RIB 6
#define K_SQUARE 7
#define K_STAR 8
const vec3 NIGHT_AMB = vec3(0.0052, 0.0076, 0.0128);

struct Hit { float t; int kind; vec3 n; vec2 uv; };

float wrapAng(float a) { return a - TAU * floor((a + PI) / TAU); }

// ------------------------------------------------------------------------------------------- shadow squares
// per-square condition: x = width factor (0 when destroyed), y = lower edge of the surviving part (-1..1)
vec2 squareState(float k) {
  k = mod(k, uShadow.x);
  vec3 h = hash3(ivec3(int(k + 0.5), 91, 7), uSeed + 960u);
  if (h.x < uDamage * 0.55) return vec2(0.0, 0.0);
  if (h.x < uDamage) return vec2(0.35 + 0.5 * h.y, h.z * 1.4 - 0.7);
  return vec2(1.0, -1.5);
}
// sunlight reaching (theta, y): x with a penumbra widened by soft.x, y widened by soft.y
vec2 litPair(float th, float y, vec2 soft) {
  float D = TAU / uShadow.x;
  float u = th - uShadow.z + 0.5 * D;
  float k = floor(u / D);
  float d = abs(u - k * D - 0.5 * D);
  vec2 pen = vec2(uShadow.w) + soft;
  float half_ = uShadow.y;
  vec2 st = uDamage > 0.0 ? squareState(k) : vec2(1.0, -1.5);
  half_ *= st.x;
  if (half_ <= 0.0) return vec2(1.0);
  vec2 occ = 1.0 - smoothstep(vec2(half_) - pen, vec2(half_) + pen, vec2(d));
  float ye = uShadowGeo.y / uShadowGeo.x;
  occ *= 1.0 - smoothstep(vec2(ye) - pen, vec2(ye) + pen, vec2(abs(y)));
  if (st.y > -1.2) occ *= smoothstep(vec2(st.y * ye) - pen, vec2(st.y * ye) + pen, vec2(y));
  return 1.0 - occ;
}
float litAt(float th, float y, float soft) { return litPair(th, y, vec2(soft)).x; }
vec3 twilight(float lit) { return mix(vec3(1.0, 0.52, 0.24), vec3(1.0), smoothstep(0.0, 0.75, lit)); }
vec3 sunTrans(float alt) {
  float a = max(alt, 0.0);
  return exp(-(uBetaR * (uHr * exp(-a / uHr)) + vec3(1.1 * uBetaM * uHm * exp(-a / uHm))));
}

// ----------------------------------------------------------------------------------------------- geometry
void tryHit(inout Hit h, float t, int kind, vec3 n) { if (t > 1e-6 && t < h.t) { h.t = t; h.kind = kind; h.n = n; } }

void traceRing(vec3 ro, vec3 rd, inout Hit h) {
  float w3 = uW2 + uTw;
  vec2 t = cylY(ro, rd, 1.0);
  for (int i = 0; i < 2; i++) {
    float tt = i == 0 ? t.x : t.y;
    if (tt > 1e-6 && tt < h.t) { vec3 p = ro + rd * tt; if (abs(p.y) <= uW2) tryHit(h, tt, K_FLOOR, -normalize(vec3(p.x, 0.0, p.z))); }
  }
  t = cylY(ro, rd, 1.0 + uHull);
  for (int i = 0; i < 2; i++) {
    float tt = i == 0 ? t.x : t.y;
    if (tt > 1e-6 && tt < h.t) { vec3 p = ro + rd * tt; if (abs(p.y) <= w3) tryHit(h, tt, K_HULL, normalize(vec3(p.x, 0.0, p.z))); }
  }
  t = cylY(ro, rd, 1.0 - uHw);
  for (int i = 0; i < 2; i++) {
    float tt = i == 0 ? t.x : t.y;
    if (tt > 1e-6 && tt < h.t) { vec3 p = ro + rd * tt; float ay = abs(p.y); if (ay >= uW2 && ay <= w3) tryHit(h, tt, K_WALLTOP, -normalize(vec3(p.x, 0.0, p.z))); }
  }
  if (abs(rd.y) > 1e-9) {
    for (int i = 0; i < 4; i++) {
      float yy = (i < 2 ? uW2 : w3) * ((i == 0 || i == 2) ? 1.0 : -1.0);
      float tt = (yy - ro.y) / rd.y;
      if (tt <= 1e-6 || tt >= h.t) continue;
      vec3 p = ro + rd * tt;
      float r = length(p.xz);
      if (i < 2) { if (r >= 1.0 - uHw && r <= 1.0) tryHit(h, tt, K_WALLIN, vec3(0.0, -sign(yy), 0.0)); }
      else if (r >= 1.0 - uHw && r <= 1.0 + uHull) tryHit(h, tt, K_SIDE, vec3(0.0, sign(yy), 0.0));
    }
  }
}

// protruding axial ribs and circumferential girders on the outer hull
void traceRibs(vec3 ro, vec3 rd, inout Hit h) {
  float Ro = 1.0 + uHull + uRib.z;
  vec2 a = cylY(ro, rd, Ro);
  if (a.y <= 0.0 || a.x >= h.t || a.y < a.x) return;
  float t0 = max(a.x, 0.0);
  vec2 inner = cylY(ro, rd, 1.0 + uHull);
  float t1 = (inner.y > inner.x && inner.x > t0) ? inner.x : a.y;
  t1 = min(t1, h.t);
  if (t1 <= t0) return;
  vec3 p0 = ro + rd * t0, p1 = ro + rd * t1;
  float w3 = uW2 + uTw;
  float D = uRib.x, hw = uRib.y;
  float th0 = atan(p0.z, p0.x);
  float cell0 = mod(th0 + hw, D);
  if (t0 > 1e-6 && abs(p0.y) <= w3 && cell0 < 2.0 * hw) { tryHit(h, t0, K_RIB, normalize(vec3(p0.x, 0.0, p0.z))); return; }
  // axial rib side faces
  float dth = wrapAng(atan(p1.z, p1.x) - th0);
  float dir = dth >= 0.0 ? 1.0 : -1.0;
  float next = dir > 0.0 ? th0 + (D - cell0) : th0 - (cell0 - 2.0 * hw);
  if (abs(next - th0) <= abs(dth)) {
    vec3 n = vec3(-sin(next), 0.0, cos(next));
    float den = dot(rd, n);
    if (abs(den) > 1e-7) {
      float tp = -dot(ro, n) / den;
      vec3 p = ro + rd * tp;
      float r = length(p.xz);
      if (tp > t0 && tp <= t1 + 1e-5 && abs(p.y) <= w3 && r >= 1.0 + uHull && r <= Ro) tryHit(h, tp, K_RIB, -n * dir);
    }
  }
  // girders: rings at y = 0 and y = +-0.62 W2
  for (int i = 0; i < 3; i++) {
    float yc = float(i - 1) * uW2 * 0.62;
    float gw = i == 1 ? 0.0035 : 0.0022;
    float Rg = 1.0 + uHull + uRib.w;
    vec2 g = cylY(ro, rd, Rg);
    if (g.y < g.x || g.x >= h.t) continue;
    float g0 = max(g.x, 0.0);
    vec3 q = ro + rd * g0;
    if (g0 > 1e-6 && abs(q.y - yc) < gw) { tryHit(h, g0, K_RIB, normalize(vec3(q.x, 0.0, q.z))); continue; }
    if (abs(rd.y) > 1e-7) {
      float side = q.y > yc ? 1.0 : -1.0;
      float tp = (yc + side * gw - ro.y) / rd.y;
      vec3 p = ro + rd * tp;
      float r = length(p.xz);
      if (tp > g0 && r >= 1.0 + uHull && r <= Rg && rd.y * side < 0.0) tryHit(h, tp, K_RIB, vec3(0.0, side, 0.0));
    }
  }
}

void traceSquares(vec3 ro, vec3 rd, inout Hit h) {
  float rs = uShadowGeo.x;
  vec2 t = cylY(ro, rd, rs);
  float D = TAU / uShadow.x;
  for (int i = 0; i < 2; i++) {
    float tt = i == 0 ? t.x : t.y;
    if (tt <= 1e-6 || tt >= h.t) continue;
    vec3 p = ro + rd * tt;
    if (abs(p.y) > uShadowGeo.y) continue;
    float th = atan(p.z, p.x);
    float u = th - uShadow.z + 0.5 * D;
    float local = u - floor(u / D) * D - 0.5 * D;
    vec2 st = uDamage > 0.0 ? squareState(floor(u / D)) : vec2(1.0, -1.5);
    if (st.x <= 0.0) continue;
    if (st.y > -1.2) {
      float ragged = 0.06 * gnoise(p * 60.0, uSeed + 961u) + 0.04 * gnoise(p * 190.0, uSeed + 962u);
      if (p.y / uShadowGeo.y < st.y + ragged) continue;
      if (abs(local) > uShadow.y * st.x * (1.0 + ragged)) continue;
    }
    if (abs(local) <= uShadow.y) {
      vec3 er = vec3(p.x, 0.0, p.z) / rs;
      tryHit(h, tt, K_SQUARE, dot(rd, er) > 0.0 ? -er : er);
      if (h.kind == K_SQUARE && h.t == tt) h.uv = vec2(local * rs, p.y);
    }
  }
}

Hit traceScene(vec3 ro, vec3 rd) {
  Hit h = Hit(1e9, K_NONE, vec3(0.0, 1.0, 0.0), vec2(0.0));
  vec2 s = raySphere(ro, rd, uStar.x);
  if (s.x <= s.y && s.x > 0.0) { h.t = s.x; h.kind = K_STAR; h.n = (ro + rd * s.x) / uStar.x; }
  traceSquares(ro, rd, h);
  traceRing(ro, rd, h);
#ifndef NEAR
  traceRibs(ro, rd, h);
#endif
  return h;
}

#ifdef NEAR
// ------------------------------------------------------------------------------------- landing site patch
// angle from the landing meridian (small-angle series; anything far away reports "outside")
float patchS(vec3 p) {
  float cx = p.x * uPatchB.z + p.z * uPatchB.w;
  if (cx < 0.8 * length(p.xz)) return 10.0;
  float r = (p.z * uPatchB.z - p.x * uPatchB.w) / cx, r2 = r * r;
  return r * (0.999866 + r2 * (-0.3302995 + r2 * 0.180141));
}
vec2 patchUV(float s, float y, out float wgt, out vec2 texel) {
  vec2 z = vec2(s, y - uPatchA.y) / uPatchA.zw;
  vec2 k = 1.0 + uPatchB.xy * abs(z);
  vec2 q = z * (1.0 + uPatchB.xy) / k;
  wgt = (1.0 - smoothstep(0.82, 0.98, abs(q.x))) * (1.0 - smoothstep(0.985, 1.0, abs(q.y)));
  texel = 2.0 * uPatchA.zw * k * k / ((1.0 + uPatchB.xy) * vec2(textureSize(uPatchTex, 0)));
  return q * 0.5 + 0.5;
}
float terrainAt(vec3 p, float fp) {
  float w; vec2 tx;
  vec2 uv = patchUV(patchS(p), p.y, w, tx);
  if (w <= 0.0) return 0.0;
  float lod = clamp(log2(fp / min(tx.x, tx.y)), 0.0, 6.0);
  return textureLod(uPatchTex, uv, lod).x * uTerrain * w * uNearBlend;
}
bool marchTerrain(vec3 ro, vec3 rd, float tMax, float jit, out float tHit) {
  tHit = 0.0;
  float rInner = 1.0 - uHmax;
  vec2 inner = cylY(ro, rd, rInner);
  float tA = 0.0, tB = tMax;
  if (length(ro.xz) < rInner) tA = max(inner.y, 0.0);
  else if (inner.y > inner.x && inner.x > 0.0) tB = min(tB, inner.x);
  vec2 sl = slabY(ro, rd, uW2);
  tA = max(tA, sl.x); tB = min(tB, sl.y);
  vec2 fl = cylY(ro, rd, 1.0);
  tB = min(tB, min(fl.y, tA + 0.7));
  if (tB <= tA) return false;
  float pa = pixelAngle();
  float t = tA + jit * max(tA * 0.004, 3e-5);
  float prevT = tA, prevAlt = 1.0, alt = 1.0;
  for (int i = 0; i < MARCH_STEPS; i++) {
    vec3 p = ro + rd * t;
    float fp = t * pa;
    alt = 1.0 - length(p.xz) - terrainAt(p, fp);
    if (alt < fp * 0.25) {
      float a = prevT, b = t, fa = prevAlt, fb = alt;
      for (int k = 0; k < 5; k++) {
        float m = abs(fa - fb) > 1e-12 ? clamp(a + (b - a) * fa / (fa - fb), mix(a, b, 0.1), mix(a, b, 0.9)) : 0.5 * (a + b);
        vec3 pm = ro + rd * m;
        float fm = 1.0 - length(pm.xz) - terrainAt(pm, m * pa);
        if (fm < 0.0) { b = m; fb = fm; } else { a = m; fa = fm; }
      }
      tHit = alt < 0.0 ? b : t;
      return true;
    }
    prevT = t; prevAlt = alt;
    float q = float(i) / float(MARCH_STEPS);
    t += max(alt * 0.3, max(t * (0.0022 + 0.03 * q * q * q), 1.0e-5));
    if (t > tB) return false;
  }
  // out of steps while skimming a slope: accept the last position rather than seeing through the hill
  if (alt < t * 0.01) { tHit = t; return true; }
  return false;
}
#endif

// ------------------------------------------------------------------------------------------------- clouds
// fair weather over the landing site: broken, thinner cover nearby, normal further along the ring
float clearSky(float th, float y) {
  if (uClear.z <= 0.0) return 1.0;
  float dA = wrapAng(th - uClear.x);
  if (abs(dA) > uClear.z * 8.0) return 1.0;
  float d = length(vec2(dA / 2.4, y - uClear.y));
  return mix(0.34, 1.0, smoothstep(uClear.z * 0.4, uClear.z * 2.4, d));
}
// the ground-level view thins the deck at mid distance so the concave horizon does not pile into a solid band
float gThin = 0.0;
float thinAt(float t) { return 0.24 * smoothstep(0.022, 0.065, t) * (1.0 - smoothstep(0.16, 0.34, t)); }
const mat3 VROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
// shared coverage potential: baked weather + billow detail + mesoscale clumps (identical for far and volume views)
float cloudPot(vec3 pc, float base, float storm, float fp, out float n1) {
  n1 = 0.5;
  float pot = base;
  if (pot < 0.12) return pot;
  vec3 q = VROT * pc;
  float lodA = log2(max(fp * 120.0 * 48.0, 1.0));
  if (lodA < 4.5) { n1 = textureLod(uNoise3D, q * 120.0, lodA).r; pot += (n1 - 0.5) * 0.5 * (1.0 - smoothstep(3.0, 4.5, lodA)); }
  if (pot > 0.25) {
    float lodB = log2(max(fp * 9.0 * 48.0, 1.0));
    float cl = textureLod(uNoise3D, q.zxy * 9.0, lodB).r * 0.7 + textureLod(uNoise3D, q.yzx * 22.0 + vec3(0.31), lodB + 1.3).g * 0.3;
    pot -= (1.0 - smoothstep(0.24, 0.56, cl)) * 0.34 * (1.0 - storm * 0.6);
  }
  return pot - gThin;
}
vec2 cloudLow(float th, float y, float fp) {
  float thc = th - uCloud.y;
  vec2 uv = vec2(thc / TAU, y / (2.0 * uW2) + 0.5);
  float lod = max(log2(fp / (TAU / float(textureSize(uCloudTex, 0).x))), 0.0);
  vec4 c = textureLod(uCloudTex, uv, lod);
  float n1;
  float pot = cloudPot(vec3(cos(thc), y, sin(thc)), c.r, c.b, fp, n1);
  float cov = smoothstep(1.0 - uCloud.x - 0.1, 1.0 - uCloud.x + 0.28, pot) * clearSky(th, y) * smoothstep(0.0, 0.08, uCloud.x);
  float thick = clamp(cov * (0.25 + c.b * 0.95), 0.0, 1.0);
  return vec2(cov, thick);
}
float cloudHigh(float th, float y, float fp) {
  float thc = th - uCloud.y * 1.55 - 1.9;
  vec2 uv = vec2(thc / TAU, y / (2.0 * uW2) + 0.5);
  float lod = max(log2(fp / (TAU / float(textureSize(uCloudTex, 0).x))), 0.0);
  float c = textureLod(uCloudTex, uv, lod).g;
  const float DF = 260.0;
  if (fp * DF < 0.8 && c > 0.05) {
    // wind-combed filaments gathered into tufts
    vec3 pc = vec3(cos(thc), y, sin(thc));
    vec2 w = vec2(gnoise(pc * 38.0, uSeed + 303u), gnoise(pc * 38.0 + 5.1, uSeed + 304u));
    float fil = fbmAA(pc * vec3(DF * 0.35, DF * 1.4, DF * 0.35) + vec3(w, -w.x) * 2.0, 4, 0.6, uSeed + 302u, fp * DF * 1.4);
    float tuft = gnoise(pc * 95.0 + vec3(w, w.y) * 1.2, uSeed + 306u);
    c *= mix(clamp(0.75 + 1.4 * fil, 0.0, 1.5) * smoothstep(-0.3, 0.25, tuft), 0.75, smoothstep(0.35, 0.8, fp * DF));
  }
  return clamp(c, 0.0, 1.0) * smoothstep(0.0, 0.6, uCloud.x);
}
#define NEV 8
struct CEv { float t; vec3 col; float a; };
void insertEv(CEv e, inout CEv ev[NEV], inout int nev) {
  if (nev >= NEV) return;
  int j = nev;
  while (j > 0 && ev[j - 1].t > e.t) { ev[j] = ev[j - 1]; j--; }
  ev[j] = e; nev++;
}
#ifdef NEAR
// ---------------------------------------------------------------------- volumetric cumulus near the camera
const float VOL_FADE0 = 0.055, VOL_FADE1 = 0.095;
// returns density; lighting: x optical depth toward the star (up), y billow exposure
float cloudDensity(vec3 p, float fp, out vec2 lighting) {
  lighting = vec2(0.0, 0.5);
  float r = length(p.xz);
  float base = uCloud.z - 0.00055, top0 = uCloud.z + 0.0013;
  float h01 = (1.0 - r - base) / (top0 - base);
  if (h01 <= -0.25 || h01 >= 1.0 || abs(p.y) > uW2) return 0.0;
  float th = atan(p.z, p.x);
  float thc = th - uCloud.y;
  vec4 c = textureLod(uCloudTex, vec2(thc / TAU, p.y / (2.0 * uW2) + 0.5), 0.0);
  float thr = 1.0 - uCloud.x - 0.09;
  if (c.r + 0.25 <= thr) return 0.0;
  vec3 pc = vec3(cos(thc) * r, p.y, sin(thc) * r);
  float n1;
  float pot = cloudPot(pc, c.r, c.b, fp, n1);
  float cov = smoothstep(thr, thr + 0.35, pot) * clearSky(th, p.y);
  if (cov <= 0.0) return 0.0;
  float top = mix(0.3, 1.0, clamp(c.b * 1.3 - 0.15 + (n1 - 0.5) * 0.7, 0.0, 1.0));
  float bottom = textureLod(uNoise3D, pc * 55.0 + vec3(0.37), 0.0).r * 0.45 - 0.25;
  float prof = smoothstep(bottom, bottom + 0.14, h01) * (1.0 - smoothstep(top * 0.5, top, h01));
  float d = cov * prof * 1.9;
  if (d <= 0.05) return 0.0;
  float lod2 = max(log2(fp * 470.0 * 48.0), 0.0);
  vec2 n2 = textureLod(uNoise3D, pc * 470.0 + vec3(0.0, uTime * 0.01, 0.0), lod2).rg;
  d -= (1.0 - n2.x) * 1.2 * (1.0 - 0.45 * prof);
  if (fp < 0.00008 && d > 0.05) {
    float n3 = textureLod(uNoise3D, pc * 1650.0, max(log2(fp * 1650.0 * 48.0), 0.0)).g;
    d -= (1.0 - n3) * 0.3 * (1.0 - min(d, 1.0)) * (1.0 - smoothstep(0.00003, 0.00008, fp));
  }
  lighting = vec2(cov * (max(top - h01, 0.0) * 2.4 + 0.25) + max(d, 0.0) * 0.4, n2.x);
  return clamp((d - 0.07) * 1.65, 0.0, 1.0);
}
vec4 marchCloud(vec3 ro, vec3 rd, float t0, float t1, float jit, out float tm) {
  const float SIG = 3400.0;
  const float K = 0.0065;
  vec3 C = vec3(0.0); float T = 1.0, tw = 0.0, ww = 0.0;
  float pa = pixelAngle();
  float a0 = log(t0 + K), a1 = log(t1 + K);
  int N = clamp(int((a1 - a0) / 0.045) + 6, 6, CLOUD_STEPS);
  float da = (a1 - a0) / float(N);
  float e0 = t0;
  for (int i = 0; i < CLOUD_STEPS; i++) {
    if (i >= N) break;
    float e1 = exp(a0 + da * float(i + 1)) - K;
    float dt = e1 - e0;
    float t = e0 + dt * fract(jit + float(i) * 0.618034);
    e0 = e1;
    vec3 p = ro + rd * t;
    float fade = 1.0 - smoothstep(VOL_FADE0, VOL_FADE1, t);
    gThin = thinAt(t);
    vec2 lg;
    float d = cloudDensity(p, max(pa * t, dt * 0.05), lg) * fade;
    if (d <= 0.002) continue;
    float r = length(p.xz);
    float th = atan(p.z, p.x);
    vec3 L = -p / length(p);
    float alt = 1.0 - r;
    float tauS = lg.x * 1.25;
    vec2 lp = litPair(th, p.y, vec2(0.006, 0.08));
    float lit = lp.x;
    vec3 E = uSunColor * sunTrans(alt) * lit * twilight(lit);
    float sunVis = (0.8 * exp(-tauS) + 0.2 * exp(-tauS * 0.12)) * (0.72 + 0.56 * lg.y);
    float fw = pow(max(dot(rd, L), 0.0), 6.0);
    float h01 = clamp((alt - uCloud.z + 0.00055) / 0.00185, 0.0, 1.0);
    vec3 col = E * (sunVis * (0.88 + fw * 1.4 * (1.0 - d)) + 0.05)
      + uSunColor * (uSkyAmb * (0.55 + 0.9 * h01) + NIGHT_AMB) * lp.y
      + uSunColor * vec3(0.05, 0.045, 0.035) * (1.0 - h01) * lit;
    if (lit < 0.6 && uCityI > 0.0) col += uCityColA * textureLod(uMatTex, vec2(th / TAU, p.y / (2.0 * uW2) + 0.5), 3.0).g * 0.11 * uCityI * (1.0 - lit) * (1.0 - h01);
    float a = 1.0 - exp(-d * SIG * dt);
    C += T * a * col; tw += T * a * t; ww += T * a;
    T *= 1.0 - a;
    if (T < 0.04) { T = 0.0; break; }
  }
  tm = ww > 1e-6 ? tw / ww : t0;
  return vec4(C, 1.0 - T);
}
void nearClouds(vec3 ro, vec3 rd, float tmax, float jit, inout CEv ev[NEV], inout int nev) {
  if (uCloud.x <= 0.0) return;
  vec2 o = cylY(ro, rd, 1.0 - (uCloud.z - 0.00105));
  if (o.y <= o.x) return;
  vec2 inn = cylY(ro, rd, 1.0 - (uCloud.z + 0.0013));
  vec2 sl = slabY(ro, rd, uW2);
  float lo = max(max(o.x, 0.0), sl.x), hi = min(min(o.y, sl.y), min(tmax, VOL_FADE1));
  if (hi <= lo) return;
  vec2 a = vec2(lo, hi), b = vec2(1.0, 0.0);
  if (inn.y > inn.x) { a = vec2(lo, min(hi, inn.x)); b = vec2(max(lo, inn.y), hi); }
  for (int k = 0; k < 2; k++) {
    vec2 s = k == 0 ? a : b;
    if (s.y - s.x < 2e-5) continue;
    float tm;
    vec4 c = marchCloud(ro, rd, s.x, s.y, jit, tm);
    if (c.a > 0.001) insertEv(CEv(tm, c.rgb / c.a, c.a), ev, nev);
  }
}
#endif
CEv shadeCloud(vec3 ro, vec3 rd, float t, int layer) {
  vec3 p = ro + rd * t;
  float th = atan(p.z, p.x);
  float r = length(p.xz);
  vec3 er = vec3(p.x, 0.0, p.z) / r;
  float mu = dot(rd, er);
  float fp = pixelAngle() * t / max(abs(mu), 0.6);
  float alt = layer == 0 ? uCloud.z : uCloud.w;
  float lit = litAt(th, p.y, 0.006 + fp);
  vec3 E = uSunColor * sunTrans(alt) * lit * twilight(lit);
  vec3 sky = uSunColor * (uSkyAmb * litAt(th, p.y, 0.08) + NIGHT_AMB);
  CEv e = CEv(t, vec3(0.0), 0.0);
  float slant = max(abs(mu), 0.12);
  if (layer == 0) {
    vec2 c = cloudLow(th, p.y, fp);
    if (c.x <= 0.001) return e;
    float graze = 1.0 - smoothstep(0.08, 0.45, abs(mu));
    if (graze > 0.0) {
      float clump = textureLod(uNoise3D, (VROT * vec3(cos(th - uCloud.y), p.y, sin(th - uCloud.y))) * 47.0, log2(max(fp * 47.0 * 48.0, 1.0))).r;
      c.x *= mix(1.0, smoothstep(0.32, 0.62, clump), graze * 0.85);
    }
    float tau = c.x * c.x * (1.3 + 9.0 * c.y) + c.x * 0.12;
    e.a = 1.0 - exp(-tau / max(slant, 0.28));
    // pseudo relief: shade the deck by how its thickness falls off toward an oblique "light"
    vec2 c2 = cloudLow(th + 0.0016, p.y + 0.0009, max(fp, 0.0012));
    float emboss = clamp(1.0 + 0.62 * (c.x * (0.35 + c.y) - c2.x * (0.35 + c2.y)), 0.55, 1.28);
    if (mu > 0.0) e.col = E * mix(0.36, 0.78, c.y) * emboss + sky * 0.8;
    else {
      float fw = pow(max(dot(rd, -p / length(p)), 0.0), 8.0);
      e.col = E * (mix(0.42, 0.1, c.y) * emboss + fw * (1.0 - c.y) * 1.2) + sky * 0.55 + uSunColor * 0.025 * lit;
    }
    if (lit < 0.6 && uCityI > 0.0) {
      float city = textureLod(uMatTex, vec2(th / TAU, p.y / (2.0 * uW2) + 0.5), 4.0).g;
      e.col += uCityColA * city * 0.09 * uCityI * (1.0 - lit) * (mu > 0.0 ? 0.7 : 1.4);
    }
  } else {
    float c = cloudHigh(th, p.y, fp);
    if (c <= 0.001) return e;
    e.a = (1.0 - exp(-c * c * 0.22 / max(abs(mu), 0.28))) * (0.25 + 0.75 * lit);
    float fw = pow(max(dot(rd, -p / length(p)), 0.0), 6.0);
    e.col = E * (mu > 0.0 ? 0.72 : 0.8 + 2.0 * fw) + sky;
  }
  return e;
}

// --------------------------------------------------------------------------------------------- atmosphere
void atmosphere(vec3 ro, vec3 rd, float tmax, float jit, CEv ev[NEV], int nev, out vec3 L, out vec3 T, out vec3 Tnear) {
  L = vec3(0.0); T = vec3(1.0); Tnear = vec3(1.0);
  vec2 oc = cylY(ro, rd, 1.0);
  vec2 sl = slabY(ro, rd, uW2);
  float lo = max(max(oc.x, sl.x), 0.0), hi = min(min(oc.y, sl.y), tmax);
  vec2 s0 = vec2(0.0), s1 = vec2(0.0);
  if (hi > lo) {
    vec2 ic = cylY(ro, rd, 1.0 - uAtmTop);
    if (ic.y > ic.x) { s0 = vec2(lo, min(hi, ic.x)); s1 = vec2(max(lo, ic.y), hi); }
    else {
      float a = dot(rd.xz, rd.xz);
      float tc = a > 1e-9 ? clamp(-dot(ro.xz, rd.xz) / a, lo, hi) : lo;
      s0 = vec2(lo, tc); s1 = vec2(tc, hi);
    }
  }
  int ei = 0;
  float g = 0.76;
  for (int k = 0; k < 2; k++) {
    vec2 s = k == 0 ? s0 : s1;
    float len = s.y - s.x;
    if (len > 1e-6) {
      for (int i = 0; i < ATM_STEPS; i++) {
        float u0 = float(i) / float(ATM_STEPS), u1 = float(i + 1) / float(ATM_STEPS);
        float e0 = k == 0 ? s.x + len * u0 * u0 : s.y - len * (1.0 - u0) * (1.0 - u0);
        float e1 = k == 0 ? s.x + len * u1 * u1 : s.y - len * (1.0 - u1) * (1.0 - u1);
        float dt = e1 - e0;
        float t = e0 + dt * jit;
        while (ei < nev && ev[ei].t < t) { L += T * ev[ei].col * ev[ei].a; T *= 1.0 - ev[ei].a; ei++; }
        vec3 p = ro + rd * t;
        float alt = 1.0 - length(p.xz);
        float dR = exp(-max(alt, 0.0) / uHr), dM = exp(-max(alt, 0.0) / uHm);
        float th = atan(p.z, p.x);
        vec2 lp = litPair(th, p.y, vec2(0.014, 0.1));
        float lit = lp.x, litS = lp.y;
        float c = dot(rd, p) * -inversesqrt(dot(p, p));
        float phR = 0.1875 * (1.0 + c * c);
        float dm = 1.0 + g * g - 2.0 * g * c;
        float phM = (1.0 - g * g) / (4.0 * dm * sqrt(dm));
        vec3 bR = uBetaR * dR; float bM = uBetaM * dM;
        vec3 S = (bR + vec3(bM)) * uSunColor * (uMS * (0.015 + 0.985 * litS));
        if (lit > 0.001) S += (bR * phR + vec3(bM * phM)) * uSunColor * sunTrans(alt) * twilight(lit) * lit;
        if (litS < 0.99) {
          float ag = (alt - 1.7 * uHr) / (0.45 * uHr);
          S += vec3(0.28, 0.95, 0.5) * (0.22 * exp(-ag * ag)) * (1.0 - litS);
        }
        vec3 ext = bR + vec3(1.1 * bM) + vec3(1e-4);
        vec3 tr = exp(-ext * dt);
        L += T * S * (vec3(1.0) - tr) / ext;
        T *= tr;
      }
    }
    if (k == 0) Tnear = T;
  }
  while (ei < nev) { L += T * ev[ei].col * ev[ei].a; T *= 1.0 - ev[ei].a; ei++; }
}

// --------------------------------------------------------------------------------------------- city lights
vec3 cityEmission(vec2 q, float dens, float fp) {
  // winding streets: coordinates warped so no lattice survives
  vec3 pc = vec3(cos(q.x), q.y, sin(q.x));
  vec2 w = vec2(gnoise(pc * 340.0 + 3.0, uSeed + 506u), gnoise(pc * 340.0 + 11.0, uSeed + 507u))
    + 0.45 * vec2(gnoise(pc * 1100.0 + 5.0, uSeed + 508u), gnoise(pc * 1100.0 + 17.0, uSeed + 509u));
  vec2 qw = q + w * 0.0009;
  vec2 dc = floor(qw / 0.0087);
  vec3 dh = h32(dc, uSeed + 500u);
  vec3 col = mix(uCityColA, uCityColB, smoothstep(0.52, 0.58, dh.x));
  float ang = dh.y * 3.14159;
  vec2 g = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * qw;
  // arterial roads, only partly lit
  const float P1 = 0.0029, W1 = 0.00011;
  float hx = pulses(g.x, P1, W1, fp) * step(0.35, h12(vec2(floor(g.x / P1), floor(g.y / P1 * 0.5)), uSeed + 501u));
  float hy = pulses(g.y, P1, W1, fp) * step(0.35, h12(vec2(floor(g.x / P1 * 0.5), floor(g.y / P1)), uSeed + 502u));
  float roads = max(hx, hy) / (W1 / P1 * 1.25);
  roads = mix(roads, 1.0, smoothstep(0.3, 0.9, fp / P1));
  // lamps: sparse points, denser toward the centres
  const float P2 = 0.00031;
  vec2 c2 = floor(qw / P2);
  vec3 r2 = h32(c2, uSeed + 503u);
  float lamp = dotCov(length((qw / P2 - c2 - 0.15 - 0.7 * r2.xy) * P2), 0.000052, fp) * step(r2.z, 0.2 + 0.6 * dens);
  lamp /= 3.14159 * 0.000052 * 0.000052 / (P2 * P2) * (0.2 + 0.6 * dens);
  lamp = mix(lamp, 1.0, smoothstep(0.3, 0.85, fp / P2));
  // town cores
  const float P3 = 0.0043;
  vec2 c3 = floor(qw / P3);
  vec3 r3 = h32(c3, uSeed + 504u);
  float d3 = length((qw / P3 - c3 - 0.2 - 0.6 * r3.xy) * P3);
  float R3 = 0.00045 + 0.0006 * r3.z;
  float hubs = exp(-d3 * d3 / (R3 * R3)) * step(0.4, r3.z) / (3.14159 * R3 * R3 / (P3 * P3) * 0.6);
  hubs = mix(hubs, 1.0, smoothstep(0.35, 0.9, fp / P3));
  float patchy = smoothstep(-0.32, 0.28, gnoise(pc * 620.0 + 7.0, uSeed + 505u));
  patchy = mix(patchy * 1.6, 1.0, smoothstep(0.25, 0.8, fp * 620.0));
  float pattern = 0.17 * roads + 0.6 * lamp * patchy + 0.23 * hubs;
  float core = smoothstep(0.25, 0.9, dens);
  vec3 hot = mix(col, vec3(1.0, 0.93, 0.82), clamp(core * 0.55 + hubs * 0.04, 0.0, 0.8));
  float farGain = 1.0 + 1.6 * smoothstep(0.0004, 0.0016, fp);
  return hot * (dens * 0.6 + core * core * 1.3) * pattern * uCityI * farGain;
}

// ------------------------------------------------------------------------------- reflections on open water
vec3 envReflect(vec3 p, vec3 R, vec3 up, float litLocal, float rough) {
  float el = max(dot(R, up), 0.015);
  vec3 tau = (uBetaR * uHr + vec3(uBetaM * uHm)) / (el + 0.03);
  vec3 sky = uSunColor * (vec3(1.0) - exp(-tau)) * 0.34 * litLocal + uSunColor * NIGHT_AMB * 0.5;
  vec3 q0 = p + up * 3e-4;
  vec2 t = cylY(q0, R, 0.9995);
  if (t.y > 0.02 && t.y > t.x) {
    vec3 q = q0 + R * t.y;
    // the arch across the ring, smeared by the roughness of the water over the long way back: never a hard image edge
    float spread = max(rough * t.y, 0.004);
    float cover = smoothstep(uW2 + spread, uW2 - spread, abs(q.y));
    if (cover > 0.0) {
      float th = atan(q.z, q.x);
      float qy = clamp(q.y, -uW2, uW2);
      vec2 uv = vec2(th / TAU, qy / (2.0 * uW2) + 0.5);
      vec3 a = textureLod(uAlbedoTex, uv, clamp(log2(spread / uTexel.x), 5.5, 8.0)).rgb;
      a = mix(a, vec3(0.62), cloudLow(th, qy, max(spread * 0.25, 0.006)).x * 0.8);
      float fl = litAt(th, qy, max(spread * 0.5, 0.02));
      vec3 far = uSunColor * (a * (fl + NIGHT_AMB) + uSkyAmb * 0.9 * fl);
      return sky + far * exp(-tau) * cover;
    }
  }
  return sky;
}

// ------------------------------------------------------------------------------------------------- floor
vec3 shadeFloor(vec3 ro, vec3 rd, float t, vec3 drdx, vec3 drdy) {
  vec3 p = ro + rd * t;
  float r = length(p.xz);
  vec3 er = vec3(p.x, 0.0, p.z) / r;
  vec3 es = vec3(-er.z, 0.0, er.x);
  vec3 up = -er;
  float den = dot(up, rd);
  den = den < 0.0 ? min(den, -0.035) : max(den, 0.035);
  vec3 dpx = t * (drdx - rd * dot(up, drdx) / den);
  vec3 dpy = t * (drdy - rd * dot(up, drdy) / den);
  float th = atan(p.z, p.x);
  vec2 uv = vec2(th / TAU, p.y / (2.0 * uW2) + 0.5);
  vec2 gx = vec2(dot(dpx, es) / TAU, dpx.y / (2.0 * uW2));
  vec2 gy = vec2(dot(dpy, es) / TAU, dpy.y / (2.0 * uW2));
  float fpMin = min(length(dpx), length(dpy));
  float fp = clamp(sqrt(length(dpx) * length(dpy)), 1e-7, 1.0);
  vec4 alb = textureGrad(uAlbedoTex, uv, gx, gy);
  vec4 mat = textureGrad(uMatTex, uv, gx, gy);
  vec4 clim = textureGrad(uClimTex, uv, gx, gy);
  vec4 hg = textureGrad(uHeightTex, uv, gx, gy);
  float lod = clamp(log2(max(fp / uTexel.x, fp / uTexel.y)), 0.0, 7.0);
  vec2 e = exp2(lod) / vec2(textureSize(uHeightTex, 0));
  float hE = textureLod(uHeightTex, uv + vec2(e.x, 0.0), lod).x, hW = textureLod(uHeightTex, uv - vec2(e.x, 0.0), lod).x;
  float hN = textureLod(uHeightTex, uv + vec2(0.0, e.y), lod).x, hS = textureLod(uHeightTex, uv - vec2(0.0, e.y), lod).x;
  vec2 grad = vec2((hE - hW) / (2.0 * e.x * TAU), (hN - hS) / (2.0 * e.y * 2.0 * uW2)) * uTerrain;
  float H = hg.x, water = alb.a, depth = hg.z, mtn = hg.w;
  vec3 albedo = alb.rgb;
  float aoH = clamp(1.0 + (H - textureLod(uHeightTex, uv, lod + 3.0).x) * 1.1, 0.72, 1.16);
  float snow = mat.r, city = mat.g, rock = mat.a;
  float detailFrom = uTexel.x;
#ifdef NEAR
  {
    float w; vec2 tx;
    float sp = patchS(p);
    vec2 puv = patchUV(sp, p.y, w, tx);
    w *= uNearBlend;
    if (w > 0.0) {
      // a slope that faces the viewer is resolved far better than the grazing floor plane suggests
      float fpIso = t * sqrt(length(drdx) * length(drdy));
      if (fpIso < 0.7 * fp) {
        float sl = clamp(log2(fpIso / min(tx.x, tx.y)), 0.0, 7.0) + 1.0;
        vec2 se = max(tx, vec2(fpIso)) * 1.5;
        float wd; vec2 td;
        vec2 sg = vec2(textureLod(uPatchTex, patchUV(sp + se.x, p.y, wd, td), sl).x - textureLod(uPatchTex, patchUV(sp - se.x, p.y, wd, td), sl).x,
          textureLod(uPatchTex, patchUV(sp, p.y + se.y, wd, td), sl).x - textureLod(uPatchTex, patchUV(sp, p.y - se.y, wd, td), sl).x) / (2.0 * se) * uTerrain;
        float facing = max(dot(normalize(up - sg.x * es - sg.y * vec3(0.0, 1.0, 0.0)), -rd), 0.035);
        fp = mix(fp, clamp(fpIso / sqrt(facing), 1e-7, fp), w);
      }
      float plod = clamp(log2(fp / min(tx.x, tx.y)), 0.0, 7.0);
      vec4 ph = textureLod(uPatchTex, puv, plod);
      vec2 pe = max(tx, vec2(fp * 0.7)) * 0.9;
      float wd; vec2 td;
      float pE = textureLod(uPatchTex, patchUV(sp + pe.x, p.y, wd, td), plod).x;
      float pW = textureLod(uPatchTex, patchUV(sp - pe.x, p.y, wd, td), plod).x;
      float pN = textureLod(uPatchTex, patchUV(sp, p.y + pe.y, wd, td), plod).x;
      float pS = textureLod(uPatchTex, patchUV(sp, p.y - pe.y, wd, td), plod).x;
      vec2 pg = vec2(pE - pW, pN - pS) / (2.0 * pe) * uTerrain;
      float nearW = w * (1.0 - smoothstep(0.6, 1.6, fp / uTexel.x));
      H = mix(H, ph.x, w); grad = mix(grad, pg, w); depth = mix(depth, ph.z, nearW); mtn = mix(mtn, ph.w, w);
      if (ph.y > 0.004 && ph.y < 0.996) {
        float shoreN = fbmAA(p * 4200.0, 2, 0.62, uSeed + 620u, fp * 4200.0);
        float aw = clamp(fp * 1800.0, 0.06, 0.5);
        ph.y = mix(smoothstep(0.5 - aw, 0.5 + aw, ph.y + shoreN * 0.55 * (1.0 - abs(2.0 * ph.y - 1.0))), ph.y, smoothstep(0.7, 1.4, fp / uTexel.x));
      }
      float coarseH = textureLod(uPatchTex, puv, plod + 3.2).x;
      aoH = mix(aoH, clamp(1.0 + (ph.x - coarseH) * 3.2, 0.5, 1.28), w);
      water = mix(water, ph.y, nearW);
      detailFrom = mix(detailFrom, max(tx.x, tx.y), w);
    }
  }
#endif
  // procedural relief below the resolution of the maps
  float mag = 1.0 - smoothstep(0.5, 1.6, fp / detailFrom);
  if (mag > 0.0 && water < 0.99) {
    float rough = 0.07 + 0.42 * clamp(mtn + rock, 0.0, 1.0);
    vec2 dg = vec2(0.0);
    float f = 0.42 / detailFrom;
    for (int i = 0; i < 6; i++) {
      float w = 1.0 - smoothstep(0.3, 0.75, fp * f);
      if (w <= 0.0) break;
      vec4 n = gnoised(p * f, uSeed + 600u + uint(i) * 17u);
      float ridge = clamp(rock + mtn, 0.0, 1.0);
      vec3 gr = mix(n.yzw, -sign(n.x) * n.yzw, ridge * 0.8);
      dg += w * rough * 0.55 * vec2(dot(gr, es), gr.y);
      f *= 2.07;
    }
    grad += dg * mag * (1.0 - water);
  }
  float slope = length(grad);
#ifdef NEAR
  if (mag * uNearBlend > 0.01 && water < 0.99) {
    float s2, v2, r2;
    vec3 g = rwGround(p, H, slope, clim.r, clim.g, clim.b, clim.a, fp, uSeed, s2, v2, r2);
    vec3 urban = uPal[19] * (0.75 + 0.5 * h12(vec2(th, p.y) / 0.00032, uSeed + 93u));
    g = mix(g, urban, smoothstep(0.08, 0.75, city) * 0.7);
    float mb = mag * uNearBlend;
    albedo = mix(albedo, g, mb * (1.0 - water));
    snow = mix(snow, s2, mb); rock = mix(rock, r2, mb);
  }
  if (water > 0.01) {
    vec3 wc = rwWaterColor(p, depth, H > 0.003 ? 1.0 : 0.0, fp, uSeed);
    albedo = mix(albedo, wc, mag * water);
  }
#endif
  vec3 N = normalize(up - grad.x * es - grad.y * vec3(0.0, 1.0, 0.0));
  vec3 L = -normalize(p);
  float alt = max(H, 0.0) * uTerrain;
  float lit = litAt(th, p.y, fp);
  float litS = litAt(th, p.y, 0.07);
  vec3 sT = sunTrans(alt) * twilight(lit);
  // zenith star: add a gentle oblique "hill shade" so relief reads from orbit
  vec3 Lart = normalize(up + 0.9 * es + 0.55 * vec3(0.0, 1.0, 0.0));
  float NoL = dot(N, L);
  float relief = (dot(N, Lart) - dot(up, Lart)) * mix(0.62, 0.95, mag);
  gThin = 0.0;
  vec2 cl = cloudLow(th, p.y, max(fp * 1.5, 0.0004));
  float cshadow = 1.0 - 0.72 * cl.x * (0.45 + 0.55 * cl.y);
  vec3 sunE = uSunColor * sT * lit * cshadow;
  float ao = (1.0 - 0.35 * clamp(slope * 0.8, 0.0, 1.0) * rock) * mix(aoH, 1.0, water);
  vec3 ambient = uSunColor * (uSkyAmb * litS * (0.6 + 0.4 * dot(N, up)) * ao + NIGHT_AMB * (1.0 - 0.6 * litS));
  vec3 col = albedo * (sunE * max(NoL + relief, 0.0) * mix(1.0, ao, 0.7) + ambient);
  if (water > 0.01) {
    float wind = 0.5 + gnoise(p * 150.0 + vec3(uTime * 0.02), uSeed + 400u);
    float rough = 0.09 + 0.17 * clamp(wind, 0.0, 1.0);
    vec3 Nw = up;
#ifdef NEAR
    {
      vec3 gw = vec3(0.0);
      float f = 520.0;
      for (int i = 0; i < 5; i++) {
        float w = 1.0 - smoothstep(0.25, 0.7, fpMin * f * 1.3);
        if (w <= 0.0) break;
        vec3 off = vec3(0.7, 0.2, -0.6) * uTime * (0.055 + 0.03 * float(i));
        vec4 n = gnoised(p * f + off * (i % 2 == 0 ? 1.0 : -1.0), uSeed + 410u + uint(i));
        gw += n.yzw * w * 0.055 * (0.5 + wind);
        f *= 2.3;
      }
      gw -= up * dot(gw, up);
      Nw = normalize(up - gw);
      rough = mix(rough, 0.06 + 0.05 * wind, mag);
    }
#endif
    vec3 V = -rd;
    float NoV = max(dot(Nw, V), 0.025);
    float F = 0.02 + 0.98 * pow5(1.0 - NoV);
    vec3 R = reflect(rd, Nw);
    float rup = dot(R, up);
    if (rup < 0.01) R = normalize(R + up * (0.012 - rup));
    vec3 env = envReflect(p, R, up, litS, rough);
    vec3 Hh = normalize(V + L);
    float NoH = saturate(dot(Nw, Hh)), VoH = saturate(dot(V, Hh)), NwL = max(dot(Nw, L), 0.0);
    float a = max(rough * rough, 0.003);
    vec3 glint = vec3(D_GGX(NoH, a) * V_SmithGGX(NoV, max(NwL, 1e-3), a) * (0.02 + 0.98 * pow5(1.0 - VoH)) * PI * NwL) * sunE;
    vec3 body = albedo * (sunE * max(dot(up, L), 0.0) + ambient);
    float foam = 0.0;
#ifdef NEAR
    if (mag > 0.0) {
      float surf = (1.0 - smoothstep(0.003, 0.016, depth)) * mag * (1.0 - smoothstep(0.001, 0.004, H));
      if (surf > 0.0) foam = surf * smoothstep(0.12, 0.42, gnoise(p * 5200.0 + vec3(uTime * 0.25), uSeed + 430u) + 0.4 * gnoise(p * 1300.0, uSeed + 431u));
    }
#endif
    vec3 wcol = body * (1.0 - F) + env * F + glint;
    wcol = mix(wcol, vec3(0.6) * (sunE + ambient), foam * 0.8);
    float iceF = smoothstep(0.3, 0.6, snow);
    col = mix(col, mix(wcol, col, iceF), water);
  }
  float night = 1.0 - smoothstep(0.03, 0.42, lit);
  if (city > 0.002 && night > 0.001 && uCityI > 0.0) col += cityEmission(vec2(th, p.y), city, fp) * night * (1.0 - water);
  return col;
}

// periods that meet themselves at the +-180 degree meridian (an even number of cells around circumference C)
float per(float P, float C) { return C / (2.0 * max(floor(C / (2.0 * P) + 0.5), 1.0)); }

// ------------------------------------------------------------------------------------------- rim walls
vec3 shadeWall(vec3 p, vec3 n, vec3 rd, float t, int kind) {
  float th = atan(p.z, p.x);
  float r = length(p.xz);
  float fp = pixelAngle() * t / max(abs(dot(n, rd)), 0.15);
  float s = th * 1.0;
  float PS = clamp(uHullStyle.x, 0.5, 2.0);
  float hh = 1.0 - r;
  float lit = litAt(th, p.y, fp);
  float litS = litAt(th, p.y, 0.07);
  vec3 L = -p / length(p);
  if (kind == K_WALLTOP) {
    float panel = h12(vec2(s / per(0.006 * PS, TAU), abs(p.y) / 0.0025), uSeed + 700u);
    float seam = pulses(s, per(0.006 * PS, TAU), 0.0004, fp) + pulses(s, per(0.052 * PS, TAU), 0.0016, fp);
    vec3 a = uWallCol * (0.9 + 0.5 * mix(panel - 0.5, 0.0, smoothstep(0.3, 0.9, fp / 0.004))) * (1.0 - 0.5 * clamp(seam, 0.0, 1.0));
    vec3 col = a * uSunColor * (lit * 0.95 + NIGHT_AMB.b);
    vec3 R = reflect(rd, n);
    col += uSunColor * lit * 0.25 * pow(max(dot(R, L), 0.0), 40.0);
    float edge = abs(abs(p.y) - (uW2 + uTw * 0.5));
    col += uLightCol * uHullLights * lineCov(edge - uTw * 0.28, 0.00035, fp) * pulses(s, per(0.018, TAU), 0.005, fp) * 1.2;
    float PBk = per(0.07, TAU);
    float blink = step(0.7, fract(uTime * 0.6 + h12(vec2(s / PBk, 0.0), uSeed + 701u) * 7.0));
    float bc = dotCov(length(vec2(mod(s, PBk) - 0.5 * PBk, edge)), 0.0006, fp);
    col += vec3(1.0, 0.12, 0.06) * bc * (0.6 + 3.0 * blink) * uHullLights;
    return col;
  }
  // inner face: engineered cliffs taller than any mountain: tapered buttresses, terraces, weathering, scree
  float side = sign(p.y);
  float hn = clamp(hh / uHw, 0.0, 1.0);
  float PB = per(0.0236, TAU);
  const float PL = 0.0067;
  float cellB = floor(s / PB);
  float xb = s - (cellB + 0.5) * PB;
  float idB = h12(vec2(cellB, side * 3.0), uSeed + 702u);
  float bw = mix(0.0042, 0.0015, hn) * (0.7 + 0.6 * idB);
  float butt = clamp((bw - abs(xb)) / max(fp, 1e-6) + 0.5, 0.0, 1.0);
  float flank = clamp(xb / bw, -1.0, 1.0) * butt;
  float bEdge = lineCov(abs(xb) - bw - 0.0003, 0.00035, fp);
  float rib = lineCov(abs(xb) - bw * 0.35, 0.00018, fp) * butt;
  float yl = hh - floor(hh / PL) * PL;
  float ledgeTop = lineCov(yl - 0.00042, 0.00022, fp);
  float ledgeShade = smoothstep(PL - 0.0021, PL - 0.0002, yl);
  float course = floor(hh / 0.00165);
  float pw = per(0.0029 * (1.0 + floor(h12(vec2(course, side), uSeed + 712u) * 3.0)), TAU);
  float so = s + course * 0.0013;
  vec2 pc = vec2(so / pw, course);
  float pid = mix(h12(floor(pc), uSeed + 708u) - 0.5, 0.0, smoothstep(0.3, 0.9, fp / 0.0016));
  float seams = (1.0 - pulses(so, pw, pw - 0.0001, fp) * pulses(hh, 0.00165, 0.00165 - 0.00008, fp));
  float strataBand = gnoise(vec3(hh * 260.0, p.x * 3.0 + side * 9.0, p.z * 3.0), uSeed + 713u);
  float streak = fbmAA(vec3(p.x * 820.0, hh * 75.0 + side * 3.0, p.z * 820.0), 3, 0.65, uSeed + 703u, fp * 820.0);
  float coarse = fbmAA(vec3(p.x * 70.0, hh * 190.0 + side * 7.0, p.z * 70.0), 3, 0.65, uSeed + 704u, fp * 190.0);
  vec3 a = uWallCol * (0.8 + 0.22 * pid + 0.75 * coarse + 0.35 * strataBand) * (1.0 + 0.7 * min(streak, 0.12));
  a = mix(a, uWallCol * vec3(0.62, 0.48, 0.38), smoothstep(0.02, 0.2, coarse + streak * 0.6) * 0.55);
  float ao = mix(0.66, 1.0, butt) * (1.0 - 0.45 * ledgeShade * (1.0 - butt * 0.6)) * mix(0.72, 1.0, smoothstep(0.0, 0.4, hn));
  a *= (1.0 + butt * (0.12 - 0.34 * flank * side) + rib * 0.35) * (1.0 - 0.5 * bEdge) * (1.0 + 0.6 * ledgeTop) * (1.0 - 0.16 * seams);
  // scree and glaciers heaped at the foot
  float foot = 0.0032 + 0.0075 * max(0.0, fbmAA(vec3(p.x * 55.0, side * 2.0, p.z * 55.0), 4, 0.5, uSeed + 705u, fp * 55.0) + 0.12) + 0.0035 * idB * (1.0 - smoothstep(0.0, bw * 2.4, abs(xb)));
  float scree = clamp((foot - hh) / max(fp, 0.0004) + 0.5, 0.0, 1.0);
  if (scree > 0.0) {
    float rn = fbmAA(vec3(p.x * 900.0, hh * 900.0 + side, p.z * 900.0), 3, 0.7, uSeed + 709u, fp * 900.0);
    vec3 rockC = mix(vec3(0.09, 0.075, 0.062), vec3(0.2, 0.17, 0.14), clamp(0.5 + rn * 2.0, 0.0, 1.0));
    float snowy = smoothstep(-0.02, 0.2, rn + (hh - foot * 0.62) * 45.0);
    a = mix(a, mix(rockC, vec3(0.36, 0.38, 0.41), snowy), scree);
    ao = mix(ao, 0.9, scree);
  }
  // great portals: dark hangar mouths with lit rims between some buttresses
  float portal = 0.0;
  if (h12(vec2(cellB, side * 5.0), uSeed + 711u) > 0.9) {
    float yc = uHw * (0.26 + 0.34 * idB);
    vec2 dq = vec2(xb - 0.0072, hh - yc);
    // a rounded hangar mouth: half circle over a rectangle
    float arch = dq.y > 0.0 ? max(length(dq) - 0.0026, -dq.y) : max(abs(dq.x) - 0.0026, -dq.y - 0.0036);
    portal = clamp(0.5 - arch / max(fp, 1e-6), 0.0, 1.0);
    a *= 1.0 - 0.6 * portal * (0.7 + 0.3 * pulses(dq.y, 0.0011, 0.0002, fp));
    a *= 1.0 + 0.9 * lineCov(arch - 0.0003, 0.00028, fp);
  }
  float NoL = max(dot(n, L), 0.0) + 0.22;
  vec3 col = a * uSunColor * (sunTrans(hh) * lit * NoL * 1.55 * mix(1.0, ao, 0.5) + uSkyAmb * litS * 1.25 * ao + vec3(0.2, 0.19, 0.16) * 0.3 * litS * (1.0 - hn * 0.7) + NIGHT_AMB * ao);
  col += uLightCol * portal * (0.05 + 0.5 * (1.0 - smoothstep(0.1, 0.6, lit))) * pulses(hh, 0.0012, 0.00025, fp) * pulses(s, per(0.00085, TAU), 0.0003, fp) * uHullLights;
  // lamps, transit galleries and habitation along the terraces (visible mostly at night)
  float night = 1.0 - smoothstep(0.1, 0.6, lit);
  float PWl = per(0.0019, TAU);
  vec2 wc = vec2(s / PWl, (hh - 0.0004) / PL);
  float on = step(0.7, h12(floor(wc), uSeed + 706u)) * step(0.35, h12(floor(vec2(s / (PWl * 10.0), wc.y)), uSeed + 710u));
  float lamp = pulses(s, PWl, 0.0003, fp) * pulses(hh - 0.0009, PL, 0.00032, fp) * mix(on, 0.19, smoothstep(0.4, 1.0, fp / PWl));
  col += uLightCol * lamp * (0.12 + 2.4 * night) * uHullLights * (1.0 - scree);
  col += uCityColA * rib * pulses(hh, 0.0021, 0.00022, fp) * night * 0.7 * uHullLights * step(0.62, idB) * (1.0 - scree);
  return col;
}

// ------------------------------------------------------------------------------------------------- hull
// bevelled plate: coverage of the lit and shadowed rims of a rectangular tiling (q = coords, P = tile size)
vec2 bevel(vec2 q, vec2 P, float w, float fp) {
  float lit = max(pulses(q.x - w, P.x, w, fp), pulses(q.y - P.y + 2.0 * w, P.y, w, fp));
  float dark = max(pulses(q.x - P.x + 2.0 * w, P.x, w, fp), pulses(q.y - w, P.y, w, fp));
  float seam = max(pulses(q.x + 0.5 * w, P.x, w, fp), pulses(q.y + 0.5 * w, P.y, w, fp));
  return vec2(lit - dark * 0.8 - seam * 1.3, seam);
}
vec3 shadeHull(vec3 p, vec3 n, vec3 rd, float t, int kind) {
  float th = atan(p.z, p.x);
  float r = length(p.xz);
  float fp = pixelAngle() * t / max(abs(dot(n, rd)), 0.2);
  float s = th * (1.0 + uHull);
  float v = kind == K_SIDE ? (r - 1.0) + 0.3 : p.y;
  vec2 q = vec2(s, v);
  float ribS = uRib.x * (1.0 + uHull);
  float ribCell = floor(s / ribS + 0.5);
  float dRib = s - ribCell * ribS;                    // distance along the ring from the nearest rib line
  float Cs = TAU * (1.0 + uHull);
  float PS = clamp(uHullStyle.x, 0.5, 2.0);
  vec2 P0 = vec2(per(0.0436 / PS, Cs), 0.0295 / PS);
  vec2 c0 = floor(q / P0);
  vec3 h0 = h32(c0, uSeed + 800u);
  vec2 P1 = P0 / vec2(2.0 + floor(h0.x * 3.0), 2.0 + floor(h0.y * 2.0));
  vec2 c1 = floor(q / P1);
  vec3 h1 = h32(c1, uSeed + 801u);
  vec2 P2 = vec2(per(0.0021 / PS, Cs), 0.0018 / PS);
  float h2 = h12(floor(q / P2), uSeed + 802u);
  float fade0 = smoothstep(0.25, 0.9, fp / P0.y), fade1 = smoothstep(0.25, 0.9, fp / min(P1.x, P1.y)), fade2 = smoothstep(0.25, 0.9, fp / P2.y);
  float tone = 1.0 + 0.42 * mix(h0.z - 0.5, 0.0, fade0) + 0.34 * mix(h1.x - 0.5, 0.0, fade1) + 0.32 * mix(h2 - 0.5, 0.0, fade2);
  vec2 b0 = bevel(q, P0, 0.00065, fp), b1 = bevel(q, P1, 0.00028, fp);
  vec3 pr = VROT * (p * vec3(1.0, 2.2, 1.0));
  float grime = (textureLod(uNoise3D, pr * 7.0, log2(max(fp * 7.0 * 48.0, 1.0))).r - 0.48) * 0.55 + (textureLod(uNoise3D, pr * 29.0, log2(max(fp * 29.0 * 48.0, 1.0))).g - 0.52) * 0.3;
  float streak = (textureLod(uNoise3D, VROT * (p * vec3(80.0, 9.0, 80.0)), log2(max(fp * 80.0 * 48.0, 1.0))).g - 0.52) * 0.5;
  vec3 a = uHullCol * tone * (1.0 + 0.5 * grime + 0.28 * streak);
  // a few painted panels, sector stripes and the darker equatorial spine band
  float accent = step(h0.x * h0.y, uHullStyle.y);
  a = mix(a, uHullAccent * (0.75 + 0.4 * h1.y), accent * 0.7);
  float stripe = pulses(s + 0.0031, per(0.262, Cs), 0.0036, fp) * step(abs(p.y), uW2 * 0.88);
  a = mix(a, uHullAccent * 1.25, stripe * 0.6);
  float spine = kind == K_SIDE ? 0.0 : 1.0 - smoothstep(uW2 * 0.12, uW2 * 0.12 + fp, abs(p.y));
  a *= 1.0 - 0.3 * spine;
  float relief = 1.0 + 0.5 * b0.x + 0.32 * b1.x;
  // truss bays: open lattice over a dark void
  float truss = max(step(h12(c0, uSeed + 813u), 0.12 * uHullStyle.z), spine);
  if (truss > 0.0) {
    float PT = per(0.0085, Cs);
    float d1 = pulses(s + v * 1.35, PT, 0.001, fp * 1.4), d2 = pulses(s - v * 1.35, PT, 0.001, fp * 1.4);
    float lattice = clamp(d1 + d2 + b0.y * 2.0, 0.0, 1.0);
    a *= mix(1.0, mix(0.22, 1.35, lattice), 0.9 * truss);
    relief = mix(relief, 1.0, 0.5);
  }
  // every rib line is a raised keel: lit flank, shadowed flank
  float keel = lineCov(dRib, 0.0024, fp);
  a *= 1.0 + keel * (0.35 - 0.9 * clamp(dRib / 0.0024, -1.0, 1.0));
  // fill light: a galaxy glow from one side with a soft metallic sheen, a little bounce from the other
  vec3 F = uFillDir;
  float NF = dot(n, F);
  // the outer hull is in star shadow at the default view: lift the fill so its material colour reads
  float diff = (0.075 + 0.38 * max(NF, 0.0) + 0.10 * max(-NF, 0.0)) * uHullFill;
  vec3 fillC = vec3(0.82, 0.88, 0.97);
  vec3 col = a * diff * max(relief, 0.15) * fillC;
  vec3 Rv = reflect(rd, n);
  col += uHullCol * (0.09 * pow(max(dot(Rv, F), 0.0), 8.0) + 0.02 * pow(max(dot(Rv, -F), 0.0), 5.0)) * (0.4 + h1.z * 0.8) * fillC * (1.0 - truss * 0.6);
  col += vec3(0.003, 0.0038, 0.006) * pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
  float hl = uHullLights;
  // radiators: dim waste heat behind fine fins
  float rad = step(0.95, h12(c0, uSeed + 804u)) * (1.0 - truss);
  if (rad > 0.0) {
    float fins = mix(pulses(s, per(0.0011, Cs), 0.00045, fp), 0.41, smoothstep(0.3, 0.9, fp / 0.0011));
    float border = pulses(s, P0.x, P0.x - 0.007, fp) * pulses(v, P0.y, P0.y - 0.007, fp);
    col = col * (1.0 - 0.6 * border) + vec3(1.0, 0.15, 0.03) * 0.03 * fins * mix(border, 0.7, fade0) * (0.5 + h0.y);
  }
  // inhabited districts: stacked decks of windows, broken into lit and dark runs
  float hab = step(h12(c0, uSeed + 805u), uHullStyle.w) * (1.0 - rad);
  if (hab > 0.0) {
    const float PR = 0.00245;
    float row = floor((v + 0.0011) / PR);
    float PRun = per(0.0175, Cs);
    float so = s + h12(vec2(row, 3.0), uSeed + 820u) * PRun;
    vec3 hb = h32(vec2(floor(so / PRun), row), uSeed + 819u);
    float inPanel = pulses(s, P0.x, P0.x - 0.008, fp) * pulses(v, P0.y, P0.y - 0.007, fp);
    float deck = pulses(v + 0.0011, PR, 0.00055, fp);
    float run = mix(step(hb.x, 0.7) * pulses(so, PRun, PRun * (0.6 + 0.38 * hb.z), fp), 0.55, smoothstep(0.3, 0.9, fp / PRun));
    float PW = per(0.00058, Cs);
    float winOn = step(h12(vec2(floor(s / PW), row), uSeed + 807u), 0.62);
    float fine = mix(pulses(s, PW, 0.00032, fp) * winOn / (0.62 * 0.32 / 0.58), 1.0, smoothstep(0.35, 1.0, fp / PW));
    // grain that survives distance: neighbouring runs differ in brightness
    float grain = mix(0.35 + 1.3 * hb.y, 1.0, smoothstep(0.6, 1.6, fp / PR));
    vec3 wc = mix(uLightCol, vec3(1.0, 0.64, 0.34), step(0.55, h12(c0, uSeed + 821u) + 0.3 * (hb.z - 0.5)));
    col += wc * deck * run * fine * grain * inPanel * 0.9 * hl;
    col += wc * inPanel * 0.0035 * hl;
  }
  // scattered work lights, sparse and tiny
  {
    vec2 PC = vec2(per(0.0034, Cs), 0.0034);
    vec2 cc = floor(q / PC);
    vec3 rc = h32(cc, uSeed + 814u);
    if (rc.z < 0.07) {
      float group = smoothstep(-0.05, 0.3, gnoise(p * 55.0, uSeed + 815u));
      float dd = length((q / PC - cc - 0.2 - 0.6 * rc.xy) * PC);
      float dots = mix(dotCov(dd, 0.00019, fp), 3.14159 * 0.00019 * 0.00019 / (PC.x * PC.y), smoothstep(0.35, 0.9, fp / PC.y));
      col += mix(uLightCol, vec3(1.0, 0.7, 0.42), step(0.025, rc.z)) * dots * (0.5 + 3.0 * group) * hl;
    }
  }
  // ordered structural lights: columns along the keels, dashed girder lines
  if (kind != K_SIDE) {
    float column = dotCov(length(vec2(abs(dRib) - 0.0036, mod(v, 0.0115) - 0.0057)), 0.00032, fp);
    column = mix(column, 3.14159 * 0.00032 * 0.00032 / 0.0115 * lineCov(abs(dRib) - 0.0036, 0.00032, fp) * 1.8, smoothstep(0.35, 0.9, fp / 0.0115));
    col += uLightCol * column * 1.9 * hl * step(abs(p.y), uW2 * 0.9) * step(0.2, h12(vec2(ribCell, floor(p.y / 0.046)), uSeed + 818u));
    float gd = abs(abs(p.y) - uW2 * 0.62);
    col += uLightCol * lineCov(gd - 0.0034, 0.00018, fp) * pulses(s, per(0.0058, Cs), 0.0021, fp) * 0.5 * hl;
  }
  // long light strips near the rims, circumferential conduits with travelling pulses
  float edgeD = kind == K_SIDE ? abs(r - 1.0 + uHw - 0.0045) : abs(abs(p.y) - (uW2 + uTw - 0.0042));
  vec3 stripC = mix(uLightCol, vec3(0.45, 0.8, 1.0), step(0.55, h12(vec2(floor(s / per(0.31, Cs)), 0.0), uSeed + 809u)));
  col += stripC * lineCov(edgeD, 0.00036, fp) * pulses(s, per(0.024, Cs), 0.017, fp) * 0.8 * hl;
  col += stripC * a * 0.5 * exp(-edgeD / 0.003) * hl;
  if (kind != K_SIDE) {
    float lane = abs(abs(p.y) - uW2 * 0.2);
    float lc = lineCov(lane, 0.00017, fp);
    float pulse = pow(0.5 + 0.5 * sin(th * 91.0 - uTime * 2.2 * sign(p.y)), 30.0);
    col += mix(vec3(0.25, 0.62, 1.0), uLightCol, step(p.y, 0.0)) * lc * (0.12 + 1.3 * pulse) * hl;
  }
  // docking ports: collar, hatch, blinking approach lights, floodlit apron
  vec2 PD = vec2(per(0.14, Cs), 0.064);
  vec2 cd = floor(q / PD);
  vec3 hd = h32(cd, uSeed + 811u);
  if (hd.x < 0.3) {
    vec2 centre = (cd + 0.28 + 0.44 * hd.yz) * PD;
    vec2 d = q - centre;
    float dd = length(d);
    float R0 = 0.0042 + 0.0036 * hd.y;
    if (dd < R0 * 4.5) {
      vec3 pc = hd.z < 0.5 ? vec3(0.45, 0.82, 1.0) : uLightCol;
      float apron = 1.0 - smoothstep(R0 * 1.7, R0 * 1.7 + fp, max(abs(d.x), abs(d.y)));
      col = mix(col, uHullCol * (0.7 + 0.4 * h2) * diff * fillC * 1.5, apron * 0.8);
      float collar = lineCov(dd - R0, 0.0006, fp);
      col += uHullCol * collar * diff * 1.6;
      float ring = lineCov(dd - R0 * 0.72, 0.00018, fp);
      float hatch = dotCov(dd, R0 * 0.18, fp);
      float ang = atan(d.y, d.x);
      float lampsR = lineCov(dd - R0 * 1.25, 0.00026, fp) * pulses(ang * R0 * 1.25 + uTime * 0.002, R0 * 0.52, R0 * 0.12, fp);
      float approach = step(abs(d.y), 0.0004 + fp * 0.3) * step(R0 * 1.8, abs(d.x)) * step(abs(d.x), R0 * 4.4) * mix(pulses(abs(d.x) - uTime * 0.004, 0.0021, 0.00055, fp), 0.26, smoothstep(0.3, 0.9, fp / 0.0021));
      col += pc * (ring * 0.8 + hatch * 2.4 + lampsR * 2.0 + approach * 1.1) * hl;
      col += pc * a * 0.55 * exp(-dd * dd / (R0 * R0 * 4.0)) * hl;
    }
  }
  // rib crests: heavier metal, marker lamps and a warning light along the spine
  if (kind == K_RIB) {
    float rb = 1.0 + 0.5 * pulses(p.y, 0.0125, 0.0006, fp) - 0.4 * pulses(p.y + 0.0006, 0.0125, 0.0006, fp);
    col = a * diff * 1.4 * rb * fillC + col * 0.06;
    float mk = dotCov(length(vec2(wrapAng(th - uRib.x * floor(th / uRib.x + 0.5)) * r, mod(p.y, 0.024) - 0.012)), 0.0004, fp);
    col += uLightCol * mk * 2.0 * hl;
    float tip = step(uHull + uRib.z * 0.8, r - 1.0);
    float blink = step(0.5, fract(uTime * 0.45 + h12(vec2(floor(th / uRib.x + 0.5), 3.0), uSeed + 817u)));
    col += vec3(1.0, 0.16, 0.06) * tip * dotCov(length(vec2(wrapAng(th - uRib.x * floor(th / uRib.x + 0.5)) * r, abs(p.y) - uW2 * 0.9)), 0.0007, fp) * (1.0 + 4.0 * blink) * hl;
  }
  return col;
}

// ------------------------------------------------------------------------------------------- shadow squares
// seen from the ground a square must read as a solid black pane in the sky: dim fittings, a crisp backlit rim
#ifdef NEAR
#define SQUARE_LAMPS 0.2
#define SQUARE_RIM 1.5
#else
#define SQUARE_LAMPS 1.0
#define SQUARE_RIM 0.55
#endif
vec3 shadeSquare(vec3 p, Hit h, vec3 rd, float t) {
  float fp = pixelAngle() * t / max(abs(dot(h.n, rd)), 0.2);
  vec2 q = h.uv;
  vec3 er = vec3(p.x, 0.0, p.z) / length(p.xz);
  bool inner = dot(h.n, er) < 0.0;
  float hx = uShadow.y * uShadowGeo.x, hy = uShadowGeo.y;
  float edge = min(hx - abs(q.x), hy - abs(q.y));
  float cells = 1.0 - pulses(q.x, 0.0036, 0.0036 - 0.00016, fp) * pulses(q.y, 0.0036, 0.0036 - 0.00016, fp);
  vec2 PM = vec2(hx * 0.5, hy * 0.25);
  float major = 1.0 - pulses(q.x + hx, PM.x, PM.x - 0.0007, fp) * pulses(q.y + hy, PM.y, PM.y - 0.0007, fp);
  float cid = h12(q / 0.0036, uSeed + 900u);
  float mid = h12(floor((q + vec2(hx, hy)) / PM), uSeed + 903u);
  vec3 col;
  float E = 1.0 / (uShadowGeo.x * uShadowGeo.x);
  if (inner) {
    // photovoltaic face: deep blue-black cells in copper frames, catching the star as a travelling sheen
    vec3 a = mix(vec3(0.0008, 0.0021, 0.0072), vec3(0.0016, 0.0034, 0.0098), mix(cid, 0.5, smoothstep(0.3, 0.9, fp / 0.0036)));
    a *= 0.7 + 0.6 * mid;
    a = mix(a, vec3(0.032, 0.021, 0.012), clamp(cells * 0.4 + major * 0.85, 0.0, 1.0));
    col = a * uStarTint * E;
    vec3 R = reflect(rd, h.n);
    float sg = pow(max(dot(R, -p / length(p)), 0.0), 90.0);
    col += uStarTint * sg * (0.5 + 0.8 * mid) * (1.0 - cells * 0.8) * 0.8;
    col += vec3(0.25, 0.4, 1.0) * 0.006 * pow(max(1.0 - abs(dot(h.n, rd)), 0.0), 3.0) * E;
  } else {
    // anti-sunward face: dark radiator structure, spars, work lights and a faint heat glow
    vec3 a = vec3(0.05, 0.048, 0.046) * (0.6 + 0.8 * h12(q / 0.009, uSeed + 901u)) * (1.0 - 0.6 * major);
    float spars = pulses(q.x + q.y * 0.55, 0.011, 0.0009, fp) + pulses(q.x - q.y * 0.55, 0.011, 0.0009, fp);
    col = a * (1.0 + spars * 0.7) * (0.04 + 0.08 * max(dot(h.n, uFillDir), 0.0));
    vec2 PL = vec2(0.0095, 0.017);
    float lamps = dotCov(length(mod(q + vec2(0.0035, 0.006), PL) - PL * 0.5), 0.0003, fp) * step(0.6, h12(floor((q + vec2(0.0035, 0.006)) / PL), uSeed + 902u));
    col += uLightCol * lamps * 1.6 * uHullLights * SQUARE_LAMPS;
    float fins = mix(pulses(q.y, 0.0016, 0.0007, fp), 0.44, smoothstep(0.3, 0.9, fp / 0.0016));
    col += vec3(1.0, 0.2, 0.05) * 0.03 * SQUARE_LAMPS * fins * exp(-pow2(q.x / (hx * 0.55)) - pow2(q.y / (hy * 0.5))) * (1.0 - major);
  }
  col += uStarTint * lineCov(edge - 0.0003, 0.00028, fp) * (inner ? 0.35 : SQUARE_RIM) + uStarTint * exp(-max(edge, 0.0) / 0.0022) * 0.012;
  return col;
}

// ------------------------------------------------------------------------------- tethers, jets and traffic
vec4 tethers(vec3 ro, vec3 rd, float tmax) {
  float rs = uShadowGeo.x;
  vec2 t = cylY(ro, rd, rs);
  float cov = 0.0; vec3 col = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float tt = i == 0 ? t.x : t.y;
    if (tt <= 0.0 || tt >= tmax) continue;
    vec3 p = ro + rd * tt;
    float fp = pixelAngle() * tt;
    float c = lineCov(abs(p.y) - uShadowGeo.y * 0.62, uShadowGeo.z, fp) + lineCov(p.y, uShadowGeo.z * 0.6, fp) * 0.6;
    if (c <= 0.0) continue;
    float glint = 0.25 + 0.75 * pow(abs(dot(normalize(vec3(-p.z, 0.0, p.x)), rd)), 2.0);
    col += (1.0 - cov) * c * uStarTint * glint * 0.34;
    cov += (1.0 - cov) * clamp(c, 0.0, 1.0);
  }
  return vec4(col, cov);
}
vec3 jetsAndShips(vec3 ro, vec3 rd, float tmax) {
  vec3 acc = vec3(0.0);
  float pa = pixelAngle();
  // attitude jets along both rim walls (after Niven): faint blue-white exhaust
  for (int i = 0; i < NJET; i++) {
    vec4 j = uJets[i];
    vec3 q = ro - j.xyz;
    float along = dot(q, rd);
    if (dot(q, q) - along * along > 0.0016) continue;
    float sgn = j.y > 0.0 ? 1.0 : -1.0;
    acc += megaPointGlow(ro, rd, j.xyz, 0.0022, vec3(0.45, 0.72, 1.0) * 5.0 * j.w, tmax + 0.002, pa);
    for (int m = 1; m < 5; m++) {
      float fm = float(m);
      acc += megaPointGlow(ro, rd, j.xyz + vec3(0.0, sgn * 0.0045 * fm, 0.0), 0.0018 + 0.0007 * fm, vec3(0.35, 0.55, 1.0) * 1.4 * j.w / (fm * fm), tmax, pa);
    }
  }
#ifndef NEAR
  // shuttles and haulers crawling around the outside of the ring
  for (int i = 0; i < NSHIP; i++) {
    vec4 s = uShips[i];
    vec4 d = uShipDir[i];
    vec3 q = ro - s.xyz;
    float along = dot(q, rd);
    if (dot(q, q) - along * along > 0.0006) continue;
    vec3 col = d.w > 0.5 ? vec3(1.0, 0.35, 0.2) : vec3(0.75, 0.85, 1.0);
    acc += megaPointGlow(ro, rd, s.xyz, 0.0009, col * 2.6 * s.w, tmax, pa);
    for (int m = 1; m < 4; m++) acc += megaPointGlow(ro, rd, s.xyz - d.xyz * (0.0035 * float(m)), 0.0007, vec3(0.4, 0.65, 1.0) * 0.7 / float(m), tmax, pa);
  }
#endif
  return acc * uHullLights;
}

// ----------------------------------------------------------------------------------------------- one ray
vec4 shadeRay(vec3 ro, vec3 rd, vec3 drdx, vec3 drdy, Hit h, float jit) {
#ifdef NEAR
  {
    float tm;
    if (marchTerrain(ro, rd, min(h.t, 2.5), jit, tm) && tm < h.t) {
      vec3 p = ro + rd * tm;
      h.t = tm; h.kind = K_FLOOR; h.n = -normalize(vec3(p.x, 0.0, p.z));
    }
  }
#endif
  vec3 surf = vec3(0.0);
  if (h.kind != K_NONE) {
    vec3 p = ro + rd * h.t;
    if (h.kind == K_FLOOR) surf = shadeFloor(ro, rd, h.t, drdx, drdy);
    else if (h.kind == K_WALLIN || h.kind == K_WALLTOP) surf = shadeWall(p, h.n, rd, h.t, h.kind);
#ifndef NEAR
    else if (h.kind == K_HULL || h.kind == K_SIDE || h.kind == K_RIB) surf = shadeHull(p, h.n, rd, h.t, h.kind);
#endif
    else if (h.kind == K_SQUARE) surf = shadeSquare(p, h, rd, h.t);
    else surf = megaStarSurface(h.n, rd, uStarTint, uStar.y, uTime, pixelAngle() * h.t / uStar.x, uSeed + 40u);
  }
  // cloud decks crossed along the way
  CEv ev[NEV]; int nev = 0;
#ifdef NEAR
  nearClouds(ro, rd, h.t, jit, ev, nev);
#endif
  for (int layer = 0; layer < 2; layer++) {
    float alt = layer == 0 ? uCloud.z : uCloud.w;
    vec2 t = cylY(ro, rd, 1.0 - alt);
    for (int k = 0; k < 2; k++) {
      float tt = k == 0 ? t.x : t.y;
      if (tt <= 1e-6 || tt >= h.t - 1e-6 || uCloud.x <= 0.0) continue;
      if (abs(ro.y + rd.y * tt) > uW2) continue;
#ifdef NEAR
      if (layer == 0 && tt < VOL_FADE0) continue;
#endif
#ifdef NEAR
      gThin = thinAt(tt);
#endif
      CEv e = shadeCloud(ro, rd, tt, layer);
#ifdef NEAR
      gThin = 0.0;
      if (layer == 0) e.a *= smoothstep(VOL_FADE0, VOL_FADE1, tt);
#endif
      if (e.a <= 0.0005) continue;
      insertEv(e, ev, nev);
    }
  }
  vec3 L, T, Tnear;
  atmosphere(ro, rd, h.t, jit, ev, nev, L, T, Tnear);
  vec3 col = L + T * surf;
  vec3 corona = megaCorona(ro, rd, h.t, uStar.x, uStarTint, uStar.z, uTime, uSeed + 60u);
  col += corona * Tnear;
  vec4 w = tethers(ro, rd, h.t);
  col = col * (1.0 - w.a) + w.rgb * Tnear;
  col += jetsAndShips(ro, rd, h.t) * Tnear;
  // a daylit sky drowns the stars and nebulae behind it
  float bg = 0.0;
  if (h.kind == K_NONE) bg = dot(T, vec3(0.333)) * (1.0 - w.a) * exp(-95.0 * dot(L, vec3(0.333))) * (1.0 - 0.94 * uDayness);
  return vec4(col, bg);
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  vec3 ro = uWorldToObj * uCamPos;
  vec3 rd = normalize(uWorldToObj * cameraRay(fc));
  vec3 drdx = normalize(uWorldToObj * cameraRay(fc + vec2(1.0, 0.0))) - rd;
  vec3 drdy = normalize(uWorldToObj * cameraRay(fc + vec2(0.0, 1.0))) - rd;
  float jit = fract(ign(fc) + float(uAccum) * 0.61803398875);
  Hit h = traceScene(ro, rd);
  // adaptive anti-aliasing: supersample only where the geometry changes inside the pixel
  const vec2 OFF[4] = vec2[4](vec2(-0.375, -0.125), vec2(0.375, 0.125), vec2(0.125, -0.375), vec2(-0.125, 0.375));
  Hit hs[4];
  vec3 rds[4];
  bool edge = false;
  for (int i = 0; i < 4; i++) {
    if (i == 2 && !edge) break;
    rds[i] = normalize(rd + drdx * OFF[i].x + drdy * OFF[i].y);
    hs[i] = traceScene(ro, rds[i]);
    if (hs[i].kind != h.kind || (h.kind != K_FLOOR && h.kind != K_NONE && abs(hs[i].t - h.t) > 0.012 * min(h.t, 50.0))) edge = true;
  }
  int n = edge ? 4 : 1;
  vec4 acc = vec4(0.0);
  for (int i = 0; i < n; i++) {
    vec3 r = rd;
    Hit hh = h;
    if (edge) { r = rds[i]; hh = hs[i]; }
    acc += shadeRay(ro, r, drdx, drdy, hh, fract(jit + float(i) * 0.27));
  }
  acc /= float(n);
  acc.rgb = clamp(acc.rgb, vec3(0.0), vec3(4000.0));
  oColor = vec4(acc.rgb, clamp(acc.a, 0.0, 1.0));
}
`;

  // Catmull-Rom reconstruction of the reduced-resolution frame drawn while the view is moving (anti-ringing clamp)
  const UPSAMPLE_FS = `
uniform sampler2D uTex;
uniform vec2 uOut;
out vec4 o;
void main() {
  vec2 size = vec2(textureSize(uTex, 0));
  vec2 pos = gl_FragCoord.xy / uOut * size;
  vec2 c1 = floor(pos - 0.5) + 0.5, f = pos - c1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 t0 = (c1 - 1.0) / size, t3 = (c1 + 2.0) / size, t12 = (c1 + w2 / w12) / size;
  vec4 r = texture(uTex, vec2(t0.x, t0.y)) * w0.x * w0.y + texture(uTex, vec2(t12.x, t0.y)) * w12.x * w0.y + texture(uTex, vec2(t3.x, t0.y)) * w3.x * w0.y
    + texture(uTex, vec2(t0.x, t12.y)) * w0.x * w12.y + texture(uTex, vec2(t12.x, t12.y)) * w12.x * w12.y + texture(uTex, vec2(t3.x, t12.y)) * w3.x * w12.y
    + texture(uTex, vec2(t0.x, t3.y)) * w0.x * w3.y + texture(uTex, vec2(t12.x, t3.y)) * w12.x * w3.y + texture(uTex, vec2(t3.x, t3.y)) * w3.x * w3.y;
  ivec2 i = ivec2(c1 - 0.5), m = ivec2(size) - 1;
  vec4 a = texelFetch(uTex, clamp(i, ivec2(0), m), 0), b = texelFetch(uTex, clamp(i + ivec2(1, 0), ivec2(0), m), 0);
  vec4 c = texelFetch(uTex, clamp(i + ivec2(0, 1), ivec2(0), m), 0), d = texelFetch(uTex, clamp(i + 1, ivec2(0), m), 0);
  o = clamp(r, min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}
`;

  // ===================================================================================== CPU hydrology ===
  /** priority-flood drainage on the periodic strip: lakes, river polylines and water proximity (a generator) */
  function* hydrologySolve(h, mtn, nx, ny, width, opts) {
    const N = nx * ny;
    const dsx = TAU / nx, dsy = width / ny;
    const ocean = new Uint8Array(N);
    let nOcean = 0;
    for (let i = 0; i < N; i++) if (h[i] <= 0) { ocean[i] = 1; nOcean++; }
    if (nOcean < 16) {
      const sorted = Float32Array.from(h).sort();
      const lim = sorted[Math.floor(N * 0.004)];
      for (let i = 0; i < N; i++) if (h[i] <= lim) ocean[i] = 1;
    }
    const filled = new Float32Array(N), parent = new Int32Array(N).fill(-1), seen = new Uint8Array(N);
    const hp = new Float64Array(N + 1), hi = new Int32Array(N + 1);
    let hn = 0;
    const push = (idx, pri) => {
      let k = ++hn;
      while (k > 1) { const j = k >> 1; if (hp[j] <= pri) break; hp[k] = hp[j]; hi[k] = hi[j]; k = j; }
      hp[k] = pri; hi[k] = idx;
    };
    const pop = () => {
      const top = hi[1];
      const pri = hp[hn], idx = hi[hn]; hn--;
      let k = 1;
      for (;;) {
        let j = k * 2; if (j > hn) break;
        if (j < hn && hp[j + 1] < hp[j]) j++;
        if (hp[j] >= pri) break;
        hp[k] = hp[j]; hi[k] = hi[j]; k = j;
      }
      hp[k] = pri; hi[k] = idx;
      return top;
    };
    const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (let i = 0; i < N; i++) {
      if (!ocean[i]) continue;
      seen[i] = 1; filled[i] = h[i];
      const x = i % nx, y = (i / nx) | 0;
      for (let k = 0; k < 8; k++) {
        const yy = y + NB[k][1]; if (yy < 0 || yy >= ny) continue;
        if (!ocean[yy * nx + ((x + NB[k][0] + nx) % nx)]) { push(i, h[i]); break; }
      }
    }
    yield;
    const order = new Int32Array(N);
    let no = 0;
    const jitterHash = (a) => { let v = Math.imul(a ^ 0x5bd1e995, 0x27d4eb2d) ^ (opts.seed | 0); v = Math.imul(v ^ (v >>> 15), 0x2c1b3c6d); return ((v ^ (v >>> 13)) >>> 0) / 4294967296; };
    while (hn > 0) {
      const c = pop(); order[no++] = c;
      const x = c % nx, y = (c / nx) | 0;
      for (let k = 0; k < 8; k++) {
        const yy = y + NB[k][1]; if (yy < 0 || yy >= ny) continue;
        const n = yy * nx + ((x + NB[k][0] + nx) % nx);
        if (seen[n]) continue;
        seen[n] = 1;
        const f = Math.max(h[n], filled[c] + 2e-6);
        filled[n] = f; parent[n] = c;
        push(n, f + jitterHash(n) * 0.004);
      }
      if ((no & 4095) === 0) yield;
    }
    // accumulate drainage from the headwaters down
    const acc = new Float32Array(N);
    for (let i = no - 1; i >= 0; i--) {
      const c = order[i];
      acc[c] += 0.4 + 1.2 * jitterHash(c * 7 + 3);
      const p = parent[c];
      if (p >= 0) acc[p] += acc[c];
    }
    yield;
    // lakes: depressions filled to their spill level
    const lake = new Float32Array(N), level = new Float32Array(N).fill(-10);
    const stack = [];
    const comp = [];
    const visited = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (visited[i] || ocean[i] || filled[i] - h[i] <= 0.012 || mtn[i] > 0.22) continue;
      comp.length = 0; stack.push(i); visited[i] = 1;
      let lv = 0;
      while (stack.length) {
        const c = stack.pop(); comp.push(c); lv += filled[c];
        const x = c % nx, y = (c / nx) | 0;
        for (let k = 0; k < 4; k++) {
          const yy = y + NB[k][1]; if (yy < 0 || yy >= ny) continue;
          const n = yy * nx + ((x + NB[k][0] + nx) % nx);
          if (visited[n] || ocean[n] || filled[n] - h[n] <= 0.012 || mtn[n] > 0.22) continue;
          visited[n] = 1; stack.push(n);
        }
      }
      if (comp.length < 6 || !opts.lakes) continue;
      lv /= comp.length;
      for (const c of comp) { lake[c] = 1; level[c] = lv; }
    }
    // dilate lake levels so bilinear sampling never mixes in "no lake"; shore cells get a half flag so the
    // finer terrain can still reach the water there without spilling down the outflow
    for (let it = 0; it < 2; it++) {
      const src = Float32Array.from(level);
      for (let i = 0; i < N; i++) {
        if (src[i] > -9) continue;
        const x = i % nx, y = (i / nx) | 0;
        for (let k = 0; k < 8; k++) {
          const yy = y + NB[k][1]; if (yy < 0 || yy >= ny) continue;
          const v = src[yy * nx + ((x + NB[k][0] + nx) % nx)];
          if (v > -9) { level[i] = v; if (!ocean[i] && h[i] > v - 0.02) lake[i] = Math.max(lake[i], 0.5); break; }
        }
      }
    }
    yield;
    // river channels and their meandering polylines
    const thr = 70 / Math.max(0.1, opts.density);
    const chan = new Uint8Array(N);
    let accMax = 1;
    for (let i = 0; i < N; i++) {
      if (!ocean[i] && lake[i] < 1 && acc[i] > thr && opts.density > 0) chan[i] = 1;
      accMax = Math.max(accMax, acc[i]);
    }
    const px = new Float32Array(N), py = new Float32Array(N), mainUp = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
      const x = i % nx, y = (i / nx) | 0;
      px[i] = (x + 0.5 + (jitterHash(i * 3 + 1) - 0.5) * 0.85) * dsx;
      py[i] = ((y + 0.5 + (jitterHash(i * 3 + 2) - 0.5) * 0.85) / ny - 0.5) * width;
    }
    for (let i = 0; i < N; i++) {
      const p = parent[i];
      if (!chan[i] || p < 0) continue;
      if (mainUp[p] < 0 || acc[i] > acc[mainUp[p]]) mainUp[p] = i;
    }
    const wrapS = (d) => d - TAU * Math.round(d / TAU);
    for (let it = 0; it < 2; it++) {
      const sx = Float32Array.from(px), sy = Float32Array.from(py);
      for (let i = 0; i < N; i++) {
        if (!chan[i] || parent[i] < 0) continue;
        const d = parent[i], u = mainUp[i];
        if (u < 0) continue;
        px[i] = sx[i] + 0.25 * (wrapS(sx[d] - sx[i]) + wrapS(sx[u] - sx[i]));
        py[i] = sy[i] + 0.25 * ((sy[d] - sy[i]) + (sy[u] - sy[i]));
      }
    }
    yield;
    const segs = [];
    const halfW = (a) => clamp(0.00006 + 0.000052 * Math.sqrt(a / thr), 0.00006, 0.00095);
    const margin = 0.01;
    const addSeg = (ax, ay, bx, by, wa, wb) => {
      const lo = Math.min(ax, bx), up = Math.max(ax, bx);
      segs.push(ax, ay, bx, by, wa, wb);
      if (lo < margin) segs.push(ax + TAU, ay, bx + TAU, by, wa, wb);
      if (up > TAU - margin) segs.push(ax - TAU, ay, bx - TAU, by, wa, wb);
    };
    let channelCount = 0;
    for (let i = 0; i < N; i++) {
      const d = parent[i];
      if (!chan[i] || d < 0) continue;
      channelCount++;
      const ax = px[i], ay = py[i];
      const bx = ax + wrapS(px[d] - ax), by = py[d];
      let wa = halfW(acc[i]), wb = halfW(acc[d]);
      if (ocean[d]) wb = wa * 1.7;
      if (lake[d]) wb = wa;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, ex = bx - ax, ey = by - ay;
      const k1 = (jitterHash(i * 5 + 11) - 0.5) * 0.75;
      const c1x = mx - ey * k1, c1y = my + ex * k1;
      addSeg(ax, ay, c1x, c1y, wa, (wa + wb) / 2);
      addSeg(c1x, c1y, bx, by, (wa + wb) / 2, wb);
    }
    yield;
    // proximity to standing water and to rivers (chamfer distance, periodic in theta)
    const distField = (isSrc) => {
      const d = new Float32Array(N).fill(1e3);
      for (let i = 0; i < N; i++) if (isSrc(i)) d[i] = 0;
      const diag = Math.hypot(dsx, dsy);
      for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < ny; y++) for (let k = 0; k < nx; k++) {
          const x = pass === 0 ? k : nx - 1 - k;
          const i = y * nx + x, xm = (x + nx - 1) % nx, xp = (x + 1) % nx;
          let v = d[i];
          v = Math.min(v, d[y * nx + (pass === 0 ? xm : xp)] + dsx);
          if (y > 0) v = Math.min(v, d[(y - 1) * nx + x] + dsy, d[(y - 1) * nx + xm] + diag, d[(y - 1) * nx + xp] + diag);
          d[i] = v;
        }
        for (let y = ny - 1; y >= 0; y--) for (let k = 0; k < nx; k++) {
          const x = pass === 0 ? nx - 1 - k : k;
          const i = y * nx + x, xm = (x + nx - 1) % nx, xp = (x + 1) % nx;
          let v = d[i];
          v = Math.min(v, d[y * nx + (pass === 0 ? xp : xm)] + dsx);
          if (y < ny - 1) v = Math.min(v, d[(y + 1) * nx + x] + dsy, d[(y + 1) * nx + xm] + diag, d[(y + 1) * nx + xp] + diag);
          d[i] = v;
        }
      }
      return d;
    };
    const dSea = distField((i) => ocean[i] || lake[i] >= 1);
    yield;
    const dRiv = distField((i) => chan[i] && acc[i] > thr * 2);
    yield;
    const hydro = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      hydro[i * 4] = level[i];
      hydro[i * 4 + 1] = lake[i];
      hydro[i * 4 + 2] = Math.exp(-dSea[i] / 0.016);
      hydro[i * 4 + 3] = Math.exp(-dRiv[i] / 0.0045);
    }
    let nl = 0;
    for (let i = 0; i < N; i++) nl += lake[i] >= 1 ? 1 : 0;
    return { hydro, segments: new Float32Array(segs), ocean, lake, stats: { channels: channelCount, lakeCells: nl, oceanCells: nOcean } };
  }

  // ============================================================================================ instance ===
  const QUALITY = {
    // scaleFar / scaleNear: internal resolution of the first (moving) frame; still views refine at full size
    low: { along: 2048, hydro: 2048, patch: [1024, 512], atm: 7, atmNear: 5, march: 90, cloud: 24, scaleFar: 0.72, scaleNear: 0.6 },
    medium: { along: 4096, hydro: 3072, patch: [1536, 768], atm: 9, atmNear: 6, march: 130, cloud: 32, scaleFar: 0.8, scaleNear: 0.66 },
    high: { along: 8192, hydro: 4096, patch: [2048, 1024], atm: 11, atmNear: 8, march: 160, cloud: 40, scaleFar: 0.85, scaleNear: 0.74 },
    ultra: { along: 16384, hydro: 4096, patch: [3072, 1536], atm: 18, atmNear: 14, march: 320, cloud: 80, scaleFar: 1.0, scaleNear: 0.9 },
    max: { along: 16384, hydro: 8192, patch: [6144, 3072], atm: 36, atmNear: 28, march: 640, cloud: 160, scaleFar: 1.0, scaleNear: 1.0 },
  };
  const round8 = (x) => Math.max(8, Math.ceil(x / 8) * 8);

  const LIVE = ['shadows.', 'atmosphere.', 'clouds.coverage', 'clouds.speed', 'lights.cities', 'lights.hull', 'starBody.', 'star.', 'display.', 'view.', 'ring.wallHeight', 'hull.', 'name', 'camera.', 'sky.'];

  class Ringworld {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.glu = ctx.glu;
      this.gl = ctx.gl;
      this.spec = spec;
      this.q = QUALITY[ctx.quality.id] || QUALITY.high;
      this.tex = {};
      this.ready = false;
      this.complete = false;
      this.stage = 'idle';
      this.progress = 0;
      this.needsRedraw = false;
      this.flags = {};
      const maxTex = ctx.glu.maxTextureSize || ctx.gl.getParameter(ctx.gl.MAX_TEXTURE_SIZE);
      const W = spec.ring.width;
      const along = Math.min(this.q.along, maxTex);
      const hydroW = Math.min(this.q.hydro, maxTex);
      const cloudW = Math.min(clamp(along / 2, Math.min(2048, maxTex), 4096), maxTex);
      this.size = {
        full: [along, Math.min(clamp(round8((along * W) / TAU * 1.45), 64, 1024), maxTex)],
        preview: [Math.min(1024, maxTex), Math.min(clamp(round8((1024 * W) / TAU * 1.45), 32, 128), maxTex)],
        hydro: [hydroW, Math.min(clamp(round8((hydroW * W) / TAU), 48, 256), maxTex)],
        sea: [Math.min(1024, maxTex), Math.min(clamp(round8((1024 * W) / TAU), 24, 64), maxTex)],
        // never coarser than 2048: a blurrier weather map would lose the small cumulus altogether
        clouds: [cloudW, Math.min(clamp(round8((cloudW * W) / TAU * 1.3), 64, 384), maxTex)],
        patch: this.q.patch.map((n) => Math.min(n, maxTex)),
      };
      const defs = { ATM_STEPS: this.q.atm };
      const glu = this.glu;
      this.prog = {
        sea: WS.core.Passes.screen(glu, SEA_FS, { name: 'rw-sea' }),
        hydro: WS.core.Passes.screen(glu, HEIGHT_FS, { defines: { HYDRO: true }, name: 'rw-hydro' }),
        height: WS.core.Passes.screen(glu, HEIGHT_FS, { name: 'rw-height' }),
        patch: WS.core.Passes.screen(glu, HEIGHT_FS, { defines: { PATCH: true }, name: 'rw-patch' }),
        surface: WS.core.Passes.screen(glu, SURFACE_FS, { name: 'rw-surface' }),
        clouds: WS.core.Passes.screen(glu, CLOUD_FS, { name: 'rw-clouds' }),
        river: WS.core.Passes.program(glu, RIVER_VS, RIVER_FS, { name: 'rw-river' }),
        upsample: WS.core.Passes.screen(glu, UPSAMPLE_FS, { name: 'rw-upsample' }),
        far: WS.core.Passes.screen(glu, RENDER_FS, { defines: defs, name: 'rw-render' }),
        near: null,
      };
      this.rwPlan = WS.core.Passes.ringworldPlan(this.ctx.quality);
      this.nearDegraded = false;
    }

    ensureNear(priority = 2) {
      if (!this.rwPlan.needNear || this.nearDegraded) return null;
      if (!this.prog.near) {
        this.prog.near = WS.core.Passes.screenSchedule(this.glu, RENDER_FS, {
          defines: { ATM_STEPS: this.q.atmNear, NEAR: true, MARCH_STEPS: this.q.march, CLOUD_STEPS: this.q.cloud, CORONA_REACH: '7.0' },
          name: 'rw-render-near', priority, heavy: true,
        });
      }
      return this.prog.near;
    }

    async prepare() {
      const p = this.prog;
      await WS.core.Passes.ready(this.glu, [p.sea, p.hydro, p.height, p.surface, p.clouds, p.river, p.upsample, p.far]);
    }

    // ---------------------------------------------------------------------------------- derived parameters
    derive() {
      const s = this.spec;
      const rngF = WS.core.rng.create((s.noiseSeed ^ 0x51f7) >>> 0);
      const R = s.ring;
      this.W2 = R.width / 2;
      this.terraU = {
        uW2: this.W2,
        uSeed: s.noiseSeed >>> 0,
        uTerra: [s.terrain.continentFreq, s.terrain.mountains, s.terrain.spill, s.terrain.warp],
        uTerra2: [s.terrain.greatOcean, s.terrain.hills, s.terrain.islands, 0],
      };
      const pal = [];
      const sp = s.palette || {};
      for (const k of PAL_KEYS) pal.push(...(Array.isArray(sp[k]) ? sp[k] : WS.core.color.hex(sp[k] || PAL_DEFAULT[k])));
      this.pal = new Float32Array(pal);
      const storms = new Float32Array(16);
      const nS = Math.min(4, Math.max(0, Math.round(s.clouds.storms)));
      for (let i = 0; i < 4; i++) {
        storms[i * 4] = rngF.range(0, TAU);
        storms[i * 4 + 1] = rngF.range(-0.55, 0.55) * this.W2;
        storms[i * 4 + 2] = rngF.range(0.018, 0.038) * (i === 0 ? 1.35 : 1);
        storms[i * 4 + 3] = (rngF.chance(0.5) ? 1 : -1) * rngF.range(0.7, 1.2);
      }
      this.storms = storms;
      this.stormCount = nS;
      // far side as seen by the default camera
      const M = this.rotation(0);
      const yaw = s.camera.yaw;
      const farW = [-Math.sin(yaw), 0, -Math.cos(yaw)];
      const farO = m3.apply(m3.transpose(M), farW);
      this.thetaFar = Math.atan2(farO[2], farO[0]);
    }

    start() {
      this.derive();
      const glu = this.glu;
      const { sea, hydro, preview } = this.size;
      this.tex.seaC = Mega.texture2D(glu, { width: sea[0], height: sea[1], format: 'rgba32f' });
      this.tex.hydroH = Mega.texture2D(glu, { width: hydro[0], height: hydro[1], format: 'rgba32f' });
      this.tex.noRiver = Mega.texture2D(glu, { width: 1, height: 1, format: 'r16f' }).upload(new Float32Array([1]));
      this.tex.noHydro = Mega.texture2D(glu, { width: 1, height: 1, format: 'rgba16f' }).upload(new Float32Array([-10, 0, 0, 0]));
      this.noiseVolume = Mega.noise3D(glu, 48, 7);
      this.stage = 'sea';
      Mega.tiledPass(this.ctx, {
        owner: this, program: this.prog.sea, targets: [this.tex.seaC], tile: 256, cost: 0.6, mipmaps: false,
        uniforms: () => ({ ...this.terraU, uSea: 0, uRes: sea }),
        onDone: () => { this.flags.sea = true; },
      });
    }

    allocSet(size, full) {
      const glu = this.glu;
      const [w, h] = size;
      return {
        height: Mega.texture2D(glu, { width: w, height: h, format: 'rgba16f', mipmaps: true }),
        albedo: Mega.texture2D(glu, { width: w, height: h, format: 'srgb8a8', mipmaps: true }),
        mat: Mega.texture2D(glu, { width: w, height: h, format: 'rgba8', mipmaps: true }),
        clim: Mega.texture2D(glu, { width: w, height: h, format: 'rgba8', mipmaps: true }),
        full,
      };
    }

    queueMaps(set, riverOn, label, done) {
      const s = this.spec;
      const [w, h] = [set.height.width, set.height.height];
      const base = () => ({
        ...this.terraU, uSea: this.sea, uRes: [w, h], uRiverOn: riverOn ? 1 : 0, uCityAmount: s.lights.cityAmount,
        uRiverTex: riverOn ? this.tex.river : this.tex.noRiver, uHydroTex: riverOn ? this.tex.hydro : this.tex.noHydro,
      });
      Mega.tiledPass(this.ctx, { owner: this, program: this.prog.height, targets: [set.height], tile: 256, cost: 1.2, uniforms: base });
      Mega.tiledPass(this.ctx, {
        owner: this, program: this.prog.surface, targets: [set.albedo, set.mat, set.clim], tile: 256, cost: 1.0,
        uniforms: () => ({ ...base(), uHeightTex: set.height, uTerrain: s.ring.terrainScale, uPal: this.pal, uClimate: [s.climate.temperature, s.climate.moisture, s.lights.cityAmount, s.climate.desert] }),
        onDone: done,
      });
    }

    queueClouds(size, key, done) {
      const [w, h] = size;
      const t = (this.tex[key] = Mega.texture2D(this.glu, { width: w, height: h, format: 'rgba8', mipmaps: true }));
      Mega.tiledPass(this.ctx, {
        owner: this, program: this.prog.clouds, targets: [t], tile: 256, cost: 1.0,
        uniforms: () => ({ uW2: this.W2, uSeed: (this.spec.noiseSeed ^ 0x2c1f) >>> 0, uStorm: this.storms, uStormCount: this.stormCount, uRes: [w, h] }),
        onDone: done,
      });
    }

    // ------------------------------------------------------------------------------------------ pipeline
    update() {
      if (this.disposed) return;
      if (this.ready && this.rwPlan.needNear && !this.prog.near) {
        const dist = this.ctx.engine?.camera?.state?.distance ?? 10;
        this.ensureNear(dist < 2.15 ? 0 : 2);
      }
      const glu = this.glu;
      if (this.stage === 'sea' && this.flags.sea) {
        const [w, h] = this.size.sea;
        const px = glu.readFloat(this.tex.seaC);
        const vals = [];
        const limit = Math.max(0.4, 1 - 0.05 / this.spec.ring.width);
        for (let j = 0; j < h; j++) {
          const yn = ((j + 0.5) / h) * 2 - 1;
          if (Math.abs(yn) > limit) continue;
          for (let i = 0; i < w; i += 2) vals.push(px[(j * w + i) * 4]);
        }
        vals.sort((a, b) => a - b);
        const q = clamp(this.spec.terrain.oceanCoverage, 0.02, 0.98);
        this.sea = vals[Math.floor(q * (vals.length - 1))] ?? 0;
        this.tex.seaC.dispose(); this.tex.seaC = null;
        this.stage = 'hydroHeight';
        const hs = this.size.hydro;
        Mega.tiledPass(this.ctx, {
          owner: this, program: this.prog.hydro, targets: [this.tex.hydroH], tile: 256, cost: 1.1, mipmaps: false,
          uniforms: () => ({ ...this.terraU, uSea: this.sea, uRes: hs, uRiverOn: 0, uCityAmount: 0 }),
          onDone: () => { this.flags.hydroH = true; },
        });
      } else if (this.stage === 'hydroHeight' && this.flags.hydroH) {
        const [w, h] = this.size.hydro;
        const px = glu.readFloat(this.tex.hydroH);
        const H = new Float32Array(w * h);
        const M = new Float32Array(w * h);
        for (let i = 0; i < w * h; i++) { H[i] = px[i * 4]; M[i] = px[i * 4 + 1] + px[i * 4 + 2]; }
        this.heights = H;
        this.tex.hydroH.dispose(); this.tex.hydroH = null;
        this.chooseLanding();
        const set = this.allocSet(this.size.preview, false);
        this.previewSet = set;
        this.queueMaps(set, false, 'preview', () => { this.flags.preview = true; });
        this.queueClouds([1024, 64], 'cloudsPreview', () => { this.flags.previewClouds = true; });
        this.hydroGen = hydrologySolve(H, M, w, h, this.spec.ring.width, { seed: this.spec.noiseSeed, density: this.spec.terrain.rivers, lakes: this.spec.terrain.lakes !== false });
        this.stage = 'solve';
      } else if (this.stage === 'solve') {
        if (this.hydroGen) {
          const r = Mega.runSliced(this.hydroGen, this.ready ? 7 : 14);
          if (r.done) { this.hydroGen = null; this.hydroResult = r.value; }
        }
        // the landing site also avoids cloud cover, so wait for the preview weather (keeps it deterministic)
        if (this.hydroResult && this.flags.previewClouds) {
          const t = this.tex.cloudsPreview;
          this.cloudProbe = { data: glu.readBytes(t), w: t.width, h: t.height };
          this.finishHydrology(this.hydroResult);
          this.hydroResult = null;
          this.stage = 'full';
        }
      } else if (this.stage === 'full' && this.flags.full && this.flags.clouds) {
        this.maps = this.fullSet;
        this.clouds = this.tex.cloudsFull;
        if (this.previewSet) { for (const k of ['height', 'albedo', 'mat', 'clim']) this.previewSet[k].dispose(); this.previewSet = null; }
        if (this.tex.cloudsPreview) { this.tex.cloudsPreview.dispose(); this.tex.cloudsPreview = null; }
        this.needsRedraw = true;
        this.ready = true;
        this.stage = 'patch';
        this.queuePatch();
      } else if (this.stage === 'patch' && this.flags.patch) {
        this.stage = 'done';
        this.complete = true;
        this.needsRedraw = true;
      }
      // preview becomes visible as soon as both of its parts are baked
      if (!this.ready && this.flags.preview && this.flags.previewClouds) {
        this.maps = this.previewSet;
        this.clouds = this.tex.cloudsPreview;
        this.ready = true;
        this.needsRedraw = true;
      }
      this.progress = this.complete ? 1 : Math.max(this.progress, this.estimateProgress());
      // switch to the ground-level program as soon as it finished compiling in the background
      if (!this.nearSeen && this.prog.near && this.prog.near.ready()) { this.nearSeen = true; this.needsRedraw = true; }
    }

    estimateProgress() {
      const base = { idle: 0, sea: 0.02, hydroHeight: 0.08, solve: 0.18, full: 0.45, patch: 0.9, done: 1 }[this.stage] || 0;
      const span = { sea: 0.06, hydroHeight: 0.1, solve: 0.27, full: 0.45, patch: 0.1 }[this.stage] || 0;
      const pending = this.ctx.queue.pending(this);
      if (pending > (this.maxPending || 0)) this.maxPending = pending;
      const frac = this.maxPending ? 1 - pending / this.maxPending : 0;
      return clamp(base + span * frac, 0, 0.999);
    }

    finishHydrology(out) {
      const glu = this.glu;
      const [hw, hh] = this.size.hydro;
      this.stats = out.stats;
      this.chooseLanding();
      this.tex.hydro = Mega.texture2D(glu, { width: hw, height: hh, format: 'rgba16f' }).upload(out.hydro);
      const [w, h] = this.size.full;
      this.tex.river = Mega.texture2D(glu, { width: w, height: h, format: 'r16f' });
      const segCount = out.segments.length / 6;
      const seg = new Float32Array(segCount * 4), wid = new Float32Array(segCount * 2);
      for (let i = 0; i < segCount; i++) {
        seg.set(out.segments.subarray(i * 6, i * 6 + 4), i * 4);
        wid.set(out.segments.subarray(i * 6 + 4, i * 6 + 6), i * 2);
      }
      const gl = this.gl;
      this.ctx.queue.push(() => {
        glu.framebuffer([this.tex.river]);
        glu.resetState();
        gl.clearBufferfv(gl.COLOR, 0, new Float32Array([1, 1, 1, 1]));
        if (segCount > 0) {
          const mesh = glu.mesh({
            attributes: [
              { loc: 0, data: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), size: 2 },
              { loc: 4, data: seg, size: 4, divisor: 1 },
              { loc: 5, data: wid, size: 2, divisor: 1 },
            ],
            mode: gl.TRIANGLE_STRIP,
          });
          glu.blend('min');
          this.prog.river.use().set({ uW2: this.W2, uRange: 0.0048 });
          mesh.draw(segCount);
          glu.blend('none');
          mesh.dispose();
        }
      }, { cost: 1, owner: this, barrier: true });
      this.fullSet = this.allocSet(this.size.full, true);
      this.queueMaps(this.fullSet, true, 'full', () => { this.flags.full = true; });
      this.queueClouds(this.size.clouds, 'cloudsFull', () => { this.flags.clouds = true; });
    }

    /**
     * bake the high-resolution patch around the landing site. A re-bake (the site moved) fills a second texture and
     * swaps it in when complete, so the ground view keeps its detail meanwhile instead of popping to the coarse maps
     */
    queuePatch() {
      if (this.patchBusy) { this.patchStale = true; return; }
      this.patchBusy = true;
      const [w, h] = this.size.patch;
      const L = this.landing;
      const Sx = 0.36, Sy = this.W2 + Math.abs(L.y) + 0.004;
      const cx = 5.0, cy = 2.6;
      const next = { A: [L.theta, L.y, Sx, Sy], B: [cx, cy, Math.cos(L.theta), Math.sin(L.theta)], K: [cx, cy] };
      const target = (this.tex.patchNext = Mega.texture2D(this.glu, { width: w, height: h, format: 'rgba16f', mipmaps: true, wrapS: 'clamp' }));
      Mega.tiledPass(this.ctx, {
        owner: this, program: this.prog.patch, targets: [target], tile: 256, cost: 1.4,
        uniforms: () => ({ ...this.terraU, uSea: this.sea, uRes: [w, h], uRiverOn: 1, uRiverTex: this.tex.river, uHydroTex: this.tex.hydro, uCityAmount: this.spec.lights.cityAmount, uPatchA: next.A, uPatchK: next.K }),
        onDone: () => {
          this.tex.patch?.dispose();
          this.tex.patch = target;
          this.tex.patchNext = null;
          this.patchU = next;
          this.patchBusy = false;
          this.flags.patch = true;
          this.needsRedraw = true;
          if (this.patchStale) { this.patchStale = false; this.queuePatch(); }
        },
      });
    }

    // ---------------------------------------------------------------------------------- landing site
    heightAt(theta, y) {
      const [w, h] = this.size.hydro;
      const W = this.spec.ring.width;
      let fx = (theta / TAU - Math.floor(theta / TAU)) * w - 0.5;
      const fy = clamp((y / W + 0.5) * h - 0.5, 0, h - 1.001);
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const at = (i, j) => this.heights[Math.min(h - 1, j) * w + ((i % w) + w) % w];
      return lerp(lerp(at(x0, y0), at(x0 + 1, y0), tx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx), ty);
    }

    chooseLanding() {
      const s = this.spec;
      if (!this.heights) return;
      const W = s.ring.width;
      let best = null;
      const cloudAt = (theta, y) => {
        const cp = this.cloudProbe;
        if (!cp) return 0;
        const i = Math.floor((theta / TAU - Math.floor(theta / TAU)) * cp.w) % cp.w;
        const j = clamp(Math.floor((y / W + 0.5) * cp.h), 0, cp.h - 1);
        const pot = cp.data[(j * cp.w + i) * 4] / 255;
        return smoothstep(1 - s.clouds.coverage - 0.05, 1 - s.clouds.coverage + 0.28, pot);
      };
      {
        // a bay or lake shore on the far side, in daylight under open sky, with land and mountains ahead (spinward)
        const sh = this.shadowParams(0);
        const litAt = (theta) => this.sunlight(theta, sh);
        let bestScore = -1e9;
        const rng = WS.core.rng.create((s.noiseSeed ^ 0x77aa) >>> 0);
        for (let k = 0; k < 900; k++) {
          const dth = rng.range(-0.55, 0.55);
          const theta = this.thetaFar + dth;
          const y = rng.range(-0.28, 0.28) * W;
          const here = this.heightAt(theta, y);
          if (here > 0.01) continue;
          let cloudNear = 0, cloudFar = 0;
          for (const d of [-0.004, 0, 0.006, 0.012, 0.019]) for (const o of [-0.008, 0, 0.008]) cloudNear += cloudAt(theta + d, y + o) / 15;
          for (const d of [0.02, 0.035, 0.055]) for (const o of [-0.02, 0, 0.02]) cloudFar += cloudAt(theta + d, y + o) / 9;
          let land = 0, peak = 0, n = 0, near = 0;
          for (const d of [0.006, 0.012, 0.02, 0.03, 0.045, 0.065, 0.09]) {
            for (const o of [-0.5, -0.22, 0, 0.22, 0.5]) {
              const hh = this.heightAt(theta + d, clamp(y + o * d * 1.2, -W / 2, W / 2));
              if (hh > 0.01) { land++; if (d < 0.014) near++; }
              if (d > 0.015) peak = Math.max(peak, Math.min(hh, 1.4));
              n++;
            }
          }
          const lf = land / n;
          const daylight = (litAt(theta) + litAt(theta + 0.025) + litAt(theta + 0.055)) / 3;
          const score = 1.6 * Math.min(peak, 1.0) + 1.4 * (1 - Math.abs(lf - 0.55) * 2) - near * 0.12 - cloudNear * 3.4 -Math.max(0, cloudFar - 0.35) * 1.2 - Math.abs(dth) * 0.5 - Math.abs(y / W) * 1.2 + 2.6 * daylight + rng.next() * 0.08;
          if (score > bestScore) { bestScore = score; best = { theta, y }; }
        }
        if (!best) best = { theta: this.thetaFar, y: 0 };
      }
      best.theta += (s.view.shift || 0) * DEG;
      let peakNear = 0;
      for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) peakNear = Math.max(peakNear, this.heightAt(best.theta + a * 0.0012, best.y + b * 0.0012));
      best.minAlt = Math.max(0.00165, peakNear * s.ring.terrainScale + 0.0009);
      this.landing = best;
    }

    // ------------------------------------------------------------------------------------------- family API
    isReady() { return this.ready && this.prog.far.ready(); }
    isComplete() {
      const dist = this.ctx.engine?.camera?.state?.distance ?? 10;
      if (dist < 2.15 && this.rwPlan.needNear && !this.prog.near) this.ensureNear(0);
      const nearReady = !this.rwPlan.needNear || dist >= 2.15 || this.nearDegraded || (!!this.prog.near && this.prog.near.ready());
      return this.complete && !this.patchBusy && nearReady;
    }

    rotation(time) {
      const d = this.spec.display;
      const tilt = m3.mul(m3.rotZ(d.tiltZ ?? -0.28), m3.rotX(d.tiltX ?? 0.06));
      return m3.mul(tilt, m3.rotY(-((d.spin || 0) + time * d.rotationSpeed)));
    }

    shadowParams(time) {
      const s = this.spec.shadows;
      const count = Math.max(0, Math.round(s.count));
      const D = TAU / Math.max(1, count);
      const half = count > 0 ? clamp(s.size, 0, 0.8) * D * 0.5 : 0;
      // at t = 0 the far side of the default view sits midway between two squares, in full daylight
      const phase = this.thetaFar + D * 0.5 + (s.phase || 0) * DEG + time * s.speed;
      const rs = s.radius;
      const starR = this.spec.starBody.radius * 0.35;
      // broad twilight: a share of the square width, never narrower than the star's own penumbra
      const pen = Math.min(D * 0.2, Math.max(half * 0.42, (starR * (1 - rs)) / rs * 0.45 + 0.004));
      return { count: Math.max(1, count), half, phase: phase - TAU * Math.floor(phase / TAU), pen, rs, hh: Math.max(s.height, this.spec.ring.width * rs * 1.12) / 2 };
    }

    /** share of direct star light on the floor at angle theta (the CPU twin of the shader's shadow squares) */
    sunlight(theta, sh) {
      const D = TAU / sh.count;
      const u = theta - sh.phase + D / 2;
      return smoothstep(sh.half - sh.pen, sh.half + sh.pen, Math.abs(u - Math.floor(u / D) * D - D / 2));
    }

    cameraDefaults() {
      const c = this.spec.camera;
      return {
        distance: c.distance, yaw: c.yaw, pitch: c.pitch, fov: c.fov, minDistance: 1.0035, maxDistance: 16, surfaceRadius: 1.0,
        minRotate: 0.45, target: [0, 0, 0], near: 0.0005, far: 100,
        rig: (state, fov) => this.rig(state, fov),
      };
    }

    /** orbit around the ring from afar; zooming in glides down to the landing site on the far side */
    rig(state, fov) {
      const c = this.spec.camera;
      const HI = 2.15, LO = 1.13, MIN = 1.0035;
      const d = state.distance;
      const o = Mega.orbitPose(state.yaw, state.pitch, Math.max(d, HI));
      if (d >= HI || !this.landing) return { ...o, rigged: true, fov };
      const e = smoothstep(0, 1, clamp((HI - d) / (HI - LO), 0, 1));
      const time = this.ctx.engine.time;
      const M = this.rotation(time);
      const L = this.landing;
      const k = clamp(Math.log(Math.max(d - 1, 1e-4) / (MIN - 1)) / Math.log((LO - 1) / (MIN - 1)), 0, 1);
      const alt = L.minAlt * Math.pow(0.05 / L.minAlt, k);
      const er = [Math.cos(L.theta), 0, Math.sin(L.theta)];
      const up = m3.apply(M, [-er[0], 0, -er[2]]);
      const fwd0 = m3.apply(M, [-er[2], 0, er[0]]);
      const left = v3.normalize(v3.cross(up, fwd0));
      const eyeB = m3.apply(M, [er[0] * (1 - alt), L.y, er[2] * (1 - alt)]);
      const heading = -Mega.wrapPi(state.yaw - c.yaw) + (c.surfaceHeading || 0);
      const elev = clamp((state.pitch - c.pitch) + (c.surfaceElevation ?? 0.07), -1.45, 1.45);
      const dirH = v3.add(v3.scale(fwd0, Math.cos(heading)), v3.scale(left, Math.sin(heading)));
      const fwdB = v3.normalize(v3.add(v3.scale(dirH, Math.cos(elev)), v3.scale(up, Math.sin(elev))));
      const upB = v3.normalize(v3.sub(v3.scale(up, Math.cos(elev)), v3.scale(dirH, Math.sin(elev))));
      // fly over the rim: quadratic path through a point above the landing side of the ring
      const axis = m3.apply(M, [0, 1, 0]);
      const side = v3.dot(o.position, axis) >= 0 ? 1 : -1;
      const ctrl = v3.add(v3.scale(m3.apply(M, er), 0.5), v3.scale(axis, 0.58 * side));
      const a = (1 - e) * (1 - e), b = 2 * e * (1 - e), cc = e * e;
      const position = [0, 1, 2].map((i) => a * o.position[i] + b * ctrl[i] + cc * eyeB[i]);
      // keep the destination framed on the way down, then lift the gaze to the horizon and the arch
      const site = m3.apply(M, [er[0], L.y, er[2]]);
      const aim = Mega.lerpArr([0, 0, 0], site, smoothstep(0, 0.45, e));
      const toAim = v3.normalize(v3.sub(aim, position));
      const lift = 1 - smoothstep(0.02, 0.32, v3.len(v3.sub(position, eyeB)));
      const forward = e >= 0.999 ? fwdB : v3.normalize(Mega.lerpArr(toAim, fwdB, lift));
      const te = smoothstep(0, 0.8, e);
      // looking down, "up" on screen is spinward; level, it is the local vertical
      const down = clamp(-v3.dot(forward, upB) * 1.25, 0, 1);
      const upGround = v3.normalize(Mega.lerpArr(upB, fwd0, down));
      const upMix = v3.normalize(Mega.lerpArr(o.up, upGround, te));
      let right = v3.cross(forward, upMix);
      if (v3.len(right) < 1e-5) right = v3.cross(forward, upB);
      right = v3.normalize(right);
      const camUp = v3.cross(right, forward);
      // widen for the ground view, still honouring a user-set field of view
      const fovMix = Math.min(100, fov * lerp(1, (c.surfaceFov || 66) / c.fov, te));
      return { position, forward, right, up: camUp, rigged: true, fov: fovMix };
    }

    onSpecChange(spec, paths) {
      if (!paths.length || !paths.every((p) => LIVE.some((l) => p === l || p.startsWith(l)))) return false;
      this.spec = spec;
      const reorient = paths.some((p) => p === 'display.tiltZ' || p === 'display.tiltX' || p === 'display.spin' || p === 'camera.yaw');
      if (reorient || paths.some((p) => p.startsWith('view.'))) {
        if (reorient) this.derive();
        this.chooseLanding();
        if (this.stage === 'patch' || this.stage === 'done') this.queuePatch();
      }
      this.needsRedraw = true;
      return true;
    }

    controls() {
      const g = (group) => (path, label, min, max, step) => ({ path, label, group, min, max, step });
      const ring = g('Ring structure'), land = g('Inner surface'), sky = g('Sky and weather'), night = g('Shadow squares'), life = g('Lights'), view = g('Surface view');
      return [
        ring('ring.width', 'Ring width', 0.1, 0.3, 0.005), ring('ring.wallHeight', 'Rim wall height', 0.02, 0.06, 0.001),
        land('terrain.oceanCoverage', 'Ocean coverage', 0.05, 0.9, 0.01), land('terrain.mountains', 'Mountain relief', 0, 1.8, 0.05),
        land('terrain.spill', 'Spill mountains', 0, 1.6, 0.05), land('terrain.rivers', 'River density', 0, 2, 0.05),
        land('climate.temperature', 'Temperature', 0.15, 0.85, 0.01), land('climate.moisture', 'Moisture', 0.1, 0.85, 0.01),
        sky('clouds.coverage', 'Cloud cover', 0, 0.85, 0.01), sky('atmosphere.density', 'Atmosphere density', 0, 2.5, 0.05),
        sky('starBody.radius', 'Star size', 0.035, 0.12, 0.002), sky('starBody.corona', 'Corona', 0, 2.5, 0.05),
        night('shadows.count', 'Number of squares', 0, 30, 1), night('shadows.size', 'Night fraction', 0.05, 0.7, 0.01), night('shadows.damage', 'Damage', 0, 0.8, 0.01),
        night('shadows.phase', 'Phase (deg)', -180, 180, 1), night('shadows.speed', 'Orbit speed', -0.05, 0.05, 0.001),
        life('lights.cityAmount', 'Settlement density', 0, 1.6, 0.05), life('lights.cities', 'City lights', 0, 3, 0.05), life('lights.hull', 'Hull lights', 0, 3, 0.05),
        view('view.shift', 'Landing site (deg)', -180, 180, 1),
      ];
    }

    getMaps() {
      if (!this.maps) return [];
      return [
        { name: 'ring_albedo', texture: this.maps.albedo, kind: 'color' },
        { name: 'ring_height', texture: this.maps.height, kind: 'height' },
        { name: 'ring_material', texture: this.maps.mat, kind: 'data' },
        { name: 'ring_climate', texture: this.maps.clim, kind: 'data' },
        { name: 'ring_clouds', texture: this.clouds, kind: 'data' },
      ];
    }

    /** rim attitude jets and shuttle traffic, a pure function of time */
    traffic(time) {
      const R = this.spec.ring;
      const jets = this.jetData || (this.jetData = new Float32Array(36 * 4));
      const ships = this.shipData || (this.shipData = new Float32Array(14 * 4));
      const dirs = this.shipDirs || (this.shipDirs = new Float32Array(14 * 4));
      const r = 1 - R.wallHeight * 0.55, y = this.W2 + R.wallThickness + 0.001;
      for (let i = 0; i < 18; i++) {
        const th = ((i + 0.37) / 18) * TAU;
        const flick = 0.85 + 0.15 * Math.sin(time * (3 + (i % 5)) + i * 2.3);
        for (let k = 0; k < 2; k++) jets.set([Math.cos(th) * r, k === 0 ? y : -y, Math.sin(th) * r, flick], (i * 2 + k) * 4);
      }
      if (!this.fleet) {
        const rng = WS.core.rng.create((this.spec.noiseSeed ^ 0x3c6ef) >>> 0);
        this.fleet = Array.from({ length: 14 }, () => {
          const speed = (0.012 + 0.025 * rng.next()) * (rng.chance(0.5) ? 1 : -1);
          return { speed, phase: rng.next() * TAU, radius: 1.035 + 0.09 * rng.next(), height: rng.next() - 0.5 };
        });
      }
      for (let i = 0; i < 14; i++) {
        const { speed, phase, radius: rr, height } = this.fleet[i];
        const sign = Math.sign(speed), yy = height * 3.4 * this.W2;
        const th = phase + time * speed;
        const blink = 0.6 + 0.4 * (((time * 0.9 + i * 0.41) % 1 + 1) % 1 > 0.5 ? 1 : 0);
        ships.set([Math.cos(th) * rr, yy, Math.sin(th) * rr, blink], i * 4);
        dirs.set([-Math.sin(th) * sign, 0, Math.cos(th) * sign, (i * 0.37) % 1 < 0.3 ? 1 : 0], i * 4);
      }
      return { uJets: jets, uShips: ships, uShipDir: dirs };
    }

    /** fraction of the full size a moving frame is traced at: the engine's scale combined with the internal one */
    movingScale(engineScale = 1) {
      return Math.min(engineScale, this.movingOwn || this.q.scaleFar);
    }

    render(frame) {
      if (!this.ready || !this.maps) return;
      const s = this.spec;
      const glu = this.glu;
      const time = frame.time;
      const R = s.ring;
      const camO = m3.apply(frame.invRotation, frame.camera.pos);
      const camAlt = 1 - Math.hypot(camO[0], camO[2]);
      // the ground-level program: only from between the walls and low enough for relief to matter
      const inside = camAlt > -0.001 && camAlt < 0.13 && Math.abs(camO[1]) < this.W2;
      if (inside && this.rwPlan.needNear && !this.prog.near) this.ensureNear(0);
      const near = inside && this.flags.patch && this.patchU && !!this.prog.near && this.prog.near.ready();
      const nearBlend = near ? smoothstep(0.13, 0.055, camAlt) * (1 - smoothstep(this.W2 * 0.8, this.W2, Math.abs(camO[1]))) : 0;
      const prog = near ? this.prog.near : this.prog.far;
      const sh = this.shadowParams(time);
      const atm = s.atmosphere;
      const Hr = atm.scaleHeight;
      const betaR = atm.rayleigh.map((t) => (t * atm.density) / Hr);
      const Hm = Hr * 0.3;
      const betaM = (atm.mie * atm.density) / Hm;
      const skyAmb = [0.045, 0.082, 0.16].map((v) => v * Math.min(1.5, atm.density));
      const starCol = s.star.color.map((v) => v * s.star.intensity);
      const tint = Mega.lerpArr(WS.core.color.blackbody(s.star.temperature), [1, 1, 1], 0.18);
      const hmax = Math.max(0.004, (1.05 * s.terrain.mountains + 1.4 * s.terrain.spill + 0.4) * R.terrainScale * 1.25);
      const fill = m3.apply(frame.invRotation, v3.normalize([-0.55, 0.62, 0.56]));
      const lights = s.lights;
      const uniforms = {
        uW2: this.W2, uHw: R.wallHeight, uTw: R.wallThickness, uHull: R.hullThickness, uTerrain: R.terrainScale, uHmax: Math.min(hmax, R.wallHeight * 0.9),
        uSeed: s.noiseSeed >>> 0,
        uTexel: [TAU / this.maps.height.width, R.width / this.maps.height.height],
        uBetaR: betaR, uBetaM: betaM, uHr: Hr, uHm: Hm, uAtmTop: Math.min(R.wallHeight, Hr * 8),
        uSkyAmb: skyAmb, uMS: atm.multiScatter,
        uShadow: [sh.count, sh.half, sh.phase, sh.pen], uShadowGeo: [sh.rs, sh.hh, sh.half > 0 ? 0.00055 : 0], uDamage: s.shadows.damage || 0,
        uStar: [s.starBody.radius, s.starBody.intensity * s.star.intensity, s.starBody.corona], uStarTint: tint,
        uCloud: [s.clouds.coverage, time * s.clouds.speed, atm.cloudAlt, atm.cirrusAlt],
        uClear: this.landing ? [this.landing.theta, this.landing.y, 0.019] : [0, 0, 0],
        uCityColA: lights.colorA, uCityColB: lights.colorB, uCityI: lights.cities,
        uHullCol: s.hull.color, uHullAccent: s.hull.accent, uLightCol: s.hull.light, uWallCol: s.hull.wall, uHullLights: lights.hull,
        uHullStyle: s.hull.style || [1, 0.012, 1, 0.085],
        uHullFill: s.hull.fill ?? 1,
        uRib: [TAU / s.hull.ribs, (s.hull.ribWidth / 2), s.hull.ribHeight, s.hull.ribHeight * 0.6],
        uFillDir: fill, uSunColor: starCol, ...this.traffic(time),
        uDayness: camAlt > -0.001 && Math.abs(camO[1]) < this.W2 ? this.sunlight(Math.atan2(camO[2], camO[0]), sh) * (1 - smoothstep(0.004, 0.02, camAlt)) : 0,
      };
      // first frames are traced at a reduced size and reconstructed; supersampled stills use every pixel. When the
      // engine has already reduced a moving frame, the internal downscale shrinks by as much so the traced size never
      // exceeds the level 0 size.
      this.movingOwn = near ? this.q.scaleNear : this.q.scaleFar;
      const own = frame.accumIndex === 0 && frame.settings?.dynamicResolution !== false ? this.movingOwn : 1; // (a cinematic run turns the reduction off)
      const scale = Math.min(1, own / (frame.engineScale || 1));
      const reduced = scale < 0.999;
      const lw = Math.max(2, Math.round(frame.width * scale)), lh = Math.max(2, Math.round(frame.height * scale));
      if (reduced) {
        let low = this.tex.low;
        if (!low || low.width !== lw || low.height !== lh) {
          low?.dispose();
          low = this.tex.low = Mega.texture2D(glu, { width: lw, height: lh, format: 'rgba16f', wrapS: 'clamp' });
        }
        glu.framebuffer([low]);
        glu.blend('none');
      } else glu.blend('transmit');
      prog.use().set(frame.uniforms).set(uniforms).set({
        uAlbedoTex: this.maps.albedo, uHeightTex: this.maps.height, uMatTex: this.maps.mat, uClimTex: this.maps.clim, uCloudTex: this.clouds, uNoise3D: this.noiseVolume,
      });
      if (reduced) prog.set({ uResolution: [lw, lh], uJitter: [frame.jitter[0] * scale, frame.jitter[1] * scale] });
      if (near) prog.set({ uPatchTex: this.tex.patch, uPatchA: this.patchU.A, uPatchB: this.patchU.B, uNearBlend: nearBlend, uPal: this.pal });
      glu.drawFullscreen();
      if (reduced) {
        frame.bindTarget();
        glu.blend('transmit');
        this.prog.upsample.use().set({ uTex: this.tex.low, uOut: [frame.width, frame.height] });
        glu.drawFullscreen();
      }
      glu.blend('none');
    }

    dispose() {
      this.disposed = true;
      for (const set of [this.fullSet, this.previewSet]) if (set) for (const k of ['height', 'albedo', 'mat', 'clim']) set[k]?.dispose();
      for (const k in this.tex) this.tex[k]?.dispose?.();
      this.noiseVolume?.dispose();
      this.noiseVolume = null;
      this.tex = {};
      this.maps = null;
      this.hydroGen = null;
      this.heights = null;
    }
  }

  WS.registerFamily('ringworld', {
    async create(ctx, spec) {
      const r = new Ringworld(ctx, spec);
      await r.prepare();
      r.start();
      return r;
    },
  });
})();
