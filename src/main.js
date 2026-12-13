// Application controller + URL parameters. Public API for game integration lives on WS.app.
//
// URL parameters (query or #hash): type, seed, q=low|medium|high|ultra|max, ui=0, shot=1 (frozen, deterministic),
// yaw, pitch, dist, fov (degrees/units), az, el (sun, degrees), t (animation seconds), aa (frames), exposure,
// o=<URI-encoded JSON spec overrides>, system=<id of a starting system> (with seed=; an `o` is laid over it)
//
// Also on WS.app: `cinema` (WS.cinema.Director: play, stop, film, seek, patterns; see src/cinema/director.js) and the
// generative music in WS.audio (select, play, stop, setVolume; it is recorded into videos made with recordVideo).
(function () {
  'use strict';
  const WS = window.WS;
  const DEG = Math.PI / 180;

  class App {
    constructor(engine) {
      this.engine = engine;
      this.type = 'terran';
      this.seed = 1;
      this.overrides = {};
      this.spec = null;
      this.baked = null;        // parsed .planet source, kept across quality changes
      this.listeners = {};
      this.selection = null;    // the body of the world on screen the viewer has selected (see select)
    }
    /** listen to an event ('spec', 'settings', 'baked', 'selection'); returns the function that stops listening */
    on(ev, fn) { (this.listeners[ev] ||= []).push(fn); return () => { this.listeners[ev] = (this.listeners[ev] || []).filter((f) => f !== fn); }; }
    emit(ev, ...a) { for (const f of this.listeners[ev] || []) f(...a); }

    /**
     * The one selected body of the world on screen: null, or {kind: 'giant' | 'swarm'} or {kind: 'moon' | 'sibling' | 'own', index} (a moon of
     * the giant's list, a sibling in a moon's sky, a rocky world's own moon).  Clicking in the view, a card header or [ ] changes it; the view
     * rings it and the Tune panel shows its card (src/ui/pick.js, selection.js).  The main body of a world is no selection.  Emits 'selection'
     * and returns true when it changed.
     */
    select(sel) {
      const pick = WS.ui && WS.ui.pick;
      const next = pick ? pick.normalize(sel) : null;
      if (pick ? pick.same(next, this.selection) : next === this.selection) return false;
      this.selection = next;
      this.emit('selection', next);
      return true;
    }
    clearSelection() { return this.select(null); }

    /** show a planet; returns a promise resolving when the renderer was created */
    show(type = this.type, seed = this.seed, overrides = this.overrides, opts = {}) {
      const wanted = WS.gen.type(type);
      const id = wanted && !wanted.hidden ? wanted.id : 'terran'; // hidden types (not built yet) never open
      const nextSeed = seed >>> 0, nextOverrides = overrides || {};
      if (this.selection && (id !== this.type || nextSeed !== this.seed)) this.select(null);    // another world: what was selected is not in it
      if (!opts.keepBaked && this.baked && (id !== this.type || nextSeed !== this.seed || !sameOverrides(nextOverrides, this.overrides))) this.dropBaked(true);
      this.type = id;
      this.seed = nextSeed;
      this.overrides = nextOverrides;
      this.spec = WS.gen.createSpec(this.type, this.seed, this.overrides);
      this.emit('spec', this.spec);
      this.updateUrl();
      return this.engine.load(this.spec, opts);
    }

    /** forget a baked source; a change of world means the normal procedural bake again */
    dropBaked(notice = false) {
      if (!this.baked) return;
      this.baked = null;
      this.engine.ctx.bakedSource = null;
      this.emit('baked', null);
      if (notice) WS.ui?.instance?.toast?.({ title: 'Baked planet closed', message: 'Switched back to a procedural bake.', timeout: 2400, key: 'baked-drop' });
    }

    /**
     * Open a .planet file: validate it, show the world it describes and use its textures for the surface maps.
     * Header overrides are untrusted and go through WS.controls.sanitize, just like an imported world file.
     * Returns the validated header.
     */
    async openBaked(fileOrBlob, opts = {}) {
      if (!WS.gen.terrain?.baked) throw new Error('The baked planet reader is not available.');
      const blob = fileOrBlob instanceof Blob ? fileOrBlob : new Blob([fileOrBlob]);
      const source = await WS.gen.terrain.baked.read(blob, {
        maxCubeSize: this.engine.glu.maxCubeSize, signal: opts.signal, onProgress: opts.onProgress,
      });
      const type = WS.gen.type(source.header.type);
      if (!type || type.hidden) throw new Error(`Unknown world type "${source.header.type}" in the baked planet.`);
      const raw = source.header.overrides;
      const overrides = WS.controls?.sanitize ? WS.controls.sanitize(raw) : WS.gen.clone(raw);
      // a world baked before its type had a default look was baked in what is now that type's Classic look
      if (overrides.look === undefined && WS.gen.frozenLook?.(type.id, source.header.spec) === 'classic') overrides.look = 'classic';
      const current = WS.gen.createSpec(type.id, source.header.seed, overrides);
      if (!sameSpec(withoutLook(source.header.spec), withoutLook(current))) {
        console.warn('Baked planet: the stored spec differs from this world type/seed/overrides.');
        WS.ui?.instance?.toast?.({ kind: 'error', title: 'Baked planet spec mismatch', message: 'The stored world no longer matches these type, seed and overrides; showing the baked maps anyway.', timeout: 7000, key: 'baked-spec' });
      }
      this.dropBaked();
      this.baked = source;
      this.engine.ctx.bakedSource = source;
      // live edits (light, air, sea colour) keep the baked maps; an edit that needs new maps drops them
      this.engine.beforeRebuild = () => this.dropBaked(true);
      this.emit('baked', source.header);
      try {
        await this.show(type.id, source.header.seed, overrides, { keepCamera: opts.keepCamera !== false, keepBaked: true });
      } catch (e) {
        this.dropBaked();
        throw e;
      }
      return source.header;
    }
    /**
     * Another world type from the list.  A moon in a giant's sky stays in it: its type changes, and the giant, the sun and the moon's size and orbit are kept (only the
     * rest of the world starts afresh, as it does for any world); a giant, or a world with no giant, starts afresh altogether.
     */
    setType(id) {
      const keep = {}, o = this.overrides || {};
      if (o.system && o.system.giant && o.system.giant.enabled && this.spec && this.spec.family !== 'gas' && WS.gen.type(id) && WS.gen.type(id).family === this.spec.family) {
        for (const k of ['system', 'star', 'star2', 'sky']) if (o[k] !== undefined) keep[k] = WS.gen.clone(o[k]);
        if (o.physical && o.physical.radiusKm !== undefined) keep.physical = { radiusKm: o.physical.radiusKm };
      }
      return this.show(id, this.seed, keep);
    }
    /** start again from one of the type's looks (WS.gen.lookOptions): 'default', 'classic' or a look id */
    setLook(id) { return this.show(this.type, this.seed, id && id !== 'default' ? { look: id } : {}); }
    setSeed(seed) { return this.show(this.type, seed, this.overrides, { keepCamera: true }); }
    randomize() { return this.setSeed(1 + Math.floor(Math.random() * 999999)); }
    stepType(step) {
      const list = WS.gen.visibleTypes();
      let i = list.findIndex((t) => t.id === this.type);
      if (i < 0) i = step > 0 ? -1 : 0;
      return this.setType(list[(i + step + list.length) % list.length].id);
    }
    /** change one spec parameter by dotted path, e.g. patch('clouds.coverage', 0.4) */
    patch(path, value) { return this.patchMany([[path, value]]); }
    /** change several parameters at once: [[path, value], ...] — one spec update, at most one rebuild */
    patchMany(entries) {
      for (const [path, value] of entries) WS.gen.setPath(this.overrides, path, value);
      return this.applyOverrides(entries.map((e) => e[0]));
    }
    /** drop the overrides of one or more paths, so they fall back to what the seed generates */
    unset(paths) {
      const list = [].concat(paths);
      for (const path of list) prune(this.overrides, path.split('.'));
      return this.applyOverrides(list);
    }
    applyOverrides(paths) {
      // a look changes the world's starting point, so no renderer can update it in place
      if (paths.includes('look')) { this.dropBaked(true); return this.show(this.type, this.seed, this.overrides, { keepCamera: true }); }
      this.spec = WS.gen.createSpec(this.type, this.seed, this.overrides);
      this.emit('spec', this.spec);
      this.updateUrl();
      return this.engine.updateSpec(this.spec, paths.flatMap((p) => [p, ...(WS.controls?.aliases(p) || [])]));
    }
    /** drop every change of your own; a chosen look stays (pick Default in the Look list to leave it) */
    resetOverrides() { const { look } = this.overrides; return this.show(this.type, this.seed, look ? { look } : {}, { keepCamera: true }); }

    /** put the world's clock at `seconds` of animation time (rotation, clouds, orbits all follow it); false for a bad number */
    setTime(seconds) {
      const t = Number(seconds);
      if (!Number.isFinite(t)) return false;
      this.engine.time = Math.max(0, t);
      this.engine.invalidate();
      return this.engine.time;
    }

    /**
     * Open one of the starting systems (WS.gen.system.PRESETS): a world with a giant in its sky, or a giant with its moons.  It
     * replaces the world on screen, as choosing a look does.  `extra` (overrides) is laid over the system's own.  False for an
     * unknown name.
     */
    openSystem(id, seed = this.seed, extra = null) {
      const start = WS.gen.system?.preset(id, seed);
      if (!start) return false;
      this.systemPreset = { id, type: start.type, seed: start.seed };       // the Tune panel says which system this world began as
      return this.show(start.type, start.seed, extra ? WS.gen.deepMerge(start.overrides, extra) : start.overrides, { keepCamera: false });
    }

    /**
     * Giants and their moons (src/gen/system.js).  Any moon of a giant is a world that can be gone to: visit it, and it becomes the world on screen
     * with the giant in its sky (a body is visited as the world it would be, and goes back as it was if nothing of it was touched).  Leave: the way
     * back to the giant, with whatever was changed in the moon.  Hop: from one moon to another moon of the same giant.  goTo(selection) does whichever
     * of these a click on that body means.  All of them resolve like show(), and return false (with a word to the viewer) when there is nothing to do.
     */
    visitMoon(index) {
      const system = WS.gen.system, list = this.spec?.gas?.moons?.list, rec = Array.isArray(list) ? list[index] : null;
      if (!system || this.spec?.family !== 'gas') return this.noSystem('Only a giant has moons to visit');
      if (!rec) return this.noSystem('There is no such moon');
      const target = system.visit({ type: this.type, seed: this.seed, overrides: this.overrides }, list, index, { ...this.spec, star: this.liveStar(this.spec.star) });
      if (!target) return this.noSystem('This moon could not be visited');
      return this.arrive(target);
    }
    leaveMoon() {
      const system = WS.gen.system;
      if (!system || !this.spec?.system?.giant?.enabled) return this.noSystem('This world has no giant to go back to');
      const target = system.leave(this.spec, this.moonOfView());
      if (!target) return this.noSystem('The way back to the giant could not be found');
      return this.show(target.type, target.seed, target.overrides, { keepCamera: false, hold: true });
    }
    /** from the moon on screen to another moon of its giant: `index` is its place in the world's siblings */
    hopToSibling(index) {
      const system = WS.gen.system;
      if (!system || !this.spec?.system?.giant?.enabled) return this.noSystem('This world has no giant to go back to');
      const target = system.hop(this.spec, this.moonOfView(), index, { ...this.spec, star: this.liveStar(this.spec.star) });
      if (!target) return this.noSystem('This moon could not be visited');
      return this.arrive(target);
    }
    /**
     * What a click on a body of the picture means (a selection, see select): the moon of a giant is visited, the giant in a moon's sky is gone
     * back to, another moon in a moon's sky is hopped to.  False for what has nowhere to go (the swarm, a rocky world's own moons, the world itself).
     */
    goTo(sel) {
      const pick = WS.ui && WS.ui.pick, s = pick ? pick.normalize(sel) : sel;
      if (!s || !pick || !pick.travels(s, this.spec)) return false;
      if (s.kind === 'moon') return this.visitMoon(s.index);
      if (s.kind === 'sibling') return this.hopToSibling(s.index);
      return this.leaveMoon();
    }
    /** the moon world on screen as the generator's leave and hop want it: its own overrides, with the sun as the viewer has aimed it */
    moonOfView() {
      const own = WS.gen.clone(this.overrides), star = this.liveStar(this.spec.star);
      if (star !== this.spec.star) { WS.gen.setPath(own, 'star.azimuth', star.azimuth); WS.gen.setPath(own, 'star.elevation', star.elevation); }
      return { type: this.type, seed: this.seed, overrides: own };
    }
    /** show the moon world a visit made; the moon view measures the orbit from the star's side, so say where the moon is, and the position control shows it and edits it */
    arrive(target) {
      const system = WS.gen.system, sys = target.overrides.system;
      if (!Number.isFinite(sys.position) && Number.isFinite(sys.moon?.phase)) {
        const sun = WS.core.math.v3.fromAzEl((target.overrides.star?.azimuth ?? 48) * DEG, (target.overrides.star?.elevation ?? 12) * DEG);
        const info = system.giantInfo(sys.giant), side = system.starSidePhase(system.equatorOf(info.spec.display, info.spec.gas, sun), sun);
        sys.position = Math.round((((sys.moon.phase - side) / DEG) % 360 + 360) % 360 * 1000) / 1000;
      }
      return this.show(target.type, target.seed, target.overrides, { keepCamera: false, hold: true });     // the picture stays until the new world is finished, and the world left is kept for the way back
    }
    /** the star as the viewer has aimed it (the sun pad), so the world that replaces this one has the same sky */
    liveStar(star) {
      const s = this.engine.settings;
      if (s.sunAzimuth === null && s.sunElevation === null) return star;
      return { ...star, azimuth: s.sunAzimuth ?? star.azimuth, elevation: s.sunElevation ?? star.elevation };
    }
    noSystem(title, message = '') {
      WS.ui?.instance?.toast?.({ title, message, timeout: 3200, key: 'system-nothing' });
      return false;
    }
    setQuality(id) {
      this.engine.setQuality(id);
      this.emit('settings', this.engine.settings);
      return this.engine.load(this.spec, { keepCamera: true });
    }
    setSetting(name, value) {
      this.engine.settings[name] = value;
      this.engine.invalidate();
      this.emit('settings', this.engine.settings);
    }
    /** PNG Blob of the current view. opts: {width, height, longEdge, scale, samples, onProgress, signal} */
    screenshot(opts) {
      if (WS.ui.export?.capture) return WS.ui.export.capture(this, opts).then((r) => r.blob);
      const url = this.engine.capture();
      return url ? fetch(url).then((r) => r.blob()) : Promise.reject(new Error('Nothing to capture yet'));
    }
    /**
     * start a real-time recording of the 3D view (the interface is never captured).
     * opts: {fps, width, height, longEdge, bitrate, filename, format: 'vp9'|'vp8'|'av1'|'h264'|'h265'|'mkv', music}.
     * The selected music (WS.audio) is recorded with it, from its beginning; music: false records the picture alone.
     */
    recordVideo(opts) {
      if (WS.ui.export?.startRecording) return WS.ui.export.startRecording(this, opts);
      return Promise.reject(new Error('Video recording is not available.'));
    }
    updateUrl() {
      try {
        const h = new URLSearchParams({ type: this.type, seed: String(this.seed) });
        if (Object.keys(this.overrides).length) h.set('o', JSON.stringify(this.overrides));
        // the world in the hash must win on reload, so drop any stale copy of it from the query string
        const q = new URLSearchParams(location.search);
        for (const k of ['type', 'seed', 'o', 'system']) q.delete(k);     // a starting system is only how the world began: what is in the hash is the world
        const query = q.toString();
        history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + '#' + h.toString());
      } catch { /* sandboxed frames may forbid history access */ }
    }
  }

  /** deep equality of two JSON-like values (key order must not matter) */
  function sameSpec(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameSpec(v, b[i]));
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameSpec(a[k], b[k]));
  }
  const sameOverrides = (a, b) => sameSpec(a, b);
  /** a spec without its look name: a world baked before looks existed names none, and is the same world */
  const withoutLook = (s) => { if (!s || typeof s !== 'object') return s; const { look, ...rest } = s; return rest; };

  /** delete a nested key and every parent object that becomes empty */
  function prune(obj, parts) {
    const [key, ...rest] = parts;
    if (!obj || typeof obj !== 'object' || !Object.prototype.hasOwnProperty.call(obj, key)) return;
    if (rest.length) {
      prune(obj[key], rest);
      if (obj[key] && typeof obj[key] === 'object' && !Object.keys(obj[key]).length) delete obj[key];
    } else delete obj[key];
  }

  function params() {
    const p = new URLSearchParams(location.search);
    for (const [k, v] of new URLSearchParams(location.hash.replace(/^#/, ''))) if (!p.has(k)) p.set(k, v);
    return p;
  }

  function safeModeUrl() {
    try {
      const u = new URL(location.href);
      u.searchParams.set('safe', '1');
      u.searchParams.set('q', 'low');
      u.searchParams.set('skykind', 'classic');
      return u.href;
    } catch { return '?safe=1&q=low&skykind=classic'; }
  }

  function fail(msg, title = 'Worldsmith could not start.', { showSafeLink = false } = {}) {
    window.__ws.fatal = msg;
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;align-content:center;gap:14px;color:#f4b6a8;font:15px system-ui;padding:32px;text-align:center;white-space:pre-wrap;background:rgba(0,0,0,0.85);z-index:99';
    const text = document.createElement('div');
    text.textContent = title + '\n' + msg;
    d.appendChild(text);
    if (showSafeLink) {
      const a = document.createElement('a');
      a.href = safeModeUrl();
      a.textContent = 'Reload in Safe Mode';
      a.style.cssText = 'display:inline-block;padding:8px 16px;border:1px solid #f4b6a8;border-radius:6px;color:#fff;text-decoration:none;font-size:14px';
      d.appendChild(a);
    }
    document.body.appendChild(d);
  }

  async function boot() {
    const p = params();
    const canvas = document.getElementById('view');
    const shot = p.get('shot') === '1';
    const safe = p.get('safe') === '1';
    const num = (k) => (p.has(k) && p.get(k) !== '' && Number.isFinite(+p.get(k)) ? +p.get(k) : undefined);
    let engine;
    try {
      engine = new WS.render.Engine(canvas, { quality: p.get('q') || (safe ? 'low' : 'high'), safeMode: safe });
    } catch (e) { WS.reportError('startup', e); fail(String(e.message || e), 'Worldsmith could not start.', { showSafeLink: true }); return; }
    let autoSafe = false;
    if (engine.glu.software && !p.get('q') && !safe) {
      engine.setQuality('low');
      engine.settings.safeMode = true;
      autoSafe = true;
    }
    const app = new App(engine);
    WS.app = app;
    window.__ws.app = app;
    if (WS.cinema?.Director) app.cinema = new WS.cinema.Director(app);
    // the music takes its seed and its mood from the world on screen
    app.on('spec', (spec) => { try { WS.audio?.setWorld?.(spec); } catch (e) { WS.reportError('music', e); } });

    if (p.get('skyonly') === '1') engine.settings.skyOnly = true;     // development: the sky without the world (see docs/SKY.md)
    if (num('az') !== undefined) engine.settings.sunAzimuth = num('az');
    if (num('el') !== undefined) engine.settings.sunElevation = num('el');
    if (num('exposure') !== undefined) engine.settings.exposure = num('exposure');
    if (shot) {
      engine.settings.animate = false;
      engine.time = num('t') ?? 0;
      engine.settleFrames = num('aa') ?? 8;
    }
    let placed = false; // URL camera applies to the world named in the URL only, not to later ones
    engine.on('shown', () => {
      if (placed) return;
      placed = true;
      const view = {};
      if (num('yaw') !== undefined) view.yaw = num('yaw') * DEG;
      if (num('pitch') !== undefined) view.pitch = num('pitch') * DEG;
      if (num('dist') !== undefined) view.distance = num('dist');
      if (num('fov') !== undefined) view.fov = num('fov');
      if (Object.keys(view).length) engine.camera.place(view);
    });
    engine.on('settled', () => { window.__ws.ready = true; });
    engine.on('error', (e, phase) => { if (phase === 'context') fail(e.message, 'Worldsmith stopped drawing.', { showSafeLink: true }); });
    engine.on('loading', () => { window.__ws.ready = false; });

    let overrides = {};
    if (p.get('o')) {
      try { overrides = JSON.parse(p.get('o')); overrides = WS.controls?.sanitize(overrides) ?? overrides; } catch (e) { console.warn('bad overrides', e); }
    }
    // development: skykind=cosmos|classic|<kind>, skylayers=galaxy,nebula,stars,lens, skycfg=<JSON laid over the intent of the modules> (docs/SKY.md)
    const skyOver = {};
    if (p.get('skykind')) skyOver.kind = p.get('skykind');
    if (p.get('skylayers')) skyOver.layers = p.get('skylayers');
    if (p.get('skycfg')) { try { skyOver.cosmos = JSON.parse(p.get('skycfg')); } catch (e) { console.warn('bad skycfg', e); } }
    if (Object.keys(skyOver).length) overrides = WS.gen.deepMerge(overrides, { sky: skyOver });
    if (!shot && p.get('ui') !== '0' && WS.ui.init) {
      try { WS.ui.init(app); } catch (e) { WS.reportError('ui', e); }
      if (autoSafe) {
        WS.ui?.instance?.toast?.({
          title: 'Safe Mode enabled',
          message: `Software graphics detected (${engine.glu.rendererName || 'software renderer'}). Running at Low quality; enable hardware acceleration for full detail.`,
          timeout: 9000,
          key: 'software-gl',
        });
      }
    }
    const loop = (now) => { // one bad frame must not stop the app
      requestAnimationFrame(loop);
      try { app.cinema?.update(now); } catch (e) { WS.reportError('cinema', e); app.cinema?.stop('error'); } // the director moves the camera, then the engine draws
      engine.tick(now);
    };
    requestAnimationFrame(loop);
    const seed = num('seed') ?? (shot ? 1 : 7);
    // system=<id> opens a starting system (an unknown name is ignored); the `o` overrides are laid over it
    const opened = p.get('system') ? app.openSystem(p.get('system'), seed, overrides) : false;
    await (opened === false ? app.show(p.get('type') || 'terran', seed, overrides) : opened);
  }

  WS.App = App;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
