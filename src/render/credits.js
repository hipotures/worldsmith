// End credits: a card drawn INTO the canvas after the HUD, so films, recordings and screenshots carry it (the recorder only sees
// the canvas). It is drawn in the language of the Survey HUD, so the film ends in the same voice it spoke in: the world's accent
// colour, a viewfinder of corner brackets, one scan line, a tracked overline, a big light name that types in under a cursor, a
// hairline with ticks, and rows of label and value that open one after the other from the middle. It is one column on the middle of
// the picture; a row with a label splits on the central axis (the label ends at it, the value begins after it). It says "made with"
// WORLDSMITH, then who created the film if that was set, then any extra lines that were set; nothing else.
//
//   engine.credits.show({ creator: 'Ada', info: ['Music: Weightless', 'A line of its own'] }, { accent: [140, 200, 255] })
//   engine.credits.seek(t)        // seconds since the card began: the director calls this every frame of a film. null hides it,
//                                 // Infinity shows everything that is going to be shown (stills, tests)
//   WS.render.Credits.plan(content)               // pure: {seconds, outAt, out, shown, items:[{id, at, dur}], content}
//   WS.render.Credits.paint(g, W, H, plan, t, accent)   // pure drawing into any 2D context
//
// Its type is the size of the first card's (a 1600 x 900 picture is 1 : 1: the name 58, the creator 40, the lines 19), set in the Survey's way.
// A line of the form "Label: value" becomes a row with a label (like the Survey's data rows); any other line is a row of its own, centred.
// The picture is dimmed behind the card by the director (the fade it already owns); the card adds the Survey's dark washes so the
// type stays readable. Its own alpha is part of what it draws, so it is independent of the film's fade: the HUD has faded out and
// the picture is dim when it arrives, and it leaves together with the last of the light.
(function () {
  'use strict';
  const WS = window.WS;
  WS.render = WS.render || {};
  const Hud = WS.render.Hud;
  if (!Hud || !Hud.kit) return; // the HUD's drawing helpers are what this is made of

  const { text, measure, rgba, smooth, outCubic, span, hash, clamp, line, scrim, SANS, INK, LABEL } = Hud.kit;
  const DEFAULT_ACCENT = [140, 200, 255];
  // a person's name is set in a serif: in a light sans a capital I and a small l are the same bar, and Ilse reads as "llse"
  const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", "Hoefler Text", Georgia, "Times New Roman", serif';
  const MAX_WIDTH = 3840;

  // ---------------------------------------------------------------------------------------------------------------- content
  const MAX_CREATOR = 60, MAX_LINE = 140, MAX_LINES = 6;
  /** what the viewer typed, made safe to draw: one line for the creator, up to six extra lines, nothing empty */
  function clean(content) {
    const c = content || {};
    const one = (s, n) => { // one line of text: spaces collapsed, and cut at a word with an ellipsis when it is too long
      s = String(s === undefined || s === null ? '' : s).replace(/\s+/g, ' ').trim();
      if (s.length <= n) return s;
      const head = s.slice(0, n - 1), k = head.lastIndexOf(' ');
      return `${(k > n * 0.6 ? head.slice(0, k) : head).replace(/[\s,.;:–-]+$/, '')}…`;
    };
    const lines = Array.isArray(c.info) ? c.info : String(c.info === undefined || c.info === null ? '' : c.info).split(/\r?\n/);
    return { creator: one(c.creator, MAX_CREATOR), info: lines.map((s) => one(s, MAX_LINE)).filter(Boolean).slice(0, MAX_LINES) };
  }
  /** "Music: Weightless Horizon" is a row with a label and a value; anything else is a row of its own */
  function rowOf(s) {
    const m = /^([^:]{1,24}):\s+(\S.*)$/.exec(s);
    return m ? { label: m[1].toUpperCase(), value: m[2] } : { label: '', value: s };
  }

  // -------------------------------------------------------------------------------------------------------------- timeline
  const TL = {
    frameAt: 0, frameFor: 0.9,       // the viewfinder: corner brackets and edge ticks, and the washes behind the type
    scanAt: 0.3, scanFor: 1.4,       // one scan line sweeps the picture
    overAt: 0.5, overFor: 0.5,       // "made with"
    wordAt: 0.7, wordFor: 1.1,       // the name of the program types in
    ruleAt: 1.9, ruleFor: 0.6,       // the hairline opens
    roleAt: 2.3, roleFor: 0.4,       // "created by"
    nameAt: 2.5, nameFor: 0.7,       // the creator
    rowsAt: 3.3, rowsNoNameAt: 2.7,  // the rows begin ...
    rowStep: 0.27, rowFor: 0.8,      // ... one every rowStep, each opening over rowFor
    hold: 2.2,                       // everything stays this long once it is all there
    out: 1.4,                        // and leaves together
    min: 6.2,                        // the shortest card
  };
  /**
   * When each part appears. seconds: how long the card lasts; outAt: when it starts to leave; shown: a moment at which all of it
   * is up (what a still shows). items: {id, at, dur} for frame, over, word, rule, role, name, info0 ...
   */
  function plan(content) {
    const c = clean(content);
    const items = [
      { id: 'frame', at: TL.frameAt, dur: TL.frameFor }, { id: 'over', at: TL.overAt, dur: TL.overFor },
      { id: 'word', at: TL.wordAt, dur: TL.wordFor }, { id: 'rule', at: TL.ruleAt, dur: TL.ruleFor },
    ];
    let end = TL.ruleAt + TL.ruleFor;
    if (c.creator) { items.push({ id: 'role', at: TL.roleAt, dur: TL.roleFor }, { id: 'name', at: TL.nameAt, dur: TL.nameFor }); end = TL.nameAt + TL.nameFor; }
    c.info.forEach((_, i) => {
      const at = (c.creator ? TL.rowsAt : TL.rowsNoNameAt) + i * TL.rowStep;
      items.push({ id: `info${i}`, at, dur: TL.rowFor });
      end = Math.max(end, at + TL.rowFor);
    });
    const outAt = Math.max(TL.min - TL.out, end + TL.hold);
    return { content: c, items, outAt, out: TL.out, seconds: outAt + TL.out, shown: Math.min(outAt - 0.05, end + 0.4) };
  }

  // ---------------------------------------------------------------------------------------------------------------- painting
  /** break `s` into lines no wider than `maxW` in `font`: at words, and inside a word (an address, say) that is wider than a line itself */
  function wrap(g, s, font, maxW) {
    const lines = [];
    let cur = '';
    for (const w of s.split(' ')) {
      if (measure(g, w, font) > maxW) { // a word too long for any line: broken where it must be
        if (cur) { lines.push(cur); cur = ''; }
        for (const ch of w) { if (cur && measure(g, cur + ch, font) > maxW) { lines.push(cur); cur = ch; } else cur += ch; }
        continue;
      }
      const next = cur ? `${cur} ${w}` : w;
      if (cur && measure(g, next, font) > maxW) { lines.push(cur); cur = w; } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  const TITLE = 'WORLDSMITH', TITLE_SPACING = 0.1;
  const AXIS = 18; // half the gap between a row's label and its value, on the central axis
  /** where everything goes, in layout units (a 1600 x 900 picture is 1 : 1): one column on the middle of the picture, centred up and down */
  function arrange(g, Wu, Hu, c) {
    const wide = Wu / Hu >= 1.25;
    const M = clamp(Math.min(Wu, Hu * 1.8) * (wide ? 0.034 : 0.05), 40, 110);
    const colW = wide ? clamp(Wu * 0.5, 480, 760) : Math.max(200, Wu - 2 * M);
    let size = 58;                                            // the name of the program
    const widthAt = (z) => measure(g, TITLE, `200 ${z}px ${SANS}`) + TITLE_SPACING * z * (TITLE.length - 1);
    while (size > 28 && widthAt(size) > colW) size -= 2;
    const G = { wide, M, cx: Wu / 2, colW, size, titleW: widthAt(size), overY: 13, titleY: 13 + 20 + size * 0.92 };
    G.ruleY = G.titleY + 24;
    let y = G.ruleY;
    G.nameLines = [];
    if (c.creator) {
      G.nameSize = 40;
      G.nameLines = wrap(g, c.creator, `400 ${G.nameSize}px ${SERIF}`, colW);
      G.roleY = y + 32;
      G.nameY = G.roleY + 14 + G.nameSize * 0.84;
      G.nameLead = G.nameSize * 1.1;
      y = G.nameY + (G.nameLines.length - 1) * G.nameLead + 22;
    }
    const rows = c.info.map(rowOf);
    if (rows.length) y += 24;
    G.rows = rows.map((r) => {
      // a row with a label splits on the middle: the label ends at the axis, the value begins after it; any other line is centred
      const lines = wrap(g, r.value, `400 19px ${SANS}`, r.label ? colW / 2 - AXIS : colW);
      const row = { ...r, lines, y };
      y += Math.max(38, lines.length * 29 + 14);
      return row;
    });
    G.height = y;
    G.top = clamp(Hu * 0.48 - G.height / 2, 36, Math.max(36, Hu - G.height - 36));
    return G;
  }

  /** draw the card at `t` seconds into any 2D context of W x H pixels. Nothing before it begins or after it has left. */
  function paint(g, W, H, p, t, accent) {
    g.clearRect(0, 0, W, H);
    if (!p || !(t >= 0)) return;
    const out = 1 - smooth((t - p.outAt) / p.out);
    if (out <= 0.001) return;
    const A = accent || DEFAULT_ACCENT, c = p.content;
    const S = Math.min(W / 1600, H / 900);              // layout units: a 1600 x 900 picture is 1 : 1, as in the first card
    const Wu = W / S, Hu = H / S;
    const item = (id) => p.items.find((i) => i.id === id);
    const prog = (id) => { const it = item(id); return it ? span(t, it.at, it.at + it.dur) : 0; };
    const lin = (id) => { const it = item(id); return it ? clamp((t - it.at) / it.dur, 0, 1) : 0; };
    g.save();
    g.globalAlpha = out;                                // everything leaves together
    g.scale(S, S);
    const G = arrange(g, Wu, Hu, c);
    const { cx, colW } = G;

    // dark washes (so type reads over a sunlit limb): a veil over all, a band across the middle, and the Survey's wash from below
    const intro = prog('frame');
    g.fillStyle = rgba([2, 5, 12], 0.2 * intro); g.fillRect(0, 0, Wu, Hu);
    const band = g.createLinearGradient(0, Hu * 0.2, 0, Hu * 0.8);
    band.addColorStop(0, rgba([2, 5, 12], 0)); band.addColorStop(0.5, rgba([2, 5, 12], 0.36 * intro)); band.addColorStop(1, rgba([2, 5, 12], 0));
    g.fillStyle = band; g.fillRect(0, 0, Wu, Hu);
    scrim(g, 0, Hu, 0, Hu - 240, [0, Hu - 240, Wu, 240], [2, 5, 12], 0.45 * intro, 0.25);

    // a viewfinder: corner brackets and edge ticks
    if (intro > 0) {
      const inset = 26, len = 30 * outCubic(intro), col = rgba(A, 0.62 * intro);
      for (const [x, y, sx, sy] of [[inset, inset, 1, 1], [Wu - inset, inset, -1, 1], [inset, Hu - inset, 1, -1], [Wu - inset, Hu - inset, -1, -1]]) {
        line(g, x, y, x + sx * len, y, col, 1);
        line(g, x, y, x, y + sy * len, col, 1);
      }
      const tick = rgba(LABEL, 0.2 * intro);
      for (let tx = G.M + 120; tx < Wu - G.M - 100; tx += 120) { line(g, tx, inset, tx, inset + 5, tick); line(g, tx, Hu - inset, tx, Hu - inset - 5, tick); }
    }
    // one scan line sweeps the picture
    const sweep = (t - TL.scanAt) / TL.scanFor;
    if (sweep > 0 && sweep < 1) {
      const y = Hu * outCubic(sweep), gr = g.createLinearGradient(0, y - 40, 0, y);
      gr.addColorStop(0, rgba(A, 0)); gr.addColorStop(1, rgba(A, 0.16 * (1 - sweep)));
      g.fillStyle = gr; g.fillRect(0, y - 40, Wu, 40);
      line(g, 0, y, Wu, y, rgba(A, 0.3 * (1 - sweep)));
    }

    // a block taller than the picture (a lot of lines on a small one) is scaled down about its top middle, never cut off
    const fitK = G.height > Hu - 72 ? (Hu - 72) / G.height : 1;
    g.translate(cx, fitK < 1 ? 36 : G.top);
    g.scale(fitK, fitK);
    g.translate(-cx, 0);

    // the overline: a marker and tracked capitals in the accent, the pair centred
    const ko = prog('over');
    if (ko > 0.002) {
      const label = 'MADE WITH', lw = measure(g, label, `600 12.5px ${SANS}`) + 0.24 * 12.5 * (label.length - 1), pair = 18 + lw, x0 = cx - pair / 2;
      text(g, '▪', x0 - 1, G.overY, { size: 16, color: rgba(A, 0.9 * ko), halo: 0 });
      text(g, label, x0 + 18, G.overY, { size: 12.5, weight: 600, spacing: 0.24, color: rgba(A, 0.92 * ko), halo: 0 });
    }
    // the name of the program types in under a cursor, as the Survey types the world's name: placed by its whole width, so it grows to the right
    const typed = Math.floor(lin('word') * TITLE.length + 1e-9), word = TITLE.slice(0, typed);
    if (typed > 0) {
      const x0 = cx - G.titleW / 2;
      const w = text(g, word, x0, G.titleY, { size: G.size, weight: 200, spacing: TITLE_SPACING, color: rgba(INK, 0.97), halo: 0 });
      const it = item('word');
      if (t > it.at - 0.1 && t < it.at + it.dur + 0.5 && (Math.floor(t * 8) % 2 === 0 || typed < TITLE.length)) {
        g.fillStyle = rgba(A, 0.85);
        g.fillRect(x0 + w + TITLE_SPACING * G.size + 5, G.titleY - G.size * 0.74, Math.max(3, G.size * 0.07), G.size * 0.78);
      }
    }
    // the hairline opens from the middle, with a tick at each end
    const kr = prog('rule');
    if (kr > 0.002) {
      const half = (Math.min(colW, G.titleW + 80) / 2) * outCubic(kr);
      line(g, cx - half, G.ruleY, cx + half, G.ruleY, rgba(A, 0.7 * kr));
      line(g, cx - half, G.ruleY - 3, cx - half, G.ruleY + 3, rgba(A, 0.7 * kr));
      line(g, cx + half, G.ruleY - 3, cx + half, G.ruleY + 3, rgba(A, 0.7 * kr));
    }
    // who created it
    if (c.creator) {
      const kl = prog('role'), kn = outCubic(prog('name'));
      if (kl > 0.002) text(g, 'CREATED BY', cx, G.roleY, { size: 12.5, weight: 600, spacing: 0.14, align: 'center', color: rgba(LABEL, 0.62 * kl), halo: 0 });
      if (kn > 0.002) G.nameLines.forEach((s, i) => text(g, s, cx, G.nameY + i * G.nameLead + (1 - kn) * 8, { size: G.nameSize, weight: 400, spacing: 0.01, family: SERIF, align: 'center', color: rgba(INK, 0.97 * kn), halo: 0 }));
    }
    // the extra lines: rows that open one after the other from the middle, with the Survey's flicker as each arrives
    G.rows.forEach((r, i) => {
      const rp = prog(`info${i}`);
      if (rp <= 0) return;
      const flick = rp < 0.45 ? 0.5 + 0.5 * hash(i + 7, Math.floor(t * 26)) : 1;
      const a = outCubic(rp) * flick;
      const half = (colW / 2) * outCubic(rp);
      line(g, cx - half, r.y, cx + half, r.y, rgba(LABEL, 0.12 * a));
      if (r.label) {
        text(g, r.label, cx - AXIS, r.y + 25, { size: 12.5, weight: 600, spacing: 0.14, align: 'right', color: rgba(LABEL, 0.62 * a), halo: 0 });
        r.lines.forEach((s, j) => text(g, s, cx + AXIS, r.y + 25 + j * 29, { size: 19, weight: 400, color: rgba(INK, 0.95 * a), halo: 0 }));
      } else r.lines.forEach((s, j) => text(g, s, cx, r.y + 25 + j * 29, { size: 19, weight: 400, align: 'center', color: rgba(INK, 0.95 * a), halo: 0 }));
    });
    g.restore();
  }

  // ---------------------------------------------------------------------------------------------------------------- the layer
  const FS = `
uniform sampler2D uHud;
uniform float uAlpha;
in vec2 vUv;
out vec4 o;
void main() {
  vec4 c = texture(uHud, vec2(vUv.x, 1.0 - vUv.y));  // premultiplied by the upload
  o = c * uAlpha;
}`;

  class Credits {
    constructor(ctx) {
      this.ctx = ctx;
      this.glu = ctx.glu;
      this.gl = ctx.glu.gl;
      this.plan = null;       // what to say and when (see plan)
      this.accent = null;     // the world's accent colour, as the HUD has it
      this.t = null;          // seconds since the card began; null = not shown
      this.cv = null; this.g = null; this.tex = null; this.program = null;
      this._sig = '';
      this.stats = { renders: 0, draws: 0 };
    }
    /** what the card says (opts.accent: the colour of its lines, normally the HUD's); returns its plan (its length is plan.seconds) */
    show(content, opts = {}) { this.plan = plan(content); this.accent = opts.accent || null; this._sig = ''; return this.plan; }
    /** seconds since the card began (the director's clock); null hides it, Infinity is everything that will be shown */
    seek(t) {
      if (t === null || t === undefined) { this.hide(); return; }
      this.t = t === Infinity ? (this.plan ? this.plan.shown : 0) : +t;
    }
    get active() { return this.t !== null && !!this.plan && this.t >= 0 && this.t <= this.plan.seconds; }
    hide() { this.t = null; this._sig = ''; this.dispose(); }

    _ensure(w, h) {
      const gl = this.gl;
      const W = Math.min(w, MAX_WIDTH), H = Math.max(2, Math.round((W * h) / w));
      if (!this.cv) { this.cv = document.createElement('canvas'); this.g = this.cv.getContext('2d'); }
      if (!this.program) this.program = WS.core.Passes.screen(this.glu, FS, { name: 'credits' });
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
        this._sig = '';
      }
    }

    /** composite the card over the finished picture (the last pass, after the HUD). Leaves the GL state as it found it. */
    render() {
      if (!this.active) return;
      const gl = this.gl, glu = this.glu;
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      if (!(w > 1 && h > 1)) return;
      this.stats.renders++;
      const prev = { unit: gl.getParameter(gl.ACTIVE_TEXTURE), program: gl.getParameter(gl.CURRENT_PROGRAM), current: glu.current, tex0: null };
      gl.activeTexture(gl.TEXTURE0);
      prev.tex0 = gl.getParameter(gl.TEXTURE_BINDING_2D);
      try {
        this._ensure(w, h);
        const p = this.plan, t = this.t;
        // it moves while it comes (the scan line, the cursor, the rows) and while it goes; at rest it is a still picture and is not drawn again
        const moving = t < p.shown + 0.6 || t > p.outAt - 0.05;
        const sig = moving ? `m${Math.round(t * 30)}` : 'hold';
        if (sig !== this._sig) {
          paint(this.g, this.cv.width, this.cv.height, p, t, this.accent);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.tex);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.cv);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.bindTexture(gl.TEXTURE_2D, null);
          this._sig = sig;
          this.stats.draws++;
        }
        glu.bindScreen(w, h);
        glu.blend('premultiplied');
        this.program.use().set({ uHud: { handle: this.tex }, uAlpha: 1 });
        glu.drawFullscreen();
      } finally {
        glu.resetState();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, prev.tex0);
        gl.activeTexture(prev.unit);
        gl.useProgram(prev.program);
        glu.current = prev.current;
      }
    }

    dispose() {
      if (this.tex) this.gl.deleteTexture(this.tex);
      this.tex = null; this.cv = null; this.g = null;
    }
  }

  Credits.plan = plan;
  Credits.paint = paint;
  Credits.clean = clean;
  Credits.rowOf = rowOf;
  Credits.TIMELINE = TL;
  WS.render.Credits = Credits;
})();
