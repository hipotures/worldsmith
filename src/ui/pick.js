// Picking: which body of the world on screen is under a pointer, and the one selection the app keeps.  Pure maths, no DOM and no WebGL
// (test/pick.test.mjs runs it in Node); src/ui/selection.js is the part that listens to the page and draws.
//
//   WS.ui.pick.cameraOf(camera, W, H)           the orbit camera as picking needs it: eye, axes, the tangent of half the field of view, the size in px
//   WS.ui.pick.project(cam, p) / rayAt(cam, x, y)   a world point on the screen, and the ray through a pixel
//   WS.ui.pick.targetsOf(spec, t, {model, sun}) the bodies of the world at world time t, in the engine's frame (the main body at the origin,
//                                               radius 1): the giant, its moons, the minor moons (as points), a moon world's giant and siblings,
//                                               and the moons a rocky world has of its own
//   WS.ui.pick.pick(targets, cam, x, y)         the front-most body under a pixel: {target, t, disc, x, y, rpx}, or null
//   WS.ui.pick.screenOf(targets, cam, key)      where a body is on the screen, how large, and whether another body hides it
//   selection: null | {kind: 'giant'} | {kind: 'swarm'} | {kind: 'moon' | 'sibling' | 'own', index}
//     normalize, same, valid, orderOf, step, afterRemove, panelTarget, labelOf
//
// Rules: the nearest body along the ray wins, so a body behind another body's disc cannot be picked; a body smaller than MIN_PX on the
// screen is still a MIN_PX target (a point of light of the swarm, POINT_PX); the main body of the world is a target too (so it hides what
// is behind it), but picking it is not a selection.  A click is a press and release within CLICK_PX of each other and CLICK_MS of time.
(function () {
  'use strict';
  const WS = window.WS;
  const UI = WS.ui;
  const { v3, clamp, DEG } = WS.core.math;

  const MIN_PX = 10, POINT_PX = 8, CLICK_PX = 5, CLICK_MS = 400, HOVER_MS = 120, RING_GAP = 4;
  const OWN_MAX = 4;                     // the moons a rocky world draws of its own (render/terrestrial/moons.js)
  const POINTS_MAX = 256;                // the points the gas renderer keeps (the model cuts its list there too)
  const KINDS = ['giant', 'moon', 'sibling', 'own', 'swarm'];
  const SYS = () => WS.gen && WS.gen.system;
  const LOGIC = () => WS.controls && WS.controls.moonLogic;
  const isPlain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

  // ------------------------------------------------------------------------------------------------------------------- the camera
  /** the orbit camera at this moment, for a view W x H pixels (CSS pixels of the canvas box) */
  function cameraOf(camera, W, H) {
    const b = camera.basis(), fovY = num(b.fov, camera.fov) * DEG, tan = Math.tan(fovY / 2);
    return { eye: b.position, f: b.forward, r: b.right, u: b.up, tan, aspect: W / H, W, H, focal: H / 2 / tan };
  }
  /** a world point on the screen (pixels from the top left of the view), its depth along the view axis and its distance; null behind the eye */
  function project(cam, p) {
    const rel = v3.sub(p, cam.eye), depth = v3.dot(rel, cam.f);
    if (!(depth > 1e-9)) return null;
    const nx = v3.dot(rel, cam.r) / depth / (cam.tan * cam.aspect), ny = v3.dot(rel, cam.u) / depth / cam.tan;
    return { x: (nx + 1) * 0.5 * cam.W, y: (1 - ny) * 0.5 * cam.H, depth, dist: v3.len(rel) };
  }
  /** the unit direction of the ray through a pixel */
  function rayAt(cam, x, y) {
    const nx = (x / cam.W) * 2 - 1, ny = 1 - (y / cam.H) * 2;
    return v3.normalize(v3.add(cam.f, v3.add(v3.scale(cam.r, nx * cam.tan * cam.aspect), v3.scale(cam.u, ny * cam.tan))));
  }
  /** how large a sphere of this radius, this far away, looks: the radius of its disc in pixels */
  const radiusPx = (cam, dist, radius) => (radius > 0 ? (dist > radius ? cam.focal * Math.tan(Math.asin(radius / dist)) : Infinity) : 0);
  function measure(cam, target) {
    const c = project(cam, target.pos);
    return c && { ...c, rpx: radiusPx(cam, c.dist, target.radius) };
  }

  // -------------------------------------------------------------------------------------------------------------------- picking
  /**
   * The front-most target under pixel (x, y).  A target is hit inside its disc, or within MIN_PX (POINT_PX for a point of light) of its
   * centre when it is small on the screen; among the hits the nearest along the ray wins (for a hit inside the disc, where the ray enters
   * the sphere; for one in the margin, where the ray passes closest).
   */
  function pick(targets, cam, x, y, opts = {}) {
    const minPx = num(opts.minPx, MIN_PX), pointPx = num(opts.pointPx, POINT_PX), ray = rayAt(cam, x, y);
    let best = null;
    for (const target of targets) {
      const m = measure(cam, target);
      if (!m) continue;
      const d = Math.hypot(x - m.x, y - m.y);
      if (d > Math.max(m.rpx, target.point ? pointPx : minPx)) continue;
      const oc = v3.sub(target.pos, cam.eye), b = v3.dot(oc, ray);
      if (!(b > 0)) continue;
      const disc = d <= m.rpx;
      let t = b;
      if (disc) t = b - Math.sqrt(Math.max(b * b - (v3.dot(oc, oc) - target.radius * target.radius), 0));
      if (!best || t < best.t) best = { target, t, disc, x: m.x, y: m.y, rpx: m.rpx };
    }
    return best;
  }
  /** where a target is on the screen: {x, y, rpx, depth, onScreen, hidden}; hidden: the disc of a nearer body covers it; null behind the eye or unknown */
  function screenOf(targets, cam, key) {
    const me = targets.find((t) => t.key === key);
    const a = me && measure(cam, me);
    if (!a) return null;
    let hidden = false;
    for (const o of targets) {
      if (o === me || o.point) continue;
      const b = measure(cam, o);
      if (b && b.dist < a.dist && Math.hypot(a.x - b.x, a.y - b.y) + Math.min(a.rpx, 2) <= b.rpx) { hidden = true; break; }
    }
    const margin = Math.min(a.rpx, 40);
    const onScreen = a.x >= -margin && a.x <= cam.W + margin && a.y >= -margin && a.y <= cam.H + margin;
    return { x: a.x, y: a.y, rpx: a.rpx, depth: a.depth, dist: a.dist, onScreen, hidden };
  }

  // ---------------------------------------------------------------------------------------------------------------- the bodies
  let modelCache = { spec: null, key: '', model: null };
  /** the system model of the cinema (src/cinema/system-shots.js), cached for a spec and a star; null for a world with no system or without the cinema */
  function modelOf(spec, sun) {
    const make = WS.cinema && WS.cinema.systemModel;
    if (!make || !spec) return null;
    const key = sun ? `${sun.az}|${sun.el}` : '';
    if (modelCache.spec === spec && modelCache.key === key) return modelCache.model;
    let model = null;
    try { model = make(spec, sun ? { sun } : {}) || null; } catch (e) { WS.reportError?.('picking: system model', e); }
    modelCache = { spec, key, model };
    return model;
  }

  /** the moons of a rocky world as the renderer draws them (render/terrestrial/moons.js, Moons.setList and state): at most four, none when switched off */
  function ownList(spec) {
    return (spec?.display?.moons === false ? [] : Array.isArray(spec?.moons) ? spec.moons : []).slice(0, OWN_MAX);
  }
  /** the same placement as Moons.setList: azimuth and elevation are measured in the spec's own opening view, then the moon turns about an axis near the pole */
  function ownMoons(spec) {
    const cam = spec.camera || {}, yaw = cam.yaw ?? 0, pitch = cam.pitch ?? 0.18;
    const back = v3.fromAzEl(yaw, pitch);
    const right = v3.normalize(v3.cross(v3.scale(back, -1), [0, 1, 0]));
    const up = v3.cross(right, v3.scale(back, -1));
    const tilt = spec.display?.axialTilt ?? 0;
    const pole = [-Math.sin(tilt), Math.cos(tilt), 0];
    return ownList(spec).map((m, i) => {
      const radius = clamp(m.radius ?? 0.15, 0.01, 2);
      const distance = Math.max(m.distance ?? 4 + i * 2, 1.4 + radius);
      let p0;
      if (Array.isArray(m.position)) p0 = m.position.slice(0, 3);
      else {
        const az = (m.azimuth ?? 140) * DEG, el = (m.elevation ?? 12) * DEG;
        const d = v3.add(v3.add(v3.scale(right, Math.cos(el) * Math.sin(az)), v3.scale(up, Math.sin(el))), v3.scale(back, Math.cos(el) * Math.cos(az)));
        p0 = v3.scale(v3.normalize(d), distance);
      }
      const n = v3.normalize(p0);
      let axis = v3.sub(pole, v3.scale(n, v3.dot(pole, n)));
      axis = v3.len(axis) < 1e-3 ? v3.perp(n) : v3.normalize(axis);
      const speed = m.speed ?? 0.014 * Math.pow(4 / distance, 1.5);
      return { index: i, record: m, radius, p0, axis, speed, pos: (t) => v3.rotate(p0, axis, speed * t) };
    });
  }

  /**
   * Everything in the picture that can be picked, at world time t (animation seconds, the engine's `time`).  Each target is
   *   {key, sel, role: 'giant'|'moon'|'sibling'|'own'|'point'|'main', kind: 'giant'|'world'|'body'|'moon'|'swarm'|'main', record, pos, radius, sizeKm, point}
   * with `sel` the selection it stands for (null for the main body).  deps.model overrides the system model; deps.sun = {az, el} degrees.
   */
  function targetsOf(spec, t = 0, deps = {}) {
    if (!spec) return [];
    const out = [];
    const model = deps.model !== undefined ? deps.model : modelOf(spec, deps.sun);
    const S = SYS();
    if (model && model.view === 'giant') {
      const list = spec.gas?.moons?.list || [];
      for (const b of model.bodies) {
        if (b.role === 'giant') out.push({ key: 'giant', sel: { kind: 'giant' }, role: 'giant', kind: 'giant', pos: b.pos(t), radius: b.radius, sizeKm: model.giantKm, name: spec.typeName });
        else if (b.role === 'moon') {
          const index = list.indexOf(b.record);
          if (index >= 0) out.push({ key: `moon:${index}`, sel: { kind: 'moon', index }, role: 'moon', kind: b.kind, record: b.record, pos: b.pos(t), radius: b.radius, sizeKm: b.sizeKm });
        }
      }
      // the points of light: first the moons of the list beyond the eight spheres, then the swarm (the model keeps them in that order)
      const featured = new Set(model.moons.map((b) => b.record));
      const rest = list.slice(0, S.LIMITS.moons).filter((m) => m && m.visible !== false && !featured.has(m) && S.isV2(m));
      const n = Math.min(model.points.length, POINTS_MAX);
      for (let i = 0; i < n; i++) {
        const own = i < rest.length ? list.indexOf(rest[i]) : -1;
        out.push({ key: `point:${i}`, sel: own >= 0 ? { kind: 'moon', index: own } : { kind: 'swarm' }, role: 'point', kind: own >= 0 ? 'body' : 'swarm', record: own >= 0 ? rest[i] : null, pos: model.pointPos(i, t), radius: 0, point: true });
      }
    } else if (model && model.view === 'moon') {
      const sibs = spec.system?.siblings || [];
      for (const b of model.bodies) {
        if (b.role === 'focus') out.push({ key: 'main', sel: null, role: 'main', kind: 'main', pos: b.pos(t), radius: b.radius, sizeKm: model.moonKm, name: spec.typeName });
        else if (b.role === 'giant') out.push({ key: 'giant', sel: { kind: 'giant' }, role: 'giant', kind: 'giant', pos: b.pos(t), radius: b.radius, sizeKm: model.giantKm, name: model.info?.spec?.typeName });
        else if (b.role === 'sibling') {
          const index = sibs.indexOf(b.record);
          if (index >= 0) out.push({ key: `sibling:${index}`, sel: { kind: 'sibling', index }, role: 'sibling', kind: b.kind, record: b.record, pos: b.pos(t), radius: b.radius, sizeKm: b.sizeKm });
        }
      }
    } else if (spec.family === 'terrestrial') {
      out.push({ key: 'main', sel: null, role: 'main', kind: 'main', pos: [0, 0, 0], radius: 1, sizeKm: num(spec.physical?.radiusKm, 0), name: spec.typeName });
    }
    if (spec.family === 'terrestrial') {
      const km = num(spec.physical?.radiusKm, 0);
      for (const m of ownMoons(spec)) out.push({ key: `own:${m.index}`, sel: { kind: 'own', index: m.index }, role: 'own', kind: 'moon', record: m.record, pos: m.pos(t), radius: m.radius, sizeKm: m.radius * km });
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------------------------------ selection
  /** a selection as the app keeps it: null, or {kind} / {kind, index}; the main body of the world is no selection */
  function normalize(sel) {
    if (!isPlain(sel) || !KINDS.includes(sel.kind)) return null;
    return sel.kind === 'giant' || sel.kind === 'swarm' ? { kind: sel.kind } : { kind: sel.kind, index: Math.max(0, Math.floor(num(Number(sel.index), 0))) };
  }
  const same = (a, b) => (!a && !b) || (!!a && !!b && a.kind === b.kind && (a.index ?? -1) === (b.index ?? -1));
  /** does this selection still name something in the world? (the moon cards can be removed, the giant switched off) */
  function valid(sel, spec) {
    sel = normalize(sel);
    if (!sel || !spec) return false;
    const S = SYS();
    if (sel.kind === 'giant') return spec.family === 'gas' || (spec.family === 'terrestrial' && !!spec.system?.giant?.enabled);
    if (sel.kind === 'moon') return spec.family === 'gas' && isPlain((spec.gas?.moons?.list || [])[sel.index]);
    if (sel.kind === 'sibling') return spec.family === 'terrestrial' && !!spec.system?.giant?.enabled && isPlain((spec.system.siblings || [])[sel.index]);
    if (sel.kind === 'own') return spec.family === 'terrestrial' && sel.index < OWN_MAX && isPlain((Array.isArray(spec.moons) ? spec.moons : [])[sel.index]);
    if (sel.kind === 'swarm') return spec.family === 'gas' && !!S && S.normalizeSwarm(spec.gas?.moons?.swarm).count > 0;
    return false;
  }
  /**
   * Does a click on this body go there, rather than select it?  A moon of a giant (a world, or a body, which is visited as the world it would be), another
   * moon in a moon's sky, and the giant in a moon's sky go there; the giant in its own view is the world on screen, and the swarm and a rocky world's own
   * moons are only selected.
   */
  function travels(sel, spec) {
    sel = normalize(sel);
    if (!sel || !spec) return false;
    if (sel.kind === 'moon') return spec.family === 'gas' && valid(sel, spec);
    if (sel.kind === 'sibling') return valid(sel, spec);
    if (sel.kind === 'giant') return spec.family === 'terrestrial' && valid(sel, spec);
    return false;
  }
  const RANK = { giant: 0, moon: 1, sibling: 2, own: 3, swarm: 4 };
  /** the selections a world offers, in the order [ and ] step through them: the giant, the moons (by list), the siblings, the world's own moons, the swarm */
  function orderOf(targets) {
    const seen = new Map();
    for (const t of targets) if (t.sel && !seen.has(`${t.sel.kind}:${t.sel.index ?? ''}`)) seen.set(`${t.sel.kind}:${t.sel.index ?? ''}`, t.sel);
    return [...seen.values()].sort((a, b) => RANK[a.kind] - RANK[b.kind] || (a.index ?? 0) - (b.index ?? 0));
  }
  /** the selection one step on (dir 1) or back (dir -1) from `sel`, wrapping round; from nothing, the first or the last */
  function step(sel, targets, dir = 1) {
    const list = orderOf(targets);
    if (!list.length) return null;
    const i = list.findIndex((x) => same(x, normalize(sel)));
    if (i < 0) return dir > 0 ? list[0] : list[list.length - 1];
    return list[(i + (dir > 0 ? 1 : -1) + list.length) % list.length];
  }
  /** the selection after the card of kind `kind` at `index` was removed: the later ones move up, and a removed one is no longer selected */
  function afterRemove(sel, kind, index) {
    sel = normalize(sel);
    if (!sel || sel.kind !== kind || sel.index === undefined) return sel;
    if (sel.index === index) return null;
    return sel.index > index ? { kind, index: sel.index - 1 } : sel;
  }
  /** what the Tune panel shows for a selection: the group to open and, where it has cards, the card ({group, card, scroll}); null for no selection */
  function panelTarget(sel, spec) {
    sel = normalize(sel);
    if (!sel) return null;
    if (sel.kind === 'moon') return { group: 'gas-moons', card: sel.index };
    if (sel.kind === 'swarm') return { group: 'gas-swarm', card: null };
    if (sel.kind === 'own') return { group: 'rings', card: sel.index };
    if (sel.kind === 'sibling') return { group: 'system', card: null };
    return spec?.family === 'gas' ? { group: 'size', card: null } : { group: 'system', card: null };   // the giant: its own groups, or the one that says what it does in the sky
  }

  // ---------------------------------------------------------------------------------------------------------------------- labels
  /**
   * The words that go beside a body: {title, detail}.  A moon is called what its card is called (WS.controls.moonLogic.cardTitle) and has
   * the size its card shows; the giant and the world are called by their type.
   */
  /** "kind · size · ...": the kind word is left out when the title already says it ("Gas Giant", "Regolith moon") */
  const detailOf = (title, word, ...rest) => [new RegExp(`\\b${word}`, 'i').test(title) ? '' : word, ...rest].filter(Boolean).join(' · ');
  function labelOf(target, spec) {
    const L = LOGIC(), S = SYS();
    const km = (v) => (L ? L.kmText(v) : `${Math.round(v)} km`);
    const giantText = (v) => (L ? L.worldText('gas', v) : `${Math.round(v)} km`);
    if (!target) return { title: '', detail: '' };
    if (target.role === 'giant') { const title = target.name || 'Giant'; return { title, detail: detailOf(title, 'giant', giantText(target.sizeKm)) }; }
    if (target.role === 'main') {
      const title = target.name || 'This world';
      return { title, detail: detailOf(title, spec?.system?.giant?.enabled ? 'this moon' : 'world', L ? L.worldText(spec?.family === 'gas' ? 'gas' : 'terrestrial', target.sizeKm) : '') };
    }
    if (target.role === 'point' && target.kind === 'swarm') {
      const w = S ? S.normalizeSwarm(spec?.gas?.moons?.swarm) : null;
      return { title: 'Minor moons', detail: w ? `${w.count} ${w.count === 1 ? 'body' : 'bodies'} · ${Math.round(w.minKm)} to ${Math.round(w.maxKm)} km` : '' };
    }
    if (target.role === 'own') {
      const title = L ? L.ownTitle(target.record) : 'Moon';
      return { title, detail: detailOf(title, 'moon', L ? L.ownText(target.sizeKm) : km(target.sizeKm)) };
    }
    const rec = target.record && L ? L.toV2(target.record, num(spec?.physical?.radiusKm, 70000)) : target.record;
    const title = L && rec ? L.cardTitle(rec) : 'Moon';
    return { title, detail: detailOf(title, rec && rec.kind === 'world' ? 'world' : 'body', km(target.sizeKm), target.role === 'sibling' ? 'in the sky' : '') };
  }

  UI.pick = {
    MIN_PX, POINT_PX, CLICK_PX, CLICK_MS, HOVER_MS, RING_GAP, OWN_MAX, KINDS,
    cameraOf, project, rayAt, radiusPx, pick, screenOf,
    modelOf, ownList, ownMoons, targetsOf,
    normalize, same, valid, travels, orderOf, step, afterRemove, panelTarget, labelOf,
  };
})();
