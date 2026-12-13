// Gas / ice giant renderer (family 'gas'). One full-screen pass ray traces, front to back: the oblate cloud
// deck with its layered atmosphere, the thin high cloud shell, aurora, lightning, thermal glow, the ring
// system and the moons (with eclipses and shadow transits). See src/gen/gas/bake.js for the textures.
(function () {
  'use strict';
  const WS = window.WS;
  const M = WS.core.math;
  const DEG = Math.PI / 180;
  const RING_LEVELS = 9, RING_SLANTS = 20, MAX_MOONS = 8, MAX_ITEMS = MAX_MOONS + 4, MAX_POINTS = 256, WORLD_MIN_PX = 3;
  const SYS = () => WS.gen.system;

  const FS = `
#define HALF_PI 1.5707963267949
#include "frame"
#include "noise"
#include "color"
#include "intersect"
#include "dither"
#include "pbr"

uniform samplerCube uColor, uAux, uWarp, uVel;
uniform uint uSeed;
uniform vec3 uRadii;           // planet ellipsoid radii (object space)
uniform float uTexAngle;       // radians per colour texel
// optics
uniform vec3 uMinnaert, uAbsorb;
uniform float uTerm, uReliefH, uAmbient;
uniform vec3 uBetaR, uBetaM, uHazeAlbedo, uTauZ;
uniform vec3 uBetaA;           // gas absorption (methane), same scale height as Rayleigh
uniform vec4 uAtmo;            // Rayleigh scale height, haze scale height, top radius, haze g
uniform vec4 uGrade;           // saturation, contrast, brightness, close-up detail
uniform float uFineBands;      // strength of the close-up concentric striping
uniform vec4 uUpper;           // height, opacity, drift (rad/s), 0
uniform vec3 uUpperColor;
uniform vec4 uFlow;            // speed (rad/s), period (s), phase noise, 0
uniform vec4 uThermal;         // mode, intensity, day T, night T
uniform vec4 uThermal2;        // cloud T, hotspot offset (rad), 0, 0
uniform vec3 uCloudColor, uThermalTint;
uniform vec4 uAurora;          // intensity, oval colatitude, width, second oval
uniform vec3 uAuroraAxis, uAuroraColA, uAuroraColB;
uniform float uAuroraDay;      // visibility left on the sunlit side
uniform float uLightRate;
uniform vec3 uLightColor;
uniform vec3 uPlanetTint;      // mean albedo (planetshine, ringshine)
uniform sampler2D uRingColor, uRingTrans;
uniform vec4 uRing;            // r0, r1, opacity, radial texel size
uniform mat3 uWorldToEq;
uniform vec3 uRingShine;
uniform int uMoonCount;
uniform vec4 uMoonPos[${MAX_MOONS}];   // world position, radius
uniform vec4 uMoonCol[${MAX_MOONS}];   // colour, crater strength
uniform vec4 uMoonCol2[${MAX_MOONS}];  // second colour, seed
uniform float uMoonDraw[${MAX_MOONS}];  // 0: casts its shadow only (another renderer draws it)
uniform vec4 uWorldOcc[2];             // moon worlds drawn before this pass that stand farther than the giant's centre: centre, radius
uniform int uWorldOccCount;
uniform vec2 uMoonSys;                  // x: strength of the giant's light on the moons, y: 1 when the moons and the giant shade each other
out vec4 outColor;

vec3 sunO, sunS;               // sun direction in object and scaled space

// ---------------------------------------------------------------- atmosphere helpers
float chapman(float X, float c) {
  float s = sqrt(HALF_PI * X);
  if (c >= 0.0) return s / ((s - 1.0) * c + 1.0);
  float sn = sqrt(max(1.0 - c * c, 0.0));
  return 2.0 * exp(min(X * (1.0 - sn), 30.0)) * s * sqrt(sn) - s / ((s - 1.0) * (-c) + 1.0);
}
vec3 opticalDepth(float r, float c) {
  float h = r - 1.0;
  return (uBetaR + uBetaA) * uAtmo.x * exp(-h / uAtmo.x) * chapman(r / uAtmo.x, c)
       + uBetaM * uAtmo.y * exp(-h / uAtmo.y) * chapman(r / uAtmo.y, c);
}
vec3 sunTransmit(float r, float c) { return exp(-min(opticalDepth(r, c), vec3(60.0))); }
float bodyShadow(vec3 x, vec3 s) {
  float b = dot(x, s);
  if (b >= 0.0) return 1.0;
  return smoothstep(0.995, 1.008, length(x - s * b));
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * c, 1e-3), 1.5); }

// ---------------------------------------------------------------- rings
float ringU(float r) { return (r - uRing.x) / (uRing.y - uRing.x); }
// mean exp(-tau * m) over a radial footprint, m = airmass (>= 1)
float ringTrans(float r, float m, float fp) {
  float u = ringU(r);
  if (u <= 0.0 || u >= 1.0) return 1.0;
  float lv = clamp(log2(max(fp / uRing.w, 1.0)), 0.0, float(${RING_LEVELS - 1}) - 0.001);
  float l0 = floor(lv), f = lv - l0;
  float mi = clamp(log2(clamp(m, 1.0, 128.0)) / 7.0, 0.0, 1.0) * float(${RING_SLANTS - 1});
  float x = (u * 4095.0 + 0.5) / 4096.0;
  float tall = float(${RING_LEVELS * RING_SLANTS});
  float a = textureLod(uRingTrans, vec2(x, (l0 * float(${RING_SLANTS}) + mi + 0.5) / tall), 0.0).r;
  float b = textureLod(uRingTrans, vec2(x, ((l0 + 1.0) * float(${RING_SLANTS}) + mi + 0.5) / tall), 0.0).r;
  return mix(a, b, f);
}
vec4 ringAlbedo(float r, float fp) {
  float x = (ringU(r) * 4095.0 + 0.5) / 4096.0;
  float lv = clamp(log2(max(fp / uRing.w, 1.0)), 0.0, float(${RING_LEVELS - 1}) - 0.001);
  float l0 = floor(lv), f = lv - l0;
  return mix(textureLod(uRingColor, vec2(x, (l0 + 0.5) / float(${RING_LEVELS})), 0.0), textureLod(uRingColor, vec2(x, (l0 + 1.5) / float(${RING_LEVELS})), 0.0), f);
}
// shadow of the ring plane on a world-space point
float ringShadow(vec3 pw, float fp) {
  if (uRing.z <= 0.0) return 1.0;
  vec3 pe = uWorldToEq * pw, se = uWorldToEq * uSunDir;
  if (abs(se.y) < 1e-4) return 1.0;
  float t = -pe.y / se.y;
  if (t <= 0.0) return 1.0;
  float r = length((pe + se * t).xz);
  float foot = fp + t * uSunAngularRadius * 2.0 / max(abs(se.y), 0.05);
  return mix(1.0, ringTrans(r, 1.0 / max(abs(se.y), 0.01), foot), uRing.z);
}
void ringShade(vec3 pe, vec3 ve, float fp, out vec3 L, out float T) {
  L = vec3(0.0); T = 1.0;
  float r = length(pe.xz);
  vec3 se = uWorldToEq * uSunDir;
  float mu = max(abs(ve.y), 0.012), mu0 = max(abs(se.y), 0.012);
  float Tv = ringTrans(r, 1.0 / mu, fp);
  vec4 rc = ringAlbedo(r, fp);
  bool lit = ve.y * se.y > 0.0;
  float I;
  if (lit) I = mu0 / (mu0 + mu) * (1.0 - ringTrans(r, 1.0 / mu + 1.0 / mu0, fp));
  else {
    float m0 = abs(mu0 - mu) < 0.004 ? mu0 * 1.02 + 0.004 : mu0;
    I = max(m0 / (m0 - mu) * (ringTrans(r, 1.0 / m0, fp) - Tv), 0.0);
  }
  float ca = clamp(dot(se, ve), -1.0, 1.0), alpha = acos(ca);
  float pBack = (8.0 / (3.0 * PI)) * (sin(alpha) + (PI - alpha) * ca);
  float pFwd = hg(-ca, 0.7) * 0.9 + hg(-ca, 0.93) * 0.1;
  float dust = rc.a;
  float P = mix(pBack * 0.62 + 0.18, pFwd, dust);
  // azimuthal structure: faint self-gravity wakes and clumps
  float az = atan(pe.z, pe.x);
  float clump = gnoise(vec3(cos(az) * 22.0, sin(az) * 22.0, r * 55.0), uSeed + 601u);
  float wakes = 1.0 + 0.05 * cos(2.0 * az - 1.2) + 0.05 * clump * (0.4 + dust);
  vec3 col = rc.rgb;
  // single scattering plus a diffuse term for the light bouncing between particles
  L = col * (P * 0.25 + col * 0.55) * I * uSunColor * wakes * 1.85;
  // single particle surge at opposition
  L *= 1.0 + 0.32 / (1.0 + tan(alpha * 0.5) / 0.012);
  // planet shadow with a faint reddened rim from light refracted through the limb
  vec3 k = vec3(1.0 / uRadii.x, 1.0 / uRadii.y, 1.0 / uRadii.x);
  vec3 q = pe * k, d = normalize(se * k);
  float tc = -dot(q, d), sh = 1.0;
  if (tc > 0.0) {
    float hmin = length(q + d * tc), pen = tc * uSunAngularRadius * 1.5 + 0.004;
    sh = smoothstep(1.0 - pen, 1.0 + pen, hmin);
    L = L * sh + col * uSunColor * vec3(0.05, 0.018, 0.008) * exp(-pow2((hmin - 1.004) / 0.01)) * (1.0 - Tv);
  }
  // light bounced off the planet
  float facing = saturate(0.55 + 0.6 * dot(se, pe / max(r, 1e-3)));
  L += col * uPlanetTint * uSunColor * (1.0 - Tv) * 0.16 * facing / (r * r);
  L *= uRing.z;
  T = mix(1.0, Tv, uRing.z);
}

// ---------------------------------------------------------------- moons
float moonShadow(vec3 pw) {
  float s = 1.0;
  if (uMoonSys.y < 0.5) return 1.0;
  for (int k = 0; k < ${MAX_MOONS}; k++) {
    if (k >= uMoonCount) break;
    vec3 rel = uMoonPos[k].xyz - pw;
    float along = dot(rel, uSunDir);
    if (along <= 0.0) continue;
    float perp = length(rel - uSunDir * along), r = uMoonPos[k].w;
    // umbra with a narrow penumbra
    float pen = min(along * uSunAngularRadius * 1.1 + r * 0.07, r * 0.9);
    s *= smoothstep(r - pen, r + pen, perp);
  }
  return s;
}
vec3 moonShade(int k, vec3 ro, vec3 rd, out float cover) {
  vec3 c = uMoonPos[k].xyz; float R = uMoonPos[k].w;
  vec3 oc = c - ro; float b = dot(oc, rd); vec3 off = rd * b - oc; float d = length(off);
  float px = pixelAngle() * max(b, 0.0);
  cover = saturate((R - d) / max(px, 1e-6) + 0.5);
  if (cover <= 0.0) return vec3(0.0);
  float h = sqrt(max(R * R - d * d, 0.0));
  vec3 p = ro + rd * (b - h);
  vec3 n = normalize(p - c);
  // locked to the planet: surface coordinates follow the direction to it
  vec3 fz = normalize(-c), fx = normalize(cross(vec3(0.0, 1.0, 0.0), fz)), fy = cross(fz, fx);
  vec3 lp = vec3(dot(n, fx), dot(n, fy), dot(n, fz));
  float seed = uMoonCol2[k].w; uint s = uint(seed);
  vec3 grad = vec3(0.0); float mare = 0.0, amp = 0.55, f = 2.1;
  float foot = pixelAngle() * b / R;
  for (int i = 0; i < 5; i++) {
    if (foot * f > 0.7) break;
    vec4 g = gnoised(lp * f + float(i) * 3.7, s + uint(i));
    mare += amp * g.x; grad += g.yzw * (amp * 0.5);
    amp *= 0.55; f *= 2.2;
  }
  float cr = 0.0, rimB = 0.0;
  for (int o = 0; o < 2; o++) {
    float cf = o == 0 ? 3.4 : 9.0;
    if (foot * cf > 0.45) break;
    vec4 w = worley(lp * cf + 7.0 * float(o), s + 20u + uint(o), 0.9);
    if (w.z > 0.45) {
      float rad = 0.18 + 0.3 * w.w;
      float bowl = 1.0 - smoothstep(rad * 0.7, rad, w.x);
      float rim = exp(-pow2((w.x - rad) / 0.07));
      cr -= bowl * 0.16; rimB += rim * 0.2;
    }
  }
  float craterAmt = uMoonCol[k].w;
  vec3 alb = mix(uMoonCol[k].rgb, uMoonCol2[k].rgb, smoothstep(-0.12, 0.28, mare));
  alb *= 1.0 + (cr + rimB) * craterAmt + 0.18 * mare;
  vec3 nl = grad - lp * dot(grad, lp);
  vec3 nb = normalize(n - (fx * nl.x + fy * nl.y + fz * nl.z) * 0.22 * (0.5 + craterAmt));
  float NoL = dot(nb, uSunDir), NoV = max(dot(n, -rd), 0.02);
  float diff = lunarDiffuse(NoL, NoV, 0.75) * smoothstep(-0.06, 0.12, dot(n, uSunDir));
  // eclipse by the planet
  vec3 qs = (uWorldToObj * p) / uRadii;
  float tc = -dot(qs, sunS), sh = 1.0;
  if (tc > 0.0 && uMoonSys.y > 0.5) sh = smoothstep(0.985, 1.02, length(qs + sunS * tc));
  vec3 L = alb * diff * uSunColor * mix(vec3(0.02, 0.008, 0.004), vec3(1.0), sh);
  // planetshine
  float dist = length(c);
  float phase = saturate(0.5 - 0.55 * dot(normalize(c), uSunDir));
  L += alb * uPlanetTint * uSunColor * saturate(dot(n, -normalize(c))) * phase * 0.9 * uMoonSys.x / (dist * dist);
  L += alb * uAmbient * 0.6;
  L *= mix(1.0, ringShadow(p, 0.002), 1.0);
  return L;
}

// ---------------------------------------------------------------- cloud deck
// the fastest jets are compressed so the two phases never drift far enough apart to ghost
vec3 windFlow(vec3 q) {
  vec3 v = textureLod(uVel, q, 0.0).xyz;
  return v / (1.0 + 1.6 * length(v));
}
// a single midpoint step: a phase never travels more than a few texels
vec3 advect(vec3 q, float tau) {
  vec3 m = normalize(q - 0.5 * tau * windFlow(q));
  return normalize(q - tau * windFlow(m));
}
struct Deck { vec3 albedo; float h; vec4 aux; float slope; float detail; };
Deck sampleDeck(vec3 q, vec3 dx, vec3 dy, vec3 ts, float delta, float mag, bool lit) {
  Deck d;
  vec3 qq = q;
  float det = 0.0, dsl = 0.0, puff = 0.0, streaks = 0.0, tufts = 0.0, stripes = 0.0;
  if (mag > 0.001) {
    // lagrangian coordinate (noise here inherits the folding of the flow), curled again at fine scale
    vec4 wp = textureLod(uWarp, q, 0.0);
    float f = 0.42 / uTexAngle;
    vec3 lq = q + wp.xyz * 0.2;
    // turbulent belts and storms are curled and broken up; calm decks stay smooth
    float rough = smoothstep(0.22, 0.75, textureLod(uAux, q, 1.0).b);
    vec4 sw = gnoised(lq * f * 0.3 + 3.1, uSeed + 400u);
    vec3 curl = cross(q, sw.yzw);
    // a few mesoscale eddies finer than the map, only where the deck is turbulent
    vec3 eddy = vec3(0.0);
    float ef = 0.05 / uTexAngle;
    if (delta * ef < 0.12 && rough > 0.25) {
      vec3 g = (q + sw.yzw * (0.22 / ef)) * ef * vec3(1.0, 1.5, 1.0);
      ivec3 base = ivec3(floor(g - 0.5));
      for (int c = 0; c < 8; c++) {
        ivec3 cell = base + ivec3(c & 1, (c >> 1) & 1, (c >> 2) & 1);
        vec3 h = hash3(cell, uSeed + 461u);
        if (h.z > 0.42 * rough * rough) continue;
        vec3 dg = g - (vec3(cell) + 0.2 + 0.6 * hash3(cell, uSeed + 463u));
        float r2 = dot(dg, dg) / (0.07 + 0.33 * h.y * h.y);
        if (r2 >= 1.0) continue;
        float w = (1.0 - r2) * (1.0 - r2);
        float ang = (h.x < 0.5 ? -1.0 : 1.0) * (0.5 + 1.3 * fract(h.y * 7.3)) * w;
        vec3 dv = dg * vec3(1.0, 1.0 / 1.5, 1.0) / ef;
        dv -= q * dot(dv, q);
        eddy += dv * (cos(ang) - 1.0) + cross(q, dv) * sin(ang);
      }
      eddy *= 1.0 - smoothstep(0.06, 0.12, delta * ef);
    }
    vec3 lp = lq + eddy + curl * ((0.15 + 0.7 * rough) / f);
    float amp = 1.0;
    // edge break-up: smooth displacement a few texels across, never as fine as the texels themselves
    vec3 edge = cross(q, sw.yzw) * 0.8 + cross(q, gnoised(lp * f * 0.62 + 11.7, uSeed + 399u).yzw) * 0.22;
    for (int i = 0; i < DETAIL_OCTAVES; i++) {
      float fade = 1.0 - smoothstep(0.22, 0.55, delta * f * 1.45);
      if (fade <= 0.0) break;
      vec3 sc = vec3(f, f * 1.4, f);
      vec4 n = gnoised(lp * sc + float(i) * 7.71, uSeed + 401u + uint(i));
      det += fade * amp * n.x;
      float b = abs(n.x) - 0.17;
      puff += fade * amp * b;
      vec3 g = n.yzw * vec3(1.0, 1.4, 1.0);
      g -= q * dot(g, q);
      dsl += fade * amp * dot(g, ts);
      f *= 2.2; amp *= 0.62;
    }
    // displace the base lookup so magnified texels break up into filaments instead of blur
    // thin threads: a sharp, finely striped shove across the wind interleaves neighbouring colours
    vec3 vf = textureLod(uVel, q, 0.0).xyz;
    vec3 thread = vec3(0.0);
    float ft = 0.55 / uTexAngle;
    float fadeT = 1.0 - smoothstep(0.2, 0.55, delta * ft * 2.6);
    if (fadeT > 0.0) {
      vec3 across = cross(q, vf + vec3(1e-4, 0.0, 0.0));
      across /= max(length(across), 1e-5);
      float n = gnoise(lp * vec3(ft * 0.5, ft * 2.2, ft * 0.5) + 19.0, uSeed + 447u) + 0.5 * gnoise(lp * vec3(ft, ft * 4.4, ft) + 29.0, uSeed + 449u) * (1.0 - smoothstep(0.2, 0.55, delta * ft * 5.2));
      thread = across * clamp(n * 2.8, -1.0, 1.0) * fadeT * uTexAngle * (0.28 + 0.85 * rough);
    }
    qq = normalize(q + (eddy * 0.7 + thread + edge * uTexAngle * (0.12 + 0.95 * rough)) * mag * uGrade.w);
    // filaments drawn out along the local wind (a few-tap line integral)
    float fs = 0.8 / uTexAngle;
    float fadeS = 1.0 - smoothstep(0.2, 0.55, delta * fs);
    if (fadeS > 0.0) {
      vec3 along = vf / max(length(vf), 0.03) / fs;
      for (int k = 0; k < STREAK_TAPS; k++) streaks += gnoise((lp + along * ((float(k) - 0.5 * float(STREAK_TAPS - 1)) * 1.15)) * fs + 2.3, uSeed + 421u);
      streaks *= 1.24 / sqrt(float(STREAK_TAPS)) * fadeS;
    }
    // clusters of small convective tufts
    float fc = 1.25 / uTexAngle;
    float fadeC = 1.0 - smoothstep(0.18, 0.45, delta * fc);
    if (fadeC > 0.0 && rough > 0.08) {
      float cluster = smoothstep(0.02, 0.34, gnoise(lp * fc * 0.13 + 5.0, uSeed + 431u));
      if (cluster > 0.0) tufts = smoothstep(0.22, 0.58, gnoise(lp * fc + 13.0, uSeed + 433u) + 0.35 * gnoise(lp * fc * 2.1, uSeed + 435u)) * cluster * fadeC;
    }
    // fine concentric striping that follows the warped flow
    float f1 = 0.34 / uTexAngle, f2 = 0.85 / uTexAngle;
    stripes = gnoise(vec3(lq.x * 13.0, lq.y * f1, lq.z * 13.0), uSeed + 441u) * (1.0 - smoothstep(0.2, 0.55, delta * f1));
    if (uFineBands > 0.45) stripes += 0.7 * gnoise(vec3(lq.x * 21.0, lq.y * f2, lq.z * 21.0), uSeed + 443u) * (1.0 - smoothstep(0.2, 0.55, delta * f2));
  }
  vec4 c = textureGrad(uColor, qq, dx, dy);
  d.aux = textureGrad(uAux, qq, dx, dy);
  // slope of the cloud tops toward the star, from a slightly blurred level so belt edges stay soft ramps
  float e = max(uTexAngle * 2.8, delta * 1.5);
  float lodS = max(log2(delta / uTexAngle), 0.0) + 1.2;
  d.slope = 0.0;
  if (lit) {
    float here = textureLod(uColor, qq, lodS).a, ahead = textureLod(uColor, normalize(qq + ts * e), lodS).a;
    d.slope = clamp((ahead - here) * uReliefH / e, -0.09, 0.09);
  }
  if (mag > 0.001) {
    vec3 soft = textureLod(uColor, qq, 1.8).rgb;
    float lum = max(dot(soft, vec3(0.333)), 0.03);
    // strongest where the map already has structure: belts, edges and storms
    float edges = saturate(length(c.rgb - soft) / lum * 3.2);
    float k = mag * uGrade.w * (0.22 + 0.5 * max(d.aux.b - 0.2, 0.0) + 0.65 * edges);
    // restrained local contrast (bounded, so edges never grow outlines)
    vec3 broad = textureLod(uColor, qq, 4.0).rgb;
    c.rgb = max(c.rgb + (clamp(c.rgb - soft, -0.1 * soft, 0.1 * soft) * 0.6 + clamp(c.rgb - broad, -0.25 * broad, 0.25 * broad) * 0.22) * mag * uGrade.w, c.rgb * 0.55);
    float tex = det * 0.55 + puff * 0.95 + streaks * 1.05;
    c.rgb *= 1.0 + k * 0.24 * tex;
    c.rgb *= 1.0 + mag * uGrade.w * uFineBands * 0.075 * stripes;
    // thin darker gaps between puffs take on a deeper colour
    c.rgb = mix(c.rgb, c.rgb * c.rgb / lum, saturate(-puff * 1.4 - det * 0.35 - streaks * 0.25) * k * 0.32);
    float bright = tufts * mag * uGrade.w * saturate(0.18 + d.aux.g * 0.9 + d.aux.b * 0.25);
    c.rgb = mix(c.rgb, max(c.rgb * 1.25, vec3(lum * 1.35)), bright * 0.55);
    c.a += k * 0.08 * (puff + 0.5 * det + 0.6 * streaks) + bright * 0.18;
    d.slope += k * 0.06 * dsl * uReliefH * (0.42 / uTexAngle);
  }
  d.albedo = max(c.rgb, vec3(0.0)); d.h = c.a; d.detail = (det + puff) * mag;
  return d;
}

#if THERMAL == 2
// art-directed incandescence: maroon, crimson, vermilion, amber, pale gold
vec3 heatRamp(float e) {
  vec3 c = vec3(0.35, 0.006, 0.012);
  c = mix(c, vec3(0.9, 0.022, 0.012), smoothstep(0.2, 0.62, e));
  c = mix(c, vec3(1.0, 0.1, 0.016), smoothstep(0.62, 1.0, e));
  c = mix(c, vec3(1.0, 0.36, 0.07), smoothstep(0.98, 1.3, e));
  return mix(c, vec3(1.0, 0.7, 0.38), smoothstep(1.28, 1.65, e));
}
#endif

// stateless flashes: jittered cells on the sphere, each with its own period and multi-stroke envelope
float lightning(vec3 q, out float tone) {
  const float F = 17.0;
  tone = 0.0;
  vec3 g = q * F;
  ivec3 base = ivec3(floor(g - 0.5));
  float sum = 0.0;
  for (int c = 0; c < 8; c++) {
    ivec3 cell = base + ivec3(c & 1, (c >> 1) & 1, (c >> 2) & 1);
    vec3 h1 = hash3(cell, uSeed + 777u);
    vec3 ctr = (vec3(cell) + 0.15 + 0.7 * h1) / F;
    if (abs(length(ctr) - 1.0) * F > 0.55) continue;
    vec3 h2 = hash3(cell, uSeed + 913u);
    if (h2.z > uLightRate * 0.5) continue;
    float period = 2.2 + 6.5 * h2.x;
    float tl = mod(uTime + period * h2.y, period);
    float e = exp(-tl / 0.09) + step(0.12, tl) * 0.75 * exp(-(tl - 0.12) / 0.06) + step(0.27, tl) * 0.5 * exp(-(tl - 0.27) / 0.11);
    if (e < 0.015) continue;
    ctr = normalize(ctr);
    float d2 = dot(q - ctr, q - ctr);
    float rad = 0.0045 + 0.0075 * h1.x * h1.x;
    // compact support inside the searched neighbourhood so no flash is ever cut off
    float window = 1.0 - smoothstep(0.34, 0.62, sqrt(d2) * F);
    float v = e * (0.5 + h1.y) * (exp(-d2 / (rad * rad)) * 0.55 + 0.26 * exp(-d2 / (rad * rad * 8.0))) * window;
    sum += v;
    tone += v * h1.z;
  }
  tone = sum > 0.0 ? tone / sum : 0.0;
  return sum;
}

// radiance of the cloud deck (before the atmosphere above it)
vec3 shadeDeck(vec3 q, vec3 dqx, vec3 dqy, float delta, vec3 roS, vec3 rdS, vec3 rd) {
  vec3 nO = normalize(q / uRadii);
  vec3 posW = uObjToWorld * (q * uRadii);
  vec3 vO = -normalize(uWorldToObj * rd);
  float mu = max(dot(nO, vO), 0.0);
  float mu0 = dot(nO, sunO);
  vec3 ts = sunS - q * dot(sunS, q);
  float sinChi = length(ts);
  ts = sinChi > 1e-4 ? ts / sinChi : vec3(0.0);
  float mag = (1.0 - smoothstep(0.38, 1.05, delta / uTexAngle)) * step(0.001, uGrade.w);
  bool lit = mu0 > -0.12;       // cloud-top slopes only matter where sunlight reaches
#if THERMAL == 0
  mag *= smoothstep(-0.14, -0.07, mu0);   // nothing to resolve on the unlit side
#endif

  // two-phase flow map: each phase is undistorted when its weight is largest
  Deck d;
  vec3 qMain = q;
  if (uFlow.x > 0.0) {
    float nz = uFlow.z * gnoise(q * 3.1, uSeed + 5u) * smoothstep(0.0, 6.0, uTime);
    float ph0 = fract(uTime / uFlow.y + nz), ph1 = fract(ph0 + 0.5);
    float w0 = 1.0 - abs(2.0 * ph0 - 1.0), w1 = 1.0 - w0;
    if (w0 < 0.004) { qMain = advect(q, (ph1 - 0.5) * uFlow.y * uFlow.x); d = sampleDeck(qMain, dqx, dqy, ts, delta, mag, lit); }
    else if (w1 < 0.004) { qMain = advect(q, (ph0 - 0.5) * uFlow.y * uFlow.x); d = sampleDeck(qMain, dqx, dqy, ts, delta, mag, lit); }
    else {
      vec3 q0 = advect(q, (ph0 - 0.5) * uFlow.y * uFlow.x), q1 = advect(q, (ph1 - 0.5) * uFlow.y * uFlow.x);
      // close-up synthesis runs for the leading phase only, with a short hand-over between the two
      Deck a = sampleDeck(q0, dqx, dqy, ts, delta, mag * smoothstep(0.36, 0.5, w0), lit), b = sampleDeck(q1, dqx, dqy, ts, delta, mag * smoothstep(0.36, 0.5, w1), lit);
      vec4 mean = textureLod(uColor, q, 4.5);
      // restore the contrast a cross-fade loses, allowing for how alike the two phases are (no pulsing)
      float inv = 1.0 / sqrt(w0 * w0 + w1 * w1 + 2.0 * 0.82 * w0 * w1);
      d.albedo = max(mean.rgb + ((a.albedo - mean.rgb) * w0 + (b.albedo - mean.rgb) * w1) * inv, vec3(0.0));
      d.h = mix(b.h, a.h, w0);
      d.aux = mix(b.aux, a.aux, w0);
      d.slope = mix(b.slope, a.slope, w0);
      d.detail = mix(b.detail, a.detail, w0);
      qMain = w0 > w1 ? q0 : q1;
    }
  } else d = sampleDeck(q, dqx, dqy, ts, delta, mag, lit);

  vec3 albedo = d.albedo;
  float lum = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  albedo = max(mix(vec3(lum), albedo, uGrade.x), vec3(0.0));
  albedo = max(vec3(0.42) * pow(max(albedo / 0.42, vec3(1e-4)), vec3(uGrade.y)), vec3(0.0)) * uGrade.z;
  vec3 emission = vec3(0.0);

#if THERMAL == 2
  // tidally locked: object +X faces the star; the equatorial jet carries heat eastward
  float latT = atan(q.y, length(q.xz)), lonT = atan(-q.z, q.x + 1e-6);
  float jet = exp(-pow2(latT / 0.46));
  float off = mix(-0.24, uThermal2.y, jet);
  float tur = d.aux.a - 0.5;
  float lonW = lonT - off + tur * 0.62 + d.detail * 0.08 + (d.h - 0.5) * 0.3;
  float ca = cos(latT * (1.0 + 0.22 * tur)) * cos(lonW);
  float T = mix(uThermal.w, uThermal.z, smoothstep(-0.38, 1.0, ca));
  T *= 1.0 + 0.2 * tur + 0.03 * d.detail - 0.1 * (d.h - 0.5);
  float cloudy = 1.0 - smoothstep(uThermal2.x - 260.0, uThermal2.x + 200.0, T);
  cloudy *= smoothstep(0.18, 0.78, d.h * 0.75 + d.aux.r * 0.55 + (1.0 - d.aux.a) * 0.3);
  albedo = mix(albedo, uCloudColor * (0.52 + 0.75 * d.h) * (0.85 + 0.3 * d.aux.a), cloudy * uThermal2.w);
  float E = max(T - 800.0, 0.0) / max(uThermal.z - 800.0, 1.0);
  // hot filaments: the flow's streak field, the local contrast of the deck and the advected patches
  float strand = textureLod(uWarp, qMain, 0.0).w;
  float around = dot(textureLod(uColor, qMain, 3.2).rgb, vec3(0.333));
  float fine = (dot(d.albedo, vec3(0.333)) - around) / max(around, 0.02);
  float veins = saturate((d.aux.a - 0.6) * 2.6) - saturate((0.42 - d.aux.a) * 2.2) + (0.5 - d.h) * 1.4
              - clamp(fine, -0.5, 0.5) * 1.5 + strand * 0.45 + d.detail * 0.28
              + (around - dot(uPlanetTint, vec3(0.333))) * -2.0;
  veins = clamp(veins, -0.88, 1.2);
  float inten = pow(E, 3.2) * uThermal.y * max(1.0 + 1.05 * veins, 0.06);
  vec3 chroma = heatRamp(E * (1.0 + 0.16 * veins) + uThermal2.z) * uThermalTint;
  emission = chroma * max(inten, 0.0) * (1.0 - 0.8 * cloudy) * (0.42 + 0.58 * sqrt(mu));
  // night side: heat leaking through the gaps in the silicate deck
  float gaps = pow(saturate(0.52 + 1.1 * veins), 2.0) * (1.0 - 0.75 * cloudy);
  emission += heatRamp(0.22 + 0.4 * saturate(veins)) * uThermalTint * max(uThermal.y, 0.4) * 0.075 * gaps * (1.0 - smoothstep(-0.35, 0.25, mu0)) * (0.35 + 0.65 * mu);
#elif THERMAL == 1
  float thin = saturate((0.62 - d.h) * 2.4) * saturate(0.35 + 1.4 * (0.55 - d.aux.a));
  float cracks = pow(saturate(1.0 - abs(d.aux.a - 0.34) * 7.0), 3.0);
  float night = 1.0 - smoothstep(-0.16, 0.3, mu0);
  float glow = pow(saturate(thin * 1.15 + cracks * 0.4 - 0.04), 2.0) + 0.04 * saturate(0.75 - d.h);
  emission = blackbodyChroma(uThermal.z * 0.9) * uThermalTint * uThermal.y * glow * (0.018 + 0.2 * night) * (0.45 + 0.55 * mu);
#endif

  // relief: slope toward the sun tilts the normal, then a short march for cloud-top shadows
  float mu0r = (mu0 - d.slope * sinChi) / sqrt(1.0 + d.slope * d.slope);
  float selfShadow = 1.0;
  if (mu0 < 0.42 && mu0 > -0.05 && uReliefH > 0.0) {
    float tanE = max(mu0, 0.0) / max(sinChi, 0.05);
    float e = max(uTexAngle * 1.6, delta), occ = 0.0;
    for (int i = 1; i <= 4; i++) {
      float s = e * float(i * i) * 0.8 + uTexAngle;
      float hk = textureLod(uColor, normalize(qMain + ts * s), max(log2(e / uTexAngle), 0.0)).a;
      occ = max(occ, (hk - d.h) * uReliefH * 1.5 - s * tanE);
    }
    selfShadow = 1.0 - 0.45 * saturate(occ / max(uReliefH * 0.24, 1e-6)) * (1.0 - smoothstep(0.2, 0.42, mu0));
  }

  // the thin upper layer: parallax from its own shell, and the shadow it throws on the deck
  float upperShadow = 1.0, alphaU = 0.0;
  vec3 qu = q;
  if (uUpper.y > 0.0) {
    vec2 tu = raySphere(roS, rdS, 1.0 + uUpper.x);
    if (tu.x < tu.y && tu.x > 0.0) qu = normalize(roS + rdS * tu.x);
    float ang = -uTime * uUpper.z;
    float cs = cos(ang), sn = sin(ang);
    mat3 drift = mat3(cs, 0.0, -sn, 0.0, 1.0, 0.0, sn, 0.0, cs);
    vec3 quD = drift * qu;
    float dens = textureGrad(uAux, quD, dqx, dqy).r;
    if (mag > 0.001 && dens > 0.01) {
      float f = 0.35 / uTexAngle;
      float w = gnoise(quD * vec3(f, f * 4.0, f), uSeed + 451u) + 0.6 * gnoise(quD * vec3(f, f * 4.0, f) * 2.3, uSeed + 452u) * (1.0 - smoothstep(0.2, 0.5, delta * f * 9.0));
      dens *= 1.0 + mag * 0.7 * w;
    }
    float muU = max(dot(qu, -rdS), 0.0);
    alphaU = saturate(1.0 - exp(-dens * uUpper.y * 0.62 / max(muU + 0.12, 0.18)));
    float off = uUpper.x * min(sinChi / max(mu0, 0.14), 5.5);
    float sd = textureLod(uAux, drift * normalize(q + ts * off), max(log2(delta / uTexAngle), 0.0) + 0.5).r;
    upperShadow = 1.0 - 0.34 * saturate(sd * uUpper.y) * smoothstep(-0.02, 0.16, mu0);
  }

  float occl = 1.0;
  occl *= ringShadow(posW, delta);
  occl *= moonShadow(posW);

  float muC = max(mu, 0.055);
  float mu0s = saturate((mu0r + uTerm) / (1.0 + uTerm));
  vec3 minn = pow(vec3(max(mu0s, 1e-4)), uMinnaert) * pow(vec3(muC), uMinnaert - 1.0);
  vec3 absorb = exp(-uAbsorb * max(0.5 * (1.0 / muC + 1.0 / max(mu0s, 0.09)) - 1.0, 0.0));
  vec3 T0 = exp(-uTauZ);
  vec3 tsun = min(sunTransmit(1.0, max(mu0, -0.04)) / T0, vec3(1.0));
  vec3 light = uSunColor * minn * absorb * tsun * occl * selfShadow * upperShadow * smoothstep(-0.1, 0.03, mu0);
  vec3 L = albedo * light + albedo * uAmbient;
  // ringshine fills the night side facing the lit face of the rings
  if (uRing.z > 0.0) {
    vec3 pe = uWorldToEq * posW, se = uWorldToEq * uSunDir;
    float side = pe.y * se.y > 0.0 ? 1.0 : 0.35;
    float see = saturate(abs(pe.y) * 1.6) * (1.0 - saturate(abs(pe.y) - 0.5));
    L += albedo * uRingShine * uSunColor * side * (0.4 + see) * (1.0 - smoothstep(-0.2, 0.25, mu0)) * uRing.z;
  }
  L += emission;

  float dark = 1.0 - smoothstep(-0.14, 0.04, mu0);
  if (dark > 0.001 && uLightRate > 0.0 && d.aux.g > 0.025) {
    float tone;
    // break the flash up with the cloud structure above it
    vec3 qj = normalize(qMain + 0.006 * vec3(gnoise(qMain * 160.0, uSeed + 781u), gnoise(qMain * 160.0 + 9.0, uSeed + 782u), gnoise(qMain * 160.0 + 17.0, uSeed + 783u)));
    float flash = lightning(qj, tone);
    float storm = saturate(d.aux.g * 1.35 + 0.04);
    // lit from inside: thick towers glow, gaps stay dim
    float through = 0.35 + 1.1 * pow(saturate(d.h), 2.0) + 0.25 * d.detail + 0.6 * gnoise(qMain * 420.0, uSeed + 784u) * (1.0 - smoothstep(0.2, 0.6, delta * 420.0));
    L += mix(uLightColor, vec3(1.0), tone * 0.35) * uLightColor * flash * storm * max(through, 0.0) * dark * 1.9;
  }

  // composite the upper layer
  if (alphaU > 0.0) {
    vec3 nu = normalize(qu / uRadii);
    float mu0u = dot(nu, sunO);
    vec3 tU = sunTransmit(1.0 + uUpper.x, mu0u);
    tU = min(tU / exp(-uTauZ * 0.5), vec3(1.0));
    float shadowU = bodyShadow(qu * (1.0 + uUpper.x), sunS);
    float lamb = pow(saturate((mu0u + 0.09) / 1.09), 0.95);
    vec3 upperL = uUpperColor * uSunColor * lamb * tU * shadowU * occl;
    upperL *= exp(-uAbsorb * 0.2 * max(0.5 / muC + 0.5 / max(mu0u, 0.12) - 1.0, 0.0));
    upperL += uUpperColor * uAmbient * 0.8 + emission * 0.35;
    L = mix(L, upperL, alphaU * 0.82);
  }
  return L;
}

// ---------------------------------------------------------------- atmosphere
void atmosphere(vec3 ro, vec3 rd, float t0, float t1, bool grounded, float jit, out vec3 L, out vec3 T) {
  L = vec3(0.0); T = vec3(1.0);
  if (t1 <= t0) return;
  float c = dot(rd, sunS);
  float pR = 0.75 * (1.0 + c * c);
  float pM = mix(hg(c, uAtmo.w), hg(c, -0.25), 0.18);
  // rays ending on the deck need fewer samples, packed toward the dense end
  int count = grounded ? (ATMO_STEPS * 2) / 3 : ATMO_STEPS;
  float span = t1 - t0, prev = 0.0;
  for (int i = 0; i < ATMO_STEPS; i++) {
    if (i >= count) break;
    float u = float(i + 1) / float(count);
    float next = grounded ? 1.0 - (1.0 - u) * (1.0 - u) : u;
    float ds = (next - prev) * span;
    vec3 x = ro + rd * (t0 + prev * span + jit * ds);
    prev = next;
    float r = length(x);
    float h = max(r - 1.0, -0.002);
    float dR = exp(-h / uAtmo.x), dM = exp(-h / uAtmo.y);
    vec3 ext = (uBetaR + uBetaA) * dR + uBetaM * dM;
    float mus = dot(x / r, sunS);
    float shadow = bodyShadow(x, sunS);
    vec3 tsun = sunTransmit(r, mus) * shadow;
    vec3 scatR = uBetaR * dR, scatM = uBetaM * uHazeAlbedo * dM;
    vec3 S = (scatR * pR + scatM * pM) * 0.25 * tsun;
    // cheap multiple scattering: soft fill that wraps a little past the terminator
    S += (scatR + scatM) * 0.07 * smoothstep(-0.09, 0.45, mus) * exp(-uTauZ * 0.8);
    S *= uSunColor;
#if THERMAL == 2
    float hot = smoothstep(-0.1, 0.9, dot(x / r, normalize(vec3(cos(uThermal2.y), 0.0, -sin(uThermal2.y)))));
    S += (scatR + uBetaM * dM) * heatRamp(0.55 + uThermal2.z) * uThermalTint * hot * hot * uThermal.y * 0.07;
#elif THERMAL == 1
    S += uBetaM * dM * blackbodyChroma(uThermal.z * 0.85) * uThermalTint * uThermal.y * 0.004;
#endif
    vec3 tr = exp(-ext * ds);
    L += T * S * (1.0 - tr) / max(ext, vec3(1e-5));
    T *= tr;
  }
}

vec3 aurora(vec3 ro, vec3 rd, float tMax, float jit) {
  if (uAurora.x <= 0.0) return vec3(0.0);
  vec2 to = raySphere(ro, rd, 1.048);
  if (to.x > to.y || to.y < 0.0) return vec3(0.0);
  float a = max(to.x, 0.0), b = min(to.y, tMax);
  if (b <= a) return vec3(0.0);
  vec3 m = uAuroraAxis;
  float limit = cos(min(uAurora.y * 1.45 + 3.5 * uAurora.z + 0.05, 1.5));
  vec3 p0 = normalize(ro + rd * a), p1 = normalize(ro + rd * b), pm = normalize(ro + rd * 0.5 * (a + b));
  if (max(max(abs(dot(p0, m)), abs(dot(p1, m))), abs(dot(pm, m))) < limit) return vec3(0.0);
  vec3 e1 = normalize(cross(m, vec3(0.31, 0.12, 0.94))), e2 = cross(m, e1);
  const int N = AURORA_STEPS;
  float ds = (b - a) / float(N);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < N; i++) {
    vec3 x = ro + rd * (a + (float(i) + jit) * ds);
    float r = length(x); vec3 n = x / r; float h = r - 1.0;
    float cm = dot(n, m), th = acos(clamp(abs(cm), 0.0, 1.0));
    if (th > uAurora.y * 1.5 + 4.0 * uAurora.z) continue;
    float hemi = cm < 0.0 ? -1.0 : 1.0;
    vec2 lm = vec2(dot(n, e1), dot(n, e2)); lm /= max(length(lm), 1e-5);
    float wob = gnoise(vec3(lm * 2.4, hemi * 3.0 + uTime * 0.02), uSeed + 501u);
    float oval = uAurora.y * (1.0 + 0.1 * lm.x * hemi) + 0.05 * wob;
    float inner = 0.12 * exp(-pow2((th - oval * 0.55) / (uAurora.z * 3.5)));
    // far from every arc there is nothing to shade
    if (inner < 0.004 && abs(th - oval) > 3.2 * uAurora.z && (uAurora.w <= 0.0 || abs(th - oval * 1.42) > 2.4 * uAurora.z)) continue;
    float w = uAurora.z * (0.8 + 0.5 * gnoise(vec3(lm * 5.0, hemi + uTime * 0.03), uSeed + 502u));
    float ring = exp(-pow2((th - oval) / w));
    float outer = uAurora.w * 0.65 * exp(-pow2((th - oval * 1.42 - 0.04 * wob) / (w * 0.55)));
    float ray = gnoise(vec3(lm * 34.0, th * 12.0 - uTime * 0.11), uSeed + 503u) + 0.6 * gnoise(vec3(lm * 90.0, th * 30.0 + uTime * 0.17), uSeed + 504u);
    float curtain = pow(saturate(0.55 + ray * 1.25), 3.0);
    float hh = h - 0.011;
    float prof = hh < 0.0 ? exp(-pow2(hh / 0.0042)) : exp(-hh / 0.0105);
    vec3 col = mix(uAuroraColA, uAuroraColB, smoothstep(0.006, 0.028, hh));
    float bright = (ring + outer) * (0.22 + 1.9 * curtain) + inner * (0.6 + 0.8 * curtain);
    // the sunlit hemisphere drowns it
    bright *= mix(1.0, uAuroraDay, smoothstep(-0.2, 0.3, dot(n, sunS)));
    acc += col * bright * prof * ds;
  }
  return acc * uAurora.x * 7.0;
}

void planetSegment(vec3 rd, vec3 roS, vec3 rdS, float jit, out vec3 L, out vec3 T) {
  L = vec3(0.0); T = vec3(1.0);
  vec2 ta = raySphere(roS, rdS, uAtmo.z);
  if (ta.x > ta.y || ta.y < 0.0) return;
  float t0 = max(ta.x, 0.0);
  vec2 tp = raySphere(roS, rdS, 1.0);
  float b = dot(roS, rdS);
  float dmin = length(roS - rdS * b);
  float edge = max(pixelAngle() * max(-b, 0.0), 0.0009);
  float cover = b < 0.0 ? saturate((1.0 - dmin) / edge + 0.5) : 0.0;
  vec3 Ls = vec3(0.0), Lm = vec3(0.0), Tm = vec3(1.0);
  float tSurf = ta.y;
  if (cover > 0.0) {
    bool hit = tp.x < tp.y;
    tSurf = hit ? tp.x : -b;
    vec3 q = normalize(roS + rdS * tSurf);
    // analytic pixel footprint on the sphere (texture derivatives break at the limb)
    vec3 qx, qy;
    {
      vec3 dx = normalize((uWorldToObj * cameraRay(gl_FragCoord.xy + vec2(1.0, 0.0))) / uRadii);
      vec3 dy = normalize((uWorldToObj * cameraRay(gl_FragCoord.xy + vec2(0.0, 1.0))) / uRadii);
      float bx = dot(roS, dx), by = dot(roS, dy);
      vec2 hx = raySphere(roS, dx, 1.0), hy = raySphere(roS, dy, 1.0);
      qx = normalize(roS + dx * (hx.x < hx.y ? hx.x : -bx)) - q;
      qy = normalize(roS + dy * (hy.x < hy.y ? hy.x : -by)) - q;
    }
    float lx = length(qx), ly = length(qy), cap = 0.12;
    if (lx > cap) qx *= cap / lx;
    if (ly > cap) qy *= cap / ly;
    float delta = max(sqrt(min(lx, cap) * min(ly, cap)), 1e-6);
    vec3 surf = shadeDeck(q, qx, qy, delta, roS, rdS, rd);
    vec3 La, Ta;
    atmosphere(roS, rdS, t0, tSurf, tp.x < tp.y, jit, La, Ta);
    Ls = La + surf * min(Ta / exp(-uTauZ), vec3(1.15));
  }
  if (cover < 1.0) atmosphere(roS, rdS, t0, ta.y, false, jit, Lm, Tm);
  L = mix(Lm, Ls, cover);
  T = Tm * (1.0 - cover);
  L += aurora(roS, rdS, cover > 0.5 ? tSurf : ta.y, jit);
}

void main() {
  vec3 ro = uCamPos, rd = cameraRay(gl_FragCoord.xy);
  float jit = fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.61803398875);
  vec3 roS = (uWorldToObj * ro) / uRadii, rdS = (uWorldToObj * rd) / uRadii;
  float sLen = length(rdS); rdS /= sLen;
  sunO = normalize(uWorldToObj * uSunDir);
  sunS = normalize(sunO / uRadii);

  float tItem[${MAX_ITEMS}]; int kItem[${MAX_ITEMS}]; int n = 0;
  vec2 ta = raySphere(roS, rdS, uAtmo.z);
  if (ta.x < ta.y && ta.y > 0.0) { tItem[n] = max(ta.x, 0.0) / sLen; kItem[n] = 0; n++; }
  vec3 roE = uWorldToEq * ro, rdE = uWorldToEq * rd;
  float tRing = abs(rdE.y) > 1e-6 ? -roE.y / rdE.y : -1.0;
  if (tRing > 0.0) {
    float r = length((roE + rdE * tRing).xz);
    if (r > uRing.x && r < uRing.y && uRing.z > 0.0) { tItem[n] = tRing; kItem[n] = 1; n++; }
  }
  for (int k = 0; k < ${MAX_MOONS}; k++) {
    if (k >= uMoonCount || n >= ${MAX_ITEMS}) break;
    if (uMoonDraw[k] < 0.5) continue;
    vec3 oc = uMoonPos[k].xyz - ro; float b = dot(oc, rd);
    float d = length(rd * b - oc);
    if (b > 0.0 && d < uMoonPos[k].w + pixelAngle() * b) { tItem[n] = b - sqrt(max(uMoonPos[k].w * uMoonPos[k].w - d * d, 0.0)); kItem[n] = 2 + k; n++; }
  }
  // a moon world that another renderer drew before this pass hides whatever stands behind it: it ends the stack at its own distance
  for (int w = 0; w < 2; w++) {
    if (w >= uWorldOccCount || n >= ${MAX_ITEMS}) break;
    vec3 oc = uWorldOcc[w].xyz - ro; float b = dot(oc, rd);
    float d = length(rd * b - oc);
    if (b > 0.0 && d < uWorldOcc[w].w) { tItem[n] = b - sqrt(max(uWorldOcc[w].w * uWorldOcc[w].w - d * d, 0.0)); kItem[n] = 100 + w; n++; }
  }
  if (n == 0) discard;
  for (int i = 1; i < ${MAX_ITEMS}; i++) {
    if (i >= n) break;
    float tv = tItem[i]; int kv = kItem[i]; int j = i - 1;
    for (int s = 0; s < ${MAX_ITEMS}; s++) { if (j < 0 || tItem[j] <= tv) break; tItem[j + 1] = tItem[j]; kItem[j + 1] = kItem[j]; j--; }
    tItem[j + 1] = tv; kItem[j + 1] = kv;
  }
  vec3 L = vec3(0.0), T = vec3(1.0);
  for (int i = 0; i < ${MAX_ITEMS}; i++) {
    if (i >= n || max(T.r, max(T.g, T.b)) < 0.002) break;
    int k = kItem[i];
    if (k == 0) {
      vec3 l, t;
      planetSegment(rd, roS, rdS, jit, l, t);
      L += T * l; T *= t;
    }
    else if (k == 1) {
      vec3 pe = roE + rdE * tItem[i];
      float r = length(pe.xz);
      vec3 rx = uWorldToEq * cameraRay(gl_FragCoord.xy + vec2(1.0, 0.0)), ry = uWorldToEq * cameraRay(gl_FragCoord.xy + vec2(0.0, 1.0));
      float fx = abs(rx.y) > 1e-6 ? abs(length((roE - rx * roE.y / rx.y).xz) - r) : 0.1;
      float fy = abs(ry.y) > 1e-6 ? abs(length((roE - ry * roE.y / ry.y).xz) - r) : 0.1;
      float fp = min(max(fx, fy) * 0.85, 0.2);
      vec3 l; float t;
      ringShade(pe, -rdE, fp, l, t);
      L += T * l; T *= t;
    }
    else if (k >= 100) break;                 // a world already in the picture, nearer than everything after it
    else if (k >= 2) {
      float cov;
      vec3 l = moonShade(k - 2, ro, rd, cov);
      L += T * l * cov; T *= 1.0 - cov;
    }
  }
  outColor = vec4(max(L, vec3(0.0)), dot(T, vec3(0.2126, 0.7152, 0.0722)));
}
`;

  // minor moons: one point each, positions and tints in a small data texture (row 0: xyz in giant radii and radius, row 1: tint)
  const PT_VS = `
#include "frame"
uniform sampler2D uPts;
uniform vec4 uPtInfo;            // x: count, y: radius of the body that hides them (giant radii), z: angle of one pixel, w: gain
uniform vec4 uPtOcc[${MAX_MOONS}];   // the moons that are spheres: centre, radius (they hide the points behind them)
uniform int uPtOccN;
out vec3 vRad;
float lambertPhase(float a) { return (sin(a) + (3.14159265 - a) * cos(a)) / 3.14159265; }
void main() {
  vec4 pr = texelFetch(uPts, ivec2(gl_VertexID, 0), 0), tc = texelFetch(uPts, ivec2(gl_VertexID, 1), 0);
  vec3 rel = pr.xyz - uCamPos;
  float z = dot(rel, uCamForward), dist = length(rel);
  vRad = vec3(0.0);
  gl_PointSize = 3.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (z <= 1e-3 || float(gl_VertexID) >= uPtInfo.x) return;
  vec2 ndc = vec2(dot(rel, uCamRight) / (z * uTanHalfFov * uAspect), dot(rel, uCamUp) / (z * uTanHalfFov)) - 2.0 * uJitter / uResolution;
  vec3 d = rel / dist;
  float b = dot(uCamPos, d), c = dot(uCamPos, uCamPos) - uPtInfo.y * uPtInfo.y, disc = b * b - c;
  if (disc > 0.0) { float t = -b - sqrt(disc); if (t > 0.0 && t < dist) return; }   // behind the giant
  for (int k = 0; k < ${MAX_MOONS}; k++) {                                              // behind a moon
    if (k >= uPtOccN) break;
    vec3 oc = uPtOcc[k].xyz - uCamPos; float bb = dot(oc, d);
    if (bb > 0.0 && bb < dist && length(d * bb - oc) < uPtOcc[k].w) return;
  }
  float along = dot(pr.xyz, uSunDir);
  if (along < 0.0 && length(pr.xyz - uSunDir * along) < 1.0) return;                  // in its shadow
  gl_Position = vec4(ndc, 0.0, 1.0);
  float alpha = acos(clamp(dot(uSunDir, -d), -1.0, 1.0));
  float pa = uPtInfo.z, ra = max(pr.w / dist, 0.35 * pa);       // a moon too small to see still reads as a faint dot, like a star
  // a Lambert sphere's disc-averaged radiance is 2/3 of the star's at full phase; the dot carries its whole flux
  vRad = tc.rgb * uSunColor * ((2.0 / 3.0) * lambertPhase(alpha) * 3.14159265 * (ra / pa) * (ra / pa)) * uPtInfo.w;
}`;
  const PT_FS = `
in vec3 vRad;
out vec4 o;
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 3.0;
  const float sg = 0.55;
  o = vec4(vRad * exp(-dot(q, q) / (2.0 * sg * sg)) / (6.2831853 * sg * sg), 1.0);
}`;

  // =========================================================================
  class GasRenderer {
    constructor(ctx, spec) {
      this.ctx = ctx;
      this.glu = ctx.glu;
      this.spec = spec;
      this.baker = new WS.gen.gas.Baker(ctx, spec, this);
      this.needsRedraw = false;
      this.version = 0;
      this.ringTex = null;
      this.programReady = false;
      this.buildProgram();
      this.buildRings();
      this.setupMoons();
    }
    get progress() { return this.programReady ? this.baker.progress : Math.min(0.05, this.baker.progress); }

    /** one program per heat model; everything else is driven by uniforms so sliders apply live */
    defines() {
      const detail = Math.max(0, Math.min(3, this.ctx.quality.cloudDetail ?? 2));
      return {
        THERMAL: String(this.spec.gas.thermal?.mode || 0),
        ATMO_STEPS: Math.max(8, Math.round((this.ctx.quality.atmoSteps || 28) * 0.45)),
        AURORA_STEPS: [14, 18, 22, 34][detail],
        DETAIL_OCTAVES: [2, 3, 3, 5][detail],
        STREAK_TAPS: [2, 2, 3, 5][detail],
      };
    }
    buildProgram() {
      const d = this.defines();
      this.defineKey = JSON.stringify(d);
      this.program = WS.core.Passes.screen(this.glu, FS, { name: 'gas-render', defines: d });
      this.programReady = false;
    }

    buildRings() {
      this.disposeRings();
      const rings = this.spec.gas.rings;
      if (!rings || !rings.enabled) return;
      const prof = WS.gen.gas.ringProfile(rings);
      const W = prof.width, L = RING_LEVELS, S = RING_SLANTS;
      const colour = new Float32Array(W * L * 4);
      const trans = new Float32Array(W * L * S);
      const prefix = (fn) => { const p = new Float64Array(W + 1); for (let i = 0; i < W; i++) p[i + 1] = p[i] + fn(i); return p; };
      const op = prof.tau.map((t) => 1 - Math.exp(-t));
      const pw = prefix((i) => op[i] + 1e-5);
      const pc = [0, 1, 2].map((k) => prefix((i) => prof.color[i * 3 + k] * (op[i] + 1e-5)));
      const pd = prefix((i) => prof.dust[i] * (op[i] + 1e-5));
      for (let l = 0; l < L; l++) {
        const w = 1 << l;
        for (let i = 0; i < W; i++) {
          const a = Math.max(0, i - (w >> 1)), b = Math.min(W, a + w);
          const den = pw[b] - pw[a];
          const o = (l * W + i) * 4;
          for (let k = 0; k < 3; k++) colour[o + k] = (pc[k][b] - pc[k][a]) / den;
          colour[o + 3] = (pd[b] - pd[a]) / den;
        }
      }
      for (let j = 0; j < S; j++) {
        const m = Math.pow(128, j / (S - 1));
        const p = prefix((i) => Math.exp(-prof.tau[i] * m));
        for (let l = 0; l < L; l++) {
          const w = 1 << l;
          for (let i = 0; i < W; i++) {
            const a = i - (w >> 1), b = a + w;
            const ca = Math.max(0, a), cb = Math.min(W, b);
            // anything beyond the profile is empty space
            trans[(l * S + j) * W + i] = (p[cb] - p[ca] + (w - (cb - ca))) / w;
          }
        }
      }
      let sum = 0, shine = [0, 0, 0];
      for (let i = 0; i < W; i++) {
        const o = op[i] * (1 - prof.dust[i] * 0.7);
        for (let k = 0; k < 3; k++) shine[k] += prof.color[i * 3 + k] * o;
        sum += 1;
      }
      shine = shine.map((v) => (v / sum) * 0.05);
      this.ringTex = {
        colour: this.glu.texture2D({ width: W, height: L, format: 'rgba16f', data: colour }),
        trans: this.glu.texture2D({ width: W, height: L * S, format: 'r16f', data: trans }),
        info: [prof.r0, prof.r1, 0, (prof.r1 - prof.r0) / W],
        shine,
      };
    }
    disposeRings() {
      if (!this.ringTex) return;
      this.ringTex.colour.dispose();
      this.ringTex.trans.dispose();
      this.ringTex = null;
    }

    /** equatorial (non-spinning) frame -> world */
    equator(sunDir) {
      const d = this.spec.display;
      if (d.tidallyLocked) return this.ctx.engine.rotationFor(this.spec, 0, sunDir);
      return M.m3.mul(M.m3.rotZ(d.axialTilt), M.m3.rotX(this.spec.gas.tiltX || 0));
    }
    rotation(time) {
      const d = this.spec.display;
      if (d.tidallyLocked) return null;
      return M.m3.mul(this.equator(), M.m3.rotY(d.spin + time * d.rotationSpeed));
    }

    /**
     * World position for the showpiece moon: beside the planet in the default view, exactly up-sun of a lit
     * point on the visible disc, so its shadow is crossing the cloud tops.
     */
    transitPosition(minOrbit) {
      const spec = this.spec, cam = spec.camera, V = M.v3;
      const view = V.fromAzEl(cam.yaw, cam.pitch);
      const sun = this.ctx.engine.sunDirection(spec);
      const forward = V.scale(view, -1);
      const right = V.normalize(V.cross(forward, [0, 1, 0]));
      const up = V.cross(right, forward);
      const D = cam.distance;
      const sr = V.dot(sun, right), su = V.dot(sun, up);
      const rng = WS.core.rng.create(spec.noiseSeed).fork('transit');
      const outer = spec.gas.rings.enabled && spec.gas.rings.style !== 'dusty' ? spec.gas.rings.outer : 1;
      const wantX = (sr >= 0 ? 1 : -1) * Math.max(1.5, Math.min(outer + 0.2, D * 0.44)) * rng.range(0.96, 1.05);
      // keep the shadow off the showpiece storm: pick the other hemisphere of the disc
      let ty = rng.range(-0.42, -0.2);
      const spot = spec.gas.storms.find((s) => s.kind === 0 || s.kind === 4 || s.kind === 5);
      if (spot) {
        const sw = M.m3.apply(this.rotation(0) || this.equator(sun), WS.gen.gas.helpers.dir(spot.lat, spot.lon));
        if (V.dot(sw, view) > 0.2 && V.dot(sw, up) < 0.05) ty = rng.range(0.2, 0.4);
      }
      let tx = -0.1 * Math.sign(sr || 1), k = 2;
      const along = Math.abs(sr) > 0.18 ? sr : (sr >= 0 ? 0.18 : -0.18);
      let target = view;
      for (let it = 0; it < 6; it++) {
        const z = Math.sqrt(Math.max(0.05, 1 - tx * tx - ty * ty));
        target = V.normalize(V.add(V.add(V.scale(view, z), V.scale(right, tx)), V.scale(up, ty)));
        const p = V.add(target, V.scale(sun, k));
        const persp = D / Math.max(0.5, D - V.dot(p, view));
        // solve k so the projected horizontal position matches, then nudge the shadow to keep the moon in frame
        k = M.clamp((wantX / persp - tx) / along, 0.9, 9);
        const my = (ty + k * su) * persp;
        if (Math.abs(my) > 0.85) ty = M.clamp(ty - (my - Math.sign(my) * 0.85) * 0.35, -0.62, 0.55);
      }
      let p = V.add(target, V.scale(sun, k));
      if (V.len(p) < minOrbit) {
        const b = V.dot(target, sun);
        p = V.add(target, V.scale(sun, -b + Math.sqrt(Math.max(0, b * b + minOrbit * minOrbit - 1))));
      }
      return p;
    }
    /** how badly a moon at this world position spoils the default framing (0 = fine) */
    framingPenalty(p, radius) {
      const cam = this.spec.camera, V = M.v3;
      const view = V.fromAzEl(cam.yaw, cam.pitch), eye = V.scale(view, cam.distance);
      const forward = V.scale(view, -1), right = V.normalize(V.cross(forward, [0, 1, 0])), up = V.cross(right, forward);
      const rel = V.sub(p, eye), depth = V.dot(rel, forward), dist = V.len(rel);
      let penalty = Math.max(0, radius / Math.max(0.05, dist) - 0.017) * 100;      // looming next to the camera
      if (depth > 0.1) {
        const t = Math.tan((cam.fov * DEG) / 2);
        const x = V.dot(rel, right) / (depth * t * 1.6), y = V.dot(rel, up) / (depth * t);
        const edge = Math.max(Math.abs(x), Math.abs(y));
        if (edge > 0.86 && edge < 1.1) penalty += 0.5;                             // cut off by the frame
        if (dist < cam.distance && Math.hypot(x * 1.6, y) * depth * t < 1.15) penalty += 0.4; // blocking the disc
      }
      return penalty;
    }
    setupMoons() {
      const g = this.spec.gas, spec = this.spec, S = SYS();
      const giantKm0 = spec.physical?.radiusKm || 70000;
      // a record of the new model is made whole here: a link or a file can carry a bare one (the spec's own finalizer is undone by explicit overrides)
      const all = g.moons?.visible === false ? [] : (g.moons?.list || []).slice(0, S.LIMITS.moons).map((m) => (S.isV2(m) ? S.normalizeMoon(m, giantKm0) : m)).filter((m) => m && m.visible !== false);
      const sun = this.ctx.engine.sunDirection(spec);
      const eq = this.equator(sun);
      const inv = M.m3.transpose(eq);
      const ringOuter = g.rings.enabled ? g.rings.outer + 0.18 : 1.6;
      const giantKm = spec.physical?.radiusKm || 70000;
      this.moonClock = g.moons?.clock ?? 1;
      this.moonSys = [g.moons?.shine ?? 1, g.moons?.eclipses === false ? 0 : 1];
      this.pointGain = S.normalizeSwarm(g.moons?.swarm).glow;
      // the largest moons are spheres; the rest of the list and the swarm are points of light
      const size = (m) => (S.isV2(m) ? S.radiusOf(m, giantKm) : m.radius ?? 0.03);
      let featured = all, rest = [];
      if (all.length > MAX_MOONS) {
        const ranked = all.slice().sort((a, b) => (b.external ? 1e9 : size(b)) - (a.external ? 1e9 : size(a)));
        const keep = new Set(ranked.slice(0, MAX_MOONS));
        featured = all.filter((m) => keep.has(m));
        rest = all.filter((m) => !keep.has(m));
      }
      this.syncWorlds(featured, all);
      this.moons = featured.map((m, i) => {
        // a moon of the new model keeps its own Kepler orbit (src/gen/system.js); `external` ones are drawn by another renderer
        if (S.isV2(m)) return { ...m, src: m, v2: true, radiusRel: S.radiusOf(m, giantKm) };
        let p, orbit = m.orbit;
        if (m.transit) {
          p = M.m3.apply(inv, this.transitPosition(Math.max(ringOuter, 1.75)));
          orbit = M.v3.len(p);
        } else {
          // keep the seeded phase unless it would spoil the opening shot, then walk along the orbit
          let best = Infinity;
          for (let k = 0; k < 16 && best > 0; k++) {
            const a = m.phase + k * 0.83;
            const q = M.v3.rotate([Math.cos(a) * m.orbit, 0, Math.sin(a) * m.orbit], [Math.cos(m.node), 0, Math.sin(m.node)], m.incl);
            const cost = this.framingPenalty(M.m3.apply(eq, q), m.radius);
            if (cost < best) { best = cost; p = q; }
          }
        }
        // orbit plane through the start position, as close to equatorial as possible
        const axis = M.v3.normalize(p);
        const n = M.v3.normalize(M.v3.sub([0, 1, 0], M.v3.scale(axis, axis[1])));
        return { ...m, src: m, p, n, orbit, rate: 0.011 * Math.pow(2.6 / orbit, 1.5) };
      });
      this.minor = [
        ...rest.filter((m) => S.isV2(m)).map((m) => ({ orbit: m.orbit, phase: m.phase, ecc: m.ecc || 0, peri: m.peri || 0, incl: m.incl || 0, node: m.node || 0, retro: !!m.retro, radius: S.radiusOf(m, giantKm), tint: m.color })),
        ...(g.moons?.visible === false ? [] : S.swarmMoons(g.moons?.swarm, giantKm).map((m) => ({ ...m, radius: m.radius }))),
      ].slice(0, MAX_POINTS);
    }
    /** the moons that are real worlds get a renderer of their own (a bake each), as many as the quality tier allows */
    syncWorlds(featured, all = featured) {
      const S = SYS(), World = WS.render.WorldMoon;
      const cap = World ? (WS.render.WORLD_CAP[this.ctx.quality.id] ?? 1) : 0;
      // the film's worlds (pinWorlds) come first and may be more than the cap, as many as fit in memory; then the first of the list, to the cap
      const pins = this.pins || [], isWorld = (m) => S.isV2(m) && m.kind === 'world' && m.world && !m.external;
      const pinned = pins.map((i) => all[i]).filter((m) => m && featured.includes(m) && isWorld(m));
      const rest = featured.filter((m) => isWorld(m) && !pinned.includes(m));
      const want = World ? [...pinned, ...rest].slice(0, Math.max(cap, pinned.length)) : [];
      const keep = new Map();
      for (const m of want) {
        const key = World.key(m, this.spec);
        const old = (this.worlds || []).find((w) => w.key === key && ![...keep.values()].includes(w));
        if (old) { old.refresh(m, this.spec); keep.set(m, old); } else keep.set(m, new World(this.ctx, this, m, this.spec));
      }
      for (const w of this.worlds || []) if (![...keep.values()].includes(w)) w.dispose();
      this.worlds = [...keep.values()];
      this.worldByRecord = keep;
    }
    /**
     * Have these moons (indices into the visible moon list, as the cinema model numbers them: `moon3` is 3) real worlds, all at once and past the usual
     * two, as many as the memory budget of the tier allows (WS.render.worldsAffordable), in the order given.  A film of a system calls this before it
     * starts, so that every moon it goes by is baked at the tier on screen and finished when the camera comes to it; [] gives the usual back.
     * Returns how many were pinned.  The worlds are built by the usual progressive bake: wait for isComplete().
     */
    pinWorlds(indices) {
      const gb = this.ctx.engine && this.ctx.engine.settings && this.ctx.engine.settings.worldMemoryGB, limit = WS.render.worldsAffordable ? WS.render.worldsAffordable(this.ctx.quality, Number.isFinite(gb) ? gb * 1e9 : undefined) : 2;
      const next = [...new Set((indices || []).filter((i) => Number.isInteger(i) && i >= 0))].slice(0, limit);
      if (JSON.stringify(next) === JSON.stringify(this.pins || [])) return next.length;
      this.pins = next;
      this.setupMoons();
      this.needsRedraw = true;
      return next.length;
    }
    moonUniforms(frame) {
      const eq = this.equator(frame.sunDir);
      const pos = new Float32Array(MAX_MOONS * 4), c1 = new Float32Array(MAX_MOONS * 4), c2 = new Float32Array(MAX_MOONS * 4), draw = new Float32Array(MAX_MOONS);
      this.moons.forEach((m, i) => {
        const p = m.v2 ? M.m3.apply(eq, SYS().orbitPosition(m, frame.time, this.moonClock)) : M.m3.apply(eq, M.v3.rotate(m.p, m.n, -frame.time * m.rate));
        pos.set([...p, m.v2 ? m.radiusRel : m.radius], i * 4);
        c1.set([...m.color, m.craters], i * 4);
        c2.set([...m.color2, m.seed], i * 4);
        const w = this.worldByRecord && this.worldByRecord.get(m.src);
        draw[i] = m.v2 && (m.external || (w && w.drawn)) ? 0 : 1;
      });
      const far = this.farWorlds || [], occ = new Float32Array(8);
      far.slice(0, 2).forEach((f, i) => occ.set([f.P[0], f.P[1], f.P[2], f.r], i * 4));
      this.frameMoons = { pos, draw, count: this.moons.length };
      return { uMoonPos: pos, uMoonCol: c1, uMoonCol2: c2, uMoonDraw: draw, uMoonCount: this.moons.length, uMoonSys: this.moonSys || [1, 1], uWorldOcc: occ, uWorldOccCount: Math.min(far.length, 2) };
    }

    uniforms() {
      const spec = this.spec, g = spec.gas, o = g.optics;
      const HR = o.rayleighHeight, HM = o.hazeHeight;
      const betaR = o.rayleighTau.map((t) => (t * o.rayleigh) / HR);
      const tauM = o.hazeTau * o.haze;
      const betaM = [tauM / HM, tauM / HM, tauM / HM];
      const tauA = o.absorb.map((a) => a * 0.45);
      const betaA = tauA.map((t) => t / HR);
      const tauZ = o.rayleighTau.map((t, i) => t * o.rayleigh + tauM + tauA[i]);
      const stretch = 1 + (g.tidalStretch || 0);
      const squeeze = 1 - (g.tidalStretch || 0) * 0.4;
      const radii = spec.display.tidallyLocked ? [stretch, (1 - g.flattening) * squeeze, squeeze] : [1, 1 - g.flattening, 1];
      const minn = o.minnaert.map((k) => 0.5 + (k - 0.5) * o.limbDarkening);
      const au = g.aurora, th = g.thermal;
      const tilt = au.tilt * DEG;
      const axis = [Math.sin(tilt) * Math.cos(au.lon), Math.cos(tilt), -Math.sin(tilt) * Math.sin(au.lon)];
      // mean albedo of the bands for planetshine
      let acc = [0, 0, 0], w = 0;
      for (const b of g.bands) {
        const k = Math.max(0, Math.sin(Math.min(90, b.b) * DEG) - Math.sin(Math.max(-90, b.a) * DEG));
        acc = [acc[0] + b.c[0] * k, acc[1] + b.c[1] * k, acc[2] + b.c[2] * k];
        w += k;
      }
      const tint = acc.map((v) => v / (w || 1));
      return {
        uSeed: spec.noiseSeed, uRadii: radii,
        uMinnaert: minn, uAbsorb: o.absorb, uTerm: o.terminator, uReliefH: 0.0017 * o.relief, uAmbient: o.ambient,
        uBetaR: betaR, uBetaM: betaM, uBetaA: betaA, uHazeAlbedo: o.hazeColor, uTauZ: tauZ,
        uAtmo: [HR, HM, 1 + 6 * Math.max(HR, HM), o.hazeG],
        uGrade: [g.render.saturation, g.render.contrast, g.render.brightness, g.render.detail],
        uFineBands: g.render.fineBands,
        uUpper: [g.clouds.height, g.clouds.upper, g.clouds.drift, 0],
        uUpperColor: g.clouds.color,
        uFlow: [0.0042 * g.animation.speed, g.animation.period, 0.45, 0],
        uThermal: [th.mode, th.intensity, th.dayT, th.nightT],
        uThermal2: [th.cloudT, th.offset, th.shift || 0, th.cloudMix ?? 0.82],
        uCloudColor: th.cloudColor, uThermalTint: th.tint,
        uAurora: [au.intensity, au.colat * DEG, au.width * DEG, au.double ? 1 : 0],
        uAuroraDay: au.day ?? 0.16,
        uAuroraAxis: axis, uAuroraColA: au.color, uAuroraColB: au.color2,
        uLightRate: g.lightning.night ? g.lightning.rate : 0, uLightColor: g.lightning.color,   // the flashes on the dark side: only when switched on
        uPlanetTint: tint,
      };
    }

    // ---- instance contract ----------------------------------------------------
    isReady() {
      if (!this.baker.previewReady) return false;
      if (!this.programReady) {
        if (!this.program.ready()) return false;
        this.program.check();
        this.programReady = true;
      }
      return true;
    }
    isComplete() { return this.baker.done && this.isReady() && (this.worlds || []).every((w) => w.isComplete()); }
    update(dt) {
      this.baker.update();
      for (const w of this.worlds || []) w.update(dt);
      if (this.baker.version !== this.version) { this.version = this.baker.version; this.needsRedraw = true; }
      if (!this.programReady && this.baker.previewReady && this.program.ready()) this.needsRedraw = true;
    }
    /** the giant, its moon worlds (each drawn by its own renderer, far to near) and its minor moons */
    render(frame) {
      if (!this.isReady()) return;
      const worlds = this.worlds || [];
      this.farWorlds = [];
      if (!worlds.length) { this.renderGiant(frame); this.renderPoints(frame); return; }
      const dg = M.v3.len(frame.camera.pos);
      const items = worlds.map((w) => ({ w, place: w.place(frame) }));
      for (const it of items) it.w.drawn = it.w.isReady() && it.place.px >= WORLD_MIN_PX;   // smaller ones the giant's own pass draws as bodies
      const drawn = items.filter((it) => it.w.drawn).sort((a, b) => b.place.dist - a.place.dist);
      const far = drawn.filter((it) => it.place.dist > dg), near = drawn.filter((it) => it.place.dist <= dg);
      // Bodies hide each other by what stands where along each pixel's ray, not only by the order the passes run in.
      //  - a world beyond the giant's centre is painted first; the giant's pass stops at it (what is behind it is not drawn)
      //  - a world on this side of the centre is painted after the giant; it leaves alone the pixels where the giant itself or one of
      //    the bodies the giant's pass drew stands in front of it
      //  - the minor moons come last and hide behind every sphere
      this.farWorlds = far.map((it) => ({ P: it.place.P, r: it.w.radiusRel }));
      for (const it of far) it.w.render(frame, it.place, null);
      this.renderGiant(frame);
      const fm = this.frameMoons, bodies = [{ c: [0, 0, 0], r: 0.985 }];
      if (fm) for (let i = 0; i < fm.count; i++) if (fm.draw[i] > 0.5) bodies.push({ c: [fm.pos[i * 4], fm.pos[i * 4 + 1], fm.pos[i * 4 + 2]], r: fm.pos[i * 4 + 3] });
      for (const it of near) it.w.render(frame, it.place, bodies);
      this.renderPoints(frame);
    }
    /** minor moons: points of light, lit by the star, hidden by the giant and by its shadow */
    renderPoints(frame) {
      const n = this.minor ? this.minor.length : 0;
      if (!n) return;
      const glu = this.glu, gl = glu.gl, S = SYS();
      if (!this.points) {
        this.points = {
          prog: WS.core.Passes.program(glu, PT_VS, PT_FS, { name: 'gas-points' }),
          tex: glu.texture2D({ width: MAX_POINTS, height: 2, format: 'rgba32f', filter: 'nearest', data: new Float32Array(MAX_POINTS * 8) }),
          data: new Float32Array(MAX_POINTS * 8),
        };
      }
      const pt = this.points;
      if (!pt.prog.ready()) return;
      const eq = this.equator(frame.sunDir), d = pt.data;
      for (let i = 0; i < n; i++) {
        const m = this.minor[i], p = M.m3.apply(eq, S.orbitPosition(m, frame.time, this.moonClock));
        d.set([p[0], p[1], p[2], m.radius], i * 4);
        d.set([m.tint[0], m.tint[1], m.tint[2], 0], MAX_POINTS * 4 + i * 4);
      }
      pt.tex.upload(d);
      glu.resetState();
      frame.bindTarget();
      glu.blend('additive');
      glu.depth(false, false);
      const fm = this.frameMoons, occ = new Float32Array(MAX_MOONS * 4);
      if (fm) for (let i = 0; i < fm.count; i++) occ.set([fm.pos[i * 4], fm.pos[i * 4 + 1], fm.pos[i * 4 + 2], fm.pos[i * 4 + 3]], i * 4);
      pt.prog.use().set(frame.uniforms).set({ uPts: pt.tex, uPtInfo: [n, 0.97, (2 * frame.camera.tanHalfFov) / frame.height, this.pointGain ?? 1], uPtOcc: occ, uPtOccN: fm ? fm.count : 0 });
      gl.bindVertexArray(glu.emptyVao);
      gl.drawArrays(gl.POINTS, 0, n);
      gl.bindVertexArray(null);
      glu.resetState();
    }
    renderGiant(frame) {
      if (!this.isReady()) return;
      const glu = this.glu;
      const tex = this.baker.textures;
      if (!tex) return;
      if (!this.cache) this.cache = this.uniforms();
      glu.resetState();
      frame.bindTarget();
      if (frame.scissor) { glu.gl.enable(glu.gl.SCISSOR_TEST); glu.gl.scissor(frame.scissor[0], frame.scissor[1], frame.scissor[2], frame.scissor[3]); }   // a body in another world's sky
      glu.blend('transmit');
      glu.depth(false, false);
      const p = this.program.use();
      p.set(frame.uniforms).set(this.cache).set({ uColor: tex.color, uAux: tex.aux, uWarp: tex.warp, uVel: tex.velocity, uTexAngle: 2 / tex.color.width });
      // rings: opacity 0 (and the placeholder textures) when this world has none
      const worldToEq = M.m3.transpose(this.equator(frame.sunDir));
      if (this.ringTex) {
        const info = this.ringTex.info.slice();
        info[2] = this.spec.gas.rings.opacity;
        p.set({ uRingColor: this.ringTex.colour, uRingTrans: this.ringTex.trans, uRing: info, uWorldToEq: worldToEq, uRingShine: this.ringTex.shine });
      } else p.set({ uRing: [1.2, 2.3, 0, 0.001], uWorldToEq: worldToEq, uRingShine: [0, 0, 0] });
      p.set(this.moonUniforms(frame));
      glu.drawFullscreen();
      glu.resetState();
    }
    cameraDefaults() { return { ...this.spec.camera, target: [0, 0, 0] }; }
    onSpecChange(spec, paths) {
      // mirrors CT.costOf in ui/controls/schema.js; a ramp recolours the baked bands (gas.ramp also covers gas.rampMix)
      const rebuild = (p) => /^(typeId|seed|noiseSeed|gas\.(flow|look|bands|storms|wakes|festoons|cirrus|flattening|tiltX|companion|hood|tail|polar|variant|hexColor|ramp))/.test(p);
      if (paths.some(rebuild)) return false;
      const old = this.spec;
      this.spec = spec;
      const d = this.defines();
      if (JSON.stringify(d) !== this.defineKey) { this.spec = old; return false; }
      this.cache = null;
      if (paths.some((p) => p.startsWith('gas.rings'))) this.buildRings();
      if (paths.some((p) => p.startsWith('gas.moons') || p.startsWith('display.axialTilt') || p.startsWith('physical.radiusKm') || p === 'physical')) this.setupMoons();
      this.needsRedraw = true;
      return true;
    }
    controls() {
      const g = this.spec.gas;
      const s = (path, label, group, min, max, step = 0.01) => ({ path, label, group, min, max, step });
      const list = [
        s('gas.optics.haze', 'Haze', 'Atmosphere', 0, 3),
        s('gas.optics.rayleigh', 'Blue scattering', 'Atmosphere', 0, 3),
        s('gas.optics.limbDarkening', 'Limb darkening', 'Atmosphere', 0.4, 1.4),
        s('gas.optics.relief', 'Cloud relief', 'Atmosphere', 0, 3, 0.05),
        s('gas.clouds.upper', 'High clouds', 'Clouds', 0, 2),
        s('gas.render.saturation', 'Saturation', 'Colour', 0, 2),
        s('gas.render.contrast', 'Contrast', 'Colour', 0.5, 1.6),
        s('gas.render.brightness', 'Brightness', 'Colour', 0.5, 1.5),
        s('gas.render.detail', 'Close-up detail', 'Clouds', 0, 2),
        s('gas.animation.speed', 'Wind speed', 'Motion', 0, 5, 0.05),
        s('display.rotationSpeed', 'Rotation', 'Motion', 0, 0.08, 0.001),
        s('display.axialTilt', 'Axial tilt', 'Motion', -1.5, 1.5),
        s('gas.flow.turbulence', 'Turbulence', 'Structure', 0, 2, 0.05),
        s('gas.flow.stormScale', 'Storm size', 'Structure', 0.4, 1.8, 0.05),
        s('gas.flow.travel', 'Wind shear', 'Structure', 0.2, 1.4, 0.02),
        s('gas.look.chroma', 'Colour variation', 'Structure', 0, 1.4, 0.02),
        s('gas.aurora.intensity', 'Aurora', 'Weather', 0, 3, 0.05),
        { path: 'gas.lightning.night', label: 'Night-side lightning', group: 'Weather', type: 'toggle' },
        s('gas.lightning.rate', 'Lightning', 'Weather', 0, 2, 0.05),
      ];
      if (g.thermal.mode) {
        list.push(s('gas.thermal.intensity', 'Thermal glow', 'Heat', 0, 3, 0.05));
        if (g.thermal.mode === 2) {
          list.push(s('gas.thermal.offset', 'Hotspot shift', 'Heat', -0.8, 1.0));
          list.push(s('gas.thermal.dayT', 'Dayside temperature (K)', 'Heat', 1200, 3200, 10));
          list.push(s('gas.thermal.cloudT', 'Cloud limit (K)', 'Heat', 900, 2400, 10));
        }
      }
      list.push({ path: 'gas.rings.enabled', label: 'Rings', group: 'Rings and moons', type: 'toggle' });
      list.push(s('gas.rings.opacity', 'Ring density', 'Rings and moons', 0, 1));
      list.push({ path: 'gas.moons.visible', label: 'Moons', group: 'Rings and moons', type: 'toggle' });
      return list;
    }
    /** cloud-top height lives in the albedo alpha; export gets it as its own map (made on first request) */
    heightMap() {
      const src = this.baker.textures?.color;
      if (!src) return null;
      if (this.heightTex && this.heightVersion === this.baker.version) return this.heightTex;
      this.heightTex?.dispose();
      const glu = this.glu, gl = glu.gl;
      const tex = glu.textureCube({ size: src.width, format: 'r16f', mipmaps: true });
      const prog = WS.core.Passes.screen(glu, `
        #include "cube"
        uniform samplerCube uSrc; uniform int uFace; uniform float uFaceSize; out vec4 o;
        void main() { o = vec4(textureLod(uSrc, cubeDir(uFace, gl_FragCoord.xy / uFaceSize), 0.0).a, 0.0, 0.0, 1.0); }`, { name: 'gas-height' });
      for (let face = 0; face < 6; face++) {
        glu.framebuffer([tex], { face });
        glu.resetState();
        prog.use().set({ uSrc: src, uFace: face, uFaceSize: src.width });
        glu.drawFullscreen();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      tex.generateMipmaps();
      this.heightTex = tex;
      this.heightVersion = this.baker.version;
      return tex;
    }
    getMaps() {
      const t = this.baker.textures;
      if (!t) return [];
      const maps = [
        { name: 'albedo', label: 'Cloud-deck albedo', texture: t.color, kind: 'color' },
        { name: 'height', label: 'Cloud-top height', texture: this.heightMap(), kind: 'height' },
        { name: 'clouds', label: 'High haze / storm / turbulence / patchiness', texture: t.aux, kind: 'data' },
        { name: 'flow', label: 'Wind velocity field', texture: t.velocity, kind: 'data' },
      ];
      if (this.ringTex) maps.push({ name: 'rings', label: 'Ring radial colour profile', texture: this.ringTex.colour, kind: 'color' });
      return maps;
    }
    dispose() {
      for (const w of this.worlds || []) w.dispose();
      this.worlds = [];
      this.points?.tex.dispose();
      this.points = null;
      this.baker.dispose();
      this.disposeRings();
      this.heightTex?.dispose();
      this.heightTex = null;
    }
  }

  WS.registerFamily('gas', { async create(ctx, spec) { return new GasRenderer(ctx, spec); } });
  WS.render.GasRenderer = GasRenderer;
})();
