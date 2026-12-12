// src/ui/controls/studio.js (see docs/CONTROLS.md): a small, editable plate chart at the top of the tectonic group.
(function () {
  'use strict';
  const WS = window.WS;
  const CT = WS.controls;
  const DEG = Math.PI / 180, TAU = Math.PI * 2;
  const MOTIONS = 'terrain.tectonics.motions.';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const wrap360 = (v) => ((v % 360) + 360) % 360;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const latLon = (d) => [Math.asin(clamp(d[1], -1, 1)) / DEG, Math.atan2(-d[2], d[0]) / DEG];
  // screen direction of a tangent vector on the sphere: east is +x, north is -y
  const tangentXY = (t, d) => {
    const lat = Math.asin(clamp(d[1], -1, 1)), lon = Math.atan2(-d[2], d[0]);
    const east = [-Math.sin(lon), 0, -Math.cos(lon)];
    const north = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
    return [dot(t, east), -dot(t, north)];
  };
  const hsl = (h, s, l) => {
    const x = ((h % 360) + 360) % 360 / 360, a = s * Math.min(l, 1 - l);
    const f = (n) => { const k = (n + x * 12) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [255 * f(0), 255 * f(8), 255 * f(4)];
  };
  const keyOf = (s) => JSON.stringify([s?.noiseSeed, s?.terrain?.tectonics, s?.terrain?.continents, s?.ocean?.enabled, s?.ocean?.coverage]);
  const layoutOf = (s) => JSON.stringify([s?.terrain?.tectonics?.seed ?? s?.noiseSeed ?? null, s?.terrain?.tectonics?.plates ?? 15]);
  const hasMotions = (s) => Object.keys(s?.terrain?.tectonics?.motions || {}).length > 0;
  const afterPaint = (fn) => (window.requestAnimationFrame ? requestAnimationFrame(() => setTimeout(fn, 0)) : setTimeout(fn, 0));

  const LEGENDS = {
    plates: [['Continental crust', '#a69272'], ['Oceanic crust', '#435a73'], ['Plate borders', '#e9f0fa']],
    boundaries: [['Collision', '#efa343'], ['Subduction', '#e35c5c'], ['Spreading', '#4bc6c9'], ['Transform', '#b7c56d']],
    crust: [['Continental', '#cbb892'], ['Oceanic', '#2c4060']],
  };
  const BOUNDS = [
    ['convSub', '#e35c5c'], ['convCol', '#efa343'], ['div', '#4bc6c9'], ['trans', '#b7c56d'],
  ];

  function injectCSS() {
    if (document.getElementById('ws-plate-studio-styles')) return;
    const style = document.createElement('style');
    style.id = 'ws-plate-studio-styles';
    style.textContent = `
.ws-studio { display: flex; flex-direction: column; gap: 7px; margin-bottom: 10px; }
.ws-studio-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; }
.ws-studio-head .ws-kicker { flex: 1; white-space: nowrap; }
.ws-studio-head .ws-btn { height: 24px; padding: 0 7px; font-size: 9px; }
.ws-studio-map { position: relative; }
.ws-studio-map canvas { display: block; width: 100%; aspect-ratio: 2 / 1; border: 1px solid var(--ws-line); border-radius: 4px; background: var(--ws-well); touch-action: none; cursor: crosshair; }
.ws-studio-status { position: absolute; left: 0; right: 0; bottom: 7px; text-align: center; font-size: 11px; color: var(--ws-ink-2); text-shadow: 0 1px 4px #000; pointer-events: none; }
.ws-studio-hover { position: absolute; z-index: 1; padding: 3px 6px; border: 1px solid var(--ws-line-2); border-radius: 3px; background: var(--ws-glass-solid); color: var(--ws-ink); font: 500 10px/1.3 var(--ws-mono); white-space: nowrap; pointer-events: none; }
.ws-studio-legend { display: flex; flex-wrap: wrap; gap: 3px 12px; font-size: 10.5px; color: var(--ws-ink-3); }
.ws-studio-legend span { display: inline-flex; align-items: center; gap: 5px; }
.ws-studio-legend i { width: 8px; height: 8px; border-radius: 2px; }
.ws-studio-note { color: var(--ws-ink-2); line-height: 1.5; }
.ws-studio-note .ws-btn { margin-left: 6px; height: 22px; padding: 0 7px; font-size: 9px; }
.ws-studio-editor { display: grid; gap: 4px; }
.ws-studio-actions { display: flex; gap: 6px; }
.ws-studio-actions .ws-btn { flex: 1; min-width: 0; padding: 0 6px; font-size: 9px; }
`;
    document.head.appendChild(style);
  }

  /** plate studio widget; ui = { h, button, slider, segmented, toast, app, survey } */
  CT.plateStudio = (ui) => {
    injectCSS();
    const h = ui.h || ((tag, props, ...kids) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(props || {})) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
      for (const kid of kids.flat(Infinity)) if (kid !== undefined && kid !== null && kid !== false) el.append(kid);
      return el;
    });
    const app = ui.app || {};

    let lastSpec = null, data = null, dataKey = '';
    let visible = !window.IntersectionObserver, needsData = false, calcSeq = 0;
    let preview = null, previewSeq = 0, previewTimer = 0, pendingPreview = null, lastPreviewAt = 0;
    let selected = null, mode = 'plates', lastSig = null, drag = null, editMotion = null;
    let prepared = { data: null }, cellMap = { key: '' };

    const canvas = h('canvas', { 'aria-label': 'Tectonic plate chart. Click a plate to select it, drag to set its motion.' });
    const ctx = canvas.getContext('2d');
    const statusEl = h('div', { class: 'ws-studio-status', role: 'status' });
    const hoverEl = h('div', { class: 'ws-studio-hover', hidden: true });
    const mapEl = h('div', { class: 'ws-studio-map' }, canvas, statusEl, hoverEl);
    const legendEl = h('div', { class: 'ws-studio-legend' });
    const clearBtn = ui.button ? ui.button({ label: 'Clear motions', variant: 'quiet', onClick: clearMotions }) : h('button', { type: 'button', class: 'ws-btn ws-btn--quiet', onclick: clearMotions }, 'Clear motions');
    const noteEl = h('div', { class: 'ws-studio-note', hidden: true }, 'Plate layout changed: the saved motions now belong to other plates.', clearBtn);
    const modeSeg = ui.segmented({
      options: [{ value: 'plates', label: 'Plates' }, { value: 'boundaries', label: 'Boundaries' }, { value: 'crust', label: 'Crust' }],
      value: mode, onChange: (v) => { mode = v; draw(); paintLegend(); },
    });
    const survey = ui.survey;
    const canSurvey = !!(survey && typeof survey.open === 'function' && typeof survey.setLayer === 'function');
    const fullBtn = ui.button ? ui.button({ label: 'Open full plate map', variant: 'quiet', title: 'Open the survey chart on its plates layer', onClick: () => {
      try { survey.open('split'); survey.setLayer('plates'); } catch (e) { ui.toast?.({ kind: 'error', title: 'Plate map could not be opened', message: String(e?.message || e) }); }
    } }) : null;
    const head = h('div', { class: 'ws-studio-head' }, h('span', { class: 'ws-kicker' }, 'Plate studio'), modeSeg.el, canSurvey ? fullBtn : null);

    const heading = ui.slider({
      label: 'Heading', min: 0, max: 360, step: 1, value: 0, format: (v) => `${Math.round(v)}°`,
      hint: 'Compass direction of this plate: 0 north, 90 east.',
      onInput: (v) => edit({ heading: wrap360(v) }),
      onChange: (v) => commit({ heading: wrap360(v) }),
      onReset: () => selected !== null && resetPlate(selected),
    });
    const speed = ui.slider({
      label: 'Speed', min: 0, max: 2, step: 0.01, value: 0, format: (v) => Number(v).toFixed(2),
      hint: 'Plate speed relative to the world default.',
      onInput: (v) => edit({ speed: clamp(v, 0, 2) }),
      onChange: (v) => commit({ speed: clamp(v, 0, 2) }),
      onReset: () => selected !== null && resetPlate(selected),
    });
    const resetPlateBtn = ui.button ? ui.button({ label: 'Reset plate', variant: 'quiet', onClick: () => selected !== null && resetPlate(selected) }) : h('button', { type: 'button', class: 'ws-btn ws-btn--quiet' }, 'Reset plate');
    const resetAllBtn = ui.button ? ui.button({ label: 'Reset all motions', variant: 'quiet', onClick: clearMotions }) : h('button', { type: 'button', class: 'ws-btn ws-btn--quiet' }, 'Reset all motions');
    const editor = h('div', { class: 'ws-studio-editor' }, heading.el, speed.el, h('div', { class: 'ws-studio-actions' }, resetPlateBtn, resetAllBtn));
    const el = h('section', { class: 'ws-studio', 'aria-label': 'Plate studio' }, head, mapEl, legendEl, noteEl, editor);

    function status(text) { statusEl.textContent = text || ''; statusEl.hidden = !text; }
    function paintLegend() {
      legendEl.replaceChildren(...LEGENDS[mode].map(([text, color]) => h('span', null, h('i', { style: `background:${color}` }), text)));
    }

    function size() {
      const cssW = Math.max(120, canvas.clientWidth || mapEl.clientWidth || 240);
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const W = Math.max(2, Math.round(cssW * dpr)), H = Math.max(2, Math.round(W / 2));
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; cellMap.key = ''; }
      return { W, H, k: dpr };
    }
    /** one per-pixel cell lookup per canvas size; the plate grid never changes within a chart */
    function cellsFor(N, W, H) {
      const key = `${N}|${W}|${H}`;
      if (cellMap.key === key) return cellMap.arr;
      const arr = new Int32Array(W * H), dir = [0, 0, 0];
      for (let y = 0; y < H; y++) {
        const lat = (90 - ((y + 0.5) / H) * 180) * DEG, cl = Math.cos(lat), sl = Math.sin(lat);
        for (let x = 0; x < W; x++) {
          const lon = (((x + 0.5) / W) * 360 - 180) * DEG;
          dir[0] = cl * Math.cos(lon); dir[1] = sl; dir[2] = -cl * Math.sin(lon);
          arr[y * W + x] = WS.gen.terrain.tectonicCell(dir, N);
        }
      }
      cellMap = { key, arr };
      return arr;
    }
    function prepare(d) {
      if (prepared.data === d) return;
      const count = Math.max(0, d?.count || 0);
      const stats = Array.from({ length: count }, () => ({ land: 0, total: 0, speed: 0, heading: 0, point: null }));
      const palettes = {};
      // [lightness of land, lightness of ocean, saturation of land, saturation of ocean]
      for (const [name, ll, ol, ls, os] of [['plates', 0.58, 0.37, 0.3, 0.28], ['boundaries', 0.44, 0.26, 0.18, 0.16], ['crust', 0.7, 0.32, 0.24, 0.2]]) {
        const land = [], ocean = [];
        for (let i = 0; i < count; i++) {
          const hue = i * 137.50776405; // golden-ratio hues stay distinct even for many plates
          land.push(hsl(hue, ls, ll)); ocean.push(hsl(hue, os, ol));
        }
        palettes[name] = { land, ocean };
      }
      if (d) {
        for (let c = 0; c < (d.plate?.length || 0); c++) {
          const st = stats[d.plate[c]];
          if (!st) continue;
          st.total++;
          if (d.sd && d.sd[c] > 0) st.land++;
        }
        for (let i = 0; i < count; i++) {
          const st = stats[i], c = d.centroids?.[i], w = d.omega?.[i];
          if (!st || !c || !w) continue;
          const v = cross(w, c), [lat, lon] = latLon(c);
          const e = dot(v, [-Math.sin(lon), 0, -Math.cos(lon)]);
          const n = dot(v, [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)]);
          st.speed = Math.hypot(e, n);
          st.heading = wrap360(Math.atan2(e, n) / DEG);
          st.point = latLon(c);
        }
      }
      prepared = { data: d, stats, palettes };
    }
    function motionOf(id) {
      if (preview && preview.id === id && preview.motion) return preview.motion;
      const own = lastSpec?.terrain?.tectonics?.motions?.[id];
      const st = prepared.stats[id];
      if (own && Number.isFinite(own.heading)) return { heading: wrap360(own.heading), speed: clamp(Number.isFinite(own.speed) ? own.speed : 0.7, 0, 2) };
      if (own && Number.isFinite(own.speed)) return { heading: st?.heading || 0, speed: clamp(own.speed, 0, 2) };
      return { heading: st?.heading || 0, speed: clamp(st?.speed || 0, 0, 2) };
    }
    function syncEditor() {
      const ok = selected !== null && selected >= 0;
      const own = lastSpec?.terrain?.tectonics?.motions?.[selected];
      const motion = ok ? motionOf(selected) : { heading: 0, speed: 0 };
      heading.el.classList.toggle('ws-hidden', !ok);
      speed.el.classList.toggle('ws-hidden', !ok);
      resetPlateBtn.disabled = !ok;
      heading.set(motion.heading, true);
      speed.set(motion.speed, true);
      heading.setModified(ok && Number.isFinite(own?.heading));
      speed.setModified(ok && Number.isFinite(own?.speed));
    }

    function chart() { return preview?.data || data; }
    function plateAt(d, x, y, W, H) {
      if (!d) return -1;
      const px = clamp(Math.floor(x), 0, W - 1), py = clamp(Math.floor(y), 0, H - 1);
      const cell = cellsFor(d.N, W, H)[py * W + px];
      return d.plate?.[cell] ?? -1;
    }
    function pointOf(p, W, H) {
      const [lat, lon] = latLon(p);
      return [((lon + 180) / 360) * W, ((90 - lat) / 180) * H];
    }

    function drawBoundaries(d, W, H, k) {
      const src = d.sources || {}, strong = mode === 'boundaries';
      const add = (list, color, tooth, both) => {
        if (!Array.isArray(list)) return;
        const r = Math.max(1, (strong ? 1.5 : 1.1) * k);
        ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, 1.1 * k);
        ctx.beginPath();
        for (const b of list) {
          if (!Array.isArray(b?.point)) continue;
          const [x, y] = pointOf(b.point, W, H);
          ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
          if (tooth && Array.isArray(b.normal)) {
            const [tx, ty] = tangentXY(b.normal, b.point), len = (strong ? 4 : 3.2) * k, m = Math.hypot(tx, ty) || 1;
            ctx.moveTo(x, y); ctx.lineTo(x + (tx / m) * len, y + (ty / m) * len);
            if (both) { ctx.moveTo(x, y); ctx.lineTo(x - (tx / m) * len, y - (ty / m) * len); }
          }
        }
        ctx.stroke();
      };
      add(src.conv?.filter((b) => !b.collision), BOUNDS[0][1], true, false);
      add(src.conv?.filter((b) => !!b.collision), BOUNDS[1][1], true, true);
      add(src.div, BOUNDS[2][1], false, false);
      add(src.trans, BOUNDS[3][1], false, false);
    }
    function drawArrows(d, W, H, k) {
      const accent = getComputedStyle(canvas).getPropertyValue('--ws-accent').trim() || '#8cc8ff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `${Math.max(8, Math.round(9 * k))}px ui-monospace, monospace`;
      for (let i = 0; i < (d.count || 0); i++) {
        const c = d.centroids?.[i], st = prepared.stats[i];
        if (!c || !st?.point) continue;
        const [x, y] = pointOf(c, W, H);
        if (st.speed > 1e-4) {
          const a = st.heading * DEG, dx = Math.sin(a), dy = -Math.cos(a);
          const len = clamp(st.speed * 26 * k, 5 * k, 32 * k), x0 = x + dx * 8 * k, y0 = y + dy * 8 * k;
          const x1 = x0 + dx * len, y1 = y0 + dy * len;
          ctx.strokeStyle = i === selected ? accent : 'rgba(233,240,250,0.78)';
          ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = (i === selected ? 1.8 : 1.2) * k;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          const px = -dy, py = dx, tip = 4 * k;
          ctx.beginPath(); ctx.moveTo(x1, y1);
          ctx.lineTo(x1 - dx * tip + px * tip * 0.55, y1 - dy * tip + py * tip * 0.55);
          ctx.lineTo(x1 - dx * tip - px * tip * 0.55, y1 - dy * tip - py * tip * 0.55);
          ctx.closePath(); ctx.fill();
        }
        ctx.beginPath(); ctx.arc(x, y, 7.5 * k, 0, TAU);
        ctx.fillStyle = i === selected ? 'rgba(9,14,24,0.95)' : 'rgba(4,8,15,0.7)'; ctx.fill();
        if (i === selected) { ctx.strokeStyle = accent; ctx.lineWidth = 1.5 * k; ctx.stroke(); }
        ctx.fillStyle = '#fff'; ctx.fillText(String(i + 1), x, y + 0.5 * k); // numbered as on the survey map
      }
    }
    function draw() {
      if (!ctx) return;
      const { W, H, k } = size();
      ctx.clearRect(0, 0, W, H);
      const d = chart();
      if (!d) return;
      prepare(d);
      const cells = cellsFor(d.N, W, H), set = prepared.palettes[mode] || prepared.palettes.plates;
      const img = ctx.createImageData(W, H), px = img.data;
      for (let i = 0, n = cells.length; i < n; i++) {
        const cell = cells[i], id = d.plate?.[cell] ?? -1;
        const base = (id >= 0 && (d.sd && d.sd[cell] > 0 ? set.land[id] : set.ocean[id])) || [40, 46, 56];
        const gain = id === selected ? 1.18 : 1, o = i * 4;
        px[o] = clamp(base[0] * gain, 0, 255); px[o + 1] = clamp(base[1] * gain, 0, 255); px[o + 2] = clamp(base[2] * gain, 0, 255); px[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      if (mode !== 'crust') drawBoundaries(d, W, H, k);
      drawArrows(d, W, H, k);
    }

    function scheduleData() {
      if (!visible || !needsData || !lastSpec?.terrain?.tectonics?.enabled) return;
      needsData = false;
      const seq = ++calcSeq, s = lastSpec, key = keyOf(s);
      status('Charting plates…');
      setTimeout(() => afterPaint(() => {
        if (seq !== calcSeq) return;
        let built = null;
        try { built = WS.gen.terrain.buildTectonics(s); } catch (e) { WS.reportError?.('plate studio', e); }
        if (seq !== calcSeq) return;
        data = built; dataKey = key; status(built ? '' : 'Plate tectonics is off'); draw(); syncEditor();
      }), 0);
    }
    function stopPreview(keepData) {
      previewSeq++; clearTimeout(previewTimer); previewTimer = 0; pendingPreview = null;
      if (!keepData) preview = null;
    }
    function runPreview(job) {
      if (!lastSpec || !data) return;
      const s = WS.gen.clone(lastSpec);
      if (!s?.terrain?.tectonics) return;
      const saved = s.terrain.tectonics.motions;
      const own = saved && typeof saved === 'object' && !Array.isArray(saved) ? WS.gen.clone(saved) : {}; // links may carry junk
      own[job.id] = { heading: job.motion.heading, speed: job.motion.speed };
      s.terrain.tectonics.motions = own;
      const key = keyOf(s), seq = ++previewSeq;
      preview = { key, id: job.id, motion: job.motion, data: null };
      status('Previewing plates…');
      afterPaint(() => {
        if (seq !== previewSeq || preview?.key !== key) return;
        let built = null;
        try { built = WS.gen.terrain.buildTectonics(s); } catch (e) { WS.reportError?.('plate preview', e); }
        if (seq !== previewSeq || preview?.key !== key) return;
        preview.data = built; status(''); draw();
      });
    }
    function requestPreview(id, motion) {
      pendingPreview = { id, motion };
      if (previewTimer || !data) return;
      previewTimer = setTimeout(() => {
        previewTimer = 0;
        const job = pendingPreview; pendingPreview = null;
        if (job) runPreview(job);
      }, Math.max(0, 180 - (performance.now() - lastPreviewAt)));
      lastPreviewAt = performance.now();
    }
    /** slider / drag input: preview only, so the world is not rebuilt on every step */
    function edit(part) {
      if (selected === null || !data) return;
      const current = editMotion || motionOf(selected);
      // same rounding as the commit, so the finished spec reuses the previewed chart
      editMotion = { heading: Math.round(wrap360(part.heading ?? current.heading)) % 360, speed: +clamp(part.speed ?? current.speed, 0, 2).toFixed(3) };
      if (part.heading !== undefined) heading.set(editMotion.heading, true);
      if (part.speed !== undefined) speed.set(editMotion.speed, true);
      requestPreview(selected, editMotion);
    }
    function commit(part) {
      if (selected === null) return;
      const current = editMotion || motionOf(selected);
      const motion = { heading: Math.round(wrap360(part.heading ?? current.heading)) % 360, speed: +clamp(part.speed ?? current.speed, 0, 2).toFixed(3) };
      stopPreview(true); // keep the preview on screen until the rebuilt spec arrives
      editMotion = null;
      try { app.patch?.(MOTIONS + selected, motion); update(app.spec); } catch (e) { ui.toast?.({ kind: 'error', title: 'Plate motion could not be saved', message: String(e?.message || e) }); }
    }
    function resetPlate(id) {
      stopPreview(false); editMotion = null;
      try { app.unset?.(MOTIONS + id); update(app.spec); } catch (e) { ui.toast?.({ kind: 'error', title: 'Plate motion could not be reset', message: String(e?.message || e) }); }
    }
    function clearMotions() {
      stopPreview(false); editMotion = null;
      try { app.unset?.('terrain.tectonics.motions'); update(app.spec); } catch (e) { ui.toast?.({ kind: 'error', title: 'Motions could not be cleared', message: String(e?.message || e) }); }
    }

    function pointer(e) {
      const r = canvas.getBoundingClientRect(), W = canvas.width || 1, H = canvas.height || 1;
      return [(e.clientX - r.left) * W / Math.max(1, r.width), (e.clientY - r.top) * H / Math.max(1, r.height), r];
    }
    canvas.addEventListener('pointerdown', (e) => {
      const d = chart();
      if (!d) return;
      const [x, y] = pointer(e), { W, H, k } = size();
      let arrow = -1;
      for (let i = 0; i < (d.count || 0); i++) {
        const c = d.centroids?.[i]; if (!c) continue;
        const [ax, ay] = pointOf(c, W, H);
        if (Math.hypot(ax - x, ay - y) < 11 * k) { arrow = i; break; }
      }
      const id = arrow >= 0 ? arrow : plateAt(d, x, y, W, H);
      if (id < 0) return;
      if (preview && preview.id !== id) { stopPreview(false); editMotion = null; }
      selected = id; draw(); syncEditor();
      drag = { id, fromArrow: arrow >= 0, x0: x, y0: y, moved: false };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointers */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      const [x, y, r] = pointer(e);
      hoverEl.hidden = true;
      if (!drag) {
        const d = chart();
        if (!d) return;
        const { W, H } = size(), id = plateAt(d, x, y, W, H);
        if (id < 0) return;
        prepare(d);
        const st = prepared.stats[id] || {}, share = st.total ? Math.round((100 * st.land) / st.total) : 0;
        const motion = motionOf(id);
        hoverEl.textContent = `Plate ${id + 1} · ${share}% continental · speed ${motion.speed.toFixed(2)} · ${Math.round(motion.heading)}°`;
        hoverEl.hidden = false;
        hoverEl.style.left = `${clamp(e.clientX - r.left + 12, 0, Math.max(0, r.width - hoverEl.offsetWidth))}px`;
        hoverEl.style.top = `${clamp(e.clientY - r.top + 10, 0, Math.max(0, r.height - hoverEl.offsetHeight))}px`;
        return;
      }
      const dx = x - drag.x0, dy = y - drag.y0, len = Math.hypot(dx, dy), { W, H, k } = size();
      if (!drag.moved && len < 5 * k) return;
      drag.moved = true;
      const headingValue = wrap360(Math.atan2(dx, -dy) / DEG);
      let dist = len;
      if (drag.fromArrow) {
        const c = chart()?.centroids?.[drag.id] || [0, 0, 1], [ax, ay] = pointOf(c, W, H);
        dist = Math.hypot(x - ax, y - ay);
      }
      edit({ heading: headingValue, speed: clamp(dist / (36 * k), 0, 2) });
    });
    const endDrag = (e, cancelled) => {
      if (!drag) return;
      const d = drag; drag = null;
      try { canvas.releasePointerCapture(e.pointerId); } catch { /* synthetic pointers */ }
      if (cancelled) { stopPreview(false); editMotion = null; draw(); syncEditor(); return; }
      if (d.moved) commit({ heading: heading.value, speed: speed.value });
    };
    canvas.addEventListener('pointerup', (e) => endDrag(e, false));
    canvas.addEventListener('pointercancel', (e) => endDrag(e, true));
    canvas.addEventListener('pointerleave', () => { hoverEl.hidden = true; });

    function update(spec) {
      lastSpec = spec || app.spec || null;
      const key = keyOf(lastSpec);
      if (preview && preview.key === key) {
        data = preview.data || null; dataKey = preview.data ? key : ''; needsData = !data;
        stopPreview(false);
      } else if (dataKey !== key) {
        stopPreview(false); data = null; dataKey = ''; needsData = true;
      }
      const sig = layoutOf(lastSpec);
      noteEl.hidden = !(lastSig !== null && sig !== lastSig && hasMotions(lastSpec));
      lastSig = sig;
      fullBtn && (fullBtn.hidden = !canSurvey || lastSpec?.family === 'gas');
      if (!lastSpec?.terrain?.tectonics?.enabled) { calcSeq++; needsData = false; data = null; dataKey = ''; status('Plate tectonics is off'); }
      else status(needsData && visible ? 'Charting plates…' : '');
      if (selected !== null && data && selected >= (data.count || 0)) { selected = null; editMotion = null; }
      draw(); syncEditor();
      if (needsData && visible) scheduleData();
    }
    const observers = [];
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => { if (!el.hidden) { draw(); if (needsData && visible) scheduleData(); } });
      ro.observe(mapEl); observers.push(ro);
    }
    if (window.IntersectionObserver) {
      const io = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) { visible = false; continue; }
          if (!visible) { visible = true; draw(); if (needsData) scheduleData(); }
        }
      }, { threshold: 0.05 });
      io.observe(el); observers.push(io);
    }
    /** the panel calls this before it replaces the widget */
    function destroy() { for (const o of observers) o.disconnect(); calcSeq++; stopPreview(false); }
    paintLegend(); syncEditor(); update(ui.app?.spec || null);
    return { el, update, destroy };
  };
})();
