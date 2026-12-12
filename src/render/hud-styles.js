// The HUD's styles beyond the first ('survey' lives in hud.js). A style is {id, name, blurb, full(g, L, P), title(g, L, P)} plus
// optional live / titleLive (the picture moves every frame), settled(content), titleSpan, titleMid: see registerStyle in hud.js.
// Every style is given the same things to draw (P): the content model (names, rows, atmosphere, habitability...), the telemetry
// (altitude, speed, subpoint, attitude against the local horizon, vertical speed, the ground track, the sun) and the clock.
// Each has its own palette policy, type, motion and composition: they are different pictures, not skins.
(function () {
  'use strict';
  const WS = window.WS;
  const Hud = WS.render && WS.render.Hud;
  if (!Hud || !Hud.kit) return;
  const K = Hud.kit;
  const { clamp, mix, smooth, outCubic, span, hash, rgba, tint, text, measure, line, scrim, MONO, SANS, DEG, fixed, signed, caps, altText, isNum } = K;
  const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", "Hoefler Text", Georgia, "Times New Roman", serif';
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------------------------------------------------------ helpers
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const roman = (n) => ROMAN[n] || String(n);
  const hms = (s) => { s = Math.max(0, Math.floor(s)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':'); };
  const niceStep = (x) => { const p = 10 ** Math.floor(Math.log10(Math.max(x, 1e-9))), m = x / p; return p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10); };
  /** is a colour in the warm half of the wheel (reds, oranges, yellows)? Used to pick a monochrome that stands apart from the world. */
  const warm = (rgb) => {
    const [r, g, b] = rgb.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (d < 0.04) return false;
    const h = (((mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) + 360) % 360;
    return h < 75 || h > 342;
  };
  /** a path of points */
  const poly = (g, pts, close) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); if (close) g.closePath(); };
  /** a rectangle with its top left and bottom right corners cut */
  const chamfer = (g, x, y, w, h, a, b = a) => { g.beginPath(); g.moveTo(x + a, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - b); g.lineTo(x + w - b, y + h); g.lineTo(x, y + h); g.lineTo(x, y + a); g.closePath(); };
  /** stroke the current path with a glow (the canvas shadow; blur in layout units) */
  function glowStroke(g, L, color, width, blur, glowColor) {
    g.save(); g.strokeStyle = color; g.lineWidth = width; g.shadowColor = glowColor || color; g.shadowBlur = blur * L.S; g.shadowOffsetX = 0; g.shadowOffsetY = 0; g.stroke(); g.restore();
  }
  /** text with a glow of the same colour */
  const glowText = (g, s, x, y, o) => text(g, s, x, y, { halo: 1, haloColor: o.glow || o.color, haloBlur: o.blur || 7, ...o });
  /** dark rows through everything drawn so far in a rectangle: the scanlines of a screen */
  function scanlines(g, x, y, w, h, alpha, period = 4) {
    g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = `rgba(0,0,0,${alpha})`;
    g.beginPath(); for (let yy = y; yy < y + h; yy += period) g.rect(x, yy, w, period / 2); g.fill(); g.restore();
  }
  /** corner brackets around a box, `len` long, `k` 0..1 grown */
  function brackets(g, x, y, w, h, len, color, width = 1.5) {
    g.strokeStyle = color; g.lineWidth = width; g.beginPath();
    for (const [px, py, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) { g.moveTo(px + sx * len, py); g.lineTo(px, py); g.lineTo(px, py + sy * len); }
    g.stroke();
  }
  /** a dark translucent plate with a hairline: the surface a readout sits on, so it reads over a sunlit cloud as well as over space */
  function plate(g, x, y, w, h, a, line = null, r = 5) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    g.fillStyle = `rgba(2,6,12,${a})`; g.fill();
    if (line) { g.strokeStyle = line; g.lineWidth = 1; g.stroke(); }
  }
  /** the share of 'something changed since' as a 0..1 pulse: 1 at the instant, falling to 0 over `d` seconds */
  const pulse = (age, d) => (age < 0 ? 0 : clamp(1 - age / d, 0, 1) ** 2);
  const square = (x) => (Math.floor(x * 2) % 2 === 0 ? 1 : 0);
  const SRC = { dark: [0, 4, 10] };

  // ============================================================================================================== cockpit
  // A flight-deck display: an artificial horizon and pitch ladder that bank with the camera against the LOCAL horizon, a heading
  // tape, altitude and speed tapes with boxed readouts, vertical speed, an orbit scope, target brackets and movie warnings.
  // One monochrome (amber on cool worlds, cyan on warm ones, so it always stands apart from the planet) with glow and scanlines.
  const AMBER = { main: [255, 176, 64], dim: [196, 126, 40], hot: [255, 238, 208] };
  const CYAN = { main: [104, 230, 255], dim: [50, 154, 184], hot: [220, 251, 255] };
  const ALARM = [255, 92, 66];
  const SUN = (g, x, y, r, color, w = 1.2) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.arc(x, y, r * 0.5, 0, TAU); for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8; g.moveTo(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.stroke(); };

  function cockpitFull(g, L, P) {
    const { Wu, Hu } = L, c = P.content, t = P.t, att = P.att, tel = P.tel || {};
    const pal = warm(P.accent) ? CYAN : AMBER, A = pal.main, D = pal.dim, HOT = pal.hot;
    const wide = L.wide, M = wide ? 46 : 28, cx = Wu / 2, cy = Hu / 2;
    const rv = (a, b) => span(t, a, b);
    const col = (k, a = 1) => rgba(A, k * a), dim = (k, a = 1) => rgba(D, k * a), hot = (k, a = 1) => rgba(HOT, k * a);
    const T = (s, x, y, o) => glowText(g, s, x, y, { mono: true, weight: 600, color: col(1), glow: rgba(A, 0.9), blur: 6, ...o });
    const shade = rv(1.4, 2.6);
    scrim(g, 0, 0, 0, 190, [0, 0, Wu, 190], SRC.dark, 0.4 * shade);
    scrim(g, 0, Hu, 0, Hu - 230, [0, Hu - 230, Wu, 230], SRC.dark, 0.5 * shade);

    // ---- the attitude indicator: pitch ladder and horizon, banked against the local horizon
    if (att) {
      const steep = 1 - 0.55 * smooth((Math.abs(att.pitch) - 55) / 25); // looking straight down at the planet the ladder has little to say
      const k = rv(1.9, 3.3) * steep, ppd = wide ? 8.6 : 7.2, R0 = wide ? 160 : 130, R1 = wide ? 270 : 210;
      const fade = (r) => 1 - smooth((r - R0) / (R1 - R0));
      g.save(); g.translate(cx, cy); g.rotate(-att.bank * DEG); g.lineCap = 'round';
      for (let a = -90; a <= 90; a += 5) {
        const y = (att.pitch - a) * ppd;
        if (Math.abs(y) > R1 + 20) continue;
        const ten = a % 10 === 0, hor = a === 0;
        if (Math.abs(a) === 90) { // straight up or down: a ring with a cross
          const al = fade(Math.abs(y)) * k;
          if (al > 0.02) { g.strokeStyle = col(0.9, al); g.lineWidth = 1.8; g.beginPath(); g.arc(0, y, 26, 0, TAU); g.moveTo(-40, y); g.lineTo(-26, y); g.moveTo(26, y); g.lineTo(40, y); g.moveTo(0, y - 40); g.lineTo(0, y - 26); g.moveTo(0, y + 26); g.lineTo(0, y + 40); g.stroke(); }
          continue;
        }
        const inner = hor ? 64 : ten ? 52 : 42, outer = hor ? 330 : ten ? 112 : 76;
        for (const sg of [-1, 1]) {
          const x1 = sg * inner, x2 = sg * outer, parts = hor ? 8 : 1;
          if (a < 0) g.setLineDash([7, 5]);
          for (let i = 0; i < parts; i++) {
            const xa = mix(x1, x2, i / parts), xb = mix(x1, x2, (i + 1) / parts), al = fade(Math.hypot((xa + xb) / 2, y)) * k;
            if (al < 0.02) continue;
            g.strokeStyle = col(hor ? 0.98 : 0.88, al); g.lineWidth = hor ? 2.4 : 1.7;
            g.beginPath(); g.moveTo(xa, y); g.lineTo(xb, y); g.stroke();
          }
          g.setLineDash([]);
          const ends = fade(Math.hypot(x2, y)) * k;
          if (ten && !hor && ends > 0.02) {
            g.strokeStyle = col(0.78, ends); g.lineWidth = 1.6; g.beginPath(); g.moveTo(x2, y); g.lineTo(x2, y + (a > 0 ? 8 : -8)); g.stroke();
            text(g, String(Math.abs(a)), x2 + sg * 10 + (sg > 0 ? 0 : 0), y + 4, { size: 11, mono: true, weight: 600, align: sg > 0 ? 'left' : 'right', color: col(0.85, ends), halo: 0.6 });
          }
        }
      }
      g.restore();
      // the aircraft: fixed
      g.beginPath(); g.arc(cx, cy, 5, 0, TAU);
      for (const sg of [-1, 1]) { g.moveTo(cx + sg * 38, cy); g.lineTo(cx + sg * 16, cy); g.lineTo(cx + sg * 16, cy + 8); }
      glowStroke(g, L, hot(0.95 * k), 2.2, 6, col(0.9 * k));
      // the roll scale
      const Rr = wide ? 246 : 200;
      g.beginPath(); g.arc(cx, cy, Rr, -150 * DEG, -30 * DEG);
      for (const d of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
        const an = (-90 + d) * DEG, len = d % 30 === 0 ? 11 : 6;
        g.moveTo(cx + Math.cos(an) * Rr, cy + Math.sin(an) * Rr); g.lineTo(cx + Math.cos(an) * (Rr + len), cy + Math.sin(an) * (Rr + len));
      }
      g.strokeStyle = col(0.75 * Math.max(k, 0.55) * rv(1.9, 3.3)); g.lineWidth = 1.6; g.stroke();
      const pa = (-90 - clamp(att.bank, -75, 75)) * DEG;
      g.fillStyle = col(0.95 * k);
      g.beginPath(); g.moveTo(cx + Math.cos(pa) * (Rr - 3), cy + Math.sin(pa) * (Rr - 3)); g.lineTo(cx + Math.cos(pa + 0.045) * (Rr - 15), cy + Math.sin(pa + 0.045) * (Rr - 15)); g.lineTo(cx + Math.cos(pa - 0.045) * (Rr - 15), cy + Math.sin(pa - 0.045) * (Rr - 15)); g.closePath(); g.fill();
      const readout = `PITCH ${signed(att.pitch, 1)}   BANK ${fixed(Math.abs(att.bank), 1)} ${att.bank < 0 ? 'L' : 'R'}`;
      plate(g, cx - 96, cy - Rr - 41, 192, 24, 0.45 * rv(1.9, 3.3), rgba(A, 0.3 * rv(1.9, 3.3)));
      T(readout, cx, cy - Rr - 24, { size: 11, align: 'center', spacing: 0.12, color: col(0.9 * Math.max(k, 0.5) * rv(1.9, 3.3)), blur: 4 });
    }

    // ---- the heading tape
    {
      const k = rv(2.2, 3.4), hdg = att && att.heading !== null ? att.heading : null, w2 = (wide ? 330 : Math.min(Wu / 2 - M - 6, 250)) * k, y0 = M + 62, pp = 6.4;
      if (k > 0.01 && att) {
        const base = hdg === null ? 0 : hdg, al = hdg === null ? 0.35 : 1;
        g.strokeStyle = col(0.55 * al); g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx - w2, y0); g.lineTo(cx + w2, y0); g.stroke();
        g.beginPath();
        for (let d = Math.floor((base - w2 / pp) / 5) * 5; d <= base + w2 / pp; d += 5) {
          const x = cx + (d - base) * pp, dd = ((d % 360) + 360) % 360;
          const big = dd % 10 === 0;
          g.moveTo(x, y0); g.lineTo(x, y0 + (dd % 30 === 0 ? 14 : big ? 9 : 5));
        }
        g.strokeStyle = col(0.75 * al); g.lineWidth = 1.4; g.stroke();
        for (let d = Math.floor((base - w2 / pp) / 10) * 10; d <= base + w2 / pp; d += 10) {
          const x = cx + (d - base) * pp, dd = ((d % 360) + 360) % 360, edge = 1 - smooth((Math.abs(x - cx) - w2 * 0.62) / (w2 * 0.38));
          if (dd % 30 !== 0 || edge < 0.02) continue;
          const card = dd % 90 === 0 ? 'NESW'[dd / 90] : String(dd).padStart(3, '0');
          text(g, card, x, y0 + 30, { size: dd % 90 === 0 ? 15 : 11, mono: true, weight: 700, align: 'center', color: col(0.9 * al, edge), halo: 0.7 });
        }
        // the readout: a box with a pointer
        g.fillStyle = rgba([0, 6, 12], 0.55 * k); g.fillRect(cx - 38, y0 - 36, 76, 22);
        g.strokeStyle = col(0.9 * k); g.lineWidth = 1.3; g.strokeRect(cx - 38, y0 - 36, 76, 22);
        g.fillStyle = col(0.95 * k); g.beginPath(); g.moveTo(cx - 6, y0 - 12); g.lineTo(cx + 6, y0 - 12); g.lineTo(cx, y0 - 3); g.closePath(); g.fill();
        T(hdg === null ? '---' : `${String(Math.round(hdg) % 360).padStart(3, '0')}°`, cx, y0 - 20, { size: 15, align: 'center', color: hot(k) });
        T('HDG', cx - 58, y0 - 20, { size: 10, align: 'right', spacing: 0.16, color: dim(0.9 * k), blur: 3 });
      }
    }

    // ---- speed (left) and altitude (right) tapes with boxed readouts
    const alt = tel.altitude ?? tel.range, hasV = isNum(tel.velocity);
    const tapeV = (x, side, label, unit, value, text0, scale) => {
      const k = rv(2.5, 3.7), half = wide ? 170 : 130;
      if (k < 0.01) return;
      const dir = side === 'left' ? 1 : -1;  // ticks point toward the picture
      plate(g, dir > 0 ? x - 118 : x - 10, cy - half * k - 28, 128, (half * k + 28) * 2, 0.4 * k, rgba(A, 0.22 * k));
      g.strokeStyle = col(0.5 * k); g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, cy - half * k); g.lineTo(x, cy + half * k); g.stroke();
      g.beginPath();
      const labels = [];
      scale((y, q, kind) => {
        const dy = y - cy;
        if (Math.abs(dy) > half * k) return;
        const len = kind === 'major' ? 12 : kind === 'mid' ? 8 : 5;
        g.moveTo(x, y); g.lineTo(x + dir * len, y);
        if (kind !== 'minor') labels.push([y, q, kind]);
      }, half);
      g.strokeStyle = col(0.75 * k); g.lineWidth = 1.3; g.stroke();
      for (const [y, q, kind] of labels) {
        const edge = 1 - smooth((Math.abs(y - cy) - half * 0.55) / (half * 0.45));
        if (edge < 0.03 || Math.abs(y - cy) < 16) continue;
        text(g, q, x - dir * 8, y + 4, { size: kind === 'major' ? 13 : 11, mono: true, weight: 600, align: dir > 0 ? 'right' : 'left', color: col(0.92 * k, edge), halo: 0.9 });
      }
      // the box
      const bw = 92, bx = dir > 0 ? x - bw - 22 : x + 22;
      g.fillStyle = rgba([0, 6, 12], 0.6 * k); g.fillRect(bx, cy - 13, bw, 26);
      g.strokeStyle = col(0.95 * k); g.lineWidth = 1.4; g.strokeRect(bx, cy - 13, bw, 26);
      g.fillStyle = col(k); g.beginPath(); g.moveTo(dir > 0 ? bx + bw : bx, cy - 6); g.lineTo(dir > 0 ? x - 1 : x + 1, cy); g.lineTo(dir > 0 ? bx + bw : bx, cy + 6); g.closePath(); g.fill();
      T(text0, bx + bw / 2, cy + 6, { size: 16, align: 'center', color: hot(k) });
      T(label, dir > 0 ? x - 4 : x + 4, cy - half - 14, { size: 11, align: dir > 0 ? 'right' : 'left', spacing: 0.18, color: dim(k), blur: 3 });
      text(g, unit, dir > 0 ? x - 4 : x + 4, cy + half + 20, { size: 10.5, mono: true, align: dir > 0 ? 'right' : 'left', color: dim(0.9 * k), halo: 0.7 });
    };
    if (hasV && att) {
      const v = tel.velocity, vref = Math.sqrt((398600.4 * (c.massEarth || 1)) / (c.radiusKm || 6371)), step = niceStep(vref / 5), px = 54;
      tapeV(M + (wide ? 130 : 78), 'left', 'VEL', 'km/s', v, v >= 100 ? fixed(v, 0) : fixed(v, 2), (put, half) => {
        const lo = Math.floor((v - half / px * step) / (step / 5)), hi = Math.ceil((v + half / px * step) / (step / 5));
        for (let i = lo; i <= hi; i++) {
          const q = i * (step / 5);
          if (q < 0) continue;
          const y = cy - ((q - v) / step) * px, major = i % 5 === 0;
          put(y, step < 1 ? fixed(q, 1) : fixed(q, 0), major ? 'major' : 'minor');
        }
      });
    }
    if (isNum(alt) && att) {
      const dec = wide ? 150 : 120;
      tapeV(Wu - M - (wide ? 130 : 78), 'right', c.globe ? 'ALT' : 'RNG', 'km', alt, altText(alt), (put, half) => {
        const l = Math.log10(Math.max(alt, 1e-3)), span1 = half / dec + 0.1;
        for (let e = Math.floor(l - span1); e <= Math.ceil(l + span1); e++) {
          for (const [m, kind] of [[1, 'major'], [2, 'mid'], [3, 'minor'], [4, 'minor'], [5, 'mid'], [6, 'minor'], [7, 'minor'], [8, 'minor'], [9, 'minor']]) {
            const q = m * 10 ** e;
            if (q < 0.5) continue;
            put(cy - (Math.log10(q) - l) * dec, altText(q), kind);
          }
        }
      });
      // vertical speed under the altitude tape
      const k = rv(3.0, 4.0), vs = P.vs || 0, xr = Wu - M - (wide ? 130 : 78), yv = cy + (wide ? 214 : 176);
      const arrow = Math.abs(vs) < 0.005 ? '▬' : vs > 0 ? '▲' : '▼';
      plate(g, xr - 112, yv - 17, 124, 40, 0.5 * k, rgba(A, 0.4 * k));
      T(`V/S  ${arrow} ${fixed(Math.abs(vs), Math.abs(vs) < 10 ? 2 : 1)}`, xr + 4, yv, { size: 12, align: 'right', color: col(0.95 * k), blur: 4 });
      text(g, 'km/s', xr + 4, yv + 15, { size: 10, mono: true, align: 'right', color: dim(0.95 * k), halo: 0.7 });
    }

    // ---- target brackets around the planet; a planet that fills the picture is targeted at the centre of the frame
    if (P.target && t > 2.6) {
      const k = rv(2.6, 3.9), tg = P.target, rpx = tg.r * (Hu / 2), px0 = cx + tg.x * (Wu / 2), py0 = cy - tg.y * (Hu / 2);
      if (Math.abs(px0 - cx) < Wu * 0.62 && Math.abs(py0 - cy) < Hu * 0.62 && rpx > 3) {
        const maxBs = 0.36 * Hu, bs0 = rpx * 1.22 + 14, big = bs0 > maxBs, bs = Math.min(bs0, maxBs) * (1 + (1 - outCubic(k)) * 0.8), bx = big ? cx : px0, by = big ? cy : py0;
        brackets(g, bx - bs, by - bs, bs * 2, bs * 2, Math.min(26, bs * 0.4), col(0.85 * k), 1.6);
        text(g, `TGT ${caps(c.name)}`, bx - bs, by - bs - 8, { size: 11, mono: true, weight: 600, spacing: 0.1, color: col(0.9 * k), halo: 0.8 });
        text(g, `RNG ${altText(tg.dist * (c.radiusKm || 1))} km`, bx + bs, by + bs + 17, { size: 11, mono: true, weight: 600, align: 'right', spacing: 0.1, color: col(0.85 * k), halo: 0.8 });
      }
    }

    // ---- the orbit scope: local solar time against height
    if (c.globe && isNum(tel.lon) && P.sun && L.wide !== undefined) {
      const k = rv(3.2, 4.4), r = wide ? 66 : 54, sx = Wu - M - r - (wide ? 12 : 4), sy = Hu - M - r - (wide ? 46 : 70), rp = r * 0.26;
      g.fillStyle = rgba([2, 6, 12], 0.5 * k); g.beginPath(); g.arc(sx, sy, r + 6, 0, TAU); g.fill();
      g.strokeStyle = col(0.7 * k); g.lineWidth = 1.4; g.beginPath(); g.arc(sx, sy, r, 0, TAU); g.stroke();
      g.strokeStyle = col(0.22 * k); g.lineWidth = 1; g.beginPath(); g.arc(sx, sy, (r + rp) / 2, 0, TAU); g.stroke();
      g.beginPath();
      for (let i = 0; i < 24; i++) { const an = (i * TAU) / 24, len = i % 6 === 0 ? 8 : 4; g.moveTo(sx + Math.cos(an) * r, sy + Math.sin(an) * r); g.lineTo(sx + Math.cos(an) * (r + len), sy + Math.sin(an) * (r + len)); }
      g.strokeStyle = col(0.55 * k); g.stroke();
      g.fillStyle = col(0.12 * k); g.strokeStyle = col(0.85 * k); g.beginPath(); g.arc(sx, sy, rp, 0, TAU); g.fill(); g.stroke();
      const radial = (a2) => rp + 4 + (r - rp - 9) * clamp(Math.log10(1 + a2 / (c.radiusKm || 6371)) / Math.log10(21), 0, 1);
      const ang = (lon) => ((lon - P.sun.lon) * DEG) - Math.PI / 2 * 0;   // the sun is at the right, 0 degrees
      const trail = (P.track || []).slice(-60);
      if (trail.length > 1) {
        g.beginPath();
        trail.forEach((s, i) => { const an = ang(s.lon), rr = radial(s.alt ?? tel.altitude ?? 0); const px1 = sx + Math.cos(an) * rr, py1 = sy - Math.sin(an) * rr; if (i && Math.abs(s.lon - trail[i - 1].lon) > 180) g.moveTo(px1, py1); else i ? g.lineTo(px1, py1) : g.moveTo(px1, py1); });
        g.strokeStyle = col(0.45 * k); g.lineWidth = 1.3; g.stroke();
      }
      const an = ang(tel.lon), rr = radial(tel.altitude ?? 0), dx = sx + Math.cos(an) * rr, dy = sy - Math.sin(an) * rr;
      g.fillStyle = hot(k); g.shadowColor = col(0.9); g.shadowBlur = 6 * L.S; g.beginPath(); g.arc(dx, dy, 3.6, 0, TAU); g.fill(); g.shadowBlur = 0;
      SUN(g, sx + r + 15, sy, 8, col(0.9 * k));
      const lst = (((12 + (tel.lon - P.sun.lon) / 15) % 24) + 24) % 24;
      plate(g, sx - 52, sy - r - 29, 104, 20, 0.5 * k); plate(g, sx - 46, sy + r + 8, 92, 20, 0.5 * k);
      T('ORBIT SCOPE', sx, sy - r - 15, { size: 10.5, align: 'center', spacing: 0.18, color: dim(k), blur: 3 });
      T(`LST ${String(Math.floor(lst)).padStart(2, '0')}:${String(Math.floor((lst % 1) * 60)).padStart(2, '0')}`, sx, sy + r + 22, { size: 11, align: 'center', color: col(0.9 * k), blur: 4 });
    }

    // ---- corners: the world, the clock, the position, the phase
    {
      const k = rv(2.0, 3.0);
      plate(g, M - 12, M - 8, Math.max(210, measure(g, c.name, `700 17px ${MONO}`) + 40), 74, 0.42 * k); plate(g, Wu - M - 150, M - 8, 162, 34, 0.42 * k);
      T(c.name, M, M + 16, { size: 17, spacing: 0.04, color: hot(k) });
      text(g, c.subtitle, M, M + 36, { size: 11, mono: true, weight: 600, spacing: 0.16, color: dim(0.95 * k), halo: 0.8 });
      text(g, c.seed, M, M + 53, { size: 10, mono: true, spacing: 0.14, color: dim(0.7 * k), halo: 0.8 });
      const rec = P.recording ? '● REC  ' : '';
      T(`${rec}T+ ${P.clockText || '00:12'}`, Wu - M, M + 16, { size: 15, align: 'right', color: col(k), blur: 5 });
      const kk = rv(3.0, 4.2), by = Hu - M - 6;
      const cells = (P.readouts || []).filter((x) => ['lat', 'lon', 'sun'].includes(x.id));
      let x0 = M;
      plate(g, M - 12, by - 36, cells.length * (wide ? 150 : 118) + 6, 52, 0.45 * kk);
      cells.forEach((cell, i) => {
        text(g, cell.label, x0, by - 20, { size: 10, mono: true, weight: 600, spacing: 0.18, color: dim(0.95 * kk), halo: 0.8 });
        const w = text(g, cell.text, x0, by, { size: 17, mono: true, weight: 700, color: hot(kk), halo: 1, haloColor: col(0.7), haloBlur: 5 });
        text(g, cell.unit, x0 + w + 4, by, { size: 11, mono: true, color: dim(0.95 * kk), halo: 0.8 });
        x0 += wide ? 150 : 118;
      });
      if (P.caption && (P.caption.text || P.caption.prev)) {
        const cap = P.caption, ck = clamp(cap.k, 0, 1);
        const capY = Wu < 1150 ? by - 38 : Hu - M - 2;
        const one = (s, a) => { if (!s || a < 0.01) return; const w = measure(g, `[ ${caps(s)} ]`, `700 14px ${MONO}`); T(`[ ${caps(s)} ]`, cx, capY, { size: 14, align: 'center', spacing: 0.3, color: hot(a * kk), blur: 6 }); void w; };
        one(cap.prev, 1 - ck); one(cap.text, ck);
      }
    }

    // ---- warnings: a banner that flashes when the camera comes down through a height
    if (P.warn) {
      const w = P.warn, age = w.age, k = smooth(age / 0.25) * (1 - smooth((age - 3.0) / 0.6)), on = 0.55 + 0.45 * square(age * 2.6);
      const alarm = w.kind === 'alarm' || w.kind === 'warning', C = alarm ? ALARM : A;
      const bw = wide ? 430 : Math.min(Wu - 2 * M, 360), by = cy + (wide ? 282 : 250), bh = 54;
      g.fillStyle = rgba([6, 2, 2], 0.62 * k); g.fillRect(cx - bw / 2, by, bw, bh);
      g.strokeStyle = rgba(C, 0.95 * k * on); g.lineWidth = 2;
      g.beginPath(); g.rect(cx - bw / 2, by, bw, bh); glowStroke(g, L, rgba(C, 0.95 * k * on), 2, 8);
      text(g, w.text, cx, by + 26, { size: wide ? 21 : 17, mono: true, weight: 800, align: 'center', spacing: 0.14, color: rgba(C === ALARM ? [255, 214, 200] : HOT, k * on), halo: 1, haloColor: rgba(C, 0.9), haloBlur: 9 });
      text(g, w.sub, cx, by + 44, { size: 10.5, mono: true, weight: 600, align: 'center', spacing: 0.2, color: rgba(C, 0.9 * k), halo: 0.8 });
      for (const sg of [-1, 1]) { g.fillStyle = rgba(C, 0.9 * k * on); g.beginPath(); g.moveTo(cx + sg * (bw / 2 + 8), by + bh / 2); g.lineTo(cx + sg * (bw / 2 + 22), by + bh / 2 - 9); g.lineTo(cx + sg * (bw / 2 + 22), by + bh / 2 + 9); g.closePath(); g.fill(); }
    }

    // ---- the screen: scanlines through what is drawn, a faint flicker
    scanlines(g, 0, 0, Wu, Hu, 0.2, 4);
  }

  function cockpitTitle(g, L, P) {
    const t = P.t, c = P.content, a = K.timeline.titleAlpha(t);
    if (a < 0.003) return;
    const pal = warm(P.accent) ? CYAN : AMBER, A = pal.main, D = pal.dim, HOT = pal.hot, { Wu, Hu } = L, wide = L.wide;
    const k = span(t, 1.8, 2.8), w = wide ? 520 : Math.min(Wu - 56, 480), h = 168, x = wide ? 70 : 28, y = Hu * (wide ? 0.74 : 0.8) - h / 2 - (1 - outCubic(k)) * 0;
    const col = (q) => rgba(A, q * a), T = (s, xx, yy, o) => glowText(g, s, xx, yy, { mono: true, weight: 600, color: col(1), glow: rgba(A, 0.9 * a), blur: 6, ...o });
    scrim(g, 0, 0, w + x + 260, 0, [0, y - 60, w + x + 260, h + 120], SRC.dark, 0.5 * a);
    g.fillStyle = rgba([0, 6, 12], 0.5 * a); g.fillRect(x, y, w * outCubic(k), h);
    brackets(g, x - 8 + (1 - outCubic(k)) * 16, y - 8 + (1 - outCubic(k)) * 16, w + 16 - (1 - outCubic(k)) * 32, h + 16 - (1 - outCubic(k)) * 32, 22, col(0.95), 1.8);
    const kt = span(t, 2.3, 3.3);
    T('TARGET DESIGNATION', x + 16, y + 26, { size: 11, spacing: 0.24, color: rgba(D, a * kt), glow: rgba(D, 0.8 * a), blur: 3 });
    T(caps(c.name), x + 16, y + 68, { size: wide ? 34 : 28, weight: 700, spacing: 0.04, color: rgba(HOT, a * kt) });
    T(c.subtitle, x + 16, y + 94, { size: 13, spacing: 0.2, color: col(0.95 * kt) });
    const facts = c.rows.filter((r) => ['radius', 'mass', 'gravity', 'day'].includes(r.key)).slice(0, 4);
    facts.forEach((r, i) => {
      const xx = x + 16 + i * (w - 24) / Math.max(1, facts.length), kk = span(t, 3.0 + i * 0.2, 3.8 + i * 0.2);
      text(g, r.label, xx, y + 124, { size: 9.5, mono: true, weight: 600, spacing: 0.14, color: rgba(D, a * kk), halo: 0.8 });
      text(g, `${r.text} ${r.unit}`.trim(), xx, y + 144, { size: 13.5, mono: true, weight: 700, color: rgba(HOT, a * kk), halo: 0.8 });
    });
    const sweep = (t - 2.2) / 2.2;
    if (sweep > 0 && sweep < 1) { const yy = y + h * outCubic(sweep); g.strokeStyle = col(0.5 * (1 - sweep)); g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke(); }
    scanlines(g, x - 12, y - 12, w + 24, h + 24, 0.2, 4);
  }

  // ============================================================================================================== mission
  // A broadcast overlay, the kind a launch webcast draws: a big T+ clock, the phase in a coloured tab (the shot's name), four
  // large readouts, a ground-track strip with the day/night line, a lower third with the world's name, a LIVE (or REC) dot.
  // Flat and clean: white type and hairlines on dark glass, one colour (the world's) for the tab and the track's head.
  const WHITE = [244, 248, 253], LIVE = [255, 66, 58], SUNC = [255, 226, 150];
  const mapXY = (lat, lon, x, y, w, h) => [x + ((lon + 180) / 360) * w, y + ((90 - lat) / 180) * h];

  /** the ground-track strip: an equirectangular map with the night side, the track so far and the point below the camera */
  function trackStrip(g, L, P, x, y, w, h, k) {
    const A = P.accent, tel = P.tel || {};
    g.fillStyle = rgba([4, 9, 17], 0.66 * k); g.fillRect(x, y, w, h);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = rgba([70, 104, 148], 0.3 * k); g.fillRect(x, y, w, h);
    if (P.sun) { // night: south of the terminator when the north pole is in daylight, else north of it
      const s = P.sun.obj, pts = [];
      for (let lon = -180; lon <= 180; lon += 4) pts.push(mapXY(K.terminatorLat(s, lon), lon, x, y, w, h));
      pts.push(s[1] > 0 ? [x + w, y + h] : [x + w, y], s[1] > 0 ? [x, y + h] : [x, y]);
      poly(g, pts, true); g.fillStyle = rgba([0, 3, 9], 0.66 * k); g.fill();
      poly(g, pts.slice(0, -2), false); g.strokeStyle = rgba(WHITE, 0.4 * k); g.lineWidth = 1; g.stroke();
      const [sx, sy] = mapXY(P.sun.lat, P.sun.lon, x, y, w, h);
      SUN(g, sx, sy, 7, rgba(SUNC, 0.95 * k), 1.3);
    }
    g.beginPath();
    for (let lon = -150; lon <= 150; lon += 30) { const [gx] = mapXY(0, lon, x, y, w, h); g.moveTo(gx, y); g.lineTo(gx, y + h); }
    for (let lat = -60; lat <= 60; lat += 30) { const [, gy] = mapXY(lat, 0, x, y, w, h); g.moveTo(x, gy); g.lineTo(x + w, gy); }
    g.strokeStyle = rgba(WHITE, 0.13 * k); g.lineWidth = 1; g.stroke();
    const tr = P.track || [];
    if (tr.length > 1) {
      for (let i = 1; i < tr.length; i++) {
        if (Math.abs(tr[i].lon - tr[i - 1].lon) > 180) continue;
        const a = mapXY(tr[i - 1].lat, tr[i - 1].lon, x, y, w, h), b = mapXY(tr[i].lat, tr[i].lon, x, y, w, h);
        g.strokeStyle = rgba(WHITE, (0.25 + 0.7 * (i / tr.length)) * k); g.lineWidth = 1.6; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
      }
    }
    if (isNum(tel.lat) && isNum(tel.lon)) {
      const [px, py] = mapXY(tel.lat, tel.lon, x, y, w, h), beat = (Math.sin(P.t * 4) + 1) / 2;
      g.strokeStyle = rgba(A, (0.7 - 0.4 * beat) * k); g.lineWidth = 1.2; g.beginPath(); g.arc(px, py, 6 + 4 * beat, 0, TAU); g.stroke();
      g.fillStyle = rgba(tint(A, 0.5), k); g.beginPath(); g.arc(px, py, 3.6, 0, TAU); g.fill();
    }
    g.restore();
    g.strokeStyle = rgba(WHITE, 0.55 * k); g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    text(g, 'GROUND TRACK', x + 8, y + 16, { size: 10, weight: 700, spacing: 0.2, color: rgba(WHITE, 0.85 * k) });
  }

  function missionFull(g, L, P) {
    const { Wu, Hu } = L, c = P.content, t = P.t, tel = P.tel || {}, wide = L.wide, A = P.accent, M = wide ? 56 : 36;
    const rv = (a, b) => span(t, a, b), W = (a) => rgba(WHITE, a);
    // the band (and the lower third) are laid out for a wide picture: in a narrower one they are drawn smaller, not on top of each other
    const bs = wide ? clamp((Wu - 2 * M) / 1500, 0.56, 1) : 1;
    const band = (Wu, Hu, M) => {
      const bandH = wide ? 170 : 330, y0 = Hu - bandH, kb = outCubic(rv(1.7, 2.7));
      // the band slides up from the bottom edge
      g.save(); g.translate(0, (1 - kb) * bandH);
      scrim(g, 0, y0 - 70, 0, y0 + 8, [0, y0 - 70, Wu, 78], SRC.dark, 0.0);
      g.fillStyle = rgba([4, 8, 15], 0.72); g.fillRect(0, y0, Wu, bandH);
      const lineW = Wu * outCubic(rv(2.0, 3.2));
      g.fillStyle = W(0.9); g.fillRect(0, y0, lineW, 1.6);
      // the clock
      const kc = rv(2.3, 3.2), clk = hms(t);
      text(g, 'MISSION ELAPSED TIME', M, y0 + 30, { size: 11, weight: 700, spacing: 0.2, color: W(0.62 * kc) });
      text(g, 'T+', M, y0 + (wide ? 98 : 94), { size: 30, weight: 700, color: W(0.55 * kc) });
      text(g, clk, M + 56, y0 + (wide ? 98 : 94), { size: wide ? 64 : 58, mono: true, weight: 600, color: W(kc), halo: 0.9 });
      text(g, `ORBITAL SURVEY · ${caps(c.name)}`, M, y0 + (wide ? 132 : 128), { size: 12, weight: 600, spacing: 0.16, color: W(0.62 * kc) });
      // four readouts
      const alt = tel.altitude ?? tel.range;
      const cells = [];
      if (isNum(alt)) cells.push([c.globe ? 'ALTITUDE' : 'RANGE', altText(alt), 'km']);
      if (isNum(tel.velocity)) cells.push(['VELOCITY', tel.velocity >= 100 ? fixed(tel.velocity, 0) : fixed(tel.velocity, 2), 'km/s']);
      if (isNum(tel.lat)) cells.push(['LATITUDE', Math.abs(tel.lat).toFixed(1).padStart(4, '0') + '°', tel.lat < 0 ? 'S' : 'N']);
      if (isNum(tel.lon)) cells.push(['LONGITUDE', Math.abs(tel.lon).toFixed(1).padStart(5, '0') + '°', tel.lon < 0 ? 'W' : 'E']);
      for (const r of c.rows) { if (cells.length >= 4) break; if (['radius', 'mass', 'gravity', 'day'].includes(r.key)) cells.push([r.label, r.text, r.unit]); }
      const strip = c.globe && !!P.sun && wide, stripW = 296, stripH = 148;
      const gx0 = wide ? M + 400 : M, gw = wide ? Math.min(250, (Wu - M * 2 - 400 - (strip ? stripW + 30 : 0)) / 4) : (Wu - 2 * M) / 2;
      cells.slice(0, 4).forEach((cell, i) => {
        const k = rv(2.6 + i * 0.16, 3.5 + i * 0.16);
        const col = wide ? i : i % 2, row = wide ? 0 : Math.floor(i / 2);
        const x = gx0 + col * gw, yb = wide ? y0 + 100 : y0 + 196 + row * 78;
        if (wide && i > 0) { g.fillStyle = W(0.16 * k); g.fillRect(x - 18, y0 + 26, 1, 112); }
        text(g, cell[0], x, yb - (wide ? 62 : 46), { size: 11, weight: 700, spacing: 0.2, color: W(0.62 * k) });
        const vw = text(g, cell[1], x, yb, { size: wide ? 40 : 34, mono: true, weight: 600, color: W(k), halo: 0.9 });
        text(g, cell[2], x + vw + 7, yb, { size: 14, weight: 600, color: W(0.62 * k) });
      });
      if (strip) trackStrip(g, L, P, Wu - M - stripW, y0 + 11, stripW, stripH, rv(3.2, 4.2));
      g.restore();
      if (!wide && c.globe && P.sun) trackStrip(g, L, P, Wu - M - 280, y0 - 148, 280, 140, rv(3.2, 4.2));

    };
    g.save(); g.scale(bs, bs); band(Wu / bs, Hu / bs, M / bs); g.restore();

    // top left: LIVE (or REC) and the world; top right: the phase tab
    {
      const k = rv(1.9, 2.8), beat = 0.55 + 0.45 * Math.sin(t * 5), label = P.recording ? 'REC' : 'LIVE';
      const nameW = measure(g, c.name, `600 17px ${SANS}`);
      plate(g, M - 14, M - 6, 118 + nameW + 24, 38, 0.52 * k, W(0.2 * k), 4);
      g.fillStyle = rgba(LIVE, k * beat); g.shadowColor = rgba(LIVE, 0.9); g.shadowBlur = 8 * L.S; g.beginPath(); g.arc(M + 8, M + 13, 6, 0, TAU); g.fill(); g.shadowBlur = 0;
      text(g, label, M + 22, M + 19, { size: 17, weight: 800, spacing: 0.18, color: W(k) });
      text(g, c.name, M + 96, M + 19, { size: 17, weight: 600, color: W(0.92 * k) });
      // the phase: a coloured tab, wiped from the left when it changes
      const cap = P.caption || {}, now = cap.text ? caps(cap.text) : 'ORBITAL SURVEY', prev = cap.prev ? caps(cap.prev) : null, ck = cap.text ? clamp(cap.k, 0, 1) : 1;
      const tabH = 36, tw = (s) => measure(g, s, `800 17px ${SANS}`) + 3.4 * s.length + 44;
      const wNew = Math.max(190, tw(now)), wOld = prev ? Math.max(190, tw(prev)) : wNew, wCur = mix(wOld, wNew, outCubic(ck));
      const tx = Wu - M - wCur, ty = M - 6, tk = k * (1 - 0 * ck);
      plate(g, tx - 96, ty, 90, tabH, 0.62 * tk, W(0.22 * tk), 3);
      text(g, 'PHASE', tx - 51, ty + 24, { size: 11.5, weight: 700, spacing: 0.22, align: 'center', color: W(0.75 * tk) });
      g.fillStyle = rgba(tint(A, 0.12), 0.97 * tk); g.fillRect(tx, ty, wCur, tabH);
      g.save(); g.beginPath(); g.rect(tx, ty, wCur, tabH); g.clip();
      const one = (s, a, dx) => text(g, s, tx + 22 + dx, ty + 25, { size: 17, weight: 800, spacing: 0.2, color: rgba([6, 12, 22], a * tk), halo: 0 });
      if (prev && ck < 1) one(prev, 1 - ck, -30 * outCubic(ck));
      one(now, ck, 30 * (1 - outCubic(ck)));
      g.restore();
    }

    const third = (Wu, Hu, M) => {
      const bandH = wide ? 170 : 330, y0 = Hu - bandH;
      // the lower third: the world's name, for a few seconds
      {
        const a = span(t, 2.1, 3.1) * (1 - span(t, 9.2, 10.2)), k = outCubic(span(t, 2.1, 3.3));
        if (a > 0.003) {
          const x = M, yb = y0 - 36 - (wide ? 8 : 0), size = clamp(Math.floor(((wide ? Math.min(900, Wu - 2 * M - 300) : Wu - 2 * M - 40)) / Math.max(8, c.name.length) * 1.9), 30, wide ? 60 : 44);
          g.save(); g.beginPath(); g.rect(x - 4, yb - 160, (Wu - 2 * M) * k, 190); g.clip();
          scrim(g, 0, 0, Wu * 0.7, 0, [0, yb - 150, Wu * 0.7, 190], SRC.dark, 0.38 * a);
          g.fillStyle = rgba(A, a); g.fillRect(x, yb - 108, 6, 112);
          text(g, c.name, x + 24, yb - 54, { size, weight: 700, color: W(a), halo: 1 });
          text(g, c.subtitle, x + 26, yb - 22, { size: 17, weight: 600, spacing: 0.22, color: W(0.92 * a) });
          const bits = [c.seed, ...c.rows.filter((r) => ['radius', 'gravity'].includes(r.key)).map((r) => `${r.label} ${r.text} ${r.unit}`.toUpperCase())];
          text(g, bits.join('   ·   '), x + 26, yb + 2, { size: 12.5, mono: true, weight: 600, spacing: 0.08, color: W(0.66 * a) });
          g.restore();
        }
      }
    };
    g.save(); g.scale(bs, bs); third(Wu / bs, Hu / bs, M / bs); g.restore();
  }

  function missionTitle(g, L, P) {
    const t = P.t, c = P.content, a = K.timeline.titleAlpha(t);
    if (a < 0.003) return;
    const { Wu, Hu } = L, wide = L.wide, A = P.accent, M = wide ? 56 : 36, W = (q) => rgba(WHITE, q * a);
    const k = outCubic(span(t, 1.8, 2.9)), kOut = span(t, 7.2, 8.2), x = M, yb = Hu * (wide ? 0.8 : 0.84);
    const size = clamp(Math.floor(((wide ? 900 : Wu - 2 * M - 40)) / Math.max(8, c.name.length) * 1.9), 32, wide ? 66 : 46);
    g.save(); g.beginPath(); g.rect(x - 8, yb - 190, (Wu - 2 * M) * k + 8, 260); g.clip();
    scrim(g, 0, 0, Wu * 0.75, 0, [0, yb - 170, Wu * 0.75, 250], SRC.dark, 0.5 * a);
    g.fillStyle = rgba(A, a); g.fillRect(x, yb - 120, 6, 124);
    text(g, 'ORBITAL SURVEY', x + 24, yb - 100, { size: 12, weight: 800, spacing: 0.3, color: rgba(tint(A, 0.2), a) });
    text(g, c.name, x + 24, yb - 40, { size, weight: 700, color: W(1), halo: 1 });
    text(g, c.subtitle, x + 26, yb - 4, { size: 18, weight: 600, spacing: 0.22, color: W(0.92) });
    if (c.description) text(g, c.description.length > 96 ? `${c.description.slice(0, 93).replace(/\s+\S*$/, '')}…` : c.description, x + 26, yb + 28, { size: 15, color: W(0.7) });
    g.restore();
    void kOut;
    const beat = 0.55 + 0.45 * Math.sin(t * 5);
    plate(g, M - 14, M - 6, 100, 38, 0.52 * a, W(0.2), 4);
    g.fillStyle = rgba(LIVE, a * beat); g.beginPath(); g.arc(M + 8, M + 13, 6, 0, TAU); g.fill();
    text(g, P.recording ? 'REC' : 'LIVE', M + 22, M + 19, { size: 17, weight: 800, spacing: 0.18, color: W(1) });
  }

  // ============================================================================================================ terminal
  // A 1979 ship's computer: one phosphor (green; amber for warm worlds), monospace, scanlines, bloom, a little flicker, the survey
  // typed out as a teletype would with a jitter on each line as it lands, ASCII bars, and a wireframe globe with a lat/long grid,
  // the terminator and the point below the camera.
  const GREEN = [118, 255, 160], PHOS_AMBER = [255, 184, 78];
  const unsub = (s) => String(s).replace(/[₀-₉]/g, (d) => '₀₁₂₃₄₅₆₇₈₉'.indexOf(d));
  const U = (s) => String(s).toUpperCase();
  const dotted = (label, value, w = 16) => `> ${label.padEnd(w, '.')} ${value}`;
  const bar = (pct, n = 12) => `[${'#'.repeat(Math.round((clamp(pct, 0, 100) / 100) * n)).padEnd(n, '-')}]`;
  const wrapText = (s, n, indent) => { const out = []; let cur = ''; for (const w of s.split(' ')) { if ((cur + ' ' + w).trim().length > n && cur) { out.push(cur); cur = indent + w; } else cur = (cur + ' ' + w).trim(); } if (cur) out.push(cur); return out; };
  const termLines = (c) => {
    const L = [{ t: 'SURVEY TERMINAL 04  //  ORBITAL INTERFACE', hot: 1 }, { t: '='.repeat(44), dim: 1 }];
    L.push({ t: dotted('TARGET', U(c.name)), hot: 1 }, { t: dotted('CLASS', `${U(c.type)}${c.sizeClass ? ' / ' + U(c.sizeClass) : ''}`) }, { t: dotted('CATALOGUE', c.seed.replace('SEED ', 'S-')) }, { t: '>' });
    for (const r of c.rows) L.push({ t: dotted(U(r.label), `${U(r.text)}${r.unit ? ' ' + U(r.unit) : ''}`) });
    L.push({ t: '>' });
    if (c.temperature && c.temperature.min !== null && c.temperature.max !== null) L.push({ t: dotted('TEMP RANGE', `${Math.round(c.temperature.min)} / ${Math.round(c.temperature.max)} C`) });
    if (c.atmosphere.length) L.push({ t: `> ATMOS  ${c.atmosphere.slice(0, 3).map((x) => `${unsub(x.formula)} ${x.text.replace('%', '')}`).join('  ')}` });
    else L.push({ t: '> ATMOS  NONE DETECTED' });
    if (c.habitability) L.push({ t: `> HAB    ${bar(c.habitability.score)} ${c.habitability.score} ${c.habitability.rating}`, hot: 1 });
    if (c.hazards.length) for (const w of wrapText(`> HAZARD  ${c.hazards.map(U).join(', ')}`, 44, '>          ')) L.push({ t: w });
    if (c.resources.length) for (const w of wrapText(`> RESRC   ${c.resources.map((r) => U(r.name)).join(', ')}`, 44, '>          ')) L.push({ t: w });
    L.push({ t: '> _', cursor: 1 });
    return L;
  };
  const TYPE_FROM = 2.0, CPS = 95;
  const termTimes = (lines) => { let at = 0; return lines.map((l) => { const start = at; at += l.t.length + 3; return start; }); };
  const termSettled = (c) => { const l = termLines(c); return TYPE_FROM + l.reduce((a, x) => a + x.t.length + 3, 0) / CPS + 1.4; };

  /** a wireframe globe: dots on a 10 degree grid that follow the sun, a 30 degree grid, the terminator, the sub-solar point and the track */
  function wireGlobe(g, L, P, cx, cy, r, k, col) {
    const tel = P.tel || {}, c = P.content, has = isNum(tel.lat) && isNum(tel.lon);
    const lat0 = has ? tel.lat : 18, lon0 = has ? tel.lon : P.t * 7;
    const sl = Math.sin(lat0 * DEG), cl = Math.cos(lat0 * DEG);
    const proj = (lat, lon) => { const la = lat * DEG, d = (lon - lon0) * DEG, ca = Math.cos(la); return [cx + ca * Math.sin(d) * r, cy - (cl * Math.sin(la) - sl * ca * Math.cos(d)) * r, sl * Math.sin(la) + cl * ca * Math.cos(d)]; };
    const sun = P.sun ? P.sun.obj : [0.6, 0.3, 0.74];
    g.fillStyle = rgba([0, 10, 5], 0.55 * k); g.beginPath(); g.arc(cx, cy, r + 8, 0, TAU); g.fill();
    // dots: bright on the day side, dim at night
    const buckets = [[], [], [], []];
    for (let lat = -80; lat <= 80; lat += 10) for (let lon = -180; lon < 180; lon += 10) {
      const [x, y, z] = proj(lat, lon); if (z <= 0.02) continue;
      const la = lat * DEG, lo = lon * DEG, lit = Math.cos(la) * Math.cos(lo) * sun[0] + Math.sin(la) * sun[1] - Math.cos(la) * Math.sin(lo) * sun[2];
      buckets[lit > 0.12 ? 3 : lit > 0.02 ? 2 : lit > -0.08 ? 1 : 0].push(x, y);
    }
    buckets.forEach((b, i) => { g.fillStyle = rgba(col, [0.2, 0.4, 0.7, 0.95][i] * k); for (let j = 0; j < b.length; j += 2) g.fillRect(b[j] - 0.9, b[j + 1] - 0.9, 1.8, 1.8); });
    // the grid
    g.strokeStyle = rgba(col, 0.32 * k); g.lineWidth = 1; g.beginPath();
    for (let lon = -180; lon < 180; lon += 30) { let pen = false; for (let lat = -90; lat <= 90; lat += 6) { const [x, y, z] = proj(lat, lon); if (z <= 0) { pen = false; continue; } if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; } }
    for (let lat = -60; lat <= 60; lat += 30) { let pen = false; for (let lon = -180; lon <= 180; lon += 6) { const [x, y, z] = proj(lat, lon); if (z <= 0) { pen = false; continue; } if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; } }
    g.stroke();
    g.strokeStyle = rgba(col, 0.8 * k); g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
    // the terminator: a great circle perpendicular to the sun
    { const a = K.vnorm(K.vcross(sun, Math.abs(sun[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), b = K.vcross(sun, a); let pen = false; g.beginPath();
      for (let i = 0; i <= 120; i++) { const th = (i / 120) * TAU, p = [0, 1, 2].map((q) => a[q] * Math.cos(th) + b[q] * Math.sin(th)); const [x, y, z] = proj(Math.asin(clamp(p[1], -1, 1)) / DEG, Math.atan2(-p[2], p[0]) / DEG); if (z <= 0) { pen = false; continue; } if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; }
      g.strokeStyle = rgba(tint(col, 0.35), 0.95 * k); g.lineWidth = 1.6; g.shadowColor = rgba(col, 0.9); g.shadowBlur = 5 * L.S; g.stroke(); g.shadowBlur = 0; }
    if (P.sun) { const [x, y, z] = proj(P.sun.lat, P.sun.lon); if (z > 0) SUN(g, x, y, 8, rgba(tint(col, 0.5), k), 1.2); }
    // the track and the point below the camera
    const tr = (P.track || []).slice(-80);
    if (tr.length > 1) { let pen = false; g.beginPath(); tr.forEach((q) => { const [x, y, z] = proj(q.lat, q.lon); if (z <= 0) { pen = false; return; } if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; }); g.strokeStyle = rgba(tint(col, 0.5), 0.85 * k); g.lineWidth = 1.4; g.stroke(); }
    if (has) { g.strokeStyle = rgba(tint(col, 0.6), k); g.lineWidth = 1.6; g.beginPath(); g.arc(cx, cy, 7, 0, TAU); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(cx + dx * 11, cy + dy * 11); g.lineTo(cx + dx * 19, cy + dy * 19); } g.stroke(); }
  }

  function terminalFull(g, L, P) {
    const { Wu, Hu } = L, c = P.content, t = P.t, tel = P.tel || {}, wide = L.wide, M = wide ? 44 : 26;
    const col = warm(P.accent) ? PHOS_AMBER : GREEN, hotc = tint(col, 0.42);
    const lines = termLines(c), starts = termTimes(lines), typed = (t - TYPE_FROM) * CPS;
    const fl = 0.93 + 0.07 * hash(Math.floor(t * 24), 3) - (hash(Math.floor(t * 0.9), 5) > 0.93 && (t * 0.9) % 1 < 0.13 ? 0.18 : 0);
    const pw = wide ? 530 : Wu - 2 * M, lh = wide ? 21.5 : 19.5, fs = wide ? 15 : 13.5, pad = 22, headH = 0;
    const maxLines = Math.floor((Hu - 2 * M - 84 - 40) / lh), shown = lines.slice(0, maxLines), ph = shown.length * lh + pad * 2 + headH;
    const kp = outCubic(span(t, 1.5, 2.3));
    // the screen
    g.fillStyle = rgba([0, 12, 6], 0.74 * kp); g.fillRect(M, M, pw, ph * kp);
    g.strokeStyle = rgba(col, 0.62 * kp); g.lineWidth = 1.5; g.strokeRect(M + 0.5, M + 0.5, pw - 1, ph * kp - 1);
    brackets(g, M - 6, M - 6, pw + 12, ph * kp + 12, 14, rgba(col, 0.9 * kp), 1.6);
    g.save(); g.beginPath(); g.rect(M, M, pw, ph); g.clip();
    shown.forEach((ln, i) => {
      const n = typed - starts[i], len = ln.t.length;
      if (n <= 0) return;
      const done = n >= len, sh = ln.t.slice(0, Math.floor(Math.min(n, len)));
      const age = done ? (n - len) / CPS : 0, jit = !wide && 0 || (age < 0.22 ? (hash(Math.floor(t * 40), i) - 0.5) * 4 * (1 - age / 0.22) : 0);
      const a = (ln.hot ? 1 : ln.dim ? 0.5 : 0.82) * fl, y = M + pad + (i + 0.75) * lh;
      text(g, sh, M + pad + jit, y, { size: fs, mono: true, weight: ln.hot ? 700 : 500, color: rgba(ln.hot ? hotc : col, a), halo: 1, haloColor: rgba(col, 0.85), haloBlur: 6 });
      if (!done || (ln.cursor && Math.floor(t * 2) % 2 === 0)) { const w = measure(g, sh, `500 ${fs}px ${MONO}`); g.fillStyle = rgba(hotc, 0.95 * fl); g.fillRect(M + pad + jit + w + 2, y - fs * 0.82, fs * 0.58, fs); }
    });
    g.restore();
    scanlines(g, M - 8, M - 8, pw + 16, ph * kp + 16, 0.28, 3);

    // the globe and its readouts
    {
      const r = wide ? clamp(Math.min(150, (Wu - 2 * M - pw - 36) / 2 - 8), 0, 150) : 100, k = outCubic(span(t, 2.6, 3.8)), gx = Wu - M - r - 16, gy = M + r + 24;
      if ((wide && r >= 56) || Hu > 1500) {
        const gyy = wide ? gy : Hu - 260;
        wireGlobe(g, L, P, gx, gyy, r, k * fl, col);
        const ty = gyy + r + 34, alt = tel.altitude ?? tel.range;
        const rows = [];
        if (isNum(alt)) rows.push([c.globe ? 'ALT' : 'RNG', `${altText(alt)} KM`]);
        if (isNum(tel.velocity)) rows.push(['VEL', `${tel.velocity >= 100 ? fixed(tel.velocity, 0) : fixed(tel.velocity, 2)} KM/S`]);
        if (isNum(tel.sun)) rows.push(['SUN', `${signed(tel.sun, 0)} DEG`]);
        if (isNum(tel.lat)) rows.push(['SUBPT', `${Math.abs(tel.lat).toFixed(1)} ${tel.lat < 0 ? 'S' : 'N'}  ${Math.abs(tel.lon).toFixed(1)} ${tel.lon < 0 ? 'W' : 'E'}`]);
        const kk = outCubic(span(t, 3.6, 4.6));
        g.fillStyle = rgba([0, 12, 6], 0.7 * kk); g.fillRect(gx - r - 10, ty - 22, 2 * r + 20, rows.length * 22 + 20);
        g.strokeStyle = rgba(col, 0.5 * kk); g.lineWidth = 1.2; g.strokeRect(gx - r - 9.5, ty - 21.5, 2 * r + 19, rows.length * 22 + 19);
        rows.forEach((rw, i) => { text(g, rw[0], gx - r, ty + i * 22, { size: 13, mono: true, weight: 600, color: rgba(col, 0.62 * kk * fl), halo: 1, haloColor: rgba(col, 0.7), haloBlur: 4 }); text(g, rw[1], gx + r, ty + i * 22, { size: 13.5, mono: true, weight: 700, align: 'right', color: rgba(hotc, kk * fl), halo: 1, haloColor: rgba(col, 0.8), haloBlur: 5 }); });
        scanlines(g, gx - r - 14, gyy - r - 14, 2 * r + 28, 2 * r + 28 + 30 + rows.length * 22 + 36, 0.28, 3);
      }
    }

    // the status line and the caption
    {
      const k = rv0(t, 3.2, 4.2), y = Hu - M - 4, cap = P.caption, txt = `> T+ ${hms(t)}   ${P.readouts.filter((x) => x.id === 'sun').map((x) => `SUN ${x.text}`).join('')}`;
      g.fillStyle = rgba([0, 12, 6], 0.72 * k); g.fillRect(M, y - 22, wide ? 530 : Wu - 2 * M, 30);
      g.strokeStyle = rgba(col, 0.55 * k); g.lineWidth = 1.2; g.strokeRect(M + 0.5, y - 21.5, (wide ? 530 : Wu - 2 * M) - 1, 29);
      text(g, txt + (Math.floor(t * 2) % 2 === 0 ? ' _' : ''), M + 14, y - 2, { size: 13.5, mono: true, weight: 600, color: rgba(hotc, k * fl), halo: 1, haloColor: rgba(col, 0.8), haloBlur: 5 });
      if (cap && (cap.text || cap.prev)) {
        const ck = clamp(cap.k, 0, 1), one = (sx, a) => { if (!sx || a < 0.01) return; text(g, `> ${U(sx)}`, wide ? M + 544 : M + 14, wide ? y - 2 : y - 34, { size: 13.5, mono: true, weight: 700, color: rgba(hotc, a * k * fl), halo: 1, haloColor: rgba(col, 0.85), haloBlur: 6 }); };
        one(cap.prev, 1 - ck); one(cap.text, ck);
      }
      scanlines(g, M - 4, y - 26, (wide ? 530 : Wu - 2 * M) + 8, 38, 0.28, 3);
    }
  }
  const rv0 = (t, a, b) => span(t, a, b);

  function terminalTitle(g, L, P) {
    const t = P.t, c = P.content, a = K.timeline.titleAlpha(t);
    if (a < 0.003) return;
    const { Wu, Hu } = L, wide = L.wide, col = warm(P.accent) ? PHOS_AMBER : GREEN, hotc = tint(col, 0.42), M = wide ? 60 : 30;
    const lines = [{ t: '> SURVEY TARGET ACQUIRED', hot: 1 }, { t: `> ${U(c.name)}`, hot: 1, big: 1 }, { t: `> ${U(c.type)}${c.sizeClass ? ' / ' + U(c.sizeClass) : ''}   ${c.seed.replace('SEED ', 'S-')}` }];
    if (c.description) for (const w of wrapText(`> ${U(c.description)}`, wide ? 62 : 40, '>   ').slice(0, 2)) lines.push({ t: w, dim: 1 });
    lines.push({ t: '> _', cursor: 1 });
    const starts = termTimes(lines), typed = (t - 1.9) * 70, fs = wide ? 15 : 13.5, lh = fs * 1.55, pw = wide ? 640 : Wu - 2 * M, ph = lines.length * lh + 44 + 14;
    const x = M, y = Hu * (wide ? 0.78 : 0.82) - ph / 2, kp = outCubic(span(t, 1.7, 2.4)), fl = 0.93 + 0.07 * hash(Math.floor(t * 24), 3);
    g.fillStyle = rgba([0, 12, 6], 0.76 * a * kp); g.fillRect(x, y, pw, ph * kp);
    g.strokeStyle = rgba(col, 0.62 * a * kp); g.lineWidth = 1.5; g.strokeRect(x + 0.5, y + 0.5, pw - 1, ph * kp - 1);
    brackets(g, x - 6, y - 6, pw + 12, ph * kp + 12, 14, rgba(col, 0.9 * a * kp), 1.6);
    lines.forEach((ln, i) => {
      const n = typed - starts[i]; if (n <= 0) return;
      const done = n >= ln.t.length, sh = ln.t.slice(0, Math.floor(Math.min(n, ln.t.length))), age = done ? (n - ln.t.length) / 70 : 0, jit = age < 0.22 ? (hash(Math.floor(t * 40), i) - 0.5) * 4 * (1 - age / 0.22) : 0, yy = y + 30 + i * lh;
      text(g, sh, x + 22 + jit, yy, { size: ln.big ? fs * 1.35 : fs, mono: true, weight: ln.hot ? 700 : 500, color: rgba(ln.hot ? hotc : col, (ln.dim ? 0.6 : 0.9) * a * fl), halo: 1, haloColor: rgba(col, 0.85 * a), haloBlur: 6 });
      if (!done || (ln.cursor && Math.floor(t * 2) % 2 === 0)) { const w = measure(g, sh, `500 ${ln.big ? fs * 1.35 : fs}px ${MONO}`); g.fillStyle = rgba(hotc, 0.95 * a * fl); g.fillRect(x + 22 + jit + w + 2, yy - fs * 0.82, fs * 0.58, fs); }
    });
    scanlines(g, x - 8, y - 8, pw + 16, ph + 16, 0.28, 3);
  }

  // ============================================================================================================== hologram
  // Translucent teal glass: chamfered panels with double outlines that float and drift against each other, concentric gauge rings
  // around a schematic planet (habitability, atmosphere, temperature) with leader lines to the numbers, a floor of depth lines,
  // light that sweeps through each surface, and a flicker as a panel switches on.
  const HC = [92, 228, 255], HT = [68, 255, 212], HHOT = [222, 255, 255];
  const mixc = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
  const arcp = (g, cx, cy, r, a0, a1) => { g.beginPath(); g.arc(cx, cy, r, a0, a1); };
  const rad = (d) => d * DEG;

  /** a floating panel: glass fill, double outline with cut corners, a sweep of light. Draws content with the drift applied. */
  function holoPanel(g, L, P, x, y, w, h, k, ph, color, content) {
    if (k <= 0.004) return;
    const t = P.t, dx = Math.sin(t * 0.5 + ph) * 4.5, dy = Math.cos(t * 0.41 + ph * 1.7) * 3.2, grow = outCubic(k), flick = k < 1 ? 0.5 + 0.5 * hash(Math.floor(t * 30), Math.floor(ph * 10)) : 1;
    const hh = h * grow, yy = y + (h - hh) / 2;
    g.save(); g.translate(dx, dy);
    chamfer(g, x, yy, w, hh, 20, 20);
    const gr = g.createLinearGradient(0, yy, 0, yy + hh); gr.addColorStop(0, rgba(mixc(color, [10, 70, 90], 0.3), 0.5 * flick)); gr.addColorStop(1, rgba([6, 28, 40], 0.46 * flick));
    g.fillStyle = gr; g.fill();
    chamfer(g, x, yy, w, hh, 20, 20); glowStroke(g, L, rgba(color, 0.8 * flick * k), 1.4, 7);
    chamfer(g, x + 6, yy + 6, w - 12, hh - 12, 16, 16); g.strokeStyle = rgba(color, 0.3 * flick * k); g.lineWidth = 1; g.stroke();
    g.strokeStyle = rgba(HHOT, 0.9 * flick * k); g.lineWidth = 3; g.beginPath(); g.moveTo(x + 20, yy); g.lineTo(x + 56, yy); g.moveTo(x + w, yy + hh - 20); g.lineTo(x + w, yy + hh - 56); g.stroke();
    // a band of light sweeping down
    g.save(); chamfer(g, x, yy, w, hh, 20, 20); g.clip();
    const sy = yy + (((t * 0.22 + ph * 0.3) % 1) * (hh + 80)) - 40, sg = g.createLinearGradient(0, sy - 26, 0, sy + 2); sg.addColorStop(0, rgba(color, 0)); sg.addColorStop(1, rgba(color, 0.16 * k)); g.fillStyle = sg; g.fillRect(x, sy - 26, w, 28);
    g.restore();
    if (hh > h * 0.98 && content) content(x, y, w, h, k, flick);
    g.restore();
  }
  /** a faint perspective floor: depth lines running to a vanishing point */
  function floorGrid(g, L, k, color) {
    const { Wu, Hu } = L, vx = Wu / 2, vy = Hu * 0.6;
    g.save(); g.beginPath(); g.rect(0, vy, Wu, Hu - vy); g.clip();
    g.strokeStyle = rgba(color, 0.1 * k); g.lineWidth = 1; g.beginPath();
    for (let i = -14; i <= 14; i++) { g.moveTo(vx + i * 22, vy); g.lineTo(vx + i * 190, Hu); }
    for (let j = 1; j <= 9; j++) { const yy = vy + (Hu - vy) * (j / 9) ** 1.9; g.moveTo(0, yy); g.lineTo(Wu, yy); }
    g.stroke(); g.restore();
  }

  function holoFull(g, L, P) {
    const { Wu, Hu } = L, c = P.content, t = P.t, tel = P.tel || {}, wide = L.wide, M = wide ? 56 : 28;
    const C = mixc(HC, P.accent, 0.16), C2 = mixc(HT, P.accent, 0.1);
    const col = (q) => rgba(C, q), rv = (a, b) => span(t, a, b);
    const HT_ = (s, x, y, o) => glowText(g, s, x, y, { glow: rgba(C, 0.85), blur: 6, ...o });
    scrim(g, 0, 0, Wu * 0.42, 0, [0, 0, Wu * 0.42, Hu], [0, 10, 18], 0.3 * rv(1.4, 2.4), 0.5);
    floorGrid(g, L, rv(2.4, 4.0), C);

    // ---- identity and data
    const rows = c.rows.slice(0, clamp(Math.floor((Hu - M - 12 - 168 - 24 - 124) / 28), 3, wide ? 9 : 6)), pw = wide ? 412 : Wu - 2 * M, ph = 168 + rows.length * 28 + 24;
    holoPanel(g, L, P, M, M + 12, pw, ph, rv(1.7, 2.5), 0.3, C, (x, y, w, h, k, fl) => {
      const k1 = rv(2.4, 3.2);
      HT_(c.overline, x + 28, y + 40, { size: 11, weight: 700, spacing: 0.26, color: col(0.95 * k1 * fl), blur: 3 });
      const nsz = measure(g, c.name, `300 40px ${SANS}`) > w - 56 ? 30 : 40;
      HT_(c.name, x + 26, y + 40 + nsz + 8, { size: nsz, weight: 300, spacing: 0.01, color: rgba(HHOT, k1 * fl), blur: 9 });
      HT_(c.subtitle, x + 28, y + nsz + 78, { size: 13, weight: 600, spacing: 0.24, color: col(0.92 * k1 * fl), blur: 3 });
      g.strokeStyle = col(0.55 * k1); g.lineWidth = 1; g.beginPath(); g.moveTo(x + 28, y + nsz + 92); g.lineTo(x + 28 + (w - 56) * outCubic(k1), y + nsz + 92); g.stroke();
      g.fillStyle = col(k1); g.fillRect(x + 25, y + nsz + 89, 6, 6);
      rows.forEach((r, i) => {
        const a = outCubic(span(t, 3.0 + i * 0.16, 3.8 + i * 0.16)), yy = y + nsz + 122 + i * 28;
        if (a <= 0) return;
        g.fillStyle = col(0.9 * a); g.beginPath(); g.moveTo(x + 32, yy - 9); g.lineTo(x + 37, yy - 5.5); g.lineTo(x + 37, yy - 0.5); g.lineTo(x + 32, yy + 3); g.lineTo(x + 27, yy - 0.5); g.lineTo(x + 27, yy - 5.5); g.closePath(); g.fill();
        text(g, r.label, x + 48, yy, { size: 11.5, weight: 600, spacing: 0.16, color: col(0.78 * a), halo: 0.9 });
        const uw = r.unit ? text(g, r.unit, x + w - 28, yy, { size: 11, align: 'right', color: col(0.7 * a), halo: 0.9 }) + 6 : 0;
        text(g, r.text, x + w - 28 - uw, yy, { size: 15, mono: true, weight: 600, align: 'right', color: rgba(HHOT, 0.97 * a), halo: 1, haloColor: rgba(C, 0.7), haloBlur: 5 });
      });
    });

    // ---- the gauge cluster around a schematic planet
    {
      const k = rv(2.4, 3.4), sc = wide ? clamp((Hu - 2 * M - 110) / 472, 0.42, 0.82) : 0.66, cx0 = wide ? Wu - M - 236 * sc - 24 : Wu / 2, cy0 = wide ? Math.min(Hu * 0.36, M + 236 * sc + 20) : Hu - 560;
      const dx = Math.sin(t * 0.43 + 1.9) * 5, dy = Math.cos(t * 0.37 + 0.6) * 4;
      g.save(); g.translate(cx0 + dx, cy0 + dy); g.scale(sc, sc);
      g.fillStyle = rgba([4, 22, 32], 0.34 * k); g.beginPath(); g.arc(0, 0, 232, 0, TAU); g.fill();
      // slow decorative ring of dashes
      g.save(); g.rotate(t * 0.06); g.setLineDash([2, 12]); arcp(g, 0, 0, 236, 0, TAU); g.strokeStyle = col(0.5 * k); g.lineWidth = 2; g.stroke(); g.restore();
      // the schematic planet
      { const r = 92, pk = rv(2.6, 3.6); const sg = g.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r); sg.addColorStop(0, rgba(mixc(C, HHOT, 0.4), 0.5 * pk)); sg.addColorStop(0.7, rgba(C, 0.16 * pk)); sg.addColorStop(1, rgba(C, 0.04 * pk));
        g.fillStyle = sg; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
        g.save(); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.clip(); g.rotate(rad(-16)); g.strokeStyle = col(0.42 * pk); g.lineWidth = 1;
        for (let i = -2; i <= 2; i++) { const yy = i * r * 0.36, w2 = Math.sqrt(Math.max(0, r * r - yy * yy)); g.beginPath(); g.ellipse(0, yy, w2, w2 * 0.2, 0, 0, TAU); g.stroke(); }
        const spin = t * 0.35;
        for (let i = 0; i < 6; i++) { const a = spin + (i * Math.PI) / 6; g.beginPath(); g.ellipse(0, 0, Math.abs(Math.cos(a)) * r, r, 0, 0, TAU); g.strokeStyle = col(0.34 * pk); g.stroke(); }
        g.restore();
        g.strokeStyle = col(0.9 * pk); g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
        g.save(); g.rotate(rad(-16)); g.strokeStyle = col(0.5 * pk); g.lineWidth = 1; g.beginPath(); g.moveTo(0, -r - 16); g.lineTo(0, r + 16); g.stroke(); g.restore(); }
      const A0 = rad(135), SW = rad(270);
      // ring 1: habitability
      if (c.habitability) {
        const rk = rv(3.0, 4.4), f = (c.habitability.score / 100) * outCubic(rk), r = 206;
        arcp(g, 0, 0, r, A0, A0 + SW); g.strokeStyle = col(0.18 * k); g.lineWidth = 9; g.stroke();
        if (f > 0.003) { arcp(g, 0, 0, r, A0, A0 + SW * f); glowStroke(g, L, rgba(mixc(C2, HHOT, 0.2), 0.95 * k), 9, 8); }
        g.beginPath(); for (let i = 0; i <= 10; i++) { const a = A0 + (SW * i) / 10; g.moveTo(Math.cos(a) * (r + 9), Math.sin(a) * (r + 9)); g.lineTo(Math.cos(a) * (r + (i % 5 === 0 ? 17 : 13)), Math.sin(a) * (r + (i % 5 === 0 ? 17 : 13))); }
        g.strokeStyle = col(0.7 * k); g.lineWidth = 1.4; g.stroke();
        const lk = rv(4.0, 4.8);
        HT_(String(Math.round(c.habitability.score * outCubic(rk))), 0, 12, { size: 46, weight: 300, align: 'center', color: rgba(HHOT, lk), blur: 10 });
        text(g, 'HABITABILITY', 0, 36, { size: 10, weight: 700, spacing: 0.2, align: 'center', color: col(0.9 * lk), halo: 0.9 });
      }
      // ring 2: atmosphere
      if (c.atmosphere.length) {
        const r = 170, top = c.atmosphere.slice(0, 4), rest = c.atmosphere.slice(4).reduce((q, x) => q + x.pct, 0), parts = rest > 0.05 ? [...top, { pct: rest, other: true }] : top, total = parts.reduce((q, x) => q + x.pct, 0) || 1;
        let a = -Math.PI / 2;
        const ak = outCubic(rv(3.4, 4.8));
        parts.forEach((x, i) => {
          const sw = (x.pct / total) * TAU * ak, mid = a + sw / 2;
          if (sw > 0.01) { arcp(g, 0, 0, r, a + 0.02, a + Math.max(0.02, sw - 0.02)); g.strokeStyle = x.other ? col(0.3 * k) : rgba(tint(C, [0, 0.35, 0.6, 0.8][i] ?? 0.8), (0.95 - i * 0.1) * k); g.lineWidth = 12; g.stroke(); }
          a += sw;
        });
        plate(g, -44, -r - 25, 88, 18, 0.5 * k); text(g, 'ATMOSPHERE', 0, -r - 12, { size: 9.5, weight: 700, spacing: 0.2, align: 'center', color: col(0.9 * rv(4.4, 5.2)), halo: 0.9 });
      }
      // ring 3: temperature
      if (c.temperature) {
        const r = 134, T = c.temperature, mn = T.min ?? T.mean ?? 0, mx = T.max ?? T.mean ?? 0, mean = T.mean ?? (mn + mx) / 2, f = (v) => clamp((v + 100) / 300, 0, 1), tk = outCubic(rv(3.6, 5.0));
        arcp(g, 0, 0, r, A0, A0 + SW); g.strokeStyle = col(0.18 * k); g.lineWidth = 7; g.stroke();
        arcp(g, 0, 0, r, A0 + SW * f(mn), A0 + SW * (f(mn) + (f(mx) - f(mn)) * tk)); glowStroke(g, L, rgba(mixc(C, [255, 200, 120], 0.45), 0.9 * k), 7, 6);
        const am = A0 + SW * f(mean), pk = tk;
        g.fillStyle = rgba(HHOT, 0.97 * k * pk); g.beginPath(); g.moveTo(Math.cos(am) * (r - 9), Math.sin(am) * (r - 9)); g.lineTo(Math.cos(am + 0.05) * (r - 22), Math.sin(am + 0.05) * (r - 22)); g.lineTo(Math.cos(am - 0.05) * (r - 22), Math.sin(am - 0.05) * (r - 22)); g.closePath(); g.fill();
        const lk = rv(4.6, 5.4);
        text(g, `${fixed(Math.round(mn), 0)}°`, Math.cos(A0) * r + 6, Math.sin(A0) * r + 24, { size: 11, mono: true, weight: 600, align: 'left', color: col(0.9 * lk), halo: 0.9 });
        text(g, `${fixed(Math.round(mx), 0)}°`, Math.cos(A0 + SW) * r - 6, Math.sin(A0 + SW) * r + 24, { size: 11, mono: true, weight: 600, align: 'right', color: col(0.9 * lk), halo: 0.9 });
        text(g, `MEAN ${fixed(Math.round(mean), 0)}°C`, 0, r + 17, { size: 11, mono: true, weight: 700, align: 'center', spacing: 0.1, color: rgba(HHOT, 0.92 * lk), halo: 1, haloColor: rgba(C, 0.7), haloBlur: 4 });
      }
      g.restore();
    }

    // ---- the legend of the rings: three short columns on a floating panel
    const lwid = wide ? clamp((Hu - 2 * M - 110) / 472, 0.42, 0.82) : 0.66, legendY = wide ? Math.min(Hu * 0.36, M + 236 * lwid + 20) + 236 * lwid + 40 : Hu - 392;
    if ((c.habitability || c.atmosphere.length || c.temperature) && legendY + 132 < Hu - M - 62 - 16) {
      const k = rv(3.6, 4.6), lw = wide ? 430 : Wu - 2 * M, lh = 132, lx = wide ? Wu - M - lw : M, ly = legendY;
      holoPanel(g, L, P, lx, ly, lw, lh, k, 4.1, C, (x, y, w, h) => {
        const cw = (w - 44) / 3, T = c.temperature;
        const colx = (i) => x + 24 + i * cw;
        text(g, 'ATMOSPHERE', colx(0), y + 30, { size: 10, weight: 700, spacing: 0.22, color: col(0.85), halo: 0.9 });
        c.atmosphere.slice(0, 3).forEach((gas, i) => {
          g.fillStyle = rgba(tint(C, [0, 0.35, 0.6][i]), 0.95); g.fillRect(colx(0), y + 47 + i * 21 - 8, 8, 8);
          const fw = K.formula(g, gas.formula, colx(0) + 15, y + 48 + i * 21, { size: 13, mono: true, weight: 700, color: rgba(HHOT, 0.97) });
          text(g, gas.text, colx(0) + 20 + fw, y + 48 + i * 21, { size: 12, mono: true, color: col(0.85), halo: 0.9 });
        });
        if (!c.atmosphere.length) text(g, 'NONE', colx(0), y + 50, { size: 13, mono: true, weight: 700, color: rgba(HHOT, 0.9), halo: 0.9 });
        text(g, 'TEMPERATURE', colx(1), y + 30, { size: 10, weight: 700, spacing: 0.22, color: col(0.85), halo: 0.9 });
        if (T) {
          text(g, `${fixed(Math.round(T.mean ?? 0), 0)}°C`, colx(1), y + 58, { size: 22, mono: true, weight: 600, color: rgba(HHOT, 0.97), halo: 1, haloColor: rgba(C, 0.7), haloBlur: 5 });
          if (T.min !== null && T.max !== null) text(g, `${fixed(Math.round(T.min), 0)}° / ${fixed(Math.round(T.max), 0)}°`, colx(1), y + 82, { size: 12, mono: true, color: col(0.85), halo: 0.9 });
        }
        text(g, 'HABITABILITY', colx(2), y + 30, { size: 10, weight: 700, spacing: 0.22, color: col(0.85), halo: 0.9 });
        if (c.habitability) {
          text(g, String(c.habitability.score), colx(2), y + 58, { size: 22, mono: true, weight: 600, color: rgba(HHOT, 0.97), halo: 1, haloColor: rgba(C, 0.7), haloBlur: 5 });
          text(g, c.habitability.rating, colx(2), y + 82, { size: 12, mono: true, weight: 700, spacing: 0.1, color: col(0.9), halo: 0.9 });
        }
        if (c.pressureText) text(g, `PRESSURE ${c.pressureText.toUpperCase()}`, colx(0), y + 118, { size: 10, mono: true, color: col(0.7), halo: 0.9 });
      });
    }

    // ---- telemetry on a floating bar
    {
      const k = rv(3.2, 4.2), alt = tel.altitude ?? tel.range, cells = (P.readouts || []).filter((x) => ['alt', 'rng', 'vel', 'sun', 'lat', 'lon'].includes(x.id));
      const bw = Math.min(wide ? 1060 : Wu - 2 * M, Wu - 2 * M), bh = 62, bx = (Wu - bw) / 2, by = Hu - M - bh - 4;
      if (cells.length) {
        holoPanel(g, L, P, bx, by, bw, bh, k, 2.4, C, (x, y, w, h) => {
          const cw = (w - 150) / cells.length;
          cells.forEach((cell, i) => {
            const cx1 = x + 30 + i * cw;
            text(g, cell.label, cx1, y + 24, { size: 10, weight: 700, spacing: 0.22, color: col(0.78), halo: 0.9 });
            const vw = text(g, cell.text, cx1, y + 47, { size: wide ? 20 : 17, mono: true, weight: 600, color: rgba(HHOT, 0.97), halo: 1, haloColor: rgba(C, 0.7), haloBlur: 5 });
            if (cell.unit) text(g, cell.unit, cx1 + vw + 5, y + 47, { size: 11, color: col(0.7), halo: 0.9 });
          });
          text(g, 'T+', x + w - 118, y + 24, { size: 10, weight: 700, spacing: 0.22, color: col(0.78), halo: 0.9 });
          text(g, hms(t), x + w - 118, y + 47, { size: 20, mono: true, weight: 600, color: rgba(HHOT, 0.97), halo: 1, haloColor: rgba(C, 0.7), haloBlur: 5 });
        });
        void alt;
      }
      if (P.caption && (P.caption.text || P.caption.prev)) {
        const cap = P.caption, ck = clamp(cap.k, 0, 1), one = (sx, a) => { if (!sx || a < 0.01) return; HT_(`◢ ${caps(sx)} ◣`, Wu / 2, by - 18, { size: 13, weight: 600, spacing: 0.34, align: 'center', color: rgba(HHOT, a * k), blur: 7 }); };
        one(cap.prev, 1 - ck); one(cap.text, ck);
      }
    }
  }

  function holoTitle(g, L, P) {
    const t = P.t, c = P.content, a = K.timeline.titleAlpha(t);
    if (a < 0.003) return;
    const { Wu, Hu } = L, wide = L.wide, C = mixc(HC, P.accent, 0.16), M = wide ? 66 : 28, col = (q) => rgba(C, q * a);
    const w = wide ? 640 : Wu - 2 * M, h = 208, x = M, y = Hu * (wide ? 0.76 : 0.8) - h / 2, k = span(t, 1.8, 2.8);
    holoPanel(g, L, P, x, y, w, h, k * a, 0.9, C, (xx, yy, ww, hh, kk, fl) => {
      const k1 = span(t, 2.5, 3.4);
      glowText(g, c.overline, xx + 30, yy + 44, { size: 11, weight: 700, spacing: 0.26, color: col(0.95 * k1 * fl), glow: rgba(C, 0.8 * a), blur: 3 });
      const nsz = measure(g, c.name, `300 54px ${SANS}`) > ww - 60 ? 38 : 54;
      glowText(g, c.name, xx + 28, yy + 44 + nsz + 8, { size: nsz, weight: 300, spacing: 0.01, color: rgba(HHOT, a * k1 * fl), glow: rgba(C, 0.9 * a), blur: 10 });
      glowText(g, c.subtitle, xx + 30, yy + nsz + 84, { size: 14, weight: 600, spacing: 0.24, color: col(0.92 * k1 * fl), glow: rgba(C, 0.7 * a), blur: 3 });
      if (c.description) text(g, c.description.length > 80 ? `${c.description.slice(0, 77).replace(/\s+\S*$/, '')}…` : c.description, xx + 30, yy + nsz + 114, { size: 14, color: rgba(HHOT, 0.78 * a * k1 * fl), halo: 0.9 });
    });
  }

  // =========================================================================================================== documentary
  // Feature-film titles: letterbox bars that slide in, a refined serif for the name, light tracked capitals for everything else,
  // a chapter card for each phase of the flight (I · APPROACH, II · HIGH ORBIT ...), and very little data: one fact at a time, fading slowly.
  const FACT_KEYS = ['radius', 'mass', 'gravity', 'day', 'year', 'temp', 'pressure', 'water', 'liquid', 'moons', 'orbit', 'star'];
  const factsOf = (c) => FACT_KEYS.map((k) => c.rows.find((r) => r.key === k)).filter(Boolean);
  const SLOT = 4.6, FACT_FROM = 2.8;
  const wideLetter = (L) => { const raw = L.wide ? (L.Hu - L.Wu / 2.39) / 2 : L.Hu * 0.085; const bar = clamp(raw, 0, L.Hu * (L.wide ? 0.16 : 0.09)); return { bar, bars: bar >= 40 }; };

  function documentaryFull(g, L, P) {
    const { Wu, Hu } = L, c = P.content, t = P.t, wide = L.wide, tel = P.tel || {}, { bar, bars } = wideLetter(L), M = wide ? 72 : 34;
    const kb = outCubic(span(t, 0.5, 2.3)), bh = bar * kb, ka = span(t, 2.0, 3.6);
    const W = (a) => rgba([246, 242, 232], a);
    if (bars) { g.fillStyle = '#000'; g.fillRect(0, 0, Wu, bh); g.fillRect(0, Hu - bh, Wu, bh); }
    else { scrim(g, 0, Hu, 0, Hu - 200, [0, Hu - 200, Wu, 200], [0, 0, 0], 0.62 * ka); scrim(g, 0, 0, 0, 120, [0, 0, Wu, 120], [0, 0, 0], 0.34 * ka); }
    const midB = bars ? Hu - bar / 2 : Hu - 78, midT = bars ? bar / 2 : 44;
    // top: the designation and, quietly, the height
    text(g, caps(c.name), M, midT + 4, { size: 11, weight: 400, spacing: 0.34, color: W(0.5 * ka), halo: 0.7 });
    const alt = tel.altitude ?? tel.range;
    if (isNum(alt)) text(g, `${c.globe ? 'ALTITUDE' : 'RANGE'}  ${altText(alt)} KM`, Wu - M, midT + 4, { size: 11, weight: 400, spacing: 0.3, align: 'right', color: W(0.5 * ka), halo: 0.7 });
    // bottom left: the name
    const nameSize = measure(g, c.name, `400 40px ${SERIF}`) > (wide ? 760 : Wu - 2 * M) ? 30 : 40;
    text(g, c.name, M, midB - 2, { size: nameSize, weight: 400, spacing: 0.012, family: SERIF, color: W(0.96 * ka), halo: 0.9 });
    text(g, c.subtitle, M + 2, midB + 28, { size: 11.5, weight: 400, spacing: 0.34, color: W(0.6 * ka), halo: 0.8 });
    // bottom right: one fact at a time
    const facts = factsOf(c);
    if (facts.length && ka > 0) {
      const slot = Math.floor(Math.max(0, t - FACT_FROM) / SLOT), local = Math.max(0, t - FACT_FROM) - slot * SLOT;
      const f = facts[slot % facts.length], k = span(local, 0, 1.0) * (1 - span(local, SLOT - 1.1, SLOT)) * span(t, FACT_FROM, FACT_FROM + 0.8);
      if (k > 0.003) {
        text(g, f.label, Wu - M, midB - 24, { size: 11, weight: 400, spacing: 0.34, align: 'right', color: W(0.6 * k), halo: 0.8 });
        const uw = f.unit ? text(g, f.unit.replace('× ', ''), Wu - M, midB + 22, { size: 13, weight: 400, spacing: 0.12, align: 'right', color: W(0.62 * k), halo: 0.8 }) + 10 : 0;
        text(g, f.text, Wu - M - uw, midB + 22, { size: 36, weight: 400, family: SERIF, align: 'right', color: W(0.96 * k), halo: 0.9 });
      }
    }
    // a chapter card for each phase: a numeral, a hairline and the phase's name
    const ch = P.chapter;
    if (ch && ch.age < 5.4) {
      const a = smooth(ch.age / 1.3) * (1 - smooth((ch.age - 4.0) / 1.3)) * span(t, 1.8, 2.6), yc = bars ? Hu - bar - 112 : Hu - 250;
      if (a > 0.003) {
        const num = roman(ch.index), label = caps(ch.text), nw = measure(g, num, `300 54px ${SERIF}`), tw = measure(g, label, `300 22px ${SANS}`) + 0.34 * 22 * label.length, total = nw + 44 + tw, x0 = Wu / 2 - total / 2;
        scrim(g, 0, yc - 70, 0, yc + 80, [Wu / 2 - 420, yc - 70, 840, 150], [0, 0, 0], 0.0);
        text(g, num, x0, yc + 16, { size: 54, weight: 300, family: SERIF, color: W(0.95 * a), halo: 1 });
        g.fillStyle = W(0.5 * a); g.fillRect(x0 + nw + 20, yc - 24, 1, 50);
        text(g, label, x0 + nw + 44, yc + 8, { size: 22, weight: 300, spacing: 0.34, color: W(0.92 * a), halo: 1 });
      }
    }
  }

  function documentaryTitle(g, L, P) {
    const t = P.t, c = P.content, a = K.timeline.titleAlpha(t), { Wu, Hu } = L, { bar, bars } = wideLetter(L);
    const W = (q) => rgba([246, 242, 232], q * a);
    const kb = outCubic(span(t, 0.5, 2.0)) * (1 - span(t, 8.0, 8.8)), bh = bar * kb;
    if (bars) { g.fillStyle = '#000'; g.fillRect(0, 0, Wu, bh); g.fillRect(0, Hu - bh, Wu, bh); }
    if (a < 0.003) return;
    const yc = bars ? Hu - bar - 140 : Hu - 300, k1 = span(t, 2.0, 3.6), k2 = span(t, 3.0, 4.6);
    scrim(g, 0, Hu, 0, yc - 130, [0, yc - 130, Wu, Hu - yc + 130], [0, 0, 0], 0.45 * a * k1);
    const nsz = measure(g, c.name, `300 76px ${SERIF}`) > Wu - 120 ? 46 : 76;
    text(g, c.name, Wu / 2, yc, { size: nsz, weight: 300, spacing: 0.04, family: SERIF, align: 'center', color: W(k1), halo: 1 });
    g.fillStyle = W(0.5 * k2); g.fillRect(Wu / 2 - 40 * outCubic(k2), yc + 26, 80 * outCubic(k2), 1);
    text(g, c.subtitle, Wu / 2, yc + 62, { size: 15, weight: 300, spacing: 0.4, align: 'center', color: W(0.85 * k2), halo: 0.9 });
  }

  // =============================================================================================================== arcade
  // A game's scanner: bold colour-coded chips, hexagonal stat tiles in a honeycomb, vector icons for resources and hazards,
  // a skewed name tag in the world's colour, a segmented habitability bar that runs from red to green, and a scan pulse.
  // Everything pops in with a little overshoot, one thing after another.
  const ARC = { hot: [255, 98, 74], cold: [96, 206, 255], lime: [156, 238, 92], gold: [255, 208, 72], violet: [190, 142, 255], pink: [255, 118, 208], green: [98, 232, 130], white: [255, 255, 255], ink: [8, 12, 22] };
  const resKind = (name) => {
    const n = name.toLowerCase();
    if (/artifact|relic|salvage|tech|precursor|research|ruin|anomal/.test(n)) return ['gear', ARC.pink];
    if (/water|ice\b|ocean|brine/.test(n)) return ['water', ARC.cold];
    if (/food|crop|farm|agri|grain/.test(n)) return ['wheat', [232, 214, 96]];
    if (/timber|wood|forest|lumber/.test(n)) return ['log', [222, 150, 92]];
    if (/bio|life|flora|fauna|spore|organic|living|space|habitat/.test(n)) return ['leaf', ARC.green];
    if (/fuel|hydrogen|helium|deuterium|methane|ammonia|gas|energy|fusion|geotherm|solar|power/.test(n)) return ['bolt', ARC.gold];
    if (/metal|ore|iron|nickel|mineral|rare|crystal|diamond|silic|carbon|salt|sulfur|earth/.test(n)) return ['crystal', ARC.violet];
    return ['dot', ARC.white];
  };
  const hazColor = (name) => { const n = name.toLowerCase(); return /cold|freez|ice|frost|glaci/.test(n) ? ARC.cold : /toxic|acid|corros|poison|spore/.test(n) ? ARC.lime : /radiat|flare|pulsar/.test(n) ? ARC.gold : ARC.hot; };
  const habColor = (score) => (score >= 65 ? ARC.green : score >= 40 ? ARC.gold : score >= 15 ? [255, 150, 64] : ARC.hot);
  const pop = (k) => { k = clamp(k, 0, 1); const c = 1.70158; return k <= 0 ? 0 : 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; }; // ease out with an overshoot
  /** a small vector icon, about 2s wide, centred at (x, y) */
  function icon(g, kind, x, y, s, color) {
    g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = color; g.lineJoin = 'round'; g.beginPath();
    if (kind === 'water') { g.moveTo(0, -1); g.bezierCurveTo(0.9, 0.05, 0.8, 0.95, 0, 0.95); g.bezierCurveTo(-0.8, 0.95, -0.9, 0.05, 0, -1); }
    else if (kind === 'leaf') { g.moveTo(-0.9, 0.9); g.bezierCurveTo(-1, -0.4, 0.2, -1, 0.95, -0.95); g.bezierCurveTo(1, 0.1, 0.1, 0.95, -0.9, 0.9); }
    else if (kind === 'crystal') { g.moveTo(0, -1); g.lineTo(0.8, -0.25); g.lineTo(0.45, 1); g.lineTo(-0.45, 1); g.lineTo(-0.8, -0.25); g.closePath(); }
    else if (kind === 'bolt') { g.moveTo(0.3, -1); g.lineTo(-0.6, 0.15); g.lineTo(-0.05, 0.15); g.lineTo(-0.3, 1); g.lineTo(0.65, -0.2); g.lineTo(0.05, -0.2); g.closePath(); }
    else if (kind === 'gear') { for (let i = 0; i < 16; i++) { const a = (i * TAU) / 16, r = i % 2 ? 0.66 : 1; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); }
    else if (kind === 'warn') { g.moveTo(0, -1); g.lineTo(1, 0.85); g.lineTo(-1, 0.85); g.closePath(); }
    else if (kind === 'wheat') { g.rect(-0.07, -0.2, 0.14, 1.2); for (const [yy, sg] of [[-0.75, 0], [-0.3, 1], [0.15, 1]]) { for (const sx of sg ? [-1, 1] : [0]) { g.moveTo(sx * 0.07, yy + 0.3); g.ellipse(sx * 0.36, yy, 0.17, 0.34, sx * 0.55, 0, TAU); } if (!sg) g.ellipse(0, yy, 0.17, 0.36, 0, 0, TAU); } }
    else if (kind === 'log') { g.arc(0, 0, 0.92, 0, TAU); }
    else g.arc(0, 0, 0.75, 0, TAU);
    g.fill();
    if (kind === 'gear') { g.fillStyle = 'rgba(8,12,22,0.9)'; g.beginPath(); g.arc(0, 0, 0.28, 0, TAU); g.fill(); }
    if (kind === 'log') { g.strokeStyle = 'rgba(8,12,22,0.8)'; g.lineWidth = 0.16; g.beginPath(); g.arc(0, 0, 0.58, 0, TAU); g.moveTo(0.26, 0); g.arc(0, 0, 0.26, 0, TAU); g.stroke(); }
    if (kind === 'warn') { g.fillStyle = 'rgba(8,12,22,0.92)'; g.fillRect(-0.09, -0.35, 0.18, 0.62); g.fillRect(-0.09, 0.42, 0.18, 0.18); }
    g.restore();
  }
  const HEX_LABELS = { temp: 'TEMP', water: 'WATER', liquid: 'LIQUID', pressure: 'PRESSURE', gravity: 'GRAVITY', radius: 'RADIUS', mass: 'MASS', day: 'DAY', year: 'YEAR' };
  const hexLabel = (r) => HEX_LABELS[r.key] || (r.label.length > 8 ? `${r.label.slice(0, 7)}.` : r.label);
  const hexPath = (g, cx, cy, R) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); } g.closePath(); };
  /** a skewed plate: a parallelogram leaning forward */
  const skewPlate = (g, x, y, w, h, sk) => { g.beginPath(); g.moveTo(x + sk, y); g.lineTo(x + w, y); g.lineTo(x + w - sk, y + h); g.lineTo(x, y + h); g.closePath(); };
  const pill = (g, x, y, w, h) => { g.beginPath(); g.moveTo(x + h / 2, y); g.lineTo(x + w - h / 2, y); g.arc(x + w - h / 2, y + h / 2, h / 2, -Math.PI / 2, Math.PI / 2); g.lineTo(x + h / 2, y + h); g.arc(x + h / 2, y + h / 2, h / 2, Math.PI / 2, (3 * Math.PI) / 2); g.closePath(); };

  function arcadeFull(g, L, P) {
    const { Wu, Hu } = L, c = P.content, t = P.t, tel = P.tel || {}, wide = L.wide, M = wide ? 56 : 30, A = tint(P.accent, 0.1);
    const rv = (a, b) => span(t, a, b), F = (a) => rgba(ARC.white, a), BX = (col, a) => rgba(col, a);
    scrim(g, 0, 0, Wu * 0.36, 0, [0, 0, Wu * 0.36, Hu], SRC.dark, 0.34 * rv(1.4, 2.4), 0.45);
    scrim(g, Wu, 0, Wu * 0.7, 0, [Wu * 0.7, 0, Wu * 0.3, Hu], SRC.dark, 0.34 * rv(1.4, 2.4), 0.4);
    // the scan: a slow ring around the middle and a pulse that leaves it every few seconds
    {
      const k = rv(2.0, 3.2), r = Hu * 0.3, cx = Wu / 2, cy = Hu / 2;
      g.save(); g.translate(cx, cy); g.rotate(t * 0.18); g.setLineDash([Hu * 0.07, Hu * 0.035]); g.strokeStyle = rgba(A, 0.32 * k); g.lineWidth = 2; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); g.restore();
      const ph = (t * 0.28) % 1; g.strokeStyle = rgba(A, 0.34 * (1 - ph) * k); g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, r * (0.55 + 0.45 * ph), 0, TAU); g.stroke();
    }
    // the name tag
    {
      const k = outCubic(rv(1.8, 2.5)), size = measure(g, c.name, `800 30px ${SANS}`) > 560 ? 24 : 30, w = measure(g, c.name, `800 ${size}px ${SANS}`) + 70, h = 54, x = M - (1 - k) * 160, y = M;
      g.save(); g.globalAlpha *= k; skewPlate(g, x, y, w, h, 16); g.fillStyle = rgba(A, 0.97); g.fill(); g.restore();
      text(g, c.name, x + 36, y + 36, { size, weight: 800, color: rgba([8, 14, 26], k), halo: 0 });
      const kk = rv(2.3, 3.0);
      hexPath(g, M + 14, y + h + 30, 12); g.fillStyle = BX(ARC.white, 0.12 * kk); g.fill(); g.strokeStyle = rgba(A, kk); g.lineWidth = 2; g.stroke();
      text(g, c.subtitle, M + 38, y + h + 36, { size: 15, weight: 800, spacing: 0.14, color: F(0.97 * kk) });
      text(g, c.overline, M + 38, y + h + 56, { size: 10.5, weight: 700, spacing: 0.22, color: rgba(A, 0.9 * kk) });
    }
    // the honeycomb of stats
    {
      const R = wide ? 47 : 44, x0 = M + 58, y0 = M + 190, step = Math.sqrt(3) * R, pickKeys = ['radius', 'mass', 'gravity', 'day', 'year', 'temp', 'pressure', 'water'];
      const nRows = Hu >= 800 ? 3 : 2, rows = pickKeys.map((k) => c.rows.find((r) => r.key === k)).filter(Boolean).slice(0, nRows * 2);
      rows.forEach((r, i) => {
        const col = i % 2, row = Math.floor(i / 2), cx = x0 + col * 1.5 * R, cy = y0 + row * step + col * (step / 2), k = pop(rv(2.6 + i * 0.13, 3.3 + i * 0.13));
        if (k <= 0.01) return;
        g.save(); g.translate(cx, cy); g.scale(k, k); g.translate(-cx, -cy);
        hexPath(g, cx, cy, R - 2); g.fillStyle = rgba([6, 12, 24], 0.62); g.fill();
        hexPath(g, cx, cy, R - 2); g.strokeStyle = rgba(A, 0.95); g.lineWidth = 2.2; g.stroke();
        hexPath(g, cx, cy, R - 8); g.strokeStyle = rgba(A, 0.3); g.lineWidth = 1; g.stroke();
        const label = hexLabel(r);
        text(g, label, cx, cy - R * 0.42, { size: 8.5, weight: 800, spacing: 0.16, align: 'center', color: rgba(A, 0.95), halo: 0.6 });
        const val = r.value !== null && rv(2.6 + i * 0.13, 4.2 + i * 0.13) < 1 ? K.countText(r, outCubic(rv(2.6 + i * 0.13, 4.2 + i * 0.13))) : r.text;
        text(g, val, cx, cy + 7, { size: val.length > 6 ? 17 : 21, weight: 800, align: 'center', color: F(1), halo: 0.9 });
        text(g, r.unit.replace('× ', ''), cx, cy + R * 0.58, { size: 9.5, weight: 700, spacing: 0.08, align: 'center', color: F(0.7), halo: 0.7 });
        g.restore();
      });
      // habitability: a segmented bar from red to green and a badge
      if (c.habitability && y0 + nRows * step + 46 + 70 < Hu - M - 46 - 40) {
        const k = rv(3.6, 4.6), by = y0 + nRows * step + 46, hc = habColor(c.habitability.score), n = 20, bw = 11, gap = 3, fill = Math.round(n * (c.habitability.score / 100) * outCubic(rv(3.8, 5.0)));
        text(g, 'HABITABILITY', M, by - 12, { size: 10.5, weight: 800, spacing: 0.2, color: F(0.8 * k) });
        for (let i = 0; i < n; i++) { const on = i < fill; g.fillStyle = on ? rgba(habColor((i / (n - 1)) * 100), 0.97 * k) : F(0.14 * k); skewPlate(g, M + i * (bw + gap), by, bw, 16, 3); g.fill(); }
        const bx = M + n * (bw + gap) + 8;
        text(g, String(c.habitability.score), bx, by + 15, { size: 28, weight: 800, color: rgba(tint(hc, 0.1), k), halo: 0.9 });
        skewPlate(g, M, by + 28, measure(g, c.habitability.rating, `800 12px ${SANS}`) + 3 * c.habitability.rating.length + 30, 22, 7); g.fillStyle = rgba(hc, 0.95 * k); g.fill();
        text(g, c.habitability.rating, M + 15, by + 44, { size: 12, weight: 800, spacing: 0.22, color: rgba([8, 12, 20], k), halo: 0 });
      }
    }
    // chips: resources and hazards on the right
    {
      let y = M + 6;
      const cw = wide ? 310 : 270, x = Wu - M - cw, head = (label, yy, k) => { text(g, label, x, yy, { size: 11, weight: 800, spacing: 0.24, color: F(0.78 * k) }); g.fillStyle = F(0.25 * k); g.fillRect(x + 108, yy - 4, (cw - 108) * outCubic(k), 1.5); };
      if (c.resources.length) {
        head('RESOURCES', y + 10, rv(2.8, 3.5));
        const nRes = clamp(Math.floor((Hu - 330) / 40), 2, 5);
        c.resources.slice(0, nRes).forEach((r, i) => {
          const k = outCubic(rv(3.0 + i * 0.14, 3.8 + i * 0.14)), [kind, col] = resKind(r.name), yy = y + 28 + i * 40;
          if (k <= 0.01) return;
          g.save(); g.translate((1 - k) * 90, 0); g.globalAlpha *= k;
          pill(g, x, yy, cw, 32); g.fillStyle = rgba(col, 0.2); g.fill(); pill(g, x, yy, cw, 32); g.strokeStyle = rgba(col, 0.95); g.lineWidth = 1.6; g.stroke();
          g.fillStyle = rgba(col, 1); g.beginPath(); g.arc(x + 16, yy + 16, 12.5, 0, TAU); g.fill(); icon(g, kind, x + 16, yy + 16, 7, 'rgba(8,12,22,0.92)');
          text(g, r.name, x + 38, yy + 21, { size: 13.5, weight: 800, color: F(1), halo: 0.8 });
          for (let q = 0; q < 5; q++) { g.fillStyle = q < (r.abundance ?? 0) ? rgba(col, 1) : F(0.16); const px = x + cw - 18 - (4 - q) * 14; g.beginPath(); g.moveTo(px, yy + 9); g.lineTo(px + 5.5, yy + 16); g.lineTo(px, yy + 23); g.lineTo(px - 5.5, yy + 16); g.closePath(); g.fill(); }
          g.restore();
        });
        y += 28 + Math.min(nRes, c.resources.length) * 40 + 12;
      }
      if (c.hazards.length && y + 28 + 38 < Hu - M - 46 - 70) {
        head('HAZARDS', y + 10, rv(3.4, 4.1));
        const nHaz = clamp(Math.floor((Hu - M - 46 - 70 - y - 28) / 38), 1, 4);
        c.hazards.slice(0, nHaz).forEach((hz, i) => {
          const k = outCubic(rv(3.6 + i * 0.14, 4.4 + i * 0.14)), col = hazColor(hz), yy = y + 28 + i * 38;
          if (k <= 0.01) return;
          g.save(); g.translate((1 - k) * 90, 0); g.globalAlpha *= k;
          skewPlate(g, x, yy, cw, 30, 10); g.fillStyle = rgba(col, 0.2); g.fill(); skewPlate(g, x, yy, cw, 30, 10); g.strokeStyle = rgba(col, 0.95); g.lineWidth = 1.6; g.stroke();
          icon(g, 'warn', x + 24, yy + 15, 9, rgba(col, 1));
          text(g, hz, x + 46, yy + 20, { size: 13.5, weight: 800, color: F(1), halo: 0.8 });
          g.restore();
        });
        y += 28 + Math.min(nHaz, c.hazards.length) * 38 + 12;
      }
      if (c.atmosphere.length && y < Hu - 360) {
        const k = rv(4.0, 4.8), top = c.atmosphere.slice(0, 4), total = top.reduce((q, z) => q + z.pct, 0) || 1;
        head('ATMOSPHERE', y + 10, k);
        let bx = x; top.forEach((gas, i) => { const w = ((cw - 3 * 3) * gas.pct) / total * outCubic(k); g.fillStyle = rgba(tint(A, [0, 0.35, 0.6, 0.8][i]), 0.97 * k); g.fillRect(bx, y + 26, Math.max(3, w), 8); bx += w + 3; });
        let lx = x; top.slice(0, 3).forEach((gas, i) => { g.fillStyle = rgba(tint(A, [0, 0.35, 0.6][i]), k); g.fillRect(lx, y + 46, 8, 8); const fw = K.formula(g, gas.formula, lx + 13, y + 55, { size: 12.5, weight: 800, color: F(k) }); const pw = text(g, gas.text, lx + 18 + fw, y + 55, { size: 11, weight: 700, color: F(0.72 * k) }); lx += 18 + fw + pw + 14; });
      }
    }
    // telemetry: skewed chips along the bottom
    {
      const cells = (P.readouts || []).filter((q) => ['alt', 'rng', 'vel', 'lat', 'lon'].includes(q.id));
      const w1 = wide ? 168 : 132, h = 46, gap = 8, total = cells.length * (w1 + gap) - gap, x0 = (Wu - total) / 2, y = Hu - M - h;
      cells.forEach((cell, i) => {
        const k = outCubic(rv(3.3 + i * 0.12, 4.1 + i * 0.12)), x = x0 + i * (w1 + gap);
        if (k <= 0.01) return;
        g.save(); g.translate(0, (1 - k) * 30); g.globalAlpha *= k;
        skewPlate(g, x, y, w1, h, 10); g.fillStyle = rgba([6, 12, 24], 0.74); g.fill(); skewPlate(g, x, y, w1, h, 10); g.strokeStyle = rgba(A, 0.95); g.lineWidth = 1.8; g.stroke();
        text(g, cell.label, x + 22, y + 15, { size: 9, weight: 800, spacing: 0.2, color: rgba(A, 1), halo: 0 });
        const vw = text(g, cell.text, x + 20, y + 36, { size: wide ? 19 : 16, weight: 800, color: F(1), halo: 0.8 });
        if (cell.unit) text(g, cell.unit, x + 24 + vw, y + 36, { size: 10, weight: 700, color: F(0.7), halo: 0.6 });
        g.restore();
      });
      if (P.caption && (P.caption.text || P.caption.prev)) {
        const cap = P.caption, ck = clamp(cap.k, 0, 1), gate = rv(3.3, 4.1), one = (sx, a0) => { const a = a0 * gate; if (!sx || a < 0.01) return; const w = measure(g, caps(sx), `800 15px ${SANS}`) + 5 * sx.length + 48; skewPlate(g, Wu / 2 - w / 2, y - 48, w, 30, 9); g.fillStyle = rgba(A, 0.95 * a); g.fill(); text(g, caps(sx), Wu / 2, y - 27, { size: 15, weight: 800, spacing: 0.3, align: 'center', color: rgba([8, 14, 26], a), halo: 0 }); };
        one(cap.prev, 1 - ck); one(cap.text, ck);
      }
      void tel;
    }
  }

  function arcadeTitle(g, L, P) {
    const t = P.t, c = P.content, a = K.timeline.titleAlpha(t);
    if (a < 0.003) return;
    const { Wu, Hu } = L, wide = L.wide, M = wide ? 70 : 30, A = tint(P.accent, 0.1), k = pop(span(t, 1.8, 2.6)), x = M, y = Hu * (wide ? 0.66 : 0.72);
    scrim(g, 0, Hu, 0, y - 120, [0, y - 120, Wu, Hu - y + 120], SRC.dark, 0.5 * a);
    text(g, 'NEW WORLD SURVEYED', x + 6, y - 14, { size: 13, weight: 800, spacing: 0.3, color: rgba(A, a * span(t, 2.2, 3.0)) });
    const size = measure(g, c.name, `800 50px ${SANS}`) > Wu - 2 * M - 80 ? 34 : 50, w = measure(g, c.name, `800 ${size}px ${SANS}`) + 90, h = 80;
    g.save(); g.translate(-(1 - clamp(k, 0, 1)) * 200, 0); g.globalAlpha *= a;
    skewPlate(g, x, y, w, h, 22); g.fillStyle = rgba(A, 0.97); g.fill();
    text(g, c.name, x + 50, y + 56, { size, weight: 800, color: rgba([8, 14, 26], a), halo: 0 });
    g.restore();
    const k2 = span(t, 2.6, 3.4);
    hexPath(g, x + 20, y + h + 38, 15); g.fillStyle = rgba(ARC.white, 0.12 * a * k2); g.fill(); g.strokeStyle = rgba(A, a * k2); g.lineWidth = 2; g.stroke();
    text(g, c.subtitle, x + 48, y + h + 45, { size: 17, weight: 800, spacing: 0.14, color: rgba(ARC.white, 0.97 * a * k2) });
    // three hexes and a chip
    const pick = ['radius', 'gravity', 'temp'].map((kk) => c.rows.find((r) => r.key === kk)).filter(Boolean), R = 38;
    pick.forEach((r, i) => {
      const kk = pop(span(t, 3.0 + i * 0.15, 3.7 + i * 0.15)) * a, cx = x + 140 + i * 1.5 * R * 1.35, cy = y + h + 110 + (i % 2) * (R * 0.866);
      if (kk <= 0.01) return;
      g.save(); g.translate(cx, cy); g.scale(kk, kk); g.translate(-cx, -cy);
      hexPath(g, cx, cy, R - 2); g.fillStyle = rgba([6, 12, 24], 0.66); g.fill(); hexPath(g, cx, cy, R - 2); g.strokeStyle = rgba(A, 0.95); g.lineWidth = 2; g.stroke();
      text(g, r.text, cx, cy + 5, { size: r.text.length > 6 ? 15 : 19, weight: 800, align: 'center', color: rgba(ARC.white, 1), halo: 0.8 });
      text(g, hexLabel(r), cx, cy - R * 0.45, { size: 8, weight: 800, spacing: 0.14, align: 'center', color: rgba(A, 0.95), halo: 0.5 });
      g.restore();
    });
    if (c.habitability) {
      const hc = habColor(c.habitability.score), kk = pop(span(t, 3.5, 4.2)) * a, hx = x + 140 + 3 * 1.5 * R * 1.35 + 10, hy = y + h + 84;
      if (kk > 0.01) { g.save(); g.globalAlpha *= clamp(kk, 0, 1); skewPlate(g, hx, hy, 190, 40, 12); g.fillStyle = rgba(hc, 0.96); g.fill();
        text(g, `${c.habitability.score}`, hx + 22, hy + 29, { size: 24, weight: 800, color: rgba([8, 12, 20], 1), halo: 0 }); text(g, c.habitability.rating, hx + 66, hy + 25, { size: 12, weight: 800, spacing: 0.2, color: rgba([8, 12, 20], 1), halo: 0 }); g.restore(); }
    }
  }

  // ---- registered in the order the interface lists them (after 'survey', which hud.js registers)
  Hud.registerStyle({
    id: 'cockpit', name: 'Cockpit', blurb: 'A flight deck: artificial horizon, heading, speed and altitude tapes, orbit scope and warnings.',
    full: cockpitFull, title: cockpitTitle, live: true, settled: () => 6,
  });

  Hud.registerStyle({
    id: 'mission', name: 'Mission control', blurb: 'A launch-webcast overlay: a big T+ clock, phase tab, four readouts and a ground-track strip.',
    full: missionFull, title: missionTitle, live: true, settled: () => 10.6,
  });

  Hud.registerStyle({
    id: 'terminal', name: 'Terminal', blurb: 'A 1979 ship\'s computer: phosphor text typed out, ASCII bars and a wireframe globe.',
    full: terminalFull, title: terminalTitle, live: true, titleLive: true, settled: (c) => termSettled(c), titleSpan: [1.8, 8.6], titleMid: 6,
  });

  Hud.registerStyle({
    id: 'holo', name: 'Hologram', blurb: 'Translucent teal glass: floating panels, gauge rings around a schematic planet, depth lines.',
    full: holoFull, title: holoTitle, live: true, titleLive: true, settled: () => 6.2,
  });

  Hud.registerStyle({
    id: 'documentary', name: 'Documentary', blurb: 'Letterbox bars, serif titles, a chapter card for each phase of the flight and one fact at a time.',
    full: documentaryFull, title: documentaryTitle, live: false, titleLive: false, settled: () => FACT_FROM + 2.0, titleSpan: [1.8, 8.8],
  });

  Hud.registerStyle({
    id: 'arcade', name: 'Arcade', blurb: 'A game scanner: colour-coded chips, hexagonal stat tiles, icons and a scan pulse.',
    full: arcadeFull, title: arcadeTitle, live: true, titleLive: false, settled: () => 6.4,
  });
})();
