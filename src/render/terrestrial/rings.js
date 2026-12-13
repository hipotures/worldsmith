// Planetary rings: a procedural radial profile (colour, optical depth, dust fraction) in the equatorial plane,
// single scattering photometry (lit and unlit faces, icy backscatter, dusty forward scatter, opposition surge),
// planet shadow with atmospheric reddening, planetshine, and the ring shadow chunk used on the planet.
//   const rings = new WS.render.terrestrial.Rings(ctx, params);   // params = resolveRender(spec).rings
//   rings.uniforms()                    -> for shaders that #include "terra-ring" (ringShadow(P, L, softness))
//   rings.render(frame, half, extra)    -> half: -1 behind the planet, +1 in front (transmit blending)
(function () {
  'use strict';
  const WS = window.WS;
  WS.render.terrestrial = WS.render.terrestrial || {};
  const R = WS.render.terrestrial;
  const { clamp, lerp, smoothstep } = WS.core.math;
  const N = 4096;

  // --------------------------------------------------------------------------------------------------------- profile
  /** deterministic radial profile; u = 0 at the inner edge, 1 at the outer edge */
  function profile(params) {
    const rng = WS.core.rng.create((params.seed >>> 0) || 1).fork('ring-profile');
    const table = new Float32Array(1024);
    for (let i = 0; i < table.length; i++) table[i] = rng.next() * 2 - 1;
    const noise = (x, o = 0) => {
      const i = Math.floor(x), f = x - i, a = table[(i + o) & 1023], b = table[(i + o + 1) & 1023];
      return a + (b - a) * f * f * (3 - 2 * f);
    };
    const tau = new Float32Array(N), dust = new Float32Array(N), mixc = new Float32Array(N), albedo = new Float32Array(N), grain = new Float32Array(N);
    const style = params.style;
    const baseDust = params.dust ?? 0.1;
    albedo.fill(1); dust.fill(baseDust);
    /** soft edged band */
    const band = (u0, u1, t, opts = {}) => {
      const soft = opts.soft ?? 0.004;
      for (let i = 0; i < N; i++) {
        const u = (i + 0.5) / N;
        const k = smoothstep(u0 - soft, u0 + soft, u) * (1 - smoothstep(u1 - soft, u1 + soft, u));
        if (k <= 0) continue;
        const ramp = opts.ramp ? lerp(1 - opts.ramp, 1 + opts.ramp, clamp((u - u0) / Math.max(1e-4, u1 - u0), 0, 1)) : 1;
        tau[i] = lerp(tau[i], t * ramp, k);
        if (opts.dust !== undefined) dust[i] = lerp(dust[i], opts.dust, k);
        if (opts.mix !== undefined) mixc[i] = lerp(mixc[i], opts.mix, k);
        if (opts.albedo !== undefined) albedo[i] = lerp(albedo[i], opts.albedo, k);
        if (opts.grain !== undefined) grain[i] = lerp(grain[i], opts.grain, k);
      }
    };
    const gap = (u, width, depth = 0.04) => {
      for (let i = 0; i < N; i++) {
        const x = Math.abs((i + 0.5) / N - u) / (width * 0.5);
        if (x < 1.3) tau[i] *= lerp(depth, 1, smoothstep(0.75, 1.2, x));
      }
    };
    const ringlet = (u, width, t) => {
      for (let i = 0; i < N; i++) {
        const x = Math.abs((i + 0.5) / N - u) / (width * 0.5);
        if (x < 1.3) tau[i] = Math.max(tau[i], t * (1 - smoothstep(0.6, 1.25, x)));
      }
    };
    if (style === 'icy' || style === 'pale') {
      const c1 = rng.range(0.17, 0.25), b1 = rng.range(0.54, 0.62), cd = b1 + rng.range(0.045, 0.08), a1 = rng.range(0.85, 0.89);
      band(0.012, c1, rng.range(0.07, 0.16), { ramp: 0.5, dust: baseDust + 0.15, mix: 0.85, albedo: 0.55, grain: 0.55 });
      band(c1, lerp(c1, b1, 0.35), rng.range(0.7, 1.2), { ramp: 0.35, mix: 0.42, albedo: 0.85, grain: 0.6 });
      band(lerp(c1, b1, 0.35), b1, rng.range(1.6, 2.8), { ramp: 0.15, mix: 0.05, albedo: 1.05, grain: 0.7 });
      band(b1, cd, rng.range(0.05, 0.12), { dust: 0.2, mix: 0.75, albedo: 0.6, grain: 0.35 });
      band(cd, a1, rng.range(0.5, 0.85), { ramp: -0.2, mix: 0.25, albedo: 0.92, grain: 0.3 });
      gap(lerp(b1, cd, rng.range(0.15, 0.35)), 0.008, 0.15);
      gap(lerp(cd, a1, rng.range(0.68, 0.76)), 0.0095, 0.02);
      ringlet(lerp(cd, a1, 0.72), 0.0014, 0.35);
      gap(a1 - 0.012, 0.0032, 0.03);
      band(a1 + 0.012, 0.995, 0.012, { dust: 0.9, mix: 0.5, albedo: 0.5, grain: 0.2, soft: 0.012 });
      const f = rng.range(a1 + 0.035, a1 + 0.07);
      ringlet(f, 0.0045, rng.range(0.25, 0.6));
      ringlet(f + 0.009, 0.0016, 0.12);
    } else if (style === 'thin') {
      band(0.02, 0.97, 0.006, { dust: 0.7, mix: 0.5, albedo: 0.7, grain: 0.5, soft: 0.02 });
      const n = rng.int(6, 11);
      for (let k = 0; k < n; k++) {
        const u = clamp((k + rng.range(0.15, 0.85)) / n, 0.03, 0.9), w = rng.range(0.0022, 0.009);
        ringlet(u, w, rng.range(0.25, 1.1));
      }
      ringlet(rng.range(0.88, 0.96), rng.range(0.012, 0.022), rng.range(0.9, 1.8));
    } else if (style === 'dusty') {
      band(0.03, 0.97, rng.range(0.05, 0.1), { dust: 0.9, mix: 0.45, albedo: 0.8, grain: 0.25, soft: 0.06 });
      const n = rng.int(3, 6);
      for (let k = 0; k < n; k++) {
        const u = rng.range(0.08, 0.85);
        band(u, u + rng.range(0.03, 0.16), rng.range(0.1, 0.34), { mix: rng.range(0, 1), dust: rng.range(0.65, 0.95), albedo: rng.range(0.7, 1.1), soft: 0.025, grain: 0.3 });
      }
      for (let k = 0; k < 3; k++) gap(rng.range(0.15, 0.85), rng.range(0.006, 0.02), 0.35);
    } else {
      // rocky and crystalline: broad belts of varying density separated by clean gaps
      const crystal = style === 'crystal';
      let u = rng.range(0.01, 0.05);
      let k = 0;
      while (u < 0.96) {
        const w = rng.range(0.04, crystal ? 0.13 : 0.2);
        const t = Math.exp(rng.range(Math.log(crystal ? 0.15 : 0.07), Math.log(crystal ? 1.5 : 1.7)));
        band(u, Math.min(0.975, u + w), t, {
          ramp: rng.range(-0.4, 0.4), mix: crystal ? (k % 2 ? 0.9 : 0.05) : rng.range(0, 1), albedo: rng.range(0.65, 1.15),
          dust: clamp(baseDust + rng.range(-0.1, 0.2), 0, 1), grain: rng.range(0.35, 0.8), soft: 0.0025,
        });
        u += w + (rng.chance(0.55) ? rng.range(0.004, 0.035) : 0);
        k++;
      }
    }
    // narrow gaps and ringlets, density waves, then multi scale radial grain
    for (let k = rng.int(3, 7); k > 0; k--) gap(rng.range(0.1, 0.9), rng.range(0.0015, 0.006), rng.range(0.1, 0.55));
    for (let k = rng.int(2, 4); k > 0; k--) {
      const u0 = rng.range(0.25, 0.85), L = rng.range(0.025, 0.06), w = rng.range(0.006, 0.012), A = rng.range(0.25, 0.55);
      for (let i = Math.floor(u0 * N); i < N; i++) {
        const x = (i + 0.5) / N - u0;
        if (x > L * 4) break;
        tau[i] *= Math.max(0.1, 1 + A * Math.exp(-x / L) * Math.cos((x * x) / (w * w * 0.12)));
      }
    }
    const o1 = rng.int(0, 900), o2 = rng.int(0, 900), o3 = rng.int(0, 900), o4 = rng.int(0, 900), o5 = rng.int(0, 900);
    const colour = new Float32Array(N * 4), aux = new Float32Array(N * 4);
    const c1 = params.color, c2 = params.color2;
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N;
      const n1 = noise(u * 23, o1), n2 = noise(u * 71, o2), n3 = noise(u * 260, o3), n4 = noise(u * 870, o4), n5 = noise(u * 1900, o5);
      const g = grain[i];
      let t = tau[i] * Math.exp(g * (0.28 * n1 + 0.34 * n2 + 0.42 * n3 + 0.3 * n4 + 0.18 * n5));
      t *= smoothstep(0.0, 0.006, u) * (1 - smoothstep(0.994, 1.0, u));
      const m = clamp(mixc[i] + 0.22 * noise(u * 9, o5) + 0.14 * n2 + 0.08 * n3, 0, 1);
      const b = albedo[i] * (1 + 0.07 * n3 + 0.05 * n4) * (params.brightness ?? 1);
      for (let c = 0; c < 3; c++) colour[i * 4 + c] = clamp(lerp(c1[c], c2[c], m) * b, 0, 0.97);
      colour[i * 4 + 3] = t;
      aux[i * 4] = clamp(dust[i] + 0.05 * n2, 0, 1);
      aux[i * 4 + 1] = Math.exp(-t);
      aux[i * 4 + 2] = 0;
      aux[i * 4 + 3] = 1;
    }
    return { colour, aux };
  }

  // ------------------------------------------------------------------------------------------------------------ GLSL
  WS.glsl['terra-ring'] = `
uniform sampler2D uRingAux;      // x: dust fraction, y: transmittance exp(-tau)
uniform vec4 uRingGeom;          // inner radius, outer radius, opacity (0 = no ring), texel width (radii)
// transmittance of the rings toward the star from P (object space, ring plane y = 0)
float ringShadow(vec3 P, vec3 L, float softness) {
  if (uRingGeom.z <= 0.0 || abs(L.y) < 1e-4) return 1.0;
  float t = -P.y / L.y;
  if (t <= 0.0) return 1.0;
  float r = length(P.xz + L.xz * t);
  float u = (r - uRingGeom.x) / (uRingGeom.y - uRingGeom.x);
  if (u <= 0.0 || u >= 1.0) return 1.0;
  float width = t * softness / max(abs(L.y), 0.08);            // penumbra footprint across the rings
  float T = textureLod(uRingAux, vec2(u, 0.5), max(log2(width / uRingGeom.w), 0.0)).y;
  // a little light scattered down through the rings keeps the shadow from turning solid black
  return mix(0.07, 1.0, pow(max(T, 1e-4), uRingGeom.z / max(abs(L.y), 0.06)));
}
`;

  const FS = `
#include "frame"
#include "common"
#include "terra-atmo"
#include "terra-ring"
#include "terra-noise3"
uniform sampler2D uRingColour;   // rgb: particle albedo, a: optical depth
uniform vec3 uRingSun, uRingShine;
uniform float uRingHalf;         // -1 behind the planet, +1 in front of it
uniform vec4 uRingOccluders[4];  // moons (object space xyz, radius)
uniform int uRingOccluderCount;
out vec4 o;
void main() {
  vec3 ro = uWorldToObj * uCamPos, rd = uWorldToObj * cameraRay(gl_FragCoord.xy);
  if (abs(rd.y) < 1e-6) discard;
  float t = -ro.y / rd.y;
  if (t <= 0.0) discard;
  vec3 p = ro + rd * t;
  float r = length(p.xz);
  vec3 rx = uWorldToObj * cameraRay(gl_FragCoord.xy + vec2(1.0, 0.0)), ry = uWorldToObj * cameraRay(gl_FragCoord.xy + vec2(0.0, 1.0));
  float tx = -ro.y / (abs(rx.y) > 1e-6 ? rx.y : 1e-6), ty = -ro.y / (abs(ry.y) > 1e-6 ? ry.y : 1e-6);
  float dr = min(length(vec2(length(ro.xz + rx.xz * tx) - r, length(ro.xz + ry.xz * ty) - r)), 0.5);
  if (r < uRingGeom.x - dr || r > uRingGeom.y + dr) discard;
  // the planet separates the rings into the half behind it and the half in front of it
  float side = dot(p, ro);
  if ((side > 0.0) != (uRingHalf > 0.0)) discard;
  float width = uRingGeom.y - uRingGeom.x;
  int n = int(clamp(ceil(dr / uRingGeom.w * 0.5), 1.0, 6.0));
  float lod = max(log2(dr / float(n) / uRingGeom.w), 0.0);
  // azimuthal graininess (clumps) that turns with Keplerian speed; only seen close up
  float phi = atan(p.z, p.x);
  float fp = t * pixelAngle();
  float clump = 0.0;
  {
    float w = 1.0 - smoothstep(0.003, 0.012, fp);
    if (w > 0.0) {
      float a = phi + uTime * 0.035 / pow(r, 1.5);
      clump = w * (noise3v(vec3(cos(a) * 26.0, sin(a) * 26.0, r * 190.0)) * 0.6 + noise3v(vec3(cos(a) * 90.0, sin(a) * 90.0, r * 420.0)) * 0.4);
    }
  }
  vec3 L = uRingSun;
  float mu = max(abs(rd.y), 0.025), mu0 = max(abs(L.y), 0.025);
  bool lit = L.y * rd.y < 0.0;                     // star and camera on the same face
  float cosA = clamp(dot(L, -rd), -1.0, 1.0), alpha = acos(cosA);
  float pIce = (8.0 / (3.0 * PI)) * (sin(alpha) + (PI - alpha) * cosA);
  const float G = 0.68;
  float pDust = (1.0 - G * G) / pow(1.0 + G * G - 2.0 * G * dot(L, rd), 1.5);
  float surge = 1.0 + 0.4 / (1.0 + tan(0.5 * min(alpha, 3.0)) / 0.012);
  vec3 colour = vec3(0.0); float trans = 0.0;
  for (int k = 0; k < n; k++) {
    float rk = r + dr * ((float(k) + 0.5) / float(n) - 0.5);
    float u = (rk - uRingGeom.x) / width;
    if (u <= 0.0 || u >= 1.0) { trans += 1.0; continue; }
    vec4 c = textureLod(uRingColour, vec2(u, 0.5), lod);
    float dust = textureLod(uRingAux, vec2(u, 0.5), lod).x;
    float tau = c.a * uRingGeom.z * max(0.0, 1.0 + clump * 0.55);
    float P = mix(pIce, pDust * 1.1, dust);
    float I;
    float both = 1.0 - exp(-tau * (1.0 / mu + 1.0 / mu0));
    if (lit) I = P * 0.25 * mu0 / (mu0 + mu) * both * mix(surge, 1.0, dust);
    else {
      float d = mu0 - mu;
      I = P * 0.25 * (abs(d) < 2e-3 ? tau / mu0 * exp(-tau / mu0) : mu0 / d * (exp(-tau / mu0) - exp(-tau / mu)));
    }
    // light scattered more than once between particles
    float multi = 0.62 * mu0 / (mu0 + mu) * (lit ? both : both * exp(-tau * 0.8) * 0.45);
    colour += c.rgb * (vec3(I) + c.rgb * multi);
    trans += exp(-tau / mu);
  }
  colour /= float(n); trans /= float(n);
  // sunlight: the planet's shadow (reddened by its atmosphere) and moon shadows
  vec3 vis = atmoSunTSpace(p, L);
  for (int i = 0; i < uRingOccluderCount; i++) {
    vec3 d = uRingOccluders[i].xyz - p; float along = dot(d, L);
    if (along <= 0.0) continue;
    float miss = length(d - L * along), soft = along * 0.006 + 1e-4;
    vis *= smoothstep(-soft, soft, miss - uRingOccluders[i].w);
  }
  vec3 rad = colour * uSunColor * vis;
  // planetshine: the lit hemisphere of the planet brightens the rings facing it
  float facing = saturate(0.5 + 0.6 * dot(L, p / max(r, 1e-3)));
  rad += colour * uRingShine * facing * facing / (r * r) * (1.0 - trans) * 1.6;
  o = vec4(rad, trans);
}
`;

  class Rings {
    constructor(ctx, params) {
      this.ctx = ctx;
      this.program = null;
      this.key = '';
      this.colourTex = null; this.auxTex = null;
      this.params = null;
      if (params) this.setParams(params);
    }
    /** (re)build the radial textures when the profile parameters change */
    setParams(params) {
      this.params = params;
      if (!params?.enabled) return;
      if (!this.program) {
        const glu = this.ctx.glu;
        this.program = glu.screenSchedule ? WS.core.Passes.screenSchedule(glu, FS, { name: 'terra-rings', priority: 1 }) : WS.core.Passes.screen(glu, FS, { name: 'terra-rings' });
      }
      const key = JSON.stringify([params.seed, params.style, params.color, params.color2, params.dust, params.brightness]);
      if (key === this.key) return;
      this.key = key;
      const glu = this.ctx.glu;
      const data = profile(params);
      if (!this.colourTex) {
        this.colourTex = glu.texture2D({ width: N, height: 1, format: 'rgba16f', mipmaps: true, aniso: 0 });
        this.auxTex = glu.texture2D({ width: N, height: 1, format: 'rgba16f', mipmaps: true, aniso: 0 });
      }
      this.colourTex.upload(data.colour);
      this.auxTex.upload(data.aux);
      this.colourTex.generateMipmaps();
      this.auxTex.generateMipmaps();
    }
    get enabled() { return !!this.params?.enabled && !!this.colourTex; }
    /** for shaders using #include "terra-ring" */
    uniforms() {
      const p = this.params;
      if (!this.enabled) return { uRingGeom: [1.5, 2.5, 0, 0.001] };
      return { uRingAux: this.auxTex, uRingGeom: [p.inner, p.outer, p.opacity, (p.outer - p.inner) / N] };
    }
    ready() { return !this.params?.enabled || (!!this.program && this.program.ready()); }
    /** half: -1 draws the part behind the planet, +1 the part in front.  extra: sun/shine/occluder uniforms */
    render(frame, half, extra) {
      if (!this.enabled || !this.ready()) return;
      const glu = this.ctx.glu;
      glu.blend('transmit');
      const prog = this.program.use();
      prog.set(frame.uniforms).set(this.uniforms()).set(extra).set({ uRingColour: this.colourTex, uRingHalf: half });
      glu.drawFullscreen();
      glu.blend('none');
    }
    dispose() {
      this.colourTex?.dispose(); this.auxTex?.dispose();
      this.colourTex = this.auxTex = null;
    }
  }

  R.Rings = Rings;
  R.ringProfile = profile;
})();
