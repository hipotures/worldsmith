// Survey map: an equirectangular chart of the world on screen, kept in step with the globe.
// The baked cube maps are resampled on the GPU into a latitude / longitude grid and read back once per world; every
// layer, the telemetry, the landing-site search and the PNG export are computed from that copy on the CPU (climate,
// plates and winds come from the terrain baker and the hydrology core).  Two-way sync: the chart shows the globe
// camera's centre and visible area, a click or drag on the chart flies the camera.  Public API: ui.survey.
(function () {
  'use strict';
  const WS = window.WS;
  const UI = WS.ui;
  const { v3, m3, clamp, lerp, smoothstep, DEG } = WS.core.math;
  const TAU = Math.PI * 2;

  const CANCEL = { cancelled: true };
  const CHARTABLE = new Set(['terrestrial', 'gas']);
  const FULL = { lon0: -180, lat0: 90, lonSpan: 360, latSpan: 180 };
  const MAX_ZOOM = 24;
  const RELIEF_EXAGGERATION = 7.2; // the globe draws relief about this much taller than life; km values are true scale

  // ============================================================================================ small helpers
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
  const wrap360 = (a) => ((a % 360) + 360) % 360;
  const dirFromLL = (lat, lon) => { const p = lat * DEG, l = lon * DEG, c = Math.cos(p); return [c * Math.cos(l), Math.sin(p), -c * Math.sin(l)]; };
  const llFromDir = (d) => { const n = Math.hypot(d[0], d[1], d[2]) || 1; return [Math.asin(clamp(d[1] / n, -1, 1)) / DEG, Math.atan2(-d[2], d[0]) / DEG]; };
  const gcAngle = (a, b) => Math.acos(clamp(v3.dot(dirFromLL(a[0], a[1]), dirFromLL(b[0], b[1])), -1, 1));
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const toSrgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  const srgbBytes = (lin, k = 1) => lin.slice(0, 3).map((x) => Math.round(255 * clamp(toSrgb(Math.max(0, x * k)), 0, 1)));
  const cssRgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const minus = (s) => String(s).replace(/^-/, '−');
  const commas = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fmtLat = (v, d = 2) => `${Math.abs(v).toFixed(d)}° ${v >= 0 ? 'N' : 'S'}`;
  const fmtLon = (v, d = 2) => `${Math.abs(v).toFixed(d)}° ${v >= 0 ? 'E' : 'W'}`;
  const fmtKm = (v) => { const a = Math.abs(v); const s = a >= 100 ? commas(a) : a.toFixed(a >= 10 ? 1 : 2); return `${v < 0 && +s !== 0 ? '−' : '+'}${s} km`; };
  const fmtDepth = (v) => (v >= 1 ? `${v.toFixed(v >= 10 ? 1 : 2)} km` : `${commas(Math.max(1, v * 1000))} m`);
  const fmtT = (t) => `${minus(commas(t))} °C`;
  const fmtMm = (v) => `${commas(v)} mm/yr`;
  const fmtRange = (km) => (km < 10 ? '<10 km' : `${commas(Math.round(km / 10) * 10)} km`);
  const niceStep = (span, target) => { const raw = span / target, p = Math.pow(10, Math.floor(Math.log10(raw))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p; return 10 * p; };
  /** a key that belongs to the type-browser search or a Tune number field must never become a map shortcut */
  const isTyping = (e) => {
    const t = e.target instanceof Element ? e.target : document.body;
    return t.isContentEditable || !!t.closest('textarea, select, input:not([type="range"]):not([type="checkbox"]):not([type="color"])');
  };

  class Hist { // area weighted histogram for quantiles
    constructor(lo, hi, n) { this.lo = lo; this.hi = hi; this.n = n; this.bins = new Float64Array(n); this.total = 0; }
    add(v, w) { let k = ((v - this.lo) / (this.hi - this.lo) * this.n) | 0; k = k < 0 ? 0 : k >= this.n ? this.n - 1 : k; this.bins[k] += w; this.total += w; }
    q(p) {
      if (!this.total) return 0;
      const t = p * this.total; let a = 0;
      for (let k = 0; k < this.n; k++) { if (a + this.bins[k] >= t) return this.lo + (k + (t - a) / (this.bins[k] || 1)) / this.n * (this.hi - this.lo); a += this.bins[k]; }
      return this.hi;
    }
  }

  // ------------------------------------------------------------------------------------------- colour ramps
  function makeRamp(stops, N = 1024) {
    const pts = stops.map(([p, c]) => [p, rgb(c)]);
    const lo = pts[0][0], hi = pts[pts.length - 1][0], lut = new Uint8Array(N * 3);
    for (let i = 0; i < N; i++) {
      const v = lo + ((hi - lo) * i) / (N - 1);
      let k = 0;
      while (k < pts.length - 2 && v > pts[k + 1][0]) k++;
      const [a, ca] = pts[k], [b, cb] = pts[k + 1], t = clamp((v - a) / (b - a || 1), 0, 1);
      for (let c = 0; c < 3; c++) lut[i * 3 + c] = Math.round(ca[c] + (cb[c] - ca[c]) * t);
    }
    const index = (v) => { let k = ((v - lo) / (hi - lo || 1)) * (N - 1) + 0.5; k = k < 0 ? 0 : k > N - 1 ? N - 1 : k; return (k | 0) * 3; };
    return { lo, hi, lut, index, stops, color: (v) => { const k = index(v); return [lut[k], lut[k + 1], lut[k + 2]]; } };
  }
  const evenRamp = (colors, lo = 0, hi = 1) => makeRamp(colors.map((c, i) => [lo + ((hi - lo) * i) / (colors.length - 1), c]), 512);

  const TEMP_ABS = [[-240, '#12002e'], [-180, '#2a0f5c'], [-110, '#3b1f78'], [-60, '#2f4a9e'], [-35, '#3a74bd'], [-18, '#68a9d6'], [-4, '#bfe1ee'], [4, '#e8f0cd'], [13, '#fbe08e'], [22, '#fcae52'], [31, '#ee6a37'], [42, '#c92b24'], [70, '#8c0f2c'], [180, '#6a0f50'], [500, '#b8401e'], [1000, '#f2901c'], [1600, '#ffd45a'], [2400, '#fff6d8']];
  const TEMP_REL = ['#1d2a6e', '#2f5fae', '#6fa9d4', '#bfe0e4', '#f5e3ac', '#f1a65a', '#d4582f', '#8e1f2a'];
  const RAIN_STOPS = [[0, '#7d5f3e'], [90, '#aa8552'], [240, '#d3b772'], [450, '#d8d68c'], [800, '#9fd18f'], [1300, '#55bda0'], [2000, '#2c92b4'], [3000, '#2e5fae'], [4600, '#3b2a7c']];
  const LAND_RAMPS = {
    life: ['#1f5238', '#3f6f45', '#728a4c', '#a9a35f', '#c4a366', '#a2744b', '#7f5c49', '#9d928a', '#d8d4cf', '#ffffff'],
    arid: ['#5f4130', '#85552f', '#aa6e36', '#c68c47', '#d9ad68', '#e6cb97', '#d6c7b2', '#bdb3ac', '#e2ddd8', '#fbf8f4'],
    airless: ['#29282e', '#403e46', '#58555c', '#6f6b6d', '#87817d', '#a09890', '#b8afa3', '#cdc4b6', '#e2dacd', '#f5efe3'],
    ice: ['#2d4c72', '#40658f', '#5b85ad', '#7ea6c7', '#a3c3da', '#c2d9e8', '#d8e8f2', '#e9f3f9', '#f6fbfd', '#ffffff'],
    cryo: ['#34273d', '#4d3850', '#6c4d5c', '#8b6a6b', '#a78a80', '#bda89b', '#cfc2bb', '#ddd8d8', '#ececf0', '#ffffff'],
    lava: ['#160b0a', '#28100d', '#3f1b13', '#5a281a', '#743a24', '#8e5434', '#a8724d', '#c09470', '#d8b99b', '#efdccb'],
    scorched: ['#2b1a10', '#48291a', '#673b22', '#87522c', '#a46c3a', '#bd884e', '#d1a76a', '#e0c48f', '#ecdcb7', '#f8efda'],
    titan: ['#24170b', '#3e2813', '#5a3b19', '#775021', '#936728', '#ad8135', '#c59d4d', '#d8b96e', '#e8d398', '#f5e9c6'],
  };
  const SEA_RAMPS = {
    water: ['#050f26', '#09214a', '#0e376b', '#155289', '#2371a4', '#4296ba', '#79bccd', '#aeded9'],
    methane: ['#080503', '#130c06', '#21160a', '#32220f', '#463015', '#5d411d'],
    ammonia: ['#071f27', '#0e3844', '#175560', '#24757c', '#409b9c', '#7cc4c0'],
    acid: ['#171f04', '#2a3807', '#43560c', '#627814', '#869a20', '#b2bd3a'],
    tar: ['#040303', '#090706', '#100d0b', '#191513', '#26201c'],
    magma: ['#240501', '#4f0d02', '#872004', '#c03c0a', '#ee6314', '#ff9a30'],
    brine: ['#0a2224', '#103a3d', '#19575a', '#287977', '#479f94', '#82c6b6'],
  };

  // ------------------------------------------------------------------------------------------- biome legend
  const BIOME_LIST = [
    ['deep', 'Abyssal ocean', '#0a2850'], ['ocean', 'Open ocean', '#175289'], ['shelf', 'Shelf sea', '#3a88b6'], ['reef', 'Warm shallows', '#4cc4c0'],
    ['lake', 'Lakes and rivers', '#3f93da'], ['seaice', 'Sea ice', '#cde0ec'], ['icecap', 'Ice sheet', '#f1f7fb'], ['glacier', 'Glaciers', '#b9daf0'], ['snow', 'Snowfields', '#dde6ec'],
    ['magma', 'Molten magma', '#ff6a1c'], ['basalt', 'Basalt crust', '#493b38'], ['ashplain', 'Ash plains', '#746c66'], ['volcanic', 'Volcanic uplands', '#8d4b37'],
    ['rainforest', 'Rainforest', '#17663a'], ['seasonal', 'Seasonal forest', '#37893a'], ['temperate', 'Temperate forest', '#5a8b3d'], ['boreal', 'Boreal forest', '#2f6458'],
    ['wetland', 'Wetland', '#4f8476'], ['savanna', 'Savanna', '#bba740'], ['grassland', 'Grassland', '#a3c15a'], ['shrub', 'Shrubland', '#aa8f4f'], ['steppe', 'Cold steppe', '#b2b07c'],
    ['tundra', 'Tundra', '#98957f'], ['polar', 'Polar desert', '#c9c4b8'], ['hotdesert', 'Hot desert', '#e3af62'], ['sandsea', 'Sand sea', '#f3d083'], ['colddesert', 'Cold desert', '#bca57f'],
    ['rocky', 'Rocky desert', '#9d6b48'], ['badlands', 'Badlands', '#b6513a'], ['salt', 'Salt flats', '#f4ece0'], ['mountain', 'Mountain rock', '#857369'], ['alpine', 'Alpine heights', '#b9b0ab'], ['bare', 'Bare ground', '#99826a'],
    ['regolith', 'Regolith plains', '#8d8782'], ['highland', 'Cratered highlands', '#b7afa4'], ['mare', 'Dark lowland plains', '#4c4a54'], ['ejecta', 'Bright ejecta', '#ddd7ca'], ['rim', 'Scarps and crater walls', '#9a8a7c'], ['metal', 'Metal plains', '#9aa6b4'],
    ['iceplain', 'Ice plains', '#dae7f0'], ['lineae', 'Ridged lineae', '#b36f55'], ['chaos', 'Chaos terrain', '#a5908a'], ['nitrogen', 'Volatile frost plains', '#e4d3c4'], ['tholin', 'Tholin dunes', '#6b3c22'], ['organic', 'Organic plains', '#9c6b37'], ['bedrock', 'Water-ice highlands', '#d5c297'],
    ['urban', 'Urban sprawl', '#c383d8'],
  ];
  const BIOME = {};
  BIOME_LIST.forEach(([id], i) => { BIOME[id] = i; });
  const RENAMES = {
    fungal: { rainforest: 'Fungal jungle', seasonal: 'Mycelial forest', temperate: 'Mycelial forest', boreal: 'Cold spore woods', grassland: 'Spore meadows', savanna: 'Spore plains', shrub: 'Shelf-fungus scrub', wetland: 'Spore marsh', tundra: 'Lichen barrens' },
    bioluminescent: { rainforest: 'Lumen jungle', seasonal: 'Glow forest', temperate: 'Glow forest', boreal: 'Dim glow woods', grassland: 'Phosphor meadows', savanna: 'Phosphor plains', wetland: 'Glow marsh' },
    'hive-world': { rainforest: 'Dense hive tissue', seasonal: 'Hive tissue', temperate: 'Hive tissue', boreal: 'Dormant tissue', grassland: 'Creep plains', savanna: 'Creep plains', shrub: 'Spawning flats', wetland: 'Ichor marsh', lake: 'Ichor pools', ocean: 'Ichor sea', deep: 'Ichor deeps', shelf: 'Ichor shallows' },
    'tomb-world': { hotdesert: 'Ash wastes', colddesert: 'Ash wastes', urban: 'Dead cities', grassland: 'Blighted plains', temperate: 'Dead forest', seasonal: 'Dead forest' },
    'relic-world': { urban: 'Precursor ruins', temperate: 'Overgrown ruins' },
    irradiated: { hotdesert: 'Irradiated flats', colddesert: 'Irradiated flats', bare: 'Glassed ground' },
    'nanite-world': { bare: 'Nanite plains', grassland: 'Nanite fields', mountain: 'Reforming ridges', urban: 'Assembly clusters' },
    'machine-world': { urban: 'Industrial complex', bare: 'Server fields' },
    cybernetic: { urban: 'Circuit grid' },
    ecumenopolis: { urban: 'Megacity', ocean: 'Reservoir seas', lake: 'Reservoirs' },
    crystalline: { bare: 'Crystal fields', rocky: 'Crystal fields', mountain: 'Quartz ridges' },
    carbon: { mountain: 'Carbide ridges', bare: 'Graphite plains', rocky: 'Graphite plains' },
    metallic: { regolith: 'Metal plains', highland: 'Iron highlands', mare: 'Nickel-iron basins' },
  };
  const LIQUID_WORD = { methane: 'Methane', ethane: 'Methane', ammonia: 'Ammonia', acid: 'Acid', 'sulfuric acid': 'Acid', tar: 'Tar', brine: 'Brine', magma: 'Magma' };
  const liquidKey = (name) => {
    const n = String(name || 'water').toLowerCase();
    if (SEA_RAMPS[n]) return n;
    return /meth|ethan|hydrocarb/.test(n) ? 'methane' : /acid|sulf/.test(n) ? 'acid' : /ammon/.test(n) ? 'ammonia' : /tar|oil/.test(n) ? 'tar' : /magma|lava/.test(n) ? 'magma' : 'water';
  };

  const LAYERS = {
    terrestrial: [['color', 'Colour', 'True colour'], ['relief', 'Relief', 'Hypsometric relief'], ['plates', 'Plates', 'Tectonic plates and prevailing winds'], ['biomes', 'Biomes', 'Biomes'], ['temp', 'Temp', 'Surface temperature'], ['rain', 'Rain', 'Annual precipitation'], ['night', 'Night', 'Night lights']],
    gas: [['color', 'Clouds', 'Cloud deck'], ['winds', 'Winds', 'Zonal winds'], ['storms', 'Storms', 'Storm activity'], ['temp', 'Temp', 'Cloud-top temperature']],
  };

  // ================================================================================================ GPU passes
  const DIR_GLSL = `
uniform vec4 uWindow;     // west edge longitude, north edge latitude, longitude and latitude per pixel (radians)
vec3 dirAt(vec2 px) {     // px.y grows southwards, so row 0 of the read-back is the north
  float lon = uWindow.x + px.x * uWindow.z;
  float lat = clamp(uWindow.y - px.y * uWindow.w, -1.570796, 1.570796);
  return vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon));
}
vec2 corner(int i) { return vec2(float(i & 1), float(i >> 1)) * 0.5 - 0.25; }
`;

  const TERRAIN_FS = `
#include "color"
#include "terra-noise"
uniform samplerCube uHeight, uAlbedo, uMaterial, uEmissive, uLights, uClouds, uClimate;
uniform vec2 uSample;     // mip level, ocean enabled
uniform vec3 uSampleExtra; // mip levels of emissive, lights, clouds (soft maps may be smaller than height)
uniform vec3 uLiqAbsorb, uLiqDeep, uLiqSediment, uHaze;
uniform vec3 uTone;       // exposure, city light gain, glow gain
uniform vec2 uLapse;      // lapse rate (deg C per terrain unit), floor the lapse is measured from
layout(location = 0) out vec4 oColor;   // surface colour as seen from straight above (sRGB), a = open liquid
layout(location = 1) out vec4 oMat;     // ice, vegetation cover / inland depth, cloud cover, cirrus
layout(location = 2) out vec4 oGeo;     // height (terrain units), temperature (deg C), moisture, emissive luminance
layout(location = 3) out vec4 oNight;   // night radiance (sRGB), a = river discharge
${DIR_GLSL}
vec3 encode(vec3 c) {
  c = max(c * uTone.x, 0.0);
  c = mix(c, 0.78 + 0.22 * (1.0 - exp(-(c - 0.78) / 0.22)), step(0.78, c));
  return linearToSrgb(c);
}
void main() {
  vec3 col = vec3(0.0), night = vec3(0.0);
  vec4 mat = vec4(0.0);
  vec2 cloud = vec2(0.0);
  float height = 0.0, glow = 0.0;
  float lod = uSample.x;
  for (int i = 0; i < 4; i++) {
    vec3 d = dirAt(gl_FragCoord.xy + corner(i));
    vec3 alb = textureLod(uAlbedo, d, lod).rgb;
    vec4 m = textureLod(uMaterial, d, lod);
    float h = textureLod(uHeight, d, lod).r;
    vec3 surf = alb;
    if (m.r > 0.004) {   // liquid seen from above: the bed through the absorbing column, over the deep colour
      float inland = uSample.y > 0.5 ? smoothstep(0.0016, 0.0045, h) : 1.0;
      float depth = mix(max(-h, 0.00012), clamp(m.a, 0.0, 1.0) * 0.2, inland);
      float sediment = mix(uSample.y > 0.5 ? m.a : 0.12, 0.15, inland);
      vec3 bed = alb * mix(vec3(1.0), vec3(0.85), clamp(depth * 400.0, 0.0, 1.0)) * mix(vec3(1.0), vec3(0.72, 0.66, 0.5), inland);
      vec3 body = mix(mix(uLiqDeep, uLiqSediment, clamp(sediment, 0.0, 1.0)), bed, exp(-uLiqAbsorb * depth));
      surf = mix(alb, body, m.r);
    }
    col += surf;
    vec3 emi = textureLod(uEmissive, d, uSampleExtra.x).rgb;
    night += textureLod(uLights, d, uSampleExtra.y).rgb * uTone.y + emi * uTone.z;
    glow += luma(emi);
    cloud += textureLod(uClouds, d, uSampleExtra.z).rg;
    mat += m;
    height += h;
  }
  col *= 0.25; night *= 0.25; glow *= 0.25; cloud *= 0.25; mat *= 0.25; height *= 0.25;
  // coarse climate, warped exactly as the surface bake warps it, so biome fronts follow the globe
  vec3 p = dirAt(gl_FragCoord.xy);
  vec3 pc = normalize(p + 0.011 * twarp(p, 23.0, 3, uSeed + 31u) + 0.003 * twarp(p, 90.0, 3, uSeed + 32u));
  vec3 pm = normalize(pc + 0.11 * twarp(p, 4.5, 4, uSeed + 36u) + 0.028 * twarp(p, 15.0, 3, uSeed + 37u));
  vec4 cl = textureLod(uClimate, pc, 0.0);
  float base = textureLod(uClimate, pm, 0.0).g;
  float smoothH = textureLod(uClimate, p, 0.0).b;
  float temp = cl.r + uLapse.x * (max(smoothH, uLapse.y) - max(height, uLapse.y));
  float front = clamp(1.0 - abs(base - 0.45) * 2.4, 0.0, 1.0);
  float moist = clamp(base + 0.03 * tfbm(p, 31.0, 4, 0.55, uSeed + 33u) + 0.16 * tfbm(pc, 8.5, 5, 0.58, uSeed + 35u) * (1.0 - abs(base - 0.35))
                      + 0.42 * tfbm(pm, 23.0, 5, 0.62, uSeed + 38u) * front, 0.0, 1.0);
  oColor = vec4(encode(col + uHaze), mat.r);
  oMat = vec4(mat.g, mat.a, cloud);
  oGeo = vec4(height, temp, moist, glow);
  oNight = vec4(linearToSrgb(1.0 - exp(-night * 1.6)), cl.a);
}`;

  const PLATES_FS = `
#include "terra-noise"
#include "terra-sample"
uniform samplerCube uTec0, uTec1, uPlate;
uniform vec2 uTec;        // tectonic grid size, border warp strength (terrain.warp * plate meander)
layout(location = 0) out vec4 oPlate;   // plate id / 255, distance to convergent, divergent, transform edge (/ 0.12 rad)
layout(location = 1) out vec4 oSide;    // overriding side (0.5 = none), convergence rate, divergence rate, collision
${DIR_GLSL}
void main() {
  vec3 p = dirAt(gl_FragCoord.xy);
  // the same domain warp as the elevation bake, so boundaries run along the mountains and ridges they raised
  vec3 tw = normalize(p + uTec.y * (0.075 * twarp(p, 2.6, 4, uSeed + 14u) + 0.028 * twarp(p, 9.0, 4, uSeed + 15u) + 0.008 * twarp(p, 31.0, 3, uSeed + 16u)));
  int f; vec2 st; dirToFace(tw, f, st);
  float N = uTec.x;
  vec2 tc = st * N - 0.5, i0 = floor(tc), t = tc - i0;
  float id[4], w[4];
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(float(k & 1), float(k >> 1));
    id[k] = floor(textureLod(uPlate, faceDirRaw(f, (i0 + o + 0.5) / N), 0.0).r * 255.0 + 0.5);
    vec2 s = mix(1.0 - t, t, o);
    w[k] = s.x * s.y;
  }
  float best = id[0], bestW = -1.0;   // smooth plate outline: the plate with the largest share of the four cells
  for (int k = 0; k < 4; k++) {
    float sum = 0.0;
    for (int j = 0; j < 4; j++) if (id[j] == id[k]) sum += w[j];
    if (sum > bestW) { bestW = sum; best = id[k]; }
  }
  vec4 a = cubeBicubic(uTec0, tw, N), b = cubeBicubic(uTec1, tw, N);
  oPlate = vec4(best / 255.0, clamp(a.y / 0.12, 0.0, 1.0), clamp(b.x / 0.12, 0.0, 1.0), clamp(b.z / 0.12, 0.0, 1.0));
  oSide = vec4(clamp(a.z * 0.5 + 0.5, 0.0, 1.0), a.w, b.y, b.w);
}`;

  const GAS_FS = `
#include "color"
uniform samplerCube uColor, uAux;
uniform float uLod, uUpper;
uniform vec4 uGrade;       // saturation, contrast, brightness, exposure
uniform vec3 uUpperColor;
layout(location = 0) out vec4 oColor;   // cloud deck (sRGB), a = cloud-top height
layout(location = 1) out vec4 oAux;     // upper haze, storm, turbulence, patchiness
${DIR_GLSL}
void main() {
  vec4 c = vec4(0.0), aux = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 d = dirAt(gl_FragCoord.xy + corner(i));
    c += textureLod(uColor, d, uLod);
    aux += textureLod(uAux, d, uLod);
  }
  c *= 0.25; aux *= 0.25;
  vec3 a = max(mix(vec3(luma(c.rgb)), c.rgb, uGrade.x), vec3(0.0));
  a = max(vec3(0.42) * pow(max(a / 0.42, vec3(1e-4)), vec3(uGrade.y)), vec3(0.0)) * uGrade.z;
  a = mix(a, uUpperColor, clamp(aux.r * uUpper * 0.5, 0.0, 0.55)) * uGrade.w;
  a = mix(a, 0.8 + 0.2 * (1.0 - exp(-(a - 0.8) / 0.2)), step(0.8, a));
  oColor = vec4(linearToSrgb(a), c.a);
  oAux = aux;
}`;

  /** Renders a pass at W x H into temporary targets on the engine queue and reads every target back through a PBO. */
  class Reader {
    constructor(engine) { this.engine = engine; this.clim = null; this.tec = null; }
    async pass(source, name, W, H, formats, uniforms, alive) {
      const { glu, queue } = this.engine, gl = glu.gl;
      const program = WS.core.Passes.screen(glu, source, { name });
      await WS.core.Passes.ready(glu, [program]);
      if (!alive()) throw CANCEL;
      const sizes = formats.map((f) => W * H * (f === 'rgba32f' ? 16 : 4));
      const job = await new Promise((resolve, reject) => {
        queue.push(() => {
          let targets = [], pbo = null;
          try {
            if (!alive()) { reject(CANCEL); return; }
            const values = uniforms();
            targets = formats.map((f) => glu.texture2D({ width: W, height: H, format: f, filter: 'nearest' }));
            glu.resetState();
            glu.framebuffer(targets);
            program.use().set(values);
            glu.drawFullscreen();
            pbo = gl.createBuffer();
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
            gl.bufferData(gl.PIXEL_PACK_BUFFER, sizes.reduce((a, b) => a + b, 0), gl.STREAM_READ);
            let offset = 0;
            formats.forEach((f, i) => {
              gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
              gl.readPixels(0, 0, W, H, gl.RGBA, f === 'rgba32f' ? gl.FLOAT : gl.UNSIGNED_BYTE, offset);
              offset += sizes[i];
            });
            const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            gl.flush();
            resolve({ pbo, sync });
            pbo = null; // the caller owns the buffer once the job resolves
          } catch (e) { reject(e); }
          finally {
            // a cancelled or failed pass must not strand render targets or pack buffers on the GPU
            gl.readBuffer(gl.COLOR_ATTACHMENT0);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            targets.forEach((t) => t.dispose());
            if (pbo) gl.deleteBuffer(pbo);
          }
        }, { cost: 2, owner: this });
      });
      let out = null;
      try {
        for (let i = 0; i < 4000 && gl.clientWaitSync(job.sync, 0, 0) === gl.TIMEOUT_EXPIRED; i++) await sleep(4);
        if (alive()) {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.pbo);
          let offset = 0;
          out = formats.map((f, i) => {
            const a = f === 'rgba32f' ? new Float32Array(W * H * 4) : new Uint8Array(W * H * 4);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, offset, a);
            offset += sizes[i];
            return a;
          });
        }
      } finally {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteSync(job.sync);
        gl.deleteBuffer(job.pbo);
      }
      if (!out) throw CANCEL;
      return out;
    }
    /** hydrology climate on a cube map: temperature, moisture, smoothed height, river discharge */
    climate(world) {
      const baker = world.inst.baker;
      if (this.clim && this.clim.baker === baker && this.clim.version === baker.version) return this.clim.tex;
      this.clim?.tex.dispose();
      const c = baker.climate, H = c ? c.H : 16;
      const tex = this.engine.glu.textureCube({ size: H, format: 'rgba16f' });
      const cl = baker.spec.climate, tidal = world.spec.display.tidallyLocked;
      for (let f = 0; f < 6; f++) {
        const data = new Float32Array(H * H * 4), base = f * H * H;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < H; x++) {
            const k = y * H + x, i = base + k;
            if (c) {
              const l = x > 0 ? i - 1 : i, r = x < H - 1 ? i + 1 : i, d = y > 0 ? i - H : i, u = y < H - 1 ? i + H : i;
              data.set([c.temperature[i], c.moisture[i], (c.height[i] * 4 + c.height[l] + c.height[r] + c.height[d] + c.height[u]) / 8, c.flow[i]], k * 4);
            } else { // no hydrology fields (foreign baker): latitude bands from the spec
              const p = WS.core.math.cubeDir(f, (x + 0.5) / H, (y + 0.5) / H);
              const w = tidal ? 1 - smoothstep(-0.35, 1, p[0]) : Math.pow(Math.abs(p[1]), 2.2);
              data.set([lerp(cl.equatorTemp, cl.poleTemp, w), cl.humidity * 0.7, 0, 0], k * 4);
            }
          }
        }
        tex.upload(data, { face: f });
      }
      this.clim = { baker, version: baker.version, tex };
      return tex;
    }
    tectonics(world) {
      const baker = world.inst.baker, layout = baker.layout;
      if (this.tec && this.tec.layout === layout && this.tec.version === baker.version) return this.tec;
      this.disposeTec();
      const N = layout.size, glu = this.engine.glu;
      const t = { layout, version: baker.version, a: glu.textureCube({ size: N, format: 'rgba16f' }), b: glu.textureCube({ size: N, format: 'rgba16f' }), id: glu.textureCube({ size: N, format: 'r8', filter: 'nearest' }) };
      for (let f = 0; f < 6; f++) {
        t.a.upload(layout.faces[0][f], { face: f });
        t.b.upload(layout.faces[1][f], { face: f });
        const ids = new Uint8Array(N * N);
        for (let k = 0; k < N * N; k++) ids[k] = layout.tectonics.plate[f * N * N + k];
        t.id.upload(ids, { face: f });
      }
      this.tec = t;
      return t;
    }
    disposeTec() { if (this.tec) { this.tec.a.dispose(); this.tec.b.dispose(); this.tec.id.dispose(); this.tec = null; } }
    release() { this.clim?.tex.dispose(); this.clim = null; this.disposeTec(); }

    async terrain(world, rect, W, H, alive) {
      const inst = world.inst;
      const N = inst.baker.textures.height.width;
      const lodOf = (size) => Math.max(0, Math.log2((rect.latSpan * DEG) / H * 0.5 / (2 / size)));
      const lod = lodOf(N);
      const [color, mat, geo, night] = await this.pass(TERRAIN_FS, 'survey-terrain', W, H, ['rgba8', 'rgba8', 'rgba32f', 'rgba8'], () => {
        const t = inst.baker.textures, o = world.optics;
        return {
          uHeight: t.height, uAlbedo: t.albedo, uMaterial: t.material, uEmissive: t.emissive, uLights: t.lights, uClouds: t.clouds,
          uClimate: this.climate(world),
          uWindow: windowOf(rect, W, H), uSample: [lod, world.ocean ? 1 : 0],
          uSampleExtra: [lodOf(t.emissive.width), lodOf(t.lights.width), lodOf(t.clouds.width)],
          uLiqAbsorb: o.absorb, uLiqDeep: o.deep, uLiqSediment: o.sediment, uHaze: world.haze,
          uTone: [world.exposure, 2.2, 0.9], uLapse: [inst.baker.spec.climate.lapseRate, world.ocean ? 0 : -10],
          uSeed: world.spec.noiseSeed >>> 0, uCorners: 8, uFootprint: 1.65 / N,
        };
      }, alive);
      return makeTile(rect, W, H, { color, mat, geo, night });
    }
    async plates(world, tile, alive) {
      const N = world.inst.baker.textures.height.width;
      const [plate, side] = await this.pass(PLATES_FS, 'survey-plates', tile.W, tile.H, ['rgba8', 'rgba8'], () => {
        const t = this.tectonics(world);
        const warp = (world.inst.baker.spec.terrain?.warp ?? 0) * (WS.gen.terrain.tectonicParams?.(world.inst.baker.spec)?.warp ?? 0);
        return { uTec0: t.a, uTec1: t.b, uPlate: t.id, uTec: [t.layout.size, warp], uWindow: windowOf(tile, tile.W, tile.H), uSeed: world.spec.noiseSeed >>> 0, uCorners: 8, uFootprint: 1.65 / N };
      }, alive);
      tile.plate = plate;
      tile.side = side;
    }
    async gas(world, rect, W, H, alive) {
      const inst = world.inst;
      const N = inst.baker.textures.color.width;
      const lod = Math.max(0, Math.log2((rect.latSpan * DEG) / H * 0.5 / (2 / N)));
      const [color, aux] = await this.pass(GAS_FS, 'survey-gas', W, H, ['rgba8', 'rgba8'], () => {
        const t = inst.baker.textures, g = inst.spec.gas || {}, r = g.render || {}, c = g.clouds || {};
        return { uColor: t.color, uAux: t.aux, uLod: lod, uWindow: windowOf(rect, W, H), uGrade: [r.saturation ?? 1, r.contrast ?? 1, r.brightness ?? 1, 1.05], uUpperColor: c.color || [0.9, 0.9, 0.9], uUpper: c.upper ?? 0 };
      }, alive);
      return makeTile(rect, W, H, { color, aux });
    }
  }
  const windowOf = (r, W, H) => [r.lon0 * DEG, r.lat0 * DEG, (r.lonSpan * DEG) / W, (r.latSpan * DEG) / H];
  const makeTile = (rect, W, H, data) => ({ lon0: rect.lon0, lat0: rect.lat0, lonSpan: rect.lonSpan, latSpan: rect.latSpan, W, H, dLon: rect.lonSpan / W, dLat: rect.latSpan / H, layers: new Map(), ...data });
  /** a texel of the ocean: open liquid near or below sea level, or sea ice resting on a drowned floor */
  const isSea = (w, h, liquid) => w.ocean && (h < -0.003 || (liquid > 0.5 && h < 0.0022));
  /** pixel index of a position, or -1 outside the tile */
  function pixelAt(tile, lat, lon) {
    let dx = wrap360(lon - tile.lon0);
    if (tile.lonSpan >= 359.99) dx %= 360;
    const x = Math.floor(dx / tile.dLon), y = Math.floor((tile.lat0 - lat) / tile.dLat);
    if (x < 0 || x >= tile.W || y < 0 || y >= tile.H) return -1;
    return Math.min(tile.H - 1, Math.max(0, y)) * tile.W + x;
  }

  // ============================================================================================== world model
  /** everything about the world on screen that the analysis needs, gathered from the spec and the renderer */
  function makeWorld(inst) {
    const spec = inst.__spec, phys = spec.physical || {};
    const R = phys.radiusKm || 6371;
    const w = { inst, spec, phys, R, type: spec.typeId, name: spec.name, gas: spec.family === 'gas' };
    return w.gas ? gasWorld(w) : terrainWorld(w);
  }

  function terrainWorld(w) {
    const { inst, spec, phys } = w;
    const bs = inst.baker.spec || spec, params = inst.params || {};
    const climate = inst.baker.climate || null;
    const ocean = !!bs.ocean?.enabled;
    const liquid = phys.liquid || (ocean ? bs.ocean.liquid : null) || (bs.terrain?.lava?.enabled ? 'magma' : null);
    const pressure = phys.pressureBar ?? 1;
    const airless = pressure < 0.01;
    const mean = phys.meanTempC ?? 15;
    const lava = !!(bs.terrain?.lava?.enabled || liquid === 'magma');
    const scheme = lava ? 'lava' : bs.terrain?.iceShell?.enabled ? 'ice' : liquid === 'methane' ? 'titan' : airless ? 'airless' : mean > 90 ? 'scorched' : mean < -110 ? 'cryo' : (bs.surface?.vegetation ?? 0) > 0.12 ? 'life' : 'arid';
    const lk = liquidKey(lava ? 'magma' : liquid);
    const optics = params.ocean?.optics || { absorb: [900, 170, 85], deep: [0.0016, 0.0115, 0.033], sediment: [0.11, 0.092, 0.047] };
    const tau = !airless && params.atmosphere?.enabled !== false ? params.atmosphere?.rayleigh?.tau || [0.05, 0.11, 0.23] : [0, 0, 0];
    const haze = tau.map((t) => Math.min(0.03, t * 0.07));
    const dry = airless || lava || (mean > 140 && lk !== 'acid');
    const factor = { water: 1, brine: 0.5, methane: 0.16, ammonia: 0.45, acid: 0.35, tar: 0.06 }[lk] ?? 1;
    const names = Object.assign({}, RENAMES[WS.gen.baseOf(spec)]);
    if (lk !== 'water' && lk !== 'magma') {
      const word = LIQUID_WORD[lk] || 'Liquid';
      for (const [id, label] of [['deep', 'deeps'], ['ocean', 'seas'], ['shelf', 'shallows'], ['lake', 'lakes'], ['reef', 'shallows']]) names[id] = names[id] || `${word} ${label}`;
    }
    return Object.assign(w, {
      bs, climate, ocean, liquid, lk, airless, lava, scheme, pressure,
      unitKm: ((bs.terrain?.heightScale ?? 0.009) * w.R) / RELIEF_EXAGGERATION,
      datum: climate?.datum || 0,
      civ: bs.surface?.civilization || 0,
      optics, haze, exposure: 1.25 * (spec.display?.exposure ?? 1),
      precip: dry ? null : { factor, word: lk === 'water' || lk === 'magma' ? 'rain' : `${(LIQUID_WORD[lk] || 'liquid').toLowerCase()} rain` },
      cube: inst.baker.textures.height.width,
      tectonics: inst.baker.layout?.tectonics || null,
      clouds: params.clouds && params.clouds.enabled && params.clouds.opacity > 0 && params.clouds.amount > 0 ? params.clouds : null,
      landRamp: evenRamp(LAND_RAMPS[LAND_RAMPS[scheme] ? scheme : 'arid']),
      seaRamp: evenRamp(SEA_RAMPS[lk]),
      names,
      biomeName(code) { const [id, label] = BIOME_LIST[code] || ['bare', 'Bare ground']; return this.names[id] || label; },
    });
  }

  /** zone / belt names in the usual Jovian convention, from the band table the cloud deck was baked from */
  function gasBands(spec) {
    const list = (spec.gas?.bands || []).slice().sort((p, q) => p.a - q.a);
    if (list.length < 2) return [{ a: -90, b: 90, belt: false, name: 'Equatorial Zone', short: 'Eq. Zone' }];
    const raw = list.map((b, i) => ({ a: i === 0 ? -90 : b.a, b: i === list.length - 1 ? 90 : list[i + 1].a, belt: b.h < 0.5 }));
    const merged = [];
    for (const b of raw) {
      const last = merged[merged.length - 1];
      if (last && last.belt === b.belt && !(b.a < 0 && b.b > 0) && !(last.a < 0 && last.b > 0)) last.b = b.b;
      else merged.push({ ...b });
    }
    const eq = merged.find((b) => b.a <= 0 && b.b > 0) || merged[Math.floor(merged.length / 2)];
    const grade = ['Tropical', 'Temperate', 'North Temperate', 'High Temperate', 'Subpolar'];
    for (const dir of [1, -1]) {
      const hemi = dir > 0 ? 'North' : 'South';
      let k = merged.indexOf(eq) + dir, belts = 0, zones = 0;
      for (; k >= 0 && k < merged.length; k += dir) {
        const b = merged[k], mid = Math.abs((b.a + b.b) / 2);
        if (mid > 60) { b.name = `${hemi} Polar Region`; continue; }
        const n = b.belt ? belts++ : zones++;
        if (b.belt) b.name = n === 0 ? `${hemi} Equatorial Belt` : n === 1 ? `${hemi} Temperate Belt` : `${hemi} ${grade[Math.min(4, n + 1)]} Belt`;
        else b.name = n === 0 ? `${hemi} Tropical Zone` : n === 1 ? `${hemi} Temperate Zone` : `${hemi} ${grade[Math.min(4, n + 1)]} Zone`;
      }
    }
    eq.name = eq.belt ? 'Equatorial Belt' : 'Equatorial Zone';
    for (const b of merged) {
      b.name = b.name || (b.belt ? 'Belt' : 'Zone');
      b.short = b.name.replace('North ', 'N ').replace('South ', 'S ').replace('Equatorial', 'Eq.').replace('Temperate', 'Temp.').replace('Tropical', 'Trop.').replace(' Region', '');
    }
    return merged;
  }
  const GAS_WIND = { 'gas-giant': 150, 'cold-gas-giant': 130, 'temperate-gas-giant': 190, 'ice-giant': 420, 'hot-gas-giant': 950, 'hot-jupiter': 2400, 'gas-methane': 380, 'gas-hydrogen': 240, 'gas-helium': 130 };
  function gasWorld(w) {
    const { spec, phys } = w;
    const jets = (spec.gas?.flow?.jets || []).slice().sort((a, b) => a[0] - b[0]);
    if (jets.length < 2) jets.splice(0, jets.length, [-90, 0], [0, 1], [90, 0]);
    const peak = Math.max(1e-3, ...jets.map((j) => Math.abs(j[1])));
    const speed = (GAS_WIND[WS.gen.baseOf(spec)] || 200) * (0.85 + 0.3 * ((spec.noiseSeed % 997) / 997));
    const jet = (lat) => {
      let k = 0;
      while (k < jets.length - 2 && lat > jets[k + 1][0]) k++;
      const [a, ua] = jets[k], [b, ub] = jets[k + 1], t = clamp((lat - a) / (b - a || 1), 0, 1);
      return (lerp(ua, ub, t * t * (3 - 2 * t)) / peak) * (1 - smoothstep(80, 89.5, Math.abs(lat)));
    };
    const th = spec.gas?.thermal || {};
    const mean = phys.meanTempC ?? -140;
    const bands = gasBands(spec);
    const storms = (spec.gas?.storms || []).map((s) => ({ lat: s.lat, lon: wrap180(s.lon / DEG), size: Math.max(s.a, s.b) * w.R, kind: s.kind, a: s.a }))
      .sort((p, q) => q.a - p.a);
    return Object.assign(w, {
      jet, peakMs: speed, bands, storms,
      windMs: (lat) => jet(lat) * speed,
      bandAt: (lat) => bands.find((b) => lat >= b.a && lat < b.b) || bands[bands.length - 1] || { name: 'Cloud deck', short: 'Clouds' },
      temp(lat, height, sunDot) {
        if (th.mode === 2) { const day = Math.pow(Math.max(0, sunDot), 0.35); return lerp(th.nightT, th.dayT, day) - 273.15 + (0.5 - height) * 90; }
        const s = Math.sin(lat * DEG);
        return mean + (0.5 - height) * Math.min(24, 6 + Math.abs(mean) * 0.08) - 7 * (s * s - 0.33);
      },
      tidal: !!spec.display?.tidallyLocked,
      tectonics: null, clouds: null,
    });
  }

  // ================================================================================================= analysis
  /** area weighted statistics of the base tile, the temperature calibration and the biome classifier */
  function analyseTerrain(w, tile) {
    const { W, H, geo, color, mat, night, lat0, dLat, dLon } = tile;
    const U = w.unitKm, datum = w.datum, R = w.R;
    const elev = new Hist(-90, 110, 4000), depth = new Hist(0, 100, 2000), temp = new Hist(-320, 2400, 2720), lum = new Hist(0, 1, 256), nlum = new Hist(0, 1, 256), slope = new Hist(0, 1.2, 4800), sea = new Hist(0, 5000, 500);
    let tSum = 0, area = 0, land = 0, wet = 0, ice = 0, lit = 0, glow = 0;
    for (let y = 1; y < H - 1; y += 2) {
      const lat = (lat0 - (y + 0.5) * dLat) * DEG, a = Math.max(0.002, Math.cos(lat));
      const dx = R * Math.max(a, 0.12) * dLon * DEG, dy = R * dLat * DEG;
      for (let x = 1; x < W - 1; x += 2) {
        const i = y * W + x, h = geo[i * 4], T = geo[i * 4 + 1], liquid = color[i * 4 + 3] > 127;
        area += a; tSum += T * a; temp.add(T, a);
        if (mat[i * 4] > 127) ice += a;
        if (night[i * 4] + night[i * 4 + 1] + night[i * 4 + 2] > 96 && geo[i * 4 + 3] < 0.01) lit += a;
        nlum.add(Math.max(night[i * 4], night[i * 4 + 1], night[i * 4 + 2]) / 255, a);
        if (geo[i * 4 + 3] > 0.03) glow += a;
        if (liquid || isSea(w, h, 0)) { wet += a; if (h < 0) depth.add(-h * U, a); continue; }
        land += a;
        elev.add((h - datum) * U, a);
        lum.add((0.2126 * color[i * 4] + 0.7152 * color[i * 4 + 1] + 0.0722 * color[i * 4 + 2]) / 255, a);
        const sx = ((geo[(i + 1) * 4] - geo[(i - 1) * 4]) * U) / (2 * dx), sy = ((geo[(i - W) * 4] - geo[(i + W) * 4]) * U) / (2 * dy);
        slope.add(Math.hypot(sx, sy), a);
      }
    }
    const st = {
      land: land / area, water: wet / area, ice: ice / area, lit: lit / area, glow: glow / area,
      climMean: tSum / area, climLo: temp.q(0.004), climHi: temp.q(0.996),
      landMin: elev.q(0.003), landMax: elev.q(0.997), e30: elev.q(0.3), e65: elev.q(0.65), e72: elev.q(0.72), e86: elev.q(0.86), e965: elev.q(0.965),
      depthMax: Math.max(U * 0.05, depth.q(0.992)),
      lum30: lum.q(0.3), lum93: lum.q(0.93),
      nightHi: nlum.q(0.995) * 255, nightDense: clamp(nlum.q(0.8) * 1.4, 0, 1), // high when most of the globe is lit
      s85: slope.q(0.85), s93: slope.q(0.93),
      exaggeration: clamp(0.5 / Math.max(slope.q(0.88), 1e-6), 2, 220),
      baseDLat: dLat,
    };
    const span = Math.max(0.4, st.landMax - Math.max(st.landMin, w.ocean ? 0 : st.landMin));
    st.contour = niceStep(span, 9);
    w.stats = st;
    // night radiance is baked with a global gain, so bright city worlds clip to white; expand dim worlds and
    // roll off this world's own bright tail instead, keeping both the city blocks and the dim hinterland readable
    const gain = st.nightHi > 8 ? clamp(185 / st.nightHi, 0.35, 4) : 1;
    w.nightDense = st.nightDense || 0;
    w.nightTone = (v) => {
      const x = clamp((v * gain) / 255, 0, 4);
      let y = x <= 0.72 ? x : 0.72 + 0.28 * (1 - Math.exp(-(x - 0.72) / 0.28));
      // a city world is lit everywhere: push the common glow down so streets and hubs still read
      const dense = st.nightDense || 0;
      if (dense > 0) y = Math.pow(Math.min(1, y), 1 + 0.9 * dense) * (1 - 0.06 * dense);
      return Math.min(255, Math.round(y * 255));
    };
    // temperature shown to the player: the climate pattern, calibrated to the world's published figures
    const p = w.phys, mean = p.meanTempC ?? st.climMean;
    if (Math.abs(mean - st.climMean) <= 15) w.tempOf = (T) => T + (mean - st.climMean);
    else {
      const lo = p.minTempC ?? mean - 40, hi = p.maxTempC ?? mean + 40;
      const k = clamp(((hi - lo) / Math.max(10, st.climHi - st.climLo)) * 0.7, 0.2, 1.3);
      w.tempOf = (T) => clamp(mean + (T - st.climMean) * k, lo, hi);
    }
    const magmaT = clamp(p.maxTempC ?? 1100, 750, 1500);
    w.surfaceTemp = (T, e) => (e > 0.03 && (w.lava || e > 0.2) ? lerp(Math.max(500, w.tempOf(T)), magmaT, clamp(e * 2.5, 0, 1)) : w.tempOf(T));
    w.rainOf = (m, T) => (w.precip ? Math.round(((18 + 3300 * Math.pow(clamp(m, 0, 1), 1.75)) * clamp((T + 22) / 46, 0.08, 1.12) * w.precip.factor) / 5) * 5 : null);
    const tLo = w.tempOf(st.climLo), tHi = w.tempOf(st.climHi);
    st.tempLo = Math.min(tLo, tHi); st.tempHi = Math.max(tLo, tHi);
    st.tempRelative = st.tempHi - st.tempLo < 28;
    w.tempRamp = st.tempRelative ? evenRamp(TEMP_REL, st.tempLo - 1, st.tempHi + 1) : makeRamp(TEMP_ABS, 4096);
    w.rainRamp = makeRamp(RAIN_STOPS);
    w.classify = classifier(w);
  }

  /** biome / surface unit of one pixel, from what the globe actually shows (masks, colour) plus the climate */
  function classifier(w) {
    const st = w.stats, B = BIOME, U = w.unitKm, scheme = w.scheme, crater = w.bs.terrain?.craters?.density > 0;
    return (t, i, slope) => {
      const c = t.color, m = t.mat, g = t.geo;
      const h = g[i * 4], T = g[i * 4 + 1], moist = g[i * 4 + 2], e = g[i * 4 + 3];
      const water = c[i * 4 + 3] / 255, ice = m[i * 4] / 255, cover = m[i * 4 + 1] / 255;
      const r = c[i * 4] / 255, gr = c[i * 4 + 1] / 255, b = c[i * 4 + 2] / 255;
      if (e > 0.035 && (w.lava || e > 0.25)) return B.magma;
      if (water > 0.5 || isSea(w, h, water)) {
        if (ice > 0.5) return B.seaice;
        if (w.lava) return B.magma;
        if (!w.ocean || h > 0.0022) return B.lake;
        const depth = -h * U;
        if (depth < 0.32) return w.lk === 'water' && T > 22 && depth < 0.14 && (w.bs.surface?.reefs ?? 0) > 0 ? B.reef : B.shelf;
        return depth < 3.4 ? B.ocean : B.deep;
      }
      const lum = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
      const elev = (h - w.datum) * U;
      if (ice > 0.55) {
        if (scheme === 'ice') return r > b * 1.12 ? B.lineae : slope > st.s93 ? B.chaos : B.iceplain;
        if (scheme === 'cryo') return r > b * 1.22 ? B.tholin : B.nitrogen;
        if (elev > st.e86) return B.glacier;
        return ice > 0.85 && T < -9 ? B.icecap : B.snow;
      }
      if (w.civ > 0 && e < 0.01 && t.night[i * 4] + t.night[i * 4 + 1] + t.night[i * 4 + 2] > 150) return B.urban;
      switch (scheme) {
        case 'airless':
          if (w.type === 'metallic' && r < b * 1.08) return elev > st.e72 ? B.highland : B.metal;
          if (slope > st.s93 && crater) return B.rim;
          if (lum > st.lum93) return B.ejecta;
          if (lum < st.lum30 && elev < st.e65) return B.mare;
          return elev > st.e65 ? B.highland : B.regolith;
        case 'ice':
          return r > b * 1.14 ? B.lineae : slope > st.s93 ? B.chaos : B.iceplain;
        case 'cryo':
          if (r > b * 1.25 && lum < 0.45) return B.tholin;
          if (slope > st.s93) return B.rim;
          return elev > st.e72 ? B.highland : lum > st.lum30 ? B.nitrogen : B.regolith;
        case 'titan':
          if (lum < st.lum30 && elev < st.e65) return B.tholin;
          return elev > st.e72 ? B.bedrock : B.organic;
        case 'lava':
          if (elev > st.e86 || slope > st.s93) return B.volcanic;
          return lum < st.lum30 + 0.03 ? B.basalt : B.ashplain;
        case 'scorched':
          if (elev > st.e86 || slope > st.s93) return B.mountain;
          if (lum < st.lum30) return B.basalt;
          return lum > st.lum93 ? B.salt : B.rocky;
        default: break;
      }
      // worlds with a climate: heights first, then ground cover, temperature and moisture
      const high = elev > st.e965 || (elev > st.e86 && slope > st.s93);
      if (high && cover < 0.45) return T < -3 ? B.alpine : B.mountain;
      const sat = (Math.max(r, gr, b) - Math.min(r, gr, b)) / Math.max(0.01, Math.max(r, gr, b));
      if (lum > 0.66 && sat < 0.2 && cover < 0.12 && T > -4) return B.salt;
      if (cover >= 0.24 && moist > 0.8 && elev - Math.min(0, st.landMin) < Math.max(0.12, st.e30) && T > 6) return B.wetland;
      if (cover >= 0.42) {
        if (T >= 20) return moist > 0.66 ? B.rainforest : moist > 0.46 ? B.seasonal : B.savanna;
        if (T >= 7) return moist > 0.42 ? B.temperate : B.grassland;
        if (T >= -5) return moist > 0.34 ? B.boreal : B.steppe;
        return B.tundra;
      }
      if (cover >= 0.13) {
        if (T >= 19) return B.savanna;
        if (T >= 7) return moist < 0.3 ? B.shrub : B.grassland;
        if (T >= -5) return B.steppe;
        return B.tundra;
      }
      if (T < -7) return B.polar;
      if (slope > st.s93) return B.badlands;
      if (lum < 0.24) return B.rocky;
      if (r > b * 1.38 && lum > 0.46 && T > 12) return B.sandsea;
      if (moist < 0.26) return T >= 15 ? B.hotdesert : B.colddesert;
      return B.bare;
    };
  }

  /** biome code per pixel (in slices, so the page stays responsive) */
  async function classifyTile(w, tile, alive) {
    if (tile.classes) return;
    const { W, H, geo, lat0, dLat, dLon } = tile, U = w.unitKm, R = w.R;
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H;) {
      for (const end = Math.min(H, y + 192); y < end; y++) {
        const lat = (lat0 - (y + 0.5) * dLat) * DEG;
        const dx = R * Math.max(Math.cos(lat), 0.12) * dLon * DEG, dy = R * dLat * DEG;
        // slopes at the base tile's scale, so classification does not change when zooming in
        const step = Math.max(1, Math.round((w.stats.baseDLat || dLat) / dLat));
        for (let x = 0, i = y * W; x < W; x++, i++) {
          const l = x >= step ? i - step : i, r = x < W - step ? i + step : i, u = y >= step ? i - step * W : i, d = y < H - step ? i + step * W : i;
          const sx = ((geo[r * 4] - geo[l * 4]) * U) / (2 * step * dx), sy = ((geo[u * 4] - geo[d * 4]) * U) / (2 * step * dy);
          out[i] = w.classify(tile, i, Math.hypot(sx, sy));
        }
      }
      await sleep(0);
      if (!alive()) throw CANCEL;
    }
    tile.classes = out;
  }

  function biomeAreas(w, tile) {
    const area = new Float64Array(BIOME_LIST.length);
    let total = 0;
    for (let y = 0; y < tile.H; y += 2) {
      const a = Math.cos((tile.lat0 - (y + 0.5) * tile.dLat) * DEG);
      for (let x = 0; x < tile.W; x += 2) { area[tile.classes[y * tile.W + x]] += a; total += a; }
    }
    return [...area].map((a, code) => ({ code, share: a / total })).filter((e) => e.share > 0.0015).sort((p, q) => q.share - p.share);
  }

  // ----------------------------------------------------------------------------- coarse grid, distances, sites
  const GW = 512, GH = 256;
  function summaryGrid(w, tile) {
    const sx = Math.max(1, Math.round(tile.W / GW)), sy = Math.max(1, Math.round(tile.H / GH));
    const n = GW * GH;
    const g = { water: new Float32Array(n), ice: new Float32Array(n), elev: new Float32Array(n), lo: new Float32Array(n), hi: new Float32Array(n), T: new Float32Array(n), m: new Float32Array(n), glow: new Float32Array(n), cls: new Uint8Array(n), river: new Float32Array(n) };
    const tally = new Map(); // dry-land classes of one cell
    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const k = y * GW + x;
        let water = 0, ice = 0, h = 0, lo = 1e9, hi = -1e9, T = 0, m = 0, e = 0, river = 0, c = 0, ground = -1, most = 0;
        tally.clear();
        for (let j = 0; j < sy; j++) {
          for (let ii = 0; ii < sx; ii++) {
            const i = Math.min(tile.H - 1, y * sy + j) * tile.W + Math.min(tile.W - 1, x * sx + ii);
            const wet = tile.color[i * 4 + 3] / 255, hh = tile.geo[i * 4];
            const surf = ((hh < 0 && w.ocean ? 0 : hh) - w.datum) * w.unitKm;
            water += isSea(w, hh, 0) ? 1 : wet; ice += tile.mat[i * 4] / 255; h += surf; lo = Math.min(lo, surf); hi = Math.max(hi, surf);
            if (wet < 0.5 && !isSea(w, hh, 0)) { const code = tile.classes[i], n = (tally.get(code) || 0) + 1; tally.set(code, n); if (n > most) { most = n; ground = code; } }
            T += tile.geo[i * 4 + 1]; m += tile.geo[i * 4 + 2]; e = Math.max(e, tile.geo[i * 4 + 3]); river = Math.max(river, tile.night[i * 4 + 3] / 255); c++;
          }
        }
        g.water[k] = water / c; g.ice[k] = ice / c; g.elev[k] = h / c; g.lo[k] = lo; g.hi[k] = hi; g.T[k] = w.tempOf(T / c); g.m[k] = m / c; g.glow[k] = e; g.river[k] = river;
        g.cls[k] = ground >= 0 ? ground : tile.classes[Math.min(tile.H - 1, y * sy + (sy >> 1)) * tile.W + Math.min(tile.W - 1, x * sx + (sx >> 1))];
      }
    }
    return g;
  }
  /** great-circle-ish distance (km) from every grid cell to the nearest source cell (chamfer sweeps, wrapping) */
  function distanceKm(w, isSource) {
    const d = new Float32Array(GW * GH).fill(1e7);
    let any = false;
    for (let k = 0; k < d.length; k++) if (isSource(k)) { d[k] = 0; any = true; }
    if (!any) return d;
    const dy = (w.R * Math.PI) / GH;
    const row = Array.from({ length: GH }, (_, y) => { const dx = w.R * Math.max(0.02, Math.cos(((y + 0.5) / GH - 0.5) * Math.PI)) * ((2 * Math.PI) / GW); return [dx, Math.hypot(dx, dy)]; });
    for (let pass = 0; pass < 2; pass++) {
      for (const dir of [1, -1]) {
        for (let n = 0; n < GH; n++) {
          const y = dir > 0 ? n : GH - 1 - n, [dx, dg] = row[y], py = y - dir;
          for (let m = 0; m < GW; m++) {
            const x = dir > 0 ? m : GW - 1 - m, k = y * GW + x, px = (x - dir + GW) % GW, nx = (x + dir + GW) % GW;
            let v = d[k];
            v = Math.min(v, d[y * GW + px] + dx);
            if (py >= 0 && py < GH) v = Math.min(v, d[py * GW + x] + dy, d[py * GW + px] + dg, d[py * GW + nx] + dg);
            d[k] = v;
          }
        }
      }
    }
    return d;
  }
  const gridCell = (lat, lon) => clamp(Math.floor(((90 - lat) / 180) * GH), 0, GH - 1) * GW + clamp(Math.floor((wrap360(lon + 180) / 360) * GW), 0, GW - 1);

  /** ranked landing sites: flat ground, mild temperatures, access to water or ice, resources nearby */
  function findSites(w, grid, dist) {
    if (w.gas) return [];
    const cand = [], icy = w.stats.ice > 0.6, lowT = w.stats.tempLo, hiT = w.stats.tempHi, ideal = clamp(17, lowT, hiT);
    const reliefs = [];
    for (let y = 3; y < GH - 3; y += 3) {
      const lat = 90 - ((y + 0.5) / GH) * 180;
      if (Math.abs(lat) > 76) continue;
      for (let x = (y % 6) ? 1 : 2; x < GW; x += 3) {
        const k = y * GW + x;
        if (grid.water[k] > 0.22 || grid.glow[k] > 0.025 || (!icy && grid.ice[k] > 0.4)) continue;
        let lo = 1e9, hi = -1e9, wet = 0, hot = 0;
        for (let j = -2; j <= 2; j++) {
          for (let i = -2; i <= 2; i++) {
            const q = (y + j) * GW + ((x + i + GW) % GW);
            if (grid.water[q] < 0.5) { lo = Math.min(lo, grid.elev[q]); hi = Math.max(hi, grid.elev[q]); } else wet++;
            hot = Math.max(hot, grid.glow[q]);
          }
        }
        if (hot > 0.08 || wet > 14) continue;
        const relief = Math.max(0, hi - lo) + (grid.hi[k] - grid.lo[k]);
        reliefs.push(relief);
        cand.push({ k, x, y, lat, lon: ((x + 0.5) / GW) * 360 - 180, relief });
      }
    }
    if (!cand.length) return [];
    reliefs.sort((a, b) => a - b);
    const rRef = Math.max(0.05, reliefs[Math.floor(reliefs.length * 0.35)]);
    const spanT = Math.max(12, Math.abs(hiT - ideal), Math.abs(lowT - ideal));
    for (const c of cand) {
      const k = c.k, T = grid.T[k], waterKm = dist.water[k], oreKm = dist.ore[k];
      c.T = T; c.waterKm = waterKm; c.oreKm = oreKm;
      c.flat = Math.exp(-Math.max(0, c.relief - rRef * 0.4) / (rRef * 1.6));
      const absolute = Math.exp(-(((T - 17) / 17) ** 2)), relative = 1 - Math.min(1, Math.abs(T - ideal) / spanT);
      c.comfort = Math.max(absolute, relative * 0.7);
      c.water = waterKm > 1e6 ? 0 : Math.exp(-waterKm / 420);
      c.ore = oreKm > 1e6 ? 0 : Math.exp(-oreKm / 520);
      const height = smoothstep(w.stats.e72, w.stats.e965 + 0.01, grid.elev[k]);
      const polar = smoothstep(58, 76, Math.abs(c.lat));
      const dry = w.precip ? 0.92 + 0.08 * clamp(grid.m[k] * 2, 0, 1) : 1;
      c.score = (0.34 * c.flat + 0.3 * c.comfort + 0.22 * c.water + 0.14 * c.ore) * (1 - 0.35 * height) * (1 - 0.25 * polar) * dry;
    }
    cand.sort((a, b) => b.score - a.score || a.k - b.k);
    // five well separated picks; another site of an already chosen kind of ground counts a little less
    const picked = [];
    for (const sep of [34, 22, 12, 6]) {
      while (picked.length < 5) {
        let best = null, bestValue = 0;
        for (const c of cand) {
          if (picked.includes(c) || !picked.every((p) => gcAngle([p.lat, p.lon], [c.lat, c.lon]) > sep * DEG)) continue;
          const alike = picked.filter((p) => grid.cls[p.k] === grid.cls[c.k]).length;
          const value = c.score * Math.pow(0.93, alike);
          if (value > bestValue) { best = c; bestValue = value; }
          if (c.score <= bestValue) break; // sorted: nothing further down can beat it
        }
        if (!best) break;
        picked.push(best);
      }
      if (picked.length >= 5) break;
    }
    picked.sort((a, b) => b.score - a.score);
    return picked.map((c, i) => {
      const k = c.k;
      const coast = c.waterKm < 130 && dist.sea[k] < 160, lake = !coast && c.waterKm < 130, river = grid.river[k] > 0.45 && w.precip;
      const ground = c.relief < rRef * 0.8 ? 'plain' : c.relief < rRef * 2.2 ? 'foothills' : 'valley';
      const place = coast ? 'Coastal' : lake ? 'Lakeside' : river ? 'River' : grid.elev[k] > w.stats.e72 ? 'Upland' : grid.elev[k] < w.stats.e30 ? 'Lowland' : 'Inland';
      const reasons = [c.flat > 0.75 ? 'level ground' : c.flat > 0.45 ? 'gentle relief' : 'broken ground'];
      if (c.comfort > 0.75 && c.T > 2 && c.T < 32) reasons.push('mild climate');
      if (c.waterKm < 1e6) reasons.push(c.waterKm < 60 ? (icy || w.airless ? 'ice on site' : 'water on site') : `${icy || w.airless ? 'ice' : w.lk === 'water' ? 'water' : 'liquid'} ${fmtRange(c.waterKm)}`);
      if (c.oreKm < 700) reasons.push(`${w.lava ? 'geothermal' : 'ore belt'} ${fmtRange(c.oreKm)}`);
      return {
        letter: 'ABCDE'[i], lat: c.lat, lon: c.lon, score: Math.round(clamp(c.score * 100, 1, 99)), title: `${place} ${ground}`,
        biome: grid.cls[k], temp: c.T, elev: grid.elev[k], rain: w.rainOf(grid.m[k], c.T), reasons,
      };
    });
  }
  function terrainDistances(w, grid) {
    const icy = w.stats.ice > 0.6 || w.airless || w.stats.water < 0.002;
    const water = distanceKm(w, (k) => grid.water[k] > 0.35 || (icy && grid.ice[k] > 0.5));
    const sea = distanceKm(w, (k) => grid.water[k] > 0.8);
    // ore: steep young relief and anything glowing stand in for orogenic and volcanic deposits
    const rough = (k) => grid.hi[k] - grid.lo[k];
    const sample = []; for (let k = 0; k < GW * GH; k += 7) if (grid.water[k] < 0.5) sample.push(rough(k));
    sample.sort((a, b) => a - b);
    const cut = sample.length ? sample[Math.floor(sample.length * 0.94)] : 1e9;
    const ore = distanceKm(w, (k) => grid.water[k] < 0.5 && (rough(k) > cut || grid.glow[k] > 0.04));
    return { water, sea, ore };
  }

  /** local habitability (0..100) and the most plausible resource of a spot */
  function assess(w, s, grid, dist) {
    const k = gridCell(s.lat, s.lon), base = w.spec.game?.habitability ?? 0;
    const id = BIOME_LIST[s.biome]?.[0] || 'bare';
    const ground = { deep: 0.12, ocean: 0.18, shelf: 0.35, reef: 0.45, lake: 0.35, seaice: 0.12, icecap: 0.2, glacier: 0.15, snow: 0.35, magma: 0, basalt: 0.45, volcanic: 0.35, ashplain: 0.5, mountain: 0.45, alpine: 0.35, rainforest: 0.8, seasonal: 1, temperate: 1, boreal: 0.78, wetland: 0.7, savanna: 0.95, grassland: 1.05, shrub: 0.9, steppe: 0.78, tundra: 0.5, polar: 0.25, hotdesert: 0.45, sandsea: 0.35, colddesert: 0.5, rocky: 0.55, badlands: 0.45, salt: 0.4, bare: 0.65, urban: 0.9 }[id] ?? 0.7;
    const comfort = Math.exp(-(((s.temp - 17) / 24) ** 2));
    const water = dist.water[k] > 1e6 ? 0 : Math.exp(-dist.water[k] / 600);
    const hab = Math.round(clamp(base * ground * (0.5 + 0.55 * comfort + 0.18 * water), 0, 100));
    let note;
    if (id === 'magma') note = 'Geothermal power · sulphides';
    else if (dist.ore[k] < 120 && w.lava) note = 'Geothermal heat · volcanic metals';
    else if (id === 'urban') note = 'Existing settlement · salvage';
    else if (['seaice', 'icecap', 'glacier', 'snow', 'iceplain', 'nitrogen'].includes(id)) note = 'Water ice · volatiles for propellant';
    else if (['lineae', 'chaos'].includes(id)) note = 'Brine upwellings · salts';
    else if (['tholin', 'organic'].includes(id)) note = 'Solid hydrocarbons · tholins';
    else if (id === 'bedrock') note = 'Water-ice bedrock';
    else if (id === 'lake' && w.lk === 'methane') note = 'Liquid hydrocarbons';
    else if (id === 'salt') note = 'Evaporites · lithium brines';
    else if (['shelf', 'reef'].includes(id)) note = w.lk === 'water' ? 'Fisheries · offshore hydrocarbons' : 'Shallow-liquid extraction';
    else if (['ocean', 'deep'].includes(id)) note = 'Deep-sea nodules';
    else if (id === 'lake') note = w.lk === 'water' ? 'Fresh water' : 'Liquid extraction';
    else if (['mare', 'metal'].includes(id)) note = 'Titanium and iron in basalt';
    else if (['regolith', 'highland', 'rim', 'ejecta'].includes(id)) note = 'Regolith oxygen · helium-3';
    else if (dist.ore[k] < 160) note = 'Metal ore belt nearby';
    else if (['rainforest', 'seasonal', 'temperate', 'boreal'].includes(id)) note = 'Timber · biomass';
    else if (['grassland', 'savanna', 'wetland', 'steppe'].includes(id)) note = dist.water[k] < 300 ? 'Arable soils · water' : 'Grazing land';
    else if (['hotdesert', 'sandsea', 'colddesert'].includes(id)) note = 'Solar flux · silica sands';
    else if (['basalt', 'volcanic', 'ashplain'].includes(id)) note = 'Basalt · trace metals';
    else note = 'Common silicates';
    return { hab, note };
  }

  // -------------------------------------------------------------------------------------------------- plates
  /** plate centroids, motion and crust type, from the plate pass */
  function plateSummary(w, tile) {
    const tec = w.tectonics, acc = new Map();
    for (let y = 0; y < tile.H; y += 4) {
      const lat = tile.lat0 - (y + 0.5) * tile.dLat, a = Math.cos(lat * DEG);
      for (let x = 0; x < tile.W; x += 4) {
        const i = y * tile.W + x, id = tile.plate[i * 4];
        let p = acc.get(id);
        if (!p) { p = { id, sum: [0, 0, 0], area: 0, land: 0 }; acc.set(id, p); }
        const d = dirFromLL(lat, tile.lon0 + (x + 0.5) * tile.dLon);
        p.sum[0] += d[0] * a; p.sum[1] += d[1] * a; p.sum[2] += d[2] * a; p.area += a;
        if (!(tile.color[i * 4 + 3] > 127)) p.land += a;
      }
    }
    const total = [...acc.values()].reduce((n, p) => n + p.area, 0);
    return [...acc.values()].filter((p) => tec?.omega?.[p.id]).map((p) => {
      const c = v3.normalize(p.sum), [lat, lon] = llFromDir(c);
      const vel = v3.cross(tec.omega[p.id], c);
      const east = v3.normalize([c[2], 0, -c[0]]), north = v3.cross(c, east);
      const u = v3.dot(vel, east), v = v3.dot(vel, north);
      return { id: p.id, lat, lon, u, v, speed: Math.hypot(u, v) * 6.5, share: p.area / total, continental: p.land / p.area > 0.34 };
    }).sort((a, b) => b.share - a.share); // largest first: they get the labels where space is tight
  }
  const plateHue = (id) => { const h = (id * 0.618034 + 0.07) % 1; return hsl(h, 0.5, 0.56); };
  function hsl(h, s, l) {
    const f = (n) => { const k = (n + h * 12) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return [f(0), f(8), f(4)];
  }
  const BOUNDARY = { conv: [255, 92, 70], div: [255, 196, 62], trans: [226, 236, 250] };

  // ================================================================================================ rendering
  const LIGHT = v3.normalize([-0.55, 0.62, 0.56]); // from the north-west, as cartographers do
  /** relief shading per pixel (1 = flat); `floor` shades the sea bed instead of a flat sea surface */
  function hillshade(w, tile, floor) {
    const key = floor ? 'shadeFloor' : 'shade';
    if (tile[key]) return tile[key];
    const { W, H, lat0, dLat, dLon, geo } = tile, U = w.unitKm, R = w.R;
    const h = new Float32Array(W * H);
    for (let i = 0; i < h.length; i++) { let v = geo[i * 4]; if (!floor && v < 0 && w.ocean) v = 0; h[i] = v * U; }
    const E = w.stats.exaggeration * Math.pow(dLat / w.stats.baseDLat, 0.4);
    const wrap = tile.lonSpan >= 359.99;
    const out = new Float32Array(W * H);
    const lit = (zx, zy) => (-zx * LIGHT[0] - zy * LIGHT[1] + LIGHT[2]) / (Math.sqrt(zx * zx + zy * zy + 1) * LIGHT[2]);
    for (let y = 0; y < H; y++) {
      const c = Math.max(Math.cos((lat0 - (y + 0.5) * dLat) * DEG), 0.05);
      const dx = R * c * dLon * DEG, dy = R * dLat * DEG, s = Math.min(14, Math.max(1, Math.round(0.8 / c)));
      const row = y * W, u = Math.max(0, y - 1) * W, d = Math.min(H - 1, y + 1) * W, U4 = Math.max(0, y - 4) * W, D4 = Math.min(H - 1, y + 4) * W;
      const ky = E / (((d - u) / W || 1) * dy), ky4 = E / (((D4 - U4) / W || 1) * dy);
      for (let x = 0; x < W; x++) {
        let l = x - s, r = x + s, l4 = x - 4 * s, r4 = x + 4 * s;
        if (wrap) { if (l < 0) l += W; if (r >= W) r -= W; if (l4 < 0) l4 += W; if (r4 >= W) r4 -= W; } else { if (l < 0) l = 0; if (r >= W) r = W - 1; if (l4 < 0) l4 = 0; if (r4 >= W) r4 = W - 1; }
        const fine = lit((h[row + r] - h[row + l]) * (E / (2 * s * dx)), (h[u + x] - h[d + x]) * ky);
        const broad = lit((h[row + r4] - h[row + l4]) * (E / (8 * s * dx)), (h[U4 + x] - h[D4 + x]) * ky4);
        out[row + x] = 0.62 * fine + 0.38 * broad;
      }
    }
    tile[key] = out;
    return out;
  }
  /** true on coastlines: liquid (or the ice on a sea) on one side, ground on the other */
  function coast(w, tile, i, x, y) {
    const c = tile.color, g = tile.geo, wet = (j) => c[j * 4 + 3] > 127 || (w.ocean && g[j * 4] < -0.003);
    const a = wet(i);
    if (x < tile.W - 1 && wet(i + 1) !== a) return true;
    return y < tile.H - 1 && wet(i + tile.W) !== a;
  }
  const put = (d, o, r, g, b) => { d[o] = r; d[o + 1] = g; d[o + 2] = b; };

  const TERRAIN_LAYERS = {
    color(w, t) {
      const sh = hillshade(w, t, false), sea = hillshade(w, t, true), c = t.color;
      return { pixel(i, d, o) { const f = c[i * 4 + 3] > 127 ? 1 + 0.12 * (sea[i] - 1) : 1 + 0.62 * (sh[i] - 1); put(d, o, c[i * 4] * f, c[i * 4 + 1] * f, c[i * 4 + 2] * f); } };
    },
    relief(w, t) {
      const floor = hillshade(w, t, true), st = w.stats, U = w.unitKm, g = t.geo, c = t.color, m = t.mat;
      const lo = w.ocean ? Math.min(0, st.landMin) : st.landMin, span = Math.max(0.05, st.landMax - lo), step = st.contour;
      const land = w.landRamp, sea = w.seaRamp;
      return {
        pixel(i, d, o, x, y) {
          const h = g[i * 4], wet = c[i * 4 + 3] > 127, ice = m[i * 4] / 255, s = floor[i];
          let k, lut, f;
          if (isSea(w, h, wet ? 1 : 0)) { k = sea.index(Math.pow(1 - clamp((-h * U) / st.depthMax, 0, 1), 1.35)); lut = sea.lut; f = 1 + 0.42 * (s - 1); } else if (wet) { k = sea.index(0.72); lut = sea.lut; f = 1; } else {
            const e = (h - w.datum) * U;
            k = land.index(Math.pow(clamp((e - lo) / span, 0, 1), 0.82)); lut = land.lut; f = 1 + 0.85 * (s - 1);
            const lvl = Math.floor(e / step);
            if ((x < t.W - 1 && Math.floor(((g[(i + 1) * 4] - w.datum) * U) / step) !== lvl) || (y < t.H - 1 && Math.floor(((g[(i + t.W) * 4] - w.datum) * U) / step) !== lvl)) f *= 0.8;
          }
          const white = ice * 0.62;
          put(d, o, (lut[k] + (236 - lut[k]) * white) * f, (lut[k + 1] + (244 - lut[k + 1]) * white) * f, (lut[k + 2] + (250 - lut[k + 2]) * white) * f);
        },
      };
    },
    biomes(w, t) {
      const sh = hillshade(w, t, false), cls = t.classes, pal = BIOME_LIST.map((b) => rgb(b[2]));
      return { pixel(i, d, o, x, y) { const p = pal[cls[i]]; let f = 1 + (t.color[i * 4 + 3] > 127 ? 0 : 0.4) * (sh[i] - 1); if (coast(w, t, i, x, y)) f *= 0.62; put(d, o, p[0] * f, p[1] * f, p[2] * f); } };
    },
    temp(w, t) {
      const sh = hillshade(w, t, false), r = w.tempRamp, g = t.geo, step = w.stats.tempRelative ? niceStep(w.stats.tempHi - w.stats.tempLo + 1, 8) : 10;
      const at = (i) => w.surfaceTemp(g[i * 4 + 1], g[i * 4 + 3]);
      return {
        pixel(i, d, o, x, y) {
          const T = at(i), k = r.index(T), L = r.lut;
          let f = 1 + (t.color[i * 4 + 3] > 127 ? 0 : 0.28) * (sh[i] - 1), iso = 0;
          const band = Math.floor(T / step);
          if ((x < t.W - 1 && Math.floor(at(i + 1) / step) !== band) || (y < t.H - 1 && Math.floor(at(i + t.W) / step) !== band)) iso = 0.2;
          if (coast(w, t, i, x, y)) f *= 0.42;
          put(d, o, (L[k] + (255 - L[k]) * iso) * f, (L[k + 1] + (255 - L[k + 1]) * iso) * f, (L[k + 2] + (255 - L[k + 2]) * iso) * f);
        },
      };
    },
    rain(w, t) {
      const sh = hillshade(w, t, false), g = t.geo, r = w.rainRamp, c = t.color;
      return {
        pixel(i, d, o, x, y) {
          const wet = c[i * 4 + 3] > 127;
          let f = 1 + (wet ? 0 : 0.35) * (sh[i] - 1);
          if (coast(w, t, i, x, y)) f *= 0.42;
          if (!w.precip) { const v = ((c[i * 4] + c[i * 4 + 1] + c[i * 4 + 2]) / 3) * 0.36 + 24; put(d, o, v * f, (v + 2) * f, (v + 8) * f); return; }
          const mm = w.rainOf(g[i * 4 + 2], w.tempOf(g[i * 4 + 1])), k = r.index(mm), L = r.lut;
          if (wet) put(d, o, (L[k] * 0.55 + 12) * f, (L[k + 1] * 0.55 + 22) * f, (L[k + 2] * 0.55 + 44) * f); else put(d, o, L[k] * f, L[k + 1] * f, L[k + 2] * f);
        },
      };
    },
    night(w, t) {
      const sh = hillshade(w, t, false), c = t.color, n = t.night, tone = w.nightTone || ((v) => v);
      return {
        pixel(i, d, o) {
          const lum = 0.2126 * c[i * 4] + 0.7152 * c[i * 4 + 1] + 0.0722 * c[i * 4 + 2];
          const f = 1 + (c[i * 4 + 3] > 127 ? 0 : 0.7) * (sh[i] - 1), wet = c[i * 4 + 3] > 127;
          put(d, o, ((wet ? 3 : 7) + lum * 0.085) * f + tone(n[i * 4]) * 1.12, ((wet ? 7 : 10) + lum * 0.11) * f + tone(n[i * 4 + 1]) * 1.08, ((wet ? 18 : 17) + lum * 0.17) * f + tone(n[i * 4 + 2]));
        },
        post(g, cv) { // a soft bloom around cities and lava
          const lights = lightsCanvas(w, t);
          g.save(); g.globalCompositeOperation = 'lighter';
          const calm = 1 - 0.6 * (w.nightDense || 0);
          g.filter = 'blur(5px)'; g.globalAlpha = 0.75 * calm; g.drawImage(lights, 0, 0, cv.width, cv.height);
          g.filter = 'blur(14px)'; g.globalAlpha = 0.45 * calm; g.drawImage(lights, 0, 0, cv.width, cv.height);
          g.restore();
        },
      };
    },
    plates(w, t) {
      const floor = hillshade(w, t, true), c = t.color, P = t.plate, W = t.W, H = t.H;
      if (!P) { // stagnant lid: no plates to draw, a plain relief base for the winds
        return { pixel(i, d, o, x, y) { const wet = c[i * 4 + 3] > 127, f = 1 + 0.75 * (floor[i] - 1), v = wet ? 30 : 74; put(d, o, (v - 4) * f, (v + 2) * f, (v + 12) * f); if (coast(w, t, i, x, y)) put(d, o, 150, 168, 190); } };
      }
      const hues = new Map();
      const hue = (id) => hues.get(id) || hues.set(id, plateHue(id)).get(id);
      const classAt = (i) => { const a = P[i * 4 + 1], b = P[i * 4 + 2], s = P[i * 4 + 3]; return a <= b && a <= s ? 'conv' : b <= s ? 'div' : 'trans'; };
      const edge = (i, x, y) => (x < W - 1 && P[(i + 1) * 4] !== P[i * 4]) || (y < H - 1 && P[(i + W) * 4] !== P[i * 4]);
      return {
        pixel(i, d, o, x, y) {
          if (edge(i, x, y) || (x > 0 && edge(i - 1, x - 1, y)) || (y > 0 && edge(i - W, x, y - 1))) {
            const k = BOUNDARY[classAt(i)];
            put(d, o, k[0], k[1], k[2]);
            return;
          }
          const wet = c[i * 4 + 3] > 127, f = 1 + 0.7 * (floor[i] - 1), p = hue(P[i * 4]);
          const base = wet ? 34 : 98, k = wet ? 0.24 : 0.3;
          let r = (base * 0.88) * (1 - k) + p[0] * k, g = base * (1 - k) + p[1] * k, b = (base * 1.2) * (1 - k) + p[2] * k;
          // soft shadow along the boundary so the lines read against any plate colour
          const near = Math.min(P[i * 4 + 1], P[i * 4 + 2], P[i * 4 + 3]);
          const rim = near < 14 ? 0.86 + near * 0.01 : 1;
          if (coast(w, t, i, x, y)) { r += 70; g += 76; b += 84; }
          put(d, o, r * f * rim, g * f * rim, b * f * rim);
        },
        post(g) { // teeth on the overriding side of convergent margins, the usual geological-map symbol
          const gap = 26, side = t.side, taken = new Set();
          g.save(); g.fillStyle = cssRgb(BOUNDARY.conv); g.strokeStyle = 'rgba(20,6,4,0.55)'; g.lineWidth = 1;
          for (let y = 6; y < H - 6; y++) {
            for (let x = 6; x < W - 6; x++) {
              const i = y * W + x;
              if (!edge(i, x, y) || classAt(i) !== 'conv') continue;
              const cx = (x / gap) | 0, cy = (y / gap) | 0;
              let busy = false;
              for (let a = -1; a <= 1 && !busy; a++) for (let b = -1; b <= 1; b++) if (taken.has(`${cx + a},${cy + b}`)) { busy = true; break; }
              if (busy) continue;
              const j = x < W - 1 && P[(i + 1) * 4] !== P[i * 4] ? i + 1 : i + W;
              // normal of the boundary from the plate ids around it, pointed toward the overriding side
              let nx = 0, ny = 0;
              for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) if (P[(i + v * W + u) * 4] === P[j * 4]) { nx += u; ny += v; }
              const len = Math.hypot(nx, ny);
              if (len < 1e-3) continue;
              nx /= len; ny /= len;
              const ahead = side[(i + Math.round(ny * 5) * W + Math.round(nx * 5)) * 4], behind = side[(i - Math.round(ny * 5) * W - Math.round(nx * 5)) * 4];
              if (Math.abs(ahead - behind) < 6) continue;
              if (behind > ahead) { nx = -nx; ny = -ny; }
              taken.add(`${cx},${cy}`);
              const tx = -ny, ty = nx;
              g.beginPath();
              g.moveTo(x + 0.5 + tx * 6, y + 0.5 + ty * 6); g.lineTo(x + 0.5 + nx * 11, y + 0.5 + ny * 11); g.lineTo(x + 0.5 - tx * 6, y + 0.5 - ty * 6);
              g.closePath(); g.stroke(); g.fill();
            }
          }
          g.restore();
        },
      };
    },
  };

  const WIND_RAMP = makeRamp([[-1, '#2b62c4'], [-0.45, '#6fb1e4'], [-0.08, '#d9dee2'], [0.08, '#e4ddd3'], [0.45, '#f1a560'], [1, '#cf3b28']]);
  const STORM_RAMP = makeRamp([[0, '#0a1222'], [0.3, '#1f3763'], [0.55, '#5d3b8c'], [0.75, '#cf4e64'], [0.9, '#f59b45'], [1, '#ffe99a']]);
  const lumOf = (c, i) => (0.2126 * c[i * 4] + 0.7152 * c[i * 4 + 1] + 0.0722 * c[i * 4 + 2]) / 255;
  const GAS_LAYERS = {
    color(w, t) { const c = t.color; return { pixel(i, d, o) { put(d, o, c[i * 4], c[i * 4 + 1], c[i * 4 + 2]); } }; },
    winds(w, t) {
      const c = t.color, mean = w.stats.lum;
      return { pixel(i, d, o, x, y) { const u = w.jet(t.lat0 - (y + 0.5) * t.dLat), k = WIND_RAMP.index(u), f = 0.45 + 0.55 * (lumOf(c, i) / mean); put(d, o, WIND_RAMP.lut[k] * f, WIND_RAMP.lut[k + 1] * f, WIND_RAMP.lut[k + 2] * f); } };
    },
    storms(w, t) {
      const c = t.color, a = t.aux, mean = w.stats.lum;
      return {
        pixel(i, d, o) {
          const act = clamp(Math.max(a[i * 4 + 1] / 255, Math.pow(a[i * 4 + 2] / 255, 1.8) * 0.95), 0, 1), k = STORM_RAMP.index(act), f = 0.75 + 0.35 * (lumOf(c, i) / mean);
          put(d, o, STORM_RAMP.lut[k] * f, STORM_RAMP.lut[k + 1] * f, STORM_RAMP.lut[k + 2] * f);
        },
      };
    },
    temp(w, t) {
      const c = t.color, r = w.tempRamp, mean = w.stats.lum;
      return {
        pixel(i, d, o, x, y) {
          const lat = t.lat0 - (y + 0.5) * t.dLat, lon = t.lon0 + (x + 0.5) * t.dLon;
          const T = w.temp(lat, c[i * 4 + 3] / 255, w.tidal ? Math.cos(lat * DEG) * Math.cos(lon * DEG) : 0), k = r.index(T), f = 0.7 + 0.3 * (lumOf(c, i) / mean);
          put(d, o, r.lut[k] * f, r.lut[k + 1] * f, r.lut[k + 2] * f);
        },
      };
    },
  };
  function analyseGas(w, tile) {
    let lum = 0, area = 0, lo = 1e9, hi = -1e9;
    for (let y = 0; y < tile.H; y += 4) {
      const lat = tile.lat0 - (y + 0.5) * tile.dLat, a = Math.cos(lat * DEG);
      for (let x = 0; x < tile.W; x += 4) {
        const i = y * tile.W + x, lon = tile.lon0 + (x + 0.5) * tile.dLon;
        lum += lumOf(tile.color, i) * a; area += a;
        const T = w.temp(lat, tile.color[i * 4 + 3] / 255, w.tidal ? Math.cos(lat * DEG) * Math.cos(lon * DEG) : 0);
        lo = Math.min(lo, T); hi = Math.max(hi, T);
      }
    }
    w.stats = { lum: Math.max(0.08, lum / area), tempLo: lo, tempHi: hi, baseDLat: tile.dLat };
    w.tempRamp = evenRamp(TEMP_REL, lo, hi);
  }

  /** compose one layer of a tile into a canvas, in slices */
  async function composeLayer(w, tile, id, alive) {
    const { W, H } = tile;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const img = g.createImageData(W, H), d = img.data;
    const maker = (w.gas ? GAS_LAYERS : TERRAIN_LAYERS)[id] || (w.gas ? GAS_LAYERS : TERRAIN_LAYERS).color;
    if (!w.gas && id === 'biomes') await classifyTile(w, tile, alive);
    const { pixel, post } = maker(w, tile);
    for (let y = 0; y < H;) {
      for (const end = Math.min(H, y + 160); y < end; y++) for (let x = 0, i = y * W; x < W; x++, i++) { pixel(i, d, i * 4, x, y); d[i * 4 + 3] = 255; }
      await sleep(0);
      if (!alive()) throw CANCEL;
    }
    g.putImageData(img, 0, 0);
    post?.(g, cv);
    return cv;
  }
  /** night-side light sources only, on a transparent canvas */
  function lightsCanvas(w, tile) {
    if (tile.lights) return tile.lights;
    const { W, H, night } = tile, tone = w?.nightTone || ((v) => v);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), img = g.createImageData(W, H), d = img.data;
    for (let i = 0; i < W * H; i++) {
      const r = tone(night[i * 4]), gr = tone(night[i * 4 + 1]), b = tone(night[i * 4 + 2]), m = Math.max(r, gr, b);
      if (m < 6) continue;
      const o = i * 4; d[o] = (r * 255) / m; d[o + 1] = (gr * 255) / m; d[o + 2] = (b * 255) / m; d[o + 3] = Math.min(255, m * 1.15);
    }
    g.putImageData(img, 0, 0);
    tile.lights = cv;
    return cv;
  }
  function cloudCanvas(w, tile) {
    if (tile.cloudCv) return tile.cloudCv;
    const { W, H, mat } = tile;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), img = g.createImageData(W, H), d = img.data;
    const c = w.clouds, col = srgbBytes(c.color, 1.08), k = clamp(c.amount * c.opacity, 0, 1.6);
    for (let i = 0; i < W * H; i++) {
      const cover = mat[i * 4 + 2] / 255, high = mat[i * 4 + 3] / 255;
      const a = clamp((1 - Math.exp(-3.2 * Math.pow(cover, 1.5) * k)) + high * high * 0.35 * k, 0, 0.93);
      if (a < 0.012) continue;
      const o = i * 4, shade = 0.9 + 0.1 * cover; d[o] = col[0] * shade; d[o + 1] = col[1] * shade; d[o + 2] = col[2] * shade; d[o + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
    tile.cloudCv = cv;
    return cv;
  }

  // ------------------------------------------------------------------------------------------------- legends
  /** legend description used by both the panel and the exported chart */
  function legendOf(w, id, extra) {
    const st = w.stats;
    const grad = (ramp, lo, hi, ticks, title) => ({ kind: 'gradient', title, stops: Array.from({ length: 16 }, (_, i) => { const t = i / 15; return [t, ramp(lerp(lo, hi, t))]; }), ticks: ticks.map(([v, label]) => [(v - lo) / (hi - lo || 1), label]) });
    const sw = (items, title) => ({ kind: 'swatches', title, items });
    const stats = (list) => ({ kind: 'stats', items: list.filter(Boolean) });
    if (w.gas) {
      if (id === 'winds') { const p = Math.round(w.peakMs / 10) * 10; return grad((v) => WIND_RAMP.color(v / w.peakMs), -p, p, [[-p, `${commas(p)} m/s west`], [0, '0'], [p, `east ${commas(p)} m/s`]], 'Zonal wind'); }
      if (id === 'storms') return grad((v) => STORM_RAMP.color(v), 0, 1, [[0, 'Calm'], [0.5, 'Turbulent'], [1, 'Storm core']], 'Activity');
      if (id === 'temp') { const lo = st.tempLo, hi = st.tempHi; return grad((v) => w.tempRamp.color(v), lo, hi, [[lo, fmtT(lo)], [(lo + hi) / 2, fmtT((lo + hi) / 2)], [hi, fmtT(hi)]], 'Cloud tops'); }
      return stats([['Zones and belts', `${w.bands.length}`], ['Peak jets', `${commas(w.peakMs)} m/s`], ['Vortices', `${w.storms.length}`], ['Radius', `${commas(w.R)} km`]]);
    }
    if (id === 'relief') {
      const depth = w.ocean && st.water > 0.01 ? st.depthMax : 0;
      const lo = w.ocean ? Math.min(0, st.landMin) : st.landMin, hi = Math.max(lo + 0.1, st.landMax);
      const parts = [];
      if (depth) parts.push({ share: 0.38, stops: Array.from({ length: 8 }, (_, i) => w.seaRamp.color(Math.pow(i / 7, 1.35))), ticks: [[0, `−${depth.toFixed(1)}`], [0.5, `−${(depth / 2).toFixed(1)}`]] });
      parts.push({ share: depth ? 0.62 : 1, stops: Array.from({ length: 12 }, (_, i) => w.landRamp.color(Math.pow(i / 11, 0.82))), ticks: [0, 0.33, 0.66, 1].map((t) => [t, minus((lo + (hi - lo) * t).toFixed(1))]) });
      return { kind: 'split', title: `Elevation, km${w.ocean ? '' : ' from datum'} · contours every ${st.contour} km`, parts };
    }
    if (id === 'temp') {
      const lo = st.tempRelative ? st.tempLo - 1 : Math.floor(st.tempLo / 10) * 10, hi = st.tempRelative ? st.tempHi + 1 : Math.ceil(st.tempHi / 10) * 10;
      const step = niceStep(hi - lo, 6), ticks = [];
      for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-6; v += step) ticks.push([v, minus(commas(v))]);
      return grad((v) => w.tempRamp.color(v), lo, hi, ticks, 'Annual mean surface temperature, °C');
    }
    if (id === 'rain') {
      if (!w.precip) return stats([['Precipitation', w.airless ? 'none (no atmosphere)' : w.lava ? 'none (molten surface)' : 'none reaches the ground']]);
      const hi = Math.max(500, w.rainOf(0.97, Math.max(st.tempHi, 20)));
      const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => [t * hi, commas(Math.round((t * hi) / 50) * 50)]);
      return grad((v) => w.rainRamp.color(v), 0, hi, ticks, `Precipitation (${w.precip.word}), mm per year`);
    }
    if (id === 'biomes') return sw((extra.biomes || []).slice(0, 14).map((e) => [rgb(BIOME_LIST[e.code][2]), w.biomeName(e.code), `${e.share >= 0.095 ? Math.round(e.share * 100) : (e.share * 100).toFixed(1)}%`]), 'Share of surface');
    if (id === 'night') {
      const items = [];
      if (st.lit > 0.0002 && w.civ > 0) items.push([[255, 196, 110], 'Settlement lights', '']);
      else if (st.lit > 0.001) items.push([[110, 235, 220], 'Natural night glow', '']);
      if (st.glow > 0.0002) items.push([[255, 112, 40], 'Lava and thermal glow', '']);
      return items.length ? sw(items, 'Light sources') : stats([['Night side', 'no light sources detected']]);
    }
    if (id === 'plates') {
      if (!w.tectonics) return stats([['Tectonics', 'no mobile plates (stagnant lid)'], ['Arrows', 'prevailing wind']]);
      return { kind: 'lines', title: `${extra.plates?.length || w.tectonics.count} plates`, items: [[BOUNDARY.conv, 'Convergent (teeth: overriding plate)', 'teeth'], [BOUNDARY.div, 'Divergent', 'line'], [BOUNDARY.trans, 'Transform', 'line'], [[255, 255, 255], 'Plate motion', 'arrow'], [[150, 214, 255], 'Wind', 'wind']] };
    }
    const pct = (v) => `${v >= 0.095 ? Math.round(v * 100) : (v * 100).toFixed(1)}%`;
    return stats([['Land', pct(st.land)], [w.lk === 'water' ? 'Water' : w.lk === 'magma' ? 'Magma' : 'Liquid', pct(st.water)], ['Ice', pct(st.ice)], ['Relief', `${minus((st.landMin).toFixed(1))} to ${st.landMax.toFixed(1)} km`], ['Radius', `${commas(w.R)} km`]]);
  }

  // ============================================================================================ chart overlays
  /** screen mapping of the chart: centre (lon, lat), s pixels per degree, k = size factor for lines and text */
  function projector(W, H, s, lon, lat, k = 1) {
    const fits = 360 * s <= W + 0.5;
    const left = fits ? W / 2 + (-180 - lon) * s : 0, right = fits ? left + 360 * s : W;
    const top = Math.max(0, H / 2 - (90 - lat) * s), bottom = Math.min(H, H / 2 + (90 + lat) * s);
    return {
      W, H, s, lon, lat, k, fits, left: Math.max(0, left), right: Math.min(W, right), top, bottom,
      x: (lo) => W / 2 + wrap180(lo - lon) * s,
      y: (la) => H / 2 - (la - lat) * s,
      inverse(px, py, clampIt) {
        let la = lat - (py - H / 2) / s, lo = lon + (px - W / 2) / s;
        if (!clampIt && (Math.abs(la) > 90 || (fits && Math.abs(lo - lon) > 180))) return null;
        la = clamp(la, -89.99, 89.99);
        return [la, wrap180(lo)];
      },
    };
  }
  const clipChart = (g, P) => { g.beginPath(); g.rect(P.left, P.top, P.right - P.left, P.bottom - P.top); g.clip(); };
  /** stroke a path of [lat, lon] points (longitude unwrapped by the caller), repeated across the seam */
  function strokeWrapped(g, P, pts) {
    for (const turn of [-360, 0, 360]) {
      g.beginPath();
      for (let i = 0; i < pts.length; i++) { const x = P.W / 2 + (pts[i][1] - P.lon + turn) * P.s, y = P.y(pts[i][0]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    }
  }
  const unwrapPath = (pts) => { let prev = null; return pts.map(([la, lo]) => { const u = prev === null ? lo : prev + wrap180(lo - prev); prev = u; return [la, u]; }); };
  function label(g, text, x, y, { size = 10, color = 'rgba(226,238,255,0.9)', align = 'left', base = 'alphabetic', weight = 500, halo = 'rgba(2,6,14,0.85)', mono = true } = {}) {
    g.font = `${weight} ${size}px ${mono ? 'ui-monospace, "SF Mono", Menlo, monospace' : '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'}`;
    g.textAlign = align; g.textBaseline = base; g.lineJoin = 'round';
    g.strokeStyle = halo; g.lineWidth = Math.max(2.5, size * 0.3); g.strokeText(text, x, y);
    g.fillStyle = color; g.fillText(text, x, y);
  }

  function drawGrid(g, P, w, compact) {
    const k = P.k;
    let step = 30;
    for (const s of [30, 15, 10, 5, 2, 1]) if (s * P.s >= 54 * k) step = s;
    g.save(); clipChart(g, P);
    g.lineWidth = k;
    const west = P.lon - (P.W / 2) / P.s, east = P.lon + (P.W / 2) / P.s;
    for (let lo = Math.ceil(Math.max(west, P.fits ? -180 : -540) / step) * step; lo <= Math.min(east, P.fits ? 180 : 540); lo += step) {
      const x = P.W / 2 + (lo - P.lon) * P.s;
      g.strokeStyle = wrap180(lo) === 0 ? 'rgba(196,220,255,0.34)' : 'rgba(180,208,250,0.15)';
      g.beginPath(); g.moveTo(x, P.top); g.lineTo(x, P.bottom); g.stroke();
    }
    for (let la = -90 + step; la < 90; la += step) {
      const lat = Math.round(la / step) * step, y = P.y(lat);
      g.strokeStyle = lat === 0 ? 'rgba(196,220,255,0.4)' : 'rgba(180,208,250,0.15)';
      g.beginPath(); g.moveTo(P.left, y); g.lineTo(P.right, y); g.stroke();
    }
    const tilt = w && !w.spec.display?.tidallyLocked ? Math.abs(w.spec.display?.axialTilt || 0) / DEG : 0;
    if (tilt > 4 && tilt < 50 && !compact) {
      g.setLineDash([2 * k, 5 * k]); g.strokeStyle = 'rgba(255,212,140,0.42)';
      for (const lat of [tilt, -tilt, 90 - tilt, tilt - 90]) { const y = P.y(lat); g.beginPath(); g.moveTo(P.left, y); g.lineTo(P.right, y); g.stroke(); }
      g.setLineDash([]);
    }
    const size = 9.5 * k;
    for (let la = -90 + step; la < 90; la += step) {
      const lat = Math.round(la / step) * step, y = P.y(lat);
      if (y < P.top + 9 * k || y > P.bottom - 14 * k) continue;
      label(g, lat === 0 ? '0°' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`, P.left + 4 * k, y - 2.5 * k, { size });
    }
    const lonStep = step * P.s < 40 * k ? step * 2 : step;
    for (let lo = Math.ceil(Math.max(west, P.fits ? -179 : -540) / lonStep) * lonStep; lo <= Math.min(east, P.fits ? 179 : 540); lo += lonStep) {
      const x = P.W / 2 + (lo - P.lon) * P.s, v = wrap180(lo);
      if (x < P.left + 34 * k || x > P.right - 22 * k) continue;
      label(g, Math.abs(v) === 180 || v === 0 ? `${Math.abs(v)}°` : `${Math.abs(Math.round(v))}°${v > 0 ? 'E' : 'W'}`, x, P.bottom - 4 * k, { size, align: 'center' });
    }
    g.restore();
  }

  function drawScale(g, P, w) {
    const k = P.k, kmPerPx = (w.R * DEG) / P.s, compact = P.right - P.left < 560 * k;
    let len = 10;
    for (const v of [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]) if (v / kmPerPx <= (compact ? 80 : 150) * k) len = v;
    const px = len / kmPerPx, x = P.right - px - 9 * k, y = P.top + 19 * k;
    if (px < 24 * k) return;
    g.save();
    const text = `${commas(len)} km${compact ? '' : ' at equator'}`;
    g.font = `500 ${9.5 * k}px ui-monospace, "SF Mono", Menlo, monospace`;
    const plate = Math.max(px, g.measureText(text).width);
    g.fillStyle = 'rgba(2,6,14,0.66)'; g.fillRect(x + px - plate - 5 * k, y - 17 * k, plate + 10 * k, 22 * k);
    g.lineWidth = 3.5 * k; g.strokeStyle = 'rgba(2,6,14,0.8)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + px, y); g.stroke();
    g.lineWidth = 1.5 * k; g.strokeStyle = '#f2f7ff';
    g.beginPath(); g.moveTo(x, y - 4 * k); g.lineTo(x, y + 0.5 * k); g.lineTo(x + px, y + 0.5 * k); g.lineTo(x + px, y - 4 * k); g.stroke();
    label(g, text, x + px, y - 6 * k, { size: 9.5 * k, align: 'right' });
    g.restore();
  }

  /** short streamlines of the prevailing wind (terrestrial) or the zonal jets (gas) */
  function drawWinds(g, P, w, wind, soft) {
    const k = P.k, gap = (soft ? 46 : 38) * k;
    g.save(); clipChart(g, P);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const lines = [];
    for (let row = 0, y = P.top + gap * 0.5; y < P.bottom - 4; row++, y += gap) {
      for (let x = P.left + gap * (row % 2 ? 0.85 : 0.35); x < P.right - 4; x += gap) {
        const start = P.inverse(x, y);
        if (!start) continue;
        if (w.gas) {
          const u = w.jet(start[0]);
          if (Math.abs(u) < 0.05) continue;
          const len = (6 + 24 * Math.abs(u)) * k * Math.sign(u);
          lines.push({ pts: [[x - len / 2, y], [x + len / 2, y]], a: 0.42 + 0.5 * Math.abs(u), c: u > 0 ? '255,232,206' : '198,226,255' });
          continue;
        }
        const pts = [[x, y]];
        let px = x, py = y, ok = true;
        for (let s = 0; s < 5; s++) {
          const ll = P.inverse(px, py, true), uv = wind(ll[0], ll[1]);
          if (!uv) { ok = false; break; }
          const dx = uv[0] / Math.max(0.3, Math.cos(ll[0] * DEG)), dy = -uv[1], n = Math.hypot(dx, dy) || 1;
          px += (dx / n) * 4.6 * k; py += (dy / n) * 4.6 * k;
          pts.push([px, py]);
        }
        if (ok) lines.push({ pts, a: soft ? 0.58 : 0.82, c: '184,228,255' });
      }
    }
    for (const pass of [0, 1]) {
      for (const l of lines) {
        const p = l.pts, n = p.length;
        const [ax, ay] = p[n - 2], [bx, by] = p[n - 1], ang = Math.atan2(by - ay, bx - ax), head = 4.4 * k;
        g.strokeStyle = pass ? `rgba(${l.c},${l.a})` : 'rgba(3,8,18,0.5)';
        g.lineWidth = pass ? 1.15 * k : 3 * k;
        g.beginPath(); g.moveTo(p[0][0], p[0][1]); for (let i = 1; i < n; i++) g.lineTo(p[i][0], p[i][1]);
        g.moveTo(bx - Math.cos(ang - 0.5) * head, by - Math.sin(ang - 0.5) * head); g.lineTo(bx, by); g.lineTo(bx - Math.cos(ang + 0.5) * head, by - Math.sin(ang + 0.5) * head);
        g.stroke();
      }
    }
    g.restore();
  }

  function drawPlateArrows(g, P, plates) {
    const k = P.k;
    g.save(); clipChart(g, P);
    const placed = [];
    for (const p of plates) {
      if (p.share < 0.008) continue;
      const x = P.x(p.lon), y = P.y(p.lat);
      if (x < P.left - 10 || x > P.right + 10 || y < P.top + 8 || y > P.bottom - 8) continue;
      const dx = p.u / Math.max(0.3, Math.cos(p.lat * DEG)), dy = -p.v, n = Math.hypot(dx, dy) || 1;
      const len = (10 + 3.4 * Math.min(8, p.speed)) * k, ux = dx / n, uy = dy / n;
      const x0 = x - ux * len * 0.5, y0 = y - uy * len * 0.5, x1 = x + ux * len * 0.5, y1 = y + uy * len * 0.5, h = 7 * k;
      for (const [color, width] of [['rgba(2,6,14,0.85)', 5.2 * k], ['#ffffff', 2.2 * k]]) {
        g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1);
        g.moveTo(x1 - ux * h - uy * h * 0.6, y1 - uy * h + ux * h * 0.6); g.lineTo(x1, y1); g.lineTo(x1 - ux * h + uy * h * 0.6, y1 - uy * h - ux * h * 0.6);
        g.stroke();
      }
      const roomy = p.share * 360 * 180 * P.s * P.s > 5200 * k * k;
      if (roomy && !placed.some((q) => Math.hypot(q[0] - x, q[1] - y) < 56 * k)) {
        placed.push([x, y]);
        label(g, `P${p.id + 1}${p.continental ? ' · cont.' : ' · ocean'}`, x, y + len * 0.5 * Math.abs(uy) + 13 * k, { size: 9.5 * k, align: 'center', weight: 650 });
        label(g, `${p.speed.toFixed(1)} cm/yr`, x, y + len * 0.5 * Math.abs(uy) + 24 * k, { size: 9 * k, align: 'center', color: 'rgba(214,230,255,0.82)' });
      }
    }
    g.restore();
  }

  function drawBands(g, P, w) {
    const k = P.k;
    g.save(); clipChart(g, P);
    let lastY = -1e9;
    for (const b of w.bands.slice().reverse()) {
      const y0 = P.y(b.b), y1 = P.y(b.a), mid = clamp((y0 + y1) / 2, P.top + 8 * k, P.bottom - 8 * k);
      if (b.b < 89) { g.strokeStyle = 'rgba(220,234,255,0.22)'; g.lineWidth = k; g.setLineDash([3 * k, 4 * k]); g.beginPath(); g.moveTo(P.left, y0); g.lineTo(P.right, y0); g.stroke(); g.setLineDash([]); }
      if (y1 - y0 < 10 * k || mid - lastY < 12 * k || y1 < P.top || y0 > P.bottom) continue;
      lastY = mid;
      label(g, P.right - P.left > 560 * k ? b.name : b.short, P.left + 44 * k, mid, { size: 9.5 * k, base: 'middle', mono: false, weight: 600, color: b.belt ? 'rgba(255,214,170,0.95)' : 'rgba(236,244,255,0.95)' });
    }
    g.restore();
  }

  // ================================================================================================ controller
  const ICONS = {
    map: '<path d="M3.6 6.6 9 4.4l6 2.4 5.4-2.2v12.8L15 19.6l-6-2.4-5.4 2.2Z"/><path d="M9 4.4v12.8M15 6.8v12.8"/>',
    dock: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><rect x="11.5" y="11.5" width="7" height="6" rx="0.8" fill="currentColor" stroke="none"/>',
    split: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M11 4.5v15"/><circle cx="7.2" cy="12" r="2" fill="currentColor" stroke="none"/>',
    full: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M6.5 9.2h11M6.5 12h11M6.5 14.8h11"/>',
    fit: '<path d="M4.5 9V5.5h3.6M15.9 5.5h3.6V9M19.5 15v3.5h-3.6M8.1 18.5H4.5V15"/><rect x="8.5" y="9.5" width="7" height="5" rx="0.6"/>',
    target: '<circle cx="12" cy="12" r="5.2"/><path d="M12 3.2v4M12 16.8v4M3.2 12h4M16.8 12h4"/>',
  };
  function svg(name) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: 'ws-ico', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) el.setAttribute(k, v);
    el.innerHTML = ICONS[name];
    return el;
  }

  class Survey {
    constructor(ui) {
      this.ui = ui;
      this.app = ui.app;
      this.engine = ui.app.engine;
      this.reader = new Reader(this.engine);
      const prefs = ui.prefs.survey || (ui.prefs.survey = {});
      this.prefs = prefs;
      this.mode = 'closed';
      this.lastMode = ['dock', 'split', 'full'].includes(prefs.mode) ? prefs.mode : 'dock';
      this.layer = new URLSearchParams(location.search).get('layer') || prefs.layer || 'color';
      this.toggles = Object.assign({ clouds: false, wind: null, night: false, grid: true, sites: true }, prefs.toggles || {});
      this.view = { zoom: 1, lon: 0, lat: 0 };
      this.world = null; this.tile = null; this.detail = null; this.grid = null; this.dist = null;
      this.sites = []; this.plates = []; this.biomes = [];
      this.pin = null; this.hover = null; this.flight = null; this.follow = false;
      this.job = null; this.dataKey = ''; this.want = null; this.keyMemo = null; this.instances = 0;
      this.state = ''; this.family = 'terrestrial'; this.chartable = true;
      this.need = { base: true, overlay: true, tele: true, legend: true };
      this.globe = null; this.camSig = ''; this.drawnSig = null;
      this.build();
      this.status('idle', '');
      this.bind();
    }

    // ----------------------------------------------------------------------------------------------- DOM
    build() {
      const { ui } = this, h = ui.h;
      const button = (props) => ui.button(props);
      const iconBtn = (name, text, onClick, extra) => {
        const b = h('button', { type: 'button', class: `ws-btn ws-btn--icon ws-btn--quiet ${extra || ''}`, title: text, 'aria-label': text, onclick: onClick }, ICONS[name] ? svg(name) : ui.icon(name));
        return b;
      };
      this.title = h('div', { class: 'ws-sm-title' }, h('span', { class: 'ws-kicker' }, 'Survey map'), (this.subtitle = h('span', { class: 'ws-sm-sub' })));
      this.modeButtons = {};
      const modes = h('div', { class: 'ws-sm-modes', role: 'group', 'aria-label': 'Map view' }, [['dock', 'Docked panel'], ['split', 'Split view: globe and chart'], ['full', 'Full-screen chart']].map(([id, text]) => (this.modeButtons[id] = iconBtn(id, `${text}`, () => this.setMode(id)))));
      const head = h('header', { class: 'ws-sm-head' }, svg('map'), this.title, modes, h('span', { class: 'ws-sm-vsep' }), iconBtn('close', 'Close survey map (Esc)', () => this.close()));

      this.layerHost = h('div', { class: 'ws-sm-layers' });
      const chip = (id, text, title) => {
        const b = h('button', { type: 'button', class: 'ws-sm-chip', title, 'aria-pressed': 'false', onclick: () => this.setToggle(id, !this.toggle_(id)) }, text);
        this.chips[id] = b;
        return b;
      };
      this.chips = {};
      const tools = h('div', { class: 'ws-sm-tools' },
        h('div', { class: 'ws-sm-toggles', role: 'group', 'aria-label': 'Overlays' },
          chip('clouds', 'Clouds', 'Cloud cover (C)'), chip('wind', 'Wind', 'Prevailing winds (W)'), chip('night', 'Day/night', 'Day and night from the current star and rotation (N)'), chip('grid', 'Grid', 'Latitude and longitude grid (L)'), chip('sites', 'Sites', 'Suggested landing sites (P)')),
        h('div', { class: 'ws-sm-zoom', role: 'group', 'aria-label': 'Chart zoom' },
          iconBtn('minus', 'Zoom out (-)', () => this.zoomBy(1 / 1.6)), (this.zoomText = h('button', { type: 'button', class: 'ws-sm-zoomtext', title: 'Fit the whole world (0)', onclick: () => this.fit() }, 'Fit')), iconBtn('plus', 'Zoom in (+)', () => this.zoomBy(1.6)),
          iconBtn('target', 'Centre the chart on the globe view', () => this.centreOnGlobe()),
          (this.exportBtn = iconBtn('download', 'Export this layer as PNG', () => this.exportPNG()))));

      this.baseCv = h('canvas', { class: 'ws-sm-base', 'aria-hidden': 'true' });
      this.overCv = h('canvas', { class: 'ws-sm-over', tabindex: '0', role: 'application', 'aria-label': 'Survey chart. Click to fly the globe there and pin it, drag to steer or pan, scroll to zoom. Arrow keys pan, plus and minus zoom, 0 fits.' });
      this.msg = h('div', { class: 'ws-sm-msg', role: 'status' }, h('i', { class: 'ws-spinner' }), (this.msgText = h('span')));
      this.chartBox = h('div', { class: 'ws-sm-chart' }, this.baseCv, this.overCv, this.msg);
      this.legendEl = h('div', { class: 'ws-sm-legend' });

      // telemetry
      const cell = (key, text, cls) => h('div', { class: `ws-sm-cell ${cls || ''}`, 'data-key': key }, h('span', null, text), (this.cells[key] = h('b', null, '—')));
      this.cells = {};
      this.srcBadge = h('span', { class: 'ws-sm-src' }, 'View centre');
      this.followBtn = h('button', { type: 'button', class: 'ws-sm-chip', 'aria-pressed': 'false', title: 'Keep the globe camera over the pinned point', onclick: () => this.setFollow(!this.follow) }, 'Follow');
      this.unpinBtn = h('button', { type: 'button', class: 'ws-sm-chip', title: 'Remove the pin', onclick: () => this.unpin() }, 'Unpin');
      this.copyBtn = h('button', { type: 'button', class: 'ws-sm-chip', title: 'Copy coordinates', onclick: () => this.copyCoords() }, 'Copy');
      this.teleEl = h('div', { class: 'ws-sm-tele' },
        h('div', { class: 'ws-sm-tele-head' }, this.srcBadge, h('span', { class: 'ws-sm-tele-actions' }, this.copyBtn, this.followBtn, this.unpinBtn)),
        (this.teleGrid = h('div', { class: 'ws-sm-grid' },
          cell('lat', 'Latitude'), cell('lon', 'Longitude'), cell('elev', 'Elevation'), cell('depth', 'Water depth'),
          cell('temp', 'Surface temp'), cell('rain', 'Rainfall'), cell('biome', 'Biome', 'is-wide'),
          cell('hab', 'Habitability'), cell('note', 'Resources', 'is-triple'))));
      this.sitesTitle = h('span', { class: 'ws-kicker' }, 'Landing sites');
      this.sitesNote = h('span', { class: 'ws-sm-sites-note' });
      this.sitesList = h('ol', { class: 'ws-sm-sitelist' });
      this.sitesEl = h('div', { class: 'ws-sm-sites' }, h('div', { class: 'ws-sm-sites-head' }, this.sitesTitle, this.sitesNote), this.sitesList);
      this.inset = h('div', { class: 'ws-sm-inset', 'aria-hidden': 'true' }, h('span', null, 'Live globe'));
      this.side = h('div', { class: 'ws-sm-side' }, this.inset, this.teleEl, this.sitesEl);

      this.unavailable = h('div', { class: 'ws-sm-unavailable' }, svg('map'), h('div', null, (this.unTitle = h('strong')), (this.unText = h('p'))));

      this.el = h('section', { class: 'ws-panel ws-sm', 'aria-label': 'Survey map', hidden: true }, head, this.layerHost, tools, this.chartBox, this.legendEl, this.side, this.unavailable);
      this.globeLayer = h('div', { class: 'ws-sm-globe', 'aria-hidden': 'true', hidden: true });
      this.markers = new Map();

      // toolbar entry
      this.toolbarBtn = button({ label: 'Map', icon: 'grid', title: 'Survey map (M)', variant: 'quiet', cls: 'ws-btn--labelled ws-btn--toggle', onClick: () => this.toggle(), attrs: { 'aria-label': 'Survey map', 'aria-pressed': 'false' } });
      this.toolbarBtn.querySelector('.ws-ico').replaceWith(svg('map'));
      const bar = ui.root.querySelector('.ws-toolbar');
      if (bar) bar.prepend(this.toolbarBtn);
      ui.root.insertBefore(this.globeLayer, ui.root.firstChild);
      ui.root.append(this.el);
      this.buildLayers();
      this.syncChips();
    }
    buildLayers() {
      const list = LAYERS[this.family] || LAYERS.terrestrial;
      if (!list.some(([id]) => id === this.layer)) this.layer = 'color';
      this.layerSeg = this.ui.segmented({ options: list.map(([value, text, title], i) => ({ value, label: text, title: `${title} (${i + 1})` })), value: this.layer, onChange: (v) => this.setLayer(v) });
      this.layerSeg.el.setAttribute('aria-label', 'Map layer');
      this.layerHost.replaceChildren(this.layerSeg.el);
    }
    toggle_(id) { return id === 'wind' ? this.windOn() : !!this.toggles[id]; }
    windOn() { return this.toggles.wind ?? (this.layer === 'plates' || this.layer === 'winds'); }
    syncChips() {
      for (const [id, b] of Object.entries(this.chips)) b.setAttribute('aria-pressed', String(this.toggle_(id)));
      const w = this.world;
      this.chips.clouds.hidden = !!w && !w.clouds;
      this.chips.sites.hidden = this.family === 'gas' && !(w?.storms?.length);
      this.chips.sites.textContent = this.family === 'gas' ? 'Storms' : 'Sites';
    }
    save() {
      Object.assign(this.prefs, { mode: this.lastMode, layer: this.layer, toggles: this.toggles, open: this.mode !== 'closed' });
      this.ui.save();
    }

    // ------------------------------------------------------------------------------------------ events
    bind() {
      const { app, engine, ui } = this;
      engine.on('loading', () => { this.flight = null; this.need.overlay = true; });
      engine.on('shown', (spec) => {
        const gone = this.world && (this.world.spec.typeId !== spec.typeId || this.world.spec.seed !== spec.seed);
        if (gone) this.dropData();
        this.setFollow(false);
        this.normalDistance = engine.camera.config.distance; // the framing the HUD chose for this world
        this.refreshAvailability();
        if (this.mode !== 'closed') this.layout();
      });
      app.on('spec', () => { this.keyMemo = null; this.refreshAvailability(); });
      const stop = () => { this.flight = null; if (this.follow) this.setFollow(false); };
      engine.canvas.addEventListener('pointerdown', stop);
      engine.canvas.addEventListener('wheel', stop, { passive: true });
      window.addEventListener('resize', () => { if (this.mode !== 'closed') this.layout(); });
      window.addEventListener('keydown', (e) => this.key(e));
      this.bindChart(this.overCv);
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => { this.need.base = this.need.overlay = true; this.placeCanvas(); this.measureDock(); });
        ro.observe(this.chartBox); ro.observe(this.inset); ro.observe(this.el);
      }
      const loop = (now) => { requestAnimationFrame(loop); try { this.frame(now); } catch (e) { if (!this.failed) { this.failed = true; WS.reportError('survey map', e); } } };
      // registered after the engine's own loop, so each frame sees the camera the engine just rendered
      setTimeout(() => requestAnimationFrame(loop), 0);
      const q = new URLSearchParams(location.search); // ?survey=dock|split|full|0 and ?layer=<id> open the chart
      const want = q.get('survey') || (this.prefs.open ? this.lastMode : null);
      if (want && want !== '0') setTimeout(() => this.open(['dock', 'split', 'full'].includes(want) ? want : this.lastMode), 0);
    }
    key(e) {
      if (e.defaultPrevented) return;
      const { ui } = this;
      if (ui.modal || ui.busy || ui.gallery?.isOpen() || isTyping(e)) return;
      if (e.key === 'Escape') {
        if (this.mode === 'closed' || ui.hidden || ui.root.querySelector('.ws-help:not(.ws-hidden)') || (ui.isNarrow() && (ui.open.browser || ui.open.inspector))) return;
        if (this.mode === 'full') this.setMode(this.beforeFull || 'dock'); else this.close();
        e.preventDefault();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || ui.hidden || e.repeat) return;
      if (e.key === 'm') this.toggle();
      else if (e.key === 'M') this.cycle();
      else if (this.mode === 'closed' || !this.chartable) return;
      else if (/^[1-7]$/.test(e.key)) { const l = (LAYERS[this.family] || [])[+e.key - 1]; if (!l) return; this.setLayer(l[0]); }
      else {
        const id = { c: 'clouds', w: 'wind', n: 'night', l: 'grid', p: 'sites' }[e.key];
        if (!id) return;
        this.setToggle(id, !this.toggle_(id));
      }
      e.preventDefault();
    }
    bindChart(cv) {
      const pts = new Map();
      let drag = null, pinch = null;
      const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      cv.addEventListener('pointerdown', (e) => {
        if (!this.tile) return;
        try { cv.setPointerCapture(e.pointerId); } catch { /* synthetic events carry no active pointer */ }
        cv.focus({ preventScroll: true });
        const [x, y] = local(e);
        pts.set(e.pointerId, [x, y]);
        if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); drag = null; return; }
        const P = this.proj();
        const c = this.globe?.centre;
        const onReticle = !!c && Math.hypot(P.x(c[1]) - x, P.y(c[0]) - y) < 15;
        const steer = e.shiftKey || e.altKey || e.button === 2 || onReticle || !this.canPan();
        drag = { x, y, lon: this.view.lon, lat: this.view.lat, steer, moved: false, button: e.button };
      });
      cv.addEventListener('pointermove', (e) => {
        const [x, y] = local(e);
        if (pts.has(e.pointerId)) pts.set(e.pointerId, [x, y]);
        if (pinch && pts.size >= 2) {
          const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
          this.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / Math.max(1, pinch));
          pinch = d;
          return;
        }
        if (drag) {
          if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) > 4) drag.moved = true;
          if (drag.moved) {
            if (drag.steer) { const ll = this.proj().inverse(x, y, true); this.flyTo(ll[0], ll[1]); cv.style.cursor = 'move'; } else {
              const s = this.scale();
              this.view.lon = drag.lon - (x - drag.x) / s; this.view.lat = drag.lat + (y - drag.y) / s;
              cv.style.cursor = 'grabbing';
              this.viewChanged();
            }
          }
        }
        this.setHover(this.tile ? this.proj().inverse(x, y) : null);
      });
      const end = (e) => {
        pts.delete(e.pointerId);
        if (pts.size < 2) pinch = null;
        if (drag && !drag.moved && e.type === 'pointerup' && drag.button === 0) {
          const hit = this.siteAt(drag.x, drag.y);
          if (hit) this.goSite(hit);
          else { const ll = this.proj().inverse(drag.x, drag.y); if (ll) { this.pinAt(ll[0], ll[1]); this.flyTo(ll[0], ll[1]); } }
        }
        drag = null;
        cv.style.cursor = '';
      };
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', end);
      cv.addEventListener('pointerleave', () => { if (!drag) this.setHover(null); });
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      cv.addEventListener('wheel', (e) => {
        if (!this.tile) return;
        e.preventDefault();
        const [x, y] = local(e), unit = e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 600 : 1;
        this.zoomAt(x, y, Math.exp(-clamp(e.deltaY * unit, -240, 240) * 0.0027));
      }, { passive: false });
      cv.addEventListener('dblclick', (e) => {
        if (!this.tile) return;
        const [x, y] = local(e), ll = this.proj().inverse(x, y);
        if (!ll) return;
        this.zoomAt(x, y, 2);
        const c = this.engine.camera.config;
        this.flyTo(ll[0], ll[1], { distance: c.surfaceRadius + (c.distance - c.surfaceRadius) * 0.4 });
      });
      cv.addEventListener('keydown', (e) => {
        if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
        const step = 40 / this.scale();
        const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
        if (move) {
          if (this.canPan()) { this.view.lon += move[0]; this.view.lat += move[1]; this.viewChanged(); } else if (this.globe) this.flyTo(clamp(this.globe.centre[0] + move[1], -89, 89), this.globe.centre[1] + move[0]);
        } else if (e.key === '+' || e.key === '=') this.zoomBy(1.6);
        else if (e.key === '-') this.zoomBy(1 / 1.6);
        else if (e.key === '0') this.fit();
        else if (e.key === 'Enter' && this.globe) this.pinAt(this.globe.centre[0], this.globe.centre[1]);
        else return;
        e.preventDefault();
        e.stopPropagation();
      });
    }

    // --------------------------------------------------------------------------------------- modes and layout
    open(mode = this.lastMode) { this.setMode(mode); }
    close() { this.setMode('closed'); }
    toggle() { if (this.mode === 'closed') this.open(); else this.close(); }
    cycle() { const order = ['dock', 'split', 'full']; this.setMode(this.mode === 'closed' ? this.lastMode : order[(order.indexOf(this.mode) + 1) % 3]); }
    setMode(mode) {
      if (mode === this.mode) return;
      if (mode === 'full') this.beforeFull = this.mode === 'closed' ? null : this.mode;
      const was = this.mode;
      this.mode = mode;
      if (mode !== 'closed') { this.lastMode = mode; if (this.ui.hidden) this.ui.setHidden(false); }
      if (was === 'closed') { this.normalDistance = this.normalDistance || this.engine.camera.config.distance; this.camSig = ''; }
      if (mode === 'closed') { this.setHover(null); this.setFollow(false); if (this.el.contains(document.activeElement)) document.activeElement.blur(); }
      this.refreshAvailability();
      this.layout();
      this.save();
    }
    refreshAvailability() {
      const spec = this.app.spec;
      if (!spec) return;
      const chartable = CHARTABLE.has(spec.family);
      const family = spec.family === 'gas' ? 'gas' : 'terrestrial';
      if (family !== this.family && chartable) { this.family = family; this.buildLayers(); this.syncChips(); }
      this.subtitle.textContent = `${spec.name} · ${spec.typeName}`;
      this.subtitle.title = this.subtitle.textContent;
      if (chartable !== this.chartable) { this.chartable = chartable; if (this.mode !== 'closed') this.layout(); }
      if (!chartable) {
        if (this.world || this.job) this.dropData(); // spec edits on a non-chartable world need no repeated teardown
        const why = { ringworld: 'A ring-shaped megastructure: its land is the inside of a band, not a globe.', dyson: 'A swarm of collectors around a star has no ground to chart.', loom: 'The loom is a machine in open space, without a planetary surface.', asteroids: 'A belt of separate bodies has no continuous surface.', broken: 'The crust is split into drifting fragments; there is no continuous surface.', shattered: 'Only debris remains of this world.', crescent: 'The sanctuary is phased out of normal space and cannot be resolved.', shrouded: 'Psionic storms swallow every survey ping before it reaches the ground.' }[spec.family];
        this.unTitle.textContent = `No surface chart for ${spec.typeName}`;
        this.unText.textContent = why || 'This world has no global surface to survey.';
      }
    }
    /** apply the current mode to the page: panel classes, the space left to the globe canvas, camera framing */
    layout() {
      const { ui } = this, root = ui.root;
      const W = window.innerWidth, H = window.innerHeight;
      const open = this.mode !== 'closed' && !ui.hidden;
      const mode = !open ? 'closed' : this.chartable ? this.mode : 'dock';
      const portrait = W < H * 0.95;
      for (const m of ['dock', 'split', 'full']) root.classList.toggle(`survey-${m}`, mode === m);
      root.classList.toggle('survey-open', mode !== 'closed');
      root.classList.toggle('survey-portrait', portrait);
      this.el.hidden = mode === 'closed';
      this.el.dataset.mode = mode;
      this.el.classList.toggle('is-unavailable', !this.chartable);
      this.el.classList.toggle('is-narrow-full', mode === 'full' && W < 1100);
      this.el.classList.toggle('is-wide-pane', mode === 'split' && !portrait && W >= 1200);
      for (const [id, b] of Object.entries(this.modeButtons)) b.setAttribute('aria-pressed', String(this.mode === id));
      this.toolbarBtn.setAttribute('aria-pressed', String(this.mode !== 'closed'));
      if (mode === 'split') {
        const pane = portrait ? Math.round(H * 0.6) : Math.round(clamp(W * 0.57, Math.min(470, W - 280), W - 320));
        root.style.setProperty('--sm-pane', `${pane}px`);
      }
      if (!ui.hidden) this.parkPanels(mode, H);
      this.effective = mode;
      this.globeLayer.hidden = mode === 'closed' || !this.chartable;
      this.placeCanvas();
      this.measureDock();
      this.need.base = this.need.overlay = this.need.tele = this.need.legend = true;
      this.camSig = '';
      requestAnimationFrame(() => { this.placeCanvas(); this.measureDock(); this.fitGlobe(); });
    }
    /** side panels in the way of a view are folded away (not saved as a preference) and brought back afterwards */
    parkPanels(mode, height) {
      const { ui } = this;
      const want = mode === 'split' ? ['browser', 'inspector'] : mode === 'dock' && (ui.isNarrow() || height < 1100) ? ['inspector'] : [];
      const which = `${mode}|${ui.isNarrow()}|${height < 1100}`; // a resize can make the same mode need different panels parked
      if (which === this.parkedFor) return;
      this.parkedFor = which;
      const before = this.parked || {};
      const parked = {};
      for (const k of want) { parked[k] = before[k] ?? ui.open[k]; if (ui.open[k]) ui.setPanel(k, false, { persist: false }); }
      for (const k in before) if (!want.includes(k) && before[k] && !ui.isNarrow()) ui.setPanel(k, true, { persist: false });
      this.parked = want.length ? parked : null;
    }
    measureDock() {
      if (this.effective !== 'dock') return;
      const h = this.el.offsetHeight;
      if (h) this.ui.root.style.setProperty('--sm-dock-h', `${h}px`);
    }
    /** the globe canvas fills the page, the left (or top) part in split view, or the inset in the full-screen chart */
    placeCanvas() {
      const c = this.engine.canvas, mode = this.effective;
      let rect = null;
      if (mode === 'split') {
        const portrait = this.ui.root.classList.contains('survey-portrait');
        const pane = parseFloat(this.ui.root.style.getPropertyValue('--sm-pane')) || 600;
        rect = portrait ? [0, 0, window.innerWidth, window.innerHeight - pane] : [0, 0, window.innerWidth - pane, window.innerHeight];
      } else if (mode === 'full') {
        const r = this.inset.getBoundingClientRect();
        rect = r.width > 20 && r.height > 20 ? [r.left, r.top, r.width, r.height] : [-4, -4, 2, 2];
      }
      const sig = rect ? rect.map(Math.round).join(',') : '';
      if (sig !== this.canvasSig) {
        this.canvasSig = sig;
        Object.assign(c.style, rect ? { left: `${Math.round(rect[0])}px`, top: `${Math.round(rect[1])}px`, width: `${Math.round(rect[2])}px`, height: `${Math.round(rect[3])}px` } : { left: '', top: '', width: '', height: '' });
        this.engine.invalidate();
        this.camSig = '';
      }
      const g = this.globeLayer.style;
      Object.assign(g, rect ? { left: c.style.left, top: c.style.top, width: c.style.width, height: c.style.height } : { left: '0', top: '0', width: '100%', height: '100%' });
    }
    /** keep the whole globe inside whatever space the layout leaves it (only while the user has not zoomed) */
    fitGlobe() {
      const inst = this.engine.instance, cam = this.engine.camera;
      if (!inst) return;
      const c = cam.config, spec = inst.__spec;
      if (!CHARTABLE.has(spec.family) || Math.abs(c.surfaceRadius - 1) > 0.1) return;
      const normal = this.normalDistance || c.distance;
      const canvas = this.engine.canvas, w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const half = Math.tan((cam.fov * DEG) / 2);
      const distanceFor = (radiusPx) => 1 / Math.sin(Math.atan((2 * radiusPx / h) * half));
      let d = normal;
      if (this.effective === 'split') d = distanceFor(Math.min(w * 0.44, h * 0.39));
      else if (this.effective === 'full') d = distanceFor(Math.min(w, h) * 0.45);
      else if (this.effective === 'dock') {
        const r = this.el.getBoundingClientRect(), corner = Math.hypot(Math.max(0, r.left - w / 2), Math.max(0, r.top - h / 2));
        d = Math.max(normal, distanceFor(clamp(corner * 1.12, h * 0.29, h * 0.42)));
      }
      d = clamp(d, c.minDistance, c.maxDistance);
      const untouched = Math.abs(cam.goal.distance - c.distance) < 1e-3 * c.distance;
      c.distance = d;
      if (untouched) { cam.goal.distance = d; if (this.effective === 'full') cam.state.distance = d; cam.moved = true; }
    }

    // ------------------------------------------------------------------------------------------ data
    keyFor(inst) {
      const s = inst.__spec, version = inst.baker?.version;
      const m = this.keyMemo;
      if (m && m.inst === inst && m.spec === s && m.version === version && m.quality === this.engine.quality.id && m.params === inst.params) return m.key;
      const p = inst.params;
      const look = s.family === 'gas' ? [s.gas?.render, s.gas?.clouds] : [p?.ocean?.optics?.deep, p?.ocean?.optics?.absorb, p?.ocean?.optics?.sediment, s.display?.exposure, p?.atmosphere?.rayleigh?.tau, p?.clouds];
      // an edit that rebuilds the world keeps type, seed and bake version: the renderer's identity tells them apart
      if (!inst.__surveyId) inst.__surveyId = ++this.instances;
      const key = `${inst.__surveyId}|${s.typeId}|${s.seed}|${this.engine.quality.id}|${version}|${JSON.stringify(look)}`;
      this.keyMemo = { inst, spec: s, version, quality: this.engine.quality.id, params: inst.params, key };
      return key;
    }
    checkWorld(now) {
      const e = this.engine, inst = e.instance, spec = this.app.spec;
      if (!spec || !this.chartable) return;
      const same = inst?.__spec && inst.__spec.typeId === spec.typeId && inst.__spec.seed === spec.seed;
      if (!same || e.pending || e.creating || !inst.isComplete?.() || !inst.baker?.textures) {
        if (this.world && (this.world.spec.typeId !== spec.typeId || this.world.spec.seed !== spec.seed)) this.dropData();
        if (!this.world) this.status('waiting', e.broken ? 'The world could not be generated' : `Surveying ${spec.typeName}… ${Math.max(0, Math.min(99, Math.round((e.lastProgress || 0) * 100)))}%`);
        return;
      }
      const key = this.keyFor(inst);
      if (key === this.dataKey || this.job) return;
      if (key !== this.want?.key) this.want = { key, since: now };
      const live = this.world && this.world.inst === inst; // a live edit: wait until the sliders rest
      if (live && now - this.want.since < 900) return;
      this.acquire(inst, key);
    }
    async acquire(inst, key) {
      const job = { key };
      this.job = job;
      const alive = () => this.job === job && this.engine.instance === inst && !inst.baker.disposed && this.keyFor(inst) === key;
      const started = performance.now();
      try {
        if (!this.world) this.status('reading', 'Reading survey data…');
        const world = makeWorld(inst);
        const cube = world.gas ? inst.baker.textures.color.width : world.cube;
        const W = cube >= 512 ? 2048 : 1024;
        const tile = world.gas ? await this.reader.gas(world, FULL, W, W / 2, alive) : await this.reader.terrain(world, FULL, W, W / 2, alive);
        const read = performance.now();
        if (world.gas) analyseGas(world, tile);
        else { analyseTerrain(world, tile); await classifyTile(world, tile, alive); }
        const extra = { grid: null, dist: null, sites: [], plates: [], biomes: [] };
        if (!world.gas) {
          extra.grid = summaryGrid(world, tile);
          await sleep(0);
          extra.dist = terrainDistances(world, extra.grid);
          extra.sites = findSites(world, extra.grid, extra.dist);
          extra.biomes = biomeAreas(world, tile);
        }
        if (!alive()) throw CANCEL;
        const previous = this.world;
        const samePlace = previous && previous.spec.typeId === world.spec.typeId && previous.spec.seed === world.spec.seed;
        this.world = world; this.tile = tile; this.detail = null; this.dataKey = key;
        Object.assign(this, extra);
        if (!samePlace) { this.pin = null; this.view = { zoom: 1, lon: 0, lat: 0 }; }
        await this.ensureLayer(tile, this.layer, alive);
        this.timings = { readMs: Math.round(read - started), totalMs: Math.round(performance.now() - started) };
        this.status('ready', '');
        this.syncChips();
        this.renderSites();
        this.need.base = this.need.overlay = this.need.tele = this.need.legend = true;
        this.camSig = '';
        this.scheduleDetail();
      } catch (e) {
        if (e !== CANCEL) {
          WS.reportError('survey map', e);
          this.dataKey = key; // do not retry a broken world every frame
          this.status('error', `Survey failed: ${String(e.message || e).split('\n')[0]}`);
        }
      } finally {
        if (this.job === job) this.job = null;
      }
    }
    /** make sure a tile has the canvas (and the data) one layer needs */
    async ensureLayer(tile, id, alive) {
      const w = this.world;
      if (tile.layers.has(id)) return tile.layers.get(id);
      tile.pending = tile.pending || new Map();
      if (tile.pending.has(id)) return tile.pending.get(id);
      const job = (async () => {
        if (id === 'plates' && w.tectonics && !tile.plate) {
          await this.reader.plates(w, tile, alive);
          if (tile === this.tile) this.plates = plateSummary(w, tile);
        }
        const cv = await composeLayer(w, tile, id, alive);
        tile.layers.set(id, cv);
        return cv;
      })();
      tile.pending.set(id, job);
      try { return await job; } finally { tile.pending.delete(id); }
    }
    dropData() {
      this.job = null; this.world = null; this.tile = null; this.detail = null; this.grid = null; this.dist = null;
      this.sites = []; this.plates = []; this.biomes = []; this.dataKey = ''; this.pin = null; this.hover = null; this.setFollow(false);
      this.litKey = null; this.litTile = null;
      this.layerToken = (this.layerToken || 0) + 1;
      clearTimeout(this.detailTimer);
      this.reader.release();
      this.renderSites();
      this.updateMarkers();
      this.need.base = this.need.overlay = this.need.tele = this.need.legend = true;
    }
    status(state, text) {
      if (this.state === state && this.msgText.textContent === text) return;
      this.state = state;
      this.msgText.textContent = text;
      this.msg.classList.toggle('is-visible', !!text);
      this.msg.classList.toggle('is-error', state === 'error');
      this.exportBtn.disabled = state !== 'ready';
      this.el.classList.toggle('is-ready', state === 'ready');
    }

    // ---------------------------------------------------------------------------------- layer and view state
    setLayer(id) {
      if (!(LAYERS[this.family] || []).some(([k]) => k === id)) return;
      this.layer = id;
      const token = (this.layerToken = (this.layerToken || 0) + 1); // rapid switching: only the latest request owns the status line
      this.layerSeg.set(id);
      this.syncChips();
      this.save();
      this.need.overlay = this.need.legend = true;
      const tile = this.tile;
      if (!tile) return;
      const done = () => { if (this.layer === id && this.tile === tile) { this.need.base = this.need.overlay = this.need.legend = true; this.scheduleDetail(); } };
      if (tile.layers.has(id)) { if (this.layerToken === token) { this.msg.classList.remove('is-visible'); this.msgText.textContent = ''; } done(); return; }
      this.msgText.textContent = 'Drawing layer…';
      this.msg.classList.add('is-visible');
      const inst = this.world.inst;
      this.ensureLayer(tile, id, () => this.tile === tile && this.engine.instance === inst).then(() => { if (this.layerToken === token && this.state === 'ready') { this.msg.classList.remove('is-visible'); this.msgText.textContent = ''; } done(); }, (e) => { if (e !== CANCEL && this.layerToken === token) { WS.reportError('survey layer', e); this.status('error', 'This layer could not be drawn'); } });
    }
    setToggle(id, value) {
      this.toggles[id] = value;
      this.syncChips();
      this.save();
      if (id === 'clouds') this.need.base = true;
      this.need.overlay = true;
      if (id === 'sites') this.updateMarkers();
    }
    scale() { const [W, H] = this.chartSize(); return Math.min(W / 360, H / 180) * this.view.zoom; }
    chartSize() { return [Math.max(1, this.chartBox.clientWidth), Math.max(1, this.chartBox.clientHeight)]; }
    canPan() { const [W, H] = this.chartSize(), s = this.scale(); return 360 * s > W + 1 || 180 * s > H + 1; }
    clampView() {
      const [W, H] = this.chartSize(), v = this.view;
      v.zoom = clamp(v.zoom, 1, MAX_ZOOM);
      const s = Math.min(W / 360, H / 180) * v.zoom;
      v.lon = 360 * s <= W + 0.5 ? 0 : wrap180(v.lon);
      const half = H / 2 / s;
      v.lat = 180 * s <= H + 0.5 ? 0 : clamp(v.lat, half - 90, 90 - half);
    }
    proj(k = 1) { this.clampView(); const [W, H] = this.chartSize(); return projector(W, H, this.scale(), this.view.lon, this.view.lat, k); }
    viewChanged() {
      this.clampView();
      this.need.base = this.need.overlay = true;
      this.zoomText.textContent = this.view.zoom < 1.02 ? 'Fit' : `${this.view.zoom < 9.95 ? this.view.zoom.toFixed(1) : Math.round(this.view.zoom)}×`;
      this.scheduleDetail();
    }
    zoomAt(x, y, factor) {
      if (!this.tile) return;
      const before = this.proj().inverse(x, y, true);
      const [W, H] = this.chartSize();
      const s0 = this.scale();
      const lon = this.view.lon + (x - W / 2) / s0;
      this.view.zoom = clamp(this.view.zoom * factor, 1, MAX_ZOOM);
      const s = this.scale();
      this.view.lon = lon - (x - W / 2) / s;
      this.view.lat = before[0] + (y - H / 2) / s;
      this.viewChanged();
    }
    zoomBy(f) { const [W, H] = this.chartSize(); this.zoomAt(W / 2, H / 2, f); }
    fit() { this.view = { zoom: 1, lon: 0, lat: 0 }; this.viewChanged(); }
    centreOnGlobe() {
      if (!this.globe) return;
      if (this.view.zoom < 1.5) this.view.zoom = 3;
      this.view.lat = this.globe.centre[0]; this.view.lon = this.globe.centre[1];
      this.viewChanged();
    }

    // ---------------------------------------------------------------------------------------- detail tiles
    /** when the base grid gets too coarse for the zoom level, re-read just the window on screen at full resolution */
    scheduleDetail() {
      clearTimeout(this.detailTimer);
      const t = this.tile, w = this.world;
      this.detailWanted = false;
      if (!t || !w || this.mode === 'closed') return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (this.scale() * dpr * t.dLon < 1.35) { if (this.detail) { this.detail = null; this.need.base = true; } return; }
      this.detailWanted = true;
      this.detailTimer = setTimeout(() => this.loadDetail(), 220);
    }
    async loadDetail() {
      const t = this.tile, w = this.world;
      if (!t || !w || this.job) { if (this.job) this.detailTimer = setTimeout(() => this.loadDetail(), 300); return; }
      const [W, H] = this.chartSize(), s = this.scale(), v = this.view;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const latSpan = Math.min(180, (H / s) * 1.16), lonSpan = Math.min(360, (W / s) * 1.16);
      const lat0 = clamp(v.lat + latSpan / 2, -90 + latSpan, 90), lon0 = v.lon - lonSpan / 2;
      const rect = { lon0, lat0, lonSpan, latSpan };
      const layer = this.layer;
      const old = this.detail;
      if (old && old.lat0 >= v.lat + H / 2 / s - 0.01 && old.lat0 - old.latSpan <= v.lat - H / 2 / s + 0.01 && wrap360(v.lon - W / 2 / s - old.lon0) + W / s <= old.lonSpan + 0.01 && old.dLon <= 1.35 / (s * dpr)) {
        if (!old.layers.has(layer)) { await this.ensureLayer(old, layer, () => this.detail === old).catch(() => {}); this.need.base = true; }
        return;
      }
      const cube = w.gas ? w.inst.baker.textures?.color.width : w.cube;
      const perDeg = Math.min(s * dpr, (cube / 90) * 1.35); // no finer than the cube maps hold
      const pw = Math.max(256, Math.min(2048, Math.round(lonSpan * perDeg / 8) * 8)), ph = Math.max(128, Math.min(1536, Math.round(latSpan * perDeg / 8) * 8));
      if (pw / lonSpan <= 1.15 / t.dLon) { this.detailWanted = false; return; }
      const token = (this.detailToken = (this.detailToken || 0) + 1);
      const inst = w.inst, key = this.dataKey;
      const alive = () => this.detailToken === token && this.dataKey === key && this.engine.instance === inst && !inst.baker.disposed;
      try {
        const tile = w.gas ? await this.reader.gas(w, rect, pw, ph, alive) : await this.reader.terrain(w, rect, pw, ph, alive);
        await this.ensureLayer(tile, this.layer, alive);
        if (!alive()) return;
        this.detail = tile;
        this.need.base = this.need.overlay = this.need.tele = true;
      } catch (e) { if (e !== CANCEL) { WS.reportError('survey detail', e); this.detailWanted = false; } }
    }

    // --------------------------------------------------------------------------------- pins, sites, flight
    setHover(ll) {
      const same = (!ll && !this.hover) || (ll && this.hover && ll[0] === this.hover[0] && ll[1] === this.hover[1]);
      if (same) return;
      this.hover = ll;
      this.need.overlay = this.need.tele = true;
    }
    pinAt(lat, lon, site = null) {
      this.pin = { lat, lon: wrap180(lon), site };
      this.need.overlay = this.need.tele = true;
      this.hover = null;
      this.updateMarkers();
      this.renderSitesState();
    }
    unpin() { this.pin = null; this.setFollow(false); this.need.overlay = this.need.tele = true; this.updateMarkers(); this.renderSitesState(); }
    setFollow(on) {
      this.follow = !!on && !!this.pin;
      this.followBtn.setAttribute('aria-pressed', String(this.follow));
      if (this.follow) this.flyTo(this.pin.lat, this.pin.lon);
    }
    copyCoords() {
      const s = this.current();
      if (!s) return;
      const text = `${fmtLat(s.lat, 3)}, ${fmtLon(s.lon, 3)}`;
      const done = (ok) => this.ui.toast(ok ? { kind: 'ok', title: 'Coordinates copied', message: text, key: 'survey-copy', timeout: 1600 } : { title: text, message: 'Copying is not allowed here', key: 'survey-copy' });
      const written = UI.export?.copyText ? UI.export.copyText(text) : navigator.clipboard?.writeText?.(text);
      Promise.resolve(written).then((r) => done(r !== false), () => done(false));
    }
    /** turn the globe until a surface point faces the camera */
    flyTo(lat, lon, { distance } = {}) {
      if (!this.engine.instance) return;
      const now = performance.now();
      this.flight = { lat, lon, distance, start: now };
      if (this.follow && this.pin && (Math.abs(this.pin.lat - lat) > 1e-6 || Math.abs(wrap180(this.pin.lon - lon)) > 1e-6)) this.setFollow(false);
      this.stepFlight(now);
    }
    stepFlight(now) {
      const f = this.flight || (this.follow && this.pin ? { lat: this.pin.lat, lon: this.pin.lon, start: 0, follow: true } : null);
      if (!f) return;
      const e = this.engine, cam = e.camera, spec = e.spec, inst = e.instance;
      if (!inst || !spec) return;
      const sun = e.sunDirection(spec);
      const rot = inst.rotation?.(e.time, sun) || e.rotationFor(spec, e.time, sun);
      const d = m3.apply(rot, dirFromLL(f.lat, f.lon));
      const yaw = Math.atan2(d[0], d[2]), pitch = clamp(Math.asin(clamp(d[1], -1, 1)), -88 * DEG, 88 * DEG);
      const turn = cam.state.yaw + (yaw - cam.state.yaw) - TAU * Math.round((yaw - cam.state.yaw) / TAU);
      if (Math.abs(turn - cam.goal.yaw) > 2e-5 || Math.abs(pitch - cam.goal.pitch) > 2e-5) {
        cam.goal.yaw = turn; cam.goal.pitch = pitch; cam.moved = true;
      }
      cam.goal.target = [0, 0, 0];
      if (f.distance) { cam.goal.distance = clamp(f.distance, cam.config.minDistance, cam.config.maxDistance); cam.moved = true; }
      if (f.follow) return;
      const settled = Math.abs(cam.state.yaw - turn) < 0.004 && Math.abs(cam.state.pitch - pitch) < 0.004;
      if ((settled && now - f.start > 450) || now - f.start > 2500) this.flight = null;
    }
    goSite(site) {
      this.pinAt(site.lat, site.lon, site.letter || null);
      const c = this.engine.camera.config, near = c.surfaceRadius + (c.distance - c.surfaceRadius) * 0.62;
      this.flyTo(site.lat, site.lon, { distance: Math.min(this.engine.camera.goal.distance, Math.max(near, c.minDistance)) });
      if (this.view.zoom > 1.05) { this.view.lat = site.lat; this.view.lon = site.lon; this.viewChanged(); }
    }
    siteList() {
      const w = this.world;
      if (!w) return [];
      if (!w.gas) return this.sites;
      const kinds = ['Great storm', 'White oval', 'Dark belt barge', 'Polar vortex', 'Dark spot', 'Bright vortex', 'Polar hood', 'Eddy', 'Methane outbreak'];
      return w.storms.filter((s) => Math.abs(s.lat) < 80).slice(0, 5).map((s, i) => ({ letter: 'ABCDE'[i], lat: s.lat, lon: s.lon, size: s.size, title: kinds[s.kind] || 'Vortex' }));
    }
    siteAt(x, y) {
      if (!this.toggles.sites) return null;
      const P = this.proj();
      return this.siteList().find((s) => Math.hypot(P.x(s.lon) - x, P.y(s.lat) - y) < 12) || null;
    }
    renderSites() {
      const { ui } = this, h = ui.h, w = this.world;
      const list = this.siteList();
      this.sitesTitle.textContent = w?.gas ? 'Notable storms' : 'Landing sites';
      const res = w && !w.gas ? (w.spec.game?.resources || []).slice(0, 3).map((r) => r.name).join(' · ') : '';
      this.sitesNote.textContent = res;
      this.sitesNote.title = res ? `World resources: ${res}` : '';
      this.siteButtons = new Map();
      if (!list.length) {
        this.sitesList.replaceChildren(h('li', { class: 'ws-sm-empty' }, !w ? 'Awaiting survey data' : w.gas ? 'No large vortices in view' : w.stats.water > 0.995 ? 'No dry land: floating platforms only' : 'No safe landing ground found'));
        return;
      }
      this.sitesList.replaceChildren(...list.map((s) => {
        const meta = w.gas
          ? [fmtLat(s.lat, 0), `${commas(s.size * 2)} km across`, w.bandAt(s.lat).short]
          : [fmtT(s.temp), fmtKm(s.elev), s.rain === null ? null : `${commas(s.rain)} mm`].filter(Boolean);
        const button = h('button', { type: 'button', class: 'ws-sm-site', onclick: () => this.goSite(s), onpointerenter: () => { this.focusSite = s.letter; this.need.overlay = true; }, onpointerleave: () => { this.focusSite = null; this.need.overlay = true; }, title: w.gas ? `${s.title} at ${fmtLat(s.lat)}, ${fmtLon(s.lon)}` : `Site ${s.letter}: ${w.biomeName(s.biome)}. ${s.reasons.join(', ')}.` },
          h('i', { class: 'ws-sm-letter' }, s.letter),
          h('span', { class: 'ws-sm-site-text' }, h('b', null, s.title, w.gas ? '' : h('em', null, ` · ${w.biomeName(s.biome)}`)), h('span', null, meta.join('  ·  ')), w.gas ? null : h('span', { class: 'ws-sm-why' }, s.reasons.join(' · '))),
          w.gas ? null : h('span', { class: 'ws-sm-score', title: 'Site score' }, h('b', null, String(s.score)), h('i', { style: `--v:${s.score}%` })));
        this.siteButtons.set(s.letter, button);
        return h('li', null, button);
      }));
      this.renderSitesState();
    }
    renderSitesState() { for (const [letter, b] of this.siteButtons || []) b.setAttribute('aria-current', String(this.pin?.site === letter)); }

    // ---------------------------------------------------------------------------------------- telemetry
    /** values at a position, from the finest tile that covers it */
    sample(lat, lon) {
      const w = this.world;
      if (!w || !this.tile) return null;
      let tile = this.detail && this.view.zoom > 1.05 ? this.detail : this.tile, i = pixelAt(tile, lat, lon);
      if (i < 0) { tile = this.tile; i = pixelAt(tile, lat, lon); }
      if (i < 0) return null;
      if (w.gas) {
        const sunDot = w.tidal ? Math.cos(lat * DEG) * Math.cos(lon * DEG) : 0;
        const band = w.bandAt(lat), u = w.windMs(lat);
        const storm = w.storms.find((s) => gcAngle([s.lat, s.lon], [lat, lon]) < Math.max(0.03, s.a * 1.1));
        return { gas: true, lat, lon, temp: w.temp(lat, tile.color[i * 4 + 3] / 255, sunDot), band: band.name, wind: u, storm: !!storm, alt: (tile.color[i * 4 + 3] / 255 - 0.5) * 80, activity: Math.max(tile.aux[i * 4 + 1] / 255, Math.pow(tile.aux[i * 4 + 2] / 255, 1.8)) };
      }
      const g = tile.geo, h = g[i * 4], wet = tile.color[i * 4 + 3] > 127;
      let code = tile.classes ? tile.classes[i] : -1;
      if (code < 0) {
        const x = i % tile.W, y = (i / tile.W) | 0, step = Math.max(1, Math.round(w.stats.baseDLat / tile.dLat));
        const dy = w.R * tile.dLat * DEG, dx = w.R * Math.max(0.12, Math.cos(lat * DEG)) * tile.dLon * DEG;
        const l = x >= step ? i - step : i, r = x < tile.W - step ? i + step : i, u = y >= step ? i - step * tile.W : i, d = y < tile.H - step ? i + step * tile.W : i;
        code = w.classify(tile, i, Math.hypot(((g[r * 4] - g[l * 4]) * w.unitKm) / (2 * step * dx), ((g[u * 4] - g[d * 4]) * w.unitKm) / (2 * step * dy)));
      }
      const sea = isSea(w, h, wet ? 1 : 0), frozen = sea && !wet;
      const elev = frozen ? 0 : sea ? h * w.unitKm : (h - w.datum) * w.unitKm;
      const depth = sea ? Math.max(0.002, -h * w.unitKm) : wet ? Math.max(0.002, (tile.mat[i * 4 + 1] / 255) * 0.2 * w.unitKm) : 0;
      const temp = w.surfaceTemp(g[i * 4 + 1], g[i * 4 + 3]);
      const s = { lat, lon, elev, sea, frozen, wet, depth, temp, rain: w.rainOf(g[i * 4 + 2], w.tempOf(g[i * 4 + 1])), biome: code, ice: tile.mat[i * 4] / 255, height: h };
      return Object.assign(s, assess(w, s, this.grid, this.dist));
    }
    current() {
      const p = this.hover || (this.pin ? [this.pin.lat, this.pin.lon] : this.globe?.centre);
      return p ? this.sample(p[0], p[1]) : null;
    }
    updateTelemetry() {
      this.need.tele = false;
      const w = this.world, C = this.cells;
      const source = this.hover ? 'Cursor' : this.pin ? (this.pin.site ? `Site ${this.pin.site}` : 'Pinned') : 'View centre';
      this.srcBadge.textContent = source;
      this.srcBadge.dataset.kind = this.hover ? 'hover' : this.pin ? 'pin' : 'view';
      this.unpinBtn.hidden = this.followBtn.hidden = !this.pin;
      const s = this.current();
      const gas = !!w?.gas;
      if (this.teleGas !== gas) {
        this.teleGas = gas;
        const names = gas ? { elev: 'Cloud-top relief', depth: 'Zonal wind', rain: 'Activity', biome: 'Band', hab: 'Habitability', note: 'Resources' } : { elev: 'Elevation', depth: 'Water depth', rain: 'Rainfall', biome: 'Biome', hab: 'Habitability', note: 'Resources' };
        for (const [k, v] of Object.entries(names)) C[k].previousElementSibling.textContent = v;
      }
      if (!s) { for (const el of Object.values(C)) el.textContent = '—'; return; }
      const set = (k, text, title) => { if (C[k].textContent !== text) C[k].textContent = text; if (title !== undefined) C[k].title = title; };
      set('lat', fmtLat(s.lat)); set('lon', fmtLon(s.lon));
      if (s.gas) {
        set('elev', `${s.alt >= 0 ? '+' : '−'}${Math.abs(s.alt).toFixed(0)} km`, 'Cloud-top height about the 1 bar level (estimate)');
        set('depth', `${commas(Math.abs(s.wind))} m/s ${s.wind >= 0 ? 'E' : 'W'}`);
        set('temp', fmtT(s.temp));
        set('rain', s.storm ? 'Storm core' : s.activity > 0.62 ? 'Violent' : s.activity > 0.42 ? 'Turbulent' : 'Calm');
        set('biome', s.band);
        set('hab', `${w.spec.game?.habitability ?? 0} / 100`, 'No solid surface');
        const res = (w.spec.game?.resources || []).slice(0, 2).map((r) => r.name).join(' · ');
        set('note', res ? `${res} (skimming)` : 'Atmospheric skimming', res);
        return;
      }
      set('elev', fmtKm(s.elev), s.frozen ? 'Ice surface at sea level' : s.sea ? 'Sea floor, relative to sea level' : w.ocean ? 'Relative to sea level' : 'Relative to the mean datum');
      set('depth', s.sea || s.wet ? `${fmtDepth(s.depth)}${s.frozen ? ' · ice' : ''}` : '—');
      set('temp', fmtT(s.temp));
      set('rain', s.rain === null ? 'None' : `${fmtMm(s.rain)}`, s.rain === null ? 'No precipitation on this world' : `${w.precip.word}${s.temp < -2 ? ', falling as snow' : ''}`);
      set('biome', w.biomeName(s.biome));
      C.biome.style.setProperty('--dot', BIOME_LIST[s.biome]?.[2] || '#99826a');
      set('hab', `${s.hab} / 100`, `Local habitability (world: ${w.spec.game?.habitability ?? 0})`);
      C.hab.style.setProperty('--v', `${s.hab}%`);
      set('note', s.note, s.note);
    }

    // ------------------------------------------------------------------------------------------ frame loop
    frame(now) {
      if (this.ui.hidden !== this.wasHidden) { this.wasHidden = this.ui.hidden; if (this.mode !== 'closed') this.layout(); }
      if (this.mode === 'closed') return;
      if (this.ui.gallery?.isOpen() || this.ui.hidden) return;
      if (!this.exporting) this.checkWorld(now);
      if (this.flight || this.follow) this.stepFlight(now);
      if (this.chartable) this.syncGlobe(now);
      if (this.need.legend) this.renderLegend();
      if (this.cloudsOn() && this.cloudOffset !== null && Math.abs(wrap180(this.cloudDrift() - this.cloudOffset)) * this.scale() > 0.6) this.need.base = true;
      if (this.need.base) this.drawBase();
      if (this.need.overlay) this.drawOverlay();
      if (this.need.tele && now - (this.lastTele || 0) > 50) { this.lastTele = now; this.updateTelemetry(); }
    }
    cloudsOn() { return this.toggles.clouds && !!this.world?.clouds && !!this.tile; }
    cloudDrift() { return ((this.world.clouds.drift * this.engine.time) % TAU) / DEG; }

    /** follow the globe camera: view centre, visible area, sub-solar point */
    syncGlobe(now) {
      const e = this.engine, inst = e.instance, spec = e.spec, w = this.world;
      if (!inst || !spec || !w || w.inst !== inst) { if (this.globe) { this.globe = null; this.need.overlay = true; this.updateMarkers(); } return; }
      const canvas = e.canvas, W = canvas.clientWidth || 1, H = canvas.clientHeight || 1;
      const sun = e.sunDirection(spec);
      const rot = inst.rotation?.(e.time, sun) || e.rotationFor(spec, e.time, sun);
      const cam = e.camera, st = cam.state;
      let sig = `${st.yaw.toFixed(5)} ${st.pitch.toFixed(5)} ${st.distance.toFixed(5)} ${st.target.map((v) => v.toFixed(4)).join(' ')} ${cam.fov} ${W} ${H}`;
      for (const v of rot) sig += ` ${v.toFixed(5)}`;
      sig += ` ${sun[0].toFixed(4)} ${sun[1].toFixed(4)} ${sun[2].toFixed(4)}`;
      if (sig === this.camSig) return;
      this.camSig = sig;
      const f = cam.frame(W, H), pos = f.pos, vp = f.viewProj, inv = m3.transpose(rot);
      const b = v3.dot(pos, f.forward), c = v3.dot(pos, pos) - 1, disc = b * b - c;
      const centre = disc > 0 && -b - Math.sqrt(disc) > 0 ? v3.normalize(v3.add(pos, v3.scale(f.forward, -b - Math.sqrt(disc)))) : v3.normalize(pos);
      const visible = (p) => {
        if (v3.dot(p, pos) <= 1.0001) return false;
        const cw = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
        if (cw <= 0) return false;
        const x = (vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / cw, y = (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / cw;
        return x >= -1.001 && x <= 1.001 && y >= -1.001 && y <= 1.001;
      };
      const e1 = v3.perp(centre), e2 = v3.cross(centre, e1), outline = [];
      for (let k = 0; k <= 96; k++) {
        const a = ((k % 96) / 96) * TAU, side = v3.add(v3.scale(e1, Math.cos(a)), v3.scale(e2, Math.sin(a)));
        const at = (t) => v3.add(v3.scale(centre, Math.cos(t)), v3.scale(side, Math.sin(t)));
        let lo = 0, hi = Math.PI;
        for (let it = 0; it < 15; it++) { const mid = (lo + hi) / 2; if (visible(at(mid))) lo = mid; else hi = mid; }
        outline.push(llFromDir(m3.apply(inv, at(lo))));
      }
      const g = {
        centre: llFromDir(m3.apply(inv, centre)), outline: unwrapPath(outline), sun: m3.apply(inv, sun), rot, vp, pos, W, H,
        radius: Math.acos(clamp(1 / Math.max(1.0001, v3.len(pos)), 0, 1)),
      };
      const old = this.globe;
      this.globe = g;
      // redraw the chart only when something moved by a visible amount
      const s = this.scale(), d = this.drawnSig;
      if (!d || !old || Math.hypot(wrap180(g.centre[1] - d.centre[1]), g.centre[0] - d.centre[0]) * s > 0.45
        || Math.abs(g.outline[24][0] - d.o[0]) * s > 0.6 || Math.abs(wrap180(g.outline[0][1] - d.o[1])) * s > 0.8
        || Math.acos(clamp(v3.dot(g.sun, d.sun), -1, 1)) / DEG * s > 0.7) this.need.overlay = true;
      if (!this.hover && !this.pin && now - (this.lastCentre || 0) > 140) { this.lastCentre = now; this.need.tele = true; }
      this.updateMarkers();
    }
    /** pin and landing sites projected onto the globe */
    updateMarkers() {
      const g = this.globe, w = this.world;
      const wanted = new Map();
      if (g && w && this.mode !== 'closed') {
        if (this.toggles.sites) for (const s of this.siteList()) if (this.pin?.site !== s.letter) wanted.set(`site-${s.letter}`, { lat: s.lat, lon: s.lon, text: s.letter, cls: 'is-site' });
        if (this.pin) wanted.set('pin', { lat: this.pin.lat, lon: this.pin.lon, text: this.pin.site || '', cls: 'is-pin' });
      }
      for (const [k, el] of this.markers) if (!wanted.has(k)) { el.remove(); this.markers.delete(k); }
      for (const [k, m] of wanted) {
        let el = this.markers.get(k);
        if (!el) { el = document.createElement('div'); this.markers.set(k, el); this.globeLayer.append(el); }
        const cls = `ws-sm-mark ${m.cls}`;
        if (el.className !== cls) el.className = cls;
        if (el.dataset.t !== m.text) { el.dataset.t = m.text; el.textContent = m.text; }
        const p = m3.apply(g.rot, dirFromLL(m.lat, m.lon));
        const facing = v3.dot(p, v3.normalize(v3.sub(g.pos, p)));
        const vp = g.vp, cw = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
        if (facing <= 0.02 || cw <= 0) { el.style.opacity = '0'; continue; }
        const x = ((vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / cw * 0.5 + 0.5) * g.W, y = (0.5 - (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / cw * 0.5) * g.H;
        el.style.opacity = String(Math.min(1, facing * 4));
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      }
    }

    // ------------------------------------------------------------------------------------------- drawing
    sizeCanvas(cv) {
      const [W, H] = this.chartSize(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(W * dpr), h = Math.round(H * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      return g;
    }
    /** one tile's canvas drawn at its place on the chart, repeated across the date line */
    blit(g, P, tile, canvas, shift = 0) {
      const mid = tile.lon0 + tile.lonSpan / 2 + shift;
      const x = P.W / 2 + (wrap180(mid - P.lon) - tile.lonSpan / 2) * P.s, y = P.y(tile.lat0), w = tile.lonSpan * P.s, h = tile.latSpan * P.s;
      for (const turn of [-1, 0, 1]) { const left = x + turn * 360 * P.s; if (left < P.right && left + w > P.left) g.drawImage(canvas, left, y, w + 0.3, h); }
    }
    drawBase() {
      this.need.base = false;
      const g = this.sizeCanvas(this.baseCv), P = this.proj();
      const tile = this.tile;
      this.cloudOffset = null;
      if (!tile) { this.drawnLayer = null; return; }
      const canvas = tile.layers.get(this.layer) || (this.drawnLayer ? tile.layers.get(this.drawnLayer) : null);
      if (!canvas) return; // the layer is still being drawn; setLayer asks again when it is ready
      g.save(); clipChart(g, P);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      this.blit(g, P, tile, canvas);
      const d = this.detail;
      if (d && this.view.zoom > 1.05 && d.layers.has(this.layer)) this.blit(g, P, d, d.layers.get(this.layer));
      if (this.cloudsOn()) {
        this.cloudOffset = this.cloudDrift();
        g.globalAlpha = this.layer === 'color' || this.layer === 'night' ? 1 : 0.7;
        if (this.layer === 'night') g.globalAlpha = 0.16;
        this.blit(g, P, tile, cloudCanvas(this.world, tile), this.cloudOffset);
        g.globalAlpha = 1;
      }
      g.restore();
      if (tile.layers.has(this.layer)) this.drawnLayer = this.layer;
    }
    /** night shading mask in chart space for the sun direction in object space */
    nightMask(sun) {
      const m = this.mask || (this.mask = Object.assign(document.createElement('canvas'), { width: 360, height: 180 }));
      const key = sun.map((v) => v.toFixed(3)).join(',');
      if (this.maskKey === key) return m;
      this.maskKey = key;
      const g = m.getContext('2d'), img = g.createImageData(360, 180), d = img.data;
      for (let y = 0; y < 180; y++) {
        const lat = (89.5 - y) * DEG, cl = Math.cos(lat), sl = Math.sin(lat) * sun[1];
        for (let x = 0; x < 360; x++) {
          const lon = (x - 179.5) * DEG, mu = cl * (Math.cos(lon) * sun[0] - Math.sin(lon) * sun[2]) + sl;
          const night = smoothstep(0.07, -0.17, mu), dusk = Math.exp(-((mu / 0.07) ** 2)), o = (y * 360 + x) * 4;
          d[o] = 2 + 80 * dusk * (1 - night * 0.7); d[o + 1] = 6 + 30 * dusk * (1 - night * 0.7); d[o + 2] = 18 + 6 * dusk;
          d[o + 3] = 255 * clamp(night * 0.74 + dusk * 0.12, 0, 0.8);
        }
      }
      g.putImageData(img, 0, 0);
      return m;
    }
    drawDayNight(g, P, tile, sun) {
      const mask = this.nightMask(sun);
      const full = { lon0: -180, lat0: 90, lonSpan: 360, latSpan: 180 };
      g.save(); clipChart(g, P);
      g.imageSmoothingEnabled = true;
      this.blit(g, P, full, mask);
      if (!this.world.gas && this.layer !== 'night') { // city lights and lava glow on the dark side
        const key = `${this.maskKey}|${this.dataKey}`;
        if (this.litKey !== key || this.litTile !== tile) {
          this.litKey = key; this.litTile = tile;
          const lit = this.litCanvas || (this.litCanvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 }));
          const lg = lit.getContext('2d');
          lg.globalCompositeOperation = 'source-over'; lg.clearRect(0, 0, 1024, 512);
          lg.drawImage(lightsCanvas(this.world, tile), 0, 0, 1024, 512);
          const solid = this.solid || (this.solid = Object.assign(document.createElement('canvas'), { width: 360, height: 180 }));
          const sg = solid.getContext('2d'), img = sg.createImageData(360, 180);
          const src = mask.getContext('2d').getImageData(0, 0, 360, 180).data;
          for (let i = 0; i < 360 * 180; i++) img.data[i * 4 + 3] = Math.max(0, Math.min(255, (src[i * 4 + 3] - 60) * 1.8));
          sg.putImageData(img, 0, 0);
          lg.globalCompositeOperation = 'destination-in'; lg.drawImage(solid, 0, 0, 1024, 512);
        }
        g.globalCompositeOperation = 'lighter';
        this.blit(g, P, full, this.litCanvas);
        g.globalCompositeOperation = 'source-over';
      }
      // terminator and the sub-solar point
      const e1 = v3.perp(sun), e2 = v3.cross(sun, e1), line = [];
      for (let k = 0; k <= 180; k++) { const a = (k / 180) * TAU; line.push(llFromDir(v3.add(v3.scale(e1, Math.cos(a)), v3.scale(e2, Math.sin(a))))); }
      g.strokeStyle = 'rgba(255,196,110,0.85)'; g.lineWidth = 1.2 * P.k; g.setLineDash([5 * P.k, 4 * P.k]);
      strokeWrapped(g, P, unwrapPath(line));
      g.setLineDash([]);
      const [lat, lon] = llFromDir(sun), x = P.x(lon), y = P.y(lat), k = P.k;
      g.strokeStyle = 'rgba(30,16,2,0.8)'; g.lineWidth = 3.4 * k;
      for (const [color, width] of [['rgba(30,16,2,0.8)', 3.6 * k], ['#ffd37a', 1.5 * k]]) {
        g.strokeStyle = color; g.lineWidth = width;
        g.beginPath(); g.arc(x, y, 4.2 * k, 0, TAU);
        for (let r = 0; r < 8; r++) { const a = (r / 8) * TAU; g.moveTo(x + Math.cos(a) * 6.5 * k, y + Math.sin(a) * 6.5 * k); g.lineTo(x + Math.cos(a) * 9.5 * k, y + Math.sin(a) * 9.5 * k); }
        g.stroke();
      }
      g.restore();
    }
    windAt() {
      const w = this.world;
      if (!w || w.gas || w.airless) return null;
      if (w.windFn !== undefined) return w.windFn;
      const params = w.climate?.params, core = WS.gen.terrain.hydrologyCore?.();
      if (!params || !core?.windAt) return (w.windFn = null);
      const p = { seed: (params.seed | 0) || 1, climate: Object.assign({ substellar: [1, 0, 0] }, params.climate) };
      const out = [0, 0, 0], memo = new Map();
      w.windFn = (lat, lon) => {
        const key = `${(lat * 2) | 0},${(lon * 2) | 0}`;
        let uv = memo.get(key);
        if (uv) return uv;
        const d = dirFromLL(lat, lon);
        core.windAt(p, d, out);
        const el = Math.hypot(d[2], d[0]) || 1, ex = d[2] / el, ez = -d[0] / el;
        const nx = d[1] * ez, ny = d[2] * ex - d[0] * ez, nz = -d[1] * ex;
        uv = [out[0] * ex + out[2] * ez, out[0] * nx + out[1] * ny + out[2] * nz];
        if (memo.size > 20000) memo.clear();
        memo.set(key, uv);
        return uv;
      };
      return w.windFn;
    }
    /** vector overlays shared by the screen chart and the exported image */
    paintOverlays(g, P, { screen }) {
      const w = this.world;
      if (this.toggles.grid) drawGrid(g, P, w, screen && P.W < 520);
      if (w.gas && this.layer !== 'storms') drawBands(g, P, w);
      if (this.windOn()) { const wind = this.windAt(); if (w.gas || wind) drawWinds(g, P, w, wind, this.layer === 'plates'); }
      if (this.layer === 'plates' && this.plates.length) drawPlateArrows(g, P, this.plates);
      if (this.toggles.sites) this.drawSites(g, P);
    }
    drawSites(g, P) {
      const k = P.k;
      g.save(); clipChart(g, P);
      for (const s of this.siteList().slice().reverse()) {
        if (this.pin?.site === s.letter) continue;
        const x = P.x(s.lon), y = P.y(s.lat), big = this.focusSite === s.letter, r = (big ? 11 : 8.5) * k;
        g.beginPath(); g.arc(x, y, r + 1.6 * k, 0, TAU); g.fillStyle = 'rgba(2,6,14,0.72)'; g.fill();
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = big ? '#ffd166' : 'rgba(12,20,34,0.94)'; g.fill();
        g.lineWidth = 1.6 * k; g.strokeStyle = '#ffd166'; g.stroke();
        label(g, s.letter, x, y + 0.5 * k, { size: (big ? 12 : 10.5) * k, align: 'center', base: 'middle', weight: 750, color: big ? '#141006' : '#ffe3a1', halo: 'rgba(0,0,0,0)' });
      }
      g.restore();
    }
    drawOverlay() {
      this.need.overlay = false;
      const g = this.sizeCanvas(this.overCv), w = this.world;
      if (!w || !this.tile) { this.drawnSig = null; this.paintBlank(g); return; }
      const P = this.proj();
      const globe = this.globe;
      if (this.toggles.night && globe) this.drawDayNight(g, P, this.tile, globe.sun);
      this.paintOverlays(g, P, { screen: true });
      g.save(); clipChart(g, P);
      if (globe) { // the globe's view: visible area and centre
        const accent = this.ui.accent || '#8cc8ff';
        g.lineJoin = 'round';
        g.strokeStyle = 'rgba(2,6,14,0.62)'; g.lineWidth = 3.6; strokeWrapped(g, P, globe.outline);
        g.strokeStyle = accent; g.lineWidth = 1.4; g.setLineDash([6, 4]); strokeWrapped(g, P, globe.outline); g.setLineDash([]);
        const x = P.x(globe.centre[1]), y = P.y(globe.centre[0]);
        for (const [color, width] of [['rgba(2,6,14,0.8)', 3.8], [accent, 1.5]]) {
          g.strokeStyle = color; g.lineWidth = width;
          g.beginPath(); g.arc(x, y, 6.5, 0, TAU);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(x + dx * 4, y + dy * 4); g.lineTo(x + dx * 12, y + dy * 12); }
          g.stroke();
        }
        this.drawnSig = { centre: globe.centre, o: [globe.outline[24][0], globe.outline[0][1]], sun: globe.sun };
      }
      if (this.pin) {
        const x = P.x(this.pin.lon), y = P.y(this.pin.lat);
        g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x - 4, y - 8, x - 8.5, y - 11, x - 8.5, y - 16.5); g.arc(x, y - 16.5, 8.5, Math.PI, 0); g.bezierCurveTo(x + 8.5, y - 11, x + 4, y - 8, x, y); g.closePath();
        g.fillStyle = '#ffffff'; g.strokeStyle = 'rgba(2,6,14,0.9)'; g.lineWidth = 3; g.stroke(); g.fill();
        if (this.pin.site) label(g, this.pin.site, x, y - 16, { size: 11, align: 'center', base: 'middle', weight: 800, color: '#0b1220', halo: 'rgba(0,0,0,0)' });
        else { g.beginPath(); g.arc(x, y - 16.5, 3.4, 0, TAU); g.fillStyle = '#0b1220'; g.fill(); }
        g.beginPath(); g.arc(x, y, 2.2, 0, TAU); g.fillStyle = '#fff'; g.fill();
      }
      if (this.hover) {
        const x = P.x(this.hover[1]), y = P.y(this.hover[0]);
        g.strokeStyle = 'rgba(255,255,255,0.38)'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(P.left, y); g.lineTo(x - 8, y); g.moveTo(x + 8, y); g.lineTo(P.right, y); g.moveTo(x, P.top); g.lineTo(x, y - 8); g.moveTo(x, y + 8); g.lineTo(x, P.bottom); g.stroke();
        g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, y, 3.5, 0, TAU); g.stroke();
      }
      g.restore();
      drawScale(g, P, w);
    }
    paintBlank(g) {
      const [W, H] = this.chartSize(), s = Math.min(W / 360, H / 180);
      const P = projector(W, H, s, 0, 0);
      g.save(); g.globalAlpha = 0.5; drawGrid(g, P, null, true); g.restore();
    }

    renderLegend() {
      this.need.legend = false;
      const w = this.world, h = this.ui.h;
      if (!w || !this.tile) { this.legendEl.replaceChildren(); return; }
      if (this.layer === 'plates' && w.tectonics && !this.tile.plate) { this.need.legend = true; return; }
      const model = legendOf(w, this.layer, { biomes: this.biomes, plates: this.plates });
      const title = (LAYERS[this.family].find(([id]) => id === this.layer) || [])[2];
      let body;
      const gradient = (stops) => `linear-gradient(90deg, ${stops.map(([t, c]) => `${cssRgb(c)} ${(t * 100).toFixed(1)}%`).join(', ')})`;
      const ticks = (list) => h('div', { class: 'ws-sm-ticks' }, list.map(([t, text]) => h('span', { style: `left:${clamp(t, 0, 1) * 100}%; transform:translateX(-${clamp(t, 0, 1) * 100}%)` }, text)));
      if (model.kind === 'gradient') body = h('div', { class: 'ws-sm-scale' }, h('i', { style: `background:${gradient(model.stops)}` }), ticks(model.ticks));
      else if (model.kind === 'split') {
        body = h('div', { class: 'ws-sm-split' }, model.parts.map((p) => h('div', { class: 'ws-sm-scale', style: `flex:${p.share}` }, h('i', { style: `background:${gradient(p.stops.map((c, i) => [i / (p.stops.length - 1), c]))}` }), ticks(p.ticks))));
      } else if (model.kind === 'swatches') body = h('ul', { class: 'ws-sm-swatches' }, model.items.map(([c, text, extra]) => h('li', null, h('i', { style: `background:${cssRgb(c)}` }), h('span', null, text), extra ? h('em', null, extra) : null)));
      else if (model.kind === 'lines') body = h('ul', { class: 'ws-sm-swatches' }, model.items.map(([c, text, shape]) => h('li', null, h('i', { class: `is-${shape}`, style: `--c:${cssRgb(c)}` }), h('span', null, text))));
      else body = h('dl', { class: 'ws-sm-stats' }, model.items.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))));
      const caption = model.title || '';
      this.legendEl.replaceChildren(h('div', { class: 'ws-sm-legend-head' }, h('b', null, title), h('span', null, caption)), body);
      this.measureDock();
    }

    // -------------------------------------------------------------------------------------------- export
    async exportPNG() {
      const w = this.world;
      if (!w || this.state !== 'ready' || this.exporting) return;
      this.exporting = true;
      this.exportBtn.disabled = true;
      const { ui } = this, layer = this.layer;
      const cube = w.gas ? w.inst.baker.textures.color.width : w.cube;
      const W = cube >= 512 ? 4096 : 2048, H = W / 2;
      const toast = (message, extra) => ui.toast({ title: 'Rendering survey chart', message, key: 'survey-export', timeout: 0, ...extra });
      const inst = w.inst, key = this.dataKey;
      const alive = () => this.engine.instance === inst && this.dataKey === key;
      try {
        const k = W / 1200, head = Math.round(70 * k), foot = Math.round(96 * k), pad = Math.round(16 * k);
        const out = document.createElement('canvas');
        out.width = W + pad * 2; out.height = H + head + foot + pad;
        const g = out.getContext('2d');
        g.fillStyle = '#05080f'; g.fillRect(0, 0, out.width, out.height);
        toast(`${W} × ${H}`);
        const map = document.createElement('canvas'); map.width = W; map.height = H;
        const mg = map.getContext('2d');
        // four quadrants with an overlap, so shading and outlines have no seams (the screen tile is half this size)
        const margin = 24, step = 360 / W;
        for (let q = 0; q < 4; q++) {
          toast(`${W} × ${H} · part ${q + 1} of 4`);
          const cx = q % 2, cy = q >> 1, tw = W / 2, th = H / 2;
          const top = cy ? th - margin : 0, bottom = cy ? H : th + margin;
          const rect = { lon0: -180 + (cx * tw - margin) * step, lat0: 90 - top * step, lonSpan: (tw + 2 * margin) * step, latSpan: (bottom - top) * step };
          const tile = w.gas ? await this.reader.gas(w, rect, tw + 2 * margin, bottom - top, alive) : await this.reader.terrain(w, rect, tw + 2 * margin, bottom - top, alive);
          if (layer === 'plates' && w.tectonics) await this.reader.plates(w, tile, alive);
          const cv = await composeLayer(w, tile, layer, alive);
          mg.drawImage(cv, margin, cy * th - top, tw, th, cx * tw, cy * th, tw, th);
        }
        g.drawImage(map, pad, head);
        g.save();
        g.translate(pad, head);
        const P = projector(W, H, W / 360, 0, 0, k);
        if (this.cloudsOn()) { g.save(); clipChart(g, P); g.globalAlpha = layer === 'night' ? 0.16 : layer === 'color' ? 1 : 0.7; this.blit(g, P, this.tile, cloudCanvas(w, this.tile), this.cloudDrift()); g.restore(); }
        if (this.toggles.night && this.globe) this.drawDayNight(g, P, this.tile, this.globe.sun);
        const focus = this.focusSite;
        this.focusSite = null;
        this.paintOverlays(g, P, { screen: false });
        this.focusSite = focus;
        if (this.pin) { const x = P.x(this.pin.lon), y = P.y(this.pin.lat); g.beginPath(); g.arc(x, y, 7 * k, 0, TAU); g.lineWidth = 3.4 * k; g.strokeStyle = '#05080f'; g.stroke(); g.lineWidth = 1.6 * k; g.strokeStyle = '#fff'; g.stroke(); label(g, `${fmtLat(this.pin.lat)} ${fmtLon(this.pin.lon)}`, x + 11 * k, y - 6 * k, { size: 11 * k }); }
        drawScale(g, P, w);
        g.restore();
        g.strokeStyle = 'rgba(160,196,240,0.35)'; g.lineWidth = Math.max(1, k); g.strokeRect(pad - 0.5, head - 0.5, W + 1, H + 1);
        this.exportFrame(g, w, layer, { k, pad, W, H, head, foot, width: out.width });
        const blob = await new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be encoded'))), 'image/png'));
        const name = `${ui.fileName(`survey_${layer}_${W}x${H}`)}.png`;
        UI.export.save(blob, name);
        this.lastExport = { name, bytes: blob.size, width: out.width, height: out.height, blob };
        ui.toast({ kind: 'ok', title: 'Survey chart saved', message: name, key: 'survey-export', timeout: 3200 });
      } catch (e) {
        if (e !== CANCEL) { WS.reportError('survey export', e); ui.toast({ kind: 'error', title: 'Export failed', message: String(e.message || e), key: 'survey-export' }); } else ui.toast({ title: 'Export cancelled', message: 'The world changed.', key: 'survey-export' });
      } finally {
        this.exporting = false;
        this.exportBtn.disabled = this.state !== 'ready';
        this.litKey = null; this.litTile = null;
        this.need.base = this.need.overlay = true;
      }
    }
    exportFrame(g, w, layer, { k, pad, W, H, head, foot, width }) {
      const title = (LAYERS[w.gas ? 'gas' : 'terrestrial'].find(([id]) => id === layer) || [])[2];
      const text = (s, x, y, o) => label(g, s, x, y, { halo: 'rgba(0,0,0,0)', mono: false, ...o });
      text(w.name, pad, head * 0.5, { size: 26 * k, weight: 300, color: '#f4f8ff', base: 'middle' });
      g.font = `300 ${26 * k}px -apple-system, BlinkMacSystemFont, sans-serif`;
      const after = pad + g.measureText(w.name).width + 14 * k;
      text(`${w.spec.typeName.toUpperCase()}  ·  SEED ${w.spec.seed}`, after, head * 0.5 + 2 * k, { size: 11 * k, weight: 650, color: '#8fa6c8', base: 'middle' });
      text(title, width - pad, head * 0.36, { size: 16 * k, weight: 600, color: '#e8f0fc', align: 'right', base: 'middle' });
      text(`Equirectangular · radius ${commas(w.R)} km · Worldsmith survey`, width - pad, head * 0.7, { size: 10.5 * k, color: '#8fa6c8', align: 'right', base: 'middle' });
      const model = legendOf(w, layer, { biomes: this.biomes, plates: this.plates });
      let x = pad, y = head + H + 20 * k;
      if (model.title) text(model.title, x, y, { size: 11 * k, weight: 600, color: '#b8cbe8', base: 'middle' });
      y += 14 * k;
      const bar = (stops, bx, bw, ticks) => {
        const grad = g.createLinearGradient(bx, 0, bx + bw, 0);
        for (const [t, c] of stops) grad.addColorStop(clamp(t, 0, 1), cssRgb(c));
        g.fillStyle = grad; g.fillRect(bx, y, bw, 12 * k);
        for (const [t, s] of ticks) text(s, bx + clamp(t, 0, 1) * bw, y + 28 * k, { size: 10.5 * k, color: '#cfdcf0', align: t < 0.05 ? 'left' : t > 0.95 ? 'right' : 'center' });
      };
      if (model.kind === 'gradient') bar(model.stops, x, Math.min(W, 760 * k), model.ticks);
      else if (model.kind === 'split') { let bx = x; const total = Math.min(W, 820 * k); for (const p of model.parts) { const bw = total * p.share; bar(p.stops.map((c, i) => [i / (p.stops.length - 1), c]), bx, bw - 2 * k, p.ticks); bx += bw; } }
      else {
        let cx = x, cy = y + 6 * k;
        g.font = `500 ${11 * k}px -apple-system, BlinkMacSystemFont, sans-serif`;
        for (const [a, b, c] of model.items) {
          const str = model.kind === 'stats' ? `${a}: ${b}` : `${b}${c && model.kind === 'swatches' ? `  ${c}` : ''}`;
          const tw = g.measureText(str).width + (model.kind === 'stats' ? 22 * k : 34 * k);
          if (cx + tw > pad + W) { cx = x; cy += 20 * k; }
          if (model.kind !== 'stats') { g.fillStyle = cssRgb(a); g.fillRect(cx, cy - 5 * k, model.kind === 'lines' ? 14 * k : 10 * k, model.kind === 'lines' ? 3 * k : 10 * k); }
          text(str, cx + (model.kind === 'stats' ? 0 : 19 * k), cy, { size: 11 * k, color: '#d8e4f6', base: 'middle' });
          g.font = `500 ${11 * k}px -apple-system, BlinkMacSystemFont, sans-serif`;
          cx += tw;
        }
      }
    }
  }

  // ===================================================================================================== styles
  const CSS = `
.ws-sm { position: absolute; z-index: 3; display: flex; flex-direction: column; gap: 7px; padding: 8px 9px 9px; overflow: hidden auto; scrollbar-width: thin; scrollbar-color: rgba(150,186,234,0.22) transparent; }
.ws-sm[hidden], .ws-sm-globe[hidden] { display: none !important; }
#ui .ws-panel.ws-sm { background: linear-gradient(180deg, rgba(11, 16, 27, 0.9), rgba(6, 9, 16, 0.9)); }
.ws-sm > * { flex: none; }
.ws-sm-head { display: flex; align-items: center; gap: 8px; height: 28px; padding-left: 4px; }
.ws-sm-head > .ws-ico { color: var(--ws-accent); }
.ws-sm-title { display: flex; align-items: baseline; gap: 9px; flex: 1; min-width: 0; }
.ws-sm-title .ws-kicker { color: var(--ws-ink-2); white-space: nowrap; }
.ws-sm-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; color: var(--ws-ink-3); }
.ws-sm-head .ws-btn, .ws-sm-zoom .ws-btn { width: 26px; height: 26px; }
.ws-sm-modes { display: flex; gap: 2px; }
.ws-sm-vsep { width: 1px; height: 16px; background: var(--ws-line); }
.ws-sm-layers .ws-seg button { padding: 0 2px; font-size: 11px; }
.ws-sm-layers .ws-seg { grid-auto-columns: auto; justify-content: stretch; }
.ws-sm-tools { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
.ws-sm-toggles, .ws-sm-zoom { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; }
.ws-sm-chip { height: 23px; padding: 0 8px; border: 1px solid var(--ws-line); border-radius: 12px; font-size: 11px; font-weight: 550; color: var(--ws-ink-3); white-space: nowrap; transition: color 0.12s, background-color 0.12s, border-color 0.12s; }
#ui .ws-sm-chip:hover { color: var(--ws-ink); border-color: var(--ws-line-2); }
#ui .ws-sm-chip[aria-pressed="true"] { color: #fff; background: var(--ws-accent-wash); border-color: var(--ws-accent-line); }
.ws-sm-chip[hidden] { display: none; }
.ws-sm-zoomtext { min-width: 38px; height: 26px; font: 600 10.5px/1 var(--ws-mono); color: var(--ws-ink-2); border-radius: 4px; }
#ui .ws-sm-zoomtext:hover { background: var(--ws-wash-2); color: var(--ws-ink); }
.ws-sm-chart { position: relative; width: 100%; aspect-ratio: 2 / 1; background: #02050b; border: 1px solid var(--ws-line); border-radius: 4px; overflow: hidden; }
.ws-sm-chart canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.ws-sm-over { cursor: crosshair; touch-action: none; }
#ui .ws-sm-over:focus-visible { outline: 1.5px solid var(--ws-accent); outline-offset: -2px; }
.ws-sm-msg { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: none; align-items: center; gap: 10px; max-width: 92%; padding: 7px 14px 7px 12px; border: 1px solid var(--ws-line-2); border-radius: 18px; background: var(--ws-glass-solid); font-size: 11.5px; color: var(--ws-ink-2); pointer-events: none; white-space: nowrap; overflow: hidden; }
.ws-sm-msg span { overflow: hidden; text-overflow: ellipsis; }
.ws-sm-msg.is-visible { display: flex; }
.ws-sm-msg.is-error { color: #ff9a8d; }
.ws-sm-msg.is-error .ws-spinner { display: none; }
.ws-sm-legend { min-height: 44px; display: flex; flex-direction: column; gap: 4px; padding: 0 2px; }
.ws-sm-legend:empty { visibility: hidden; }
.ws-sm-legend-head { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.ws-sm-legend-head b { font-size: 11px; font-weight: 650; white-space: nowrap; }
.ws-sm-legend-head span { font-size: 10.5px; color: var(--ws-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ws-sm-scale i { display: block; height: 8px; border-radius: 2px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08); }
.ws-sm-ticks { position: relative; height: 14px; font: 500 9.5px/14px var(--ws-mono); color: var(--ws-ink-2); }
.ws-sm-ticks span { position: absolute; top: 0; white-space: nowrap; }
.ws-sm-split { display: flex; gap: 3px; }
.ws-sm-swatches { display: flex; flex-wrap: wrap; gap: 3px 11px; margin: 0; padding: 0; list-style: none; max-height: 48px; overflow: auto; scrollbar-width: thin; }
.ws-sm-swatches li { display: flex; align-items: center; gap: 5px; font-size: 10.5px; color: var(--ws-ink-2); white-space: nowrap; }
.ws-sm-swatches i { width: 9px; height: 9px; border-radius: 2px; flex: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.14); }
.ws-sm-swatches i.is-line, .ws-sm-swatches i.is-teeth, .ws-sm-swatches i.is-arrow, .ws-sm-swatches i.is-wind { width: 15px; height: 3px; border-radius: 1px; background: var(--c); box-shadow: none; position: relative; }
.ws-sm-swatches i.is-teeth::after { content: ""; position: absolute; left: 4px; bottom: 2px; border: 4px solid transparent; border-bottom: 5px solid var(--c); border-top: 0; }
.ws-sm-swatches i.is-arrow::after, .ws-sm-swatches i.is-wind::after { content: ""; position: absolute; right: -2px; top: -2.5px; border: 4px solid transparent; border-left: 5px solid var(--c); border-right: 0; }
.ws-sm-swatches i.is-wind { height: 1px; }
.ws-sm-swatches em { font: 500 9.5px/1 var(--ws-mono); font-style: normal; color: var(--ws-ink-3); }
.ws-sm-stats { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 0; }
.ws-sm-stats div { display: flex; gap: 5px; align-items: baseline; }
.ws-sm-stats dt { font-size: 10.5px; color: var(--ws-ink-3); }
.ws-sm-stats dd { margin: 0; font: 500 11px/1.4 var(--ws-mono); color: var(--ws-ink); }
.ws-sm-side { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.ws-sm-inset { display: none; }
.ws-sm-tele { border: 1px solid var(--ws-line); border-radius: 5px; background: rgba(8, 12, 21, 0.7); padding: 5px 9px 7px; }
.ws-sm-tele-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 23px; }
.ws-sm-src { display: inline-flex; align-items: center; gap: 6px; font-size: 9.5px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--ws-ink-3); }
.ws-sm-src::before { content: ""; width: 7px; height: 7px; border-radius: 50%; border: 1.5px solid var(--ws-accent); }
.ws-sm-src[data-kind="hover"]::before { border-color: #fff; }
.ws-sm-src[data-kind="pin"] { color: #fff; }
.ws-sm-src[data-kind="pin"]::before { background: #fff; border-color: #fff; }
.ws-sm-tele-actions { display: flex; gap: 3px; }
.ws-sm-tele-actions .ws-sm-chip { height: 20px; font-size: 10px; }
.ws-sm-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px 8px; }
.ws-sm-cell { min-width: 0; display: flex; flex-direction: column; }
.ws-sm-cell > span { font-size: 9.5px; color: var(--ws-ink-3); white-space: nowrap; }
.ws-sm-cell b { font: 550 11.5px/1.45 var(--ws-mono); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; user-select: text; -webkit-user-select: text; }
.ws-sm-cell.is-wide { grid-column: span 2; }
.ws-sm-cell.is-triple { grid-column: span 3; }
.ws-sm-cell[data-key="biome"] b, .ws-sm-cell[data-key="note"] b { font-family: var(--ws-font); font-size: 12px; }
.ws-sm-cell[data-key="biome"] b::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 2px; background: var(--dot, transparent); }
.ws-sm-cell[data-key="hab"] b { background: linear-gradient(90deg, var(--ws-accent) var(--v, 0%), rgba(150,186,234,0.16) var(--v, 0%)) left bottom / 100% 2px no-repeat; }
.ws-sm-sites-head { display: flex; align-items: baseline; gap: 10px; padding: 1px 2px 4px; }
.ws-sm-sites-head .ws-kicker { color: var(--ws-ink-2); white-space: nowrap; }
.ws-sm-sites-note { flex: 1; min-width: 0; text-align: right; font-size: 10.5px; color: var(--ws-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ws-sm-sitelist { display: flex; flex-direction: column; gap: 3px; margin: 0; padding: 0; list-style: none; }
.ws-sm-site { display: flex; align-items: center; gap: 9px; width: 100%; padding: 4px 8px 4px 6px; border: 1px solid var(--ws-line); border-radius: 5px; text-align: left; background: rgba(8, 12, 21, 0.55); transition: border-color 0.12s, background-color 0.12s; }
#ui .ws-sm-site:hover { border-color: var(--ws-line-2); background: var(--ws-wash-2); }
#ui .ws-sm-site[aria-current="true"] { border-color: #ffd166; background: rgba(255, 209, 102, 0.1); }
.ws-sm-letter { flex: none; display: grid; place-items: center; width: 20px; height: 20px; border: 1.5px solid #ffd166; border-radius: 50%; font: 750 11px/1 var(--ws-mono); font-style: normal; color: #ffe3a1; }
.ws-sm-site[aria-current="true"] .ws-sm-letter { background: #ffd166; color: #141006; }
.ws-sm-site-text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.ws-sm-site-text > * { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ws-sm-site-text b { font-size: 11.5px; font-weight: 600; }
.ws-sm-site-text b em { font-style: normal; font-weight: 400; color: var(--ws-ink-2); }
.ws-sm-site-text span { font: 500 10px/1.35 var(--ws-mono); color: var(--ws-ink-2); }
.ws-sm-site-text span.ws-sm-why { font-family: var(--ws-font); font-size: 10.5px; color: var(--ws-ink-3); }
.ws-sm-score { flex: none; width: 30px; display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
.ws-sm-score b { font: 650 13px/1 var(--ws-mono); }
.ws-sm-score i { width: 100%; height: 3px; border-radius: 2px; background: linear-gradient(90deg, #ffd166 var(--v), rgba(150,186,234,0.18) var(--v)); }
.ws-sm-empty { padding: 8px; font-size: 11.5px; color: var(--ws-ink-3); }
.ws-sm-unavailable { display: none; align-items: flex-start; gap: 12px; padding: 6px 6px 8px; color: var(--ws-ink-2); }
.ws-sm-unavailable .ws-ico { width: 22px; height: 22px; color: var(--ws-ink-3); }
.ws-sm-unavailable strong { display: block; font-weight: 600; color: var(--ws-ink); }
.ws-sm-unavailable p { font-size: 11.5px; line-height: 1.5; }
.ws-sm.is-unavailable > .ws-sm-layers, .ws-sm.is-unavailable > .ws-sm-tools, .ws-sm.is-unavailable > .ws-sm-chart, .ws-sm.is-unavailable > .ws-sm-legend, .ws-sm.is-unavailable > .ws-sm-side, .ws-sm.is-unavailable .ws-sm-modes, .ws-sm.is-unavailable .ws-sm-vsep { display: none; }
.ws-sm.is-unavailable > .ws-sm-unavailable { display: flex; }

/* globe markers */
.ws-sm-globe { position: fixed; left: 0; top: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; }
.ws-sm-mark { position: absolute; left: 0; top: 0; width: 0; height: 0; transition: opacity 0.15s; }
.ws-sm-mark.is-site { width: 19px; height: 19px; margin: -9.5px 0 0 -9.5px; display: grid; place-items: center; border: 1.5px solid #ffd166; border-radius: 50%; background: rgba(8, 13, 24, 0.82); font: 750 10px/1 var(--ws-mono); color: #ffe3a1; box-shadow: 0 0 0 1.5px rgba(2,6,14,0.55); }
.ws-sm-mark.is-pin::before { content: ""; position: absolute; left: -13px; top: -13px; width: 26px; height: 26px; border: 1.5px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1.5px rgba(2,6,14,0.7), inset 0 0 0 1.5px rgba(2,6,14,0.7); }
.ws-sm-mark.is-pin::after { content: ""; position: absolute; left: -2.5px; top: -2.5px; width: 5px; height: 5px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1.5px rgba(2,6,14,0.7); }
.ws-sm-mark.is-pin { font: 750 11px/1 var(--ws-mono); color: #fff; text-indent: 16px; text-shadow: 0 0 3px #000, 0 0 6px #000; white-space: nowrap; line-height: 0; }

/* ---- docked: a card at the lower right; the inspector shrinks to sit above it */
#ui.survey-dock .ws-sm { right: var(--ws-edge); bottom: var(--ws-edge); width: min(452px, calc(100% - 2 * var(--ws-edge))); max-height: calc(100% - var(--ws-top) - var(--ws-edge)); }
#ui.survey-dock:not(.is-narrow) .ws-inspector { bottom: calc(var(--sm-dock-h, 520px) + 22px); }
#ui.survey-dock .ws-sm-sitelist { flex-direction: row; gap: 4px; }
#ui.survey-dock .ws-sm-sitelist li { flex: 1; min-width: 0; }
#ui.survey-dock .ws-sm-sitelist .ws-sm-empty { padding: 4px 6px; }
#ui.survey-dock .ws-sm-site { justify-content: center; gap: 7px; padding: 4px 2px; }
#ui.survey-dock .ws-sm-site-text { display: none; }
#ui.survey-dock .ws-sm-score { width: auto; min-width: 22px; align-items: center; }
#ui.survey-dock .ws-sm-score b { font-size: 11.5px; }
#ui.survey-dock:not(.is-narrow) .ws-chip:not(.is-boot) { left: calc(50% - 150px); }

/* ---- split: globe on the left (top in portrait), chart pane on the right */
#ui.survey-split .ws-sm { right: var(--ws-edge); top: var(--ws-top); bottom: var(--ws-edge); width: calc(var(--sm-pane) - var(--ws-edge) - 6px); }
#ui.survey-split.survey-portrait .ws-sm { left: var(--ws-edge); width: auto; top: auto; height: calc(var(--sm-pane) - var(--ws-edge)); }
#ui.survey-split:not(.survey-portrait) .ws-inspector, #ui.survey-split:not(.survey-portrait) .ws-rail-right { right: calc(var(--sm-pane) + 6px); }
#ui.survey-split:not(.survey-portrait) .ws-chip { left: calc((100% - var(--sm-pane)) / 2); }
#ui.survey-split:not(.survey-portrait) .ws-identity { max-width: calc(100vw - var(--sm-pane) - 2 * var(--ws-edge)); }
#ui.survey-split .ws-id-desc { display: none; }

#ui.survey-split:not(.survey-portrait) .ws-sm.is-wide-pane .ws-sm-sitelist { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
@media (max-height: 1050px) {
  #ui.survey-split .ws-sm-why { display: none; }
  #ui.survey-split .ws-sm-tele { padding-bottom: 5px; }
  #ui.survey-split .ws-sm-grid { gap: 2px 8px; }
  #ui.survey-split .ws-sm-site { padding-top: 3px; padding-bottom: 3px; }
}

/* ---- full screen chart with a live globe inset */
#ui.survey-full > :is(.ws-brand, .ws-toolbar, .ws-leftcol, .ws-inspector, .ws-rail, .ws-hovercard) { display: none !important; }
#ui.survey-full .ws-sm { inset: 0; padding: 10px; display: grid; grid-template-columns: minmax(0, 1fr) 352px; grid-template-rows: auto auto minmax(0, 1fr) auto; grid-template-areas: "head head" "bar side" "chart side" "legend side"; column-gap: 10px; row-gap: 8px; border: 0; border-radius: 0; overflow: hidden; }
#ui.survey-full .ws-panel.ws-sm { background: none; -webkit-backdrop-filter: none; backdrop-filter: none; box-shadow: none; }
#ui.survey-full .ws-sm::before, #ui.survey-full .ws-sm::after { display: none; }
#ui.survey-full .ws-sm-head { grid-area: head; height: 36px; padding: 0 6px 0 10px; border: 1px solid var(--ws-line); border-radius: 6px; background: #070b13; }
#ui.survey-full .ws-sm-layers { grid-area: bar; align-self: center; justify-self: start; width: min(560px, 100%); }
#ui.survey-full .ws-sm-tools { grid-area: bar; justify-self: end; align-self: center; }
@media (max-width: 1500px) {
  #ui.survey-full .ws-sm { grid-template-rows: auto auto auto minmax(0, 1fr) auto; grid-template-areas: "head head" "bar side" "tools side" "chart side" "legend side"; }
  #ui.survey-full .ws-sm-tools { grid-area: tools; justify-self: stretch; }
}
#ui.survey-full .ws-sm-chart { grid-area: chart; aspect-ratio: auto; height: 100%; min-height: 0; }
#ui.survey-full .ws-sm-legend { grid-area: legend; min-height: 52px; padding: 4px 10px 2px; background: #070b13; border: 1px solid var(--ws-line); border-radius: 6px; }
#ui.survey-full .ws-sm-side { grid-area: side; min-height: 0; }
#ui.survey-full .ws-sm-inset { display: block; position: relative; flex: 0 1 300px; min-height: 150px; pointer-events: none; border: 1px solid var(--ws-line-2); border-radius: 6px; }
#ui.survey-full .ws-sm-inset span { position: absolute; left: 9px; top: 7px; font-size: 9.5px; font-weight: 700; letter-spacing: 0.17em; text-transform: uppercase; color: var(--ws-ink-3); text-shadow: 0 0 4px #000; }
#ui.survey-full .ws-sm-tele { flex: none; background: #070b13; }
#ui.survey-full .ws-sm-sites { flex: 1 1 auto; min-height: 90px; overflow: auto; scrollbar-width: thin; background: #070b13; border: 1px solid var(--ws-line); border-radius: 5px; padding: 5px 6px; }
#ui.survey-full .ws-sm-swatches { max-height: 52px; }
#ui.survey-full .ws-panel.ws-sm, #ui.survey-full .ws-sm-side { pointer-events: none; }  /* the globe inset passes drags through */
#ui.survey-full .ws-sm > :not(.ws-sm-side), #ui.survey-full .ws-sm-side > :not(.ws-sm-inset) { pointer-events: auto; }
/* narrow full screen: chart on top, a strip with globe, telemetry and sites below */
#ui.survey-full .ws-sm.is-narrow-full { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto minmax(0, 1fr) auto auto; grid-template-areas: "head" "bar" "tools" "chart" "legend" "side"; row-gap: 6px; padding: 8px; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-layers { justify-self: stretch; width: auto; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-side { flex-direction: row; height: 124px; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-inset { flex: 0 0 124px; min-height: 0; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-inset span { display: none; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-tele { flex: 1; min-width: 0; padding: 3px 8px 4px; overflow: hidden; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-grid { gap: 1px 8px; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-cell > span { line-height: 1.25; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-sites { flex: 0 0 118px; min-height: 0; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-sites-note, #ui.survey-full .ws-sm.is-narrow-full .ws-sm-site-text { display: none; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-sitelist { flex-direction: row; flex-wrap: wrap; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-sitelist li { flex: 1 0 44%; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-site { justify-content: center; gap: 6px; padding: 2px; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-score { width: auto; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-legend { min-height: 40px; }
#ui.survey-full .ws-sm.is-narrow-full .ws-sm-swatches { max-height: 30px; }

@media (max-width: 899px) {
  .ws-sm-layers .ws-seg button { font-size: 10.5px; }
  #ui.survey-split .ws-sm-cell.is-triple { grid-column: span 3; }
}
@media (max-height: 700px) {
  .ws-sm { gap: 5px; }
  #ui.survey-dock .ws-sm-legend { min-height: 36px; }
  #ui.survey-dock .ws-sm-grid { gap: 2px 8px; }
  #ui.survey-dock .ws-sm-sites-head { display: none; }
  #ui.survey-split .ws-sm-why { display: none; }
}
@media (pointer: coarse) {
  .ws-sm-chip { height: 32px; }
  .ws-sm-head .ws-btn, .ws-sm-zoom .ws-btn { width: 36px; height: 36px; }
  .ws-sm-head { height: 38px; }
}
`;
  let styled = false;
  function injectStyles() {
    if (styled) return;
    styled = true;
    const el = document.createElement('style');
    el.id = 'ws-survey-styles';
    el.textContent = CSS;
    document.head.appendChild(el);
  }

  UI.surveymap = {
    create(ui) {
      injectStyles();
      return new Survey(ui);
    },
    LAYERS,
  };
})();
