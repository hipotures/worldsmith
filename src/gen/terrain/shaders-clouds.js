// Cloud stage: organised global weather in one cube map (plus a tint cube when a system colours its clouds).
//   r = low / mid cloud density (0..1, usable directly as coverage), g = high cirrus / haze,
//   b = storm intensity (lightning, darker bases), a = cloud top height (0 low .. 1 deep convection).
//   tint: r = secondary colour, g = dark colour, b = glow, a = secondary colour of the high layer.
// Two parts compose: the base style below (spec.clouds.style, scaled by spec.clouds.weather / veil) and the weather
// systems of cloud-systems.js (spec.clouds.systems), then the feature plugins.
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen.terrain = WS.gen.terrain || {};
  const T = WS.gen.terrain;
  const { v3, clamp } = WS.core.math;

  const MAX_CYC = 14, MAX_TC = 4;

  /** deterministic storm placement (identical for preview and final bakes) */
  T.cloudStorms = function (spec, layout) {
    const cp = spec.clouds;
    // each type draws its own storms (Earth keeps the reference sequence), so worlds sharing a seed are not twins
    const own = spec.typeId && spec.typeId !== 'terran' ? WS.core.rng.hashString(spec.typeId) : 0;
    const rng = WS.core.rng.create((spec.noiseSeed ^ 0x570a3 ^ own) >>> 0);
    const dir = (latDeg, lon) => { const a = latDeg * Math.PI / 180; return [Math.cos(a) * Math.sin(lon), Math.sin(a), Math.cos(a) * Math.cos(lon)]; };
    const A = new Float32Array(MAX_CYC * 4), B = new Float32Array(MAX_CYC * 4);
    let n = 0;
    for (const hemi of [1, -1]) {
      const count = Math.round(rng.range(3.2, 5.4) * cp.cyclones * (spec.display.tidallyLocked ? 0.35 : 1));
      const lon0 = rng.range(0, Math.PI * 2);
      for (let i = 0; i < count && n < MAX_CYC; i++) {
        const lon = lon0 + (i / count) * Math.PI * 2 + rng.range(-0.35, 0.35);
        const lat = hemi * rng.range(36, 62);
        const d = dir(lat, lon);
        A.set([d[0], d[1], d[2], rng.range(0.15, 0.27) * cp.scale], n * 4);
        B.set([rng.range(0, 1), hemi, rng.next(), rng.range(0.55, 1.0)], n * 4);
        n++;
      }
    }
    const C = new Float32Array(MAX_TC * 4), D = new Float32Array(MAX_TC * 4);
    let m = 0;
    const want = clamp(Math.round(cp.hurricanes), 0, MAX_TC);
    for (let t = 0; t < 200 && m < want; t++) {
      const hemi = rng.chance(0.65) ? 1 : -1;
      const d = dir(hemi * rng.range(9, 24), rng.range(0, Math.PI * 2));
      if (layout && layout.crustAt && layout.crustAt(d) > -0.07) continue;
      let close = false;
      for (let k = 0; k < m; k++) if (v3.dot(d, [C[k * 4], C[k * 4 + 1], C[k * 4 + 2]]) > 0.8) close = true;
      if (close) continue;
      C.set([d[0], d[1], d[2], rng.range(0.075, 0.125) * cp.scale], m * 4);
      D.set([rng.range(0.04, 0.075), hemi, rng.next(), m === 0 ? 1 : rng.range(0.5, 0.9)], m * 4);
      m++;
    }
    return { cycA: A, cycB: B, cycCount: n, tcA: C, tcB: D, tcCount: m };
  };

  const STYLES = ['water', 'dust', 'ash', 'spore', 'methane', 'overcast', 'bands', 'clear'];
  // how strongly each style's flow shows cyclone vortices and eddies
  const FLOW = { water: [1, 1], dust: [0.45, 0.9], ash: [0.6, 1], spore: [0.75, 1], methane: [0.3, 0.7], overcast: [0, 0.55], bands: [0.25, 0.8], clear: [0.4, 1] };

  const HEAD = `
#include "cube"
#include "terra-cloud"
#include "terra-helpers"
#include "terra-noise"
#include "terra-sample"
#include "terra-tile"
uniform int uFace; uniform float uFaceSize;
uniform samplerCube uBaseSurf, uHydroB;
uniform sampler2D uLists;
uniform float uHydroSize, uOceanOn, uTidal;
uniform vec3 uSubstellar;
uniform vec4 uCycA[${MAX_CYC}], uCycB[${MAX_CYC}];
uniform vec4 uTcA[${MAX_TC}], uTcB[${MAX_TC}];
uniform int uCycCount, uTcCount;
uniform vec4 uCloudA;   // coverage, density, itcz, subtropics
uniform vec4 uCloudB;   // stratocumulus, cumulus, cirrus, streaks
uniform vec4 uCloudC;   // turbulence, orography, banding, storminess
uniform vec2 uWeather;  // base style: weather masses, high veil
layout(location = 0) out vec4 oCloud;
layout(location = 1) out vec4 oTint;
vec3 systemsWarp(vec3 q);   // vortices of the enabled cloud systems (cloud-systems.js)
float gaus(float x, float w) { float k = x / w; return exp(-k * k); }
vec3 rotAround(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
// advect the texture lookup: storm vortices, then curl-noise eddies at three scales
vec3 flowWarp(vec3 p) {
  vec3 q = p;
  if (uTidal > 0.5) {
    // converging substellar spiral
    float d = angleBetween(q, uSubstellar);
    q = rotAround(q, uSubstellar, -clamp(q.y * 3.0, -1.0, 1.0) * 2.4 * exp(-d * 1.6) * (1.0 - smoothstep(1.7, 2.6, d)));
  }
  for (int i = 0; i < uCycCount; i++) {
    vec4 a = uCycA[i], b = uCycB[i];
    float d = angleBetween(q, a.xyz) / a.w;
    if (d > 2.6) continue;
    float ang = -b.y * (2.6 * exp(-d * d * 1.2) + 0.9 * exp(-d * d * 0.35)) * b.w * (1.0 - smoothstep(1.7, 2.6, d));
    q = rotAround(q, a.xyz, ang);
  }
  for (int i = 0; i < uTcCount; i++) {
    vec4 a = uTcA[i], b = uTcB[i];
    float d = angleBetween(q, a.xyz) / a.w;
    if (d > 2.2) continue;
    float ang = -b.y * 3.4 * exp(-d * 1.5) * b.w * (1.0 - smoothstep(1.4, 2.2, d));
    q = rotAround(q, a.xyz, ang);
  }
  q = systemsWarp(q);
  float turb = uCloudC.x;
  for (int k = 0; k < 5; k++) {
    float f = k < 2 ? 2.2 : (k < 4 ? 5.5 : 14.0);
    float amp = k < 2 ? 0.11 : (k < 4 ? 0.05 : 0.02);
    vec4 n = gnoised(q * f + float(k) * 0.37, uSeed + 11u + uint(k / 2));
    vec3 v = cross(q, n.yzw);
    q = normalize(q + v * amp * turb * 0.55);
  }
  return q;
}
// fBm of an anisotropically stretched coordinate: octaves fade according to the stretched frequency
float tfbmA(vec3 p, float freq, float stretch, int oct, float gain, uint seed) {
  float s = 0.0, a = 0.5, f = freq; vec3 x = p * freq;
  for (int i = 0; i < oct; i++) {
    float w = 1.0 - smoothstep(0.35, 0.8, uFootprint * gFootScale * f * stretch * 0.75);
    if (w <= 0.0) break;
    s += a * w * gnoise(x, seed + uint(i) * 131u);
    x = NOISE_ROT * x * 2.03 + vec3(11.7, 3.1, 7.9); f *= 2.03; a *= gain;
  }
  return s;
}
// billowy cumulus: 1 - worley, softened
float billows(vec3 x, uint seed) {
  vec4 w = worley(x, seed, 0.95);
  return saturate(1.0 - w.x * 1.15);
}
// fair weather cumulus field: fractal sizes (many small, few large), bunched and sparse by turns, soft rimmed.
// f = frequency of the largest heads, cover 0..1
float cumulusField(vec3 s, float f, float cover, uint seed) {
  float vis = 1.0 - smoothstep(0.28, 0.75, uFootprint * gFootScale * f * 1.5);
  float flat_ = saturate(cover) * 0.14;
  if (vis <= 0.0) return flat_;
  float clump = tfbm(s, f * 0.17, 3, 0.62, seed) + 0.9 * tfbm(s, f * 0.05, 3, 0.55, seed + 3u);
  vec3 x = normalize(s + (0.45 / f) * twarp(s, f * 1.3, 2, seed + 7u));
  float n = tfbm(x, f, 5, 0.68, seed + 13u);
  float thr = 0.22 - 0.4 * cover - clump * 0.95;
  float t = saturate((n - thr) / 0.26);
  float inner = saturate(0.55 + 0.7 * t + 1.1 * tfbm(x, f * 3.4, 3, 0.65, seed + 29u));
  return mix(flat_, smoothstep(0.0, 0.75, t) * inner, vis);
}
`;

  const WATER = `
void clouds(vec3 p, CloudCtx c, inout CloudOut o) {
  float lat = degrees(asin(clamp(p.y, -1.0, 1.0)));
  vec3 q = c.q;
  vec3 east, north; tangentFrame(p, east, north);
  // zonally sheared coordinates for stretched structures
  vec3 qz = vec3(q.x, q.y * 2.1, q.z);
  float big = tfbm(q, 2.1, 5, 0.55, uSeed + 21u);           // weather masses
  float mid = tfbmA(qz, 5.0, 2.1, 7, 0.56, uSeed + 22u);
  float fine = tfbm(q, 22.0, 6, 0.62, uSeed + 23u);
  float micro = tfbm(q, 90.0, 5, 0.66, uSeed + 24u);
  // ---------------- climatology: where clouds form
  float itczLat = 4.0 + 9.0 * tfbm(p, 1.6, 3, 0.5, uSeed + 25u);
  float itczGaps = smoothstep(-0.14, 0.18, tfbm(p, 2.7, 4, 0.55, uSeed + 26u));
  float tropicalBelt = gaus(lat - itczLat, 6.5 + 3.0 * big) * uCloudA.z * (0.2 + 0.8 * itczGaps);
  float subtrop = gaus(abs(lat) - 24.0 - 6.0 * big, 10.0) * uCloudA.w;
  float stormTrack = gaus(abs(lat) - 52.0 - 8.0 * mid, 15.0);
  float polar = smoothstep(62.0, 80.0, abs(lat));
  float cov = 0.45 + 0.13 * tropicalBelt + 0.16 * stormTrack - 0.3 * subtrop + 0.03 * polar;
  if (uTidal > 0.5) {
    float cs = dot(p, uSubstellar);
    // thick convective shield under the star (kept translucent enough that the open ocean reads), clear terminator
    cov = 0.36 + 0.34 * smoothstep(0.55, 0.98, cs + big * 0.4) - 0.16 * (1.0 - smoothstep(-0.15, 0.35, cs)) + 0.08 * (1.0 - smoothstep(-0.9, -0.45, cs));
  }
  cov += mix(0.05, -0.08, c.land);
  cov -= c.land * (1.0 - smoothstep(0.1, 0.35, c.moisture)) * 0.28;
  cov += c.land * smoothstep(0.6, 0.85, c.moisture) * 0.12;
  cov += big * 0.55 + mid * 0.3;
  // orography: moist air piling against windward slopes, clear lee sides
  vec3 wind = normalize(east * (abs(lat) < 30.0 ? -1.0 : 1.0));
  float up = dot(wind, textureLod(uBaseSurf, p, 0.0).yzw);
  cov += uCloudC.y * c.land * clamp(up * 0.025, -0.15, 0.22);
  cov = (cov - 0.5) + uCloudA.x * 0.95;
  // ---------------- stratiform and broken cloud from the weather noise
  float tex = 0.5 + 1.25 * (mid * 0.55 + fine * 0.65 + micro * 0.35);
  float strat = saturate((tex - (1.04 - cov)) / 0.5);
  strat = strat * strat * (1.6 - 0.6 * strat);
  float low = strat * (0.62 + 0.25 * saturate(0.5 + 2.0 * fine)) * uWeather.x;
  float top = 0.25 + 0.25 * strat;
  float storm = 0.0, high = 0.0;
  // ---------------- trade-wind cumulus fields (speckle, streets along the flow)
  float trades = gaus(abs(lat) - 17.0, 13.0) * (1.0 - c.land * 0.6) + c.land * smoothstep(0.35, 0.6, c.moisture) * 0.5;
  if (uCloudB.y > 0.0 && trades > 0.02) {
    // cell textures follow the flow only partly: full advection shears them into regular streaks
    vec3 qc = normalize(mix(p, q, 0.4) + 0.006 * twarp(p, 45.0, 3, uSeed + 34u));
    vec3 cq = vec3(qc.x, qc.y * 1.3, qc.z);
    float vis = 1.0 - smoothstep(0.25, 0.7, uFootprint * gFootScale * 110.0);
    float v2 = 1.0 - smoothstep(0.2, 0.45, uFootprint * gFootScale * 230.0);
    float cu = billows(cq * 95.0 + fine * 3.0, uSeed + 31u) * 0.72 + mix(0.35, billows(cq * 210.0 + micro * 2.0, uSeed + 32u), v2) * 0.45;
    cu = mix(0.4, cu, vis) + micro * 0.18;
    float patchy = smoothstep(-0.02, 0.16, tfbm(q, 13.0, 5, 0.6, uSeed + 33u) + (cov - 0.45) * 0.25);
    float field = saturate((cu - 0.42 + (cov - 0.5) * 0.35) * 2.2) * patchy * trades * uCloudB.y;
    low = max(low, field * 0.62);
    top = mix(top, 0.3, field);
  }
  // ---------------- marine stratocumulus decks off the western coasts of continents
  if (uCloudB.x > 0.0 && uOceanOn > 0.5 && c.land < 0.98 && abs(lat) > 7.0 && abs(lat) < 40.0) {
    float deck = 0.0;
    vec3 jit = twarp(p, 13.0, 3, uSeed + 40u) * 0.09;
    for (int k = 1; k <= 7; k++) {
      float dist = 0.012 * float(k) * float(k) + 0.018;
      vec3 e = normalize(p + east * dist + jit * (0.3 + dist));
      deck = max(deck, smoothstep(-0.05, 0.015, cubeBicubic(uBaseSurf, e, uHydroSize).r) * exp(-dist / 0.3));
    }
    deck *= smoothstep(7.0, 16.0, abs(lat)) * (1.0 - smoothstep(28.0, 40.0, abs(lat))) * uCloudB.x;
    deck = smoothstep(0.18, 0.75, deck + big * 0.8 + mid * 0.45 + fine * 0.25) * (1.0 - smoothstep(0.25, 0.95, c.land + fine * 0.8));
    if (deck > 0.001) {
      // open and closed convective cells: soft, irregular, grainy -- never a crisp lattice
      vec3 cq = normalize(mix(p, q, 0.35) + 0.011 * twarp(p, 38.0, 3, uSeed + 41u) + 0.0035 * twarp(p, 150.0, 2, uSeed + 43u));
      float vis = 1.0 - smoothstep(0.3, 0.9, uFootprint * gFootScale * 140.0);
      float grainC = tfbm(cq, 190.0, 3, 0.6, uSeed + 44u);
      Voro cells = voronoiSphere(cq, 122.0, uSeed + 42u, 1.0);
      float offshore = smoothstep(0.25, 0.75, 1.0 - deck + fine * 0.6);
      float edge = cells.border + grainC * 0.0042 + fine * 0.0012;
      float closed = mix(0.34, 1.0, smoothstep(-0.0012, 0.0048, edge)) * (0.7 + 0.3 * cells.id);
      float open_ = (1.0 - smoothstep(-0.0008, 0.0046, edge)) * 0.8 + 0.06;
      float cell = mix(closed, open_, offshore);
      cell = mix(0.62, cell, vis);
      float scu = deck * saturate(cell * (0.8 + fine * 0.9 + micro * 0.5 + grainC * 0.7)) * (0.75 + 0.25 * (1.0 - offshore));
      low = max(low, scu * 0.56 * smoothstep(-0.18, 0.12, fine + micro * 0.6));
      top = mix(top, 0.15, scu);
    }
  }
  // ---------------- intertropical convergence: broken clusters of deep convection
  if (tropicalBelt > 0.05 && uCloudA.z > 0.0) {
    vec3 cq = normalize(q + 0.025 * twarp(q, 14.0, 4, uSeed + 51u));
    float cl = tfbm(vec3(cq.x, cq.y * 1.4, cq.z), 9.0, 6, 0.58, uSeed + 52u);
    float core = smoothstep(0.13, 0.3, cl + big * 0.2 + (tropicalBelt - 0.65) * 0.3);
    float ragged = saturate(core * (0.7 + fine * 1.9 + micro * 1.1));
    float anvil = smoothstep(0.03, 0.24, cl + big * 0.25) * tropicalBelt;
    float cluster = ragged * smoothstep(0.15, 0.65, tropicalBelt);
    low = max(low, cluster * 0.96);
    high = max(high, anvil * saturate(0.25 + fine * 1.4) * 0.4);
    storm = max(storm, smoothstep(0.55, 0.95, cluster) * 0.7 * uCloudC.w);
    top = mix(top, 0.95, cluster);
  }
  // ---------------- mid-latitude cyclones: comma heads, frontal bands, dry slots
  for (int i = 0; i < uCycCount; i++) {
    vec4 a = uCycA[i], b = uCycB[i];
    float dd = angleBetween(p, a.xyz) / a.w;
    if (dd > 2.6) continue;
    vec3 e, n; tangentFrame(a.xyz, e, n);
    // local coordinates (x east, y poleward), gently warped by the eddy field
    vec3 pw = normalize(p + (q - p) * 0.14 + 0.032 * twarp(p, 8.0, 4, uSeed + 61u + uint(i)) + 0.009 * twarp(p, 31.0, 3, uSeed + 65u + uint(i)));
    vec2 m = vec2(dot(pw - a.xyz, e), dot(pw - a.xyz, n) * b.y) / a.w;
    float rho = max(length(m), 1e-3), th = atan(m.y, m.x);
    float k = mix(1.2, 2.7, b.x), rmin = mix(0.4, 0.12, b.x);
    float spine = -1.75 - k * log(rho);
    float dth = mod(th - spine + PI, TAU) - PI;
    float dist = abs(dth) * rho / sqrt(1.0 + k * k);
    float w = mix(0.24, 0.085, smoothstep(0.2, 1.1, rho));
    // the comma band is ragged: it swells, frays and breaks along its length
    float fray = tfbm(q, 19.0, 4, 0.64, uSeed + 70u + uint(i));
    float bandF = gaus(dist + fray * 0.1 + fine * 0.05, w * (1.0 + 0.9 * saturate(0.35 + 2.0 * fray))) * smoothstep(0.6 * rmin, rmin, rho) * (1.0 - smoothstep(1.3, 2.4, rho))
                * saturate(0.8 + 1.3 * fray + 0.7 * micro);
    // trailing cold front: a long thin rope reaching equatorward
    float rag = tfbm(q, 34.0, 4, 0.66, uSeed + 68u + uint(i));
    float tail = gaus(dist + fine * 0.09 + rag * 0.11, w * 1.2) * smoothstep(0.9, 1.3, rho) * (1.0 - smoothstep(1.4, 2.5, rho + rag * 0.6))
               * saturate(0.55 + 2.4 * rag + 0.9 * micro) * smoothstep(-0.2, 0.12, tfbm(q, 11.0, 3, 0.55, uSeed + 69u + uint(i)) + 0.5 * (1.5 - rho) * 0.2);
    vec2 mw = m - vec2(0.42, 0.28);
    mw = mat2(cos(-0.35), sin(-0.35), -sin(-0.35), cos(-0.35)) * mw;
    float shield = exp(-dot(mw / vec2(0.62, 0.32), mw / vec2(0.62, 0.32)));
    float dry = gaus(mod(th - spine + 0.8 + PI, TAU) - PI, 0.5 / max(rho * 2.2, 0.35)) * (1.0 - smoothstep(0.35, 1.15, rho));
    float head = gaus(rho - rmin * 1.4, rmin * 0.9) * smoothstep(-0.4, 0.8, m.y + 0.3);
    float brk = saturate(0.75 + 2.2 * tfbm(q, 24.0, 4, 0.6, uSeed + 64u + uint(i)));
    float shape = max(max(bandF * mix(1.0, brk, smoothstep(0.7, 1.4, rho)), tail * 0.72 * brk), max(shield * 0.9, head * 0.75)) * (1.0 - 0.85 * dry);
    float fade = (1.0 - smoothstep(1.9, 2.6, dd)) * b.w;
    // texture the system with the advected noise
    float t1 = tfbm(q, 11.0, 7, 0.6, uSeed + 62u);
    float dens = saturate(shape * (0.95 + t1 * 1.7 + fine * 1.2 + micro * 0.7) - 0.08) * fade;
    low = max(low * (1.0 - dry * fade * 0.7), dens);
    top = mix(top, 0.72, smoothstep(0.1, 0.6, dens));
    storm = max(storm, smoothstep(0.65, 0.95, dens) * bandF * 0.65 * uCloudC.w);
    high = max(high, saturate(shield * (0.4 + t1 * 1.2) * fade) * 0.5);
    // open-cell speckle in the cold air behind the front: broken, soft-rimmed cells fading smoothly out
    float cold = smoothstep(0.35, 0.9, rho) * (1.0 - smoothstep(1.2, 1.9, rho)) * (1.0 - smoothstep(-0.5, 0.1, m.x)) * (1.0 - bandF);
    cold = saturate(cold * fade + (fine * 0.5 + micro * 0.35) * min(cold * 4.0, 1.0));
    if (cold > 0.001) {
      vec3 oq = normalize(mix(p, q, 0.3) + 0.012 * twarp(p, 36.0, 3, uSeed + 65u + uint(i)) + 0.004 * twarp(p, 120.0, 2, uSeed + 66u));
      Voro oc = voronoiSphere(oq, 118.0, uSeed + 63u, 1.0);
      float rim = (1.0 - smoothstep(-0.001, 0.0048, oc.border + micro * 0.004 + fine * 0.0015)) * (1.0 - smoothstep(0.3, 0.9, uFootprint * gFootScale * 118.0));
      float clump = billows(oq * 150.0 + fine * 2.0, uSeed + 67u);
      float cells = saturate(rim * 0.55 + clump * 0.75 - 0.35) * smoothstep(-0.06, 0.16, fine * 0.8 + micro * 0.6 + (oc.id - 0.5) * 0.12);
      low = max(low, cells * cold * 0.7);
    }
  }
  // ---------------- tropical cyclones
  for (int i = 0; i < uTcCount; i++) {
    vec4 a = uTcA[i], b = uTcB[i];
    float r = angleBetween(p, a.xyz) / a.w;
    if (r > 2.4) continue;
    vec3 e, n; tangentFrame(a.xyz, e, n);
    vec2 m = vec2(dot(p - a.xyz, e), dot(p - a.xyz, n)) / a.w;
    float th = atan(m.y, m.x) * b.y;
    float n1 = tfbm(q, 26.0, 6, 0.62, uSeed + 71u + uint(i));
    vec3 swirlOfs = vec3(cos(th), sin(th), 0.0) * 0.014;      // periodic in the angle: no seam
    float n2 = tfbm(p + swirlOfs, 17.0, 5, 0.55, uSeed + 72u + uint(i));
    float rw = r * (1.0 + n2 * 0.35);
    float eyeR = b.x * b.w;
    float eye = smoothstep(eyeR * 0.65, eyeR * 1.35, r + n1 * 0.035 + n2 * 0.02);
    float cdo = 1.0 - smoothstep(0.32, 0.62, rw + n1 * 0.18);
    float wall = gaus(r - eyeR * 1.7, eyeR * 0.8);
    float ph = th + log(max(r, 0.02)) * 3.2;
    float arms = pow(saturate(0.5 + 0.5 * cos(2.0 * ph + n2 * 4.0)), 2.0) + 0.6 * pow(saturate(0.5 + 0.5 * cos(5.0 * ph + n1 * 6.0)), 3.0);
    float bands = saturate(arms) * smoothstep(0.32, 0.55, rw) * (1.0 - smoothstep(0.75, 1.45, rw));
    float n3 = tfbm(p + swirlOfs * 1.7, 70.0, 4, 0.65, uSeed + 73u + uint(i));
    float dens = saturate(max(cdo * (0.88 + n1 * 0.6 + n3 * 0.35), max(bands * (0.85 + n1 * 1.5 + n3 * 0.8), wall * (0.9 + n3 * 0.5)))) * eye * b.w;
    float clearRing = gaus(r - 1.55, 0.35) * 0.65 * b.w;
    low = max(low * (1.0 - clearRing), dens);
    float eyeCloud = (1.0 - eye) * saturate(0.1 + n1 * 0.5);
    low = mix(low, eyeCloud, (1.0 - eye) * step(r, eyeR * 1.5) * b.w);
    // upper outflow spiralling the opposite way
    float po = -th * 1.0 + log(max(r, 0.05)) * 4.0;
    float outflow = pow(saturate(0.5 + 0.5 * cos(3.0 * po + n2 * 5.0)), 3.0) * smoothstep(0.55, 0.9, r) * (1.0 - smoothstep(1.2, 2.2, r));
    high = max(high, (outflow * saturate(0.6 + n1 * 2.0) * 0.55 + cdo * 0.25) * b.w * eye);
    storm = max(storm, saturate(wall * 1.1 + cdo * 0.6 + bands * 0.5) * b.w * uCloudC.w);
    top = mix(top, 1.0, saturate(dens * 1.2) * eye);
  }
  // ---------------- cirrus: long wispy streaks along the jets and out of the tropics
  if (uCloudB.z > 0.0) {
    vec3 sq0 = q + 0.05 * twarp(q, 4.0, 3, uSeed + 81u);
    vec3 aniso = vec3(sq0.x, sq0.y * (3.0 + 3.0 * uCloudB.w), sq0.z);
    float stretch = 3.0 + 3.0 * uCloudB.w;
    float w1 = tfbmA(aniso, 3.3, stretch, 7, 0.6, uSeed + 82u);
    float w2 = tfbmA(aniso * vec3(1.0, 1.5, 1.0), 12.0, stretch * 1.5, 5, 0.62, uSeed + 83u);
    float jet = gaus(abs(lat) - 45.0 - 14.0 * tfbm(p, 2.4, 3, 0.5, uSeed + 84u), 14.0) + tropicalBelt * 0.4 + 0.2;
    float mask = smoothstep(-0.04, 0.22, tfbm(q, 2.6, 4, 0.55, uSeed + 85u) + (jet - 0.55) * 0.22);
    float ci = saturate((w1 * 1.6 + w2 * 0.9 + 0.1) * 1.15) * mask * saturate(jet) * uCloudB.z;
    high = max(high, ci * 0.75 * uWeather.y);
  }
  // ---------------- zonal banding (optional, fast rotators)
  if (uCloudC.z > 0.0) {
    float bnd = sin(lat * 0.21 + 6.0 * tfbm(vec3(q.x, q.y * 3.0, q.z), 2.0, 4, 0.55, uSeed + 91u));
    low = saturate(mix(low, low * smoothstep(-0.6, 0.7, bnd) + smoothstep(0.55, 1.0, bnd) * 0.35, uCloudC.z));
  }
  o.low = low; o.high = high; o.storm = storm; o.top = top;
}
`;

  const DUST = `
void clouds(vec3 p, CloudCtx c, inout CloudOut o) {
  vec3 q = c.q, east, north; tangentFrame(p, east, north);
  float lat = degrees(asin(clamp(p.y, -1.0, 1.0)));
  vec3 wind = east * (abs(lat) < 30.0 ? -1.0 : 1.0) + north * 0.25 * clamp(p.y * 5.0, -1.0, 1.0);
  // dust lofted from dry basins and carried downwind: back-trace to the sources
  float plume = 0.0, w = 0.0;
  vec3 r = q;
  for (int k = 0; k < 10; k++) {
    float arid = (1.0 - smoothstep(0.12, 0.45, texture(uHydroB, r).y));
    float gust = smoothstep(0.02, 0.2, tfbm(r, 11.0, 4, 0.6, uSeed + 101u));
    float src = arid * gust;
    float a = exp(-float(k) / 4.5);
    plume += src * a; w += a;
    r = normalize(r - wind * 0.018 + cross(r, gnoised(r * 7.0, uSeed + 102u).yzw) * 0.006);
  }
  plume /= w;
  vec3 aniso = vec3(q.x, q.y * 2.6, q.z);
  float streak = tfbmA(aniso, 6.0, 2.6, 7, 0.62, uSeed + 103u), fine = tfbm(q, 30.0, 6, 0.65, uSeed + 104u);
  float storms = smoothstep(0.08, 0.24, tfbm(q, 3.0, 5, 0.58, uSeed + 105u) + (uCloudA.x - 0.35) * 0.35);
  float front = smoothstep(0.12, 0.3, tfbm(q, 6.5, 6, 0.6, uSeed + 106u)) * storms;
  float dust = saturate(plume * (1.0 + streak * 2.2 + fine) * 1.4 + front * (0.55 + fine * 1.2) * c.land + storms * 0.3);
  dust *= smoothstep(0.0, 0.5, uCloudA.x) * (0.6 + uCloudA.x);
  float haze = saturate(uCloudA.x * 0.35 + streak * 0.5 + storms * 0.35);
  float thin = saturate(tfbmA(aniso, 3.0, 2.6, 6, 0.6, uSeed + 107u) * 1.4 + 0.05) * uCloudB.z;
  o.low = saturate(dust * 0.85);
  o.high = saturate(haze * 0.45 + thin * 0.35);
  o.storm = saturate(front * 0.35) * uCloudC.w;
  o.top = 0.35 + 0.3 * front;
}
`;

  const ASH = `
uniform int uVolcanoStart, uVolcanoCount;
void clouds(vec3 p, CloudCtx c, inout CloudOut o) {
  vec3 q = c.q, east, north; tangentFrame(p, east, north);
  float lat = degrees(asin(clamp(p.y, -1.0, 1.0)));
  vec3 aniso = vec3(q.x, q.y * 2.2, q.z);
  float big = tfbm(q, 2.4, 5, 0.56, uSeed + 111u), mid = tfbmA(aniso, 6.0, 2.2, 7, 0.6, uSeed + 112u), fine = tfbm(q, 28.0, 6, 0.65, uSeed + 113u);
  float tex = 0.5 + big * 0.9 + mid * 0.9 + fine * 0.45;
  float low = saturate((tex - (1.0 - uCloudA.x * 0.9)) / 0.5) * 0.75;
  float high = saturate(mid * 1.2 + 0.25) * uCloudB.z * 0.6;
  float storm = 0.0, top = 0.3;
  // eruption plumes trailing downwind of volcanoes
  for (int i = 0; i < uVolcanoCount; i++) {
    int k = uVolcanoStart + i * 2;
    vec4 a = texelFetch(uLists, ivec2(k & 255, k >> 8), 0);
    float h = fract(a.x * 53.1 + a.y * 17.7 + a.z * 29.3);
    if (h > 0.22) continue;
    vec3 ce, cn; tangentFrame(a.xyz, ce, cn);
    vec3 dirW = normalize(ce * (abs(a.y) < 0.5 ? -1.0 : 1.0) + cn * (h - 0.11) * 4.0);
    vec3 dv = p + (q - p) * 0.25 - a.xyz;
    float along = dot(dv, dirW), across = dot(dv, cross(a.xyz, dirW));
    float len = 0.12 + h * 1.4;
    if (along < -0.015 || along > len * 1.2 || abs(across) > 0.12) continue;
    float wid = 0.006 + max(along, 0.0) * 0.22;
    float body = exp(-sq0(across / wid)) * smoothstep(-0.012, 0.006, along) * (1.0 - smoothstep(len * 0.4, len, along));
    float puff = saturate(body * (1.0 + fine * 2.2 + tfbm(q, 70.0, 4, 0.65, uSeed + 114u) * 1.2));
    low = max(low, puff);
    top = max(top, puff * (1.0 - smoothstep(0.0, len * 0.5, along)));
    storm = max(storm, puff * (1.0 - smoothstep(0.0, 0.06, along)) * uCloudC.w);
  }
  o.low = low; o.high = high; o.storm = storm; o.top = top;
}
`;

  const SPORE = `
void clouds(vec3 p, CloudCtx c, inout CloudOut o) {
  vec3 q = c.q;
  float big = tfbm(q, 2.6, 5, 0.56, uSeed + 121u), fine = tfbm(q, 24.0, 6, 0.66, uSeed + 122u);
  // blooms: swirling patches released over vegetated ground
  float bloom = smoothstep(0.02, 0.22, big + (c.moisture - 0.5) * 0.25 * c.land + (uCloudA.x - 0.5) * 0.45);
  vec3 sq1 = normalize(q + 0.03 * twarp(q, 11.0, 4, uSeed + 123u));
  float fila = 1.0 - abs(tfbm(sq1, 9.0, 6, 0.62, uSeed + 124u)) * 3.2;
  float low = saturate(bloom * (0.35 + saturate(fila) * 0.5 + fine * 1.1));
  float speck = cumulusField(sq1, 60.0, 0.2 + 0.3 * bloom, uSeed + 125u);
  low = saturate(low + speck * bloom * bloom * 0.3);
  o.low = low;
  o.high = saturate(uCloudA.x * 0.35 + big * 0.6 + tfbmA(vec3(q.x, q.y * 3.0, q.z), 4.0, 3.0, 6, 0.6, uSeed + 126u) * 0.8) * uCloudB.z;
  o.storm = 0.0; o.top = 0.35;
}
`;

  const METHANE = `
void clouds(vec3 p, CloudCtx c, inout CloudOut o) {
  vec3 q = c.q;
  float lat = degrees(asin(clamp(p.y, -1.0, 1.0)));
  vec3 aniso = vec3(q.x, q.y * 4.0, q.z);
  float big = tfbm(q, 2.8, 5, 0.56, uSeed + 131u), fine = tfbm(q, 26.0, 6, 0.65, uSeed + 132u), st = tfbmA(aniso, 3.5, 4.0, 6, 0.6, uSeed + 133u);
  // sparse convective methane clouds near the summer pole and in mid-latitude streaks
  float zone = smoothstep(52.0, 72.0, lat) + 0.55 * gaus(abs(lat) - 42.0, 9.0);
  float conv = smoothstep(0.1, 0.28, big + tfbm(q, 9.0, 5, 0.6, uSeed + 134u) * 0.8 + (uCloudA.x - 0.5) * 0.5) * zone;
  o.low = saturate(conv * (0.8 + fine * 1.4));
  // global detached haze layer with faint banding and a polar hood
  float hood = smoothstep(55.0, 78.0, abs(lat) + st * 20.0);
  o.high = saturate((0.45 + st * 0.35 + 0.12 * sin(lat * 0.12 + st * 3.0) + hood * 0.35) * uCloudB.z);
  o.storm = conv * 0.15 * uCloudC.w; o.top = 0.4 + 0.3 * conv;
}
`;

  const OVERCAST = `
void clouds(vec3 p, CloudCtx c, inout CloudOut o) {
  vec3 q = c.q;
  float lat = asin(clamp(p.y, -1.0, 1.0));
  // super-rotating deck: dark sideways Y, spiral polar vortices, sheared filaments
  vec3 pole = vec3(0.0, p.y >= 0.0 ? 1.0 : -1.0, 0.0);
  float pr = angleBetween(p, pole);
  float swirl = (p.y >= 0.0 ? 1.0 : -1.0) * 2.8 * exp(-pr * 2.2) * (1.0 - smoothstep(0.7, 1.35, pr));
  vec3 s = rotAround(q, vec3(0.0, 1.0, 0.0), lat * lat * 1.7 + swirl);
  vec3 aniso = vec3(s.x, s.y * 3.2, s.z);
  float big = tfbmA(aniso, 1.7, 3.2, 6, 0.55, uSeed + 141u), mid = tfbmA(aniso, 5.0, 3.2, 7, 0.58, uSeed + 142u), fine = tfbm(s, 24.0, 6, 0.62, uSeed + 143u);
  float lon = atan(p.x, p.z);
  // sideways "Y": two arms leaving a dark equatorial stem toward higher latitudes
  float yy = abs(lat) - 0.52 * (1.0 - cos(lon + 1.3)) * 0.75;
  float yshape = gaus(yy + 0.18 * big + 0.05 * mid, 0.15) * smoothstep(-0.6, 0.6, cos(lon + 0.4));
  float bands = sin(lat * 13.0 + big * 7.0 + mid * 2.0) * 0.5;
  float v = 0.82 + big * 0.3 + mid * 0.22 + fine * 0.07 + bands * 0.05 - yshape * 0.3;
  v -= 0.12 * gaus(pr - 0.32 - 0.05 * mid, 0.06);
  o.low = saturate(v) * saturate(uCloudA.x * 1.1);
  o.high = saturate(0.45 + mid * 0.9 + bands * 0.3) * uCloudB.z;
  o.storm = smoothstep(0.17, 0.3, fine + mid * 0.5) * 0.3 * uCloudC.w;
  o.top = saturate(0.65 + big * 0.3);
}
`;

  const BANDS = `
void clouds(vec3 p, CloudCtx c, inout CloudOut o) {
  vec3 q = c.q;
  float lat = asin(clamp(p.y, -1.0, 1.0));
  vec3 aniso = vec3(q.x, q.y * 3.5, q.z);
  float big = tfbmA(aniso, 2.0, 3.5, 6, 0.56, uSeed + 151u), mid = tfbmA(aniso, 7.0, 3.5, 7, 0.6, uSeed + 152u), fine = tfbm(q, 30.0, 6, 0.65, uSeed + 153u);
  float b = sin(lat * 15.0 + big * 5.0) * 0.6 + sin(lat * 31.0 + mid * 6.0) * 0.4;
  float cover = saturate((b * 0.5 + big * 0.8 + mid * 0.6 + (uCloudA.x - 0.5) * 1.4 + 0.25) * 1.1);
  float low = saturate(cover * (0.85 + fine * 0.9));
  for (int i = 0; i < uTcCount; i++) {
    vec4 a = uTcA[i], bb = uTcB[i];
    float r = angleBetween(p, a.xyz) / (a.w * 0.8);
    if (r > 1.6) continue;
    float oval = exp(-r * r * 2.0);
    low = saturate(mix(low, 0.9 * (0.6 + 0.8 * tfbm(q, 40.0, 4, 0.6, uSeed + 154u) + 0.4 * sin(r * 14.0)), oval));
  }
  o.low = low; o.high = saturate(mid * 1.2 + 0.15) * uCloudB.z; o.storm = smoothstep(0.7, 0.95, low) * 0.3 * uCloudC.w; o.top = 0.4 + 0.4 * saturate(b);
}
`;

  const MAIN = `
void main() {
  vec3 p = cubeDir(uFace, BAKE_PIXEL / uFaceSize);
  CloudCtx c;
  c.p = p; c.lat = p.y; c.footprint = uFootprint;
  c.q = flowWarp(p);
  // band-limit through the flow warp: where vortices shear the lookup, fade detail the texels cannot hold
  float texel = max(length(dFdx(p)), length(dFdy(p)));
  gFootScale = clamp(max(length(dFdx(c.q)), length(dFdy(c.q))) / max(texel, 1e-7) * 0.85, 1.0, 5.0);
  vec3 pw = normalize(p + 0.035 * twarp(p, 7.0, 4, uSeed + 5u) + 0.01 * twarp(p, 30.0, 3, uSeed + 6u));
  c.h = cubeBicubic(uBaseSurf, pw, uHydroSize).r;
  c.land = uOceanOn > 0.5 ? smoothstep(-0.06, 0.04, c.h + 0.05 * tfbm(p, 38.0, 4, 0.6, uSeed + 7u)) : 1.0;
  vec4 hb = texture(uHydroB, pw);
  c.temperature = hb.x; c.moisture = hb.y;
  CloudOut o; o.low = 0.0; o.high = 0.0; o.storm = 0.0; o.top = 0.0;
  if (uCloudA.x > 0.0) clouds(p, c, o);
#ifndef CLOUD_WATER
  o.low *= uWeather.x; o.high *= uWeather.y;
#endif
  o.low *= uCloudA.y; o.high *= min(uCloudA.y, 1.5);
  systemsClouds(p, c, o);
  featuresClouds(o, c);
  // invisible traces of cover are cut to zero: the renderer skips clear sky, so they would only cost frame time
  o.low = max(o.low - 0.03, 0.0) / 0.97;
  oCloud = clamp(vec4(o.low, o.high, o.storm, o.top), 0.0, 1.0);
  oTint = clamp(gTint, 0.0, 1.0);
}
`;

  const CLEAR = `
void clouds(vec3 p, CloudCtx c, inout CloudOut o) {}
`;

  const BODIES = { water: WATER, dust: DUST, ash: ASH, spore: SPORE, methane: METHANE, overcast: OVERCAST, bands: BANDS, clear: CLEAR };

  T.cloudSource = function (spec, featureCode) {
    const style = STYLES.includes(spec.clouds.style) ? spec.clouds.style : 'water';
    let body = BODIES[style];
    if (style === 'ash') body = 'float sq0(float x) { return x * x; }\n' + body;
    return { source: HEAD + body + T.cloudSystemSource(spec) + featureCode + MAIN, defines: { [`CLOUD_${style.toUpperCase()}`]: true } };
  };

  T.cloudUniforms = function (spec, layout) {
    const c = spec.clouds, s = T.cloudStorms(spec, layout);
    const flow = FLOW[c.style] || FLOW.water;
    for (let i = 0; i < s.cycCount; i++) s.cycB[i * 4 + 3] *= flow[0];
    return Object.assign(T.cloudSystemUniforms(spec, layout), {
      uWeather: [c.weather ?? 1, c.veil ?? 1],
      uCorners: 8,
      uSeed: (spec.noiseSeed ^ 0x2c10d) >>> 0,
      uOceanOn: spec.ocean.enabled ? 1 : 0,
      uTidal: spec.display.tidallyLocked ? 1 : 0,
      uSubstellar: [1, 0, 0],
      uCycA: s.cycA, uCycB: s.cycB, uCycCount: s.cycCount,
      uTcA: s.tcA, uTcB: s.tcB, uTcCount: s.tcCount,
      uCloudA: [c.coverage, c.density, c.itcz, c.subtropics],
      uCloudB: [c.stratocumulus, c.cumulus, c.cirrus, c.streaks],
      uCloudC: [c.turbulence * flow[1], c.orography, c.banding, c.storminess],
      uVolcanoStart: layout ? layout.starts.volcano : 0, uVolcanoCount: layout ? layout.counts.volcano : 0,
    });
  };
})();
