// The in-picture HUD: a game style survey readout (name, type, data about the world, live telemetry from the camera)
// drawn INTO the canvas as the last pass of every frame. The recorder captures only the canvas, so a HUD drawn here is in
// videos and screenshots; a DOM overlay never could be.
//
//   engine.settings.hud = 'full' | 'title' | 'off'     // the engine sets hud.mode from it and calls hud.render(frame, {alpha})
//   hud.setWorld(spec, instance)   // content for a world; restarts the intro
//   hud.begin() / hud.end(2.5)     // a film or recording starts / its closing fade starts
//   hud.seek(seconds) / seek(Infinity) / seek(null)   // freeze at a time (stills, tests) / the fully revealed state / run again
//   hud.caption = 'Dive'           // take over the phase line (null gives it back); left alone it names the phase of the flight from
//                                  // the telemetry: approach, medium orbit, descent, surface survey, terminator crossing ...
//
// Layers: Hud.describe(spec) is the pure content model (no DOM, no GL: test/hud.test.mjs checks it for every world type);
// Hud.paint(g, W, H, state) draws that content with Canvas2D (any 2D context, so tests can use a recording one); the Hud
// class owns the offscreen canvas (at the output size, capped at 3840 px wide), uploads it to a texture when something
// visible changed (at most 30 times a second) and composites it with one blended full screen quad every frame.
(function () {
  'use strict';
  const WS = window.WS;
  WS.render = WS.render || {};

  // ------------------------------------------------------------------------------------------------------ small helpers
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const outCubic = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;
  const DEG = Math.PI / 180;
  /** 0 before a, 1 after b, eased between */
  const span = (t, a, b) => (b > a ? smooth((t - a) / (b - a)) : t >= b ? 1 : 0);
  const hash = (a, b) => { let h = Math.imul(a + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296; };

  const fixed = (v, d) => v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 }).replace('-', '−');
  /** about three significant digits, thousands separated (the Data tab's rule, so the numbers agree) */
  function nice(v) {
    const a = Math.abs(v);
    if (a >= 1e9) return `${fixed(v / 1e9, 2)} bn`;
    if (a >= 1e6) return `${fixed(v / 1e6, 2)} M`;
    if (a >= 100) return fixed(v, 0);
    if (a >= 10) return fixed(v, 1);
    if (a >= 0.01 || a === 0) return fixed(v, 2);
    return v.toExponential(1).replace('-', '−');
  }
  const signed = (v, d = 0) => `${v < 0 ? '−' : '+'}${fixed(Math.abs(v), d)}`;
  const clock = (s) => { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const caps = (s) => String(s).toUpperCase();
  /** "formerWorld" / "largest body" -> "Former world" */
  const sentence = (s) => String(s).replace(/([a-z])([A-Z])/g, (m, a, b) => `${a} ${b.toLowerCase()}`).replace(/^./, (c) => c.toUpperCase());
  const SUB = '₀₁₂₃₄₅₆₇₈₉';
  const subscript = (s) => String(s).replace(/(?<=[A-Za-z)])\d+/g, (d) => [...d].map((c) => SUB[+c]).join(''));
  /** text that is safe to show: never 'undefined', 'NaN' or 'null' */
  const clean = (v) => { const s = v === undefined || v === null ? '' : String(v); return /undefined|NaN|\bnull\b/.test(s) ? '' : s; };

  const GAS_NAMES = { N2: 'Nitrogen', O2: 'Oxygen', CO2: 'Carbon dioxide', Ar: 'Argon', H2O: 'Water vapour', CH4: 'Methane', H2: 'Hydrogen', He: 'Helium', NH3: 'Ammonia', SO2: 'Sulfur dioxide', H2S: 'Hydrogen sulfide', CO: 'Carbon monoxide', Ne: 'Neon', Na: 'Sodium', K: 'Potassium' };
  const RATINGS = [[85, 'IDEAL'], [65, 'HABITABLE'], [40, 'MARGINAL'], [15, 'HARSH'], [-1, 'HOSTILE']];
  /** worlds around which the camera really orbits a body: they get an altitude, a subpoint and an orbital speed */
  const GLOBES = new Set(['terrestrial', 'gas', 'shrouded', 'broken', 'crescent']);

  // ------------------------------------------------------------------------------------------------------------ styles
  /**
   * A style is how the same content and telemetry are drawn: {id, name, blurb, full(g, L, P), title(g, L, P)} plus optional
   * live (the 'full' picture moves every frame, so it is redrawn at 30 Hz), titleLive, settled(content) (seconds until the
   * intro is over), titleSpan [from, until] (seconds the title card is on screen) and titleMid (the frozen 'title' time), and cards: true
   * when full() leaves out the card (the name, type and data) if P.card === false and draws the rest (frame, ladder, telemetry): a film that
   * comes back to a body whose card has played once gets no second one. A style without it shows the readout as it is when settled.
   * STYLES lists them in display order for the interface; this file registers 'survey', hud-styles.js the others.
   */
  const STYLES = [];
  const REGISTRY = new Map();
  function registerStyle(def) {
    if (!def || !def.id || typeof def.full !== 'function' || typeof def.title !== 'function') throw new Error('a HUD style needs an id, full() and title()');
    const entry = { id: def.id, name: def.name || def.id, blurb: def.blurb || '' };
    const at = STYLES.findIndex((x) => x.id === def.id);
    if (at >= 0) STYLES[at] = entry; else STYLES.push(entry);
    REGISTRY.set(def.id, def);
    return def;
  }
  const styleOf = (id) => REGISTRY.get(id) || REGISTRY.get('survey');

  // ---------------------------------------------------------------------------------------------------------- content
  /**
   * What the HUD says about a world. Pure data (strings and numbers), built from spec.physical and spec.game the way the Data
   * tab reads them, so the two always agree. Every field is optional in the spec: a row that has no data is simply absent.
   */
  function describe(spec) {
    spec = spec || {};
    const p = spec.physical || {}, g = spec.game || {};
    const gaseous = spec.family === 'gas';
    const rows = [];
    const add = (key, label, text, unit = '', value = null) => { text = clean(text); if (text) rows.push({ key, label: caps(label), text, unit, value: isNum(value) ? value : null }); };

    if (isNum(p.radiusKm)) add('radius', p.radiusKind ? sentence(p.radiusKind) : 'Radius', nice(p.radiusKm), 'km', p.radiusKm);
    if (isNum(p.massEarth)) add('mass', 'Mass', nice(p.massEarth), '× Earth', p.massEarth);
    if (isNum(p.gravityG)) {
      const label = p.gravityKind ? `${sentence(p.gravityKind)} gravity` : gaseous ? 'Cloud-top gravity' : 'Gravity';
      add('gravity', label, nice(p.gravityG), 'g', p.gravityG);
    }
    const locked = !!(p.tidallyLocked || spec.display?.tidallyLocked);
    if (locked) add('day', 'Day', 'Locked');
    else if (isNum(p.dayHours)) { if (Math.abs(p.dayHours) > 200) add('day', 'Day', nice(p.dayHours / 24), 'days', p.dayHours / 24); else add('day', 'Day', nice(p.dayHours), 'h', p.dayHours); }
    if (isNum(p.yearDays)) {
      const label = p.yearKind ? sentence(p.yearKind) : 'Year';
      if (p.yearDays > 1000) add('year', label, nice(p.yearDays / 365.25), 'years', p.yearDays / 365.25);
      else if (p.yearDays < 2) add('year', label, nice(p.yearDays * 24), 'h', p.yearDays * 24);
      else add('year', label, nice(p.yearDays), 'days', p.yearDays);
    }
    if (isNum(p.meanTempC)) add('temp', 'Mean temp', fixed(Math.round(p.meanTempC), 0), '°C', p.meanTempC);
    if (isNum(p.pressureBar)) {
      const b = p.pressureBar;
      if (b < 1e-4) add('pressure', 'Pressure', 'Vacuum');
      else if (b < 0.1) add('pressure', 'Pressure', nice(b * 1000), 'mbar', b * 1000);
      else add('pressure', 'Pressure', nice(b), 'bar', b);
    }
    const exotic = typeof p.liquid === 'string' && p.liquid !== 'water';
    if (exotic && isNum(p.liquidPct) && p.liquidPct > 0) add('liquid', `${sentence(p.liquid)} cover`, nice(p.liquidPct), '%', p.liquidPct);
    else if (isNum(p.waterPct) && !(gaseous && p.waterPct === 0) && !(exotic && p.waterPct === 0)) add('water', 'Surface water', nice(p.waterPct), '%', p.waterPct);
    const moons = Array.isArray(p.moons) ? p.moons.length : p.moons;
    if (isNum(moons)) add('moons', 'Moons', fixed(moons, 0), '', moons);
    if (isNum(p.orbitAU)) add('orbit', 'Orbit', nice(p.orbitAU), 'AU', p.orbitAU);
    if (p.starClass) add('star', 'Host star', String(p.starClass));
    if (isNum(p.density)) add('density', 'Density', nice(p.density), 'g/cm³', p.density);
    if (isNum(p.icePct) && p.icePct > 0) add('ice', 'Ice cover', nice(p.icePct), '%', p.icePct);

    const gases = (Array.isArray(p.atmosphere) ? p.atmosphere : []).filter((x) => x && x.gas !== undefined && isNum(+x.pct) && +x.pct > 0)
      .map((x) => {
        const raw = String(x.gas);
        const formula = clean(x.formula ? x.formula : GAS_NAMES[raw] ? subscript(raw) : '');
        const word = /^[a-z]{3}/.test(formula) ? '' : formula; // "dust", "spores" are words, not formulae
        return { name: clean(GAS_NAMES[raw] || raw), formula: word || clean(raw).slice(0, 8), pct: +x.pct };
      })
      .sort((a, b) => b.pct - a.pct);
    const shown = (pct) => (pct >= 10 ? fixed(pct, 1) : pct >= 0.1 ? fixed(pct, 2) : pct >= 0.001 ? fixed(pct, 3) : '<0.001');
    const atmosphere = gases.map((x) => ({ ...x, text: `${shown(x.pct)}%` }));

    const score = isNum(g.habitability) ? clamp(g.habitability, 0, 100) : null;
    const T = { min: isNum(p.minTempC) ? p.minTempC : null, mean: isNum(p.meanTempC) ? p.meanTempC : null, max: isNum(p.maxTempC) ? p.maxTempC : null };
    const hasTemp = T.mean !== null || (T.min !== null && T.max !== null);
    const sizeClass = clean(g.sizeClass);
    const sentenceOf = (t) => { const s = clean(t).replace(/\s+/g, ' ').trim(); const m = /^(.+?[.!?])(\s|$)/.exec(s); const one = m ? m[1] : s; return one.length > 118 ? `${one.slice(0, 115).replace(/\s+\S*$/, '')}…` : one; };
    const cam = spec.camera || {};
    const globe = GLOBES.has(spec.family) && isNum(p.radiusKm) && p.radiusKm > 0;
    return {
      name: clean(spec.name) || clean(spec.typeName) || 'Unknown world',
      type: clean(spec.typeName) || 'World',
      sizeClass,
      overline: caps(clean(spec.category) || 'World'),
      subtitle: caps([clean(spec.typeName), sizeClass].filter(Boolean).join(' · ')),
      seed: isNum(spec.seed) ? `SEED ${String(spec.seed >>> 0).padStart(6, '0')}` : '',
      description: sentenceOf(g.summary || spec.description),
      rows,
      temperature: hasTemp ? T : null,
      atmosphere,
      atmosphereNote: atmosphere.length ? '' : 'NO APPRECIABLE ATMOSPHERE',
      pressureText: rows.find((r) => r.key === 'pressure') ? `${rows.find((r) => r.key === 'pressure').text} ${rows.find((r) => r.key === 'pressure').unit}`.trim() : '',
      habitability: score === null ? null : { score: Math.round(score), rating: RATINGS.find(([min]) => score >= min)[1] },
      hazards: (Array.isArray(g.hazards) ? g.hazards : []).map((h) => clean(typeof h === 'string' ? h : h?.name || h?.label)).filter(Boolean),
      resources: (Array.isArray(g.resources) ? g.resources : []).map((r) => ({ name: clean(typeof r === 'string' ? r : r?.name), abundance: typeof r === 'object' && r && isNum(+r.abundance) ? clamp(Math.round(+r.abundance), 0, 5) : null })).filter((r) => r.name),
      family: clean(spec.family),
      globe,
      radiusKm: isNum(p.radiusKm) ? p.radiusKm : null,
      massEarth: isNum(p.massEarth) ? p.massEarth : null,
      surfaceRadius: isNum(cam.surfaceRadius) ? cam.surfaceRadius : 1,
      minDistance: isNum(cam.minDistance) ? cam.minDistance : null,
      maxDistance: isNum(cam.maxDistance) ? cam.maxDistance : null,
      typeId: clean(spec.typeId),
    };
  }

  // ---------------------------------------------------------------------------------------------------------- timeline
  // Everything the HUD does in time is a pure function of t, seconds since begin(): a film fades in over its first 1.6 s, so
  // nothing starts before 1.7 s. The intro takes about 9 s; after that only the live readouts move.
  const TL = {
    frameStart: 1.7, frameDur: 1.3,         // corner brackets and edge ticks draw in
    scanStart: 2.0, scanDur: 2.0,           // one scan line sweeps the picture
    nameStart: 2.1, nameDur: 1.5,           // the name types in
    subStart: 3.3, subDur: 0.7,             // type line and rule
    ladderStart: 3.0, ladderDur: 1.5,       // the altitude ladder draws upwards
    rowsStart: 3.5, rowStep: 0.27, rowDur: 0.8,
    teleStart: 3.8, teleStep: 0.18, teleDur: 0.7,
    settled: 9.5,
    titleStart: 1.8, titleIn: 1.4, titleHoldEnd: 7.2, titleOut: 1.2, titleMid: 4.5,
  };
  /** the progress of the Nth data row (0..1) */
  const rowProgress = (t, i) => span(t, TL.rowsStart + i * TL.rowStep, TL.rowsStart + i * TL.rowStep + TL.rowDur);
  /** when the data rows end, then the widgets that follow them (temperature, atmosphere, habitability), then hazards and resources */
  const afterRows = (n) => TL.rowsStart + Math.max(0, n) * TL.rowStep + 0.25;
  const timeline = {
    ...TL, rowProgress, afterRows,
    /** characters of the name typed at time t */
    nameChars: (t, n) => Math.floor(clamp((t - TL.nameStart) / TL.nameDur, 0, 1) * n + 1e-9),
    /** 1 until `end` (seconds since begin()), then fading to 0 over `seconds` */
    outro: (t, end, seconds) => (end === null || end === undefined ? 1 : 1 - smooth((t - end) / Math.max(1e-3, seconds))),
    /** the title card's opacity at time t */
    titleAlpha: (t) => span(t, TL.titleStart, TL.titleStart + TL.titleIn * 0.5) * (1 - span(t, TL.titleHoldEnd, TL.titleHoldEnd + TL.titleOut)),
    /** the time at which nothing is still animating (for the 'full' mode: the intro is over) */
    settledAt: (content) => Math.max(TL.settled, afterRows((content?.rows?.length ?? 0)) + 2.6),
  };

  // ------------------------------------------------------------------------------------------------------------ accent
  /** the type's swatch in OKLCH, lightness and chroma normalised so it reads on dark glass (the same rule as the interface's accent) */
  function accentFor(hex) {
    const C = WS.core?.color;
    if (!C || !hex) return [140, 200, 255];
    const [r, g, b] = C.hex(hex);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = clamp(0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 0.76, 0.86);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const hue = Math.atan2(B, A);
    let chroma = clamp(Math.hypot(A, B) * 1.12, 0.035, 0.15), out = [0.6, 0.7, 0.9];
    for (let i = 0; i < 12; i++) {
      const a = chroma * Math.cos(hue), bb = chroma * Math.sin(hue);
      const x = (L + 0.3963377774 * a + 0.2158037573 * bb) ** 3, y = (L - 0.1055613458 * a - 0.0638541728 * bb) ** 3, z = (L - 0.0894841775 * a - 1.291485548 * bb) ** 3;
      out = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707612701 * z];
      if (out.every((v) => v >= -0.001 && v <= 1.001)) break;
      chroma *= 0.85;
    }
    return out.map((c) => Math.round(clamp(C.linearToSrgb(clamp(c, 0, 1)), 0, 1) * 255));
  }

  // --------------------------------------------------------------------------------------------------------- telemetry
  const GM_EARTH = 398600.4; // km^3/s^2
  /** kilometres in one unit of the frame's distances: the radius of the world on screen (its radius is 1), or, for a moon the HUD has moved to, the giant's (see Hud.setSubject) */
  const unitKm = (c) => (isNum(c.kmPerUnit) && c.kmPerUnit > 0 ? c.kmPerUnit : c.radiusKm);
  /**
   * What the camera sees of the world right now, from the frame the engine built: altitude above the surface (or range from
   * the centre for worlds that are not a single body), the point on the surface below the camera, the star's height there,
   * and the circular orbital speed at that height.
   */
  function telemetry(content, frame) {
    const out = {};
    const cam = frame?.camera;
    if (!content || !cam || !cam.pos) return out;
    const pos = cam.pos, r = Math.hypot(pos[0], pos[1], pos[2]);
    if (!(r > 0) || !isNum(content.radiusKm)) return out;
    const R = content.radiusKm, K = unitKm(content);
    if (content.globe) {
      const alt = Math.max(0, (r - content.surfaceRadius) * K);
      out.altitude = alt;
      const d = [pos[0] / r, pos[1] / r, pos[2] / r];
      const m = frame.invRotation;
      if (m && m.length >= 9) {
        const o = [m[0] * d[0] + m[3] * d[1] + m[6] * d[2], m[1] * d[0] + m[4] * d[1] + m[7] * d[2], m[2] * d[0] + m[5] * d[1] + m[8] * d[2]];
        out.lat = Math.asin(clamp(o[1], -1, 1)) / DEG;
        out.lon = Math.atan2(-o[2], o[0]) / DEG;
      }
      if (frame.sunDir) out.sun = Math.asin(clamp(d[0] * frame.sunDir[0] + d[1] * frame.sunDir[1] + d[2] * frame.sunDir[2], -1, 1)) / DEG;
      if (isNum(content.massEarth) && content.massEarth > 0) out.velocity = Math.sqrt((GM_EARTH * content.massEarth) / (R + alt));
    } else out.range = r * K;
    return out;
  }
  const altText = (km) => (km >= 1e6 ? `${fixed(km / 1e6, 2)} M` : km >= 100 ? fixed(km, 0) : fixed(km, 1));
  /** the readouts of one frame as strings (also the HUD's signature of "something changed") */
  function readouts(tel, content) {
    const cells = [];
    if (isNum(tel.altitude)) cells.push({ id: 'alt', label: 'ALT', text: altText(tel.altitude), unit: 'km' });
    if (isNum(tel.range)) cells.push({ id: 'rng', label: 'RANGE', text: altText(tel.range), unit: 'km' });
    if (isNum(tel.velocity)) cells.push({ id: 'vel', label: 'VEL', text: tel.velocity >= 100 ? fixed(tel.velocity, 0) : fixed(tel.velocity, 2), unit: 'km/s' });
    if (isNum(tel.sun)) cells.push({ id: 'sun', label: 'SUN', text: `${signed(tel.sun, 0)}°`, unit: '' });
    if (isNum(tel.lat) && isNum(tel.lon)) {
      cells.push({ id: 'lat', label: 'LAT', text: `${Math.abs(tel.lat).toFixed(1).padStart(4, '0')}°`, unit: tel.lat < 0 ? 'S' : 'N' });
      cells.push({ id: 'lon', label: 'LON', text: `${Math.abs(tel.lon).toFixed(1).padStart(5, '0')}°`, unit: tel.lon < 0 ? 'W' : 'E' });
    }
    return cells;
  }

  // ------------------------------------------------------------------------- attitude, memory and warnings
  const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const vlen = (a) => Math.hypot(a[0], a[1], a[2]);
  const vnorm = (a) => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const vmad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const wrap360 = (d) => ((d % 360) + 360) % 360;
  /**
   * Where the view points against the local horizon: heading (0 = north, 90 = east), pitch (+ looks up, - looks down at the
   * planet), bank (+ right wing down: the horizon turns the other way). A world that is not one body has no horizon, so it
   * uses its own axes (up = +Y, north = -Z): a cockpit style still has something steady to show.
   */
  function attitude(content, frame) {
    const cam = frame?.camera;
    if (!content || !cam || !cam.pos || !cam.forward || !cam.up || !cam.right) return null;
    const r = vlen(cam.pos);
    let U = [0, 1, 0], N = [0, 0, -1];
    if (content.globe && r > 0) {
      U = [cam.pos[0] / r, cam.pos[1] / r, cam.pos[2] / r];
      const m = frame.rotation;
      const axis = m && m.length >= 9 ? [m[3], m[4], m[5]] : [0, 1, 0]; // the spin axis in the world: the object's +Y
      let n = vmad(axis, U, -vdot(axis, U));
      if (vlen(n) < 1e-4) n = vmad([1, 0, 0], U, -U[0]); // straight above a pole: any direction will do
      N = vnorm(n);
    }
    const E = vnorm(vcross(N, U));
    const F = cam.forward, fu = vdot(F, U);
    const out = { pitch: Math.asin(clamp(fu, -1, 1)) / DEG, heading: null, bank: 0, up: U, north: N, east: E };
    const fh = vmad(F, U, -fu);
    if (vlen(fh) > 1e-3) out.heading = wrap360(Math.atan2(vdot(fh, E), vdot(fh, N)) / DEG);
    const up = vmad(U, F, -fu); // local up, seen across the view axis
    if (vlen(up) > 1e-3) out.bank = -Math.atan2(vdot(up, cam.right), vdot(up, cam.up)) / DEG;
    return out;
  }
  /** the star in object space and its sub-solar point (latitude, longitude in the survey map's convention) */
  function sunInfo(frame) {
    const d = frame?.sunDir;
    if (!d) return null;
    const m = frame.invRotation;
    const o = m && m.length >= 9 ? [m[0] * d[0] + m[3] * d[1] + m[6] * d[2], m[1] * d[0] + m[4] * d[1] + m[7] * d[2], m[2] * d[0] + m[5] * d[1] + m[8] * d[2]] : [d[0], d[1], d[2]];
    return { obj: o, lat: Math.asin(clamp(o[1], -1, 1)) / DEG, lon: Math.atan2(-o[2], o[0]) / DEG };
  }
  /** latitude (degrees) of the terminator at a longitude, for a star at object-space direction s */
  function terminatorLat(s, lonDeg) {
    const l = lonDeg * DEG;
    const a = s[0] * Math.cos(l) - s[2] * Math.sin(l);
    const sy = Math.abs(s[1]) < 1e-3 ? (s[1] < 0 ? -1e-3 : 1e-3) : s[1];
    return Math.atan(-a / sy) / DEG;
  }
  /** where the planet is in the picture: its centre in -1..1 of the frame (y up), its radius as a share of the half height, its distance */
  function project(content, frame) {
    const cam = frame?.camera;
    if (!content?.globe || !cam?.pos || !cam.forward || !cam.right || !cam.up || !cam.tanHalfFov) return null;
    const v = [-cam.pos[0], -cam.pos[1], -cam.pos[2]], z = vdot(v, cam.forward), dist = vlen(v);
    if (z <= 1e-6 || dist <= 0) return null;
    const ang = Math.asin(clamp(content.surfaceRadius / dist, 0, 1));
    return { x: vdot(v, cam.right) / (z * cam.tanHalfFov * (cam.aspect || 1)), y: vdot(v, cam.up) / (z * cam.tanHalfFov), r: Math.tan(ang) / cam.tanHalfFov, dist };
  }
  /** what one frame says about the world, ready to paint: the numbers (tel, att, sun, target) and the strings (readouts) */
  function snapshot(content, frame, isFull = true) {
    const tel = isFull ? telemetry(content, frame) : {};
    return { tel, att: isFull ? attitude(content, frame) : null, sun: isFull ? sunInfo(frame) : null, target: isFull ? project(content, frame) : null, readouts: readouts(tel, content), ladderValue: tel.altitude ?? tel.range };
  }
  /**
   * movie warnings: when the camera comes down through these heights (as a share of the radius) a banner flashes once. The
   * texts may depend on how the camera is moving (`s.climb`, see PHASE): a plunge is not an orbit.
   */
  const WARNINGS = [
    { id: 'orbit', below: 1.5, kind: 'info', text: (c, s) => (s && s.climb < -PHASE.steady * 2 ? 'PROXIMITY ALERT' : 'ORBIT ESTABLISHED'), sub: (c, s) => (s && s.climb < -PHASE.steady * 2 ? 'CLOSING FAST' : 'STABLE · NO ACTION') },
    { id: 'interface', below: 0.35, kind: 'caution', text: (c) => (c.atmosphere.length ? 'ATMOSPHERIC INTERFACE' : 'SURFACE APPROACH'), sub: (c) => (c.atmosphere.length ? 'ENTRY CORRIDOR OPEN' : 'NO ATMOSPHERE · NO DRAG') },
    { id: 'low', below: 0.15, kind: 'warning', text: () => 'LOW ALTITUDE', sub: () => 'BELOW SAFE MARGIN' },
    { id: 'terrain', below: 0.085, kind: 'alarm', text: (c) => (c.family === 'gas' ? 'CLOUD TOP PROXIMITY' : 'TERRAIN CLOSURE'), sub: () => 'PULL UP' },
  ];
  const WARN_SECONDS = 3.6;

  // ------------------------------------------------------------------------------------------------------------ phases
  /**
   * What a flight computer would call the situation, read from the telemetry alone and never from the shot being filmed
   * ("arrival", "flyby" and "departure" say what the camera does, which the craft would not know). Three things decide it:
   * how high the camera is as a share of the radius, whether it is closing or opening (the smoothed rate of change of the
   * logarithm of its height, per second: it does not depend on the size of the world or the speed of the film), and, when it
   * holds its height or drifts, what is below it.
   *
   * The heights follow astronautics: a low orbit is under about a third of the radius (2000 km round the Earth), a medium
   * orbit reaches the height of a geostationary one (5.6 radii) and beyond that it is a long way off.
   */
  const PHASE = {
    far: 6,          // above this share of the radius: a long way off
    high: 3,         // between this and `far`: a high orbit
    low: 0.35,       // below this: a low orbit, and the atmosphere if there is one
    surface: 0.12,   // below this: over the surface
    steady: 0.025,   // |d ln(height) / dt| under this per second holds its height
    drift: 0.075,    // ... and under this it drifts so slowly that what is below the camera still matters more
    dwell: 1.2,      // seconds a new phase must last before it is announced
    minDwell: 0.2,
  };
  const PHASES = {
    longRange: 'LONG-RANGE SCAN', approach: 'APPROACH', outbound: 'OUTBOUND', inbound: 'INBOUND', highOrbit: 'HIGH ORBIT', mediumOrbit: 'MEDIUM ORBIT',
    lowOrbit: 'LOW ORBIT', entry: 'ATMOSPHERIC ENTRY', descent: 'DESCENT', ascent: 'ASCENT', terrainApproach: 'TERRAIN APPROACH', cloudApproach: 'CLOUD-TOP APPROACH',
    surfaceSurvey: 'SURFACE SURVEY', cloudSurvey: 'CLOUD-TOP SURVEY', climbOut: 'CLIMB OUT', terminator: 'TERMINATOR CROSSING', polar: 'POLAR PASS', night: 'NIGHT PASS',
    standoff: 'STANDOFF ORBIT', closing: 'CLOSE APPROACH', closePass: 'CLOSE PASS', breakaway: 'BREAKING AWAY',
  };
  /**
   * The phase for a camera `s.value` kilometres from the surface (a globe) or from the centre (a ring, a swarm, a field), as
   * {id, label} or null when nothing is known. s: {value, globe, climb, sun, lat}.
   */
  function phaseOf(content, s) {
    const R = content && content.radiusKm;
    if (!(R > 0) || !s || !isNum(s.value)) return null;
    const h = s.value / R, climb = isNum(s.climb) ? s.climb : 0;
    const down = climb < -PHASE.steady, up = climb > PHASE.steady;
    const make = (id) => ({ id, label: PHASES[id] });
    if (!s.globe) {
      if (h > 3) return make(down ? 'approach' : up ? 'outbound' : 'longRange');
      if (h > 1.3) return make(down ? 'inbound' : up ? 'outbound' : 'standoff');
      return make(down ? 'closing' : up ? 'breakaway' : 'closePass');
    }
    const gas = content.family === 'gas', atmosphere = !!(content.atmosphere && content.atmosphere.length);
    if (Math.abs(climb) < PHASE.drift && h < PHASE.high) { // holding a height, or drifting: what is below says more than the height does
      if (isNum(s.sun) && Math.abs(s.sun) < 5) return make('terminator');
      if (isNum(s.lat) && Math.abs(s.lat) > 70) return make('polar');
      if (isNum(s.sun) && s.sun < -8) return make('night');
    }
    if (h > PHASE.far) return make(down ? 'approach' : up ? 'outbound' : 'longRange');
    if (h > PHASE.low) return make(down ? 'inbound' : up ? 'outbound' : h > PHASE.high ? 'highOrbit' : 'mediumOrbit');
    if (h > PHASE.surface) return make(down ? (atmosphere ? 'entry' : 'descent') : up ? 'ascent' : 'lowOrbit');
    return make(down ? (gas ? 'cloudApproach' : 'terrainApproach') : up ? 'climbOut' : gas ? 'cloudSurvey' : 'surfaceSurvey');
  }

  /**
   * What has to be remembered from frame to frame: the vertical speed (the altitude differentiated and smoothed), how fast
   * the height is changing in proportion (`climb`), the phase of the flight, the ground track of the point below the camera
   * (about five samples a second), and which of the altitude warnings have fired.
   */
  class Session {
    constructor() { this.reset(); }
    reset() {
      this.alt = null; this.at = 0; this.vs = 0; this.lat = null; this.lon = null; this.track = []; this.sampledAt = -1e9; this.armed = {}; this.warn = null;
      this.climb = 0; this.phase = null; this.cand = null; this.sinkAt = -1e9; this.periDone = true; this.ref = null; this.refAt = 0;
    }
    /** `immediate`: take the phase as it is now, without waiting for it to last (a frozen picture, a still) */
    update(now, tel, content, immediate = false) {
      const R = content && content.radiusKm > 0 ? content.radiusKm : 0;
      const value = isNum(tel.altitude) ? tel.altitude : isNum(tel.range) ? tel.range : null; // a ring or a field has a range, not an altitude
      // how fast the height changes in proportion: the same for a world of any size and a film of any speed
      if (value !== null) {
        if (this.ref === null) { this.ref = value; this.refAt = now; }
        else if (now - this.refAt >= 0.004) {
          const dt = now - this.refAt, floor = Math.max(1e-6, R * 0.01);
          if (dt > 1) this.climb = 0; // a gap (a hidden page, a frozen frame): not to be differentiated across
          else this.climb += (Math.log(Math.max(value, floor) / Math.max(this.ref, floor)) / dt - this.climb) * (1 - Math.exp(-dt / 0.6));
          this.ref = value; this.refAt = now;
        }
      }
      if (isNum(tel.altitude)) {
        if (this.alt === null) { this.alt = tel.altitude; this.at = now; this.lat = tel.lat ?? null; this.lon = tel.lon ?? null; }
        else if (now - this.at >= 0.004) {
          const dt = now - this.at;
          if (dt > 1) this.vs = 0; // a gap: not to be differentiated across
          else {
            // How fast the camera climbs or sinks. A film's camera covers thousands of kilometres in seconds, which no craft could
            // (and the speed the HUD shows is an orbital one), so with the speed and the ground below known its path is read as
            // an angle: the altitude rate against the speed over the ground, applied to that speed. A straight dive reads as
            // the whole speed, a level pass as none. Without them the plain altitude rate stands.
            let rate = (tel.altitude - this.alt) / dt;
            if (isNum(tel.velocity) && isNum(tel.lat) && isNum(tel.lon) && isNum(this.lat) && isNum(this.lon) && R) {
              const dl = (tel.lat - this.lat) * DEG, dn = ((((tel.lon - this.lon) % 360) + 540) % 360 - 180) * DEG;
              const h = Math.sin(dl / 2) ** 2 + Math.cos(this.lat * DEG) * Math.cos(tel.lat * DEG) * Math.sin(dn / 2) ** 2;
              const ground = (2 * Math.asin(Math.min(1, Math.sqrt(h))) * (R + tel.altitude)) / dt; // km/s over the ground
              rate = tel.velocity * Math.sin(Math.atan2(rate, ground));
            }
            this.vs += (rate - this.vs) * (1 - Math.exp(-dt / 0.3));
          }
          this.alt = tel.altitude; this.at = now; this.lat = tel.lat ?? null; this.lon = tel.lon ?? null;
        }
        if (R) {
          const ratio = tel.altitude / R;
          for (const w of WARNINGS) {
            const armed = this.armed[w.id];
            if (armed === undefined) this.armed[w.id] = ratio > w.below;
            else if (armed && ratio < w.below) { this.armed[w.id] = false; this.warn = { id: w.id, kind: w.kind, text: w.text(content, this), sub: w.sub(content, this), at: now }; }
            else if (!armed && ratio > w.below * 1.25) this.armed[w.id] = true;
          }
        }
      }
      if (value !== null && R) {
        // the closest approach of a pass: it was closing a moment ago and is opening now
        if (this.climb < -PHASE.steady) { this.sinkAt = now; this.periDone = false; }
        else if (this.climb > PHASE.steady && !this.periDone && now - this.sinkAt < 6) {
          this.periDone = true;
          if (value / R < PHASE.far) this.warn = { id: 'periapsis', kind: 'info', text: 'PERIAPSIS', sub: 'CLOSEST APPROACH', at: now };
        }
        // the phase of the flight, announced once it has lasted a moment (a threshold crossed back and forth must not flicker)
        const next = phaseOf(content, { value, globe: isNum(tel.altitude), climb: this.climb, sun: tel.sun, lat: tel.lat });
        if (next) {
          if (!this.phase || immediate) { this.phase = next; this.cand = null; }
          else if (next.id === this.phase.id) this.cand = null;
          else if (!this.cand || this.cand.id !== next.id) this.cand = { ...next, since: now };
          else if (now - this.cand.since >= PHASE.dwell) { this.phase = { id: next.id, label: next.label }; this.cand = null; }
        }
      }
      if (isNum(tel.lat) && isNum(tel.lon) && now - this.sampledAt >= 0.2) {
        this.sampledAt = now;
        this.track.push({ lat: tel.lat, lon: tel.lon, alt: tel.altitude });
        if (this.track.length > 900) this.track.splice(0, 100);
      }
    }
    /** the banner on screen now, or null: {id, kind, text, sub, age} */
    active(now) { return this.warn && now - this.warn.at < WARN_SECONDS ? { ...this.warn, age: now - this.warn.at } : null; }
  }

  // -------------------------------------------------------------------------------------------------------- painting
  const SANS = '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const MONO = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace';
  const INK = [238, 245, 255], LABEL = [186, 206, 236], WARM = [255, 188, 96];
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${clamp(a, 0, 1).toFixed(3)})`;
  const tint = (c, k) => [mix(c[0], 255, k), mix(c[1], 255, k), mix(c[2], 255, k)];
  const shade = (c, k) => [c[0] * (1 - k), c[1] * (1 - k), c[2] * (1 - k)];

  let curS = 1; // the scale of the layer being painted: shadow blurs are in canvas pixels, not in layout units
  /** the width of `s` in `font`, with no letter spacing left over from the last text() call */
  function measure(g, s, font) {
    g.font = font;
    if ('letterSpacing' in g) g.letterSpacing = '0px';
    return g.measureText(s).width;
  }
  /** text with letter spacing (em), left / right / centre aligned at x. Returns the drawn width. */
  function text(g, s, x, y, o) {
    s = String(s);
    if (!s) return 0;
    g.font = `${o.style ? o.style + ' ' : ''}${o.weight || 400} ${o.size}px ${o.family || (o.mono ? MONO : SANS)}`;
    g.fillStyle = o.color;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    const sp = (o.spacing || 0) * o.size;
    let w;
    if ('letterSpacing' in g) {
      g.letterSpacing = sp ? `${sp.toFixed(2)}px` : '0px';
      w = g.measureText(s).width - sp;
    } else { // no native letter spacing: place the characters one by one
      w = 0;
      for (const ch of s) w += g.measureText(ch).width + sp;
      w -= sp;
    }
    const left = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
    if (/,0\.00[0-2]\)$/.test(o.color)) return w; // not visible: its width is still wanted for the layout, the drawing is not
    if (o.clipW) { g.save(); g.beginPath(); g.rect(left, y - o.size * 1.2, o.clipW, o.size * 1.6); g.clip(); }
    // a soft dark halo under the glyphs (its strength follows the text's own alpha): the text reads over a sunlit disc as well as over space
    const halo = o.halo === undefined ? 0.8 : o.halo;
    if (halo > 0) { g.shadowColor = o.haloColor || `rgba(2,6,14,${halo})`; g.shadowBlur = (o.haloBlur || 5) * curS; g.shadowOffsetX = 0; g.shadowOffsetY = 0.6 * curS; }
    if ('letterSpacing' in g) g.fillText(s, left, y);
    else { let cx = left; for (const ch of s) { g.fillText(ch, cx, y); cx += g.measureText(ch).width + sp; } }
    if (halo > 0) { g.shadowColor = 'rgba(0,0,0,0)'; g.shadowBlur = 0; g.shadowOffsetY = 0; }
    if (o.clipW) g.restore();
    return w;
  }
  /** formulae with subscript digits drawn small and low, so they look right in any font. Returns the width. */
  function formula(g, s, x, y, o) {
    const parts = String(s).split(/([₀-₉]+)/).filter(Boolean);
    const widths = parts.map((p) => {
      const sub = /^[₀-₉]/.test(p);
      const str = sub ? [...p].map((c) => SUB.indexOf(c)).join('') : p;
      return { str, sub, w: measure(g, str, `${o.weight || 400} ${sub ? o.size * 0.72 : o.size}px ${o.mono ? MONO : SANS}`) };
    });
    const total = widths.reduce((a, b) => a + b.w, 0);
    let cx = o.align === 'right' ? x - total : o.align === 'center' ? x - total / 2 : x;
    for (const p of widths) {
      text(g, p.str, cx, y + (p.sub ? o.size * 0.2 : 0), { ...o, size: p.sub ? o.size * 0.72 : o.size, spacing: 0, align: 'left' });
      cx += p.w;
    }
    return total;
  }
  const line = (g, x1, y1, x2, y2, color, w = 1) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  /** a soft gradient with an eased fall-off (a plain two-stop gradient shows as a band) */
  function scrim(g, x0, y0, x1, y1, rect, color, alpha, hold = 0) {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    if (hold > 0) gr.addColorStop(0, rgba(color, alpha));
    for (const [k, v] of [[0, 1], [0.2, 0.74], [0.4, 0.46], [0.6, 0.22], [0.8, 0.07], [1, 0]]) gr.addColorStop(hold + (1 - hold) * k, rgba(color, alpha * v));
    g.fillStyle = gr;
    g.fillRect(rect[0], rect[1], rect[2], rect[3]);
  }

  /** the layout of one frame, in units of a 1080 high reference scaled by the shorter side */
  function layout(Wu, Hu, content) {
    const wide = Wu / Hu >= 1.25;
    const M = clamp(Math.min(Wu, Hu * 1.8) * (wide ? 0.034 : 0.05), 40, 110);
    const T = clamp(Hu * (wide ? 0.052 : 0.04), 36, 70);
    const L = { Wu, Hu, wide, M, T, B: T, right: Wu - M };
    L.dataW = wide ? clamp(Hu * 0.3, 250, 340) : Math.min(Wu - 2 * M, 460);
    L.sideW = wide ? clamp(Hu * 0.25, 210, 280) : L.dataW;
    L.ladderX = Wu - M - 2;
    return L;
  }

  /**
   * Draw the HUD. g: a 2D context sized W x H; P: {content, accent [r,g,b], mode, t (seconds since begin), telemetry (readouts),
   * ladder (altitude for the marker), clockText, caption: {text, prev, k}, frozen}. Safe for any content and any size.
   */
  /** one style's layer, drawn over what is there (no clearing: a cross-fade draws two) */
  function paintLayer(g, W, H, P, style) {
    if (!P.content) return;
    const S = Math.max(0.72, Math.min(W, H) / 1080);
    curS = S;
    g.save();
    g.scale(S, S);
    const L = layout(W / S, H / S, P.content);
    L.S = S;
    (P.mode === 'title' ? style.title : style.full)(g, L, P);
    g.restore();
  }
  function paint(g, W, H, P) {
    g.clearRect(0, 0, W, H);
    if (P.content) paintLayer(g, W, H, P, styleOf(P.style));
  }

  // ---- title card
  function title(g, L, P) {
    const c = P.content, A = P.accent, t = P.t;
    const a = timeline.titleAlpha(t);
    if (a <= 0.002) return;
    const x = L.M * 1.4, base = L.Hu * (L.wide ? 0.8 : 0.84);
    const k = (d) => span(t, TL.titleStart + d, TL.titleStart + d + 0.9);
    // the name, fitted to the room
    const maxW = Math.min(L.Wu - 2 * x, L.wide ? 760 : L.Wu - 2 * x);
    let size = L.wide ? 66 : 54;
    while (size > 30 && measure(g, c.name, `200 ${size}px ${SANS}`) > maxW) size -= 2;
    const lift = (1 - outCubic(k(0))) * 10 + (1 - span(t, TL.titleHoldEnd, TL.titleHoldEnd + TL.titleOut)) * 0 + span(t, TL.titleHoldEnd, TL.titleHoldEnd + TL.titleOut) * -6;
    g.save();
    g.translate(0, lift);
    // a soft dark wash behind the card
    scrim(g, 0, 0, L.wide ? 900 : L.Wu, 0, [0, base - 190, L.wide ? 900 : L.Wu, 330], [2, 5, 12], 0.5 * a);
    const barH = size + 78;
    g.fillStyle = rgba(A, 0.9 * a);
    g.fillRect(x - 22, base - size - 34 + (1 - outCubic(k(0))) * barH * 0.5, 2, barH * outCubic(k(0)));
    text(g, c.overline, x, base - size - 16, { size: 13, weight: 600, spacing: 0.24, color: rgba(A, 0.95 * a * k(0.35)) });
    text(g, c.name, x, base, { size, weight: 200, spacing: 0.006, color: rgba(INK, 0.96 * a * outCubic(k(0.15))), clipW: 4000 });
    text(g, c.subtitle, x + 2, base + 34, { size: 16, weight: 500, spacing: 0.22, color: rgba(INK, 0.86 * a * k(0.6)) });
    if (c.description) {
      const words = c.description.split(' ');
      const rows = [''];
      const wrapW = Math.min(640, L.Wu - 2 * x), f16 = `400 16px ${SANS}`;
      for (const w of words) { const next = rows[rows.length - 1] ? `${rows[rows.length - 1]} ${w}` : w; if (measure(g, next, f16) > wrapW && rows[rows.length - 1]) rows.push(w); else rows[rows.length - 1] = next; }
      rows.slice(0, 2).forEach((r, i) => text(g, r, x + 2, base + 70 + i * 24, { size: 16, weight: 400, color: rgba(LABEL, 0.82 * a * k(0.85)) }));
    }
    g.restore();
  }

  // ---- the full HUD
  function full(g, L, P) {
    const c = P.content, A = P.accent, t = P.t;
    const { Wu, Hu, M, T } = L;
    const intro = span(t, TL.frameStart - 0.1, TL.frameStart + 0.9);
    const fr = span(t, TL.frameStart, TL.frameStart + TL.frameDur);

    // soft dark washes so text reads over a bright sunlit disc as well as over space
    const card = P.card !== false, lw = L.wide ? M + L.dataW + 230 : Wu * 0.78, rwid = L.wide ? 460 : Wu * 0.6;
    if (card) scrim(g, 0, 0, lw, 0, [0, 0, lw, Hu], [2, 5, 12], 0.5 * intro, (M + L.dataW + 30) / lw);
    scrim(g, Wu, 0, Wu - rwid, 0, [Wu - rwid, 0, rwid, Hu], [2, 5, 12], 0.36 * intro, 0.45);
    scrim(g, 0, Hu, 0, Hu - 240, [0, Hu - 240, Wu, 240], [2, 5, 12], 0.55 * intro, 0.25);

    // corner brackets and edge ticks: a viewfinder
    if (fr > 0) {
      const inset = 26, len = 30 * outCubic(fr), col = rgba(A, 0.62 * fr);
      for (const [cx, cy, sx, sy] of [[inset, inset, 1, 1], [Wu - inset, inset, -1, 1], [inset, Hu - inset, 1, -1], [Wu - inset, Hu - inset, -1, -1]]) {
        line(g, cx, cy, cx + sx * len, cy, col, 1);
        line(g, cx, cy, cx, cy + sy * len, col, 1);
      }
      const tick = rgba(LABEL, 0.2 * fr);
      for (let x = M + 120; x < Wu - M - 100; x += 120) { line(g, x, inset, x, inset + 5, tick); line(g, x, Hu - inset, x, Hu - inset - 5, tick); }
    }
    // one scan line sweeps the picture
    const sweep = (t - TL.scanStart) / TL.scanDur;
    if (sweep > 0 && sweep < 1) {
      const y = Hu * outCubic(sweep), gr = g.createLinearGradient(0, y - 40, 0, y);
      gr.addColorStop(0, rgba(A, 0)); gr.addColorStop(1, rgba(A, 0.16 * (1 - sweep)));
      g.fillStyle = gr; g.fillRect(0, y - 40, Wu, 40);
      line(g, 0, y, Wu, y, rgba(A, 0.3 * (1 - sweep)));
    }

    // ---- the card, unless the film has come back to a body that has had it
    const bottomReserve = L.wide ? 150 : 210;
    if (card) dataCard(g, L, P, bottomReserve);

    // ---- altitude ladder, right edge
    ladder(g, L, P, bottomReserve);

    // ---- bottom: readouts, caption
    bottom(g, L, P, bottomReserve);
  }

  /** the card of the full HUD: the title block (name, type, seed), the data rows, the widgets and the right column of hazards and resources: what the body is */
  function dataCard(g, L, P, bottomReserve) {
    const c = P.content, A = P.accent, t = P.t;
    const { Wu, Hu, M, T } = L;
    // ---- title block
    let y = T;
    const nameChars = timeline.nameChars(t, c.name.length);
    text(g, '▪', M - 1, y + 11, { size: 15, color: rgba(A, 0.9 * span(t, TL.nameStart - 0.2, TL.nameStart + 0.3)) });
    text(g, c.overline, M + 16, y + 11, { size: 12, weight: 600, spacing: 0.24, color: rgba(A, 0.92 * span(t, TL.nameStart - 0.2, TL.nameStart + 0.3)) });
    // the name, fitted to the room (two lines for a long one)
    const nameW = Math.min(L.wide ? L.dataW + 150 : Wu - 2 * M, Wu - 2 * M);
    let size = L.wide ? 58 : 50;
    const lines = [c.name];
    const nameFont = (z) => `200 ${z}px ${SANS}`;
    while (size > 32 && measure(g, c.name, nameFont(size)) > nameW) size -= 2;
    if (measure(g, c.name, nameFont(size)) > nameW) {
      const words = c.name.split(' '), half = Math.ceil(words.length / 2);
      lines.length = 0; lines.push(words.slice(0, half).join(' '), words.slice(half).join(' '));
      size = Math.min(size, L.wide ? 40 : 36);
      while (size > 26 && lines.some((l) => measure(g, l, nameFont(size)) > nameW)) size -= 2;
    }
    y += 16 + size * 0.95;
    let typed = nameChars;
    for (const l of lines) {
      const shown = l.slice(0, Math.max(0, typed));
      text(g, shown, M - 2, y, { size, weight: 200, spacing: 0.004, color: rgba(INK, 0.97) });
      if (typed >= 0 && typed < l.length + 1 && t > TL.nameStart - 0.1 && t < TL.nameStart + TL.nameDur + 0.5) { // typing cursor
        const cx = M - 2 + measure(g, shown, nameFont(size)) + 5;
        if (Math.floor(t * 8) % 2 === 0 || typed < l.length) { g.fillStyle = rgba(A, 0.85); g.fillRect(cx, y - size * 0.74, Math.max(3, size * 0.07), size * 0.78); }
      }
      typed -= l.length;
      y += size * 0.98;
    }
    y -= size * 0.55;
    const sub = span(t, TL.subStart, TL.subStart + TL.subDur);
    text(g, c.subtitle, M, y + 22, { size: 15, weight: 500, spacing: 0.22, color: rgba(INK, 0.9 * sub) });
    y += 22 + 18;
    const ruleW = L.dataW * outCubic(sub);
    line(g, M, y, M + ruleW, y, rgba(A, 0.7 * sub));
    line(g, M, y - 3, M, y + 3, rgba(A, 0.7 * sub));
    if (c.seed) text(g, c.seed, M, y + 22, { size: 11, mono: true, spacing: 0.12, color: rgba(LABEL, 0.5 * sub) });
    y += 44;

    // ---- how much room is left for the data (rows first, then the widgets in order of worth)
    const free = Hu - T - bottomReserve - y;
    const pitch = 28;
    const widgets = [];
    if (c.habitability) widgets.push({ id: 'hab', h: 62 });
    if (c.atmosphere.length || c.atmosphereNote) widgets.push({ id: 'atm', h: 74 });
    if (c.temperature) widgets.push({ id: 'tmp', h: 62 });
    let rowsFit = Math.min(c.rows.length, Math.floor(free / pitch));
    const kept = [];
    let used = rowsFit * pitch;
    for (const w of widgets) { if (used + w.h + 8 <= free || (kept.length === 0 && rowsFit >= 5 && used + w.h <= free + 10)) { kept.push(w); used += w.h + 8; } }
    while (kept.length < widgets.length && rowsFit > 5 && used + 0 > free) { rowsFit--; used -= pitch; }
    rowsFit = Math.max(0, Math.min(c.rows.length, rowsFit));

    // ---- data rows
    const rows = c.rows.slice(0, rowsFit);
    const rx = M, rw = L.dataW;
    rows.forEach((r, i) => {
      const p = rowProgress(t, i);
      if (p <= 0) return;
      const flick = p < 0.45 ? 0.5 + 0.5 * hash(i + 7, Math.floor(t * 26)) : 1;
      const a = outCubic(p) * flick;
      const yy = y + i * pitch;
      line(g, rx, yy + 9, rx + rw * outCubic(p), yy + 9, rgba(LABEL, 0.12 * a));
      text(g, r.label, rx, yy, { size: 11.5, weight: 600, spacing: 0.14, color: rgba(LABEL, 0.62 * a) });
      let value = r.text;
      if (r.value !== null && p < 1) value = countText(r, outCubic(p));
      const unitW = r.unit ? text(g, r.unit, rx + rw, yy, { size: 11, align: 'right', color: rgba(LABEL, 0.6 * a) }) + 6 : 0;
      text(g, value, rx + rw - unitW, yy, { size: 15, mono: true, align: 'right', weight: 500, color: rgba(INK, 0.95 * a) });
    });
    y += rows.length * pitch + 8;

    // ---- widgets: habitability, atmosphere, temperature
    let wi = 0;
    const wdelay = afterRows(rows.length);
    for (const w of kept) {
      const p = span(t, wdelay + wi * 0.45, wdelay + wi * 0.45 + 0.9);
      wi++;
      if (p <= 0) { y += w.h + 8; continue; }
      const a = outCubic(p);
      if (w.id === 'hab') {
        const h = c.habitability;
        text(g, 'HABITABILITY', rx, y + 11, { size: 11.5, weight: 600, spacing: 0.14, color: rgba(LABEL, 0.62 * a) });
        text(g, h.rating, rx + rw, y + 11, { size: 11.5, weight: 600, spacing: 0.14, align: 'right', color: rgba(INK, 0.9 * a) });
        const n = Math.round(h.score * outCubic(span(t, wdelay + (wi - 1) * 0.45 + 0.15, wdelay + (wi - 1) * 0.45 + 1.3)));
        text(g, String(n), rx, y + 44, { size: 26, mono: true, weight: 500, color: rgba(INK, 0.96 * a) });
        text(g, '/100', rx + (n >= 100 ? 52 : n >= 10 ? 36 : 21), y + 44, { size: 11, mono: true, color: rgba(LABEL, 0.55 * a) });
        const bx = rx + 76, bw = rw - 76, by = y + 36;
        g.fillStyle = rgba(LABEL, 0.14 * a); g.fillRect(bx, by, bw, 4);
        g.fillStyle = rgba(A, 0.92 * a); g.fillRect(bx, by, bw * (n / 100), 4);
        for (const q of [0.25, 0.5, 0.75]) line(g, bx + bw * q, by - 3, bx + bw * q, by + 7, rgba(LABEL, 0.3 * a));
      } else if (w.id === 'atm') {
        text(g, 'ATMOSPHERE', rx, y + 11, { size: 11.5, weight: 600, spacing: 0.14, color: rgba(LABEL, 0.62 * a) });
        if (c.pressureText) text(g, c.pressureText.toUpperCase(), rx + rw, y + 11, { size: 11, mono: true, align: 'right', color: rgba(LABEL, 0.62 * a) });
        if (!c.atmosphere.length) text(g, c.atmosphereNote, rx, y + 40, { size: 11.5, spacing: 0.12, color: rgba(INK, 0.7 * a) });
        else {
          const top = c.atmosphere.slice(0, 4), rest = c.atmosphere.slice(4).reduce((s, x) => s + x.pct, 0);
          const parts = rest > 0.05 ? [...top, { formula: '', pct: rest, text: '', other: true }] : top;
          const total = parts.reduce((s, x) => s + x.pct, 0) || 1;
          const by = y + 24;
          let bx = rx;
          const gap = 2;
          parts.forEach((x, i) => {
            const wseg = Math.max(3, (rw - gap * (parts.length - 1)) * (x.pct / total)) * outCubic(span(t, wdelay + (wi - 1) * 0.45 + 0.1 + i * 0.1, wdelay + (wi - 1) * 0.45 + 0.9 + i * 0.1));
            g.fillStyle = x.other ? rgba(LABEL, 0.3 * a) : rgba(tint(A, [0, 0.38, 0.62, 0.8][i] ?? 0.8), (0.95 - i * 0.12) * a);
            g.fillRect(bx, by, wseg, 5);
            bx += wseg + gap;
          });
          // labels under the bar: formula and share of the first three gases
          let lx = rx;
          top.slice(0, 3).forEach((x, i) => {
            g.fillStyle = rgba(tint(A, [0, 0.38, 0.62][i]), 0.95 * a); g.fillRect(lx, y + 39, 5, 5);
            const fw = formula(g, x.formula, lx + 10, y + 46, { size: 12, mono: true, weight: 500, color: rgba(INK, 0.92 * a) });
            const pw = text(g, x.text, lx + 14 + fw, y + 46, { size: 11, mono: true, color: rgba(LABEL, 0.7 * a) });
            lx += 14 + fw + pw + 14;
          });
        }
      } else if (w.id === 'tmp') {
        const tmp = c.temperature, min = tmp.min ?? tmp.mean ?? 0, max = tmp.max ?? tmp.mean ?? 0, mean = tmp.mean ?? (min + max) / 2;
        text(g, 'TEMPERATURE', rx, y + 11, { size: 11.5, weight: 600, spacing: 0.14, color: rgba(LABEL, 0.62 * a) });
        const lo = Math.min(-60, Math.floor((min - 25) / 50) * 50), hi = Math.max(160, Math.ceil((max + 25) / 50) * 50);
        const at = (v) => rx + rw * ((clamp(v, lo, hi) - lo) / (hi - lo));
        const by = y + 26;
        g.fillStyle = rgba(LABEL, 0.12 * a); g.fillRect(rx, by, rw, 4);
        g.fillStyle = rgba(tint(A, 0.4), 0.16 * a); g.fillRect(at(0), by - 2, at(100) - at(0), 8); // liquid water at 1 bar
        g.fillStyle = rgba(A, 0.9 * a); g.fillRect(at(min), by, Math.max(2, at(max) - at(min)), 4);
        g.fillStyle = rgba(INK, 0.98 * a); g.fillRect(at(mean) - 1, by - 4, 2, 12);
        const lab = (v, x, al) => text(g, `${fixed(Math.round(v), 0)}°`, x, y + 52, { size: 10.5, mono: true, align: al, color: rgba(LABEL, 0.75 * a) });
        if (tmp.min !== null) lab(tmp.min, rx, 'left');
        if (tmp.max !== null) lab(tmp.max, rx + rw, 'right');
        if (tmp.mean !== null && tmp.min !== null && tmp.max !== null) text(g, `mean ${fixed(Math.round(mean), 0)}°`, clamp(at(mean), rx + 70, rx + rw - 70), y + 52, { size: 10.5, mono: true, align: 'center', color: rgba(INK, 0.9 * a) });
      }
      y += w.h + 8;
    }

    // ---- right column: hazards and resources
    const sx = L.right - (L.wide ? 108 : 0), sw = L.sideW;
    let sy = L.wide ? T + 6 : Math.max(y + 8, Hu - bottomReserve - 150);
    const sideStart = afterRows(rows.length) + 0.6;
    const side = (i) => outCubic(span(t, sideStart + i * 0.35, sideStart + i * 0.35 + 0.9));
    const sright = L.wide ? sx : L.M + sw;
    const salign = L.wide ? 'right' : 'left';
    const sbase = L.wide ? sx : L.M;
    if (c.hazards.length) {
      const a = side(0);
      if (a > 0) {
        text(g, 'HAZARDS', sbase, sy + 11, { size: 11.5, weight: 600, spacing: 0.14, align: salign, color: rgba(LABEL, 0.62 * a) });
        c.hazards.slice(0, L.wide ? 5 : 3).forEach((hz, i) => {
          const yy = sy + 34 + i * 25, w = text(g, hz, sbase + (L.wide ? -16 : 16), yy, { size: 13.5, align: salign, color: rgba(INK, 0.88 * a) });
          g.fillStyle = rgba(WARM, 0.9 * a); g.beginPath(); g.arc(L.wide ? sbase - 5 : sbase + 3, yy - 4.5, 2.6, 0, 6.2832); g.fill();
          void w;
        });
      }
      sy += 34 + Math.min(c.hazards.length, L.wide ? 5 : 3) * 25 + 26;
    }
    if (c.resources.length) {
      const a = side(1);
      if (a > 0) {
        text(g, 'RESOURCES', sbase, sy + 11, { size: 11.5, weight: 600, spacing: 0.14, align: salign, color: rgba(LABEL, 0.62 * a) });
        c.resources.slice(0, L.wide ? 5 : 3).forEach((r, i) => {
          const yy = sy + 34 + i * 25;
          const pipsX = L.wide ? sbase : sbase + sw;
          for (let k = 0; k < 5; k++) {
            const px = L.wide ? pipsX - (4 - k) * 11 - 3 : pipsX - (4 - k) * 11 - 3;
            g.fillStyle = k < (r.abundance ?? 0) ? rgba(A, 0.95 * a) : rgba(LABEL, 0.18 * a);
            g.fillRect(px - 3, yy - 8, 6, 6);
          }
          text(g, r.name, L.wide ? pipsX - 66 : sbase, yy, { size: 13.5, align: L.wide ? 'right' : 'left', color: rgba(INK, 0.88 * a) });
        });
      }
    }
    void sright;
  }

  /** the nth value of a row as it counts up (0..1 of its final value) */
  function countText(row, p) {
    if (row.value === null || p >= 1) return row.text;
    const v = row.value * p;
    return row.key === 'moons' ? fixed(Math.round(v), 0) : row.key === 'temp' ? fixed(Math.round(v), 0) : nice(v);
  }

  function ladder(g, L, P, bottomReserve) {
    const c = P.content, A = P.accent, t = P.t;
    const x = L.ladderX, y1 = L.wide ? L.T + 150 : L.T + 190, y2 = L.Hu - bottomReserve - (L.wide ? 20 : 30);
    if (y2 - y1 < 120) return;
    const p = span(t, TL.ladderStart, TL.ladderStart + TL.ladderDur);
    if (p <= 0) return;
    const R = c.radiusKm, s = c.surfaceRadius;
    if (!isNum(R) || c.minDistance === null || c.maxDistance === null) return;
    const K = unitKm(c), toKm = (d) => (c.globe ? Math.max(1, (d - s) * K) : d * K);
    let lo = toKm(c.minDistance), hi = toKm(c.maxDistance);
    if (!(hi > lo * 4)) hi = lo * 100;
    const lg = (v) => Math.log10(Math.max(lo, Math.min(hi, v)));
    const yOf = (v) => y2 - ((lg(v) - lg(lo)) / (lg(hi) - lg(lo))) * (y2 - y1);
    const top = y2 - (y2 - y1) * outCubic(p);
    const col = rgba(LABEL, 0.4 * p);
    line(g, x, y2, x, top, col);
    const e0 = Math.floor(Math.log10(lo)), e1 = Math.ceil(Math.log10(hi));
    for (let e = e0; e <= e1; e++) {
      for (const [m, major] of [[1, true], [2, false], [5, false]]) {
        const v = m * 10 ** e;
        if (v < lo * 0.999 || v > hi * 1.001) continue;
        const yy = yOf(v);
        if (yy < top) continue;
        line(g, x, yy, x - (major ? 13 : 6), yy, rgba(LABEL, (major ? 0.55 : 0.3) * p));
        if (major) text(g, altText(v), x - 19, yy + 3.5, { size: 10, mono: true, align: 'right', color: rgba(LABEL, 0.55 * p) });
      }
    }
    text(g, c.globe ? 'ALTITUDE' : 'RANGE', x, y1 - 14, { size: 10.5, weight: 600, spacing: 0.16, align: 'right', color: rgba(LABEL, 0.55 * p) });
    // the marker: where the camera is now
    const alt = P.ladderValue;
    const m = span(t, TL.ladderStart + TL.ladderDur - 0.1, TL.ladderStart + TL.ladderDur + 0.5);
    if (isNum(alt) && m > 0) {
      const yy = yOf(alt), label = `${altText(alt)} km`, tw = measure(g, label, `500 11px ${MONO}`);
      g.fillStyle = rgba(A, 0.98 * m);
      g.beginPath(); g.moveTo(x + 1, yy); g.lineTo(x + 11, yy - 5); g.lineTo(x + 11, yy + 5); g.closePath(); g.fill();
      line(g, x - 34, yy, x, yy, rgba(A, 0.85 * m));
      // a small readout box on the marker, so the ladder reads without looking down at the telemetry
      g.fillStyle = rgba([3, 8, 16], 0.72 * m); g.fillRect(x - 48 - tw, yy - 9, tw + 14, 18);
      g.strokeStyle = rgba(A, 0.6 * m); g.lineWidth = 1; g.strokeRect(x - 47.5 - tw, yy - 8.5, tw + 13, 17);
      text(g, label, x - 41, yy + 4, { size: 11, mono: true, weight: 500, align: 'right', color: rgba(INK, 0.95 * m) });
    }
  }

  function bottom(g, L, P, reserve) {
    const A = P.accent, t = P.t;
    const { Hu, Wu, M } = L;
    const base = Hu - L.B - 8;
    const cells = P.readouts || [];
    const clockCell = P.clockText ? [{ id: 'clk', label: 'T+', text: P.clockText, unit: '' }] : [];
    const all = [...cells.filter((x) => ['alt', 'rng', 'vel', 'sun'].includes(x.id)), ...cells.filter((x) => x.id === 'lat' || x.id === 'lon'), ...clockCell];
    const left = all.filter((x) => ['alt', 'rng', 'vel', 'sun'].includes(x.id));
    const right = all.filter((x) => !['alt', 'rng', 'vel', 'sun'].includes(x.id));
    const drawCell = (x, cx, i, align) => {
      const a = outCubic(span(t, TL.teleStart + i * TL.teleStep, TL.teleStart + i * TL.teleStep + TL.teleDur));
      if (a <= 0) return 0;
      text(g, x.label, cx, base - 28, { size: 10.5, weight: 600, spacing: 0.16, align, color: rgba(LABEL, 0.55 * a) });
      const uw = x.unit ? text(g, x.unit, align === 'right' ? cx : cx + 0, base, { size: 11, align: 'right', color: rgba(LABEL, 0.6 * a) }) : 0;
      void uw;
      return a;
    };
    // cells: value (mono) with its unit after it
    const cellW = L.wide ? 150 : 128;
    const drawRow = (cellsList, startX, dirRight, idx0) => {
      cellsList.forEach((x, i) => {
        const a = outCubic(span(t, TL.teleStart + (idx0 + i) * TL.teleStep, TL.teleStart + (idx0 + i) * TL.teleStep + TL.teleDur));
        if (a <= 0) return;
        const cx = dirRight ? startX - (cellsList.length - 1 - i) * cellW : startX + i * cellW;
        const al = dirRight ? 'right' : 'left';
        text(g, x.label, cx, base - 26, { size: 10.5, weight: 600, spacing: 0.16, align: al, color: rgba(LABEL, 0.55 * a) });
        if (dirRight) {
          const uw = x.unit ? text(g, x.unit, cx, base, { size: 11, align: 'right', color: rgba(LABEL, 0.62 * a) } ) + 5 : 0;
          text(g, x.text, cx - uw, base, { size: 18, mono: true, weight: 500, align: 'right', color: rgba(INK, 0.96 * a) });
        } else {
          const vw = text(g, x.text, cx, base, { size: 18, mono: true, weight: 500, color: rgba(INK, 0.96 * a) });
          if (x.unit) text(g, x.unit, cx + vw + 5, base, { size: 11, color: rgba(LABEL, 0.62 * a) });
        }
      });
    };
    if (L.wide) {
      drawRow(left, M, false, 0);
      drawRow(right, Wu - M, true, left.length);
      const bt = span(t, TL.teleStart, TL.teleStart + 1);
      line(g, M, base - 48, Wu - M, base - 48, rgba(LABEL, 0.09 * bt));
    } else {
      drawRow(left, M, false, 0);
      drawRow(right, M, false, left.length);
    }
    void drawCell;
    // the caption: the shot or phase, cross-fading when it changes
    const cap = P.caption;
    if (cap && (cap.text || cap.prev)) {
      const k = clamp(cap.k, 0, 1), intro = span(t, TL.teleStart, TL.teleStart + 0.8);
      const up = Wu < 1150 || !L.wide ? 52 : 2; // in a narrow picture the caption steps above the readouts
      const draw = (s, a) => {
        if (!s || a <= 0.003) return;
        const w = text(g, caps(s), Wu / 2, base - up, { size: 13, weight: 600, spacing: 0.36, align: 'center', color: rgba(INK, 0.9 * a * intro) });
        const gap = 22, len = 46;
        const yy = base - up - 4.5;
        line(g, Wu / 2 - w / 2 - gap - len, yy, Wu / 2 - w / 2 - gap, yy, rgba(A, 0.7 * a * intro));
        line(g, Wu / 2 + w / 2 + gap, yy, Wu / 2 + w / 2 + gap + len, yy, rgba(A, 0.7 * a * intro));
      };
      draw(cap.prev, 1 - k);
      draw(cap.text, k);
    }
    void reserve;
  }

  registerStyle({ id: 'survey', name: 'Survey', blurb: 'A clean scanner readout: the data down the left, an altitude ladder on the right.', full, title, cards: true });

  // ------------------------------------------------------------------------------------------------------ GL + class
  const FS = `
uniform sampler2D uHud;
uniform float uAlpha;
in vec2 vUv;
out vec4 o;
void main() {
  vec4 c = texture(uHud, vec2(vUv.x, 1.0 - vUv.y));  // premultiplied by the upload
  o = c * uAlpha;
}`;
  const MAX_WIDTH = 3840, FPS = 30, FADE_SECONDS = 0.45;
  // The HUD's own time (its intro, the phase of the flight, the cross-fades) is read from one clock: the page's, unless the offline film
  // renderer has set another (Hud.setClock), which steps a film at its own pace and must not depend on how fast frames are drawn.
  let clockFn = null;
  const nowMs = () => (clockFn ? clockFn() : performance.now());
  const settledOf = (style, content) => (style.settled ? style.settled(content) : timeline.settledAt(content));
  const titleSpanOf = (style) => style.titleSpan || [TL.titleStart, TL.titleHoldEnd + TL.titleOut];
  /**
   * Where the intro of a readout is when the HUD moves to another body: the film's own opening spends its first 1.7 s dark (the picture fades in) and
   * draws the frame before the name, but a HUD that goes from one body to another keeps the frame and does not wait: the scan line sweeps, the name
   * types in, the rows come in one after another, as the readout of what the camera has come to.
   */
  const RETARGET = 2.0;
  /** the frame as seen from the body the HUD has moved to: the camera's position from its centre, and its own rotation (what telemetry and attitude read) */
  function subjectFrame(frame, sub) {
    const g = sub.at(frame), cam = frame && frame.camera;
    if (!g || !g.center || !cam || !cam.pos) return frame;
    return { ...frame, camera: { ...cam, pos: [cam.pos[0] - g.center[0], cam.pos[1] - g.center[1], cam.pos[2] - g.center[2]] }, rotation: g.rotation || frame.rotation, invRotation: g.invRotation || frame.invRotation };
  }

  class Hud {
    constructor(ctx) {
      this.ctx = ctx;
      this.glu = ctx.glu;
      this.gl = ctx.glu.gl;
      this._mode = 'off';
      this._style = 'survey';       // the style on screen
      this._want = 'survey';        // the style asked for: taken up by the next render(), with a cross-fade if the viewer is watching
      this._prev = null;            // {id, t}: the style that is fading out
      this._styleAt = -1e9;
      this._shown = false;          // something has been drawn since the last restart
      this.content = null;
      this.accent = [140, 200, 255];
      this.t0 = nowMs();
      this._freeze = null;          // seconds, Infinity, or null (real time)
      this._endAt = null;           // seconds since begin() at which the outro starts
      this._endFor = 2.5;
      this._caption = null;
      this._subject = null;         // a body the HUD has moved to for a while ({id, since, content, accent, at(frame)}), see setSubject
      this._since = null;           // seconds since begin() at which what is on screen was moved to (a moon, or the world again): its readout plays from RETARGET, unless it has played before (_again)
      this._again = false;          // what is on screen has had its readout earlier in this film: it is not played twice (see setSubject)
      this._manual = false;         // true while a text was set by hand: the phase read from the telemetry then stays out of the way
      this._capPrev = null;
      this._capAt = -1e9;
      this._chapters = [];          // the captions so far, in order: the documentary style numbers its chapters
      this.session = new Session();
      this._broken = new Set();     // styles that threw while painting: not used again, the first style stands in
      this.cv = null; this.g = null; this.tex = null; this.texSize = [0, 0];
      this.program = null;
      this._sig = '';
      this._drawnAt = -1e9;
      this._dirty = true;
      this.stats = { draws: 0, renders: 0, drawMs: 0, uploadMs: 0, lastDrawMs: 0 };
      // settings.hud is the switch: watch it, so enabling the HUD restarts its intro even though the engine stops calling render()
      try {
        const s = ctx.settings;
        if (s && !Object.getOwnPropertyDescriptor(s, 'hud')?.get) {
          let value = s.hud ?? 'off';
          Object.defineProperty(s, 'hud', { enumerable: true, configurable: true, get: () => value, set: (v) => { value = v; this.mode = v; } });
          this.mode = value; // a switch that was already on when the HUD was made
        }
      } catch { /* a frozen settings object: the engine's own assignment of mode still works */ }
    }

    get mode() { return this._mode; }
    set mode(m) {
      m = m === 'title' || m === 'full' ? m : 'off';
      if (m === this._mode) return;
      const was = this._mode;
      this._mode = m;
      this._dirty = true;
      if (was === 'off' || m === 'off') this._restart();
    }

    /** the style's id (see Hud.STYLES). An unknown id is the first style. Cheap when unchanged: the engine sets it every frame. */
    get style() { return this._want; }
    set style(v) { v = REGISTRY.has(v) && !this._broken.has(v) ? v : 'survey'; if (v !== this._want) { this._want = v; this._dirty = true; } }

    /**
     * The line that names the phase of the flight. Left alone it follows the telemetry (approach, medium orbit, descent,
     * surface survey, terminator crossing ...: what a flight computer would say, see phaseOf). Setting a text takes it over,
     * and setting null gives it back.
     */
    get caption() { return this._caption; }
    set caption(v) {
      v = v === undefined || v === null || v === '' ? null : String(v);
      this._manual = v !== null;
      this._setCaption(v);
    }
    _setCaption(v) {
      if (v === this._caption) return;
      this._capPrev = this._caption;
      this._caption = v;
      this._capAt = nowMs();
      this._dirty = true;
      if (v && this._chapters[this._chapters.length - 1] !== v) this._chapters.push(v);
    }

    _restart() {
      this._subject = null; this._since = null; this._again = false;
      this.t0 = nowMs(); this._endAt = null; this._freeze = null; this._dirty = true; this._sig = '';
      this._shown = false; this._prev = null;
      this.session.reset();
      if (!this._manual) { this._caption = null; this._capPrev = null; } // a phase read from another film is not this one's
      this._chapters = this._caption ? [this._caption] : [];
    }
    /** the film or recording starts now: the intro begins */
    begin() { this._restart(); }
    /**
     * Move the HUD to another body for a while (a film that goes by a moon of the giant on screen): its name, type and data, and a telemetry that is
     * the camera's from that body (altitude above its surface, the point below, the speed of a circular orbit round it, its phases). The readout
     * plays its intro for the new body, on its own clock (`since`, seconds since begin()); the film's clock, its closing fade and the phase
     * memory carry on. null brings the HUD back to the world on screen. sub = {id, since, content, accent, at(frame) -> {center, rotation,
     * invRotation}}: `content` is Hud.describe of the body with `surfaceRadius` and `kmPerUnit` (see unitKm), `at` where the body is for a frame
     * (the camera's position is taken from `center`, the point below it from the rotations). Cheap when nothing changes: the director sets it every frame.
     * `backSince`: with no subject, the film second at which the world on screen was gone back to.
     * `again`: the readout of what is on screen has played earlier in this film (the giant after a visit to a moon, a moon the film passes twice). A
     * body has its readout once: it is not introduced twice. A style that can (Survey) draws only the frame, the ladder and the telemetry then; the
     * others show the readout as it is when settled, and a title card is not shown again at all. The film says which, as it says since when.
     */
    setSubject(sub, backSince = null, again = false) {
      const was = this._subject ? this._subject.id : null, id = sub && sub.content ? sub.id : null, wasAgain = this._again;
      this._subject = id ? sub : null;
      const since = id ? sub.since : backSince;      // the moon says since when; the world on screen, after a visit, is told by the film
      this._since = isNum(since) && since > 0 ? since : null;
      this._again = !!again;
      if (was === id && wasAgain === this._again) return;
      this._retarget();
    }
    /**
     * The time of the readout of what is on screen: the film's, or, for a body the HUD has moved to, its own, which begins when the film came to it
     * (the full readout keeps the frame and does not wait for it, see RETARGET; a title card starts from its beginning).
     */
    _bodyTime(style, content, tFilm) {
      if (this._since === null) return tFilm;
      const full = this._mode === 'full';
      if (this._freeze === Infinity) return full ? settledOf(style, content) : (style.titleMid ?? TL.titleMid);
      return (full ? RETARGET : TL.titleStart) + Math.max(0, tFilm - this._since);
    }
    /** the subject changed: the phase of the flight is read afresh from the new body, and its intro plays */
    _retarget() {
      this.session.reset();
      if (!this._manual) { this._caption = null; this._capPrev = null; }
      this._chapters = this._caption ? [this._caption] : [];
      this._sig = ''; this._dirty = true;
    }
    /** the closing fade starts now */
    end(seconds = 2.5) { this._endAt = this._now(); this._endFor = Math.max(0.05, +seconds || 2.5); this._dirty = true; }
    /** freeze at `seconds` since begin(); Infinity = fully revealed; null = run on in real time */
    seek(seconds) {
      this._freeze = seconds === null || seconds === undefined ? null : seconds === Infinity ? Infinity : +seconds;
      if (this._freeze !== null && !Number.isFinite(this._freeze) && this._freeze !== Infinity) this._freeze = null;
      this._dirty = true;
    }
    setWorld(spec, instance) {
      try {
        this.content = describe(spec);
        const hex = WS.gen?.type?.(spec?.typeId)?.swatch;
        this.accent = accentFor(hex);
      } catch (e) { WS.reportError?.('hud content', e); this.content = null; }
      this._restart();
    }
    _now() { return this._freeze === null ? (nowMs() - this.t0) / 1000 : this._timeAt(); }
    _timeAt() {
      if (this._freeze === null) return (nowMs() - this.t0) / 1000;
      if (this._freeze !== Infinity) return this._freeze;
      const st = styleOf(this._style);
      return this._mode === 'title' ? (st.titleMid ?? TL.titleMid) : settledOf(st, this.content);
    }

    /** take up a style change: cut when nothing is on screen or the picture is frozen, else cross-fade and play the new intro */
    _applyStyle(now) {
      if (this._want === this._style) return;
      if (this._shown && this._freeze === null && this._mode !== 'off') {
        this._prev = { id: this._style, t: this._timeAt() };
        this._styleAt = now;
        this._style = this._want;
        this.t0 = now; this._endAt = null; this._chapters = this._caption ? [this._caption] : [];
      } else { this._style = this._want; this._prev = null; }
      this._dirty = true; this._sig = '';
    }

    _ensure(w, h) {
      const gl = this.gl;
      const W = Math.min(w, MAX_WIDTH), H = Math.max(2, Math.round((W * h) / w));
      if (!this.cv) { this.cv = document.createElement('canvas'); this.g = this.cv.getContext('2d'); }
      if (!this.program) this.program = WS.core.Passes.screen(this.glu, FS, { name: 'hud' });
      if (this.cv.width !== W || this.cv.height !== H || !this.tex) {
        this.cv.width = W; this.cv.height = H;
        if (this.tex) gl.deleteTexture(this.tex);
        this.tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
        this.texSize = [W, H];
        this._dirty = true;
      }
    }

    /**
     * Draw the HUD over the picture on the default framebuffer. frame: what Engine.buildFrame makes. alpha: 0..1 (the film's
     * fade). Leaves the GL state as it found it (blend, texture unit, program, vertex array).
     */
    render(frame, { alpha = 1 } = {}) {
      if (this._mode === 'off' || !this.content) return;
      const gl = this.gl, glu = this.glu;
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      if (!(w > 1 && h > 1)) return;
      const now = nowMs();
      this._applyStyle(now);
      const style = styleOf(this._style);
      const tFilm = this._timeAt();
      const out = timeline.outro(tFilm, this._endAt, this._endFor);
      const a = clamp(alpha, 0, 1) * out;
      this.stats.renders++;
      // the readout is about the world, or about a body the film has come to (in both modes), on that body's own clock; a title card is not shown twice
      const sub = this._subject, c = sub ? sub.content : this.content, again = this._again, tBody = this._bodyTime(style, c, tFilm);
      if (a <= 0.002 || (this._mode === 'title' && (again || tBody > titleSpanOf(style)[1] + 0.05))) return;
      // what the pass before left bound: given back as found (the cheap state queries Chrome answers from its own copy)
      const prev = { unit: gl.getParameter(gl.ACTIVE_TEXTURE), program: gl.getParameter(gl.CURRENT_PROGRAM), current: glu.current, tex0: null };
      gl.activeTexture(gl.TEXTURE0);
      prev.tex0 = gl.getParameter(gl.TEXTURE_BINDING_2D);
      try {
        this._ensure(w, h);
        const isFull = this._mode === 'full';
        const snap = snapshot(c, sub ? subjectFrame(frame, sub) : frame, isFull);
        const { tel, att, readouts: cells, ladderValue: alt } = snap;
        if (isFull) {
          this.session.update(now / 1000, tel, c, this._freeze !== null); // a frozen picture takes the phase it is in at once
          const phase = this.session.phase;
          if (!this._manual && phase) this._setCaption(phase.label);
        }
        // the clock is the film's; the intro of what is on screen is the body's own (a moon the HUD has moved to begins its readout when it arrived), and a
        // body that has had its readout is shown as it is when settled: no second intro
        const t = isFull && again ? settledOf(style, c) : tBody;
        const clockText = this._freeze === Infinity ? '' : clock(tFilm);
        const sig = `${sub ? sub.id : ''}|${again ? 'again' : ''}|` + cells.map((x) => x.text + x.unit).join('|') + `|${clockText}|${isNum(alt) ? Math.round(alt) : ''}` + (att ? `|${att.heading === null ? '' : Math.round(att.heading)}|${Math.round(att.pitch)}|${Math.round(att.bank)}` : '');
        const frozen = this._freeze !== null;
        const settled = this._mode === 'full' ? settledOf(style, c) : titleSpanOf(style)[1] + 0.1;
        const animating = !frozen && t < settled;
        const continuous = !frozen && (this._mode === 'full' ? style.live : style.titleLive);
        const capAnim = now - this._capAt < 800;
        const fading = this._endAt !== null && tFilm < this._endAt + this._endFor + 0.1;
        const crossfade = !!this._prev && now - this._styleAt < FADE_SECONDS * 1000 + 30;
        const warnOn = !!this.session.active(now / 1000);
        const live = sig !== this._sig;
        const due = now - this._drawnAt >= 1000 / FPS - 1;
        if (this._dirty || ((animating || continuous || capAnim || fading || crossfade || warnOn || live) && due)) {
          const t0 = performance.now();
          const P = {
            ...snap, content: c, accent: sub && sub.accent ? sub.accent : this.accent, mode: this._mode, style: this._style, t, clockText, card: !(again && isFull && style.cards),
            track: this.session.track, vs: this.session.vs, warn: this.session.active(now / 1000),
            caption: { text: this._caption, prev: this._capPrev, k: (now - this._capAt) / 600 },
            chapter: this._caption ? { index: this._chapters.length, text: this._caption, age: this._freeze === Infinity ? 2 : (now - this._capAt) / 1000 } : null,
            recording: !!this.ctx.engine?.recording, frozen,
          };
          try { this._paint(P, style, now); } catch (e) {
            if (this._style === 'survey') throw e; // the first style failing is the engine's to handle (it switches the HUD off)
            WS.reportError?.(`hud style ${this._style}`, e);
            this._broken.add(this._style); this._want = 'survey'; this._style = 'survey'; this._prev = null;
            this.cv.width = this.cv.width; // a half-drawn style leaves the 2D state in a mess: start the canvas afresh
            this._paint({ ...P, style: 'survey' }, styleOf('survey'), now);
          }
          const t1 = performance.now();
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.tex);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.cv);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.bindTexture(gl.TEXTURE_2D, null);
          const t2 = performance.now();
          this._sig = sig; this._drawnAt = now; this._dirty = false; this._shown = true;
          this.stats.draws++; this.stats.drawMs += t1 - t0; this.stats.uploadMs += t2 - t1; this.stats.lastDrawMs = t1 - t0;
        }
        glu.bindScreen(w, h);
        glu.blend('premultiplied');
        this.program.use().set({ uHud: { handle: this.tex }, uAlpha: a });
        glu.drawFullscreen();
      } finally {
        glu.resetState(); // blend, depth, cull, scissor and the vertex array: the engine's own state after a pass
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, prev.tex0);
        gl.activeTexture(prev.unit);
        gl.useProgram(prev.program);
        glu.current = prev.current;
      }
    }

    /** draw the HUD into the canvas: one style, or two while one fades into the other */
    _paint(P, style, now) {
      const g = this.g, W = this.cv.width, H = this.cv.height;
      g.clearRect(0, 0, W, H);
      if (this._prev) {
        const k = clamp((now - this._styleAt) / (FADE_SECONDS * 1000), 0, 1);
        if (k >= 1) this._prev = null;
        else {
          g.save(); g.globalAlpha = 1 - k; paintLayer(g, W, H, { ...P, style: this._prev.id, t: this._prev.t }, styleOf(this._prev.id)); g.restore();
          g.save(); g.globalAlpha = k; paintLayer(g, W, H, P, style); g.restore();
        }
      }
      if (!this._prev) paintLayer(g, W, H, P, style);
    }

    dispose() {
      if (this.tex) this.gl.deleteTexture(this.tex);
      this.tex = null; this.cv = null; this.g = null;
    }
  }

  Hud.describe = describe;
  Hud.paint = paint;
  Hud.telemetry = telemetry;
  Hud.subjectFrame = subjectFrame;
  Hud.unitKm = unitKm;
  Hud.RETARGET = RETARGET;
  Hud.snapshot = snapshot;
  Hud.project = project;
  Hud.attitude = attitude;
  Hud.sunInfo = sunInfo;
  Hud.terminatorLat = terminatorLat;
  Hud.Session = Session;
  /** use `fn` (milliseconds) as the HUD's clock, or the page's own again with null: an offline render steps time itself */
  Hud.setClock = (fn) => { clockFn = typeof fn === 'function' ? fn : null; };
  Hud.phaseOf = phaseOf;
  Hud.PHASE = PHASE;
  Hud.PHASES = PHASES;
  Hud.WARNINGS = WARNINGS;
  Hud.readouts = readouts;
  Hud.timeline = timeline;
  Hud.accentFor = accentFor;
  Hud.fmt = { nice, fixed, signed, clock, altText, subscript, countText };
  Hud.STYLES = STYLES;
  Hud.registerStyle = registerStyle;
  Hud.styleOf = (id) => styleOf(id);
  /** what hud-styles.js builds its styles from: text and line helpers, easing, colours, the timeline and the content formatters */
  Hud.kit = {
    clamp, mix, smooth, outCubic, span, hash, isNum, DEG, nice, fixed, signed, clock, caps, sentence, subscript, altText, countText, clean,
    rgba, tint, shade, SANS, MONO, INK, LABEL, WARM, text, formula, measure, line, scrim, TL, timeline, rowProgress, afterRows,
    terminatorLat, vdot, vcross, vlen, vnorm, wrap360, GAS_NAMES, RATINGS, settledOf,
  };
  WS.render.Hud = Hud;
})();
