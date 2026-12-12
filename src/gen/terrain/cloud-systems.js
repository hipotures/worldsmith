// Composable cloud systems: self-contained weather features layered on top of the base cloud style of the cloud bake
// (shaders-clouds.js).  A type enables them with
//     spec.clouds.systems = { cells: { amount: 1, size: 1.4 }, plumes: { amount: 1, count: 14 } }
// Every system has a documented parameter schema (T.cloudSystemSchema, docs/FEATURES.md "Cloud systems") for the
// control panel.  Only the enabled systems are compiled.  Placement of discrete objects (storms, fronts, plumes...)
// happens on the CPU from the spec seed, so the preview and the final bake agree.
//
// A system may write: o.low (deck density), o.high (thin high layer), o.storm (lightning), o.top (0 flat .. 1 tower)
// and the tint cube through paint(): secondary colour (clouds.color2), dark colour (clouds.darkColor) and glow
// (clouds.glowColor).
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen.terrain = WS.gen.terrain || {};
  const T = WS.gen.terrain;
  const { v3, m3, clamp } = WS.core.math;

  const registry = new Map();
  const ORDER = [];          // composition order = registration order (later systems paint over earlier ones)

  /** p(default, min, max, description, extra) */
  const p = (def, min, max, doc, extra) => Object.assign({ default: def, min, max, doc }, extra);
  const common = (over = {}) => Object.assign({
    amount: p(1, 0, 1.5, 'strength of the system (0 = off)'),
    tint: p(0, 0, 1, 'mix toward clouds.color2'),
    dark: p(0, 0, 1, 'mix toward clouds.darkColor'),
    glow: p(0, 0, 1, 'self light in clouds.glowColor'),
  }, over);
  const band = (lat, width, hemi = 0) => ({
    lat: p(lat, 0, 90, 'centre latitude in degrees (at width 90 it clears the weather equatorward of it)'),
    width: p(width, 2, 90, 'latitude half width in degrees (90 = everywhere)'),
    hemi: p(hemi, -1, 1, '0 both hemispheres, 1 north only, -1 south only', { step: 1 }),
  });

  function define(name, def) {
    registry.set(name, Object.assign({ name }, def));
    ORDER.push(name);
  }

  // ====================================================================================================== placement
  const D2R = Math.PI / 180;
  const fromLatLon = (latDeg, lon) => { const a = latDeg * D2R; return [Math.cos(a) * Math.sin(lon), Math.sin(a), Math.cos(a) * Math.cos(lon)]; };
  const frame = (d) => {
    let e = v3.cross([0, 1, 0], d);
    if (v3.dot(e, e) < 1e-6) e = v3.cross([0, 0, 1], d);
    e = v3.normalize(e);
    return [e, v3.cross(d, e)];
  };
  /** same zonal wind as the shader (trade easterlies, mid-latitude westerlies), turned by `angle` */
  function windAt(d, angle = 0) {
    const [e, n] = frame(d);
    const lat = Math.abs(Math.asin(clamp(d[1], -1, 1))) / D2R;
    const x = clamp((lat - 22) / 16, 0, 1), s = -1 + 2 * x * x * (3 - 2 * x);
    const w = v3.normalize(v3.add(v3.scale(e, s), v3.scale(n, (1 - Math.abs(s)) * Math.sign(d[1] || 1) + 0.12)));
    const side = v3.cross(d, w);
    return v3.normalize(v3.add(v3.scale(w, Math.cos(angle)), v3.scale(side, Math.sin(angle))));
  }
  const latOf = (rng, c, i) => {
    const hemi = c.hemi !== 0 ? Math.sign(c.hemi) : (i % 2 === 0 ? 1 : -1) * (rng.chance(0.15) ? -1 : 1);
    if (c.width >= 89) {
      let v = Math.asin(rng.range(-0.96, 0.96)) / D2R;
      if (c.lat > 0.5) v = (v < 0 ? -1 : 1) * (c.lat + (Math.abs(v) / 74) * Math.max(0, 86 - c.lat));
      return c.hemi !== 0 ? Math.abs(v) * hemi : v;
    }
    return clamp(hemi * (c.lat + rng.range(-1, 1) * c.width), -86, 86);
  };
  /** n sites in the latitude band, kept apart; land: 1 prefers land, -1 prefers ocean */
  function sites(rng, c, n, { sep = 0, land = 0, layout, tries = 40 }) {
    const out = [], golden = rng.range(0, Math.PI * 2);
    const total = Number.isFinite(n) ? Math.max(0, Math.min(4096, Math.floor(n))) : 0;
    if (layout && layout.dry) land = 0;
    for (let i = 0; i < total; i++) {
      let d = null;
      for (let t = 0; t < tries; t++) {
        const q = fromLatLon(latOf(rng, c, i), golden + i * 2.39996 + rng.range(-0.9, 0.9) + t * 1.7);
        if (land && layout && layout.crustAt) {
          const sd = layout.crustAt(q);
          if ((land > 0 && sd < -0.02) || (land < 0 && sd > -0.05)) { if (t < tries - 8) continue; }
        }
        if (sep && out.some((o) => v3.dot(o, q) > Math.cos(sep))) continue;
        d = q; break;
      }
      if (d) out.push(d);
    }
    return out;
  }
  /** direction at latitude `lat` that faces the default view (so a type's signature storm is seen), or null */
  function heroSite(rng, ctx, lat, land) {
    const d = ctx.spec.display || {}, cam = ctx.spec.camera || {};
    if (d.tidallyLocked) return null;
    const toObject = m3.transpose(m3.mul(m3.rotZ(d.axialTilt || 0), m3.rotY(d.spin || 0)));
    let q = null;
    for (let t = 0; t < 12; t++) {
      const view = m3.apply(toObject, v3.fromAzEl((cam.yaw || 0) + rng.range(-0.2, 0.55) + t * 0.05 * (t % 2 ? 1 : -1), 0));
      q = fromLatLon(lat, Math.atan2(view[0], view[2]));
      if (!land || !ctx.layout || !ctx.layout.crustAt || ctx.layout.dry) break;
      const sd = ctx.layout.crustAt(q);
      if ((land > 0 && sd > -0.02) || (land < 0 && sd < -0.05)) break;
    }
    return q;
  }
  /** replaces the first site by the hero site (same latitude) when the system asks for one */
  const withHero = (out, rng, cfg, ctx, land) => {
    if (cfg.hero >= 0.5 && out.length) {
      const q = heroSite(rng, ctx, Math.asin(clamp(out[0][1], -1, 1)) / D2R, land);
      if (q) out[0] = q;
    }
    return out;
  };
  const pack = (max, rows) => {
    const A = new Float32Array(max * 4), B = new Float32Array(max * 4);
    const n = Math.min(max, rows.length);
    for (let i = 0; i < n; i++) { A.set(rows[i][0], i * 4); B.set(rows[i][1], i * 4); }
    return { A, B, n };
  };

  // ====================================================================================================== GLSL common
  const HEAD = `
vec4 gTint = vec4(0.0);     // x secondary colour, y dark colour, z glow, w secondary colour of the high layer
float latBand(vec3 p, float lat0, float width, float hemi) {
  float gate = hemi == 0.0 ? 1.0 : smoothstep(-0.22, 0.08, p.y * hemi);
  float lat = degrees(asin(clamp(p.y, -1.0, 1.0)));
  // everywhere: a centre latitude above 0 still clears the weather equatorward of it
  if (width >= 89.0) return gate * (lat0 > 0.5 ? smoothstep(lat0 - 22.0, lat0, abs(lat)) : 1.0);
  float d = hemi == 0.0 ? abs(lat) - lat0 : lat - hemi * lat0;
  return gate * exp(-d * d / (width * width));
}
vec3 windAt(vec3 p) {
  vec3 e, n; tangentFrame(p, e, n);
  float s = -1.0 + 2.0 * smoothstep(22.0, 38.0, abs(degrees(asin(clamp(p.y, -1.0, 1.0)))));
  return normalize(e * s + n * ((1.0 - abs(s)) * sign(p.y + 1e-5) + 0.12));
}
// 1 while a pattern of the given frequency (cycles per radian) is resolved by the texels
float resolved(float f) { return 1.0 - smoothstep(0.28, 0.75, uFootprint * gFootScale * f); }
void paint(float w, vec3 k) { gTint.rgb = mix(gTint.rgb, k, saturate(w)); }
void paintHigh(float w, float k) { gTint.w = mix(gTint.w, k, saturate(w)); }
// deck composition: 'over' for translucent additions, keeps the taller top where the new cloud is dense
void addLow(inout CloudOut o, float d, float top) {
  d = saturate(d);
  if (d <= 0.0) return;
  o.top = mix(o.top, top, saturate((d - o.low * 0.6) * 2.5));
  o.low = max(o.low, d);
}
// fBm in a synthetic (vortex, plume) frame; fpU = texel footprint measured in u units
float ufbm(vec3 u, float fpU, int oct, uint seed) {
  float s = 0.0, a = 0.5, f = 1.0;
  for (int i = 0; i < oct; i++) {
    float w = 1.0 - smoothstep(0.3, 0.75, fpU * f);
    if (w <= 0.0) break;
    s += a * w * gnoise(u * f, seed + uint(i) * 71u);
    u = u.yzx + 3.7; f *= 2.07; a *= 0.6;
  }
  return s;
}
// random objects on the sphere: the 8 lattice cells around p; false when the cell holds no object near the surface
bool scatterCell(vec3 x, float freq, int n, uint seed, out vec3 centre, out vec3 h) {
  ivec3 g = ivec3(floor(x - 0.5)) + ivec3(n & 1, (n >> 1) & 1, n >> 2);
  h = hash3(g, seed);
  vec3 cc = vec3(g) + 0.5 + (h - 0.5) * 0.7;
  float len = length(cc);
  centre = cc / max(len, 1e-4);
  h = hash3(g, seed + 977u);
  return abs(len - freq) < 0.42;
}
// 3x3x3 neighbourhood around the nearest cell: large towers reach past the 8-cell window.  The old
// base+{0,1}^3 cells are always included, so this only adds the previously clipped outer towers.
bool scatterCellWide(vec3 x, float freq, int n, uint seed, out vec3 centre, out vec3 h) {
  ivec3 g = ivec3(floor(x)) + ivec3(n % 3 - 1, (n / 3) % 3 - 1, n / 9 - 1);
  h = hash3(g, seed);
  vec3 cc = vec3(g) + 0.5 + (h - 0.5) * 0.7;
  float len = length(cc);
  centre = cc / max(len, 1e-4);
  h = hash3(g, seed + 977u);
  return abs(len - freq) < 0.42;
}
`;

  // ======================================================================================================== systems
  // composition order matters: decks first, then structures, then plumes and high features

  define('fog', {
    label: 'Fog banks',
    description: 'Flat banks with feathered rims pooling on lowlands, valleys or cold seas.',
    params: common(Object.assign(band(0, 90), {
      level: p(0.12, -0.3, 0.8, 'terrain height (relative to sea level) below which fog pools'),
      valley: p(0, 0, 1, '0 = lowlands, 1 = only valleys lower than their surroundings'),
      sea: p(0.25, 0, 1, 'fog over the ocean'),
      size: p(1, 0.4, 2.5, 'bank size'),
    })),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float mask = latBand(pos, $lat, $width, $hemi) * mix(1.0, $sea, 1.0 - c.land);
  if (mask < 0.01) return;
  vec3 q = normalize(mix(pos, c.q, 0.45));
  vec3 wp = normalize(pos + 0.02 * twarp(pos, 11.0, 4, uSeed + 301u));
  float low = 1.0 - smoothstep($level - 0.05, $level + 0.06, cubeBicubic(uBaseSurf, wp, uHydroSize).r + 0.05 * tfbm(pos, 24.0, 4, 0.6, uSeed + 302u));
  if ($valley > 0.0) {
    vec3 e, n; tangentFrame(pos, e, n);
    float h0 = textureLod(uBaseSurf, wp, 0.0).r, avg = 0.0;
    for (int k = 0; k < 6; k++) { float a = float(k) * 1.0472; avg += textureLod(uBaseSurf, normalize(wp + (e * cos(a) + n * sin(a)) * 0.032), 1.0).r; }
    low = mix(low, smoothstep(-0.006, 0.014, avg / 6.0 - h0), $valley);
  }
  low = mix(1.0, low, c.land);
  float f = 4.2 / $size;
  vec3 s = vec3(q.x, q.y * 1.9, q.z);
  float bank = tfbm(s, f, 5, 0.5, uSeed + 303u) + 0.2 * tfbm(q, f * 7.0, 4, 0.6, uSeed + 304u);
  float fray = tfbm(wp, f * 13.0, 4, 0.66, uSeed + 306u);
  float body = smoothstep(-0.03 - 0.06 * $valley, 0.07 + 0.12 * $valley, bank + fray * 0.14 + ($amount - 1.0) * 0.2 + (low - 0.65) * 0.22);
  float ripple = tfbm(vec3(q.x, q.y * 3.0, q.z), 44.0, 4, 0.62, uSeed + 305u);
  float region = smoothstep(-0.16, 0.16, tfbm(pos, 2.3, 4, 0.6, uSeed + 307u) + ($amount - 1.0) * 0.15);
  float d = body * smoothstep(0.05, 0.6, low) * mask * saturate(0.66 + ripple * 1.1 + fray * 0.8) * mix(1.0, region, 0.35 + 0.45 * $valley) * min($amount * 1.2, 1.0);
  addLow(o, d * 0.72, 0.02);
  paint(d * 4.0, vec3($tint, $dark, $glow));
}`,
  });

  define('sheet', {
    label: 'Broken overcast',
    description: 'Low stratus decks split by leads and cracks, with granular tops.',
    params: common(Object.assign(band(55, 30), {
      breaks: p(0.7, 0, 1, 'how far the cracks cut through the deck'),
      size: p(1, 0.4, 2.5, 'size of the plates between cracks'),
      grain: p(0.6, 0, 1, 'granular cellular texture'),
      stretch: p(1.6, 1, 5, 'zonal stretching'),
    })),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float mask = latBand(pos, $lat, $width, $hemi);
  if (mask < 0.01) return;
  vec3 q = c.q, s = vec3(q.x, q.y * $stretch, q.z);
  float big = tfbm(s, 2.6, 5, 0.58, uSeed + 311u), fine = tfbm(q, 26.0, 5, 0.62, uSeed + 312u);
  float body = smoothstep(-0.2, 0.15, big + fine * 0.36 + ($amount * mask - 0.78) * 0.45);
  if (body <= 0.0) return;
  float f = 11.0 / $size;
  vec3 cq = normalize(vec3(q.x, q.y * sqrt($stretch), q.z) + 0.09 * twarp(q, 6.0, 4, uSeed + 313u) + 0.018 * twarp(q, 30.0, 3, uSeed + 314u));
  Voro v = voronoiSphere(cq, f, uSeed + 315u, 0.95);
  float openW = 0.015 + 0.11 * saturate(tfbm(pos, 4.0, 3, 0.5, uSeed + 316u) * 2.4 + 0.25);
  float lead = (1.0 - smoothstep(-openW * 0.3, openW * 1.9, v.border * f + fine * 0.34 + tfbm(q, 70.0, 3, 0.6, uSeed + 318u) * 0.22)) * resolved(f * 5.0);
  lead *= saturate(0.55 + 2.0 * tfbm(q, 12.0, 4, 0.6, uSeed + 319u));
  float cell = billows(cq * (75.0 / sqrt($size)) + fine * 2.0, uSeed + 317u);
  cell = mix(0.45, cell, resolved(110.0));
  float d = body * saturate(0.64 + fine * 0.8 + (cell - 0.45) * $grain * 0.95 + (v.id - 0.5) * 0.1) * (1.0 - $breaks * lead);
  d *= min($amount * 1.15, 1.0) * smoothstep(0.02, 0.35, mask);
  addLow(o, d * 0.86, 0.1 + 0.12 * cell);
  paint(d * 3.0, vec3($tint, $dark, $glow));
}`,
  });

  define('cells', {
    label: 'Convective cells',
    description: 'Open and closed mesoscale cells (honeycomb decks), optionally flower shaped rosettes or regular lattices.',
    params: common(Object.assign(band(25, 25), {
      size: p(1, 0.4, 3, 'cell diameter'),
      open: p(0.5, 0, 1, '0 closed (filled cells) .. 1 open (rings around clear centres)'),
      ocean: p(0.7, -1, 1, '1 over sea, -1 over land, 0 both'),
      patch: p(0.5, 0, 1, '1 = continuous fields, 0 = small patches'),
      rosette: p(0, 0, 1, 'flower shaped (actinoform) clusters'),
      regular: p(0, 0, 1, 'regular lattice instead of natural irregular cells'),
      puffs: p(0, 0, 1, 'isolated fair weather cumulus puffs instead of cell walls'),
    })),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float sea = 1.0 - smoothstep(0.1, 0.7, c.land);
  float mask = latBand(pos, $lat, $width, $hemi) * ($ocean >= 0.0 ? mix(1.0, sea, $ocean) : mix(1.0, 1.0 - sea, -$ocean));
  if (mask < 0.02) return;
  vec3 q = c.q;
  float region = tfbm(q, 3.0, 5, 0.6, uSeed + 321u);
  mask *= smoothstep(-0.07, 0.15, region + ($patch - 0.5) * 0.42 + ($amount - 1.0) * 0.1 + (mask - 0.7) * 0.2);
  if (mask < 0.01) return;
  float f = 34.0 / $size, irr = 1.0 - $regular;
  vec3 cq = normalize(mix(pos, q, 0.35 * irr + 0.05) + irr * (0.55 / f * twarp(pos, f * 0.4, 3, uSeed + 322u) + 0.22 / f * twarp(pos, f * 1.5, 2, uSeed + 323u) + 0.07 / f * twarp(pos, f * 4.2, 2, uSeed + 327u)));
  Voro v = voronoiSphere(cq, f, uSeed + 324u, mix(0.95, 0.14, $regular));
  float grain = tfbm(cq, f * 3.2, 4, 0.68, uSeed + 325u) * (0.45 + 0.55 * irr);
  float puff = mix(0.45, billows(cq * f * 4.6 + grain * 2.5, uSeed + 328u), resolved(f * 6.0));
  float gaps = tfbm(cq, f * 1.15, 4, 0.62, uSeed + 329u);             // walls break into arcs and clumps
  float vig = saturate(0.72 + 1.8 * tfbm(pos, 8.0, 4, 0.6, uSeed + 330u) + (v.id - 0.5) * 0.5);
  float b = v.border * f;
  float k = smoothstep(-0.14, 0.14, tfbm(pos, 4.5, 3, 0.5, uSeed + 326u) + ($open - 0.5) * 0.62);
  float closed = smoothstep(-0.12, 0.45, b + grain * 0.6 * irr + (puff - 0.45) * 0.3) * (0.45 + 0.55 * v.id) * saturate(0.66 + grain * 1.5 + (puff - 0.45) * 0.8 + gaps * 0.7);
  float wid = 0.3 + 0.25 * saturate(0.5 + 2.0 * gaps);
  float rim = (1.0 - smoothstep(-0.04, wid, b + grain * 0.5 * irr - (puff - 0.45) * 0.35 * irr)) * saturate(0.55 + irr * (gaps * 2.6 - 0.15) + grain * 1.8 + (puff - 0.35) * 1.2 + (v.id2 - 0.5) * 0.5);
  float d = mix(closed * 0.74, rim * 0.84, k) * mix(1.0, vig, 0.4 + 0.6 * irr);
  if ($rosette > 0.0) {
    // actinoform clusters: ragged feathery blots, all different in size and shape, many cells empty
    vec3 e, n; tangentFrame(v.centre, e, n);
    vec2 m = vec2(dot(cq - v.centre, e), dot(cq - v.centre, n)) * f;
    m += 0.3 * vec2(gaps, grain);
    float r = length(m), th = atan(m.y, m.x);
    vec3 u = vec3(cos(th) * 1.6, sin(th) * 1.6, r * 2.2 + v.id * 31.0);
    float fil = ufbm(u * 1.5, uFootprint * f * 2.4 / max(r, 0.2), 4, uSeed + 320u);
    float reach = 0.12 + 0.52 * v.id * v.id;
    float env = 1.0 - smoothstep(reach * 0.3, reach * 1.35, r + grain * 0.45 - fil * 0.5);
    float flower = env * smoothstep(-0.28, 0.24, fil * 0.8 + grain * 0.9 + (puff - 0.45) * 0.7 + 0.14 - r * 0.3) * (0.66 + 0.34 * fract(v.id2 * 7.3)) * step(v.id2, 0.74);
    flower = max(flower, cumulusField(cq, f * 2.4, 0.26 + 0.2 * saturate(gaps * 3.0), uSeed + 319u) * 0.75);
    d = mix(d, flower, $rosette);
  }
  if ($puffs > 0.0) {
    // fair weather cumulus: fractal sizes, bunched and sparse by turns
    float field = cumulusField(cq, f * 1.25, 0.42 + 0.25 * ($amount - 1.0) + gaps * 0.5, uSeed + 318u);
    d = mix(d, field, $puffs);
  }
  d = mix(mix(0.4, 0.22, k) * (1.0 - 0.5 * $rosette) * (1.0 - 0.45 * $puffs), d, resolved(f * 1.5));
  d *= mask * min($amount, 1.25);
  addLow(o, d * 0.82, 0.12 + 0.24 * v.id * saturate(d * 1.5));
  paint(d * 3.0, vec3($tint, $dark, $glow));
}`,
  });

  define('jets', {
    label: 'Zonal jets',
    description: 'Banded flow with sheared filaments, rolled up shear eddies and oval storms.',
    params: common(Object.assign(band(0, 90), {
      bands: p(5, 2, 12, 'bands from equator to pole', { step: 1 }),
      contrast: p(0.8, 0, 1, 'how clear the lanes between bands are'),
      wave: p(0.5, 0, 2, 'meandering of the bands'),
      eddies: p(0.6, 0, 1, 'number of rolled up vortices and ovals'),
      layer: p(0, 0, 1, '0 deck .. 1 high haze'),
    })),
    max: 20,
    place(cfg, rng) {
      const rows = [], n = Math.round(cfg.eddies * 18);
      for (let i = 0; i < n; i++) {
        const m = rng.int(1, Math.max(1, Math.round(cfg.bands) - 1));
        const hemi = rng.chance(0.5) ? 1 : -1;
        const d = fromLatLon(hemi * clamp((m * 90) / cfg.bands + rng.range(-3, 3), 3, 78), rng.range(0, Math.PI * 2));
        const r = 0.035 + 0.085 * rng.next() ** 2;
        rows.push([[d[0], d[1], d[2], r], [hemi * (m % 2 ? 1 : -1), rng.next(), rng.chance(0.3) ? 1 : 0, rng.range(0.6, 1)]]);
      }
      return rows;
    },
    warp: `
vec3 warp(vec3 q) {
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    float d = angleBetween(q, a.xyz) / a.w;
    if (d > 2.4) continue;
    q = rotAround(q, a.xyz, -b.x * 3.2 * exp(-d * d * 0.9) * b.w * (1.0 - smoothstep(1.6, 2.4, d)));
  }
  return q;
}`,
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float mask = latBand(pos, $lat, $width, $hemi);
  if (mask < 0.01) return;
  vec3 q = c.q;
  float lat = asin(clamp(q.y, -1.0, 1.0));
  float wob = $wave * (0.085 * tfbm(vec3(q.x, q.y * 2.0, q.z), 2.6, 4, 0.55, uSeed + 331u) + 0.016 * tfbm(q, 15.0, 3, 0.55, uSeed + 332u));
  // bands from noise in latitude, drifting slowly with longitude: widths differ, bands split, fade and return
  float y = (lat + wob) * $bands * 1.2;
  float b = gnoise(vec3(q.x * 0.9, y, q.z * 0.9), uSeed + 335u) * 1.6 + gnoise(vec3(q.x * 2.2, y * 2.35, q.z * 2.2), uSeed + 336u) * 0.8;
  vec3 an = vec3(q.x, q.y * 5.5, q.z);
  float st = tfbmA(an, 3.4, 5.5, 7, 0.64, uSeed + 333u), fine = tfbmA(an, 14.0, 4.0, 5, 0.66, uSeed + 334u);
  float holes = tfbm(q, 6.0, 5, 0.62, uSeed + 337u), grain = tfbm(q, 42.0, 5, 0.68, uSeed + 338u);
  float lumps = mix(0.45, billows(q * 52.0 + vec3(fine, st, fine) * 3.0, uSeed + 339u), resolved(70.0));
  float lane = smoothstep(-0.55, 0.65, b + st * 1.1 + holes * 0.5);
  float d = saturate(mix(0.42, lane, $contrast) * (0.68 + st * 1.2 + fine * 0.9) + fine * 0.35 + grain * 0.55 + (lumps - 0.45) * 0.42 - 0.07);
  d *= 0.28 + 0.72 * smoothstep(-0.24, 0.14, holes + b * 0.12 + grain * 0.35);
  float oval = 0.0, ring = 0.0;
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], bb = $B[i];
    if (bb.z < 0.5) continue;
    vec3 e, n; tangentFrame(a.xyz, e, n);
    vec2 m = vec2(dot(pos - a.xyz, e), dot(pos - a.xyz, n) * (1.35 + 0.8 * bb.y)) / (a.w * 0.85);
    if (dot(m, m) > 3.0 || dot(pos, a.xyz) < 0.0) continue;
    float r = length(m) + fine * 0.5 + grain * 0.3;
    oval = max(oval, (1.0 - smoothstep(0.35, 1.05, r)) * saturate(0.62 + 0.25 * sin(r * (8.0 + 7.0 * bb.y) + st * 8.0) + grain * 1.1) * bb.w);
    ring = max(ring, exp(-sqf((r - 1.2) / 0.24)));
  }
  d = saturate(mix(d * (1.0 - 0.65 * ring), 0.92, saturate(oval)));
  d *= mask * min($amount, 1.2);
  addLow(o, d * (1.0 - $layer) * 0.86, 0.15 + 0.3 * saturate(b + 0.3) + 0.3 * saturate(oval) + (lumps - 0.45) * 0.5);
  o.high = max(o.high, d * $layer * 0.82);
  float hue = smoothstep(-0.25, 0.4, gnoise(vec3(q.x * 1.8, y * 0.6, q.z * 1.8), uSeed + 340u) + st * 0.5 + fine * 0.4);
  paint(d * (1.0 - $layer) * 3.0, vec3($tint * saturate(1.0 - oval * 1.5) * hue, $dark * saturate(1.0 - lane + grain), $glow));
  paintHigh(d * $layer * 3.0, $tint);
}`,
  });

  define('streets', {
    label: 'Cloud streets',
    description: 'Uneven, broken rows of beaded cumulus along the wind (trade streets, cold air outbreaks, snow bands).',
    params: common(Object.assign(band(35, 18), {
      spacing: p(0.024, 0.01, 0.08, 'typical distance between rows (radians)'),
      angle: p(25, -80, 80, 'tilt of the rows against the parallels (degrees)'),
      beads: p(0.6, 0, 1, '0 continuous rolls .. 1 separate puffs'),
      ocean: p(0.5, -1, 1, '1 over sea, -1 over land, 0 both'),
      patch: p(0.5, 0, 1, '1 = everywhere in the band, 0 = few fields'),
    })),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float pref = $ocean >= 0.0 ? mix(1.0, 1.0 - c.land, $ocean) : mix(1.0, c.land, -$ocean);
  float mask = latBand(pos, $lat, $width, $hemi) * pref;
  if (mask < 0.02) return;
  vec3 q = c.q;
  float region = tfbm(q, 3.4, 5, 0.6, uSeed + 341u);
  mask *= smoothstep(-0.05, 0.15, region + ($patch - 0.5) * 0.45 + (mask - 0.6) * 0.16);
  if (mask < 0.01) return;
  vec3 s = normalize(mix(pos, q, 0.45) + 0.04 * twarp(pos, 5.0, 4, uSeed + 342u) + 0.0035 * twarp(pos, 48.0, 2, uSeed + 343u));
  // the wind that lines the rows up drifts from region to region
  vec3 e, n; tangentFrame(s, e, n);
  float ang = -radians($angle) * clamp(s.y * 6.0, -1.0, 1.0) + 1.25 * tfbm(pos, 2.3, 3, 0.55, uSeed + 344u);
  vec3 dir = e * cos(ang) + n * sin(ang);
  // rows = noise smeared along the wind: spacing, width and length all vary, rows fork, merge and stop
  float f = 1.25 / $spacing, acc = 0.0, wsum = 0.0;
  for (int k = -5; k <= 5; k++) {
    float t = float(k) / 5.0, w = 1.0 - 0.75 * t * t;
    acc += w * gnoise((s + dir * (t * 3.6 * $spacing)) * f, uSeed + 345u);
    wsum += w;
  }
  float row = acc / wsum * 4.6;
  float brk = tfbm(s, 0.2 / $spacing, 3, 0.6, uSeed + 346u);          // whole stretches fail or thicken
  float bead = tfbm(s, f * 1.5, 4, 0.72, uSeed + 347u);               // cumulus heads of very mixed size
  float grain = tfbm(s, f * 4.4, 4, 0.65, uSeed + 348u);
  float swell = tfbm(s, 9.0, 3, 0.55, uSeed + 349u);
  float v = row * (1.0 - 0.35 * $beads) + bead * (0.45 + 1.9 * $beads) + brk * 1.1 + swell * 0.8 + grain * 0.6;
  float d = smoothstep(-0.28, 0.72, v) * saturate(0.8 + bead * 0.8 + grain * 1.0 + swell);
  d = mix(0.2, d, resolved(0.9 / $spacing));
  d *= mask * min($amount, 1.25);
  addLow(o, d * 0.88, 0.14 + 0.35 * saturate(0.3 + bead * 1.5));
  paint(d * 3.0, vec3($tint, $dark, $glow));
}`,
  });

  define('chevrons', {
    label: 'Chevron deck',
    description: 'Nested V shaped bands sweeping from the equator, split by deep dark lanes (thick toxic atmospheres).',
    params: common(Object.assign(band(0, 90), {
      count: p(3, 1, 8, 'chevrons around the equator', { step: 1 }),
      slope: p(1.0, 0.2, 4, 'sharpness of the V (longitude shift per radian of latitude)'),
      gaps: p(0.8, 0, 1, 'depth of the dark gaps'),
      turbulence: p(0.6, 0, 1.5, 'ragged edges'),
      storm: p(0.6, 0, 1.5, 'lightning inside the gaps'),
    })),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float mask = latBand(pos, $lat, $width, $hemi);
  if (mask < 0.01) return;
  vec3 s = normalize(mix(pos, c.q, 0.55));
  float lat = asin(clamp(s.y, -1.0, 1.0)), lon = atan(s.x, s.z);
  float big = tfbm(s, 2.6, 4, 0.55, uSeed + 351u), mid = tfbm(vec3(s.x, s.y * 2.5, s.z), 7.0, 5, 0.6, uSeed + 352u);
  float v = abs(lat + big * 0.16 * $turbulence);
  float arm = (lon + $slope * (v + 0.25 * v * v)) * $count / TAU;
  float ph = arm + (big * 0.3 + mid * 0.26) * $turbulence + 0.27 * sin(arm * TAU / $count + float(uSeed % 17u)) + 0.14 * sin(arm * 2.0 * TAU / $count + lat * 3.0);
  float w1 = 0.5 + 0.5 * cos(TAU * ph);
  float w2 = 0.5 + 0.5 * cos(TAU * (ph * 3.0 + 0.31 + mid * 0.5));
  // fibres combed along the chevron arms
  vec3 u = vec3(cos(TAU * ph) * 2.2, sin(TAU * ph) * 2.2, (lon - $slope * v) * $count / TAU * 1.3);
  float fib = ufbm(u * vec3(1.6, 1.6, 0.8), uFootprint * 30.0, 5, uSeed + 353u) + 0.6 * tfbm(s, 28.0, 5, 0.62, uSeed + 354u);
  float polar = smoothstep(1.05, 1.35, abs(lat));
  float grain = tfbm(s, 85.0, 5, 0.66, uSeed + 355u), knots = mix(0.45, billows(s * 60.0 + mid * 4.0, uSeed + 356u), resolved(80.0));
  fib += grain * 0.45 + (knots - 0.45) * 0.35 * (1.0 - w1 * 0.5);
  float open_ = smoothstep(-0.2, 0.16, tfbm(s, 4.5, 4, 0.6, uSeed + 358u));
  float gap = pow(1.0 - w1, 4.0) * (0.75 + 0.5 * saturate(0.5 + mid * 2.0)) * (0.3 + 0.8 * open_);
  float thin = pow(1.0 - w2, 5.0) * 0.45;
  float lane = saturate(gap * 1.15 + thin) * (1.0 - polar);
  float curd = tfbm(s, 17.0, 5, 0.64, uSeed + 357u);
  float d = saturate(0.9 + fib * 0.4 + curd * 0.55 - $gaps * lane * (0.5 - fib * 0.6));
  float crest = pow(w1, 3.0) * (1.0 - polar);
  float k = mask * min($amount, 1.1);
  o.low = mix(o.low, d * 0.95, k);
  o.top = mix(o.top, saturate(0.2 + 0.6 * crest + 0.2 * w2 + fib * 0.4 + curd * 0.9 + (knots - 0.45) * 0.5 - lane * 0.2), k);
  o.storm = max(o.storm, smoothstep(0.45, 0.9, gap) * saturate(0.5 + mid * 3.0) * $storm * mask);
  // clotted texture in the colour too: the deck is opaque, so close views live on its tones
  float streaks = tfbm(vec3(s.x, s.y * 4.0, s.z) + vec3(mid, big, mid) * 0.35, 11.0, 5, 0.64, uSeed + 359u);
  float clot = (knots - 0.45) * 0.9 + grain * 1.1 + curd * 0.8 + streaks * 1.3;
  paint(k, vec3($tint * saturate(crest * 1.3 + fib * 0.6 - 0.1 + clot * 0.55), saturate($dark * (lane * (1.0 + fib) + max(-clot, 0.0) * 0.3)), $glow * lane));
}`,
  });

  define('megastorm', {
    label: 'Spiral megastorms',
    description: 'Giant rotating storms with eyes, eyewalls, long spiral rainbands and opposite upper outflow. They spin.',
    params: common(Object.assign(band(18, 10), {
      count: p(1, 0, 4, 'number of megastorms', { step: 1, cpu: true }),
      size: p(0.34, 0.12, 0.7, 'outer radius (radians)', { cpu: true }),
      arms: p(3, 1, 7, 'spiral rainbands', { step: 1 }),
      tight: p(1.4, 0.4, 3, 'how tightly the arms wind'),
      eye: p(0.09, 0, 0.25, 'eye radius relative to the storm', { cpu: true }),
      texture: p(1, 0, 2, 'ragged detail along the arms'),
      ocean: p(1, -1, 1, '1 over sea, -1 over land, 0 anywhere', { cpu: true }),
      substellar: p(0, 0, 1, '1 = the first storm sits under the star (tidally locked worlds)', { step: 1, cpu: true }),
      hero: p(1, 0, 1, '1 = the largest storm faces the default view', { step: 1, cpu: true, hidden: true }),
    })),
    max: 4,
    place(cfg, rng, ctx) {
      const out = withHero(sites(rng, cfg, Math.round(cfg.count), { sep: cfg.size * 2.3, land: -cfg.ocean, layout: ctx.layout }), rng, cfg, ctx, -cfg.ocean);
      if (cfg.substellar >= 0.5 && out.length) out[0] = v3.normalize([1, 0.07, rng.range(-0.06, 0.06)]);
      return out.map((d, i) => {
        const r = cfg.size * (i === 0 ? rng.range(1.0, 1.15) : rng.range(0.55, 0.9));
        return [[d[0], d[1], d[2], r], [cfg.eye * rng.range(0.75, 1.25), Math.sign(d[1]) || 1, rng.range(0, 1), i === 0 ? 1 : rng.range(0.75, 0.95)]];
      });
    },
    warp: `
vec3 warp(vec3 q) {
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    float d = angleBetween(q, a.xyz) / a.w;
    if (d > 1.6) continue;
    q = rotAround(q, a.xyz, -b.y * (2.1 * exp(-d * d * 2.0) + 0.18 * exp(-d * 1.5)) * (1.0 - smoothstep(1.0, 1.6, d)));
  }
  return q;
}`,
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    float rr = angleBetween(pos, a.xyz) / a.w;
    if (rr > 1.9) continue;
    vec3 e, n; tangentFrame(a.xyz, e, n);
    vec3 pw = normalize(pos + a.w * (0.11 * twarp(pos, 2.4 / a.w, 4, uSeed + 361u + uint(i)) + 0.025 * twarp(pos, 11.0 / a.w, 3, uSeed + 366u)));
    vec4 h = fract(b.z * vec4(11.3, 19.7, 31.1, 47.9) + vec4(0.21, 0.43, 0.67, 0.89));   // every storm is its own
    vec2 m = vec2(dot(pw - a.xyz, e), dot(pw - a.xyz, n)) / a.w;
    vec2 ax = vec2(cos(h.x * TAU), sin(h.x * TAU)), ay = vec2(-ax.y, ax.x);
    m = ax * dot(m, ax) * 0.93 + ay * dot(m, ay) * (1.02 + 0.3 * h.y);
    float r = max(length(m), 1e-3), th0 = atan(m.y, m.x), th = th0 * b.y;
    float arms = i == 0 ? $arms : max($arms + floor(h.z * 2.999) - 1.0, 1.0);
    float sa = th + log(r) * $tight * 1.6 * (0.8 + 0.4 * h.w);                       // constant along a logarithmic spiral arm
    float fpU = uFootprint / (max(r, 0.12) * a.w);
    vec3 u = vec3(cos(sa) * 2.4, sin(sa) * 2.4, log(r) * 5.0 + b.z * 31.0);
    float fil = ufbm(u * 2.2, fpU * 12.0, 5, uSeed + 362u);
    float broad = ufbm(u * 0.8 + 11.0, fpU * 4.0, 3, uSeed + 363u);
    float grain = tfbm(c.q, 30.0, 5, 0.68, uSeed + 364u), loose = tfbm(pos, 2.2 / a.w, 4, 0.58, uSeed + 365u);
    float arm = pow(saturate(0.5 + 0.5 * cos(arms * sa + broad * 4.4 + loose * 4.2 + b.z * 6.0)), 1.4);
    float lop = cos(th0 - h.y * TAU);                                                // a long feeding tail on one side
    float rl = r * (1.0 - 0.24 * lop);
    float eyeR = b.x;
    float core = 1.0 - smoothstep(0.14, 0.62, r + broad * 0.22 + loose * 0.14 + (0.5 - arm) * 0.22);
    float bands = arm * smoothstep(0.2, 0.42, r) * (1.0 - smoothstep(0.5, 1.45, rl + broad * 0.45 + loose * 0.3));
    float torn = smoothstep(-0.28, 0.14, loose + broad * 0.7 + 0.45 * (0.62 - r));
    float feather = smoothstep(0.25, 0.5, r) * (1.0 - smoothstep(0.5, 1.25, rl)) * saturate(fil * 2.2 + grain);
    float dens = max(core * saturate(0.8 + fil * 0.6 * $texture + grain * 0.7), bands * saturate(0.62 + (fil * 1.7 + grain * 1.2) * $texture) * (0.35 + 0.65 * torn));
    dens = saturate(max(dens, feather * 0.45));
    float wall = exp(-sqf((r - eyeR * 1.6) / max(eyeR * 0.55, 0.012))) * saturate(0.8 + fil * 0.8 + grain);
    float eye = smoothstep(eyeR * 0.4, eyeR * 1.7, r + fil * eyeR * 1.2 + grain * eyeR * 1.4 + loose * eyeR * 0.8);   // ragged, half veiled
    dens = max(dens, wall * 0.94) * eye;
    dens += (1.0 - eye) * saturate(0.35 + fil * 1.2 + grain) * 0.55;      // low swirl inside the eye
    float k = saturate(b.w * min($amount, 1.2)) * (1.0 - smoothstep(1.4, 1.9, rr));
    float moat = exp(-sqf((r - 1.22) / 0.3)) * (1.0 - arm * 0.7);
    o.low *= 1.0 - 0.55 * moat * k;
    float inside = (1.0 - smoothstep(0.3, 0.95, r)) * k;
    o.low = mix(max(o.low, dens * k * 0.95), dens * 0.96, inside);
    float height = saturate(1.0 - r * 0.62 + wall * 0.3 + fil * 0.35 + grain * 0.3 - (1.0 - arm) * 0.2) * mix(0.04, 1.0, eye);
    o.top = mix(o.top, height, saturate(max(inside, dens * k * 1.4)));
    o.storm = max(o.storm, (wall * 0.9 + core * 0.4 * saturate(fil * 3.0)) * k * eye);
    float po = -th + log(max(r, 0.05)) * 3.5;
    float outflow = pow(saturate(0.5 + 0.5 * cos((arms + 1.0) * po + broad * 6.0 + loose * 8.0)), 1.6) * smoothstep(0.45, 0.85, r) * (1.0 - smoothstep(0.9, 1.6, rl))
                  * smoothstep(-0.2, 0.18, loose * 0.6 - broad + grain * 0.5);                      // patchy, never a comb of equal streaks
    o.high = max(o.high, outflow * saturate(0.55 + fil * 1.8 + grain) * 0.42 * k);
    paint(dens * k * 3.0, vec3($tint * smoothstep(0.15, 0.8, r + broad * 0.4), $dark * saturate((1.0 - arm) * smoothstep(0.2, 0.5, r) + (1.0 - eye)), $glow * saturate(wall + (1.0 - eye))));
  }
}`,
  });

  define('polar', {
    label: 'Polar vortex',
    description: 'Cap storm: a (hexagonal) jet ring, spiral arms and a clear pinhole eye over the pole.',
    params: common({
      hemi: p(0, -1, 1, '0 both poles, 1 north, -1 south', { step: 1 }),
      size: p(0.42, 0.15, 0.9, 'radius (radians)'),
      arms: p(3, 1, 8, 'spiral arms', { step: 1 }),
      polygon: p(0, 0, 1, 'polygonal (hexagonal) jet ring'),
      ring: p(0.8, 0, 1.5, 'strength of the bounding jet ring'),
      hood: p(0.3, 0, 1, 'uniform polar cloud hood'),
    }),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float h = pos.y >= 0.0 ? 1.0 : -1.0;
  if ($hemi != 0.0 && h != $hemi) return;
  float R = $size * (h > 0.0 ? 1.0 : 0.88);
  float pr = angleBetween(pos, vec3(0.0, h, 0.0));
  if (pr > R * 1.6) return;
  vec3 s = rotAround(c.q, vec3(0.0, 1.0, 0.0), h * 2.6 * exp(-pr * pr / (R * R * 0.35)));
  float th = atan(pos.x, pos.z);
  float warpN = tfbm(s, 5.0, 4, 0.55, uSeed + 371u), fine = tfbm(s, 22.0, 6, 0.62, uSeed + 372u);
  float poly = 1.0 - $polygon * 0.13 * (0.5 + 0.5 * cos(6.0 * th + float(uSeed % 31u)));
  float x = pr / (R * poly);
  float ph = th * h * $arms + log(max(x, 0.04)) * 7.5 + warpN * 4.5;
  float arm = pow(saturate(0.5 + 0.5 * cos(ph)), 1.7) * smoothstep(0.1, 0.34, x) * (1.0 - smoothstep(0.75, 1.0, x + warpN * 0.25));
  float meander = tfbm(pos, 7.0, 4, 0.6, uSeed + 373u);
  float jet = exp(-sqf((x - 1.04 + warpN * 0.16 * (1.0 - $polygon) + meander * 0.16 * (1.0 - 0.6 * $polygon)) / (0.1 + 0.07 * saturate(0.5 + 2.0 * meander))));
  jet *= smoothstep(-0.28, 0.1, tfbm(pos, 4.3, 4, 0.6, uSeed + 374u) + fine * 0.7);
  float eye = smoothstep(0.045, 0.1, x + fine * 0.05);
  float wall = exp(-sqf((x - 0.14) / 0.06));
  float hood = $hood * (1.0 - smoothstep(0.55, 1.0, x + warpN * 0.5));
  float d = max(max(arm * (0.75 + fine * 1.3), jet * $ring * (0.66 + fine * 1.8 + meander * 0.6)), max(wall * 0.8, hood * (0.5 + warpN + fine * 0.8)));
  d = saturate(d) * eye;
  float k = min($amount, 1.2);
  float moat = exp(-sqf((x - 1.24) / 0.12));
  o.low *= 1.0 - 0.75 * moat * saturate(k) * $ring;
  o.low = mix(o.low, o.low * 0.25, (1.0 - smoothstep(0.7, 1.1, x)) * saturate(k) * 0.8);
  addLow(o, d * k * 0.88, 0.25 + 0.45 * saturate(jet + wall));
  o.storm = max(o.storm, wall * 0.3 * k);
  paint(d * k * 3.0, vec3($tint * saturate(jet + wall), $dark * saturate(1.0 - arm - jet), $glow));
}`,
  });

  define('gyres', {
    label: 'Spiral gyres',
    description: 'Many filamentary vortices of mixed size (spore clouds, fallout, delicate fair-weather spirals). They spin.',
    params: common(Object.assign(band(30, 40), {
      count: p(9, 0, 20, 'number of gyres', { step: 1, cpu: true }),
      size: p(0.2, 0.05, 0.5, 'typical radius (radians)', { cpu: true }),
      arms: p(3, 1, 6, 'filaments per gyre', { step: 1 }),
      twist: p(2.4, 0.5, 5, 'spiral winding'),
      thin: p(0.6, 0, 1, '0 broad soft arms .. 1 thread like filaments'),
      alternate: p(0.5, 0, 1, 'share of gyres painted in the secondary colour', { cpu: true }),
      hero: p(1, 0, 1, '1 = the largest gyre faces the default view', { step: 1, cpu: true, hidden: true }),
      ocean: p(0, -1, 1, '1 over sea, -1 over land, 0 anywhere', { cpu: true }),
    })),
    max: 20,
    place(cfg, rng, ctx) {
      const out = withHero(sites(rng, cfg, Math.round(cfg.count), { sep: cfg.size * 1.15, land: -cfg.ocean, layout: ctx.layout }), rng, cfg, ctx, -cfg.ocean);
      return out.map((d, i) => {
        // sizes step down by rank so no two vortices in view are twins
        const r = cfg.size * (i === 0 ? 1.35 : Math.max(0.26 + 0.3 * rng.next(), 1.05 * 0.8 ** i * rng.range(0.85, 1.15)));
        // small vortices are young and faint
        const strength = rng.range(0.75, 1) * (i === 0 ? 1 : clamp(r / (cfg.size * 0.8), 0.45, 1));
        return [[d[0], d[1], d[2], r], [Math.sign(d[1]) || 1, rng.next(), rng.chance(cfg.alternate) ? 1 : 0, strength]];
      });
    },
    warp: `
vec3 warp(vec3 q) {
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    float d = angleBetween(q, a.xyz) / a.w;
    if (d > 1.8) continue;
    q = rotAround(q, a.xyz, -b.x * 2.0 * exp(-d * d * 1.8) * (1.0 - smoothstep(1.2, 1.8, d)));
  }
  return q;
}`,
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    if (dot(pos, a.xyz) < cos(min(a.w * 1.8, 3.0))) continue;
    vec3 e, n; tangentFrame(a.xyz, e, n);
    vec4 h = fract(b.y * vec4(7.13, 13.71, 29.97, 53.33) + vec4(0.11, 0.37, 0.71, 0.93));   // this vortex only
    vec3 pw = normalize(pos + a.w * (0.3 * twarp(pos, 1.4 / a.w, 4, uSeed + 381u + uint(i)) + 0.07 * twarp(pos, 6.0 / a.w, 3, uSeed + 384u)));
    vec2 m = vec2(dot(pw - a.xyz, e), dot(pw - a.xyz, n)) / a.w;
    // stretched and tilted its own way
    vec2 ax = vec2(cos(h.x * TAU), sin(h.x * TAU)), ay = vec2(-ax.y, ax.x);
    m = ax * dot(m, ax) * (0.82 + 0.1 * h.y) + ay * dot(m, ay) * (1.05 + 0.55 * h.y);
    float r = max(length(m), 1e-3), th0 = atan(m.y, m.x), th = th0 * b.x;
    float arms = max($arms + floor(h.z * 2.999) - 1.0, 1.0);
    float sa = th + log(r) * $twist * (0.6 + 0.8 * h.w) * (i == 0 ? 0.75 : 1.0);
    float fpU = uFootprint / (max(r, 0.15) * a.w);
    vec3 u = vec3(cos(sa) * 2.0, sin(sa) * 2.0, log(r) * 3.0 + b.y * 23.0);
    float fil = ufbm(u * 2.1, fpU * 9.5, 5, uSeed + 382u), broad = ufbm(u * 0.75 + 5.0, fpU * 3.5, 3, uSeed + 385u);
    float grain = tfbm(c.q, 34.0, 5, 0.68, uSeed + 383u), loose = tfbm(pos, 2.6 / a.w, 4, 0.6, uSeed + 386u);
    float wave = saturate(0.5 + 0.5 * cos(arms * sa + fil * 3.4 + broad * 6.0 + loose * 5.0 + b.y * 9.0));
    float arm = pow(wave, mix(0.9, 2.6, $thin));
    float lop = cos(th0 - h.w * TAU);                                 // one side feeds, the other starves
    float reach = 1.0 - smoothstep(0.45, 1.4, r * (1.0 - 0.25 * lop) + fil * 0.55 + loose * 0.4);
    float torn = smoothstep(-0.36, 0.06, loose + broad * 0.6 + 0.16 * lop - 0.16 * r);
    float centre = exp(-r * r * (11.0 + 18.0 * h.y)) * (0.45 + 0.55 * h.z);
    // many are only commas: one flank carries the cloud
    float comma = mix(1.0, smoothstep(-0.7, 0.75, cos(th0 + b.x * log(r) * 1.7 - h.x * TAU * 3.0) + loose), smoothstep(0.25, 0.7, h.y) * (i == 0 ? 0.6 : 1.0));
    float body = (arm * (0.92 + fil * 1.7 + grain * 1.3) * (0.4 + 0.6 * torn) + 0.2 * torn * saturate(0.4 + fil * 2.0 + grain)) * comma;
    float d = saturate((body + centre * saturate(0.75 + fil * 1.6 + grain)) * reach) * b.w * min($amount, 1.25);
    float cover = saturate(d * 2.0);
    addLow(o, d * 0.86, 0.14 + 0.38 * centre + 0.2 * arm * saturate(0.5 + grain * 2.0));
    o.high = max(o.high, reach * saturate(0.3 + fil + grain) * wave * torn * 0.26 * b.w * $amount);
    paint(cover * 1.5, vec3(mix($tint, 1.0 - $tint, b.z), $dark * saturate(r * 1.2 - 0.2), $glow * saturate(centre * 2.0 + arm * 0.5)));
    paintHigh(d * 3.0, mix($tint, 1.0 - $tint, b.z));
  }
}`,
  });

  define('thunder', {
    label: 'Thunderheads',
    description: 'Clusters of towering convective cells with bright cauliflower cores and wind blown anvils (lightning).',
    params: common(Object.assign(band(8, 14), {
      size: p(1, 0.4, 2.8, 'size of the towers and their spacing'),
      density: p(0.55, 0, 1, 'share of cells holding a tower'),
      cluster: p(0.6, 0, 1, '0 evenly scattered .. 1 tight clusters'),
      anvil: p(0.7, 0, 1.5, 'length and thickness of the anvil plumes'),
      land: p(0, -1, 1, '1 over land, -1 over sea, 0 both (high and low ground on dry worlds)'),
      popcorn: p(0.4, 0, 1, 'small cumulus speckle around the towers'),
    })),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float ground = uOceanOn > 0.5 ? c.land : smoothstep(-0.04, 0.14, c.h);   // dry worlds: "land" means high ground
  float pref = $land >= 0.0 ? mix(1.0, ground, $land) : mix(1.0, 1.0 - ground, -$land);
  float mask = latBand(pos, $lat, $width, $hemi) * pref;
  if (mask < 0.02) return;
  float clu = smoothstep(-0.1, 0.16, tfbm(pos, 4.2, 4, 0.55, uSeed + 391u) + 0.5 * tfbm(pos, 11.0, 3, 0.55, uSeed + 390u) + (0.5 - $cluster) * 0.4);
  float here = mask * mix(1.0, clu, saturate($cluster * 1.4));
  if (here < 0.02) return;
  float f = 13.0 / $size;
  vec3 s = normalize(pos + (c.q - pos) * 0.15 + 0.28 / f * twarp(pos, f * 1.1, 3, uSeed + 392u) + 0.1 / f * twarp(pos, f * 4.0, 3, uSeed + 398u));
  float fine = tfbm(s, 55.0 / sqrt($size), 5, 0.68, uSeed + 393u);
  float lumps = mix(0.4, billows(s * f * 6.5 + fine * 2.5, uSeed + 394u), resolved(f * 9.0));
  float mid = tfbm(s, f * 2.6, 4, 0.62, uSeed + 397u);
  float core = 0.0, anv = 0.0, moat = 0.0, skirt = 0.0;
  float rag = fine * 1.9 + mid * 1.5 - (lumps - 0.45) * 1.4;
  vec3 x = s * f;
  // large cells keep their full size and satellites; only the search window grows with them
  bool wide = $size > 1.5;
  int limit = wide ? 27 : 8;
  float reach = wide ? 1.4 : 0.95;
  for (int k = 0; k < 27; k++) {
    if (k >= limit) break;
    vec3 cc, h;
    bool hit;
    if (wide) hit = scatterCellWide(x, f, k, uSeed + 395u, cc, h);
    else hit = scatterCell(x, f, k, uSeed + 395u, cc, h);
    if (!hit) continue;
    if (h.x > $density * saturate(here * 1.3)) continue;
    vec3 h2 = fract(h * 43.17 + h.yzx * 17.31);                   // a second set of dice for shape
    vec3 w = windAt(cc), side = cross(cc, w);
    vec3 d = (s - cc) * f;
    float a = dot(d, w), b = dot(d, side), r = length(vec2(a, b));
    if (r > reach) continue;
    float R = 0.08 + 0.34 * h.y * h.y + 0.08 * h2.z * h.y;           // many small cells, few large clusters
    float ang = h2.x * TAU;
    vec2 ax = vec2(cos(ang), sin(ang)), m = vec2(a, b);
    vec2 me = vec2(dot(m, ax), dot(m, vec2(-ax.y, ax.x)) * (1.0 + 1.5 * h2.y));
    core = max(core, (1.0 - smoothstep(0.1, 1.75, length(me) / R + rag)) * (0.68 + 0.32 * h2.z));
    skirt = max(skirt, 1.0 - smoothstep(0.5, 2.9, length(me) / R + rag * 0.8));
    // satellite towers, each its own size and bearing
    for (int j = 0; j < 2; j++) {
      vec3 g = fract(h2 * (j == 0 ? 11.7 : 23.9) + h.zxy * 5.1);
      vec2 off = vec2(cos(g.x * TAU), sin(g.x * TAU)) * R * (0.8 + 1.7 * g.y);
      float Rs = R * (0.22 + 0.55 * g.z * g.z);
      core = max(core, (1.0 - smoothstep(0.1, 1.7, length(m - off) / Rs + rag)) * (0.55 + 0.4 * g.y));
    }
    if (h2.z > 0.3 && h.y > 0.35) {
      float turn = (h2.y - 0.5) * 1.1;
      float ar = a * cos(turn) + b * sin(turn), br = -a * sin(turn) + b * cos(turn);
      float L = min(0.16 + 0.5 * $anvil * h2.x * (0.4 + h.y), 0.62);
      float t = saturate(ar / L), wd = R * (0.65 + 2.0 * t);
      float shape = exp(-pow((br + fine * 0.2 + mid * 0.18 * t) / wd, 2.0)) * smoothstep(-R * 1.2, R * 0.4, ar) * (1.0 - smoothstep(0.15, 1.0, t + fine * 0.8 + mid * 0.6));
      float fib = ufbm(vec3(ar * 4.0, br * 16.0, h.y * 29.0), uFootprint * f * 16.0, 4, uSeed + 396u);
      anv = max(anv, shape * saturate(0.72 + fib * 2.0 + fine) * (0.6 + 0.4 * h2.z));
    }
    moat = max(moat, exp(-sqf((r - R * 2.4) / (R * 0.8 + 0.02))));
  }
  float k = min($amount, 1.25);
  o.low *= 1.0 - 0.25 * moat * saturate(here);
  // thin ragged cloud spreading around the towers, so none of them ends in a cut out edge
  addLow(o, skirt * saturate(0.12 + mid * 1.7 + fine * 1.5 + (lumps - 0.45) * 0.5) * 0.4 * k, 0.12);
  float pop = 0.0;
  if ($popcorn > 0.0) {
    pop = cumulusField(s, 58.0 / sqrt($size), 0.22 + 0.42 * $popcorn, uSeed + 389u) * saturate(here * 1.4) * saturate($popcorn * 1.5);
    addLow(o, pop * 0.68 * k, 0.22);
  }
  float aw = saturate(anv * $anvil);
  addLow(o, aw * 0.6 * k, 0.72);
  // billow tops at two sizes: the deck self shadows into cauliflower heads
  float l2 = mix(0.45, billows(s * f * 17.0 + fine * 3.5 + lumps, uSeed + 399u), resolved(f * 22.0));
  float heads = saturate(lumps * 0.75 + l2 * 0.6 + fine * 1.2 - 0.2);
  float clotted = saturate(core * (0.38 + 0.85 * heads + 0.22 * core * core + mid * 0.7));       // never a flat white plateau
  addLow(o, clotted * 0.96 * k, 0.2 + 0.8 * saturate(core * (0.25 + 1.1 * heads)));
  o.high = max(o.high, aw * 0.65 * k);
  o.storm = max(o.storm, smoothstep(0.45, 0.85, core) * 0.9);
  paint(max(core, max(aw, pop)) * 3.0 * k, vec3($tint, $dark * saturate(1.0 - core * 0.55), $glow * core));
  paintHigh(aw * 3.0 * k, $tint);
}`,
  });

  define('orographic', {
    label: 'Mountain waves and caps',
    description: 'Cap clouds streaming off high summits and banks of parallel lee waves downwind of ranges.',
    params: common(Object.assign(band(0, 90), {
      height: p(0.45, 0.02, 1.5, 'terrain height that counts as a mountain (a stronger amount lowers it)'),
      spacing: p(0.022, 0.01, 0.06, 'wavelength of the lee waves (radians)'),
      reach: p(0.16, 0.04, 0.35, 'downwind length of the wave train (radians)'),
      cap: p(0.7, 0, 1.5, 'summit cap clouds'),
      waves: p(1, 0, 1.5, 'lee wave strength'),
    })),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float mask = latBand(pos, $lat, $width, $hemi);
  if (mask < 0.01) return;
  // a stronger setting also lets lower ranges raise waves and caps
  float hm = $height * clamp(1.6 - 0.6 * $amount, 0.55, 1.5);
  vec3 w = windAt(pos);
  vec3 s = normalize(pos + 0.012 * twarp(pos, 22.0, 3, uSeed + 401u));
  float fine = tfbm(s, 40.0, 5, 0.66, uSeed + 402u), patchN = tfbm(pos, 7.0, 4, 0.55, uSeed + 403u);
  float sum = 0.0, dsum = 0.0, near = 0.0;
  for (int k = 0; k < 14; k++) {
    float d = $reach * (float(k) + 0.5) / 14.0;
    vec3 up = normalize(s - w * d);
    float m = smoothstep(hm * 0.65, hm * 1.5, textureLod(uBaseSurf, up, 2.2).r);
    float wt = m * exp(-d / ($reach * 0.6));
    sum += wt; dsum += wt * d;
    if (k < 3) near = max(near, m);
  }
  float here = textureLod(uBaseSurf, s, 0.0).r;
  float lee = 0.0;
  if (sum > 1e-3) {
    float D = dsum / sum;
    // wavelength and phase wander, and the crests break into separate lens shaped pieces
    float sp = $spacing * (1.0 + 1.1 * tfbm(pos, 11.0, 3, 0.55, uSeed + 406u));
    float ph = D / sp + patchN * 3.4 + 1.4 * tfbm(pos, 30.0, 3, 0.55, uSeed + 407u);
    float lens = tfbm(vec3(s.x, s.y * 2.2, s.z), 24.0, 4, 0.62, uSeed + 408u);
    float crest = smoothstep(0.2, 1.1, 0.5 + 0.5 * cos(TAU * ph) + fine * 0.8 + lens * 0.9);
    lee = crest * smoothstep(0.1, 1.7, sum) * (1.0 - smoothstep(hm * 0.9, hm * 1.4, here)) * saturate(0.35 + patchN * 3.2) * smoothstep(-0.22, 0.14, lens + patchN * 0.5);
    lee = mix(saturate(sum * 0.2), lee, resolved(0.8 / $spacing));
  }
  // summit caps trailing downwind as streamers
  float summit = smoothstep(hm * 1.05, hm * 1.7, here + fine * 0.18);
  float streamer = max(summit, near * 0.75 * saturate(0.45 + 2.2 * tfbm(vec3(s.x, s.y * 3.0, s.z), 30.0, 4, 0.6, uSeed + 404u)));
  float cap = streamer * saturate(0.55 + fine * 2.0 + patchN * 0.8);
  lee *= saturate(0.72 + fine * 1.4 + 1.2 * tfbm(vec3(s.x, s.y * 2.5, s.z), 75.0, 4, 0.62, uSeed + 405u));
  float k = mask * min($amount, 1.5);
  addLow(o, saturate(lee * $waves * k) * 0.72, 0.36);
  addLow(o, saturate(cap * $cap * k) * 0.8, 0.5);
  o.high = max(o.high, lee * 0.28 * $waves * k);
  paint(max(lee, cap) * 3.0 * k, vec3($tint, $dark, $glow));
}`,
  });

  define('fronts', {
    label: 'Squall lines and dust walls',
    description: 'Arc shaped advancing fronts: a sharp lobed leading wall with a ragged trailing shield (haboobs, squalls).',
    params: common(Object.assign(band(20, 20), {
      count: p(5, 0, 12, 'number of fronts', { step: 1, cpu: true }),
      length: p(0.3, 0.08, 0.9, 'half length of a front (radians)', { cpu: true }),
      curve: p(0.4, -1, 1, 'bowing of the arc (negative = arrow shaped)', { cpu: true }),
      trail: p(0.1, 0.02, 0.4, 'depth of the trailing shield (radians)'),
      lobes: p(0.8, 0, 1.5, 'scalloped, billowing leading edge'),
      wall: p(1, 0, 1.5, 'height and brightness of the leading wall'),
      veil: p(0.3, 0, 1, 'thin high veil blown back from the front'),
      storm: p(0.5, 0, 1.5, 'height of the towers in the wall and their lightning at night'),
      land: p(1, -1, 1, '1 starts over land, -1 over sea, 0 anywhere', { cpu: true }),
      heading: p(0, -180, 180, 'direction of travel relative to the wind (degrees)', { cpu: true }),
      hero: p(1, 0, 1, '1 = the longest front faces the default view', { step: 1, cpu: true, hidden: true }),
    })),
    max: 12,
    place(cfg, rng, ctx) {
      const out = withHero(sites(rng, cfg, Math.round(cfg.count), { sep: cfg.length * 1.1, land: cfg.land, layout: ctx.layout }), rng, cfg, ctx, cfg.land);
      return out.map((d, i) => {
        const w = windAt(d, cfg.heading * D2R + rng.range(-0.7, 0.7));
        const len = cfg.length * (i === 0 ? 1.4 : rng.range(0.45, 1.1));
        return [[d[0], d[1], d[2], len], [w[0], w[1], w[2], cfg.curve * rng.range(0.6, 1.4)]];
      });
    },
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float dens = 0.0, wallA = 0.0, veil = 0.0, paintW = 0.0, hgt = 0.0, haze = 0.0;
  vec3 big = twarp(pos, 6.0, 4, uSeed + 411u), mid = twarp(pos, 21.0, 4, uSeed + 412u);
  float fine = tfbm(c.q, 48.0, 5, 0.68, uSeed + 413u), clumps = tfbm(pos, 27.0, 5, 0.64, uSeed + 416u);
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    if (dot(pos, a.xyz) < cos(min(a.w * 1.5 + $trail * 2.8, 3.0))) continue;
    vec3 pw = normalize(pos + big * 0.1 + mid * 0.028);
    vec3 side = cross(a.xyz, b.xyz);
    vec3 dv = pw - a.xyz;
    float x = dot(dv, b.xyz), y = dot(dv, side), yn = y / a.w;
    if (abs(yn) > 1.45) continue;
    float id = float(i) * 5.7 + b.w * 3.0;
    // an uneven line: kinks and surges, bowed more at one end than the other
    float kink = (gnoise(vec3(yn * 2.1, id, 0.3), uSeed + 417u) * 0.2 + gnoise(vec3(yn * 5.3, id, 2.9), uSeed + 418u) * 0.09) * a.w;
    float s = x + b.w * yn * (yn + 0.35 * sin(id)) * a.w * 0.55 + kink;     // > 0 ahead of the front
    float lob = mix(0.45, billows(pw * 40.0 + mid * 2.0, uSeed + 414u + uint(i % 3)), resolved(55.0));
    s -= (lob - 0.45) * 0.032 * $lobes + (fine * 0.03 + clumps * 0.028) * $lobes;
    float ends = 1.0 - smoothstep(0.25, 1.25, abs(yn) + big.y * 0.6 + mid.x * 0.3);
    if (ends <= 0.0) continue;
    // the wall is a chain of towers and gaps, never one drawn rim
    float seg = smoothstep(-0.26, 0.2, gnoise(vec3(yn * 6.5, id, 7.1), uSeed + 419u) * 0.8 + clumps * 0.8 + fine * 0.35);
    float lead = 1.0 - smoothstep(-0.022, 0.018, s);
    float back = exp(min(s, 0.0) / ($trail * (0.35 + 0.65 * ends) * (0.55 + 0.9 * seg)));
    float streak = ufbm(vec3(y * 30.0, x * 11.0, b.w * 17.0 + float(i)), uFootprint * 30.0, 5, uSeed + 415u);
    float rough = 0.25 + 0.75 * saturate($lobes);                  // low lobes: a smooth, soft wall of dust
    float torn = smoothstep(-0.36 - 0.3 * (1.0 - rough), 0.14, clumps * rough + streak * 0.55 + big.z * 0.45 + (back - 0.55) * 0.3);
    float body = lead * back * ends * torn * saturate(0.74 + streak * 1.5 + (fine * 1.2 + (lob - 0.45) * 0.8 + clumps * 0.7) * rough);
    float wwid = 0.01 + 0.022 * seg;
    float w = exp(-sqf((s + 0.016) / (wwid * (2.0 - rough)))) * ends * seg * saturate(0.38 + lob * 0.9 + (fine * 1.7 + clumps) * rough);
    dens = max(dens, saturate(max(body * 0.88, w * min($wall, 1.0) * 0.9)));
    wallA = max(wallA, w * $wall);
    hgt = max(hgt, saturate(w * $wall * (0.6 + 0.35 * $storm) + body * 0.25));
    veil = max(veil, lead * exp(min(s, 0.0) / ($trail * 2.2)) * ends * saturate(0.35 + streak * 2.0 + clumps));
    paintW = max(paintW, saturate(body * 2.5 + w * 2.0));
    // soft thin cloud around and behind the line: the wall fades into the air instead of ending in an edge
    haze = max(haze, exp(-pow((s + 0.03 + $trail * 0.3) / (0.035 + $trail * 0.65), 2.0)) * ends * saturate(0.55 + streak * 1.3 + clumps * 0.9));
  }
  float k = min($amount, 1.25);
  addLow(o, haze * k * 0.4, 0.12);
  addLow(o, dens * k * 0.9, saturate(0.18 + 0.75 * hgt + fine * 0.5 + clumps * 0.3));
  o.high = max(o.high, veil * $veil * k * 0.62);
  o.storm = max(o.storm, saturate(wallA) * smoothstep(0.0, 0.2, fine + big.x * 0.4) * $storm);
  paint(max(paintW, haze * 1.5) * k, vec3($tint, $dark * saturate(1.0 - wallA * 1.4), $glow));
  paintHigh(veil * $veil * 3.0, $tint);
}`,
  });

  define('plumes', {
    label: 'Plumes',
    description: 'Eruption, vent, exhaust or smog plumes streaming downwind from their sources, optionally with umbrella clouds and fallout rings.',
    params: common(Object.assign(band(0, 90), {
      count: p(12, 0, 32, 'number of sources', { step: 1, cpu: true }),
      length: p(0.34, 0.04, 0.9, 'downwind length (radians)', { cpu: true }),
      size: p(0.025, 0.004, 0.08, 'width at the source (radians)', { cpu: true }),
      spread: p(1, 0.2, 3, 'how fast plumes widen'),
      curl: p(0.5, 0, 1.5, 'meander and turbulence'),
      puff: p(0.7, 0, 1.5, 'billowing erosion'),
      umbrella: p(0, 0, 1.5, 'mushroom cap over the source'),
      halo: p(0, 0, 1, 'fallout ring around the source'),
      straight: p(0, 0, 1, '1 = all plumes parallel to one regimented wind'),
      source: p(0, 0, 2, '0 volcanoes, 1 land, 2 anywhere', { step: 1, cpu: true }),
      veil: p(0.3, 0, 1, 'thin ash / smoke spreading in the high layer'),
      hero: p(1, 0, 1, '1 = one large plume faces the default view', { step: 1, cpu: true, hidden: true }),
    })),
    max: 32,
    place(cfg, rng, ctx) {
      const n = Math.round(cfg.count), layout = ctx.layout, picked = [];
      if (cfg.source === 0 && layout && layout.counts && layout.counts.volcano) {
        const total = layout.counts.volcano, start = layout.starts.volcano;
        const order = Array.from({ length: total }, (_, i) => [rng.next() / (0.25 + layout.listData[(start + i * 2) * 4 + 3] * 30), i]).sort((a, b) => a[0] - b[0]);
        for (const [, i] of order) {
          if (picked.length >= n) break;
          const k = (start + i * 2) * 4, d = [layout.listData[k], layout.listData[k + 1], layout.listData[k + 2]];
          if (picked.some((q) => v3.dot(q, d) > Math.cos(0.11))) continue;
          const lat = Math.abs(Math.asin(clamp(d[1], -1, 1)) / D2R);
          if (cfg.width < 89 ? Math.abs(lat - cfg.lat) > cfg.width * 1.5 : lat < cfg.lat - 12) continue;
          if (cfg.hemi !== 0 && d[1] * cfg.hemi < 0) continue;
          picked.push(d);
        }
      }
      if (picked.length < n) picked.push(...sites(rng, cfg, n - picked.length, { sep: 0.14, land: cfg.source === 2 ? 0 : 1, layout }));
      if (cfg.hero >= 0.5 && picked.length) {
        // prefer a real source near the default view: swap it to the front; invent one only when none is close
        let lat = cfg.width >= 89 ? rng.range(-8, 28) : clamp((cfg.hemi || 1) * cfg.lat, -60, 60);
        if (cfg.width >= 89 && (cfg.lat > 0.5 || cfg.hemi !== 0)) lat = (cfg.hemi || 1) * clamp(Math.max(Math.abs(lat), cfg.lat), 0, 60);
        const q = heroSite(rng, ctx, lat, cfg.source === 2 ? 0 : 1);
        if (q) {
          let best = 0;
          for (let i = 1; i < picked.length; i++) if (v3.dot(picked[i], q) > v3.dot(picked[best], q)) best = i;
          const near = v3.dot(picked[best], q) > 0.85 ? picked.splice(best, 1)[0] : (picked.pop(), q);
          picked.unshift(near);
        }
      }
      const shared = rng.range(-0.5, 0.5);
      return picked.map((d, i) => {
        let w = windAt(d, rng.range(-0.55, 0.55));
        if (cfg.straight > 0) {
          const [e, nn] = frame(d), s = v3.normalize(v3.add(v3.scale(e, Math.cos(shared)), v3.scale(nn, Math.sin(shared))));
          w = v3.normalize(v3.add(v3.scale(w, 1 - cfg.straight), v3.scale(s, cfg.straight)));
        }
        const big = i < Math.max(2, n * 0.2);
        const len = cfg.length * (big ? rng.range(1.0, 1.5) : rng.range(0.3, 0.9));
        const wid = cfg.size * (big ? rng.range(0.95, 1.35) : rng.range(0.45, 0.9));
        return [[d[0], d[1], d[2], len], [w[0], w[1], w[2], wid]];
      });
    },
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float dens = 0.0, top = 0.0, src = 0.0, veil = 0.0, ring = 0.0, hot = 0.0, age = 0.0, lumps = 0.5, shade = 0.0;
  vec3 turb = twarp(pos, 10.0, 4, uSeed + 421u);
  float fine = tfbm(c.q, 60.0, 5, 0.7, uSeed + 422u), mid = tfbm(pos, 26.0, 4, 0.64, uSeed + 423u);
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    float len = a.w, wid = b.w;
    if (dot(pos, a.xyz) < cos(min(len * 1.5 + wid * 5.0, 3.0))) continue;
    vec3 side = cross(a.xyz, b.xyz);
    vec3 dv = pos - a.xyz;
    float along = dot(dv, b.xyz), across = dot(dv, side);
    float r = length(dv);
    float own = fract(float(i) * 0.618 + wid * 97.0);                 // how vigorous this source is
    float um = wid * 2.1 * $umbrella * (0.5 + 0.9 * own);
    if (um > 0.0 && r < um * 4.0) {
      float cauli = mix(0.45, billows(pos * (1.7 / um) + turb * 0.6 + vec3(float(i) * 2.3), uSeed + 428u), resolved(2.4 / um));
      float ur = length(dv * vec3(1.0, 1.0 + 0.5 * own, 1.0)) / um + mid * 1.25 + fine * 0.7 + dot(turb, side) * 0.5 - (cauli - 0.45) * 0.6;
      float cap = 1.0 - smoothstep(0.4, 1.3, ur);
      float concentric = saturate(0.45 + 0.1 * sin(ur * 13.0 + mid * 14.0) + cauli * 0.75 + fine * 1.0 + mid * 0.6);
      float cd = cap * concentric * (0.7 + 0.3 * own);
      dens = max(dens, cd);
      top = max(top, cap * saturate(1.15 - ur * 0.5) * saturate(0.45 + cauli * 1.1));
      lumps = mix(lumps, saturate(0.15 + cauli * 0.9), cap);
      hot = max(hot, 1.0 - smoothstep(0.0, 0.55, ur));
      src = max(src, cap);
      ring = max(ring, exp(-sqf((r / um - 2.5 + mid * 1.6 + fine * 1.0) / 0.3)) * $halo * saturate(0.6 + turb.y * 2.0 + fine * 1.4));
    }
    if (along < -wid || along > len * 1.35) continue;
    float t = saturate(along / len);
    float meander = (ufbm(vec3(along * 11.0, float(i) * 7.3, 0.0), uFootprint * 11.0, 4, uSeed + 424u) * 0.13 + dot(turb, side) * 0.07) * $curl * smoothstep(0.0, 0.5, t);
    float w = wid * (0.4 + $spread * 2.6 * pow(t, 0.75));
    float x = (across + meander) / w;
    if (abs(x) > 3.2) continue;
    // billows in world space, two sizes tied to the source width (no stretched coordinates, so no combing)
    float freq = 0.5 / wid;
    vec3 wob = turb * wid * 0.9 + vec3(float(i) * 0.37);
    float bl = mix(0.45, billows(pos * freq * 1.15 + wob * freq, uSeed + 425u), resolved(freq * 1.6));
    float bl2 = mix(0.45, billows(pos * freq * 3.1 + wob * freq * 2.0 + bl * 0.7, uSeed + 427u), resolved(freq * 4.0));
    float roil = tfbm(pos + wob * 0.5, freq * 1.7, 4, 0.64, uSeed + 426u);
    float onset = smoothstep(-wid * 0.7, wid * 0.5, along);
    float body = exp(-x * x * 0.95) * onset * (1.0 - smoothstep(0.4, 1.25, t + mid * 0.7 + roil * 0.5));
    float billow = (bl - 0.45) * 1.15 + (bl2 - 0.45) * 0.75 + roil * 1.5 + fine * 1.0;
    float d = saturate(body * (1.12 + billow * (0.8 + $puff)) - (1.0 - bl) * $puff * (0.12 + 0.75 * t));
    d *= mix(1.0, 0.52, smoothstep(0.08, 0.95, t)) * (0.68 + 0.32 * own);   // ages into thin translucent smoke
    float young = 1.0 - smoothstep(0.02, 0.45, t);
    if (d > dens) { age = t; lumps = saturate(0.5 + billow * 0.55); shade = saturate(x * 0.45 + 0.35 - roil); }
    dens = max(dens, d);
    top = max(top, d * (0.45 + 0.55 * young) * saturate(0.7 + billow * 0.75));
    src = max(src, body * young);
    hot = max(hot, body * (1.0 - smoothstep(0.0, 0.16, t)));
    veil = max(veil, exp(-x * x * 0.4) * (1.0 - smoothstep(1.8, 3.1, abs(x))) * smoothstep(0.1, 0.55, t) * (1.0 - smoothstep(0.75, 1.32, t + mid * 0.6)) * saturate(0.4 + turb.x * 1.8 + mid * 1.1 + fine * 0.7));
  }
  float k = min($amount, 1.25);
  addLow(o, dens * k * 0.93, saturate(0.2 + top * 0.8));
  o.high = max(o.high, max(veil * $veil, ring * 0.65) * k);
  o.storm = max(o.storm, hot * src * saturate(0.5 + mid * 3.0));
  float fresh = saturate(src * 1.4 + (1.0 - age) * 0.35);
  float mottle = (0.55 - lumps) * saturate(dens * 2.0);
  paint(saturate(dens * 3.5) * k, vec3($tint * saturate(fresh + mottle * 1.3), saturate($dark * (fresh * 1.2 - hot * 0.2) + $puff * (mottle * 0.5 + shade * 0.12) * step(0.001, $tint + $dark)), $glow * hot));
  paintHigh(saturate(max(veil * $veil, ring) * 3.0), $tint * 0.5);
}`,
  });

  define('lines', {
    label: 'Straight trails',
    description: 'Long contrails or exhaust lanes, gently bowed and broken by the upper winds, on a grid or crossing at random.',
    params: common(Object.assign(band(35, 30), {
      count: p(24, 0, 48, 'number of trails', { step: 1, cpu: true }),
      length: p(0.35, 0.05, 1.2, 'length (radians)', { cpu: true }),
      size: p(0.005, 0.002, 0.02, 'width (radians)', { cpu: true }),
      grid: p(0, 0, 1, '1 = only along a rotated square grid', { cpu: true }),
      layer: p(1, 0, 1, '0 deck .. 1 high layer'),
      spread: p(1, 0, 3, 'widening and breakup toward the old end'),
      land: p(1, -1, 1, '1 starts over land, -1 over sea, 0 anywhere', { cpu: true }),
    })),
    max: 48,
    place(cfg, rng, ctx) {
      const out = sites(rng, cfg, Math.round(cfg.count), { sep: 0.03, land: cfg.land, layout: ctx.layout });
      const tilt = rng.range(-0.5, 0.5);
      return out.map((d) => {
        const [e, n] = frame(d);
        const ang = rng.chance(cfg.grid) ? tilt + rng.int(0, 3) * (Math.PI / 2) : rng.range(0, Math.PI * 2);
        const dir = v3.add(v3.scale(e, Math.cos(ang)), v3.scale(n, Math.sin(ang)));
        const len = cfg.length * rng.range(0.4, 1.3);
        const end = v3.normalize(v3.add(d, v3.scale(dir, len)));
        return [[d[0], d[1], d[2], cfg.size * rng.range(0.6, 1.5)], [end[0], end[1], end[2], rng.range(0.6, 1)]];
      });
    },
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float dens = 0.0, young = 0.0;
  float n1 = tfbm(pos, 45.0, 4, 0.66, uSeed + 431u), n2 = tfbm(pos, 13.0, 4, 0.6, uSeed + 432u);
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    vec3 ab = b.xyz - a.xyz;
    float t = dot(pos - a.xyz, ab) / max(dot(ab, ab), 1e-6);
    if (t < -0.06 || t > 1.06 || dot(pos, a.xyz) < 0.2) continue;
    float tc = clamp(t, 0.0, 1.0);
    vec3 cl = normalize(a.xyz + ab * tc);
    float dice = fract(b.w * 37.31 + float(i) * 0.618);
    // upper winds bow each trail and shear its old end sideways
    float side = sign(dot(pos, cross(a.xyz, b.xyz)));
    float bend = sin(tc * PI) * (dice - 0.5) * 0.045 * (0.35 + $spread) + n2 * 0.03 * tc * (0.2 + $spread);
    float dist = abs(side * angleBetween(pos, cl) - bend + n1 * 0.006 * (0.2 + tc * $spread));
    float w = a.w * (0.55 + 2.1 * tc * $spread) * saturate(1.0 + n2 * 1.6);
    float wr = max(w, uFootprint * 0.9);
    float d = exp(-pow(dist / wr, 2.0)) * min(1.0, w / wr + 0.2) * smoothstep(-0.02, 0.12, t) * (1.0 - smoothstep(0.3, 1.05, t + n2 * 0.5));
    float broken = smoothstep(-0.2, 0.12, n2 + n1 * 0.45 + 0.1 * (1.0 - tc) + (dice - 0.5) * 0.12);
    d *= saturate(0.85 + n1 * 2.2) * (0.25 + 0.75 * broken) * (0.35 + 0.65 * dice);
    if (d > dens) { dens = d; young = 1.0 - tc; }
  }
  float k = min($amount, 1.25);
  float sink = saturate(max($dark, $glow));                    // dark or glowing trails thicken into the deck that shows it
  float low = max(1.0 - $layer, sink * 0.9);
  addLow(o, saturate(dens * (1.0 + sink)) * low * k * 0.86, 0.35);
  o.high = max(o.high, dens * $layer * k * 0.9);
  paint(saturate(dens * 3.0) * low, vec3($tint * young, $dark * saturate(0.3 + young), $glow * saturate(young * young + 0.25)));
  paintHigh(saturate(dens * 3.0) * $layer, $tint * young);
}`,
  });

  define('ripples', {
    label: 'Rings and halos',
    description: 'Concentric gravity waves, lenticular halos or unnaturally geometric polygonal rings.',
    params: common(Object.assign(band(25, 35), {
      count: p(7, 0, 16, 'number of ring systems', { step: 1, cpu: true }),
      size: p(0.2, 0.05, 1.8, 'outer radius (radians)', { cpu: true }),
      spacing: p(0.028, 0.01, 0.08, 'ring wavelength (radians)'),
      sides: p(0, 0, 8, '0 round, 3..8 polygonal', { step: 1 }),
      arcs: p(0.5, 0, 1, '0 full circles .. 1 broken arcs'),
      sharp: p(3, 1, 8, 'thinness of the rings'),
      layer: p(0.5, 0, 1, '0 deck .. 1 high layer'),
      inner: p(0.06, 0, 0.9, 'radius (share of size) where the rings start: high values leave one outer wave train'),
      land: p(0, -1, 1, '1 over land, -1 over sea, 0 anywhere', { cpu: true }),
      substellar: p(0, 0, 1, '1 = the first ring system is centred under the star', { step: 1, cpu: true }),
      hero: p(1, 0, 1, '1 = the largest ring system faces the default view', { step: 1, cpu: true, hidden: true }),
    })),
    max: 16,
    place(cfg, rng, ctx) {
      const out = withHero(sites(rng, cfg, Math.round(cfg.count), { sep: cfg.size * 0.9, land: cfg.land, layout: ctx.layout }), rng, cfg, ctx, cfg.land);
      if (cfg.substellar >= 0.5 && out.length) out[0] = [1, 0, 0];
      return out.map((d, i) => [[d[0], d[1], d[2], cfg.size * (i === 0 ? 1.4 : rng.range(0.45, 1.05))], [rng.next(), rng.range(0, 6.28), rng.next(), rng.range(0.7, 1)]]);
    },
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float dens = 0.0, hue = 0.0, centre = 0.0;
  float n1 = tfbm(pos, 21.0, 5, 0.66, uSeed + 441u), n2 = tfbm(pos, 6.0, 4, 0.6, uSeed + 442u);
  for (int i = 0; i < $N; i++) {
    vec4 a = $A[i], b = $B[i];
    float r = angleBetween(pos, a.xyz) / a.w;
    if (r > 1.4) continue;
    vec3 e, n; tangentFrame(a.xyz, e, n);
    vec2 m = vec2(dot(pos - a.xyz, e), dot(pos - a.xyz, n));
    float th = atan(m.y, m.x) + b.y;
    if ($sides > 2.5) { float seg = TAU / $sides; r *= cos(mod(th, seg) - seg * 0.5) / cos(seg * 0.5); }
    else r *= 1.0 + 0.2 * (b.z - 0.3) * cos(2.0 * th);                // never a compass circle
    float x = r * a.w / $spacing + n2 * (0.5 + 1.2 * $arcs) + b.x;
    x += 0.32 * sin(x * 1.7 + b.y * 3.0) + n1 * 0.35;                 // uneven wavelength
    float ringId = floor(x + 0.5);
    float own = fract(sin(ringId * 12.9898 + b.z * 78.233) * 43758.5453);
    float wave = pow(saturate(0.5 + 0.5 * cos(TAU * x)), $sharp * (0.55 + 0.7 * own));
    wave = mix(1.0 / (1.0 + $sharp), wave, resolved(0.9 / $spacing));
    float env = smoothstep($inner, $inner + 0.24, r) * (1.0 - smoothstep(0.4, 1.12, r + n2 * (0.25 + 0.6 * $arcs)));
    float gate = smoothstep(-0.45, 0.45, sin(th * 2.0 + ringId * 2.4 + b.z * 20.0 + n2 * 7.0) + 0.55 * (1.0 - $arcs) + n1 * 1.2);
    float d = wave * env * mix(1.0, gate, saturate(0.35 + $arcs)) * (0.35 + 0.65 * own) * b.w * saturate(0.75 + n1 * 2.0 + n2 * 0.6);
    if (d > dens) { dens = d; hue = step(0.5, fract(ringId * 0.5 + b.z)); }
    centre = max(centre, exp(-r * r * 40.0) * b.w * step($inner, 0.3) * saturate(0.7 + n1 * 2.0));
  }
  float k = min($amount, 1.25);
  dens = max(dens, centre * 0.6);
  addLow(o, dens * (1.0 - $layer) * k * 0.84, 0.18 + 0.25 * saturate(0.5 + n1 * 2.0));
  o.high = max(o.high, dens * $layer * k * 0.86);
  paint(saturate(dens * 3.0) * (1.0 - $layer), vec3($tint * hue, $dark * (1.0 - hue), $glow * saturate(centre + dens * 0.4)));
  paintHigh(saturate(dens * 3.0) * $layer, $tint * hue);
}`,
  });

  define('tails', {
    label: "Mare's tails",
    description: 'Scattered hooked cirrus strokes with dense heads and long fibrous tails.',
    params: common(Object.assign(band(40, 28), {
      dark: p(0, 0, 1, 'unused: the high layer has no dark colour', { hidden: true, cpu: true }),
      glow: p(0, 0, 1, 'unused: the high layer does not glow', { hidden: true, cpu: true }),
      size: p(1, 0.4, 2.5, 'length of the strokes'),
      density: p(0.55, 0, 1, 'share of cells holding a stroke'),
      hook: p(0.6, -1.5, 1.5, 'curl of the head'),
      strands: p(0.6, 0, 1, 'fibrous splitting of the tails'),
    })),
    glsl: `
void sys(vec3 pos, CloudCtx c, inout CloudOut o) {
  float mask = latBand(pos, $lat, $width, $hemi);
  if (mask < 0.02) return;
  mask *= smoothstep(-0.14, 0.1, tfbm(c.q, 2.8, 4, 0.55, uSeed + 451u) + (mask - 0.6) * 0.2);
  if (mask < 0.02) return;
  float f = 9.0 / $size;
  float dens = 0.0, wispy = tfbm(c.q, 26.0, 4, 0.66, uSeed + 455u), bunch = tfbm(pos, 8.0, 3, 0.55, uSeed + 456u);
  for (int layer = 0; layer < 2; layer++) {
    float ff = f * (layer == 0 ? 1.0 : 1.9);
    vec3 s = normalize(pos + (c.q - pos) * 0.2 + 0.11 / ff * twarp(pos, ff * 1.8, 3, uSeed + 452u) + 0.025 / ff * twarp(pos, ff * 7.0, 2, uSeed + 457u));
    vec3 x = s * ff;
    for (int k = 0; k < 8; k++) {
      vec3 cc, h;
      if (!scatterCell(x, ff, k, uSeed + 453u + uint(layer) * 13u, cc, h)) continue;
      if (h.x > $density * saturate(mask * 1.2) * saturate(0.85 + bunch * 2.2)) continue;
      vec3 h2 = fract(h * 43.17 + h.yzx * 17.31);
      vec3 w = windAt(cc), side = cross(cc, w);
      float turn = (h.y - 0.5) * 0.8;
      vec3 w2 = w * cos(turn) + side * sin(turn); side = cross(cc, w2);
      vec3 d = (s - cc) * ff;
      float len = 0.45 + 0.75 * h2.x * h2.x;                      // short tufts to long sweeps
      float a = dot(d, w2), b = dot(d, side);
      float t = (0.38 * len - a) / len;                             // 0 at the head (downwind) .. 1 end of the tail
      if (t < -0.25 || t > 1.1 || abs(b) > 0.55) continue;
      float hk = $hook * (cc.y >= 0.0 ? 1.0 : -1.0) * (h2.y * h2.y * 1.9) * (h2.z > 0.86 ? -1.0 : 1.0);
      float bend = b - hk * 0.42 * pow(saturate(1.0 - t * 1.9), 2.0) - (h.z - 0.5) * 0.45 * t * t + wispy * 0.06;
      float wd = (0.018 + (0.05 + 0.09 * h2.z) * smoothstep(0.0, 0.9, t)) * saturate(1.0 + wispy);
      float fib = ufbm(vec3(a * 4.0, bend * 42.0 / (0.6 + t), h.z * 37.0), uFootprint * ff * 30.0, 4, uSeed + 454u);
      // strands: the tail frays into separate filaments
      float split = 0.5 + 0.5 * cos(bend / wd * (3.0 + 2.5 * h.y) + h.x * 40.0 + t * 5.0 + wispy * 6.0);
      float body = exp(-pow(bend / (wd * (1.0 + 0.5 * $strands)), 2.0)) * smoothstep(-0.14, 0.12, t) * (1.0 - smoothstep(0.25, 1.05, t + wispy * 0.5));
      body *= mix(1.0, 0.2 + 1.3 * split, $strands * smoothstep(0.08, 0.45, t));
      float head = exp(-pow(t / 0.13, 2.0)) * exp(-pow(bend / 0.05, 2.0)) * h2.y;
      dens = max(dens, saturate(body * (0.8 + fib * 2.2 * $strands + wispy * 0.9) + head * 0.45) * (0.35 + 0.65 * h2.z) * (layer == 0 ? 1.0 : 0.65));
    }
  }
  float k = min($amount, 1.25);
  o.high = max(o.high, dens * k * 0.84);
  paintHigh(dens * 3.0 * k, $tint);
}`,
  });

  // ========================================================================================================= public
  T.cloudSystemNames = () => ORDER.slice();

  /** schema for tools and the control panel: { name: { label, description, params: { key: {default,min,max,doc,step} } } } */
  T.cloudSystemSchema = () => Object.fromEntries(ORDER.map((n) => {
    const d = registry.get(n);
    // hidden parameters stay usable by presets but are not offered as controls: they cannot act on every world
    const params = Object.fromEntries(Object.entries(d.params).filter(([, v]) => !v.hidden));
    return [n, { label: d.label, description: d.description, params }];
  }));

  /** enabled systems of a spec with every parameter filled in (composition order).  clouds.coverage scales every
   *  amount relative to clouds.coverageRef (the cover the type was authored at), so the cover control reaches them. */
  T.resolveCloudSystems = function (spec) {
    const cl = spec.clouds || {};
    const given = cl.systems || {};
    const cover = cl.coverageRef > 0 && Number.isFinite(cl.coverage) ? clamp(cl.coverage / cl.coverageRef, 0, 1.5) : 1;
    const out = [];
    for (const name of ORDER) {
      const g = given[name];
      if (!g || g.enabled === false) continue;
      const def = registry.get(name), cfg = {};
      for (const k in def.params) {
        const v = g[k] === undefined ? def.params[k].default : +g[k];
        cfg[k] = Number.isFinite(v) ? v : def.params[k].default;
      }
      cfg.amount = Math.min(def.params.amount.max, cfg.amount * cover);
      if (!(cfg.amount > 0) || (def.params.count && !(cfg.count >= 0.5))) continue;
      out.push({ name, def, cfg });
    }
    for (const n in given) if (!registry.has(n)) console.warn(`Unknown cloud system "${n}" (ignored)`);
    return out;
  };

  /**
   * Make `authored` the cover the systems scale around, folding the scale they had at that cover into their amounts,
   * so they render exactly as before while the cover control pivots on the new value.  A derived recipe or a look that
   * changes the cover is authored too; without this its systems sat at a fixed multiple of the base type's and, past the
   * 1.5 cap, did not answer the control at all.  Amounts the user set (`own`) are theirs and stay as given.
   */
  T.rebaseCloudCover = function (spec, authored, own) {
    const cl = spec.clouds;
    if (!cl || !(cl.coverageRef > 0) || !Number.isFinite(authored) || authored <= 0 || authored === cl.coverageRef) return;
    const f = clamp(authored / cl.coverageRef, 0, 1.5);
    for (const name of Object.keys(cl.systems || {})) {
      const g = cl.systems[name], def = registry.get(name);
      if (!def || !g || typeof g !== 'object' || Array.isArray(g)) continue;
      if (own && WS.gen.getPath(own, `clouds.systems.${name}.amount`) !== undefined) continue;
      const a = g.amount === undefined ? def.params.amount.default : +g.amount;
      if (Number.isFinite(a)) g.amount = Math.min(def.params.amount.max, a * f);
    }
    cl.coverageRef = authored;
  };
  // The authored cover is the look's when it names one, else the derived recipe's (seen by the reference hooks, which
  // run once presets, extensions and the recipe are done).  Either way the systems are rebased once, at the end, from
  // the base type's reference, so a derived type with a look scales exactly as before.
  const recipeCover = new WeakMap();
  WS.gen.referenceHook((spec) => { if (spec.derivedType && Number.isFinite(spec.clouds?.coverage)) recipeCover.set(spec, spec.clouds.coverage); });
  WS.gen.lookHook((spec, look, own) => {
    const cover = Number.isFinite(look?.clouds?.coverage) ? look.clouds.coverage : recipeCover.get(spec);
    recipeCover.delete(spec);
    T.rebaseCloudCover(spec, cover, own);
  });
  WS.gen.finalizer((spec, rng, given, own) => {
    if (!recipeCover.has(spec)) return;
    T.rebaseCloudCover(spec, recipeCover.get(spec), own);
    recipeCover.delete(spec);
  }, true);

  /** true when a tint cube is worth baking (some system colours its clouds) */
  T.cloudUsesTint = (spec) => T.resolveCloudSystems(spec).some((s) => s.cfg.tint > 0 || s.cfg.dark > 0 || s.cfg.glow > 0);

  const placeSystem = (spec, s, layout) => {
    const rng = WS.core.rng.create((spec.noiseSeed ^ WS.core.rng.hashString(`cloud:${s.name}`)) >>> 0);
    const lay = layout && !spec.ocean.enabled ? Object.assign({}, layout, { dry: true }) : layout;
    return pack(s.def.max, s.def.place(s.cfg, rng, { spec, layout: lay }));
  };

  /** GLSL of the enabled systems, plus systemsWarp() (flow warp) and systemsClouds() (composition) */
  T.cloudSystemSource = function (spec) {
    let code = HEAD, warps = '', calls = '';
    for (const s of T.resolveCloudSystems(spec)) {
      const pre = `uSys_${s.name}_`;
      const sub = (src) => src
        .replace(/\$N\b/g, `${pre}n`).replace(/\$A\b/g, `${pre}a`).replace(/\$B\b/g, `${pre}b`)
        .replace(/\$([a-z][A-Za-z]*)/g, (m, k) => {
          if (!s.def.params[k] || s.def.params[k].cpu) throw new Error(`cloud system ${s.name}: unknown shader parameter ${k}`);
          return pre + k;
        })
        .replace(/\bvoid sys\(/, `void sys_${s.name}(`).replace(/\bvec3 warp\(vec3/, `vec3 warp_${s.name}(vec3`);
      code += `\n// ---- cloud system "${s.name}"\n`;
      for (const k in s.def.params) if (!s.def.params[k].cpu) code += `uniform float ${pre}${k};\n`;
      if (s.def.place) code += `uniform vec4 ${pre}a[${s.def.max}], ${pre}b[${s.def.max}];\nuniform int ${pre}n;\n`;
      if (s.def.warp) { code += sub(s.def.warp) + '\n'; warps += `  q = warp_${s.name}(q);\n`; }
      code += sub(s.def.glsl) + '\n';
      calls += `  sys_${s.name}(p, c, o);\n`;
    }
    code += `vec3 systemsWarp(vec3 q) {\n${warps}  return q;\n}\nvoid systemsClouds(vec3 p, CloudCtx c, inout CloudOut o) {\n${calls}}\n`;
    return code;
  };

  T.cloudSystemUniforms = function (spec, layout) {
    const u = {};
    for (const s of T.resolveCloudSystems(spec)) {
      const pre = `uSys_${s.name}_`;
      for (const k in s.def.params) if (!s.def.params[k].cpu) u[pre + k] = s.cfg[k];
      if (s.def.place) {
        const r = placeSystem(spec, s, layout);
        u[`${pre}a`] = r.A; u[`${pre}b`] = r.B; u[`${pre}n`] = r.n;
      }
    }
    return u;
  };

  /** vortices of the systems that the renderer keeps rotating, strongest first: {c, radius, strength, hemi} */
  T.cloudSystemSpinners = function (spec, layout) {
    const out = [];
    for (const s of T.resolveCloudSystems(spec)) {
      if (s.name !== 'megastorm' && s.name !== 'gyres') continue;
      const r = placeSystem(spec, s, layout), big = s.name === 'megastorm';
      // each spinning vortex costs a second texture lookup inside its disc: all megastorms, only the two leading gyres
      for (let i = 0; i < (big ? r.n : Math.min(2, r.n)); i++) {
        const c = [r.A[i * 4], r.A[i * 4 + 1], r.A[i * 4 + 2]], radius = r.A[i * 4 + 3];
        out.push({ c, radius: radius * (big ? 0.78 : 0.8), strength: big ? 0.9 : 0.7, hemi: Math.sign(c[1]) || 1, rank: radius * (big ? 3 : 1) });
      }
    }
    return out.sort((a, b) => b.rank - a.rank);
  };
})();
