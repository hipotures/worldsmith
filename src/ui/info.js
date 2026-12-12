// Data tab: the planetary survey built from spec.physical and spec.game (filled by the stats module).
// Every block is optional, so partially filled or missing data degrades to a shorter, still sensible sheet.
(function () {
  'use strict';
  const WS = window.WS;
  const UI = WS.ui;
  const C = WS.core.color;

  const GASES = {
    N2: 'Nitrogen', O2: 'Oxygen', CO2: 'Carbon dioxide', Ar: 'Argon', H2O: 'Water vapour', CH4: 'Methane', H2: 'Hydrogen', He: 'Helium',
    NH3: 'Ammonia', SO2: 'Sulfur dioxide', H2S: 'Hydrogen sulfide', CO: 'Carbon monoxide', Ne: 'Neon', Na: 'Sodium', K: 'Potassium',
    C2H6: 'Ethane', C2H2: 'Acetylene', C2H4: 'Ethylene', C3H8: 'Propane', HCN: 'Hydrogen cyanide', SiO: 'Silicon monoxide', SiO2: 'Silica vapour',
    TiO: 'Titanium oxide', VO: 'Vanadium oxide', Xe: 'Xenon', Kr: 'Krypton', NO: 'Nitric oxide', NO2: 'Nitrogen dioxide', N2O: 'Nitrous oxide',
    O3: 'Ozone', HCl: 'Hydrogen chloride', HF: 'Hydrogen fluoride', Cl2: 'Chlorine', H2SO4: 'Sulfuric acid', PH3: 'Phosphine', Fe: 'Iron vapour',
    Mg: 'Magnesium', S2: 'Sulfur', S8: 'Sulfur', NH4SH: 'Ammonium hydrosulfide',
  };
  const byName = new Map(Object.entries(GASES).map(([f, n]) => [n.toLowerCase(), f]));
  byName.set('water vapor', 'H2O').set('water', 'H2O');
  const subscript = (s) => String(s).replace(/(?<=[A-Za-z)])\d+/g, (d) => [...d].map((c) => '₀₁₂₃₄₅₆₇₈₉'[+c]).join(''));

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const fixed = (v, d) => v.toLocaleString('en-US', { maximumFractionDigits: d }).replace('-', '−');
  /** about three significant digits, thousands separated */
  function nice(v) {
    const a = Math.abs(v);
    if (a >= 1e9) return `${fixed(v / 1e9, 2)} bn`;
    if (a >= 1e6) return `${fixed(v / 1e6, 2)} M`;
    if (a >= 100) return fixed(v, 0);
    if (a >= 10) return fixed(v, 1);
    if (a >= 0.01 || a === 0) return fixed(v, 2);
    return v.toExponential(1).replace('-', '−');
  }
  const celsius = (v) => `${fixed(Math.round(v), 0)} °C`;

  function tile(h, label, value, unit, title) {
    return h('div', { class: 'ws-stat', title }, h('div', { class: 'ws-stat-label' }, label), h('div', { class: 'ws-stat-value' }, value, unit ? h('small', null, unit) : null));
  }

  /** "formerWorld" / "largest body" -> "Former world" / "Largest body" */
  const sentence = (s) => String(s).replace(/([a-z])([A-Z])/g, (m, a, b) => `${a} ${b.toLowerCase()}`).replace(/^./, (c) => c.toUpperCase());

  function physicalTiles(h, spec) {
    const p = spec.physical || {};
    const out = [];
    const add = (...args) => out.push(tile(h, ...args));
    if (isNum(p.radiusKm)) add(p.radiusKind ? sentence(p.radiusKind) : 'Radius', nice(p.radiusKm), 'km', p.radiusKind ? `Radius of the ${p.radiusKind}` : `${nice(p.radiusKm / 6371)} Earth radii`);
    const gaseous = spec.family === 'gas'; // no solid surface: gravity is quoted at the cloud tops, no seas or ice
    if (isNum(p.massEarth)) add('Mass', nice(p.massEarth), '× Earth', 'Earth masses');
    if (isNum(p.gravityG)) add(p.gravityKind ? `${sentence(p.gravityKind)} gravity` : gaseous ? 'Cloud-top gravity' : 'Surface gravity', nice(p.gravityG), 'g');
    if (isNum(p.density)) add('Density', nice(p.density), 'g/cm³');
    if (isNum(p.pressureBar)) {
      const b = p.pressureBar;
      if (b < 1e-4) add('Pressure', 'Vacuum', '', `${b} bar`); else if (b < 0.1) add('Pressure', nice(b * 1000), 'mbar'); else add('Pressure', nice(b), 'bar');
    }
    if (p.tidallyLocked || spec.display?.tidallyLocked) add('Day length', 'Locked', '', 'Synchronous rotation: one side always faces the star');
    else if (isNum(p.dayHours)) { if (Math.abs(p.dayHours) > 200) add('Day length', nice(p.dayHours / 24), 'days'); else add('Day length', nice(p.dayHours), 'h'); }
    if (isNum(p.yearDays)) {
      const label = p.yearKind ? sentence(p.yearKind) : 'Year';
      if (p.yearDays > 1000) add(label, nice(p.yearDays / 365.25), 'years'); else if (p.yearDays < 2) add(label, nice(p.yearDays * 24), 'h'); else add(label, nice(p.yearDays), 'days');
    }
    if (isNum(p.orbitAU)) add('Orbit', nice(p.orbitAU), 'AU', 'Distance from the host star');
    const exotic = typeof p.liquid === 'string' && p.liquid !== 'water';
    if (exotic && isNum(p.liquidPct)) add(`${sentence(p.liquid)} cover`, nice(p.liquidPct), '%');
    if (isNum(p.waterPct) && !((exotic || gaseous) && p.waterPct === 0)) add('Surface water', nice(p.waterPct), '%');
    if (isNum(p.icePct) && p.icePct > 0) add('Ice cover', nice(p.icePct), '%');
    const moons = Array.isArray(p.moons) ? p.moons.length : p.moons;
    if (isNum(moons)) add('Moons', fixed(moons, 0), '', Array.isArray(p.moons) ? p.moons.map((m) => m?.name || m).join(', ') : null);
    // anything else the stats module adds that is a plain number or short string
    const known = new Set(['radiusKm', 'radiusKind', 'massEarth', 'gravityG', 'gravityKind', 'density', 'pressureBar', 'dayHours', 'yearDays', 'yearKind', 'orbitAU', 'starClass', 'tidallyLocked', 'liquid', 'liquidPct', 'waterPct', 'icePct', 'moons', 'meanTempC', 'minTempC', 'maxTempC', 'atmosphere']);
    for (const [k, v] of Object.entries(p)) {
      if (known.has(k) || !(isNum(v) || (typeof v === 'string' && v.length <= 22))) continue;
      add(sentence(k), isNum(v) ? nice(v) : v);
    }
    return out;
  }

  const RATINGS = [[85, 'Ideal', 'var(--ws-good)'], [65, 'Habitable', 'var(--ws-good)'], [40, 'Marginal', 'var(--ws-warn)'], [15, 'Harsh', 'var(--ws-serious)'], [-1, 'Hostile', 'var(--ws-crit)']];
  /** 270 degree meter: severity colour on a faint track of the same hue, with the rating spelled out */
  function gauge(h, score, sizeClass) {
    const s = Math.max(0, Math.min(100, score));
    const [, rating, color] = RATINGS.find(([min]) => s >= min);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 112 112');
    svg.setAttribute('role', 'meter');
    svg.setAttribute('aria-valuemin', '0');
    svg.setAttribute('aria-valuemax', '100');
    svg.setAttribute('aria-valuenow', String(Math.round(s)));
    svg.setAttribute('aria-label', `Habitability ${Math.round(s)} out of 100, ${rating}`);
    const arc = (to, opacity) => {
      const pt = (deg) => [56 + 48 * Math.cos((deg * Math.PI) / 180), 56 + 48 * Math.sin((deg * Math.PI) / 180)];
      const a0 = 135, a1 = 135 + 270 * to;
      const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', `M ${x0} ${y0} A 48 48 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke-width', '6');
      path.setAttribute('stroke-linecap', 'round');
      path.style.stroke = color;
      path.style.opacity = String(opacity);
      svg.append(path);
    };
    arc(1, 0.17);
    if (s > 0) arc(Math.max(0.004, s / 100), 1);
    return h('div', { class: 'ws-gauge' },
      h('div', { class: 'ws-gauge-dial' }, svg, h('div', { class: 'ws-gauge-num' }, String(Math.round(s)), h('small', null, 'OF 100'))),
      h('div', { class: 'ws-gauge-text' },
        h('div', { class: 'ws-kicker' }, 'Habitability'),
        h('div', { class: 'ws-gauge-rating' }, (() => { const dot = h('i'); dot.style.background = color; return dot; })(), rating),
        sizeClass ? h('span', { class: 'ws-tag', title: 'Size class' }, String(sizeClass)) : null));
  }

  function temperature(h, p) {
    const mean = p.meanTempC, min = isNum(p.minTempC) ? p.minTempC : mean, max = isNum(p.maxTempC) ? p.maxTempC : mean;
    if (!isNum(mean) && !isNum(min)) return null;
    const m = isNum(mean) ? mean : (min + max) / 2;
    const lo = Math.min(-60, Math.floor((min - 25) / 50) * 50), hi = Math.max(160, Math.ceil((max + 25) / 50) * 50);
    const at = (v) => `${((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100}%`;
    const water = h('div', { class: 'ws-temp-water', title: 'Liquid water at 1 bar: 0 to 100 °C' }, h('span', null, (100 / (hi - lo)) * 100 > 17 ? 'liquid water' : 'H₂O'));
    water.style.left = at(0);
    water.style.width = `${(100 / (hi - lo)) * 100}%`;
    const range = h('div', { class: 'ws-temp-range' });
    range.style.left = at(min);
    range.style.width = `${((Math.min(hi, max) - Math.max(lo, min)) / (hi - lo)) * 100}%`;
    const mark = h('div', { class: 'ws-temp-mean' });
    mark.style.left = at(m);
    const stat = (label, v) => h('div', null, h('span', null, label), h('b', null, isNum(v) ? celsius(v) : '–'));
    return h('div', { class: 'ws-temp' },
      h('div', { class: 'ws-temp-track', role: 'img', 'aria-label': `Temperature from ${celsius(min)} to ${celsius(max)}, mean ${celsius(m)}` }, water, range, mark),
      h('div', { class: 'ws-temp-legend' }, stat('Lowest', p.minTempC), stat('Mean', mean), stat('Highest', p.maxTempC)));
  }

  function atmosphere(h, list) {
    const gases = (Array.isArray(list) ? list : []).filter((g) => g && g.gas !== undefined && isNum(+g.pct));
    if (!gases.length) return [h('p', { class: 'ws-note' }, 'No appreciable atmosphere.')];
    gases.sort((a, b) => b.pct - a.pct);
    return gases.map((g) => {
      const raw = String(g.gas);
      const known = GASES[raw] ? raw : byName.get(raw.toLowerCase());
      const name = GASES[raw] || raw;
      const symbol = g.formula ? String(g.formula) : known ? subscript(known) : null;
      const formula = symbol && !/^[a-z]{3}/.test(symbol) ? symbol : null; // "dust", "spores" are words, not formulae
      const pct = +g.pct;
      const shown = pct >= 10 ? fixed(pct, 1) : pct >= 0.1 ? fixed(pct, 2) : pct >= 0.001 ? fixed(pct, 3) : '<0.001';
      const bar = h('i');
      bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      return h('div', { class: 'ws-gas', title: `${name}: ${shown}%` },
        h('span', { class: 'ws-gas-name' }, formula ? h('b', null, formula) : null, h('span', { class: formula ? null : 'ws-gas-solo' }, name)),
        h('div', { class: 'ws-bar' }, bar),
        h('span', { class: 'ws-gas-pct' }, `${shown}%`));
    });
  }

  function hazards(h, list) {
    return h('div', { class: 'ws-tags' }, list.map((z) => {
      const name = typeof z === 'string' ? z : z?.name || z?.label || String(z);
      const level = typeof z === 'object' && z ? z.severity ?? z.level : null;
      const severe = (isNum(level) && level >= 4) || /^(severe|extreme|lethal|critical)$/i.test(String(level));
      return h('span', { class: severe ? 'ws-hazard is-severe' : 'ws-hazard', title: level ? `Severity: ${level}` : null }, UI.icons.el('alert'), name);
    }));
  }

  function resources(h, list) {
    return list.map((r) => {
      const name = typeof r === 'string' ? r : r?.name || String(r);
      const n = typeof r === 'object' && r && isNum(+r.abundance) ? Math.max(0, Math.min(5, Math.round(+r.abundance))) : null;
      return h('div', { class: 'ws-res', title: n === null ? name : `${name}: abundance ${n} of 5` },
        h('span', null, name),
        n === null ? null : h('div', { class: 'ws-pips', role: 'img', 'aria-label': `Abundance ${n} of 5` }, [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= n ? 'is-on' : null }))));
    });
  }

  const spectral = (T) => (T >= 30000 ? 'O' : T >= 10000 ? 'B' : T >= 7500 ? 'A' : T >= 6000 ? 'F' : T >= 5200 ? 'G' : T >= 3700 ? 'K' : T >= 2400 ? 'M' : 'L');

  function build(ui, spec) {
    const { h } = ui;
    const game = spec.game || {}, phys = spec.physical || {};
    const block = (id, title, ...children) => { const s = ui.section(ui, `data:${id}`, title); s.body.append(...children.flat().filter(Boolean)); return s.el; };
    const out = [h('p', { class: 'ws-summary' }, game.summary || spec.description)];

    const surveyed = Object.keys(phys).length > 0 || Object.keys(game).length > 0;
    if (!surveyed) out.push(h('div', { class: 'ws-pending' }, UI.icons.el('info'), h('div', null, 'The planetary survey for this world is not available yet. Generator and star data are listed below.')));
    if (isNum(game.habitability)) out.push(gauge(h, game.habitability, game.sizeClass));

    const tiles = physicalTiles(h, spec);
    if (tiles.length) out.push(block('physical', 'Physical', h('div', { class: 'ws-stats' }, tiles)));
    const temp = temperature(h, phys);
    if (temp) out.push(block('climate', 'Surface temperature', temp));
    if (Array.isArray(phys.atmosphere)) out.push(block('atmosphere', 'Atmosphere', atmosphere(h, phys.atmosphere)));
    if (Array.isArray(game.hazards)) out.push(block('hazards', 'Hazards', game.hazards.length ? hazards(h, game.hazards) : h('p', { class: 'ws-note' }, 'No notable hazards.')));
    if (Array.isArray(game.resources)) out.push(block('resources', 'Resources', game.resources.length ? resources(h, game.resources) : h('p', { class: 'ws-note' }, 'No exploitable resources recorded.')));

    const belt = phys.belt;
    if (belt && typeof belt === 'object') {
      const rows = [['Composition', belt.composition], ['Largest body', belt.largestBody]].filter(([, v]) => v);
      const others = (Array.isArray(belt.namedBodies) ? belt.namedBodies : []).filter((n) => n !== belt.largestBody);
      out.push(block('belt', 'Belt', h('dl', { class: 'ws-kv' }, rows.map(([k, v]) => [h('dt', null, k), h('dd', { title: String(v) }, String(v))])),
        others.length ? h('div', { class: 'ws-tags', 'aria-label': 'Other named bodies' }, others.map((n) => h('span', { class: 'ws-tag' }, String(n)))) : null));
    }

    const T = spec.star?.temperature;
    if (isNum(T)) {
      const disc = h('span', { class: 'ws-star-disc' });
      const color = C.toHex(C.blackbody(T));
      disc.style.background = `radial-gradient(circle at 50% 50%, #fff 0 18%, ${color} 52%, ${color}00 72%)`;
      out.push(block('star', 'Host star', h('div', { class: 'ws-star' }, disc, h('div', null, h('div', null, phys.starClass ? `${phys.starClass} star` : `${spectral(T)}-class star`), h('div', { class: 'ws-note' }, `${fixed(T, 0)} K${spec.star.visible === false ? ' · hidden in this scene' : ''}`)))));
    }
    const kv = (k, v) => [h('dt', null, k), h('dd', { title: String(v) }, String(v))];
    out.push(block('generator', 'Generator', h('dl', { class: 'ws-kv' },
      kv('Type', spec.typeId), kv('Category', spec.category), kv('Renderer', WS.getFamily(spec.family) ? spec.family : `${spec.family} (placeholder)`), kv('Seed', spec.seed), kv('Noise seed', spec.noiseSeed))));
    return out;
  }

  function create(ui) {
    const el = ui.h('div', { class: 'ws-info' });
    let key = '';
    return {
      el,
      update(spec) {
        const k = JSON.stringify([spec.typeId, spec.seed, spec.name, spec.physical, spec.game, spec.star?.temperature, spec.display?.tidallyLocked]);
        if (k === key) return;
        key = k;
        try { el.replaceChildren(...build(ui, spec)); } catch (e) {
          WS.reportError('data panel', e);
          el.replaceChildren(ui.h('p', { class: 'ws-summary' }, spec.description), ui.h('p', { class: 'ws-note' }, 'The survey data for this world could not be displayed.'));
        }
      },
    };
  }

  UI.info = { create };
})();
