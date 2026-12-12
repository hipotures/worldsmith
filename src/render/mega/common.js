// Shared helpers for the megastructure renderers: WS.render.mega (JS) and the GLSL chunk "mega".
// Everything here is generic (no ring-world specifics) so other mega families may reuse it.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, clamp } = WS.core.math;

  // ------------------------------------------------------------------ GLSL ---
  WS.glsl.mega = `
#include "common"
#include "hash"
#include "noise"
// Numerically stable ray / infinite cylinder around +Y. Returns (near, far); (1e20,-1e20) on miss.
vec2 cylY(vec3 ro, vec3 rd, float r) {
  float a = dot(rd.xz, rd.xz);
  float c = dot(ro.xz, ro.xz) - r * r;
  if (a < 1e-12) return c < 0.0 ? vec2(-1e20, 1e20) : vec2(1e20, -1e20);
  float b = dot(ro.xz, rd.xz);
  vec2 perp = ro.xz - rd.xz * (b / a);
  float disc = a * (r * r - dot(perp, perp));
  if (disc < 0.0) return vec2(1e20, -1e20);
  float q = -(b + (b < 0.0 ? -1.0 : 1.0) * sqrt(disc));
  float t0 = q / a;
  float t1 = abs(q) > 1e-30 ? c / q : t0;
  return vec2(min(t0, t1), max(t0, t1));
}
// parameter interval where |y| <= h
vec2 slabY(vec3 ro, vec3 rd, float h) {
  if (abs(rd.y) < 1e-9) return abs(ro.y) <= h ? vec2(-1e20, 1e20) : vec2(1e20, -1e20);
  vec2 t = (vec2(-h, h) - ro.y) / rd.y;
  return vec2(min(t.x, t.y), max(t.x, t.y));
}
// box-filtered periodic pulse train: fraction of [x-w/2, x+w/2] covered by [kP, kP+d)
float pulses(float x, float P, float d, float w) {
  w = max(w, 1e-7);
  float xr = x - floor(x / P) * P;
  float a = xr - 0.5 * w, b = xr + 0.5 * w;
  float na = floor(a / P), nb = floor(b / P);
  float Fa = na * d + min(a - na * P, d);
  float Fb = nb * d + min(b - nb * P, d);
  return clamp((Fb - Fa) / w, 0.0, 1.0);
}
// box-filtered coverage of a line of half width hw at signed distance x, pixel footprint fp
float lineCov(float x, float hw, float fp) {
  fp = max(fp, 1e-7);
  float a = max(x - 0.5 * fp, -hw), b = min(x + 0.5 * fp, hw);
  return max(b - a, 0.0) / fp;
}
// energy-preserving soft dot of radius r seen with footprint fp
float dotCov(float d, float r, float fp) {
  float s = max(r, 0.7 * fp);
  return (r * r) / (s * s) * exp(-d * d / (s * s));
}
float h12(vec2 q, uint seed) { return hash1(ivec3(ivec2(floor(q)), 3), seed); }
vec3 h32(vec2 q, uint seed) { return hash3(ivec3(ivec2(floor(q)), 7), seed); }

// ---- star -----------------------------------------------------------------
// photosphere radiance (limb darkening after Hestroffer & Magnan, animated granulation, spots)
vec3 megaStarSurface(vec3 n, vec3 rd, vec3 tint, float intensity, float time, float fpAng, uint seed) {
  float mu = max(dot(n, -rd), 0.0);
  vec3 al = vec3(0.397, 0.503, 0.652);
  vec3 ld = pow(vec3(max(mu, 0.02)), al) * (al + 2.0) * 0.5;
  vec3 q = n * 38.0 + vec3(0.0, time * 0.11, time * 0.07);
  float g1 = fbmAA(q, 4, 0.55, seed, fpAng * 38.0);
  float g2 = gnoise(n * 7.0 + vec3(time * 0.021), seed + 5u);
  float gran = 1.0 + 0.55 * g1 + 0.22 * g2;
  float spot = smoothstep(0.34, 0.52, gnoise(n * 3.3 + vec3(11.0, time * 0.004, 3.0), seed + 9u) + 0.35 * g1) * (1.0 - smoothstep(0.25, 0.55, abs(n.y)));
  float fac = smoothstep(0.1, 0.45, g1 + g2 * 0.6) * (1.0 - mu) * 1.2;
  vec3 c = tint * ld * intensity * gran * (1.0 - 0.72 * spot) * (1.0 + fac);
  return c;
}
#ifndef CORONA_REACH
#define CORONA_REACH 18.0
#endif
float coronaIntegral2(float s, float b) { return atan(s / b) / b; }
float coronaIntegral6(float s, float b) {
  float q = s * s + b * b;
  float b2 = b * b;
  return s / (4.0 * b2 * q * q) + 3.0 * s / (8.0 * b2 * b2 * q) + 3.0 * atan(s / b) / (8.0 * b2 * b2 * b);
}
// volumetric corona integrated analytically along the ray from 0 to tmax (so geometry occludes it correctly)
vec3 megaCorona(vec3 ro, vec3 rd, float tmax, float R, vec3 tint, float strength, float time, uint seed) {
  float tc = -dot(ro, rd);
  vec3 cp = ro + rd * tc;
  float b = length(cp);
  float bn = max(b, R * 0.985) / R;
  // work in units of the star radius
  float s0 = -tc / R, s1 = (min(tmax, tc + 40.0) - tc) / R;
  if (s1 <= s0) return vec3(0.0);
  vec3 dir = b > 1e-6 ? cp / b : vec3(1.0, 0.0, 0.0);
  float outer = (coronaIntegral2(s1, bn) - coronaIntegral2(s0, bn));
  // far from the star only the smooth halo is left (cheap path)
  if (bn >= CORONA_REACH) return tint * 0.0085 * outer * strength;
  float st1 = gnoise(dir * 2.6 + vec3(0.0, time * 0.008, 0.0), seed + 21u);
  float st2 = gnoise(dir * 7.5 + vec3(time * 0.013, 0.0, 3.0), seed + 22u);
  float st3 = gnoise(dir * 19.0 + vec3(1.7, time * 0.02, 0.0), seed + 23u);
  float streak = mix(clamp(0.8 + 1.5 * st1 + 0.9 * st2 + 0.45 * st3, 0.05, 2.8), 1.0, smoothstep(CORONA_REACH * 0.6, CORONA_REACH, bn));
  float inner = (coronaIntegral6(s1, bn) - coronaIntegral6(s0, bn));
  float mid = (coronaIntegral6(s1, bn * 0.62) - coronaIntegral6(s0, bn * 0.62)) * 0.02;
  vec3 col = tint * (0.55 * inner * (0.75 + 0.35 * streak) + 0.0085 * outer * streak * streak + mid * streak);
  // prominences / chromosphere just outside the limb
  float rim = (b - R) / R;
  if (rim > -0.02 && rim < 0.45 && tc > 0.0 && tmax > tc) {
    float pn = gnoise(dir * 6.0 + vec3(rim * 7.0, time * 0.03, rim * 3.0), seed + 31u);
    float pn2 = gnoise(dir * 17.0 + vec3(rim * 21.0, time * 0.05, 0.0), seed + 32u);
    float arc = smoothstep(0.22, 0.55, pn + 0.45 * pn2) * (1.0 - smoothstep(0.05, 0.4, rim)) * smoothstep(-0.01, 0.015, rim);
    vec3 hCol = vec3(1.0, 0.28, 0.12);
    col += hCol * arc * 2.6 + vec3(1.0, 0.45, 0.35) * exp(-max(rim, 0.0) / 0.012) * smoothstep(-0.012, 0.004, rim) * 1.1;
  }
  return col * strength;
}
// glow of a point light seen along a ray: energy-preserving gaussian splat, occluded by tmax
vec3 megaPointGlow(vec3 ro, vec3 rd, vec3 p, float radius, vec3 color, float tmax, float pixA) {
  float t = dot(p - ro, rd);
  if (t <= 0.0 || t >= tmax) return vec3(0.0);
  vec3 d = ro + rd * t - p;
  float r2 = dot(d, d);
  float fp = pixA * t;
  float s = max(radius, 0.75 * fp);
  float x = r2 / (s * s);
  if (x > 30.0) return vec3(0.0);
  return color * (radius * radius) / (s * s) * exp(-x);
}
`;

  // -------------------------------------------------------------------- JS ---
  /** quaternion from an orthonormal basis (right, up, back) given as column vectors */
  function quatFromBasis(x, y, z) {
    const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
    const tr = m00 + m11 + m22;
    let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
    return normalizeQ(q);
  }
  function normalizeQ(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
  function slerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const bb = d < 0 ? b.map((v) => -v) : b;
    d = Math.abs(d);
    let k0 = 1 - t, k1 = t;
    if (d < 0.9995) { const th = Math.acos(d), s = Math.sin(th); k0 = Math.sin((1 - t) * th) / s; k1 = Math.sin(t * th) / s; }
    return normalizeQ([a[0] * k0 + bb[0] * k1, a[1] * k0 + bb[1] * k1, a[2] * k0 + bb[2] * k1, a[3] * k0 + bb[3] * k1]);
  }
  /** columns (x, y, z) of the rotation matrix of q */
  function basisFromQuat(q) {
    const [x, y, z, w] = q;
    return [
      [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)],
      [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)],
      [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)],
    ];
  }
  const wrapPi = (a) => { const t = Math.PI * 2; return a - t * Math.floor((a + Math.PI) / t); };

  /**
   * Queue a full 2D render split into scissored tiles (the same pacing as glu.bakeCube).
   * uniforms: object or () => object (resolved when each tile runs). onDone runs after the last tile.
   */
  function tiledPass(ctx, { owner, program, targets, tile = 512, cost = 1, uniforms, onDone, mipmaps = true, tick }) {
    const glu = ctx.glu, gl = ctx.gl;
    const w = targets[0].width, h = targets[0].height;
    const tw = Math.min(tile * 2, w), th = Math.min(tile, h);
    for (let y = 0; y < h; y += th) {
      for (let x = 0; x < w; x += tw) {
        const sw = Math.min(tw, w - x), sh = Math.min(th, h - y);
        ctx.queue.push(() => {
          glu.framebuffer(targets);
          glu.resetState();
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(x, y, sw, sh);
          program.use();
          program.set(typeof uniforms === 'function' ? uniforms() : uniforms || {});
          glu.drawFullscreen();
          gl.disable(gl.SCISSOR_TEST);
          tick?.();
        }, { cost: (cost * sw * sh) / (512 * 512), owner });
      }
    }
    ctx.queue.push(() => {
      if (mipmaps) for (const t of targets) t.generateMipmaps();
      onDone?.();
    }, { cost: 0.2, owner, barrier: true });
  }

  /** advance a generator for at most `ms` milliseconds; returns {done, value} */
  function runSliced(gen, ms) {
    const t0 = performance.now();
    let r = gen.next();
    while (!r.done && performance.now() - t0 < ms) r = gen.next();
    return r;
  }

  /** 2D texture with separate wrap modes (repeat along u, clamp along v by default) */
  function texture2D(glu, opts) {
    const t = glu.texture2D({ ...opts, wrap: 'clamp' });
    const gl = glu.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.handle);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, opts.wrapS === 'clamp' ? gl.CLAMP_TO_EDGE : gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, opts.wrapT === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    return t;
  }

  // tileable 3D noise for volumetric clouds: R = billowy value+cellular blend, G = finer inverted cellular
  const volumeCache = new Map();
  function volumeData(size, seed) {
    const key = `${size}|${seed}`;
    let data = volumeCache.get(key);
    if (data) return data;
    const rng = WS.core.rng.create((seed ^ 0x6c0d) >>> 0);
    const lattice = (n) => { const a = new Float32Array(n * n * n); for (let i = 0; i < a.length; i++) a[i] = rng.next(); return a; };
    const points = (n) => { const a = new Float32Array(n * n * n * 3); for (let i = 0; i < a.length; i++) a[i] = rng.next(); return a; };
    const values = [[4, 0.55], [8, 0.3], [16, 0.15]].map(([n, w]) => ({ n, w, a: lattice(n) }));
    const cells = [4, 8, 16].map((n) => ({ n, a: points(n) }));
    const smooth = (t) => t * t * (3 - 2 * t);
    const valueAt = (v, x, y, z) => {
      const n = v.n, a = v.a;
      const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
      const fx = smooth(x - xi), fy = smooth(y - yi), fz = smooth(z - zi);
      const at = (i, j, k) => a[(((k % n) + n) % n) * n * n + (((j % n) + n) % n) * n + (((i % n) + n) % n)];
      const l = (p, q, t) => p + (q - p) * t;
      return l(l(l(at(xi, yi, zi), at(xi + 1, yi, zi), fx), l(at(xi, yi + 1, zi), at(xi + 1, yi + 1, zi), fx), fy),
        l(l(at(xi, yi, zi + 1), at(xi + 1, yi, zi + 1), fx), l(at(xi, yi + 1, zi + 1), at(xi + 1, yi + 1, zi + 1), fx), fy), fz);
    };
    const worleyAt = (c, x, y, z) => {
      const n = c.n, a = c.a;
      const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
      let best = 9;
      for (let dk = -1; dk <= 1; dk++) {
        const k = (zi + dk + n) % n;
        for (let dj = -1; dj <= 1; dj++) {
          const j = (yi + dj + n) % n;
          for (let di = -1; di <= 1; di++) {
            const i = (xi + di + n) % n;
            const o = (k * n * n + j * n + i) * 3;
            const dx = xi + di + a[o] - x, dy = yi + dj + a[o + 1] - y, dz = zi + dk + a[o + 2] - z;
            const d = dx * dx + dy * dy + dz * dz;
            if (d < best) best = d;
          }
        }
      }
      return Math.max(0, 1 - Math.sqrt(best));
    };
    data = new Uint8Array(size * size * size * 2);
    let o = 0;
    for (let z = 0; z < size; z++) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = (x + 0.5) / size, v = (y + 0.5) / size, w = (z + 0.5) / size;
          let val = 0;
          for (const q of values) val += q.w * valueAt(q, u * q.n, v * q.n, w * q.n);
          const w1 = worleyAt(cells[0], u * 4, v * 4, w * 4), w2 = worleyAt(cells[1], u * 8, v * 8, w * 8), w3 = worleyAt(cells[2], u * 16, v * 16, w * 16);
          const billow = w1 * 0.62 + w2 * 0.26 + w3 * 0.12;
          const r = clamp((billow * 0.85 + val * 0.45 - 0.22) * 1.25, 0, 1);
          const g = clamp((w2 * 0.6 + w3 * 0.4) * 1.45 - 0.12, 0, 1);
          data[o++] = Math.round(r * 255);
          data[o++] = Math.round(g * 255);
        }
      }
    }
    volumeCache.set(key, data);
    return data;
  }
  /** RG8 3D texture with mipmaps and repeat wrapping; returns {handle, dispose()} usable with Program.set */
  function noise3D(glu, size = 48, seed = 7) {
    const data = volumeData(size, seed);
    const gl = glu.gl;
    const handle = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, handle);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, size, size, size, 0, gl.RG, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_3D);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_3D, null);
    return { handle, dispose: () => gl.deleteTexture(handle) };
  }

  /** orbit-camera style pose looking at the origin */
  function orbitPose(yaw, pitch, distance) {
    const position = v3.scale(v3.fromAzEl(yaw, pitch), distance);
    const forward = v3.normalize(v3.scale(position, -1));
    let right = v3.cross(forward, [0, 1, 0]);
    right = v3.len(right) < 1e-6 ? [Math.cos(yaw), 0, -Math.sin(yaw)] : v3.normalize(right);
    const up = v3.cross(right, forward);
    return { position, forward, right, up };
  }

  const lerpArr = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  WS.render.mega = { quatFromBasis, slerp, basisFromQuat, wrapPi, tiledPass, runSliced, texture2D, volumeData, noise3D, orbitPose, lerpArr, clamp };
})();
