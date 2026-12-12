// Colour helpers. All renderer-facing colours are LINEAR RGB arrays; author them with hex().
(function () {
  'use strict';
  const WS = window.WS;
  const s2l = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const l2s = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

  /** '#rrggbb' (sRGB) -> linear [r,g,b] */
  function hex(h) {
    const s = h.replace('#', '');
    const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16);
    return [s2l(((n >> 16) & 255) / 255), s2l(((n >> 8) & 255) / 255), s2l((n & 255) / 255)];
  }
  const toHex = (lin) => '#' + lin.map((c) => Math.round(Math.min(1, Math.max(0, l2s(c))) * 255).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

  /** Blackbody chromaticity in linear sRGB, normalised so max component = 1. Valid ~1000K..40000K. */
  function blackbody(T) {
    const t = Math.min(25000, Math.max(1667, T));
    const x = t <= 4000
      ? -0.2661239e9 / (t * t * t) - 0.234358e6 / (t * t) + 0.8776956e3 / t + 0.17991
      : -3.0258469e9 / (t * t * t) + 2.1070379e6 / (t * t) + 0.2226347e3 / t + 0.24039;
    const x2 = x * x, x3 = x2 * x;
    const y = t <= 2222 ? -1.1063814 * x3 - 1.3481102 * x2 + 2.18555832 * x - 0.20219683
      : t <= 4000 ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
        : 3.081758 * x3 - 5.8733867 * x2 + 3.75112997 * x - 0.37001483;
    const X = x / y, Y = 1, Z = (1 - x - y) / y;
    let r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
    let g = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
    let b = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
    if (T < 1667) { const k = Math.max(0, (T - 800) / 867); g *= k; b *= k * k; }
    r = Math.max(0, r); g = Math.max(0, g); b = Math.max(0, b);
    const m = Math.max(r, g, b) || 1;
    return [r / m, g / m, b / m];
  }

  WS.core.color = { hex, toHex, mix, scale, luma, blackbody, srgbToLinear: s2l, linearToSrgb: l2s };
})();
