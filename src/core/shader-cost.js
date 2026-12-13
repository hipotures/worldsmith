// Static compile-cost estimate of a GLSL program: its size once every function call is inlined.
// The D3D shader compiler behind ANGLE on Windows (FXC) inlines every call and slows down far faster than the code
// grows (a program twice the size takes ~5x as long), Metal and mobile drivers less so, but all of them pay for
// it. Two programs that read the same can differ tenfold: a 30-line noise called from 80 places is 2400 lines.
// Used by the GL layer (stats, scheduling) and by the tests (budgets), so it must stay plain JS with no DOM.
(function () {
  'use strict';
  const WS = window.WS;

  const KEYWORDS = new Set(('if else for while do return break continue discard switch case default struct uniform in out inout ' +
    'const layout precision highp mediump lowp flat smooth centroid invariant true false').split(' '));

  // a small preprocessor: #define (object-like), #undef, #if / #ifdef / #ifndef / #elif / #else / #endif
  function evalCond(expr, defs) {
    let js = expr.replace(/defined\s*\(\s*([A-Za-z_]\w*)\s*\)|defined\s+([A-Za-z_]\w*)/g, (_, a, b) => (defs.has(a || b) ? '1' : '0'));
    js = js.replace(/\b([A-Za-z_]\w*)\b/g, (id) => {
      if (!defs.has(id)) return '0';
      const v = defs.get(id);
      return /^-?[\d.]+u?$/.test(v) ? v.replace(/u$/, '') : '1';
    });
    js = js.replace(/\/\/.*$/, '');
    try { return !!Function(`return (${js});`)(); } catch { return false; }
  }
  function preprocess(src, defines = {}) {
    const defs = new Map();
    for (const [k, v] of Object.entries(defines)) if (v !== false && v != null) defs.set(k, v === true ? '1' : String(v));
    const out = [], stack = [];
    const active = () => stack.every((s) => s.active);
    // object-like macros that name a function (#define gnoise tnoise) redirect the calls after them
    const alias = new Map();
    const redirect = (line) => (alias.size ? line.replace(/\b([A-Za-z_]\w*)(\s*\()/g, (all, id, p) => (alias.has(id) ? alias.get(id) + p : all)) : line);
    for (const line of src.replace(/\\\n/g, ' ').split('\n')) {
      const t = line.trim();
      let m;
      if ((m = t.match(/^#\s*ifdef\s+(\w+)/))) { const p = active(), c = defs.has(m[1]); stack.push({ p, done: c, active: p && c }); }
      else if ((m = t.match(/^#\s*ifndef\s+(\w+)/))) { const p = active(), c = !defs.has(m[1]); stack.push({ p, done: c, active: p && c }); }
      else if ((m = t.match(/^#\s*if\s+(.+)/))) { const p = active(), c = p && evalCond(m[1], defs); stack.push({ p, done: c, active: c }); }
      else if ((m = t.match(/^#\s*elif\s+(.+)/))) { const s = stack[stack.length - 1]; const c = s.p && !s.done && evalCond(m[1], defs); s.done ||= c; s.active = c; }
      else if (/^#\s*else\b/.test(t)) { const s = stack[stack.length - 1]; s.active = s.p && !s.done; s.done = true; }
      else if (/^#\s*endif\b/.test(t)) stack.pop();
      else if (!active()) continue;
      else if ((m = t.match(/^#\s*define\s+(\w+)(\([^)]*\))?\s*(.*)$/))) {
        if (m[2]) continue;
        const v = m[3].replace(/\/\/.*$/, '').trim() || '1';
        defs.set(m[1], v);
        if (/^[A-Za-z_]\w*$/.test(v) && v !== m[1]) alias.set(m[1], v); else alias.delete(m[1]);
      }
      else if ((m = t.match(/^#\s*undef\s+(\w+)/))) { defs.delete(m[1]); alias.delete(m[1]); }
      else if (t.startsWith('#')) continue;
      else out.push(redirect(line));
    }
    return out.join('\n');
  }

  function strip(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');
  }
  function tokens(s) { return (s.match(/[A-Za-z_]\w*|\d[\w.]*|[^\s\w]/g) || []).length; }

  /** function name -> [{ body, own }] (overloads share a name) */
  function functions(code) {
    const fns = new Map();
    const head = /\b([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*\(([^()]*)\)\s*\{/g;
    let m;
    while ((m = head.exec(code))) {
      if (KEYWORDS.has(m[1]) || KEYWORDS.has(m[2])) continue;   // else if (...) {, return f(...) {
      let depth = 1, i = head.lastIndex;
      while (i < code.length && depth) { const c = code[i++]; if (c === '{') depth++; else if (c === '}') depth--; }
      const body = code.slice(head.lastIndex, i - 1);
      if (!fns.has(m[2])) fns.set(m[2], []);
      fns.get(m[2]).push({ body, own: tokens(body) });
      head.lastIndex = i;
    }
    return fns;
  }

  /**
   * Inlined size of `main`, in tokens, and the functions that contribute most.
   * src: the full source as the GL layer passes it (header, defines and includes resolved); defines: extra #defines.
   */
  function estimate(src, defines) {
    const code = strip(preprocess(strip(src), defines));
    const fns = functions(code);
    const callRe = /\b([A-Za-z_]\w*)\s*\(/g;
    const calls = new Map();
    for (const [name, defs] of fns) {
      calls.set(name, defs.map((d) => {
        const list = [];
        let m;
        callRe.lastIndex = 0;
        while ((m = callRe.exec(d.body))) if (fns.has(m[1]) && m[1] !== name) list.push(m[1]);
        return list;
      }));
    }
    const memo = new Map(), visiting = new Set();
    const total = (name) => {
      if (memo.has(name)) return memo.get(name);
      if (visiting.has(name)) return 0;
      visiting.add(name);
      let t = 0;
      fns.get(name).forEach((d, i) => {   // overloads: the largest stands for all
        let s = d.own;
        for (const c of calls.get(name)[i]) s += total(c);
        t = Math.max(t, s);
      });
      visiting.delete(name);
      memo.set(name, t);
      return t;
    };
    const inlined = (name) => (fns.has(name) ? total(name) : 0);   // any function's own inlined size
    if (!fns.has('main')) return { tokens: tokens(code), top: [], inlined };
    const times = new Map();
    const walk = (name, k) => {
      for (const c of calls.get(name)[0] || []) { times.set(c, (times.get(c) || 0) + k); walk(c, k); }
    };
    walk('main', 1);
    const top = [...times].map(([name, n]) => ({ name, times: n, tokens: n * Math.max(...fns.get(name).map((d) => d.own)) }))
      .sort((a, b) => b.tokens - a.tokens).slice(0, 8);
    return { tokens: total('main'), top, inlined };
  }

  // Budget, in inlined tokens of main. Measured with the D3D compiler (d3dcompiler_47, which Chrome, Edge and Firefox
  // use on Windows) on a mid-range laptop: ~20k compiles in ~2 s, ~27k in ~10 s, ~60k in ~75 s, ~140k not in 10 minutes.
  const BUDGET = { max: 20000 };

  /** the source the GL layer compiles for `body` (its header, the #defines, the #include chunks of WS.glsl) */
  function sourceOf(body, defines) {
    const seen = new Set();
    const resolve = (src) => src.replace(/^[ \t]*#include[ \t]+"([^"]+)"[^\n]*$/gm, (m, name) => {
      if (seen.has(name)) return '';
      seen.add(name);
      return resolve(WS.glsl[name] || '');
    });
    let defs = '';
    for (const [k, v] of Object.entries(defines || {})) if (v !== false && v !== undefined && v !== null) defs += `#define ${k} ${v === true ? 1 : v}\n`;
    return ((WS.core.gl && WS.core.gl.HEADER) || '') + defs + resolve(body);
  }

  WS.core.shaderCost = { estimate, preprocess, sourceOf, BUDGET };
})();
