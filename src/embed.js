// Headless embed API for hosting Worldsmith inside external web apps (e.g. SI-Stars).
// Exposes WS.embed:
//   - createViewer(canvas, opts): live interactive WebGL2 planet viewer
//   - bakeEquirect(typeId, seed, overrides, opts): async GPU equirectangular albedo(+clouds) canvas baker
//   - renderThumbnail(typeId, seed, overrides, opts): async GPU 3D thumbnail canvas renderer
//   - cancelBackgroundBakes(): aborts queued (not-yet-started) background bakes
//   - listTypes() / getType(id): Worldsmith 101-world type catalog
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

  // Track active live viewers so offscreen background bakes never compete with the main viewer's shader compiles/bakes
  const activeViewers = new Set();

  function isAnyViewerBusy() {
    for (const v of activeViewers) {
      if (!v.running) continue;
      const e = v.engine;
      if (!e || e.lost || e.broken) continue;
      if (e.creating || e.pending || !e.instance || !e.instance.isComplete()) return true;
      if (e.glu?.activeCompiles?.().length > 0) return true;
    }
    return false;
  }

  // Some drivers defer pipeline setup until the first draw. Use the same color
  // formats as Baker for these presets, but never render to the visible canvas.
  function warmDraw(g, program, formats) {
    const gl = g.gl, targets = [];
    try {
      g.resetState();
      for (const format of formats) targets.push(g.textureCube({ size: 1, format: format || 'rgba8' }));
      g.framebuffer(targets);
      if (formats.includes(null)) gl.drawBuffers(formats.map((f, i) => f ? gl.COLOR_ATTACHMENT0 + i : gl.NONE));
      // Program.use binds complete dummy textures to all sampler units.
      program.use().set({ uFace: 0, uFaceSize: 1, uCorners: 8, uFootprint: 1.65, uHydroSize: 1, uTecSize: 1 });
      g.drawFullscreen();
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      for (const target of targets) target.dispose();
      g.resetState();
    }
  }

  function createViewer(canvas, opts = {}) {
    const quality = opts.quality || 'medium';
    const engine = new WS.render.Engine(canvas, { quality });
    if (quality === 'low') {
      // Single-pass 256px bake (previewSize === cubeSize skips duplicate base96+hydro96+64px pass, saving ~5s!)
      // with fast 64px hydrology (4x fewer cells than 128px) and clean terminator march/shadow steps.
      engine.quality = {
        ...engine.quality,
        previewSize: 256,
        cubeSize: 256,
        hydroSize: 64,
        marchSteps: 64,
        shadowSteps: 20,
        atmoSteps: 20,
        maxPixels: 1.2e6,
        aaFrames: 12,
      };
    }
    engine.maxFrameTarget = 60;
    engine.queue.fenceTerrain = true;
    engine.hidePrevious = !!opts.hidePrevious;
    let existingPrograms = new Set();
    engine.settings.hud = 'off';
    engine.settings.keptWorlds = opts.keptWorlds ?? 6;
    engine.settings.animate = opts.animate !== false;
    if (opts.exposure != null) engine.settings.exposure = opts.exposure;
    if (opts.bloom != null) engine.settings.bloom = opts.bloom;

    if (opts.onError) engine.on('error', (err, phase) => opts.onError(err, phase));
    if (opts.onProgress) engine.on('progress', (p) => opts.onProgress(p));
    if (opts.onShown) engine.on('shown', (spec) => opts.onShown(spec));

    let rafId = 0;
    let disposed = false;
    const state = { engine, running: false };
    activeViewers.add(state);

    const frame = (ts) => {
      if (!state.running || disposed) return;
      rafId = requestAnimationFrame(frame);
      try {
        // Engine.tick expects a performance.now() timestamp in ms (NOT dt!)
        engine.tick(ts);
      } catch (err) {
        if (opts.onError) opts.onError(err, 'tick');
      }
    };

    const start = () => {
      if (state.running || disposed) return;
      state.running = true;
      engine.last = 0;
      rafId = requestAnimationFrame(frame);
    };

    const stop = () => {
      state.running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const load = async (typeId, seed, overrides = null, loadOpts = {}) => {
      if (disposed) return false;
      stopWarmup();
      if (preparedFor !== JSON.stringify([typeId, seed, overrides]) || isStashed(typeId, seed)) discardLayout();
      existingPrograms = new Set(engine.glu.programs.values());
      const spec = WS.gen.createSpec(typeId, seed, overrides || undefined);
      // Default: hold=false (promote immediately at progressive preview isReady()), stash=true (keep finished worlds in VRAM for 0ms revisit!)
      const hold = !!loadOpts.hold;
      const stash = loadOpts.stash !== false;
      const ok = await engine.load(spec, { hold, stash, keepCamera: !!loadOpts.keepCamera });
      engine.invalidate();
      return ok;
    };

    const clearStash = () => {
      if (disposed) return;
      engine.clearStash();
    };

    const isStashed = (typeId, seed) => {
      if (disposed || !engine.stash) return false;
      return engine.stash.some((inst) => inst.__spec?.typeId === typeId && inst.__spec?.seed === seed && inst.isComplete?.());
    };

    const getDiagnostics = () => ({
      rendererName: engine.glu?.rendererName || '',
      slowCompiler: !!engine.glu?.slowCompiler,
      bakerTimings: engine.instance?.baker?.info?.timings || null,
      pendingAtLayout: engine.instance?.baker?.info?.pendingAtLayout,
      queuedBeforeBase: engine.instance?.baker?.info?.queuedBeforeBase,
      shaders: engine.glu?.compileStats?.() || null,
      warmDraws: completedDraws.slice(),
      newShaders: [...engine.glu.programs.values()].filter(p => !existingPrograms.has(p)).map(p => p.name),
      stashCount: engine.stash?.length || 0,
    });

    // Fungal has its own expensive elevation pass. Keep it behind the two
    // shared variants and any explicit inspector request.
    const warmTypes = ['desert', 'olive-marble', 'fungal'].map(type => ({ type, seed: 42 }));
    let requested = null, preparedFor = null;
    const discardLayout = () => {
      preparedFor = null;
      if (engine.ctx?.preparedLayout) {
        engine.ctx.preparedLayout.cancel();
        engine.ctx.preparedLayout = null;
      }
    };
    const queuePrewarm = (type, seed, overrides) => {
      if (disposed || engine.lost || WS.gen.type(type)?.family !== 'terrestrial' || isStashed(type, seed)) return;
      if (state.running && (engine.pending || engine.creating || !engine.instance?.isComplete())) return;
      const key = JSON.stringify([type, seed, overrides]);
      if (preparedFor === key && engine.ctx?.preparedLayout) return;
      discardLayout();
      const T = WS.gen.terrain;
      const spec = T.applyDefaults(WS.gen.createSpec(type, seed, overrides));
      if (engine.ctx) {
        preparedFor = key;
        engine.ctx.preparedLayout = T.startLayout(spec);
      }
      // Only the latest inspector choice matters. Already submitted GL work cannot be cancelled.
      requested = { type, seed, overrides, spec };
    };
    const draws = [], completedDraws = [];
    let pendingDraw = null;
    const pollDraw = (cancel = false) => {
      if (!pendingDraw) return true;
      const gl = engine.glu.gl;
      const status = gl.clientWaitSync(pendingDraw.fence, 0, 0);
      if (!cancel && status === gl.TIMEOUT_EXPIRED) return false;
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
        completedDraws.push(pendingDraw.label);
        if (completedDraws.length > 12) completedDraws.shift();
      }
      gl.deleteSync(pendingDraw.fence);
      pendingDraw = null;
      return true;
    };
    const stopWarmup = () => {
      pollDraw(true);
      requested = null;
      warmTypes.length = draws.length = 0;
    };
    const pumpPrewarm = () => {
      if (disposed || engine.lost || (state.running && !requested)) return false;
      const g = engine.glu;
      try {
        if (!pollDraw()) return true;
        g.pumpCompiles();
        if (g.compiling.size || g.compileQueue.length) return true;
        if (!g.ext.parallel || g.slowCompiler || g.software) return false;
        if (!state.running && draws.length) {
          const { program, formats, label } = draws.shift();
          warmDraw(g, program, formats);
          const fence = g.gl.fenceSync(g.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          if (!fence) return false;
          pendingDraw = { fence, label };
          g.gl.flush();
          return true;
        }
        if (!requested && !warmTypes.length) return false;
        const T = WS.gen.terrain;
        const { type, seed, overrides, spec: preparedSpec } = requested || warmTypes.shift();
        requested = null;
        const spec = preparedSpec || WS.gen.createSpec(type, seed, overrides);
        const features = T.resolveFeatures(spec);
        const schedule = (stage, source, defines, formats) => {
          const program = g.screenSchedule(source, { name: 'terra-' + stage, defines, priority: 2 });
          // Never set dummy uniforms on a program already used by the viewer.
          if (!state.running && !program.checked) draws.push({ program, formats, label: type + (overrides ? '#' + seed : '') + '/' + stage });
        };
        schedule('elevation', T.elevationSource(T.elevationModules(spec), T.composeFeatures(features, 'elevation')),
          {}, ['r32f', 'rgba8', 'rgba8', 'rgba8', 'rgba8', 'rgba8']);
        const surface = T.surfaceSource(spec, T.composeFeatures(features, 'surface'));
        const formats = ['srgb8a8', 'rgba8', T.surfaceHasEmissive(spec, features) ? 'r11g11b10f' : null,
          T.surfaceHasLights(spec, features) ? 'srgb8a8' : null];
        if (surface.defines.S_GEOLOGY) formats.push('srgb8a8');
        while (!formats.at(-1)) formats.pop();
        schedule('surface', surface.source, surface.defines, formats);
        const clouds = T.cloudSource(spec, T.composeFeatures(features, 'clouds'));
        schedule('clouds', clouds.source, clouds.defines, T.cloudUsesTint(spec) ? ['rgba8', 'rgba8'] : ['rgba8']);
        return true;
      } catch (err) {
        stopWarmup();
        console.warn('Skipping optional terrain warmup', err);
        return false;
      }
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
      discardLayout();
      stopWarmup();
      stop();
      activeViewers.delete(state);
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
      clearStash,
      isStashed,
      getDiagnostics,
      queuePrewarm,
      pumpPrewarm,
      setQuality,
      setSun,
      capture: () => engine.capture(),
      invalidate: () => engine.invalidate(),
      dispose,
    };
  }

  // ---- Shared offscreen baker (single WebGL2 context, serialized rAF-paced queue) ----
  let bakerEngine = null;
  let bakerCanvas = null;
  let bakerPrograms = new Map();
  let bakerQueue = Promise.resolve();
  let bakeGeneration = 0;

  const ORRERY_QUALITY = {
    id: 'low',
    label: 'Orrery',
    cubeSize: 128,
    previewSize: 64,
    hydroSize: 64,
    gasSize: 256,
    marchSteps: 24,
    shadowSteps: 8,
    atmoSteps: 10,
    cloudDetail: 0,
    maxPixels: 5e5,
    meshDetail: 0.35,
    aaFrames: 1,
  };

  function ensureBaker(quality = 'low') {
    if (!bakerEngine || bakerEngine.lost) {
      bakerPrograms.clear();
      bakerCanvas = document.createElement('canvas');
      bakerCanvas.width = 256;
      bakerCanvas.height = 256;
      bakerEngine = new WS.render.Engine(bakerCanvas, { quality: quality === 'orrery' ? 'low' : quality });
      if (quality === 'orrery') bakerEngine.quality = { ...ORRERY_QUALITY };
      bakerEngine.maxFrameTarget = 12;
      bakerEngine.settings.hud = 'off';
      bakerEngine.settings.animate = false;
      bakerEngine.settings.dynamicResolution = false;
      bakerEngine.manual = true;
    } else if (quality === 'orrery') {
      bakerEngine.quality = { ...ORRERY_QUALITY };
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

  const nextRaf = () => new Promise((r) => requestAnimationFrame(r));

  async function waitUntilViewerIdle(gen, maxWaitMs = 15000) {
    const start = performance.now();
    while (isAnyViewerBusy() && performance.now() - start < maxWaitMs) {
      if (gen !== bakeGeneration) return false;
      await nextRaf();
    }
    return gen === bakeGeneration;
  }

  async function waitBakeComplete(engine, gen, timeoutMs = 25000) {
    const start = performance.now();
    while (performance.now() - start < timeoutMs) {
      if (gen !== null && gen !== bakeGeneration) return null;
      if (engine.lost || engine.broken) {
        throw new Error(window.__ws?.fatal || 'Worldsmith offscreen WebGL2 context failed during bake');
      }
      // Pass real performance.now() timestamp AND force=true because bakerEngine.manual === true!
      engine.tick(performance.now(), true);
      if (!engine.pending && !engine.creating && engine.instance && engine.instance.isComplete()) {
        return engine.instance;
      }
      await nextRaf();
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

  function cancelBackgroundBakes() {
    bakeGeneration++;
    if (bakerEngine && !bakerEngine.lost) {
      bakerEngine.drop('pending');
    }
  }

  function bakeEquirect(typeId, seed, overrides = null, opts = {}) {
    const width = opts.width || 512;
    const height = opts.height || 256;
    const quality = opts.quality || 'low';
    const includeClouds = opts.clouds !== false;
    const cancellable = opts.cancellable === true;
    const myGen = cancellable ? bakeGeneration : null;

    return enqueue(async () => {
      if (myGen !== null && myGen !== bakeGeneration) return null;
      if (opts.waitForViewer !== false) {
        const okWait = await waitUntilViewerIdle(myGen ?? bakeGeneration);
        if (myGen !== null && !okWait) return null;
      }
      const engine = ensureBaker(quality);
      const bakeOverrides = { ...(overrides || {}), sky: { kind: 'classic' } };
      const spec = WS.gen.createSpec(typeId, seed, bakeOverrides);
      const ok = await engine.load(spec, { hold: false, keepCamera: false });
      if (!ok) {
        throw new Error(`Worldsmith failed to load "${typeId}" (seed ${seed})`);
      }
      const inst = await waitBakeComplete(engine, myGen);
      if (!inst) return null;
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
        const rawCloudCol = Array.isArray(spec.clouds?.color)
          ? spec.clouds.color
          : typeof spec.clouds?.color === 'string'
            ? WS.core.color.hex(spec.clouds.color)
            : [0.92, 0.95, 1.0];
        const cloudColor = rawCloudCol.map((c) => Math.pow(Math.max(0, Math.min(1, c)), 1 / 2.2));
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
    const size = opts.size || 96;
    const quality = opts.quality || 'low';
    const myGen = opts.cancellable === false ? null : bakeGeneration;

    return enqueue(async () => {
      if (myGen !== null && myGen !== bakeGeneration) return null;
      // Always wait until the live preview viewer has finished loading/compiling
      const okWait = await waitUntilViewerIdle(myGen ?? bakeGeneration);
      if (myGen !== null && !okWait) return null;

      const engine = ensureBaker(quality);
      const bakeOverrides = { ...(overrides || {}), sky: { kind: 'classic' } };
      const spec = WS.gen.createSpec(typeId, seed, bakeOverrides);
      const ok = await engine.load(spec, { hold: false, keepCamera: false });
      if (!ok) {
        throw new Error(`Worldsmith failed to load "${typeId}" (seed ${seed})`);
      }
      const inst = await waitBakeComplete(engine, myGen);
      if (!inst) return null;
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

  /**
   * Single-bake helper for bake-atlas.html: bakes a world ONCE and returns both
   * { equirect: HTMLCanvasElement, thumb: HTMLCanvasElement } (2x faster than separate calls).
   */
  function bakeEquirectAndThumb(typeId, seed, overrides = null, opts = {}) {
    const width = opts.width || 512;
    const height = opts.height || 256;
    const thumbSize = opts.thumbSize || 128;
    const quality = opts.quality || 'orrery';
    const includeClouds = opts.clouds !== false;

    return enqueue(async () => {
      const engine = ensureBaker(quality);
      const bakeOverrides = { ...(overrides || {}), sky: { kind: 'classic' } };
      const spec = WS.gen.createSpec(typeId, seed, bakeOverrides);
      const ok = await engine.load(spec, { hold: false, keepCamera: false });
      if (!ok) throw new Error(`Worldsmith failed to load "${typeId}" (seed ${seed})`);
      const inst = await waitBakeComplete(engine, null);
      if (!inst) return null;

      // 1. Render 3D thumbnail from the already-baked instance
      engine.sizeOverride = { width: thumbSize, height: thumbSize };
      engine.renderOffline({ samples: 2, index: 0, dt: 0 });
      engine.sizeOverride = null;
      const thumb = document.createElement('canvas');
      thumb.width = thumbSize;
      thumb.height = thumbSize;
      thumb.getContext('2d').drawImage(bakerCanvas, 0, 0, thumbSize, thumbSize);

      // 2. Reproject equirectangular albedo(+clouds) from the exact same instance
      const maps = typeof inst.getMaps === 'function' ? inst.getMaps() : [];
      const albedo = maps.find((m) => m.name === 'albedo' && m.texture);
      if (!albedo) {
        engine.sizeOverride = { width, height };
        engine.renderOffline({ samples: 2, index: 0, dt: 0 });
        engine.sizeOverride = null;
        const equirect = document.createElement('canvas');
        equirect.width = width;
        equirect.height = height;
        equirect.getContext('2d').drawImage(bakerCanvas, 0, 0, width, height);
        return { equirect, thumb };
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
        const rawCloudCol = Array.isArray(spec.clouds?.color)
          ? spec.clouds.color
          : typeof spec.clouds?.color === 'string'
            ? WS.core.color.hex(spec.clouds.color)
            : [0.92, 0.95, 1.0];
        const cloudColor = rawCloudCol.map((c) => Math.pow(Math.max(0, Math.min(1, c)), 1 / 2.2));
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
      return { equirect: pixelsToCanvas(pixels, width, height), thumb };
    });
  }

  WS.embed = {
    createViewer,
    bakeEquirect,
    bakeEquirectAndThumb,
    renderThumbnail,
    cancelBackgroundBakes,
    listTypes: () => WS.gen.visibleTypes(),
    getType: (id) => WS.gen.type(id),
  };
})();
