// Colour that follows geology.
// Albedo of land comes from the simulation instead of colour noise: a stratigraphic column that outcrops along the
// contours, bedrock stripped on steep ground and spurs, sediment routed from steep ground into fans, dendritic
// drainage from the final height, closed basins, weathering by climate and vegetation that follows wetness and aspect.
// Reflectances are anchored to the values true-colour satellite imagery shows (linear RGB), tinted by the colourway.
(function () {
  'use strict';
  const WS = window.WS;
  const T = WS.gen.terrain;

  // k: x strata strength (render), y palette share of the colours, z desert varnish / pavement, w drainage contrast
  // style: x formations per height unit, y regional dip (formations), z crystalline basement, w local relief gain
  const WORLDS = {
    terran: { k: [0.2, 0.28, 0.45, 1.0], style: [13, 0.9, 0.7, 1.15], red: 0.12 },
    // (desert keeps the plain colour: its drainage would repeat at one scale)
    badlands: { k: [1.0, 0.62, 0.3, 0.9], style: [44, 0.55, 0.15, 1.2], red: 1.0 },
    // (alpine keeps the plain colour: its valley snow would read as pale ribbons)
  };
  WS.gen.finalizer((spec) => {
    const g = WORLDS[spec.typeId];
    if (!g || !spec.terrain || !spec.surface) return;
    spec.surface.geology = { k: g.k.slice(), style: g.style.slice(), red: g.red };
    // the broad noise tints are what this replaces
    spec.terrain.features = (spec.terrain.features || []).filter((f) => (f.name || f) !== 'provinces');
  });

  T.geologyGLSL = `
uniform samplerCube uGeoA, uHydroA;
uniform BAKE_SAMPLER uDrain;
uniform float uGeoSize, uGeoRed;
uniform vec4 uGeoK, uGeoStyle;
layout(location = 4) out vec4 oBed;
vec4 gBed = vec4(0.18, 0.13, 0.09, 0.5);

// local relief against a ring of neighbours: > 0 on crests and spurs, < 0 in hollows and valleys
float geoRel(vec3 p, float h, float texels, float gain) {
  vec3 e, n; tangentFrame(p, e, n);
  float r = texels * 2.0 / BAKE_LOOK, sum = 0.0;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0471976 + texels;
    sum += BAKE_LOD(uHeight, uElevWin, normalize(p + (e * cos(a) + n * sin(a)) * r), 0.0).r;
  }
  return clamp((h - sum / 6.0) * gain * uGeoStyle.w, -1.0, 1.0);
}
// a measured reflectance, pulled part of the way to the hue of the world's own palette (never brighter or more
// saturated than real ground gets)
vec3 geoNat(vec3 pal, vec3 anchor) {
  vec3 t = pal * mix(luma(anchor) / max(luma(pal), 1e-3), 1.0, 0.3);
  t = clamp(t, anchor * 0.5, anchor * 1.6 + 0.02);
  return mix(anchor, t, uGeoK.y);
}
// one formation of the stratigraphic column
vec3 geoFormation(float id) {
  float r = hash1(ivec3(int(id), 23, 5), uSeed + 302u);
  if (r < 0.18) return mix(geoNat(PAL_strata4, vec3(0.270, 0.190, 0.120)), geoNat(PAL_strata1, vec3(0.265, 0.108, 0.058)), uGeoRed);   // red beds
  if (r < 0.36) return geoNat(PAL_strata2, vec3(0.455, 0.355, 0.235));   // cream sandstone, limestone
  if (r < 0.50) return mix(geoNat(PAL_rockDark, vec3(0.110, 0.088, 0.068)), geoNat(PAL_strata3, vec3(0.118, 0.065, 0.060)), uGeoRed);   // maroon and brown shale
  if (r < 0.70) return geoNat(PAL_strata4, vec3(0.315, 0.185, 0.100));   // tan sandstone
  if (r < 0.85) return geoNat(PAL_rock, vec3(0.200, 0.130, 0.085));      // brown siltstone
  return geoNat(PAL_rockDark, vec3(0.120, 0.100, 0.090));                // grey mudstone
}
// thick groups: whole packages of beds that are mostly pale, mostly red or mostly dark
vec3 geoGroup(float id) {
  int k = int(mod(id + float(uSeed % 5u), 4.0));
  if (k == 0) return geoNat(PAL_strata2, vec3(0.540, 0.440, 0.305));
  if (k == 1) return mix(geoNat(PAL_strata4, vec3(0.255, 0.165, 0.095)), geoNat(PAL_strata1, vec3(0.260, 0.100, 0.055)), uGeoRed);
  if (k == 2) return geoNat(PAL_strata4, vec3(0.360, 0.225, 0.125));
  return mix(geoNat(PAL_rockDark, vec3(0.125, 0.098, 0.075)), geoNat(PAL_strata3, vec3(0.135, 0.072, 0.062)), uGeoRed);
}
// colour at stratigraphic height z; dz is the change of z across one texel (thin beds average out)
vec3 geoBeds(float z, float dz) {
  float i = floor(z), f = z - i;
  float w = clamp(dz * 0.8, 0.05, 0.6);
  vec3 col = mix(geoFormation(i), geoFormation(i + 1.0), band(1.0 - w, 1.0, f));
  float zg = z * 0.15 + 0.37, ig = floor(zg);
  float wg = clamp(dz * 0.14, 0.025, 0.5);
  vec3 grp = mix(geoGroup(ig), geoGroup(ig + 1.0), band(1.0 - wg, 1.0, fract(zg)));
  col = mix(col, grp * mix(1.0, luma(col) / max(luma(grp), 1e-3), 0.28), 0.42 + 0.3 * uGeoK.x);
  float z2 = z * 5.0, j = floor(z2);
  float a = hash1(ivec3(int(j), 3, 9), uSeed + 303u), b = hash1(ivec3(int(j) + 1, 3, 9), uSeed + 303u);
  float v = mix(a, b, band(0.65, 1.0, fract(z2))) - 0.5;
  col *= 1.0 + v * 0.6 * (1.0 - band(0.15, 0.6, dz * 5.0));
  return mix(col, geoNat(PAL_rock, vec3(0.24, 0.16, 0.10)), band(0.45, 1.2, dz));
}
// streaks drawn down the fall line: noise averaged along it
float geoStreak(vec3 p, vec3 dn, float freq, uint s) {
  float vis = 1.0 - smoothstep(0.3, 0.8, uFootprint * freq);
  if (vis <= 0.0) return 0.0;
  float a = 0.0;
  for (int i = -4; i <= 4; i++) a += gnoise((p + dn * (float(i) * 0.7 / freq)) * freq, s);
  return a * vis / 3.4;
}

void geologyLand(inout Surface s, SurfCtx c, float M, float arid, out float forest, out float cover, out float rockMask) {
  vec3 p = c.p;
  float T_ = c.temperature, h = c.h, slope = c.slope;
  float warm = band(6.0, 24.0, T_);
  // ------------------------------------------------------------------------------------------ drivers
  vec3 pg = normalize(p + 0.0017 * twarp(p, 150.0, 3, uSeed + 304u));
  vec4 G = cubeBicubic(uGeoA, pg, uGeoSize);              // flow, fan, source height, basin depth
  vec4 D = BAKE_LOD(uDrain, uDrainWin, normalize(p + 0.0008 * twarp(p, 330.0, 2, uSeed + 310u)), 0.0);
  float delta = cubeBicubic(uHydroA, p, uHydroSize).x;     // erosion (< 0) and deposition (> 0)
  float rel3 = geoRel(p, h, 2.5, 120.0), rel9 = geoRel(p, h, 8.0, 48.0), rel28 = geoRel(p, h, 26.0, 20.0);
  float crest = (c.t.ridge - 0.5) * 2.0;
  float topo = clamp(rel3 * 0.35 + rel9 * 0.45 + rel28 * 0.3 + crest * 0.45 - c.curv * 0.25, -1.0, 1.0);
  vec3 baseG = texture(uBaseSurf, p).yzw; baseG -= p * dot(p, baseG);
  vec3 regional = -baseG / max(length(baseG), 1e-3);
  vec3 local = -c.grad / max(length(c.grad), 1e-3);
  vec3 q = g_q(p);
  float mid = tfbm(p, 26.0, 5, 0.6, uSeed + 305u), fine = tfbm(p, 110.0, 4, 0.62, uSeed + 306u);
  float broad = tfbm(q, 6.5, 5, 0.55, uSeed + 311u);

  // ------------------------------------------------------------------------------------------ bedrock
  float tilt = uGeoStyle.y * (tfbm(q, 2.3, 5, 0.5, uSeed + 307u) * 4.0 + tfbm(p, 9.0, 4, 0.5, uSeed + 308u) * 1.2);
  float z = h * uGeoStyle.x + tilt + fine * 0.1;
  float dz = length(c.grad) * uGeoStyle.x * uFootprint;
  vec3 bed = geoBeds(z, dz);
  float dome = tfbm(q, 1.35, 4, 0.5, uSeed + 318u) * uGeoK.x;
  vec3 pack = mix(geoNat(PAL_strata2, vec3(0.560, 0.455, 0.315)), mix(geoNat(PAL_strata4, vec3(0.30, 0.17, 0.095)), geoNat(PAL_strata1, vec3(0.31, 0.105, 0.052)), uGeoRed), band(-0.01, 0.07, dome));
  bed = mix(bed, pack * mix(1.0, luma(bed) / max(luma(pack), 1e-3), 0.4), band(0.03, 0.13, abs(dome - 0.03)) * 0.65 * uGeoK.x * uGeoK.x);
  // deeply eroded orogen cores expose crystalline basement: granite and darker gneiss belts
  float coreK = uGeoStyle.z * band(0.3, 0.8, c.t.mountain * 0.9 + saturate(-delta * 7.0) * 0.5 + band(0.06, 0.3, h) * 0.45 + broad * 0.7);
  if (coreK > 0.0) {
    float belt = tfbm(p + 0.045 * twarp(p, 11.0, 4, uSeed + 312u), 21.0, 5, 0.6, uSeed + 313u);
    vec3 crystal = mix(geoNat(PAL_rock, vec3(0.215, 0.190, 0.170)), geoNat(PAL_rockDark, vec3(0.088, 0.080, 0.076)), band(-0.03, 0.09, belt));
    crystal = mix(crystal, geoNat(PAL_rockLight, vec3(0.30, 0.255, 0.215)), band(0.07, 0.17, -belt + mid * 0.3));
    bed = mix(bed, crystal, coreK);
  }
  bed = mix(bed, geoNat(PAL_basalt, vec3(0.062, 0.052, 0.048)), saturate(c.t.volcanic * 1.3));
  // weathering: old stable rock surfaces in dry country darken (varnish), fresh faces keep their colour;
  // in wet country rock greys under lichen and damp
  float fresh = saturate(band(0.07, 0.26, slope) + saturate(-delta * 12.0) * 0.3);
  vec3 rockW = mix(bed, geoNat(PAL_rockDark, vec3(0.098, 0.064, 0.044)), uGeoK.z * arid * (1.0 - fresh) * 0.55 * band(-0.12, 0.3, rel28 * 0.55 + rel9 * 0.35 + broad * 0.35));
  rockW = mix(rockW, vec3(luma(rockW)) * vec3(0.92, 0.95, 0.86), (1.0 - arid) * 0.55);

  // ------------------------------------------------------------------------------------------ exposure and sediment
  float steep = slope * (1.0 + 0.45 * crest) * uSurfB.x + max(topo, 0.0) * mix(0.07, 0.085, arid) + fine * 0.025;
  float E = band(mix(0.15, 0.05, arid), mix(0.42, 0.2, arid), steep);
  E = saturate(E + arid * 0.42 * band(0.0, 0.7, rel28 * 0.8 + topo * 0.7 + broad * 0.25));   // stripped uplands
  float fan = band(0.1, 0.62, G.y) * band(0.24, 0.07, slope) * (1.0 - band(0.15, 0.7, topo));
  float basin = band(0.0008, 0.007, G.w + fine * 0.0012) * band(0.17, 0.05, slope);
  E *= (1.0 - fan * 0.85) * (1.0 - basin);
  E = saturate(E);

  float chan = D.r, flood = D.a;
  float streakR = geoStreak(p, regional, 240.0, uSeed + 309u) + 0.7 * geoStreak(p, regional, 520.0, uSeed + 314u);
  float zs = G.z * uGeoStyle.x + tilt;
  vec3 srcC = mix(geoBeds(zs, 0.35), bed, 0.25);
  srcC = mix(srcC, geoNat(PAL_scree, vec3(0.22, 0.19, 0.165)), coreK * 0.7 * (1.0 - arid * 0.7));

  // ------------------------------------------------------------------------------------------ dry ground
  vec3 pale = geoNat(PAL_sandPale, vec3(0.56, 0.43, 0.27));
  vec3 sandy = geoNat(PAL_sand, vec3(0.54, 0.335, 0.155));
  vec3 plain = mix(geoNat(PAL_gravel, vec3(0.36, 0.250, 0.145)), rockW, 0.2 + 0.28 * uGeoK.x);     // regolith inherits the rock beneath
  float region = tfbm(q, 1.6, 5, 0.52, uSeed + 319u) + band(0.04, 0.3, h) * 0.12 - 0.04;   // high = uplifted shield
  float sandiness = band(0.18, -0.42, rel28 * 0.8 + rel9 * 0.4 + broad * 0.5 + region * 2.6 + mid * 0.1);
  plain = mix(plain, mix(sandy, pale, band(-0.02, 0.14, -broad - region)), sandiness * 0.85);
  // desert pavement: dark, old gravel surfaces on gentle higher ground, cut by pale washes
  float away = 1.0 - saturate(D.a * 2.2 + D.r * 2.0);          // old surfaces survive between the washes
  float pavement = uGeoK.z * band(-0.05, 0.11, tfbm(q, 4.2, 6, 0.6, uSeed + 315u) * 0.35 + region * 1.7 - 0.075 + rel28 * 0.11 + rel9 * 0.05 + fine * 0.05) * (1.0 - sandiness) * band(0.2, 0.08, slope) * away;
  plain = mix(plain, geoNat(PAL_rockDark, vec3(0.105, 0.070, 0.048)), pavement * 0.74);
  vec3 dryG = mix(plain, rockW, E);
  // alluvial fans take the colour of their catchment; young lobes pale, abandoned lobes varnished, streaked downslope
  vec3 fanYoung = mix(srcC, pale, 0.62);
  vec3 fanOld = mix(srcC, geoNat(PAL_rockDark, vec3(0.11, 0.078, 0.055)), 0.45 * uGeoK.z + 0.1);
  vec3 fanC = mix(fanOld, fanYoung, band(-0.11, 0.13, streakR + mid * 0.25 - 0.02));
  dryG = mix(dryG, fanC, saturate(fan * 1.15) * (1.0 - E * 0.4));
  // fines collect in hollows
  dryG = mix(dryG, mix(pale, dryG, 0.3), band(-0.1, -0.7, topo) * (1.0 - E * 0.65) * 0.55);
  // drainage: braided floodplains and washes. Pale sediment on lowlands and dark ground, shadowed incisions in bare rock
  vec3 wash = mix(srcC, pale, 0.7) * 1.06;
  dryG = mix(dryG, mix(dryG, wash, 0.7), saturate(flood * flood * 1.4) * (1.0 - E * 0.7) * uGeoK.w);
  float paleG = band(0.3, 0.44, luma(dryG));
  vec3 chanC = mix(wash, mix(dryG, mix(srcC, sandy, 0.55), 0.5) * vec3(0.8, 0.74, 0.7), paleG);
  chanC = mix(chanC, rockW * 0.58, band(0.35, 0.85, E));
  dryG = mix(dryG, chanC, band(0.04, 0.75, chan) * uGeoK.w);
  // damp, darker banks hug the larger washes
  dryG *= 1.0 - 0.16 * saturate(D.b * 2.0) * band(0.45, 0.95, flood) * (1.0 - band(0.05, 0.4, chan)) * (1.0 - paleG);
  // closed basins: lake-floor mud with old shorelines, evaporite crust in the deepest hollows
  float ring = sin(G.w * 1400.0 + mid * 2.5);
  vec3 mud = geoNat(PAL_saltDirty, vec3(0.43, 0.335, 0.235)) * (1.0 + 0.13 * ring);
  float evap = band(0.007, 0.022, G.w + fine * 0.004) * band(0.36, 0.1, c.moisture);
  dryG = mix(dryG, mix(mud, geoNat(PAL_salt, vec3(0.62, 0.575, 0.49)), evap * 0.85), basin * 0.92);

  // ------------------------------------------------------------------------------------------ humid and cold ground
  vec3 soil = mix(geoNat(PAL_soil, vec3(0.175, 0.115, 0.068)), geoNat(PAL_soilDark, vec3(0.070, 0.050, 0.032)), band(0.35, 0.75, c.moisture - topo * 0.12));
  soil = mix(soil, geoNat(PAL_laterite, vec3(0.23, 0.095, 0.048)), band(19.0, 26.0, T_) * band(0.38, 0.65, c.moisture) * band(-0.05, 0.12, broad + topo * 0.12));
  vec3 humidG = mix(soil, rockW, E);
  vec3 silt = geoNat(PAL_sediment, vec3(0.205, 0.155, 0.095));
  humidG = mix(humidG, mix(silt, srcC, 0.3), saturate(fan * 0.55 + flood * flood * 0.7) * (1.0 - E));
  vec3 g = mix(humidG, dryG, arid);
  float cold = band(4.0, -6.0, T_) * (1.0 - arid * 0.45);
  vec3 scree = geoNat(PAL_scree, vec3(0.245, 0.215, 0.185));
  // scree aprons below the faces and in the hollows of steep country; frost-shattered grey on cold flats
  float talus = saturate(band(0.04, 0.55, -topo) * band(0.04, 0.14, slope) + band(0.06, 0.14, slope) * (1.0 - E) * 0.6) * band(0.05, 0.4, c.t.mountain + band(0.05, 0.2, h) * 0.5);
  vec3 coldG = mix(mix(geoNat(PAL_gravel, vec3(0.16, 0.13, 0.10)), silt, saturate(flood + fan * 0.5)), rockW, E);
  g = mix(g, coldG, cold);
  g = mix(g, scree * (0.92 + streakR * 0.5), talus * (1.0 - arid * 0.7) * 0.75);
  // outwash and moraine along cold drainage
  g = mix(g, geoNat(PAL_riverBed, vec3(0.24, 0.215, 0.185)), saturate(flood * 1.3 - 0.45) * D.b * cold * (1.0 - E) * band(0.08, 0.02, slope));
  // gravity textures down the slopes, and a little grain
  float sl = band(0.04, 0.17, slope);
  float streakL = geoStreak(p, local, 330.0, uSeed + 316u);
  g *= 1.0 + (streakL * 0.55 * sl + streakR * 0.12 + fine * 0.14 + mid * 0.07) * uSurfB.y * 0.75;
  // spurs catch dust-free pale rock, gully floors hold darker debris
  g *= 1.0 + clamp(rel3, -0.6, 0.6) * 0.16 * band(0.03, 0.14, slope);
  s.albedo = g;
  s.roughness = mix(0.81, 0.842, arid);      // below the renderer's sand threshold: only dune fields read as sand
  forest = 0.0;
  cover = 0.0;
#ifdef S_VEGETATION
  {
    // wetness from climate and the lie of the land: water gathers in valleys and drains from spurs and bare rock
    float wet = M + 0.11 * max(-topo, 0.0) - 0.085 * max(topo, 0.0) + 0.09 * (G.x - 0.2) + 0.12 * flood - 0.1 * E + fine * 0.07 + mid * 0.07;
    float Tv = T_ - c.aspect * 3.0 - max(topo, 0.0) * 2.5 + max(-topo, 0.0) * 0.8 + mid * 3.0 + fine * 1.5;
    float growth = band(0.07, 0.36, wet) * band(-7.0, 3.0, Tv);
    float woods = band(0.38, 0.6, wet) * band(-0.5, 5.5, Tv);
    float trop = band(17.0, 23.0, Tv), boreal = band(8.5, 1.0, Tv), tundra = band(1.5, -4.0, Tv);
    float temper = saturate(1.0 - trop - boreal);
    vec3 open_ = mix(PAL_steppe, PAL_grass, band(0.22, 0.5, wet));
    open_ = mix(open_, mix(PAL_savanna, PAL_grass, band(0.4, 0.62, wet)), trop);
    open_ = mix(open_, PAL_grassDry, band(0.0, 0.16, -broad + topo * 0.08) * 0.65);
    open_ = mix(open_, PAL_shrub, band(0.34, 0.16, wet) * (1.0 - tundra));
    vec3 woodT = mix(PAL_forestDry, PAL_forest, band(0.42, 0.62, wet));
    vec3 woodH = mix(mix(PAL_forestDry, PAL_forestTropical, band(0.42, 0.58, wet)), PAL_rainforest, band(0.6, 0.76, wet));
    vec3 wood = (woodT * temper + woodH * trop + PAL_boreal * boreal) / max(temper + trop + boreal, 1e-3);
    wood *= 0.9 * (1.0 + 0.35 * tfbm(p, 45.0, 4, 0.6, uSeed + 317u) + 0.25 * fine);
    open_ *= 1.0 + 0.3 * fine + 0.2 * mid;
    vec3 veg = mix(open_, wood, woods);
    vec3 tund = mix(PAL_tundra, PAL_moss, band(-0.04, 0.12, mid - topo * 0.15));
    veg = mix(veg, tund * (1.0 + 0.35 * fine), tundra * (1.0 - woods * band(-3.0, 1.0, Tv)));
    cover = saturate(growth * 1.3) * uSurfA.x * (1.0 - E * 0.88) * (1.0 - saturate(c.t.sand * 1.3)) * (1.0 - c.t.salt) * (1.0 - basin * arid)
          * (1.0 - c.t.volcanic * band(0.3, 0.8, c.t.heat + 0.5)) * (1.0 - talus * 0.45);
    s.albedo = mix(s.albedo, veg, cover);
    s.mask = cover;
    s.roughness = mix(s.roughness, 0.78, cover);
    forest = woods * cover;
    // gallery growth along the drainage of dry and seasonal country
    float rip = saturate(chan * 1.3 + flood * flood * 0.8) * band(0.7, 0.15, M) * band(0.04, 0.22, M) * band(2.0, 12.0, T_) * uSurfA.x * (1.0 - E);
    s.albedo = mix(s.albedo, mix(PAL_forestDry, PAL_crop, 0.35), saturate(rip * 0.85));
    // wetlands on flat, wet ground
    float marshK = band(0.6, 0.8, wet) * band(0.05, 0.01, slope) * band(0.03, 0.004, h) * band(0.0, 8.0, T_);
    s.albedo = mix(s.albedo, mix(PAL_wetland, PAL_lakeBed * 1.6, band(0.05, 0.16, mid + chan)), saturate(marshK * uSurfA.x * 0.85));
  }
#endif
  // large rivers stay legible through the cover
  s.albedo = mix(s.albedo, mix(silt, pale, arid * (1.0 - cold)) * 0.95, saturate((chan - 0.55) * 1.6) * D.b * (1.0 - s.mask * 0.5) * arid * uGeoK.w);
  rockMask = E * (1.0 - cover);
  s.mask *= 1.0 - E * 0.5;
  // the bedrock under this texel, for sub-texel exposure and bedding at render time (alpha: regional dip)
  gBed = vec4(mix(rockW, rockW * vec3(0.8, 0.82, 0.74), (1.0 - arid) * cover), saturate(tilt / 8.0 + 0.5));
}
`;
})();
