// The generative tracks and the mapping from a world to a track. Each track is an endless composition: a seeded harmony
// (modes and chord sets chosen so that nothing clashes, voice-led so chords flow into each other), layers that enter one
// after another, and melodic fragments chosen from the harmony that is sounding at the moment each note is played. Same seed,
// same music; no two seeds alike. The engine (audio.js) turns the voice calls into sound.
//   A.define({id, name, mood, blurb, trim, room, delay, mix, prepare(rng) -> params, create(env, params) -> {advance(until)}})
// `env` = {rng, v (voices), t0, params, energyAt(t)}; a score only ever calls env.v.<voice>({t, ...}).
(function () {
  'use strict';
  const WS = window.WS;
  const A = WS.audio;

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const pc = (m) => ((Math.round(m) % 12) + 12) % 12;
  const circ = (a, b) => { const d = Math.abs(a - b) % 12; return Math.min(d, 12 - d); };

  // ------------------------------------------------------------------------------------------------ theory helpers
  const MODES = {
    ionian: [0, 2, 4, 5, 7, 9, 11], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10],
    dorian: [0, 2, 3, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], phrygian: [0, 1, 3, 5, 7, 8, 10],
  };
  /** chord shapes as scale-step offsets above the root degree: stacked thirds */
  const SEVENTH = [0, 2, 4, 6], NINTH = [0, 2, 4, 6, 8], ADD9 = [0, 2, 4, 8], SIXNINE = [0, 2, 6, 8];
  const degMidi = (tonic, mode, k) => tonic + 12 * Math.floor(k / 7) + mode[((k % 7) + 7) % 7];
  const scaleSet = (tonic, mode) => new Set(mode.map((s) => pc(tonic + s)));
  /** every pitch of the mode between lo and hi */
  function pitchesIn(tonic, mode, lo, hi) {
    const set = scaleSet(tonic, mode), out = [];
    for (let m = lo; m <= hi; m++) if (set.has(pc(m))) out.push(m);
    return out;
  }
  /** every pitch with one of these pitch classes between lo and hi */
  function pitchesOf(pcs, lo, hi) {
    const out = [];
    for (let m = lo; m <= hi; m++) if (pcs.includes(pc(m))) out.push(m);
    return out;
  }
  /** the note of pitch class `p` inside [lo, lo + 11] */
  const nearestPc = (p, lo) => lo + ((p - pc(lo) + 12) % 12);

  /**
   * Voice a chord: choose an octave for every pitch class so the notes move as little as possible from the previous voicing,
   * and avoid clusters (a semitone clash anywhere, a minor third low down) and huge gaps.
   */
  function voiceLead(pcs, prev, lo, hi) {
    const options = pcs.map((p) => pitchesOf([p], lo, hi));
    const pick = new Array(pcs.length);
    let best = null, bestCost = Infinity;
    (function rec(i) {
      if (i === pcs.length) {
        const s = pick.slice().sort((a, b) => a - b);
        let cost = 0;
        if (prev && prev.length) for (const m of s) cost += Math.min(...prev.map((q) => Math.abs(q - m)));
        for (let k = 1; k < s.length; k++) {
          const gap = s[k] - s[k - 1];
          if (gap < 2) cost += 8; else if (gap < 3 && s[k - 1] < 60) cost += 3;
          if (gap > 9) cost += (gap - 9) * 0.6;
        }
        cost += Math.abs((s[0] + s[s.length - 1]) / 2 - (lo + hi) / 2) * 0.25;
        if (cost < bestCost) { bestCost = cost; best = s; }
        return;
      }
      for (const m of options[i]) { pick[i] = m; rec(i + 1); }
    })(0);
    return best || pcs.map((p) => nearestPc(p, lo)).sort((a, b) => a - b);
  }

  /**
   * An endless chord timeline. `next(i, rng, prev)` returns {deg, shape, dur}; chords are built in order and cached, so any
   * layer can ask what is sounding at time t (`at`) or look ahead (`chord(i + 1)`) and always gets the same answer.
   */
  function harmony(o) {
    const chords = [];
    function build(i) {
      const r = o.rng.fork('chord' + i), prev = chords[i - 1];
      const spec = o.next(i, r, prev);
      const tones = spec.shape.map((s) => degMidi(o.tonic, o.mode, spec.deg + s));
      const pcs = tones.map(pc);
      chords[i] = {
        i, t: prev ? prev.t + prev.dur : o.t0, dur: spec.dur, deg: spec.deg, rootPc: pcs[0], fifthPc: pc(degMidi(o.tonic, o.mode, spec.deg + 4)), pcs,
        third: ((pcs[1] ?? pcs[0]) - pcs[0] + 12) % 12, voiced: voiceLead(pcs, prev ? prev.voiced : null, o.lo, o.hi),
      };
    }
    const api = {
      chord(i) { while (chords.length <= i) build(chords.length); return chords[i]; },
      at(t) {
        let i = Math.max(0, Math.min(chords.length - 1, 0));
        api.chord(0);
        i = chords.length - 1;
        while (i > 0 && chords[i].t > t) i--;
        while (api.chord(i).t + chords[i].dur <= t) i++;
        return chords[i];
      },
    };
    return api;
  }
  /** a cycle of progressions: each cycle of 4 chords follows a template that differs from the previous one */
  function progression(rng, templates) {
    const picks = [];
    const tpl = (c) => {
      while (picks.length <= c) {
        const k = picks.length, r = rng.fork('tpl' + k);
        picks.push(k === 0 ? Math.floor(r.next() * templates.length) : (picks[k - 1] + 1 + Math.floor(r.next() * (templates.length - 1))) % templates.length);
      }
      return templates[picks[c]];
    };
    return (i) => tpl(Math.floor(i / 4))[i % 4];
  }
  /** bass register note for a pitch class */
  const bassOf = (p, lo) => nearestPc(p, lo);

  /** pick one note: chord tones preferred, notes a semitone from a chord tone excluded, small steps preferred */
  function pickNote(rng, pcs, cands, last, o = {}) {
    const pairs = [];
    for (const m of cands) {
      const p = pc(m);
      let clash = false, tone = false;
      for (const q of pcs) { const d = circ(p, q); if (d === 0) tone = true; else if (d === 1) clash = true; }
      if (clash && !tone) continue;
      let w = tone ? (o.tone ?? 5) : (o.color ?? 1.2);
      if (last != null) { w *= Math.exp(-Math.abs(m - last) / (o.reach ?? 6)); if (m === last) w *= o.repeat ?? 0.15; }
      pairs.push([m, w]);
    }
    return pairs.length ? rng.weighted(pairs) : cands[Math.floor(rng.next() * cands.length)];
  }

  /** candidates that are not a minor second (or minor ninth) from any note that is sounding: a major seventh chord's own
   *  C and B must not become a rubbing pair when a melody note picks the B right beside the pad's C */
  const clearOf = (cands, voiced) => {
    const ok = cands.filter((m) => !voiced.some((v) => { const d = Math.abs(m - v); return d === 1 || d === 13; }));
    return ok.length ? ok : cands;
  };

  /** a layer: `fire(t)` plays what happens at its next time and returns the time to the following event */
  const layer = (first, fire) => ({ next: first, fire });
  /** one event per chord, at the chord's start */
  function chordLayer(H, fn) {
    let i = 0;
    return layer(H.chord(0).t, (t) => { fn(H.chord(i), i); i++; return H.chord(i).t - t; });
  }
  /**
   * One event per run of consecutive chords that share a root: fn(firstChord, totalDuration, index). Low notes of the same
   * pitch are held through such a run instead of being struck again: two copies of one low note crossfading at a fixed
   * phase difference can cancel each other for seconds.
   */
  function rootLayer(H, fn) {
    let i = 0;
    return layer(H.chord(0).t, (t) => {
      let len = 1, dur = H.chord(i).dur;
      while (len < 6 && H.chord(i + len).rootPc === H.chord(i).rootPc) { dur += H.chord(i + len).dur; len++; }
      fn(H.chord(i), dur, i);
      i += len;
      return H.chord(i).t - t;
    });
  }
  /**
   * A pedal tone that never changes pitch, played as one chunk after another. Each chunk starts a whole number of periods after
   * the last, so every copy of the tone (and its harmonics) is in phase and the overlap adds up smoothly instead of cancelling.
   * fn(startTime, isFirst) plays the voices of one chunk (give them `dur: chunk + overlap` and tune 0).
   */
  function pedalLayer(env, midi, chunk, fn) {
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    let start = env.t0, first = true;
    return layer(env.t0, () => {
      fn(start, first);
      first = false;
      const next = start + Math.round(chunk * f) / f, dt = next - start;
      start = next;
      return dt;
    });
  }
  /** the index near j of a ladder of pitches whose note fits the chord: a chord tone, or at least no semitone from one and clear of the pad */
  function fitIndex(ladder, j, c) {
    const ok = (m) => {
      if (c.voiced.some((q) => Math.abs(m - q) === 1 || Math.abs(m - q) === 13)) return false;
      const p = pc(m);
      let tone = false, clash = false;
      for (const q of c.pcs) { const d = circ(p, q); if (d === 0) tone = true; else if (d === 1) clash = true; }
      return tone || !clash;
    };
    for (const d of [0, 1, -1, 2, -2, 3, -3]) { const k = clamp(j + d, 0, ladder.length - 1); if (ok(ladder[k])) return k; }
    return clamp(j, 0, ladder.length - 1);
  }
  const scoreOf = (layers) => ({
    advance(until) {
      for (const L of layers) {
        let guard = 0;
        while (L.next < until && guard++ < 6000) { const dt = L.fire(L.next); L.next += Math.max(0.02, dt); }
      }
    },
  });
  /** consecutive earlier chords (up to 8) that contain the pitch m */
  function runBack(H, i, m) { let n = 0; while (n < 8 && i - n - 1 >= 0 && H.chord(i - n - 1).voiced.includes(m)) n++; return n; }
  /**
   * Pad notes of a chord: notes that stay in the next chord are held through it (up to `cap` chords) instead of being struck
   * again, so the harmony changes by the notes that move. Calls strike(m, t, dur, first, fast) for every note that starts.
   */
  function padNotes(H, c, i, rng, o, strike) {
    const cap = o.cap ?? 2;
    for (const m of c.voiced) {
      if (runBack(H, i, m) % cap !== 0) continue;
      let len = 1;
      while (len < cap && H.chord(i + len).voiced.includes(m)) len++;
      let dur = 0;
      for (let k = 0; k < len; k++) dur += H.chord(i + k).dur;
      // a note that leaves just before a neighbouring note arrives (a semitone, or a tone in the low register) must not ring
      // on beside it: it ends early and lets go fast, so the two never beat against each other
      const after = H.chord(i + len).voiced, near = m < 60 ? 2 : 1;
      const fast = after.some((n) => n !== m && !H.chord(i + len - 1).voiced.includes(n) && Math.abs(n - m) <= near);
      const stagger = rng.range(0, o.stagger ?? 2.2);
      strike(m, c.t + stagger, dur - stagger + (fast ? -0.8 : o.overlap ?? 2.5), i === 0, fast);
    }
  }
  /** slow wandering factor 0..1 (a section feel): different period per layer */
  const wander = (age, period, phase) => 0.5 + 0.5 * Math.sin((2 * Math.PI * age) / period + phase);
  const density = (e) => 0.55 + 0.9 * e;

  // ============================================================================================ 1 Weightless
  A.define({
    id: 'weightless', name: 'Weightless', mood: 'Serene, floating',
    blurb: 'Slow lydian harmonies under sparse glass chimes: calm, open and bright.',
    trim: 0.741,
    room: { tail: 7.5, pre: 0.025, hi0: 8200, hi1: 1700, dampTau: 2.8, wet: 0.9 },
    delay: { left: 0.52, right: 0.83, feedback: 0.4, tone: 3000, level: 0.7, toRoom: 0.4 },
    mix: {
      pad: { dry: 1, room: 0.5, lp: [1400, 9000] },
      sub: { dry: 1, room: 0.04 },
      chime: { dry: 0.75, room: 0.6, delay: 0.5 },
      swell: { dry: 0.8, room: 0.6 },
    },
    create(env) {
      const { rng, v, t0 } = env;
      const tonic = 48 + rng.pick([0, 2, 3, 5, 7, 8, 9, 10]);                 // C3 .. B-flat 3
      const mode = MODES.lydian;
      const degs = progression(rng.fork('prog'), [[0, 1, 0, 4], [0, 5, 1, 4], [0, 2, 1, 0], [0, 4, 5, 1], [0, 1, 6, 5], [0, 5, 4, 0]]);
      const H = harmony({
        rng: rng.fork('harm'), t0, tonic, mode, lo: 55, hi: 79,
        next(i, r) {
          const deg = degs(i);
          const shape = deg === 6 ? SEVENTH : r.chance(0.55) ? NINTH : r.chance(0.5) ? SEVENTH : SIXNINE;
          return { deg, shape, dur: i === 0 ? r.range(19, 23) : r.range(15, 22) };
        },
      });
      const layers = [];
      const rp = rng.fork('pad');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 2.4 }, (m, t, dur, first, fast) => {
        v.pad({ t, dur, midi: m, vel: rp.range(0.8, 1), attack: first ? 3.2 : rp.range(4.5, 6.5), release: fast ? 3.6 : rp.range(9, 12),
          cutoff: clamp(440 * Math.pow(2, (m - 69) / 12) * 8, 1500, 5000), cutoff0: 900, cutoffEnd: 1100, detune: rp.range(2.5, 5.5), flip: rp.chance(0.5), pan: rp.range(-0.3, 0.3) });
      })));
      layers.push(rootLayer(H, (c, dur) => v.sub({ t: c.t, dur: dur + 2, midi: bassOf(c.rootPc, 34), vel: 0.5, attack: 3.5, release: 7 })));
      const last = [null, null, null];
      [[6.3, 5, 74, 88, 0.7], [9.1, 14, 79, 93, 0.6], [13.7, 28, 67, 81, 0.55]].forEach(([period, from, lo, hi, p], k) => {
        const r = rng.fork('chime' + k), per = period * r.range(0.92, 1.08), pan = r.range(-0.65, 0.65), cands = pitchesIn(tonic, mode, lo, hi);
        layers.push(layer(t0 + from + r.range(0, 2), (t) => {
          const dens = p * density(env.energyAt(t)) * (0.7 + 0.6 * wander(t - t0, 80 + 27 * k, k * 2.1));
          if (r.chance(Math.min(0.95, dens))) {
            const c = H.at(t), m = pickNote(r, c.pcs, clearOf(cands, c.voiced), last[k]);
            last[k] = m;
            v.chime({ t, midi: m, vel: r.range(0.35, 0.75) * (k === 2 ? 0.8 : 1), decay: r.range(4.5, 7.5), pan: clamp(pan + r.range(-0.25, 0.25), -0.9, 0.9), bright: r.range(0.7, 1.1) });
          }
          return per * r.range(0.94, 1.06);
        }));
      });
      const rs = rng.fork('air'), rh = rng.fork('airhigh');
      layers.push(layer(t0 + 9, (t) => {
        v.swell({ t, dur: rs.range(11, 15), lo: 700, hi: 4500, q: 0.8, rise: 0.45, vel: 0.4, pan0: rs.range(-0.6, 0.6), pan1: rs.range(-0.6, 0.6), offset: rs.range(0, 9) });
        return rs.range(22, 34);
      }));
      layers.push(layer(t0 + 16, (t) => { // a breath of high air: the top of the spectrum, barely there
        v.swell({ t, dur: rh.range(9, 13), lo: 4200, hi: 9500, q: 0.6, rise: 0.5, vel: 0.5, pan0: rh.range(-0.7, 0.7), pan1: rh.range(-0.7, 0.7), offset: rh.range(0, 9) });
        return rh.range(17, 27);
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ 2 Abyss
  A.define({
    id: 'abyss', name: 'Abyss', mood: 'Dark, vast',
    blurb: 'Huge low drones, a slow wordless choir and overtones that breathe: cold, empty and enormous.',
    trim: 0.753,
    room: { tail: 9, pre: 0.03, hi0: 5200, hi1: 900, dampTau: 3.5, wet: 0.95, low: 120 },
    delay: { left: 1.3, right: 1.9, feedback: 0.5, tone: 1800, level: 0.45, toRoom: 0.5 },
    mix: {
      sub: { dry: 1, room: 0.05 },
      pad: { dry: 1, room: 0.3, lp: [260, 700] },
      choir: { dry: 0.8, room: 0.7, lp: [900, 6500] },
      overtones: { dry: 0.7, room: 0.8, delay: 0.2, lp: [600, 5200] },
      swell: { dry: 0.8, room: 0.7 },
      chime: { dry: 0.6, room: 0.9, delay: 0.3 },
    },
    create(env) {
      const { rng, v, t0 } = env;
      const tonic = 38 + rng.pick([0, 2, 3, 5, 7]);                             // D2 .. A2
      // roots never move by a semitone (the low drones would growl against each other while they overlap)
      const dorian = rng.chance(0.4), mode = dorian ? MODES.dorian : MODES.aeolian;
      const degs = progression(rng.fork('prog'), dorian ? [[0, 2, 3, 0], [0, 3, 6, 0], [0, 6, 3, 2], [0, 4, 3, 6]] : [[0, 5, 6, 0], [0, 2, 5, 6], [0, 3, 5, 0], [0, 6, 5, 3]]);
      const H = harmony({
        rng: rng.fork('harm'), t0, tonic, mode, lo: 50, hi: 69,
        next(i, r) { return { deg: degs(i), shape: r.pick([[0, 4, 7, 9], [0, 4, 6, 9], [0, 4, 7, 9]]), dur: i === 0 ? r.range(30, 36) : r.range(26, 38) }; },
      });
      const layers = [];
      layers.push(rootLayer(H, (c, dur) => {
        const m = bassOf(c.rootPc, 29);
        v.sub({ t: c.t, dur: dur + 3, midi: m, vel: 0.75, attack: 8, release: 12, tri: 0.55 });
        v.pad({ t: c.t + 1, dur: dur + 3, midi: m + 12, vel: 1.2, attack: 11, release: 14, waves: ['sawtooth', 'sawtooth'], cutoff: 420, cutoff0: 220, cutoffEnd: 260, spread: 0.5, detune: 5, bus: 'pad' });
      }));
      const rc = rng.fork('choir');
      const vowels = [['ah', 'oh'], ['oh', 'oo'], ['ah', 'eh'], ['oo', 'ah']];
      layers.push(chordLayer(H, (c, i) => {
        const vow = rc.pick(vowels), notes = c.voiced.length > 3 ? c.voiced.slice(0, 3).concat(c.voiced.length > 3 && rc.chance(0.5) ? [c.voiced[3]] : []) : c.voiced;
        notes.forEach((m, k) => {
          const start = (i === 0 ? 6 : 0) + rc.range(0, 3) + k * 0.8;
          v.choir({ t: c.t + start, dur: c.dur - start + 3, midi: m, vel: rc.range(0.38, 0.5) * (k === notes.length - 1 ? 0.8 : 1), attack: rc.range(8, 11), release: 12, vowel: vow[0], vowel2: vow[1], vibrato: 12, pan: rc.range(-0.5, 0.5) });
        });
      }));
      const ro = rng.fork('over');
      layers.push(chordLayer(H, (c, i) => {
        const major = c.third === 4, pool = major ? [3, 4, 5, 6, 8, 9, 10, 12] : [3, 4, 6, 8, 9, 12, 16];
        const pick = [];
        while (pick.length < 4) { const k = ro.pick(pool); if (!pick.includes(k)) pick.push(k); }
        pick.sort((a, b) => a - b);
        v.overtones({ t: c.t + (i === 0 ? 10 : 2), dur: c.dur + 3, midi: bassOf(c.rootPc, 38), partials: pick, vel: 0.72 * (0.7 + 0.6 * env.energyAt(c.t)), attack: 9, release: 12, rates: pick.map(() => ro.range(0.05, 0.15)), pans: pick.map(() => ro.range(-0.7, 0.7)) });
      }));
      const rs = rng.fork('swell');
      layers.push(layer(t0 + 14, (t) => {
        v.swell({ t, dur: rs.range(13, 17), lo: 200, hi: 800, q: 1.1, rise: 0.6, vel: 0.55, pan0: rs.range(-0.7, 0.7), pan1: rs.range(-0.7, 0.7), offset: rs.range(0, 9) });
        return rs.range(24, 40);
      }));
      const rb = rng.fork('bell');
      layers.push(layer(t0 + 45, (t) => {
        const c = H.at(t), cands = pitchesOf(c.pcs, 55, 67);
        v.chime({ t, midi: rb.pick(clearOf(cands, c.voiced)), vel: 0.22, decay: 11, bright: 0.2, pan: rb.range(-0.6, 0.6) });
        return rb.range(40, 70);
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ 3 Aurora
  A.define({
    id: 'aurora', name: 'Aurora', mood: 'Glassy, shimmering',
    blurb: 'Slow dorian arpeggios that scatter into ping-pong echoes over a warm pad: cold light on ice.',
    trim: 0.67,
    prepare: (rng) => ({ bpm: rng.pick([56, 58, 60, 62, 64, 66, 68]) }),
    room: { tail: 5.5, pre: 0.02, hi0: 9500, hi1: 2200, dampTau: 2.2, wet: 0.85 },
    delay: (p) => ({ left: (30 / p.bpm) * 1.5, right: (30 / p.bpm) * 2, feedback: 0.52, tone: 3600, level: 0.85, toRoom: 0.35 }),
    mix: {
      pad: { dry: 1, room: 0.5, lp: [1000, 6500] },
      sub: { dry: 1, room: 0.04 },
      pluck: { dry: 0.8, room: 0.45, delay: 0.7 },
      chime: { dry: 0.6, room: 0.6, delay: 0.6 },
    },
    create(env, params) {
      const { rng, v, t0 } = env;
      const e8 = 30 / params.bpm;
      const tonic = 38 + rng.pick([2, 4, 7, 9]);                                 // D2, E2, G2, A2
      const mode = MODES.dorian;
      const degs = progression(rng.fork('prog'), [[0, 3, 0, 6], [0, 2, 3, 4], [0, 6, 3, 0], [0, 4, 2, 3], [0, 1, 3, 0]]);
      const H = harmony({
        rng: rng.fork('harm'), t0, tonic, mode, lo: 52, hi: 76,
        next(i, r) { const deg = degs(i); return { deg, shape: deg === 1 || deg === 5 ? SEVENTH : r.chance(0.6) ? NINTH : SEVENTH, dur: i === 0 ? r.range(15, 19) : r.range(13, 20) }; },
      });
      const layers = [];
      const rp = rng.fork('pad');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 2.2 }, (m, t, dur, first, fast) => {
        v.pad({ t, dur, midi: m, vel: rp.range(0.65, 0.85), attack: first ? 3.4 : rp.range(6, 8), release: fast ? 3.6 : rp.range(9, 12), cutoff: clamp(440 * Math.pow(2, (m - 69) / 12) * 7, 1200, 4200), cutoff0: 800, cutoffEnd: 1000, detune: rp.range(2.5, 5.5), flip: rp.chance(0.5), pan: rp.range(-0.3, 0.3) });
      })));
      layers.push(rootLayer(H, (c, dur) => v.sub({ t: c.t, dur: dur + 2, midi: bassOf(c.rootPc, 38), vel: 0.42, attack: 4, release: 7 })));

      // the arpeggio: a slow walk over the chord's tones that sometimes repeats its previous bar
      const ra = rng.fork('arp');
      let k = 0, lastPitch = 72, dir = 1, bar = [], prevBar = null, repeat = false;
      layers.push(layer(t0 + 6, (t) => {
        const age = t - t0, e = env.energyAt(t), pos = k % 8;
        k++;
        if (pos === 0) { prevBar = bar.length ? bar : prevBar; bar = []; repeat = !!prevBar && ra.chance(0.45); }
        const c = H.at(t), cands = clearOf(pitchesOf(c.pcs, 60, 93), c.voiced);
        let m = null;
        if (repeat && ra.chance(0.85)) {
          const old = prevBar[pos];
          if (old != null) m = cands.reduce((b, x) => (Math.abs(x - old) < Math.abs(b - old) ? x : b), cands[0]);
        } else if (ra.chance((pos % 2 === 0 ? 0.92 : 0.62) * clamp(density(e), 0.4, 1.3))) {
          let idx = cands.reduce((b, x, j) => (Math.abs(x - lastPitch) < Math.abs(cands[b] - lastPitch) ? j : b), 0);
          idx += dir * (ra.chance(0.7) ? 1 : 2);
          if (idx < 0 || idx >= cands.length) { dir = -dir; idx = clamp(idx, 0, cands.length - 1); }
          if (ra.chance(0.12)) dir = -dir;
          m = cands[idx];
        }
        bar[pos] = m;
        if (m != null) {
          lastPitch = m;
          const accent = pos === 0 ? 0.85 : pos === 4 ? 0.7 : ra.range(0.42, 0.6);
          v.pluck({ t, midi: m, vel: accent * 1.15 * smooth(0, 22, age), decay: ra.range(1.8, 2.5), cutoff: 5000, cutoffEnd: 2600, sweep: 0.5, bright: 0.8 + 0.4 * e, wave: 'triangle', pan: Math.sin(k * 0.9) * 0.45 });
        }
        return e8;
      }));
      const rh = rng.fork('airhigh');
      layers.push(layer(t0 + 10, (t) => {
        v.swell({ t, dur: rh.range(8, 12), lo: 4500, hi: 10000, q: 0.6, rise: 0.5, vel: 0.5, pan0: rh.range(-0.8, 0.8), pan1: rh.range(-0.8, 0.8), offset: rh.range(0, 9) });
        return rh.range(14, 22);
      }));
      const rc = rng.fork('spark');
      layers.push(layer(t0 + 14, (t) => {
        const c = H.at(t);
        if (rc.chance(0.8 * density(env.energyAt(t)))) v.chime({ t, midi: pickNote(rc, c.pcs, clearOf(pitchesIn(tonic, mode, 84, 100), c.voiced), null), vel: rc.range(0.3, 0.52), decay: 3.2, bright: 1.2, pan: rc.range(-0.8, 0.8) });
        return rc.range(7, 15);
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ 4 Tidal
  A.define({
    id: 'tidal', name: 'Tidal', mood: 'Fluid, gentle',
    blurb: 'Rolled electric-piano chords and a few slow notes over rising and falling waves.',
    trim: 0.976,
    room: { tail: 6, pre: 0.02, hi0: 7800, hi1: 1800, dampTau: 2.4, wet: 0.85 },
    delay: { left: 0.57, right: 0.86, feedback: 0.46, tone: 3200, level: 0.75, toRoom: 0.4 },
    mix: {
      keys: { dry: 1, room: 0.5, delay: 0.45, pan: { rate: 0.19, depth: 0.5 } },
      pad: { dry: 1, room: 0.4, lp: [800, 3500] },
      sub: { dry: 1, room: 0.04 },
      swell: { dry: 1, room: 0.45 },
      chime: { dry: 0.7, room: 0.7, delay: 0.5 },
    },
    create(env) {
      const { rng, v, t0 } = env;
      const tonic = 48 + rng.pick([0, 2, 3, 5, 7, 8, 10]);
      const mode = MODES.ionian;
      const degs = progression(rng.fork('prog'), [[0, 3, 5, 1], [0, 5, 3, 4], [0, 3, 0, 5], [0, 1, 3, 0], [0, 5, 1, 3], [0, 3, 4, 0]]);
      const shapeOf = (deg) => (deg === 0 || deg === 1 || deg === 3 || deg === 5 ? NINTH : deg === 4 ? ADD9 : SEVENTH);
      const H = harmony({ rng: rng.fork('harm'), t0, tonic, mode, lo: 52, hi: 79, next(i, r) { const deg = degs(i); return { deg, shape: shapeOf(deg), dur: i === 0 ? r.range(18, 22) : r.range(15, 21) }; } });
      const layers = [];
      const rk = rng.fork('keys'), rmel = rng.fork('melody');
      layers.push(chordLayer(H, (c, i) => {
        const gap = rk.range(0.22, 0.36);
        c.voiced.forEach((m, k) => v.keys({ t: c.t + (i === 0 ? 1.2 : 0) + k * gap, midi: m, vel: rk.range(0.6, 0.78) * (1 - 0.06 * k), decay: rk.range(5, 6.5), pan: rk.range(-0.4, 0.4), bright: rk.range(0.8, 1) }));
      }));
      const pent = pitchesIn(tonic, [0, 2, 4, 7, 9], 67, 86);
      let lastMelody = null;
      layers.push(layer(t0 + 8, (t) => {
        const c = H.at(t), e = env.energyAt(t), r = rmel;
        if (r.chance(clamp(0.75 * density(e), 0.2, 0.95))) {
          let m = pickNote(r, c.pcs, clearOf(pent, c.voiced), lastMelody, { tone: 4, color: 2 });
          lastMelody = m;
          const figure = r.chance(0.24) ? 3 : 1;
          for (let n = 0; n < figure; n++) {
            v.keys({ t: t + n * r.range(0.33, 0.45), midi: m, vel: r.range(0.45, 0.65) * (1 - 0.18 * n), decay: 4.5, pan: r.range(-0.5, 0.5), bright: 0.7 });
            const down = clearOf(pent, c.voiced).filter((x) => x < m && circ(pc(x), c.pcs[0]) !== 1);
            m = down.length ? down[Math.max(0, down.length - 1 - (r.chance(0.4) ? 1 : 0))] : m;
          }
        }
        return r.range(3.4, 6.8);
      }));
      const rp = rng.fork('pad');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 2 }, (m, t, dur, first, fast) => {
        if (m > 70) return;
        v.pad({ t, dur, midi: m, vel: 0.5, attack: first ? 3.5 : 6, release: fast ? 3.6 : 10, waves: ['triangle', 'sine'], cutoff: 1400, cutoff0: 700, cutoffEnd: 800, detune: rp.range(2, 4), flip: rp.chance(0.5) });
      })));
      layers.push(rootLayer(H, (c, dur) => v.sub({ t: c.t, dur: dur + 2, midi: bassOf(c.rootPc, 34), vel: 0.42, attack: 3.5, release: 7 })));
      [[2, 1], [7, -1]].forEach(([from, side], n) => {
        const rw = rng.fork('wave' + n);
        layers.push(layer(t0 + from, (t) => {
          const dur = rw.range(8, 11.5);
          v.swell({ t, dur, lo: 380, hi: 2000, q: 0.7, rise: 0.38, vel: 0.39 * smooth(0, 8, t - t0), pan0: -0.6 * side, pan1: 0.6 * side, offset: rw.range(0, 9) });
          return rw.range(9.5, 12.5);
        }));
      });
      const rd = rng.fork('drops'), high = pitchesIn(tonic, [0, 2, 4, 7, 9], 91, 103);
      layers.push(layer(t0 + 12, (t) => {
        if (rd.chance(0.7)) v.chime({ t, midi: pickNote(rd, H.at(t).pcs, clearOf(high, H.at(t).voiced), null), vel: rd.range(0.3, 0.52), decay: 0.9, bright: 0.25, pan: rd.range(-0.8, 0.8) });
        return rd.range(6, 14);
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ 5 Ember
  A.define({
    id: 'ember', name: 'Ember', mood: 'Warm, smouldering',
    blurb: 'Thick detuned pads that open and close like breathing, a distant lead and the crackle of embers.',
    trim: 0.718,
    room: { tail: 5.5, pre: 0.02, hi0: 5500, hi1: 1100, dampTau: 2.6, wet: 0.75, low: 140 },
    delay: { left: 0.62, right: 0.93, feedback: 0.4, tone: 2200, level: 0.6, toRoom: 0.4 },
    mix: {
      pad: { dry: 1, room: 0.35, lp: [600, 5500] },
      sub: { dry: 1, room: 0.03 },
      lead: { dry: 0.8, room: 0.6, delay: 0.4 },
      crackle: { dry: 1, room: 0.15 },
    },
    create(env) {
      const { rng, v, t0 } = env;
      const tonic = 36 + rng.pick([0, 2, 4, 5, 7, 9]);                          // C2 .. A2
      const mode = MODES.aeolian;
      const degs = progression(rng.fork('prog'), [[0, 5, 2, 6], [0, 3, 5, 6], [0, 5, 3, 4], [0, 2, 5, 3], [0, 6, 5, 0]]);
      const shapeOf = (deg, r) => (deg === 4 ? SEVENTH : deg === 6 ? (r.chance(0.5) ? SEVENTH : ADD9) : r.chance(0.55) ? NINTH : SEVENTH);
      const H = harmony({ rng: rng.fork('harm'), t0, tonic, mode, lo: 50, hi: 74, next(i, r) { const deg = degs(i); return { deg, shape: shapeOf(deg, r), dur: i === 0 ? r.range(22, 26) : r.range(20, 28) }; } });
      const layers = [];
      const rp = rng.fork('pad');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 3, cap: 1 }, (m, t, dur, first, fast) => {
        const f = 440 * Math.pow(2, (m - 69) / 12);
        v.pad({ t, dur, midi: m, vel: rp.range(0.6, 0.8), attack: first ? 4 : 7, release: fast ? 4 : 11, waves: ['sawtooth', 'sawtooth', 'triangle'], detune: rp.range(3, 7), flip: rp.chance(0.5), cutoff: clamp(f * 11, 1200, 3200), cutoff0: 420, cutoffEnd: 600, q: 0.8, spread: 0.8 });
      })));
      layers.push(rootLayer(H, (c, dur) => v.sub({ t: c.t, dur: dur + 3, midi: bassOf(c.rootPc, 31), vel: 0.5, attack: 4, release: 8, tri: 0.6 })));
      const rcr = rng.fork('crackle');
      layers.push(layer(t0 + 2, (t) => {
        const n = rcr.int(1, 3), more = density(env.energyAt(t));
        for (let k = 0; k < n; k++) v.crackle({ t: t + k * rcr.range(0.02, 0.12), vel: rcr.range(0.15, 0.5), freq: rcr.range(2200, 6000), pan: rcr.range(-0.9, 0.9), offset: rcr.range(0, 9), tau: rcr.range(0.004, 0.012) });
        return rcr.range(0.45, 2.4) / more;
      }));
      const rl = rng.fork('lead');
      layers.push(layer(t0 + 28, (t) => {
        const c = H.at(t), cands = clearOf(pitchesIn(tonic, [0, 2, 3, 5, 7, 8, 10], 60, 79), c.voiced), count = rl.int(3, 4);
        let m = pickNote(rl, c.pcs, cands, null, { tone: 4, color: 1 }), at = t;
        for (let n = 0; n < count; n++) {
          const last = n === count - 1, len = last ? rl.range(4.5, 6) : rl.range(1.8, 3);
          v.lead({ t: at, dur: len, midi: m, vel: rl.range(0.56, 0.76), attack: rl.range(0.35, 0.6), release: 3, cutoff: 2200, pan: rl.range(-0.3, 0.3) });
          at += rl.range(1.9, 3.4);
          const near = cands.filter((x) => Math.abs(x - m) <= 4 && x !== m);
          m = last ? m : pickNote(rl, c.pcs, near.length ? near : cands, m, { tone: 3, color: 1.2, reach: 3 });
        }
        return rl.range(22, 36);
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ 6 Transit
  A.define({
    id: 'transit', name: 'Transit', mood: 'Pulsing, in motion',
    blurb: 'A slow filtered pulse that drifts over wide pads: momentum without hurry.',
    trim: 0.744,
    prepare: (rng) => ({ bpm: rng.pick([66, 68, 70, 72, 74, 76]), dorian: rng.chance(0.5) }),
    room: { tail: 5.2, pre: 0.02, hi0: 8000, hi1: 1800, dampTau: 2.2, wet: 0.7 },
    delay: (p) => ({ left: (30 / p.bpm) * 1.5, right: 60 / p.bpm, feedback: 0.4, tone: 2800, level: 0.7, toRoom: 0.3 }),
    mix: {
      pad: { dry: 1, room: 0.35, lp: [700, 3200] },
      sub: { dry: 1, room: 0.03 },
      bass: { dry: 0.9, room: 0.25, delay: 0.55 },
      chime: { dry: 0.6, room: 0.6, delay: 0.6 },
    },
    create(env, params) {
      const { rng, v, t0 } = env;
      const beat = 60 / params.bpm, e8 = beat / 2, bar = beat * 4;
      const tonic = 36 + rng.pick([9, 0, 2, 4, 7]);                              // A1, C2, D2, E2, G2
      const mode = params.dorian ? MODES.dorian : MODES.aeolian;
      const degs = progression(rng.fork('prog'), params.dorian ? [[0, 3, 0, 6], [0, 6, 3, 0], [0, 2, 3, 6]] : [[0, 5, 2, 6], [0, 3, 5, 6], [0, 5, 3, 4]]);
      const H = harmony({ rng: rng.fork('harm'), t0, tonic, mode, lo: 48, hi: 72, next(i, r) { return { deg: degs(i), shape: r.chance(0.6) ? SEVENTH : NINTH, dur: bar * 4 }; } });
      const layers = [];
      const rp = rng.fork('pad');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 1.2, overlap: 1.5 }, (m, t, dur, first, fast) => {
        v.pad({ t, dur, midi: m, vel: rp.range(0.8, 1), attack: first ? 2.6 : 3.2, release: fast ? 2.4 : 5, waves: ['sawtooth', 'sawtooth'], detune: 10, cutoff: clamp(440 * Math.pow(2, (m - 69) / 12) * 5, 1000, 2400), cutoff0: 600, cutoffEnd: 800, spread: 0.65 });
      })));
      let barIndex = 0;
      layers.push(layer(t0 + bar * 1, () => {
        v.sub({ t: t0 + bar * (1 + barIndex), dur: beat * 1.6, midi: bassOf(H.at(t0 + bar * (1 + barIndex)).rootPc, 31), vel: 0.7, attack: 0.06, release: 0.9, tri: 0.2 });
        barIndex++;
        return bar;
      }));
      // the sequence: 16 eighth-note steps; each repeat keeps most of the last pattern and re-rolls a few steps
      const rs = rng.fork('seq'), rg = rng.fork('ghost');
      const PLAY = [0.95, 0.35, 0.6, 0.35, 0.85, 0.3, 0.55, 0.4, 0.9, 0.35, 0.6, 0.3, 0.8, 0.3, 0.55, 0.45];
      const ACCENT = [1, 0.5, 0.65, 0.5, 0.8, 0.5, 0.62, 0.52, 0.9, 0.5, 0.65, 0.5, 0.75, 0.5, 0.6, 0.55];
      let step = 0, pattern = null, shift = 0;
      const roll = (c, s, r) => {
        const roles = [[c.pcs[0], 5], [c.pcs[2], 3], [c.pcs[1], 1.4], [c.pcs[3] ?? c.pcs[0], 1.4], [c.pcs[0], 2]];
        const [pcv] = r.weighted(roles.map((x, k) => [[x[0], k], x[1]]));
        const octave = r.weighted([[0, 4], [12, 2.2], [-12, 0.8]]);
        return { m: clamp(nearestPc(pcv, 40) + octave, 34, 64), s };
      };
      layers.push(layer(t0 + bar * 2, (t) => {
        const pos = step % 16, age = t - t0, e = env.energyAt(t), c = H.at(t);
        if (pos === 0) {
          // every fourth repeat is a new section: a different rhythmic emphasis and a fresh pattern; in between a third of the steps change
          const section = Math.floor(step / 64) !== Math.floor((step - 1) / 64) || !pattern;
          if (section) shift = rs.pick([0, 0, 2, 4, 6, 8, 10]);
          const next = new Array(16);
          for (let s = 0; s < 16; s++) next[s] = pattern && !section && !rs.chance(0.35) ? pattern[s] : rs.chance(PLAY[(s + shift) % 16]) ? roll(c, s, rs) : null;
          pattern = next;
        }
        step++;
        const gate = rs.next(), ghost = rg.next();   // always drawn: the streams do not depend on what is played
        let note = pattern[pos];
        if (note && gate > clamp(0.55 + 0.9 * e, 0, 1)) note = null;                       // calmer: some notes drop out
        else if (!note && !pattern[pos] && ghost < Math.max(0, e - 0.5) * 0.8) note = roll(c, pos, rg);   // busier: soft extra notes
        if (note) {
          const m = fitNote(c, note.m);
          const base = 460 * Math.pow(2.6, e) * (0.75 + 0.5 * wander(age, 47, 0.7));
          v.bass({ t, midi: m, vel: ACCENT[pos] * smooth(0, 18, age) * (0.8 + 0.4 * e), dur: e8 * rs.range(0.6, 0.95), cutoff: base, res: 3.2, sweep: 1.8, pan: (pos % 2 ? 0.2 : -0.2) });
        }
        return e8;
      }));
      // a four note bell figure, restated every four bars with small changes
      const rm = rng.fork('motif'), motif = [0, 2, 3, 1].map(() => rm.int(0, 4));
      layers.push(layer(t0 + bar * 8, (t) => {
        const c = H.at(t), cands = clearOf(pitchesOf(c.pcs, 72, 91), c.voiced);
        let m = rm.pick(cands);
        for (let n = 0; n < 4; n++) {
          const target = cands[clamp(Math.round(cands.indexOf(m) + (motif[n] - 2) * (rm.chance(0.8) ? 1 : 2)), 0, cands.length - 1)];
          v.chime({ t: t + n * e8 * 1.5, midi: target, vel: rm.range(0.26, 0.44), decay: 2.6, bright: 0.9, pan: rm.range(-0.6, 0.6) });
          m = target;
        }
        return bar * 4;
      }));
      return scoreOf(layers);
    },
  });
  /** the pitch of `m` moved to the nearest chord tone that does not rub against the pad (sequence notes always follow the harmony) */
  function fitNote(c, m) {
    let best = m, bestD = Infinity;
    for (let d = -6; d <= 6; d++) {
      const x = m + d;
      if (!c.pcs.includes(pc(x)) || c.voiced.some((v) => Math.abs(x - v) === 1 || Math.abs(x - v) === 13)) continue;
      if (Math.abs(d) < bestD) { best = x; bestD = Math.abs(d); }
    }
    return bestD === Infinity ? m : best;
  }

  // ============================================================================================ 7 Belt
  A.define({
    id: 'belt', name: 'Belt', mood: 'Wistful, sparse',
    blurb: 'A lonely felt piano between long silences, a cold pad and a deep pedal tone that breathes.',
    trim: 0.91,
    room: { tail: 10, pre: 0.04, hi0: 4800, hi1: 800, dampTau: 4, wet: 1, low: 130 },
    delay: { left: 0.9, right: 1.35, feedback: 0.5, tone: 2000, level: 0.5, toRoom: 0.5 },
    mix: {
      piano: { dry: 0.85, room: 0.75, delay: 0.3 },
      pad: { dry: 1, room: 0.5, lp: [800, 3600] },
      sub: { dry: 1, room: 0.05 },
      swell: { dry: 0.8, room: 0.6 },
    },
    create(env) {
      const { rng, v, t0 } = env;
      const tonicPc = rng.pick([0, 2, 3, 5, 7, 9]), tonic = 36 + tonicPc;
      const dorian = rng.chance(0.35), mode = dorian ? MODES.dorian : MODES.aeolian;
      const degs = progression(rng.fork('prog'), dorian ? [[0, 6, 3, 0], [0, 2, 6, 3], [0, 3, 6, 4]] : [[0, 5, 2, 6], [0, 6, 5, 6], [0, 5, 6, 0], [0, 2, 5, 6]]);
      const shapes = [[0, 4, 8], [0, 2, 4, 8], [0, 2, 4, 6, 8], [0, 2, 4, 6]];
      const H = harmony({ rng: rng.fork('harm'), t0, tonic, mode, lo: 50, hi: 74, next(i, r) { return { deg: degs(i), shape: r.pick(shapes), dur: i === 0 ? r.range(26, 30) : r.range(24, 34) }; } });
      const layers = [];
      // the pedal: the tonic, swelling and ebbing very slowly
      layers.push(pedalLayer(env, bassOf(tonicPc, 29), 70, (t, first) => v.sub({ t, dur: 70, midi: bassOf(tonicPc, 29), vel: 0.55, attack: first ? 5 : 4, release: 6, tri: 0.45, tune: 0, breath: 0.055, breathDepth: 0.22 })));
      // cold glassy pad over it
      const rp = rng.fork('pad');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 3.5, overlap: 3 }, (m, t, dur, first, fast) => {
        const f = 440 * Math.pow(2, (m - 69) / 12);
        v.pad({ t, dur, midi: m, vel: rp.range(0.7, 0.9), attack: first ? 5 : rp.range(8, 11), release: fast ? 4 : rp.range(12, 15), waves: ['triangle', 'sawtooth'], waveGains: [1, 0.4],
          cutoff: clamp(f * 5, 800, 2600), cutoff0: 500, cutoffEnd: 700, detune: rp.range(3, 6), flip: rp.chance(0.5), spread: 0.9, pan: rp.range(-0.3, 0.3) });
      })));
      // the left hand: an open fifth under every new chord
      const rl = rng.fork('left');
      layers.push(chordLayer(H, (c, i) => {
        const nearest = (list, target) => list.reduce((b, x) => (Math.abs(x - target) < Math.abs(b - target) ? x : b), list[0]);
        const root = nearest(clearOf(pitchesOf([c.rootPc], 38, 52), c.voiced), 44), fifth = nearest(clearOf(pitchesOf([c.fifthPc], 42, 58), c.voiced), 50);
        v.piano({ t: c.t + (i === 0 ? 3 : 0.6), midi: root, vel: rl.range(0.32, 0.4), decay: 9.5, bright: 0.7 });
        v.piano({ t: c.t + (i === 0 ? 3.9 : 1.5), midi: fifth, vel: rl.range(0.26, 0.34), decay: 9, bright: 0.7 });
      }));
      // the right hand: short falling fragments with long silences between them
      const rf = rng.fork('piano'), ladder = pitchesIn(tonic, mode, 55, 84);
      const MOTIFS = [[0, -1, -2], [0, 2, 1, -1], [0, -2, -1, -3], [0, 4, 3, 1], [0, -1, 1, -2], [0, 1, -1]];
      let lastM = 67;
      layers.push(layer(t0 + 7 + rf.range(0, 3), (t) => {
        const age = t - t0, e = env.energyAt(t), c = H.at(t);
        if (rf.chance(clamp((0.4 + 0.5 * wander(age, 150, 0.9)) * density(e), 0.12, 0.95))) {
          const m0 = pickNote(rf, c.pcs, clearOf(ladder, c.voiced), lastM, { tone: 5, color: 0.3, reach: 5 }), idx = ladder.indexOf(m0), motif = rf.pick(MOTIFS), n = rf.int(2, motif.length);
          let at = t;
          for (let k = 0; k < n; k++) {
            const j = fitIndex(ladder, idx + motif[k], c);
            v.piano({ t: at, midi: ladder[j], vel: (0.62 - 0.08 * k) * rf.range(0.88, 1.1), bright: 0.9, pan: rf.range(-0.15, 0.15) });
            lastM = ladder[j];
            at += rf.range(1.7, 3.3);
          }
        }
        return rf.range(9, 20) * (1.3 - 0.6 * env.energyAt(t));
      }));
      const rh = rng.fork('dust');
      layers.push(layer(t0 + 14, (t) => { // a little dust in the light: a very quiet high swell now and then
        v.swell({ t, dur: rh.range(9, 13), lo: 3200, hi: 8200, q: 0.6, rise: 0.5, vel: 0.35, pan0: rh.range(-0.8, 0.8), pan1: rh.range(-0.8, 0.8), offset: rh.range(0, 9) });
        return rh.range(20, 32);
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ 8 Outpost
  A.define({
    id: 'outpost', name: 'Outpost', mood: 'Cold, humming',
    blurb: 'A machine hum and a slow low pulse under cold pads, with sonar pings and distant metal: tense but beautiful.',
    trim: 0.908,
    prepare: (rng) => ({ bpm: rng.pick([42, 44, 46, 48, 50]) }),
    room: { tail: 9, pre: 0.03, hi0: 5200, hi1: 1000, dampTau: 3.6, wet: 0.9, low: 140 },
    delay: (p) => ({ left: (60 / p.bpm) * 1.5, right: (60 / p.bpm) * 2.25, feedback: 0.55, tone: 2400, level: 0.7, toRoom: 0.5 }),
    mix: {
      hum: { dry: 1, room: 0.15, lp: [400, 1400] },
      pad: { dry: 1, room: 0.5, lp: [900, 3800] },
      sub: { dry: 1, room: 0.04 },
      boom: { dry: 1, room: 0.3 },
      ping: { dry: 0.7, room: 0.7, delay: 0.8 },
      swell: { dry: 0.8, room: 0.5 },
      riser: { dry: 0.7, room: 0.8 },
    },
    create(env, params) {
      const { rng, v, t0 } = env;
      const beat = 60 / params.bpm;
      const tonicPc = rng.pick([9, 2, 4, 0, 7]), tonic = 36 + tonicPc, pedal = bassOf(tonicPc, 31);
      const dorian = rng.chance(0.4), mode = dorian ? MODES.dorian : MODES.aeolian;
      const degs = progression(rng.fork('prog'), dorian ? [[0, 6, 3, 6], [0, 3, 6, 0], [0, 6, 0, 3]] : [[0, 6, 5, 6], [0, 5, 6, 0], [0, 6, 3, 6], [0, 3, 6, 5]]);
      const H = harmony({ rng: rng.fork('harm'), t0, tonic, mode, lo: 57, hi: 79, next(i, r) { return { deg: degs(i), shape: r.pick([[0, 4, 8], [0, 2, 4, 8], [0, 2, 4]]), dur: i === 0 ? r.range(24, 28) : r.range(22, 32) }; } });
      const layers = [];
      layers.push(pedalLayer(env, pedal, 80, (t, first) => v.sub({ t, dur: 80, midi: pedal, vel: 0.32, attack: first ? 5 : 4, release: 6, tri: 0.5, tune: 0, breath: 0.04, breathDepth: 0.2 })));
      // the hum: two detuned saws and a square through a resonant low-pass, an octave above the pedal; it beats slowly against itself
      const rh = rng.fork('hum');
      layers.push(chordLayer(H, (c, i) => v.pad({ t: c.t, dur: c.dur + 3, midi: pedal + 12, vel: 0.9, attack: i === 0 ? 5 : 9, release: 12, waves: ['sawtooth', 'square'], waveGains: [1, 0.45], detune: 3, flip: rh.chance(0.5),
        cutoff: 280, cutoff0: 200, cutoffEnd: 230, q: 1.6, spread: 0.5, bus: 'hum' })));
      // cold, glassy pad: sus and add-nine voicings
      const rp = rng.fork('pad');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 3 }, (m, t, dur, first, fast) => {
        v.pad({ t, dur, midi: m, vel: rp.range(0.5, 0.7), attack: first ? 5 : rp.range(7, 10), release: fast ? 4 : rp.range(11, 14), waves: ['triangle', 'sine'], waveGains: [1, 0.7],
          cutoff: 2200, cutoff0: 900, cutoffEnd: 1200, detune: rp.range(2.5, 5), flip: rp.chance(0.5), spread: 0.9, pan: rp.range(-0.3, 0.3) });
      })));
      // the slow pulse: a soft low thump, steady with a rare missed beat, fading in after the intro
      const rt = rng.fork('throb'), ACC = [1, 0.5, 0.75, 0.5];
      let step = 0;
      layers.push(layer(t0 + 8, (t) => {
        const age = t - t0, e = env.energyAt(t), acc = ACC[step % 4];
        step++;
        if (!rt.chance(0.08)) v.boom({ t: t + rt.range(-0.012, 0.012), midi: pedal + 12, vel: 0.5 * acc * smooth(8, 32, age) * (0.55 + 0.45 * wander(age, 90, 0.4)) * (0.7 + 0.6 * e), dur: 1.1, drop: 0.7, thump: 0.3 });
        return beat;
      }));
      // sonar: a ping now and then, sometimes answered a little lower
      const rs = rng.fork('sonar'), high = pitchesIn(tonic, mode, 79, 96);
      layers.push(layer(t0 + 11, (t) => {
        const c = H.at(t), m = pickNote(rs, c.pcs, clearOf(high, c.voiced), null, { tone: 4, color: 1 }), pan = rs.range(-0.8, 0.8);
        v.ping({ t, midi: m, vel: rs.range(0.35, 0.55), decay: 3.4, chirp: 0.04, pan });
        const below = clearOf(high.filter((x) => x < m - 2), c.voiced);
        if (rs.chance(0.3) && below.length) v.ping({ t: t + rs.range(0.8, 1.3), midi: pickNote(rs, c.pcs, below, m, { reach: 8 }), vel: rs.range(0.2, 0.32), decay: 3, chirp: 0.03, pan: -pan * 0.6 });
        return rs.range(13, 26) * (1.3 - 0.6 * env.energyAt(t));
      }));
      // distant metal: a struck hull ringing with slow beats
      const rm = rng.fork('metal'), low = pitchesIn(tonic, mode, 45, 62);
      layers.push(layer(t0 + 40, (t) => {
        v.ping({ t, midi: rm.pick(low), ratios: [1, 1.57, 2.2, 3.12, 4.38, 5.93], amps: [1, 0.8, 0.6, 0.45, 0.3, 0.2], decay: 6.5, beat: 0.7, vel: 0.35, chirp: 0, click: 0.6, pan: rm.range(-0.7, 0.7), offset: rm.range(0, 9) });
        return rm.range(35, 60);
      }));
      const rr = rng.fork('rumble');
      layers.push(layer(t0 + 8, (t) => {
        v.swell({ t, type: 'lowpass', dur: rr.range(16, 22), lo: 120, hi: 420, q: 0.7, rise: 0.5, vel: 0.5, pan0: rr.range(-0.5, 0.5), pan1: rr.range(-0.5, 0.5), offset: rr.range(0, 9) });
        return rr.range(22, 36);
      }));
      // now and then a riser that ends in a low boom
      const rb = rng.fork('rise');
      layers.push(layer(t0 + 52, (t) => {
        v.riser({ t, dur: 7, lo: 200, hi: 2800, vel: 0.4, pan: rb.range(-0.4, 0.4), offset: rb.range(0, 9) });
        v.boom({ t: t + 7, midi: pedal + 12, vel: 0.7, dur: 5, drop: 0.5 });
        return rb.range(70, 110);
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ 9 Cathedral
  A.define({
    id: 'cathedral', name: 'Cathedral', mood: 'Vast, choral',
    blurb: 'Choir and strings swell very slowly over an organ-like drone; now and then a rising noise ends in a low boom.',
    trim: 0.525,
    room: { tail: 12, pre: 0.05, hi0: 5200, hi1: 900, dampTau: 4.6, wet: 1, low: 110 },
    delay: { left: 1.4, right: 2.1, feedback: 0.45, tone: 2000, level: 0.35, toRoom: 0.6 },
    mix: {
      sub: { dry: 1, room: 0.05 },
      pad: { dry: 0.9, room: 0.7, lp: [1000, 4200] },
      choir: { dry: 0.8, room: 0.8, lp: [1400, 6000] },
      overtones: { dry: 0.7, room: 0.8 },
      boom: { dry: 1, room: 0.5 },
      riser: { dry: 0.7, room: 0.9 },
    },
    create(env) {
      const { rng, v, t0 } = env;
      const tonicPc = rng.pick([2, 4, 5, 7, 9, 0]), tonic = 36 + tonicPc, pedal = bassOf(tonicPc, 31);
      const dorian = rng.chance(0.45), mode = dorian ? MODES.dorian : MODES.aeolian;
      const degs = progression(rng.fork('prog'), dorian ? [[0, 3, 6, 3], [0, 6, 3, 0], [0, 2, 3, 6]] : [[0, 5, 2, 6], [0, 6, 5, 6], [0, 2, 6, 5], [0, 5, 6, 0]]);
      const H = harmony({ rng: rng.fork('harm'), t0, tonic, mode, lo: 43, hi: 76, next(i, r) { return { deg: degs(i), shape: r.pick([[0, 2, 4], [0, 4, 8], [0, 2, 4, 6], [0, 2, 4, 8]]), dur: i === 0 ? r.range(40, 46) : r.range(38, 52) }; } });
      const layers = [];
      // an organ-like drone: the pedal with a few of its harmonics (no major third: the key may be minor), handed on in phase
      const ro = rng.fork('organ'), partials = [2, 3, 4, 6];
      layers.push(pedalLayer(env, pedal, 80, (t, first) => {
        v.sub({ t, dur: 80, midi: pedal, vel: 0.45, attack: first ? 5 : 4, release: 6, tri: 0.5, tune: 0, breath: 0.05, breathDepth: 0.2 });
        v.overtones({ t, dur: 80, midi: pedal, partials, vel: 0.55, attack: first ? 6 : 4, release: 6, rates: partials.map(() => ro.range(0.05, 0.12)), pans: partials.map(() => ro.range(-0.5, 0.5)) });
      }));
      // strings: wide, slow-bowed saw ensemble
      const rp = rng.fork('strings');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 4, overlap: 4 }, (m, t, dur, first, fast) => {
        const f = 440 * Math.pow(2, (m - 69) / 12);
        v.pad({ t, dur, midi: m, vel: rp.range(0.53, 0.67), attack: first ? 6 : rp.range(11, 15), release: fast ? 5 : 14, waves: ['sawtooth', 'sawtooth'], detune: 9, flip: rp.chance(0.5),
          cutoff: clamp(f * 5, 700, 2400), cutoff0: 450, cutoffEnd: 650, spread: 1, pan: rp.range(-0.3, 0.3) });
      })));
      // choir: the upper voices of the chord, vowels drifting between two shapes
      const rc = rng.fork('choir'), vowels = [['ah', 'oh'], ['oh', 'oo'], ['ah', 'eh'], ['oo', 'ah']];
      layers.push(chordLayer(H, (c, i) => {
        const vow = rc.pick(vowels), notes = c.voiced.filter((m) => m >= 55).slice(-4);
        notes.forEach((m, k) => {
          const start = (i === 0 ? 3 : 0) + rc.range(0, 4) + k * 1.2;
          v.choir({ t: c.t + start, dur: c.dur - start + 4, midi: m, vel: rc.range(0.48, 0.65), attack: rc.range(12, 16), release: 16, vowel: vow[0], vowel2: vow[1], vibrato: 12, pan: rc.range(-0.6, 0.6) });
        });
      }));
      // a rising noise that ends in a low boom as the harmony changes (most of the time)
      const rb = rng.fork('boom');
      let ci = 1;
      layers.push(layer(H.chord(1).t - 8.5, (t) => {
        const c = H.chord(ci);
        if (rb.chance(0.65)) {
          v.riser({ t: c.t - 8, dur: 8, lo: 180, hi: 2600, vel: 0.4, pan: rb.range(-0.4, 0.4), offset: rb.range(0, 9) });
          v.boom({ t: c.t, midi: pedal + 12, vel: 0.75, dur: 6, drop: 0.5 });
        }
        ci++;
        return H.chord(ci).t - 8.5 - t;
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ 10 Long Watch
  A.define({
    id: 'watch', name: 'Long Watch', mood: 'Lonely, spacious',
    blurb: 'A single high bell and a thin voice calling across two deep drones, with long echoes and distant wind.',
    trim: 0.869,
    room: { tail: 11, pre: 0.04, hi0: 5800, hi1: 1000, dampTau: 4.4, wet: 1, low: 120 },
    delay: { left: 1.9, right: 2.85, feedback: 0.58, tone: 1900, level: 0.9, toRoom: 0.55 },
    mix: {
      sub: { dry: 1, room: 0.05 },
      pad: { dry: 1, room: 0.6, lp: [500, 2200] },
      overtones: { dry: 0.7, room: 0.8, delay: 0.2 },
      chime: { dry: 0.55, room: 0.8, delay: 0.7 },
      lead: { dry: 0.5, room: 0.8, delay: 0.6 },
      swell: { dry: 0.8, room: 0.7 },
    },
    create(env) {
      const { rng, v, t0 } = env;
      const tonicPc = rng.pick([2, 4, 7, 9, 5]), tonic = 36 + tonicPc, pedal = bassOf(tonicPc, 31);
      const dorian = rng.chance(0.5), mode = dorian ? MODES.dorian : MODES.aeolian;
      const degs = progression(rng.fork('prog'), dorian ? [[0, 6, 0, 3], [0, 3, 6, 0], [0, 6, 3, 6]] : [[0, 6, 5, 6], [0, 5, 6, 0], [0, 6, 0, 5]]);
      const H = harmony({ rng: rng.fork('harm'), t0, tonic, mode, lo: 48, hi: 67, next(i, r) { return { deg: degs(i), shape: r.pick([[0, 4, 8], [0, 2, 4], [0, 2, 4, 8]]), dur: i === 0 ? r.range(50, 60) : r.range(55, 80) }; } });
      const layers = [], rv = rng.fork('over'), partials = [3, 4, 6, 8, 9, 12];
      // two deep drones, the tonic and its fifth, breathing at different slow rates
      layers.push(pedalLayer(env, pedal, 80, (t, first) => {
        v.sub({ t, dur: 80, midi: pedal, vel: 0.45, attack: first ? 5 : 4, release: 6, tri: 0.45, tune: 0, breath: 0.045, breathDepth: 0.22 });
        v.overtones({ t, dur: 80, midi: pedal, partials, vel: 0.4, attack: first ? 8 : 4, release: 6, rates: partials.map(() => rv.range(0.05, 0.1)), pans: partials.map(() => rv.range(-0.7, 0.7)) });
      }));
      layers.push(pedalLayer(env, pedal + 7, 90, (t, first) => v.sub({ t, dur: 90, midi: pedal + 7, vel: 0.28, attack: first ? 8 : 4, release: 6, tri: 0.35, tune: 0, breath: 0.062, breathDepth: 0.25 })));
      // a dark bed whose colour changes very slowly
      const rp = rng.fork('pad');
      layers.push(chordLayer(H, (c, i) => padNotes(H, c, i, rp, { stagger: 5, overlap: 4 }, (m, t, dur, first, fast) => {
        const f = 440 * Math.pow(2, (m - 69) / 12);
        v.pad({ t, dur, midi: m, vel: rp.range(0.45, 0.6), attack: first ? 6 : rp.range(14, 18), release: fast ? 6 : 16, waves: ['sawtooth', 'sawtooth'], detune: 3.5, flip: rp.chance(0.5),
          cutoff: clamp(f * 3.5, 400, 900), cutoff0: 260, cutoffEnd: 330, spread: 0.8, pan: rp.range(-0.3, 0.3) });
      })));
      // the bell: hollow leaps (fourths, fifths, octaves) rather than steps, long gaps, sometimes one faint echo-note after it
      const rbell = rng.fork('bell'), ladder = pitchesIn(tonic, mode, 72, 93);
      let last = null;
      const LEAP = (d) => (d === 0 ? 0.1 : d <= 2 ? 1 : d <= 4 ? 1.3 : d === 5 ? 2.6 : d === 7 ? 3 : d <= 10 ? 0.8 : d === 12 ? 1.5 : 0.4);
      layers.push(layer(t0 + 8 + rbell.range(0, 3), (t) => {
        const c = H.at(t), e = env.energyAt(t);
        if (rbell.chance(clamp(0.85 * density(e), 0.2, 0.95))) {
          const pool = clearOf(ladder, c.voiced), pairs = pool.map((m) => [m, (c.pcs.includes(pc(m)) ? 3 : 1) * (last == null ? 1 : LEAP(Math.abs(m - last)))]);
          const m = rbell.weighted(pairs);
          last = m;
          v.chime({ t, midi: m, vel: rbell.range(0.38, 0.55), decay: rbell.range(10, 13), bright: 0.55, attack: 0.012, pan: rbell.range(-0.6, 0.6) });
          if (rbell.chance(0.25)) { const k = pool.indexOf(m); v.chime({ t: t + rbell.range(2.6, 3.6), midi: pool[Math.max(0, k - 1)], vel: 0.3, decay: 9, bright: 0.45, attack: 0.012, pan: rbell.range(-0.6, 0.6) }); }
        }
        return rbell.range(10, 20) * (1.3 - 0.6 * e);
      }));
      // a thin voice, rarely
      const rl = rng.fork('voice'), vpool = pitchesIn(tonic, mode, 69, 84);
      layers.push(layer(t0 + 40 + rl.range(0, 10), (t) => {
        const c = H.at(t);
        v.lead({ t, dur: rl.range(7, 10), midi: pickNote(rl, c.pcs, clearOf(vpool, c.voiced), null, { tone: 5, color: 0.6 }), vel: 0.5, attack: 1.8, release: 6, cutoff: 1700, vibrato: 6, pan: rl.range(-0.4, 0.4) });
        return rl.range(40, 70);
      }));
      // wind: a narrow band of noise drifting up and down
      const rw = rng.fork('wind');
      layers.push(layer(t0 + 20, (t) => {
        v.swell({ t, dur: rw.range(15, 19), lo: 800, hi: 1500, lo2: 1000, q: 4.5, rise: 0.5, vel: 0.35, pan0: rw.range(-0.8, 0.8), pan1: rw.range(-0.8, 0.8), offset: rw.range(0, 9) });
        return rw.range(26, 44);
      }));
      return scoreOf(layers);
    },
  });

  // ============================================================================================ world -> track
  const MAP = {
    // living, temperate, serene
    weightless: ['terran', 'continental', 'forest', 'mediterranean', 'boreal', 'prairie', 'highland', 'steppes', 'savannah', 'gaia-world', 'super-earth',
      'crimson-forest', 'emerald-world', 'temperate-gas-giant', 'biosphere-giant'],
    // water
    tidal: ['ocean', 'pelagic', 'archipelago', 'atoll', 'tropical', 'jungle', 'swamp', 'monsoon', 'haze-ocean', 'subsurface-ocean', 'ammonia', 'gas-methane', 'fungal'],
    // ice, crystal, glowing skies
    aurora: ['glacial', 'ice', 'alpine', 'crystalline', 'eyeball', 'bioluminescent', 'ice-giant', 'azure-giant', 'verdant-giant', 'ember-ice'],
    // dark, empty, enormous
    abyss: ['frozen', 'hydrocarbon', 'ash', 'carbon', 'greenhouse', 'rose-giant', 'cold-gas-giant', 'gas-hydrogen', 'broken'],
    // heat, dust, fire
    ember: ['desert', 'arid', 'dune', 'badlands', 'rust-desert', 'jasper-marble', 'storm-marble', 'lava', 'molten', 'sulfuric', 'crimson-ember', 'tidally-locked',
      'geothermal', 'hot-gas-giant', 'hot-jupiter', 'alkali-giant', 'furnace-giant'],
    // machines in motion
    transit: ['ring-world', 'noetic-loom', 'ecumenopolis', 'cybernetic', 'hive-world'],
    // wistful: belts, cratered moons, ruins
    belt: ['asteroids', 'barren', 'two-tone-moon', 'dark-ice-moon', 'ash-rust', 'tholin-mosaic', 'industrial-wasteland', 'tomb-world', 'relic-world', 'olive-marble'],
    // cold stations, machine worlds, hazards
    outpost: ['machine-world', 'nanite-world', 'metallic', 'toxic', 'irradiated', 'ochre-fracture', 'orbital-habitat'],
    // epic scale: swarms, great giants, ruined and veiled worlds
    cathedral: ['dyson-swarm', 'gas-giant', 'cobalt-giant', 'shattered', 'shrouded', 'crescent'],
    // lonely white places
    watch: ['arctic', 'tundra', 'snow', 'salt-flat', 'sage-ice', 'teal-ice', 'rose-slate', 'grooved-ice-moon', 'haze-dwarf', 'gas-helium'],
  };
  const BY_TYPE = {};
  for (const [track, ids] of Object.entries(MAP)) for (const id of ids) BY_TYPE[id] = track;

  /** a track for a type the table does not know: from its family and category, then from temperature and water */
  function byRules(spec) {
    const family = String(spec.family || ''), category = String(spec.category || '');
    if (/ringworld|loom/.test(family)) return 'transit';
    if (/habitat/.test(family)) return 'outpost';
    if (family === 'dyson' || family === 'shattered' || family === 'shrouded' || family === 'crescent') return 'cathedral';
    if (family === 'asteroids') return 'belt';
    if (family === 'broken') return 'abyss';
    const temp = spec.physical && Number.isFinite(spec.physical.meanTempC) ? spec.physical.meanTempC : null;
    const water = spec.physical && Number.isFinite(spec.physical.waterPct) ? spec.physical.waterPct : null;
    if (family === 'gas') return temp !== null && temp > 400 ? 'ember' : temp !== null && temp < -150 ? 'aurora' : 'abyss';
    if (/Artificial/.test(category)) return 'outpost';
    if (/Cold/.test(category) || (temp !== null && temp < -40)) return 'aurora';
    if (/Wet/.test(category) || (water !== null && water > 65)) return 'tidal';
    if (/Dry/.test(category) || (temp !== null && temp > 60)) return 'ember';
    if (/Sterile|Uninhabitable/.test(category)) return 'abyss';
    return 'weightless';
  }

  /** the track that suits a world; never throws, accepts partial specs */
  A.suggest = (spec) => {
    try {
      const s = spec && typeof spec === 'object' ? spec : {};
      const id = String(s.typeId || s.type || '');
      if (BY_TYPE[id]) return BY_TYPE[id];
      const base = s.baseType || (WS.gen && WS.gen.type && WS.gen.type(id) ? WS.gen.type(id).base : null);
      if (base && BY_TYPE[base]) return BY_TYPE[base];
      return byRules(s);
    } catch { return 'weightless'; }
  };
  /** exposed for tests and tools */
  A.theory = { MODES, voiceLead, harmony, pitchesIn, pitchesOf, pickNote, byRules, BY_TYPE, MAP };
})();
