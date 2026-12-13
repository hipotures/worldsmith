// Automated render passes manager: plans minimal shader variants and manages async compilation, fallbacks, and stages.
(function () {
  'use strict';
  const WS = window.WS;

  function stableKey(obj) {
    if (!obj) return '';
    return Object.keys(obj).sort().map((k) => `${k}=${obj[k]}`).join(',');
  }

  function compactDefines(raw) {
    const out = {};
    for (const [k, v] of Object.entries(raw || {})) {
      if (v === false || v === undefined || v === null || v === 0) {
        if (k === 'CLOSE_KIND' && v === 0) out[k] = 0;
        continue;
      }
      out[k] = v === true ? 1 : v;
    }
    return out;
  }

  /**
   * Computes the minimal set of shader defines and pass flags for a terrestrial world.
   * Pure JS (no WebGL), safe to run in Node tests.
   */
  function terrestrialPlan(spec, params, quality, opts = {}) {
    const p = params || {};
    const q = quality || {};
    const airless = !p.atmosphere?.enabled;
    const hasLiquid = !!p.ocean?.enabled || (spec.hydrology?.enabled !== false && spec.hydrology?.rivers?.liquid !== false);
    const craterDensity = spec.terrain?.craters?.density ?? 0;
    const craterDetail = spec.terrain?.iceShell?.enabled
      ? Math.min(0.35, craterDensity)
      : Math.max(0, Math.min(1.1, craterDensity * 0.9 + (airless ? 0.35 : 0)));
    const hasCraters = craterDetail > 0;
    const hasIceDetail = !!spec.terrain?.iceShell?.enabled;
    const hasGeology = !!(spec.surface?.geology && opts.hasBed);
    const hasEmissive = !!(spec.terrain?.lava?.enabled || (spec.terrain?.features || []).length > 0 || (spec.terrain?.volcanoes?.activity ?? 0) > 0);
    const hasLights = !!((spec.surface?.civilization ?? 0) > 0 || (spec.terrain?.features || []).length > 0 || (p.night?.pulse ?? 0) > 0);
    const hasClouds = !!(p.clouds?.enabled && p.clouds.opacity > 0 && p.clouds.amount > 0);
    const hasRings = !!p.rings?.enabled;

    const base = WS.gen?.baseOf ? WS.gen.baseOf(spec) : spec.typeId;
    const closeTypes = WS.CLOSE_TYPES || new Set();
    const r2 = opts.closeR2 || WS.closeR2 || { mid: true, dunes: true, litho: true, types: true, extra: true };

    let closeKind = 0;
    if (base === 'barren') closeKind = 1;
    else if (r2.types !== false && spec.terrain?.lava?.enabled) closeKind = 3;
    else if (r2.types !== false && spec.terrain?.iceShell?.enabled) closeKind = 2;
    else if (airless) closeKind = 1;
    else if (r2.types !== false && spec.hydrology?.enabled === false && craterDetail > 0.15) closeKind = 1;

    let needCloseup = false;
    if (q.id !== 'low' && !opts.safeMode && (opts.closeAll || spec.shading?.closeup !== false)) {
      if (base === 'barren') {
        needCloseup = !spec.terrain?.iceShell?.enabled && airless && hasCraters;
      } else if (r2.types !== false) {
        needCloseup = (closeTypes.has(base) || !!opts.closeAll) && !(closeKind === 1 && !hasCraters);
      } else {
        needCloseup = (closeTypes.has(base) || !!opts.closeAll) && !spec.terrain?.iceShell?.enabled &&
          ((!airless && spec.hydrology?.enabled !== false && !spec.terrain?.lava?.enabled) || (airless && hasCraters));
      }
    }

    const orbitDefines = compactDefines({
      GIANT: opts.hasGiant ? 1 : 0,
      AIRLESS: airless ? 1 : 0,
      HAS_LIQUID: hasLiquid ? 1 : 0,
      CRATERS: hasCraters ? 1 : 0,
      ICE_DETAIL: hasIceDetail ? 1 : 0,
      GEOLOGY: hasGeology ? 1 : 0,
      HAS_EMISSIVE: hasEmissive ? 1 : 0,
      HAS_LIGHTS: hasLights ? 1 : 0,
      HAS_CLOUDS: hasClouds ? 1 : 0,
      HAS_RINGS: hasRings ? 1 : 0,
    });

    const closeupDefines = needCloseup
      ? compactDefines({
          ...orbitDefines,
          CLOSEUP: 1,
          CLOSE_KIND: closeKind,
          CLOSE_R1_DUNES: r2.dunes === false ? 1 : 0,
          CLOSE_LITHO: r2.litho !== false && !hasGeology ? 1 : 0,
        })
      : null;

    return {
      orbitDefines,
      closeupDefines,
      orbitKey: stableKey(orbitDefines),
      closeupKey: closeupDefines ? stableKey(closeupDefines) : '',
      closeKind,
      needCloseup,
      needAurora: !airless && (p.aurora?.intensity ?? 0) > 0,
      needRings: hasRings,
      needMoons: (p.moons || []).length > 0,
      needComposite: true,
    };
  }

  /**
   * Computes the minimal ordered multi-pass bake plan and pixel defines for a cosmos sky.
   * Pure JS (no WebGL), safe to run in Node tests.
   */
  function cosmosSkyPlan(layout, opts = {}) {
    if (opts.safeMode) {
      return { mode: 'classic', hasLens: false, passes: [], pixelDefines: undefined, key: 'classic' };
    }
    const u = layout?.uniforms || {};
    const mask = u.uLayers ?? 15;
    const hasLens = ((mask & 8) !== 0) && (u.uLensKind ?? 0) > 0.5;
    const ids = [];
    if (mask & 1) ids.push('galaxy');
    if (mask & 2) ids.push('nebula');
    if (mask & 4) ids.push('stars');
    if (hasLens) ids.push('lens');
    if (!ids.length) ids.push('void');
    const passes = ids.map((id, i) => ({
      id,
      first: i === 0,
      last: i === ids.length - 1,
      hasLens,
      name: `sky-bake-${id}${hasLens ? '-lens' : ''}`,
    }));
    const pixelDefines = hasLens ? { COSMOS: 1, HAS_LENS: 1 } : { COSMOS: 1 };
    return {
      mode: 'cosmos',
      hasLens,
      passes,
      pixelDefines,
      key: `cosmos:${ids.join('+')}:${hasLens ? 1 : 0}`,
    };
  }

  function ringworldPlan(quality, opts = {}) {
    return {
      needNear: !opts.safeMode && quality?.id !== 'low',
      deferNear: true,
    };
  }

  /**
   * Coordinates shader compilation, readiness promotion, optional pass fallbacks, and stage execution.
   */
  class Manager {
    constructor(glu, defs) {
      this.glu = glu;
      this.entries = new Map();
      this.order = [];
      for (const def of defs) {
        const entry = {
          def,
          needed: false,
          desiredKey: null,
          readyKey: null,
          readyProgram: null,
          pendingKey: null,
          pendingProgram: null,
          pendingSince: 0,
          degraded: false,
          error: null,
        };
        this.entries.set(def.id, entry);
        this.order.push(entry);
      }
    }

    sync(state) {
      let changed = false;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      for (const entry of this.order) {
        const def = entry.def;
        const needed = def.needed ? !!def.needed(state) : true;
        entry.needed = needed;
        if (!needed) {
          entry.desiredKey = null;
          entry.pendingKey = null;
          entry.pendingProgram = null;
          entry.degraded = false;
          continue;
        }
        if (def.readyGate && !def.readyGate(state, this)) continue;

        const spec = def.program(state);
        if (!spec || !spec.fs) continue;
        const key = `${spec.name || def.id}|${stableKey(spec.defines)}|${spec.vs ? 'vs' : 'fs'}`;
        if (key !== entry.desiredKey) {
          entry.desiredKey = key;
          entry.degraded = false;
          entry.error = null;
        }

        if (entry.readyKey !== key && entry.pendingKey !== key && !entry.degraded) {
          const priority = typeof def.priority === 'function' ? def.priority(state) : (def.priority ?? 1);
          const opts = {
            defines: spec.defines,
            name: spec.name || def.id,
            priority,
            heavy: !!def.heavy,
          };
          const prog = spec.vs
            ? this.glu.schedule(spec.vs, spec.fs, opts)
            : this.glu.screenSchedule(spec.fs, opts);
          entry.pendingKey = key;
          entry.pendingProgram = prog;
          entry.pendingSince = now;
        }

        if (entry.pendingProgram) {
          const prog = entry.pendingProgram;
          if (prog.ready()) {
            try {
              prog.check();
              entry.readyProgram = prog;
              entry.readyKey = entry.pendingKey;
              entry.pendingProgram = null;
              entry.pendingKey = null;
              entry.degraded = false;
              changed = true;
            } catch (e) {
              if (def.optional && !e.contextLost) {
                entry.degraded = true;
                entry.error = e;
                entry.pendingProgram = null;
                entry.pendingKey = null;
                if (WS.reportError) WS.reportError(`Optional pass "${def.id}" degraded`, e);
              } else {
                throw e;
              }
            }
          } else if (def.optional && def.timeoutMs && now - entry.pendingSince > def.timeoutMs) {
            entry.degraded = true;
            entry.error = new Error(`Pass "${def.id}" timed out after ${def.timeoutMs} ms`);
            entry.pendingProgram = null;
            entry.pendingKey = null;
            if (WS.reportError) WS.reportError(`Optional pass "${def.id}" timed out; using fallback`);
          }
        }
      }
      return { changed };
    }

    programOf(id, seen = new Set()) {
      if (seen.has(id)) return null;
      seen.add(id);
      const entry = this.entries.get(id);
      if (!entry) return null;
      if (entry.readyProgram && !entry.degraded) return entry.readyProgram;
      if (entry.def.fallback) return this.programOf(entry.def.fallback, seen);
      return null;
    }

    isReady(id) {
      const entry = this.entries.get(id);
      return !!(entry && entry.readyProgram);
    }

    isSettled(id) {
      const entry = this.entries.get(id);
      if (!entry) return true;
      if (!entry.needed || entry.degraded) return true;
      return !entry.pendingProgram && !!entry.readyProgram;
    }

    execute(stage, ctx, state) {
      for (const entry of this.order) {
        const def = entry.def;
        if (def.stage !== stage || !entry.needed) continue;
        if (def.active && !def.active(state)) continue;
        const prog = this.programOf(def.id);
        if (prog && def.run) def.run(ctx, prog, state);
      }
    }

    inspect() {
      return {
        passes: this.order.map((e) => {
          let status = 'unused';
          if (e.needed) {
            if (e.degraded) status = 'degraded';
            else if (e.pendingProgram) status = e.pendingProgram.status || 'compiling';
            else if (e.readyProgram) status = 'ready';
            else status = 'gated';
          }
          const prog = e.pendingProgram || e.readyProgram;
          return {
            id: e.def.id,
            stage: e.def.stage,
            needed: e.needed,
            status,
            program: prog ? prog.name : null,
            compileMs: e.readyProgram ? e.readyProgram.compiledMs : null,
            fallback: e.def.fallback || null,
          };
        }),
      };
    }
  }

  WS.core.Passes = { terrestrialPlan, cosmosSkyPlan, ringworldPlan, Manager };
})();
