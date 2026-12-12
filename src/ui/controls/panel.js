// The Tune panel: schema-driven groups for the current world type.  Values are patched in small batches so live
// edits stay responsive; the DOM is replaced only when the set of controls actually changes.
(function () {
  'use strict';
  const WS = window.WS;
  const CT = WS.controls;

  const same = (a, b) => (Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((x, i) => same(x, b[i]))
    : typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)) : a === b);
  const decimalsFor = (step) => (!step || step >= 1 ? (step ? 0 : 2) : Math.min(5, Math.ceil(-Math.log10(step) - 1e-6)));
  const safe = (fn, fallback) => { try { return fn(); } catch (e) { WS.reportError?.('controls panel', e); return fallback; } };
  const randomSeed = () => 1 + Math.floor(Math.random() * 999999);

  function createPanel(ui, host, helpers = {}) {
    const { app } = ui;
    const h = ui.h, icon = ui.icon, button = ui.button;
    const colorField = helpers.colorField || ui.colorField;
    const engine = app.engine;
    // the tab panel scrolls, not the groups block; keep its position across DOM rebuilds
    const scroller = host?.classList?.contains('ws-scroll') ? host : host?.closest?.('.ws-scroll') || host;

    const search = h('input', { type: 'search', placeholder: 'Search controls', 'aria-label': 'Search world controls', autocomplete: 'off', spellcheck: 'false' });
    const clear = button({ label: 'Clear search', icon: 'close', iconOnly: true, variant: 'quiet', cls: 'ws-search-clear', onClick: () => { search.value = ''; applyFilter(); search.focus(); } });
    const surprise = button({ label: 'Surprise me', icon: 'dice', title: 'Randomise the unlocked essentials, plates and colours', onClick: surpriseMe });
    const newSeed = button({ label: 'New seed', icon: 'dice', title: 'A new seed, keeping these settings', onClick: () => { queued.clear(); safe(() => app.setSeed(randomSeed())); } });
    const resetAll = button({ label: 'Reset all', icon: 'reset', variant: 'quiet', title: 'Restore every world parameter (a chosen look stays)', onClick: () => { queued.clear(); safe(() => app.resetOverrides()); } });
    const count = h('span', { class: 'ws-count ws-ctl-count' });
    const bar = h('div', { class: 'ws-ctl-toolbar' },
      h('div', { class: 'ws-search ws-ctl-search', role: 'search' }, icon('search'), search, clear),
      h('div', { class: 'ws-ctl-tools', role: 'group', 'aria-label': 'World control actions' }, surprise, newSeed, resetAll, count));
    const groupsEl = h('div', { class: 'ws-ctl-groups' });
    const el = h('div', { class: 'ws-ctl-panel' }, bar, groupsEl);
    if (host?.append) host.append(el);

    const groupViews = new Map();
    const queued = new Map();
    let signature = '', currentSpec = null, baseline = null, baselineKey = '';
    let timer = 0, lastFlush = 0;
    const slow = new Set(); // paths that rebuild the world: declared so, or caught doing it
    let pointerDown = false, pending = null;

    // ---------------- state helpers
    const keyOf = (id) => `tune:${id}`;
    const defaultCollapsed = (id) => !(id === 'signature' || id === 'tectonics');
    const locks = () => (ui.prefs.locks && typeof ui.prefs.locks === 'object' ? ui.prefs.locks : (ui.prefs.locks = {}));
    const locksFor = () => (locks()[app.type] ||= {});
    const isLocked = (path) => !!locksFor()[path];

    // what "unchanged" means: this seed's own world, or that world in the chosen look
    function baseSpec() {
      const look = app.overrides.look;
      const k = `${app.type}|${app.seed}|${look || ''}`;
      if (k !== baselineKey) { baselineKey = k; baseline = safe(() => WS.gen.createSpec(app.type, app.seed, look ? { look } : {}), null); }
      return baseline;
    }
    const modified = (c, spec) => {
      const b = CT.value(baseSpec(), c);
      return b === undefined ? WS.gen.getPath(app.overrides, c.path) !== undefined : !same(CT.value(spec, c), b);
    };
    const rangeOf = (c) => {
      const min = Number.isFinite(c.min) ? c.min : 0;
      const max = Number.isFinite(c.max) ? c.max : 1;
      const step = Number.isFinite(c.step) && c.step > 0 ? c.step : +((max - min) / 200).toPrecision(1) || 0.01;
      return [min, max, step];
    };
    function formatter(c, step) {
      const digits = decimalsFor(step);
      if (typeof c.format === 'function') return (v) => String(c.format(v));
      switch (c.format) {
        case 'int': return (v) => String(Math.round(v));
        case 'pct': return (v) => `${Math.round(v * 100)}%`;
        case 'deg': return (v) => `${Math.round(v)}°`;
        case 'x': return (v) => `${v.toFixed(digits)}×`;
        case 'c': return (v) => `${v.toFixed(step >= 1 ? 0 : 1)} °C`;
        default: return (v) => (Number.isFinite(v) ? v.toFixed(digits) : String(v));
      }
    }
    const normalOptions = (list) => (Array.isArray(list) ? list : []).map((o) => (Array.isArray(o)
      ? { value: o[0], label: String(o[1] ?? o[0]) }
      : o && typeof o === 'object' ? { value: o.value, label: String(o.label ?? o.value) } : { value: o, label: String(o) }));

    // ---------------- editing: throttle live edits, wait out a rebuild after the edit caused one
    function flush() {
      clearTimeout(timer);
      timer = 0;
      if (!queued.size) return;
      const entries = [...queued];
      queued.clear();
      lastFlush = performance.now();
      const changes = entries.filter(([p, v]) => !same(WS.gen.getPath(app.spec, p), v));
      if (!changes.length) return;
      let rebuilt = false;
      const off = engine.on('loading', () => { rebuilt = true; });
      safe(() => app.patchMany(changes));
      off();
      if (changes.length === 1) { if (rebuilt) slow.add(changes[0][0]); else slow.delete(changes[0][0]); }
    }
    function schedule(path, value) {
      queued.set(path, value);
      const rebuilds = slow.has(path) || [...groupViews.values()].some((v) => v.controls.get(path)?.c.cost === 'rebuild');
      if (!rebuilds) { if (!timer) timer = setTimeout(flush, Math.max(0, 90 - (performance.now() - lastFlush))); }
      else { clearTimeout(timer); timer = setTimeout(flush, 330); }
    }
    const commit = (path, value) => { queued.set(path, value); flush(); };
    const resetPath = (path) => { queued.delete(path); safe(() => app.unset(path)); };

    function bulk(entries) {
      flush();
      if (entries.length) safe(() => app.patchMany(entries));
    }
    function surpriseMe() {
      const entries = [];
      for (const id of ['signature', 'tectonics', 'colourway']) {
        const view = groupViews.get(id);
        if (!view) continue;
        for (const [path, entry] of view.controls) {
          if (isLocked(path)) continue;
          const v = CT.randomValue(entry.c);
          if (v !== undefined) entries.push([path, v]);
        }
      }
      bulk(entries);
    }

    // ---------------- fields
    function makeRange(c, raw, label, reset) {
      const path = c.path, [min, max, step] = rangeOf(c);
      // a value stored in one unit and shown in another (radians as degrees): the slider speaks the shown unit, the spec the stored
      const k = Number.isFinite(c.scale) && c.scale > 0 ? c.scale : 1;
      const shown = (x) => (k === 1 ? x : +(x * k).toPrecision(12)), store = (x) => (k === 1 ? x : +(x / k).toFixed(6));
      const fmt = formatter(c, shown(step));
      const fallback = Number.isFinite(c.def) ? c.def : min;
      let auto = !!c.nullable && (raw === null || raw === undefined);
      const v = CT.value(currentSpec, c);
      const options = {
        label, min: shown(min), max: shown(max), step: shown(step), hint: c.hint, value: shown(auto ? fallback : (Number.isFinite(v) ? v : min)),
        format: (x) => (auto ? 'Auto' : fmt(x)),
        onInput: (x) => { auto = false; schedule(path, store(x)); },
        onChange: (x) => { auto = false; commit(path, store(x)); },
        onReset: reset,
      };
      // a curved slider (log, root) maps travel to value its own way; its end points follow the control when the world widens it
      let ends = [shown(min), shown(max)], shape = null;
      if (c.curve) { shape = CT.curve(c.curve, ends[0], ends[1]); options.toPos = shape.toPos; options.fromPos = shape.fromPos; }
      const field = ui.slider(options);
      const set = field.set, setRange = field.setRange;
      field.set = (x) => {
        // the schema's def hides "no override", so ask the spec whether this control is still automatic
        const rawNow = WS.gen.getPath(currentSpec, c.path);
        auto = !!c.nullable && (rawNow === null || rawNow === undefined);
        set(shown(auto ? fallback : Number(x)), true);
      };
      field.setRange = (a, b, s) => {
        if (!shape) return setRange(shown(a), shown(b), shown(s));
        if (shown(a) === ends[0] && shown(b) === ends[1]) return;
        ends = [shown(a), shown(b)];
        shape = CT.curve(c.curve, ends[0], ends[1]);
        options.toPos = shape.toPos;
        options.fromPos = shape.fromPos;
        set(field.value, true);
      };
      return field;
    }
    function makeToggle(c, raw, label, reset) {
      const path = c.path;
      // a switch over a number (0/1 flags) must keep writing numbers
      const numeric = typeof raw === 'number' || (raw == null && typeof c.def === 'number');
      return ui.toggle({
        label, hint: c.hint, value: CT.value(currentSpec, c), onReset: reset,
        onChange: (v) => commit(path, numeric ? +v : v),
      });
    }
    function makeSelect(c, label, reset) {
      const options = normalOptions(c.options);
      const compact = options.length > 1 && options.length <= 4 && options.reduce((n, o) => n + o.label.length, 0) <= 24;
      const ctor = compact ? ui.segmented : ui.selectField;
      return ctor({ label, options, value: CT.value(currentSpec, c), onReset: reset, onChange: (v) => commit(c.path, v) });
    }
    function makeColor(c, label, reset) {
      return colorField({
        label, value: CT.value(currentSpec, c), onReset: reset,
        onInput: (v) => schedule(c.path, v), onChange: (v) => commit(c.path, v),
      });
    }
    function makeSeed(c, raw, label, reset) {
      const path = c.path, lo = Number.isFinite(c.min) ? c.min : 1, hi = Number.isFinite(c.max) ? c.max : 999999;
      let auto = !!c.nullable && (raw === null || raw === undefined);
      const input = h('input', { type: 'number', class: 'ws-ctl-seed-input', min: String(lo), max: String(hi), step: '1', 'aria-label': label, placeholder: c.nullable ? 'Auto' : null });
      const out = h('output', { class: 'ws-field-value' });
      const lab = h('span', { class: 'ws-field-label', title: c.hint || label }, label, h('i', { class: 'ws-mod', 'aria-hidden': 'true' }));
      const dice = button({ label: 'New seed', icon: 'dice', iconOnly: true, variant: 'quiet', cls: 'ws-ctl-seed-btn', title: 'New random seed', onClick: () => { auto = false; commit(path, randomSeed()); } });
      const autoBtn = c.nullable ? button({ label: 'Auto', variant: 'quiet', cls: 'ws-ctl-seed-btn', title: 'Use the seed-generated value', onClick: reset }) : null;
      const el = h('div', { class: 'ws-field ws-ctl-seed' },
        h('div', { class: 'ws-field-head' }, lab, out),
        h('div', { class: 'ws-ctl-seed-row' }, input, dice, autoBtn));
      const read = () => {
        const n = Math.floor(Number(input.value));
        return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
      };
      const paint = () => { out.textContent = auto ? 'Auto' : String(read()); };
      input.addEventListener('input', () => { auto = false; paint(); schedule(path, read()); });
      input.addEventListener('change', () => { auto = false; commit(path, read()); paint(); });
      input.addEventListener('blur', () => { if (auto) input.value = ''; });
      lab.addEventListener('dblclick', reset);
      const set = (v) => {
        const rawNow = WS.gen.getPath(currentSpec, c.path);
        auto = !!c.nullable && (rawNow === null || rawNow === undefined);
        input.value = auto ? '' : String(Number.isFinite(v) ? v : CT.value(currentSpec, c));
        paint();
      };
      set(raw);
      return { el, set, setModified: (m) => el.classList.toggle('is-modified', !!m) };
    }

    function decorate(field, c, path) {
      const lab = field.el.querySelector('.ws-field-label');
      if (lab) {
        if (c.cost === 'rebuild') lab.append(h('i', { class: 'ws-ctl-rebuild', title: 'Rebuilds the world', 'aria-hidden': 'true' }));
        const locked = isLocked(path);
        const lock = h('button', {
          type: 'button', class: 'ws-ctl-lock', 'aria-pressed': String(locked),
          'aria-label': `${locked ? 'Unlock' : 'Lock'} ${c.label || path}`,
          title: 'Lock to exclude this control from randomise',
          ondblclick: (e) => e.stopPropagation(),
          onclick: (e) => {
            e.stopPropagation();
            const map = locksFor();
            if (map[path]) delete map[path]; else map[path] = true;
            ui.save();
            const on = !!map[path];
            lock.setAttribute('aria-pressed', String(on));
            lock.setAttribute('aria-label', `${on ? 'Unlock' : 'Lock'} ${c.label || path}`);
            lock.title = on ? 'Unlock to include this control in randomise' : 'Lock to exclude this control from randomise';
          },
        }, h('i'));
        lab.append(lock);
      }
      // stable keys let a DOM rebuild put keyboard focus back where it was
      field.el.querySelectorAll('button, input, select').forEach((n, i) => { n.dataset.wsCtlKey = `${path}#${i}`; });
    }
    function addField(c, view) {
      if (c.type === 'action') {
        // one button, or a row of them (`buttons`) that wraps when the panel is narrow
        const row = h('div', { class: 'ws-ctl-actions' });
        for (const a of Array.isArray(c.buttons) && c.buttons.length ? c.buttons : [c]) {
          const b = button({ label: a.label, title: a.hint || a.label, onClick: () => { flush(); safe(() => a.run?.(app, ui)); } });
          b.dataset.wsCtlKey = `${view.g.id}:action:${a.label}`;
          row.append(b);
        }
        view.body.append(row);
        return;
      }
      const field = safe(() => {
        const raw = WS.gen.getPath(currentSpec, c.path);
        const label = c.label || String(c.path).split('.').pop();
        const reset = () => resetPath(c.path);
        const type = c.type || (typeof raw === 'boolean' ? 'toggle' : 'range');
        if (type === 'toggle') return makeToggle(c, raw, label, reset);
        if (type === 'select') return makeSelect(c, label, reset);
        if (type === 'color') return makeColor(c, label, reset);
        if (type === 'seed') return makeSeed(c, raw, label, reset);
        return makeRange(c, raw, label, reset);
      }, null);
      if (!field) return;
      decorate(field, c, c.path);
      view.controls.set(c.path, { c, field });
      view.body.append(field.el);
    }

    // ---------------- groups
    const signatureOf = (list) => `${currentSpec?.typeId}:` + list.map((g) => [
      g.id, g.title,
      g.controls.map((c) => [c.path, c.type, Array.isArray(c.options) ? c.options.length : 0].join(':')).join(','),
      g.widget ? 1 : 0, (g.actions || []).map((a) => a.label).join(','),
    ].join('|')).join(';');

    function updateWidget(view) {
      if (view.widget && view.section.el.dataset.collapsed !== 'true') safe(() => view.widget.update(currentSpec));
    }
    function setCollapsed(view, collapsed) {
      view.section.el.dataset.collapsed = String(collapsed);
      view.section.el.querySelector('.ws-section-toggle')?.setAttribute('aria-expanded', String(!collapsed));
      if (!collapsed) updateWidget(view);
    }
    function restoreGroups() {
      for (const [id, view] of groupViews) setCollapsed(view, ui.prefs.collapsed[keyOf(id)] ?? defaultCollapsed(id));
    }
    function applyFilter() {
      const terms = ui.normalise(search.value).split(' ').filter(Boolean);
      let shown = 0;
      for (const [id, view] of groupViews) {
        let hits = 0;
        for (const [path, entry] of view.controls) {
          const match = !terms.length || terms.every((t) => entry.haystack.includes(t));
          entry.field.el.classList.toggle('ws-hidden', !match);
          if (match) hits++;
        }
        const visible = !terms.length || hits > 0;
        view.section.el.classList.toggle('ws-hidden', !visible);
        if (!terms.length) setCollapsed(view, ui.prefs.collapsed[keyOf(id)] ?? defaultCollapsed(id));
        else if (visible) setCollapsed(view, false); // open matches while searching, without touching remembered state
        if (visible) shown++;
      }
      empty.classList.toggle('ws-hidden', shown > 0);
    }
    const empty = h('p', { class: 'ws-note ws-ctl-empty ws-hidden' }, 'No control matches that search.');

    function rebuild(list, sig) {
      const scroll = scroller?.scrollTop || 0;
      const focus = captureFocus();
      signature = sig;
      for (const view of groupViews.values()) safe(() => view.widget?.destroy?.());
      groupsEl.replaceChildren();
      groupViews.clear();
      for (const g of list) {
        const title = g.id === 'signature' ? `${currentSpec?.typeName || currentSpec?.typeId || 'World'} essentials` : g.title;
        const countEl = h('span', { class: 'ws-count' });
        const reset = button({ label: 'Reset group', icon: 'reset', iconOnly: true, variant: 'quiet', cls: 'ws-ctl-group-btn', title: 'Reset the modified controls in this group' });
        const dice = button({ label: 'Randomise group', icon: 'dice', iconOnly: true, variant: 'quiet', cls: 'ws-ctl-group-btn', title: 'Randomise the unlocked controls in this group' });
        const sub = ui.section(ui, keyOf(g.id), title, { collapsed: defaultCollapsed(g.id), action: h('span', { class: 'ws-ctl-group-tools' }, countEl, reset, dice) });
        sub.el.classList.add('ws-subsection', 'ws-ctl-group');
        const view = { g, section: sub, body: sub.body, controls: new Map(), actions: [], widget: null, count: countEl, reset, dice };
        groupViews.set(g.id, view);
        groupsEl.append(sub.el);
        reset.addEventListener('click', () => {
          flush(); // a pending drag must land first, or it would undo the reset
          const paths = [...view.controls].filter(([, e]) => modified(e.c, currentSpec)).map(([p]) => p);
          if (paths.length) safe(() => app.unset(paths));
        });
        dice.addEventListener('click', () => {
          const entries = [];
          for (const [path, entry] of view.controls) {
            if (isLocked(path)) continue;
            const v = CT.randomValue(entry.c);
            if (v !== undefined) entries.push([path, v]);
          }
          bulk(entries);
        });
        sub.el.querySelector('.ws-section-toggle')?.addEventListener('click', () => updateWidget(view));

        let widget = null;
        if (typeof g.widget === 'function') {
          widget = safe(() => g.widget(ui), null);
          if (widget?.el) { view.widget = widget; if (!g.widgetEnd) sub.body.append(widget.el); }
        }
        for (const a of g.actions || []) {
          const b = button({ label: a.label, title: a.hint || a.label, onClick: () => { flush(); safe(() => a.run?.(app, ui)); } });
          b.dataset.wsCtlKey = `${g.id}:action:${a.label}`;
          view.actions.push({ a, b });
          sub.body.append(h('div', { class: 'ws-ctl-actions' }, b));
        }
        for (const c of g.controls || []) {
          addField(c, view);
          const entry = view.controls.get(c.path);
          if (entry) entry.haystack = ui.normalise(`${c.label || ''} ${c.hint || ''} ${c.path}`);
        }
        if (widget?.el && g.widgetEnd) sub.body.append(widget.el);
      }
      if (!list.length) groupsEl.append(h('p', { class: 'ws-note ws-ctl-empty' }, `No controls for this ${currentSpec?.typeName || 'world'} yet.`));
      groupsEl.append(empty);
      if (search.value) applyFilter(); else restoreGroups();
      if (scroller) scroller.scrollTop = scroll;
      restoreFocus(focus);
      update();
    }

    function captureFocus() {
      const a = document.activeElement;
      return a && el.contains(a) && a.dataset.wsCtlKey ? a.dataset.wsCtlKey : null;
    }
    function restoreFocus(key) {
      if (!key) return;
      const node = [...el.querySelectorAll('[data-ws-ctl-key]')].find((n) => n.dataset.wsCtlKey === key);
      if (node && node.offsetParent !== null) node.focus({ preventScroll: true });
    }

    // ---------------- values and chrome
    function update() {
      const spec = currentSpec;
      if (!spec) return;
      const changed = new Set(), total = new Set(); // by path: a plate control may be shown twice
      for (const view of groupViews.values()) {
        let n = 0;
        for (const [path, entry] of view.controls) {
          const v = CT.value(spec, entry.c);
          if (!queued.has(path)) safe(() => {
            entry.field.setRange?.(...rangeOf(entry.c));
            entry.field.set(v);
          });
          const m = modified(entry.c, spec);
          safe(() => entry.field.setModified(m));
          if (m) { n++; changed.add(path); }
          total.add(path);
        }
        view.count.textContent = String(n);
        view.count.title = `${n} modified control${n === 1 ? '' : 's'}`;
        view.count.classList.toggle('is-on', n > 0);
        view.reset.disabled = !n;
        view.dice.disabled = ![...view.controls].some(([p, e]) => !isLocked(p) && CT.randomValue(e.c) !== undefined);
        for (const { a, b } of view.actions) b.disabled = a.when ? !safe(() => !!a.when(spec), false) : false;
        updateWidget(view);
      }
      count.textContent = `${changed.size} changed`;
      count.title = `${changed.size} of ${total.size} controls differ from this seed's defaults`;
      resetAll.disabled = !Object.keys(app.overrides || {}).some((k) => k !== 'look'); // a chosen look alone is nothing to reset
    }

    function render() {
      const spec = app.spec;
      if (!spec) return;
      currentSpec = spec;
      const inst = engine.instance;
      const fresh = !!inst && inst.__spec?.typeId === spec.typeId;
      el.classList.toggle('is-stale', !fresh);
      groupsEl.inert = !fresh;
      groupsEl.style.opacity = fresh ? '' : '0.45';
      if (!fresh) {
        if (!signature) groupsEl.replaceChildren(h('p', { class: 'ws-note ws-ctl-empty' }, 'Waiting for the renderer…'));
        return;
      }
      const list = safe(() => CT.build(spec, inst), []);
      const sig = signatureOf(list);
      if (sig !== signature) {
        // never swap fields under a pointer that is still dragging one
        if (pointerDown) pending = { list, sig };
        else { pending = null; rebuild(list, sig); }
      } else if (!pending) update();
      if (search.value) applyFilter();
    }

    el.addEventListener('pointerdown', () => { pointerDown = true; }, true);
    const release = () => {
      if (!pointerDown) return;
      pointerDown = false;
      if (pending) { const p = pending; pending = null; rebuild(p.list, p.sig); }
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    search.addEventListener('input', applyFilter);

    return {
      el,
      /** the widget of a group, if it has one (it is not opened) */
      widgetOf(id) { return groupViews.get(id)?.widget || null; },
      /** open a group (and remember it open), for a selection that has to show its controls: {el, widget}, or null when this world has no such group */
      reveal(id) {
        const view = groupViews.get(id);
        if (!view) return null;
        if (view.section.el.dataset.collapsed === 'true') { ui.prefs.collapsed[keyOf(id)] = false; ui.save(); setCollapsed(view, false); }
        view.section.el.classList.remove('ws-hidden');
        return { el: view.section.el, widget: view.widget };
      },
      refresh: render,
      onSpec(spec, changedWorld) {
        if (changedWorld) { queued.clear(); clearTimeout(timer); timer = 0; slow.clear(); pending = null; }
        render();
      },
    };
  }

  CT.createPanel = createPanel;
})();
