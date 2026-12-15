// Headless embed API for hosting Worldsmith inside external web apps (e.g. SI-Stars).
// Exposes WS.embed:
//   - createViewer(canvas, opts): live interactive WebGL2 planet viewer
//   - bakeEquirect(typeId, seed, overrides, opts): async GPU equirectangular albedo(+clouds) canvas baker
//   - renderThumbnail(typeId, seed, overrides, opts): async GPU 3D thumbnail canvas renderer
//   - listTypes(): all visible Worldsmith planet type descriptors
(function () {
  'use strict';
  const WS = window.WS;

  const EQUIRECT_FS = `
#include "common"
#include "color"
#ifdef SOURCE_2D
uniform sampler2D uAlbedo;
#else
uniform samplerCube uAlbedo;
#endif
#ifdef HAS_CLOUDS
#ifdef CLOUDS_2D
uniform sampler2D uClouds;
#else
uniform samplerCube uClouds;
#endif
#endif
uniform vec2 uSize;
uniform int uWarp;
uniform int uIsSrgb;
uniform float uCloudAlpha;
uniform vec3 uCloudColor;
out vec4 o;

vec3 direction(vec2 px) {
  float lon = (px.x / uSize.x - 0.5) * TAU;
  float lat = (0.5 - px.y / uSize.y) * PI;
  return vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
}

#ifndef SOURCE_2D
vec3 lookup(vec3 d) {
  if (uWarp == 0) return d;
  vec3 p = d / max(max(abs(d.x), abs(d.y)), abs(d.z));
  return sign(p) * (sqrt(1.0 + 3.0 * abs(p)) - 1.0);
}
#endif

void main() {
  // gl_FragCoord.y = 0 is bottom in WebGL; map top-to-bottom so readPixels matches Canvas2D ImageData
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec4 v;
#ifdef SOURCE_2D
  v = textureLod(uAlbedo, vec2(px.x / uSize.x, 1.0 - px.y / uSize.y), 0.0);
#else
  vec3 d = lookup(direction(px));
  v = textureLod(uAlbedo, d, 0.0);
#endif
  vec3 rgb = uIsSrgb == 1 ? v.rgb : linearToSrgb(clamp(v.rgb, 0.0, 1.0));
#ifdef HAS_CLOUDS
  if (uCloudAlpha > 0.001) {
#ifdef CLOUDS_2D
    vec4 cv = textureLod(uClouds, vec2(px.x / uSize.x, 1.0 - px.y / uSize.y), 0.0);
#else
    vec4 cv = textureLod(uClouds, lookup(direction(px)), 0.0);
#endif
    float cover = clamp(max(cv.r, cv.g * 0.65) * uCloudAlpha, 0.0, 0.92);
    rgb = mix(rgb, uCloudColor, cover);
  }
#endif
  o = vec4(clamp(rgb, 0.0, 1.0), 1.0);
}
`;

  function createViewer(canvas, opts = {}) {
    const quality = opts.quality || 'medium';
    const engine = new WS.render.Engine(canvas, { quality });
    engine.settings.hud = 'off';
    engine.settings.animate = opts.animate !== false;
    if (opts.exposure != null) engine.settings.exposure = opts.exposure;
    if (opts.bloom != null) engine.settings.bloom = opts.bloom;

    if (opts.onError) engine.on('error', (err, phase) => opts.onError(err, phase));
    if (opts.onProgress) engine.on('progress', (p) => opts.onProgress(p));
    if (opts.onShown) engine.on('shown', (spec) => opts.onShown(spec));

    let rafId = 0;
    let running = false;
    let lastTs = 0;
    let disposed = false;

    const frame = (ts) => {
      if (!running || disposed) return;
      rafId = requestAnimationFrame(frame);
      const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 1 / 60;
      lastTs = ts;
      try {
        engine.tick(dt);
      } catch (err) {
        if (opts.onError) opts.onError(err, 'tick');
      }
    };

    const start = () => {
      if (running || disposed) return;
      running = true;
      lastTs = 0;
      rafId = requestAnimationFrame(frame);
    };

    const stop = () => {
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const load = async (typeId, seed, overrides = null) => {
      if (disposed) return false;
      const spec = WS.gen.createSpec(typeId, seed, overrides || undefined);
      const ok = await engine.load(spec, { hold: false, keepCamera: false });
      engine.invalidate();
      return ok;
    };

    const setQuality = (q) => {
      if (disposed) return;
      engine.setQuality(q);
      if (engine.spec) {
        engine.load(engine.spec, { keepCamera: true });
      }
    };

    const setSun = (azimuthDeg, elevationDeg) => {
      engine.settings.sunAzimuth = azimuthDeg;
      engine.settings.sunElevation = elevationDeg;
      engine.invalidate();
    };

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      stop();
      engine.clearStash();
      engine.drop('pending');
      engine.drop('instance');
      try {
        const ext = engine.glu?.gl?.getExtension('WEBGL_lose_context');
        ext?.loseContext();
      } catch {}
    };

    return {
      engine,
      load,
      start,
      stop,
      setQuality,
      setSun,
      capture: () => engine.capture(),
      invalidate: () => engine.invalidate(),
      dispose,
    };
  }

  // ---- Shared offscreen baker (single WebGL2 context, serialized async queue) ----
  let bakerEngine = null;
  let bakerCanvas = null;
  let bakerPrograms = new Map();
  let bakerQueue = Promise.resolve();

  function ensureBaker(quality = 'low') {
    if (!bakerEngine || bakerEngine.lost) {
      bakerPrograms.clear();
      bakerCanvas = document.createElement('canvas');
      bakerCanvas.width = 256;
      bakerCanvas.height = 256;
      bakerEngine = new WS.render.Engine(bakerCanvas, { quality });
      bakerEngine.settings.hud = 'off';
      bakerEngine.settings.animate = false;
      bakerEngine.settings.dynamicResolution = false;
      bakerEngine.manual = true;
    } else if (bakerEngine.quality.id !== quality) {
      bakerEngine.setQuality(quality);
    }
    return bakerEngine;
  }

  function getEquirectProgram(glu, flat, hasClouds, cloudsFlat) {
    const key = `${flat ? 1 : 0}_${hasClouds ? 1 : 0}_${cloudsFlat ? 1 : 0}`;
    if (!bakerPrograms.has(key)) {
      bakerPrograms.set(
        key,
        WS.core.Passes.screen(glu, EQUIRECT_FS, {
          name: `embed-equirect-${key}`,
          defines: {
            SOURCE_2D: flat,
            HAS_CLOUDS: hasClouds,
            CLOUDS_2D: cloudsFlat,
          },
        }),
      );
    }
    return bakerPrograms.get(key);
  }

  const nextFrame = () => new Promise((r) => setTimeout(r, 0));

  async function waitBakeComplete(engine, maxSteps = 400) {
    for (let i = 0; i < maxSteps; i++) {
      if (engine.lost || engine.broken) {
        throw new Error(window.__ws?.fatal || 'Worldsmith offscreen WebGL2 context failed during bake');
      }
      engine.tick(1 / 60);
      if (!engine.pending && !engine.creating && engine.instance && engine.instance.isComplete()) {
        return engine.instance;
      }
      if ((i & 3) === 3) await nextFrame();
    }
    throw new Error('Worldsmith bake timed out before completing');
  }

  function pixelsToCanvas(rgba, width, height) {
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    const img = ctx.createImageData(width, height);
    img.data.set(rgba);
    ctx.putImageData(img, 0, 0);
    return out;
  }

  function enqueue(fn) {
    const run = bakerQueue.then(fn, fn);
    bakerQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  function bakeEquirect(typeId, seed, overrides = null, opts = {}) {
    const width = opts.width || 512;
    const height = opts.height || 256;
    const quality = opts.quality || 'low';
    const includeClouds = opts.clouds !== false;

    return enqueue(async () => {
      const engine = ensureBaker(quality);
      const spec = WS.gen.createSpec(typeId, seed, overrides || undefined);
      const ok = await engine.load(spec, { hold: false, keepCamera: false });
      if (!ok) {
        throw new Error(`Worldsmith failed to load "${typeId}" (seed ${seed})`);
      }
      const inst = await waitBakeComplete(engine);
      const maps = typeof inst.getMaps === 'function' ? inst.getMaps() : [];
      const albedo = maps.find((m) => m.name === 'albedo' && m.texture);

      if (!albedo) {
        // Non-spherical families (asteroids, ringworld, dyson, broken, etc.): render a still frame
        engine.sizeOverride = { width, height };
        engine.renderOffline({ samples: 2, index: 0, dt: 0 });
        engine.sizeOverride = null;
        const out = document.createElement('canvas');
        out.width = width;
        out.height = height;
        out.getContext('2d').drawImage(bakerCanvas, 0, 0, width, height);
        return out;
      }

      const cloudsMap =
        includeClouds && spec.family === 'terrestrial'
          ? maps.find((m) => m.name === 'clouds' && m.texture)
          : null;
      const glu = engine.glu;
      const gl = glu.gl;
      const flat = !albedo.texture.cube;
      const hasClouds = !!cloudsMap;
      const cloudsFlat = hasClouds ? !cloudsMap.texture.cube : false;
      const prog = getEquirectProgram(glu, flat, hasClouds, cloudsFlat);
      await WS.core.Passes.ready(glu, [prog]);

      const target = glu.texture2D({ width, height, format: 'rgba8', filter: 'nearest' });
      const pixels = new Uint8Array(width * height * 4);
      try {
        glu.framebuffer([target]);
        glu.resetState();
        gl.viewport(0, 0, width, height);
        const cloudColor = spec.clouds?.color
          ? WS.core.color.hex(spec.clouds.color).map((c) => Math.pow(Math.max(0, Math.min(1, c)), 1 / 2.2))
          : [0.95, 0.97, 1.0];
        const cloudCover = spec.clouds?.enabled === false ? 0 : (spec.clouds?.coverage ?? 0.45);
        const uniforms = {
          uAlbedo: albedo.texture,
          uSize: [width, height],
          uWarp: albedo.warp === 'quadratic' ? 1 : 0,
          uIsSrgb: albedo.colorSpace === 'srgb' ? 1 : 0,
          uCloudAlpha: hasClouds ? Math.min(0.85, cloudCover * 1.1) : 0,
          uCloudColor: cloudColor,
        };
        if (hasClouds) uniforms.uClouds = cloudsMap.texture;
        prog.use().set(uniforms);
        glu.drawFullscreen();
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      } finally {
        target.dispose();
        glu.resetState();
      }
      return pixelsToCanvas(pixels, width, height);
    });
  }

  function renderThumbnail(typeId, seed, overrides = null, opts = {}) {
    const size = opts.size || 128;
    const quality = opts.quality || 'low';
    return enqueue(async () => {
      const engine = ensureBaker(quality);
      const spec = WS.gen.createSpec(typeId, seed, overrides || undefined);
      const ok = await engine.load(spec, { hold: false, keepCamera: false });
      if (!ok) {
        throw new Error(`Worldsmith failed to load "${typeId}" (seed ${seed})`);
      }
      await waitBakeComplete(engine);
      engine.sizeOverride = { width: size, height: size };
      engine.renderOffline({ samples: 2, index: 0, dt: 0 });
      engine.sizeOverride = null;
      const out = document.createElement('canvas');
      out.width = size;
      out.height = size;
      out.getContext('2d').drawImage(bakerCanvas, 0, 0, size, size);
      return out;
    });
  }

  WS.embed = {
    createViewer,
    bakeEquirect,
    renderThumbnail,
    listTypes: () => WS.gen.visibleTypes(),
    getType: (id) => WS.gen.type(id),
  };
})();
