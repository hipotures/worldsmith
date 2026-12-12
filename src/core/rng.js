// Deterministic seeded randomness. Same type + seed => same planet, on every machine.
(function () {
  'use strict';
  const WS = window.WS;

  function mix32(h) {
    h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
    h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
    return (h ^ (h >>> 15)) >>> 0;
  }
  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return mix32(h);
  }

  function create(seed) {
    const s = typeof seed === 'string' ? hashString(seed) : seed >>> 0;
    let sm = s;
    const split = () => { sm = (sm + 0x9e3779b9) >>> 0; return mix32(sm); };
    let a = split(), b = split(), c = split(), d = split();
    function next() { // sfc32
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      let t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    }
    for (let i = 0; i < 12; i++) next();

    const r = {
      seed: s,
      next,
      /** uniform in [lo, hi) */
      range: (lo, hi) => lo + (hi - lo) * next(),
      /** integer in [lo, hi] inclusive */
      int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()),
      chance: (p) => next() < p,
      pick: (arr) => arr[Math.floor(next() * arr.length)],
      /** pairs: [[value, weight], ...] */
      weighted(pairs) {
        let total = 0;
        for (const p of pairs) total += p[1];
        let x = next() * total;
        for (const p of pairs) { x -= p[1]; if (x <= 0) return p[0]; }
        return pairs[pairs.length - 1][0];
      },
      gauss(mean = 0, sd = 1) {
        const u = Math.max(1e-9, next());
        const v = next();
        return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      },
      /** multiply v by 1 ± frac */
      jitter: (v, frac) => v * (1 + (next() * 2 - 1) * frac),
      /** random unit vector [x,y,z] */
      unitVector() {
        const z = next() * 2 - 1;
        const a2 = next() * Math.PI * 2;
        const q = Math.sqrt(Math.max(0, 1 - z * z));
        return [q * Math.cos(a2), z, q * Math.sin(a2)];
      },
      /** independent child stream; stable regardless of how much the parent was consumed */
      fork: (label) => create(mix32((s ^ hashString(String(label))) >>> 0)),
    };
    return r;
  }

  WS.core.rng = { create, hashString, mix32 };
})();
