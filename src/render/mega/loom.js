// Noetic Loom (family 'loom') — a neural-computing megastructure: nested gimbal rings turning around a
// luminous volumetric brain, thousands of mind-pods, dendrites carrying thought-pulses into the core.
// Also publishes WS.render.megaKit (multisampled target, ribbon/sprite helpers) shared with dyson.js.
//
// Frame: [MSAA] backdrop world + hard-surface geometry -> resolve -> reduced-res volume (brain + light shafts)
//        -> composite onto the engine target (writes depth) -> additive connectome, synapses, dendrites, beams.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m3, m4, clamp, lerp } = WS.core.math;
  const GEO = WS.core.geometry;
  const C = WS.core.color;
  const TAU = Math.PI * 2;

  /* ================================================================== shared kit */
  const Kit = (WS.render.megaKit = {});

  /** Multisampled RGBA16F + depth target that resolves into sampleable textures. */
  Kit.MSTarget = class {
    constructor(glu) { this.glu = glu; this.r = null; this.width = 0; this.height = 0; }
    /** (re)allocate when the size or sample count changes */
    ensure(width, height, wanted = 4) {
      if (this.r && this.width === width && this.height === height && this.wanted === wanted) return this;
      this.dispose();
      this.wanted = wanted;
      const glu = this.glu, gl = glu.gl;
      const most = (format) => gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)?.[0] || 0;
      const samples = Math.min(wanted, most(gl.RGBA16F), most(gl.DEPTH_COMPONENT24));
      const storage = (format) => {
        const rb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
        return rb;
      };
      const msColor = storage(gl.RGBA16F), msDepth = storage(gl.DEPTH_COMPONENT24);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      const msFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msColor);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msDepth);
      const okA = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      const color = glu.texture2D({ width, height, format: 'rgba16f' });
      const depth = glu.texture2D({ width, height, format: 'depth24' });
      const resFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, resFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color.handle, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth.handle, 0);
      const okB = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.r = { msColor, msDepth, msFbo, color, depth, resFbo, samples };
      this.width = width; this.height = height;
      if (!okA || !okB) throw new Error('Multisampled framebuffer is incomplete');
      return this;
    }
    /** bind and clear (rgba = clear colour) */
    begin(rgba) {
      const gl = this.glu.gl;
      this.glu.resetState();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.r.msFbo);
      gl.viewport(0, 0, this.width, this.height);
      gl.clearColor(rgba[0], rgba[1], rgba[2], rgba[3]);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
    resolve() {
      const gl = this.glu.gl, w = this.width, h = this.height;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.r.msFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.r.resFbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    get color() { return this.r.color; }
    get depth() { return this.r.depth; }
    dispose() {
      const r = this.r;
      if (!r) return;
      const gl = this.glu.gl;
      gl.deleteFramebuffer(r.msFbo); gl.deleteFramebuffer(r.resFbo);
      gl.deleteRenderbuffer(r.msColor); gl.deleteRenderbuffer(r.msDepth);
      r.color.dispose(); r.depth.dispose();
      this.r = null; this.width = this.height = 0;
    }
  };

  const withDivisor = (list) => list.map((a) => ({ divisor: 1, ...a }));
  /** camera-facing ribbon template: attribute 0 = (s 0..1, side -1..1); instance attributes from loc 1 */
  Kit.ribbon = (glu, segments, attributes) => {
    const data = new Float32Array((segments + 1) * 4);
    for (let i = 0; i <= segments; i++) data.set([i / segments, -1, i / segments, 1], i * 4);
    return glu.mesh({ attributes: [{ loc: 0, data, size: 2 }, ...withDivisor(attributes)], mode: glu.gl.TRIANGLE_STRIP });
  };
  /** unit quad [-1,1]^2 as a strip; instance attributes from loc 1 */
  Kit.quad = (glu, attributes) => glu.mesh({
    attributes: [{ loc: 0, data: new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), size: 2 }, ...withDivisor(attributes)],
    mode: glu.gl.TRIANGLE_STRIP,
  });
  /** collects vec4 instance records; .attrs(firstLoc) yields mesh attribute descriptors */
  Kit.records = (nVec4) => {
    const data = Array.from({ length: nVec4 }, () => []);
    return {
      count: 0,
      push(...vecs) { for (let k = 0; k < nVec4; k++) data[k].push(...vecs[k]); this.count++; },
      attrs(first = 4) { return data.map((d, k) => ({ loc: first + k, data: new Float32Array(d), size: 4 })); },
    };
  };
  /** colour that may arrive as a linear array or a '#rrggbb' string from UI colour pickers */
  Kit.colour = (v, fallback = [1, 1, 1]) => (Array.isArray(v) ? v : typeof v === 'string' ? C.hex(v) : fallback);

  WS.glsl.megab = `
#include "frame"
#include "common"
#include "hash"
// camera-facing ribbon: move point P sideways, never thinner than minPx pixels (cov = energy compensation)
vec3 ribbonPoint(vec3 P, vec3 T, float side, float halfW, float minPx, out float cov) {
  vec3 toCam = uCamPos - P;
  float zv = max(dot(-toCam, uCamForward), 1e-3);
  float w = max(halfW, minPx * zv * pixelAngle());
  cov = halfW / w;
  vec3 s = cross(normalize(T + vec3(1e-6)), normalize(toCam));
  float l = length(s);
  s = l > 1e-4 ? s / l : uCamUp;
  return P + s * (side * w);
}
vec3 spritePoint(vec3 P, vec2 corner, float radius, float minPx, out float cov) {
  float zv = max(dot(P - uCamPos, uCamForward), 1e-3);
  float r = max(radius, minPx * zv * pixelAngle());
  cov = (radius * radius) / (r * r);
  return P + (uCamRight * corner.x + uCamUp * corner.y) * r;
}
float sceneDistance(float depth, vec3 rd, vec2 nearFar) {
  if (depth >= 0.9999999) return 1e9;
  float z = depth * 2.0 - 1.0;
  float viewZ = 2.0 * nearFar.x * nearFar.y / (nearFar.y + nearFar.x - z * (nearFar.y - nearFar.x));
  return viewZ / max(dot(rd, uCamForward), 0.05);
}
float viewDepth(float depth, vec2 nearFar) {
  float z = depth * 2.0 - 1.0;
  return 2.0 * nearFar.x * nearFar.y / (nearFar.y + nearFar.x - z * (nearFar.y - nearFar.x));
}
`;

  /* ================================================================== loom: constants */
  const MAX_RINGS = 5;
  const RING_SPEED = [0.034, -0.047, 0.062, -0.081, 0.104];
  const RING_PHASE = [0.52, 1.12, 0.78, -0.9, 0.6];
  const RING_SIZE = [[0.062, 0.13], [0.054, 0.108], [0.047, 0.092], [0.041, 0.079], [0.036, 0.066]]; // radial, axial half sizes
  /** variant-scaled ring cross-section: radial half-size, axial half-size */
  function ringSize(L, k) {
    const base = RING_SIZE[Math.min(k, RING_SIZE.length - 1)];
    const g = (L && L.rings) || {};
    const t = Math.max(0.2, g.thickness ?? 1), asp = Math.max(0.3, g.aspect ?? 1);
    return [base[0] * t, base[1] * t * asp];
  }
  const WAVES = 4;

  /** pivot angles (ring-local) of the axis ring k turns about: even rings hinge on Y, odd on X */
  const axisAngles = (k) => (k % 2 === 0 ? [Math.PI / 2, -Math.PI / 2] : [0, Math.PI]);

  function structureFrame(L) { return m3.mul(m3.rotZ(L.tilt[1]), m3.rotX(L.tilt[0])); }
  function ringFrames(L, t) {
    let M = structureFrame(L);
    const out = [];
    for (let k = 0; k < L.rings.count; k++) {
      const a = (L.rings.phases[k] ?? RING_PHASE[k]) + RING_SPEED[k] * L.rings.speed * t;
      M = m3.mul(M, k % 2 === 0 ? m3.rotY(a) : m3.rotX(a));
      out.push(M);
    }
    return out;
  }
  function coreFrame(L, t) {
    return m3.mul(m3.mul(structureFrame(L), m3.rotY(L.coreYaw + t * 0.028)), m3.rotX(0.06 * Math.sin(t * 0.021)));
  }

  /* ================================================================== brain shape (JS mirrors GLSL) */
  const smin = (a, b, k) => { const h = clamp(0.5 + (0.5 * (b - a)) / k); return lerp(b, a, h) - k * h * (1 - h); };
  const smax = (a, b, k) => -smin(-a, -b, k);
  function ellip(x, y, z, a, b, c) {
    const k0 = Math.hypot(x / a, y / b, z / c), k1 = Math.hypot(x / (a * a), y / (b * b), z / (c * c));
    return (k0 * (k0 - 1)) / (k1 || 1e-6);
  }
  function brainSDF(x, y, z) {
    const ax = Math.abs(x);
    let h = ellip(ax - 0.27, y - 0.06, z - 0.02, 0.42, 0.56, 0.8);
    h = smax(h, -(y + 0.36 + 0.1 * z), 0.12);
    h = smin(h, ellip(ax - 0.38, y + 0.2, z - 0.12, 0.27, 0.23, 0.45), 0.1);
    h = Math.max(h, -Math.max(ax - 0.028, -0.1 - y));
    const cereb = ellip(ax - 0.19, y + 0.43, z + 0.47, 0.3, 0.19, 0.27);
    const bx = x, by = y + 0.3, bz = z + 0.16, dx = 0, dy = -0.54, dz = -0.14;
    const k = clamp((bx * dx + by * dy + bz * dz) / (dx * dx + dy * dy + dz * dz));
    const stem = Math.hypot(bx - dx * k, by - dy * k, bz - dz * k) - 0.095;
    return Math.min(h, cereb, stem);
  }

  /* ================================================================== GLSL: brain volume bake */
  const BRAIN_BAKE_FS = `
#include "noise"
uniform float uSize, uSlice, uFold;
uniform uint uSeed;
out vec4 o;
float sdEllip(vec3 p, vec3 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-5); }
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
void main() {
  vec3 p = vec3(gl_FragCoord.xy / uSize * 2.0 - 1.0, uSlice);
  vec3 q = vec3(abs(p.x), p.yz);
  float h = sdEllip(q - vec3(0.27, 0.06, 0.02), vec3(0.42, 0.56, 0.80));
  h = smax(h, -(p.y + 0.36 + 0.1 * p.z), 0.12);
  h = smin(h, sdEllip(q - vec3(0.38, -0.2, 0.12), vec3(0.27, 0.23, 0.45)), 0.1);
  h = max(h, -max(q.x - 0.028, -0.1 - p.y));
  float cereb = sdEllip(q - vec3(0.19, -0.43, -0.47), vec3(0.30, 0.19, 0.27));
  float stem = sdCapsule(p, vec3(0.0, -0.3, -0.16), vec3(0.0, -0.84, -0.30), 0.095);
  // meandering folds: zero crossings of domain-warped noise (mirrored hemispheres differ slightly)
  vec3 w = p * (5.4 * uFold) + 0.85 * vec3(gnoise(p * (2.6 * uFold), uSeed + 1u), gnoise(p * (2.6 * uFold) + 7.7, uSeed + 2u), gnoise(p * (2.6 * uFold) + 3.1, uSeed + 3u));
  float n1 = gnoise(w, uSeed + 4u) + 0.36 * gnoise(w * (2.1 * uFold), uSeed + 5u);
  float sulcus = 1.0 - smoothstep(0.01, 0.16, abs(n1));
  float fine = 1.0 - smoothstep(0.0, 0.1, abs(gnoise(w * (2.7 * uFold) + 11.0, uSeed + 6u)));
  // the cerebellum has fine parallel folia instead
  float folia = pow(max(0.5 + 0.5 * sin(p.y * (105.0 * uFold) + 3.0 * gnoise(p * (6.0 * uFold), uSeed + 7u)), 0.0), 6.0);
  bool isCereb = cereb < h && cereb < stem;
  float d = min(min(h, cereb), stem);
  float fold = isCereb ? folia * 0.7 : clamp(sulcus + 0.28 * fine * (1.0 - sulcus), 0.0, 1.0);
  float dF = d + (isCereb ? 0.016 * folia : 0.052 * sulcus + 0.008 * fine);
  // interior fibre tracts fanning out of a central root (corona radiata)
  float inside = (1.0 - smoothstep(-0.12, -0.035, d));
  float fib = 0.0;
  if (inside > 0.001) {
    vec3 c = p - vec3(sign(p.x) * 0.06, -0.2, -0.06);
    float r = length(c);
    vec3 dir = c / max(r, 1e-3);
    vec3 warp = vec3(gnoise(p * 5.0, uSeed + 8u), gnoise(p * 5.0 + 4.2, uSeed + 9u), gnoise(p * 5.0 + 9.4, uSeed + 10u));
    vec3 s = dir * 7.5 + warp * 0.9 + r * 0.7;
    float g1 = gnoise(s, uSeed + 11u), g2 = gnoise(s * 1.17 + 5.3, uSeed + 12u);
    fib = exp(-(g1 * g1 + g2 * g2) * 58.0) * inside * smoothstep(0.04, 0.22, r);
  }
  float region = clamp(0.5 + 0.85 * gnoise(p * 2.1, uSeed + 13u) + 0.35 * gnoise(p * 5.3, uSeed + 14u), 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.9, 0.99, length(p));
  // R: signed distance to the folded cortex (0.5 = surface, +-0.25 units), G: sulcus lines, B: fibres, A: region
  o = vec4(clamp(0.5 + mix(0.25, dF, edge) * 2.0, 0.0, 1.0), fold, fib * edge, region);
}`;

  /* ================================================================== GLSL: shared lighting for hardware */
  WS.glsl.loom_light = `
#include "megab"
#include "pbr"
#define MAX_RINGS 5
uniform mat3 uRing[MAX_RINGS];
uniform vec4 uRingDim[MAX_RINGS];   // radius, radial half, axial half, track spin angle
uniform int uRingCount;
uniform vec3 uCoreColA, uCoreColB, uCoreAxis;
uniform float uCorePower, uCoreRadius;
uniform vec3 uPlanetDir, uPlanetLight;
uniform float uPlanetCos;
uniform vec3 uFill;
// visibility of a light along L from p, blocked by the ring bands (each ring: flat annulus with some depth)
float ringShadow(vec3 p, vec3 L, float maxT, float srcAng, int self) {
  float vis = 1.0;
  for (int k = 0; k < MAX_RINGS; k++) {
    if (k >= uRingCount) break;
    if (k == self) continue;
    vec3 n = uRing[k][2];
    float dn = dot(L, n);
    if (abs(dn) < 1e-3) continue;
    float t = -dot(p, n) / dn;
    if (t < 0.02 || t > maxT) continue;
    vec3 q = p + L * t;
    float rr = length(q);
    float slant = min(abs(dot(L, q) / max(rr, 1e-3) / dn), 2.5);
    float hw = uRingDim[k].y + uRingDim[k].z * slant;
    float d = abs(rr - uRingDim[k].x) - hw;
    float pen = t * srcAng + 0.004;
    float occ = (1.0 - smoothstep(-pen, pen, d)) * min(1.0, 2.2 * hw / pen);
    vis *= 1.0 - 0.93 * occ;
  }
  return vis;
}
vec3 coreTint(vec3 dirFromCore) { return mix(uCoreColA, uCoreColB, smoothstep(-0.6, 0.6, dot(dirFromCore, uCoreAxis))); }
// radiance reflected / seen in direction R by a mirror at p (core glow, backdrop world, faint sky)
vec3 envRadiance(vec3 p, vec3 R, float rough) {
  vec3 toC = -normalize(p);
  float cs = dot(R, toC), dist = length(p);
  float ang = min(0.98, uCoreRadius / dist);
  float lobe = smoothstep(cos(asin(ang)) - 0.05 - rough * 0.5, 1.0, cs);
  vec3 env = coreTint(-toC) * uCorePower * 0.32 * lobe;
  env += uPlanetLight * 2.2 * smoothstep(uPlanetCos - 0.02 - rough * 0.3, uPlanetCos + 0.02, dot(R, uPlanetDir));
  env += uFill * 1.5 + vec3(0.004, 0.005, 0.008);
  return env;
}
vec3 shadeHull(vec3 p, vec3 N, vec3 V, vec3 albedo, float rough, float metal, float ao, int self) {
  vec3 col = vec3(0.0);
  // key light from the star
  if (dot(N, uSunDir) > 0.0) {
    float vis = ringShadow(p, uSunDir, 1e3, 0.006, self);
    float tc = -dot(p, uSunDir);
    if (tc > 0.0) vis *= mix(1.0, 0.3, (1.0 - smoothstep(uCoreRadius * 0.6, uCoreRadius * 1.05, length(p + uSunDir * tc))));
    if (vis > 0.003) col += brdf(N, V, uSunDir, albedo, rough, metal, uSunColor) * vis;
  }
  // the neural core: a large soft source at the centre, shadowed by inner rings
  float dist = length(p);
  vec3 L = -p / dist;
  float wrapL = saturate((dot(N, L) + 0.3) / 1.3);
  if (wrapL > 0.0) {
    float irr = uCorePower * pow(uCoreRadius / max(dist, uCoreRadius), 1.6);
    vec3 lc = coreTint(p / dist) * irr;
    float vis = ringShadow(p, L, dist - uCoreRadius * 0.6, uCoreRadius * 0.45 / dist, self);
    col += albedo * (1.0 - metal * 0.85) * lc * wrapL * vis;
    if (dot(N, L) > 0.0) {
      vec3 H = normalize(V + L); float NoH = saturate(dot(N, H)), NoV = max(dot(N, V), 1e-4), NoL = dot(N, L);
      float a = max(rough * rough, 0.09);
      vec3 f0 = mix(vec3(0.04), albedo, metal);
      col += D_GGX(NoH, a) * V_SmithGGX(NoV, NoL, a) * F_Schlick(saturate(dot(V, H)), f0) * PI * NoL * lc * vis;
    }
  }
  // planet shine + environment reflection
  col += albedo * uPlanetLight * saturate(dot(N, uPlanetDir) * 0.8 + 0.2) * ao;
  vec3 R = reflect(-V, N);
  vec3 f0e = mix(vec3(0.04), albedo, metal);
  vec3 F = f0e + (max(vec3(1.0 - rough), f0e) - f0e) * pow5(1.0 - max(dot(N, V), 0.0));
  col += envRadiance(p, R, rough) * F * (1.0 - 0.6 * rough) * ao;
  col += albedo * uFill * ao * (0.7 + 0.6 * saturate(dot(N, uCamUp) * 0.5 + 0.5)) * 1.6;
  float rim = pow5(1.0 - max(dot(N, V), 0.0));
  col += (coreTint(N) * 0.014 + uPlanetLight * 0.5) * rim * ao;
  return col;
}
// box-filtered coverage of a band |x| < h with filter width f
float boxCov(float x, float h, float f) { return clamp((h - abs(x)) / max(f, 1e-6) + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / max(f, 1e-6) + 0.001); }
`;

  /* ================================================================== GLSL: ring hull */
  const HULL_VS = `
#include "megab"
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aExtra;
uniform mat3 uModel;
out vec3 vWorld, vNormal;
out vec2 vUv;
out vec4 vExtra;
void main() {
  vec3 w = uModel * aPos;
  vWorld = w; vNormal = uModel * aNormal; vUv = aUv; vExtra = aExtra;
  gl_Position = uViewProj * vec4(w, 1.0);
}`;

  const HULL_FS = `
#include "loom_light"
#include "noise"
in vec3 vWorld, vNormal;
in vec2 vUv;
in vec4 vExtra;
uniform int uSelf;
uniform vec3 uHullDark, uHullLight, uGold, uWindow, uColSyn, uColAccent;
uniform float uLights, uActivity;
out vec4 o;

// hierarchical hull plating in (arc length, profile) space; returns seam coverage, fills panel id
float plating(vec2 uv, vec2 cell, float seamW, vec2 fw, out vec3 id, out vec2 nudge) {
  float row = floor(uv.y / cell.y);
  float off = float(hashU(uint(int(row) + 4096)) >> 20u) / 4096.0 * cell.x;
  float x = uv.x + off, col = floor(x / cell.x);
  vec2 local = vec2(x - col * cell.x, uv.y - row * cell.y);
  vec3 h = hash3(ivec3(int(col), int(row), uSelf), 77u);
  float w = cell.x;
  if (h.x > 0.42) { float s = cell.x * (0.28 + 0.44 * h.y); if (local.x > s) { local.x -= s; w = cell.x - s; h = hash3(ivec3(int(col), int(row), uSelf + 9), 91u); } else w = s; }
  id = h;
  float dx = min(local.x, w - local.x), dy = min(local.y, cell.y - local.y);
  nudge = vec2(local.x < w * 0.5 ? -1.0 : 1.0, local.y < cell.y * 0.5 ? -1.0 : 1.0) * vec2((1.0 - smoothstep(0.0, seamW * 4.0, dx)), (1.0 - smoothstep(0.0, seamW * 4.0, dy)));
  float cx = clamp((seamW - dx) / fw.x + 0.5, 0.0, 1.0) * min(1.0, 2.0 * seamW / fw.x);
  float cy = clamp((seamW - dy) / fw.y + 0.5, 0.0, 1.0) * min(1.0, 2.0 * seamW / fw.y);
  return max(cx, cy);
}

void main() {
  int mat = int(vExtra.x + 0.5);
  float modSeed = vExtra.y;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  vec2 uv = vUv;
  vec2 fw = max(fwidth(uv), vec2(1e-6));
  float lod = max(fw.x, fw.y);
  vec3 albedo = uHullDark * 1.15; float rough = 0.46, metal = 0.55, ao = 1.0;
  vec3 emit = vec3(0.0);
  float t = uTime;
  // frame tangent vectors for panel normal variation
  vec3 T1 = normalize(cross(N, abs(N.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), T2 = cross(N, T1);

  if (mat == 0 || mat == 8) {
    vec3 id; vec2 nudge;
    vec2 cell = mat == 8 ? vec2(0.05, 0.035) : vec2(0.088, 0.036);
    float seam = plating(uv, cell, 0.0011, fw, id, nudge);
    float fade = smoothstep(0.35, 0.9, max(fw.x / cell.x, fw.y / cell.y) * 2.0);
    vec3 idm = mix(id, vec3(0.5), fade);
    albedo = uHullDark * (0.85 + 0.9 * idm.y);
    if (id.z > 0.80) { albedo = mix(albedo, uHullLight * 0.55, 1.0 - fade * 0.6); rough = 0.55; metal = 0.25; }
    if (id.z > 0.952) { albedo = mix(albedo, uGold * 0.8, 1.0 - fade * 0.7); rough = 0.28; metal = 0.95; }
    // finer secondary plating and louvres
    vec3 id2; vec2 nudge2;
    float seam2 = plating(uv + 13.37, cell * 0.31, 0.00055, fw, id2, nudge2);
    float fade2 = smoothstep(0.3, 0.8, lod / (cell.y * 0.31));
    albedo *= 1.0 + (id2.x - 0.5) * 0.35 * (1.0 - fade2);
    if (id.x < 0.16) { float lou = boxCov(fract(uv.x / 0.0042) - 0.5, 0.18, fw.x / 0.0042); albedo *= mix(1.0, 0.45, mix(lou, 0.36, smoothstep(0.3, 0.9, fw.x / 0.0042))); }
    float groove = max(seam, seam2 * 0.55 * (1.0 - fade2));
    albedo *= 1.0 - 0.7 * groove; rough = mix(rough, 0.85, groove); ao = 1.0 - 0.45 * groove;
    rough = clamp(rough + (idm.x - 0.5) * 0.25, 0.18, 0.85);
    // each plate sits at a very slightly different angle, which breaks up the specular like real hulls
    N = normalize(N + (T1 * (idm.y - 0.5) + T2 * (idm.x - 0.5)) * 0.07 + (T1 * nudge.x + T2 * nudge.y) * 0.16 * (1.0 - fade));
    // habitation windows on the side faces of inhabited modules
    float edgeLen = vExtra.w, s = vExtra.z;
    bool sideFace = edgeLen > 0.05;
    if (sideFace && (modSeed > 0.42 || mat == 8)) {
      vec2 wc = vec2(0.0072, 0.0105);
      float rows = floor(edgeLen / wc.y);
      float margin = (edgeLen - rows * wc.y) * 0.5;
      float row = floor((s - margin) / wc.y), col = floor(uv.x / wc.x);
      if (row >= 0.0 && row < rows) {
        vec3 hw = hash3(ivec3(int(col), int(row), uSelf + int(modSeed * 97.0)), 5u);
        float deck = step(0.45, fract(float(int(row) * 7 + int(modSeed * 31.0)) * 0.381));
        float clusterOn = step(0.38, float(hashU(uint(int(floor(uv.x / 0.061)) * 131 + int(row))) >> 24u) / 255.0);
        float on = step(0.52, hw.x) * deck * clusterOn;
        float cx = boxCov(fract(uv.x / wc.x) - 0.5, 0.27, fw.x / wc.x), cy = boxCov(fract((s - margin) / wc.y) - 0.5, 0.2, fw.y / wc.y);
        float shape = cx * cy;
        float far = smoothstep(0.45, 1.1, max(fw.x / wc.x, fw.y / wc.y));
        float lit = mix(shape * on, 0.052 * deck, far);
        vec3 wcol = hw.y < 0.72 ? uWindow : (hw.y < 0.9 ? uColSyn : uColAccent);
        emit += wcol * lit * (1.2 + 2.4 * hw.z) * uLights;
        albedo = mix(albedo, vec3(0.02), mix(shape * deck, 0.1 * deck, far));
      }
    }
  } else if (mat == 1) {
    // channel floor: data conduits carrying pulses along the ring
    albedo = uHullDark * 0.55; rough = 0.35; metal = 0.7;
    float across = vExtra.z / max(vExtra.w, 1e-5) - 0.5;
    float lanes = 0.0;
    for (int i = 0; i < 3; i++) {
      float c = (float(i) - 1.0) * 0.34;
      float lane = boxCov((across - c) * vExtra.w, 0.00075, fw.y);
      float speed = (i == 1 ? -0.11 : 0.17) * (1.0 + 0.2 * float(uSelf));
      float pk = fract(uv.x * (i == 1 ? 1.35 : 2.1) - t * speed * 3.0 + float(i) * 0.31 + modSeed);
      float pulse = exp(-pow2((pk - 0.5) / 0.055));
      lanes += lane;
      emit += (i == 1 ? uColAccent : uColSyn) * lane * (0.22 + 4.5 * pulse * uActivity) * uLights;
    }
    float ribs = boxCov(fract(uv.x / 0.016) - 0.5, 0.08, fw.x / 0.016);
    albedo *= 1.0 - 0.5 * ribs * (1.0 - lanes);
    ao = 0.65;
  } else if (mat == 2) {
    // flange: running lights
    albedo = uHullLight * 0.35; rough = 0.4; metal = 0.6;
    float dash = boxCov(fract(uv.x / 0.024) - 0.5, 0.09, fw.x / 0.024) * boxCov(vExtra.z - vExtra.w * 0.5, 0.0016, fw.y);
    float far = smoothstep(0.4, 1.0, fw.x / 0.024);
    float chase = 0.6 + 0.4 * sin(uv.x * 9.0 - t * 2.2 + float(uSelf) * 2.0);
    emit += uWindow * mix(dash, 0.18 * boxCov(vExtra.z - vExtra.w * 0.5, 0.0016, fw.y), far) * 1.1 * chase * uLights;
  } else if (mat == 3) {
    albedo = uHullDark * 1.6; rough = 0.5; metal = 0.7; ao = 0.8;
  } else if (mat == 4) {
    // collars and mechanisms: ribbed dark metal
    albedo = uHullDark * 0.8; rough = 0.42; metal = 0.75;
    float rib = boxCov(fract(uv.y / 0.0075) - 0.5, 0.16, fw.y / 0.0075);
    albedo *= 1.0 - 0.55 * mix(rib, 0.32, smoothstep(0.3, 0.9, fw.y / 0.0075));
    ao = 0.8;
  } else if (mat == 5) {
    albedo = uGold * 0.75; rough = 0.3; metal = 0.95;
    float rib = boxCov(fract((uv.x + uv.y) / 0.012) - 0.5, 0.1, (fw.x + fw.y) / 0.012);
    albedo *= 1.0 - 0.35 * rib;
    N = normalize(N + (T1 * gnoise(vec3(uv * 90.0, 1.0), 3u) + T2 * gnoise(vec3(uv * 90.0, 4.0), 5u)) * 0.08 * (1.0 - smoothstep(0.003, 0.01, lod)));
  } else if (mat == 6) {
    // radiator panels: black tubes running hot, deep orange at the root fading outward
    albedo = vec3(0.01); rough = 0.85; metal = 0.05; ao = 0.6;
    float tube = boxCov(fract(uv.x / 0.0115) - 0.5, 0.1, fw.x / 0.0115);
    tube = mix(tube, 0.2, smoothstep(0.35, 0.9, fw.x / 0.0115));
    float x = vExtra.z / max(vExtra.w, 1e-4);
    float seg = boxCov(fract(uv.x / 0.062) - 0.5, 0.035, fw.x / 0.062);
    tube *= 1.0 - seg;
    float heat = exp(-x * 3.2) * (0.75 + 0.35 * gnoise(vec3(uv.x * 40.0, x * 5.0, modSeed * 9.0), 11u) * (1.0 - smoothstep(0.004, 0.02, lod))) * (1.0 - 0.8 * seg);
    float header = boxCov(x - 0.04, 0.025, fw.y / max(vExtra.w, 1e-4)) + 0.5 * boxCov(x - 0.5, 0.008, fw.y / max(vExtra.w, 1e-4));
    float frameLine = boxCov(x - 0.985, 0.012, fw.y / max(vExtra.w, 1e-4));
    // load-bearing spars across the vane stay readable from far away
    float spar = boxCov(fract(x * 4.0 + 0.5) - 0.5, 0.045, fw.y / max(vExtra.w, 1e-4) * 4.0) * step(0.1, x);
    emit += (mix(vec3(0.45, 0.025, 0.003), vec3(1.0, 0.2, 0.03), heat) * heat * (0.025 + 0.97 * tube) * 0.46 + vec3(1.0, 0.28, 0.05) * header * 0.3 * heat) * (1.0 - 0.85 * spar);
    albedo += uHullLight * (0.02 * (1.0 - tube) + 0.4 * frameLine + 0.2 * spar);
  } else if (mat == 7) {
    albedo = uHullDark * 0.5; rough = 0.3; metal = 0.6;
    float dash = boxCov(fract(uv.x / 0.018) - 0.5, 0.24, fw.x / 0.018);
    dash = mix(dash, 0.48, smoothstep(0.35, 0.9, fw.x / 0.018));
    float thin = boxCov(vExtra.z - vExtra.w * 0.5, vExtra.w * 0.18, fw.y);
    emit += mix(uColSyn, uColAccent, step(0.5, modSeed)) * dash * thin * 1.7 * (0.75 + 0.25 * sin(t * 2.0 + modSeed * 30.0)) * uLights;
  }
  // chamfer glint: crisp edges catch the light
  if (mat == 0 && vExtra.w > 0.0) {
    float de = min(vExtra.z, vExtra.w - vExtra.z);
    float edge = boxCov(de, 0.0009, fw.y);
    albedo = mix(albedo, uHullLight * 0.7, edge * 0.7); rough = mix(rough, 0.3, edge);
  }
  vec3 col = shadeHull(vWorld, N, V, albedo, rough, metal, ao, uSelf) + emit;
  o = vec4(col, 0.0);
}`;

  /* ================================================================== GLSL: greebles */
  const GREEBLE_VS = `
#include "megab"
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aExtra;
layout(location = 4) in vec4 i0;   // ring, angle, radial offset, axial offset
layout(location = 5) in vec4 i1;   // up (radial, axial), yaw, material
layout(location = 6) in vec4 i2;   // size xyz, seed
uniform mat3 uRing[5];
uniform vec4 uRingDim[5];
out vec3 vWorld, vNormal, vObj;
out vec4 vInfo;
void main() {
  int k = int(i0.x + 0.5);
  float a = i0.y, R = uRingDim[k].x;
  vec3 Nr = vec3(cos(a), sin(a), 0.0), Tg = vec3(-sin(a), cos(a), 0.0), Ax = vec3(0.0, 0.0, 1.0);
  vec3 up = Nr * i1.x + Ax * i1.y;
  vec3 sx = Tg, sz = cross(sx, up);
  float c = cos(i1.z), s = sin(i1.z);
  vec3 X = sx * c + sz * s, Z = sz * c - sx * s;
  vec3 sc = i2.xyz;
  vec3 local = Nr * (R + i0.z) + Ax * i0.w + X * (aPos.x * sc.x) + up * (aPos.y * sc.y) + Z * (aPos.z * sc.z);
  vec3 n = X * (aNormal.x / sc.x) + up * (aNormal.y / sc.y) + Z * (aNormal.z / sc.z);
  vec3 w = uRing[k] * local;
  vWorld = w; vNormal = uRing[k] * n; vObj = aPos; vInfo = vec4(i0.x, i1.w, i2.w, aExtra.x);
  gl_Position = uViewProj * vec4(w, 1.0);
  // drop instances far below pixel size
  float zv = dot(uRing[k] * (Nr * (R + i0.z) + Ax * i0.w) - uCamPos, uCamForward);
  if (max(sc.x, max(sc.y, sc.z)) < 0.45 * zv * pixelAngle()) gl_Position = vec4(0.0);
}`;

  const GREEBLE_FS = `
#include "loom_light"
in vec3 vWorld, vNormal, vObj;
in vec4 vInfo;
uniform vec3 uHullDark, uHullLight, uGold, uWindow, uColSyn;
uniform float uLights;
out vec4 o;
void main() {
  int ring = int(vInfo.x + 0.5), mat = int(vInfo.y + 0.5);
  float seed = vInfo.z, part = vInfo.w;
  vec3 N = normalize(vNormal), V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  vec3 albedo = uHullDark * (1.0 + 0.9 * seed); float rough = 0.5, metal = 0.55;
  vec3 emit = vec3(0.0);
  if (mat == 1) { albedo = uHullLight * (0.35 + 0.3 * seed); rough = 0.55; metal = 0.2; }
  else if (mat == 2) { albedo = uGold * 0.75; rough = 0.28; metal = 0.95; }
  else if (mat == 3) { albedo = vec3(0.015); rough = 0.3; metal = 0.6; }
  if (part > 0.5) emit = (seed > 0.5 ? uWindow : uColSyn) * 3.0 * uLights * (0.7 + 0.3 * sin(uTime * (1.0 + seed) + seed * 60.0));
  float ao = 0.55 + 0.45 * clamp(vObj.y + 0.15, 0.0, 1.0);
  o = vec4(shadeHull(vWorld, N, V, albedo, rough, metal, ao, ring) * mix(1.0, ao, 0.4) + emit, 0.0);
}`;

  /* ================================================================== GLSL: mind pods */
  const POD_VS = `
#include "megab"
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 3) in vec4 aExtra;
layout(location = 4) in vec4 j0;   // ring, angle, radial offset, axial offset
layout(location = 5) in vec4 j1;   // up (radial, axial), radius, height
layout(location = 6) in vec4 j2;   // rides track, state, phase, hue
uniform mat3 uRing[5];
uniform vec4 uRingDim[5];
out vec3 vWorld, vNormal, vObj;
out vec4 vPod;
out float vAngle;
void main() {
  int k = int(j0.x + 0.5);
  float a = j0.y + j2.x * uRingDim[k].w, R = uRingDim[k].x;
  vec3 Nr = vec3(cos(a), sin(a), 0.0), Tg = vec3(-sin(a), cos(a), 0.0), Ax = vec3(0.0, 0.0, 1.0);
  vec3 up = Nr * j1.x + Ax * j1.y;
  vec3 Z = cross(Tg, up);
  float rad = j1.z, h = j1.w;
  vec3 center = Nr * (R + j0.z) + Ax * j0.w;
  vec3 local = center + Tg * (aPos.x * rad) + up * (aPos.y * h) + Z * (aPos.z * rad);
  vec3 n = Tg * (aNormal.x / rad) + up * (aNormal.y / h) + Z * (aNormal.z / rad);
  vec3 w = uRing[k] * local;
  vWorld = w; vNormal = uRing[k] * n; vObj = aPos; vPod = vec4(j0.x, j2.y, j2.z, j2.w); vAngle = a;
  gl_Position = uViewProj * vec4(w, 1.0);
  float zv = dot(uRing[k] * center - uCamPos, uCamForward);
  if (rad < 0.3 * zv * pixelAngle() && aExtra.x < 1.5) gl_Position = vec4(0.0);
}`;

  WS.glsl.loom_pod = `
uniform vec3 uColSyn, uColAccent, uColCore, uBurn;
uniform float uLights, uActivity, uPulse;
// light of a mind: calm breathing, travelling waves of thought around each ring and sharp private spikes
vec3 mindLight(float ring, float state, float phase, float hue, float angle) {
  float t = uTime * uPulse;
  if (state > 2.5) return vec3(0.0);
  if (state > 1.5) { float fl = step(0.62, fract(sin(floor(t * 7.0 + phase * 91.0) * 12.9898) * 43758.5453)); return uBurn * (0.12 + 0.9 * fl); }
  float wave = pow(max(0.5 + 0.5 * cos(angle * 3.0 - t * (1.1 + 0.2 * ring) + ring * 2.1), 0.0), 14.0);
  float wave2 = pow(max(0.5 + 0.5 * cos(angle * 5.0 + t * 0.77 - ring * 1.3), 0.0), 24.0);
  float k = floor(t * 0.9 + phase * 17.0), age = fract(t * 0.9 + phase * 17.0);
  float spike = step(0.9 - 0.06 * uActivity, fract(sin((k + phase * 53.0) * 78.233) * 43758.5453)) * exp(-age * 5.0);
  vec3 base = state > 0.5 ? uColAccent : (hue < 0.7 ? uColSyn : (hue < 0.88 ? uColCore : uColAccent));
  float breathe = 0.75 + 0.25 * sin(t * (0.6 + hue) + phase * 40.0);
  float I = (state > 0.5 ? 0.45 : 0.7) * breathe + uActivity * (2.4 * wave + 1.6 * wave2 + 4.0 * spike);
  return base * I + vec3(1.0) * spike * 1.2 * uActivity;
}
`;

  const POD_FS = `
#include "loom_light"
#include "loom_pod"
in vec3 vWorld, vNormal, vObj;
in vec4 vPod;
in float vAngle;
uniform vec3 uHullDark, uHullLight, uGold;
out vec4 o;
void main() {
  vec3 N = normalize(vNormal), V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  int ring = int(vPod.x + 0.5);
  float state = vPod.y, phase = vPod.z, hue = vPod.w;
  vec3 light = mindLight(vPod.x, state, phase, hue, vAngle) * uLights;
  float part = vObj.y;      // 0 collar .. 1 body top .. 1.6 dome
  vec3 col;
  if (part > 1.02) {
    // glass dome: a dim organic shape floating inside, glass reflection on top
    float rr = length(vObj.xz);
    float fold = abs(sin(vObj.x * 8.0 + sin(vObj.z * 7.0 + phase * 31.0) * 2.0 + phase * 20.0) * sin(vObj.z * 9.0 + sin(vObj.x * 6.0) * 2.0 - phase * 13.0));
    float resolved = (1.0 - smoothstep(0.08, 0.35, length(fwidth(vObj.xz))));
    float organ = mix(0.7, 0.25 + 1.5 * pow(max(1.0 - fold, 0.0), 3.0), resolved);
    float body = (1.0 - smoothstep(0.2, 0.88, rr));
    float inner = mix(1.0, body * organ + 0.16 + 0.35 * exp(-rr * rr * 9.0), resolved);
    float glass = pow5(1.0 - max(dot(N, V), 0.0));
    col = shadeHull(vWorld, N, V, vec3(0.012), 0.07, 0.0, 1.0, ring) + light * inner * 1.1 + coreTint(N) * glass * 0.12;
  } else {
    bool collar = part < 0.2;
    vec3 albedo = collar ? uGold * 0.6 : (hue > 0.5 ? uHullLight * 0.5 : uHullDark * 1.6);
    float strip = (1.0 - smoothstep(0.02, 0.1, abs(part - 0.62))) * step(0.0, sin(atan(vObj.z, vObj.x + 1e-5) * 3.0));
    col = shadeHull(vWorld, N, V, albedo, collar ? 0.35 : 0.5, collar ? 0.9 : 0.35, 0.55 + 0.45 * part, ring) + light * (strip * 0.8 + 0.05 * (1.0 - part));
  }
  o = vec4(col, 0.0);
}`;

  /* ================================================================== GLSL: backdrop world */
  const PLANET_FS = `
#include "megab"
#include "noise"
#include "intersect"
uniform vec3 uPPos, uBands[5], uAtmo, uRingN;
uniform float uPR, uType, uHasRing;
uniform mat3 uPRot;
uniform uint uSeed;
out vec4 o;
vec3 ramp5(float x) {
  x = clamp(x, 0.0, 1.0) * 4.0; int i = int(min(floor(x), 3.0)); float f = smoothstep(0.0, 1.0, x - float(i));
  return mix(uBands[i], uBands[i + 1], f);
}
float ringDensity(float r) {   // r in planet radii
  if (r < 1.3 || r > 2.28) return 0.0;
  float a = 0.45 + 0.7 * gnoise(vec3(r * 19.0, 0.3, 0.7), uSeed + 41u) + 0.45 * gnoise(vec3(r * 63.0, 2.0, 1.0), uSeed + 43u) + 0.25 * gnoise(vec3(r * 170.0, 5.0, 1.0), uSeed + 45u);
  a *= smoothstep(1.3, 1.42, r) * (1.0 - smoothstep(2.18, 2.28, r)) * (1.0 - 0.96 * exp(-pow2((r - 1.88) / 0.022))) * (0.55 + 0.45 * smoothstep(1.45, 1.6, r));
  return clamp(a * 0.72, 0.0, 0.88);
}
void main() {
  vec3 rd = cameraRay(gl_FragCoord.xy), ro = uCamPos - uPPos;
  float b = dot(ro, rd); vec3 q = ro - b * rd; float bd = length(q);
  vec3 col = vec3(0.0); float cov = 0.0;
  float px = pixelAngle() * max(-b, 0.0);
  vec3 S = uSunDir;
  if (bd < uPR + px) {
    cov = clamp((uPR - bd) / px + 0.5, 0.0, 1.0);
    float h = sqrt(max(uPR * uPR - bd * bd, 0.0));
    vec3 n = normalize(q - rd * h);
    vec3 p = uPRot * n;
    float NoL = dot(n, S), NoV = max(dot(n, -rd), 0.0);
    float foot = px / uPR / max(NoV, 0.25);
    vec3 alb; vec3 night = vec3(0.0); float gloss = 0.0;
    if (uType < 0.5) {
      vec3 w = vec3(fbmAA(p * 2.2, 5, 0.55, uSeed, foot * 2.2), fbmAA(p * 2.2 + 5.0, 5, 0.55, uSeed + 3u, foot * 2.2), fbmAA(p * 2.2 + 9.0, 5, 0.55, uSeed + 5u, foot * 2.2));
      float lat = p.y + 0.09 * w.x + 0.025 * fbmAA(p * vec3(6.0, 18.0, 6.0) + w * 2.0, 5, 0.6, uSeed + 7u, foot * 12.0);
      float v = 0.5 + 0.5 * sin(lat * 11.0 + 2.0 * gnoise(vec3(lat * 4.0, 0.0, 1.0), uSeed + 11u));
      v = mix(v, 0.5 + 0.6 * gnoise(vec3(lat * 17.0, 1.0, 0.0), uSeed + 13u), 0.45);
      // eddies tearing at the band edges and fine zonal streaks
      float eddy = fbmAA(p * vec3(14.0, 30.0, 14.0) + w * 5.0, 4, 0.6, uSeed + 9u, foot * 24.0);
      float lat2 = lat + 0.022 * eddy;
      float streak = gnoise(vec3(lat2 * 52.0, 2.0, 0.0), uSeed + 15u) * (1.0 - smoothstep(0.006, 0.02, foot)) + 0.6 * gnoise(vec3(lat2 * 131.0, 5.0, 0.0), uSeed + 16u) * (1.0 - smoothstep(0.002, 0.008, foot));
      alb = ramp5(v + 0.12 * w.y + 0.16 * streak + 0.14 * eddy);
      for (int i = 0; i < 3; i++) {
        float a = float(i) * 2.2 + 0.8, y = -0.55 + 0.47 * float(i) + 0.08 * w.x;
        vec3 oc = normalize(vec3(cos(a) * sqrt(max(1.0 - y * y, 0.0)), y, sin(a) * sqrt(max(1.0 - y * y, 0.0))));
        float od = length((p - oc) * vec3(1.0, 2.2, 1.0)) + 0.02 * eddy;
        alb = mix(alb, uBands[3] * 1.05, (1.0 - smoothstep(0.035, 0.075, od)) * 0.75);
      }
      vec3 sc = normalize(vec3(0.55, -0.32, 0.77)); float sd = length((p - sc) * vec3(1.0, 2.1, 1.0));
      float storm = (1.0 - smoothstep(0.08, 0.2, sd + 0.04 * w.z));
      alb = mix(alb, mix(uBands[4], uBands[3], 0.35 + 0.65 * smoothstep(0.0, 0.2, sd)), storm * 0.85);
      alb = mix(alb, uBands[0] * 1.2, smoothstep(0.68, 0.96, abs(p.y)));
    } else {
      vec3 w = vec3(fbm(p * 1.7, 4, 0.55, uSeed + 1u), fbm(p * 1.7 + 4.0, 4, 0.55, uSeed + 2u), fbm(p * 1.7 + 8.0, 4, 0.55, uSeed + 3u));
      float c = fbmAA(p * 1.9 + w * 0.9, 7, 0.55, uSeed + 17u, foot * 1.9);
      if (uType < 1.5) {
        float land = smoothstep(0.02, 0.05, c);
        vec3 sea = mix(uBands[1], uBands[2], smoothstep(-0.07, 0.02, c));
        vec3 ground = mix(uBands[4], uBands[4] * 2.3 + vec3(0.05, 0.03, 0.0), smoothstep(0.08, 0.3, c));
        alb = mix(sea, ground, land);
        gloss = 1.0 - land;
        float city = step(0.74, gnoise(p * 90.0, uSeed + 23u) * 0.5 + 0.5 + 0.3 * gnoise(p * 14.0, uSeed + 29u)) * land * (1.0 - smoothstep(0.03, 0.1, c));
        night = vec3(1.0, 0.62, 0.28) * city * 0.35 * (1.0 - smoothstep(0.004, 0.02, foot));
      } else if (uType < 2.5) {
        alb = ramp5(0.45 + c * 1.3 + 0.2 * fbmAA(p * 7.0 + w, 4, 0.6, uSeed + 19u, foot * 7.0));
        float crater = 1.0 - smoothstep(0.0, 0.09, abs(worley(p * 6.0 + w * 0.3, uSeed + 31u, 1.0).x - 0.32));
        alb *= 1.0 - 0.18 * crater;
      } else {
        alb = ramp5(0.55 + c * 0.9);
        float cr = ridged(p * 3.4 + w * 1.4, 4, 0.55, uSeed + 37u);
        alb = mix(alb, uBands[0], smoothstep(0.55, 0.85, cr) * 0.65);
      }
      float cap = smoothstep(0.78, 0.86, abs(p.y) + 0.12 * w.x);
      alb = mix(alb, uType > 1.5 && uType < 2.5 ? uBands[3] * 1.2 : vec3(0.75, 0.8, 0.85), cap * (uType < 1.5 || uType > 2.5 ? 1.0 : 0.6));
      // swirling cloud decks
      vec3 cw = p + 0.28 * vec3(gnoise(p * 3.0, uSeed + 51u), gnoise(p * 3.0 + 3.0, uSeed + 53u), gnoise(p * 3.0 + 6.0, uSeed + 57u));
      float cl = fbmAA(cw * vec3(3.0, 5.2, 3.0), 6, 0.62, uSeed + 61u, foot * 5.0);
      float cloud = smoothstep(0.02, 0.32, cl) * (uType < 1.5 ? 0.92 : uType > 2.5 ? 0.5 : 0.18);
      alb = mix(alb, vec3(0.72, 0.74, 0.78), cloud);
      gloss *= 1.0 - cloud;
      night *= 1.0 - cloud;
    }
    float diff = smoothstep(-0.06, 0.22, NoL) * (0.25 + 0.75 * max(NoL, 0.0));
    float ringSh = 1.0;
    if (uHasRing > 0.5) {
      float dn = dot(S, uRingN);
      float tr = -dot(n * uPR, uRingN) / (abs(dn) < 1e-4 ? 1e-4 : dn);
      if (tr > 0.0) ringSh = 1.0 - 0.8 * ringDensity(length(n * uPR + S * tr) / uPR);
    }
    col = alb * uSunColor * diff * ringSh * 0.34;
    if (gloss > 0.0) { vec3 H = normalize(S - rd); col += uSunColor * pow(max(dot(n, H), 0.0), 180.0) * 1.4 * gloss * step(0.0, NoL); }
    float term = exp(-pow2(NoL / 0.11));
    col *= mix(vec3(1.0), vec3(1.15, 0.72, 0.45), term);
    float limb = pow(max(1.0 - NoV, 0.0), 2.6);
    col = mix(col, uAtmo * uSunColor * 0.36 * smoothstep(-0.2, 0.5, NoL), limb * 0.75);
    col += uAtmo * 0.045 * uSunColor * smoothstep(-0.15, 0.35, NoL) * pow(max(1.0 - NoV, 0.0), 1.3);
    col += night * (1.0 - smoothstep(-0.15, 0.05, NoL));
    col += alb * uAtmo * 0.0025;
    // ringshine: the lit ring plane softly fills the night hemisphere
    if (uHasRing > 0.5) col += alb * uBands[2] * uSunColor * 0.045 * (1.0 - smoothstep(-0.25, 0.25, NoL)) * (0.25 + 0.75 * abs(dot(n, uRingN)));
    col *= cov;
  }
  // atmospheric limb glow just outside the disc, brightest when the star is behind
  float hh = (bd - uPR) / uPR;
  if (hh > -0.003 && hh < 0.12 && b < 0.0) {
    vec3 m = q / max(bd, 1e-5);
    float lit = smoothstep(-0.35, 0.45, dot(m, S));
    float back = pow(max(dot(rd, S), 0.0), 6.0);
    float g = exp(-max(hh, 0.0) / 0.012) * 0.7 + exp(-max(hh, 0.0) / 0.04) * 0.16;
    col += uAtmo * uSunColor * g * lit * (0.36 + 1.9 * back) * (1.0 - cov * 0.8);
  }
  // planetary rings
  if (uHasRing > 0.5) {
    float dn = dot(rd, uRingN);
    if (abs(dn) > 1e-4) {
      float t = -dot(ro, uRingN) / dn;
      if (t > 0.0) {
        vec3 hp = ro + rd * t;
        float rr = length(hp) / uPR;
        float dens = ringDensity(rr);
        if (dens > 0.0) {
          dens = 1.0 - pow(1.0 - dens, 1.0 / max(abs(dn), 0.25) * 0.6);
          float sh = 1.0; float bs = dot(hp, S); float disc = bs * bs - (dot(hp, hp) - uPR * uPR);
          if (disc > 0.0 && -bs + sqrt(disc) > 0.0) sh = 0.06;
          float side = dot(S, uRingN) * dot(-rd, uRingN) > 0.0 ? 1.0 : 0.45;
          float fwd = 1.0 + 2.0 * pow(max(dot(rd, S), 0.0), 8.0);
          vec3 rc = mix(uBands[1], uBands[3], saturate(0.5 + 0.6 * gnoise(vec3(rr * 11.0, 3.0, 1.0), uSeed + 47u))) * uSunColor * 0.2 * sh * side * fwd * (0.35 + abs(dot(S, uRingN)));
          float tp = bd < uPR ? -b - sqrt(max(uPR * uPR - bd * bd, 0.0)) : 1e9;
          if (t < tp) { col = rc * dens + col * (1.0 - dens); cov = cov + dens * (1.0 - cov); }
          else { col += rc * dens * (1.0 - cov); cov = cov + dens * (1.0 - cov); }
        }
      }
    }
  }
  o = vec4(col, 1.0 - cov);
}`;

  /* ================================================================== GLSL: volume (brain + shafts) */
  const VOLUME_FS = `
#include "loom_light"
#include "intersect"
#include "noise"
precision highp sampler3D;
uniform uint uSeed;
uniform sampler2D uDepth;
uniform sampler3D uBrain;
uniform vec2 uNearFar, uVolToFull;
uniform mat3 uCoreInv;
uniform float uCoreScale, uCoreI, uActivity, uShafts, uVoxel, uPulse, uFold;
uniform vec4 uWaves[4];
uniform vec4 uWaveI;
uniform vec3 uColCore, uColSyn, uColAccent, uColFibre, uColHeart;
out vec4 o;
float waves(vec3 p) {
  float a = 0.0;
  for (int i = 0; i < 4; i++) {
    float d = length(p - uWaves[i].xyz) - uWaves[i].w;
    a += uWaveI[i] * (exp(-d * d / 0.0011) + 0.1 * exp(-max(-d, 0.0) / 0.07) * step(d, 0.0));
  }
  return a;
}
// energy-conserving line of half width w around the zero crossing of a noise field, filtered by footprint f
float zeroLine(float v, float w, float f) { float s = sqrt(w * w + f * f); return exp(-v * v / (s * s)) * w / s; }
// x: sulcus lines, y: capillaries (q in core space, px = pixel footprint in core units)
vec2 foldDetail(vec3 q, float px) {
  vec3 w = q * (5.4 * uFold) + 0.85 * vec3(gnoise(q * (2.6 * uFold), uSeed + 1u), gnoise(q * (2.6 * uFold) + 7.7, uSeed + 2u), gnoise(q * (2.6 * uFold) + 3.1, uSeed + 3u));
  float n1 = gnoise(w, uSeed + 4u) + 0.36 * gnoise(w * (2.1 * uFold), uSeed + 5u);
  float n2 = gnoise(w * (2.7 * uFold) + 11.0, uSeed + 6u);
  float n3 = gnoise(q * (31.0 * uFold) + w, uSeed + 15u);
  if (q.z < -0.2 && q.y < -0.27) n1 = sin(q.y * (105.0 * uFold) + 3.0 * gnoise(q * (6.0 * uFold), uSeed + 7u)) * 0.22;
  return vec2(zeroLine(n1, 0.045, px * 4.0), zeroLine(n2, 0.028, px * 10.0) + 0.6 * zeroLine(n3, 0.03, px * 22.0));
}
void main() {
  vec2 full = gl_FragCoord.xy * uVolToFull;
  vec3 ro = uCamPos, rd = cameraRay(full);
  float depth = texelFetch(uDepth, ivec2(full), 0).r;
  float tScene = sceneDistance(depth, rd, uNearFar);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588 * float(uAccum), vec2(0.06711056, 0.00583715))));
  vec3 L = vec3(0.0); float T = 1.0;
  // ---- neural core
  vec2 hit = raySphere(ro, rd, uCoreScale * 0.99);
  float t0 = max(hit.x, 0.0), t1 = min(hit.y, tScene);
  if (t1 > t0) {
    vec3 o0 = uCoreInv * ro / uCoreScale, d0 = uCoreInv * rd;
    float dt = (t1 - t0) / float(CORE_STEPS);
    float dc = dt / uCoreScale;
    float lod = max(0.0, log2(max(dt * 0.5, length(ro) * pixelAngle()) / uVoxel));
    float prevD = 0.2, prevT = t0;
    int layer = 0;
    for (int i = 0; i < CORE_STEPS; i++) {
      float t = t0 + (float(i) + jitter) * dt;
      vec3 p = o0 + d0 * (t / uCoreScale);
      vec4 s = textureLod(uBrain, p * 0.5 + 0.5, lod);
      float d = (s.r - 0.5) * 0.5;
      float r2 = dot(p, p);
      float tm = uTime * uPulse;
      // ---- crossing the cortex: shade it as a thin translucent folded membrane
      if (prevD > 0.0 && d <= 0.0 && i > 0 && layer < 3) {
        float th = mix(prevT, t, prevD / max(prevD - d, 1e-5));
        vec3 q = o0 + d0 * (th / uCoreScale);
        vec3 uvw = q * 0.5 + 0.5;
        float e = 1.3 / float(textureSize(uBrain, 0).x);
        vec2 k = vec2(1.0, -1.0);
        vec3 grad = k.xyy * textureLod(uBrain, uvw + k.xyy * e, 0.0).r + k.yyx * textureLod(uBrain, uvw + k.yyx * e, 0.0).r +
                    k.yxy * textureLod(uBrain, uvw + k.yxy * e, 0.0).r + k.xxx * textureLod(uBrain, uvw + k.xxx * e, 0.0).r;
        vec3 n = grad * inversesqrt(max(dot(grad, grad), 1e-12));
        vec4 sm = textureLod(uBrain, uvw, 0.0);
        float facing = abs(dot(n, normalize(d0)));
        float fres = pow(max(1.0 - facing, 0.0), 2.2);
        float sul = smoothstep(0.25, 0.95, sm.g);
        float act = waves(q) * uActivity;
        float flick = 0.5 + 0.5 * sin(sm.a * 37.0 + tm * (0.5 + sm.a));
        vec3 gyrus = mix(uColCore, uColAccent, smoothstep(0.55, 0.95, sm.a));
        vec3 line = mix(uColSyn, uColCore, smoothstep(0.35, 0.75, sm.a));
        vec3 lc = normalize(vec3(-0.5, 0.75, 0.45));
        float form = 0.35 + 0.65 * saturate(dot(n, lc) * 0.5 + 0.5);
        float groove = smoothstep(0.1, 0.75, sm.g);
        vec2 det = layer == 0 ? foldDetail(q, th * pixelAngle() / uCoreScale) : vec2(pow(sul, 4.0) * 0.7, 0.0);
        float hair = det.x * (0.35 + 0.65 * smoothstep(0.1, 0.8, sm.g));
        vec3 surf = gyrus * (0.045 * form * form + 0.36 * fres) * (1.0 - 0.82 * groove) * (0.85 + 0.5 * det.y)
          + line * hair * (0.85 + 0.6 * flick) * (0.35 + 0.65 * facing)
          + mix(line, uColHeart, 0.25) * det.y * (0.09 + 0.1 * flick) * (0.4 + 0.6 * facing)
          + line * act * (0.1 + 2.7 * hair + 0.6 * det.y) + uColHeart * act * hair * 0.8
          + uColCore * exp(-dot(q, q) * 6.0) * 0.28 * facing * (1.0 - 0.7 * groove);
        float alpha = layer == 0 ? clamp(0.5 + 0.42 * fres + 0.1 * sul, 0.0, 0.96) : 0.2;
        L += T * surf * (layer == 0 ? 1.0 : 0.45);
        T *= 1.0 - alpha;
        layer++;
      }
      prevD = d; prevT = t;
      // ---- interior: white-matter tracts, the luminous nucleus and thought waves
      float inside = (1.0 - smoothstep(-0.03, 0.01, d));
      float act = waves(p) * uActivity;
      float inward = pow(max(0.5 + 0.5 * sin(sqrt(r2) * 21.0 + s.a * 13.0 + tm * 3.1), 0.0), 18.0);
      float flick = 0.5 + 0.5 * sin(s.a * 37.0 + tm * (0.7 + s.a * 1.3));
      vec3 fibre = mix(uColFibre, uColSyn, inward) * (0.1 + 2.2 * inward * (0.3 + 0.7 * flick) + 1.4 * act);
      vec3 E = fibre * s.b * 1.7 + uColCore * inside * (0.015 + 0.1 * act);
      float heart = exp(-r2 / 0.0028) * 24.0 + exp(-r2 / 0.022) * 1.1;
      float az = atan(p.z, p.x + 1e-5);
      float spokes = 1.0 + 0.5 * sin(az * 11.0 + p.y * 17.0 + tm) * sin(p.y * 23.0 - az * 5.0);
      E += uColHeart * heart * spokes;
      E += uColCore * exp(-max(d, 0.0) / 0.014) * (1.0 - inside) * 0.5;   // glow hugging the surface
      float ext = s.b * 2.4 + inside * 0.35 + exp(-r2 / 0.004) * 6.0;
      float tr = exp(-ext * dc);
      L += T * E * dc * (1.0 - tr) / max(ext * dc, 1e-4);
      T *= tr;
      if (T < 0.012) { T = 0.0; break; }
    }
    L *= uCoreI * 1.65;
  }
  // soft aura around the core (analytic)
  float tca = -dot(ro, rd);
  float imp2 = max(dot(ro, ro) - tca * tca, 0.0);
  if (tca > 0.0) {
    float vis = tScene < tca ? smoothstep(tca - uCoreScale * 0.8, tca + uCoreScale * 0.2, tScene) : 1.0;
    float s2 = uCoreScale * uCoreScale;
    float far = (1.0 - smoothstep(1.5 * s2, 14.0 * s2, imp2));
    vec3 aura = uColCore * (0.09 * exp(-imp2 / (s2 * 0.5)) + 0.011 * s2 / (s2 * 0.4 + imp2) * far);
    L += aura * uCoreI * vis;
  }
  // ---- light shafts: equi-angular sampling around the core, shadowed by the rings
  vec2 outer = raySphere(ro, rd, 3.6);
  float a0 = max(outer.x, 0.0), a1 = min(outer.y, tScene);
  if (a1 > a0 && uShafts > 0.0) {
    float D = sqrt(imp2 + 0.04);
    float th0 = atan((a0 - tca) / D), th1 = atan((a1 - tca) / D);
    vec3 acc = vec3(0.0);
    for (int i = 0; i < SHAFT_STEPS; i++) {
      float th = mix(th0, th1, (float(i) + jitter) / float(SHAFT_STEPS));
      float t = tca + D * tan(th);
      vec3 p = ro + rd * t;
      float r = length(p);
      if (r < uCoreScale * 0.72) continue;
      vec3 dl = -p / r;
      float vis = ringShadow(p, dl, r - uCoreScale * 0.5, uCoreScale * 0.16 / r, -1);
      vec3 pn = uCoreInv * p;
      float dust = textureLod(uBrain, pn * 0.37 + vec3(0.5, 0.5 + uTime * 0.004, 0.5), 2.0).a;
      // light escapes through the folds as discrete rays that turn with the core
      vec3 dn = uCoreInv * (-dl);
      float ra = textureLod(uBrain, dn * 0.4 + 0.5, 1.0).a, rb = textureLod(uBrain, dn.zxy * 0.47 + 0.5, 1.0).a;
      float ray = 0.12 + 7.0 * pow2(clamp(ra * rb * 2.8 - 0.42, 0.0, 1.0));
      float dens = exp(-r * 1.15) * (0.15 + 1.6 * dust * dust * dust) * ray;
      float mu = dot(rd, -dl);
      float phase = 0.35 + 0.65 * pow(max(0.5 + 0.5 * mu, 0.0), 3.0);
      float w = (D * D + (t - tca) * (t - tca)) / D;   // inverse pdf of equi-angular sampling
      float back = t > tca ? mix(1.0, T, smoothstep(0.0, uCoreScale, t - tca)) : 1.0;
      acc += coreTint(-dl) * (vis * dens * phase * w * back / (r * r + 0.12));
    }
    L += acc * (th1 - th0) / float(SHAFT_STEPS) * uShafts * uCoreI * 0.12;
  }
  o = vec4(L, T);
}`;

  /* ================================================================== GLSL: composite */
  const COMPOSITE_FS = `
#include "megab"
uniform sampler2D uScene, uDepth, uVol;
uniform vec2 uNearFar, uVolToFull;
out vec4 o;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uScene, px, 0);
  float d = texelFetch(uDepth, px, 0).r;
  float zRef = viewDepth(d, uNearFar);
  ivec2 vsize = textureSize(uVol, 0);
  vec2 hp = gl_FragCoord.xy / uVolToFull - 0.5;
  ivec2 h0 = ivec2(floor(hp)); vec2 f = hp - vec2(h0);
  vec4 acc = vec4(0.0); float wsum = 0.0;
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    ivec2 h = clamp(h0 + ivec2(i, j), ivec2(0), vsize - 1);
    float di = texelFetch(uDepth, ivec2((vec2(h) + 0.5) * uVolToFull), 0).r;
    float zi = viewDepth(di, uNearFar);
    float wb = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
    float wd = 1.0 / (0.002 + abs(zi - zRef) / max(zRef, 1e-3));
    float w = (wb + 0.001) * wd;
    acc += texelFetch(uVol, h, 0) * w; wsum += w;
  }
  vec4 v = acc / wsum;
  o = vec4(max(v.rgb + s.rgb * v.a, vec3(0.0)), v.a * s.a);
  gl_FragDepth = d;
}`;

  /* ================================================================== GLSL: neural ribbons, sprites */
  const NEURO_COMMON = `
uniform mat3 uCoreRot;
uniform float uCoreScale, uCoreI, uActivity, uPulse;
uniform vec4 uWaves[4];
uniform vec4 uWaveI;
uniform vec3 uColCore, uColSyn, uColAccent, uColFibre, uColHeart;
float waves(vec3 p) {
  float a = 0.0;
  for (int i = 0; i < 4; i++) { float d = length(p - uWaves[i].xyz) - uWaves[i].w; a += uWaveI[i] * exp(-d * d / 0.0045); }
  return a;
}
vec3 palette(float i) { return i < 0.5 ? uColCore : i < 1.5 ? uColFibre : i < 2.5 ? uColSyn : uColAccent; }
// fraction of the way through the core sphere along the view ray (0 front .. 1 back), for membrane dimming
float coreDepth(vec3 P) {
  vec3 rd = normalize(P - uCamPos);
  float tca = -dot(uCamPos, rd), imp2 = dot(uCamPos, uCamPos) - tca * tca, R = uCoreScale * 0.92;
  if (imp2 > R * R) return length(P - uCamPos) > tca ? 1.0 : 0.0;
  float h = sqrt(R * R - imp2);
  return clamp((length(P - uCamPos) - (tca - h)) / (2.0 * h), 0.0, 1.0);
}
`;

  const TRACT_VS = `
#include "megab"
layout(location = 0) in vec2 aST;
layout(location = 1) in vec4 c0;   // p0, width
layout(location = 2) in vec4 c1;   // p1, phase
layout(location = 3) in vec4 c2;   // p2, colour
layout(location = 4) in vec4 c3;   // p3, length
${NEURO_COMMON}
out vec2 vST;
out vec3 vColor;
out vec3 vPulse;   // packet position, strength, base
out float vCov, vDepth;
vec3 bez(vec3 a, vec3 b, vec3 c, vec3 d, float s) { float u = 1.0 - s; return a * (u * u * u) + b * (3.0 * u * u * s) + c * (3.0 * u * s * s) + d * (s * s * s); }
void main() {
  float s = aST.x;
  vec3 pc = bez(c0.xyz, c1.xyz, c2.xyz, c3.xyz, s);
  vec3 pn = bez(c0.xyz, c1.xyz, c2.xyz, c3.xyz, min(s + 0.04, 1.0)) - bez(c0.xyz, c1.xyz, c2.xyz, c3.xyz, max(s - 0.04, 0.0));
  vec3 P = uCoreRot * (pc * uCoreScale), T = uCoreRot * pn;
  float cov;
  float w = c0.w * uCoreScale * (0.65 + 0.35 * sin(s * 3.14159));
  vec3 Q = ribbonPoint(P, T, aST.y, w, 0.75, cov);
  gl_Position = uViewProj * vec4(Q, 1.0);
  float tm = uTime * uPulse;
  float rate = 0.34 / max(c3.w, 0.05);
  float k = floor(tm * rate + c1.w * 7.0), x = fract(tm * rate + c1.w * 7.0);
  float fire = step(0.55 - 0.25 * clamp(uActivity - 1.0, -1.0, 1.0), fract(sin((k + c1.w * 311.0) * 12.9898) * 43758.5453));
  float act = waves(pc) * uActivity;
  vST = aST; vCov = cov;
  vColor = palette(c2.w);
  vPulse = vec3(x * 1.3 - 0.15, fire * uActivity, act);
  vDepth = coreDepth(P);
}`;

  const TRACT_FS = `
#include "common"
uniform sampler2D uVol;
uniform vec2 uVolScale;
uniform float uCoreI;
uniform vec3 uColHeart;
in vec2 vST;
in vec3 vColor;
in vec3 vPulse;
in float vCov, vDepth;
out vec4 o;
void main() {
  float prof = exp(-vST.y * vST.y * 3.2) - 0.04;
  if (prof <= 0.0) discard;
  float d = (vST.x - vPulse.x) / 0.055;
  float packet = exp(-d * d) + 0.4 * exp(-max(vPulse.x - vST.x, 0.0) / 0.12) * step(vST.x, vPulse.x);
  vec3 c = vColor * (0.035 + 0.8 * vPulse.z) + mix(vColor, uColHeart, 0.45) * packet * vPulse.y * 1.7;
  float T = texture(uVol, gl_FragCoord.xy * uVolScale).a;
  float att = mix(1.0, T, smoothstep(0.05, 0.5, vDepth)) * mix(1.0, 0.45, vDepth);
  o = vec4(c * prof * vCov * att * uCoreI, 1.0);
}`;

  const SYNAPSE_VS = `
#include "megab"
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 s0;   // position, size
layout(location = 2) in vec4 s1;   // phase, period, colour, kind
${NEURO_COMMON}
uniform sampler2D uVol;
out vec2 vC;
out vec3 vColor;
void main() {
  float tm = uTime * uPulse;
  float T = s1.y;
  float k = floor(tm / T + s1.x), age = fract(tm / T + s1.x) * T;
  float lucky = step(fract(sin((k + s1.x * 173.0) * 78.233) * 43758.5453), 0.3 * uActivity + 0.04);
  float flash = lucky * exp(-age * 5.5) * smoothstep(0.0, 0.03, age);
  float act = waves(s0.xyz) * uActivity;
  float I = 0.16 + 5.0 * flash + 2.2 * act;
  vec3 col = mix(palette(s1.z), uColHeart, clamp(flash * 1.2, 0.0, 0.75)) * I;
  vec3 P = uCoreRot * (s0.xyz * uCoreScale);
  float cov;
  float size = s0.w * uCoreScale * (0.8 + 1.0 * flash + 0.4 * act);
  vec3 Q = spritePoint(P, aCorner, size * 2.2, 1.6, cov);
  vec4 clip = uViewProj * vec4(Q, 1.0);
  vec4 cc = uViewProj * vec4(P, 1.0);
  vec2 uv = cc.xy / cc.w * 0.5 + 0.5;
  float Tr = textureLod(uVol, uv, 0.0).a;
  float depth = coreDepth(P);
  col *= mix(1.0, Tr, smoothstep(0.08, 0.7, depth)) * mix(1.0, 0.5, depth) * cov * uCoreI;
  vColor = col; vC = aCorner;
  gl_Position = I * cov < 0.02 ? vec4(0.0) : clip;
}`;

  const GLOW_FS = `
in vec2 vC;
in vec3 vColor;
out vec4 o;
void main() {
  float r2 = dot(vC, vC);
  if (r2 > 1.0) discard;
  float g = exp(-r2 * 14.0) + 0.16 * exp(-r2 * 3.5) - 0.0048;
  o = vec4(vColor * max(g, 0.0), 1.0);
}`;

  /* dendrites: trunk from a ring hub, branches and twigs touching the cortex */
  const DENDRITE_VS = `
#include "megab"
layout(location = 0) in vec2 aST;
layout(location = 1) in vec4 d0;   // ring, anchor angle, level, seed
layout(location = 2) in vec4 d1;   // trunk offset (ring space), phase
layout(location = 3) in vec4 d2;   // branch offset (core space), width
layout(location = 4) in vec4 d3;   // twig offset (core space), branch point
uniform mat3 uRing[5];
uniform vec4 uRingDim[5];
uniform mat3 uCoreRot;
uniform float uCoreScale, uSplitR;
uniform vec3 uColSyn, uColAccent, uColCore;
out vec2 vST;
out vec3 vColor;
out vec4 vFlow;   // path coordinate, phase, level, coverage
vec3 bez(vec3 a, vec3 b, vec3 c, vec3 d, float s) { float u = 1.0 - s; return a * (u * u * u) + b * (3.0 * u * u * s) + c * (3.0 * u * s * s) + d * (s * s * s); }
vec3 wob(float x, float seed) { return vec3(sin(x * 7.0 + seed * 11.0), sin(x * 9.0 + seed * 23.0), sin(x * 8.0 + seed * 37.0)); }
vec3 path(float s) {
  int k = int(d0.x + 0.5);
  float a = d0.y, seed = d0.w;
  float R = uRingDim[k].x - uRingDim[k].y * 0.7;
  vec3 radial = vec3(cos(a), sin(a), 0.0);
  vec3 A = uRing[k] * (radial * R);
  vec3 Sd = normalize(uRing[k] * (radial + d1.xyz));
  float rs = uSplitR * (0.94 + 0.16 * fract(seed * 7.31));
  vec3 S = Sd * rs;
  float tm = uTime * 0.23;
  vec3 P1 = A - normalize(A) * (R - rs) * 0.42;
  vec3 P2 = S * (1.0 + 0.34 * max(R - rs, 0.0) / rs) + wob(0.3, seed + tm * 0.2) * 0.07;
  if (d0.z < 0.5) return bez(A, P1, P2, S, s) + wob(s * 0.9 + tm * 0.3, seed) * sin(s * 3.14159) * 0.012;
  if (d0.z > 2.5) {
    // root: leaves the trunk and grips the ring a little further along
    float sp = d3.w, a2 = a + d3.x;
    vec3 from = bez(A, P1, P2, S, sp) + wob(sp * 0.9 + tm * 0.3, d1.w) * sin(sp * 3.14159) * 0.012;
    vec3 to = uRing[k] * (vec3(cos(a2), sin(a2), 0.0) * R + vec3(0.0, 0.0, d3.y));
    vec3 c1 = mix(from, to, 0.35) - normalize(from) * 0.05;
    vec3 c2 = mix(from, to, 0.75) - normalize(to) * 0.1;
    return bez(from, c1, c2, to, s) + wob(s * 2.3 + tm * 0.4, seed) * sin(s * 3.14159) * 0.008;
  }
  vec3 T2 = normalize(Sd + uCoreRot * d2.xyz);
  vec3 B3 = T2 * uCoreScale * 0.8;
  vec3 B1 = S * (1.0 - 0.16 * (rs - uCoreScale) / rs) + wob(0.7, seed) * 0.05;
  vec3 B2 = B3 * 1.26 + wob(1.9, seed + tm * 0.15) * 0.08;
  if (d0.z < 1.5) return bez(S, B1, B2, B3, s) + wob(s * 1.3 + tm * 0.4, seed + 1.0) * sin(s * 3.14159) * 0.008;
  float sp = d3.w;
  vec3 start = bez(S, B1, B2, B3, sp) + wob(sp * 1.3 + tm * 0.4, d1.w + 1.0) * sin(sp * 3.14159) * 0.008;
  vec3 T3 = normalize(T2 + uCoreRot * d3.xyz);
  vec3 E = T3 * uCoreScale * 0.79;
  vec3 mid = mix(start, E, 0.5) * 1.08 + wob(3.1, seed) * 0.03;
  return bez(start, mix(start, mid, 0.7), mix(E * 1.12, mid, 0.5), E, s) + wob(s * 1.8 + tm * 0.5, seed + 2.0) * sin(s * 3.14159) * 0.005;
}
void main() {
  float s = aST.x;
  vec3 P = path(s);
  vec3 T = path(min(s + 0.03, 1.0)) - path(max(s - 0.03, 0.0));
  float level = d0.z;
  float w0 = level < 0.5 ? mix(0.0074, 0.0034, s) : level < 1.5 ? mix(0.0034, 0.0014, s) : level < 2.5 ? mix(0.0016, 0.0005, s) : mix(0.0036, 0.0008, s);
  // swellings (boutons) along the fibre
  w0 *= 1.0 + 0.9 * pow(max(0.5 + 0.5 * sin(s * 31.0 + d0.w * 50.0), 0.0), 20.0);
  if (level > 0.5 && level < 2.5) w0 *= 1.0 + 1.3 * exp(-pow2((s - 0.975) / 0.012));   // synaptic terminal
  float cov;
  vec3 Q = ribbonPoint(P, T, aST.y, w0 * d2.w, 0.8, cov);
  gl_Position = uViewProj * vec4(Q, 1.0);
  vST = aST;
  float along = level < 0.5 ? s : level < 1.5 ? 1.0 + s * 0.8 : level < 2.5 ? 1.0 + d3.w * 0.8 + s * 0.5 : d3.w - s * 0.35;
  vFlow = vec4(along, d1.w, level, cov);
  float c = fract(d0.w * 13.7);
  vColor = c < 0.5 ? uColCore : c < 0.8 ? uColAccent : mix(uColCore, uColSyn, 0.6);
}`;

  const DENDRITE_FS = `
#include "common"
uniform float uPulse, uActivity, uTime, uDend;
uniform vec3 uColSyn, uColHeart;
in vec2 vST;
in vec3 vColor;
in vec4 vFlow;
out vec4 o;
void main() {
  float y2 = vST.y * vST.y;
  // close up the fibre resolves into a bright axon inside a thin sheath
  float res = (1.0 - smoothstep(0.25, 0.75, fwidth(vST.y)));
  float prof = mix(exp(-y2 * 3.0), exp(-y2 * 22.0) + 0.28 * exp(-y2 * 2.2) + 0.5 * exp(-pow2(abs(vST.y) - 0.68) * 60.0) * 0.45, res) - 0.045;
  float halo = exp(-y2 * 1.2) * 0.12;
  if (prof + halo <= 0.0) discard;
  float t = uTime * uPulse;
  // signals travelling inward (from minds to the core) and slower echoes returning
  float x1 = fract(vFlow.x * 0.62 - t * 0.33 - vFlow.y);
  float p1 = exp(-pow2((x1 - 0.5) / 0.028)) + 0.35 * exp(-max(0.5 - x1, 0.0) / 0.06) * step(x1, 0.5);
  float x2 = fract(vFlow.x * 0.41 + t * 0.19 + vFlow.y * 3.7);
  float p2 = exp(-pow2((x2 - 0.5) / 0.018));
  float fade = vFlow.z > 1.5 ? 1.0 - (vFlow.z > 2.5 ? 0.55 : 0.35) * vST.x : 1.0;
  vec3 c = vColor * (0.11 + 0.08 * smoothstep(0.0, 1.8, vFlow.x));
  if (vFlow.z > 0.5 && vFlow.z < 2.5) c += mix(vColor, uColHeart, 0.35) * exp(-pow2((vST.x - 0.975) / 0.012)) * (0.55 + 0.45 * sin(uTime * 2.3 * uPulse + vFlow.y * 40.0)) * uActivity;
  c += mix(uColSyn, uColHeart, 0.3) * p1 * 2.4 * uActivity + vColor * p2 * 1.1 * uActivity;
  float bead = vFlow.x * 190.0 - t * 7.0 + vFlow.y * 90.0;
  float vesicle = exp(-pow2((fract(bead) - 0.5) / 0.16)) * step(0.72, fract(sin(floor(bead) * 12.9898) * 43758.5453)) * res * exp(-y2 * 7.0);
  c += uColSyn * vesicle * 1.6 * uActivity;
  o = vec4(c * (max(prof, 0.0) + halo) * vFlow.w * fade * uDend, 1.0);
}`;

  /* writing beams from the styli of the innermost ring */
  const BEAM_VS = `
#include "megab"
layout(location = 0) in vec2 aST;
layout(location = 1) in vec4 b0;   // ring, angle, seed, tip radius
uniform mat3 uRing[5];
uniform float uCoreScale, uPulse;
uniform vec3 uColSyn, uColAccent;
out vec2 vST;
out vec3 vColor;
out float vCov;
void main() {
  int k = int(b0.x + 0.5);
  float t = uTime * uPulse * 0.55 + b0.z * 9.0;
  float n = floor(t), x = fract(t);
  float on = step(0.58, fract(sin((n + b0.z * 71.0) * 12.9898) * 43758.5453)) * smoothstep(0.0, 0.12, x) * (1.0 - smoothstep(0.7, 1.0, x));
  vec3 radial = vec3(cos(b0.y), sin(b0.y), 0.0);
  vec3 A = uRing[k] * (radial * b0.w);
  vec3 j = vec3(sin(n * 2.1 + b0.z * 31.0), sin(n * 3.7 + b0.z * 17.0), sin(n * 5.3 + b0.z * 47.0));
  vec3 sweep = vec3(sin(uTime * 2.3 + b0.z * 5.0), sin(uTime * 1.7 + b0.z * 9.0), cos(uTime * 2.9 + b0.z)) * 0.06;
  vec3 B = normalize(normalize(A) + j * 0.33 + sweep) * uCoreScale * 0.72;
  vec3 P = mix(A, B, aST.x);
  float cov;
  vec3 Q = ribbonPoint(P, B - A, aST.y, 0.0026, 0.9, cov);
  gl_Position = on < 0.01 ? vec4(0.0) : uViewProj * vec4(Q, 1.0);
  vST = aST; vCov = cov * on;
  vColor = fract(b0.z * 5.17) < 0.65 ? uColSyn : uColAccent;
}`;

  const BEAM_FS = `
uniform float uTime, uPulse;
uniform vec3 uColHeart;
in vec2 vST;
in vec3 vColor;
in float vCov;
out vec4 o;
void main() {
  float y2 = vST.y * vST.y;
  float core = exp(-y2 * 16.0), glow = exp(-y2 * 2.6) - 0.07;
  float flick = 0.8 + 0.2 * sin(vST.x * 90.0 - uTime * 40.0 * uPulse);
  vec3 c = (mix(vColor, uColHeart, 0.35) * core * 2.2 + vColor * max(glow, 0.0) * 0.6) * flick * (0.4 + 0.7 * vST.x);
  o = vec4(c * vCov, 1.0);
}`;

  /* point-like lights: stylus tips, beam impacts, navigation beacons, shuttle engines */
  const LAMP_VS = `
#include "megab"
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 l0;   // ring (-1 = structure), angle or x, radial offset or y, axial offset or z
layout(location = 2) in vec4 l1;   // colour, size
layout(location = 3) in vec4 l2;   // period, phase, kind, intensity
uniform mat3 uRing[5];
uniform vec4 uRingDim[5];
uniform mat3 uStruct;
uniform float uCoreScale, uPulse, uLights;
out vec2 vC;
out vec3 vColor;
void main() {
  float kind = l2.z;
  vec3 P;
  float I = l2.w;
  if (kind > 1.5 && kind < 2.5) {
    // impact spot of the stylus beam (must match BEAM_VS)
    int k = int(l0.x + 0.5);
    float t = uTime * uPulse * 0.55 + l0.w * 9.0;
    float n = floor(t), x = fract(t);
    float on = step(0.58, fract(sin((n + l0.w * 71.0) * 12.9898) * 43758.5453)) * smoothstep(0.0, 0.12, x) * (1.0 - smoothstep(0.7, 1.0, x));
    vec3 radial = vec3(cos(l0.y), sin(l0.y), 0.0);
    vec3 A = uRing[k] * (radial * l0.z);
    vec3 j = vec3(sin(n * 2.1 + l0.w * 31.0), sin(n * 3.7 + l0.w * 17.0), sin(n * 5.3 + l0.w * 47.0));
    vec3 sweep = vec3(sin(uTime * 2.3 + l0.w * 5.0), sin(uTime * 1.7 + l0.w * 9.0), cos(uTime * 2.9 + l0.w)) * 0.06;
    P = normalize(normalize(A) + j * 0.33 + sweep) * uCoreScale * 0.73;
    I *= on * (0.75 + 0.25 * sin(uTime * 31.0 + l0.w * 99.0));
  } else {
    if (l0.x < -0.5) P = uStruct * l0.yzw;
    else {
      int k = int(l0.x + 0.5);
      float a = l0.y;
      P = uRing[k] * (vec3(cos(a), sin(a), 0.0) * (uRingDim[k].x + l0.z) + vec3(0.0, 0.0, l0.w));
    }
    if (kind > 0.5 && kind < 1.5) { float x = fract(uTime / l2.x + l2.y); I *= 0.08 + exp(-x * 14.0) + 0.6 * exp(-abs(x - 0.18) * 22.0); }
    else if (kind > 2.5) I *= 0.75 + 0.25 * sin(uTime * 6.28318 / l2.x + l2.y * 6.28318);
  }
  float cov;
  vec3 Q = spritePoint(P, aCorner, l1.w * 3.0, 2.0, cov);
  gl_Position = I < 0.002 ? vec4(0.0) : uViewProj * vec4(Q, 1.0);
  vC = aCorner; vColor = l1.rgb * I * cov * uLights;
}`;

  /* shuttles: engine trail ribbons following orbits around the structure */
  const TRAIL_VS = `
#include "megab"
layout(location = 0) in vec2 aST;
layout(location = 1) in vec4 t0;   // axis u, radius
layout(location = 2) in vec4 t1;   // axis v, angular speed
layout(location = 3) in vec4 t2;   // phase, colour, trail seconds, eccentricity
uniform mat3 uStruct;
uniform vec3 uColSyn, uWindow, uColAccent;
out vec2 vST;
out vec3 vColor;
out float vCov;
vec3 orbit(float time) {
  float a = t2.x + t1.w * time;
  return uStruct * ((t0.xyz * cos(a) + t1.xyz * sin(a) * t2.w) * t0.w);
}
void main() {
  float s = aST.x;
  float tr = t2.z;
  vec3 P = orbit(uTime - s * tr);
  vec3 T = orbit(uTime - s * tr + 0.05) - P;
  float cov;
  vec3 Q = ribbonPoint(P, T, aST.y, 0.0028 * (1.0 - s * 0.85), 0.75, cov);
  gl_Position = uViewProj * vec4(Q, 1.0);
  vST = aST; vCov = cov;
  vColor = t2.y < 0.5 ? uWindow : t2.y < 1.5 ? uColSyn : uColAccent;
}`;

  const TRAIL_FS = `
in vec2 vST;
in vec3 vColor;
in float vCov;
out vec4 o;
void main() {
  float prof = exp(-vST.y * vST.y * 3.5) - 0.03;
  float s = vST.x;
  float I = exp(-s * 6.5) * 0.55 + exp(-s * 110.0) * 3.2;
  o = vec4(vColor * max(prof, 0.0) * I * vCov * (1.0 - s), 1.0);
}`;

  /* ================================================================== geometry builders */
  function plateProfile(a, b) {
    // [radial, axial, material of the edge starting here]
    return [[a, -0.62 * b, 0], [a, 0.62 * b, 0], [0.55 * a, b, 0], [-0.62 * a, b, 0], [-a, 0.8 * b, 2], [-a, 0.56 * b, 4],
      [-0.38 * a, 0.48 * b, 1], [-0.38 * a, -0.48 * b, 4], [-a, -0.56 * b, 2], [-a, -0.8 * b, 0], [-0.62 * a, -b, 0], [0.55 * a, -b, 0]];
  }
  const trackProfile = (a, b) => [[-0.12 * a, -0.6 * b, 3], [-0.12 * a, 0.6 * b, 3], [-a, 0.62 * b, 2], [-a, 0.52 * b, 4], [-0.38 * a, 0.48 * b, 1], [-0.38 * a, -0.48 * b, 4], [-a, -0.52 * b, 2], [-a, -0.62 * b, 3]];
  const boxProfile = (cr, cz, s, m) => [[cr + s, cz - s, m], [cr + s, cz + s, m], [cr - s, cz + s, m], [cr - s, cz - s, m]];

  function earClip(poly) {
    const n = poly.length, idx = [...Array(n).keys()], tris = [];
    const area = poly.reduce((s, p, i) => { const q = poly[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
    const sign = area > 0 ? 1 : -1;
    const cross = (a, b, c) => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * sign;
    let guard = 0;
    while (idx.length > 3 && guard++ < 200) {
      for (let i = 0; i < idx.length; i++) {
        const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
        const a = poly[ia], b = poly[ib], c = poly[ic];
        if (cross(a, b, c) <= 1e-12) continue;
        let inside = false;
        for (const j of idx) {
          if (j === ia || j === ib || j === ic) continue;
          const p = poly[j];
          if (cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0) { inside = true; break; }
        }
        if (inside) continue;
        tris.push([ia, ib, ic]);
        idx.splice(i, 1);
        break;
      }
    }
    if (idx.length === 3) tris.push(idx.slice());
    return tris;
  }

  /** geometry accumulator for hull meshes: extra = (material, module seed, distance along edge, edge length) */
  class Mesh {
    constructor() { this.p = []; this.n = []; this.uv = []; this.ex = []; this.idx = []; }
    vert(p, n, uv, ex) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.uv.push(uv[0], uv[1]); this.ex.push(ex[0], ex[1], ex[2], ex[3]); return this.p.length / 3 - 1; }
    quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
    /** sweep a closed (r,z) profile around the ring from angle a0 to a1 */
    sweep(R, prof, a0, a1, seed, caps = true, mat = null) {
      const segs = Math.max(1, Math.ceil(((a1 - a0) * R) / 0.022));
      const m = prof.length;
      let v = 0;
      for (let e = 0; e < m; e++) {
        const p = prof[e], q = prof[(e + 1) % m];
        const dr = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dr, dz) || 1e-6;
        const nr = dz / len, nz = -dr / len, mt = mat === null ? p[2] : mat;
        const base = this.p.length / 3;
        for (let i = 0; i <= segs; i++) {
          const a = a0 + ((a1 - a0) * i) / segs, c = Math.cos(a), s = Math.sin(a);
          for (let k = 0; k < 2; k++) {
            const pt = k ? q : p;
            this.vert([(R + pt[0]) * c, (R + pt[0]) * s, pt[1]], [nr * c, nr * s, nz], [a * R, v + k * len], [mt, seed, k * len, len]);
          }
        }
        for (let i = 0; i < segs; i++) { const o = base + i * 2; this.quad(o, o + 2, o + 3, o + 1); }
        v += len;
      }
      if (!caps) return;
      const tris = earClip(prof);
      for (const [a, dir] of [[a0, -1], [a1, 1]]) {
        const c = Math.cos(a), s = Math.sin(a), n = [-s * dir, c * dir, 0];
        const base = this.p.length / 3;
        for (const pt of prof) this.vert([(R + pt[0]) * c, (R + pt[0]) * s, pt[1]], n, [pt[0], pt[1]], [mat === null ? 4 : mat, seed, 0, 0]);
        for (const t of tris) this.idx.push(base + t[0], base + t[1], base + t[2]);
      }
    }
    /** append a geometry transformed by a basis (x, y, z, origin); material goes to extra */
    add(g, x, y, z, o, mat, seed = 0, edge = [0, 0]) {
      const t = GEO.transform(g, m4.compose(x, y, z, o));
      const base = this.p.length / 3;
      for (let i = 0; i < t.positions.length / 3; i++) {
        this.vert([t.positions[i * 3], t.positions[i * 3 + 1], t.positions[i * 3 + 2]], [t.normals[i * 3], t.normals[i * 3 + 1], t.normals[i * 3 + 2]],
          [g.uvs[i * 2], g.uvs[i * 2 + 1]], [mat, seed, edge[0] === 0 && edge[1] === 0 ? 0 : g.uvs[i * 2 + 1] + edge[0], edge[1]]);
      }
      for (const i of t.indices) this.idx.push(base + i);
    }
    /** cylinder from p0 to p1 */
    tube(p0, p1, r0, r1, mat, seg = 8, capped = true, seed = 0) {
      const d = v3.sub(p1, p0), h = v3.len(d);
      if (h < 1e-5) return;
      const y = v3.scale(d, 1 / h), x = v3.perp(y), z = v3.cross(x, y);
      this.add(GEO.cylinder(r0, r1, h, seg, capped), x, y, z, v3.scale(v3.add(p0, p1), 0.5), mat, seed);
    }
    box(center, x, y, z, sx, sy, sz, mat, seed = 0) { this.add(GEO.box(sx, sy, sz), x, y, z, center, mat, seed); }
    geometry() {
      return { positions: new Float32Array(this.p), normals: new Float32Array(this.n), uvs: new Float32Array(this.uv), extra: new Float32Array(this.ex), indices: new Uint32Array(this.idx) };
    }
  }

  Kit.Builder = Mesh;

  const angDist = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  /** module layout of a ring: [{a0, a1, type, seed}] ; type 0 plated, 1 truss, 2 hub, 3 radiator */
  function layoutModules(k, count, R, rng) {
    const n = Math.max(12, Math.round((TAU * R) / 0.5));
    const pivots = [...axisAngles(k), ...(k + 1 < count ? axisAngles(k + 1) : [])];
    const off = rng.range(0, TAU);
    const out = [];
    for (let i = 0; i < n; i++) {
      const a0 = off + (i * TAU) / n, a1 = off + ((i + 1) * TAU) / n, mid = (a0 + a1) / 2;
      let type = rng.weighted([[0, 0.64], [1, k === count - 1 ? 0.08 : 0.24], [2, 0.07], [3, k === 0 ? 0.09 : 0.02]]);
      if (pivots.some((p) => angDist(mid, p) < (a1 - a0) * 0.75)) type = 2;
      out.push({ a0, a1, type, seed: rng.next() });
    }
    return out;
  }

  function buildRing(L, k, count, radii, rng, styli) {
    const R = radii[k], [a, b] = ringSize(L, k);
    const M = new Mesh();
    const modules = layoutModules(k, count, R, rng);
    const gap = 0.012 / R;
    for (const m of modules) {
      const s0 = m.a0 + gap * 0.5, s1 = m.a1 - gap * 0.5;
      // continuous collar between modules
      M.sweep(R, trackProfile(a * 0.96, b * 0.96), m.a0 - gap * 0.5, m.a0 + gap * 0.5, m.seed, false, 4);
      if (m.type === 1) {
        M.sweep(R, trackProfile(a, b), s0, s1, m.seed, true);
        const rails = [[0.82 * a, 0.86 * b], [0.82 * a, -0.86 * b], [-0.1 * a, 0.95 * b], [-0.1 * a, -0.95 * b]];
        for (const [rr, rz] of rails) M.sweep(R, boxProfile(rr, rz, 0.075 * a, 3), s0, s1, m.seed, false);
        const bays = Math.max(2, Math.round(((s1 - s0) * R) / 0.085));
        const at = (ang, r, z) => [(R + r) * Math.cos(ang), (R + r) * Math.sin(ang), z];
        for (let i = 0; i <= bays; i++) {
          const t = s0 + ((s1 - s0) * i) / bays;
          const thick = a * 0.06;
          M.tube(at(t, rails[0][0], rails[0][1]), at(t, rails[1][0], rails[1][1]), thick, thick, 3, 5, false);
          M.tube(at(t, rails[0][0], rails[0][1]), at(t, rails[2][0], rails[2][1]), thick, thick, 3, 5, false);
          M.tube(at(t, rails[1][0], rails[1][1]), at(t, rails[3][0], rails[3][1]), thick, thick, 3, 5, false);
          if (i === bays) break;
          const t2 = s0 + ((s1 - s0) * (i + 1)) / bays;
          const flip = i % 2 === 0;
          M.tube(at(t, rails[0][0], rails[flip ? 0 : 1][1]), at(t2, rails[0][0], rails[flip ? 1 : 0][1]), thick * 0.8, thick * 0.8, 3, 4, false);
          M.tube(at(t, rails[flip ? 0 : 2][0], rails[0][1]), at(t2, rails[flip ? 2 : 0][0], rails[0][1]), thick * 0.8, thick * 0.8, 3, 4, false);
          M.tube(at(t, rails[flip ? 1 : 3][0], rails[1][1]), at(t2, rails[flip ? 3 : 1][0], rails[1][1]), thick * 0.8, thick * 0.8, 3, 4, false);
        }
      } else {
        M.sweep(R, plateProfile(a, b), s0, s1, m.seed, true);
        if (m.type === 2) {
          const mid = (s0 + s1) / 2, w = (s1 - s0) * 0.33;
          M.sweep(R, plateProfile(a * 1.32, b * 1.16), mid - w, mid + w, m.seed + 0.001, true);
          M.sweep(R, boxProfile(a * 1.42, 0, a * 0.1, 5), mid - w * 1.08, mid + w * 1.08, m.seed, true);
          for (const side of [-1, 1]) M.sweep(R, boxProfile(0, side * b * 1.22, a * 0.1, 7), mid - w * 0.9, mid + w * 0.9, m.seed, true);
        }
        if (m.type === 3) {
          const mid = (s0 + s1) / 2, len = (s1 - s0) * R * 0.9;
          const c = Math.cos(mid), s = Math.sin(mid), rad = [c, s, 0], tan = [-s, c, 0], ax = [0, 0, 1];
          const hgt = b * 2.1;
          const vanes = Math.max(3, Math.round(len / 0.07)), vw = (len / vanes) * 0.72;
          for (const side of [-1, 1]) {
            const root = [rad[0] * (R + a * 0.15), rad[1] * (R + a * 0.15), side * b];
            for (let v = 0; v < vanes; v++) {
              const u = (v + 0.5) / vanes - 0.5, hv = hgt * (1 - 0.55 * Math.abs(u));
              const center = v3.add(v3.add(root, v3.scale(tan, u * len)), v3.scale(ax, side * (hv / 2 + 0.018)));
              // uv.y of a box face runs 0..size so the radiator glows hottest at its root
              M.add(GEO.box(vw, hv, a * 0.07), tan, v3.scale(ax, side), rad, center, 6, m.seed, [0, hv]);
              M.tube(v3.add(root, v3.scale(tan, u * len)), v3.add(center, v3.scale(ax, side * (hv / 2 + 0.012))), a * 0.05, a * 0.025, 4, 5, false);
            }
            const boom = v3.add(root, v3.scale(ax, side * 0.016));
            M.tube(v3.add(boom, v3.scale(tan, -len / 2)), v3.add(boom, v3.scale(tan, len / 2)), a * 0.11, a * 0.11, 4, 8, true);
          }
        }
      }
    }
    // pivot bearings and the axles to the next inner ring
    const tubeDir = (ang) => [Math.cos(ang), Math.sin(ang), 0];
    for (const p of axisAngles(k)) {
      const d = tubeDir(p);
      M.tube(v3.scale(d, R - a * 1.45), v3.scale(d, R + a * 1.5), b * 0.74, b * 0.74, 4, 20);
      for (const s of [-1.25, 0.2, 1.25]) M.tube(v3.scale(d, R + a * s - 0.008), v3.scale(d, R + a * s + 0.008), b * 0.92, b * 0.92, 5, 24);
      M.tube(v3.scale(d, R + a * 1.5), v3.scale(d, R + a * 1.75), b * 0.4, b * 0.24, 3, 16);
    }
    if (k + 1 < count) {
      const [a2, b2] = ringSize(L, k + 1), r2 = radii[k + 1];
      for (const p of axisAngles(k + 1)) {
        const d = tubeDir(p), from = R - a * 0.9, to = r2 + a2 * 1.5;
        M.tube(v3.scale(d, from), v3.scale(d, to), b2 * 0.32, b2 * 0.32, 3, 12);
        M.tube(v3.scale(d, from - 0.01), v3.scale(d, from - 0.07), b * 0.66, b * 0.5, 4, 18);
        for (const f of [0.3, 0.62]) { const r = from + (to - from) * f; M.tube(v3.scale(d, r + 0.012), v3.scale(d, r - 0.012), b2 * 0.5, b2 * 0.5, 5, 16); }
      }
    }
    // styli: writing instruments of the innermost ring, pointing at the core
    const tips = [];
    if (styli && k === count - 1) {
      const nS = 22;
      for (let i = 0; i < nS; i++) {
        const ang = (i / nS) * TAU + 0.07;
        if (axisAngles(k).some((p) => angDist(ang, p) < 0.2)) continue;
        const d = tubeDir(ang), L = 0.17 * (i % 2 === 0 ? 1 : 0.62), base = R - a * 0.55;
        M.tube(v3.scale(d, base), v3.scale(d, base - 0.035), 0.017, 0.013, 4, 12);
        M.tube(v3.scale(d, base - 0.035), v3.scale(d, base - L), 0.0075, 0.0016, 5, 8);
        M.tube(v3.scale(d, base - 0.05), v3.scale(d, base - 0.06), 0.014, 0.014, 5, 12);
        M.tube(v3.scale(d, base - L), v3.scale(d, base - L - 0.012), 0.0036, 0.0008, 7, 6);
        tips.push({ angle: ang, r: base - L - 0.014 });
      }
    }
    return { geometry: M.geometry(), modules, tips };
  }

  /** the static axial spindle (structure frame, along +-Y) beyond the outer pivots */
  function buildSpindle(L, R0, rng) {
    const M = new Mesh();
    const [a, b] = ringSize(L, 0);
    const lamps = [];
    for (const s of [-1, 1]) {
      const y0 = R0 + a * 1.7;
      const at = (y, x = 0, z = 0) => [x, s * y, z];
      M.tube(at(y0 - 0.02), at(y0 + 0.07), b * 0.95, b * 0.8, 4, 28);
      M.tube(at(y0 + 0.07), at(y0 + 0.1), b * 1.12, b * 1.12, 5, 32);
      M.tube(at(y0 + 0.1), at(y0 + 0.34), b * 0.5, b * 0.44, 8, 20);
      // habitation drum
      M.tube(at(y0 + 0.34), at(y0 + 0.37), b * 0.55, b * 1.05, 3, 32);
      M.add(GEO.cylinder(b * 1.05, b * 1.05, 0.2, 48, false), [1, 0, 0], [0, s, 0], [0, 0, s], at(y0 + 0.47), 8, 0.9, [0, 0.2]);
      M.tube(at(y0 + 0.57), at(y0 + 0.6), b * 1.05, b * 0.5, 3, 32);
      // radiator vanes in a cross
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * TAU + 0.4, d = [Math.cos(ang), 0, Math.sin(ang)], t = [-Math.sin(ang), 0, Math.cos(ang)];
        const w = 0.34, hgt = 0.46, cy = y0 + 0.86;
        M.add(GEO.box(hgt, w, 0.006), [0, s, 0], d, t, [d[0] * (0.05 + w / 2), s * cy, d[2] * (0.05 + w / 2)], 6, 0.2, [0, w]);
        M.tube([d[0] * 0.05, s * (cy - hgt / 2), d[2] * 0.05], [d[0] * (0.05 + w), s * (cy - hgt / 2), d[2] * (0.05 + w)], 0.006, 0.004, 4, 6);
        M.tube([d[0] * 0.05, s * (cy + hgt / 2), d[2] * 0.05], [d[0] * (0.05 + w), s * (cy + hgt / 2), d[2] * (0.05 + w)], 0.006, 0.004, 4, 6);
        lamps.push({ p: [d[0] * (0.06 + w), s * (cy + hgt / 2), d[2] * (0.06 + w)], kind: 1 });
      }
      M.tube(at(y0 + 0.6), at(y0 + 1.14), b * 0.38, b * 0.26, 3, 16);
      // docking ring with spokes
      const dockY = y0 + 0.22, dockR = 0.24;
      M.add(GEO.torus(dockR, 0.014, 96, 8), [1, 0, 0], [0, 1, 0], [0, 0, 1], at(dockY), 0, 0.8);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * TAU, d = [Math.cos(ang), 0, Math.sin(ang)];
        M.tube(at(dockY, d[0] * b * 0.4, d[2] * b * 0.4), at(dockY, d[0] * dockR, d[2] * dockR), 0.006, 0.006, 3, 6);
        M.box(at(dockY, d[0] * dockR, d[2] * dockR), [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.036, 0.03, 0.036, 8, 0.7);
        if (i % 2 === 0) lamps.push({ p: at(dockY + 0.025, d[0] * (dockR + 0.02), d[2] * (dockR + 0.02)), kind: 3 });
      }
      for (let i = 0; i < 4; i++) M.tube(at(y0 + 0.66 + i * 0.13, 0), at(y0 + 0.675 + i * 0.13, 0), b * (0.62 - i * 0.07), b * (0.62 - i * 0.07), 5, 24);
      // antenna crown
      M.tube(at(y0 + 1.14), at(y0 + 1.2), b * 0.6, b * 0.3, 4, 20);
      M.tube(at(y0 + 1.2), at(y0 + 1.62), 0.012, 0.002, 3, 8);
      for (let i = 0; i < 9; i++) {
        const ang = rng.range(0, TAU), tilt = rng.range(0.15, 0.7), len = rng.range(0.1, 0.3);
        const d = [Math.sin(tilt) * Math.cos(ang), s * Math.cos(tilt), Math.sin(tilt) * Math.sin(ang)];
        const base = at(y0 + 1.17);
        M.tube(base, v3.add(base, v3.scale(d, len)), 0.0035, 0.0012, 3, 5);
        if (i % 3 === 0) lamps.push({ p: v3.add(base, v3.scale(d, len + 0.005)), kind: 1 });
      }
      lamps.push({ p: at(y0 + 1.64), kind: 1 });
    }
    return { geometry: M.geometry(), lamps };
  }

  /* unit meshes for greebles: base on y = 0, extents about [-0.5, 0.5] x [0, 1]; extra.x = 1 marks lamps */
  function greebleMeshes() {
    const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const mk = (parts) => GEO.merge(parts);
    const at = (g, x, y, z, lamp = 0) => GEO.tag(GEO.transform(g, m4.translation([x, y, z])), lamp);
    const box = (sx, sy, sz, x, y, z, lamp) => at(GEO.box(sx, sy, sz), x, y, z, lamp);
    const rotated = (g, x, y, z, o, lamp = 0) => GEO.tag(GEO.transform(g, m4.compose(x, y, z, o)), lamp);
    const boxG = mk([box(1, 0.7, 1, 0, 0.35, 0), box(0.62, 0.3, 0.55, 0.1, 0.82, -0.12), box(0.14, 0.12, 0.14, -0.3, 0.76, 0.3)]);
    const tank = mk([
      rotated(GEO.cylinder(0.5, 0.5, 0.82, 10, true), I[1], I[0], I[2], [0, 0.55, 0]),
      rotated(GEO.cylinder(0.56, 0.56, 0.07, 10, true), I[1], I[0], I[2], [-0.24, 0.55, 0]),
      rotated(GEO.cylinder(0.56, 0.56, 0.07, 10, true), I[1], I[0], I[2], [0.24, 0.55, 0]),
      box(0.12, 0.25, 0.5, -0.3, 0.12, 0), box(0.12, 0.25, 0.5, 0.3, 0.12, 0),
    ]);
    const antenna = mk([
      at(GEO.cylinder(0.12, 0.05, 1, 5, true), 0, 0.5, 0), box(0.5, 0.025, 0.05, 0, 0.72, 0), box(0.05, 0.025, 0.36, 0, 0.58, 0),
      box(0.14, 0.05, 0.14, 0, 1.02, 0, 1), box(0.55, 0.06, 0.55, 0, 0.03, 0),
    ]);
    const dish = mk([
      at(GEO.cylinder(0.08, 0.06, 0.55, 6, false), 0, 0.27, 0),
      GEO.surface(18, 4, (u, v) => { const a = u * TAU, r = 0.06 + 0.5 * v, h = 0.55 + 0.42 * v * v; return { p: [Math.cos(a) * r, h, Math.sin(a) * r], n: v3.normalize([-Math.cos(a) * 0.84 * v, 0.5, -Math.sin(a) * 0.84 * v]) }; }),
      at(GEO.cylinder(0.018, 0.018, 0.45, 5, false), 0, 0.77, 0), box(0.07, 0.06, 0.07, 0, 1.0, 0),
    ]);
    const finParts = [box(1, 0.08, 1, 0, 0.04, 0)];
    for (let i = 0; i < 6; i++) finParts.push(box(0.06, 0.85, 0.92, -0.42 + i * 0.168, 0.5, 0));
    const fins = mk(finParts);
    const sphere = mk([at(GEO.transform(GEO.icosphere(2), m4.scaling([0.5, 0.5, 0.5])), 0, 0.58, 0), at(GEO.cylinder(0.25, 0.25, 0.2, 8, true), 0, 0.1, 0), box(1.04, 0.05, 0.06, 0, 0.58, 0), box(0.06, 0.05, 1.04, 0, 0.58, 0)]);
    return [boxG, tank, antenna, dish, fins, sphere];
  }

  function greebleInstances(L, radii, ringData, rng, detail) {
    const lists = Array.from({ length: 6 }, () => Kit.records(3));
    for (let k = 0; k < radii.length; k++) {
      const R = radii[k], [a, b] = ringSize(L, k);
      for (const m of ringData[k].modules) {
        if (m.type === 1) continue;
        const arc = (m.a1 - m.a0) * R;
        const faces = [
          { up: [1, 0], r: a, z: 0, w: 1.18 * b, axis: 'z', weight: 1.0 },
          { up: [0, 1], r: -0.04 * a, z: b, w: 1.08 * a, axis: 'r', weight: 0.4 },
          { up: [0, -1], r: -0.04 * a, z: -b, w: 1.08 * a, axis: 'r', weight: 0.4 },
        ];
        for (const f of faces) {
          const clusters = Math.max(1, Math.round(arc * 9 * f.weight * detail));
          for (let c = 0; c < clusters; c++) {
            const ca = rng.range(m.a0 + 0.03 / R, m.a1 - 0.03 / R), cw = rng.range(-0.42, 0.42) * f.w;
            const kind = rng.weighted([[0, 5], [1, 2], [2, 1.1], [3, f.axis === 'z' ? 0.5 : 0], [4, 1.1], [5, 0.6]]);
            const members = kind === 0 ? rng.int(3, 7) : kind === 1 || kind === 4 ? rng.int(1, 3) : 1;
            const yaw = rng.chance(0.8) ? 0 : Math.PI / 2;
            const mat = rng.weighted([[0, 6], [1, 1.6], [2, 0.5], [3, 1]]);
            for (let j = 0; j < members; j++) {
              const along = ca + ((j - (members - 1) / 2) * rng.range(0.012, 0.024)) / R + rng.range(-0.004, 0.004) / R;
              const across = clamp(cw + rng.range(-0.08, 0.08) * f.w, -0.44 * f.w, 0.44 * f.w);
              let sx, sy, sz;
              if (kind === 0) { sx = rng.range(0.008, 0.032); sy = rng.range(0.004, 0.016); sz = rng.range(0.006, 0.024); }
              else if (kind === 1) { sx = rng.range(0.022, 0.06); sz = rng.range(0.008, 0.017); sy = sz * 1.05; }
              else if (kind === 2) { sx = sz = rng.range(0.01, 0.022); sy = rng.range(0.035, 0.12) * (f.axis === 'z' ? 1 : 0.6); }
              else if (kind === 3) { sx = sz = rng.range(0.025, 0.048); sy = sx * 0.85; }
              else if (kind === 4) { sx = rng.range(0.025, 0.05); sz = rng.range(0.012, 0.028); sy = rng.range(0.006, 0.014); }
              else { sx = sy = sz = rng.range(0.012, 0.026); }
              const offR = f.axis === 'z' ? f.r : f.r + across;
              const offA = f.axis === 'z' ? f.z + across : f.z;
              lists[kind].push([k, along, offR, offA], [f.up[0], f.up[1], yaw, mat], [sx, sy, sz, rng.next()]);
            }
          }
        }
      }
    }
    return lists;
  }

  /** unit pod: collar (y 0..0.15), body (to 1), glass dome (1..1.62) */
  function podMesh() {
    const body = GEO.surface(8, 1, (u, v) => { const a = u * TAU; return { p: [Math.cos(a), 0.14 + v * 0.88, -Math.sin(a)], n: [Math.cos(a), 0, -Math.sin(a)] }; });
    const dome = GEO.surface(8, 3, (u, v) => { const a = u * TAU, e = v * Math.PI * 0.5; const r = Math.cos(e) * 0.9; return { p: [Math.cos(a) * r, 1.03 + Math.sin(e) * 0.6, -Math.sin(a) * r], n: v3.normalize([Math.cos(a) * Math.cos(e), Math.sin(e) * 1.5, -Math.sin(a) * Math.cos(e)]) }; });
    const collar = GEO.surface(8, 1, (u, v) => { const a = u * TAU; return { p: [Math.cos(a) * 1.28, v * 0.17, -Math.sin(a) * 1.28], n: [Math.cos(a), 0, -Math.sin(a)] }; });
    const lid = GEO.surface(8, 1, (u, v) => { const a = u * TAU, r = 1.28 - v * 0.34; return { p: [Math.cos(a) * r, 0.17, -Math.sin(a) * r], n: [0, 1, 0] }; });
    return GEO.merge([GEO.tag(collar, 0), GEO.tag(lid, 0), GEO.tag(body, 1), GEO.tag(dome, 2)]);
  }

  function podInstances(L, radii, ringData, rng, density) {
    const rec = Kit.records(3);
    for (let k = 0; k < radii.length; k++) {
      const R = radii[k], [a, b] = ringSize(L, k);
      const dead = rng.range(0, TAU), deadW = rng.range(0.18, 0.5);
      const state = (ang) => {
        const x = rng.next();
        if (angDist(ang, dead) < deadW && k % 2 === 1) return x < 0.55 ? 2 : x < 0.9 ? 3 : 0;
        return x < 0.82 ? 0 : x < 0.92 ? 1 : x < 0.945 ? 2 : 3;
      };
      // two rows riding the maglev track inside the channel
      const pr = 0.0092 - k * 0.0004;
      const n = Math.floor((TAU * R) / (pr * 3.05) * density);
      for (const row of [-1, 1]) {
        for (let i = 0; i < n; i++) {
          const ang = ((i + (row > 0 ? 0.5 : 0)) / n) * TAU;
          if (rng.chance(0.07)) continue;
          rec.push([k, ang, -0.38 * a, row * 0.235 * b], [-1, 0, pr, pr * 1.55], [1, state(ang), rng.next(), rng.next()]);
        }
      }
      // honeycombs of pods on the sides of inhabited modules
      for (const m of ringData[k].modules) {
        if (m.type !== 0 || m.seed > 0.42 || !(k === 1 || k === 2 || rng.chance(0.35))) continue;
        const sr = 0.0062;
        const cols = Math.floor(((m.a1 - m.a0) * R * 0.86) / (sr * 2.9) * Math.min(density, 1.2));
        for (const side of [-1, 1]) {
          const rows = Math.max(2, Math.floor((a * 0.95) / (sr * 2.6)));
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const ang = m.a0 + (m.a1 - m.a0) * (0.07 + 0.86 * ((c + (r % 2) * 0.5) / Math.max(1, cols)));
              if (rng.chance(0.08)) continue;
              const rr = -0.06 * a + (r - (rows - 1) / 2) * sr * 2.55;
              rec.push([k, ang, rr, side * b], [0, side, sr, sr * 1.15], [0, state(ang), rng.next(), rng.next()]);
            }
          }
        }
      }
    }
    return rec;
  }

  /* connectome: neurons inside the brain wired to neighbours plus long association / callosal / projection tracts */
  function buildConnectome(rng, detail) {
    const nodes = [];
    const want = Math.round(1500 * detail);
    let guard = 0;
    while (nodes.length < want && guard++ < want * 60) {
      const x = rng.range(-0.82, 0.82), y = rng.range(-0.9, 0.7), z = rng.range(-0.88, 0.86);
      const d = brainSDF(x, y, z);
      if (d > -0.012) continue;
      if (rng.next() > Math.exp(-(((d + 0.05) / 0.04) ** 2)) + 0.045) continue;
      nodes.push([x, y, z]);
    }
    const nuclei = [];
    for (const s of [-1, 1]) {
      for (let i = 0; i < Math.round(46 * detail); i++) {
        const u = rng.unitVector(), r = Math.cbrt(rng.next()) * 0.1;
        nuclei.push(nodes.length);
        nodes.push([s * 0.14 + u[0] * r, -0.13 + u[1] * r * 0.8, -0.02 + u[2] * r * 1.3]);
      }
    }
    const cell = 0.13, grid = new Map();
    const key = (x, y, z) => `${x},${y},${z}`;
    nodes.forEach((p, i) => { const k = key(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
    const near = (i) => {
      const p = nodes[i], cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
      const found = [];
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
        for (const j of grid.get(key(cx + x, cy + y, cz + z)) || []) {
          if (j === i) continue;
          const q = nodes[j], dd = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
          if ((p[0] > 0) !== (q[0] > 0) && Math.abs(p[0] - q[0]) > 0.05 && p[1] > -0.1) continue;
          found.push([dd, j]);
        }
      }
      return found.sort((u, w) => u[0] - w[0]);
    };
    const edges = Kit.records(4), seen = new Set();
    const link = (i, j, width, color, c1, c2) => {
      const k = i < j ? `${i}:${j}` : `${j}:${i}`;
      if (seen.has(k)) return;
      seen.add(k);
      const a = nodes[i], b = nodes[j];
      const len = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const jit = () => rng.range(-0.28, 0.28) * len;
      const p1 = c1 || [lerp(a[0], b[0], 0.33) + jit(), lerp(a[1], b[1], 0.33) + jit(), lerp(a[2], b[2], 0.33) + jit()];
      const p2 = c2 || [lerp(a[0], b[0], 0.67) + jit(), lerp(a[1], b[1], 0.67) + jit(), lerp(a[2], b[2], 0.67) + jit()];
      edges.push([a[0], a[1], a[2], width], [p1[0], p1[1], p1[2], rng.next()], [p2[0], p2[1], p2[2], color], [b[0], b[1], b[2], c1 ? len * 1.35 : len]);
    };
    for (let i = 0; i < nodes.length; i++) {
      const list = near(i);
      for (let m = 0; m < Math.min(3, list.length); m++) {
        if (m === 1 && !rng.chance(0.75)) continue;
        if (m === 2 && !rng.chance(0.3)) continue;
        link(i, list[m][1], rng.range(0.0013, 0.0026), rng.weighted([[0, 3], [1, 2], [2, 1.6], [3, 0.7]]));
      }
    }
    const pick = (test) => { for (let n = 0; n < 60; n++) { const i = rng.int(0, nodes.length - 1); if (test(nodes[i])) return i; } return null; };
    // corpus callosum: arcs through the middle
    for (let n = 0; n < Math.round(120 * detail); n++) {
      const i = pick((p) => p[0] < -0.2 && p[1] > -0.12);
      if (i === null) continue;
      const a = nodes[i];
      const j = pick((p) => p[0] > 0.2 && Math.abs(p[2] - a[2]) < 0.3 && p[1] > -0.12);
      if (j === null) continue;
      const b = nodes[j], z = (a[2] + b[2]) * 0.4;
      link(i, j, rng.range(0.0016, 0.0032), rng.chance(0.75) ? 1 : 2, [-0.06, 0.1 + a[1] * 0.15, z], [0.06, 0.1 + b[1] * 0.15, z]);
    }
    // projection tracts: thalamus out to the cortex, and up the brainstem
    for (let n = 0; n < Math.round(170 * detail); n++) {
      const i = nuclei[rng.int(0, nuclei.length - 1)];
      const a = nodes[i];
      const j = pick((p) => (p[0] > 0) === (a[0] > 0) && brainSDF(p[0], p[1], p[2]) > -0.11 && p[1] > -0.2);
      if (j === null) continue;
      const b = nodes[j];
      link(i, j, rng.range(0.0012, 0.0028), rng.weighted([[0, 2], [1, 3], [3, 1]]),
        [lerp(a[0], b[0], 0.2), lerp(a[1], b[1], 0.55), lerp(a[2], b[2], 0.25)], [lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.9), lerp(a[2], b[2], 0.75)]);
    }
    const stemBase = nodes.length;
    for (let n = 0; n < 24; n++) nodes.push([rng.range(-0.05, 0.05), rng.range(-0.86, -0.74), rng.range(-0.34, -0.25)]);
    for (let n = 0; n < Math.round(60 * detail); n++) {
      const i = stemBase + rng.int(0, 23), j = nuclei[rng.int(0, nuclei.length - 1)];
      link(i, j, rng.range(0.0018, 0.0036), 1, [rng.range(-0.04, 0.04), -0.52, -0.24 + rng.range(-0.05, 0.05)], [rng.range(-0.07, 0.07), -0.28, -0.12 + rng.range(-0.05, 0.05)]);
    }
    // association fibres within a hemisphere
    for (let n = 0; n < Math.round(110 * detail); n++) {
      const i = pick((p) => brainSDF(p[0], p[1], p[2]) > -0.09);
      if (i === null) continue;
      const a = nodes[i];
      const j = pick((p) => (p[0] > 0) === (a[0] > 0) && Math.abs(p[2] - a[2]) > 0.4 && brainSDF(p[0], p[1], p[2]) > -0.09);
      if (j === null) continue;
      const b = nodes[j], pull = 0.55;
      link(i, j, rng.range(0.0012, 0.0024), rng.chance(0.5) ? 0 : 3,
        [a[0] * pull, a[1] * pull + 0.03, lerp(a[2], b[2], 0.25)], [b[0] * pull, b[1] * pull + 0.03, lerp(a[2], b[2], 0.75)]);
    }
    const synapses = Kit.records(2);
    nodes.forEach((p) => {
      const big = rng.chance(0.045);
      synapses.push([p[0], p[1], p[2], big ? rng.range(0.012, 0.019) : rng.range(0.0036, 0.0075)], [rng.next(), rng.range(1.4, 5.5), rng.weighted([[0, 3], [1, 2], [2, 3], [3, 1]]), big ? 1 : 0]);
    });
    return { edges, synapses };
  }

  function buildDendrites(L, radii, rng, density) {
    const rec = Kit.records(4);
    for (let k = 0; k < radii.length; k++) {
      const trunks = Math.round(radii[k] * 5.2 * density);
      const off = rng.range(0, TAU);
      for (let i = 0; i < trunks; i++) {
        const ang = off + (i / trunks) * TAU + rng.range(-0.3, 0.3) * (TAU / trunks);
        const trunkSeed = rng.next(), phase = rng.next();
        const v = rng.unitVector(), trunkOff = [v[0] * 0.55, v[1] * 0.55, v[2] * 0.55];
        rec.push([k, ang, 0, trunkSeed], [trunkOff[0], trunkOff[1], trunkOff[2], phase], [0, 0, 0, 1], [0, 0, 0, 0]);
        const roots = rng.int(3, 5);
        for (let r = 0; r < roots; r++) {
          const side = r % 2 === 0 ? 1 : -1;
          rec.push([k, ang, 3, trunkSeed], [trunkOff[0], trunkOff[1], trunkOff[2], phase], [0, 0, 0, rng.range(0.7, 1.1)],
            [side * rng.range(0.035, 0.16) / radii[k] * 1.6, rng.range(-0.6, 0.6) * ringSize(L, k)[1], 0, rng.range(0.06, 0.34)]);
        }
        const nb = rng.int(3, 4);
        for (let b = 0; b < nb; b++) {
          const w = rng.unitVector(), s = rng.range(0.38, 0.75);
          const br = [w[0] * s, w[1] * s, w[2] * s];
          rec.push([k, ang, 1, trunkSeed], [trunkOff[0], trunkOff[1], trunkOff[2], phase + b * 0.07], [br[0], br[1], br[2], rng.range(0.75, 1.1)], [0, 0, 0, 0]);
          const nt = rng.int(1, 2);
          for (let t = 0; t < nt; t++) {
            const u = rng.unitVector();
            rec.push([k, ang, 2, trunkSeed], [trunkOff[0], trunkOff[1], trunkOff[2], phase + b * 0.07], [br[0], br[1], br[2], rng.range(0.7, 1)], [u[0] * 0.34, u[1] * 0.34, u[2] * 0.34, rng.range(0.35, 0.8)]);
          }
        }
      }
    }
    return rec;
  }

  /* ================================================================== instance */
  class Loom {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.spec = spec;
      this.glu = ctx.glu;
      this.meshes = [];
      this.textures = [];
      this.bakeDone = 0;
      this.bakeTotal = 1;
      this.needsRedraw = false;
      this.target = new Kit.MSTarget(ctx.glu);
      this.vol = null;
    }

    programs() {
      const glu = this.glu, q = this.ctx.quality;
      const steps = { CORE_STEPS: Math.round(clamp(q.marchSteps * 0.68, 28, 224)), SHAFT_STEPS: Math.round(clamp(q.marchSteps * 0.31, 16, q.id === 'max' ? 96 : 48)) };
      this.p = {
        bake: WS.core.Passes.screen(glu, BRAIN_BAKE_FS, { name: 'loom-brain-bake' }),
        planet: WS.core.Passes.screen(glu, PLANET_FS, { name: 'loom-planet' }),
        hull: WS.core.Passes.program(glu, HULL_VS, HULL_FS, { name: 'loom-hull' }),
        greeble: WS.core.Passes.program(glu, GREEBLE_VS, GREEBLE_FS, { name: 'loom-greeble' }),
        pod: WS.core.Passes.program(glu, POD_VS, POD_FS, { name: 'loom-pod' }),
        volume: WS.core.Passes.screen(glu, VOLUME_FS, { name: 'loom-volume', defines: steps }),
        composite: WS.core.Passes.screen(glu, COMPOSITE_FS, { name: 'loom-composite' }),
        tract: WS.core.Passes.program(glu, TRACT_VS, TRACT_FS, { name: 'loom-tract' }),
        synapse: WS.core.Passes.program(glu, SYNAPSE_VS, GLOW_FS, { name: 'loom-synapse' }),
        dendrite: WS.core.Passes.program(glu, DENDRITE_VS, DENDRITE_FS, { name: 'loom-dendrite' }),
        beam: WS.core.Passes.program(glu, BEAM_VS, BEAM_FS, { name: 'loom-beam' }),
        lamp: WS.core.Passes.program(glu, LAMP_VS, GLOW_FS, { name: 'loom-lamp' }),
        trail: WS.core.Passes.program(glu, TRAIL_VS, TRAIL_FS, { name: 'loom-trail' }),
      };
      return Object.values(this.p);
    }

    build() {
      const glu = this.glu, spec = this.spec, L = spec.loom;
      const rng = WS.core.rng.create((spec.noiseSeed ^ 0x1a77e) >>> 0);
      const detail = clamp(this.ctx.quality.meshDetail, 0.5, 3.0);
      const count = clamp(Math.round(L.rings.count), 3, MAX_RINGS);
      // the preset lists one radius per ring; a different ring count re-spaces them between hub and rim
      const given = L.rings.radii || [], outer = given[0] ?? 2.5;
      const hubR = [1.38, 1.22, 1.1][count - 3] * (outer / 2.5);
      const radii = given.length === count ? given.slice() : Array.from({ length: count }, (_, k) => outer * Math.pow(hubR / outer, k / (count - 1)));
      L.rings.count = count;
      this.radii = radii;
      this.coreScale = (radii[count - 1] - ringSize(L, count - 1)[0]) * 0.73 * (L.coreSize ?? 1);
      const keep = (m) => { this.meshes.push(m); return m; };

      const ringData = [];
      this.ringMeshes = [];
      for (let k = 0; k < count; k++) {
        const r = buildRing(L, k, count, radii, rng.fork('ring' + k), L.styli !== false);
        ringData.push(r);
        this.ringMeshes.push(keep(GEO.upload(glu, r.geometry)));
      }
      const spindle = buildSpindle(L, radii[0], rng.fork('spindle'));
      this.spindle = keep(GEO.upload(glu, spindle.geometry));

      const gm = greebleMeshes();
      const gi = greebleInstances(L, radii, ringData, rng.fork('greebles'), detail);
      this.greebles = gm.map((g, i) => (gi[i].count ? { mesh: keep(GEO.upload(glu, g, gi[i].attrs(4))), count: gi[i].count } : null)).filter(Boolean);

      const pods = podInstances(L, radii, ringData, rng.fork('pods'), clamp(L.pods, 0.1, 2) * clamp(detail, 0.6, 1.15));
      this.pods = { mesh: keep(GEO.upload(glu, podMesh(), pods.attrs(4))), count: pods.count };

      const net = buildConnectome(rng.fork('connectome'), detail);
      this.tracts = { mesh: keep(Kit.ribbon(glu, 16, net.edges.attrs(1))), count: net.edges.count };
      this.synapses = { mesh: keep(Kit.quad(glu, net.synapses.attrs(1))), count: net.synapses.count };

      const dend = buildDendrites(L, radii, rng.fork('dendrites'), clamp(L.dendrites, 0, 2));
      this.dendrites = dend.count ? { mesh: keep(Kit.ribbon(glu, 40, dend.attrs(1))), count: dend.count } : null;

      // writing beams, their impact spots and every other small light
      const beams = Kit.records(1), lamps = Kit.records(3);
      const lr = rng.fork('lamps');
      const col = L.colors;
      const inner = count - 1;
      ringData[inner].tips.forEach((tip) => {
        const seed = lr.next();
        beams.push([inner, tip.angle, seed, tip.r]);
        lamps.push([inner, tip.angle, tip.r - this.radii[inner], 0], [...Kit.colour(col.synapse), 0.0036], [2.0, seed, 3, 3.5]);
        lamps.push([inner, tip.angle, tip.r, seed], [...Kit.colour(col.heart), 0.0055], [1, 0, 2, 6]);
      });
      // navigation beacons at the pivot bearings and hub modules
      for (let k = 0; k < count; k++) {
        const [a, b] = ringSize(L, k);
        ringData[k].modules.forEach((m, i) => {
          if (m.type !== 2) return;
          const mid = (m.a0 + m.a1) / 2;
          const white = i % 3 === 0;
          for (const side of [-1, 1]) lamps.push([k, mid, a * 1.55, side * b * 0.55], [...(white ? [1, 0.95, 0.9] : [1.0, 0.16, 0.1]), 0.0042], [lr.range(1.3, 3.2), lr.next(), 1, white ? 7 : 5]);
        });
      }
      for (const l of spindle.lamps) lamps.push([-1, l.p[0], l.p[1], l.p[2]], [...(l.kind === 1 ? [1, 0.2, 0.12] : Kit.colour(col.window)), 0.005], [lr.range(1.4, 2.8), lr.next(), l.kind, l.kind === 1 ? 6 : 2.5]);

      // shuttles and tugs threading between the rings, with engine trails
      const trails = Kit.records(3);
      const nShips = Math.round(80 * detail);
      for (let i = 0; i < nShips; i++) {
        const u = lr.unitVector();
        let v = v3.cross(u, lr.unitVector());
        v = v3.normalize(v);
        const lane = lr.next();
        const r = lane < 0.18 ? lr.range(0.86, 1.0) : lane < 0.8 ? lr.range(radii[0] * 1.08, radii[0] * 1.45) : lr.range(radii[0] * 1.45, radii[0] * 2.1);
        const speed = lr.range(0.025, 0.07) * (lr.chance(0.5) ? 1 : -1) * (2.5 / r);
        trails.push([u[0], u[1], u[2], r], [v[0], v[1], v[2], speed], [lr.range(0, TAU), lr.weighted([[0, 3], [1, 2], [2, 1]]), lr.range(0.4, 1.8), lr.range(0.55, 1)]);
      }
      this.beams = beams.count ? { mesh: keep(Kit.ribbon(glu, 6, beams.attrs(1))), count: beams.count } : null;
      this.lamps = { mesh: keep(Kit.quad(glu, lamps.attrs(1))), count: lamps.count };
      this.trails = { mesh: keep(Kit.ribbon(glu, 24, trails.attrs(1))), count: trails.count };
    }

    bake() {
      const glu = this.glu, gl = glu.gl, q = this.ctx.quality;
      const N = Math.min(q.cubeSize >= 4096 ? 384 : q.cubeSize >= 2048 ? 192 : q.cubeSize >= 1024 ? 160 : q.cubeSize >= 512 ? 112 : 80, glu.max3DSize);
      const levels = Math.floor(Math.log2(N)) + 1;
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, tex);
      gl.texStorage3D(gl.TEXTURE_3D, levels, gl.RGBA8, N, N, N);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.MIRRORED_REPEAT);
      gl.bindTexture(gl.TEXTURE_3D, null);
      this.brain = { handle: tex, size: N };
      this.glu.textureBytes += Math.round(N * N * N * 4 * 1.15);
      const fbo = gl.createFramebuffer();
      this.bakeFbo = fbo;
      const per = 8;
      this.bakeTotal = Math.ceil(N / per) + 1;
      const seed = this.spec.noiseSeed >>> 0;
      const fold = Math.max(0.4, this.spec.loom.fold ?? 1);
      for (let z0 = 0; z0 < N; z0 += per) {
        this.ctx.queue.push(() => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          glu.resetState();
          gl.viewport(0, 0, N, N);
          this.p.bake.use().set({ uSize: N, uSeed: seed, uFold: fold });
          for (let z = z0; z < Math.min(N, z0 + per); z++) {
            gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
            this.p.bake.set({ uSlice: ((z + 0.5) / N) * 2 - 1 });
            glu.drawFullscreen();
          }
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          this.bakeDone++;
        }, { cost: 0.9 * (N / 160) ** 2, owner: this });
      }
      this.ctx.queue.push(() => {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_3D, tex);
        gl.generateMipmap(gl.TEXTURE_3D);
        gl.bindTexture(gl.TEXTURE_3D, null);
        this.bakeDone++;
        this.baked = true;
        this.needsRedraw = true;
      }, { cost: 0.2, owner: this, barrier: true });
    }

    get progress() { return this.baked ? 1 : 0.15 + 0.85 * (this.bakeDone / this.bakeTotal); }
    isReady() { return !!this.baked; }
    isComplete() { return !!this.baked; }
    update() {}

    cameraDefaults() {
      const c = this.spec.camera;
      return { distance: c.distance, yaw: c.yaw, pitch: c.pitch, fov: c.fov, minDistance: c.minDistance, maxDistance: c.maxDistance, surfaceRadius: c.surfaceRadius, near: 0.04, far: 500, target: [0, 0, 0], pan: true };
    }

    controls() {
      const c = (path, label, group, min, max, step) => ({ path, label, group, min, max, step });
      return [
        c('loom.coreIntensity', 'Core luminosity', 'Neural core', 0.2, 2.5, 0.05),
        c('loom.activity', 'Neural activity', 'Neural core', 0, 2.5, 0.05),
        c('loom.pulseRate', 'Thought tempo', 'Neural core', 0.2, 3, 0.05),
        c('loom.shafts', 'Light shafts', 'Neural core', 0, 2.5, 0.05),
        c('loom.rings.count', 'Gimbal rings', 'Structure', 3, 5, 1),
        c('loom.rings.speed', 'Rotation speed', 'Structure', 0, 5, 0.1),
        c('loom.pods', 'Mind-pod density', 'Structure', 0.2, 1.5, 0.1),
        c('loom.dendrites', 'Dendrite density', 'Structure', 0, 2, 0.1),
        c('loom.lightsIntensity', 'Window lights', 'Structure', 0, 3, 0.05),
        c('loom.traffic', 'Shuttle traffic', 'Structure', 0, 1, 0.05),
        { path: 'loom.styli', label: 'Writing styli', group: 'Structure', type: 'toggle' },
        { path: 'loom.colors.core', label: 'Cortex colour', group: 'Palette', type: 'color' },
        { path: 'loom.colors.synapse', label: 'Synapse colour', group: 'Palette', type: 'color' },
        { path: 'loom.colors.accent', label: 'Accent colour', group: 'Palette', type: 'color' },
        { path: 'loom.colors.window', label: 'Window colour', group: 'Palette', type: 'color' },
        c('loom.planet.angular', 'Backdrop world size', 'Backdrop', 0, 28, 0.5),
      ];
    }

    onSpecChange(spec, paths) {
      const rebuild = ['loom.rings.count', 'loom.rings.radii', 'loom.pods', 'loom.dendrites', 'loom.styli', 'loom.variant', 'loom.hull.theme', 'quality', 'seed'];
      if (!paths.length || paths.some((p) => rebuild.some((r) => p === r || p.startsWith(r + '.')) || p === 'loom' || p === 'loom.rings')) return false;
      // colour changes of lamps require new instance data
      if (paths.some((p) => p.startsWith('loom.colors.window') || p.startsWith('loom.colors.synapse') || p.startsWith('loom.colors.heart'))) return false;
      this.spec = spec;
      spec.loom.rings.count = this.radii.length;
      this.needsRedraw = true;
      return true;
    }

    /** world position/radius of the backdrop world, placed for the default framing */
    planet() {
      if (this.planetCache && this.planetCache.spec === this.spec) return this.planetCache;
      const P = this.spec.loom.planet, c = this.spec.camera;
      const camPos = v3.scale(v3.fromAzEl(c.yaw, c.pitch), c.distance);
      const fwd = v3.normalize(v3.scale(camPos, -1));
      const right = v3.normalize(v3.cross(fwd, [0, 1, 0])), up = v3.cross(right, fwd);
      const th = Math.tan((c.fov * Math.PI) / 360);
      const dir = v3.normalize(v3.add(v3.add(fwd, v3.scale(right, P.screen[0] * th * 1.6)), v3.scale(up, P.screen[1] * th)));
      const pos = v3.add(camPos, v3.scale(dir, P.distance));
      // spin axis (= ring normal): opened by ringTilt toward the default viewpoint, rolled by ringRoll on screen
      const view = v3.scale(dir, -1);
      const sUp = v3.normalize(v3.sub(up, v3.scale(view, v3.dot(up, view))));
      const sRight = v3.cross(sUp, view);
      const tilt = P.ringTilt ?? 0.3, roll = P.ringRoll ?? 0.35;
      const axis = v3.normalize(v3.add(v3.scale(view, Math.sin(tilt)), v3.scale(v3.add(v3.scale(sUp, Math.cos(roll)), v3.scale(sRight, Math.sin(roll))), Math.cos(tilt))));
      this.planetCache = { spec: this.spec, pos, axis, radius: Math.max(0, P.distance * Math.sin((P.angular * Math.PI) / 180)) };
      return this.planetCache;
    }

    waves(t) {
      const L = this.spec.loom, out = new Float32Array(16), I = new Float32Array(4);
      const mix = WS.core.rng.mix32, seed = this.spec.noiseSeed >>> 0;
      for (let i = 0; i < WAVES; i++) {
        const T = 3.1 + i * 0.83;
        const x = (t * L.pulseRate) / T + i * 0.27 + 0.13;
        const n = Math.floor(x), age = (x - n) * T;
        const h = (k) => (mix((seed + i * 977 + n * 131 + k * 7919) >>> 0) % 100000) / 100000;
        const dir = v3.normalize([h(1) * 2 - 1, h(2) * 1.6 - 0.7, h(3) * 2 - 1]);
        const r = 0.25 + 0.45 * h(4);
        out.set([dir[0] * r, dir[1] * r, dir[2] * r, age * 0.36], i * 4);
        I[i] = Math.min(1, age / 0.25) * Math.exp(-age * 0.75) * 1.5;
      }
      return { centers: out, strength: I };
    }

    render(frame) {
      const glu = this.glu, gl = glu.gl, spec = this.spec, L = spec.loom;
      const W = frame.width, H = frame.height, t = frame.time;
      const q = this.ctx.quality;
      this.target.ensure(W, H, q.cubeSize <= 256 ? 2 : 4);
      // volume resolution follows the preset, easing off when the core fills the view (it is soft at that range)
      const coreHalfScreens = this.coreScale / Math.max(0.2, frame.camera.distance * frame.camera.tanHalfFov);
      const volRes = (q.cubeSize >= 4096 ? 1.0 : q.cubeSize >= 2048 ? 0.75 : q.cubeSize >= 1024 ? 0.58 : 0.5) * (coreHalfScreens > 0.8 ? 0.82 : 1);
      const hw = Math.max(1, Math.ceil(W * volRes)), hh = Math.max(1, Math.ceil(H * volRes));
      if (!this.vol || this.vol.width !== hw || this.vol.height !== hh) {
        if (this.vol) this.vol.dispose();
        this.vol = glu.texture2D({ width: hw, height: hh, format: 'rgba16f' });
      }
      const col = L.colors;
      const colCore = Kit.colour(col.core), colSyn = Kit.colour(col.synapse), colAcc = Kit.colour(col.accent), colFib = Kit.colour(col.fibre), colHeart = Kit.colour(col.heart), colWin = Kit.colour(col.window);
      const bal = (c) => v3.scale(c, clamp(Math.pow(0.3 / Math.max(C.luma(c), 0.02), 0.55), 0.55, 1.7));
      const frames = ringFrames(L, t), count = frames.length;
      const ringM = new Float32Array(MAX_RINGS * 9), ringD = new Float32Array(MAX_RINGS * 4);
      for (let k = 0; k < count; k++) {
        ringM.set(frames[k], k * 9);
        const trackSpin = (k % 2 === 0 ? 1 : -1) * (0.022 + k * 0.006) * L.rings.speed * t;
        const sz = ringSize(L, k);
        ringD.set([this.radii[k], sz[0], sz[1], trackSpin], k * 4);
      }
      const coreRot = coreFrame(L, t), coreInv = m3.transpose(coreRot), struct = structureFrame(L);
      const planet = this.planet();
      const pdir = v3.normalize(planet.pos);
      const phase = clamp(0.5 - 0.5 * v3.dot(pdir, frame.sunDir), 0, 1);
      const atmo = Kit.colour(L.planet.atmo);
      const plSize = planet.radius / Math.max(1, v3.len(planet.pos));
      const planetLight = v3.scale(v3.mul(atmo, frame.sunColor), 1.4 * phase * plSize * plSize + 0.006);
      const flick = 1 + 0.07 * Math.sin(t * 2.3 * L.pulseRate) + 0.05 * Math.sin(t * 5.1 * L.pulseRate + 1.7);
      const w = this.waves(t);
      const light = {
        uRing: ringM, uRingDim: ringD, uRingCount: count,
        uCoreColA: colCore, uCoreColB: v3.lerp(colSyn, colCore, 0.35),
        uCoreAxis: m3.apply(coreRot, [0.8, 0.5, 0.3]),
        uCorePower: 3.4 * L.coreIntensity * flick, uCoreRadius: this.coreScale * 0.85,
        uPlanetDir: pdir, uPlanetLight: planetLight, uPlanetCos: Math.cos(Math.asin(Math.min(0.99, plSize))),
        uFill: v3.add(v3.scale(colCore, 0.008), [0.0045, 0.0052, 0.0075]),
      };
      const hullU = {
        uHullDark: Kit.colour(L.hull.dark), uHullLight: Kit.colour(L.hull.light), uGold: Kit.colour(L.hull.gold),
        uWindow: colWin, uColSyn: colSyn, uColAccent: colAcc, uColCore: colCore, uBurn: [1.0, 0.36, 0.06],
        uLights: L.lightsIntensity, uActivity: L.activity, uPulse: L.pulseRate,
      };
      const nearFar = [frame.camera.near, frame.camera.far];

      /* ---- 1. multisampled opaque pass */
      this.target.begin([0, 0, 0, 1]);
      if (planet.radius > 0.001) {
        const P = L.planet;
        const types = { gas: 0, jade: 0, azure: 1, rust: 2, rime: 3 };
        // world -> planet object space with +Y along the spin axis
        const ringN = planet.axis;
        const ax = v3.perp(ringN), az = v3.cross(ax, ringN);
        const spin = m3.mul(m3.rotY(P.seed * 0.7 + t * 0.003), m3.transpose(m3.fromColumns(ax, ringN, az)));
        const bands = new Float32Array(15);
        for (let i = 0; i < 5; i++) bands.set(Kit.colour(P.bands[i]), i * 3);
        // written straight over the cleared target: rgb premultiplied, alpha = transmittance to the sky
        this.p.planet.use().set(frame.uniforms).set({
          uPPos: planet.pos, uPR: planet.radius, uBands: bands, uAtmo: atmo, uType: types[P.type] ?? 0,
          uHasRing: P.rings ? 1 : 0, uRingN: ringN, uPRot: spin, uSeed: (P.seed * 2654435761) >>> 0,
        });
        glu.drawFullscreen();
      }
      glu.depth(true, true);
      this.p.hull.use().set(frame.uniforms).set(light).set(hullU);
      for (let k = 0; k < count; k++) {
        this.p.hull.set({ uModel: frames[k], uSelf: k });
        this.ringMeshes[k].draw();
      }
      this.p.hull.set({ uModel: struct, uSelf: -1 });
      this.spindle.draw();
      this.p.greeble.use().set(frame.uniforms).set(light).set(hullU);
      for (const g of this.greebles) g.mesh.draw(g.count);
      this.p.pod.use().set(frame.uniforms).set(light).set(hullU);
      this.pods.mesh.draw(this.pods.count);
      this.target.resolve();

      /* ---- 2. reduced resolution volume: brain, aura, light shafts */
      glu.resetState();
      glu.framebuffer([this.vol]);
      const neuro = {
        uCoreRot: coreRot, uCoreScale: this.coreScale, uCoreI: L.coreIntensity * flick, uActivity: L.activity, uPulse: L.pulseRate,
        uWaves: w.centers, uWaveI: w.strength, uColCore: bal(colCore), uColSyn: bal(colSyn), uColAccent: bal(colAcc), uColFibre: bal(colFib), uColHeart: colHeart,
      };
      const volToFull = [W / hw, H / hh];
      this.p.volume.use().set(frame.uniforms).set(light).set(neuro).set({
        uDepth: this.target.depth, uBrain: this.brain, uNearFar: nearFar, uVolToFull: volToFull,
        uCoreInv: coreInv, uShafts: L.shafts, uVoxel: (2 * this.coreScale) / this.brain.size, uSeed: this.spec.noiseSeed >>> 0,
        uFold: Math.max(0.4, L.fold ?? 1),
      });
      glu.drawFullscreen();

      /* ---- 3. composite onto the engine target, restoring depth */
      frame.bindTarget();
      glu.resetState();
      glu.blend('transmit');
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true);
      this.p.composite.use().set(frame.uniforms).set({ uScene: this.target.color, uDepth: this.target.depth, uVol: this.vol, uNearFar: nearFar, uVolToFull: volToFull });
      glu.drawFullscreen();

      /* ---- 4. additive light: connectome, synapses, dendrites, beams, lamps, trails */
      glu.depth(true, false);
      glu.blend('additive');
      const volScale = [1 / W, 1 / H];
      this.p.tract.use().set(frame.uniforms).set(neuro).set({ uVol: this.vol, uVolScale: volScale });
      this.tracts.mesh.draw(this.tracts.count);
      this.p.synapse.use().set(frame.uniforms).set(neuro).set({ uVol: this.vol });
      this.synapses.mesh.draw(this.synapses.count);
      if (this.dendrites) {
        this.p.dendrite.use().set(frame.uniforms).set(light).set(neuro).set({ uSplitR: this.coreScale * 1.2, uDend: L.coreIntensity });
        this.dendrites.mesh.draw(this.dendrites.count);
      }
      if (this.beams) {
        this.p.beam.use().set(frame.uniforms).set(light).set(neuro);
        this.beams.mesh.draw(this.beams.count);
      }
      this.p.lamp.use().set(frame.uniforms).set(light).set(neuro).set({ uStruct: struct, uLights: L.lightsIntensity });
      this.lamps.mesh.draw(this.lamps.count);
      const ships = Math.round(this.trails.count * clamp(L.traffic, 0, 1));
      if (ships > 0) {
        this.p.trail.use().set(frame.uniforms).set({ uStruct: struct, uColSyn: colSyn, uWindow: colWin, uColAccent: colAcc });
        this.trails.mesh.draw(ships);
      }
      glu.resetState();
      gl.depthFunc(gl.LEQUAL);
    }

    dispose() {
      const gl = this.glu.gl;
      this.ctx.queue.clear(this);
      this.meshes.forEach((m) => m.dispose());
      this.meshes = [];
      this.target.dispose();
      if (this.vol) { this.vol.dispose(); this.vol = null; }
      if (this.brain) {
        gl.deleteTexture(this.brain.handle);
        this.glu.textureBytes -= Math.round(this.brain.size ** 3 * 4 * 1.15);
        this.brain = null;
      }
      if (this.bakeFbo) { gl.deleteFramebuffer(this.bakeFbo); this.bakeFbo = null; }
      this.baked = false;
    }
  }

  WS.registerFamily('loom', {
    async create(ctx, spec) {
      const inst = new Loom(ctx, spec);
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
