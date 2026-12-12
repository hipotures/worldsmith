// Gravitational lensing: a mass in the sky bends the light of everything behind it.  See docs/SKY.md (module "lens").
//
//   chunk "skylens":  vec3 skyLensDir(vec3 d, out float mag)   the direction the light that reaches us along d came from, and the magnification of
//                                                              point sources there (1 = none; <= 0: the ray ends in the hole or behind its opaque disc)
//                     void skyLensBake(vec3 d0, SkyRay r, inout SkyAcc a)   what the lens itself shows (the disc, the photon ring, background galaxies)
//   WS.render.skyModules.lens = { layout(ctx) }
//
// WHAT IT DRAWS
//   kind "blackhole"   A Schwarzschild hole.  The sky behind it is bent with the exact deflection angle (a table integrated on the CPU, interpolated with a
//                      Hermite cubic in ln(b/b_crit - 1): the sky winds round the edge of the shadow), the shadow is black, a thin disc of hot gas orbits it
//                      and is seen bent over the top of the hole and under it (light that went once round), with the photon ring at the critical curve.
//                      The disc is traced in the bake by integrating the orbit of light, u'' + u = 3u^2 (u = M/r, in the plane of the ray), with RK4 up to
//                      three crossings of the disc plane (direct, secondary, photon ring); every texel is the Gaussian average of a polar sampling round the
//                      hole, so the thin images are anti-aliased.  Colour: Shakura-Sunyaev temperature, gravitational redshift and Doppler shift/beaming
//                      of the orbit (one side of the disc is much brighter and whiter), blackbody chroma.  Texture: sheared turbulence, ringlets, hot clumps.
//   kind "einstein"    A galaxy that is a lens (cored isothermal sphere with a little ellipticity and shear): an incomplete Einstein ring and arcs of the
//                      galaxies behind it (made here), the lens galaxy glowing in the middle.  It is far beyond our own stars and clouds, so it bends
//                      nothing of them: only the galaxies of lnSources go through the lens (lnSmoothDir).
//   kind "cluster"    A cluster of galaxies: a large smooth deflector plus four member galaxies that bend the light too, twelve faint galaxies behind it drawn
//                      as thin arcs all round the centre, the golden members in front.
//   jet (blackhole)    optional: two faint blue-white jets along the axis of the disc, brighter on the side that comes towards us.
//   kind "none"        (the default) nothing; skyLensDir is a single comparison.
//
// INTENT KEYS (skycfg {"lens": {...}}; all optional; angles in degrees; "seed" = chosen from the seed of the sky)
//   kind       "none" | "blackhole" | "einstein" | "cluster"                          none
//   at         [x, y] where the lens is, in the tangent plane of the world's default view (x to the right, y up; the frame is about +-0.56 by +-0.32 at 35 deg) seed: x +-0.36..0.43, y -0.10..0.18, away from the band
//   dir        [x, y, z] a direction in the sky instead of `at`
//   radius     angular size: radius of the shadow (blackhole) / Einstein radius (einstein, cluster), degrees   1.1 / 1.5 / 2.4   0.3 .. 12
//   reach      how far the lens acts, in Einstein radii (it fades out smoothly)           2.6 / 4 / 3.5              2 .. 10
//   angle      turn of the long axis of the lens (einstein) in the picture                seed: -40..40
//   incl       inclination of the disc from face-on                                       seed: 68..85               0 .. 88
//   roll       roll of the axis of the disc in the picture                                seed: -25..25
//   spin       +1 / -1: which side of the disc approaches (is brighter and whiter)        seed
//   inner, outer   edges of the disc in M (the hole is 2 M, the shadow 5.2 M)               seed: 4.6..6 / 15..19
//   temp       temperature scale of the disc, K (the inner part is about twice it)        seed: 3300..4600           2500 .. 9000
//   gain       brightness of the disc                                                      0.24                       0.1 .. 3
//   beaming    how much the Doppler effect brightens the approaching side (1 physical)     0.9                        0 .. 1.5
//   power      steepness of brightness with temperature                                    3.6                        2 .. 5
//   chroma     saturation of the colours of the gas                                        1.25                       1 .. 2.5
//   texture    amount of turbulence, ringlets and clumps in the disc                       1.35                       0 .. 1.5
//   winding    how tightly the rotation winds the turbulence                               seed: 8..20                0 .. 40
//   sources    number of galaxies behind the lens that it bends into arcs                  0 (hole) / 3 / 12          0 .. 12
//   arcs       brightness of those galaxies                                                1                          0 .. 3
//   galaxy     1 / 0: the galaxy that is the lens, glowing (einstein, cluster)              1                          0 .. 2
//   jet        brightness of two faint jets along the axis of the disc (blackhole)         0 (off)                    0 .. 3
//   glow       surface brightness of that galaxy at its half-light radius                  0.01 (cluster 0.012)       0 .. 0.03
//   core, ellipticity, shear   the lens model (einstein): core / radius, flattening q of the potential, external shear   0.15, 0.88, 0.03
//   debug      1: draws the grid of the source plane (rings every 5 deg, spokes every 30) through the lens
//
// NOTES
//   * deterministic: every random choice comes from ctx.rng (a stream per purpose: place, disc, sources, galaxy) in a fixed order and from direction hashes
//     seeded by uSeed in the bake; nothing depends on time.
//   * the bake clears the background where mag <= 0 (the hole); the disc dims what is behind it with its own anti-aliased transmission in skyLensBake.
//     The per-pixel pass (the stars) should call skyLensDir and drop a star whose mag <= 0 (the shadow, and, cheaply approximated, the disc).  It
//     bends only for a black hole.  A black hole puts {dir, reach} into ctx.shared.lensZone, so that no drawn hero star or cluster stands inside its reach.
//   * cost: the bake pays only for the texels within ~6 shadow radii of the hole (about 100 integrations of three half turns at the edge, fewer elsewhere);
//     skyLensDir outside the reach of the lens is one dot product and a branch.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3 } = WS.core.math;
  const DEG = Math.PI / 180;
  const BC = 3 * Math.sqrt(3);                     // critical impact parameter of a Schwarzschild hole, in units of M

  // ---------------------------------------------------------------------------------------------------------------
  // CPU: the deflection angle of a Schwarzschild hole.  Light with the impact parameter b (M = 1) that comes in from far away and goes out again is
  // turned by  alpha(b) = 2 * integral_0^u0 du / sqrt(1/b^2 - u^2 + 2u^3) - pi,  u0 = 1/r_min the smallest positive root of the radicand.
  // The radicand is 2 (u0-u)(u1-u)(u-u2) with the other two roots u1 > 1/3 and u2 < 0; u = u0 (1 - w^2) and then w = sqrt(delta/u0) sinh(tau) turn the
  // integral into a smooth one over tau (no singularity, also when b -> b_c where alpha diverges like -ln(b/b_c - 1)).
  function alphaOfB(b, n = 400) {
    const q = 1 / (b * b);
    let lo = 0, hi = 1 / 3;
    for (let i = 0; i < 100; i++) { const m = 0.5 * (lo + hi); if (q - m * m + 2 * m * m * m > 0) lo = m; else hi = m; }
    const u0 = 0.5 * (lo + hi);
    const S = 0.5 - u0, disc = Math.sqrt(S * S + 4 * u0 * S);
    const u1 = 0.5 * (S + disc), u2 = 0.5 * (S - disc);
    const delta = u1 - u0, c = u0 - u2;
    const tmax = Math.asinh(Math.sqrt(u0 / Math.max(delta, 1e-300)));
    const h = tmax / n;
    const f = (t) => { const s = Math.sinh(t); return 1 / Math.sqrt(u0 * (c - delta * s * s)); };
    let sum = f(0) + f(tmax);
    for (let i = 1; i < n; i++) sum += f(i * h) * (i % 2 ? 4 : 2);
    return 2 * Math.sqrt(2 * u0) * (sum * h / 3) - Math.PI;
  }

  /** the table the shader interpolates: knots uniform in s = ln(b/b_c - 1); per interval [alpha_j, dalpha_j/ds, alpha_j+1, dalpha_j+1/ds] */
  const TAB = { s0: -7.2, s1: 4.8, n: 32 };
  let tabCache = null;
  function deflectionTable() {
    if (tabCache) return tabCache;
    const { s0, s1, n } = TAB, ds = (s1 - s0) / n;
    const f = (s) => alphaOfB(BC * (1 + Math.exp(s)));
    const al = [], dal = [];
    for (let j = 0; j <= n; j++) {
      const s = s0 + j * ds, h = 2e-4;
      al.push(f(s));
      dal.push((f(s + h) - f(s - h)) / (2 * h));
    }
    const out = [];
    for (let j = 0; j < n; j++) out.push(al[j], dal[j], al[j + 1], dal[j + 1]);
    return (tabCache = { data: out, s0, ds, n });
  }

  // ---------------------------------------------------------------------------------------------------------------
  WS.glsl.skylens = `
#include "common"
#include "skycosmos"
const float LN_BC = 5.196152422706632;       // 3 sqrt(3): the impact parameter of the shadow edge, in units of M
#define LN_TAB 32
uniform float uLensKind;      // 0 none, 1 black hole, 2 smooth lens (point or isothermal), 3 cluster
uniform vec3 uLensPos;        // unit direction of the lens (the centre of the hole)
uniform vec3 uLensU, uLensV;  // tangent basis of the picture at the lens (right, up)
uniform vec4 uLensA;          // x: angular size (hole: shadow radius, lens: Einstein radius) rad, y: sin of it, z: cos of the end of the reach, w: start of the reach (rad)
uniform vec4 uLensB;          // x: end of the reach (rad), y: core radius of a smooth lens (rad), z: potential ellipticity q, w: shear
uniform vec4 uLensTab[LN_TAB];
uniform vec4 uLensTabP;       // x: s0, y: 1/ds, z: ds, w: number of intervals
uniform float uLensDebug;
uniform vec3 uLensAxis;       // N: the axis of the disc, on the observer's side
uniform vec3 uLensDiscX, uLensDiscY, uLensC;   // two axes in the plane of the disc, and cross(e1, N) (e1 = from the hole to the observer)
uniform vec4 uLensDisc;       // x: inner edge (M), y: outer edge (M), z: peak temperature (K), w: exposure
uniform vec4 uLensDisc2;      // x: cos(inclination), y: spin (+-1: which way the disc turns), z: beaming exponent (1 = physical), w: winding of the turbulence
uniform vec4 uLensDisc3;      // x: chroma exponent of the blackbody colours, y: texture strength, z: brightness exponent of the temperature
uniform ivec3 uLensQ;         // x: integration steps per half turn, y: radial samples at the edge of the shadow, z: radial samples elsewhere
uniform float uLensBakeX;     // the disc and its images lie within this many shadow radii of the centre
#define LN_NSRC 12
uniform int uLensNSrc;        // the galaxies far behind the lens (in the source plane): they are what the lens turns into arcs and rings
uniform vec4 uLensSrcA[LN_NSRC];   // x, y: position (tangent plane at the lens, rad), z: size (rad), w: surface brightness
uniform vec4 uLensSrcB[LN_NSRC];   // x: axis ratio, y: position angle, z: clumpiness, w: seed of the clumps
uniform vec3 uLensSrcC[LN_NSRC];   // colour
uniform vec4 uLensGal;        // the galaxy that is the lens: x: effective radius (rad), y: axis ratio, z: position angle, w: surface brightness at the effective radius (0: none)
uniform vec3 uLensGalC;       // its colour
uniform vec4 uLensJet;        // x: brightness of the jets (0: none), yz: their axis in the picture (U, V), w: unused
uniform vec4 uLensMem[4];     // the galaxies of a cluster that deflect too: x, y: position (rad), z: Einstein radius (rad), w: brightness

// deflection angle of the Schwarzschild hole at s = ln(b/b_c - 1): (alpha, dalpha/ds)
vec2 lnAlphaTab(float s) {
  float t = clamp((s - uLensTabP.x) * uLensTabP.y, 0.0, uLensTabP.w - 1e-3);
  int j = int(t);
  float f = t - float(j), f2 = f * f, f3 = f2 * f;
  vec4 k = uLensTab[j];
  float ds = uLensTabP.z;
  float a = (2.0 * f3 - 3.0 * f2 + 1.0) * k.x + (f3 - 2.0 * f2 + f) * ds * k.y + (-2.0 * f3 + 3.0 * f2) * k.z + (f3 - f2) * ds * k.w;
  float da = ((6.0 * f2 - 6.0 * f) * k.x + (-6.0 * f2 + 6.0 * f) * k.z) / ds + (3.0 * f2 - 4.0 * f + 1.0) * k.y + (3.0 * f2 - 2.0 * f) * k.w;
  return vec2(a, da);
}
// the lens acts inside a reach and fades out smoothly to nothing beyond it: w and dw/dtheta
void lnWindow(float th, out float w, out float dw) {
  float x = clamp((th - uLensA.w) / max(uLensB.x - uLensA.w, 1e-5), 0.0, 1.0);
  w = 1.0 - x * x * (3.0 - 2.0 * x);
  dw = -6.0 * x * (1.0 - x) / max(uLensB.x - uLensA.w, 1e-5);
}

#ifdef SKY_BAKE
float lnTexel() { return 2.0 / uFaceSize; }
#else
float lnTexel() { return uPixelAngle; }
#endif

float lnHash(float n) { return fract(sin(n * 127.1 + 1.7) * 43758.5453); }
float lnAsinh(float x) { return sign(x) * log(abs(x) + sqrt(x * x + 1.0)); }
// the orbit of light round the hole, in the plane of the ray: u = M / r as a function of the angle phi:  u'' + u = 3 u^2
vec2 lnAcc(vec2 y) { return vec2(y.y, -y.x + 3.0 * y.x * y.x); }
void lnStep(inout vec2 y, float h) {
  vec2 k1 = lnAcc(y);
  vec2 k2 = lnAcc(y + 0.5 * h * k1);
  vec2 k3 = lnAcc(y + 0.5 * h * k2);
  vec2 k4 = lnAcc(y + h * k3);
  y += h / 6.0 * (k1 + 2.0 * k2 + 2.0 * k3 + k4);
}
// how much of the light of the disc at radius r (M) stops: the inner edge is sharp, the outer one fades
float lnCover(float r) {
  float rin = uLensDisc.x, rout = uLensDisc.y;
  return smoothstep(rin - 0.04, rin + 0.12, r) * (1.0 - smoothstep(rout * 0.6, rout, r));
}
// what the disc lets through along the ray that arrives at x = b / b_c in the image direction t: a short integration, for the stars (and the clearing of the bake)
float lnOcclusion(float x, vec3 t) {
  float phi0 = atan(uLensDisc2.x, -dot(uLensAxis, t));
  vec2 y = vec2(0.0, 1.0 / (LN_BC * x));
  float T = 1.0;
  for (int k = 0; k < 2; k++) {
    float h = (k == 0 ? phi0 : PI) / 6.0;
    for (int i = 0; i < 6; i++) {
      lnStep(y, h);
      if (y.x > 0.5 || y.x < 0.0) return T;
    }
    T *= 1.0 - lnCover(1.0 / max(y.x, 1e-4));
  }
  return T;
}

// smooth lens: deflection (radians, in the tangent plane at the lens) of a cored isothermal sphere with a little ellipticity and shear
vec2 lnSmoothDef(vec2 p) {
  float thE = uLensA.x, core = uLensB.y, q = uLensB.z, g = uLensB.w;
  float q2 = q * q;
  float D = sqrt(core * core + q2 * p.x * p.x + p.y * p.y);
  vec2 al = thE * vec2(q2 * p.x, p.y) / D;
  al += g * vec2(p.x, -p.y);
  if (uLensKind > 2.5) {
    for (int i = 0; i < 4; i++) {
      vec4 m = uLensMem[i];
      vec2 dp = p - m.xy;
      al += m.z * dp / sqrt(dot(dp, dp) + 0.0225 * m.z * m.z);
    }
  }
  float rr = length(p);
  float x = clamp((rr - uLensA.w) / max(uLensB.x - uLensA.w, 1e-5), 0.0, 1.0);
  return al * (1.0 - x * x * (3.0 - 2.0 * x));
}

// A galaxy or a cluster that lenses is far beyond our own stars and clouds: it bends only what lies behind it (the galaxies of
// lnSources, through lnSmoothDir).  A black hole stands among the stars and bends everything behind it: that is skyLensDir.
vec3 skyLensDir(vec3 d, out float mag) {
  mag = 1.0;
  if (uLensKind < 0.5 || uLensKind > 1.5) return d;
  float cs = dot(d, uLensPos);
  if (cs < uLensA.z) return d;                  // beyond the reach of the lens
  {
    // ---- the black hole: the light is turned by alpha(b), b = D sin(theta); sources are seen at theta - alpha
    vec3 q = d - cs * uLensPos;
    float sn = length(q);
    if (sn < 1e-6) { mag = -1.0; return d; }
    float th = atan(sn, cs);
    vec3 t = q / sn;
    float x = sn / uLensA.y;                     // b in units of the shadow edge
    float z = x - 1.0;
    float eps = max(0.8 * lnTexel() / uLensA.x, 0.002);     // the edge winds the sky round a thousand times: resolve only what a texel can hold
    float ze = sqrt(z * z + eps * eps);
    vec2 A = lnAlphaTab(log(ze));
    float w, dw;
    lnWindow(th, w, dw);
    float beta = th - A.x * w;
    float dadth = A.y * z / (ze * ze) * cs / uLensA.y;
    float bp = 1.0 - dadth * w - A.x * dw;
    float mu = abs(sn / (sin(beta) * bp + 1e-9));
#ifdef SKY_BAKE
    mag = x < 1.0 ? -1.0 : clamp(mu, 0.02, 30.0);        // the bake dims what the disc hides with the transmission of its own (exact, anti-aliased) integration
#else
    float tr = x < uLensBakeX && uLensDisc.y > 0.0 ? lnOcclusion(x, t) : 1.0;
    mag = x < 1.0 || tr < 0.02 ? -1.0 : clamp(mu, 0.02, 30.0) * tr;
#endif
    return cos(beta) * uLensPos + sin(beta) * t;
  }
}
// where something far behind a smooth lens (point-like or isothermal) really is, for the light that arrives along d, and its magnification
vec3 lnSmoothDir(vec3 d, out float mag) {
  mag = 1.0;
  float cs = dot(d, uLensPos);
  if (cs < uLensA.z) return d;
  // the gnomonic plane at the lens
  vec2 p = vec2(dot(d, uLensU), dot(d, uLensV)) / cs;
  vec2 al = lnSmoothDef(p);
  vec2 bs = p - al;
  // the magnification: 1 / |det(d beta / d p)|, by differences
  float h = 0.02 * uLensA.x + 1e-5;
  vec2 ax = lnSmoothDef(p + vec2(h, 0.0)), ay = lnSmoothDef(p + vec2(0.0, h));
  vec2 jx = vec2(1.0, 0.0) - (ax - al) / h, jy = vec2(0.0, 1.0) - (ay - al) / h;
  float det = jx.x * jy.y - jx.y * jy.x;
  mag = clamp(1.0 / max(abs(det), 1e-3), 0.05, 30.0);
  return normalize(uLensPos + bs.x * uLensU + bs.y * uLensV);
}

#ifdef SKY_BAKE
// the disc is made of turbulence that the differential rotation has wound into spirals, ringlets, and a few hot clumps that the rotation has smeared into arcs
float lnDiscTex(float r, float gam, float k) {
  float Om = pow(r, -1.5);
  float gs = gam - Om * uLensDisc2.w;
  vec3 p = vec3(r * 0.75, 1.9 * cos(gs), 1.9 * sin(gs));
  float n = gnoise(p, uSeed + 301u) * 0.6 + gnoise(p * 2.1 + 9.0, uSeed + 307u) * 0.3 + gnoise(p * 4.3 + 3.0, uSeed + 311u) * 0.12;
  float rings = gnoise(vec3(r * 0.8, 3.1, 7.7), uSeed + 313u) + 0.5 * gnoise(vec3(r * 1.7, 5.3, 1.7), uSeed + 317u);
  float clumps = 0.0;
  float seed0 = float(uSeed & 1023u);
  for (int i = 0; i < 5; i++) {
    float fi = float(i) * 3.7 + seed0;
    float ri = uLensDisc.x * (1.15 + 1.9 * lnHash(fi + 0.1));
    float gi = 6.2831853 * lnHash(fi + 1.3) + Om * uLensDisc2.w * 0.35;
    float dg = abs(mod(gam - gi + 3.14159265, 6.2831853) - 3.14159265) * ri;
    float sg = (1.8 + 3.0 * lnHash(fi + 2.9)) * (1.0 + 0.4 * (r - ri));
    clumps += (0.6 + 1.2 * lnHash(fi + 4.1)) * exp(-0.5 * (r - ri) * (r - ri) / 0.9 - 0.5 * dg * dg / (sg * sg));
  }
  float tex = clamp(1.0 + 0.7 * n + 0.28 * rings + clumps, 0.2, 3.2);
  return mix(1.0, tex, uLensDisc3.y * (k < 1.5 ? 1.0 : 0.0));      // the images that wind round the hole are blurred by the time the light has taken
}
// the colour of a blackbody (luminance 1) in three bands: cool is red, hot is blue-white; the chroma is pushed since three bands are paler than the real spectrum
vec3 lnChroma(float T) {
  const vec3 lam = vec3(0.612, 0.549, 0.465);
  vec3 e = exp(min(vec3(14388.0) / (lam * max(T, 400.0)), vec3(80.0)));
  vec3 c = vec3(3.109, 2.812, 2.523) / (pow(lam, vec3(5.0)) * (e - 1.0));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = pow(c / max(l, 1e-12), vec3(uLensDisc3.x));
  return c / dot(c, vec3(0.2126, 0.7152, 0.0722));
}
// the disc where a ray crosses its plane at radius r (M), azimuth gam, with lam = L_z / E of the ray: (radiance, opacity)
vec4 lnDisc(float r, float gam, float lam, float k) {
  float cov = lnCover(r);
  if (cov <= 0.0) return vec4(0.0);
  float rho = r / uLensDisc.x;
  float gg = sqrt(max(1.0 - 3.0 / r, 1e-3));
  float gd = 1.0 / max(1.0 - uLensDisc2.y * pow(r, -1.5) * lam, 0.15);
  float g = gg * pow(gd, uLensDisc2.z);
  float Tobs = g * uLensDisc.z * 2.05 * pow(rho, -0.75) * pow(max(1.0 - 0.5 * inversesqrt(rho), 0.0), 0.25);
  vec3 col = lnChroma(Tobs) * pow(Tobs / 6500.0, uLensDisc3.z) * uLensDisc.w * lnDiscTex(r, gam, k);
  return vec4(col, cov);
}
// The light that reaches the observer at x (b = x b_c) in the image direction t, followed back through the orbital plane: the disc it crosses (up to three times:
// directly, then after turning once round the hole, then once more: the photon ring).  E: radiance, T: what the disc lets through, esc: 1 if the ray ends in the sky, 0 in the hole.
void lnTrace(float x, vec3 t, int steps, out vec3 E, out float T, out float esc) {
  E = vec3(0.0); T = 1.0; esc = 1.0;
  float b = LN_BC * x;
  float phi0 = atan(uLensDisc2.x, -dot(uLensAxis, t));
  float lam = b * dot(uLensC, t);
  vec2 y = vec2(0.0, 1.0 / b);
  float phi = 0.0;
  for (int k = 0; k < 3; k++) {
    float seg = k == 0 ? phi0 : PI;
    float h = seg / float(steps);
    for (int i = 0; i < steps; i++) {
      lnStep(y, h);
      if (y.x > 0.5 || y.x < 0.0) break;
    }
    if (y.x > 0.5) { esc = 0.0; break; }
    if (y.x < 0.0) break;
    phi += seg;
    float r = 1.0 / max(y.x, 1e-4);
    if (r > uLensDisc.x - 0.5 && r < uLensDisc.y) {
      vec3 pv = cos(phi) * (-uLensPos) + sin(phi) * t;
      vec4 s = lnDisc(r, atan(dot(pv, uLensDiscY), dot(pv, uLensDiscX)), lam, float(k));
      E += T * s.rgb * s.a * (k == 2 ? 3.0 : (k == 1 ? 1.25 : 1.0));      // the thin images are drawn a little brighter than the rest of the disc: art direction, they would be lost in a texel otherwise
      T *= 1.0 - s.a;
    }
  }
}
// the faint galaxies behind the lens, drawn along the bent direction: exponential discs with star-forming knots.  fs: the footprint of a texel in the source plane
vec3 lnSources(vec3 dir, float fs) {
  float cb = dot(dir, uLensPos);
  if (cb < 0.35 || uLensNSrc == 0) return vec3(0.0);
  vec2 p = vec2(dot(dir, uLensU), dot(dir, uLensV)) / cb;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < LN_NSRC; i++) {
    if (i >= uLensNSrc) break;
    vec4 A = uLensSrcA[i], B = uLensSrcB[i];
    vec2 dd = p - A.xy;
    float sz2 = A.z * A.z + fs * fs;
    if (dot(dd, dd) > 40.0 * sz2) continue;
    float ca = cos(B.y), sa = sin(B.y);
    vec2 e = vec2(ca * dd.x + sa * dd.y, -sa * dd.x + ca * dd.y);
    float keep = A.z * A.z / sz2;                                  // a patch the texel cannot resolve is spread, its light kept
    float rho = sqrt((e.x * e.x + e.y * e.y / (B.x * B.x)) / sz2);
    float fine = 1.0 - smoothstep(0.2, 0.9, fs / A.z);
    float disc = exp(-1.678 * rho) * (1.0 - smoothstep(4.0, 6.0, rho)) * keep;
    float arms = 0.5 + 0.5 * cos(2.0 * atan(e.y / B.x, e.x) - 3.2 * log(rho + 0.25) + 6.0 * B.w);       // two spiral arms of a galaxy
    float cl = mix(1.0, 0.2 + 1.7 * arms, fine * B.z) * (1.0 + B.z * fine * (0.8 * gnoise(vec3(e / A.z * 1.6, B.w), uSeed + 331u) + 0.5 * gnoise(vec3(e / A.z * 3.4, B.w + 4.0), uSeed + 337u)));
    float knots = 0.0;
    for (int k = 0; k < 3; k++) {
      float fk = B.w * 3.0 + float(k) * 7.0;
      vec2 ko = (vec2(lnHash(fk), lnHash(fk + 2.3)) - 0.5) * vec2(2.2, 2.2 * B.x) * A.z;
      float sk2 = 0.1 * A.z * A.z + fs * fs;
      vec2 kd = e - ko;
      knots += (1.5 + 3.0 * lnHash(fk + 5.1)) * B.z * exp(-0.5 * dot(kd, kd) / sk2) * (0.1 * A.z * A.z / sk2);
    }
    sum += uLensSrcC[i] * (A.w * (disc * max(cl, 0.25) + knots));
  }
  return sum;
}
// the jets: two thin beams of fast gas along the axis of the disc, seen in the picture as a faint blue-white line that is brighter on the side that comes towards us
vec3 lnJet(vec3 d0, float xc) {
  float cb = dot(d0, uLensPos);
  if (uLensJet.x <= 0.0 || cb < 0.35 || xc < 1.0) return vec3(0.0);
  vec2 p = vec2(dot(d0, uLensU), dot(d0, uLensV)) / cb;
  vec2 ax = uLensJet.yz;
  float s = dot(p, ax) / uLensA.x, w = dot(p, vec2(-ax.y, ax.x)) / uLensA.x;       // along and across, in shadow radii
  float as = abs(s);
  float sig = 0.07 + 0.055 * as;
  float prof = exp(-0.5 * w * w / (sig * sig)) / (1.0 + 0.5 * as);
  float knots = 1.0 + 0.8 * gnoise(vec3(as * 0.9, 3.3, 1.1 * float(s > 0.0)), uSeed + 353u) + 0.5 * gnoise(vec3(as * 2.3, w * 2.0 / sig * 0.35, 5.7), uSeed + 359u);
  float reach = smoothstep(1.2, 2.6, as) * (1.0 - smoothstep(9.0, 15.0, as));
  float side = s > 0.0 ? 1.0 : 0.22;
  return vec3(0.50, 0.68, 1.0) * (uLensJet.x * 0.07 * prof * knots * reach * side * smoothstep(1.0, 1.25, xc));
}
// the galaxy that does the lensing: a smooth red-gold ellipsoid in front (not bent), brightest in the core
vec3 lnLensGalaxy(vec3 d0) {
  float cb = dot(d0, uLensPos);
  if (uLensGal.w <= 0.0 || cb < 0.35) return vec3(0.0);
  vec2 p = vec2(dot(d0, uLensU), dot(d0, uLensV)) / cb;
  float ca = cos(uLensGal.z), sa = sin(uLensGal.z);
  vec2 e = vec2(ca * p.x + sa * p.y, -sa * p.x + ca * p.y);
  float r = sqrt(e.x * e.x + e.y * e.y / (uLensGal.y * uLensGal.y)) / uLensGal.x;
  float rs = sqrt(r * r + 0.003);
  float I = exp(-7.669 * (pow(rs, 0.25) - 1.0)) * (1.0 - smoothstep(4.0, 8.0, r));
  if (uLensKind > 2.5) {
    for (int i = 0; i < 4; i++) {
      vec4 m = uLensMem[i];
      vec2 dp = p - m.xy;
      float rm = length(dp) / (0.5 * m.z);
      I += m.w * exp(-7.669 * (pow(sqrt(rm * rm + 0.004), 0.25) - 1.0)) * (1.0 - smoothstep(4.0, 8.0, rm));
    }
  }
  return uLensGalC * (uLensGal.w * I);
}
#endif

void skyLensBake(vec3 d0, SkyRay r, inout SkyAcc a) {
#ifdef SKY_BAKE
  if (uLensKind < 0.5) return;
  float cs = dot(d0, uLensPos);
  if (cs < uLensA.z) return;
  if (uLensDebug > 0.5 && uLensDebug < 1.5) {
    // the source plane as a grid: rings every 5 degrees round the lens, spokes every 30
    float md;
    vec3 rs = uLensKind > 1.5 ? lnSmoothDir(d0, md) : r.d;
    float rho = acos(clamp(dot(rs, uLensPos), -1.0, 1.0));
    vec3 qq = rs - dot(rs, uLensPos) * uLensPos;
    float az = atan(dot(qq, uLensV), dot(qq, uLensU));
    float fw = max(r.fp * 1.2, 1e-5);
    float ring = 1.0 - smoothstep(0.0, fw, abs(fract(rho / 0.0872665 + 0.5) - 0.5) * 0.0872665);
    float spoke = 1.0 - smoothstep(0.0, fw * 2.0, abs(fract(az / 0.5235988 + 0.5) - 0.5) * 0.5235988 * sin(rho));
    vec3 col = vec3(0.9, 0.6, 0.2) * ring + vec3(0.2, 0.6, 0.9) * spoke;
    a.L += col * 0.1;
  }
  {
    // the faint galaxies behind: where a texel looks in the source plane, how large a patch of it the texel covers
    vec2 stf = gl_FragCoord.xy / uFaceSize;
    vec3 dU1 = cubeDir(uFace, stf + vec2(1.0 / uFaceSize, 0.0)), dV1 = cubeDir(uFace, stf + vec2(0.0, 1.0 / uFaceSize));
    float m0, m1, m2;
    vec3 sc, sx, sy;
    if (uLensKind > 1.5) { sc = lnSmoothDir(d0, m0); sx = lnSmoothDir(dU1, m1); sy = lnSmoothDir(dV1, m2); }
    else { sc = r.d; sx = skyLensDir(dU1, m1); sy = skyLensDir(dV1, m2); }
    float fs = max(length(sx - sc), length(sy - sc));
    a.L += lnSources(sc, fs);
    if (uLensKind > 1.5) skyOver(a, lnLensGalaxy(d0), vec3(1.0), 0.0);
  }
  if (uLensKind < 1.5) {
    vec3 q0 = d0 - cs * uLensPos;
    float sn0 = length(q0);
    float xc = sn0 / uLensA.y;
    a.L += lnJet(d0, xc) * step(uLensBakeX, xc);
    if (xc > uLensBakeX) return;
    vec3 tc = q0 / max(sn0, 1e-9);
    vec3 tr = cross(uLensPos, tc);
    // the texel as a Gaussian of the image plane (about 1.1 texels wide), sampled in polar coordinates round the hole: radially in sinh steps
    // (dense, logarithmic, where the edge of the shadow winds the sky round an endless number of times), along the circle in four steps
    vec2 st = gl_FragCoord.xy / uFaceSize;
    vec3 dU = cubeDir(uFace, st + vec2(1.0 / uFaceSize, 0.0)), dV = cubeDir(uFace, st + vec2(0.0, 1.0 / uFaceSize));
    float tex = 0.5 * (acos(clamp(dot(d0, dU), -1.0, 1.0)) + acos(clamp(dot(d0, dV), -1.0, 1.0)));
    float sig = 0.62 * tex;
    float zc = xc - 1.0;
    float sx = sig / uLensA.x * (1.0 + 1.0 * (1.0 - smoothstep(1.5 * sig / uLensA.x, 5.0 * sig / uLensA.x, zc)));    // wider across the edge: a ring thinner than a texel would be beads
    float dpsi = sig / max(sn0, 4.0 * sig);
    vec3 Es = vec3(0.0); float Ts = 0.0, Ws = 0.0;
    if (zc < 12.0 * sx) {
      // near the edge: nodes z_j at the same places for every texel, so what they miss is a smooth function of the position and not beads: dense (geometric, from
      // z0) where the images of the disc pile up at the critical curve, then evenly spaced by 0.75 sigma
      const float Z0 = 1e-4, DK = 0.4;
      float dmax = sx * 0.75, zx = max((dmax - Z0) / DK, Z0), jx = log(1.0 + DK * zx / Z0) / DK;
      float zlo = max(zc - 3.0 * sx, 0.0), zhi = zc + 3.0 * sx;
      float jA = ceil(zlo < zx ? log(1.0 + DK * zlo / Z0) / DK : jx + (zlo - zx) / dmax);
      float jB = floor(zhi < zx ? log(1.0 + DK * max(zhi, 0.0) / Z0) / DK : jx + (zhi - zx) / dmax);
      for (int jn = 0; jn < 48; jn++) {
        float jj = jA + float(jn);
        if (jj > jB) break;
        float zp = jj < jx ? Z0 * (exp(DK * jj) - 1.0) / DK : zx + (jj - jx) * dmax;
        float dz = jj < jx ? Z0 * exp(DK * jj) : dmax;
        float wk = exp(-0.5 * (zp - zc) * (zp - zc) / (sx * sx)) * dz;
        for (int j = 0; j < 4; j++) {
          float ang = (float(j) - 1.5) * 0.75 * dpsi;
          vec3 tp = tc * cos(ang) + tr * sin(ang);
          vec3 E; float T, esc;
          lnTrace(1.0 + zp, tp, uLensQ.x, E, T, esc);
          E = E / (1.0 + E / 12.0);
          Es += wk * E; Ts += wk * T * esc;
        }
      }
      // inside the shadow edge (b < b_c): the part of the disc in front of the hole is seen there; nothing piles up, an even spacing is enough
      if (zc - 3.0 * sx < 0.0) {
        float iA = ceil(max(-(zc + 3.0 * sx), 0.0) / dmax - 0.5), iB = floor((3.0 * sx - zc) / dmax - 0.5);
        for (int in_ = 0; in_ < 24; in_++) {
          float ii = iA + float(in_);
          if (ii > iB) break;
          float zp = -(ii + 0.5) * dmax;
          float wk = exp(-0.5 * (zp - zc) * (zp - zc) / (sx * sx)) * dmax;
          for (int j = 0; j < 4; j++) {
            float ang = (float(j) - 1.5) * 0.75 * dpsi;
            vec3 tp = tc * cos(ang) + tr * sin(ang);
            vec3 E; float T, esc;
            lnTrace(max(1.0 + zp, 0.003), tp, uLensQ.x, E, T, esc);
            E = E / (1.0 + E / 12.0);
            Es += wk * E; Ts += wk * T * esc;
          }
        }
      }
      Ws = 1.0 / (4.0 * sx * 2.5066283);
    } else {
      // away from it: a Gaussian in z sampled uniformly in asinh(z / CS) inside +-3 sigma
      const float CS = 2e-5;
      float k0 = lnAsinh((zc - 3.0 * sx) / CS), k1 = lnAsinh((zc + 3.0 * sx) / CS);
      int M = uLensQ.z;
      for (int k = 0; k < M; k++) {
        float kap = k0 + (float(k) + 0.5) / float(M) * (k1 - k0);
        float zp = CS * sinh(kap);
        float wk = exp(-0.5 * (zp - zc) * (zp - zc) / (sx * sx)) * cosh(kap);
        float xp = max(1.0 + zp, 0.003);
        for (int j = 0; j < 4; j++) {
          float ang = (float(j) - 1.5) * 0.75 * dpsi;
          vec3 tp = tc * cos(ang) + tr * sin(ang);
          vec3 E; float T, esc;
          lnTrace(xp, tp, uLensQ.x, E, T, esc);
          E = E / (1.0 + E / 12.0);
          Es += wk * E; Ts += wk * T * esc; Ws += wk;
        }
      }
      Ws = 1.0 / max(Ws, 1e-20);
    }
    skyOver(a, Es * Ws, vec3(Ts * Ws), 0.0);
    a.L += lnJet(d0, xc);
  }
#endif
}
`;

  // ---------------------------------------------------------------------------------------------------------------
  const KINDS = { none: 0, blackhole: 1, einstein: 2, cluster: 3 };
  const QUALITY = { low: [14, 14, 5], medium: [18, 16, 5], high: [22, 18, 6], ultra: [28, 20, 6], max: [40, 24, 6] };
  const NSRC = 12;
  // colours of the background galaxies (linear, luminance about 1): young and blue most often, some gold, a few dusty pink
  const SRC_COLOURS = [[0.42, 0.64, 1.0], [0.50, 0.70, 1.0], [0.60, 0.82, 1.0], [1.0, 0.78, 0.48], [1.0, 0.58, 0.52], [0.55, 0.92, 0.92]];

  /**
   * The galaxies far behind the lens that it turns into arcs and rings.  Positions are in the source plane (radians, relative to the lens axis), in units of
   * the Einstein radius thE.  The first one is the one that shows the best: close to the axis, so it is a ring or a long arc; the others are further out and
   * smaller: arclets, a second arc.  Every value comes from the stream `r`, in a fixed order, whatever `count` is.
   */
  function makeSources(r, thetaE, count, bright, plan) {
    const A = [], B = [], C = [];
    for (let i = 0; i < NSRC; i++) {
      const p = plan[Math.min(i, plan.length - 1)];
      const off = r.range(p.off[0], p.off[1]) * thetaE, ang = r.range(0, 2 * Math.PI);
      const size = r.range(p.size[0], p.size[1]) * thetaE, q = r.range(0.4, 0.9), pa = r.range(0, Math.PI);
      const clump = r.range(0.55, 1.0), seed = r.range(0, 50), sb = r.range(p.sb[0], p.sb[1]) * bright;
      const col = i === 0 ? SRC_COLOURS[r.int(0, 2)] : r.pick(SRC_COLOURS);
      const on = i < count ? 1 : 0;
      A.push(off * Math.cos(ang), off * Math.sin(ang), size, sb * on);
      B.push(q, pa, clump, seed);
      C.push(col[0], col[1], col[2]);
    }
    return { A, B, C };
  }
  const PLAN = {
    // [offset from the axis, size, peak surface brightness]: the offset and size in units of the Einstein radius
    ring: [
      { off: [0.16, 0.30], size: [0.08, 0.12], sb: [0.055, 0.085] },
      { off: [0.40, 0.75], size: [0.05, 0.08], sb: [0.07, 0.10] },
      { off: [1.0, 1.5], size: [0.035, 0.055], sb: [0.025, 0.045] },
      { off: [0.9, 1.7], size: [0.05, 0.09], sb: [0.05, 0.10] },
      { off: [1.3, 2.4], size: [0.05, 0.10], sb: [0.04, 0.08] },
      { off: [1.3, 2.8], size: [0.05, 0.10], sb: [0.04, 0.08] },
      { off: [1.6, 3.0], size: [0.05, 0.10], sb: [0.03, 0.06] },
    ],
    // a cluster: many small, bright galaxies close to the critical curves: thin arcs everywhere
    // (one near the axis for the great arc, the rest further out: many near it throw images radially through the middle, like the legs of an insect)
    cluster: [
      { off: [0.16, 0.30], size: [0.035, 0.06], sb: [0.09, 0.15] },
      { off: [0.50, 0.90], size: [0.03, 0.05], sb: [0.07, 0.12] },
      { off: [0.60, 1.10], size: [0.03, 0.05], sb: [0.07, 0.12] },
      { off: [0.70, 1.30], size: [0.025, 0.045], sb: [0.06, 0.11] },
      { off: [0.85, 1.50], size: [0.025, 0.045], sb: [0.06, 0.10] },
      { off: [1.00, 1.90], size: [0.025, 0.04], sb: [0.05, 0.09] },
    ],
    // behind a black hole the Einstein ring is 5 shadow radii wide: a little, faint
    hole: [
      { off: [0.25, 0.60], size: [0.05, 0.08], sb: [0.035, 0.06] },
      { off: [0.30, 0.70], size: [0.03, 0.05], sb: [0.04, 0.07] },
      { off: [0.8, 1.5], size: [0.03, 0.06], sb: [0.03, 0.06] },
    ],
  };

  WS.render.skyModules = WS.render.skyModules || {};
  WS.render.skyModules.lens = {
    /** ctx: {spec, rng, intent, view, quality, shared, description}  ->  {uniforms, key, cost?} */
    layout(ctx) {
      const it = ctx.intent || {};
      const on = ctx.description.layers.includes('lens');
      const kindName = on && typeof it.kind === 'string' && KINDS[it.kind] !== undefined ? it.kind : 'none';
      const kind = KINDS[kindName];
      if (!kind) return { uniforms: { uLensKind: 0 }, key: null };
      const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
      // every random choice comes from its own stream, drawn in a fixed order: an intent that fixes one does not move the others
      const rp = ctx.rng.fork('place'), rd = ctx.rng.fork('disc'), rs = ctx.rng.fork('sources'), rg = ctx.rng.fork('galaxy');
      const rSide = rp.chance(0.5) ? 1 : -1, rX = rp.range(0.36, 0.43), rY = rp.range(-0.10, 0.18), rAng = rp.range(-40, 40);
      const rIncl = rd.range(68, 85), rRoll = rd.range(-25, 25), rSpin = rd.chance(0.5) ? 1 : -1;
      const rTemp = rd.range(3300, 4600), rIn = rd.range(4.6, 6.0), rOut = rd.range(15, 19), rWind = rd.range(8, 20);
      // a wonder that was not given a place keeps clear of the Milky Way and of the sky's main nebula: of the four places beside the
      // world, the one farthest from both (a hole in front of either winds it into rings)
      let at = Array.isArray(it.at) ? it.at : [rSide * rX, rY];
      const { band, hero } = (!Array.isArray(it.at) && !Array.isArray(it.dir) && ctx.shared) || {};
      if (band || hero) {
        const off = (p) => {
          const d = ctx.view.onScreen(p[0], p[1]);
          return Math.min(band ? Math.abs(v3.dot(d, band.pole)) : 1, hero ? 0.6 * Math.acos(Math.max(-1, Math.min(1, v3.dot(d, hero.dir)))) : 1);
        };
        for (const p of [[-rSide * rX, rY], [rSide * rX, -rY], [-rSide * rX, -rY]]) if (off(p) > off(at) + 0.02) at = p;
      }
      const c = Array.isArray(it.dir) ? v3.normalize(it.dir) : ctx.view.onScreen(at[0], at[1]);
      const uRaw = ctx.view.right;
      const U0 = v3.normalize(v3.sub(uRaw, v3.scale(c, v3.dot(uRaw, c))));
      const V0 = v3.cross(U0, c);
      // the long axis of a lens galaxy and its mass: turned in the picture by `angle`
      const ang = num(it.angle, rAng) * DEG, ca = Math.cos(ang), sa = Math.sin(ang);
      const U = v3.add(v3.scale(U0, ca), v3.scale(V0, sa)), V = v3.sub(v3.scale(V0, ca), v3.scale(U0, sa));
      const size = num(it.radius, kind === 1 ? 1.1 : kind === 3 ? 2.4 : 1.5) * DEG;      // shadow radius (hole) or Einstein radius
      const reachK = num(it.reach, kind === 1 ? 2.6 : kind === 3 ? 3.5 : 4);
      const thetaE = kind === 1 ? 2 * Math.sqrt(size / BC) : size;      // for the hole: 2 sqrt(M/D) with M/D = thetaS / (3 sqrt 3)
      const reachEnd = Math.min(reachK * thetaE, 70 * DEG), reachStart = 0.24 * reachEnd;     // a slow fade: a quick one shows as a ring
      const tab = deflectionTable();
      // the disc: inclination from face-on, the roll of its axis in the picture, the sense of its rotation
      const incl = Math.min(num(it.incl, rIncl), 88) * DEG, roll = num(it.roll, rRoll) * DEG, spin = num(it.spin, rSpin) < 0 ? -1 : 1;
      const e1 = v3.scale(c, -1);                                // from the hole to the observer
      const pAx = v3.add(v3.scale(V0, Math.cos(roll)), v3.scale(U0, -Math.sin(roll)));      // the axis of the disc as it appears in the picture
      const N = v3.add(v3.scale(e1, Math.cos(incl)), v3.scale(pAx, Math.sin(incl)));
      const DX = v3.sub(v3.scale(pAx, Math.cos(incl)), v3.scale(e1, Math.sin(incl)));
      const DY = v3.cross(N, DX);
      const rIn_ = num(it.inner, rIn), rOut_ = num(it.outer, rOut);
      const q = QUALITY[ctx.quality] || QUALITY.high;
      // the galaxies behind, and (for a lens that is a galaxy) the galaxy itself
      const nSrc = Math.max(0, Math.min(NSRC, Math.round(num(it.sources, kind === 1 ? 0 : kind === 3 ? 12 : 3))));
      const src = makeSources(rs, thetaE, nSrc, num(it.arcs, 1), kind === 1 ? PLAN.hole : kind === 3 ? PLAN.cluster : PLAN.ring);
      // the galaxies of a cluster that bend the light as well: four, near the centre
      const mem = [];
      for (let i = 0; i < 4; i++) {
        const a = rg.range(0, 2 * Math.PI), d = rg.range(0.25, 0.95) * thetaE, e = rg.range(0.07, 0.15) * thetaE, b = rg.range(0.5, 1);
        mem.push(d * Math.cos(a), d * Math.sin(a), kind === 3 ? e : 0, kind === 3 ? b : 0);
      }
      if (kind === 1 && ctx.shared) ctx.shared.lensZone = { dir: c, reach: reachEnd };
      const gal = num(it.galaxy, kind === 1 ? 0 : 1);
      const galCol = rg.pick([[1.0, 0.82, 0.58], [1.0, 0.76, 0.50], [1.0, 0.88, 0.70]]);
      const galQ = rg.range(0.62, 0.85), galRe = rg.range(0.38, 0.52);
      const uniforms = {
        uLensKind: kind, uLensPos: c, uLensU: U, uLensV: V,
        uLensA: [size, Math.sin(size), Math.cos(reachEnd), reachStart],
        uLensB: [reachEnd, num(it.core, 0.15) * size, num(it.ellipticity, 0.88), num(it.shear, 0.03)],
        uLensTab: tab.data, uLensTabP: [tab.s0, 1 / tab.ds, tab.ds, tab.n],
        uLensDebug: num(it.debug, 0),
        uLensAxis: N, uLensDiscX: DX, uLensDiscY: DY, uLensC: v3.cross(e1, N),
        uLensDisc: [rIn_, rOut_, num(it.temp, rTemp), num(it.gain, 0.24)],
        uLensDisc2: [Math.cos(incl), spin, num(it.beaming, 0.9), num(it.winding, rWind)],
        uLensDisc3: [num(it.chroma, 1.25), num(it.texture, 1.35), num(it.power, 3.6), 0],
        uLensQ: q, uLensBakeX: kind === 1 ? 1.3 * rOut_ / BC + 1.5 : 0,
        uLensNSrc: nSrc, uLensSrcA: src.A, uLensSrcB: src.B, uLensSrcC: src.C,
        uLensGal: [galRe * thetaE * (kind === 3 ? 0.4 : 1), galQ, 0, gal * num(it.glow, kind === 3 ? 0.012 : 0.01)], uLensGalC: galCol, uLensMem: mem, uLensJet: [kind === 1 ? num(it.jet, 0) : 0, v3.dot(pAx, U), v3.dot(pAx, V), 0],
      };
      return { uniforms, key: [kind, c.map((x) => +x.toFixed(5)), size, reachK, ang, it.core, it.ellipticity, it.shear, it.debug || 0, incl, roll, spin, rIn_, rOut_, it.temp, it.gain, it.beaming, it.winding, it.chroma, it.texture, it.power, q, nSrc, src.A, src.B, gal, it.glow, it.arcs, mem, it.jet] };
    },
  };
  WS.render.skyModules.lens.math = { alphaOfB, deflectionTable };
})();
