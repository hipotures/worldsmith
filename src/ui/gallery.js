// World atlas: all types for one seed. Thumbnails are rendered progressively by a second, low quality engine on a
// private canvas (visible cards first, cached per seed) while the main view is suspended, so nothing competes.
(function () {
  'use strict';
  const WS = window.WS;
  const UI = WS.ui;

  const WIDTH = 440, HEIGHT = 330; // 4:3, about 2x the card size
  const SAMPLES = 8;
  const FRAMING = 1.2;             // pull the default camera back so a globe has air around it
  const TIMEOUT = 45000;           // give up (or take what there is) after this long
  const KEEP_SEEDS = 6;

  function create(ui) {
    const { app, h } = ui;
    let seed = app.seed >>> 0;
    let open = false, thumb = null, canvas = null, broken = false, job = null;
    let raf = 0, extra = 0, held = false, returnFocus = null;
    const cache = new Map(); // seed -> Map(typeId -> {url, failed, pending})
    const cards = new Map();
    const order = [];

    const total = WS.gen.visibleTypes().length;
    const status = h('span', { role: 'status' });
    const search = h('input', { type: 'text', placeholder: 'Filter worlds', 'aria-label': 'Filter worlds', autocomplete: 'off', spellcheck: 'false' });
    const seedInput = h('input', { type: 'text', inputmode: 'numeric', maxlength: '40', 'aria-label': 'Atlas seed', autocomplete: 'off', spellcheck: 'false' });
    const mini = (name, label, onClick) => h('button', { type: 'button', title: label, 'aria-label': label, onclick: onClick }, UI.icons.el(name));
    const meterFill = h('i');
    const scroll = h('div', { class: 'ws-gallery-scroll ws-scroll' });
    const empty = h('div', { class: 'ws-empty ws-hidden' }, 'No world matches the filter.');
    const sections = [];

    for (const [category, types] of ui.typesByCategory()) {
      const grid = h('div', { class: 'ws-gallery-grid' });
      const count = h('span', { class: 'ws-count' }, String(types.length));
      const section = { el: h('section', { class: 'ws-gallery-section', 'aria-label': category }, h('h3', null, h('span', { class: 'ws-kicker' }, ui.categoryLabel(category)), h('i'), count), grid), count, cards: [] };
      for (const type of types) {
        const shot = h('img', { class: 'ws-card-shot', alt: '', draggable: 'false' });
        const note = h('span', { class: 'ws-card-note' });
        const dot = h('i');
        dot.style.background = type.swatch;
        const el = h('button', { type: 'button', class: 'ws-card', title: type.description, 'data-id': type.id, 'aria-label': `${type.name}. ${type.description}` },
          h('div', { class: 'ws-card-thumb' }, UI.icons.world(type.id, 'ws-card-icon'), shot, note),
          h('div', { class: 'ws-card-name' }, dot, h('span', null, type.name)));
        const card = { type, el, shot, note, match: ui.matcher(type), visible: true };
        el.addEventListener('click', () => choose(type.id));
        cards.set(type.id, card);
        order.push(card);
        section.cards.push(card);
        grid.append(el);
      }
      sections.push(section);
      scroll.append(section.el);
    }
    scroll.append(empty);

    const closeButton = ui.button({ label: 'Close atlas (Esc)', icon: 'close', iconOnly: true, onClick: () => hide() });
    const el = h('div', { class: 'ws-gallery', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'World atlas' },
      h('div', { class: 'ws-gallery-head' },
        h('div', { class: 'ws-gallery-title' }, h('h2', null, 'World atlas'), status),
        h('div', { class: 'ws-search' }, UI.icons.el('search'), search),
        h('div', { class: 'ws-group-box ws-seed' }, h('label', null, h('span', null, 'SEED'), seedInput),
          mini('minus', 'Previous seed', () => setSeed(seed - 1)), mini('plus', 'Next seed', () => setSeed(seed + 1)), mini('dice', 'Random seed', () => setSeed(1 + Math.floor(Math.random() * 999999)))),
        closeButton),
      h('div', { class: 'ws-gallery-meter' }, meterFill),
      scroll);
    el.inert = true;

    const bucket = (s = seed) => {
      let m = cache.get(s);
      if (!m) {
        m = new Map();
        cache.set(s, m);
        while (cache.size > KEEP_SEEDS) {
          const [old, entries] = cache.entries().next().value;
          for (const e of entries.values()) if (e.url?.startsWith('blob:')) URL.revokeObjectURL(e.url);
          cache.delete(old);
        }
      }
      return m;
    };

    function paint(card) {
      const entry = bucket().get(card.type.id);
      if (entry?.url) {
        if (card.shot.getAttribute('src') !== entry.url) card.shot.src = entry.url;
        card.el.classList.add('is-ready');
      } else {
        card.el.classList.remove('is-ready');
        card.shot.removeAttribute('src');
      }
      card.note.textContent = entry?.failed ? 'No preview' : entry?.missing ? 'Renderer pending' : '';
      card.el.classList.toggle('is-rendering', job?.card === card && job.seed === seed);
      if (card.type.id === app.type) card.el.setAttribute('aria-current', 'true'); else card.el.removeAttribute('aria-current');
    }
    function progress() {
      const done = bucket().size;
      meterFill.style.transform = `scaleX(${done / total})`;
      meterFill.style.opacity = done >= total ? '0' : '1';
      status.textContent = broken ? `${total} types · previews unavailable (no second graphics context)` : done >= total ? `${total} types · seed ${seed}` : `${total} types · seed ${seed} · rendering ${done + 1} of ${total}`;
    }
    function refresh() {
      if (document.activeElement !== seedInput) seedInput.value = String(seed);
      for (const card of order) paint(card);
      progress();
    }

    function ensureEngine() {
      if (thumb || broken) return thumb;
      try {
        canvas = document.createElement('canvas');
        canvas.width = WIDTH;
        canvas.height = HEIGHT;
        canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); thumb = null; job = null; });
        thumb = new WS.render.Engine(canvas, { quality: 'low' });
        thumb.sizeOverride = { width: WIDTH, height: HEIGHT };
        thumb.quality = { ...thumb.quality, aaFrames: SAMPLES };
        thumb.settleFrames = SAMPLES;
        Object.assign(thumb.settings, { animate: false, grain: 0, vignette: 0.5, flare: 0.6 });
        thumb.on('shown', () => {
          const cam = thumb.camera;
          cam.place({ distance: Math.min(cam.config.maxDistance, cam.goal.distance * FRAMING) });
        });
      } catch (e) {
        broken = true;
        thumb = null;
        WS.reportError('atlas previews', e);
      }
      return thumb;
    }

    function release() {
      if (!thumb) return;
      try {
        thumb.token++; // a renderer still being created for an abandoned card is disposed when it arrives
        thumb.drop('pending');
        thumb.drop('instance');
        thumb.broken = false;
      } catch (e) { WS.reportError('atlas cleanup', e); }
    }

    /** next card without a preview: on screen first, then below, then above, filtered-out ones last */
    function nextCard() {
      const view = scroll.getBoundingClientRect();
      const done = bucket();
      let best = null, score = Infinity;
      for (const card of order) {
        if (done.has(card.type.id)) continue;
        let s = 1e8;
        if (card.visible) {
          const r = card.el.getBoundingClientRect();
          s = r.bottom < view.top ? 2e6 + view.top - r.bottom : r.top > view.bottom ? 1e6 + r.top - view.bottom : r.top - view.top + r.left * 0.01;
        }
        if (s < score) { score = s; best = card; }
      }
      return best;
    }

    function start(card) {
      const id = card.type.id;
      let spec;
      try { spec = WS.gen.createSpec(id, seed, {}); } catch (e) { WS.reportError(`atlas spec ${id}`, e); bucket().set(id, { failed: true }); paint(card); return; }
      if (!WS.getFamily(spec.family)) { // no renderer yet: a large miniature stands in
        let url = null;
        try { url = UI.icons.renderWorld(id, 200).toDataURL(); } catch { url = null; }
        const big = document.createElement('canvas');
        big.width = WIDTH;
        big.height = HEIGHT;
        const image = new Image();
        const entry = { missing: true, url: null };
        const owner = bucket();
        owner.set(id, entry);
        image.onload = () => { const g = big.getContext('2d'); g.fillStyle = '#010308'; g.fillRect(0, 0, WIDTH, HEIGHT); g.drawImage(image, (WIDTH - 280) / 2, (HEIGHT - 280) / 2, 280, 280); entry.url = big.toDataURL('image/webp', 0.92); paint(card); };
        if (url) image.src = url;
        paint(card);
        progress();
        return;
      }
      const mine = { card, spec, seed, t0: performance.now() };
      job = mine;
      paint(card);
      progress();
      thumb.broken = false;
      const fatal = window.__ws.fatal;
      thumb.load(spec).then((ok) => {
        if (!ok && job === mine) { window.__ws.fatal = fatal; fail(); }
      }, (e) => { WS.reportError(`atlas ${id}`, e); if (job === mine) fail(); });
    }

    function fail() {
      const mine = job;
      job = null;
      release();
      bucket(mine.seed).set(mine.card.type.id, { failed: true });
      paint(mine.card);
      progress();
    }

    function capture() {
      const mine = job;
      job = null;
      const entry = { url: null };
      try {
        thumb.render(false, 0);
        const copy = document.createElement('canvas');
        copy.width = WIDTH;
        copy.height = HEIGHT;
        copy.getContext('2d').drawImage(canvas, 0, 0); // same task as the draw: the buffer is still there
        bucket(mine.seed).set(mine.card.type.id, entry);
        copy.toBlob((blob) => {
          if (blob) entry.url = URL.createObjectURL(blob); else entry.failed = true;
          paint(mine.card);
        }, 'image/webp', 0.92);
      } catch (e) {
        WS.reportError(`atlas ${mine.card.type.id}`, e);
        entry.failed = true;
        bucket(mine.seed).set(mine.card.type.id, entry);
      }
      release();
      paint(mine.card);
      progress();
    }

    function step() {
      if (!open || !ensureEngine()) return;
      if (!job) {
        const card = nextCard();
        if (card) start(card);
        return;
      }
      // never block the page on a shader that is still compiling in the background
      for (const p of thumb.glu.programs.values()) if (!p.ready()) return;
      // the shared fatal flag belongs to the main view: failures here stay local
      const fatal = window.__ws.fatal;
      try { thumb.tick(performance.now()); } catch (e) { WS.reportError(`atlas ${job.card.type.id}`, e); fail(); return; }
      if (window.__ws.fatal !== fatal) { window.__ws.fatal = fatal; fail(); return; }
      const elapsed = performance.now() - job.t0;
      const shown = thumb.spec === job.spec && thumb.instance && !thumb.pending;
      if (shown && ((thumb.instance.isComplete() && thumb.accum >= SAMPLES) || elapsed > TIMEOUT)) capture();
      else if (!shown && elapsed > TIMEOUT) fail();
    }
    function loop() {
      if (!open) return;
      raf = requestAnimationFrame(loop);
      step();
      clearTimeout(extra);
      extra = setTimeout(step, 8); // a second tick per frame keeps the queue fed
    }

    function abandon() {
      if (!job) return;
      const { card } = job;
      job = null;
      release();
      paint(card);
    }
    function setSeed(next) {
      const n = next >>> 0;
      if (n === seed) { seedInput.value = String(seed); return; }
      abandon();
      seed = n;
      seedInput.value = String(seed);
      refresh();
    }
    seedInput.addEventListener('change', () => {
      const raw = seedInput.value.trim();
      if (raw) setSeed(/^\d+$/.test(raw) ? Number(BigInt(raw) % 4294967296n) : WS.core.rng.hashString(raw) >>> 0);
      seedInput.value = String(seed);
    });
    seedInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') seedInput.blur(); });

    function filter(query) {
      const terms = ui.normalise(query).split(' ').filter(Boolean);
      for (const s of sections) {
        let n = 0;
        for (const card of s.cards) {
          card.visible = !terms.length || card.match(terms) > 0;
          card.el.classList.toggle('ws-hidden', !card.visible);
          if (card.visible) n++;
        }
        s.el.classList.toggle('ws-hidden', !n);
        s.count.textContent = String(n);
      }
      empty.classList.toggle('ws-hidden', order.some((c) => c.visible));
      scroll.scrollTop = 0;
    }
    search.addEventListener('input', () => filter(search.value));
    search.addEventListener('keydown', (e) => {
      const first = order.find((c) => c.visible);
      if (e.key === 'Escape' && search.value) { e.preventDefault(); search.value = ''; filter(''); } else if (e.key === 'Enter' && first && search.value) { e.preventDefault(); choose(first.type.id); } else if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.el.focus(); }
    });

    // arrow keys move through the grid by geometry, whatever the column count is
    scroll.addEventListener('keydown', (e) => {
      const list = order.filter((c) => c.visible).map((c) => c.el);
      const i = list.indexOf(document.activeElement);
      if (i < 0) return;
      let next = null;
      if (e.key === 'ArrowLeft') next = list[i - 1];
      else if (e.key === 'ArrowRight') next = list[i + 1];
      else if (e.key === 'Home') next = list[0];
      else if (e.key === 'End') next = list[list.length - 1];
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        const from = list[i].getBoundingClientRect();
        let best = Infinity;
        for (const other of list) {
          const r = other.getBoundingClientRect();
          const dy = (r.top - from.top) * dir;
          if (dy <= 4) continue;
          const cost = dy * 10 + Math.abs(r.left - from.left);
          if (cost < best) { best = cost; next = other; }
        }
        if (!next && dir < 0) { e.preventDefault(); search.focus(); return; }
      } else {
        if (e.key.length === 1 && /[a-z0-9]/i.test(e.key) && !'gr'.includes(e.key.toLowerCase()) && !e.metaKey && !e.ctrlKey) search.focus();
        return;
      }
      e.preventDefault();
      next?.focus();
    });

    function show() {
      if (open || ui.busy) return;
      open = true;
      returnFocus = document.activeElement;
      if (returnFocus && returnFocus !== document.body) returnFocus.blur();
      seed = app.seed >>> 0;
      ui.toggleHelp(false);
      ui.browser?.hideCard();
      held = app.engine.suspended;
      app.engine.suspended = true;
      el.inert = false;
      el.classList.add('is-open');
      for (const sibling of ui.root.children) if (sibling !== el && !sibling.matches('.ws-toasts, .ws-busy')) { sibling.dataset.wasInert = sibling.inert ? '1' : ''; sibling.inert = true; }
      if (search.value) { search.value = ''; filter(''); }
      refresh();
      const current = cards.get(app.type);
      if (current) requestAnimationFrame(() => {
        if (!open) return;
        const box = scroll.getBoundingClientRect(), r = current.el.getBoundingClientRect();
        scroll.scrollTop += r.top - box.top - (box.height - r.height) / 2;
        current.el.focus({ preventScroll: true });
      });
      raf = requestAnimationFrame(loop);
    }
    function hide() {
      if (!open) return;
      open = false;
      cancelAnimationFrame(raf);
      clearTimeout(extra);
      abandon();
      release();
      if (el.contains(document.activeElement)) document.activeElement.blur();
      el.classList.remove('is-open');
      el.inert = true;
      for (const sibling of ui.root.children) if (sibling.dataset.wasInert !== undefined) { sibling.inert = sibling.dataset.wasInert === '1'; delete sibling.dataset.wasInert; }
      app.engine.suspended = held;
      app.engine.invalidate();
      if (returnFocus?.isConnected && returnFocus !== document.body && returnFocus.matches?.(':focus-visible')) returnFocus.focus();
    }
    function choose(id) {
      const s = seed;
      hide();
      if (id !== app.type || s !== app.seed) app.show(id, s, {});
    }

    return {
      el,
      open: show,
      close: hide,
      toggle: () => (open ? hide() : show()),
      /** step the atlas seed, or pick a random one when delta is omitted */
      reseed: (delta) => setSeed(delta === undefined ? 1 + Math.floor(Math.random() * 999999) : seed + delta),
      isOpen: () => open,
      status: () => ({ seed, done: bucket().size, total, rendering: job?.card.type.id || null, failed: [...bucket()].filter(([, e]) => e.failed).map(([id]) => id) }),
    };
  }

  UI.gallery = { create };
})();
