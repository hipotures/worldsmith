// Surface stage: climate-driven materials.  Writes albedo+roughness, material masks, emissive and night lights.
// Also builds the settlement network (cities, corridors) that feeds night lights and urban land cover.
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen.terrain = WS.gen.terrain || {};
  const T = WS.gen.terrain;
  const { v3, clamp } = WS.core.math;

  // ----------------------------------------------------------------------------------------- settlement network
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const angle2 = (a, b) => Math.acos(clamp(v3.dot(a, b), -1, 1));

  T.buildSettlements = function (spec, climate) {
    const civ = spec.surface.civilization;
    if (!(civ > 0)) return null;
    const H = climate.H, out = climate.out, elev = climate.elevation, sea = climate.seaLevel;
    const rng = WS.core.rng.create((spec.noiseSeed ^ 0xc1417) >>> 0);
    const dirOf = (f, i, j) => WS.core.math.cubeDir(f, (i + 0.5) / H, (j + 0.5) / H);
    const idx = (d) => { const q = WS.core.math.dirToCube(d); return q.face * H * H + clamp(Math.floor(q.t * H), 0, H - 1) * H + clamp(Math.floor(q.s * H), 0, H - 1); };
    const height = (c) => elev[c] + out.delta[c] - sea;
    const ocean = spec.ocean.enabled;
    const cands = [];
    for (let f = 0; f < 6; f++) for (let j = 1; j < H; j += 2) for (let i = 1; i < H; i += 2) {
      const c = f * H * H + j * H + i, h = height(c);
      if (ocean && h <= 0.0005) continue;
      const t = out.temperature[c], m = out.moisture[c], fl = out.flow[c];
      let s = smooth(-8, 9, t) * (1 - 0.6 * smooth(27, 36, t)) * (0.12 + m) * (1 - 0.85 * smooth(0.07, 0.3, h));
      let coast = false;
      for (const [di, dj] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
        const x = clamp(i + di, 0, H - 1), y = clamp(j + dj, 0, H - 1);
        if (ocean && height(f * H * H + y * H + x) < 0) { coast = true; break; }
      }
      if (coast) s *= 3.2;
      s *= 1 + 3.5 * smooth(0.3, 0.75, fl);
      if (s <= 0.01) continue;
      cands.push([c, s, f, i, j]);
    }
    if (!cands.length) return null;
    // weighted sampling without replacement (random keys), then spacing filter
    for (const c of cands) c.push(Math.pow(rng.next(), 1 / Math.pow(c[1], 1.4)));
    cands.sort((a, b) => b[5] - a[5]);
    const count = Math.round(50 + 340 * civ);
    const hubs = [];
    for (const c of cands) {
      if (hubs.length >= count) break;
      const d = dirOf(c[2], c[3], c[4]);
      const rank = hubs.length;
      const size = 1 / Math.pow(1 + rank * 0.085, 0.8);        // Zipf-like rank-size law
      const sep = 0.012 + 0.05 * size;
      let ok = true;
      for (const o of hubs) if (v3.dot(o.d, d) > Math.cos(sep)) { ok = false; break; }
      if (ok) hubs.push({ d: v3.normalize(v3.add(d, v3.scale(rng.unitVector(), 0.004))), size });
    }
    const A = [], B = [];
    const seg = (a, wa, b, wb) => { A.push(a[0], a[1], a[2], wa); B.push(b[0], b[1], b[2], wb); };
    const blob = (d, r) => seg(d, r, d, r);
    const landAt = (d) => !ocean || height(idx(d)) > 0;
    const near = (d, r) => v3.normalize(v3.add(d, v3.scale(rng.unitVector(), r)));
    for (const h of hubs) {
      const r = (0.004 + 0.019 * h.size) * (0.7 + 0.6 * civ);
      blob(h.d, r);
      // suburbs and satellite towns, thinning exponentially with distance
      const n = Math.round(5 + 40 * h.size * civ);
      for (let k = 0; k < n; k++) {
        const q = near(h.d, r * (0.5 - 1.5 * Math.log(Math.max(0.02, rng.next()))));
        if (landAt(q)) blob(q, rng.range(0.0014, 0.0045) * (0.65 + h.size));
      }
    }
    // rural settlement: many villages following the suitability field (coasts, valleys, fertile plains)
    const villages = Math.min(cands.length, Math.round(7500 * civ));
    for (let k = 0; k < villages; k++) {
      const c = cands[k];
      const q = near(dirOf(c[2], c[3], c[4]), 3 / H);
      if (landAt(q)) blob(q, rng.range(0.0011, 0.0028));
    }
    // corridors: relative-neighbourhood graph between nearby hubs, only over land, as meandering paths
    const roads = spec.surface.roads;
    if (roads > 0) {
      const path = (a, b, w, depth) => {
        const len = angle2(a, b);
        if (depth <= 0 || len < 0.012) {
          seg(a, w, b, w);
          return;
        }
        const m = near(v3.normalize(v3.add(a, b)), len * 0.17);
        const mm = landAt(m) ? m : v3.normalize(v3.add(a, b));
        path(a, mm, w, depth - 1); path(mm, b, w, depth - 1);
        if (rng.chance(0.3 * civ) && landAt(mm)) blob(mm, rng.range(0.0014, 0.0036));
      };
      for (let i = 0; i < hubs.length; i++) {
        const nb = [];
        for (let j = 0; j < hubs.length; j++) {
          if (i === j) continue;
          const c = v3.dot(hubs[i].d, hubs[j].d);
          if (c > Math.cos(0.22)) nb.push([j, Math.acos(Math.min(1, c))]);
        }
        nb.sort((a, b) => a[1] - b[1]);
        let made = 0;
        const links = i < hubs.length * 0.25 ? 3 : 1;
        for (const [j, dist] of nb) {
          if (made >= links) break;
          if (j < i && made > 0) continue;
          if (nb.some(([k, dk]) => k !== j && dk < dist && angle2(hubs[k].d, hubs[j].d) < dist)) continue;
          const a = hubs[i].d, b = hubs[j].d;
          let water = 0;
          for (let s = 1; s < 8; s++) if (!landAt(v3.normalize(v3.lerp(a, b, s / 8)))) water++;
          if (water > 1) continue;
          made++;
          path(a, b, 0.0011 + 0.0017 * Math.min(hubs[i].size, hubs[j].size) * roads, 4);
        }
      }
    }
    return { a: new Float32Array(A), b: new Float32Array(B), count: A.length / 4 };
  };

  // ======================================================================================================= GLSL
  const SURFACE = `
#include "cube"
#include "color"
#include "terra-surf"
#include "terra-helpers"
#include "terra-noise"
#include "terra-sample"
#include "terra-tile"
uniform int uFace; uniform float uFaceSize;
uniform BAKE_SAMPLER uHeight, uAux0, uAux1, uAux2, uAux3, uAux4, uRiver, uCiv;
uniform samplerCube uHydroB, uBaseSurf;
#ifdef TILED
uniform samplerCube uRiverFar;   // river raster of the reference bake, for lookups wider than the river window
#else
#define uRiverFar uRiver
#endif
uniform sampler2D uLists;
uniform float uHydroSize, uHeightScale, uOceanOn, uLapse, uTidal;
uniform vec3 uSubstellar;
uniform vec3 uPal[PAL_COUNT];
uniform vec4 uSurfA;   // vegetation, snow, snow temperature offset, sea ice
uniform vec4 uSurfB;   // rockiness, variation, reefs, sediment
uniform vec4 uSurfC;   // volcanic colour, crater contrast, lava glow, civilization
uniform vec4 uSurfD;   // urbanisation, roads, regolith, lava temperature
uniform vec3 uLightA, uLightB, uLightC;
uniform float uMetal, uDarkTerrain;
uniform float uFlow;   // spec.surface.flow: colour zones drawn through bent coordinates (0 = off)
layout(location = 0) out vec4 oAlbedo;
layout(location = 1) out vec4 oMaterial;
layout(location = 2) out vec4 oEmissive;
layout(location = 3) out vec4 oLights;
float sq(float x) { return x * x; }
float gaus1(float x) { return exp(-x * x); }
// smoothstep that is well defined for either edge order (a > b falls from 1 to 0)
float band(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }

// large-to-fine value variation, never flat, never obviously noisy
float grain(vec3 p, uint s) { return tfbm(p, 38.0, 6, 0.62, uSeed + s); }

vec3 bedrock(SurfCtx c, float arid, float warm) {
  vec3 p = c.p;
  vec3 w = p + 0.03 * twarp(p, 9.0, 3, uSeed + 1u);
  float a = tfbm(w, 4.2, 6, 0.55, uSeed + 2u), b = tfbm(w, 11.0, 5, 0.55, uSeed + 3u), d = tfbm(w, 7.0, 5, 0.55, uSeed + 4u);
  vec3 col = PAL_rock;
  col = mix(col, PAL_rockDark, band(0.0, 0.13, a));
  col = mix(col, PAL_rockLight, band(0.03, 0.16, -a) * 0.8);
  col = mix(col, PAL_limestone, band(0.05, 0.15, b) * 0.75);
  col = mix(col, PAL_basalt, band(0.1, 0.2, -b) * 0.65);
  col = mix(col, PAL_rockRed, band(0.01, 0.16, d) * (0.25 + 0.75 * arid * warm));
  return col;
}
// bare ground: soils in humid land; in dry land continent-scale lithology provinces shaped by relief and drainage
vec3 ground(SurfCtx c, float arid, float warm, vec3 rock) {
  vec3 p = c.p;
  vec3 w = normalize(p + 0.11 * twarp(p, 2.1, 4, uSeed + 11u) + 0.028 * twarp(p, 8.0, 4, uSeed + 12u));
  float prov = tfbm(w, 1.7, 5, 0.52, uSeed + 13u);
  float prov2 = tfbm(w, 2.6, 5, 0.55, uSeed + 14u);
  float prov3 = tfbm(w, 4.4, 6, 0.58, uSeed + 15u);
  float mid = tfbm(w, 15.0, 6, 0.6, uSeed + 16u);
  float fine = tfbm(p, 60.0, 5, 0.62, uSeed + 17u);
  float rel = c.h - c.hSmooth;                         // local relief against the regional level
  // humid soils
  vec3 soil = mix(PAL_soil, PAL_soilDark, band(-0.12, 0.2, prov2 + (1.0 - warm) * 0.1 + mid * 0.3));
  soil = mix(soil, PAL_laterite, band(18.0, 25.0, c.temperature) * band(0.45, 0.7, c.moisture) * band(-0.1, 0.15, prov3));
  soil = mix(soil, PAL_clay, band(0.1, 0.28, prov) * 0.35);
  // dry lands: sand sheets of several hues
  vec3 dry = mix(PAL_sandPale, PAL_sand, band(-0.14, 0.1, prov + mid * 0.3));
  dry = mix(dry, PAL_sandRed, band(0.0, 0.22, prov2 + mid * 0.22) * (0.35 + 0.65 * warm));
  dry = mix(dry, PAL_dust, band(0.04, 0.2, -prov - mid * 0.2) * 0.55);
  // uplands and ridges expose gravel plains and bedrock
  float upland = saturate(band(0.0, 0.05, rel) * 0.8 + band(0.06, 0.24, prov3 + mid * 0.35));
  vec3 reg = mix(PAL_gravel, rock, band(-0.08, 0.16, mid + prov2 * 0.4));
  dry = mix(dry, reg, upland * 0.85);
  // dark desert pavement and old lava fields: sparse, sharp-edged units
  float dark = band(0.15, 0.19, -prov2 + prov3 * 0.55 + mid * 0.28 + fine * 0.2);
  dry = mix(dry, PAL_rockDark * vec3(1.04, 0.92, 0.84), dark * 0.7);
  // wind-scoured dark basaltic country (Mars-like albedo features), smeared into streaks along the parallels
  if (uDarkTerrain > 0.0) {
    vec3 dw = normalize(w + 0.07 * twarp(w, 5.0, 4, uSeed + 5u));
    float f = tfbm(vec3(dw.x, dw.y * 1.5, dw.z), 1.7, 6, 0.6, uSeed + 145u) + 0.18 * mid
            + 0.09 * tfbm(vec3(p.x * 0.45, p.y * 2.4, p.z * 0.45), 17.0, 4, 0.6, uSeed + 146u) - band(0.0, 0.06, rel) * 0.06;
    float dk = band(0.2 - 0.36 * uDarkTerrain, 0.27 - 0.34 * uDarkTerrain, f);
    dry = mix(dry, mix(PAL_basalt, PAL_rockDark, band(-0.12, 0.14, prov3)), dk * 0.86);
  }
  // pale alluvium collects in hollows and along drainage
  float hollow = band(0.0, -0.035, rel);
  dry = mix(dry, PAL_sandPale * 1.05, hollow * 0.55);
  dry = mix(dry, PAL_riverDry, c.river.w * 0.4);
  // cold ground
  vec3 coldG = mix(PAL_gravel * 0.8, rock, band(-0.08, 0.14, mid + prov2 * 0.3));
  vec3 g = mix(soil, dry, arid);
  g = mix(g, coldG, band(4.0, -6.0, c.temperature) * (1.0 - arid * 0.45));
  // fine mottling and gentle value drift
  g *= 1.0 + (prov3 * 0.14 + mid * 0.16 + fine * 0.2 + grain(p, 19u) * 0.2) * uSurfB.y;
  // faint dendritic washes: the drainage texture that makes dry ground read as eroded from orbit
  if (arid > 0.05) {
    vec3 vw = p + 0.012 * twarp(p, 31.0, 4, uSeed + 8u);
    float v1 = 1.0 - saturate(abs(tfbm(vw, 46.0, 4, 0.62, uSeed + 9u)) * 6.5);
    float v2 = 1.0 - saturate(abs(tfbm(vw, 130.0, 3, 0.62, uSeed + 10u)) * 6.5);
    float washes = max(v1 * v1, v2 * v2 * 0.7) * band(-0.08, 0.1, prov3 - mid * 0.4);
    g = mix(g, mix(PAL_riverDry, PAL_gravel, band(-0.1, 0.1, prov2)) * 0.92, washes * arid * 0.45 * saturate(uSurfB.y));
  }
  return g;
}
// vegetation: biome colours blended from temperature and moisture, with forest / grassland mosaics
void vegetation(SurfCtx c, float M, out vec3 col, out float cover, out float forest) {
  vec3 p = c.p;
  vec3 w = p + 0.02 * twarp(p, 14.0, 4, uSeed + 21u);
  float nA = tfbm(w, 15.0, 6, 0.6, uSeed + 22u);
  float nB = tfbm(w, 48.0, 6, 0.62, uSeed + 23u);
  float nC = tfbm(p, 150.0, 5, 0.65, uSeed + 24u);
  float Mv = M + 0.07 * nA + 0.05 * nB;
  float Tv = c.temperature + 3.5 * tfbm(p, 8.0, 5, 0.55, uSeed + 25u) + 1.5 * nB;
  float growth = band(0.05, 0.36, Mv) * band(-8.0, 3.0, Tv);
  float woods = band(0.34, 0.62, Mv) * band(-2.0, 6.0, Tv);
  float trop = band(17.0, 23.0, Tv), boreal = band(8.5, 1.0, Tv), tundra = band(0.5, -5.0, Tv);
  float temper = saturate(1.0 - trop - boreal);
  vec3 open_ = mix(PAL_steppe, PAL_grass, band(0.24, 0.48, Mv));
  open_ = mix(open_, mix(PAL_grassDry, PAL_grass, band(0.35, 0.55, Mv)), band(0.1, -0.08, nA) * 0.7);
  vec3 sav = mix(PAL_savanna, PAL_grassDry, band(-0.08, 0.1, nB));
  sav = mix(sav, PAL_grass, band(0.4, 0.62, Mv));
  open_ = mix(open_, sav, trop);
  open_ = mix(open_, PAL_shrub, band(0.34, 0.16, Mv) * (1.0 - tundra));
  vec3 forestT = mix(PAL_forestDry, PAL_forest, band(0.42, 0.62, Mv + nA * 0.2));
  vec3 forestHot = mix(PAL_forestDry, PAL_forestTropical, band(0.42, 0.58, Mv));
  forestHot = mix(forestHot, PAL_rainforest, band(0.6, 0.76, Mv + nA * 0.15));
  vec3 wood = forestT * temper + forestHot * trop + PAL_boreal * boreal;
  wood /= max(temper + trop + boreal, 1e-3);
  float nD = tfbm(p, 420.0, 3, 0.65, uSeed + 26u);
  float mosaic = band(-0.24, 0.24, woods - 0.5 + nA * 0.85 + nB * 0.42 + nC * 0.25 + nD * 0.16);
  float canopy = tfbm(w, 8.0, 6, 0.6, uSeed + 27u);
  wood *= 1.0 + canopy * 0.55 * trop;
  wood = mix(wood, mix(PAL_forestTropical, PAL_forestDry, 0.45), band(0.05, 0.2, canopy + nC * 0.4) * trop * 0.6);
  wood = mix(wood, wood * vec3(1.25, 1.12, 0.8), band(0.02, 0.18, -canopy + nB * 0.5) * temper * 0.7);
  col = mix(open_, wood, mosaic);
  vec3 tund = mix(PAL_tundra, PAL_moss, band(-0.04, 0.12, nB + nA * 0.5));
  tund = mix(tund, PAL_scree * 0.85, band(0.08, 0.2, nA) * band(-4.0, -10.0, Tv));
  col = mix(col, tund, tundra * (1.0 - mosaic * band(-3.0, 1.0, Tv)));
  col *= 1.0 + (nB * 0.35 + nC * 0.4) * uSurfB.y;
  col *= 1.0 + vec3(0.06, 0.0, -0.05) * nA * 3.0 * uSurfB.y;
  forest = mosaic * woods;
  cover = saturate(growth * (1.0 + nB * 0.9 + nC * 0.5));
}

void main() {
  vec2 st = BAKE_PIXEL / uFaceSize;
  vec3 p = cubeDir(uFace, st);
  SurfCtx c;
  c.p = p; c.lat = p.y; c.footprint = uFootprint;
  float e = 1.0 / uFaceSize;
  vec3 pl = cubeDir(uFace, st - vec2(e, 0.0)), pr = cubeDir(uFace, st + vec2(e, 0.0));
  vec3 pd = cubeDir(uFace, st - vec2(0.0, e)), pu = cubeDir(uFace, st + vec2(0.0, e));
  float h = BAKE_LOD(uHeight, uElevWin, p, 0.0).r;
  float hl = BAKE_LOD(uHeight, uElevWin, pl, 0.0).r, hr = BAKE_LOD(uHeight, uElevWin, pr, 0.0).r;
  float hd = BAKE_LOD(uHeight, uElevWin, pd, 0.0).r, hu = BAKE_LOD(uHeight, uElevWin, pu, 0.0).r;
  bool oceanOn = uOceanOn > 0.5;
  c.h = h;
  // anti-aliased shoreline: the fraction of this texel below sea level
  float seaCov = oceanOn ? saturate(0.5 - h / max(0.6 * length(vec2(hr - hl, hu - hd)), 2e-5)) : 0.0;
  c.ocean = seaCov > 0.5;
  float fl_ = oceanOn ? 0.0 : -100.0;
  float vl = max(hl, fl_), vr = max(hr, fl_), vd = max(hd, fl_), vu = max(hu, fl_), vc = max(h, fl_);
  vec3 a = pr - pl, b = pu - pd; a -= p * dot(a, p); b -= p * dot(b, p);
  float aa = dot(a, a), ab = dot(a, b), bb = dot(b, b), det = max(aa * bb - ab * ab, 1e-20);
  float gx = ((vr - vl) * bb - (vu - vd) * ab) / det, gy = ((vu - vd) * aa - (vr - vl) * ab) / det;
  c.grad = a * gx + b * gy;
  c.slope = length(c.grad) * uHeightScale;
  // curvature is measured over texels of the look size (the true texel below 6144)
  float ec = 1.0 / BAKE_LOOK;
#ifdef TILED
  float kl = BAKE_LOD(uHeight, uElevWin, cubeDir(uFace, st - vec2(ec, 0.0)), 0.0).r, kr = BAKE_LOD(uHeight, uElevWin, cubeDir(uFace, st + vec2(ec, 0.0)), 0.0).r;
  float kd = BAKE_LOD(uHeight, uElevWin, cubeDir(uFace, st - vec2(0.0, ec)), 0.0).r, ku = BAKE_LOD(uHeight, uElevWin, cubeDir(uFace, st + vec2(0.0, ec)), 0.0).r;
#else
  float kl = hl, kr = hr, kd = hd, ku = hu;
#endif
  float wide = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i == 0 ? -3.0 : (i == 1 ? 3.0 : 0.0), i == 2 ? -3.0 : (i == 3 ? 3.0 : 0.0));
    wide += BAKE_LOD(uHeight, uElevWin, cubeDir(uFace, st + o * ec), 0.0).r;
  }
  c.curv = clamp((kl + kr + kd + ku - 4.0 * h) * 60.0 + (wide * 0.25 - h) * 40.0, -1.0, 1.0);
  vec3 east, north; tangentFrame(p, east, north);
  vec3 down = -c.grad; float dl = length(down);
  c.aspect = dl > 1e-4 ? dot(down / dl, north) * clamp(p.y * 6.0, -1.0, 1.0) * smoothstep(0.02, 0.15, c.slope) : 0.0;
  if (uTidal > 0.5) c.aspect = dl > 1e-4 ? -dot(down / dl, normalize(uSubstellar - p * dot(p, uSubstellar) + 1e-5)) * smoothstep(0.02, 0.15, c.slope) : 0.0;
  // coarse fields
  vec4 bs = cubeBicubic(uBaseSurf, p, uHydroSize);
  c.hSmooth = bs.x;
  vec3 pc = normalize(p + 0.011 * twarp(p, 23.0, 4, uSeed + 31u) + 0.003 * twarp(p, 90.0, 3, uSeed + 32u));
  // a broad second warp bends the long straight biome fronts that wind-advected moisture would otherwise draw
  vec3 pm = normalize(pc + 0.11 * twarp(p, 4.5, 4, uSeed + 36u) + 0.028 * twarp(p, 15.0, 3, uSeed + 37u));
  vec4 hb = texture(uHydroB, pc);
  hb.y = texture(uHydroB, pm).y;
  float seaFloorT = oceanOn ? 0.0 : -10.0;
  c.temperature = hb.x + uLapse * (max(c.hSmooth, seaFloorT) - max(h, seaFloorT));
  // ragged ecotones: break up the coarse moisture field so biome borders are never smooth
  // near the forest threshold a finer ragged term turns sharp climate fronts into forest and savanna mosaics
  float front = saturate(1.0 - abs(hb.y - 0.45) * 2.4);
  c.moisture = saturate(hb.y + 0.03 * tfbm(p, 31.0, 4, 0.55, uSeed + 33u) + 0.16 * tfbm(pc, 8.5, 5, 0.58, uSeed + 35u) * (1.0 - abs(hb.y - 0.35))
                        + 0.42 * tfbm(pm, 23.0, 5, 0.62, uSeed + 38u) * front);
  c.flow = hb.z; c.playa = hb.w;
  c.river = BAKE_LOD(uRiver, uRiverWin, riverWarp(p, uSeed), 0.0);
  c.civ = BAKE_LOD(uCiv, uCivWin, normalize(p + 0.0035 * twarp(p, 160.0, 3, uSeed + 34u)), 0.0).rg;
  c.coast = oceanOn ? saturate(1.0 - abs(c.hSmooth) * 28.0) : 0.0;
  {
    float lat = abs(asin(clamp(p.y, -1.0, 1.0)));
    float u = mix(mix(-1.0, 1.0, smoothstep(0.42, 0.62, lat)), -0.7, smoothstep(0.95, 1.15, lat));
    c.wind = normalize(east * u + north * mix(-0.45, 0.3, smoothstep(0.42, 0.62, lat)) * clamp(p.y * 6.0, -1.0, 1.0));
  }
  vec4 x0 = BAKE_LOD(uAux0, uElevWin, p, 0.0), x1 = BAKE_LOD(uAux1, uElevWin, p, 0.0), x2 = BAKE_LOD(uAux2, uElevWin, p, 0.0);
  vec4 x3 = BAKE_LOD(uAux3, uElevWin, p, 0.0), x4 = BAKE_LOD(uAux4, uElevWin, p, 0.0);
  c.t.h = h; c.t.mountain = x0.x; c.t.volcanic = x0.y; c.t.ejecta = x0.z; c.t.plains = x0.w;
  c.t.sand = x1.x; c.t.dune = x1.y; c.t.strata = x1.z; c.t.ice = x1.w;
  c.t.heat = x2.x; c.t.water = x2.y; c.t.depth = x2.z; c.t.salt = x2.w;
  c.t.reef = x3.x; c.t.lineae = x3.y; c.t.ridge = x3.z; c.t.canyon = x3.w;
  c.t.custom = x4;

  Surface s;
  s.albedo = vec3(0.2); s.roughness = 0.85; s.water = 0.0; s.ice = 0.0; s.metal = 0.0; s.mask = 0.0;
  s.emissive = vec3(0.0); s.lights = vec3(0.0); s.lightPhase = 0.0;

  float warm = band(6.0, 24.0, c.temperature);
  float riverWet = c.river.w * band(0.05, 0.25, c.moisture + c.river.z * 0.4);
  float M = saturate(c.moisture + riverWet * 0.22 + c.river.y * 0.08 - c.t.ridge * 0.05 + 0.025);
  float arid = band(0.42, 0.12, M);
  float variation = uSurfB.y;

  Surface sea = s;
  if (seaCov > 0.001) {
    // ------------------------------------------------------------------ sea floor seen through the water
    float depth = max(-h, 0.0004);
    float n = tfbm(p, 40.0, 6, 0.6, uSeed + 41u);
    float n2 = tfbm(p, 12.0, 5, 0.55, uSeed + 42u);
    float tropical = band(18.0, 25.0, c.temperature);
    float patch1 = tfbm(p, 21.0, 5, 0.58, uSeed + 47u);
    vec3 coolShelf = mix(PAL_seabedDeep * 1.8, PAL_soilDark * 0.85, band(-0.05, 0.12, n2));
    // tropical shelves: mostly seagrass and rubble, with pale sand banks in places
    vec3 warmShelf = mix(PAL_reef * 0.45, PAL_seabedShallow * 0.5, band(-0.08, 0.14, n2 + n * 0.5));
    warmShelf = mix(warmShelf, PAL_carbonate * 0.8, band(0.08, 0.2, patch1) * band(0.016, 0.006, depth));
    vec3 shallow = mix(coolShelf, warmShelf, tropical);
    // bright sand only in patches right at the shore (an unbroken pale fringe reads as an outline when magnified)
    float sandy = band(-0.1, 0.12, patch1 + n * 0.4);
    shallow = mix(shallow, mix(PAL_seabedShallow * 0.5, PAL_seabedShallow * 0.76, tropical), band(0.0022, 0.0006, depth) * (0.35 + 0.65 * sandy));
    vec3 floorC = mix(shallow, PAL_seabedDeep, band(0.008, 0.07, depth + n * 0.02));
    // sediment plumes: river mouths and muddy coasts, smeared along the shore
    vec3 sw = normalize(p + 0.02 * twarp(p, 18.0, 4, uSeed + 43u) + c.wind * 0.006);
    float mouth = textureLod(uRiverFar, riverWarp(sw, uSeed), 2.0).w + textureLod(uRiverFar, sw, 0.0).w * 0.5;
    float plume = saturate((mouth * 1.8 - 0.15) * band(0.05, 0.002, depth) + band(0.006, 0.0, depth) * band(0.35, 0.8, c.moisture) * 0.35);
    plume *= saturate(0.6 + 2.5 * tfbm(sw, 60.0, 5, 0.6, uSeed + 44u)) * uSurfB.w;
#ifdef S_GEOLOGY
    {
      vec3 pg = normalize(p + 0.006 * twarp(p, 55.0, 3, uSeed + 391u) + c.wind * 0.004);
      float mud = textureLod(uGeoA, pg, 0.0).y;
      float turb = saturate((mud - 0.12) * 1.5) * band(0.09, 0.004, depth) * saturate(0.75 + 2.2 * tfbm(pg + c.wind * 0.02, 70.0, 5, 0.6, uSeed + 392u)) * uSurfB.w;
      plume = max(plume * 0.7, turb);
    }
#endif
    floorC = mix(floorC, PAL_sediment, saturate(plume));
    // coral reefs and lagoon sands
    float reef = c.t.reef * uSurfB.z;
    if (reef > 0.0) {
      float patches = band(-0.02, 0.14, tfbm(p, 150.0, 5, 0.65, uSeed + 45u) + n);
      vec3 reefC = mix(PAL_carbonate * 1.05, PAL_reef, patches);
      floorC = mix(floorC, reefC, saturate(reef * 1.5));
    }
    sea.albedo = floorC * (1.0 + grain(p, 46u) * 0.25);
    sea.roughness = 0.06;
    sea.water = 1.0;
    sea.mask = saturate(plume * 0.9);
  }
  if (seaCov < 0.999) {
    // ----------------------------------------------------------------------------------------------- land
#ifdef S_GEOLOGY
    float forest = 0.0, cover = 0.0, rockMask = 0.0;
    vec3 rock = PAL_rock;
    geologyLand(s, c, M, arid, forest, cover, rockMask);
#else
    vec3 rock = bedrock(c, arid, warm);
    vec3 gnd = ground(c, arid, warm, rock);
    // regolith worlds: grey soils with mare / highland units
    if (uSurfD.z > 0.0) {
      float r1 = tfbm(g_q(p), 2.8, 6, 0.55, uSeed + 51u);
      float r2 = tfbm(g_q(p), 9.0, 6, 0.58, uSeed + 54u);
      vec3 rego = mix(PAL_regolith, PAL_highland, band(-0.2, 0.2, r1 + r2 * 0.35 + (c.h - c.hSmooth) * 3.0));
      rego *= 1.0 + (r2 * 0.12 + tfbm(p, 28.0, 7, 0.62, uSeed + 52u) * 0.22 + grain(p, 53u) * 0.22) * variation;
      rego = mix(rego, rego * vec3(1.05, 0.99, 0.93), band(-0.05, 0.2, tfbm(g_q(p), 3.7, 4, 0.5, uSeed + 55u)));
      gnd = mix(gnd, rego, uSurfD.z);
      rock = mix(rock, rego * 0.85, uSurfD.z);
    }
    s.albedo = gnd;
    s.roughness = mix(0.82, 0.92, arid);
    // vegetation cover
    float forest = 0.0, cover = 0.0;
#ifdef S_VEGETATION
    {
      vec3 veg; vegetation(c, M, veg, cover, forest);
      float rockyBare = saturate(band(0.16, 0.42, c.slope * (1.0 + 0.6 * (c.t.ridge - 0.5))) + c.t.mountain * band(2.0, -6.0, c.temperature));
      cover *= uSurfA.x * (1.0 - rockyBare * 0.85) * (1.0 - saturate(c.t.sand * 1.3)) * (1.0 - c.t.salt) * (1.0 - c.t.volcanic * band(0.3, 0.8, c.t.heat + 0.5));
      cover *= 1.0 - c.t.canyon * arid * 0.6;
      cover = saturate(cover * 1.25);
      s.albedo = mix(s.albedo, veg, cover);
      s.mask = cover;
      s.roughness = mix(s.roughness, 0.78, cover);
      // riparian ribbons along rivers in dry country, wetlands on flat wet ground
      float ribbon = c.river.w * arid * band(0.2, 0.6, c.river.z + c.river.y) * band(2.0, 12.0, c.temperature) * uSurfA.x;
      s.albedo = mix(s.albedo, mix(PAL_forestDry, PAL_crop, 0.5), saturate(ribbon * 1.6) * (1.0 - rockyBare));
      float wet = band(0.62, 0.8, M + 0.12 * tfbm(p, 25.0, 5, 0.6, uSeed + 54u)) * band(0.05, 0.01, c.slope) * band(0.025, 0.004, h) * band(0.0, 8.0, c.temperature);
      wet = max(wet, c.river.w * band(0.5, 0.75, M) * band(0.03, 0.006, c.slope));
      vec3 marsh = mix(PAL_wetland, PAL_lakeBed * 1.6, band(0.05, 0.16, tfbm(p, 120.0, 5, 0.65, uSeed + 55u)));
      s.albedo = mix(s.albedo, marsh, saturate(wet * uSurfA.x * 0.85));
    }
#endif
    // bare rock on steep ground and ridges, scree below
    float rn = tfbm(p, 90.0, 5, 0.6, uSeed + 61u);
    float steep = c.slope * (1.0 + 0.8 * (c.t.ridge - 0.5)) + rn * 0.08 - c.curv * 0.04;
    float rockMask = saturate(band(0.13, 0.36, steep * uSurfB.x) + c.t.mountain * band(0.45, 0.85, c.t.ridge) * 0.7 * uSurfB.x);
    rockMask *= 1.0 - forest * 0.5 * band(0.45, 0.2, steep);
    // high country: crests, steep flanks and thin soils turn brown-grey, valley floors keep their cover.
    // This ridge-and-valley contrast is what makes mountain ranges read from orbit.
    float relief = (c.t.ridge - 0.5) - c.curv * 0.3 + rn * 0.25 + (c.slope - 0.08) * 0.9;
    // warm, wet ranges stay forested much higher up
    float lush = band(0.45, 0.75, M) * band(6.0, 18.0, c.temperature) * uSurfA.x;
    // ... and show little bare rock: only the steepest faces break through the canopy (no pale blobs in forests)
    rockMask *= 1.0 - saturate(lush * 0.8 + forest * 0.3) * band(0.75, 0.35, steep);
    float high = band(0.12, 0.34, h + relief * 0.3 - lush * 0.16) * (1.0 - c.t.sand) * (1.0 - c.t.salt) * (1.0 - lush * 0.45);
    vec3 highC = mix(mix(PAL_tundra, rock, 0.55), mix(PAL_scree, PAL_soil, 0.35), band(0.05, 0.4, relief));
    highC *= (0.84 + relief * 0.22 * variation);
    highC = mix(highC, highC * vec3(1.05, 0.97, 0.88), band(-0.05, 0.15, tfbm(p, 34.0, 4, 0.55, uSeed + 140u)));
    highC = mix(highC, PAL_moss * 1.1, lush * 0.5);
    s.albedo = mix(s.albedo, highC, high * 0.72 * saturate(uSurfB.x));
    s.mask *= 1.0 - high * 0.6;
    // gully floors below the crests stay darker
    s.albedo *= 1.0 - c.t.mountain * band(0.45, 0.2, c.t.ridge) * 0.22 * variation;
    vec3 rockC = rock * (1.0 + (rn * 0.6 + (c.t.ridge - 0.5) * 0.35) * variation);
    rockC = mix(rockC, rockC * vec3(0.62, 0.66, 0.55), lush);       // damp, weathered, lichen and scrub covered
    s.albedo = mix(s.albedo, rockC, rockMask);
    float scree = band(0.1, 0.2, steep) * (1.0 - rockMask) * c.t.mountain;
    s.albedo = mix(s.albedo, PAL_scree * (0.85 + rn * 0.5), scree * 0.5);
    s.roughness = mix(s.roughness, 0.88, rockMask);
    s.mask *= 1.0 - rockMask;
    // canyon walls and mesas: coloured strata keyed to absolute height
    if (c.t.strata > 0.01) {
      float sh = h * 38.0 + tfbm(p, 28.0, 4, 0.55, uSeed + 62u) * 1.8 + tfbm(p, 130.0, 3, 0.6, uSeed + 63u) * 0.5;
      float bf = fract(sh); float bi = floor(sh);
      float r = hash1(ivec3(int(bi), 7, 11), uSeed + 64u);
      vec3 s0 = r < 0.25 ? PAL_strata1 : (r < 0.5 ? PAL_strata2 : (r < 0.75 ? PAL_strata3 : PAL_strata4));
      float r2 = hash1(ivec3(int(bi) + 1, 7, 11), uSeed + 64u);
      vec3 s1 = r2 < 0.25 ? PAL_strata1 : (r2 < 0.5 ? PAL_strata2 : (r2 < 0.75 ? PAL_strata3 : PAL_strata4));
      vec3 sc = mix(s0, s1, band(0.82, 1.0, bf)) * (0.9 + 0.25 * band(0.1, 0.5, bf));
      // where beds are thinner than a texel (steep cliffs) average them instead of aliasing
      float bedsPerTexel = length(c.grad) * 38.0 * uFootprint;
      sc = mix(sc, (PAL_strata1 + PAL_strata2 + PAL_strata3 + PAL_strata4) * 0.25, band(0.18, 0.65, bedsPerTexel));
      // on airless bodies the beds only modulate the regolith's own tone
      sc = mix(sc, rock * (0.55 + 1.5 * luma(sc)), uSurfD.z);
      float k = band(0.12, 0.75, c.t.strata) * band(0.75, 0.2, c.moisture * (1.0 - c.t.strata * 0.5));
      s.albedo = mix(s.albedo, mix(sc, sc * s.albedo / max(vec3(luma(s.albedo)), 1e-3), 0.35), k * 0.92);
      s.mask *= 1.0 - k;
    }
    // dry channels and wadis
    float wadi = c.river.x * (1.0 - c.t.water) * band(0.5, 0.2, c.moisture);
    s.albedo = mix(s.albedo, PAL_riverDry, wadi * 0.65 * (1.0 - uSurfD.z));
    s.albedo = mix(s.albedo, s.albedo * vec3(1.08, 1.02, 0.95) + PAL_riverDry * 0.08, c.t.canyon * arid * 0.5 * (1.0 - c.t.strata) * (1.0 - uSurfD.z));
#endif
    // dune fields: bright crests, darker interdune corridors
    if (c.t.sand > 0.01) {
      float tone = tfbm(g_q(p), 2.6, 6, 0.55, uSeed + 65u) + 0.3 * tfbm(p, 11.0, 4, 0.55, uSeed + 77u);
      vec3 dsand = mix(PAL_sand, PAL_sandRed, band(-0.08, 0.22, tone));
      dsand = mix(dsand, PAL_sandPale, band(0.02, 0.22, -tone) * 0.8);
#ifdef S_GEOLOGY
      dsand = mix(geoNat(PAL_sand, vec3(0.57, 0.345, 0.14)), geoNat(PAL_sandRed, vec3(0.40, 0.16, 0.062)), band(-0.08, 0.22, tone));
      dsand = mix(dsand, geoNat(PAL_sandPale, vec3(0.62, 0.47, 0.29)), band(0.02, 0.22, -tone) * 0.8);
#endif
      // seen from orbit a sand sea is nearly uniform: the crest contrast stays gentle and comes and goes
      float crest = mix(0.5, c.t.dune, 0.35 + 0.65 * band(-0.12, 0.2, tfbm(p, 7.0, 3, 0.5, uSeed + 78u)));
      vec3 duneC = mix(dsand * vec3(0.86, 0.81, 0.76), dsand * 1.09, crest);
      duneC *= 1.0 + grain(p, 66u) * 0.25;
      float k = saturate(c.t.sand * 1.5);
#ifdef S_GEOLOGY
      {
        // streamers of blown sand break up the margin; bare ground shows through thin sheets
        vec3 sw = normalize(p + 0.004 * twarp(p, 70.0, 3, uSeed + 393u));
        float streamer = geoStreak(sw, c.wind, 150.0, uSeed + 394u) + 0.6 * geoStreak(sw, c.wind, 380.0, uSeed + 395u);
        k = saturate(band(0.12, 0.85, c.t.sand * 1.25 + streamer * 0.55) * (1.0 - 0.8 * saturate(rockMask)));
      }
#endif
      s.albedo = mix(s.albedo, duneC, k);
      s.mask *= 1.0 - k;
      s.roughness = mix(s.roughness, 0.93, k);
    }
    // evaporites: blinding centres, dusty rims, polygonal cracking
    if (c.t.salt > 0.01) {
      Voro poly = voronoiSphere(normalize(p + 0.002 * twarp(p, 300.0, 2, uSeed + 67u)), 230.0, uSeed + 68u, 0.9);
      float crack = (1.0 - band(0.0002, 0.0007, poly.border)) * (1.0 - smoothstep(0.0008, 0.0025, uFootprint));
      vec3 saltC = mix(PAL_saltDirty, PAL_salt, band(0.35, 0.8, c.t.salt + tfbm(p, 50.0, 5, 0.6, uSeed + 69u)));
      saltC = mix(saltC, PAL_saltDirty * 0.85, crack * 0.6);
      saltC = mix(saltC, PAL_clay, band(0.0, 0.14, tfbm(p + 3.0, 33.0, 5, 0.55, uSeed + 70u)) * 0.5);
      s.albedo = mix(s.albedo, saltC, saturate(c.t.salt * 1.25));
      s.roughness = mix(s.roughness, 0.55, c.t.salt);
      s.mask *= 1.0 - c.t.salt;
    }
    // volcanic fields: dark basalt, ash blankets, oxidised cones, sulfur
    if (c.t.volcanic > 0.01) {
      float n = tfbm(p, 75.0, 6, 0.62, uSeed + 71u), n2 = tfbm(p, 22.0, 5, 0.55, uSeed + 72u);
      vec3 vc = mix(PAL_volcanicRock, PAL_ash, band(-0.02, 0.18, n2));
      vc = mix(vc, PAL_basalt, band(0.0, 0.14, n));
      vc = mix(vc, PAL_rockRed * 0.7, band(0.09, 0.18, n2 + n) * 0.6 * (1.0 - cover * 0.8));
      // living worlds reclaim old volcanic fields: only the youngest cores stay bare
      float k = saturate(c.t.volcanic * uSurfC.x * (0.85 + n)) * (1.0 - cover * 0.9 * (1.0 - band(0.75, 1.0, c.t.volcanic + n * 0.3)));
      s.albedo = mix(s.albedo, vc * (1.0 + n * 0.4), k);
      s.mask *= 1.0 - k * 0.8;
    }
    // airless bodies: dark maria, bright young ejecta and rays
    if (c.t.plains > 0.01 && uSurfD.z > 0.0) {
      float n = tfbm(p, 11.0, 6, 0.58, uSeed + 73u);
      vec3 mare = PAL_mare * (1.0 + n * 0.5 + grain(p, 74u) * 0.2);
      mare = mix(mare, PAL_mare * vec3(0.86, 0.92, 1.08), band(0.02, 0.12, tfbm(p, 5.0, 5, 0.55, uSeed + 75u)));
      mare = max(mare, s.albedo * 0.5);   // real maria reflect about half of the highlands, never ink black
      s.albedo = mix(s.albedo, mare, saturate(c.t.plains) * 0.92);
      s.roughness = mix(s.roughness, 0.9, c.t.plains);
    }
    if (c.t.ejecta > 0.005) {
      float k = saturate(c.t.ejecta * uSurfC.y * (0.85 + 1.0 * grain(p, 76u)));
      s.albedo = mix(s.albedo, PAL_ejecta * 1.08, k * 0.9);
    }
#ifdef S_ICESHELL
    {
      float n = tfbm(g_q(p), 5.0, 6, 0.55, uSeed + 81u), n2 = tfbm(p, 30.0, 6, 0.6, uSeed + 82u);
      vec3 ice = mix(PAL_iceShell, PAL_iceBlue * 1.15, band(0.02, 0.16, n) * 0.55);
      // darker, redder terrain over one hemisphere (radiation-darkened non-ice material)
      float side = dot(p, normalize(vec3(0.8, 0.1, -0.6)));
      ice = mix(ice, PAL_chaos * 1.12, band(-0.02, 0.3, tfbm(g_q(p), 2.0, 6, 0.58, uSeed + 83u) + n * 0.3 + side * 0.16) * 0.72);
      ice *= 1.0 + n2 * 0.3 + grain(p, 84u) * 0.2;
      vec3 stain = mix(PAL_lineae, PAL_chaos * 0.9, band(-0.1, 0.12, n2 + n * 0.5));
      float chaosM = c.t.custom.w;
      s.albedo = mix(ice, stain, saturate(c.t.lineae * 1.2));
      s.albedo = mix(s.albedo, PAL_chaos * (0.78 + n2 * 0.8), chaosM * 0.6);
      s.roughness = 0.45 + 0.25 * saturate(c.t.lineae + chaosM);
      s.ice = 0.9 - c.t.lineae * 0.4;
      s.mask = 0.0;
    }
#endif
#ifdef S_CONVECTION
    if (c.t.plains > 0.01) {
      float n = tfbm(p, 40.0, 6, 0.6, uSeed + 91u);
      vec3 n2c = PAL_n2Ice * (1.0 + n * 0.12);
      n2c = mix(n2c, PAL_n2Ice * vec3(0.93, 0.86, 0.76), band(0.0, 0.2, tfbm(g_q(p), 7.0, 5, 0.55, uSeed + 92u)));
      n2c = mix(n2c, PAL_tholin * 1.4, saturate(c.t.lineae * 0.7 + band(0.1, 0.2, n) * c.t.lineae));
      s.albedo = mix(s.albedo, n2c, c.t.plains);
      s.roughness = mix(s.roughness, 0.35, c.t.plains);
      s.ice = max(s.ice, c.t.plains);
    }
    if (c.t.plains < 0.99) {
      // dark tholin lowlands and methane frost on high ground
      float th = band(0.0, 0.2, tfbm(g_q(p), 2.6, 6, 0.55, uSeed + 93u) - 0.35 * abs(p.y) + 0.1);
      s.albedo = mix(s.albedo, PAL_tholin * (1.0 + grain(p, 94u) * 0.5), th * (1.0 - c.t.plains) * 0.9);
      // methane frost: crests and high ground, thickening into a northern cap
      float frost = band(0.06, 0.22, c.t.mountain * 0.18 + max(h, 0.0) * 0.5 + (c.t.ridge - 0.5) * 0.2 + tfbm(g_q(p), 5.0, 5, 0.55, uSeed + 95u) * 0.45 - 0.05);
      float cap = band(0.55, 0.85, p.y + tfbm(g_q(p), 3.5, 5, 0.6, uSeed + 137u) * 0.55 + (c.h - c.hSmooth) * 1.5);
      cap *= 0.55 + 0.45 * band(-0.1, 0.12, tfbm(p, 14.0, 5, 0.6, uSeed + 138u));
      frost = max(frost * 0.8, cap) * (1.0 - c.t.plains);
      s.albedo = mix(s.albedo, PAL_n2Ice * 0.95, frost * 0.75);
      s.ice = max(s.ice, frost * 0.8);
    }
#endif
    // beaches: a thin, broken band right on the shoreline
    if (oceanOn) {
      float shore = step(min(min(hl, hr), min(hd, hu)), 0.0);
      float beach = max(shore * 0.32, band(0.0012, 0.0003, h) * 0.2) * band(0.2, 0.06, c.slope) * (1.0 - c.t.water) * band(-6.0, 4.0, c.temperature);
      beach *= band(0.03, 0.18, tfbm(p, 70.0, 4, 0.55, uSeed + 96u) + 0.4 * tfbm(p, 17.0, 3, 0.5, uSeed + 97u));
      s.albedo = mix(s.albedo, mix(PAL_beach, PAL_volcanicRock * 2.0, saturate(c.t.volcanic)), beach);
    }
    // civilisation: farmland patchwork and urban cores
#ifdef S_CIV
    {
      float u = c.civ.x, road = c.civ.y;
      float fert = band(0.2, 0.45, M) * band(4.0, 12.0, c.temperature) * band(0.1, 0.03, c.slope) * band(0.16, 0.05, h);
      float farmZone = saturate(band(0.0, 0.2, u * 0.8 + tfbm(p, 22.0, 4, 0.55, uSeed + 97u) * 0.3 + road * 0.05 - 0.03) * fert * uSurfC.w * 1.4);
      if (farmZone > 0.0) {
        Voro field = voronoiSphere(normalize(p + 0.0015 * twarp(p, 260.0, 2, uSeed + 98u)), 330.0, uSeed + 99u, 0.7);
        vec3 fc = field.id < 0.34 ? PAL_crop : (field.id < 0.62 ? PAL_stubble : (field.id < 0.82 ? PAL_soil : PAL_grass));
        float vis = 1.0 - smoothstep(0.0009, 0.003, uFootprint);
        fc = mix(mix(PAL_crop, PAL_stubble, 0.45), fc, vis);
        s.albedo = mix(s.albedo, fc, farmZone * (0.65 - 0.35 * forest) * (1.0 - c.t.water));
      }
      float city = saturate(u * u * 1.7 * uSurfD.x);
      float blocks = grain(p * 2.3, 100u);
      s.albedo = mix(s.albedo, PAL_urban * (0.8 + blocks * 0.7), city * 0.85 * (1.0 - c.t.water));
      s.albedo = mix(s.albedo, PAL_urban * 0.8, saturate(road * 0.2 * uSurfD.y) * (1.0 - c.t.water));
      s.mask *= 1.0 - city;
    }
#endif
    // metal-rich crust (iron-nickel plains, outcrops and fresh ejecta)
    if (uMetal > 0.0) {
      float ore = tfbm(g_q(p), 5.5, 6, 0.58, uSeed + 141u) + 0.5 * tfbm(p, 40.0, 4, 0.6, uSeed + 142u);
      float m = uMetal * saturate(band(-0.14, 0.12, ore) * 0.75 + rockMask * 0.5 + c.t.ejecta * 0.4 + c.t.plains * 0.35) * (1.0 - c.t.sand * 0.7);
      s.metal = max(s.metal, m);
      s.roughness = mix(s.roughness, 0.38 + 0.2 * saturate(0.5 + ore * 2.0), m);
    }
    // inland water
    if (c.t.water > 0.0) {
      vec3 bed = mix(PAL_lakeBed, PAL_riverBed, band(0.25, 0.0, c.t.depth));
      bed = mix(bed, PAL_sediment * 0.75, band(0.1, 0.22, tfbm(p, 55.0, 4, 0.6, uSeed + 101u) + c.river.z * 0.1) * 0.6);
      s.albedo = mix(s.albedo, bed, c.t.water);
      s.roughness = mix(s.roughness, 0.07, c.t.water);
      s.water = c.t.water;
      s.mask = c.t.water > 0.5 ? c.t.depth : s.mask * (1.0 - c.t.water);
    }
  }

  if (seaCov > 0.001) {           // blend the two sides of the shoreline
    if (seaCov >= 0.999) s = sea;
    else {
      s.albedo = mix(s.albedo, sea.albedo, seaCov);
      s.roughness = mix(s.roughness, sea.roughness, seaCov);
      s.water = mix(s.water, 1.0, seaCov);
      if (seaCov > 0.5) s.mask = sea.mask;
    }
  }
  // ------------------------------------------------------------------------------------------- snow and ice
  bool seaIce = oceanOn && h >= 0.0 && h < 0.0025 && c.hSmooth < 0.003 && c.t.ice > 0.55;
#ifdef S_SNOW
  if (!c.ocean) {
    float n1 = tfbm(p, 24.0, 6, 0.62, uSeed + 111u), n2 = tfbm(p, 110.0, 5, 0.65, uSeed + 112u);
    float n3 = tfbm(p, 300.0, 3, 0.6, uSeed + 117u);                       // ragged, branching edges
#ifdef S_GEOLOGY
    float rel7 = geoRel(p, h, 6.0, 55.0), rel24 = geoRel(p, h, 22.0, 20.0);
    n1 *= 0.35; n2 *= 0.45; n3 *= 0.4;
    float tt = c.temperature - c.aspect * 4.5 - uSurfA.z + rel7 * 4.5 + rel24 * 3.0 + (c.t.ridge - 0.5) * 6.0 + c.slope * 6.0 + n1 * 5.0 + n2 * 3.0 + n3 * 2.5;
#else
    float tt = c.temperature - c.aspect * 3.5 - uSurfA.z + n1 * 5.0 + n2 * 3.0 + n3 * 2.5;
#endif
    #ifdef S_GEOLOGY
    float snow = band(-1.5, -14.0, tt);                                   // a wide fringe for the renderer to break up
#else
    float snow = band(-4.0, -12.5, tt);                                   // perennial cover
#endif
    float patchy = band(0.5, -7.0, tt) * band(-0.1, 0.16, n1 * 0.8 + n2 * 0.5 + n3 * 0.4 - (c.t.ridge - 0.5) * 0.8 + c.curv * 0.15);
    snow = max(snow, patchy * 0.75);
#ifdef S_GEOLOGY
    // seasonal fringe: snow lingers in hollows and gullies and leaves the spurs, so the snow line is dendritic
    float linger = band(2.5, -4.0, c.temperature - uSurfA.z * 0.5 - c.aspect * 4.0) * band(0.02, 0.5, -(c.t.ridge - 0.5) * 1.7 - rel7 * 0.9 + n3 * 0.6);
    snow = max(snow, linger * 0.85);
#endif
    snow *= band(0.0, 0.2, c.moisture + band(-6.0, -18.0, c.temperature) * 0.35 + n1 * 0.15);
    // steep faces and crests shed snow (sooner in the deep cold where there is little fresh fall)
    float shedLo = mix(0.2, 0.3, band(-14.0, -2.0, c.temperature));
    float shed = band(shedLo, shedLo + 0.3, c.slope + (c.t.ridge - 0.5) * 0.4 - c.curv * 0.12 + n2 * 0.08);
    // nunataks: sharp ridge crests of buried ranges stay bare rock
    float nunatak = band(0.3, 0.7, c.t.mountain) * band(0.56, 0.74, c.t.ridge + n2 * 0.25);
    snow *= 1.0 - max(shed * 0.85, nunatak * 0.9);
    // wind scours the crests of ranges while the gullies stay filled: snow follows the drainage pattern
    snow *= 1.0 - 0.6 * band(0.56, 0.82, c.t.ridge + n3 * 0.6) * band(0.08, 0.45, c.t.mountain);
    float partial = saturate(snow * (1.0 - snow) * 4.0);
    snow = saturate(snow + partial * ((0.5 - c.t.ridge) * 1.5 + saturate(c.curv) * 0.5) - saturate(-c.curv) * 0.3 * partial);
    snow *= uSurfA.y;
    // frozen inland water
    float frozen = c.t.water * band(-3.0, -9.0, c.temperature + n1 * 5.0);
    if (frozen > 0.0) { s.albedo = mix(s.albedo, PAL_seaIce, frozen); s.water *= 1.0 - frozen; s.ice = max(s.ice, frozen); s.roughness = mix(s.roughness, 0.3, frozen); }
    // dense forest hides part of the snow (dark taiga under winter)
    float treeMask = s.mask * band(-14.0, -4.0, c.temperature);
    vec3 snowC = mix(PAL_snow, PAL_snowDirty, band(0.02, 0.16, tfbm(p, 40.0, 5, 0.6, uSeed + 113u)) * band(-2.0, -12.0, c.temperature) * 0.0 + band(0.6, 0.95, 1.0 - snow) * 0.5);
    // broad accumulation zones, wind-sculpted streaks and blue-grey firn keep snowfields alive
    float acc = tfbm(g_q(p), 4.5, 6, 0.58, uSeed + 114u);
    float streak = tfbm(vec3(p.x, p.y * 3.5, p.z) + 0.04 * twarp(p, 9.0, 3, uSeed + 115u), 14.0, 5, 0.62, uSeed + 116u);
    snowC = mix(snowC, mix(PAL_snow, PAL_glacierIce, 0.55), band(0.04, 0.24, -acc + streak * 0.35) * 0.55);
    snowC = mix(snowC, PAL_snowDirty, band(0.1, 0.24, acc + streak * 0.5) * 0.3);
    snowC *= 1.0 + n2 * 0.07 + streak * 0.07 - c.curv * 0.03 + (c.t.ridge - 0.5) * 0.08;
    float cov = saturate(snow * (1.0 - treeMask * 0.6));
    s.albedo = mix(s.albedo, snowC, cov);
    s.roughness = mix(s.roughness, 0.55, cov);
    s.ice = max(s.ice, cov);
    s.mask *= 1.0 - cov * 0.8;
  }
#endif
  if (c.t.ice > 0.01 && !c.ocean && !seaIce) {
    // glaciers and ice sheets: snow domes, blue ablation zones, flow streaks, crevassed margins, moraines
    float n = tfbm(p, 28.0, 6, 0.6, uSeed + 121u);
    float broad = tfbm(g_q(p), 5.0, 5, 0.55, uSeed + 122u);
    vec3 dn = -c.grad / max(length(c.grad), 1e-3);
    float lic = 0.0;
    for (int i = -3; i <= 3; i++) lic += gnoise((p + dn * (0.004 * float(i))) * 150.0, uSeed + 136u);
    lic *= (1.0 - smoothstep(0.3, 0.8, uFootprint * 150.0)) / 3.2;
    float margin = band(0.95, 0.35, c.t.ice) + band(0.04, 0.22, c.slope);
    float low = band(0.09, 0.015, c.h - max(c.hSmooth, 0.0) + broad * 0.03);
    vec3 gl = mix(PAL_snow * 0.99, PAL_glacierIce, saturate(band(0.0, 0.26, broad + lic * 0.35) * 0.55 + margin * 0.35 + low * 0.15 + saturate(c.curv) * 0.25));
    gl = mix(gl, PAL_iceBlue, band(0.1, 0.26, n + c.slope * 0.5 + broad * 0.5) * 0.6);
    gl = mix(gl, PAL_snowDirty, band(0.12, 0.2, abs(lic) + n * 0.2) * c.t.mountain * 0.7);
    float crev = tfbm(p + 0.02 * twarp(p, 21.0, 3, uSeed + 125u), 90.0, 3, 0.55, uSeed + 126u);
    gl = mix(gl, PAL_iceBlue * 0.8, band(0.12, 0.2, 0.17 - abs(crev) * 1.8) * saturate(margin * 1.5) * band(0.02, 0.18, tfbm(p, 12.0, 4, 0.55, uSeed + 127u)) * 0.6);
    gl *= 1.0 + (c.t.ridge - 0.5) * 0.12 + n * 0.05;
    float k = saturate(c.t.ice * 1.35) * uSurfA.y * (1.0 - 0.9 * band(0.3, 0.7, c.t.mountain) * band(0.56, 0.72, c.t.ridge + n * 0.2));
#ifndef S_ICESHELL
#ifndef S_CONVECTION
    s.albedo = mix(s.albedo, gl, k);
    s.roughness = mix(s.roughness, 0.38, k);
    s.ice = max(s.ice, k);
    s.mask *= 1.0 - k;
#endif
#endif
  }
  if (seaIce) {
    float n = tfbm(p, 60.0, 6, 0.62, uSeed + 123u), n2 = tfbm(p, 13.0, 5, 0.55, uSeed + 124u);
    vec3 ice = mix(PAL_seaIce, PAL_snow, band(-0.03, 0.14, n2));
    ice = mix(PAL_iceBlue, ice, band(0.6, 0.97, c.t.ice + n * 0.4));
    ice = mix(ice, mix(PAL_seaIce, PAL_glacierIce, 0.7), band(0.02, 0.2, tfbm(g_q(p), 6.0, 5, 0.58, uSeed + 128u)) * 0.5);
    Voro plates = voronoiSphere(normalize(p + 0.07 * twarp(p, 5.0, 5, uSeed + 129u) + 0.012 * twarp(p, 28.0, 3, uSeed + 130u)), 13.0, uSeed + 134u, 1.0);
    float refrozen = (1.0 - smoothstep(0.0, 0.002, plates.border)) * band(0.0, 0.18, tfbm(p, 9.0, 4, 0.55, uSeed + 135u));
    float ridgeLine = gaus1((plates.border - 0.0045) / 0.0016) * 0.5;
    ice = mix(ice, PAL_iceBlue * 0.78, refrozen * 0.6);
    ice = mix(ice, PAL_snow * 1.02, ridgeLine * 0.4);
    ice *= 1.0 + n * 0.14;
    s.albedo = ice; s.water = 0.0; s.ice = 1.0; s.roughness = 0.5; s.mask = 0.0;
  }
  // --------------------------------------------------------------------------------------------------- lava
#ifdef S_LAVA
  if (c.t.heat > 0.004) {
    float flick = tfbm(p, 190.0, 4, 0.65, uSeed + 131u);
    float heat = saturate(c.t.heat * (1.0 + flick * 0.55));
    vec3 crust = PAL_lavaCrust * (0.8 + 0.8 * saturate(0.5 + tfbm(p, 45.0, 5, 0.6, uSeed + 132u) * 2.0));
    s.albedo = mix(s.albedo, crust, saturate(heat * 2.0));
    s.roughness = mix(0.75, 0.3, band(0.55, 0.85, heat));
    float Tk = mix(620.0, 1500.0 * uSurfD.w, pow(heat, 1.15));
    s.emissive += incandescence(Tk) * uSurfC.z * 0.85 * smoothstep(0.08, 0.45, heat);
    s.water = 0.0; s.mask = heat;
  }
#else
  if (c.t.heat > 0.004) {
    float heat = saturate(c.t.heat);
    s.albedo = mix(s.albedo, PAL_lavaCrust, saturate(heat * 1.6));
    s.emissive += incandescence(mix(700.0, 1500.0, heat)) * uSurfC.z * smoothstep(0.1, 0.5, heat);
    s.ice *= 1.0 - heat;
  }
#endif
  // ------------------------------------------------------------------------------------------- night lights
#ifdef S_CIV
  {
    float u = c.civ.x, road = c.civ.y;
    if (u + road > 0.004 && !c.ocean && c.t.water < 0.5) {
      float g1 = gnoise(p * 330.0, uSeed + 141u), g2 = gnoise(p * 610.0, uSeed + 142u);
      float vis = 1.0 - smoothstep(0.001, 0.003, uFootprint);
      float speck = saturate(0.35 + (g1 * 1.9 + g2 * 1.3) * vis);
      float urban = pow(u, 1.5) * (0.22 + 1.5 * speck * speck) + band(0.55, 0.92, u) * 0.6;
      float rural = band(0.01, 0.25, u) * band(0.14, 0.4, g1 + g2 * 0.5) * 0.42;
      // diffuse sprawl: a faint, mottled glow that knits towns into metropolitan regions
      float sprawl = pow(u, 0.75) * (0.025 + 0.11 * saturate(0.3 + 2.0 * tfbm(p, 190.0, 3, 0.6, uSeed + 144u)));
      float corridor = road * (0.12 + 0.55 * band(0.04, 0.3, g2 + g1 * 0.4)) * uSurfD.y;
      float district = saturate(0.5 + 2.2 * tfbm(p, 120.0, 3, 0.55, uSeed + 143u));
      vec3 col = mix(uLightA, uLightB, band(0.35, 0.75, district + (u - 0.6) * 0.5));
      col = mix(col, uLightC, band(0.82, 0.95, district) * band(0.4, 0.8, u));
      s.lights += col * saturate((urban + rural + sprawl) * uSurfC.w * 1.35 + corridor * 0.65) * (1.0 - s.ice * 0.4);
      s.lightPhase = fract(district * 7.3 + g1);
    }
  }
#endif
  featuresSurface(s, c);
  // colour zones (the Woven looks): sweeps of lighter and deeper ground read at bent coordinates, edges broken by fine noise
  if (uFlow > 0.0 && !c.ocean) {
    float sweep = tfbm(flowCoord(p), 4.2, 3, 0.6, uSeed + 603u) + tfbm(p, 24.0, 6, 0.76, uSeed + 604u) * 0.55;
    vec3 a0 = s.albedo;
    // green and gold only where something grows; bare ground keeps its own hue
    float veg = saturate(s.mask * 1.6);
    vec3 gold = mix(vec3(1.2, 1.2, 1.17), vec3(1.48, 1.37, 0.92), band(-4.0, 13.0, c.temperature));   // cold growth greys, it does not turn gold
    vec3 a1 = mix(a0, a0 * mix(vec3(1.24, 1.21, 1.16), gold, veg), band(0.0, 0.13, sweep));
    a1 = mix(a1, a0 * mix(vec3(0.74, 0.72, 0.71), vec3(0.54, 0.80, 0.66), veg), band(0.03, 0.17, -sweep));
    s.albedo = mix(a0, a1, saturate(uFlow) * (1.0 - s.ice) * (1.0 - s.water));
  }
  s.albedo = clamp(s.albedo, vec3(0.0), vec3(0.95));
#ifdef S_GEOLOGY
  oBed = vec4(clamp(gBed.rgb, vec3(0.0), vec3(0.95)), gBed.a);
#endif
  oAlbedo = vec4(s.albedo, s.roughness);
  oMaterial = vec4(saturate(s.water), saturate(s.ice), saturate(s.metal), saturate(s.mask));
  oEmissive = vec4(max(s.emissive, vec3(0.0)), 1.0);
  oLights = vec4(clamp(s.lights, vec3(0.0), vec3(1.0)), s.lightPhase);
}
`;

  const PRELUDE = `
// large-scale domain-warped direction for region-shaped colour units
vec3 g_q(vec3 p) { return normalize(p + 0.16 * twarp(p, 2.1, 3, uSeed + 5u) + 0.05 * twarp(p, 7.0, 3, uSeed + 6u)); }
// strongly bent coordinates, so whatever is drawn through them runs in swirls
vec3 flowCoord(vec3 p) {
  vec3 a = p + 0.34 * twarp(p, 1.8, 3, uSeed + 601u);
  return normalize(a + 0.11 * twarp(a, 5.5, 3, uSeed + 602u));
}
`;

  // ------------------------------------------------------------------------------------ the surface as a pass chain
  // Like the elevation (shaders-elevation.js): one program with every material was far too large for slow shader
  // compilers (Direct3D's FXC on Windows). The same statements run as a chain of passes per tile
  // (WS.core.Passes.Chain): the context of the point and the sea floor are computed once into a float32 array texture,
  // then the land and finishing sections of main() follow in their order, as many per pass as the compile budget
  // allows, each reading the surface state the pass before left. The sections are cut from SURFACE itself at its
  // comments, so the chain and the single program cannot drift apart.
  const SBODY = SURFACE.slice(SURFACE.indexOf('void main() {') + 'void main() {\n'.length, SURFACE.lastIndexOf('}'));
  const scut = (text, from, to) => {
    const a = text.indexOf(from), b = to ? text.indexOf(to, a + from.length) : text.length;
    if (a < 0 || b < 0) throw new Error(`surface chain: section marker not found: ${a < 0 ? from : to}`);
    return text.slice(a, b);
  };
  const swap = (text, from, to) => {
    if (text.indexOf(from) < 0) throw new Error(`surface chain: statement not found: ${from}`);
    return text.replace(from, to);
  };
  const S_CTX = scut(SBODY, '  vec2 st = BAKE_PIXEL / uFaceSize;', '  vec4 x0 = BAKE_LOD(uAux0');
  const S_AUX = scut(SBODY, '  vec4 x0 = BAKE_LOD(uAux0', '\n  Surface s;');
  const S_INIT = scut(SBODY, '  Surface s;', '\n  float warm = band');
  const S_DERIVED = scut(SBODY, '  float warm = band', '\n  Surface sea = s;');
  const S_SEA = scut(SBODY, '  Surface sea = s;', '  if (seaCov < 0.999) {');
  const S_LAND = scut(SBODY, '  if (seaCov < 0.999) {\n', '  if (seaCov > 0.001) {           // blend').replace('  if (seaCov < 0.999) {\n', '').replace(/  }\s*$/, '');
  const S_GEO = scut(S_LAND, '#ifdef S_GEOLOGY\n', '#else\n').replace('#ifdef S_GEOLOGY\n', '');
  const S_NOGEO = scut(S_LAND, '#else\n', '#endif\n    // dune fields').replace('#else\n', '');
  const S_REST = scut(S_LAND, '    // dune fields');
  const LAND_OPS = [
    { id: 'geology', code: '#ifdef S_GEOLOGY\n' + swap(swap(S_GEO, 'float forest = 0.0, cover = 0.0, rockMask = 0.0;', 'forest = 0.0; cover = 0.0; rockMask = 0.0;'), 'vec3 rock = PAL_rock;', 'rock = PAL_rock;') + '#endif\n' },
    { id: 'ground', code: '#ifndef S_GEOLOGY\n' + swap(scut(S_NOGEO, '    vec3 rock = bedrock', '    // vegetation cover'), 'vec3 rock = bedrock(c, arid, warm);', 'rock = bedrock(c, arid, warm);') + '#endif\n' },
    { id: 'vegetation', code: '#ifndef S_GEOLOGY\n' + swap(scut(S_NOGEO, '    // vegetation cover', '    // bare rock on steep ground'), 'float forest = 0.0, cover = 0.0;', 'forest = 0.0; cover = 0.0;') + '#endif\n' },
    { id: 'rock', code: '#ifndef S_GEOLOGY\n' + swap(scut(S_NOGEO, '    // bare rock on steep ground', '    // canyon walls and mesas'), 'float rockMask = saturate(', 'rockMask = saturate(') + '#endif\n' },
    { id: 'strata', code: '#ifndef S_GEOLOGY\n' + scut(S_NOGEO, '    // canyon walls and mesas', '    // dry channels and wadis') + '#endif\n' },
    { id: 'wadis', code: '#ifndef S_GEOLOGY\n' + scut(S_NOGEO, '    // dry channels and wadis') + '#endif\n' },
    { id: 'dunes', code: scut(S_REST, '    // dune fields', '    // evaporites') },
    { id: 'salt', code: scut(S_REST, '    // evaporites', '    // volcanic fields') },
    { id: 'volcanic', code: scut(S_REST, '    // volcanic fields', '    // airless bodies') },
    { id: 'maria', code: scut(S_REST, '    // airless bodies', '    if (c.t.ejecta > 0.005)') },
    { id: 'ejecta', code: scut(S_REST, '    if (c.t.ejecta > 0.005)', '#ifdef S_ICESHELL') },
    { id: 'iceshell', code: scut(S_REST, '#ifdef S_ICESHELL', '#ifdef S_CONVECTION') },
    { id: 'convection', code: scut(S_REST, '#ifdef S_CONVECTION', '    // beaches') },
    { id: 'beaches', code: swap(scut(S_REST, '    // beaches', '    // civilisation'), 'float shore = step(min(min(hl, hr), min(hd, hu)), 0.0);', 'float shore = step(shoreMin, 0.0);') },
    { id: 'farms', code: scut(S_REST, '    // civilisation', '    // metal-rich crust') },
    { id: 'metal', code: scut(S_REST, '    // metal-rich crust', '    // inland water') },
    { id: 'water', code: scut(S_REST, '    // inland water') },
  ].map((op) => Object.assign(op, { land: true }));
  const AFTER_OPS = [
    { id: 'shore', code: scut(SBODY, '  if (seaCov > 0.001) {           // blend', '  // ------------------------------------------------------------------------------------------- snow and ice') },
    { id: 'snow', code: scut(SBODY, '#ifdef S_SNOW\n  if (!c.ocean) {', '  if (c.t.ice > 0.01 && !c.ocean && !seaIce) {') },
    { id: 'glaciers', code: scut(SBODY, '  if (c.t.ice > 0.01 && !c.ocean && !seaIce) {', '  if (seaIce) {') },
    { id: 'seaice', code: scut(SBODY, '  if (seaIce) {', '  // --------------------------------------------------------------------------------------------------- lava') },
    { id: 'lava', code: scut(SBODY, '  // --------------------------------------------------------------------------------------------------- lava', '  // ------------------------------------------------------------------------------------------- night lights') },
    { id: 'lights', code: scut(SBODY, '  // ------------------------------------------------------------------------------------------- night lights', '  featuresSurface(s, c);') },
    { id: 'features', code: '  featuresSurface(s, c);\n' },
    { id: 'flow', code: scut(SBODY, '  // colour zones (the Woven looks)', '  s.albedo = clamp(s.albedo, vec3(0.0), vec3(0.95));') },
  ];
  const S_FINAL = scut(SBODY, '  s.albedo = clamp(s.albedo, vec3(0.0), vec3(0.95));');
  const S_SEAICE_FLAG = '  bool seaIce = oceanOn && h >= 0.0 && h < 0.0025 && c.hSmooth < 0.003 && c.t.ice > 0.55;\n';
  if (SBODY.indexOf(S_SEAICE_FLAG) < 0) throw new Error('surface chain: sea ice flag not found');
  const SURF_CHAIN_IO = `
uniform sampler2DArray uGeoS, uAuxS, uStateS;
uniform ivec2 uStateOrigin;
vec4 chainGeo(int l) { return texelFetch(uGeoS, ivec3(ivec2(gl_FragCoord.xy) - uStateOrigin, l), 0); }
vec4 chainAux(int l) { return texelFetch(uAuxS, ivec3(ivec2(gl_FragCoord.xy) - uStateOrigin, l), 0); }
vec4 chainState(int l) { return texelFetch(uStateS, ivec3(ivec2(gl_FragCoord.xy) - uStateOrigin, l), 0); }
#ifdef CHAIN_SCRATCH
#ifdef S_GEOLOGY
#define oChain4 oBed
#else
layout(location = 4) out vec4 oChain4;
#endif
layout(location = 5) out vec4 oChain5;
#endif
`;
  // the context pass: what main() computes before it reads the elevation masks
  const S_CTX_MAIN = 'void main() {\n' + S_CTX + `
  oAlbedo = vec4(c.grad, c.slope);
  oMaterial = vec4(c.curv, c.aspect, c.hSmooth, c.temperature);
  oEmissive = vec4(c.moisture, c.flow, c.playa, c.coast);
  oLights = c.river;
  oChain4 = vec4(c.civ, c.wind.xy);
  oChain5 = vec4(c.wind.z, seaCov, min(min(hl, hr), min(hd, hu)), h);
}
`;
  const S_LOAD = `
  vec2 st = BAKE_PIXEL / uFaceSize;
  vec3 p = cubeDir(uFace, st);
  SurfCtx c;
  c.p = p; c.lat = p.y; c.footprint = uFootprint;
  vec4 C0 = chainGeo(0), C1 = chainGeo(1), C2 = chainGeo(2), C3 = chainGeo(3), C4 = chainGeo(4), C5 = chainGeo(5);
  c.grad = C0.xyz; c.slope = C0.w;
  c.curv = C1.x; c.aspect = C1.y; c.hSmooth = C1.z; c.temperature = C1.w;
  c.moisture = C2.x; c.flow = C2.y; c.playa = C2.z; c.coast = C2.w;
  c.river = C3; c.civ = C4.xy; c.wind = vec3(C4.zw, C5.x);
  float seaCov = C5.y, shoreMin = C5.z, h = C5.w;
  bool oceanOn = uOceanOn > 0.5;
  c.h = h;
  c.ocean = seaCov > 0.5;
` + S_AUX + '\n' + S_INIT + '\n' + S_DERIVED + '\n' + S_SEAICE_FLAG + `  vec3 rock = vec3(0.0);
  float forest = 0.0, cover = 0.0, rockMask = 0.0;
`;
  // the sea floor pass: the sea Surface of main(), into the chain's aux array
  const S_SEA_MAIN = 'void main() {\n' + S_LOAD + S_SEA + `
  oAlbedo = vec4(sea.albedo, sea.roughness);
  oMaterial = vec4(sea.water, sea.ice, sea.metal, sea.mask);
  oEmissive = vec4(sea.emissive, sea.lightPhase);
  oLights = vec4(sea.lights, 0.0);
}
`;
  const S_SEA_READ = `
  Surface sea;
  {
    vec4 E0 = chainAux(0), E1 = chainAux(1), E2 = chainAux(2), E3 = chainAux(3);
    sea.albedo = E0.rgb; sea.roughness = E0.a; sea.water = E1.x; sea.ice = E1.y; sea.metal = E1.z; sea.mask = E1.w;
    sea.emissive = E2.rgb; sea.lightPhase = E2.a; sea.lights = E3.rgb;
  }
`;
  const S_STATE_READ = `
  {
    vec4 S0 = chainState(0), S1 = chainState(1), S2 = chainState(2), S3 = chainState(3), S4 = chainState(4), S5 = chainState(5);
    s.albedo = S0.rgb; s.roughness = S0.a; s.water = S1.x; s.ice = S1.y; s.metal = S1.z; s.mask = S1.w;
    s.emissive = S2.rgb; s.lightPhase = S2.a; s.lights = S3.rgb; forest = S3.a;
    cover = S4.x; rockMask = S4.y;
#ifdef S_GEOLOGY
    gBed = S5;
#else
    rock = S5.xyz;
#endif
  }
`;
  const S_STATE_WRITE = `
  oAlbedo = vec4(s.albedo, s.roughness);
  oMaterial = vec4(s.water, s.ice, s.metal, s.mask);
  oEmissive = vec4(s.emissive, s.lightPhase);
  oLights = vec4(s.lights, forest);
  oChain4 = vec4(cover, rockMask, 0.0, 0.0);
#ifdef S_GEOLOGY
  oChain5 = gBed;
#else
  oChain5 = vec4(rock, 0.0);
#endif
`;
  function surfaceStepMain(ops, first, last) {
    let code = '';
    for (let i = 0; i < ops.length; ) {
      if (ops[i].land) {   // a run of land sections keeps the test that wraps them in main()
        let j = i;
        while (j < ops.length && ops[j].land) j++;
        code += '  if (seaCov < 0.999) {\n' + ops.slice(i, j).map((o) => o.code).join('') + '  }\n';
        i = j;
      } else code += ops[i++].code;
    }
    return 'void main() {\n' + S_LOAD + (first ? '' : S_STATE_READ) + (ops.some((o) => o.id === 'shore') ? S_SEA_READ : '') + code + (last ? S_FINAL : S_STATE_WRITE) + '}\n';
  }
  const surfaceChainCache = new Map();

  /** The surface bake as a chain of passes (see above). Returns { passes, geoLayers, stateLayers, defines } like
   *  T.elevationChain; every pass under the compile budget of WS.core.shaderCost where a section allows it. */
  T.surfaceChain = function (spec, featureCode, extraDefines = {}) {
    const { source, defines } = T.surfaceSource(spec, featureCode);
    const key = JSON.stringify([defines, extraDefines]) + '\u0000' + featureCode;
    if (surfaceChainCache.has(key)) return surfaceChainCache.get(key);
    const SC = WS.core.shaderCost;
    const head = source.slice(0, source.indexOf('void main() {')) + SURF_CHAIN_IO;
    const scratch = { ...defines, ...extraDefines, CHAIN_SCRATCH: true };
    const last = { ...defines, ...extraDefines };
    const ops = [...LAND_OPS, ...AFTER_OPS];
    const params = 'SurfCtx c, Surface s, vec3 p, float h, float seaCov, float shoreMin, bool oceanOn, float warm, float riverWet, float M, float arid, float variation, vec3 rock, float forest, float cover, float rockMask, bool seaIce, Surface sea';
    const probe = head + ops.map((op, i) => `void chainOp${i}(${params}) {\n${op.land ? '  if (seaCov < 0.999) {\n' + op.code + '  }\n' : op.code}}\n`).join('') + surfaceStepMain([], false, false);
    const est = SC.estimate(SC.sourceOf(probe, scratch));
    const overhead = est.tokens;
    const budget = Math.round(SC.BUDGET.max * 0.7);
    const steps = [];
    let cur = [], size = overhead;
    ops.forEach((op, i) => {
      const c = est.inlined(`chainOp${i}`);
      if (!c && cur.length) { cur.push(op); return; }   // a section this world does not compile (#ifdef) costs nothing
      if (cur.length && size + c > budget) { steps.push(cur); cur = []; size = overhead; }
      cur.push(op);
      size += c;
    });
    if (cur.length) steps.push(cur);
    const tag = extraDefines.TILED ? '-tiled' : '';
    const passes = [
      { id: 'surf-context', name: 'terra-surface-context' + tag, fs: head + S_CTX_MAIN, defines: scratch, writes: 'geo', layers: [0, 1, 2, 3, 4, 5] },
      { id: 'surf-sea', name: 'terra-surface-sea' + tag, fs: head + S_SEA_MAIN, defines: scratch, writes: 'aux', layers: [0, 1, 2, 3], when: (u) => u.uOceanOn > 0.5 },
      ...steps.map((s, k) => {
        const isLast = k === steps.length - 1;
        return {
          id: `surf-step-${k}`, name: `terra-surface-${s.filter((o) => SC.preprocess(o.code, last).replace(/[\s{}]|if \(seaCov < 0\.999\)/g, '')).map((o) => o.id).join('-') || 'pass'}${tag}`,
          fs: head + surfaceStepMain(s, k === 0, isLast), defines: isLast ? last : scratch,
          writes: isLast ? 'final' : 'state', layers: isLast ? null : [0, 1, 2, 3, 4, 5],
        };
      }),
    ];
    const plan = { passes, geoLayers: 6, auxLayers: 4, stateLayers: 6, defines };
    surfaceChainCache.set(key, plan);
    return plan;
  };

  T.paletteNames = function () { return Object.keys(T.defaultPalette()); };

  T.surfaceSource = function (spec, featureCode) {
    const names = T.paletteNames();
    const defines = {
      S_VEGETATION: spec.surface.vegetation > 0,
      S_SNOW: spec.surface.snow > 0,
      S_CIV: spec.surface.civilization > 0,
      S_LAVA: !!spec.terrain.lava.enabled,
      S_ICESHELL: !!spec.terrain.iceShell.enabled,
      S_CONVECTION: !!spec.terrain.convection.enabled,
      PAL_COUNT: names.length,
      S_GEOLOGY: !!spec.surface.geology,
    };
    const pal = names.map((n, i) => `#define PAL_${n} uPal[${i}]`).join('\n') + '\n';
    // g_q needs the noise helpers, the features need the structs: assemble after the declarations
    const marker = 'float sq(float x) { return x * x; }';
    const geo = defines.S_GEOLOGY ? T.geologyGLSL : '';
    const source = pal + SURFACE.replace('void main() {', geo + '\nvoid main() {').replace(marker, marker + PRELUDE).replace('void main() {', featureCode + '\nvoid main() {');
    return { source, defines };
  };

  // A palette edit by the user (as opposed to a seed-picked colourway, or the colours of a look) is the only palette
  // change allowed to influence the warm city light.  Run after overrides are re-applied so the flag reflects the
  // final spec; `own` holds the user's overrides alone.
  WS.gen.finalizer((spec, rng, overrides, own) => {
    const s = spec.surface;
    if (!s || !own) return;
    if (WS.gen.getPath(own, 'surface.palette.lightWarm') !== undefined ||
        WS.gen.getPath(own, 'colorway.variant') !== undefined) s.paletteLightWarmUser = true;
  }, true);

  // Which surface outputs can be non-zero for this spec?  Every writer below is listed with its gate; a map is
  // skipped only when every writer for it is provably zero.  Unknown plugins are kept when their surface hook
  // mentions the output, so a new writer can never be lost by this optimisation.
  const positive = (v) => Number.isFinite(v) && v > 0;
  const number = (v, d) => (Number.isFinite(v) ? v : d);
  function lavaGlowRatio(spec) {
    const s = spec.surface || {};
    const ref = Number.isFinite(s.lavaGlowRef) && s.lavaGlowRef > 0 ? s.lavaGlowRef : 1;
    return (Number.isFinite(s.lavaGlow) ? s.lavaGlow : ref) / ref;
  }
  function featureWriter(f, spec, kind) {
    const p = f.params || {};
    switch (f.name) {
      case 'crystals': return kind === 'lights' && positive(p.glow);
      case 'volcanicGlow': {
        if (kind !== 'emissive') return false;
        const temp = number(p.temp, 1) * Math.max(0.55, Math.min(1.35, number(spec.terrain?.lava?.temperature, 1)));
        return positive(p.glow) && positive(lavaGlowRatio(spec)) && positive(temp);
      }
      case 'emberFissures': {
        const glow = number(p.glow, 1) * lavaGlowRatio(spec);
        return positive(glow) && positive(p.density);
      }
      case 'facetGlints': return kind === 'emissive' && positive(p.sparkle);
      case 'regions': return kind === 'emissive' && (T.regionSpots ? T.regionSpots(p) : []).some((spot) => positive(+spot.glow));
      case 'mosaic': return kind === 'emissive' && positive(p.glow);
      case 'ecumenopolis':
        if (kind === 'emissive') return positive(number(p.dayGlow, 0.03)) || positive(p.reservoirs);
        return positive(number(p.nightGain, 0.8));
      case 'machine-world':
        if (!positive(number(p.conduit, 1))) return false;
        return kind === 'emissive' || positive(number(p.nightGain, 0.6));
      case 'cybernetic':
        if (kind === 'emissive') return positive(number(p.bioFloor, 0.25)) || positive(number(p.dayGlow, 0.08));
        return positive(number(p.nightGain, 1.0));
      case 'bioluminescent':
        if (kind === 'emissive') return positive(number(p.dayGlow, 0.07));
        return positive(number(p.nightGain, 1.2));
      case 'hive-world':
        if (kind === 'emissive') return positive(number(p.dayGlow, 0.02));
        return positive(number(p.nightGain, 1.3));
      case 'fungal':
        if (kind === 'emissive') return positive(number(p.dayGlow, 0.008));
        return positive(number(p.nightGain, 0.1));
      case 'relic-world':
        if (kind === 'emissive') return positive(number(p.dayGlow, 0.03));
        return positive(number(p.nightGain, 1.1)) && positive(p.glyphs);
      case 'tomb-world':
        if (!positive(number(p.glowIntensity, 1.3))) return false;
        return kind === 'emissive' ? positive(number(p.dayGlow, 0.012)) : positive(number(p.nightGain, 1.2));
      case 'geothermal':
        if (!positive(number(p.riftEmission, 1))) return false;
        return kind === 'emissive' ? positive(number(p.dayGlow, 0.035)) : positive(number(p.nightGain, 1.15));
    }
    return typeof f.def.surface === 'string' && f.def.surface.includes(`s.${kind}`);
  }
  T.surfaceHasEmissive = function (spec, features) {
    const s = spec.surface || {};
    const heat = !!spec.terrain?.lava?.enabled || number(spec.terrain?.volcanoes?.activity, 0) > 0;
    if (heat && positive(s.lavaGlow)) return true;
    return features.some((f) => featureWriter(f, spec, 'emissive'));
  };
  T.surfaceHasLights = function (spec, features) {
    if (positive((spec.surface || {}).civilization)) return true;
    return features.some((f) => featureWriter(f, spec, 'lights'));
  };

  T.surfaceUniforms = function (spec) {
    const s = spec.surface, names = T.paletteNames(), def = T.defaultPalette();
    const pal = new Float32Array(names.length * 3);
    names.forEach((n, i) => pal.set(s.palette[n] || def[n], i * 3));
    // warm districts keep the type's own light colour; only a user's palette edit brings the palette colour in
    const warm = s.paletteLightWarmUser && s.lightColor && s.palette.lightWarm
      ? [0, 1, 2].map((i) => (s.lightColor[i] + s.palette.lightWarm[i]) * 0.5)
      : (s.lightColor || s.palette.lightWarm);
    return {
      uSeed: spec.noiseSeed >>> 0,
      uCorners: 8,
      uPal: pal,
      uHeightScale: spec.terrain.heightScale,
      uOceanOn: spec.ocean.enabled ? 1 : 0,
      uLapse: spec.climate.lapseRate,
      uTidal: spec.display.tidallyLocked ? 1 : 0,
      uSubstellar: [1, 0, 0],
      uSurfA: [s.vegetation, s.snow, s.snowTemperature, s.seaIce],
      uSurfB: [s.rockiness, s.variation, s.reefs, s.sediment],
      uSurfC: [s.volcanicColor, s.craterContrast, s.lavaGlow, s.civilization],
      uSurfD: [s.urbanisation, s.roads, s.regolith || 0, spec.terrain.lava.temperature],
      uLightA: warm, uLightB: s.palette.lightWhite, uLightC: s.palette.lightCool,
      uMetal: s.metalness || 0,
      uDarkTerrain: s.darkTerrain || 0,
      uFlow: s.flow || 0,
      ...(s.geology ? { uGeoK: s.geology.k, uGeoStyle: s.geology.style, uGeoRed: s.geology.red } : {}),
    };
  };
})();
