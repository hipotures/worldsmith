// Bodies of one system in one picture: a giant drawn in the sky of a moon world, and (giant view) moon worlds drawn around a
// giant.  Every body keeps its own renderer, which draws as if it sat at the origin with radius 1; a sub-frame turns the
// engine's frame into the frame of that body (the camera in the body's own units), and the bodies are drawn far to near
// with the usual (radiance, transmittance) blending, so nothing here needs a depth buffer.
//
//   const sub = WS.render.subFrame(frame, centre, radius, rotation)   // centre in the frame's units, radius in the same units
//   new WS.render.SkyGiant(ctx, owner, spec)                           // spec.system.giant is the giant in the moon world's sky
//     .update(dt) .isReady() .isComplete() .state(frame) .render(frame, state) .moonRotation(time, sunDir) .setSpec(spec) .dispose()
//
//   GLSL chunk "terra-giant": the giant's light on a world (see the comments in it); the terrestrial shaders include it under
//   `#ifdef GIANT`, so a world without a giant compiles and draws exactly what it did before.
(function () {
  'use strict';
  const WS = window.WS;
  WS.render = WS.render || {};
  const { v3, m3, clamp } = WS.core.math;
  const SYS = WS.gen.system;

  // ----------------------------------------------------------------------------------------------------------- GLSL
  WS.glsl['terra-giant'] = `
#include "terra-atmo-scatter"
uniform vec4 uGiantA;        // xyz: direction to the giant's centre (object space), w: sine of its angular radius
uniform vec4 uGiantB;        // xyz: the giant's centre (object space, planet radii), w: its radius in planet radii
uniform vec3 uGiantColor;    // radiance of a white Lambert surface facing the giant (the star's own units, shine strength applied)
uniform vec4 uGiantSun;      // x: the star's angular radius, y: 1 when the giant may hide the star
uniform vec4 uGiantAtmoA;    // rgb: optical depth along a ray grazing the cloud tops, a: scale height (giant radii)
uniform vec2 uGiantAtmoB;    // haze: optical depth grazing the cloud tops, scale height
uniform vec3 uGiantRatio;    // uGiantColor / uSunColor
uniform vec4 uBodyOcc[9];    // spheres of other bodies already in the picture (object space, this world's radii): centre, radius
uniform int uBodyOccCount;

// is one of those spheres in front of this world's outer shell along the ray (ro, rd unit)?  Then the world draws nothing there.
bool bodyInFront(vec3 ro, vec3 rd, float tEntry) {
  for (int i = 0; i < 9; i++) {
    if (i >= uBodyOccCount) break;
    vec3 oc = uBodyOcc[i].xyz - ro; float b = dot(oc, rd);
    if (b <= 0.0) continue;
    float d2 = dot(oc, oc) - b * b, r2 = uBodyOcc[i].w * uBodyOcc[i].w;
    if (d2 < r2 && b - sqrt(r2 - d2) < tEntry) return true;
  }
  return false;
}

// irradiance on a surface whose normal makes cosine mu with the direction to a uniformly bright sphere of angular sine s,
// relative to the irradiance on a surface facing it: mu itself while the whole sphere is up, nothing once it is wholly down
float giantWrap(float mu, float s) {
  if (mu >= s) return mu;
  if (mu <= -s) return 0.0;
  float x = s + mu;
  return x * x / (4.0 * s);
}
// transmittance toward the giant from radius r (cosine muG to the local vertical): atmoSunT with the giant's own angular size
vec3 giantAirT(float r, float muG) {
  float sh = min(uAtmoRg / max(r, uAtmoRg), 1.0), ch = -sqrt(max(1.0 - sh * sh, 0.0));
  float vis = smoothstep(-sh * uGiantA.w, sh * uGiantA.w, muG - ch);
  if (vis <= 0.0) return vec3(0.0);
  if (uAtmoOn < 0.5 || r >= uAtmoRt) return vec3(vis);
  return textureLod(uAtmoT, atmoTUv(max(r, uAtmoRg + 1e-6), max(muG, ch)), 0.0).rgb * vis;
}
// the star's light reaching P past the giant: its disc and its air.  The star's disc has a finite size, so the edge is soft;
// the air closes the light down from white through gold and red as the ray sinks toward the cloud tops.
vec3 giantSunT(vec3 P, vec3 L) {
  if (uGiantSun.y < 0.5) return vec3(1.0);
  vec3 d = uGiantB.xyz - P;
  float along = dot(d, L);
  if (along <= 0.0) return vec3(1.0);
  float R = uGiantB.w;
  float h = (length(d - L * along) - R) / R;                     // height of the ray's closest approach over the cloud tops (giant radii)
  float soft = max(uGiantSun.x * along / R, 1e-5);
  float vis = smoothstep(-soft, soft, h);
  if (vis <= 0.0) return vec3(0.0);
  float hh = max(h, 0.0);
  vec3 tau = uGiantAtmoA.rgb * exp(-hh / uGiantAtmoA.a) + vec3(uGiantAtmoB.x * exp(-hh / uGiantAtmoB.y));
  return exp(-tau) * vis;
}
`;

  // ---------------------------------------------------------------------------------------------------- sub-frames
  /**
   * The frame of a body that sits at `centre` (in the engine frame's units) with radius `radius` (same units) and the object ->
   * world matrix `rotation`: the camera expressed in the body's own units, so a renderer that draws "the planet at the origin,
   * radius 1" draws this body.  The view/projection matrices are not rebuilt: the bodies are composited by blending and never
   * write depth.  `scissor` ([x, y, w, h], optional) limits where a full-screen pass draws.
   */
  function subFrame(frame, centre, radius, rotation) {
    const cam = frame.camera, k = 1 / radius;
    const pos = v3.scale(v3.sub(cam.pos, centre), k);
    const camera = Object.assign({}, cam, { pos, near: cam.near * k, far: cam.far * k, distance: v3.len(pos), target: v3.scale(v3.sub(cam.target, centre), k) });
    const inverse = m3.transpose(rotation);
    const sub = Object.create(frame);
    sub.camera = camera;
    sub.rotation = rotation;
    sub.invRotation = inverse;
    sub.scissor = null;
    sub.uniforms = Object.assign({}, frame.uniforms, { uCamPos: pos, uObjToWorld: rotation, uWorldToObj: inverse });
    return sub;
  }

  /** a context whose quality is one tier of detail lower or capped: for a body that is not the subject of the picture */
  function reducedContext(ctx, cap) {
    return Object.create(ctx, {
      quality: { get() { const q = ctx.quality; return cap ? Object.assign({}, q, cap(q)) : q; } },
    });
  }

  // ----------------------------------------------------------------------------------------------------- giant light
  /**
   * What a giant does to a world that is its moon: where it is, how large and how bright it is in that world's sky, and the
   * uniforms the terrestrial shaders read (chunk "terra-giant").  It also gives the moon its rotation (locked to the giant or
   * free).  `focus` is the moon's record; `gas` is the renderer that draws the giant (it knows the equator and the optics).
   */
  class GiantLight {
    constructor(ctx, owner, gas, info) {
      this.ctx = ctx;
      this.owner = owner;
      this.gas = gas;
      this.info = info;
      this.focus = null;       // the moon's record (a world), set by the owner
      this.moonKm = 5000;
      this.shine = 1;
      this.eclipses = true;
      this.clock = 1;
      this.periodH = 24;
    }
    /** everything the moon's shaders need at this instant; P is the moon's position from the giant's centre (giant radii, world) */
    uniformsAt(frame, P) {
      const km = this.info.km, S = km / Math.max(this.moonKm, 1);
      const C = v3.scale(P, -S);                                       // the giant's centre, from the moon's centre, moon radii
      const sky = SYS.giantSky(P, frame.sunDir, this.info.tint, frame.sunAngularRadius);
      const Co = m3.apply(frame.invRotation, C), Lg = v3.normalize(Co);
      const shine = clamp(this.shine, 0, 3), sc = frame.sunColor;
      const light = [sc[0] * sky.light[0] * shine, sc[1] * sky.light[1] * shine, sc[2] * sky.light[2] * shine];
      const o = this.info.spec.gas.optics;
      const HR = o.rayleighHeight, HM = o.hazeHeight, kR = Math.sqrt((2 * Math.PI) / HR), kM = Math.sqrt((2 * Math.PI) / HM);
      const tauR = o.rayleighTau.map((t, i) => (t * o.rayleigh + o.absorb[i] * 0.45) * kR);
      const safe = (a, b) => (b > 1e-6 ? a / b : 0);
      return {
        P, C, S, sky,
        uniforms: {
          uGiantA: [Lg[0], Lg[1], Lg[2], sky.sinTheta],
          uGiantB: [Co[0], Co[1], Co[2], S],
          uGiantColor: light,
          uGiantSun: [frame.sunAngularRadius, this.eclipses ? 1 : 0, 0, 0],
          uGiantAtmoA: [tauR[0], tauR[1], tauR[2], HR],
          uGiantAtmoB: [o.hazeTau * o.haze * kM, HM],
          uGiantRatio: [safe(light[0], sc[0]), safe(light[1], sc[1]), safe(light[2], sc[2])],
        },
      };
    }
    // the interface a terrestrial renderer asks of its sky; a giant drawn by someone else has nothing of its own to build or draw
    get progress() { return 1; }
    isReady() { return true; }
    isComplete() { return true; }
    update() {}
    render() {}
    setSpec() {}
    dispose() {}
    state(frame) {
      const st = this.uniformsAt(frame, this.position(frame.time, frame.sunDir));
      st.eq = this.gas.equator(frame.sunDir);
      return st;
    }
    /** position of the moon from the giant's centre in the world frame (giant radii) */
    position(time, sunDir) {
      const eq = this.gas.equator(sunDir);
      return m3.apply(eq, SYS.orbitPosition(this.focus, time, this.clock));
    }
    /** the moon's object -> world matrix: locked to the giant, or spinning on its own */
    moonRotation(time, sunDir) {
      const eq = this.gas.equator(sunDir);
      const P = m3.apply(eq, SYS.orbitPosition(this.focus, time, this.clock));
      const N = m3.apply(eq, SYS.orbitNormal(this.focus, time, this.clock));
      return SYS.moonRotation(this.focus, P, N, time, this.clock, this.periodH);
    }
  }

  // ------------------------------------------------------------------------------------------------------ sky giant
  /**
   * The giant in a moon world's sky.  It owns a gas renderer for the giant (built from the giant's own spec, lit by the moon
   * world's star) and knows where the giant is: the moon's orbit, from its time, in the giant's equatorial frame.
   */
  class SkyGiant extends GiantLight {
    constructor(ctx, owner, spec) {
      const info = SYS.giantInfo(spec.system.giant);
      super(ctx, owner, null, info);
      this.glu = ctx.glu;
      this.spec = spec;
      const sun = ctx.engine.sunDirection(spec);
      this.lastSun = sun;
      this.sync(spec, sun);
      // the giant is a backdrop: at most the tier's gas size, never the 6k cube of the Max tier
      const qctx = reducedContext(ctx, (q) => ({ gasSize: Math.min(q.gasSize || 1024, 3072) }));
      this.gas = new WS.render.GasRenderer(qctx, this.giantSpec(spec, this.focus));
    }
    /** the settings of this system that the light and the rotation read */
    sync(spec, sun) {
      const sys = spec.system;
      this.moonKm = Math.max(spec.physical?.radiusKm || 5000, 1);
      this.shine = sys.shine;
      this.eclipses = sys.eclipses !== false;
      this.clock = sys.clock;
      this.periodH = SYS.periodHours(sys.moon.orbit, this.info.km, this.info.massEarth);
      this.focus = this.resolveFocus(spec, sun);
    }
    /** the giant's spec: its own, lit by this world's star and sky, with the moons that cast shadows on it */
    giantSpec(spec, focus) {
      const sys = spec.system, g = WS.gen.clone(this.info.spec);
      g.star = WS.gen.clone(spec.star);
      g.sky = WS.gen.clone(spec.sky);
      g.camera = Object.assign({}, g.camera);
      const list = [focus];                                      // this world first: it must always cast its shadow
      if (sys.showSiblings !== false) for (const m of sys.siblings || []) list.push(SYS.normalizeMoon(m, this.info.km));
      // the giant keeps what it has of its own (its swarm of minor moons); the list is this system's
      g.gas.moons = { ...(g.gas.moons || {}), visible: true, clock: sys.clock, shine: sys.shine, eclipses: sys.eclipses !== false, list: list.filter(Boolean).slice(0, SYS.LIMITS.moons) };
      return g;
    }
    /** this world as the giant's moon record (drawn by the main pass: the giant's renderer only lets it cast its shadow) */
    focusRecord(spec, moon) {
      const m = moon || spec.system.moon;
      return SYS.normalizeMoon({ v: 2, kind: 'world', type: 'rock', sizeKm: spec.physical?.radiusKm || 5000, seed: spec.seed || 1, external: true, world: { typeId: spec.typeId, seed: spec.seed || 1, overrides: {} },
        orbit: m.orbit, ecc: m.ecc, peri: m.peri, phase: m.phase, incl: m.incl, node: m.node, retro: m.retro, lock: m.lock, tilt: m.tilt, spinHours: m.spinHours }, this.info.km);
    }
    /** the moon's record at this star (the orbit position is measured from the star's side) */
    resolveFocus(spec, sun) {
      const eq = SYS.equatorOf(this.info.spec.display, this.info.spec.gas, sun);
      return this.focusRecord(spec, SYS.resolveMoon(spec.system, eq, sun));
    }
    get progress() { return this.gas.progress; }
    isReady() { return this.gas.isReady(); }
    isComplete() { return this.gas.isComplete(); }
    update(dt) {
      this.gas.update(dt);
      if (this.gas.needsRedraw) { this.gas.needsRedraw = false; this.owner.needsRedraw = true; }
      // a moved star moves a moon whose position is measured from it
      if (Number.isFinite(this.spec.system.position)) {
        const sun = this.ctx.engine.sunDirection(this.spec);
        if (v3.len(v3.sub(sun, this.lastSun)) > 1e-6) { this.lastSun = sun; this.focus = this.resolveFocus(this.spec, sun); this.pushMoons(); }
      }
    }
    pushMoons() {
      this.gas.spec.gas.moons = this.giantSpec(this.spec, this.focus).gas.moons;
      this.gas.cache = null;
      this.gas.setupMoons();
      this.owner.needsRedraw = true;
    }
    /** a live edit of the system (orbit, shine, clock, siblings); the giant itself is rebuilt by the owner */
    setSpec(spec) {
      this.spec = spec;
      const sun = this.ctx.engine.sunDirection(spec);
      this.lastSun = sun;
      this.sync(spec, sun);
      this.gas.spec.star = WS.gen.clone(spec.star);
      this.pushMoons();
    }
    /** draws the giant (with its rings, its aurora and the moons that are not this world); call before the moon's own passes */
    render(frame, st) {
      const gas = this.gas;
      if (!gas.isReady()) return;
      const rot = gas.rotation(frame.time) || gas.equator(frame.sunDir);
      const sub = subFrame(frame, st.C, st.S, rot);
      const top = 1 + 6 * Math.max(this.info.spec.gas.optics.rayleighHeight, this.info.spec.gas.optics.hazeHeight);
      const ring = this.info.spec.gas.rings?.enabled ? this.info.spec.gas.rings.outer : 1;
      const rect = WS.render.terrestrial.sphereRect(frame, st.C, st.S * Math.max(top, ring + 0.05) * 1.002);
      if (!rect) return;
      sub.scissor = rect;
      gas.render(sub);
    }
    dispose() {
      this.ctx.queue.clear(this.gas);
      this.gas.dispose();
    }
  }

  // ------------------------------------------------------------------------------------------------------ world moon
  const BODY_OCC = 9;     // spheres a world may be hidden by: the giant and the eight bodies its pass draws
  /** how many moon worlds a giant view draws as real worlds, by quality tier: every world record the model allows (SYS.LIMITS.worlds), at every tier;
   *  a tier changes how finely a world is drawn, never whether it is */
  const WORLD_CAP = { low: 2, medium: 2, high: 2, ultra: 2, max: 2 };
  /**
   * Every body of a system is drawn at the quality tier that is on screen: the same cube maps, ray steps, cloud detail and samples as
   * the world you are looking at.  The only limit is memory: the Max tier's 6k cube, times a few worlds, would not fit a GPU, so a body
   * other than the subject stops at Ultra's size (the giant in a moon's sky likewise, see SkyGiant).  Below Max nothing is reduced.
   */
  const memoryGuard = (q) => (q.cubeSize > 2048 ? { cubeSize: 2048, hydroSize: Math.min(q.hydroSize, 384), previewSize: Math.min(q.previewSize, 192) } : {});

  /**
   * What the real worlds of a giant view keep in memory.  A world resident at a tier is its baked cube maps (height, normal, albedo, material, lights,
   * emissive, occlusion and the clouds, with their mips): about 30 bytes a texel of six faces at the tier's cube size (a body other than the subject is
   * held to Ultra's size, see memoryGuard).  `worldsAffordable` is how many may be real at once: a film that goes by many moons has them all baked
   * and finished before it starts, as long as they fit in the budget (`WS.render.worldBudget`, bytes: 4.5 GB, a setting for a machine that can take more
   * or less); two are always allowed, and the rest are the film's to take in turn (see GasRenderer.pinWorlds).
   */
  const worldBytes = (q) => { const size = Math.min(q.cubeSize || 1024, memoryGuard(q).cubeSize || q.cubeSize || 1024); return 6 * size * size * 30; };
  const worldBudget = { bytes: 4.5e9 };
  const worldsAffordable = (q, bytes = worldBudget.bytes) => Math.max(2, Math.min(8, Math.floor(bytes / Math.max(1, worldBytes(q)))));

  /**
   * A moon of the giant that is a real world: a terrestrial renderer of its own, drawn in a sub-frame at the moon's place,
   * lit by the giant as a second light.  Built from a v2 record (kind 'world') of the giant's spec.
   */
  class WorldMoon {
    constructor(ctx, giant, record, giantSpec) {
      this.ctx = ctx;
      this.giant = giant;
      this.key = WorldMoon.key(record, giantSpec);
      this.drawn = false;
      this.needsRedraw = false;
      this.spec = WS.gen.createSpec(record.world.typeId, record.world.seed, SYS.worldOverrides(record, giantSpec));
      this.light = new GiantLight(ctx, this, giant, null);
      this.refresh(record, giantSpec);
      const qctx = reducedContext(ctx, memoryGuard);
      this.renderer = new WS.render.terrestrial.Renderer(qctx, this.spec, { sky: this.light });
    }
    /** everything that follows the record and the giant (its orbit, size, switches): called at birth and whenever a card is edited, since the
     *  world itself (its key) is not rebuilt for those */
    refresh(record, giantSpec) {
      this.record = record;
      const info = { km: giantSpec.physical?.radiusKm || 70000, tint: SYS.meanTint(giantSpec), spec: giantSpec, massEarth: giantSpec.physical?.massEarth || 300 };
      this.radiusRel = SYS.radiusOf(record, info.km);
      const g = giantSpec.gas.moons || {}, light = this.light;
      light.info = info;
      light.focus = record;
      light.moonKm = record.sizeKm;
      light.shine = g.shine ?? 1;
      light.eclipses = g.eclipses !== false;
      light.clock = g.clock ?? 1;
      light.periodH = SYS.periodHours(record.orbit, info.km, info.massEarth);
    }
    static key(record, giantSpec) { return JSON.stringify([record.world, record.sizeKm, giantSpec.star, giantSpec.sky]); }
    get progress() { return this.renderer.progress; }
    isReady() { return this.renderer.isReady(); }
    isComplete() { return this.renderer.isComplete(); }
    update(dt) {
      this.renderer.update(dt);
      if (this.renderer.needsRedraw) { this.renderer.needsRedraw = false; this.giant.needsRedraw = true; }
    }
    /** the moon's place and size in the frame's units (giant radii), and how big it looks (pixels, radius) */
    place(frame) {
      const P = this.light.position(frame.time, frame.sunDir);
      const dist = v3.len(v3.sub(P, frame.camera.pos));
      const px = (this.radiusRel / Math.max(dist, 1e-6)) * (frame.height / 2) / frame.camera.tanHalfFov;
      return { P, dist, px };
    }
    /**
     * draw this world at `place` in the giant's picture.  `bodies` ([{c, r}] in the giant's units) are the spheres that have already
     * been drawn and may stand in front of this world; where one does, the world leaves the pixel as it is (the shader's `bodyInFront`).
     */
    render(frame, place, bodies) {
      const rot = this.light.moonRotation(frame.time, frame.sunDir);
      const sub = subFrame(frame, place.P, this.radiusRel, rot);
      const list = bodies || [], k = 1 / this.radiusRel, data = new Float32Array(BODY_OCC * 4);
      let n = 0;
      for (const b of list) {
        if (n >= BODY_OCC) break;
        const c = m3.apply(sub.invRotation, v3.scale(v3.sub(b.c, place.P), k));      // the sphere in this world's own (object) space
        data.set([c[0], c[1], c[2], b.r * k], n * 4);
        n++;
      }
      sub.uniforms = Object.assign({}, sub.uniforms, { uBodyOcc: data, uBodyOccCount: n });
      this.renderer.render(sub);
    }
    dispose() {
      this.ctx.queue.clear(this.renderer);
      this.renderer.dispose();
    }
  }

  WS.render.subFrame = subFrame;
  WS.render.reducedContext = reducedContext;
  WS.render.GiantLight = GiantLight;
  WS.render.SkyGiant = SkyGiant;
  WS.render.WorldMoon = WorldMoon;
  WS.render.WORLD_CAP = WORLD_CAP;
  WS.render.worldBytes = worldBytes;
  WS.render.worldBudget = worldBudget;
  WS.render.worldsAffordable = worldsAffordable;
  WS.render.memoryGuard = memoryGuard;
})();
