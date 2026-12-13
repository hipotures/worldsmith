// Layered planetary atmosphere (after Hillaire 2020): a transmittance table, a multiple scattering table and a sky
// irradiance table per world, plus GLSL chunks to light surfaces and to ray march the air.  Reusable by any family:
//   const atm = new WS.render.terrestrial.Atmosphere(ctx, WS.render.terrestrial.resolveAtmosphere(spec.atmosphere));
//   atm.update();                                   // once programs are ready: (re)builds the tables
//   program.use().set(atm.uniforms());              // after every use()
//   shaders: #include "terra-atmo"        atmoSunT(r, muS), atmoSunTSpace(P, L), atmoCoefficients(...)
//            #include "terra-atmo-scatter" atmoMultiScatter(r, muS), atmoSkyIrradiance(r, muS)
//            #include "terra-atmo-march"  atmoMarch(ro, rd, t0, t1, sun, steps, xi, L, T), atmoTwilight(...)
//            #include "terra-atmo-limb"   atmoLimb(...): the analytic art directed limb layers (docs/FEATURES.md 6.2)
// Units: planet radius = uAtmoRg (1), lengths in planet radii.  Radiances: multiply atmoMarch's L by PI * sunColor
// (sunColor = radiance of a white Lambert surface facing the star); atmoSunT is a plain transmittance.
(function () {
  'use strict';
  const WS = window.WS;
  WS.render.terrestrial = WS.render.terrestrial || {};
  const R = WS.render.terrestrial;
  const NL = 5;

  // --------------------------------------------------------------------------------------------------------- GLSL
  WS.glsl['terra-atmo'] = `
#include "common"
#define ATMO_NL 5
uniform float uAtmoOn;                       // 0 on airless worlds (planet shadow only)
uniform float uAtmoRg, uAtmoRt, uAtmoSunRad; // ground radius, top radius, softened sun angular radius
uniform vec4 uAtmoProf[ATMO_NL];             // x: base altitude, y: 1 / scale height
uniform vec4 uAtmoRamp[ATMO_NL];             // fade in x..y, fade out z..w (altitudes)
uniform vec3 uAtmoSca[ATMO_NL], uAtmoAbs[ATMO_NL], uAtmoG1[ATMO_NL], uAtmoG2[ATMO_NL], uAtmoW[ATMO_NL];
uniform float uAtmoSim;                      // 1 only while building the multiple scattering tables
uniform int uAtmoLayers;                     // layers actually used (empty ones are packed out)
uniform sampler2D uAtmoT;
uniform float uAtmoRed;                      // exponent on the low sun's transmittance: > 1 deepens golds and reds (1 = physical)
uniform float uAtmoGold;                     // golden hour: extra low sunlight just above the terminator (0 = physical)

float atmoDensity(int i, float h) {
  vec4 f = uAtmoRamp[i];
  return exp(-max(h - uAtmoProf[i].x, 0.0) * uAtmoProf[i].y)
       * clamp((h - f.x) / (f.y - f.x), 0.0, 1.0) * clamp((f.w - h) / (f.w - f.z), 0.0, 1.0);
}
vec3 atmoHG(float c, vec3 g) { vec3 k = 1.0 + g * g - 2.0 * g * c; return (1.0 - g * g) / (4.0 * PI * k * sqrt(max(k, vec3(1e-6)))); }
// layer 0 is molecular (Rayleigh); layers 1.. are aerosols with a two lobe Henyey-Greenstein phase function
void atmoPhases(float c, out vec3 ph[ATMO_NL]) {
  ph[0] = vec3(3.0 / (16.0 * PI) * (1.0 + c * c));
  for (int i = 1; i < ATMO_NL; i++) ph[i] = i < uAtmoLayers ? mix(atmoHG(c, uAtmoG2[i]), atmoHG(c, uAtmoG1[i]), uAtmoW[i]) : vec3(0.0);
}
void atmoCoefficients(float h, vec3 ph[ATMO_NL], out vec3 sca, out vec3 ext, out vec3 scaPh) {
  sca = vec3(0.0); ext = vec3(0.0); scaPh = vec3(0.0);
  for (int i = 0; i < uAtmoLayers; i++) {
    float d = atmoDensity(i, h);
    if (d <= 0.0) continue;
    vec3 g = i == 0 ? vec3(0.0) : mix(uAtmoG2[i], uAtmoG1[i], uAtmoW[i]);
    vec3 s = d * uAtmoSca[i] * (1.0 - uAtmoSim * g);   // similarity scaling for the multiple scattering tables
    sca += s; ext += s + d * uAtmoAbs[i]; scaPh += s * ph[i];
  }
}
float atmoUnitToUv(float x, float n) { return 0.5 / n + x * (1.0 - 1.0 / n); }
float atmoUvToUnit(float u, float n) { return (u - 0.5 / n) / (1.0 - 1.0 / n); }
float atmoDistTop(float r, float mu) { return max(-r * mu + sqrt(max((uAtmoRt - r) * (uAtmoRt + r) + r * r * mu * mu, 0.0)), 0.0); }
vec2 atmoTUv(float r, float mu) {            // Bruneton's parameterisation
  float H = sqrt((uAtmoRt - uAtmoRg) * (uAtmoRt + uAtmoRg)), rho = sqrt(max((r - uAtmoRg) * (r + uAtmoRg), 0.0));
  float dMin = uAtmoRt - r, dMax = rho + H;
  return vec2(atmoUnitToUv((atmoDistTop(r, mu) - dMin) / max(dMax - dMin, 1e-6), 256.0), atmoUnitToUv(rho / H, 64.0));
}
// transmittance toward the star from radius r (cosine muS to the local vertical), soft planet shadow included
vec3 atmoSunT(float r, float muS) {
  float sh = min(uAtmoRg / max(r, uAtmoRg), 1.0), ch = -sqrt(max(1.0 - sh * sh, 0.0));
  float vis = smoothstep(-sh * uAtmoSunRad, sh * uAtmoSunRad, muS - ch);
  if (vis <= 0.0) return vec3(0.0);
  if (uAtmoOn < 0.5 || r >= uAtmoRt) return vec3(vis);
  vec3 T = textureLod(uAtmoT, atmoTUv(max(r, uAtmoRg + 1e-6), max(muS, ch)), 0.0).rgb;
  float k = mix(uAtmoRed, 1.0, smoothstep(0.02, 0.4, muS));
  float gh = (muS - 0.11) / 0.1;
  return pow(max(T, vec3(1e-7)), vec3(max(k, 0.05))) * vis * (1.0 + uAtmoGold * exp(-gh * gh));
}
// daylight white balance of a camera in orbit: high-sun light on surfaces and clouds reads neutral white, while the
// low sun near the terminator keeps its full orange and red
vec3 atmoDaylight(vec3 T, float muS) {
  float l = dot(T, vec3(0.2126, 0.7152, 0.0722));
  return mix(T, vec3(l), 0.7 * smoothstep(0.1, 0.55, muS));
}
// the same for any point in space (ring particles, moons): the ray may cross the atmosphere or hit the planet
vec3 atmoSunTSpace(vec3 P, vec3 L) {
  float r = length(P);
  if (r <= uAtmoRt) return atmoSunT(r, dot(P, L) / r);
  float b = dot(P, L);
  if (b >= 0.0) return vec3(1.0);
  float d = length(P - L * b);
  float pen = -b * uAtmoSunRad + 0.002;
  float vis = smoothstep(-pen, pen, d - uAtmoRg);
  if (uAtmoOn < 0.5 || d >= uAtmoRt || vis <= 0.0) return vec3(vis);
  vec3 halfT = textureLod(uAtmoT, atmoTUv(max(d, uAtmoRg + 1e-6), 0.0), 0.0).rgb;
  return halfT * halfT * vis;
}
`;

  WS.glsl['terra-atmo-scatter'] = `
#include "terra-atmo"
uniform sampler2D uAtmoMS, uAtmoSky;
uniform vec3 uAtmoBlue;                      // blue hour: extra twilight skylight, radiance for unit sun irradiance
uniform float uAtmoDusk;                     // golden to red skylight along the terminator (lights ground and clouds)
float atmoBlueBand(float muS) { float x = (muS + 0.065) / 0.11; return exp(-x * x); }
vec3 atmoMultiScatter(float r, float muS) {
  vec2 uv = vec2(atmoUnitToUv(0.5 * muS + 0.5, 32.0), atmoUnitToUv(saturate((r - uAtmoRg) / (uAtmoRt - uAtmoRg)), 32.0));
  return textureLod(uAtmoMS, uv, 0.0).rgb;
}
// irradiance of the sky on a horizontal surface for unit sun irradiance (surface radiance = albedo * E * sunColor)
vec3 atmoSkyIrradiance(float r, float muS) {
  if (uAtmoOn < 0.5) return vec3(0.0);
  vec2 uv = vec2(atmoUnitToUv(0.5 * muS + 0.5, 64.0), atmoUnitToUv(saturate((r - uAtmoRg) / (uAtmoRt - uAtmoRg)), 16.0));
  vec3 E = textureLod(uAtmoSky, uv, 0.0).rgb + uAtmoBlue * atmoBlueBand(muS);
  float x = (muS - 0.045) / 0.095;
  if (uAtmoDusk > 0.0 && x * x < 9.0) E += atmoSunT(uAtmoRg + (uAtmoRt - uAtmoRg) * 0.07, muS) * (uAtmoDusk * exp(-x * x));
  return E;
}
`;

  WS.glsl['terra-atmo-march'] = `
#include "terra-atmo-scatter"
uniform float uAtmoTwiGlow;                  // extra in-scattered light around the terminator (0 = physical)
uniform vec4 uAtmoWarm;                      // rgb: sunset hue of the air (luminance 1), a: how far twilight air takes it
// art directed twilight on top of the physical source term S (sca = local scattering coefficient)
vec3 atmoTwilight(float muS, vec3 sca, vec3 S) {
  float x = (muS - 0.035) / 0.15, w = (muS - 0.075) / 0.095;
  // golden to red just above the terminator (blue on worlds with blue sunsets), blue hour just below it
  S = mix(S, dot(S, vec3(0.2126, 0.7152, 0.0722)) * uAtmoWarm.rgb, uAtmoWarm.a * exp(-w * w));
  return S * (1.0 + uAtmoTwiGlow * exp(-x * x)) + sca * uAtmoBlue * (2.4 * atmoBlueBand(muS));
}
// sample intervals clustered around the point of closest approach, where the air is densest
void atmoInterval(int i, int n, int na, float tc, float la, float lb, out float e0, out float e1) {
  if (i < na) {
    float k = float(na), a = 1.0 - float(i) / k, b = max(1.0 - float(i + 1) / k, 0.0);
    e0 = tc - la * a * sqrt(a); e1 = tc - la * b * sqrt(b);
  } else {
    float k = float(n - na), a = float(i - na) / k, b = float(i - na + 1) / k;
    e0 = tc + lb * a * sqrt(a); e1 = tc + lb * b * sqrt(b);
  }
}
int atmoSplit(int n, float la, float lb) {
  int na = int(float(n) * la / max(la + lb, 1e-6) + 0.5);
  return clamp(na, la > 1e-6 ? 1 : 0, lb > 1e-6 ? n - 1 : n);
}
// plain march of ro + rd * [t0, t1] (planet at the origin); L in units of the sun irradiance
void atmoMarch(vec3 ro, vec3 rd, float t0, float t1, vec3 sun, int n, float xi, out vec3 L, out vec3 T) {
  L = vec3(0.0); T = vec3(1.0);
  if (t1 <= t0) return;
  float tc = clamp(-dot(ro, rd), t0, t1), la = tc - t0, lb = t1 - tc;
  int na = atmoSplit(n, la, lb);
  vec3 ph[ATMO_NL]; atmoPhases(dot(rd, sun), ph);
  for (int i = 0; i < n; i++) {
    float e0, e1; atmoInterval(i, n, na, tc, la, lb, e0, e1);
    float dt = e1 - e0;
    vec3 p = ro + rd * (e0 + xi * dt); float r = length(p), muS = dot(p, sun) / r;
    vec3 sca, ext, scaPh; atmoCoefficients(r - uAtmoRg, ph, sca, ext, scaPh);
    vec3 S = atmoTwilight(muS, sca, scaPh * atmoSunT(r, muS) + sca * atmoMultiScatter(r, muS));
    vec3 st = exp(-ext * dt);
    L += T * S * (1.0 - st) / max(ext, vec3(1e-6));
    T *= st;
  }
}
`;

  // Art directed limb layers, evaluated analytically from the height of the view ray's closest approach (smooth by
  // construction: no sample noise or banding at any thickness): soft outer glow, veil over the edge of the disc,
  // detached haze strata, the layered ring of a backlit planet and the airglow shells.
  WS.glsl['terra-atmo-limb'] = `
#include "terra-atmo-march"
uniform vec4 uLimbGlow;                      // rgb colour * strength, a: e-folding height of the soft outer glow
uniform vec4 uLimbVeil;                      // rgb colour, a: strength of the veil over the edge of the disc
uniform float uLimbReach;                    // height above the ground where every limb layer has faded out
uniform vec4 uStrata;                        // strength, altitude of the lowest layer, spacing, count
uniform vec4 uStrataColor;                   // rgb, a: half width of a layer
uniform vec4 uBackRing;                      // strength, wrap (share left on the side away from the sun), width, unused
uniform vec3 uBackLow, uBackMid, uBackHigh;  // ring colours from the horizon upward
uniform vec4 uAirglowA, uAirglowB;           // rgb radiance per unit length, a: altitude
uniform vec2 uAirglowW;                      // half widths of the two shells

// path length through a gaussian shell (altitude alt, width w) for a ray passing at height h above the ground, relative
// to the length of a ray touching the shell: the integral of exp(-(x + u^2)^2) over u >= 0, fitted
float atmoShellShape(float x) {
  if (x >= 0.0) return 0.9064 * exp(-x * x) / sqrt(1.0 + 2.09 * x);
  float t = -x;
  return 0.886 / sqrt(t + 0.956) + 0.722 * t / (1.0 + 1.04 * t * t * t);
}
struct AtmoLimb {
  vec3 glow;      // radiance added in front of everything (already multiplied by the sun colour)
  vec3 veil;      // radiance of the veil
  float veilK;    // share of what lies behind that the veil hides
  float muV;      // cosine of the view angle on the globe, 0 at and beyond the limb
  vec4 tint;      // rgb: hue the air beyond the limb takes on when seen against the light, a: how strongly
  float back;     // 0..1: how far the planet is seen against the light, near and beyond the limb
};
// airglow radiance (independent of the star's light) of a ray passing at height h, impact parameter b
vec3 atmoAirglow(float h, float b, float muS, float share) {
  if (dot(uAirglowA.rgb + uAirglowB.rgb, vec3(1.0)) <= 0.0) return vec3(0.0);
  vec3 g = uAirglowA.rgb * (2.0 * sqrt(2.0 * b * uAirglowW.x) * atmoShellShape((h - uAirglowA.a) / uAirglowW.x))
         + uAirglowB.rgb * (2.0 * sqrt(2.0 * b * uAirglowW.y) * atmoShellShape((h - uAirglowB.a) / uAirglowW.y));
  return g * (share * mix(1.0, 0.12, smoothstep(-0.12, 0.22, muS)));
}
// ro, rd in planet radii around the planet centre; ground: the ray ends on the surface
AtmoLimb atmoLimb(vec3 ro, vec3 rd, vec3 sun, bool ground, vec3 sunColor);
// the backlit hue applied to marched air: luminance mostly kept, a little dimmed so the colour survives tonemapping
vec3 atmoLimbTint(vec3 L, vec4 tint) { return mix(L, dot(L, vec3(0.2126, 0.7152, 0.0722)) * tint.rgb * 0.6, tint.a); }
// soft highlight shoulder for a backlit crescent: above the knee the luminance approaches a ceiling the tonemapper still
// shows in colour (hue kept, nothing below the knee changes), so the brightest arc never burns out to flat white
vec3 atmoShoulder(vec3 L, float k) {
  float Y = dot(L, vec3(0.2126, 0.7152, 0.0722));
  const float KNEE = 0.22, ROOM = 0.5;
  if (k <= 0.0 || Y <= KNEE) return L;
  float x = (Y - KNEE) / ROOM;
  float Yn = mix(Y, KNEE + ROOM * x / (1.0 + x), k);
  // the compressed light also gains colour, which the highlight end of the tonemapper would otherwise bleach
  return max(mix(vec3(Yn), L * (Yn / Y), 1.0 + 0.9 * (1.0 - Yn / Y)), vec3(0.0));
}
AtmoLimb atmoLimb(vec3 ro, vec3 rd, vec3 sun, bool ground, vec3 sunColor) {
  AtmoLimb res = AtmoLimb(vec3(0.0), vec3(0.0), 0.0, 0.0, vec4(1.0, 1.0, 1.0, 0.0), 0.0);
  float tc = -dot(ro, rd);
  if (uAtmoOn < 0.5 || tc <= 0.0) { if (ground) res.muV = 1.0; return res; }
  vec3 P = ro + rd * tc;
  float b = length(P), h = b - uAtmoRg;
  if (h > uLimbReach) return res;
  vec3 n = P / max(b, 1e-5);
  float muV = sqrt(max(1.0 - b * b / (uAtmoRg * uAtmoRg), 0.0));
  res.muV = ground ? muV : 0.0;
  float fade = 1.0 - smoothstep(uLimbReach * 0.55, uLimbReach, h);
  // the lit point: on the disc the surface the ray meets, outside it the tangent point (averaged along the ray, which
  // softens the terminator the way the long grazing path does)
  vec3 q = h < 0.0 ? normalize(P - rd * (muV * uAtmoRg)) : n;
  if (ground && muV >= 0.8) {                              // the middle of the disc only carries airglow
    res.glow = atmoAirglow(h, b, dot(q, sun), 0.5);
    return res;
  }
  float spread = h < 0.0 ? 0.03 : sqrt(2.0 * b * uLimbGlow.a * 1.5);
  vec3 lit = vec3(0.0);
  float muSm = 0.0;
  for (int k = -1; k <= 1; k++) {
    vec3 qk = normalize(q + rd * (float(k) * spread));
    float muS = dot(qk, sun);
    lit += atmoSunT(uAtmoRg + max(h, 0.0) + uLimbGlow.a * 0.7, muS) * smoothstep(-0.2, 0.22, muS);
    muSm += muS;
  }
  lit /= 3.0; muSm /= 3.0;
  float cs = dot(rd, sun);
  float fwd = max(cs, 0.0); fwd *= fwd; fwd *= fwd;
  float edge = pow(saturate(1.0 - res.muV * 1.25), 2.5);  // 1 at and beyond the limb, 0 over the middle of the disc
  // soft outer glow: a steep body and a long faint tail, feathering a little way into the disc
  float W = max(uLimbGlow.a, 1e-4), up = max(h, 0.0);
  float body = h < 0.0 ? edge * edge : 0.7 * exp(-up / W) + 0.3 * exp(-up / (W * 2.8));
  res.glow = uLimbGlow.rgb * lit * (body * (0.14 + 0.2 * fwd) * fade);
  // veil: upper haze in front of the edge of the disc, giving depth toward the limb
  if (uLimbVeil.a > 0.0) {
    float v = h < 0.0 ? edge : exp(-up / (W * 0.8)) * fade;
    float day = smoothstep(-0.1, 0.45, muSm);
    res.veil = uLimbVeil.rgb * lit * (v * uLimbVeil.a * day * 0.2);
    res.veilK = ground ? v * saturate(uLimbVeil.a * 0.45) * smoothstep(-0.15, 0.3, muSm) : 0.0;
  }
  // detached haze strata
  float strata = 0.0;
  if (uStrata.x > 0.0) {
    float az = dot(n, vec3(3.1, 4.7, -2.3));
    for (int k = 0; k < int(uStrata.w + 0.5); k++) {
      float fk = float(k), w = uStrataColor.a * (1.0 + 0.25 * fk);
      float alt = uStrata.y + uStrata.z * fk * (1.0 + 0.08 * fk) + uStrata.z * 0.12 * sin(az * (1.0 + 0.35 * fk) + fk * 2.4);
      float s = atmoShellShape((h - alt) / w);
      s *= s;                                              // sharper than a glowing shell: reads as a thin sheet
      strata += s * (1.0 - 0.72 * fk / max(uStrata.w, 1.0)) * (0.85 + 0.15 * sin(az * 2.3 - fk * 1.7));
    }
    strata *= uStrata.x * (ground ? 0.5 : 1.0) * exp(min(h, 0.0) / 0.012) * fade;
    res.glow += uStrataColor.rgb * lit * strata * (0.11 + 0.35 * fwd);
  }
  // backlit: light refracted and forward scattered all the way round the planet, layered from red to the air's colour
  if (uBackRing.x > 0.0) {
    vec3 axis = -normalize(ro);
    float c = dot(axis, sun);
    float back = smoothstep(0.35, 0.98, c);
    if (back > 0.0) {
      res.back = back * (1.0 - smoothstep(0.15, 0.55, res.muV));
      vec3 sp = sun - axis * c, np = n - axis * dot(n, axis);
      float s = dot(np, sp) / max(length(np) * length(sp), 1e-5) * smoothstep(0.02, 0.3, length(sp));
      float side = 0.5 + 0.5 * s;
      float around = mix(uBackRing.y, 1.0, side * side * side);
      float u = h / max(uBackRing.z, 1e-4);
      float a = (u - 0.22) / 0.38, m = (u - 0.9) / 0.55, o = max(u - 1.7, 0.0);
      vec3 col = uBackLow * (0.8 * exp(-a * a)) + uBackMid * exp(-m * m)
               + uBackHigh * (0.62 * exp(-o / 1.25) * smoothstep(0.7, 1.9, u));
      // a crisp inner edge against the dark globe, bleeding very slightly over it
      float above = ground ? exp(min(h, 0.0) / (uBackRing.z * 0.25)) * 0.35 : smoothstep(-0.0015, 0.0015, h);
      col *= above * fade;
      col += uStrataColor.rgb * strata * 0.5;
      // dimmer on the far side and where the light there has to cross the whole night limb
      float tint = (1.0 - side) * (1.0 - side);
      col *= mix(vec3(1.0), uBackLow * 0.5 + uBackHigh * 0.5, tint * 0.5);
      // the physical air takes the same layering, so the bright side does not burn out to white
      if (!ground) {
        vec3 band = mix(uBackLow, uBackMid, smoothstep(0.1, 0.8, u));
        band = mix(band, uBackHigh, smoothstep(0.9, 1.9, u));
        res.tint = vec4(band / max(dot(band, vec3(0.2126, 0.7152, 0.0722)), 0.36), back * min(uBackRing.x, 1.0) * 0.9);
      }
      res.glow += col * (uBackRing.x * back * back * around * 0.55);
    }
  }
  // airglow: thin emitting shells, strongest where the line of sight runs along them
  res.glow = res.glow * sunColor + atmoAirglow(h, b, muSm, (ground ? 0.5 : 1.0) * fade);
  res.veil *= sunColor;
  return res;
}
`;

  const LUT_T = `
#include "terra-atmo"
out vec4 o;
void main() {
  vec2 x = vec2(atmoUvToUnit(gl_FragCoord.x / 256.0, 256.0), atmoUvToUnit(gl_FragCoord.y / 64.0, 64.0));
  float H = sqrt((uAtmoRt - uAtmoRg) * (uAtmoRt + uAtmoRg)), rho = H * x.y, r = sqrt(rho * rho + uAtmoRg * uAtmoRg);
  float dMin = uAtmoRt - r, d = dMin + x.x * (rho + H - dMin);
  float mu = d <= 0.0 ? 1.0 : clamp((H * H - rho * rho - d * d) / (2.0 * r * d), -1.0, 1.0);
  vec3 ph[ATMO_NL]; atmoPhases(0.0, ph);
  vec3 tau = vec3(0.0), sca, ext, sp;
  // squared spacing from the dense end of the path
  float prev = 0.0;
  for (int i = 1; i <= 64; i++) {
    float f = float(i) / 64.0, t = d * f, dt = t - prev, tm = prev + 0.5 * dt; prev = t;
    atmoCoefficients(sqrt(tm * tm + 2.0 * r * mu * tm + r * r) - uAtmoRg, ph, sca, ext, sp);
    tau += ext * dt;
  }
  o = vec4(exp(-tau), 1.0);
}`;

  const LUT_MS = `
#include "terra-atmo"
#include "intersect"
uniform vec3 uGroundAlbedo;
out vec4 o;
void main() {
  float muS = atmoUvToUnit(gl_FragCoord.x / 32.0, 32.0) * 2.0 - 1.0;
  float r = clamp(uAtmoRg + atmoUvToUnit(gl_FragCoord.y / 32.0, 32.0) * (uAtmoRt - uAtmoRg), uAtmoRg + 2e-4, uAtmoRt - 2e-4);
  vec3 p0 = vec3(0.0, r, 0.0), s = vec3(sqrt(max(1.0 - muS * muS, 0.0)), muS, 0.0);
  vec3 L2 = vec3(0.0), F = vec3(0.0), ph[ATMO_NL]; atmoPhases(0.0, ph);
  for (int j = 0; j < 64; j++) {              // Fibonacci sphere
    float z = 1.0 - (2.0 * float(j) + 1.0) / 64.0, a = float(j) * 2.39996323, q = sqrt(max(1.0 - z * z, 0.0));
    vec3 w = vec3(q * cos(a), z, q * sin(a));
    vec2 g = raySphere(p0, w, uAtmoRg);
    bool hit = g.y >= g.x && g.x > 0.0;
    float len = hit ? g.x : raySphere(p0, w, uAtmoRt).y;
    vec3 T = vec3(1.0), sca, ext, sp;
    float prev = 0.0;
    for (int i = 1; i <= 24; i++) {
      float f = float(i) / 24.0, t = len * f * f, dt = t - prev;
      vec3 p = p0 + w * (prev + 0.5 * dt); prev = t; float rp = length(p);
      atmoCoefficients(rp - uAtmoRg, ph, sca, ext, sp);
      vec3 st = exp(-ext * dt), k = T * (1.0 - st) / max(ext, vec3(1e-6));
      L2 += k * sca * atmoSunT(rp, dot(p, s) / rp) / (4.0 * PI);
      F += k * sca;
      T *= st;
    }
    if (hit) {
      vec3 n = normalize(p0 + w * len); float m = dot(n, s);
      L2 += T * uGroundAlbedo / PI * atmoSunT(uAtmoRg + 1e-5, m) * max(m, 0.0);
    }
  }
  vec3 f = min(F / 64.0, vec3(0.97));
  o = vec4((L2 / 64.0) / (1.0 - f), 1.0);
}`;

  const LUT_SKY = `
#include "terra-atmo-march"
#include "intersect"
out vec4 o;
void main() {
  float muS = atmoUvToUnit(gl_FragCoord.x / 64.0, 64.0) * 2.0 - 1.0;
  float r = clamp(uAtmoRg + atmoUvToUnit(gl_FragCoord.y / 16.0, 16.0) * (uAtmoRt - uAtmoRg), uAtmoRg + 2e-4, uAtmoRt - 2e-4);
  vec3 p0 = vec3(0.0, r, 0.0), s = vec3(sqrt(max(1.0 - muS * muS, 0.0)), muS, 0.0);
  vec3 E = vec3(0.0);
  for (int j = 0; j < 48; j++) {              // cosine weighted upper hemisphere
    float u = (float(j) + 0.5) / 48.0, a = float(j) * 2.39996323, q = sqrt(u);
    vec3 w = vec3(q * cos(a), sqrt(1.0 - u), q * sin(a));
    vec3 L, T; atmoMarch(p0, w, 0.0, raySphere(p0, w, uAtmoRt).y, s, 20, 0.5, L, T);
    E += L;
  }
  o = vec4(E / 48.0 * PI, 1.0);
}`;

  const SHELL = `
#include "frame"
#include "intersect"
#include "terra-atmo-limb"
#include "dither"
uniform vec3 uShellCenter;
uniform float uShellScale;
uniform int uShellSteps;
out vec4 o;
void main() {
  vec3 ro = (uCamPos - uShellCenter) / uShellScale, rd = cameraRay(gl_FragCoord.xy);
  vec2 a = raySphere(ro, rd, max(uAtmoRt, uAtmoRg + uLimbReach));
  if (a.y < a.x || a.y <= 0.0 || uAtmoOn < 0.5) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  a = raySphere(ro, rd, uAtmoRt);
  if (a.y < a.x) a = vec2(0.0);
  float t0 = max(a.x, 0.0), t1 = a.y;
  vec2 g = raySphere(ro, rd, uAtmoRg);
  if (g.y >= g.x && g.x > 0.0) t1 = min(t1, g.x);
  vec3 L, T;
  atmoMarch(ro, rd, t0, t1, uSunDir, uShellSteps, fract(ign(gl_FragCoord.xy) + float(uAccum) * 0.618034), L, T);
  AtmoLimb lb = atmoLimb(ro, rd, uSunDir, g.y >= g.x && g.x > 0.0, uSunColor);
  o = vec4(atmoShoulder(atmoLimbTint(L * PI * uSunColor, lb.tint) * (1.0 - lb.veilK) + lb.veil + lb.glow, lb.back), dot(T, vec3(0.3333)) * (1.0 - lb.veilK));
}`;

  // --------------------------------------------------------------------------------------------------------- layers
  const OPEN = [-10, -9, 1e4, 2e4];
  const density = (L, h) => {
    const clamp01 = (x) => Math.min(1, Math.max(0, x));
    const f = L.ramp;
    return Math.exp(-Math.max(h - L.h0, 0) * L.invH) * clamp01((h - f[0]) / (f[1] - f[0])) * clamp01((f[3] - h) / (f[3] - f[2]));
  };
  /** turns resolved parameters into the five shader layers (coefficients normalised to the zenith optical depths) */
  function buildLayers(p) {
    const H = p.height;
    const tent = (alt, width) => {
      const a = Math.min(Math.max(alt, 0), H * 0.98), w = Math.max(width, H * 0.02);
      return { h0: 0, invH: 0, ramp: [a - w, a, a, Math.min(a + w, H)] };
    };
    const hz = p.haze;
    const base = Math.max(0, hz.base || 0), top = Math.min(H, Math.max(base + 0.004, hz.top || H * 0.7));
    const layers = [
      { h0: 0, invH: 1 / p.rayleigh.H, ramp: [...OPEN], tau: p.rayleigh.tau, albedo: [1, 1, 1], g: [0, 0, 0], gBack: [0, 0, 0], w: [1, 1, 1] },
      { h0: 0, invH: 1 / p.aerosol.H, ramp: [...OPEN], tau: p.aerosol.tau, albedo: p.aerosol.albedo, g: p.aerosol.g, gBack: p.aerosol.gBack, w: p.aerosol.forward },
      { ...tent(p.absorption.alt, p.absorption.width), tau: p.absorption.tau, albedo: [0, 0, 0], g: [0, 0, 0], gBack: [0, 0, 0], w: [1, 1, 1] },
      {
        h0: base, invH: 1 / Math.max(0.001, hz.H || 0.02),
        ramp: [base > 0 ? base - base * 0.6 : -10, base > 0 ? base + (top - base) * 0.08 : -9, top - (top - base) * 0.35, top],
        tau: hz.tau, albedo: hz.albedo, g: hz.g, gBack: hz.g.map((g) => -0.3 * g), w: [0.9, 0.9, 0.9],
      },
      { ...tent(p.detached.alt, p.detached.width), tau: p.detached.tau, albedo: p.detached.albedo, g: p.detached.g, gBack: p.detached.g.map((g) => -0.35 * g), w: [0.85, 0.85, 0.85] },
    ];
    // Rayleigh stays first (its phase function differs); empty layers are dropped to save work in the march
    const used = layers.filter((L, i) => i === 0 || L.tau[0] + L.tau[1] + L.tau[2] > 1e-6);
    const prof = new Float32Array(NL * 4), ramp = new Float32Array(NL * 4);
    const sca = new Float32Array(NL * 3), abs = new Float32Array(NL * 3), g1 = new Float32Array(NL * 3), g2 = new Float32Array(NL * 3), w = new Float32Array(NL * 3);
    for (let i = used.length; i < NL; i++) ramp.set(OPEN, i * 4);
    used.forEach((L, i) => {
      let integral = 0;
      const n = 600;
      for (let k = 0; k < n; k++) integral += density(L, ((k + 0.5) / n) * H) * (H / n);
      prof.set([L.h0, L.invH, 0, 0], i * 4);
      ramp.set(L.ramp, i * 4);
      for (let c = 0; c < 3; c++) {
        const ext = integral > 1e-7 ? L.tau[c] / integral : 0;
        sca[i * 3 + c] = ext * L.albedo[c];
        abs[i * 3 + c] = ext * (1 - L.albedo[c]);
        g1[i * 3 + c] = Math.max(-0.95, Math.min(0.95, L.g[c]));
        g2[i * 3 + c] = Math.max(-0.95, Math.min(0.95, L.gBack[c]));
        w[i * 3 + c] = L.w[c];
      }
    });
    return { prof, ramp, sca, abs, g1, g2, w, count: used.length };
  }

  // ------------------------------------------------------------------------------------------------- art direction
  /** height above the ground where every analytic limb layer has faded to nothing */
  function limbReach(p) {
    const l = p.limb, s = p.strata, g = p.airglow;
    return Math.min(0.5, Math.max(
      l.glow > 0 || l.veil > 0 ? l.width * 9 : 0,
      s.strength > 0 ? s.altitude + s.spacing * s.count * 1.4 + s.width * 8 : 0,
      p.backlight.ring > 0 ? p.backlight.width * 8 : 0,
      g.strength > 0 ? Math.max(g.alt + g.width * 5, g.alt2 + g.width2 * 5) : 0,
      0.02));
  }
  /** resolved limb, strata, twilight, backlight and airglow parameters -> uniforms */
  function artUniforms(p) {
    const l = p.limb, s = p.strata, t = p.twilight, b = p.backlight, g = p.airglow;
    const on = p.enabled ? 1 : 0;
    const times = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
    // airglow radiance per unit length; wider shells emit less per length so the limb brightness stays put
    const air = (color, strength, width) => times(color, on * strength * 0.075 * Math.sqrt(0.0028 / Math.max(width, 0.0008)));
    const warmLum = Math.max(0.3, b.low[0] * 0.2126 + b.low[1] * 0.7152 + b.low[2] * 0.0722);
    return {
      uAtmoWarm: [...times(b.low, 1 / warmLum), on * Math.min(0.8, t.golden * 0.45)],
      uAtmoRed: t.reddening, uAtmoGold: on * t.golden, uAtmoTwiGlow: t.glow * 0.7, uAtmoBlue: times(t.blueColor, on * t.blueHour * 0.0062), uAtmoDusk: on * t.glow * 0.1,
      uLimbGlow: [...times(l.color, on * l.glow), l.width],
      uLimbVeil: [...l.veilColor, on * l.veil],
      uLimbReach: limbReach(p),
      uStrata: [on * s.strength, s.altitude, s.spacing, s.count],
      uStrataColor: [...s.color, s.width],
      uBackRing: [on * b.ring, b.wrap, b.width, 0],
      uBackLow: b.low, uBackMid: b.mid, uBackHigh: b.high,
      uAirglowA: [...air(g.color, g.strength, g.width), g.alt],
      uAirglowB: [...air(g.color2, g.strength2, g.width2), g.alt2],
      uAirglowW: [g.width, g.width2],
    };
  }

  // ---------------------------------------------------------------------------------------------------------- class
  class Atmosphere {
    constructor(ctx, params) {
      this.ctx = ctx;
      const glu = ctx.glu;
      this.programs = {
        t: WS.core.Passes.screen(glu, LUT_T, { name: 'terra-atmo-transmittance' }),
        ms: WS.core.Passes.screen(glu, LUT_MS, { name: 'terra-atmo-multiscatter' }),
        sky: WS.core.Passes.screen(glu, LUT_SKY, { name: 'terra-atmo-irradiance' }),
      };
      const lut = (w, h) => glu.texture2D({ width: w, height: h, format: 'rgba16f' });
      this.textures = { t: lut(256, 64), ts: lut(256, 64), ms: lut(32, 32), sky: lut(64, 16) };
      this.sunRadius = 0.016;      // art directed softness of the terminator
      this.key = '';
      this.dirty = true;
      this.version = 0;
      this.setParams(params || R.resolveAtmosphere({}));
    }
    /** resolved parameters (see WS.render.terrestrial.resolveAtmosphere); returns true when the tables must be rebuilt */
    setParams(params) {
      const key = JSON.stringify(params);
      if (key === this.key) return false;
      this.key = key;
      this.params = params;
      this.layers = buildLayers(params);
      this.dirty = true;
      return true;
    }
    get enabled() { return this.params.enabled; }
    get topRadius() { return 1 + this.params.height; }
    /** radius out to which the shell or any art directed limb layer is visible (bounds for scissors and early outs) */
    get outerRadius() { return this.enabled ? 1 + Math.max(this.params.height, limbReach(this.params)) : 1; }
    /** every LUT program compiled */
    programsReady() { return Object.values(this.programs).every((p) => p.ready()); }
    ready() { return !this.dirty && this.programsReady(); }

    /** (re)build the lookup tables if needed; cheap (a few small passes).  Returns true if they changed. */
    update() {
      if (!this.dirty || !this.programsReady()) return false;
      const glu = this.ctx.glu, t = this.textures;
      glu.resetState();
      const base = { ...this.uniforms({ tables: false }), uAtmoRed: 1, uAtmoGold: 0, uAtmoBlue: [0, 0, 0], uAtmoTwiGlow: 0, uAtmoDusk: 0, uAtmoWarm: [1, 1, 1, 0] };   // physical tables
      const pass = (prog, target, extra) => {
        glu.framebuffer([target]);
        prog.use().set(base).set(extra || {});
        glu.drawFullscreen();
      };
      // transmittance of the similarity scaled medium first (used only by the multiple scattering table)
      pass(this.programs.t, t.ts, { uAtmoSim: 1 });
      pass(this.programs.t, t.t, { uAtmoSim: 0 });
      pass(this.programs.ms, t.ms, { uAtmoSim: 1, uAtmoT: t.ts, uGroundAlbedo: this.params.ground });
      pass(this.programs.sky, t.sky, { uAtmoSim: 0, uAtmoT: t.t, uAtmoMS: t.ms });
      glu.resetState();
      this.dirty = false;
      this.version++;
      return true;
    }

    /** uniforms for any shader including the terra-atmo chunks */
    uniforms({ tables = true } = {}) {
      const L = this.layers;
      const u = {
        uAtmoOn: this.enabled ? 1 : 0, uAtmoRg: 1, uAtmoRt: this.topRadius, uAtmoSunRad: this.sunRadius, uAtmoSim: 0, uAtmoLayers: L.count,
        uAtmoProf: L.prof, uAtmoRamp: L.ramp, uAtmoSca: L.sca, uAtmoAbs: L.abs, uAtmoG1: L.g1, uAtmoG2: L.g2, uAtmoW: L.w,
        ...artUniforms(this.params),
      };
      if (tables) { u.uAtmoT = this.textures.t; u.uAtmoMS = this.textures.ms; u.uAtmoSky = this.textures.sky; }
      return u;
    }

    /**
     * Convenience for other families: composite this atmosphere as a transparent shell over what is already drawn
     * (call after your opaque body; call program ready() first through ready()).  opts: {center, radius, steps}.
     */
    renderShell(frame, { center = [0, 0, 0], radius = 1, steps = 24 } = {}) {
      if (!this.enabled || !this.ready()) return;
      this.shell = this.shell || WS.core.Passes.screen(this.ctx.glu, SHELL, { name: 'terra-atmo-shell' });
      if (!this.shell.ready()) return;
      const glu = this.ctx.glu;
      glu.blend('transmit');
      this.shell.use().set(frame.uniforms).set(this.uniforms()).set({ uShellCenter: center, uShellScale: radius, uShellSteps: steps });
      glu.drawFullscreen();
      glu.blend('none');
    }

    dispose() {
      for (const t of Object.values(this.textures)) t.dispose();
    }
  }

  R.Atmosphere = Atmosphere;
})();
