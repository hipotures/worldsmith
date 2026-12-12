// Control schema (docs/CONTROLS.md): every family and type declares the parameters it offers, in groups.  The Tune
// panel renders WS.controls.build(spec, instance).  Nothing in this file touches the DOM.
//
//   WS.controls.register(scope, (ctx) => [ { id, title?, order?, controls: [control], widget?, widgetEnd?, actions? } ])
//     widget: (ui) => ({el, update(spec), destroy()}) sits at the top of the group; `widgetEnd: true` puts it after the controls instead
//     scope  '*', a family id ('gas'), 'type:<id>', or an array of those.  ctx = { spec, type, family, instance }
//   WS.controls.hide(scope, [path | RegExp])          drop controls that make no sense for a scope
//
//   control = { path, label, type: 'range' | 'toggle' | 'select' | 'color' | 'seed' | 'action' (default 'range'),
//     min, max, step, options: [[value, label] | value], def (value when the spec lacks the path),
//     hint (one sentence), when: (spec, ctx) => boolean, cost: 'live' | 'rebuild',
//     nullable: true (null = automatic), format: 'int' | 'pct' | 'deg' | 'x' | 'c' | (shownValue) => text,
//     random: [lo, hi] | false (range used by "randomise group"),
//     scale: n  (a range is stored in one unit and shown in another: shown = stored * scale, e.g. 180 / Math.PI for radians shown
//                as degrees; min, max, step, def and the sanitizer stay in the stored unit, `format` sees the shown value),
//     curve: 'log' | 'sqrt' | 'cbrt' (the slider's feel: equal steps of travel are equal ratios, or the root of the value, so
//                300 and 25000 both stay usable; 'log' needs min > 0; the stored value is still the plain number) }
//   An 'action' control is a button (run(app, ui)); with `buttons: [{label, hint, run}]` it is a row of them.
(function () {
  'use strict';
  const WS = window.WS;
  const CT = (WS.controls = WS.controls || {});
  const registry = [];
  const hidden = [];

  /** the shared groups: [title, order].  'signature' holds the controls that define the type and always comes first */
  CT.GROUPS = {
    signature: ['Signature', 0], colourway: ['Colourway', 10], tectonics: ['Tectonic plates', 20], continents: ['Continents', 22],
    relief: ['Relief and mountains', 24], volcanism: ['Volcanoes and lava', 26], craters: ['Craters', 28], ice: ['Ice', 30],
    landforms: ['Dunes, canyons and salt', 34], climate: ['Climate', 40], water: ['Seas and coasts', 42], rivers: ['Rivers and erosion', 44],
    surface: ['Ground cover', 50], civilisation: ['Cities and night', 52], atmosphere: ['Atmosphere', 60], clouds: ['Clouds', 62],
    weather: ['Weather systems', 63], aurora: ['Aurora', 66], rings: ['Rings and moons', 70], motion: ['Motion and view', 80],
  };
  /** renderer control group names that belong to a shared group */
  const RENDERER_GROUPS = {
    Atmosphere: 'atmosphere', Clouds: 'clouds', Ocean: 'water', 'Night side': 'civilisation', Aurora: 'aurora', 'Rings and moons': 'rings', Motion: 'motion',
  };

  CT.register = (scope, fn) => registry.push({ scope: [].concat(scope), fn });
  CT.hide = (scope, paths) => hidden.push({ scope: [].concat(scope), paths: [].concat(paths) });

  // 0 = does not apply, 1 = every world, 2 = family, 3 = type: later levels override earlier ones
  const level = (scope, spec) => scope.reduce((n, s) => Math.max(n, s === '*' ? 1 : s === spec.family ? 2 : s === `type:${spec.typeId}` || s === `type:${spec.baseType}` ? 3 : 0), 0);
  const matches = (rule, path) => (rule instanceof RegExp ? rule.test(path) : rule === path);

  // What the terrestrial renderer re-bakes (mirrors REBUILD in render/terrestrial/renderer.js).  The gas giant renderer
  // keeps its own list; for other families a control says `cost` itself.
  const REBUILD = {
    terrestrial: /^(noiseSeed|terrain|climate|hydrology|surface|colorway|ocean\.(enabled|coverage)|clouds\.(coverage|density|style|itcz|subtropics|cyclones|hurricanes|scale|stratocumulus|cumulus|cirrus|streaks|turbulence|orography|banding|storminess|weather|veil|systems)|display\.(tidallyLocked|axialTilt))(\.|$)/,
    gas: /^(noiseSeed|colorway|gas\.(flow|look|bands|storms|wakes|festoons|cirrus|flattening|tiltX|companion|hood|tail|polar|variant|hexColor|ramp|rampMix))(\.|$)/,
  };
  CT.costOf = (family, path) => (REBUILD[family]?.test(path) ? 'rebuild' : 'live');
  // these only change how fast something animates, so a still frame looks identical
  const MOTION_ONLY = new Set([
    'clouds.drift', 'aurora.speed', 'gas.animation.speed', 'gas.animation.period', 'gas.clouds.drift', 'clouds.speed',
    'shadows.speed', 'loom.rings.speed', 'dyson.speed', 'broken.drift', 'shrouded.stormRate',
  ]);
  /** extra paths to report to the renderer: colourways are applied to spec.surface by a finalizer, so they re-bake it */
  CT.aliases = (path) => (/^colorway(\.|$)/.test(path) ? ['surface.palette'] : []);

  CT.value = (spec, c) => {
    const v = WS.gen.getPath(spec, c.path);
    // null means "automatic" on nullable controls; elsewhere it stands for the code's default
    return v === undefined || (v === null && !c.nullable && c.def !== undefined) ? c.def : v;
  };

  /**
   * How a slider maps a value to a position along its track and back: {toPos(v) -> 0..1, fromPos(p) -> v}.  `kind` is 'log'
   * (equal ratios per step of travel; needs min > 0), 'sqrt' or 'cbrt' (the root of the distance from min, which keeps a zero
   * end usable), anything else is linear.  A value read back from a position is rounded to three significant digits, so a
   * stored value is a number a person would type, and always inside [min, max].
   */
  CT.curve = (kind, min, max) => {
    const unit = (p) => Math.min(1, Math.max(0, p));
    const inside = (v) => Math.min(max, Math.max(min, v));
    const tidy = (v) => (Number.isFinite(v) ? Number(v.toPrecision(3)) : v);
    if (kind === 'log' && min > 0 && max > min) {
      const span = Math.log(max / min);
      return { toPos: (v) => unit(Math.log(Math.max(v, min) / min) / span), fromPos: (p) => inside(tidy(min * Math.exp(span * unit(p)))) };
    }
    const e = kind === 'sqrt' ? 2 : kind === 'cbrt' ? 3 : 1, span = max - min || 1;
    return { toPos: (v) => Math.pow(unit((v - min) / span), 1 / e), fromPos: (p) => inside(tidy(min + span * Math.pow(unit(p), e))) };
  };

  /** groups of one world, ordered; every control appears once (plate controls may also be among the essentials)
   *  options.all: keep controls whose `when` is false; options.raw: do not widen ranges/options to fit the spec */
  CT.build = (spec, instance = null, options = {}) => {
    if (!spec) return [];
    const ctx = { spec, type: WS.gen.type(spec.typeId), family: spec.family, instance };
    const groups = new Map(), byPath = new Map();
    const group = (def) => {
      let g = groups.get(def.id);
      if (!g) {
        const [title, order] = CT.GROUPS[def.id] || [def.id, 65];
        groups.set(def.id, (g = { id: def.id, title, order, controls: [], widget: null, actions: [] }));
      }
      if (def.title) g.title = def.title;
      if (def.order !== undefined) g.order = def.order;
      if (def.widget) g.widget = def.widget;
      if (def.widgetEnd) g.widgetEnd = true;
      if (def.actions) g.actions.push(...def.actions);
      return g;
    };
    const add = (g, raw) => {
      const c = Object.assign({ type: 'range' }, raw);
      if (!c.path && c.type !== 'action') return;
      c.path = c.path || `action:${g.id}:${c.label}`;
      const old = byPath.get(c.path);
      // the plate group stays complete beside its map: a type's essentials may repeat one of its controls
      const repeats = old && [old.group, g.id].sort().join() === 'signature,tectonics';
      if (old && !repeats) {
        if (old.group === 'signature' && g.id !== 'signature') return; // the type's own definition wins
        const list = groups.get(old.group).controls;
        if (old.group === g.id) { list[list.indexOf(old.control)] = c; byPath.set(c.path, { group: g.id, control: c }); return; }
        list.splice(list.indexOf(old.control), 1);
      }
      if (c.type !== 'action') c.cost = c.cost || CT.costOf(spec.family, c.path);
      if (g.controls.some((x) => x.path === c.path)) return;
      g.controls.push(c);
      if (!(repeats && old.group === 'signature')) byPath.set(c.path, { group: g.id, control: c });
    };

    const active = registry.map((r) => [level(r.scope, spec), r]).filter(([l]) => l > 0).sort((a, b) => a[0] - b[0]);
    for (const [, r] of active) {
      let list = [];
      try { list = r.fn(ctx) || []; } catch (e) { WS.reportError?.(`controls ${r.scope.join(',')}`, e); }
      for (const def of list) {
        if (!def) continue;
        const g = group(def);
        for (const c of def.controls || []) if (c) add(g, c);
      }
    }
    // whatever else the renderer offers (it knows its own live parameters best)
    let own = [];
    try { own = instance?.controls?.() || []; } catch (e) { WS.reportError?.('renderer controls', e); }
    for (const c of own) {
      if (!c || typeof c.path !== 'string' || byPath.has(c.path)) continue;
      const name = c.group || 'General';
      const id = RENDERER_GROUPS[name] || `r:${name}`;
      // art direction groups of a renderer ("Twilight", "Backlit ring") sit beside the group they refine
      const order = c.path.startsWith('atmosphere.') ? 61 : c.path.startsWith('clouds.') ? 62.5 : 65;
      add(group(groups.has(id) || CT.GROUPS[id] ? { id } : { id, title: name, order }), Object.assign({}, c, { label: String(c.label || c.path).replace(/\s*\(rebakes\)/, '') }));
    }

    const rules = hidden.filter((h) => level(h.scope, spec) > 0).flatMap((h) => h.paths);
    const keep = (c) => {
      if (options.all) return true;
      if (rules.some((rule) => matches(rule, c.path))) return false;
      if (!c.when) return true;
      try { return !!c.when(spec, ctx); } catch { return false; }
    };
    return [...groups.values()]
      .map((g) => Object.assign(g, { controls: g.controls.filter(keep).map((c) => {
        const out = options.raw ? c : fit(spec, c);
        if (!MOTION_ONLY.has(out.path) || /in motion/i.test(out.hint || '')) return out;
        const hint = out.hint ? out.hint.replace(/\s*$/, ' ') : '';
        return Object.assign({}, out, { hint: `${hint}Only shown while the view is in motion.` });
      }) }))
      .filter((g) => g.controls.length || g.widget || g.actions.length)
      .sort((a, b) => a.order - b.order);
  };

  /** presets grow: a range or a list of choices always includes the world's own value */
  function fit(spec, c) {
    const v = CT.value(spec, c);
    if (c.type === 'range' && Number.isFinite(v) && Number.isFinite(c.min) && Number.isFinite(c.max) && (v < c.min || v > c.max)) {
      return Object.assign({}, c, { min: Math.min(c.min, v), max: Math.max(c.max, v) });
    }
    if (c.type === 'select' && (typeof v === 'string' || typeof v === 'number') && Array.isArray(c.options)) {
      if (!c.options.some((o) => (Array.isArray(o) ? o[0] : o?.value ?? o) === v)) {
        const label = String(v).replace(/[-_]/g, ' ').replace(/^./, (m) => m.toUpperCase());
        return Object.assign({}, c, { options: [...c.options, [v, label]] });
      }
    }
    return c;
  }

  /** a random value inside the control's "tasteful" range, or undefined when the control should not be randomised */
  CT.randomValue = (c, rand = Math.random) => {
    if (c.random === false) return undefined;
    if (c.type === 'seed') return 1 + Math.floor(rand() * 999999);
    if (c.type !== 'range' || !Number.isFinite(c.min) || !Number.isFinite(c.max)) return undefined;
    // without an explicit range stay in the middle of the slider, away from broken extremes
    const [lo, hi] = Array.isArray(c.random) ? c.random : [c.min + (c.max - c.min) * 0.15, c.max - (c.max - c.min) * 0.25];
    const step = c.step || (c.max - c.min) / 200;
    const v = lo + (hi - lo) * rand();
    return +Math.min(c.max, Math.max(c.min, Math.round(v / step) * step)).toFixed(6);
  };

  /** a safe copy of untrusted overrides (URL, imported file): plain JSON data only, no prototype keys, bounded.
   *  With a spec, known control paths are also given the control's type and range (numbers clamped, toggles
   *  boolean/0-1, selects from their options, colours valid); wrong values are dropped so the preset stands. */
  const numeric = (v) => (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v));
  const optionValue = (o) => (Array.isArray(o) ? o[0] : o && typeof o === 'object' ? o.value : o);
  const HEX = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  const getAt = (obj, path) => {
    let o = obj;
    for (const k of path.split('.')) {
      if (o === null || typeof o !== 'object' || !Object.prototype.hasOwnProperty.call(o, k)) return { found: false };
      o = o[k];
    }
    return { found: true, value: o };
  };
  const deleteAt = (obj, path) => {
    const parts = path.split('.'), parent = getAt(obj, parts.slice(0, -1).join('.'));
    const o = parts.length === 1 ? obj : parent.found ? parent.value : null;
    if (o && typeof o === 'object') delete o[parts[parts.length - 1]];
  };
  /** the value an override may carry for this control, or undefined when it must be dropped */
  function coerce(c, v, current) {
    if (v === null) return c.nullable || c.def === null ? null : undefined;
    if (c.type === 'toggle') {
      if (typeof v === 'boolean') return v;
      if (v === 'true' || v === 'false') return v === 'true';
      if (v !== 0 && v !== 1) return undefined;
      return typeof current === 'number' || typeof c.def === 'number' ? v : !!v;
    }
    if (c.type === 'select') {
      const list = Array.isArray(c.options) ? c.options : [];
      // options can be filled in by a finalizer (colourway variants): keep the string for the post-finalizer pass
      if (!list.length) return typeof v === 'string' || typeof v === 'number' ? v : undefined;
      const hit = list.find((o) => optionValue(o) === v) ?? (typeof v === 'string' ? list.find((o) => o != null && String(optionValue(o)) === v) : undefined);
      return hit === undefined ? undefined : optionValue(hit);
    }
    if (c.type === 'color') {
      if (typeof v === 'string') return HEX.test(v) ? (WS.core.color?.hex?.(v) ?? v) : undefined;
      if (!Array.isArray(v) || (v.length !== 3 && v.length !== 4) || !v.every((x) => Number.isFinite(x) && x >= 0)) return undefined;
      return v.map((x) => Math.min(1e6, x));
    }
    // a colour in a numeric slot (palette variants write some ocean optics as RGB): keep only a valid RGB array
    if (c.type === 'range' && Array.isArray(v)) {
      return Array.isArray(current) && v.length === current.length && v.every((x) => Number.isFinite(x) && x >= 0) ? v : undefined;
    }
    if (!numeric(v)) return undefined;
    let n = +v;
    if (c.type === 'seed' || c.format === 'int') n = Math.round(n);
    if (Number.isFinite(c.min) && n < c.min) n = c.min;
    if (Number.isFinite(c.max) && n > c.max) n = c.max;
    return n;
  }
  CT.sanitize = (input, spec = null) => {
    let budget = 20000;
    const walk = (v, depth) => {
      if (--budget < 0 || depth > 8) return undefined;
      if (v === null || typeof v === 'boolean') return v;
      if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
      if (typeof v === 'string') return v.length <= 200 ? v : undefined;
      if (Array.isArray(v)) {
        const out = v.slice(0, 512).map((x) => walk(x, depth + 1));
        return out.includes(undefined) || out.includes(null) ? undefined : out;     // no spec list holds a null
      }
      if (typeof v !== 'object') return undefined;
      const out = {};
      for (const k of Object.keys(v)) {
        // (a key may itself be a dotted path, as the system's carried settings are: every part is checked)
        if (k.length > 60 || k.split('.').some((p) => p === '__proto__' || p === 'constructor' || p === 'prototype')) continue;
        const x = walk(v[k], depth + 1);
        if (x !== undefined) out[k] = x;
      }
      return out;
    };
    const out = walk(input, 0);
    if (!out || typeof out !== 'object' || Array.isArray(out)) return {};
    // which type a world is, and so which renderer, controls and recipes apply, comes from the type, never an override
    for (const k of ['typeId', 'baseType', 'derivedType', 'family']) delete out[k];
    // An override may add fields, but it may not replace a trusted object with null, a string or an array: parent
    // branches like terrain or tectonics must stay objects or every control beneath them disappears.
    const sameShape = (src, base) => {
      for (const k of Object.keys(src)) {
        const b = base && typeof base === 'object' ? base[k] : undefined, v = src[k];
        if (v === null && k === 'tint') continue;     // a sky may have no tint of its own, and a moon takes its giant's sky as it is
        if (b !== null && typeof b === 'object' && !Array.isArray(b) && !ArrayBuffer.isView(b)) {
          if (v === null || typeof v !== 'object' || Array.isArray(v) || ArrayBuffer.isView(v)) delete src[k];
          else sameShape(v, b);
        } else if (Array.isArray(b)) {
          const record = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
          if (!Array.isArray(v) || (b.length && b.every(record) && !v.every(record))) delete src[k];
        } else if (b !== undefined && b !== null && typeof b !== 'object' && v !== null && typeof v !== typeof b) delete src[k];
      }
    };
    if (spec && typeof spec === 'object') sameShape(out, spec);
    if (!spec || typeof spec !== 'object' || !WS.gen?.clone || !WS.gen?.deepMerge) return out;
    // Build the schema with the overrides applied, so toggles that reveal further controls are seen too.
    const draft = WS.gen.clone(spec);
    WS.gen.deepMerge(draft, out);
    draft.typeId = spec.typeId; draft.baseType = spec.baseType; draft.typeName = spec.typeName; draft.category = spec.category; draft.family = spec.family;
    const rules = new Map();
    const collect = (s, opts, keepFitted) => {
      for (const g of CT.build(s, null, opts)) for (const c of g.controls || []) {
        if (c.path && c.type !== 'action' && !(keepFitted && rules.has(c.path))) rules.set(c.path, c);
      }
    };
    try {
      // Bounds come from the trusted preset (fit widens them to its own values); the draft only contributes the
      // controls a toggle or a cloud system just revealed, so an override can never widen its own limits.
      collect(spec, { all: true });
      collect(draft, { all: true, raw: true }, true);
    } catch (e) { WS.reportError?.('sanitize schema', e); return out; }
    for (const [path, c] of rules) {
      const got = getAt(out, path);
      if (!got.found) continue;
      const v = coerce(c, got.value, WS.gen.getPath(spec, path));
      if (v === undefined) deleteAt(out, path);
      else WS.gen.setPath(out, path, v);
    }
    // sizes and distances that the statistics divide by: what no control has brought into range must at least be above zero
    for (const k of ['massEarth', 'radiusKm', 'orbitAU', 'yearDays']) if (out.physical && k in out.physical && !(out.physical[k] > 0)) delete out.physical[k];
    return out;
  };
})();
