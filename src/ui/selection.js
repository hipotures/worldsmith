// Selecting the bodies of the world on screen by clicking on them (the maths is src/ui/pick.js).  A click on the view (a press and release
// close together in place and time: a drag or a wheel never selects) picks the front-most body under the pointer: the giant, one of its
// moons, a point of the swarm, a moon world's giant or its siblings, a rocky world's own moons.  The one selection lives in WS.app
// (app.selection, app.select(sel), the 'selection' event); this file
//   * draws a thin ring on the selected body and a label beside it (DOM, pointer-events none, so never in a recording, a capture or a film);
//     a quieter ring and label follow the pointer over a body that can be picked (after a moment, with the pointer cursor)
//   * brings the Tune panel round to the selection (the group, the card) and the cards back to the view (clicking a card header selects)
//   * a click on a moon of a giant GOES to it (the moon becomes the world on screen, with the giant in its sky), a click on the giant in a moon's sky
//     goes back to the giant, a click on another moon in that sky goes to that moon: a moon is a world with a giant for its parent, and the way
//     between worlds is the click (app.goTo).  Only what has nowhere to go (the swarm, a rocky world's own moons) is selected.  [ and ] step
//     through the bodies once one is selected and Enter goes to the selected one; Escape (ui.js) or a click on empty space clears it
// It only watches the canvas: the orbit camera, the survey map and the atlas work as they did.
(function () {
  'use strict';
  const WS = window.WS;
  const UI = WS.ui;
  const P = UI.pick;

  const CSS = `
.ws-pick { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.ws-pick-ring { position: absolute; left: 0; top: 0; box-sizing: border-box; border-radius: 50%; opacity: 0; pointer-events: none; will-change: transform, width, height; }
.ws-pick-ring.is-sel { border: 1.5px solid var(--ws-accent); box-shadow: 0 0 0 1px rgba(1, 3, 8, 0.6), 0 0 14px color-mix(in srgb, var(--ws-accent) 50%, transparent), inset 0 0 0 1px rgba(1, 3, 8, 0.35); }
.ws-pick-ring.is-hover { border: 1px dashed rgba(233, 240, 250, 0.62); box-shadow: 0 0 0 1px rgba(1, 3, 8, 0.4); }
.ws-pick-ring.is-on { opacity: 1; }
.ws-pick-label { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; gap: 1px; max-width: 280px; padding: 5px 9px 6px; border: 1px solid var(--ws-line-2); border-radius: 4px; white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity 0.12s; }
.ws-pick-label b { font-size: 12px; font-weight: 600; color: var(--ws-ink); overflow: hidden; text-overflow: ellipsis; }
.ws-pick-label span { font: 500 10px/1.35 var(--ws-mono); color: var(--ws-ink-3); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; }
.ws-pick-hint { font: 500 10px/1.35 var(--ws-mono); color: var(--ws-accent); letter-spacing: 0.02em; }
.ws-pick-hint:empty { display: none; }
.ws-pick-label.is-sel { background: var(--ws-glass-solid); border-color: var(--ws-accent-line); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4); }
.ws-pick-label.is-hover { background: rgba(9, 13, 22, 0.7); }
.ws-pick-label.is-hover b { font-weight: 500; }
.ws-pick-label.is-on { opacity: 1; }
.ws-moon[aria-current="true"] { border-color: var(--ws-accent-line); background: color-mix(in srgb, var(--ws-accent) 7%, rgba(8, 12, 21, 0.72)); box-shadow: inset 2px 0 0 var(--ws-accent); }
`;
  function injectCSS() {
    if (document.getElementById('ws-pick-styles')) return;
    const style = document.createElement('style');
    style.id = 'ws-pick-styles';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function create(ui) {
    const { app, h } = ui;
    const engine = app.engine, canvas = engine.canvas;
    injectCSS();

    // ------------------------------------------------------------------------------------------------------------ the overlay
    const mk = (cls) => h('div', { class: `ws-pick-label ${cls}` }, h('b'), h('span'), h('span', { class: 'ws-pick-hint' }));
    const ring = h('div', { class: 'ws-pick-ring is-sel' }), label = mk('is-sel');
    const hoverRing = h('div', { class: 'ws-pick-ring is-hover' }), hoverLabel = mk('is-hover');
    const layer = h('div', { class: 'ws-pick', 'aria-hidden': 'true' }, hoverRing, hoverLabel, ring, label);
    ui.root.insertBefore(layer, ui.root.firstChild);     // behind every panel

    let anchor = null;               // the key of the point of light that was clicked (a swarm selection stays on that point)
    let hover = null;                // {key, since}
    let down = null;
    const pointers = new Set();       // the pointers that are down: a second finger is never a click
    let raf = 0, moveAt = null;
    const typing = (t) => t instanceof Element && (t.isContentEditable || t.matches('textarea, select, input:not([type="range"]):not([type="checkbox"]):not([type="color"])'));

    /** is the page in a state where the picture can be picked at?  (not behind another layer, a film, or hidden) */
    const live = () => !!app.spec && !!engine.instance && !ui.hidden && !ui.modal && !(app.cinema && app.cinema.active) && !(ui.gallery && ui.gallery.isOpen())
      && !(ui.survey && ui.survey.effective === 'full');         // the full-screen chart leaves the globe only a small inset
    const sunOf = () => {
      const s = engine.settings, st = app.spec.star || {};
      return { az: s.sunAzimuth ?? st.azimuth ?? 0, el: s.sunElevation ?? st.elevation ?? 20 };
    };
    /** the view, the camera and the bodies as they are right now */
    function now() {
      const r = canvas.getBoundingClientRect();
      const W = Math.max(1, r.width), H = Math.max(1, r.height);
      return { r, cam: P.cameraOf(engine.camera, W, H), list: P.targetsOf(app.spec, engine.time, { sun: sunOf() }) };
    }
    const selectable = (list) => list.some((t) => t.sel);
    function pickAt(clientX, clientY) {
      const w = now(), x = clientX - w.r.left, y = clientY - w.r.top;
      if (x < 0 || y < 0 || x > w.r.width || y > w.r.height) return { ...w, hit: null };
      return { ...w, hit: P.pick(w.list, w.cam, x, y) };
    }

    // ----------------------------------------------------------------------------------------------------- drawing, every frame
    function setLabel(el, target, spec, hint = '') {
      const key = `${target.key}|${spec.seed}|${Math.round(target.sizeKm || 0)}|${hint}`;
      if (el.dataset.key === key) return;
      el.dataset.key = key;
      const words = P.labelOf(target, spec);
      el.children[0].textContent = words.title;
      el.children[1].textContent = words.detail;
      el.children[2].textContent = hint;
      el.dataset.w = '';
    }
    /** put a ring and its label on a target; false (both hidden) when it is behind another body or off the screen */
    function place(ringEl, labelEl, target, w, hint = '') {
      const s = P.screenOf(w.list, w.cam, target.key);
      if (!s || s.hidden || !s.onScreen) { ringEl.classList.remove('is-on'); labelEl.classList.remove('is-on'); return false; }
      const R = Math.max(Math.min(s.rpx, 4000), target.point ? 4 : 5) + P.RING_GAP, cx = w.r.left + s.x, cy = w.r.top + s.y;
      ringEl.style.width = ringEl.style.height = `${2 * R}px`;
      ringEl.style.transform = `translate(${(cx - R).toFixed(1)}px, ${(cy - R).toFixed(1)}px)`;
      ringEl.classList.add('is-on');
      setLabel(labelEl, target, app.spec, hint);
      if (!labelEl.dataset.w) { labelEl.style.transform = 'translate(-9999px, 0)'; labelEl.dataset.w = `${labelEl.offsetWidth}x${labelEl.offsetHeight}`; }
      const [lw, lh] = labelEl.dataset.w.split('x').map(Number), free = freeBounds(w.r);
      // beside the ring on the side with room (the panels are in the way on both edges), else above it or below it
      let lx = cx + R + 9, ly = Math.min(Math.max(cy - lh / 2, 8), window.innerHeight - lh - 8);
      if (lx + lw > free.right) lx = cx - R - 9 - lw;
      if (lx < free.left) {
        lx = Math.min(Math.max(cx - lw / 2, free.left), Math.max(free.left, free.right - lw));
        ly = cy - R - 9 - lh >= 8 ? cy - R - 9 - lh : Math.min(cy + R + 9, window.innerHeight - lh - 8);
      }
      labelEl.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px)`;
      labelEl.classList.add('is-on');
      return true;
    }
    /** the part of the view the open panels leave free (and the split chart pane): a label stays inside it */
    function freeBounds(view) {
      const edge = (cls, key) => { const el = ui.open[key] ? ui.root.querySelector(cls) : null; const r = el && el.getBoundingClientRect(); return r && r.width ? r : null; };
      const a = edge('.ws-browser', 'browser'), b = edge('.ws-inspector', 'inspector');
      return { left: Math.max(a ? a.right + 8 : 8, view.left + 8), right: Math.min(b ? b.left - 8 : window.innerWidth - 8, view.right - 8) };
    }
    /** the target the selection stands on: the clicked point of the swarm, else the first body of that selection (the nearest point for the swarm) */
    function selectedTarget(w) {
      const sel = app.selection;
      if (!sel) return null;
      if (anchor) { const t = w.list.find((x) => x.key === anchor && P.same(x.sel, sel)); if (t) return t; }
      let best = null, bd = Infinity;
      for (const t of w.list) {
        if (!P.same(t.sel, sel)) continue;
        if (!t.point) return t;
        const d = v3len(t.pos, w.cam.eye);
        if (d < bd) { bd = d; best = t; }
      }
      return best;
    }
    const v3len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

    function frame(nowMs) {
      raf = 0;
      const wants = app.selection || hover;
      if (!wants) { off(); return; }
      raf = requestAnimationFrame(frame);
      if (!live()) { off(); return; }
      const w = now();
      const sel = app.selection ? selectedTarget(w) : null;
      if (sel) place(ring, label, sel, w); else { ring.classList.remove('is-on'); label.classList.remove('is-on'); }
      const hv = hover && (!sel || hover.key !== sel.key) ? w.list.find((t) => t.key === hover.key) : null;
      if (hv && nowMs - hover.since >= P.HOVER_MS) place(hoverRing, hoverLabel, hv, w, P.travels(hv.sel, app.spec) ? 'Click to go there' : '');
      else if (hv) { hoverRing.classList.remove('is-on'); hoverLabel.classList.remove('is-on'); } else { hoverRing.classList.remove('is-on'); hoverLabel.classList.remove('is-on'); }
    }
    function off() { for (const el of [ring, label, hoverRing, hoverLabel]) el.classList.remove('is-on'); }
    const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

    // ------------------------------------------------------------------------------------------------------ the Tune panel
    const openInspector = () => {
      // a narrow screen keeps its panels folded, and so does the survey map's split or full view (it folds them on purpose)
      if (!ui.open.inspector) { if (ui.isNarrow() || (ui.survey && (ui.survey.effective === 'split' || ui.survey.effective === 'full'))) return false; ui.setPanel('inspector', true, { persist: false }); }
      if (ui.tab !== 'tune') ui.openTab('tune');
      return true;
    };
    const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    /** bring the panel round to the selection: the group opens, the card opens (the others close), and it scrolls into view */
    function focusPanel() {
      const world = ui.tune && ui.tune.world;
      if (!world) return;
      const sel = app.selection, target = P.panelTarget(sel, app.spec);
      for (const id of ['gas-moons', 'rings']) if (!target || id !== target.group) world.widgetOf(id)?.select?.(null);
      if (!target || !openInspector()) return;
      const view = world.reveal(target.group);
      if (!view) return;
      const card = view.widget && view.widget.select ? view.widget.select(sel) : null;
      requestAnimationFrame(() => (card || view.el).scrollIntoView({ block: card ? 'nearest' : 'start', behavior: reduced() ? 'auto' : 'smooth' }));
    }

    // ----------------------------------------------------------------------------------------------------------- the pointer
    function clearHover() { if (hover) { hover = null; canvas.style.cursor = ''; wake(); } }
    function hoverAt(x, y) {
      moveAt = null;
      if (!live() || down) { clearHover(); return; }
      const p = pickAt(x, y);
      if (!p.hit || !selectable(p.list)) { clearHover(); return; }
      canvas.style.cursor = 'pointer';
      if (!hover || hover.key !== p.hit.target.key) hover = { key: p.hit.target.key, since: performance.now() };
      wake();
    }
    canvas.addEventListener('pointerdown', (e) => {
      pointers.add(e.pointerId);
      if (pointers.size > 1 || !e.isPrimary || e.button !== 0) { down = null; return; }      // a second finger, a pan: not a click
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      clearHover();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (down && e.pointerId === down.id) { if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > P.CLICK_PX) down.moved = true; return; }
      if (e.pointerType !== 'mouse' || e.buttons) return;
      moveAt = [e.clientX, e.clientY];
      requestAnimationFrame(() => { if (moveAt) hoverAt(moveAt[0], moveAt[1]); });
    });
    canvas.addEventListener('pointerleave', () => { moveAt = null; if (!down) clearHover(); });
    const release = (e, cancelled) => {
      pointers.delete(e.pointerId);
      const d = down;
      if (!d || d.id !== e.pointerId) return;
      down = null;
      if (cancelled || d.moved || performance.now() - d.t > P.CLICK_MS) return;
      click(e.clientX, e.clientY);
    };
    canvas.addEventListener('pointerup', (e) => release(e, false));
    canvas.addEventListener('pointercancel', (e) => release(e, true));

    /** go to the body a selection stands for (app.goTo): false when it has nowhere to go, or the move was refused */
    function go(sel) {
      if (!P.travels(sel, app.spec)) return false;
      const moved = app.goTo(sel);
      if (moved === false) return false;
      anchor = null; clearHover();
      return true;
    }
    /** a click: go to a moon or the giant of the picture, or select what is under the pointer; the main body or empty space clears the selection */
    function click(x, y) {
      if (!live() || ui.busy) return;
      const p = pickAt(x, y), t = p.hit && p.hit.target;
      if (!t || !t.sel) { anchor = null; app.select(null); return; }
      if (go(t.sel)) return;
      anchor = t.point ? t.key : null;
      if (!app.select(t.sel)) focusPanel();          // nothing changed, but the viewer asked: bring the panel round again
    }
    // ------------------------------------------------------------------------------------------------------------ the keys
    // [ and ] step through the bodies once one is selected (with nothing selected they keep stepping the seed), and Enter goes to the selected one
    // (a body behind the giant, or too small to click, can be reached this way); this runs before ui.js's keys
    let lastKey = 0;
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return;
      if (!app.selection || (e.target !== document.body && e.target !== canvas) || ui.busy || ui.modal || !live()) return;
      if (go(app.selection)) e.preventDefault();
    });
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || (e.key !== '[' && e.key !== ']') || UI.chorded(e)) return;
      if (!app.selection || typing(e.target) || ui.busy || ui.modal || !live()) return;
      e.preventDefault();
      const at = performance.now();
      if (e.repeat && at - lastKey < 160) return;
      lastKey = at;
      anchor = null;
      app.select(P.step(app.selection, P.targetsOf(app.spec, engine.time, { sun: sunOf() }), e.key === ']' ? 1 : -1));
    });

    // ------------------------------------------------------------------------------------------------------- the selection
    app.on('selection', () => { if (!app.selection) anchor = null; focusPanel(); wake(); });
    app.on('spec', (spec) => {                     // what was selected may be gone (a moon removed, the giant switched off)
      if (app.selection && !P.valid(app.selection, spec)) { anchor = null; app.select(null); }
    });
    window.addEventListener('blur', () => { down = null; pointers.clear(); clearHover(); });

    return {
      pickAt, focusPanel, now, selectable,
      /** show the body a selection stands for as if the pointer were over it (the quiet ring and label), from the Tune panel's list; null lets it go */
      setHover(sel) {
        if (!sel) { if (hover && hover.fromList) { hover = null; wake(); } return; }
        if (!live() || down) return;
        const t = now().list.find((x) => P.same(x.sel, P.normalize(sel)));
        hover = t ? { key: t.key, since: performance.now() - P.HOVER_MS, fromList: true } : null;
        wake();
      },
      /** the pixel (page coordinates) of a body, for a check that clicks it: {x, y, rpx} or null */
      screenOf(key) {
        const w = now(), s = P.screenOf(w.list, w.cam, key);
        return s && { x: w.r.left + s.x, y: w.r.top + s.y, rpx: s.rpx, hidden: s.hidden, onScreen: s.onScreen };
      },
      keys: () => now().list.map((t) => t.key),
      get anchor() { return anchor; },
    };
  }

  UI.selection = { create };
})();
