// Asteroid belt renderer ('asteroids' family) and the shared "debris kit" also used by the shattered-world renderer.
//
// Pipeline per frame:  planet pass (into the engine target) -> sun shadow map (central rock + outposts) ->
// 4x MSAA opaque pass into private targets (radiance + coverage, view distance) -> half-res volumetric dust ->
// composite over sky/planet -> soft sprites (lights, engine trails, drill plume).
// Everything is a pure function of spec + uTime.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m3, m4, clamp, lerp, DEG, cubeDir, dirToCube } = WS.core.math;
  const C = WS.core.color;
  const G = WS.core.geometry;
  const rngCreate = WS.core.rng.create;
  const smooth = WS.core.math.smoothstep;

  // =================================================================================================================
  // Shared GLSL chunks
  // =================================================================================================================
  WS.glsl.dbr = `
#include "common"
vec3 dbrRotate(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * (dot(k, v) * (1.0 - c)); }
mat3 dbrRotMat(vec3 k, float a) {
  float c = cos(a), s = sin(a), t = 1.0 - c;
  return mat3(t * k.x * k.x + c, t * k.x * k.y + s * k.z, t * k.x * k.z - s * k.y,
              t * k.x * k.y - s * k.z, t * k.y * k.y + c, t * k.y * k.z + s * k.x,
              t * k.x * k.z + s * k.y, t * k.y * k.z - s * k.x, t * k.z * k.z + c);
}
// airless regolith: Lommel-Seeliger/Lambert blend with an opposition surge. Relative to a sunlit white Lambert surface.
float dbrAirless(float NoL, float NoV, float cosPhase) {
  if (NoL <= 0.0) return 0.0;
  float ls = 2.0 * NoL / max(NoL + max(NoV, 0.0), 1e-3);
  float f = mix(NoL, ls, 0.55 * smoothstep(0.0, 0.25, NoL));
  return f * (1.0 + 0.35 * exp(-(1.0 - cosPhase) * 30.0));
}
`;

  // slope-encoded detail maps: r = height, g/b = dh/du, dh/dv (/3 + .5), a = albedo variation
  WS.glsl.dbrTri = `
vec3 dbrTriW(vec3 n) { vec3 w = abs(n); w = w * w; w = w * w; return w / max(w.x + w.y + w.z, 1e-5); }
vec4 dbrTri(sampler2D tex, vec3 p, vec3 w, out vec3 grad) {
  vec4 x = texture(tex, p.zy), y = texture(tex, p.xz + vec2(0.37, 0.11)), z = texture(tex, p.xy + vec2(0.73, 0.59));
  vec2 gx = (x.gb - 0.5) * 3.0, gy = (y.gb - 0.5) * 3.0, gz = (z.gb - 0.5) * 3.0;
  grad = vec3(0.0, gx.y, gx.x) * w.x + vec3(gy.x, 0.0, gy.y) * w.y + vec3(gz.x, gz.y, 0.0) * w.z;
  return x * w.x + y * w.y + z * w.z;
}
const mat3 DBR_R1 = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.00, 0.48, 0.64, 0.60);
const mat3 DBR_R2 = mat3(0.00, -0.80, -0.60, 0.80, -0.36, 0.48, -0.60, -0.48, 0.64);
const mat3 DBR_R3 = mat3(0.80, 0.36, 0.48, 0.00, 0.80, -0.60, -0.60, 0.48, 0.64);
`;

  // shadow-map lookup with a small rotated Poisson PCF
  WS.glsl.dbrShadow = `
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowMatrix;
uniform vec2 uShadowParams; // x = texel size (uv), y = depth bias
float dbrShadowMap(vec3 wp, float dither) {
  vec4 lp = uShadowMatrix * vec4(wp, 1.0);
  vec3 q = lp.xyz * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float z = q.z - uShadowParams.y;
  float a = dither * 6.2831853; float c = cos(a), s = sin(a); mat2 R = mat2(c, s, -s, c);
  float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = float(i) * 2.3999632; float rr = sqrt((float(i) + 0.5) / 8.0);
    vec2 o = vec2(cos(t), sin(t)) * rr;
    sum += textureGrad(uShadow, vec3(q.xy + R * o * uShadowParams.x * 1.9, z), vec2(0.0), vec2(0.0));
  }
  return sum / 8.0;
}
`;

  // asteroid motion; keep in sync with beltPosition() in JS
  WS.glsl.dbrBelt = `
#include "dbr"
uniform mat3 uBeltBasis;           // columns: radial (toward the star), normal, along-track
uniform float uBeltLen, uShear;
uniform mat3 uHeroRot;             // rotation of the central rock (boulders ride on it)
vec3 dbrBeltPos(vec4 a, vec4 c, vec4 e, float t, out float fade) {
  fade = 1.0;
  int type = int(c.y + 0.5);
  if (type == 0) {
    float x = a.x + 0.35 * c.z * cos(0.021 * t + c.w);
    float y = a.y + c.z * sin(0.021 * t + c.w);
    float v = -1.5 * uShear * a.x + (fract(c.w * 7.31) - 0.5) * 0.016;
    float z = mod(a.z + v * t + 0.5 * uBeltLen, uBeltLen) - 0.5 * uBeltLen;
    fade = 1.0 - smoothstep(0.42 * uBeltLen, 0.497 * uBeltLen, abs(z));
    return uBeltBasis * vec3(x, y, z);
  }
  if (type == 1) return dbrRotate(a.xyz, e.xyz, e.w * t);   // moonlet orbiting the central rock
  if (type == 3) return uHeroRot * a.xyz;                    // boulder on the central rock
  return a.xyz + vec3(0.0, c.z * sin(0.05 * t + c.w), 0.0);  // set pieces and named bodies
}
`;

  // =================================================================================================================
  // Debris kit: render targets, shadow maps, noise/detail textures, sprites, composite, meshes
  // =================================================================================================================
  const Kit = (WS.render.debrisKit = {});

  /** MSAA colour (rgba16f: radiance, coverage) + distance (rg16f: distance*coverage, coverage) + depth, resolved to textures */
  Kit.MsaaTarget = class {
    constructor(ctx, width, height, samples) {
      const gl = (this.gl = ctx.gl);
      const glu = ctx.glu;
      this.width = width; this.height = height;
      const maxS = (fmt) => { const s = gl.getInternalformatParameter(gl.RENDERBUFFER, fmt, gl.SAMPLES); return s && s.length ? s[0] : 0; };
      samples = Math.min(samples, maxS(gl.RGBA16F), maxS(gl.RG16F), maxS(gl.DEPTH_COMPONENT32F));
      if (samples < 2) samples = 0;
      this.samples = samples;
      const rb = (fmt) => {
        const r = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, r);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, width, height);
        return r;
      };
      this.rbColor = rb(gl.RGBA16F); this.rbDist = rb(gl.RG16F); this.rbDepth = rb(gl.DEPTH_COMPONENT32F);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      this.fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.rbColor);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.RENDERBUFFER, this.rbDist);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.rbDepth);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('debris MSAA framebuffer incomplete 0x' + st.toString(16));
      this.color = glu.texture2D({ width, height, format: 'rgba16f', filter: 'nearest' });
      this.dist = glu.texture2D({ width, height, format: 'rg16f', filter: 'nearest' });
      const resolve = (tex) => {
        const f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.handle, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
        return f;
      };
      this.resColor = resolve(this.color);
      this.resDist = resolve(this.dist);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    bind() {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.viewport(0, 0, this.width, this.height);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    clear() {
      const gl = this.gl;
      gl.depthMask(true);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
    }
    resolve() {
      const gl = this.gl, w = this.width, h = this.height;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resColor);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resDist);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.DEPTH_ATTACHMENT]);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    dispose() {
      const gl = this.gl;
      gl.deleteFramebuffer(this.fbo); gl.deleteFramebuffer(this.resColor); gl.deleteFramebuffer(this.resDist);
      gl.deleteRenderbuffer(this.rbColor); gl.deleteRenderbuffer(this.rbDist); gl.deleteRenderbuffer(this.rbDepth);
      this.color.dispose(); this.dist.dispose();
    }
  };

  /** depth-only shadow map with hardware comparison */
  Kit.ShadowMap = class {
    constructor(ctx, size) {
      const gl = (this.gl = ctx.gl);
      this.size = size;
      this.handle = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.handle);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      this.fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.handle, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('shadow framebuffer incomplete 0x' + st.toString(16));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    /** orthographic light matrix covering a sphere (center, radius) */
    matrix(sunDir, center, radius, depthScale = 6) {
      const eye = v3.add(center, v3.scale(sunDir, radius * depthScale * 0.5));
      const up = Math.abs(sunDir[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
      const view = m4.lookAt(eye, center, up);
      const proj = m4.ortho(-radius, radius, -radius, radius, 0.01, radius * depthScale);
      return m4.mul(proj, view);
    }
    begin() {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.viewport(0, 0, this.size, this.size);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.8, 3.0);
    }
    end() { const gl = this.gl; gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    dispose() { this.gl.deleteFramebuffer(this.fbo); this.gl.deleteTexture(this.handle); }
  };

  // ---- icosphere (typed arrays, cached) --------------------------------------------------------------------------
  const icoCache = new Map();
  Kit.icosphere = (sub) => {
    if (icoCache.has(sub)) return icoCache.get(sub);
    const t = (1 + Math.sqrt(5)) / 2;
    const base = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    let idx = new Uint32Array([0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1]);
    const total = 10 * Math.pow(4, sub) + 2;
    const pos = new Float32Array(total * 3);
    let nv = 0;
    for (const b of base) { const l = Math.hypot(...b); pos[nv * 3] = b[0] / l; pos[nv * 3 + 1] = b[1] / l; pos[nv * 3 + 2] = b[2] / l; nv++; }
    for (let s = 0; s < sub; s++) {
      const cache = new Map();
      const next = new Uint32Array(idx.length * 4);
      const mid = (a, b) => {
        const k = a < b ? a * total + b : b * total + a;
        let m = cache.get(k);
        if (m === undefined) {
          m = nv++;
          const x = pos[a * 3] + pos[b * 3], y = pos[a * 3 + 1] + pos[b * 3 + 1], z = pos[a * 3 + 2] + pos[b * 3 + 2];
          const l = Math.hypot(x, y, z);
          pos[m * 3] = x / l; pos[m * 3 + 1] = y / l; pos[m * 3 + 2] = z / l;
          cache.set(k, m);
        }
        return m;
      };
      let o = 0;
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i], b = idx[i + 1], c = idx[i + 2], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        next.set([a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca], o); o += 12;
      }
      idx = next;
    }
    const out = { positions: pos, indices: idx };
    icoCache.set(sub, out);
    return out;
  };

  /** frustum planes [nx,ny,nz,d]*5 from a column-major view-projection matrix (no far plane) */
  Kit.frustum = (m) => {
    const rows = [0, 1, 2, 3].map((i) => [m[i], m[4 + i], m[8 + i], m[12 + i]]);
    const planes = [];
    for (const [a, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1]]) {
      const p = rows[3].map((v, k) => v + s * rows[a][k]);
      const l = Math.hypot(p[0], p[1], p[2]) || 1;
      planes.push(p.map((v) => v / l));
    }
    return planes;
  };
  Kit.visible = (planes, x, y, z, r) => {
    for (let i = 0; i < 5; i++) { const p = planes[i]; if (p[0] * x + p[1] * y + p[2] * z + p[3] < -r) return false; }
    return true;
  };

  // ---- procedural textures ----------------------------------------------------------------------------------------
  const NOISE3_FS = `
#include "hash"
uniform float uSlice, uSize; uniform uint uSeed; out vec4 o;
ivec3 wrap3(ivec3 c, int p) { return c - p * ivec3(floor(vec3(c) / float(p))); }
float pgn(vec3 x, int per, uint seed) {
  vec3 p = floor(x), w = x - p; ivec3 i = ivec3(p);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  float v[8];
  for (int k = 0; k < 8; k++) { ivec3 d = ivec3(k & 1, (k >> 1) & 1, (k >> 2) & 1); v[k] = dot(hash3(wrap3(i + d, per), seed) * 2.0 - 1.0, w - vec3(d)); }
  return mix(mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y), mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y), u.z);
}
float pworley(vec3 x, int per, uint seed) {
  vec3 p = floor(x), f = x - p; ivec3 i = ivec3(p); float d = 8.0;
  for (int c = -1; c <= 1; c++) for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
    ivec3 o3 = ivec3(a, b, c); vec3 r = vec3(o3) + hash3(wrap3(i + o3, per), seed) - f; d = min(d, dot(r, r));
  }
  return sqrt(d);
}
void main() {
  vec3 p = vec3(gl_FragCoord.xy / uSize, (uSlice + 0.5) / uSize);
  uint s = uSeed;
  float pf = pgn(p * 4.0, 4, s) * 0.55 + pgn(p * 8.0, 8, s + 1u) * 0.28 + pgn(p * 16.0, 16, s + 2u) * 0.14 + pgn(p * 32.0, 32, s + 3u) * 0.07;
  float wf = (1.0 - pworley(p * 4.0, 4, s + 4u)) * 0.62 + (1.0 - pworley(p * 8.0, 8, s + 5u)) * 0.26 + (1.0 - pworley(p * 16.0, 16, s + 6u)) * 0.12;
  float ridge = 0.0, amp = 0.55;
  for (int k = 0; k < 4; k++) { int f = 4 << k; float n = max(1.0 - abs(pgn(p * float(f), f, s + 10u + uint(k))) * 1.7, 0.0); ridge += amp * n * n; amp *= 0.5; }
  float p01 = clamp(pf * 1.15 + 0.5, 0.0, 1.0);
  wf = clamp(wf, 0.0, 1.0);
  float pw = clamp((p01 - (1.0 - wf)) / max(wf, 1e-3), 0.0, 1.0);
  o = vec4(pw, p01, clamp(ridge, 0.0, 1.0), wf);
}`;

  /** tileable 3D noise: r perlin-worley, g perlin fbm, b ridged, a worley fbm */
  Kit.noise3D = (ctx, size, seed) => {
    const { gl, glu } = ctx;
    const prog = WS.core.Passes.screen(glu, NOISE3_FS, { name: 'debris-noise3d' });
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, tex);
    const levels = Math.floor(Math.log2(size)) + 1;
    gl.texStorage3D(gl.TEXTURE_3D, levels, gl.RGBA8, size, size, size);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    const fbo = gl.createFramebuffer();
    return {
      handle: tex, size, program: prog,
      /** render slices [from, to) */
      slices(from, to) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, size, size);
        glu.resetState();
        prog.use().set({ uSize: size, uSeed: seed >>> 0 });
        for (let z = from; z < to; z++) {
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
          prog.set({ uSlice: z });
          glu.drawFullscreen();
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      },
      finish() {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_3D, tex);
        gl.generateMipmap(gl.TEXTURE_3D);
        gl.bindTexture(gl.TEXTURE_3D, null);
      },
      dispose() { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); },
    };
  };

  const DETAIL_FS = `
#include "common"
#include "hash"
uniform float uSize; uniform uint uSeed; uniform int uKind; out vec4 o;
ivec2 wrap2(ivec2 c, int p) { return c - p * ivec2(floor(vec2(c) / float(p))); }
vec3 h2(ivec2 c, int p, uint s) { return hash3(ivec3(wrap2(c, p), int(s)), uSeed + s * 7919u); }
float pn2(vec2 x, int per, uint s) {
  ivec2 i = ivec2(floor(x)); vec2 f = fract(x); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(h2(i, per, s).xy * 2.0 - 1.0, f), b = dot(h2(i + ivec2(1, 0), per, s).xy * 2.0 - 1.0, f - vec2(1, 0));
  float c = dot(h2(i + ivec2(0, 1), per, s).xy * 2.0 - 1.0, f - vec2(0, 1)), d = dot(h2(i + ivec2(1, 1), per, s).xy * 2.0 - 1.0, f - vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float craterLayer(vec2 uv, int N, float prob, float depthK, uint s, inout float alb) {
  vec2 q = uv * float(N); ivec2 ic = ivec2(floor(q)); vec2 f = fract(q); float h = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 c = ic + ivec2(i, j);
    vec3 r = h2(c, N, s); if (r.z > prob) continue;
    vec3 r2 = h2(c, N, s + 1u);
    vec2 dv = f - (vec2(i, j) + r.xy * 0.8 + 0.1);
    float R = 0.1 + 0.45 * r2.x * r2.x;
    float ang = atan(dv.y, dv.x + 1e-5);
    float wob = 1.0 + 0.07 * sin(ang * 3.0 + r2.y * 40.0) + 0.05 * sin(ang * 5.0 + r2.z * 60.0);
    float x = length(dv) / (R * wob);
    if (x > 1.9) continue;
    float soft = 0.35 + 0.65 * r2.z;
    float prof = (x < 1.0 ? -(1.0 - pow(x, 2.0 + 3.0 * r2.y)) : 0.0) + 0.24 * (x < 1.0 ? exp(-(1.0 - x) * (1.0 - x) * 18.0) : exp(-(x - 1.0) * (x - 1.0) * 9.0));
    h += prof * R / float(N) * depthK * soft;
    float fresh = step(0.86, r2.y);
    alb += exp(-pow2((x - 1.0) * 3.5)) * (0.035 + 0.14 * fresh) - (x < 0.75 ? 0.035 * soft : 0.0) + fresh * exp(-max(x - 1.0, 0.0) * 2.8) * 0.06;
  }
  return h;
}
float boulderLayer(vec2 uv, int N, float prob, float hK, uint s, inout float alb) {
  vec2 q = uv * float(N); ivec2 ic = ivec2(floor(q)); vec2 f = fract(q); float h = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 c = ic + ivec2(i, j);
    vec3 r = h2(c, N, s); if (r.z > prob) continue;
    vec3 r2 = h2(c, N, s + 1u);
    vec2 dv = f - (vec2(i, j) + r.xy * 0.8 + 0.1);
    float ca = cos(r2.y * 6.28), sa = sin(r2.y * 6.28); dv = mat2(ca, sa, -sa, ca) * dv;
    dv.y *= 1.0 + r2.z * 0.8;
    float R = 0.05 + 0.24 * r2.x * r2.x * r2.x;
    float ang = atan(dv.y, dv.x + 1e-5);
    float wob = 1.0 + 0.22 * sin(ang * 3.0 + r2.y * 31.0) + 0.14 * sin(ang * 5.0 + r2.z * 17.0);
    float x = length(dv) / (R * wob);
    if (x >= 1.0) continue;
    float b = sqrt(1.0 - x * x) * (0.75 + 0.25 * pn2(uv * float(N * 6), N * 6, s + 2u) * 2.0);
    h = max(h, b * R / float(N) * hK);
    alb += (0.06 + 0.08 * r.y) * (1.0 - x * x) - 0.03;
  }
  return h;
}
float heightA(vec2 uv, out float alb) {
  alb = 0.5;
  float h = (pn2(uv * 4.0, 4, 3u) * 0.55 + pn2(uv * 9.0, 9, 4u) * 0.28 + pn2(uv * 19.0, 19, 5u) * 0.13) * 0.022;
  h += craterLayer(uv, 3, 0.45, 0.42, 11u, alb);
  h += craterLayer(uv, 7, 0.5, 0.45, 23u, alb);
  h += craterLayer(uv, 17, 0.55, 0.45, 37u, alb);
  h += craterLayer(uv, 41, 0.62, 0.42, 51u, alb);
  h += boulderLayer(uv, 11, 0.28, 0.75, 71u, alb);
  h += boulderLayer(uv, 29, 0.42, 0.8, 83u, alb);
  h += boulderLayer(uv, 71, 0.55, 0.8, 97u, alb);
  h += pn2(uv * 128.0, 128, 6u) * 0.0017 + pn2(uv * 256.0, 256, 7u) * 0.0008;
  alb += pn2(uv * 5.0, 5, 8u) * 0.16 + pn2(uv * 31.0, 31, 9u) * 0.09 + pn2(uv * 113.0, 113, 10u) * 0.07;
  return h;
}
vec4 vor(vec2 uv, int N, uint s) {   // x = F1, y = F2-F1, z = facet height, w = id
  vec2 q = uv * float(N); ivec2 ic = ivec2(floor(q)); vec2 f = fract(q);
  float d1 = 8.0, d2 = 8.0; vec2 best = vec2(0.0); vec3 bh = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 c = ic + ivec2(i, j); vec3 r = h2(c, N, s);
    vec2 dv = f - (vec2(i, j) + r.xy);
    float d = dot(dv, dv);
    if (d < d1) { d2 = d1; d1 = d; best = dv; bh = h2(c, N, s + 1u); } else if (d < d2) d2 = d;
  }
  float facet = dot(bh.xy - 0.5, best) + (bh.z - 0.5) * 0.35;
  return vec4(sqrt(d1), sqrt(d2) - sqrt(d1), facet, bh.x);
}
float heightB(vec2 uv, out float alb) {
  alb = 0.5;
  vec2 w = vec2(pn2(uv * 7.0, 7, 21u), pn2(uv * 7.0, 7, 22u)) * 0.06 + vec2(pn2(uv * 23.0, 23, 23u), pn2(uv * 23.0, 23, 24u)) * 0.018;
  float h = 0.0;
  vec4 a = vor(uv + w, 4, 31u), b = vor(uv + w * 0.6, 11, 33u), c = vor(uv + w * 0.3, 31, 35u);
  h += a.z * 0.085 - exp(-pow2(a.y / 0.05)) * 0.008 * step(0.3, a.w);
  h += b.z * 0.042 - exp(-pow2(b.y / 0.07)) * 0.0032 * step(0.55, b.w);
  h += c.z * 0.014 - exp(-pow2(c.y / 0.09)) * 0.001 * step(0.65, c.w);
  float rid = 1.0 - abs(pn2(uv * 13.0 + w * 20.0, 13, 41u) * 1.8);
  h += rid * rid * 0.007;
  h += pn2(uv * 64.0, 64, 43u) * 0.0025 + pn2(uv * 160.0, 160, 44u) * 0.001;
  alb += (a.w - 0.5) * 0.2 + (b.w - 0.5) * 0.11 + exp(-pow2(a.y / 0.03)) * 0.05 * step(0.3, a.w) + pn2(uv * 47.0, 47, 45u) * 0.08;
  return h;
}
float H(vec2 uv, out float alb) { return uKind == 0 ? heightA(uv, alb) : heightB(uv, alb); }
void main() {
  vec2 uv = gl_FragCoord.xy / uSize; float e = 1.0 / uSize;
  float alb, a2;
  float h = H(uv, alb);
  float sx = (H(uv + vec2(e, 0.0), a2) - H(uv - vec2(e, 0.0), a2)) / (2.0 * e);
  float sy = (H(uv + vec2(0.0, e), a2) - H(uv - vec2(0.0, e), a2)) / (2.0 * e);
  o = vec4(clamp(h * 6.0 + 0.5, 0.0, 1.0), clamp(sx / 3.0 + 0.5, 0.0, 1.0), clamp(sy / 3.0 + 0.5, 0.0, 1.0), clamp(alb, 0.0, 1.0));
}`;

  /** returns {regolith, fracture, bake(kind)} tileable detail textures (mipmapped) */
  Kit.detailMaps = (ctx, seed, size) => {
    const { glu } = ctx;
    const prog = WS.core.Passes.screen(glu, DETAIL_FS, { name: 'debris-detail' });
    const mk = () => glu.texture2D({ width: size, height: size, format: 'rgba8', mipmaps: true, wrap: 'repeat', aniso: 8 });
    const set = {
      program: prog, regolith: mk(), fracture: mk(),
      bake(kind) {
        const tex = kind === 0 ? set.regolith : set.fracture;
        glu.framebuffer([tex]);
        glu.resetState();
        prog.use().set({ uSize: size, uSeed: (seed + kind * 101) >>> 0, uKind: kind });
        glu.drawFullscreen();
        tex.generateMipmaps();
      },
      dispose() { set.regolith.dispose(); set.fracture.dispose(); },
    };
    return set;
  };

  // ---- composite of private opaque + volumetric buffers over the engine target -----------------------------------------
  const COMPOSITE_FS = `
uniform sampler2D uColor, uDist, uVol;
uniform vec2 uFull, uHalf;
out vec4 o;
float dist(ivec2 p) { vec2 d = texelFetch(uDist, p, 0).rg; return d.g > 0.002 ? d.r / d.g : 6e4; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uColor, p, 0);
  float dc = c.a > 0.5 ? dist(p) : 6e4;
  vec2 h = gl_FragCoord.xy * uHalf / uFull - 0.5;
  ivec2 i0 = ivec2(floor(h)); vec2 f = h - vec2(i0);
  vec4 sum = vec4(0.0); float wsum = 0.0;
  ivec2 hmax = ivec2(uHalf) - 1;
  for (int k = 0; k < 4; k++) {
    ivec2 o2 = ivec2(k & 1, k >> 1);
    ivec2 q = clamp(i0 + o2, ivec2(0), hmax);
    ivec2 fq = ivec2((vec2(q) + 0.5) * uFull / uHalf);
    float dq = dist(fq);
    float bw = (o2.x == 1 ? f.x : 1.0 - f.x) * (o2.y == 1 ? f.y : 1.0 - f.y) + 0.02;
    float w = bw / (0.02 + abs(log(max(dq, 1e-3)) - log(max(dc, 1e-3))) * 4.0);
    sum += texelFetch(uVol, q, 0) * w; wsum += w;
  }
  vec4 vol = sum / max(wsum, 1e-5);
  o = vec4(vol.rgb + vol.a * c.rgb, vol.a * (1.0 - c.a));
}`;
  // depth-aware 3x3 tent over the half resolution volume: hides the ray-march dither while the image is animating
  // (stills average jittered frames instead)
  const VOLFILTER_FS = `
uniform sampler2D uVol, uDist;
uniform vec2 uFull, uHalf;
out vec4 o;
float dist(ivec2 q) { vec2 d = texelFetch(uDist, ivec2((vec2(q) + 0.5) * uFull / uHalf), 0).rg; return d.g > 0.002 ? d.r / d.g : 6e4; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), hmax = ivec2(uHalf) - 1;
  float lc = log(max(dist(p), 1e-3));
  vec4 sum = vec4(0.0); float w = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 q = clamp(p + ivec2(i, j), ivec2(0), hmax);
    float k = float((2 - abs(i)) * (2 - abs(j))) / (1.0 + abs(log(max(dist(q), 1e-3)) - lc) * 12.0);
    sum += texelFetch(uVol, q, 0) * k; w += k;
  }
  o = sum / w;
}`;
  Kit.volumeFilterProgram = (glu) => WS.core.Passes.screen(glu, VOLFILTER_FS, { name: 'debris-volume-filter' });
  /** filters 'vol' into 'target' and returns the texture to composite */
  Kit.filterVolume = (ctx, prog, msaa, vol, target) => {
    ctx.glu.framebuffer([target]);
    ctx.glu.resetState();
    prog.use().set({ uVol: vol, uDist: msaa.dist, uFull: [msaa.width, msaa.height], uHalf: [vol.width, vol.height] });
    ctx.glu.drawFullscreen();
    return target;
  };
  Kit.compositeProgram = (glu) => WS.core.Passes.screen(glu, COMPOSITE_FS, { name: 'debris-composite' });
  Kit.composite = (ctx, prog, msaa, vol) => {
    ctx.glu.blend('transmit');
    prog.use().set({ uColor: msaa.color, uDist: msaa.dist, uVol: vol, uFull: [msaa.width, msaa.height], uHalf: [vol.width, vol.height] });
    ctx.glu.drawFullscreen();
    ctx.glu.blend('none');
  };

  // ---- soft sprites: glows (kind 0), streaks (kind 1), lit puffs (kind 2) -------------------------------------------
  const SPRITE_VS = `
#include "frame"
layout(location = 0) in vec2 aQ;
layout(location = 4) in vec4 aA; layout(location = 5) in vec4 aB; layout(location = 6) in vec4 aC;
out vec2 vQ; out vec4 vC; out float vDist; flat out float vKind; out float vSoft; flat out float vSeed;
void main() {
  vec3 p0 = aA.xyz, p1 = aB.xyz; float size = aA.w, kind = floor(aB.w);
  vSeed = fract(aB.w);
  float px = pixelAngle() * max(length(p0 - uCamPos), 1e-3);
  float fade = 1.0;
  float minSize = px * 1.25;
  if (size < minSize) { fade = (kind > 0.5 && kind < 1.5) ? size / minSize : (size * size) / (minSize * minSize); size = minSize; }
  vec3 pos;
  if (kind > 0.5 && kind < 1.5) {
    vec3 axis = p1 - p0; float len = length(axis); vec3 ad = len > 1e-6 ? axis / len : uCamRight;
    vec3 view = normalize((p0 + p1) * 0.5 - uCamPos);
    vec3 side = cross(ad, view);
    side *= inversesqrt(max(dot(side, side), 1e-12));
    pos = mix(p0, p1, aQ.x * 0.5 + 0.5) + side * aQ.y * size;
  } else pos = p0 + (uCamRight * aQ.x + uCamUp * aQ.y) * size;
  vQ = aQ; vC = vec4(aC.rgb, aC.a); if (kind < 1.5) vC.rgb *= fade; else vC.a *= fade;
  if (kind > 0.5 && kind < 1.5) vC.rgb *= mix(1.0, vSeed * 1.01, aQ.x * 0.5 + 0.5);
  vKind = kind; vDist = length(pos - uCamPos); vSoft = size;
  gl_Position = uViewProj * vec4(pos, 1.0);
}`;
  const SPRITE_FS = `
#include "common"
uniform sampler2D uDist;
in vec2 vQ; in vec4 vC; in float vDist; flat in float vKind; in float vSoft; flat in float vSeed; out vec4 o;
void main() {
  vec2 d = texelFetch(uDist, ivec2(gl_FragCoord.xy), 0).rg;
  float vis = 1.0;
  if (d.g > 0.002) { float sd = d.r / d.g; vis = 1.0 - d.g * (1.0 - clamp((sd - vDist) / max(vSoft, 1e-4) + 0.5, 0.0, 1.0)); }
  if (vis <= 0.001) discard;
  if (vKind < 0.5) {
    float r2 = dot(vQ, vQ);
    float a = max(exp(-r2 * 4.5) - exp(-4.5), 0.0) + 0.25 * max(exp(-r2 * 40.0), 0.0);
    o = vec4(vC.rgb * a * vC.a * vis, 1.0);
  } else if (vKind < 1.5) {
    float a = max(exp(-vQ.y * vQ.y * 5.0) - exp(-5.0), 0.0);
    o = vec4(vC.rgb * a * vC.a * vis, 1.0);
  } else {
    float r2 = dot(vQ, vQ); if (r2 > 1.0) discard;
    vec2 q = vQ * 2.3 + vSeed * 17.0;
    float n = sin(q.x * 2.1 + sin(q.y * 3.3)) * sin(q.y * 1.7 + sin(q.x * 2.9));
    float a = clamp((1.0 - r2) * (1.0 - r2) * (0.75 + 0.5 * n), 0.0, 1.0) * vC.a * vis;
    o = vec4(vC.rgb * a, 1.0 - a);
  }
}`;
  Kit.Sprites = class {
    constructor(ctx, capacity = 4096) {
      const { gl, glu } = ctx;
      this.ctx = ctx;
      this.capacity = capacity;
      this.data = new Float32Array(capacity * 12);
      this.count = 0;
      this.prog = WS.core.Passes.program(glu, SPRITE_VS, SPRITE_FS, { name: 'debris-sprites' });
      this.buf = gl.createBuffer();
      const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
      this.mesh = glu.mesh({
        attributes: [
          { loc: 0, data: quad, size: 2 },
          { loc: 4, buffer: this.buf, size: 4, stride: 48, offset: 0, divisor: 1 },
          { loc: 5, buffer: this.buf, size: 4, stride: 48, offset: 16, divisor: 1 },
          { loc: 6, buffer: this.buf, size: 4, stride: 48, offset: 32, divisor: 1 },
        ],
        count: 6,
      });
    }
    clear() { this.count = 0; }
    /** kind 0 glow, 1 streak (p0->p1, intensity ramps from 1 to 'seed' along it), 2 puff */
    add(p0, size, color, alpha = 1, kind = 0, p1 = p0, seed = 0) {
      if (this.count >= this.capacity) return;
      const o = this.count * 12, d = this.data;
      d[o] = p0[0]; d[o + 1] = p0[1]; d[o + 2] = p0[2]; d[o + 3] = size;
      d[o + 4] = p1[0]; d[o + 5] = p1[1]; d[o + 6] = p1[2]; d[o + 7] = kind + (seed % 1) * 0.99;
      d[o + 8] = color[0]; d[o + 9] = color[1]; d[o + 10] = color[2]; d[o + 11] = alpha;
      this.count++;
    }
    draw(frame, distTex) {
      if (!this.count) return;
      const { gl, glu } = this.ctx;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.count * 12), gl.DYNAMIC_DRAW);
      glu.blend('transmit');
      this.prog.use().set(frame.uniforms).set({ uDist: distTex });
      gl.bindVertexArray(this.mesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
      gl.bindVertexArray(null);
      glu.blend('none');
    }
    dispose() { this.mesh.dispose(); }
  };

  Kit.qualitySamples = (q) => (q.id === 'low' ? 0 : q.id === 'medium' ? 2 : 4);

  // =================================================================================================================
  // Rock shapes: analytic radial functions baked into radius / normal+AO / albedo cube maps
  // =================================================================================================================
  const MAX_CRATERS = 32, MAX_PLANES = 18;
  const SHAPE_COMMON = `
#include "noise"
#include "cube"
uniform int uFace; uniform float uFaceSize;
uniform vec4 uShapeA;             // ellipsoid axes, equatorial ridge
uniform vec4 uLobes[4]; uniform int uLobeN;
uniform vec4 uPlanes[${MAX_PLANES}]; uniform int uPlaneN;
uniform vec4 uCraters[${MAX_CRATERS}], uCraterP[${MAX_CRATERS}]; uniform int uCraterN;
uniform vec4 uAmp;                // lumps, mid, ridges, boulders
uniform vec4 uFrq;                // lumps, mid, ridges, boulders
uniform vec4 uCell;               // cell crater depth, base frequency, density, groove depth
uniform vec4 uGroove;             // groove axis, frequency
uniform vec4 uSite[3], uSiteP[3]; uniform int uSiteN;   // dir + angular radius; type, depth, flatten
uniform uint uSeed;
struct Surf { float r; float cav; float fresh; float face; float boulder; };

float bowlProfile(float x, float flatF, float rimR) {
  float s = clamp((x - flatF) / max(1.0 - flatF, 1e-3), 0.0, 1.0);
  float bowl = x < 1.0 ? -(1.0 - s * s) : 0.0;
  float rim = rimR * (x < 1.0 ? exp(-(1.0 - x) * (1.0 - x) * 28.0) : 0.65 * exp(-(x - 1.0) * (x - 1.0) * 16.0) + 0.35 * exp(-(x - 1.0) * 3.2));
  return bowl + rim;
}
Surf baseShape(vec3 d) {
  Surf s; s.cav = 0.0; s.fresh = 0.0; s.face = 0.0; s.boulder = 0.0;
  vec3 axes = uShapeA.xyz;
  float r = 1.0 / length(d / axes);
  if (uLobeN > 0) {
    r = 0.05;
    for (int k = 0; k < uLobeN; k++) {
      vec3 c = uLobes[k].xyz; float R = uLobes[k].w;
      float b = dot(d, c), disc = b * b - dot(c, c) + R * R;
      if (disc > 0.0) { float t = b + sqrt(disc); if (t > 0.0) r = smax(r, t * (1.0 / length(d / axes)), 0.09); }
    }
  }
  r += uShapeA.w * exp(-pow2(d.y / 0.17)) * (0.75 + 0.5 * gnoise(d * 6.0, uSeed + 5u));
  vec3 off = vec3(float(uSeed % 97u), float(uSeed % 89u), float(uSeed % 83u)) * 0.37;
  r *= 1.0 + uAmp.x * fbm(d * uFrq.x + off, 4, 0.55, uSeed + 11u) * 2.0;
  for (int k = 0; k < uPlaneN; k++) {
    vec3 n = uPlanes[k].xyz; float c = dot(d, n);
    if (c > 0.12) {
      float rp = uPlanes[k].w / c;
      float f = smoothstep(0.0, 0.05, r - rp);
      s.face = max(s.face, f * (0.5 + 0.5 * step(0.5, fract(float(k) * 0.618))));
      r = smin(r, rp, 0.025);
    }
  }
  r *= 1.0 + uAmp.y * fbm(d * uFrq.y + off.zxy, 5, 0.55, uSeed + 23u) * 2.0;
  float rid = ridged(d * uFrq.z + off.yzx, 5, 0.55, uSeed + 31u);
  r += uAmp.z * (rid - 0.42) * (1.0 - 0.6 * s.face);
  // listed craters (oldest first)
  for (int k = 0; k < uCraterN; k++) {
    vec4 c = uCraters[k], p = uCraterP[k];
    float cd = dot(d, c.xyz);
    if (cd < cos(min(c.w * 2.6, 3.1))) continue;
    float ang = acos(clamp(cd, -1.0, 1.0));
    ang *= 1.0 + 0.16 * gnoise(d * (2.2 / max(c.w, 0.05)), uSeed + 41u + uint(k));
    float x = ang / c.w;
    float prof = bowlProfile(x, p.y, p.z);
    float h = p.x * prof;
    // fresher craters overwrite older relief inside the rim
    r += h;
    s.cav = max(s.cav * smoothstep(0.7, 1.0, x), x < 1.0 ? (1.0 - x * x) * saturate(p.x / c.w * 5.0) : 0.0);
    if (p.w > 0.01) {
      vec3 t1 = normalize(cross(c.xyz, vec3(0.31, 0.89, 0.33))), t2 = cross(c.xyz, t1);
      float az = atan(dot(d, t2), dot(d, t1) + 1e-5);
      float ray = pow(saturate(0.5 + 1.3 * gnoise(vec3(cos(az) * 4.0, sin(az) * 4.0, float(k) * 3.1), uSeed + 51u)), 3.0);
      float ej = x < 1.0 ? 0.55 + 0.45 * smoothstep(0.55, 1.0, x) : exp(-(x - 1.0) * 1.1) * (0.35 + 1.1 * ray);
      s.fresh = max(s.fresh, p.w * ej * smoothstep(2.6, 1.6, x));
    }
    s.face *= smoothstep(0.6, 1.0, x);
  }
  // linear grooves
  if (uCell.w > 0.0) {
    float g = dot(d, uGroove.xyz) * uGroove.w + 0.55 * gnoise(d * 3.0, uSeed + 61u);
    float reg = smoothstep(0.02, 0.35, gnoise(d * 1.4 + 3.0, uSeed + 62u));
    float groove = pow(max(0.5 + 0.5 * cos(g * 6.2831853), 0.0), 40.0) * (0.6 + 0.8 * saturate(0.5 + gnoise(d * 17.0, uSeed + 63u)));
    r -= uCell.w * groove * reg;
    s.cav = max(s.cav, groove * reg * 0.5);
  }
  // cellular crater population, three octaves
  for (int o = 0; o < 3; o++) {
    float fq = uCell.y * pow(2.25, float(o));
    vec3 q = d * fq; ivec3 ip = ivec3(floor(q));
    uint sd = uSeed + uint(o) * 977u + 3u;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec3 c = ip + ivec3(i, j, k);
      vec3 h = hash3(c, sd);
      if (h.x > uCell.z) continue;
      vec3 ctr = vec3(c) + 0.2 + 0.6 * hash3(c, sd + 91u);
      float L = length(ctr); if (abs(L - fq) > 0.8) continue;
      vec3 cd = ctr / L * fq;
      float R = 0.12 + 0.42 * h.y * h.y;
      float x = length(q - cd) / R;
      if (x > 1.8) continue;
      float prof = bowlProfile(x, h.z > 0.82 ? 0.35 : 0.0, 0.22);
      float depth = R / fq * 0.3 * uCell.x * (0.45 + 0.55 * h.z);
      r += depth * prof;
      if (x < 1.0) s.cav = max(s.cav, (1.0 - x * x) * 0.6 * (0.4 + 0.6 * h.z));
      if (h.z > 0.94) s.fresh = max(s.fresh, exp(-max(x - 1.0, 0.0) * 2.4) * 0.65 * smoothstep(1.8, 1.2, x));
    }
  }
  // boulder fields
  float patchy = smoothstep(-0.15, 0.25, gnoise(d * 2.1 + 7.0, uSeed + 71u));
  for (int o = 0; o < 2; o++) {
    float fq = uFrq.w * (o == 0 ? 1.0 : 2.4);
    vec3 q = d * fq; ivec3 ip = ivec3(floor(q));
    uint sd = uSeed + uint(o) * 577u + 211u;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec3 c = ip + ivec3(i, j, k);
      vec3 h = hash3(c, sd);
      if (h.x > 0.5 * (0.35 + 0.65 * patchy)) continue;
      vec3 ctr = vec3(c) + 0.2 + 0.6 * hash3(c, sd + 17u);
      float L = length(ctr); if (abs(L - fq) > 0.7) continue;
      vec3 cd = ctr / L * fq;
      float R = 0.08 + 0.3 * h.y * h.y * h.y;
      vec3 dv = q - cd;
      float x = length(dv) / (R * (1.0 + 0.45 * gnoise(dv * (2.5 / R), sd + 5u)));
      if (x >= 1.0) continue;
      float b = sqrt(1.0 - x * x);
      r += uAmp.w * R / fq * b * (0.55 + 0.45 * h.z);
      s.boulder = max(s.boulder, b);
    }
  }
  s.r = r;
  return s;
}
Surf shapeAt(vec3 d) {
  Surf s = baseShape(d);
  for (int k = 0; k < uSiteN; k++) {
    float ang = acos(clamp(dot(d, uSite[k].xyz), -1.0, 1.0));
    float R = uSite[k].w;
    if (ang > R * 1.5) continue;
    float edge = ang * (1.0 + 0.18 * gnoise(d * (3.0 / R), uSeed + 81u));
    float r0 = uSiteP[k].w;
    if (uSiteP[k].x < 0.5) {              // levelled building pad
      float w = 1.0 - smoothstep(R * 0.8, R * 1.25, edge);
      s.r = mix(s.r, r0, w); s.cav *= 1.0 - w; s.boulder *= 1.0 - w; s.face = mix(s.face, 0.35, w);
    } else {                               // terraced open-pit mine
      float x = edge / R;
      float w = 1.0 - smoothstep(0.95, 1.35, x);
      float steps = clamp(floor((1.0 - x) * 5.0) + smoothstep(0.75, 1.0, fract((1.0 - x) * 5.0)), 0.0, 4.0) / 4.0;
      float pit = r0 - uSiteP[k].y * steps + 0.004 * exp(-pow2((x - 1.08) * 9.0));
      s.r = mix(s.r, pit, w);
      s.fresh = max(s.fresh, w * 0.7); s.cav = mix(s.cav, steps * 0.5, w); s.boulder *= 1.0 - w; s.face = mix(s.face, 0.8, w);
    }
  }
  return s;
}`;

  const SHAPE_RADIUS_FS = SHAPE_COMMON + `
out vec4 o;
void main() {
  vec3 d = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  o = vec4(shapeAt(d).r, 0.0, 0.0, 1.0);
}`;

  // surface maps in two passes: one shape evaluation per texel (radius + material masks) ...
  const SHAPE_MASK_FS = SHAPE_COMMON + `
layout(location = 0) out vec4 oRadius;
layout(location = 1) out vec4 oMask;
void main() {
  vec3 d = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  Surf s = shapeAt(d);
  float v = 0.5 + 0.42 * fbm(d * 2.3 + 1.7, 4, 0.55, uSeed + 101u) + 0.24 * fbm(d * 11.0, 4, 0.6, uSeed + 102u)
          + 0.1 * fbm(d * 41.0, 3, 0.6, uSeed + 105u) + s.boulder * 0.07 - s.cav * 0.1
          - 0.2 * smoothstep(0.12, 0.34, fbm(d * 5.5 + 9.0, 4, 0.6, uSeed + 106u));
  float mixc = smoothstep(-0.12, 0.2, fbm(d * 1.7 + 4.0, 4, 0.55, uSeed + 103u) + 0.1 * gnoise(d * 13.0, uSeed + 104u) - s.face * 0.1);
  oRadius = vec4(s.r, 0.0, 0.0, 1.0);
  oMask = vec4(saturate(v), mixc, saturate(s.fresh + s.face * 0.45 + s.boulder * 0.12), saturate(s.cav));
}`;
  // ... then normals, ambient occlusion and ridge brightening from the baked radius
  const SHAPE_FINISH_FS = `
#include "common"
#include "cube"
uniform int uFace; uniform float uFaceSize;
uniform samplerCube uR, uM;
layout(location = 0) out vec4 oNormal;
layout(location = 1) out vec4 oAlbedo;
void main() {
  vec3 d = cubeDir(uFace, gl_FragCoord.xy / uFaceSize);
  vec3 e1 = normalize(abs(d.y) < 0.99 ? cross(d, vec3(0.0, 1.0, 0.0)) : cross(d, vec3(1.0, 0.0, 0.0))), e2 = cross(d, e1);
  float h = 1.35 / uFaceSize;
  vec3 a = normalize(d + e1 * h), b = normalize(d - e1 * h), c = normalize(d + e2 * h), e = normalize(d - e2 * h);
  float ra = textureLod(uR, a, 0.0).r, rb = textureLod(uR, b, 0.0).r, rc = textureLod(uR, c, 0.0).r, re = textureLod(uR, e, 0.0).r;
  float r = textureLod(uR, d, 0.0).r;
  vec4 m = textureLod(uM, d, 0.0);
  vec3 n = normalize(cross(a * ra - b * rb, c * rc - e * re));
  if (dot(n, d) < 0.0) n = -n;
  float curv = (ra + rb + rc + re) * 0.25 - r;
  float ao = clamp(1.0 - max(curv, 0.0) / (h * 0.55) - m.a * 0.28, 0.25, 1.0);
  float convex = saturate(-curv / (h * 0.5));
  oNormal = vec4(n * 0.5 + 0.5, ao);
  oAlbedo = vec4(saturate(m.r + convex * 0.12), m.g, saturate(m.b + convex * 0.2), m.a);
}`;

  Kit.shapePrograms = (glu) => ({
    radius: WS.core.Passes.screen(glu, SHAPE_RADIUS_FS, { name: 'debris-shape-radius' }),
    mask: WS.core.Passes.screen(glu, SHAPE_MASK_FS, { name: 'debris-shape-mask' }),
    finish: WS.core.Passes.screen(glu, SHAPE_FINISH_FS, { name: 'debris-shape-finish' }),
  });

  /** random shape parameters for a family kind */
  function shapeParams(kind, rng, extra = {}) {
    const p = { axes: [1, 1, 1], eq: 0, lobes: [], planes: [], craters: [], amp: [0.08, 0.03, 0.02, 0.8], frq: [1.4, 4.0, 2.2, 9], cell: [1.0, 3.2, 0.55, 0], groove: [0, 1, 0, 6], seed: rng.int(1, 1 << 30) };
    const crater = (aMin, aMax, n, freshP = 0.12) => {
      for (let i = 0; i < n; i++) {
        const u = rng.next();
        const a = aMin * Math.pow(aMax / aMin, u * u);
        p.craters.push({ dir: rng.unitVector(), a, depth: a * rng.range(0.13, 0.24), flat: a > 0.35 ? rng.range(0.15, 0.45) : 0, rim: rng.range(0.18, 0.34), fresh: rng.chance(freshP) ? rng.range(0.6, 1) : 0 });
      }
    };
    const planes = (n, lo, hi) => { for (let i = 0; i < n; i++) p.planes.push({ n: rng.unitVector(), o: rng.range(lo, hi) }); };
    switch (kind) {
      case 'potato':
        p.axes = [rng.range(1.0, 1.16), rng.range(0.7, 0.86), rng.range(0.76, 0.9)];
        p.amp = [0.11, 0.032, 0.015, 0.75]; crater(0.12, 0.62, 16); p.planes = []; planes(rng.int(0, 2), 0.72, 0.85); break;
      case 'shard':
        p.axes = [rng.range(1.05, 1.3), rng.range(0.7, 0.95), rng.range(0.7, 0.95)];
        p.amp = [0.05, 0.018, 0.012, 0.35]; planes(14, 0.58, 0.92); crater(0.08, 0.25, 5, 0.2); p.cell = [0.5, 4.0, 0.35, 0]; break;
      case 'rubble':
        p.axes = [1.0, rng.range(0.82, 0.9), 1.0]; p.eq = rng.range(0.1, 0.17);
        p.amp = [0.07, 0.025, 0.01, 1.7]; p.frq = [1.6, 5, 2.5, 7]; crater(0.15, 0.4, 6); p.cell = [0.55, 3.6, 0.4, 0]; break;
      case 'binary': {
        const a = rng.range(0.34, 0.45);
        p.lobes = [{ c: [a, 0, 0], r: rng.range(0.72, 0.78) }, { c: [-a - 0.12, rng.range(-0.08, 0.08), rng.range(-0.08, 0.08)], r: rng.range(0.52, 0.62) }];
        p.axes = [1.06, 0.92, 0.95]; p.amp = [0.07, 0.03, 0.015, 0.9]; crater(0.1, 0.42, 14); break;
      }
      case 'cratered':
        p.axes = [rng.range(0.98, 1.08), rng.range(0.84, 0.94), rng.range(0.88, 0.98)];
        p.amp = [0.06, 0.025, 0.008, 0.6]; crater(0.55, 0.85, 3, 0.05); crater(0.08, 0.3, 22, 0.16); p.cell = [1.15, 3.4, 0.65, 0]; break;
      case 'slab':
        p.axes = [rng.range(1.12, 1.3), rng.range(0.55, 0.66), rng.range(0.8, 0.95)];
        p.amp = [0.07, 0.03, 0.045, 0.8]; planes(5, 0.55, 0.9); crater(0.12, 0.4, 10);
        p.cell = [0.85, 3.4, 0.5, 0.016]; p.groove = [...v3.normalize([rng.range(-1, 1), rng.range(-0.4, 0.4), rng.range(-1, 1)]), rng.range(5, 8)]; break;
      case 'ridged':
        p.axes = [rng.range(1.02, 1.2), rng.range(0.72, 0.86), rng.range(0.78, 0.92)];
        p.amp = [0.09, 0.03, 0.16, 0.6]; p.frq = [1.3, 4.5, 2.4, 10]; crater(0.1, 0.35, 8); break;
      default: { // lumpy
        const lobes = rng.int(3, 4);
        for (let i = 0; i < lobes; i++) { const d = rng.unitVector(); p.lobes.push({ c: v3.scale(d, rng.range(0.25, 0.42)), r: rng.range(0.52, 0.68) }); }
        p.axes = [1.05, 0.9, 0.95]; p.amp = [0.1, 0.03, 0.02, 1.0]; crater(0.1, 0.35, 10);
      }
    }
    Object.assign(p, extra);
    return p;
  }

  function shapeUniforms(p, sites = []) {
    const f4 = (n) => new Float32Array(n * 4);
    const lobes = f4(4), planes = f4(MAX_PLANES), cr = f4(MAX_CRATERS), crp = f4(MAX_CRATERS), site = f4(3), siteP = f4(3);
    p.lobes.slice(0, 4).forEach((l, i) => lobes.set([...l.c, l.r], i * 4));
    p.planes.slice(0, MAX_PLANES).forEach((l, i) => planes.set([...l.n, l.o], i * 4));
    p.craters.slice(0, MAX_CRATERS).forEach((c, i) => { cr.set([...c.dir, c.a], i * 4); crp.set([c.depth, c.flat, c.rim, c.fresh], i * 4); });
    sites.slice(0, 3).forEach((s, i) => { site.set([...s.dir, s.radius], i * 4); siteP.set([s.type, s.depth || 0, 0, s.base || 1], i * 4); });
    return {
      uShapeA: [...p.axes, p.eq], uLobes: lobes, uLobeN: Math.min(4, p.lobes.length), uPlanes: planes, uPlaneN: Math.min(MAX_PLANES, p.planes.length),
      uCraters: cr, uCraterP: crp, uCraterN: Math.min(MAX_CRATERS, p.craters.length), uAmp: p.amp, uFrq: p.frq, uCell: p.cell, uGroove: p.groove,
      uSite: site, uSiteP: siteP, uSiteN: Math.min(3, sites.length), uSeed: p.seed >>> 0,
    };
  }
  Kit.shapeParams = shapeParams;
  Kit.shapeUniforms = shapeUniforms;

  // =================================================================================================================
  // Asteroid renderer shaders
  // =================================================================================================================
  const MATERIAL_UNIFORMS = `
uniform vec3 uMatA[4], uMatB[4], uMatF0[4];
uniform vec4 uMatP[4];          // metalness, roughness
uniform vec3 uFillDir, uFillColor, uAmbientColor, uBounceDir, uBounceColor;
`;
  const ROCK_SHADE = `
// rock surface shading: albedo from material palette + baked masks + detail
vec3 rockShade(int mat, vec4 al, float detailA, float ao, vec3 N, vec3 V, float shadow, float albedoScale, vec4 vein) {
  vec3 base = mix(uMatA[mat], uMatB[mat], saturate(al.g + (detailA - 0.5) * 0.7));
  base *= mix(0.5, 1.5, al.r) * albedoScale;
  base *= 0.62 + 0.76 * detailA;
  float fresh = al.b;
  base = mix(base, base * 1.55 + 0.012, fresh * 0.65);
  base *= 1.0 - 0.18 * al.a;
  float metalMask = uMatP[mat].x * smoothstep(0.38, 0.72, al.b * 0.55 + detailA * 0.65 + al.g * 0.18);
  float rough = clamp(uMatP[mat].y + 0.12 - metalMask * 0.03 + (0.5 - detailA) * 0.25, 0.42, 1.0);
  // ore veins: exposed mineral seams with their own colour and a metallic sheen
  base = mix(base, vein.rgb * (0.45 + 0.75 * detailA), vein.a);
  metalMask = max(metalMask, vein.a * 0.75);
  rough = mix(rough, 0.4, vein.a);
  float NoL = dot(N, uSunDir), NoV = max(dot(N, V), 1e-3);
  vec3 col = base * (1.0 - metalMask * 0.8) * uSunColor * dbrAirless(NoL, NoV, dot(uSunDir, V)) * shadow;
  if (NoL > 0.0) {
    vec3 H = normalize(V + uSunDir);
    float NoH = saturate(dot(N, H)), VoH = saturate(dot(V, H));
    float a = rough * rough;
    vec3 f0 = mix(vec3(0.025), mix(uMatF0[mat], vein.rgb * 2.2, vein.a) * (0.55 + 0.9 * detailA), metalMask);
    vec3 spec = D_GGX(NoH, a) * V_SmithGGX(NoV, NoL, a) * F_Schlick(VoH, f0) * PI;
    col += min(spec, vec3(2.0)) * NoL * uSunColor * shadow * (0.08 + 0.34 * metalMask + step(0.0, 0.62 - rough) * 0.14);
  }
  float fill = saturate(dot(N, uFillDir) * 0.6 + 0.4);
  float bounce = saturate(dot(N, uBounceDir) * 0.55 + 0.45);
  col += base * (uFillColor * fill * fill + uBounceColor * bounce * bounce + uAmbientColor) * ao;
  if (metalMask > 0.01) {
    vec3 R = reflect(-V, N);
    col += uMatF0[mat] * metalMask * (uFillColor * pow(saturate(dot(R, uFillDir)), 6.0) * 1.5 + uAmbientColor * 0.2) * ao;
  }
  return col;
}
`;

  const ROCK_VS = `
#include "frame"
#include "dbrBelt"
layout(location = 0) in vec3 aDir;
layout(location = 4) in uint aId;
uniform highp sampler2D uInst;
uniform samplerCube uRadius;
#ifdef SHADOW
uniform mat4 uShadowMatrix;
#endif
out vec3 vObj; out vec3 vWorld;
flat out vec4 vMat; flat out vec3 vN0, vN1, vN2, vLobj;
vec4 inst(int k) { int i = int(aId) * 5 + k; return texelFetch(uInst, ivec2(i & 1023, i >> 10), 0); }
void main() {
  vec4 a = inst(0), b = inst(1), c = inst(2), d = inst(3), e = inst(4);
  float fade; vec3 center = dbrBeltPos(a, c, e, uTime, fade);
  mat3 R = dbrRotMat(b.xyz, c.x + b.w * uTime);
  if (int(c.y + 0.5) == 3) R = uHeroRot * R;
  vec3 st = int(c.y + 0.5) == 1 ? 0.8 + 0.42 * fract(vec3(d.z, d.z * 5.31, d.z * 11.17)) : e.xyz;
  float r = textureLod(uRadius, aDir, 0.0).r;
  vec3 q = aDir * r;
  vec3 world = center + R * (q * st) * (a.w * fade);
  vObj = q; vWorld = world;
  vN0 = R[0] / st.x; vN1 = R[1] / st.y; vN2 = R[2] / st.z;
  vLobj = normalize((transpose(R) * uSunDir) / st);
  vMat = vec4(d.y, d.z, d.w, a.w);
#ifdef SHADOW
  gl_Position = uShadowMatrix * vec4(world, 1.0);
#else
  gl_Position = uViewProj * vec4(world, 1.0);
#endif
}`;

  const SHADOW_FS = `void main() {}`;

  const ROCK_FS = `
#include "frame"
#include "dbr"
#include "dbrTri"
#include "dbrShadow"
#include "pbr"
#include "dither"
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
in vec3 vObj; in vec3 vWorld;
flat in vec4 vMat; flat in vec3 vN0, vN1, vN2, vLobj;
uniform samplerCube uRadius, uNormalCube, uAlbedoCube;
uniform sampler2D uDetailA, uDetailB;
uniform int uShadowSteps;
uniform float uNearShadow;
` + MATERIAL_UNIFORMS + ROCK_SHADE + `
void main() {
  vec3 q = vObj;
  vec4 nt = texture(uNormalCube, q);
  vec3 n = normalize(nt.xyz * 2.0 - 1.0); float ao = nt.a;
  vec4 al = texture(uAlbedoCube, q);
  float seed = vMat.y;
  vec3 off = fract(vec3(seed * 7.1, seed * 3.7, seed * 1.9));
  vec3 p1 = DBR_R1 * q * 1.05 + off, p2 = DBR_R2 * q * 3.9 + off.zxy;
  vec3 g1, g2;
  vec4 t1 = dbrTri(uDetailA, p1, dbrTriW(DBR_R1 * n), g1);
  vec4 t2 = dbrTri(uDetailB, p2, dbrTriW(DBR_R2 * n), g2);
  vec3 grad = (g1 * DBR_R1) * 0.62 + (g2 * DBR_R2) * 0.42;
  float fp = length(fwidth(q));
  float near = 1.0 - smoothstep(0.004, 0.012, fp);
  vec3 g3; vec3 p3 = DBR_R3 * q * 12.5 + off.yzx;
  vec4 t3 = textureGrad(uDetailA, p3.xy, dFdx(p3.xy), dFdy(p3.xy));
  if (near > 0.0) { vec3 w3 = dbrTriW(DBR_R3 * n); t3 = dbrTri(uDetailA, p3, w3, g3); grad += (g3 * DBR_R3) * 0.36 * near; }
  n = normalize(n - (grad - n * dot(grad, n)));
  mat3 Nm = mat3(vN0, vN1, vN2);
  vec3 N = normalize(Nm * n);
  vec3 V = normalize(uCamPos - vWorld);
  float detail = saturate(0.5 + (t1.a - 0.5) * 0.9 + (t2.a - 0.5) * 0.6 + (t3.a - 0.5) * 0.5 * near);
  ao *= saturate(0.82 + (t1.r - 0.5) * 0.7 + (t3.r - 0.5) * 0.5 * near);
  // self shadowing: march the radius cube toward the star in object space
  float sh = 1.0;
  if (uShadowSteps > 0 && dot(N, uSunDir) > -0.05) {
    vec3 d = normalize(q);
    vec3 ps = d * textureLod(uRadius, d, 0.0).r;
    float t = 0.028;
    float growth = pow(48.0, 1.0 / float(uShadowSteps));
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 p = ps + vLobj * t;
      float h = length(p) - textureLod(uRadius, p, 0.0).r;
      sh = min(sh, saturate((h + 0.004) / (0.006 + 0.045 * t)));
      if (sh < 0.01) break;
      t *= growth;
    }
  }
  if (uNearShadow > 0.5 && dot(vWorld, vWorld) < 30.0) sh *= dbrShadowMap(vWorld + N * 0.004, fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034));
  vec3 col = rockShade(int(vMat.x + 0.5), al, detail, ao, N, V, sh, vMat.z, vec4(0.0));
  float dist = length(vWorld - uCamPos);
  oColor = vec4(col, 1.0);
  oDist = vec2(dist, 1.0);
}`;

  // ---- central rock (quadtree cube patches, displaced in the vertex shader) -------------------------------------------
  const HERO_MICRO = `
uniform sampler3D uNoise3;
float heroMicro(vec3 q) {
  float n1 = textureLod(uNoise3, q * 2.1, 0.0).g - 0.5;
  float n2 = textureLod(uNoise3, q * 6.9 + 0.31, 0.0).b - 0.3;
  return n1 * 0.012 + n2 * 0.0045;
}
`;
  const HERO_VS = `
#include "frame"
#include "cube"
layout(location = 0) in vec3 aUV;
uniform vec4 uPatch;               // origin in face [-1,1]^2, size, face
uniform samplerCube uRadius;
uniform mat3 uHeroRot; uniform float uHeroScale;
#ifdef SHADOW
uniform mat4 uShadowMatrix;
#endif
` + HERO_MICRO + `
out vec3 vDir, vObj, vWorld;
void main() {
#ifdef SHADOW
  vec3 d = aUV;                    // icosphere direction
  float skirt = 0.0;
#else
  vec2 ab = uPatch.xy + aUV.xy * uPatch.z;
  vec3 d = cubeDir(int(uPatch.w + 0.5), tan(ab * 0.78539816) * 0.5 + 0.5);
  float skirt = aUV.z * uPatch.z * 0.025;
#endif
  float r = textureLod(uRadius, d, 0.0).r;
  vec3 q = d * r;
  q += d * heroMicro(q);
#ifdef SHADOW
  q -= d * 0.0042;                 // the coarser caster sits just under the finely tessellated surface
#endif
  vDir = d; vObj = q;
  vec3 world = uHeroRot * ((q - d * skirt) * uHeroScale);
  vWorld = uHeroRot * (q * uHeroScale);
#ifdef SHADOW
  gl_Position = uShadowMatrix * vec4(world, 1.0);
#else
  gl_Position = uViewProj * vec4(world, 1.0);
#endif
}`;

  const HERO_FS = `
#include "frame"
#include "dbr"
#include "dbrTri"
#include "dbrShadow"
#include "pbr"
#include "dither"
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
in vec3 vDir, vObj, vWorld;
uniform samplerCube uNormalCube, uAlbedoCube;
uniform sampler2D uDetailA, uDetailB;
uniform mat3 uHeroRot; uniform float uHeroScale, uHeroBright; uniform int uHeroMat; uniform vec4 uVein;
uniform vec4 uLP[12]; uniform vec3 uLC[12]; uniform int uLN;
` + HERO_MICRO + MATERIAL_UNIFORMS + ROCK_SHADE + `
void main() {
  vec3 d = normalize(vDir); vec3 q = vObj;
  vec4 nt = texture(uNormalCube, d);
  vec3 n = normalize(nt.xyz * 2.0 - 1.0); float ao = nt.a;
  vec4 al = texture(uAlbedoCube, d);
  const float e = 0.0035;
  float m0 = heroMicro(q);
  vec3 gm = vec3(heroMicro(q + vec3(e, 0, 0)) - m0, heroMicro(q + vec3(0, e, 0)) - m0, heroMicro(q + vec3(0, 0, e)) - m0) / e;
  gm = clamp(gm, -1.0, 1.0);
  n = normalize(n - (gm - n * dot(gm, n)) * 0.45);
  vec3 g1, g2, g3, g4;
  vec4 t1 = dbrTri(uDetailA, DBR_R1 * q * 0.92 + 0.17, dbrTriW(DBR_R1 * n), g1);
  vec4 t2 = dbrTri(uDetailB, DBR_R2 * q * 2.7 + 0.53, dbrTriW(DBR_R2 * n), g2);
  vec4 t3 = dbrTri(uDetailA, DBR_R3 * q * 7.3 + 0.81, dbrTriW(DBR_R3 * n), g3);
  vec4 t4 = dbrTri(uDetailA, DBR_R1 * q.zxy * 31.0 + 0.29, dbrTriW(DBR_R1 * n.zxy), g4);
  float fp = length(fwidth(q));
  float near = 1.0 - smoothstep(0.0006, 0.002, fp);
  vec3 grad = (g1 * DBR_R1) * 0.5 + (g2 * DBR_R2) * (0.22 + 0.3 * al.b) + (g3 * DBR_R3) * 0.42 + (g4 * DBR_R1).yzx * 0.32 * near;
  n = normalize(n - (grad - n * dot(grad, n)));
  vec3 N = normalize(uHeroRot * n);
  vec3 V = normalize(uCamPos - vWorld);
  float detail = saturate(0.5 + (t1.a - 0.5) * 0.75 + (t2.a - 0.5) * 0.4 + (t3.a - 0.5) * 0.8 + (t4.a - 0.5) * 0.7 * near);
  ao *= saturate(0.86 + (t1.r - 0.5) * 0.5 + (t3.r - 0.5) * 0.45);
  // space weathering: fresher, brighter regolith slides off steep slopes; broad hue provinces
  float steep = smoothstep(0.1, 0.42, 1.0 - dot(normalize(nt.xyz * 2.0 - 1.0), d));
  vec3 hue = texture(uNoise3, q * 0.83 + 0.19).rgb;
  vec3 weather = mix(vec3(1.1, 0.98, 0.86), vec3(0.9, 0.98, 1.08), smoothstep(0.35, 0.65, hue.g)) * (0.84 + 0.34 * smoothstep(0.3, 0.7, hue.r));
  al.b = saturate(al.b + steep * 0.45);
  vec3 Ng = normalize(uHeroRot * normalize(nt.xyz * 2.0 - 1.0));
  float slope = 1.0 - saturate(dot(Ng, uSunDir));
  float sh = dbrShadowMap(vWorld + Ng * (0.0025 + 0.009 * slope * slope), fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034));
  // grazing light: small pits fall into shadow
  float graze = saturate(1.0 - dot(Ng, uSunDir) * 2.2);
  sh *= 1.0 - graze * saturate((0.47 - t1.r) * 3.0 + (0.47 - t3.r) * 2.0) * 0.75;
  // mineral-rich seams: thin meandering isolines inside a few provinces
  vec4 vn = texture(uNoise3, q * 1.15 + 0.41), vn2 = texture(uNoise3, q * 5.3 + 0.13);
  float vline = abs(vn.g - 0.57 + (vn2.g - 0.5) * 0.09 + (t3.r - 0.5) * 0.02);
  float vaa = max(fwidth(vn.g), 1e-4);
  float vein = (1.0 - smoothstep(0.004, 0.011 + vaa, vline)) * min(1.0, 0.011 / vaa);
  vein = max(vein, 0.55 * (1.0 - smoothstep(0.003, 0.008 + fwidth(vn2.b), abs(vn2.b - 0.5))) * smoothstep(0.03, 0.0, vline - 0.02));
  vein *= smoothstep(0.5, 0.7, texture(uNoise3, q * 0.55 + 0.77).r) * uVein.a * (1.0 - 0.6 * al.a);
  vec3 col = rockShade(uHeroMat, al, detail, ao, N, V, sh, uHeroBright, vec4(uVein.rgb, saturate(vein))) * weather;
  // outpost floodlights (object space)
  vec3 base = mix(uMatA[uHeroMat], uMatB[uHeroMat], saturate(al.g + (detail - 0.5) * 0.7)) * mix(0.5, 1.5, al.r) * (0.62 + 0.76 * detail) * uHeroBright * weather;
  for (int i = 0; i < uLN; i++) {
    vec3 L = uLP[i].xyz - q; float d2 = dot(L, L), r2 = uLP[i].w * uLP[i].w;
    if (d2 > r2) continue;
    float att = sqf(1.0 - d2 / r2) / (1.0 + d2 / r2 * 18.0);
    float ndl = saturate(dot(n, L * inversesqrt(d2 + 1e-8)) * 0.9 + 0.1);
    col += base * uLC[i] * att * ndl;
  }
  oColor = vec4(col, 1.0);
  oDist = vec2(length(vWorld - uCamPos), 1.0);
}`;

  // ---- structures, ships, carts -----------------------------------------------------------------------------------
  const STRUCT_VS = `
#include "frame"
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal; layout(location = 2) in vec2 aUv; layout(location = 3) in vec4 aX;
uniform mat4 uModel; uniform mat3 uNormalM;
#ifdef SHADOW
uniform mat4 uShadowMatrix;
#endif
out vec3 vN, vW, vL; out vec2 vUv; flat out vec4 vX;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz; vL = aPos; vN = uNormalM * aNormal; vUv = aUv; vX = aX;
#ifdef SHADOW
  gl_Position = uShadowMatrix * w;
#else
  gl_Position = uViewProj * w;
#endif
}`;
  const STRUCT_FS = `
#include "frame"
#include "hash"
#include "dbr"
#include "dbrShadow"
#include "pbr"
#include "dither"
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
in vec3 vN, vW, vL; in vec2 vUv; flat in vec4 vX;
uniform vec3 uPaint, uLampColor; uniform float uLightsOn;
uniform vec3 uFillDir, uFillColor, uAmbientColor, uBounceDir, uBounceColor;
uniform vec4 uLP[12]; uniform vec3 uLC[12]; uniform int uLN;
uniform mat3 uLightRot; uniform float uHeroScale;
void main() {
  int m = int(vX.x + 0.5);
  float seed = vX.z;
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vW);
  vec3 albedo = vec3(0.5); float rough = 0.55, metal = 0.0; vec3 emit = vec3(0.0);
  float fp = max(length(fwidth(vUv)), 1e-6);
  vec2 pv = vUv / 0.0075;
  vec3 hp = hash3(ivec3(floor(pv), int(seed * 97.0)), 5u);
  vec2 sd = abs(fract(pv) - 0.5);
  float seam = smoothstep(0.5 - fp / 0.0075 - 0.04, 0.5, max(sd.x, sd.y)) * (1.0 - smoothstep(0.1, 0.5, fp / 0.0075));
  float grime = 0.82 + 0.28 * hp.x;
  if (m == 0) { albedo = vec3(0.55, 0.56, 0.57) * grime; rough = 0.5; }
  else if (m == 1) { albedo = vec3(0.09, 0.09, 0.1) * grime; rough = 0.42; metal = 0.55; }
  else if (m == 2) { albedo = uPaint * grime; rough = 0.48; if (hp.y > 0.86) albedo = vec3(0.45) * grime; }
  else if (m == 13) {
    // pressure dome (vX.z = radius, uv = arc length): geodesic ribs, warm towers and gardens glowing through
    float R = max(seed, 0.01);
    float lon = vUv.x / R, el = vUv.y / R;
    float band = el / 0.3927, row = floor(band);
    float cells = max(6.0, floor(22.0 * cos(min(row * 0.3927 + 0.2, 1.45))));
    float u = lon / 6.2831853 * cells + 0.5 * mod(row, 2.0);
    float du = abs(fract(u) - 0.5) * 6.2831853 / cells * cos(min(el, 1.5)) * R;
    float dv = abs(fract(band) - 0.5) * 0.3927 * R;
    float w = max(0.00055, fp);
    float rib = max(1.0 - smoothstep(w * 0.4, w, 0.5 * 6.2831853 / cells * cos(min(el, 1.5)) * R - du), 1.0 - smoothstep(w * 0.4, w, 0.19635 * R - dv));
    rib *= step(el, 1.42);
    vec3 hh = hash3(ivec3(int(floor(u)), int(row), 7), 17u);
    albedo = mix(vec3(0.012, 0.02, 0.028), vec3(0.34, 0.35, 0.37), rib); rough = mix(0.06, 0.4, rib); metal = 0.0;
    float low = saturate(1.0 - el / 1.5);
    vec3 spot = vec3(0.0);
    vec2 sp = vec2(lon * 11.0, el * 14.0); vec3 hs = hash3(ivec3(floor(sp), 3), 23u);
    spot = uLampColor * step(0.72, hs.x) * exp(-dot(fract(sp) - 0.5, fract(sp) - 0.5) * 18.0) * 2.4;
    vec3 garden = vec3(0.03, 0.2, 0.08) * smoothstep(0.55, 0.9, hs.y) * low;
    emit = (1.0 - rib) * uLightsOn * (uLampColor * (0.05 + 0.34 * low * low * low) * (0.7 + 0.6 * hh.x) + spot * (0.35 + 0.65 * low) + garden);
  }
  else if (m == 3) {
    vec2 cell = vec2(0.0052, 0.0064);
    vec2 w = vUv / cell; vec3 h = hash3(ivec3(floor(w), int(seed * 131.0)), 9u);
    vec2 f = abs(fract(w) - 0.5);
    float aa = fp / cell.y;
    float win = (1.0 - smoothstep(0.3 - aa * 0.5, 0.3 + aa * 0.5, f.x)) * (1.0 - smoothstep(0.2 - aa * 0.5, 0.2 + aa * 0.5, f.y));
    float row = step(0.35, fract(floor(w.y) * 0.5 + seed));
    float lit = step(0.62, h.x) * row;
    float cover = mix(win, 0.24, smoothstep(0.4, 1.4, aa));
    float litAvg = mix(lit, 0.25, smoothstep(0.4, 1.4, aa));
    albedo = mix(vec3(0.46, 0.47, 0.49) * grime, vec3(0.015, 0.018, 0.025), cover);
    rough = mix(0.5, 0.08, cover);
    emit = uLampColor * cover * litAvg * (1.2 + 2.0 * h.y) * uLightsOn;
    if (h.z > 0.92) emit = emit.bgr;
  }
  else if (m == 4) {
    vec2 g = vUv / vec2(0.0045, 0.0085); vec2 f = abs(fract(g) - 0.5);
    float line = smoothstep(0.41, 0.5, max(f.x, f.y)) * (1.0 - smoothstep(0.2, 0.7, fp / 0.0045));
    albedo = mix(vec3(0.028, 0.055, 0.16), vec3(0.55, 0.56, 0.58), line); rough = mix(0.2, 0.42, line); metal = 0.6;
    emit = vec3(0.0015, 0.004, 0.012) * sqf(1.0 - saturate(abs(dot(N, V))));
  }
  else if (m == 5) { albedo = vec3(0.1); emit = uLampColor * 7.0 * uLightsOn; }
  else if (m == 6) { float b = step(fract(uTime * 0.55 + vX.w), 0.12); albedo = vec3(0.05, 0.01, 0.01); emit = vec3(9.0, 0.35, 0.18) * b * uLightsOn + vec3(0.25, 0.01, 0.005) * uLightsOn; }
  else if (m == 7) { albedo = vec3(0.03); emit = vec3(0.35, 1.1, 1.5) * 3.5 * uLightsOn; }
  else if (m == 8) { albedo = vec3(0.78, 0.53, 0.18) * (0.75 + 0.5 * hp.y); rough = 0.28 + 0.2 * hp.z; metal = 0.92; }
  else if (m == 9) { albedo = vec3(0.075, 0.062, 0.05) * (0.5 + hp.x); rough = 0.95; }
  else if (m == 10) { float f = hash3(ivec3(floor(vL * 700.0)), 13u).x; albedo = vec3(0.02); emit = vec3(5.0, 1.55, 0.22) * (0.35 + 1.3 * f) * (0.85 + 0.15 * sin(uTime * 7.0 + f * 20.0)) * uLightsOn; }
  else if (m == 11) {
    float r = length(vUv); albedo = vec3(0.12, 0.12, 0.13) * grime; rough = 0.65;
    float ring = smoothstep(0.0025, 0.0012, abs(r - 0.032)) + smoothstep(0.0022, 0.001, abs(r - 0.012));
    float cross_ = smoothstep(0.0018, 0.0008, min(abs(vUv.x), abs(vUv.y))) * step(r, 0.026);
    albedo = mix(albedo, vec3(0.75, 0.6, 0.12), saturate(ring + cross_));
  }
  else if (m == 12) { albedo = vec3(0.0); emit = vec3(0.45, 0.72, 1.45) * 9.0 * (0.9 + 0.1 * sin(uTime * 31.0 + seed * 40.0)); }
  albedo *= 1.0 - seam * 0.35;
  float NoL = dot(N, uSunDir), NoV = max(dot(N, V), 1e-3);
  float sh = NoL > 0.0 ? dbrShadowMap(vW + N * 0.003, fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034)) : 0.0;
  vec3 col = brdf(N, V, uSunDir, albedo, rough, metal, uSunColor) * sh;
  col += albedo * (uFillColor * pow(saturate(dot(N, uFillDir) * 0.6 + 0.4), 2.0) + uBounceColor * pow(saturate(dot(N, uBounceDir) * 0.55 + 0.45), 2.0) + uAmbientColor) * 1.2;
  if (metal > 0.3) { vec3 R = reflect(-V, N); col += albedo * metal * (uFillColor * 1.5 * pow(saturate(dot(R, uFillDir)), 4.0) + uSunColor * 0.02 * pow(saturate(R.y * 0.5 + 0.5), 2.0)); }
  // floodlights: structure positions are in the rock's object space (scaled)
  vec3 q = (transpose(uLightRot) * vW) / uHeroScale;
  vec3 nq = transpose(uLightRot) * N;
  for (int i = 0; i < uLN; i++) {
    vec3 L = uLP[i].xyz - q; float d2 = dot(L, L), r2 = uLP[i].w * uLP[i].w;
    if (d2 > r2) continue;
    float att = sqf(1.0 - d2 / r2) / (1.0 + d2 / r2 * 14.0);
    col += albedo * uLC[i] * att * saturate(dot(nq, L * inversesqrt(d2 + 1e-8)) * 0.75 + 0.25) * 0.6;
  }
  oColor = vec4(col + emit, 1.0);
  oDist = vec2(length(vW - uCamPos), 1.0);
}`;

  // ---- sub-pixel rocks (same motion as meshes) and the far ring ------------------------------------------------------
  const POINT_COMMON = `
float phaseSphere(float cosA) { float a = acos(clamp(cosA, -1.0, 1.0)); return (sin(a) + (3.14159265 - a) * cosA) / 3.14159265; }
`;
  const ROCKPOINT_VS = `
#include "frame"
#include "dbrBelt"
layout(location = 4) in uint aId;
uniform highp sampler2D uInst;
uniform vec3 uMatA[4];
uniform vec3 uFillColor;
uniform float uPxScale;
out vec4 vC;
` + POINT_COMMON + `
vec4 inst(int k) { int i = int(aId) * 5 + k; return texelFetch(uInst, ivec2(i & 1023, i >> 10), 0); }
void main() {
  vec4 a = inst(0), c = inst(2), d = inst(3), e = inst(4);
  float fade; vec3 p = dbrBeltPos(a, c, e, uTime, fade);
  vec3 toCam = uCamPos - p; float dist = length(toCam);
  float rpx = a.w * fade * uPxScale / dist;
  float size = clamp(2.0 * rpx + 0.6, 1.6, 6.0);
  float cover = saturate(3.14159 * rpx * rpx / (0.55 * size * size));
  int m = int(d.y + 0.5);
  vec3 alb = uMatA[m] * d.w * 1.05;
  float ph = phaseSphere(dot(uSunDir, toCam / dist));
  vec3 col = alb * (uSunColor * ph * 0.67 + uFillColor * 0.6);
  vC = vec4(col, cover);
  gl_Position = uViewProj * vec4(p, 1.0);
  gl_PointSize = size;
}`;
  const RINGPOINT_VS = `
#include "frame"
#include "common"
layout(location = 0) in vec4 aR;   // theta, radial offset, height, size
layout(location = 1) in vec4 aC;   // albedo, drift
uniform vec3 uRingCenter, uRingU, uRingT, uRingN; uniform float uRingR, uRingGap, uPxScale, uDensity;
uniform vec4 uOccluder;   // distant planet: center, radius
out vec4 vC;
` + POINT_COMMON + `
void main() {
  // orbit, wrapping around before reaching the locally instanced region
  float th = uRingGap + mod(aR.x - uRingGap + aC.a * uTime, 6.2831853 - 2.0 * uRingGap);
  float r = uRingR + aR.y;
  vec3 p = uRingCenter + (uRingU * cos(th) + uRingT * sin(th)) * r + uRingN * aR.z;
  vec3 toCam = uCamPos - p; float dist = length(toCam);
  float rpx = aR.w * uPxScale / dist;
  float size = clamp(2.0 * rpx + 0.5, 1.15, 3.2);
  float cover = saturate(3.14159 * rpx * rpx / (0.55 * size * size)) * uDensity * (0.35 + 0.65 * smoothstep(900.0, 250.0, dist));
  vec3 L = normalize(uRingCenter - p);
  float cosA = dot(L, toCam / dist);
  float ph = phaseSphere(cosA) * 0.67 + 0.012 * pow(saturate(-cosA), 8.0);
  vC = vec4(aC.rgb * uSunColor * ph, cover);
  gl_Position = uViewProj * vec4(p, 1.0);
  vec3 oc = uCamPos - uOccluder.xyz, rd = -toCam / dist;
  float b = dot(oc, rd), h = b * b - dot(oc, oc) + uOccluder.w * uOccluder.w;
  if (h > 0.0 && -b - sqrt(h) > 0.0 && -b - sqrt(h) < dist) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = size;
}`;
  const POINT_FS = `
in vec4 vC;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDist;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  float a = vC.a * (1.0 - smoothstep(0.35, 1.0, r2));
  oColor = vec4(vC.rgb * a, a);
  oDist = vec4(0.0);   // premultiplied blend with zero alpha: the distance buffer is left unchanged
}`;

  // ---- distant gas giant ------------------------------------------------------------------------------------------
  const PLANET_FS = `
#include "frame"
#include "intersect"
#include "noise"
out vec4 o;
uniform vec3 uPC; uniform float uPR;
uniform mat3 uPB;
uniform vec3 uZone, uBeltC, uDark, uStorm, uPolar, uHaze;
uniform vec4 uP;        // bands, turbulence, seed, -
uniform vec4 uRing;     // inner, outer, opacity, seed
uniform vec3 uRingColor;
uniform vec4 uStorms[3];   // lat, lon, radius, strength
float ringDensity(float r) {
  if (r < uRing.x || r > uRing.y || uRing.z <= 0.0) return 0.0;
  float t = (r - uRing.x) / (uRing.y - uRing.x);
  float s = uRing.w;
  float d = 0.58 + 0.5 * gnoise(vec3(t * 9.0, s, 0.5), 5u) + 0.35 * gnoise(vec3(t * 31.0, s, 1.5), 6u) + 0.22 * gnoise(vec3(t * 97.0, s, 2.5), 7u);
  d *= 1.0 - 0.92 * exp(-pow2((t - 0.63) / 0.022));
  d *= 1.0 - 0.6 * exp(-pow2((t - 0.86) / 0.008));
  d *= smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.95, 1.0, t));
  d *= mix(0.3, 1.0, smoothstep(0.16, 0.3, t));
  return saturate(d) * uRing.z;
}
vec3 surfaceAlbedo(vec3 q, float footprint) {
  float lat = q.y;
  vec3 seedV = vec3(uP.z * 0.0137, uP.z * 0.0071, uP.z * 0.0023);
  vec3 w = fbmVec(q * vec3(2.4, 6.5, 2.4) + seedV, 3, 7u);
  float turbBand = 0.6 + 0.8 * saturate(0.5 + gnoise(vec3(lat * 9.0, seedV.x, 0.0), 8u));
  float fine = fbmAA(q * vec3(7.0, 26.0, 7.0) + w * 2.2 + seedV, 5, 0.55, 11u, footprint * 26.0);
  float eddy = fbmAA(q * vec3(16.0, 48.0, 16.0) + w * 3.5, 4, 0.55, 12u, footprint * 48.0);
  float y = lat + uP.y * turbBand * (0.034 * w.x + 0.026 * fine + 0.011 * eddy);
  float k = y * uP.x * 1.5708;
  float b = sin(k + 2.6 * gnoise(vec3(y * 5.0, seedV.y, 0.0), 3u) + 1.2 * gnoise(vec3(y * 13.0, 2.0, seedV.z), 4u));
  vec3 col = mix(uZone, uBeltC, smoothstep(-0.45, 0.45, b));
  float dk = gnoise(vec3(y * uP.x * 1.15, 3.1, seedV.x), 9u);
  col = mix(col, uDark, smoothstep(0.18, 0.55, dk) * 0.75);
  col = mix(col, uZone * 1.12, smoothstep(0.2, 0.6, gnoise(vec3(y * uP.x * 2.4, 9.1, seedV.y), 10u)) * 0.6);
  col *= 0.93 + 0.16 * gnoise(vec3(y * uP.x * 5.0, 0.3, seedV.z), 13u) + 0.3 * fine * uP.y + 0.16 * eddy * uP.y;
  col = mix(col, uStorm, saturate(eddy * 1.6 - 0.35) * uP.y * 0.4 * smoothstep(0.0, 0.5, abs(b)));
  // storms
  float lon = atan(q.z, q.x + 1e-5);
  for (int i = 0; i < 3; i++) {
    vec4 s = uStorms[i];
    float dl = lon - s.y; dl -= 6.2831853 * floor((dl + 3.14159265) / 6.2831853);
    vec2 v = vec2(dl * cos(s.x), (asin(clamp(q.y, -1.0, 1.0)) - s.x) * 1.9) / s.z;
    float r = length(v);
    if (r > 1.8) continue;
    float ang = (1.0 - saturate(r / 1.8)) * 4.5;
    vec2 vr = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * v;
    float swirl = fbm(vec3(vr * 3.0, float(i)), 4, 0.55, 17u);
    float core = smoothstep(1.0, 0.35, r + swirl * 0.35);
    col = mix(col, mix(uStorm, uZone, saturate(swirl * 2.0)), core * s.w);
    col *= 1.0 - 0.25 * s.w * exp(-pow2((r - 1.05) * 4.0));
  }
  col = mix(col, uPolar * (0.9 + 0.35 * fine), smoothstep(0.62, 0.9, abs(lat) + 0.06 * w.y));
  return col;
}
void main() {
  vec3 ro = uCamPos, rd = cameraRay(gl_FragCoord.xy);
  vec3 oc = ro - uPC;
  float b = dot(oc, rd);
  vec3 closest = oc - rd * b;
  float dc = length(closest);
  float ext = max(uRing.y, 1.1) * uPR;
  if (b > 0.0 || dc > ext * 1.05) discard;
  vec3 axis = uPB[1];
  float tPlanet = -1.0;
  float h = uPR * uPR - dc * dc;
  if (h > 0.0) tPlanet = -b - sqrt(h);
  float px = pixelAngle() * (-b) / uPR;
  vec3 col = vec3(0.0); float T = 1.0;
  float cov = saturate((uPR - dc) / max(px * uPR, 1e-4) + 0.5);
  float fwd = pow(saturate(dot(rd, uSunDir)), 5.0);
  if (cov > 0.0) {
    vec3 hit = oc + rd * (tPlanet > 0.0 ? tPlanet : -b);
    vec3 n = normalize(hit);
    vec3 q = transpose(uPB) * n;
    float mu = max(dot(n, -rd), 0.03), mu0 = dot(n, uSunDir);
    vec3 alb = surfaceAlbedo(q, px / max(mu, 0.15));
    float mu0s = saturate((mu0 + 0.07) / 1.07);
    float I = pow(mu0s, 0.9) * pow(mu, -0.13) * smoothstep(-0.07, 0.14, mu0);
    vec3 c = alb * uSunColor * I * 0.92;
    // ring shadow on the cloud tops
    float den = dot(uSunDir, axis);
    if (abs(den) > 1e-4) {
      float ts = -dot(hit, axis) / den;
      if (ts > 0.0) c *= 1.0 - 0.85 * ringDensity(length(hit + uSunDir * ts) / uPR);
    }
    float limb = pow(max(1.0 - mu, 0.0), 3.0);
    c = mix(c, uHaze * uSunColor * saturate(mu0 * 1.1 + 0.1) * 0.8, limb * 0.7);
    c += uHaze * uSunColor * limb * limb * fwd * 2.5 * smoothstep(-0.35, 0.2, mu0);
    // terminator reddening
    c *= mix(vec3(1.0), vec3(1.0, 0.72, 0.55), saturate(1.0 - abs(mu0 - 0.04) * 7.0) * 0.55);
    c += alb * 0.0025;
    col = c * cov; T = 1.0 - cov;
  }
  // thin atmosphere beyond the limb
  float alt = dc / uPR - 1.0;
  if (alt > -0.002 && alt < 0.12) {
    vec3 nc = closest / dc;
    float lit = smoothstep(-0.3, 0.45, dot(nc, uSunDir));
    float g = exp(-max(alt, 0.0) / 0.011) * (1.0 - cov);
    col += uHaze * uSunColor * g * (0.45 * lit + fwd * 3.0 * smoothstep(-0.45, 0.1, dot(nc, uSunDir)));
  }
  // rings
  float den = dot(rd, axis);
  if (uRing.z > 0.0 && abs(den) > 1e-5) {
    float tr = -dot(oc, axis) / den;
    vec3 rp = oc + rd * tr;
    float rr = length(rp) / uPR;
    float dens = ringDensity(rr);
    if (tr > 0.0 && dens > 0.0) {
      float sb = dot(rp, uSunDir); vec3 sq = rp - uSunDir * sb;
      float lit = (sb < 0.0) ? smoothstep(0.97, 1.03, length(sq) / uPR) : 1.0;
      float sameSide = step(0.0, dot(axis, uSunDir) * dot(axis, -rd));
      float mu0 = abs(dot(axis, uSunDir));
      float scat = mix(0.22 + 1.6 * fwd, 0.55 + 0.45 * mu0, sameSide);
      vec3 rc = uRingColor * (0.8 + 0.4 * gnoise(vec3(rr * 40.0, uRing.w, 0.0), 21u)) * uSunColor * scat * lit + uRingColor * 0.01;
      float a = 1.0 - exp(-dens * 1.3 / max(abs(den), 0.2));
      if (tPlanet < 0.0 || tr < tPlanet) { col = rc * a + col * (1.0 - a); T *= 1.0 - a; }
      else { col = col + T * rc * a; T *= 1.0 - a; }
    }
  }
  o = vec4(col, T);
}`;

  // ---- volumetric dust ----------------------------------------------------------------------------------------------
  const DUST_FS = `
#include "frame"
#include "common"
#include "dbrShadow"
#include "dither"
uniform sampler2D uDist;
uniform sampler3D uNoise3;
uniform vec2 uFull, uHalf;
uniform mat3 uBeltInv;
uniform vec4 uDust;            // density, thickness, width, marchDistance
uniform vec3 uDustColor, uAmbientDust;
uniform vec4 uBodies[4];       // center, radius (sun occluders)
uniform vec4 uGaps;            // two gap offsets, widths
uniform float uRingR;
uniform int uSteps;
out vec4 o;
float density(vec3 p) {
  vec3 q = uBeltInv * p;
  float h = q.y / uDust.y;
  float base = exp(-h * h);
  if (base < 0.002) return 0.0;
  base *= 1.0 - smoothstep(uDust.z * 0.55, uDust.z * 1.15, abs(q.x));
  base *= 1.0 - 0.7 * exp(-pow2((q.x - uGaps.x) / uGaps.z)) - 0.55 * exp(-pow2((q.x - uGaps.y) / uGaps.w));
  // shear stretches clumps along the orbit
  vec3 nq = vec3(q.x * 1.5, q.y * 2.6, q.z * 0.55 - uTime * 0.02);
  float n1 = textureLod(uNoise3, nq * 0.017, 0.0).r;
  float n2 = textureLod(uNoise3, nq * 0.052 + 0.37, 0.0).b;
  float c1 = smoothstep(0.32, 0.8, n1);
  float clump = 0.12 + 2.9 * c1 * c1 + 1.7 * smoothstep(0.3, 0.75, n2) * (0.3 + n1);
  float nearFade = smoothstep(1.35, 4.5, length(p)) * 0.85 + 0.15;
  return max(base, 0.0) * clump * nearFade;
}
float sunVis(vec3 p) {
  float v = 1.0;
  for (int i = 0; i < 4; i++) {
    vec3 c = uBodies[i].xyz - p; float r = uBodies[i].w; if (r <= 0.0) continue;
    float pr = dot(c, uSunDir); if (pr <= 0.0) continue;
    float d = length(c - uSunDir * pr);
    v *= smoothstep(r * 0.86, r * 1.06 + pr * 0.012, d);
  }
  if (dot(p, p) < 40.0) {
    // one hardware-filtered tap is enough inside the haze
    vec4 lp = uShadowMatrix * vec4(p, 1.0); vec3 q = lp.xyz * 0.5 + 0.5;
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0) v *= textureGrad(uShadow, vec3(q.xy, q.z - uShadowParams.y), vec2(0.0), vec2(0.0));
  }
  return v;
}
float phaseHG(float mu, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5)); }
float erfApprox(float x) { float s = sign(x); x = abs(x); float x2 = x * x; return s * sqrt(1.0 - exp(-x2 * (1.2732395 + 0.147 * x2) / (1.0 + 0.147 * x2))); }
void main() {
  ivec2 fp = min(ivec2(gl_FragCoord.xy * uFull / uHalf), textureSize(uDist, 0) - 1);
  vec2 dd = texelFetch(uDist, fp, 0).rg;
  float scene = dd.g > 0.002 ? dd.r / dd.g : 6e4;
  vec3 ro = uCamPos, rd = cameraRay(vec2(fp) + 0.5);
  float mu = dot(rd, uSunDir);
  float phase = 0.46 * phaseHG(mu, 0.5) + 0.11 * phaseHG(mu, 0.76) + 0.032 * phaseHG(mu, 0.93) + 0.3 * phaseHG(mu, -0.2);
  float maxD = uDust.w;
  float tEnd = min(scene, maxD);
  float jit = fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034);
  vec3 S = vec3(0.0); float T = 1.0;
  float sig = 0.0068 * uDust.x;
  float prevT = 0.0;
  for (int i = 0; i < uSteps; i++) {
    float s1 = float(i + 1) / float(uSteps);
    float t1 = tEnd * s1 * s1;
    float dt = t1 - prevT;
    float t = prevT + dt * jit;
    prevT = t1;
    vec3 p = ro + rd * t;
    float rho = density(p);
    if (rho <= 1e-4) continue;
    float ext = rho * sig;
    float tr = exp(-ext * dt);
    vec3 J = uDustColor * (uSunColor * phase * sunVis(p) + uAmbientDust);
    S += T * (1.0 - tr) * J;
    T *= tr;
    if (T < 0.02) break;
  }
  if (scene > maxD) {
    // far ring beyond the marched range: per segment, the exact vertical integral of exp(-(y/H)^2) weighted by the
    // radial profile at the segment centre
    vec3 qo = uBeltInv * ro, qd = uBeltInv * rd;
    float H = uDust.y * 2.0, k = qd.y / H;
    float col = 0.0, a = maxD;
    for (int s = 0; s < 6; s++) {
      float b = maxD * pow(11.0, float(s + 1) / 6.0), span = b - a;
      float v0 = (qo.y + qd.y * a) / H;
      vec3 qc = qo + qd * (0.5 * (a + b));
      float rr = length(vec2(qc.x - uRingR, qc.z)) - uRingR;
      float ringMask = 1.0 - smoothstep(uDust.z * 0.7, uDust.z * 2.2, abs(rr));
      if (ringMask > 0.0) {
        // rays grazing the plane: the erf difference loses precision, Simpson's rule is exact enough there
        float seg = abs(k) * span < 1.2
          ? span / 6.0 * (exp(-pow2(v0)) + 4.0 * exp(-pow2(v0 + 0.5 * k * span)) + exp(-pow2(v0 + k * span)))
          : 0.8862269 / k * (erfApprox(v0 + k * span) - erfApprox(v0));
        float ang = atan(qc.z, uRingR - qc.x);
        float streak = 0.6 + 0.8 * textureLod(uNoise3, vec3(rr * 0.017, ang * 0.9, 0.21), 2.0).g;
        col += max(seg, 0.0) * ringMask * streak;
      }
      a = b;
    }
    float farTau = col * sig * 0.5;
    float tr = exp(-farTau);
    vec3 J = uDustColor * (uSunColor * phase + uAmbientDust);
    S += T * (1.0 - tr) * J;
    T *= tr;
  }
  o = vec4(S, T);
}`;

  // =================================================================================================================
  // Geometry helpers for outposts and ships
  // =================================================================================================================
  const MATS = { white: 0, metal: 1, paint: 2, windows: 3, solar: 4, lamp: 5, beacon: 6, cyan: 7, gold: 8, ore: 9, glow: 10, pad: 11, engine: 12, glass: 13 };

  class Builder {
    constructor() { this.parts = []; this.xf = null; }
    /** uniform scale about a point, applied to everything added afterwards (site scale) */
    point(p) { const x = this.xf; return x ? v3.add(x.c, v3.scale(v3.sub(p, x.c), x.s)) : p; }
    add(geom, matrix, mat, seed = 0, phase = 0) {
      const g = G.transform(geom, matrix);
      if (this.xf) { const { c, s } = this.xf, q = g.positions; for (let i = 0; i < q.length; i += 3) for (let k = 0; k < 3; k++) q[i + k] = c[k] + (q[i + k] - c[k]) * s; }
      G.tag(g, MATS[mat], 0, seed, phase);
      this.parts.push(g);
      return this;
    }
    /** box of thickness t between two points */
    strut(a, b, t, mat) {
      const dir = v3.sub(b, a), len = v3.len(dir);
      if (len < 1e-6) return this;
      const y = v3.scale(dir, 1 / len), x = v3.perp(y), z = v3.cross(x, y);
      return this.add(G.box(t, len, t), m4.compose(x, y, z, v3.scale(v3.add(a, b), 0.5)), mat, 0.3);
    }
    build() { return this.parts.length ? G.merge(this.parts) : null; }
  }

  const hemisphere = (R, nu = 32, nv = 10) => G.surface(nu, nv, (u, v) => {
    const a = -u * Math.PI * 2, e = v * Math.PI * 0.5;
    const n = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
    return { p: v3.scale(n, R), n, uv: [a * R * -1, e * R] };
  });
  /** unit sphere with arc-length UVs for a given world radius (panel seams keep their physical size) */
  const sphereUv = (R, nu = 28, nv = 18) => G.surface(nu, nv, (u, v) => {
    const a = -u * Math.PI * 2, e = (v - 0.5) * Math.PI;
    const n = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
    return { p: n, n, uv: [-a * R, e * R] };
  });
  const dishShape = (R, depth) => G.surface(24, 6, (u, v) => {
    const a = u * Math.PI * 2, r = v * R;
    const y = depth * v * v;
    const n = v3.normalize([-Math.cos(a) * 2 * depth * v / R, 1, Math.sin(a) * 2 * depth * v / R]);
    return { p: [Math.cos(a) * r, y, -Math.sin(a) * r], n, uv: [a * R, r] };
  });

  function buildShip(kind, rng) {
    const b = new Builder();
    const I = (t, s = [1, 1, 1]) => m4.compose([s[0], 0, 0], [0, s[1], 0], [0, 0, s[2]], t);
    const zCyl = (t) => m4.compose([1, 0, 0], [0, 0, 1], [0, -1, 0], t); // cylinder axis along +Z
    const engines = [];
    if (kind === 'hauler') {
      b.add(G.box(0.012, 0.012, 0.15), I([0, 0, 0]), 'metal', 0.1);
      for (let i = 0; i < 4; i++) for (const side of [-1, 1]) {
        const z = -0.046 + i * 0.031;
        b.add(G.box(0.019, 0.019, 0.027), I([side * 0.017, 0, z]), rng.chance(0.7) ? 'paint' : 'white', rng.next());
        b.add(G.box(0.006, 0.002, 0.026), I([side * 0.006, 0.0095, z]), 'metal', 0.5);
      }
      b.add(G.box(0.026, 0.016, 0.026), I([0, 0.004, 0.086]), 'windows', 0.7);
      b.add(G.box(0.018, 0.006, 0.014), I([0, 0.015, 0.082]), 'white', 0.2);
      b.add(G.box(0.044, 0.024, 0.026), I([0, 0, -0.082]), 'white', 0.4);
      b.add(G.box(0.002, 0.03, 0.002), I([0.008, 0.028, 0.078]), 'metal', 0.2);
      for (const x of [-0.013, 0.013]) for (const y of [-0.0065, 0.0065]) {
        b.add(G.cylinder(0.0062, 0.0045, 0.014, 14, true), zCyl([x, y, -0.101]), 'metal', 0.2);
        b.add(G.cylinder(0.0048, 0.0048, 0.001, 14, true), zCyl([x, y, -0.1085]), 'engine', rng.next());
        engines.push([x, y, -0.109]);
      }
      b.add(G.box(0.003, 0.003, 0.003), I([0.031, 0, 0.0]), 'cyan', 0.1);
      b.add(G.box(0.003, 0.003, 0.003), I([-0.031, 0, 0.0]), 'beacon', 0.1, 0.3);
      b.add(G.box(0.062, 0.002, 0.002), I([0, 0, 0]), 'metal', 0.1);
    } else if (kind === 'shuttle') {
      b.add(G.cylinder(0.007, 0.0045, 0.034, 14, true), zCyl([0, 0, 0.0]), 'white', rng.next());
      b.add(G.cylinder(0.0045, 0.001, 0.012, 14, true), zCyl([0, 0, 0.023]), 'paint', rng.next());
      b.add(G.box(0.008, 0.004, 0.006), I([0, 0.005, 0.012]), 'windows', 0.3);
      b.add(G.box(0.036, 0.0014, 0.012), I([0, -0.002, -0.008]), 'paint', 0.2);
      b.add(G.box(0.0014, 0.012, 0.009), I([0, 0.008, -0.013]), 'white', 0.2);
      for (const x of [-0.0085, 0.0085]) {
        b.add(G.cylinder(0.0032, 0.0028, 0.014, 10, true), zCyl([x, -0.001, -0.018]), 'metal', 0.2);
        b.add(G.cylinder(0.0024, 0.0024, 0.001, 10, true), zCyl([x, -0.001, -0.0255]), 'engine', rng.next());
        engines.push([x, -0.001, -0.026]);
      }
    } else { // ore cart
      b.add(G.box(0.006, 0.0035, 0.009), I([0, 0.003, 0]), 'paint', 0.2);
      b.add(G.box(0.0048, 0.0024, 0.0072), I([0, 0.0058, 0]), 'ore', 0.4);
      b.add(G.box(0.0012, 0.0012, 0.0012), I([0, 0.0035, 0.005]), 'lamp', 0.4);
    }
    return { geometry: b.build(), engines };
  }

  // =================================================================================================================
  // The asteroid belt instance
  // =================================================================================================================
  const FAMILY_KINDS = ['potato', 'shard', 'rubble', 'binary', 'cratered', 'slab', 'ridged', 'lumpy'];
  const NBODY = 3;              // families 0..2 are the named large bodies, 3.. are shared shapes
  /** allocation-free weighted index picker (used tens of thousands of times by the layout) */
  const indexPicker = (rng, weights) => {
    const cum = []; let total = 0;
    for (const w of weights) { total += w; cum.push(total); }
    return () => { const x = rng.next() * total; let k = 0; while (k < cum.length - 1 && x > cum[k]) k++; return k; };
  };
  const NFAM = NBODY + FAMILY_KINDS.length;
  const LOD_SUB = [6, 5, 4, 3, 2, 1];
  const LOD_PX = [170, 70, 28, 11, 4.2, 1.25];
  const LOD_SHADOW_STEPS = [14, 12, 10, 8, 0, 0];
  const BELT_LEN = 140;
  const SHEAR = 0.0016;
  const RING_R = 520;
  const RING_TH0 = (BELT_LEN * 0.42) / RING_R;   // the far ring starts where the instanced near field ends

  class AsteroidBelt {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.spec = spec;
      this.ready = false;
      this.disposed = false;
      this.needsRedraw = false;
      this.stepsDone = 0;
      this.stepsTotal = 1;
      this.textures = [];
      this.buffers = [];
      this.vaos = [];
      this.meshes = [];
      const q = ctx.quality;
      this.detailScale = q.meshDetail || 1;
      this.qid = q.id;
    }

    async init() {
      const { glu } = this.ctx;
      const prog = (vs, fs, name, defines) => WS.core.Passes.program(glu, vs, fs, { name, defines });
      this.programs = {
        rock: prog(ROCK_VS, ROCK_FS, 'belt-rock'),
        rockShadow: prog(ROCK_VS, SHADOW_FS, 'belt-rock-shadow', { SHADOW: 1 }),
        hero: prog(HERO_VS, HERO_FS, 'belt-hero'),
        heroShadow: prog(HERO_VS, SHADOW_FS, 'belt-hero-shadow', { SHADOW: 1 }),
        struct: prog(STRUCT_VS, STRUCT_FS, 'belt-struct'),
        structShadow: prog(STRUCT_VS, SHADOW_FS, 'belt-struct-shadow', { SHADOW: 1 }),
        rockPoint: prog(ROCKPOINT_VS, POINT_FS, 'belt-rock-points'),
        ringPoint: prog(RINGPOINT_VS, POINT_FS, 'belt-ring-points'),
        planet: WS.core.Passes.screen(glu, PLANET_FS, { name: 'belt-planet' }),
        dust: WS.core.Passes.screen(glu, DUST_FS, { name: 'belt-dust' }),
        composite: Kit.compositeProgram(glu),
        volFilter: Kit.volumeFilterProgram(glu),
      };
      this.shapePrograms = Kit.shapePrograms(glu);
      this.sprites = new Kit.Sprites(this.ctx, 3000);
      this.layout();
      this.noise = Kit.noise3D(this.ctx, Math.min(128, glu.max3DSize), this.spec.noiseSeed ^ 0x51ed);
      this.detail = Kit.detailMaps(this.ctx, this.spec.noiseSeed & 0xffffff, Math.min(this.qid === 'low' ? 512 : 1024, this.ctx.glu.maxTextureSize));
      await WS.core.Passes.ready(glu, [...Object.values(this.programs), ...Object.values(this.shapePrograms), this.noise.program, this.detail.program, this.sprites.prog]);
      if (this.disposed) return;
      this.queueBakes();
    }

    // ---- deterministic scene layout ------------------------------------------------------------------------------
    layout() {
      const spec = this.spec, b = spec.belt;
      const rng = rngCreate((spec.noiseSeed ^ 0x7a57e) >>> 0);
      this.rng = rng;
      // default sun direction defines the belt plane (the star lies in the plane)
      const az = spec.star.azimuth * DEG, el = spec.star.elevation * DEG;
      const s = v3.fromAzEl(az, el);
      let n = v3.normalize(v3.sub([0, 1, 0], v3.scale(s, s[1])));
      n = v3.rotate(n, s, (b.roll || 0) * DEG);
      const t = v3.normalize(v3.cross(s, n));
      this.basis = [s, n, t];
      this.beltBasis = m3.fromColumns(s, n, t);
      this.beltInv = m3.transpose(this.beltBasis);
      const cam = spec.camera;
      this.camDir = v3.fromAzEl(cam.yaw, cam.pitch);
      this.camPos0 = v3.scale(this.camDir, cam.distance);
      const fwd = v3.scale(this.camDir, -1);
      const right = v3.normalize(v3.cross(fwd, [0, 1, 0]));
      const up = v3.cross(right, fwd);
      this.cam0 = { pos: this.camPos0, fwd, right, up };

      // hero shape
      const hero = b.hero;
      const hrng = rngCreate(hero.seed >>> 0);
      this.heroParams = shapeParams(hero.shape, hrng);
      const hp = this.heroParams;
      hp.frq = [hp.frq[0], hp.frq[1], hp.frq[2], hp.frq[3] * 1.35];
      hp.cell = [hp.cell[0], 3.6, Math.min(0.72, hp.cell[2] + 0.08), Math.max(hp.cell[3], hero.shape === 'potato' ? 0.0055 : 0)];
      if (hp.cell[3] > 0 && hp.groove[1] === 1) hp.groove = [...v3.normalize([hrng.range(-1, 1), hrng.range(-0.3, 0.3), hrng.range(-1, 1)]), hrng.range(6, 9)];
      // orientation: long axis roughly across the view, slight random tilt
      const tilt = m3.mul(m3.rotZ(hrng.range(-0.35, 0.35)), m3.rotX(hrng.range(-0.25, 0.25)));
      this.heroTilt = m3.mul(tilt, m3.rotY(hrng.range(-0.45, 0.45)));
      // make sure one or two large craters face the camera
      const mirror = b.mirror < 0 ? -1 : 1;
      this.mirror = mirror;
      const faceDir = (dx, dy) => {
        const w = v3.normalize(v3.add(v3.add(this.camDir, v3.scale(right, dx * mirror)), v3.scale(up, dy)));
        return m3.apply(m3.transpose(this.heroRotation(0)), w);
      };
      hp.craters.unshift({ dir: faceDir(-0.55, 0.35), a: hrng.range(0.3, 0.48), depth: 0.07, flat: 0.25, rim: 0.3, fresh: 0 });
      hp.craters.push({ dir: faceDir(-0.85, -0.45), a: hrng.range(0.12, 0.18), depth: 0.035, flat: 0, rim: 0.32, fresh: 1 });
      // outpost sites (object space), chosen around the terminator facing the camera
      const siteWorld = (dx, dy, sunBias) => {
        const c = this.camDir;
        const term = v3.normalize(v3.sub(c, v3.scale(s, v3.dot(c, s))));
        return v3.normalize(v3.add(v3.add(v3.add(term, v3.scale(s, sunBias)), v3.scale(right, dx * mirror)), v3.scale(up, dy)));
      };
      const toObj = (w) => v3.normalize(m3.apply(m3.transpose(this.heroRotation(0)), w));
      this.sites = [
        { name: 'base', dir: toObj(siteWorld(0.08, -0.26, 0.05)), radius: 0.235, type: 0 },
        { name: 'pit', dir: toObj(siteWorld(0.36, 0.16, -0.02)), radius: 0.12, type: 1, depth: 0.045 },
        { name: 'solar', dir: toObj(siteWorld(-0.28, -0.12, 0.32)), radius: 0.11, type: 0 },
      ];

      // families
      this.familyParams = [];
      for (let i = 0; i < NBODY; i++) {
        const body = b.bodies[i];
        this.familyParams.push(shapeParams(body.shape, rngCreate(body.seed >>> 0)));
      }
      for (let i = 0; i < FAMILY_KINDS.length; i++) this.familyParams.push(shapeParams(FAMILY_KINDS[i], rng.fork('fam' + i)));

      this.layoutInstances(rng.fork('instances'));
      this.layoutRing(rng.fork('ring'));
      this.layoutPlanet();
      this.layoutShips(rng.fork('ships'));
    }

    heroRotation(t) {
      const h = this.spec.belt.hero;
      return m3.mul(this.heroTilt, m3.rotY(h.spin * 0 + (h.spinRate || 0) * t));
    }

    /** instance position at time t (mirrors dbrBeltPos) */
    position(i, t, out) {
      const d = this.inst, o = i * 20;
      const type = d[o + 9];
      let fade = 1;
      if (type === 0) {
        const x = d[o] + 0.35 * d[o + 10] * Math.cos(0.021 * t + d[o + 11]);
        const y = d[o + 1] + d[o + 10] * Math.sin(0.021 * t + d[o + 11]);
        const v = -1.5 * SHEAR * d[o] + (((d[o + 11] * 7.31) % 1) - 0.5) * 0.016;
        const L = BELT_LEN;
        let z = (((d[o + 2] + v * t + 0.5 * L) % L) + L) % L - 0.5 * L;
        const az = Math.abs(z);
        if (az > 0.42 * L) fade = 1 - smooth(0.42 * L, 0.497 * L, az);
        const [bx, by, bz] = this.basis;
        out[0] = bx[0] * x + by[0] * y + bz[0] * z;
        out[1] = bx[1] * x + by[1] * y + bz[1] * z;
        out[2] = bx[2] * x + by[2] * y + bz[2] * z;
      } else if (type === 1) {
        const a = d[o + 19] * t;
        const r = v3.rotate([d[o], d[o + 1], d[o + 2]], [d[o + 16], d[o + 17], d[o + 18]], a);
        out[0] = r[0]; out[1] = r[1]; out[2] = r[2];
      } else if (type === 3) {
        const R = this.heroRotNow, x = d[o], y = d[o + 1], z = d[o + 2];
        out[0] = R[0] * x + R[3] * y + R[6] * z; out[1] = R[1] * x + R[4] * y + R[7] * z; out[2] = R[2] * x + R[5] * y + R[8] * z;
      } else {
        out[0] = d[o]; out[1] = d[o + 1] + d[o + 10] * Math.sin(0.05 * t + d[o + 11]); out[2] = d[o + 2];
      }
      return fade;
    }

    layoutInstances(rng) {
      const spec = this.spec, b = spec.belt;
      const dens = (this.qid === 'low' ? 0.55 : this.qid === 'medium' ? 0.8 : this.qid === 'ultra' ? 1.25 : this.qid === 'max' ? 2.5 : 1) * clamp(b.density ?? 1, 0.5, 1.4);
      const nBelt = Math.round(11000 * dens), nSwarm = Math.round(1700 * dens), nMoon = Math.round(260 * dens);
      const maxRandom = Math.round((nBelt + nSwarm + nMoon) * 1.5);
      this.nBoulders = Math.round((this.qid === 'low' ? 3000 : this.qid === 'medium' ? 7000 : this.qid === 'ultra' ? 20000 : this.qid === 'max' ? 40000 : 13000) * clamp(b.density ?? 1, 0.6, 1.3));
      // a belt's size law is a material property: icy dust is ground fine, metallic belts keep big nuggets
      const alpha = clamp(b.sizeAlpha ?? 2.15, 1.5, 3.2), sizeMax = clamp(b.sizeMax ?? 0.42, 0.2, 0.55);
      const data = new Float32Array((maxRandom + 64 + this.nBoulders) * 20);
      this.inst = data;
      let n = 0;
      const weights = b.weights;
      const famWeights = [[0, 0.2], [1, 0.14], [2, 0.12], [3, 0.08], [4, 0.14], [5, 0.12], [6, 0.1], [7, 0.1]];
      const push = (o) => {
        const k = n * 20;
        const axis = rng.unitVector();
        data.set([o.pos[0], o.pos[1], o.pos[2], o.r,
          axis[0], axis[1], axis[2], o.spin ?? (rng.range(-1, 1) * 0.12 / Math.pow(Math.max(o.r, 0.02) * 10, 0.4)),
          rng.range(0, Math.PI * 2), o.type, o.amp || 0, rng.range(0, Math.PI * 2),
          o.family, o.material, rng.next(), o.albedo ?? rng.range(0.72, 1.28)], k);
        if (o.type === 1) data.set([o.orbit[0], o.orbit[1], o.orbit[2], o.orbitRate], k + 16);
        else {
          const st = o.stretch || (() => { const a = rng.range(0.8, 1.22), c = rng.range(0.75, 1.15); return [a, 1 / Math.sqrt(a * c), c]; })();
          data.set([st[0], st[1], st[2], 0], k + 16);
        }
        n++;
      };
      const pickMat = indexPicker(rng, weights);
      // named large bodies first (never culled by the density slider)
      this.bodies = [];
      b.bodies.forEach((body, i) => {
        const dir = v3.fromAzEl(body.azimuth * DEG, body.elevation * DEG);
        const pos = v3.scale(dir, body.distance);
        const stretch = [1, 1, 1];
        push({ pos, r: body.radius, type: 2, family: i, material: body.material, albedo: 1.0, spin: rng.range(0.002, 0.006) * (rng.chance(0.5) ? 1 : -1), stretch, amp: 0 });
        this.bodies.push({ ...body, pos, index: n - 1 });
      });
      // set pieces framing the default view
      const c0 = this.cam0;
      const camPoint = (hd, vd, dist) => {
        const d = v3.normalize(v3.add(v3.add(c0.fwd, v3.scale(c0.right, Math.tan(hd * this.mirror * DEG))), v3.scale(c0.up, Math.tan(vd * DEG))));
        return v3.add(c0.pos, v3.scale(d, dist * (spec.camera.distance / 5.5)));
      };
      const pieces = [
        [camPoint(-23.5, -14.0, 2.7), 0.16], [camPoint(25.5, -17.5, 3.1), 0.12], [camPoint(-17, 11.5, 9.5), 0.34],
        [camPoint(21, -6.5, 8.2), 0.26], [camPoint(-30, -2, 12), 0.52], [camPoint(10, 12.5, 15), 0.42],
        [camPoint(13.5, -13, 4.4), 0.045], [camPoint(-10, -15, 3.6), 0.035],
      ];
      for (const [p, r] of pieces) {
        const jit = [rng.range(-0.25, 0.25), rng.range(-0.2, 0.2), rng.range(-0.25, 0.25)];
        const pos = v3.add(p, v3.scale(jit, r * 2));
        push({ pos, r: r * rng.range(0.85, 1.15), type: 2, family: NBODY + rng.int(0, FAMILY_KINDS.length - 1), material: pickMat(), amp: 0.01 });
      }
      this.fixedCount = n;
      // shared helper: is a position acceptable (clear of the central rock tube, the default camera and the view cone)
      const camDist = v3.len(c0.pos);
      const ok = (p, r) => {
        const q = m3.apply(this.beltInv, p);
        if (Math.hypot(q[0], q[1] * 1.4) < 2.15 + r) return false;
        if (v3.len(p) < 1.9 + r) return false;
        const rel = v3.sub(p, c0.pos), d = v3.len(rel);
        if (d < 0.9 + r * 14) return false;
        const along = v3.dot(rel, c0.fwd);
        if (along > 0 && along < camDist + 0.5) {
          const ang = Math.acos(clamp(along / d, -1, 1));
          if (ang < Math.atan(1.25 / camDist) + r / d && r / d > 0.0065) return false;
        }
        return true;
      };
      // random population: interleave sources so any prefix stays representative
      const clumps = [];
      for (let i = 0; i < 90; i++) {
        const x = rng.gauss(0, 11), z = rng.range(-BELT_LEN / 2, BELT_LEN / 2), y = rng.gauss(0, b.thickness * 0.35);
        clumps.push([x, y, z, rng.range(0.4, 1.8)]);
      }
      const gapA = rng.range(5, 11) * (rng.chance(0.5) ? 1 : -1), gapB = rng.range(14, 22) * -Math.sign(gapA);
      this.gaps = [gapA, gapB, rng.range(1.2, 2.2), rng.range(1.8, 3.0)];
      const sizeLaw = (rmin, rmax, alpha) => Math.min(rmax, rmin * Math.pow(Math.max(1e-6, rng.next()), -1 / alpha));
      const beltRock = () => {
        for (let tries = 0; tries < 20; tries++) {
          const r = sizeLaw(0.015, sizeMax, alpha);
          let x, y, z;
          if (rng.chance(0.3)) {
            const c = rng.pick(clumps);
            x = c[0] + rng.gauss(0, c[3]); y = c[1] + rng.gauss(0, c[3] * 0.35); z = c[2] + rng.gauss(0, c[3] * 1.5);
          } else {
            x = rng.gauss(0, b.width * 0.42);
            if (Math.abs(x) > b.width) continue;
            z = rng.chance(0.4) ? rng.gauss(0, 16) : rng.range(-BELT_LEN / 2, BELT_LEN / 2);
            y = rng.gauss(0, b.thickness * 0.42) * (1 + 0.5 * rng.next() * rng.next() * 2);
          }
          const gap = Math.exp(-(((x - gapA) / this.gaps[2]) ** 2)) + Math.exp(-(((x - gapB) / this.gaps[3]) ** 2));
          if (rng.next() < gap * 0.75) continue;
          const p = m3.apply(this.beltBasis, [x, y, z]);
          if (!ok(p, r)) continue;
          const region = Math.sin(x * 0.31 + z * 0.17) + Math.sin(z * 0.11 - x * 0.07);
          const material = rng.chance(0.35) ? (region > 0.4 ? 0 : region < -0.5 ? 1 : pickMat()) : pickMat();
          push({ pos: [x, y, z], r, type: 0, family: NBODY + rng.weighted(famWeights), material, amp: rng.range(0, 0.25) });
          return true;
        }
        return false;
      };
      const swarmRock = () => {
        for (let tries = 0; tries < 20; tries++) {
          const r = sizeLaw(0.0065, 0.09 * (sizeMax / 0.42), alpha - 0.15);
          const dir = rng.unitVector();
          const dist = 2.0 + 9.0 * Math.pow(rng.next(), 1.4);
          const pw = [dir[0] * dist, dir[1] * dist * 0.42, dir[2] * dist];
          if (!ok(pw, r)) continue;
          const q = m3.apply(this.beltInv, pw);
          push({ pos: q, r, type: 0, family: NBODY + rng.weighted(famWeights), material: pickMat(), amp: rng.range(0, 0.1) });
          return true;
        }
        return false;
      };
      const moonlet = () => {
        const r = sizeLaw(0.0035, 0.022 * (sizeMax / 0.42), alpha + 0.05);
        const radius = rng.range(1.45, 2.4);
        const axis = v3.normalize(v3.add(this.basis[1], v3.scale(rng.unitVector(), 0.45)));
        const e1 = v3.perp(axis), e2 = v3.cross(axis, e1);
        const th = rng.range(0, Math.PI * 2);
        const pos = v3.add(v3.add(v3.scale(e1, Math.cos(th) * radius), v3.scale(e2, Math.sin(th) * radius)), v3.scale(axis, rng.gauss(0, 0.07)));
        if (r > 0.007) {
          const rel = v3.sub(pos, c0.pos), d = v3.len(rel);
          if (d < camDist + 0.3 && Math.acos(clamp(v3.dot(rel, c0.fwd) / d, -1, 1)) < 0.2) return;
        }
        push({ pos, r, type: 1, family: NBODY + rng.weighted(famWeights), material: pickMat(), orbit: axis, orbitRate: 0.035 / Math.pow(radius, 1.5) });
      };
      const total = maxRandom;
      const shareBelt = nBelt / (nBelt + nSwarm + nMoon), shareSwarm = nSwarm / (nBelt + nSwarm + nMoon);
      for (let i = 0; i < total; i++) {
        const u = rng.next();
        if (u < shareBelt) beltRock(); else if (u < shareBelt + shareSwarm) swarmRock(); else moonlet();
      }
      this.count = n;
      this.nominal = Math.min(n - this.fixedCount, Math.round((nBelt + nSwarm + nMoon)));
    }

    /** half-buried boulders on the central rock, appended once its shape is known */
    scatterBoulders() {
      const b = this.spec.belt, d = this.inst;
      const rng = rngCreate((b.hero.seed ^ 0xb01de) >>> 0);
      const S = this.heroScale;
      this.boulderStart = this.count;
      const fields = [];
      for (let i = 0; i < 42; i++) fields.push({ d: rng.unitVector(), s: rng.range(0.04, 0.2), big: rng.next() });
      const clear = this.sites.map((s) => ({ d: s.dir, c: Math.cos(s.radius * (s.type === 1 ? 1.25 : 1.35)) }));
      const families = [NBODY, NBODY + 1, NBODY + 2, NBODY + 4, NBODY + 7];
      let n = this.count;
      for (let k = 0; k < this.nBoulders; k++) {
        let dir, big = 0.5;
        if (rng.chance(0.55)) {
          const f = rng.pick(fields);
          dir = v3.normalize(v3.add(f.d, v3.scale([rng.gauss(), rng.gauss(), rng.gauss()], f.s * 0.6)));
          big = f.big;
        } else dir = rng.unitVector();
        if (clear.some((s) => v3.dot(s.d, dir) > s.c)) continue;
        const r = Math.min(0.028 + 0.018 * big, 0.0031 * Math.pow(Math.max(1e-5, rng.next()), -0.56));
        const e1 = v3.perp(dir), e2 = v3.cross(dir, e1), h = 0.012;
        const pt = (u, w) => { const q = v3.normalize(v3.add(dir, v3.add(v3.scale(e1, u), v3.scale(e2, w)))); return v3.scale(q, this.heroRadius(q) * S); };
        const p = pt(0, 0);
        let nrm = v3.normalize(v3.cross(v3.sub(pt(h, 0), pt(-h, 0)), v3.sub(pt(0, h), pt(0, -h))));
        if (v3.dot(nrm, dir) < 0) nrm = v3.scale(nrm, -1);
        const pos = v3.sub(p, v3.scale(nrm, r * rng.range(0.2, 0.55)));
        const axis = rng.unitVector(), o = n * 20;
        d.set([pos[0], pos[1], pos[2], r, axis[0], axis[1], axis[2], 0, rng.range(0, 6.28), 3, 0, 0,
          rng.pick(families), b.hero.material, rng.next(), (b.hero.brightness ?? 1) * rng.range(0.78, 1.22),
          rng.range(0.85, 1.25), rng.range(0.55, 0.9), rng.range(0.75, 1.15), 0], o);
        n++;
      }
      this.count = n;
    }

    layoutRing(rng) {
      const spec = this.spec, b = spec.belt;
      const ringAlpha = clamp(b.sizeAlpha ?? 2.15, 1.5, 3.2), ringMax = 0.75 * clamp((b.sizeMax ?? 0.42) / 0.42, 0.55, 1.3);
      const count = Math.round((this.qid === 'low' ? 32000 : this.qid === 'medium' ? 60000 : 100000) * clamp(b.density ?? 1, 0.6, 1.25));
      const a = new Float32Array(count * 8);
      const th0 = RING_TH0;
      const mats = b.materials;
      const pickMat = indexPicker(rng, b.weights);
      const [g0, g1, w0, w1] = this.gaps;
      for (let i = 0; i < count; i++) {
        const side = rng.next() < 0.5 ? 1 : -1;
        const th = side * (th0 + (Math.PI - th0) * Math.pow(rng.next(), 1.7));
        let dr = rng.gauss(0, b.width * 0.55);
        const inGap = Math.exp(-(((dr + g0) / w0) ** 2)) + Math.exp(-(((dr + g1) / w1) ** 2));
        if (rng.next() < 0.7 * inGap) dr += w0 * 2.5;
        const h = rng.gauss(0, b.thickness * (0.8 + 0.9 * rng.next()) * (1 + 2.6 * Math.abs(th) / Math.PI));
        const size = Math.min(ringMax, 0.055 * Math.pow(Math.max(1e-5, rng.next()), -1 / ringAlpha));
        const c = mats[pickMat()].a;
        const k = rng.range(0.7, 1.35), o = i * 8;
        a[o] = th; a[o + 1] = dr; a[o + 2] = h; a[o + 3] = size;
        a[o + 4] = c[0] * k; a[o + 5] = c[1] * k; a[o + 6] = c[2] * k; a[o + 7] = rng.range(0.6, 1.4) * 0.00005;
      }
      this.ringData = a;
      this.ringCount = count;
    }

    layoutPlanet() {
      const p = this.spec.belt.planet;
      const dir = v3.fromAzEl(p.azimuth * DEG, p.elevation * DEG);
      const D = 700;
      const R = D * Math.sin(p.angularRadius * DEG);
      const toCam = v3.scale(dir, -1);
      const side = v3.normalize(v3.cross([0, 1, 0], dir));
      const axis = v3.normalize(v3.add(v3.add([0, 1, 0], v3.scale(toCam, 0.28)), v3.scale(side, Math.tan(p.tilt * DEG))));
      const x = v3.normalize(v3.cross(axis, [0.3, 0.1, 0.95]));
      const z = v3.cross(x, axis);
      const rng = rngCreate((p.seed ^ 0x9e3) >>> 0);
      // the great spot faces the observer
      const lonToCam = Math.atan2(v3.dot(toCam, z), v3.dot(toCam, x));
      const storms = [];
      storms.push(-rng.range(0.25, 0.42), lonToCam + rng.range(-0.5, 0.5), rng.range(0.13, 0.2), p.kind === 'ice' ? 0.55 : p.kind === 'saturnine' ? 0.25 : 0.85);
      storms.push(rng.range(0.2, 0.6), lonToCam + rng.range(-1.3, 1.3), rng.range(0.05, 0.09), 0.6);
      storms.push(-rng.range(0.55, 0.75), lonToCam + rng.range(-1.2, 1.2), rng.range(0.035, 0.06), 0.55);
      this.planet = { dir, center: v3.scale(dir, D), radius: R, basis: m3.fromColumns(x, axis, z), storms };
    }

    layoutShips(rng) {
      const c0 = this.cam0;
      const pt = (hd, vd, dist) => {
        const d = v3.normalize(v3.add(v3.add(c0.fwd, v3.scale(c0.right, Math.tan(hd * this.mirror * DEG))), v3.scale(c0.up, Math.tan(vd * DEG))));
        return v3.add(c0.pos, v3.scale(d, dist * (this.spec.camera.distance / 5.5)));
      };
      this.shipDefs = [
        { kind: 'hauler', scale: 1.05, period: 160, phase: rng.range(0.31, 0.4), path: [pt(36, -19, 2.4), pt(18, -12.5, 3.3), pt(-4, -12, 4.4), pt(-40, -4, 8)] },
        { kind: 'shuttle', scale: 1.1, period: 48, phase: 0.2, from: 'pad', path: [null, null, pt(17, 3, 5.0), pt(24, 7, 14)] },
        { kind: 'shuttle', scale: 0.9, period: 70, phase: 0.62, path: [pt(-34, 14, 9), pt(-12, 13, 6), pt(-6, 9, 5.2), pt(-3, -2, 4.9)] },
      ];
    }

    // ---- baking --------------------------------------------------------------------------------------------------
    queueBakes() {
      const { glu, queue } = this.ctx;
      const q = this.ctx.quality;
      const hi = Math.min(q.id === 'ultra' ? 2048 : q.id === 'low' ? 512 : q.id === 'max' ? 6144 : 1024, glu.maxCubeSize);
      const heroR = q.id === 'low' ? 256 : 512;
      const bodyN = q.id === 'low' ? 256 : 512, genN = q.id === 'low' ? 128 : 256;
      let steps = 0;
      const step = (fn, cost = 1) => { steps++; queue.push(() => { fn(); this.stepsDone++; }, { owner: this, cost }); };
      step(() => this.detail.bake(0), 3);
      step(() => this.detail.bake(1), 3);
      for (let z = 0; z < this.noise.size; z += 16) step(() => this.noise.slices(z, z + 16), 1.2);
      step(() => this.noise.finish(), 0.2);
      const cube = (size, format, mipmaps) => { const t = glu.textureCube({ size, format, mipmaps }); this.textures.push(t); return t; };
      // central rock: sites flatten the terrain, so their base radius is estimated from a first low-res radius bake
      this.hero = { radius: cube(heroR, 'r32f', false), normal: null, albedo: null };
      const probe = cube(64, 'r32f', false);
      const bake = (program, targets, uniforms, tile, cost, done) => {
        steps++;
        glu.bakeCube({ queue, owner: this, program, targets, uniforms, tile, cost, onDone: () => { this.stepsDone++; done?.(); } });
      };
      // normal + albedo cubes of a shape: one mask pass into shared temporaries, then the finishing pass (the queue is
      // sequential, so one temporary pair per resolution serves every shape)
      const temps = new Map();
      const surface = (out, uniforms, cost, done) => {
        const size = out.normal.width;
        let tmp = temps.get(size);
        if (!tmp) { tmp = { r: cube(size, 'r32f', false), m: cube(size, 'rgba8', false) }; temps.set(size, tmp); }
        glu.bakeCube({ queue, owner: this, program: this.shapePrograms.mask, targets: [tmp.r, tmp.m], uniforms, tile: 256, cost });
        bake(this.shapePrograms.finish, [out.normal, out.albedo], { uR: tmp.r, uM: tmp.m }, 256, 0.2, done);
      };
      const releaseTemps = () => {
        for (const t of temps.values()) { t.r.dispose(); t.m.dispose(); this.textures = this.textures.filter((x) => x !== t.r && x !== t.m); }
        temps.clear();
      };
      bake(this.shapePrograms.radius, [probe], () => shapeUniforms(this.heroParams, []), 64, 0.3);
      step(() => {
        // base radius of each site from the undisturbed shape
        for (const s of this.sites) {
          const { face, s: u, t } = dirToCube(s.dir);
          const px = Math.min(63, Math.floor(u * 64)), py = Math.min(63, Math.floor(t * 64));
          const data = glu.readFloat(probe, { face, x: Math.max(0, px - 1), y: Math.max(0, py - 1), width: 3, height: 3 });
          let sum = 0; for (let i = 0; i < 9; i++) sum += data[i * 4];
          s.base = sum / 9;
          if (s.type === 1) s.base += 0.004;
        }
        this.heroUniforms = shapeUniforms(this.heroParams, this.sites);
      }, 1);
      bake(this.shapePrograms.radius, [this.hero.radius], () => this.heroUniforms, 256, 1.2);
      const previewSize = Math.min(256, hi);
      const preview = { normal: cube(previewSize, 'rgba8', true), albedo: cube(previewSize, 'rgba8', true) };
      const fine = { normal: cube(hi, 'rgba8', true), albedo: cube(hi, 'rgba8', true) };
      this.hero.normal = preview.normal; this.hero.albedo = preview.albedo;
      surface(preview, () => this.heroUniforms, 0.5);
      // families
      this.families = this.familyParams.map((p, i) => {
        const named = i < NBODY;
        const f = { radius: cube(named ? 256 : 128, 'r32f', false), normal: cube(named ? bodyN : genN, 'rgba8', true), albedo: cube(named ? bodyN : genN, 'rgba8', true) };
        const u = shapeUniforms(p);
        bake(this.shapePrograms.radius, [f.radius], u, 256, 0.4);
        surface(f, u, named ? 0.8 : 0.45);
        return f;
      });
      step(() => this.finishAssets(), 4);
      // second stage: swap in the full resolution maps once they are complete
      surface(fine, () => this.heroUniforms, 1.4, () => {
        preview.normal.dispose(); preview.albedo.dispose();
        this.textures = this.textures.filter((t) => t !== preview.normal && t !== preview.albedo);
        this.hero.normal = fine.normal; this.hero.albedo = fine.albedo;
        releaseTemps();
        this.fine = true; this.needsRedraw = true;
      });
      this.stepsTotal = steps;
    }

    radiusSampler(tex) {
      const size = tex.width;
      const faces = [];
      for (let f = 0; f < 6; f++) {
        const raw = this.ctx.glu.readFloat(tex, { face: f });
        const a = new Float32Array(size * size);
        for (let i = 0; i < size * size; i++) a[i] = raw[i * 4];
        faces.push(a);
      }
      return (dir) => {
        const { face, s, t } = dirToCube(dir);
        const x = clamp(s * size - 0.5, 0, size - 1), y = clamp(t * size - 0.5, 0, size - 1);
        const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(size - 1, x0 + 1), y1 = Math.min(size - 1, y0 + 1);
        const fx = x - x0, fy = y - y0, a = faces[face];
        return lerp(lerp(a[y0 * size + x0], a[y0 * size + x1], fx), lerp(a[y1 * size + x0], a[y1 * size + x1], fx), fy);
      };
    }

    finishAssets() {
      const { gl, glu } = this.ctx;
      this.heroRadius = this.radiusSampler(this.hero.radius);
      let maxR = 0;
      const probe = Kit.icosphere(4).positions;
      for (let i = 0; i < probe.length; i += 3) maxR = Math.max(maxR, this.heroRadius([probe[i], probe[i + 1], probe[i + 2]]));
      if (!(maxR > 0.3 && maxR < 3)) { WS.reportError(`asteroids: unexpected central rock radius ${maxR}`); maxR = 1.2; }
      this.heroScale = clamp(1.14 / maxR, 0.75, 1.25);
      this.heroMaxR = maxR * this.heroScale;
      this.bodyRadius = this.families.slice(0, NBODY).map((f) => this.radiusSampler(f.radius));

      // rock LOD meshes: positions + indices; the instance id attribute is repointed per bucket
      this.idBuffer = gl.createBuffer(); this.buffers.push(this.idBuffer);
      this.lods = LOD_SUB.map((sub) => {
        const ico = Kit.icosphere(sub);
        const vao = gl.createVertexArray(); this.vaos.push(vao);
        gl.bindVertexArray(vao);
        const vb = gl.createBuffer(); this.buffers.push(vb);
        gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, ico.positions, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        const ib = gl.createBuffer(); this.buffers.push(ib);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ico.indices, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.idBuffer);
        gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 1, gl.UNSIGNED_INT, 0, 0); gl.vertexAttribDivisor(4, 1);
        gl.bindVertexArray(null);
        return { vao, indexCount: ico.indices.length };
      });
      // point sprites for sub-pixel rocks
      this.pointVao = gl.createVertexArray(); this.vaos.push(this.pointVao);
      this.pointBuffer = gl.createBuffer(); this.buffers.push(this.pointBuffer);
      gl.bindVertexArray(this.pointVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
      gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 1, gl.UNSIGNED_INT, 0, 0);
      gl.bindVertexArray(null);
      this.ringMesh = glu.mesh({ attributes: [{ loc: 0, data: this.ringData, size: 4, stride: 32, offset: 0 }], mode: gl.POINTS, count: this.ringCount });
      // second attribute shares the same buffer
      gl.bindVertexArray(this.ringMesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ringMesh.buffers[0]);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
      gl.bindVertexArray(null);
      this.meshes.push(this.ringMesh);
      this.scatterBoulders();
      // instance data texture
      const rows = Math.ceil((this.count * 5) / 1024);
      this.instTex = glu.texture2D({ width: 1024, height: rows, format: 'rgba32f', filter: 'nearest' });
      const full = new Float32Array(1024 * rows * 4);
      full.set(this.inst.subarray(0, this.count * 20));
      this.instTex.upload(full);
      this.textures.push(this.instTex);
      // hero shadow mesh (icosphere) and patch grid
      const ico = Kit.icosphere(this.qid === 'low' ? 5 : 6);
      this.heroShadowMesh = glu.mesh({ attributes: [{ loc: 0, data: ico.positions, size: 3 }], indices: ico.indices });
      this.meshes.push(this.heroShadowMesh);
      this.patchMesh = this.makePatchMesh(this.qid === 'low' ? 24 : 32);
      this.meshes.push(this.patchMesh);
      this.buildOutposts();
      this.buildShips();
      // visibility working arrays
      this.bucketOf = new Int16Array(this.count);
      this.bucketCounts = new Int32Array(NFAM * LOD_SUB.length);
      this.bucketOffsets = new Int32Array(NFAM * LOD_SUB.length);
      this.ids = new Uint32Array(this.count);
      this.pointIds = new Uint32Array(this.count);
      this.shadowIds = [];
      this.shadowIdBuffer = gl.createBuffer(); this.buffers.push(this.shadowIdBuffer);
      this.ready = true;
      this.needsRedraw = true;
    }

    makePatchMesh(N) {
      const verts = [], idx = [];
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) verts.push(i / N, j / N, 0);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
      const edge = (list) => {
        const base = verts.length / 3;
        for (const v of list) verts.push(verts[v * 3], verts[v * 3 + 1], 1);
        for (let k = 0; k < list.length - 1; k++) idx.push(list[k], list[k + 1], base + k, base + k, list[k + 1], base + k + 1);
      };
      const row = (j) => Array.from({ length: N + 1 }, (_, i) => j * (N + 1) + i);
      const col = (i) => Array.from({ length: N + 1 }, (_, j) => j * (N + 1) + i);
      edge(row(0)); edge(row(N)); edge(col(0)); edge(col(N));
      return this.ctx.glu.mesh({ attributes: [{ loc: 0, data: new Float32Array(verts), size: 3 }], indices: new Uint32Array(idx) });
    }

    // ---- mining outposts on the central rock -----------------------------------------------------------------------
    buildOutposts() {
      const rng = rngCreate((this.spec.belt.hero.seed ^ 0xb45e) >>> 0);
      const S = this.heroScale;
      const H = (d) => this.heroRadius(d) * S;
      const frame = (dir) => {
        const up = v3.normalize(dir);
        const east = v3.normalize(v3.cross([0.13, 1, 0.07], up));
        const north = v3.cross(up, east);
        return { up, east, north, r0: H(up) };
      };
      const at = (f, dx, dz, lift = 0) => {
        const d = v3.normalize(v3.add(v3.add(v3.scale(f.up, f.r0), v3.scale(f.east, dx)), v3.scale(f.north, dz)));
        return v3.scale(d, H(d) + lift);
      };
      const basisAt = (f, p, rot) => {
        const y = v3.normalize(p);
        let x = v3.add(v3.scale(f.east, Math.cos(rot)), v3.scale(f.north, Math.sin(rot)));
        x = v3.normalize(v3.sub(x, v3.scale(y, v3.dot(x, y))));
        return [x, y, v3.cross(x, y)];
      };
      const b = new Builder();
      const lights = [];
      const beacons = [];
      const lamp = [...this.spec.belt.lightColor];
      const addLight = (p, color, radius) => lights.push({ p: v3.scale(b.point(p), 1 / S), c: v3.scale(color, 4.2), r: (radius * (b.xf ? b.xf.s : 1) * 1.15) / S });
      const beacon = (p, color, phase) => beacons.push({ p: b.point(p), color, phase });
      // place a primitive whose local +Y is "up" on the ground at site-local (dx, dz)
      const put = (f, geom, dx, dz, lift, mat, rot = 0, seed = rng.next()) => {
        const p = at(f, dx, dz);
        const [x, y, z] = basisAt(f, p, rot);
        b.add(geom, m4.compose(x, y, z, v3.add(p, v3.scale(y, lift))), mat, seed);
        return { p, x, y, z };
      };
      // loose items: keep the site-scaled position but rest it on the terrain there (the uniform site scale alone
      // would leave things hovering over, or buried in, uneven ground)
      const drop = (f, geom, dx, dz, lift, mat, rot = 0, seed = rng.next()) => {
        const { c, s: k } = b.xf;
        const d = v3.normalize(b.point(at(f, dx, dz)));
        const p = v3.add(c, v3.scale(v3.sub(v3.scale(d, H(d)), c), 1 / k));
        const [x, y, z] = basisAt(f, d, rot);
        b.add(geom, m4.compose(x, y, z, v3.add(p, v3.scale(y, lift))), mat, seed);
      };
      const mast = (f, dx, dz, h, kind, rot = 0) => {
        const o = put(f, G.box(0.0022, h, 0.0022), dx, dz, h / 2, 'metal', rot);
        const top = v3.add(o.p, v3.scale(o.y, h + 0.002));
        if (kind === 'beacon') { const ph = rng.next(); b.add(G.icosphere(1), m4.compose(v3.scale(o.x, 0.0028), v3.scale(o.y, 0.0028), v3.scale(o.z, 0.0028), top), 'beacon', rng.next(), ph); beacon(top, [1.0, 0.1, 0.05], ph); }
        else { b.add(G.box(0.006, 0.0025, 0.004), m4.compose(o.x, o.y, o.z, top), 'lamp', rng.next()); addLight(v3.add(top, v3.scale(o.y, 0.006)), v3.scale(lamp, 0.55), 0.1); beacon(top, lamp, -1); }
        return o;
      };
      // ---- habitat base ---------------------------------------------------------------------------------------------
      const F = frame(this.sites[0].dir);
      b.xf = { c: at(F, 0, 0), s: 1.3 };
      const k = 1.15;
      put(F, G.cylinder(0.04 * k, 0.037 * k, 0.012 * k, 40, true), 0, 0, 0.004 * k, 'white');
      put(F, hemisphere(0.033 * k, 48, 16), 0, 0, 0.0095 * k, 'glass', 0, 0.033 * k);
      put(F, G.torus(0.0345 * k, 0.0022 * k, 64, 8), 0, 0, 0.0108 * k, 'paint');
      put(F, G.box(0.003 * k, 0.024 * k, 0.003 * k), 0, 0, 0.05 * k, 'metal');
      const dirs = [0.35, 1.9, 3.45, 5.05];
      dirs.forEach((a, i) => {
        const L = rng.range(0.052, 0.072) * k, rad = rng.range(0.0105, 0.013) * k, dist = 0.04 * k + L / 2 + 0.012;
        const cx = Math.cos(a) * dist, cz = Math.sin(a) * dist;
        const p = at(F, cx, cz);
        const [x, y, z] = basisAt(F, p, a);
        const center = v3.add(p, v3.scale(y, rad + 0.004));
        // cylinder axis (+Y of primitive) along x
        b.add(G.cylinder(rad, rad, L, 20, true), m4.compose(z, x, y, center), 'windows', rng.next());
        for (const s of [-0.36, 0.36]) b.add(G.torus(rad * 1.04, rad * 0.12, 24, 6), m4.compose(z, x, y, v3.add(center, v3.scale(x, s * L))), i % 2 ? 'paint' : 'metal', 0.4);
        for (const s of [-0.3, 0.3]) b.add(G.box(rad * 1.5, rad * 0.9, 0.004), m4.compose(z, y, v3.scale(x, -1), v3.add(v3.add(p, v3.scale(x, s * L)), v3.scale(y, rad * 0.35))), 'metal', 0.2);
        // connector to the dome
        const c0 = v3.add(at(F, Math.cos(a) * 0.034 * k, Math.sin(a) * 0.034 * k), v3.scale(F.up, 0.008));
        const c1 = v3.sub(center, v3.scale(x, L / 2));
        b.strut(c0, c1, 0.008, 'white');
        if (i % 2 === 0) mast(F, cx + Math.cos(a) * (L / 2 + 0.012), cz + Math.sin(a) * (L / 2 + 0.012), rng.range(0.03, 0.042), 'lamp', a);
      });
      // refinery block, tanks and pipes
      put(F, G.cylinder(0.019, 0.019, 0.055, 6, true), -0.07, 0.075, 0.027, 'windows', 0.4);
      put(F, G.cylinder(0.021, 0.021, 0.005, 6, true), -0.07, 0.075, 0.056, 'paint', 0.4);
      mast(F, -0.07, 0.075, 0.095, 'beacon', 0);
      for (let i = 0; i < 3; i++) {
        const dx = -0.115 + i * 0.03, dz = 0.028;
        const o = at(F, dx, dz);
        const [x, y, z] = basisAt(F, o, 0);
        b.add(sphereUv(0.0125), m4.compose(v3.scale(x, 0.0125), v3.scale(y, 0.0125), v3.scale(z, 0.0125), v3.add(o, v3.scale(y, 0.018))), i === 1 ? 'gold' : 'white', rng.next());
        for (const sx of [-0.008, 0.008]) b.strut(v3.add(o, v3.scale(x, sx)), v3.add(v3.add(o, v3.scale(x, sx * 0.7)), v3.scale(y, 0.012)), 0.0022, 'metal');
        if (i > 0) b.strut(v3.add(at(F, dx - 0.03, dz), v3.scale(F.up, 0.008)), v3.add(o, v3.scale(F.up, 0.008)), 0.0032, 'metal');
      }
      b.strut(v3.add(at(F, -0.085, 0.028), v3.scale(F.up, 0.008)), v3.add(at(F, -0.07, 0.07), v3.scale(F.up, 0.02)), 0.0035, 'metal');
      // dish antenna
      const dp = at(F, 0.03, 0.11);
      const [dx_, dy_, dz_] = basisAt(F, dp, 0.8);
      b.strut(dp, v3.add(dp, v3.scale(dy_, 0.028)), 0.0035, 'metal');
      const aim = v3.normalize(v3.add(dy_, v3.scale(dx_, 0.8)));
      const ax = v3.perp(aim), az = v3.cross(ax, aim);
      b.add(dishShape(0.022, 0.008), m4.compose(ax, aim, az, v3.add(dp, v3.scale(dy_, 0.03))), 'white', 0.2);
      b.strut(v3.add(dp, v3.scale(dy_, 0.03)), v3.add(v3.add(dp, v3.scale(dy_, 0.03)), v3.scale(aim, 0.016)), 0.0012, 'metal');
      // landing pad with edge lights and a parked shuttle, set level on the local terrain plane (never pierced by it)
      const padX = 0.11, padZ = -0.07;
      const scaled = b.xf;
      const sS = scaled.s;
      const surf = (d) => v3.scale(d, H(d));
      const padDir = v3.normalize(b.point(at(F, padX, padZ)));
      const padC = surf(padDir);
      const t1 = v3.perp(padDir), t2 = v3.cross(padDir, t1);
      const Rp = 0.046 * sS;
      const ringPts = Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2;
        return surf(v3.normalize(v3.add(padC, v3.add(v3.scale(t1, Math.cos(a) * Rp), v3.scale(t2, Math.sin(a) * Rp)))));
      });
      let nrm = [0, 0, 0];
      ringPts.forEach((q, i) => { nrm = v3.add(nrm, v3.cross(v3.sub(q, padC), v3.sub(ringPts[(i + 1) % ringPts.length], padC))); });
      nrm = v3.normalize(nrm);
      if (v3.dot(nrm, padDir) < 0) nrm = v3.scale(nrm, -1);
      nrm = v3.normalize(v3.lerp(padDir, nrm, 0.8));
      const inner = ringPts.map((q) => surf(v3.normalize(v3.lerp(padC, q, 0.5))));
      let lift = 0;
      for (const q of [...ringPts, ...inner]) lift = Math.max(lift, v3.dot(v3.sub(q, padC), nrm));
      const deck = v3.add(padC, v3.scale(nrm, lift + 0.006));
      const px_ = v3.normalize(v3.sub(t1, v3.scale(nrm, v3.dot(t1, nrm)))), pz_ = v3.cross(px_, nrm);
      const onDeck = (u, w, up) => v3.add(deck, v3.add(v3.add(v3.scale(px_, u * sS), v3.scale(pz_, w * sS)), v3.scale(nrm, up * sS)));
      const walkStart = b.point(v3.add(at(F, 0.055, -0.03), v3.scale(F.up, 0.006)));
      b.xf = null;
      b.add(G.cylinder(0.046, 0.044, 0.006, 48, true), m4.compose(v3.scale(px_, sS), v3.scale(nrm, sS), v3.scale(pz_, sS), onDeck(0, 0, -0.003)), 'pad', 0.2);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2, u = Math.cos(a) * 0.036, w = Math.sin(a) * 0.036;
        b.strut(onDeck(u, w, -0.004), v3.sub(onDeck(u * 1.15, w * 1.15, -0.004), v3.scale(nrm, lift + 0.03)), 0.0045, 'metal');
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        b.add(G.box(0.0036, 0.0032, 0.0036), m4.compose(px_, nrm, pz_, onDeck(Math.cos(a) * 0.043, Math.sin(a) * 0.043, 0.0015)), i % 3 === 0 ? 'cyan' : 'lamp', rng.next());
      }
      const parked = buildShip('shuttle', rng).geometry;
      b.parts.push(G.transform(parked, m4.compose(v3.scale(px_, sS), v3.scale(nrm, sS), v3.scale(pz_, sS), onDeck(0.004, -0.002, 0.008))));
      this.padPoint = onDeck(0, 0, 0.016);
      this.padUp = nrm;
      addLight(onDeck(0, 0, 0.022), [0.35, 0.55, 0.65], 0.09 * sS);
      b.strut(walkStart, onDeck(-0.036, 0.016, -0.003), 0.007 * sS, 'white');
      b.xf = scaled;
      addLight(v3.add(at(F, 0, 0), v3.scale(F.up, 0.08)), v3.scale(lamp, 0.6), 0.2);
      mast(F, 0.1, 0.05, 0.075, 'beacon', 0);
      // scattered containers
      for (let i = 0; i < 22; i++) {
        const a = rng.range(0, Math.PI * 2), r = rng.range(0.05, 0.16);
        const w = rng.range(0.006, 0.016), h = rng.range(0.004, 0.008), l = rng.range(0.006, 0.012);
        drop(F, G.box(w, h, l), Math.cos(a) * r, Math.sin(a) * r * 0.8 + 0.02, h * 0.35, rng.pick(['paint', 'metal', 'white', 'metal']), rng.range(0, 6.3));
      }
      // ---- drill rig over the open pit ------------------------------------------------------------------------------
      const P = frame(this.sites[1].dir);
      b.xf = { c: at(P, 0, 0), s: 1.22 };
      const base = 0.026, top = 0.007, th = 0.13;
      const corner = (i, w, h) => { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; return v3.add(at(P, Math.cos(a) * w, Math.sin(a) * w), v3.scale(P.up, h)); };
      const legs = [0, 1, 2, 3].map((i) => { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; return [at(P, Math.cos(a) * base, Math.sin(a) * base), v3.add(v3.add(at(P, 0, 0), v3.scale(P.up, th)), v3.add(v3.scale(P.east, Math.cos(a) * top), v3.scale(P.north, Math.sin(a) * top)))]; });
      for (const [a, c] of legs) b.strut(a, c, 0.0028, 'paint');
      const lv = (i, t) => v3.lerp(legs[i][0], legs[i][1], t);
      for (let level = 0; level < 5; level++) {
        const t0 = level / 5, t1 = (level + 1) / 5;
        for (let i = 0; i < 4; i++) { b.strut(lv(i, t1), lv((i + 1) % 4, t1), 0.0014, 'metal'); b.strut(lv(i, t0), lv((i + 1) % 4, t1), 0.001, 'metal'); b.strut(lv((i + 1) % 4, t0), lv(i, t1), 0.001, 'metal'); }
      }
      const tip = v3.add(at(P, 0, 0), v3.scale(P.up, th));
      b.add(G.box(0.022, 0.012, 0.02), m4.compose(P.east, P.up, v3.cross(P.east, P.up), v3.add(tip, v3.scale(P.up, 0.006))), 'windows', 0.6);
      b.strut(tip, v3.add(tip, v3.scale(P.up, 0.04)), 0.002, 'metal');
      b.add(G.icosphere(1), m4.compose(v3.scale(P.east, 0.0035), v3.scale(P.up, 0.0035), v3.scale(v3.cross(P.east, P.up), 0.0035), v3.add(tip, v3.scale(P.up, 0.043))), 'beacon', 0.2, 0.55);
      beacon(v3.add(tip, v3.scale(P.up, 0.043)), [1, 0.1, 0.05], 0.55);
      b.add(G.cylinder(0.0045, 0.0045, th, 12, true), m4.compose(P.east, P.up, v3.cross(P.east, P.up), v3.add(at(P, 0, 0), v3.scale(P.up, th / 2))), 'metal', 0.1);
      const pitFloor = at(P, 0, 0, 0.0035);
      b.add(G.cylinder(0.017, 0.017, 0.0015, 28, true), m4.compose(P.east, P.up, v3.cross(P.east, P.up), pitFloor), 'glow', 0.9);
      for (let i = 0; i < 26; i++) { const a = rng.range(0, 6.28), r = rng.range(0.014, 0.05); const p = at(P, Math.cos(a) * r, Math.sin(a) * r, 0.001); const s = rng.range(0.002, 0.0065) * (r < 0.025 ? 0.6 : 1); b.add(G.icosphere(0), m4.compose(v3.scale(v3.perp(P.up), s), v3.scale(P.up, s * 0.7), v3.scale(v3.cross(v3.perp(P.up), P.up), s * 1.2), p), 'ore', rng.next()); }
      for (let i = 0; i < 4; i++) { const o = corner(i, base * 1.8, 0); const s = lv(i, 0.55); b.add(G.box(0.0035, 0.0035, 0.0035), m4.compose(P.east, P.up, v3.cross(P.east, P.up), s), 'lamp', 0.3); if (i % 2 === 0) beacon(s, lamp, -1); }
      addLight(v3.add(pitFloor, v3.scale(P.up, 0.012)), [2.2, 0.75, 0.16], 0.13);
      addLight(v3.add(tip, v3.scale(P.up, -0.02)), v3.scale(lamp, 0.7), 0.16);
      this.pit = { center: b.point(pitFloor), up: P.up, east: P.east, north: P.north, tip: b.point(tip) };
      // processing plant at the pit rim with a conveyor
      const plant = put(P, G.box(0.042, 0.022, 0.026), -0.085, -0.03, 0.011, 'windows', 0.5);
      put(P, G.box(0.03, 0.012, 0.02), -0.088, -0.03, 0.028, 'paint', 0.5);
      put(P, G.cylinder(0.005, 0.004, 0.04, 10, true), -0.103, -0.045, 0.04, 'metal');
      b.strut(v3.add(at(P, -0.02, -0.008), v3.scale(P.up, 0.012)), v3.add(plant.p, v3.scale(plant.y, 0.022)), 0.0055, 'metal');
      addLight(v3.add(plant.p, v3.scale(plant.y, 0.05)), v3.scale(lamp, 0.35), 0.09);
      // ---- solar farm on the sunlit side ---------------------------------------------------------------------------
      const Sf = frame(this.sites[2].dir);
      b.xf = { c: at(Sf, 0, 0), s: 1.2 };
      const sunObj = m3.apply(m3.transpose(this.heroRotation(0)), v3.fromAzEl(this.spec.star.azimuth * DEG, this.spec.star.elevation * DEG));
      for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
        const dx = i * 0.032 + rng.range(-0.002, 0.002), dz = j * 0.034;
        const p = at(Sf, dx, dz);
        const up = v3.normalize(p);
        const nrm = v3.normalize(v3.add(v3.scale(sunObj, 1), v3.scale(up, 0.55)));
        const x = v3.normalize(v3.cross(nrm, Sf.north)), z = v3.cross(x, nrm);
        const c = v3.add(p, v3.scale(up, 0.016));
        b.strut(p, c, 0.0016, 'metal');
        b.add(G.box(0.027, 0.0011, 0.017), m4.compose(x, nrm, z, c), 'solar', rng.next());
      }
      put(Sf, G.box(0.014, 0.01, 0.012), 0.09, 0.01, 0.005, 'windows');
      addLight(v3.add(at(Sf, 0.09, 0.01), v3.scale(Sf.up, 0.03)), [0.2, 0.3, 0.45], 0.06);
      b.xf = null;
      // ---- rail line from the base to the processing plant -------------------------------------------------------
      const a0 = v3.normalize(at(F, -0.03, 0.13)), a1 = v3.normalize(at(P, -0.075, -0.05));
      const path = [];
      const N = 70;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        let d = v3.normalize(v3.lerp(a0, a1, t));
        const side = v3.normalize(v3.cross(d, v3.sub(a1, a0)));
        d = v3.normalize(v3.add(d, v3.scale(side, Math.sin(t * Math.PI * 2.0) * 0.03)));
        path.push(v3.scale(d, H(d) + 0.0035));
      }
      for (let i = 0; i < N; i++) {
        const d = v3.normalize(v3.sub(path[i + 1], path[i]));
        const side = v3.normalize(v3.cross(d, v3.normalize(path[i])));
        for (const s of [-0.0033, 0.0033]) b.strut(v3.add(path[i], v3.scale(side, s)), v3.add(path[i + 1], v3.scale(side, s)), 0.0011, 'metal');
        b.strut(v3.add(path[i], v3.scale(side, -0.0058)), v3.add(path[i], v3.scale(side, 0.0058)), 0.0014, 'metal');
        if (i % 9 === 4) { const lp = v3.add(path[i], v3.add(v3.scale(side, 0.009), v3.scale(v3.normalize(path[i]), 0.012))); b.strut(v3.add(path[i], v3.scale(side, 0.009)), lp, 0.0012, 'metal'); b.add(G.box(0.0028, 0.0028, 0.0028), m4.compose([1, 0, 0], [0, 1, 0], [0, 0, 1], lp), 'lamp', 0.5); beacon(lp, lamp, -2); }
      }
      addLight(v3.add(path[22], v3.scale(v3.normalize(path[22]), 0.018)), v3.scale(lamp, 0.28), 0.065);
      addLight(v3.add(path[48], v3.scale(v3.normalize(path[48]), 0.018)), v3.scale(lamp, 0.28), 0.065);
      this.rail = path;
      // far side relay
      const opposite = v3.normalize(v3.add(v3.scale(this.sites[0].dir, -1), [0.2, 0.3, 0]));
      const Rf = frame(opposite);
      put(Rf, G.box(0.03, 0.018, 0.022), 0, 0, 0.008, 'windows');
      mast(Rf, 0.04, 0.01, 0.07, 'beacon');
      mast(Rf, -0.04, 0.0, 0.035, 'lamp');

      this.outpostGeom = b.build();
      this.outpostMesh = G.upload(this.ctx.glu, this.outpostGeom);
      this.meshes.push(this.outpostMesh);
      this.lights = lights.slice(0, 12);
      this.beacons = beacons;
      // distant outposts on the named bodies: light points on the camera facing side
      this.bodyLights = [];
      this.bodies.forEach((body, i) => {
        if (!body.outpost) return;
        const rng2 = rngCreate((body.seed ^ 0xface) >>> 0);
        const toCam = v3.normalize(v3.sub(this.cam0.pos, body.pos));
        const sun = v3.fromAzEl(this.spec.star.azimuth * DEG, this.spec.star.elevation * DEG);
        const term = v3.normalize(v3.sub(toCam, v3.scale(sun, v3.dot(toCam, sun) * 0.92)));
        const clusters = [term, v3.normalize(v3.add(term, v3.scale(v3.perp(term), rng2.range(0.25, 0.5))))];
        const pts = [];
        for (const c of clusters) for (let k = 0; k < 14; k++) {
          const d = v3.normalize(v3.add(c, v3.scale(rng2.unitVector(), 0.09 * rng2.next())));
          pts.push({ d, c: rng2.chance(0.15) ? [1.0, 0.15, 0.08] : rng2.chance(0.2) ? [0.5, 0.8, 1.0] : lamp, s: rng2.range(0.5, 1.4), blink: rng2.chance(0.15) ? rng2.next() : -1 });
        }
        this.bodyLights.push({ body, pts, family: i });
      });
    }

    buildShips() {
      const rng = rngCreate((this.spec.noiseSeed ^ 0x5419) >>> 0);
      this.shipMeshes = {};
      for (const kind of ['hauler', 'shuttle', 'cart']) {
        const s = buildShip(kind, rng);
        const mesh = G.upload(this.ctx.glu, s.geometry);
        this.meshes.push(mesh);
        this.shipMeshes[kind] = { mesh, engines: s.engines };
      }
    }

    // ---- per frame ----------------------------------------------------------------------------------------------
    ensureTargets(frame) {
      const q = frame.quality;
      const w = frame.width, h = frame.height;
      const samples = Kit.qualitySamples(q);
      if (!this.msaa || this.msaa.width !== w || this.msaa.height !== h || this.msaaWant !== samples) {
        this.msaa?.dispose(); this.vol?.dispose(); this.volSmooth?.dispose();
        this.msaa = new Kit.MsaaTarget(this.ctx, w, h, samples);
        this.msaaWant = samples;
        const half = { width: Math.max(1, Math.ceil(w / 2)), height: Math.max(1, Math.ceil(h / 2)), format: 'rgba16f', filter: 'linear' };
        this.vol = this.ctx.glu.texture2D(half);
        this.volSmooth = this.ctx.glu.texture2D(half);
      }
      const sm = Math.min(q.id === 'low' ? 1024 : q.id === 'ultra' ? 4096 : q.id === 'max' ? 8192 : 2048, this.ctx.glu.maxTextureSize);
      if (!this.shadow || this.shadow.size !== sm) { this.shadow?.dispose(); this.shadow = new Kit.ShadowMap(this.ctx, sm); }
    }

    shipState(def, t) {
      const path = def.path.slice();
      if (def.from === 'pad') {
        const R = this.heroRotation(t);
        const p = m3.apply(R, this.padPoint), up = m3.apply(R, this.padUp);
        path[0] = v3.add(p, v3.scale(up, 0.03));
        path[1] = v3.add(p, v3.scale(up, 0.75));
      }
      const period = def.period;
      const s = ((def.phase + (t / period) * (this.spec.belt.activity ?? 1)) % 1 + 1) % 1;
      const bez = (u) => {
        const a = 1 - u;
        return [0, 1, 2].map((i) => a * a * a * path[0][i] + 3 * a * a * u * path[1][i] + 3 * a * u * u * path[2][i] + u * u * u * path[3][i]);
      };
      const pos = bez(s);
      const fwd = v3.normalize(v3.sub(bez(Math.min(1, s + 0.01)), bez(Math.max(0, s - 0.01))));
      const visible = smooth(0.0, 0.04, s) * (1 - smooth(0.93, 1.0, s));
      return { pos, fwd, s, bez, visible };
    }

    shipMatrix(pos, fwd, scale, upHint = [0, 1, 0]) {
      const x = v3.normalize(v3.cross(upHint, fwd));
      const y = v3.cross(fwd, x);
      return { model: m4.compose(v3.scale(x, scale), v3.scale(y, scale), v3.scale(fwd, scale), pos), normal: [...x, ...y, ...fwd], x, y, z: fwd };
    }

    /** CPU visibility: frustum cull + level of detail per instance, fill per (family, lod) buckets */
    cull(frame) {
      const { gl } = this.ctx;
      const cam = frame.camera;
      const planes = Kit.frustum(cam.viewProj);
      const t = frame.time;
      const pxScale = (frame.height * 0.5) / cam.tanHalfFov;
      const detail = this.detailScale;
      const density = clamp(this.spec.belt.density ?? 1, 0, 1.5);
      const limit = Math.min(this.boulderStart, this.fixedCount + Math.round(this.nominal * density));
      this.heroRotNow = this.heroRotation(t);
      const counts = this.bucketCounts; counts.fill(0);
      const pos = [0, 0, 0];
      let nPoints = 0;
      const shadow = this.shadowIds; shadow.length = 0;
      const L = LOD_SUB.length;
      const cx = cam.pos[0], cy = cam.pos[1], cz = cam.pos[2];
      const d = this.inst;
      for (let i = 0; i < this.count; i++) {
        this.bucketOf[i] = -1;
        if (i >= limit && i < this.boulderStart) continue;
        const o = i * 20;
        const fade = this.position(i, t, pos);
        if (fade <= 0.01) continue;
        const type = d[o + 9];
        const stretch = type === 1 ? 1.22 : Math.max(d[o + 16], d[o + 17], d[o + 18]);
        const r = d[o + 3] * fade * 1.3 * stretch;
        const fam = d[o + 12];
        if (i >= NBODY && Math.abs(pos[0]) < 2.4 && Math.abs(pos[1]) < 2.4 && Math.abs(pos[2]) < 2.4 && d[o + 3] > 0.0065) shadow.push(i);
        if (!Kit.visible(planes, pos[0], pos[1], pos[2], r)) continue;
        // boulders on the far side of the central rock cannot be seen
        if (type === 3 && pos[0] * (cx - pos[0]) + pos[1] * (cy - pos[1]) + pos[2] * (cz - pos[2]) < -0.45 * Math.hypot(pos[0], pos[1], pos[2]) * Math.hypot(cx - pos[0], cy - pos[1], cz - pos[2])) continue;
        const dist = Math.max(0.01, Math.hypot(pos[0] - cx, pos[1] - cy, pos[2] - cz) - d[o + 3] * 0.5);
        const px = (d[o + 3] * fade * pxScale) / dist;
        let lod = 0;
        while (lod < L && px < LOD_PX[lod] / detail) lod++;
        if (lod >= L) { if (px > 0.12 && type !== 3) this.pointIds[nPoints++] = i; continue; }
        const bucket = fam * L + lod;
        this.bucketOf[i] = bucket;
        counts[bucket]++;
      }
      let acc = 0;
      for (let k = 0; k < counts.length; k++) { this.bucketOffsets[k] = acc; acc += counts[k]; counts[k] = 0; }
      for (let i = 0; i < this.count; i++) {
        const k = this.bucketOf[i];
        if (k < 0) continue;
        this.ids[this.bucketOffsets[k] + counts[k]++] = i;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.idBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.ids.subarray(0, Math.max(1, acc)), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.pointIds.subarray(0, Math.max(1, nPoints)), gl.DYNAMIC_DRAW);
      this.nPoints = nPoints;
      // shadow casters grouped by family and mesh detail
      const key = (i) => d[i * 20 + 12] * 2 + (d[i * 20 + 3] > 0.024 ? 1 : 0);
      shadow.sort((a, b2) => key(a) - key(b2));
      this.shadowGroups = [];
      for (let j = 0; j < shadow.length; j++) {
        const k = key(shadow[j]);
        const g = this.shadowGroups[this.shadowGroups.length - 1];
        if (g && g.key === k) g.count++; else this.shadowGroups.push({ key: k, fam: k >> 1, lod: k & 1 ? 2 : 4, start: j, count: 1 });
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowIdBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint32Array(shadow.length ? shadow : [0]), gl.DYNAMIC_DRAW);
    }

    selectPatches(frame, R) {
      const cam = frame.camera;
      const planes = Kit.frustum(cam.viewProj);
      const maxDepth = this.qid === 'low' ? 4 : this.qid === 'ultra' ? 6 : this.qid === 'max' ? 7 : 5;
      const K = (this.qid === 'low' ? 0.55 : 0.4) / Math.max(0.5, this.detailScale);
      const out = [];
      const rec = (face, a0, b0, size, depth) => {
        const am = a0 + size / 2, bm = b0 + size / 2;
        const dir = cubeDir(face, Math.tan(am * Math.PI / 4) * 0.5 + 0.5, Math.tan(bm * Math.PI / 4) * 0.5 + 0.5);
        const wd = m3.apply(R, dir);
        const r = this.heroRadius(dir) * this.heroScale;
        const c = v3.scale(wd, r);
        const bound = size * 0.62 * r + 0.07 + (depth < 2 ? 0.25 : 0);
        if (!Kit.visible(planes, c[0], c[1], c[2], bound)) return;
        const toCam = v3.sub(cam.pos, c);
        const dist = v3.len(toCam);
        if (depth >= 1 && v3.dot(wd, toCam) / dist < -Math.min(0.95, size * 0.7 + 0.45)) return;
        if (depth < maxDepth && bound / Math.max(1e-3, dist - bound) > K) {
          const h = size / 2;
          rec(face, a0, b0, h, depth + 1); rec(face, a0 + h, b0, h, depth + 1); rec(face, a0, b0 + h, h, depth + 1); rec(face, a0 + h, b0 + h, h, depth + 1);
        } else out.push(a0, b0, size, face);
      };
      for (let f = 0; f < 6; f++) rec(f, -1, -1, 2, 0);
      return out;
    }

    materialUniforms(frame) {
      const b = this.spec.belt;
      const A = [], B = [], F0 = [], P = [];
      for (const m of b.materials) { A.push(...m.a); B.push(...m.b); F0.push(...m.f0); P.push(m.metal, m.rough, 0, 0); }
      const sun = frame.sunColor;
      const planet = this.planet;
      const toSun = frame.sunDir;
      const lit = 0.5 * (1 - v3.dot(toSun, planet.dir));
      const pl = b.planet;
      const pc = C.mix(pl.zone, pl.belt, 0.5);
      const vis = pl.visible ? 1 : 0;
      this.fillColor = [pc[0] * sun[0] * (0.012 + 0.05 * lit) * vis + 0.002, pc[1] * sun[1] * (0.012 + 0.05 * lit) * vis + 0.0025, pc[2] * sun[2] * (0.012 + 0.05 * lit) * vis + 0.004];
      const dc = b.dustColor;
      this.ambientColor = [dc[0] * 0.008 + 0.0025, dc[1] * 0.008 + 0.0032, dc[2] * 0.008 + 0.0048];
      // light scattered back by the sunlit belt: arrives from the anti-solar side
      this.bounceDir = v3.normalize(v3.add(v3.add(v3.scale(toSun, -0.75), v3.scale(this.camDir, 0.45)), [0, -0.35, 0]));
      this.bounceColor = [dc[0] * 0.062 * sun[0] + 0.005, dc[1] * 0.062 * sun[1] + 0.0065, dc[2] * 0.062 * sun[2] + 0.01];
      return { uMatA: A, uMatB: B, uMatF0: F0, uMatP: P, uFillDir: planet.dir, uFillColor: this.fillColor, uAmbientColor: this.ambientColor, uBounceDir: this.bounceDir, uBounceColor: this.bounceColor };
    }

    // ---- passes -----------------------------------------------------------------------------------------------------
    renderPlanet(frame) {
      const { glu } = this.ctx;
      const pl = this.spec.belt.planet;
      if (!pl.visible) return;
      const R = 700 * Math.sin(pl.angularRadius * DEG);
      frame.bindTarget();
      glu.depth(false);
      glu.blend('transmit');
      const ring = pl.ring;
      this.programs.planet.use().set(frame.uniforms).set({
        uPC: this.planet.center, uPR: R, uPB: this.planet.basis, uZone: pl.zone, uBeltC: pl.belt, uDark: pl.dark, uStorm: pl.storm, uPolar: pl.polar, uHaze: pl.haze,
        uP: [pl.bands, pl.turbulence, pl.seed % 1000, 0], uRing: [ring.inner, ring.outer, ring.enabled ? ring.opacity : 0, (ring.seed % 97) * 0.37], uRingColor: ring.color,
        uStorms: this.planet.storms,
      });
      glu.drawFullscreen();
      glu.blend('none');
    }

    drawShipsAndCarts(frame, prog, ships, shadow) {
      const t = frame.time;
      const activity = this.spec.belt.activity ?? 1;
      for (const s of ships) {
        const m = this.shipMeshes[s.kind];
        prog.set({ uModel: s.m.model, uNormalM: s.m.normal });
        m.mesh.draw();
      }
      // ore carts on the rail
      if (this.spec.belt.outposts && activity > 0.01) {
        const R = this.heroRotation(t);
        const path = this.rail, N = path.length - 1;
        const count = Math.round(3 * Math.min(1.5, activity));
        for (let i = 0; i < count; i++) {
          let u = ((i / count + t * 0.011) % 2 + 2) % 2;
          const back = u > 1; if (back) u = 2 - u;
          const f = clamp(u * N, 0, N - 1e-3), k = Math.floor(f);
          const p = v3.lerp(path[k], path[k + 1], f - k);
          const dir = v3.normalize(v3.sub(path[k + 1], path[k]));
          const wp = m3.apply(R, p), wd = m3.apply(R, back ? v3.scale(dir, -1) : dir), up = v3.normalize(m3.apply(R, p));
          const mm = this.shipMatrix(wp, wd, 1.1, up);
          prog.set({ uModel: mm.model, uNormalM: mm.normal });
          this.shipMeshes.cart.mesh.draw();
        }
      }
    }

    currentShips(t) {
      const activity = this.spec.belt.activity ?? 1;
      if (activity <= 0.01) return [];
      return this.shipDefs.slice(0, activity < 0.5 ? 1 : 3).map((def) => {
        if (def.from === 'pad' && !this.spec.belt.outposts) return null;
        const st = this.shipState(def, t);
        if (st.visible <= 0.01) return null;
        return { kind: def.kind, def, st, m: this.shipMatrix(st.pos, st.fwd, def.scale * st.visible) };
      }).filter(Boolean);
    }

    renderShadow(frame, ships) {
      const { gl, glu } = this.ctx;
      this.shadowMatrix = this.shadow.matrix(frame.sunDir, [0, 0, 0], 1.85, 7);
      this.shadow.begin();
      const R = this.heroRotation(frame.time);
      const P = this.programs;
      P.heroShadow.use().set(frame.uniforms).set({ uShadowMatrix: this.shadowMatrix, uRadius: this.hero.radius, uNoise3: this.noise.handle, uHeroRot: R, uHeroScale: this.heroScale });
      this.heroShadowMesh.draw();
      P.rockShadow.use().set(frame.uniforms).set({ uShadowMatrix: this.shadowMatrix, uInst: this.instTex, uBeltBasis: this.beltBasis, uBeltLen: BELT_LEN, uShear: SHEAR, uHeroRot: R });
      for (const g of this.shadowGroups) {
        const lod = this.lods[g.lod];
        P.rockShadow.set({ uRadius: this.families[g.fam].radius });
        gl.bindVertexArray(lod.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowIdBuffer);
        gl.vertexAttribIPointer(4, 1, gl.UNSIGNED_INT, 0, g.start * 4);
        gl.drawElementsInstanced(gl.TRIANGLES, lod.indexCount, gl.UNSIGNED_INT, 0, g.count);
      }
      gl.bindVertexArray(null);
      P.structShadow.use().set(frame.uniforms).set({ uShadowMatrix: this.shadowMatrix });
      if (this.spec.belt.outposts) {
        P.structShadow.set({ uModel: m4.fromMat3(R), uNormalM: R });
        this.outpostMesh.draw();
      }
      this.drawShipsAndCarts(frame, P.structShadow, ships, true);
      this.shadow.end();
      glu.resetState();
    }

    renderOpaque(frame, ships) {
      const { gl, glu } = this.ctx;
      const P = this.programs;
      const t = frame.time;
      const msaa = this.msaa;
      msaa.bind();
      msaa.clear();
      glu.depth(true, true);
      const mats = this.materialUniforms(frame);
      const shadowU = { uShadow: this.shadow, uShadowMatrix: this.shadowMatrix, uShadowParams: [1 / this.shadow.size, 0.0006] };
      const R = this.heroRotation(t);
      const lightsOn = this.spec.belt.outposts ? (this.spec.belt.lights ?? 1) : 0;
      const lp = new Float32Array(48), lc = new Float32Array(36);
      this.lights.forEach((l, i) => { lp.set([...l.p, l.r], i * 4); lc.set(v3.scale(l.c, lightsOn), i * 3); });
      const nl = this.spec.belt.outposts ? this.lights.length : 0;
      // central rock
      const patches = this.selectPatches(frame, R);
      P.hero.use().set(frame.uniforms).set(mats).set(shadowU).set({
        uRadius: this.hero.radius, uNormalCube: this.hero.normal, uAlbedoCube: this.hero.albedo, uDetailA: this.detail.regolith, uDetailB: this.detail.fracture,
        uNoise3: this.noise.handle, uHeroRot: R, uHeroScale: this.heroScale, uHeroMat: this.spec.belt.hero.material, uHeroBright: this.spec.belt.hero.brightness ?? 1, uVein: [...(this.spec.belt.veinColor || [0.5, 0.3, 0.1]), this.spec.belt.veins ?? 0.8], uLP: lp, uLC: lc, uLN: nl,
      });
      for (let i = 0; i < patches.length; i += 4) {
        P.hero.set({ uPatch: [patches[i], patches[i + 1], patches[i + 2], patches[i + 3]] });
        this.patchMesh.draw();
      }
      this.stats = { patches: patches.length / 4 };
      // instanced rocks
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
      P.rock.use().set(frame.uniforms).set(mats).set(shadowU).set({
        uInst: this.instTex, uBeltBasis: this.beltBasis, uBeltLen: BELT_LEN, uShear: SHEAR,
        uDetailA: this.detail.regolith, uDetailB: this.detail.fracture, uNearShadow: 1, uHeroRot: R,
      });
      let tris = 0, drawn = 0;
      for (let fam = 0; fam < NFAM; fam++) {
        let bound = false;
        for (let l = 0; l < LOD_SUB.length; l++) {
          const k = fam * LOD_SUB.length + l, n = this.bucketCounts[k];
          if (!n) continue;
          if (!bound) { P.rock.set({ uRadius: this.families[fam].radius, uNormalCube: this.families[fam].normal, uAlbedoCube: this.families[fam].albedo }); bound = true; }
          P.rock.set({ uShadowSteps: Math.round(LOD_SHADOW_STEPS[l] * (this.qid === 'low' ? 0.6 : 1)) });
          const lod = this.lods[l];
          gl.bindVertexArray(lod.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.idBuffer);
          gl.vertexAttribIPointer(4, 1, gl.UNSIGNED_INT, 0, this.bucketOffsets[k] * 4);
          gl.drawElementsInstanced(gl.TRIANGLES, lod.indexCount, gl.UNSIGNED_INT, 0, n);
          tris += (lod.indexCount / 3) * n; drawn += n;
        }
      }
      gl.bindVertexArray(null);
      gl.disable(gl.CULL_FACE);
      Object.assign(this.stats, { rocks: drawn, triangles: tris, points: this.nPoints });
      // structures & ships
      P.struct.use().set(frame.uniforms).set(shadowU).set({
        uPaint: this.spec.belt.paint, uLampColor: this.spec.belt.lightColor, uLightsOn: this.spec.belt.lights ?? 1,
        uFillDir: mats.uFillDir, uFillColor: this.fillColor, uAmbientColor: this.ambientColor, uBounceDir: this.bounceDir, uBounceColor: this.bounceColor, uLP: lp, uLC: lc, uLN: nl, uLightRot: R, uHeroScale: this.heroScale,
      });
      if (this.spec.belt.outposts) {
        P.struct.set({ uModel: m4.fromMat3(R), uNormalM: R });
        this.outpostMesh.draw();
      }
      this.drawShipsAndCarts(frame, P.struct, ships, false);
      // sub-pixel rocks and the far ring (they leave the distance buffer untouched)
      glu.depth(true, false);
      glu.blend('premultiplied');
      const pxScale = (frame.height * 0.5) / frame.camera.tanHalfFov;
      P.ringPoint.use().set(frame.uniforms).set({
        uRingCenter: v3.scale(this.basis[0], RING_R), uRingU: v3.scale(this.basis[0], -1), uRingT: this.basis[2], uRingN: this.basis[1],
        uRingR: RING_R, uRingGap: RING_TH0, uPxScale: pxScale, uDensity: clamp(this.spec.belt.density ?? 1, 0, 1),
        uOccluder: [...this.planet.center, this.spec.belt.planet.visible ? 700 * Math.sin(this.spec.belt.planet.angularRadius * DEG) : 0],
      });
      this.ringMesh.draw();
      if (this.nPoints) {
        P.rockPoint.use().set(frame.uniforms).set({ uInst: this.instTex, uBeltBasis: this.beltBasis, uBeltLen: BELT_LEN, uShear: SHEAR, uHeroRot: R, uMatA: mats.uMatA, uFillColor: this.fillColor, uPxScale: pxScale });
        gl.bindVertexArray(this.pointVao);
        gl.drawArrays(gl.POINTS, 0, this.nPoints);
        gl.bindVertexArray(null);
      }
      glu.resetState();
      msaa.resolve();
    }

    renderDust(frame) {
      const { glu } = this.ctx;
      const b = this.spec.belt;
      const bodies = new Float32Array(16);
      this.bodies.slice(0, 3).forEach((body, i) => bodies.set([...body.pos, body.radius * 0.95], i * 4));
      bodies.set([0, 0, 0, 0], 12);
      glu.framebuffer([this.vol]);
      glu.resetState();
      const q = frame.quality;
      const steps = Math.round(clamp(q.marchSteps * 0.36, 14, q.id === 'max' ? 112 : 56));
      this.programs.dust.use().set(frame.uniforms).set({
        uDist: this.msaa.dist, uNoise3: this.noise.handle, uFull: [frame.width, frame.height], uHalf: [this.vol.width, this.vol.height], uBeltInv: this.beltInv,
        uDust: [b.dust ?? 1, b.thickness, b.width, 130], uDustColor: b.dustColor,
        uAmbientDust: [0.016, 0.018, 0.024], uBodies: bodies, uGaps: this.gaps, uRingR: RING_R, uSteps: steps,
        uShadow: this.shadow, uShadowMatrix: this.shadowMatrix, uShadowParams: [1 / this.shadow.size, 0.001],
      });
      glu.drawFullscreen();
    }

    buildSprites(frame, ships) {
      const sp = this.sprites;
      sp.clear();
      const t = frame.time;
      const b = this.spec.belt;
      const lights = b.lights ?? 1;
      const cam = frame.camera.pos;
      const sunColor = frame.sunColor;
      if (b.outposts) {
        const R = this.heroRotation(t);
        // lamps & beacons
        for (const l of this.beacons) {
          const p = m3.apply(R, l.p);
          const n = v3.normalize(p);
          const facing = smooth(-0.15, 0.2, v3.dot(n, v3.normalize(v3.sub(cam, p))));
          if (facing <= 0) continue;
          let k = 1;
          if (l.phase >= 0) k = ((t * 0.55 + l.phase) % 1) < 0.12 ? 1.6 : 0.12;
          const size = l.phase === -2 ? 0.006 : l.phase >= 0 ? 0.0105 : 0.0095;
          sp.add(p, size, v3.scale(l.color, (l.phase >= 0 ? 0.5 : 0.32) * k * lights * facing), 1, 0);
        }
        // pit glow and the rising dust plume, lit by the star and the pit
        const pit = this.pit;
        const pc = m3.apply(R, pit.center), up = m3.apply(R, pit.up), e = m3.apply(R, pit.east), nn = m3.apply(R, pit.north);
        sp.add(v3.add(pc, v3.scale(up, 0.012)), 0.05, v3.scale([1.0, 0.36, 0.07], 0.55 * lights), 1, 0);
        const view = v3.normalize(v3.sub(pc, cam));
        const mu = v3.dot(view, frame.sunDir);
        const hg = (g) => (1 - g * g) / (4 * Math.pow(1 + g * g - 2 * g * mu, 1.5));
        const phase = 0.5 * hg(0.6) * 3.0 + 0.2;
        const shadowed = smooth(-0.05, 0.25, v3.dot(up, frame.sunDir) + 0.1);
        const dustC = b.dustColor;
        const N = 54;
        for (let i = 0; i < N; i++) {
          const h = ((i * 0.618034) % 1);
          const age = ((t * 0.05 * (0.8 + 0.4 * h) + i / N) % 1 + 1) % 1;
          const ang = h * 6.283 * 3 + age * 1.5;
          const rad = 0.006 + age * 0.05 * (0.4 + ((i * 0.7547) % 1));
          const height = 0.008 + age * 0.17;
          const p = v3.add(v3.add(pc, v3.scale(up, height)), v3.add(v3.scale(e, Math.cos(ang) * rad + age * age * 0.05), v3.scale(nn, Math.sin(ang) * rad)));
          const lit = v3.add(v3.scale(v3.mul(dustC, sunColor), phase * (0.25 + 0.75 * Math.max(shadowed, smooth(0.03, 0.1, height)))), v3.scale([0.9, 0.35, 0.08], Math.max(0, 1 - age * 3.2) * lights));
          sp.add(p, 0.006 + age * 0.03, lit, 0.2 * (1 - age) * smooth(0, 0.08, age), 2, p, h);
        }
      }
      // ship engines and exhaust trails
      for (const s of ships) {
        const eng = this.shipMeshes[s.kind].engines;
        const M = s.m;
        const toW = (l) => v3.add(s.st.pos, v3.add(v3.add(v3.scale(M.x, l[0] * s.def.scale), v3.scale(M.y, l[1] * s.def.scale)), v3.scale(M.z, l[2] * s.def.scale)));
        const vis = s.st.visible;
        for (const l of eng) {
          const p = toW(l);
          sp.add(p, 0.012 * s.def.scale, [0.35 * vis, 0.6 * vis, 1.3 * vis], 1, 0);
        }
        const center = eng.reduce((a, l) => v3.add(a, v3.scale(l, 1 / eng.length)), [0, 0, 0]);
        const origin = toW(center);
        let prev = origin, prevFade = vis;
        const segs = 24;
        for (let k = 1; k <= segs; k++) {
          const u = s.st.s - k * (s.def.kind === 'hauler' ? 0.0036 : 0.0055);
          if (u < 0) break;
          const q = v3.add(s.st.bez(u), v3.sub(origin, s.st.pos));
          const fade = Math.pow(1 - k / (segs + 1), 2.0) * vis;
          sp.add(prev, (s.def.kind === 'hauler' ? 0.007 : 0.004) * (1 + k * 0.07), [0.24 * prevFade, 0.48 * prevFade, 1.15 * prevFade], 1, 1, q, clamp(fade / Math.max(prevFade, 1e-4), 0, 0.99));
          prev = q; prevFade = fade;
        }
        // navigation strobe
        if (((t * 0.8 + 0.5) % 1) < 0.08) sp.add(v3.add(s.st.pos, v3.scale(M.y, 0.018)), 0.007, [0.9, 0.9, 1.0], 1, 0);
      }
      // outposts on the named bodies
      for (const bl of this.bodyLights) {
        if (!b.outposts) break;
        const body = bl.body, o = body.index * 20, d = this.inst;
        const axis = [d[o + 4], d[o + 5], d[o + 6]];
        const ang = d[o + 8] + d[o + 7] * t;
        const pos = [0, 0, 0];
        this.position(body.index, t, pos);
        for (const l of bl.pts) {
          const local = v3.scale(l.d, this.bodyRadius[bl.family](l.d) * 1.004);
          const w = v3.add(pos, v3.scale(v3.rotate(local, axis, ang), body.radius));
          const nrm = v3.rotate(l.d, axis, ang);
          const facing = smooth(0.0, 0.25, v3.dot(nrm, v3.normalize(v3.sub(cam, w))));
          if (facing <= 0) continue;
          const k = l.blink >= 0 ? (((t * 0.5 + l.blink) % 1) < 0.15 ? 1.4 : 0.1) : 1;
          sp.add(w, 0.022 * l.s * body.radius, v3.scale(l.c, 0.8 * k * lights * facing), 1, 0);
        }
      }
      // distant traffic: small lights with trails between the central rock and the big bodies
      const activity = b.activity ?? 1;
      const nt = Math.round(9 * Math.min(1.5, activity));
      for (let i = 0; i < nt; i++) {
        const h = (i * 0.618034 + 0.17) % 1, h2 = (i * 0.754877 + 0.41) % 1;
        const body = this.bodies[i % this.bodies.length];
        const u = ((h + (t / (90 + 70 * h2))) % 1 + 1) % 1;
        const from = v3.scale(v3.normalize([h - 0.5, h2 * 0.4, 0.7 - h]), 1.6);
        const mid = v3.add(v3.scale(v3.add(from, body.pos), 0.5), [(h2 - 0.5) * 6, 1.5 + h * 2, (h - 0.5) * 6]);
        const bez = (x) => v3.add(v3.add(v3.scale(from, (1 - x) * (1 - x)), v3.scale(mid, 2 * x * (1 - x))), v3.scale(v3.scale(body.pos, 0.92), x * x));
        const p = bez(u), tail = bez(Math.max(0, u - 0.012));
        const fade = smooth(0, 0.06, u) * (1 - smooth(0.9, 1, u));
        sp.add(p, 0.011, v3.scale([0.75, 0.85, 1.0], fade), 1, 0);
        sp.add(p, 0.004, v3.scale([0.2, 0.4, 0.9], fade * 0.9), 1, 1, tail, 0.05);
      }
    }

    // ---- instance contract ----------------------------------------------------------------------------------------
    get progress() { return this.ready && this.fine ? 1 : Math.min(0.98, this.stepsDone / Math.max(1, this.stepsTotal)); }
    isReady() { return this.ready; }
    isComplete() { return this.ready && !!this.fine; }
    update() {}
    render(frame) {
      if (!this.ready) return;
      const { glu } = this.ctx;
      this.ensureTargets(frame);
      this.renderPlanet(frame);
      const ships = this.currentShips(frame.time);
      this.cull(frame);
      this.renderShadow(frame, ships);
      this.renderOpaque(frame, ships);
      this.renderDust(frame);
      const vol = frame.accumIndex === 0 ? Kit.filterVolume(this.ctx, this.programs.volFilter, this.msaa, this.vol, this.volSmooth) : this.vol;
      frame.bindTarget();
      glu.resetState();
      Kit.composite(this.ctx, this.programs.composite, this.msaa, vol);
      this.buildSprites(frame, ships);
      this.sprites.draw(frame, this.msaa.dist);
      glu.resetState();
    }

    cameraDefaults() {
      const c = this.spec.camera;
      return { distance: c.distance, yaw: c.yaw, pitch: c.pitch, fov: c.fov, minDistance: Math.max(c.minDistance, (this.heroMaxR || 1.14) * 1.14), maxDistance: c.maxDistance, surfaceRadius: c.surfaceRadius, target: [0, 0, 0], far: 3000 };
    }

    onSpecChange(spec, paths) {
      const live = /^(belt\.(density|dust|dustColor|veins|veinColor|outposts|activity|lights|paint|lightColor|thickness|width|planet\..*|hero\.spinRate|materials.*)|display\.|star\.|sky\.|camera\.)/;
      if (!paths.length || !paths.every((p) => live.test(p))) return false;
      const planetMoved = paths.some((p) => p.startsWith('belt.planet'));
      this.spec = spec;
      if (planetMoved) this.layoutPlanet();
      this.needsRedraw = true;
      return true;
    }

    controls() {
      return [
        { path: 'belt.density', label: 'Rock density', group: 'Belt', min: 0.1, max: 1.5, step: 0.05 },
        { path: 'belt.dust', label: 'Dust haze', group: 'Belt', min: 0, max: 3, step: 0.05 },
        { path: 'belt.dustColor', label: 'Dust colour', group: 'Belt', type: 'color' },
        { path: 'belt.veins', label: 'Ore veins', group: 'Belt', min: 0, max: 1, step: 0.05 },
        { path: 'belt.veinColor', label: 'Ore colour', group: 'Belt', type: 'color' },
        { path: 'belt.thickness', label: 'Dust layer height', group: 'Belt', min: 0.8, max: 6, step: 0.1 },
        { path: 'belt.hero.spinRate', label: 'Rock rotation', group: 'Belt', min: -0.05, max: 0.05, step: 0.001 },
        { path: 'belt.outposts', label: 'Mining outposts', group: 'Colony', type: 'toggle' },
        { path: 'belt.lights', label: 'Colony lights', group: 'Colony', min: 0, max: 2, step: 0.05 },
        { path: 'belt.activity', label: 'Ship traffic', group: 'Colony', min: 0, max: 1.5, step: 0.05 },
        { path: 'belt.planet.visible', label: 'Distant planet', group: 'Planet', type: 'toggle' },
        { path: 'belt.planet.angularRadius', label: 'Planet size (deg)', group: 'Planet', min: 3, max: 22, step: 0.5 },
        { path: 'belt.planet.ring.enabled', label: 'Planet rings', group: 'Planet', type: 'toggle' },
        { path: 'belt.planet.azimuth', label: 'Planet bearing', group: 'Planet', min: 0, max: 360, step: 1 },
        { path: 'belt.planet.elevation', label: 'Planet height', group: 'Planet', min: -40, max: 40, step: 0.5 },
      ];
    }

    getMaps() {
      if (!this.ready) return [];
      return [
        { name: 'asteroid_albedo_masks', texture: this.hero.albedo, kind: 'data' },
        { name: 'asteroid_normal', texture: this.hero.normal, kind: 'normal' },
        { name: 'asteroid_radius', texture: this.hero.radius, kind: 'height' },
      ];
    }

    dispose() {
      this.disposed = true;
      this.ctx.queue.clear(this);
      const gl = this.ctx.gl;
      this.msaa?.dispose(); this.vol?.dispose(); this.volSmooth?.dispose(); this.shadow?.dispose();
      this.noise?.dispose(); this.detail?.dispose(); this.sprites?.dispose();
      for (const t of this.textures) t.dispose();
      for (const m of this.meshes) m.dispose();
      for (const v of this.vaos) gl.deleteVertexArray(v);
      for (const b of this.buffers) gl.deleteBuffer(b);
      this.textures = []; this.meshes = []; this.vaos = []; this.buffers = [];
      this.ready = false;
    }
  }

  WS.registerFamily('asteroids', {
    async create(ctx, spec) {
      const inst = new AsteroidBelt(ctx, spec);
      await inst.init();
      return inst;
    },
  });
})();
