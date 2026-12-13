// Moons: analytic spheres with procedural craters, maria, ice fractures and volcanic spots, airless (lunar-Lambert)
// photometry, the planet's shadow (copper eclipses behind an atmosphere), planetshine and correct phases; plus the
// chunk that casts their shadows on the planet.
//   const moons = new WS.render.terrestrial.Moons(ctx, spec.moons, spec);
//   const state = moons.state(time);                 // world positions
//   moons.render(frame, state, +1 | -1, extra)       // half in front of / behind the planet
//   moons.occluders(state, worldToObject)            // uniforms for #include "terra-eclipse"
(function () {
  'use strict';
  const WS = window.WS;
  WS.render.terrestrial = WS.render.terrestrial || {};
  const R = WS.render.terrestrial;
  const { v3, m3, DEG, clamp } = WS.core.math;

  WS.glsl['terra-eclipse'] = `
uniform vec4 uOccluder[4];       // moons: object space position, radius
uniform int uOccluderCount;
uniform float uEclipseSunRad;
// visible fraction of the solar disc from P
float eclipseVisibility(vec3 P, vec3 L) {
  float vis = 1.0;
  for (int i = 0; i < uOccluderCount; i++) {
    vec3 d = uOccluder[i].xyz - P;
    float along = dot(d, L);
    if (along <= 0.0) continue;
    float dist = length(d), sep = length(d - L * along) / dist;
    float a = uEclipseSunRad, b = uOccluder[i].w / dist;
    vis *= 1.0 - (1.0 - smoothstep(abs(b - a), a + b, sep)) * min(1.0, (b * b) / (a * a));
  }
  return vis;
}
`;

  // impact craters in direction space, shared with the planet shader's close-up detail
  WS.glsl['terra-craters'] = `
#include "hash"
#include "terra-noise3"
// optional cast shadows: the caller sets the tangent direction to the sun and (tan(elevation), active, sun radius)
vec3 craterSunDir = vec3(0.0), craterSunParam = vec3(0.0);
float craterVis = 1.0;
float craterAirless = 0.0;             // airless profile, independent of whether cast shadows are currently on
const float craterRelief = 0.95;       // run time crater relief relative to the analytic profile (when casting shadows)
const float craterShadowFloor = 0.1;   // a fully shadowed bowl keeps a soft floor instead of reading as a black hole
// one size class of craters: bowl, raised rim, ejecta blanket and (for young ones) bright rays
void craters(vec3 q, float freq, float density, uint seed, float fp, inout vec3 grad, inout float bright, inout float depthSum) {
  float w = 1.0 - smoothstep(0.25, 0.8, fp * freq * 1.6);
  if (w <= 0.0 || density <= 0.0) return;
  vec3 x = q * freq;
  ivec3 base = ivec3(floor(x - 0.5));
  for (int k = uZero; k < 8; k++) {
    ivec3 c = base + ivec3(k & 1, (k >> 1) & 1, k >> 2);
    vec3 h = hash3(c, seed);
    if (h.x > density) continue;
    vec3 h2 = hash3(c, seed + 71u);
    vec3 centre = vec3(c) + 0.5 + (h2 - 0.5) * 0.65;
    float len = length(centre);
    if (abs(len - freq) > 0.85) continue;
    vec3 cd = centre / len;
    float radius = (0.1 + 0.36 * h.y * h.y) / freq;
    vec3 dv = q - cd;
    float d = length(dv) / radius;
    bool young = h.z < 0.1;
    if (d > (young ? 5.0 : 2.1)) continue;
    // irregular outline
    d *= 1.0 + 0.09 * noise3v(q * freq * 3.1 + h2 * 37.0);
    // with cast shadows on, depth shows directly: like a real crater population most small craters are worn shallow
    // and only a few are deep and sharp
    float fresh = young ? 1.0 : (craterAirless > 0.5 ? mix(0.22, 1.0, h2.y * h2.y) : mix(0.35, 1.0, h2.y));
    // small bowl craters are worn shallow: with cast shadows their true depth would otherwise read as a black pit
    float shallow = craterAirless > 0.5 ? mix(0.55, 1.0, smoothstep(0.002, 0.03, radius)) : 1.0;
    float D = radius * 0.27 * fresh * shallow, rim = radius * 0.075 * fresh * shallow;
    float flatness = mix(2.0, 4.5, h2.z);
    float slope = 0.0, height = 0.0;
    if (d < 1.0) {
      float p = pow(max(d, 1e-3), flatness - 1.0);
      height = -D + (D + rim) * p * d; slope = (D + rim) * flatness * p;
      if (radius > 0.09 && d < 0.3) { float pk = 1.0 - d / 0.3; slope -= 2.0 * pk * D * 0.55 / 0.3; height += D * 0.55 * pk * pk; }
    } else if (d < 2.1) {
      float f = 1.0 - smoothstep(1.5, 2.1, d), id3 = 1.0 / (d * d * d);
      height = rim * id3 * f; slope = -3.0 * rim * id3 / d * f;
    }
    vec3 dir = normalize(dv - q * dot(dv, q) + 1e-6);
    grad += dir * (slope / radius) * w;
    depthSum += height / radius * w;
    if (craterSunParam.y > 0.0 && d < 2.1) {
      // the profile is convex inside the rim, so the sun is hidden exactly when its ray fails to clear the rim
      float b = dot(dir, craterSunDir) * d, disc = b * b - d * d + 1.0;
      if (d < 1.0 || (b < 0.0 && disc > 0.0)) {
        float s1 = d < 1.0 ? -b + sqrt(max(disc, 0.0)) : -b - sqrt(disc);
        float clear = s1 * radius * craterSunParam.x - craterRelief * (rim - height);
        float soft = s1 * radius * max(craterSunParam.z, 0.004) + fp * 0.12 + radius * 0.004;
        float vis = mix(craterShadowFloor, 1.0, smoothstep(-soft, soft, clear));
        craterVis = min(craterVis, mix(1.0, vis, w));
      }
    }
    // ejecta and rays of young craters
    if (young) {
      vec3 e1 = normalize(cross(cd, vec3(0.31, 0.83, 0.47))), e2 = cross(cd, e1);
      float ang = atan(dot(dv, e2), dot(dv, e1));
      float rays = noise3v(vec3(cos(ang) * 7.0, sin(ang) * 7.0, h2.x * 20.0)) * 0.7 + noise3v(vec3(cos(ang) * 19.0, sin(ang) * 19.0, d * 0.6)) * 0.5;
      float streak = smoothstep(0.05, 0.6, rays) * exp(-max(d - 1.0, 0.0) * 0.75) * (1.0 - smoothstep(3.5, 5.0, d)) * smoothstep(0.7, 1.1, d);
      float halo = exp(-max(d - 1.0, 0.0) * 3.5) * smoothstep(0.55, 1.0, d);
      bright += (halo * 0.55 + streak * 0.75 + (1.0 - smoothstep(0.0, 1.0, d)) * 0.25) * w;
    } else bright += (exp(-abs(d - 1.02) * 7.0) * 0.12 * fresh) * w;
  }
}
`;

  /** conservative pixel rectangle [x, y, w, h] covering a sphere (null: not visible) */
  function sphereRect(frame, center, radius, margin = 3) {
    const cam = frame.camera;
    const rel = v3.sub(center, cam.pos);
    const x = v3.dot(rel, cam.right), y = v3.dot(rel, cam.up), z = v3.dot(rel, cam.forward);
    const W = frame.width, H = frame.height;
    if (v3.len(rel) < radius * 1.15 || z < radius * 1.05) return z < -radius ? null : [0, 0, W, H];
    const axis = (a, k) => {
      const mid = Math.atan2(a, z), half = Math.asin(Math.min(0.9999, radius / Math.hypot(a, z)));
      const lo = mid - half, hi = mid + half;
      return [lo < -1.45 ? -1e4 : Math.tan(lo) / k, hi > 1.45 ? 1e4 : Math.tan(hi) / k];
    };
    const ax = axis(x, cam.tanHalfFov * cam.aspect), ay = axis(y, cam.tanHalfFov);
    const x0 = Math.max(0, Math.floor((ax[0] * 0.5 + 0.5) * W) - margin), x1 = Math.min(W, Math.ceil((ax[1] * 0.5 + 0.5) * W) + margin);
    const y0 = Math.max(0, Math.floor((ay[0] * 0.5 + 0.5) * H) - margin), y1 = Math.min(H, Math.ceil((ay[1] * 0.5 + 0.5) * H) + margin);
    return x1 <= x0 || y1 <= y0 ? null : [x0, y0, x1 - x0, y1 - y0];
  }

  const FS = `
#include "frame"
#include "common"
#include "hash"
#include "terra-atmo"
#include "terra-noise3"
#include "terra-craters"
uniform vec4 uMoon;              // world position, radius
uniform mat3 uMoonRot;           // world -> moon surface frame
uniform vec3 uMoonColor, uMoonColor2, uMoonSeed, uShineColor;
uniform vec4 uMoonShape;         // crater density, maria, relief, ice fractures
uniform float uMoonGlow;
uniform uint uMoonHash;
uniform int uMoonStyle;          // 2: sulphur volcanism
out vec4 o;

void main() {
  vec3 ro = uCamPos - uMoon.xyz, rd = cameraRay(gl_FragCoord.xy);
  float Rm = uMoon.w, b = dot(ro, rd);
  vec3 q0 = ro - b * rd;
  float d = length(q0), px = pixelAngle() * max(-b, 0.0);
  float cov = saturate((Rm - d) / max(px, 1e-7) + 0.5);
  if (cov <= 0.0 || b > 0.0) discard;
  float t = -b - sqrt(max(Rm * Rm - d * d, 0.0));
  vec3 P = ro + rd * t, n = normalize(P);
  vec3 q = uMoonRot * n;
  float fp = px / Rm / max(sqrt(saturate(dot(n, -rd))), 0.3);

  // ---- surface description
  vec3 warp = vec3(noise3v(q * 3.1 + uMoonSeed), noise3v(q * 3.1 + uMoonSeed.yzx + 11.0), noise3v(q * 3.1 + uMoonSeed.zxy + 23.0));
  vec3 w = normalize(q + warp * 0.18);
  float big = fbm3(w * 1.7 + uMoonSeed, 4, fp * 1.7);
  float maria = smoothstep(0.02, 0.2, big + (uMoonShape.y - 0.62) * 0.55 + 0.12 * dot(w, normalize(vec3(0.6, 0.2, 0.75))));
  vec3 grad = vec3(0.0); float bright = 0.0, depthSum = 0.0;
  float dens = uMoonShape.x;
  craters(q, 2.3, 0.28 * dens, uMoonHash, fp, grad, bright, depthSum);
  craters(q, 5.1, 0.4 * dens * (1.0 - 0.6 * maria), uMoonHash + 3u, fp, grad, bright, depthSum);
  craters(q, 11.0, 0.52 * dens * (1.0 - 0.5 * maria), uMoonHash + 5u, fp, grad, bright, depthSum);
  craters(q, 25.0, 0.62 * dens, uMoonHash + 7u, fp, grad, bright, depthSum);
  craters(q, 58.0, 0.66 * dens, uMoonHash + 11u, fp, grad, bright, depthSum);
  craters(q, 131.0, 0.7 * dens, uMoonHash + 13u, fp, grad, bright, depthSum);
  // rolling roughness and fine speckle
  vec4 r1 = noise3d(q * 7.0 + uMoonSeed, fp * 7.0), r2 = noise3d(q * 29.0 + uMoonSeed.zxy, fp * 29.0), r3 = noise3d(q * 117.0 + uMoonSeed.yzx, fp * 117.0);
  vec3 rg = r1.yzw * 7.0 * 0.01 + r2.yzw * 29.0 * 0.0026 + r3.yzw * 117.0 * 0.0007;
  rg *= (1.0 - 0.65 * maria);
  grad += rg - q * dot(rg, q);

  float tone = r1.x * 0.5 + r2.x * 0.35 + r3.x * 0.3;
  vec3 albedo = mix(uMoonColor, uMoonColor2, maria * 0.9);
  albedo *= 1.0 + 0.18 * big + 0.2 * tone + 0.1 * clamp(depthSum, -0.5, 0.5);
  albedo = mix(albedo, uMoonColor * 1.65 + 0.05, saturate(bright * 0.55) * (1.0 - 0.4 * maria));
  // ice shells: long crossing double ridges (arcs around random axes) with stained troughs
  if (uMoonShape.w > 0.0) {
    for (int k = 0; k < 7; k++) {
      float f = k < 3 ? 2.2 + 0.9 * float(k) : 5.5 + 2.6 * float(k - 3);
      float c = fp * f;
      float wv = 1.0 - smoothstep(0.12, 0.4, c);
      if (wv <= 0.0) continue;
      vec3 ax = normalize(hash3(ivec3(k, 7, 2), uMoonHash) * 2.0 - 1.0);
      float u = dot(q + warp * 0.03, ax) * f;
      vec4 s = noise3d(vec3(u, float(k) * 7.31 + uMoonSeed.x, uMoonSeed.y), c);
      float width = 0.075 + c * 0.55, r = abs(s.x) / width;
      if (r > 2.4) continue;
      float m = smoothstep(-0.02, 0.28, noise3(w * (1.6 + 0.5 * float(k)) + uMoonSeed.zxy + float(k) * 5.0, fp * 5.0)) * wv * uMoonShape.w;
      float ridge = exp(-(r - 1.0) * (r - 1.0) * 5.0), trough = exp(-r * r * 5.0);
      float dh = -10.0 * (r - 1.0) * ridge + 4.8 * r * trough;
      grad += (ax - q * dot(ax, q)) * s.y * dh * sign(s.x) / width * f * 0.0035 * m;
      albedo = mix(albedo, uMoonColor2 * 0.85, saturate(trough * 0.95 + ridge * 0.3) * m * (k < 3 ? 1.0 : 0.7));
      albedo *= 1.0 + ridge * (1.0 - trough) * 0.08 * m;
    }
  }
  vec3 emissive = vec3(0.0);
  if (uMoonStyle == 2) {
    // sulphur moon: frost, ochre and red flows around dark volcanic pits with coloured halos
    vec3 ws = normalize(q + warp * 0.05);
    float a1 = fbm3(ws * 4.6 + uMoonSeed.yzx, 5, fp * 4.6), a2 = fbm3(ws * 13.0 + uMoonSeed.zxy, 4, fp * 13.0);
    albedo = mix(uMoonColor, uMoonColor2 * 1.2, smoothstep(0.03, 0.2, -a1 + a2 * 0.5) * 0.7);
    albedo = mix(albedo, vec3(0.74, 0.73, 0.55), smoothstep(0.08, 0.24, a1 + a2 * 0.45) * 0.75);
    albedo *= 1.0 + a2 * 0.3;
    vec4 pit = cell3(ws * 5.5 + uMoonSeed, fp * 5.5);
    float on = step(0.62, pit.z), d = 1.0 - pit.x;
    albedo = mix(albedo, vec3(0.42, 0.12, 0.05), on * (1.0 - smoothstep(0.02, 0.14, abs(d - 0.34 - a2 * 0.2))) * 0.75);
    albedo = mix(albedo, vec3(0.035, 0.03, 0.025), on * (1.0 - smoothstep(0.1, 0.2, d + a2 * 0.28)));
    emissive = vec3(1.0, 0.3, 0.05) * on * (1.0 - smoothstep(0.02, 0.09, d + a2 * 0.2)) * step(0.82, pit.z) * uMoonGlow * 2.0;
  } else if (uMoonGlow > 0.0) {
    // molten moon: a broken crust of plates, glowing along active seams and in lava lakes
    vec4 c1 = cell3(q * 4.2 + warp * 0.2 + uMoonSeed, fp * 4.2), c2 = cell3(q * 11.0 + warp * 0.4 + uMoonSeed.yzx, fp * 11.0);
    float live = smoothstep(-0.02, 0.28, fbm3(w * 2.1 + 5.0 + uMoonSeed, 3, fp * 2.1));
    float seam = (1.0 - smoothstep(0.02, 0.12 + fp * 6.0, c1.y)) + 0.7 * (1.0 - smoothstep(0.012, 0.08 + fp * 14.0, c2.y)) * smoothstep(-0.05, 0.3, noise3(w * 6.0, fp * 6.0));
    float lake = smoothstep(0.62, 0.8, c1.x + noise3(w * 19.0, fp * 19.0) * 0.3) * step(0.78, c1.z);
    float heat = saturate(seam * live + lake * 0.8) * (0.6 + 0.6 * saturate(0.5 + noise3(w * 37.0, fp * 37.0)));
    emissive = mix(vec3(0.7, 0.08, 0.005), vec3(1.0, 0.42, 0.07), heat) * heat * heat * uMoonGlow * 1.6;
    albedo = mix(albedo, uMoonColor2 * 0.45, saturate(seam * live * 0.6 + lake));
  }
  albedo = clamp(albedo, vec3(0.012), vec3(0.92));

  vec3 slope = grad * uMoonShape.z;
  slope -= q * dot(slope, q);
  vec3 Nq = normalize(q - slope);
  vec3 N = Nq * uMoonRot;                      // inverse rotation (orthonormal)
  vec3 L = uSunDir, V = -rd;
  float mu0 = max(dot(N, L), 0.0) * smoothstep(-0.035, 0.06, dot(n, L)), mu = max(dot(N, V), 0.04);
  float ca = clamp(dot(L, V), -1.0, 1.0), alpha = acos(ca), deg = alpha * 57.2958;
  float lw = clamp(1.0 + deg * (-0.019 + deg * (0.000242 - 0.00000146 * deg)), 0.0, 1.0);
  float disk = 2.0 * lw * mu0 / max(mu0 + mu, 1e-3) + (1.0 - lw) * mu0;
  float surge = (1.0 + 0.35 / (1.0 + tan(0.5 * min(alpha, 3.0)) / 0.06)) / 1.1;
  vec3 sunVis = atmoSunTSpace(uMoon.xyz + P, L);                   // planet shadow, reddened by its air
  float cavity = clamp(1.0 + 0.5 * min(depthSum, 0.0), 0.55, 1.0);
  vec3 rad = albedo * disk * surge * uSunColor * sunVis * cavity;
  // planetshine from the lit side of the planet
  float dist2 = dot(uMoon.xyz, uMoon.xyz);
  vec3 toPlanet = -uMoon.xyz / sqrt(dist2);
  float lit = 0.5 * (1.0 - dot(L, toPlanet));
  rad += albedo * uShineColor * lit * lit * (1.0 / dist2) * saturate(dot(N, toPlanet) * 0.85 + 0.15) * 1.3;
  rad += albedo * vec3(0.0035, 0.0045, 0.007) + emissive;
  o = vec4(rad * cov, 1.0 - cov);
}
`;

  class Moons {
    constructor(ctx, list, spec) {
      this.ctx = ctx;
      this.program = null;
      this.moons = [];
      this.setList(list, spec);
    }
    /** composes the orbits: azimuth / elevation are measured in the default camera's view frame at t = 0 */
    setList(list, spec) {
      const cam = spec?.camera || {};
      const yaw = cam.yaw ?? 0, pitch = cam.pitch ?? 0.18;
      const back = v3.fromAzEl(yaw, pitch);
      const right = v3.normalize(v3.cross(v3.scale(back, -1), [0, 1, 0]));
      const up = v3.cross(right, v3.scale(back, -1));
      const tilt = spec?.display?.axialTilt ?? 0;
      const pole = [-Math.sin(tilt), Math.cos(tilt), 0];
      const types = R.MOON_TYPES || {};
      this.moons = (Array.isArray(list) ? list : []).slice(0, 4).map((m, i) => {
        const base = types[m.type] || types.rocky || {};
        const radius = clamp(m.radius ?? 0.15, 0.01, 2);
        const distance = Math.max(m.distance ?? 4 + i * 2, 1.4 + radius);
        let p0;
        if (Array.isArray(m.position)) p0 = m.position.slice(0, 3);
        else {
          const az = (m.azimuth ?? 140) * DEG, el = (m.elevation ?? 12) * DEG;
          const d = v3.add(v3.add(v3.scale(right, Math.cos(el) * Math.sin(az)), v3.scale(up, Math.sin(el))), v3.scale(back, Math.cos(el) * Math.cos(az)));
          p0 = v3.scale(v3.normalize(d), distance);
        }
        const n = v3.normalize(p0);
        let axis = v3.sub(pole, v3.scale(n, v3.dot(pole, n)));
        axis = v3.len(axis) < 1e-3 ? v3.perp(n) : v3.normalize(axis);
        const col = (v, fallback) => (Array.isArray(v) ? v : WS.core.color.hex(fallback));
        const rng = WS.core.rng.create(((m.seed ?? 1) + i * 977) >>> 0);
        return {
          radius, p0, axis, speed: m.speed ?? 0.014 * Math.pow(4 / distance, 1.5),
          color: col(m.color, base.color || '#8a847c'), color2: col(m.color2, base.color2 || '#4e4a46'),
          shape: [m.craters ?? base.craters ?? 1, m.maria ?? base.maria ?? 0.4, m.relief ?? base.relief ?? 1, m.lineae ?? base.lineae ?? 0],
          glow: m.glow ?? base.glow ?? 0, style: m.type === 'sulfur' ? 2 : 0,
          seed: [rng.range(0, 60), rng.range(0, 60), rng.range(0, 60)], hash: rng.int(1, 0x3fffffff),
        };
      });
      if (this.moons.length && !this.program) {
        const glu = this.ctx.glu;
        this.program = glu.screenSchedule ? WS.core.Passes.screenSchedule(glu, FS, { name: 'terra-moons', priority: 1 }) : WS.core.Passes.screen(glu, FS, { name: 'terra-moons' });
      }
    }
    get count() { return this.moons.length; }
    ready() { return !this.moons.length || (!!this.program && this.program.ready()); }
    /** world positions and surface frames at a given time */
    state(time) {
      return this.moons.map((m) => {
        const pos = v3.rotate(m.p0, m.axis, m.speed * time);
        // tidally locked: surface +X faces the planet
        const x = v3.normalize(v3.scale(pos, -1));
        const z = v3.normalize(v3.sub(m.axis, v3.scale(x, v3.dot(m.axis, x))));
        const y = v3.cross(z, x);
        return { ...m, pos, rot: m3.transpose(m3.fromColumns(x, y, z)) };
      });
    }
    /** uniforms for terra-eclipse and the ring shader (positions in the planet's object space) */
    occluders(state, worldToObject) {
      const data = new Float32Array(16);
      state.forEach((m, i) => { const p = m3.apply(worldToObject, m.pos); data.set([p[0], p[1], p[2], m.radius], i * 4); });
      return { data, count: state.length };
    }
    /** half: -1 = moons behind the planet, +1 = in front of it.  extra: atmosphere / noise / shine uniforms */
    render(frame, state, half, extra) {
      if (!state.length || !this.program.ready()) return;
      const glu = this.ctx.glu, gl = glu.gl;
      const cam = frame.camera.pos;
      const list = state.filter((m) => (v3.dot(m.pos, cam) > 0) === (half > 0))
        .sort((a, b) => v3.len(v3.sub(b.pos, cam)) - v3.len(v3.sub(a.pos, cam)));
      if (!list.length) return;
      glu.blend('transmit');
      gl.enable(gl.SCISSOR_TEST);
      for (const m of list) {
        const rect = sphereRect(frame, m.pos, m.radius);
        if (!rect) continue;
        gl.scissor(rect[0], rect[1], rect[2], rect[3]);
        const prog = this.program.use();
        prog.set(frame.uniforms).set(extra).set({
          uMoon: [m.pos[0], m.pos[1], m.pos[2], m.radius], uMoonRot: m.rot, uMoonColor: m.color, uMoonColor2: m.color2,
          uMoonSeed: m.seed, uMoonShape: m.shape, uMoonGlow: m.glow, uMoonHash: m.hash, uMoonStyle: m.style,
        });
        glu.drawFullscreen();
      }
      gl.disable(gl.SCISSOR_TEST);
      glu.blend('none');
    }
    dispose() { this.moons = []; }
  }

  R.Moons = Moons;
  R.sphereRect = sphereRect;
})();
