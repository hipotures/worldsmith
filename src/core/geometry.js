// Procedural mesh builders for megastructures, stations, rocks and debris.
// Geometry = { positions: Float32Array, normals: Float32Array, uvs: Float32Array, extra: Float32Array (vec4), indices: Uint32Array }
(function () {
  'use strict';
  const WS = window.WS;
  const { v3 } = WS.core.math;

  function make(pos, nor, uv, idx, extra) {
    const n = pos.length / 3;
    return {
      positions: new Float32Array(pos),
      normals: new Float32Array(nor),
      uvs: new Float32Array(uv.length ? uv : n * 2),
      extra: new Float32Array(extra || n * 4),
      indices: new Uint32Array(idx),
    };
  }
  /** grid of (nu+1)x(nv+1) vertices from fn(u,v) -> {p, n, uv} */
  function surface(nu, nv, fn) {
    const pos = [], nor = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const s = fn(i / nu, j / nv);
      pos.push(...s.p); nor.push(...s.n); uv.push(...(s.uv || [i / nu, j / nv]));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    return make(pos, nor, uv, idx);
  }

  function icosphere(subdiv = 3) {
    const t = (1 + Math.sqrt(5)) / 2;
    const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v3.normalize);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < subdiv; s++) {
      const cache = new Map();
      const mid = (a, b) => {
        const k = a < b ? a * 1e7 + b : b * 1e7 + a;
        let m = cache.get(k);
        if (m === undefined) { m = verts.length; verts.push(v3.normalize(v3.add(verts[a], verts[b]))); cache.set(k, m); }
        return m;
      };
      const next = [];
      for (const [a, b, c] of faces) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
      faces = next;
    }
    const pos = [], nor = [], uv = [];
    for (const v of verts) { pos.push(...v); nor.push(...v); uv.push(Math.atan2(v[0], v[2]) / (2 * Math.PI) + 0.5, Math.asin(v[1]) / Math.PI + 0.5); }
    return make(pos, nor, uv, faces.flat());
  }

  /** torus around +Y. R major, r minor; arc in radians */
  function torus(R, r, nu = 96, nv = 16, arc = Math.PI * 2, start = 0) {
    return surface(nu, nv, (u, v) => {
      const a = start + u * arc, b = v * Math.PI * 2;
      const c = [Math.cos(a), 0, Math.sin(a)];
      const n = [c[0] * Math.cos(b), Math.sin(b), c[2] * Math.cos(b)];
      return { p: [c[0] * R + n[0] * r, n[1] * r, c[2] * R + n[2] * r], n, uv: [u * arc * R, v * Math.PI * 2 * r] };
    });
  }

  /** cylinder / cone along +Y, centred. */
  function cylinder(r0, r1, h, seg = 24, capped = true, hseg = 1) {
    const slope = (r0 - r1) / h;
    const side = surface(seg, hseg, (u, v) => {
      const a = u * Math.PI * 2, r = r0 + (r1 - r0) * v;
      const n = v3.normalize([Math.cos(a), slope, -Math.sin(a)]);
      return { p: [Math.cos(a) * r, (v - 0.5) * h, -Math.sin(a) * r], n, uv: [u * Math.PI * 2 * Math.max(r0, r1), v * h] };
    });
    if (!capped) return side;
    const cap = (y, r, dir) => surface(seg, 1, (u, v) => {
      const a = u * Math.PI * 2 * dir, rr = r * (1 - v);
      return { p: [Math.cos(a) * rr, y, -Math.sin(a) * rr], n: [0, dir, 0], uv: [Math.cos(a) * rr, Math.sin(a) * rr] };
    });
    return merge([side, cap(h / 2, r1, 1), cap(-h / 2, r0, -1)]);
  }

  function box(sx = 1, sy = 1, sz = 1) {
    const faces = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
    const h = [sx / 2, sy / 2, sz / 2];
    const parts = faces.map(([n, a, b]) => surface(1, 1, (u, v) => {
      const p = [0, 1, 2].map((k) => (n[k] + a[k] * (u * 2 - 1) + b[k] * (v * 2 - 1)) * h[k]);
      const wa = Math.abs(a[0]) * sx + Math.abs(a[1]) * sy + Math.abs(a[2]) * sz, wb = Math.abs(b[0]) * sx + Math.abs(b[1]) * sy + Math.abs(b[2]) * sz;
      return { p, n, uv: [u * wa, v * wb] };
    }));
    return merge(parts);
  }

  /** flat annulus in the XZ plane facing +Y */
  function annulus(r0, r1, seg = 128, rings = 1, arc = Math.PI * 2) {
    return surface(seg, rings, (u, v) => {
      const a = u * arc, r = r0 + (r1 - r0) * v;
      return { p: [Math.cos(a) * r, 0, -Math.sin(a) * r], n: [0, 1, 0], uv: [u, v] };
    });
  }

  function merge(list) {
    let nv = 0, ni = 0;
    for (const g of list) { nv += g.positions.length / 3; ni += g.indices.length; }
    const out = { positions: new Float32Array(nv * 3), normals: new Float32Array(nv * 3), uvs: new Float32Array(nv * 2), extra: new Float32Array(nv * 4), indices: new Uint32Array(ni) };
    let ov = 0, oi = 0;
    for (const g of list) {
      out.positions.set(g.positions, ov * 3); out.normals.set(g.normals, ov * 3); out.uvs.set(g.uvs, ov * 2); out.extra.set(g.extra, ov * 4);
      for (let i = 0; i < g.indices.length; i++) out.indices[oi + i] = g.indices[i] + ov;
      ov += g.positions.length / 3; oi += g.indices.length;
    }
    return out;
  }

  /** apply a column-major mat4 (rotation/translation/uniform or non-uniform scale); returns a new geometry */
  function transform(g, m) {
    const positions = new Float32Array(g.positions.length), normals = new Float32Array(g.normals.length);
    // normal matrix = inverse transpose of upper 3x3
    const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], h = m[8], i = m[9], j = m[10];
    const det = a * (e * j - f * i) - d * (b * j - c * i) + h * (b * f - c * e) || 1;
    const n = [(e * j - f * i) / det, (h * f - d * j) / det, (d * i - h * e) / det, (c * i - b * j) / det, (a * j - h * c) / det, (h * b - a * i) / det, (b * f - c * e) / det, (d * c - a * f) / det, (a * e - d * b) / det];
    for (let k = 0; k < g.positions.length; k += 3) {
      const x = g.positions[k], y = g.positions[k + 1], z = g.positions[k + 2];
      positions[k] = m[0] * x + m[4] * y + m[8] * z + m[12];
      positions[k + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      positions[k + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const nx = g.normals[k], ny = g.normals[k + 1], nz = g.normals[k + 2];
      // n holds the inverse row by row; its transpose is read down the columns
      const r = v3.normalize([n[0] * nx + n[3] * ny + n[6] * nz, n[1] * nx + n[4] * ny + n[7] * nz, n[2] * nx + n[5] * ny + n[8] * nz]);
      normals[k] = r[0]; normals[k + 1] = r[1]; normals[k + 2] = r[2];
    }
    return { positions, normals, uvs: g.uvs.slice(), extra: g.extra.slice(), indices: g.indices.slice() };
  }

  /** set the per-vertex vec4 attribute (material ids, emissive masks...) */
  function tag(g, x = 0, y = 0, z = 0, w = 0) {
    for (let k = 0; k < g.extra.length; k += 4) { g.extra[k] = x; g.extra[k + 1] = y; g.extra[k + 2] = z; g.extra[k + 3] = w; }
    return g;
  }

  /** recompute smooth normals after displacing vertices */
  function computeNormals(g) {
    const n = new Float32Array(g.positions.length), p = g.positions, idx = g.indices;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const e1 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], e2 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const f = v3.cross(e1, e2);
      for (const k of [a, b, c]) { n[k] += f[0]; n[k + 1] += f[1]; n[k + 2] += f[2]; }
    }
    for (let k = 0; k < n.length; k += 3) { const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1; n[k] /= l; n[k + 1] /= l; n[k + 2] /= l; }
    g.normals = n;
    return g;
  }

  /** upload to a VAO. Attribute locations: 0 position, 1 normal, 2 uv, 3 extra; instanced attributes from 4. */
  function upload(glu, g, instanceAttributes = []) {
    return glu.mesh({
      attributes: [
        { loc: 0, data: g.positions, size: 3 }, { loc: 1, data: g.normals, size: 3 },
        { loc: 2, data: g.uvs, size: 2 }, { loc: 3, data: g.extra, size: 4 },
        ...instanceAttributes.map((a) => ({ divisor: 1, ...a })),
      ],
      indices: g.indices,
    });
  }

  WS.core.geometry = { surface, icosphere, torus, cylinder, box, annulus, merge, transform, tag, computeNormals, upload };
})();
