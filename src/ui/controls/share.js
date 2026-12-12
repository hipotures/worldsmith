// Saved worlds (localStorage) and the "Save and share" helper for the Tune tab.
// Records are plain JSON data; everything read back is sanitized before it can reach a spec.
(function () {
  'use strict';
  const WS = window.WS;
  const CT = (WS.controls = WS.controls || {});
  const KEY = 'worldsmith.worlds.v1';
  const CAP = 60;
  const exp = () => WS.ui.export; // the export module owns the world-file format and share links
  const clean = (v) => (CT.sanitize ? CT.sanitize(v) : {});
  /** what to say after copying a link: from a local file only the part from # on is copied (the path stays private) */
  const copied = (url, message) => (url.startsWith('#')
    ? { kind: 'ok', title: 'Link ending copied', message: 'This page is a local file: add the copied text to the end of the address of any copy of Worldsmith.', timeout: 9000 }
    : { kind: 'ok', title: 'Link copied', message });

  // a handful of rules for the list
  function injectStyles() {
    if (document.getElementById('ws-share-styles')) return;
    const style = document.createElement('style');
    style.id = 'ws-share-styles';
    style.textContent = [
      '.ws-world-list { display:flex; flex-direction:column; gap:3px; max-height:220px; overflow-y:auto; }',
      '.ws-world-row { display:flex; align-items:center; gap:6px; min-height:30px; padding:3px 5px; border:1px solid var(--ws-line); border-radius:4px; background:var(--ws-well); }',
      '.ws-world-row > span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; }',
      '.ws-world-actions { display:flex; flex:none; gap:3px; }',
      '.ws-world-actions .ws-btn { min-width:0; padding:0 6px; font-size:11px; }',
      '.ws-world-actions .ws-btn--icon { width:26px; padding:0; }',
      '.ws-world-name { flex:1; min-width:0; height:30px; padding:0 8px; border:1px solid var(--ws-line); border-radius:4px; background:var(--ws-well); color:var(--ws-ink); font-size:12px; outline:none; }',
    ].join('');
    document.head.appendChild(style);
  }

  const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
  /** one trusted record, or null: a bad entry must never spoil the rest of the library */
  function valid(raw) {
    const r = clean(raw);
    const type = typeof r.type === 'string' ? WS.gen?.type?.(r.type) : null;
    if (!type || !Number.isFinite(+r.seed)) return null;
    return {
      id: typeof r.id === 'string' && r.id ? r.id.slice(0, 60) : newId(),
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : type.name || 'World',
      type: type.id,
      seed: +r.seed >>> 0,
      overrides: clean(r.overrides),
      view: clean(r.view),
      saved: Number.isFinite(+r.saved) ? +r.saved : Date.now(),
    };
  }
  function records() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) || '[]');
      const list = Array.isArray(data) ? data : Array.isArray(data?.worlds) ? data.worlds : [];
      return list.slice(0, CAP).map(valid).filter(Boolean);
    } catch { return []; }
  }
  function persist(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, CAP))); return true; } catch { return false; }
  }
  const plural = (n) => `${n} world${n === 1 ? '' : 's'}`;

  /** "My worlds": save, load, rename, delete, copy link, and move the whole shelf as one file */
  function shareSection(ui) {
    if (ui) injectStyles();
    const h = ui.h, app = ui.app;
    const section = ui.section(ui, 'saved-worlds', 'My worlds');
    let worlds = records();
    let lastName = '';

    const name = h('input', { type: 'text', maxlength: '60', class: 'ws-world-name', placeholder: 'World name', 'aria-label': 'World name', spellcheck: 'false' });
    const saveButton = ui.button({ label: 'Save current world', icon: 'download', onClick: save });
    const list = h('div', { class: 'ws-world-list', role: 'group', 'aria-label': 'Saved worlds' });
    const note = h('p', { class: 'ws-note' });
    const exportAll = ui.button({ label: 'Export all', icon: 'download', title: 'Download every saved world as one JSON file', onClick: exportLibrary });
    const importAll = ui.button({ label: 'Import all', icon: 'upload', title: 'Add saved worlds from one JSON file', onClick: () => file.click() });
    const file = h('input', { type: 'file', accept: '.json,application/json', class: 'ws-sr', tabindex: '-1' });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      file.value = '';
      if (f) await importLibrary(f);
    });
    section.body.append(h('div', { class: 'ws-btn-row' }, name, saveButton), list, note, h('div', { class: 'ws-btn-row' }, exportAll, importAll), file);

    const defaultName = () => app.spec?.name || WS.gen?.type?.(app.type)?.name || 'World';
    function refresh() {
      const d = defaultName();
      // keep a name the user is typing, but follow the planet when the world changes
      if (document.activeElement !== name && (!name.value || name.value === lastName)) name.value = d;
      lastName = d;
      list.replaceChildren();
      for (const w of worlds) list.append(row(w));
      note.textContent = worlds.length
        ? `${plural(worlds.length)} saved (up to ${CAP}). Saved in this browser.`
        : 'No saved worlds yet. Save one above to load it again later.';
    }
    // another tab can change the same shelf; keep this copy in step before the next mutation
    window.addEventListener('storage', (e) => {
      if (e.key !== KEY && e.key !== null) return;
      worlds = records();
      if (list.contains(document.activeElement)) return;
      refresh();
    });
    function row(w) {
      const label = h('span', { title: `${w.type} · seed ${w.seed}` }, w.name);
      const actions = h('div', { class: 'ws-world-actions' },
        ui.button({ label: 'Load', icon: 'download', title: `Load ${w.name}`, onClick: () => load(w) }),
        ui.button({ label: 'Rename', variant: 'quiet', title: `Rename ${w.name}`, onClick: () => rename(w, label) }),
        ui.button({ label: 'Copy link', icon: 'link', iconOnly: true, title: `Copy a link to ${w.name}`, onClick: () => copyLink(w) }),
        ui.button({ label: 'Delete', icon: 'close', iconOnly: true, variant: 'quiet', title: `Delete ${w.name}`, onClick: () => remove(w) }),
      );
      return h('div', { class: 'ws-world-row' }, label, actions);
    }
    function save() {
      if (!app.spec) { ui.toast({ kind: 'error', title: 'No world to save yet' }); return; }
      const rec = valid({
        id: newId(), name: name.value.trim() || defaultName(), type: app.type, seed: app.seed,
        overrides: clean(app.overrides), view: clean(exp()?.worldView?.(app)), saved: Date.now(),
      });
      if (!rec) { ui.toast({ kind: 'error', title: 'Could not save this world' }); return; }
      const next = [rec, ...records()].slice(0, CAP);
      if (!persist(next)) { ui.toast({ kind: 'error', title: 'Could not save', message: 'Browser storage is unavailable or full.' }); return; }
      worlds = next;
      name.value = '';
      refresh();
      ui.toast({ kind: 'ok', title: 'World saved', message: rec.name });
    }
    function load(w) {
      Promise.resolve().then(() => {
        const loadWorld = exp()?.loadWorld;
        if (!loadWorld) throw new Error('The export helpers are not available.');
        return loadWorld(app, w);
      })
        .then(() => ui.toast({ kind: 'ok', title: 'World loaded', message: w.name }))
        .catch((e) => ui.toast({ kind: 'error', title: 'Could not load world', message: String(e?.message || e) }));
    }
    function rename(w, label) {
      const input = h('input', { type: 'text', maxlength: '60', class: 'ws-world-name', 'aria-label': 'World name' });
      input.value = w.name;
      label.replaceWith(input);
      input.focus();
      input.select();
      let done = false;
      const finish = (keep) => {
        if (done) return;
        done = true;
        const v = keep ? input.value.trim().slice(0, 60) : w.name;
        if (keep && v && v !== w.name) {
          worlds = records();
          const target = worlds.find((x) => x.id === w.id);
          if (target) target.name = v;
          if (persist(worlds)) ui.toast({ kind: 'ok', title: 'World renamed', message: v });
          else ui.toast({ kind: 'error', title: 'Could not rename', message: 'Browser storage is unavailable or full.' });
        }
        refresh();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
    }
    async function copyLink(w) {
      const url = exp()?.savedURL?.(w);
      if (!url) return;
      const ok = exp()?.copyText ? await exp().copyText(url) : false;
      ui.toast(ok ? copied(url, w.name) : { kind: 'error', title: 'Copy failed', message: 'Use the Export tab to copy a link.' });
    }
    function remove(w) {
      const next = records().filter((x) => x.id !== w.id);
      if (!persist(next)) { ui.toast({ kind: 'error', title: 'Could not delete', message: 'Browser storage is unavailable.' }); return; }
      worlds = next;
      refresh();
      ui.toast({ kind: 'ok', title: 'World deleted', message: w.name });
    }
    function exportLibrary() {
      const library = { app: 'worldsmith:worlds', version: 1, worlds: worlds.map(clean) };
      exp()?.save?.(new Blob([JSON.stringify(library, null, 2)], { type: 'application/json' }), 'worldsmith_worlds.json');
      ui.toast({ kind: 'ok', title: 'Worlds exported', message: plural(worlds.length) });
    }
    async function importLibrary(f) {
      if (f.size > 4e6) { ui.toast({ kind: 'error', title: 'That file is too large to be a worlds file.' }); return; }
      try {
        const data = JSON.parse(await f.text());
        const raw = Array.isArray(data) ? data : Array.isArray(data?.worlds) ? data.worlds : null;
        if (!raw) throw new Error('Expected a worlds JSON file.');
        const incoming = raw.slice(0, CAP).map(valid).filter(Boolean);
        if (!incoming.length) throw new Error('That file has no usable worlds.');
        const byId = new Map(records().map((w) => [w.id, w]));
        for (const w of incoming) byId.set(w.id, w);
        const next = [...byId.values()].sort((a, b) => b.saved - a.saved).slice(0, CAP);
        if (!persist(next)) throw new Error('Browser storage is unavailable or full.');
        worlds = next;
        refresh();
        ui.toast({ kind: 'ok', title: 'Worlds imported', message: `${plural(incoming.length)} in the library` });
      } catch (e) { ui.toast({ kind: 'error', title: 'Import failed', message: String(e?.message || e) }); }
    }

    refresh();
    return { el: section.el, refresh };
  }

  /** used by the Tune tab's "Save and share" button; copies the full view-aware link */
  CT.copyWorldLink = async function (ui) {
    const u = ui || WS.ui.instance;
    const toast = u?.toast || WS.ui.instance?.toast;
    const app = u?.app || WS.app;
    if (!app?.spec) { toast?.({ kind: 'error', title: 'No world to share yet' }); return false; }
    const url = WS.ui.export?.shareURL?.(app);
    if (!url) { toast?.({ kind: 'error', title: 'Could not build a link' }); return false; }
    const ok = WS.ui.export?.copyText ? await WS.ui.export.copyText(url) : false;
    toast?.(ok ? copied(url) : { kind: 'error', title: 'Copy failed', message: 'Use the Export tab to copy a link.' });
    return ok;
  };
  CT.shareSection = shareSection;
})();
