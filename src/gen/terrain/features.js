// Terrain feature plugins: the registry, the GLSL API shared by the elevation / surface / cloud bake shaders
// (structs, grid and cell helpers) and one complete example plugin ("crystals").
// Reference: docs/FEATURES.md.  A spec enables plugins with  spec.terrain.features = ['name', {name:'x', ...params}]
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen.terrain = WS.gen.terrain || {};
  const T = WS.gen.terrain;
  const registry = new Map();

  /**
   * Register a plugin:  WS.gen.terrain.feature(name, def)      Look one up:  WS.gen.terrain.feature(name)
   * def = {
   *   description, params: {defaults},
   *   uniforms(spec, rng, params, bake) -> { key: value }   // keys receive the instance prefix ($key in GLSL)
   *   glsl:      '...'   // declarations/helpers shared by every hook of this plugin (use $ prefix on all globals)
   *   elevation: 'void $elevation(inout Terrain t, Geo g) {...}'
   *   surface:   'void $surface(inout Surface s, SurfCtx c) {...}'
   *   clouds:    'void $clouds(inout CloudOut o, CloudCtx c) {...}'
   * }
   */
  T.feature = function (name, def) {
    if (def === undefined) return registry.get(name) || null;
    registry.set(name, Object.assign({ name, params: {} }, def));
    return registry.get(name);
  };
  T.featureNames = () => [...registry.keys()];

  /** Normalise spec.terrain.features into per-instance records (deterministic for a spec). */
  T.resolveFeatures = function (spec) {
    const list = (spec.terrain && spec.terrain.features) || [];
    const out = [];
    let channel = 0;   // custom mask channels (t.custom[0..3]) handed out to plugins that declare `channels`
    list.forEach((entry, index) => {
      const e = typeof entry === 'string' ? { name: entry } : entry;
      if (!e || e.enabled === false) return;
      const def = registry.get(e.name);
      if (!def) { console.warn(`Unknown terrain feature "${e.name}" (ignored)`); return; }
      const params = Object.assign({}, def.params, e);
      delete params.name;
      delete params.enabled;
      const rng = WS.core.rng.create((spec.noiseSeed ^ WS.core.rng.hashString(`${e.name}#${index}`)) >>> 0);
      const slots = [];
      for (let k = 0; k < (def.channels || 0); k++) slots.push(params.channels ? params.channels[k] : channel++ % 4);
      if (channel > 4) console.warn(`Terrain feature "${e.name}": custom channels exhausted, sharing with an earlier feature`);
      out.push({
        def, name: e.name, index: out.length, params, rng, slots,
        prefix: `f${out.length}_${e.name.replace(/[^A-Za-z0-9]/g, '')}_`,
        seed: rng.fork('seed').int(1, 0x7fffffff),
      });
    });
    return out;
  };

  const DISPATCH = {
    elevation: { sig: 'void featuresElevation(inout Terrain t, Geo g)', args: 't, g' },
    surface: { sig: 'void featuresSurface(inout Surface s, SurfCtx c)', args: 's, c' },
    clouds: { sig: 'void featuresClouds(inout CloudOut o, CloudCtx c)', args: 'o, c' },
  };

  /** GLSL for one stage: every instance's code (prefix substituted) plus a dispatcher calling them in order. */
  T.composeFeatures = function (instances, stage) {
    let code = '', calls = '';
    for (const f of instances) {
      const body = f.def[stage];
      if (!body) continue;
      // $C0..$C3 -> allocated custom channel indices; any other $ -> the instance prefix
      const sub = (s) => s.replace(/\$C([0-3])/g, (m, k) => String(f.slots[+k] ?? +k)).replace(/\$/g, f.prefix);
      code += `\n// ---- feature "${f.name}" (${stage})\nuniform uint ${f.prefix}seed;\n${sub(f.def.glsl || '')}\n${sub(body)}\n`;
      calls += `  ${f.prefix}${stage}(${DISPATCH[stage].args});\n`;
    }
    return `${code}\n${DISPATCH[stage].sig} {\n${calls}}\n`;
  };

  /** Uniform values for every instance that has code for `stage`. Textures returned by plugins are collected
   *  in `owned` so the baker can dispose them. */
  T.featureUniforms = function (instances, spec, stage, bake, owned) {
    const out = {};
    for (const f of instances) {
      if (!f.def[stage]) continue;
      out[`${f.prefix}seed`] = f.seed;
      if (!f.def.uniforms) continue;
      const values = f.def.uniforms(spec, f.rng.fork(`uniforms-${stage}`), f.params, Object.assign({ stage }, bake)) || {};
      for (const k in values) {
        const v = values[k];
        if (owned && v && v.isTexture && !f.def.keepTextures) owned.push(v);
        out[f.prefix + k] = v;
      }
    }
    return out;
  };

  // ------------------------------------------------------------------------------------------------ GLSL API
  const G = WS.glsl;

  // Geometry helpers available in every bake shader (and to plugins).
  G['terra-helpers'] = `
#include "common"
#include "hash"
#include "noise"
// great-circle angle between unit vectors (robust for tiny angles)
float angleBetween(vec3 a, vec3 b) { return 2.0 * asin(clamp(length(a - b) * 0.5, 0.0, 1.0)); }
// angular distance from p to the great-circle arc a->b (arc shorter than PI)
float arcDistance(vec3 p, vec3 a, vec3 b) {
  vec3 n = cross(a, b); float l = length(n);
  if (l < 1e-6) return angleBetween(p, a);
  n /= l;
  if (dot(cross(a, p), n) > 0.0 && dot(cross(p, b), n) > 0.0) return asin(clamp(abs(dot(p, n)), 0.0, 1.0));
  return min(angleBetween(p, a), angleBetween(p, b));
}
// signed side and parameter of the closest point: returns (distance, t in 0..1, side)
vec3 arcInfo(vec3 p, vec3 a, vec3 b) {
  vec3 n = normalize(cross(a, b)); float side = dot(p, n);
  vec3 q = normalize(p - n * side);
  float len = angleBetween(a, b), ta = angleBetween(q, a), tb = angleBetween(q, b);
  float t = ta + tb > len * 1.001 ? (ta < tb ? 0.0 : 1.0) : ta / max(len, 1e-5);
  float d = (t <= 0.0) ? angleBetween(p, a) : (t >= 1.0 ? angleBetween(p, b) : asin(clamp(abs(side), 0.0, 1.0)));
  return vec3(d, t, side < 0.0 ? -1.0 : 1.0);
}
// tangent frame: east / north (stable everywhere, poles included)
void tangentFrame(vec3 p, out vec3 east, out vec3 north) {
  vec3 e = cross(vec3(0.0, 1.0, 0.0), p);
  if (dot(e, e) < 1e-6) e = cross(vec3(0.0, 0.0, 1.0), p);
  east = normalize(e); north = cross(p, east);
}
// antialiased coverage of a line of half-width w at distance d, footprint fp (radians)
float lineCoverage(float d, float w, float fp) {
  float cw = max(w, fp * 0.5);
  return saturate((cw - d) / max(fp, 1e-6) + 0.5) * min(1.0, w / cw);
}
// ---- cube-face parameterisation with area-balancing tangent warp, uv in [-1,1]
struct CubeUV { int face; vec2 uv; };
CubeUV cubeUV(vec3 p) {
  vec3 a = abs(p); int f; vec2 uv; float m;
  if (a.x >= a.y && a.x >= a.z) { f = p.x > 0.0 ? 0 : 1; m = a.x; uv = vec2(p.x > 0.0 ? -p.z : p.z, -p.y); }
  else if (a.y >= a.z) { f = p.y > 0.0 ? 2 : 3; m = a.y; uv = vec2(p.x, p.y > 0.0 ? p.z : -p.z); }
  else { f = p.z > 0.0 ? 4 : 5; m = a.z; uv = vec2(p.z > 0.0 ? p.x : -p.x, -p.y); }
  return CubeUV(f, atan(uv / m) * (4.0 / PI));
}
// square grid, n cells per cube-face edge. id = (face, i, j); f = position inside the cell (0..1);
// edge = distance to the nearest cell edge (radians); size = cell size (radians)
struct GridCell { ivec3 id; vec2 f; float edge; float size; };
GridCell cubeGrid(vec3 p, float n) {
  CubeUV c = cubeUV(p);
  vec2 q = clamp((c.uv * 0.5 + 0.5) * n, 0.0, n - 1e-4);
  vec2 i = floor(q), f = q - i;
  float size = 1.5707963 / n;
  vec2 e = min(f, 1.0 - f);
  return GridCell(ivec3(c.face, int(i.x), int(i.y)), f, min(e.x, e.y) * size, size);
}
// hexagonal grid on the cube faces; local = position relative to the hex centre (cell units, radius ~0.577)
struct HexCell { ivec3 id; vec2 local; float edge; float size; };
HexCell cubeHex(vec3 p, float n) {
  CubeUV c = cubeUV(p);
  vec2 q = (c.uv * 0.5 + 0.5) * n;
  const vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5, a = mod(q, r) - h, b = mod(q - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec2 centre = q - g;
  vec2 ag = abs(g);
  float edge = 0.5 - max(ag.x, dot(ag, vec2(0.5, 0.8660254)));
  float size = 1.5707963 / n;
  return HexCell(ivec3(c.face * 4096 + 7, int(floor(centre.x * 2.0 + 0.5)), int(floor(centre.y * 1.1547005 + 0.5))), g, max(edge, 0.0) * size, size);
}
// 3D Voronoi cells intersected with the sphere. border = distance to the cell border (radians),
// f1 = distance to the cell centre (radians), id = random [0,1), centre = unit direction of the cell centre
struct Voro { float border; float f1; float id; float id2; vec3 centre; };
Voro voronoiSphere(vec3 p, float freq, uint seed, float jitter) {
  vec3 x = p * freq, ip0 = floor(x), f = x - ip0; ivec3 ip = ivec3(ip0);
  ivec3 mg = ivec3(0); vec3 mr = vec3(0.0); float md = 64.0, md2 = 64.0; ivec3 mg2 = ivec3(0);
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 g = ivec3(i, j, k);
    vec3 r = vec3(g) + 0.5 + (hash3(ip + g, seed) - 0.5) * jitter - f;
    float d = dot(r, r);
    if (d < md) { md2 = md; mg2 = mg; md = d; mr = r; mg = g; } else if (d < md2) { md2 = d; mg2 = g; }
  }
  float bd = 64.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 g = mg + ivec3(i, j, k);
    vec3 r = vec3(g) + 0.5 + (hash3(ip + g, seed) - 0.5) * jitter - f;
    vec3 d = r - mr;
    if (dot(d, d) > 1e-5) bd = min(bd, dot(0.5 * (mr + r), normalize(d)));
  }
  vec3 cc = (x + mr) / freq;
  return Voro(max(bd, 0.0) / freq, sqrt(md) / freq, hash1(ip + mg, seed), hash1(ip + mg2, seed), normalize(cc));
}
`;

  // The terrain state written by the elevation pass and read back (from textures) by the surface pass.
  G['terra-terrain'] = `
struct Terrain {
  float h;        // elevation in terrain units (1 unit ~ 8 km), 0 = sea level
  float mountain; // rocky relief: bare rock, scree, jagged snow          (stored 0..1)
  float volcanic; // young volcanic rock: basalt flows, ash               (0..1)
  float ejecta;   // fresh crater ejecta and bright rays                  (0..1)
  float plains;   // smooth flooded plains: maria, lava / sediment fill   (0..1)
  float sand;     // sand sheet / dune field cover                        (0..1)
  float dune;     // dune crest(1) / interdune(0) phase where sand>0      (0..1)
  float strata;   // exposed layered rock: canyon walls, mesas            (0..1)
  float ice;      // ice cover: sea ice, glaciers, frost                  (0..1)
  float heat;     // incandescence: 0 cold .. 1 white-hot lava            (0..1)
  float water;    // inland open liquid (rivers, lakes) coverage          (0..1)
  float depth;    // inland water depth, units / 0.2                      (0..1)
  float salt;     // evaporite crust                                      (0..1)
  float reef;     // coral reef / carbonate shoal                         (0..1)
  float lineae;   // fracture / ridge staining on ice shells              (0..1)
  float ridge;    // erosion structure: 0 gully floor .. 1 ridge crest    (0..1, 0.5 = flat)
  float canyon;   // inside a canyon / dry channel                        (0..1)
  vec4 custom;    // free for plugins                                     (0..1 each)
};
`;

  G['terra-geo'] = `
#include "terra-terrain"
// Context of one point for the elevation stage.
struct Geo {
  vec3 p;             // unit direction (object space)
  vec3 q;             // large-scale domain-warped direction (irregular region shapes)
  float lat;          // p.y = sine of latitude
  float footprint;    // radians per texel: fade detail finer than ~2 footprints
  int stage;          // 0 = coarse base pass (input of hydrology), 1 = final pass
  // tectonics (CPU plate model; neutral values when disabled)
  float crust;        // signed angular distance to the continental margin, radians (+ = continent)
  float convergent;   // angular distance to the nearest convergent boundary
  float convSide;     // -1 subducting side .. +1 overriding side
  float convRate;     // 0..1
  float collision;    // 0..1 continent-continent collision
  float divergent;    // distance to the nearest spreading ridge / rift
  float divRate;      // 0..1
  float transformD;   // distance to the nearest transform fault
  float plate;        // random id of the plate (0..1)
  float orogen;       // distance to the nearest old (eroded) mountain belt
  float seaAge;       // 0 young ocean floor (ridge) .. 1 old
  // climate and drainage (final stage only; stage 0 holds a latitude estimate)
  float temperature;  // deg C
  float moisture;     // 0..1
  float flow;         // 0..1 river discharge
  float playa;        // 0..1 closed basin in dry climate
  vec4 river;         // river raster: x channel, y valley proximity, z discharge, w floodplain
  float hBase;        // coarse (hydrology) elevation after erosion, relative to sea level
  vec3 slope;         // gradient of the coarse elevation (tangent, units per radian)
  vec3 wind;          // prevailing surface wind (unit tangent)
  float seaLevel;     // elevation offset subtracted in the final stage (0 in stage 0)
};
`;

  G['terra-surf'] = `
#include "terra-terrain"
// Context of one point for the surface (material) stage.
struct SurfCtx {
  vec3 p;             // unit direction (object space)
  float lat;          // p.y
  float footprint;    // radians per texel
  float h;            // final visible elevation (units; ocean floor < 0)
  float hSmooth;      // coarse elevation (hydrology resolution)
  vec3 grad;          // surface gradient, units per radian (tangent)
  float slope;        // geometric slope: tan(angle) including heightScale
  float curv;         // curvature: + concave (valley), - convex (ridge), roughly -1..1
  float aspect;       // -1 slope faces the equator .. +1 faces the pole
  bool ocean;         // mostly covered by the ocean (shoreline texels are blended after the land code)
  float temperature;  // deg C at this altitude
  float moisture;     // 0..1
  float flow;         // 0..1 river discharge
  float playa;        // 0..1 dry closed basin
  vec4 river;         // river raster (x channel, y valley, z discharge, w floodplain)
  vec2 civ;           // x urban density, y road / corridor density
  float coast;        // 0..1 proximity to an ocean shore (coarse)
  vec3 wind;          // prevailing wind (unit tangent)
  Terrain t;          // masks from the elevation stage (t.h = h)
};
// Output of the surface stage (linear colours).
struct Surface {
  vec3 albedo;
  float roughness;
  float water;        // open liquid 0..1 (ocean, lakes, rivers)
  float ice;          // ice / snow 0..1
  float metal;        // metalness
  float mask;         // material.a: land = vegetation/biota cover; ocean = turbidity; inland water = depth
  vec3 emissive;      // linear radiance, day and night
  vec3 lights;        // night-only light (linear; stored sRGB)
  float lightPhase;   // animation phase id 0..1
};
`;

  G['terra-cloud'] = `
struct CloudCtx {
  vec3 p;             // unit direction
  vec3 q;             // advected (flow-warped) direction used for cloud textures
  float lat;
  float footprint;
  float h;            // coarse surface elevation (relative to sea level)
  float land;         // 0 ocean .. 1 land
  float temperature, moisture;
};
struct CloudOut { float low; float high; float storm; float top; };
`;

  // ------------------------------------------------------------------------------------------- example plugin
  // "crystals": clusters of giant tilted prisms growing on dry ground.  Demonstrates parameters, per-instance
  // seeds, custom mask channels, both bake hooks and night lights.  Several instances may be combined.
  T.feature('crystals', {
    description: 'Clusters of giant faceted crystals (translucent, glossy, optionally glowing).',
    channels: 2,                                  // $C0 = prism coverage, $C1 = prism id
    params: { density: 0.45, scale: 70, height: 0.07, glow: 0.0, colorA: null, colorB: null },
    uniforms(spec, rng, p) {
      const hex = WS.core.color.hex;
      return {
        density: p.density, scale: p.scale, height: p.height, glow: p.glow,
        colorA: p.colorA || hex('#7fb8e8'), colorB: p.colorB || hex('#d9b8ff'),
        offset: rng.unitVector(),
      };
    },
    glsl: `
uniform float $density, $scale, $height, $glow;
uniform vec3 $colorA, $colorB, $offset;
// cluster mask shared by both stages (cheap enough to recompute)
float $cluster(vec3 p) {
  return smoothstep(0.62 - $density, 0.72 - $density * 0.6, fbm(p * 5.0 + $offset * 3.0, 4, 0.55, $seed) + 0.16);
}
`,
    elevation: `
void $elevation(inout Terrain t, Geo g) {
  float cl = $cluster(g.q);
  if (cl <= 0.0 || t.h < 0.0 || t.water > 0.5) return;
  float best = 0.0, id = 0.0, cover = 0.0;
  for (int o = 0; o < 2; o++) {                 // two sizes of prisms
    float f = $scale * (o == 0 ? 1.0 : 2.7);
    float fade = 1.0 - smoothstep(0.25, 0.6, g.footprint * f);   // band limit: no sub-texel prisms
    if (fade <= 0.0) continue;
    Voro v = voronoiSphere(g.p, f, $seed + uint(o) * 71u, 0.95);
    float r = (0.28 + 0.2 * v.id2) / f;          // prism radius (radians)
    if (v.id > 0.25 + 0.65 * cl) continue;
    vec3 e, n; tangentFrame(v.centre, e, n);
    vec2 q = vec2(dot(g.p - v.centre, e), dot(g.p - v.centre, n));
    float a = atan(q.y, q.x) + v.id2 * 6.28318;
    float hexR = length(q) * cos(mod(a, 1.04719755) - 0.5235988) / 0.866;   // hexagonal cross-section
    float s = 1.0 - smoothstep(r * 0.78, r, hexR);
    float tip = 1.0 - saturate(hexR / r) * 0.55 + dot(q, vec2(cos(v.id * 40.0), sin(v.id * 40.0))) / r * 0.18;
    float hh = s * tip * $height * (o == 0 ? 1.0 : 0.45) * (0.4 + v.id) * fade;
    if (hh > best) { best = hh; id = v.id; cover = s * (0.55 + 0.45 * tip); }
  }
  t.h += best * cl;
  t.custom[$C0] = max(t.custom[$C0], cover * cl);
  if (cover > 0.0) t.custom[$C1] = id;
}
`,
    surface: `
void $surface(inout Surface s, SurfCtx c) {
  if (c.ocean) return;
  float halo = $cluster(c.p), k = c.t.custom[$C0];
  vec3 tint = mix($colorA, $colorB, fract(c.t.custom[$C1] * 3.7));
  // mineral staining around the clusters, then the prisms themselves
  s.albedo = mix(s.albedo, mix(s.albedo, $colorA * 0.35, 0.5), halo * 0.6 * (1.0 - k));
  if (k <= 0.02) return;
  float facet = 0.7 + 0.45 * gnoise(c.p * 700.0, $seed) + 0.25 * (k - 0.6);
  float w = smoothstep(0.02, 0.35, k);
  s.albedo = mix(s.albedo, tint * facet, w);
  s.roughness = mix(s.roughness, 0.12, w);
  s.metal = mix(s.metal, 0.35, w);
  s.ice *= 1.0 - w; s.water *= 1.0 - w; s.mask *= 1.0 - w;
  s.lights += tint * $glow * k * k;
  s.lightPhase = mix(s.lightPhase, fract(c.t.custom[$C1] * 7.1), step(0.5, k) * step(0.001, $glow));
}
`,
  });
})();
