// Reader for the "baked planet" file format (written by tools/planet-file.mjs):
//
//   WSPLANET | deflate streams (one per texture, per face) | UTF-8 JSON header | uint32 LE header length | WSPLANET
//
// The file is never read as a whole: the header and each face stream are separate Blob slices, and only one inflated
// face is held in memory at a time. The caller (Baker) owns the GPU textures and the queue.
(function () {
  'use strict';
  const WS = window.WS;
  WS.gen.terrain = WS.gen.terrain || {};
  const T = WS.gen.terrain;

  const MAGIC = 'WSPLANET';
  const MAGIC_BYTES = Uint8Array.from(MAGIC, (c) => c.charCodeAt(0));
  const utf8 = new TextEncoder();
  const pow2 = (n) => Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
  const plain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  const bad = (msg) => { throw new Error(`Invalid .planet file: ${msg}`); };

  // name: [GPU format of Baker.bakeStage, bytes per pixel in the file's level-0 piece data]
  // r16f is stored as float32, rgb10a2 as uint32, r11g11b10f as three float32 values; all others are raw bytes.
  const FORMATS = {
    height: ['r16f', 4], normal: ['rgb10a2', 4], albedo: ['srgb8a8', 4], material: ['rgba8', 4],
    emissive: ['r11g11b10f', 12], lights: ['srgb8a8', 4], ao: ['r8', 1],
    bed: ['srgb8a8', 4], drain: ['rgba8', 4], clouds: ['rgba8', 4], cloudTint: ['rgba8', 4],
  };
  T.bakedFormats = FORMATS;

  async function equalsMagic(blob, offset) {
    if (offset < 0 || offset + MAGIC_BYTES.length > blob.size) return false;
    const bytes = new Uint8Array(await blob.slice(offset, offset + MAGIC_BYTES.length).arrayBuffer());
    return MAGIC_BYTES.every((v, i) => bytes[i] === v);
  }

  /** Validate the container and its header. The streams are checked but not read yet. */
  async function read(blob, opts = {}) {
    if (!(blob instanceof Blob)) bad('expected a Blob or File');
    const size = blob.size;
    if (size < 8 + 4 + 8 + 2 || !(await equalsMagic(blob, 0)) || !(await equalsMagic(blob, size - 8))) bad('bad magic');
    const lenBytes = await blob.slice(size - 12, size - 8).arrayBuffer();
    const headerLen = new DataView(lenBytes).getUint32(0, true);
    const headerStart = size - 12 - headerLen;
    if (headerLen < 2 || headerStart < 8) bad('bad header length');
    let header;
    try { header = JSON.parse(await blob.slice(headerStart, headerStart + headerLen).text()); }
    catch (e) { bad('header is not JSON (' + e.message + ')'); }
    if (!plain(header) || header.version !== 1) bad('unsupported version (expected 1)');
    if (typeof header.type !== 'string' || !header.type) bad('missing type');
    if (!Number.isInteger(header.seed) || header.seed < 0 || header.seed > 0xffffffff) bad('bad seed');
    if (!plain(header.overrides)) bad('overrides must be an object');
    if (!plain(header.spec) || !plain(header.info)) bad('missing spec or info');
    if (!Array.isArray(header.textures) || !header.textures.length || header.textures.length > Object.keys(FORMATS).length) bad('bad texture list');
    const P = header.size, N = header.bakeSize;
    if (!pow2(P) || P < 256 || P > 4096) bad('size must be a power of two from 256 to 4096');
    if (opts.maxCubeSize && P > opts.maxCubeSize) bad(`size ${P} exceeds the GPU cube limit ${opts.maxCubeSize}`);
    if (!Number.isInteger(N) || N < P || N % P !== 0) bad('bakeSize must be a positive multiple of size');

    const names = new Set(), ranges = [];
    const textures = header.textures.map((t, ti) => {
      if (!plain(t) || typeof t.name !== 'string' || !FORMATS[t.name]) bad(`texture ${ti} has an unknown name`);
      if (names.has(t.name)) bad(`duplicate texture ${t.name}`);
      names.add(t.name);
      const want = FORMATS[t.name];
      if (t.format !== want[0] || t.bytesPerPixel !== want[1]) bad(`texture ${t.name} has the wrong format or pixel size`);
      if (!Array.isArray(t.faces) || t.faces.length !== 6) bad(`texture ${t.name} needs six faces`);
      const faces = t.faces.map((f, fi) => {
        if (!plain(f) || !Number.isSafeInteger(f.offset) || !Number.isSafeInteger(f.length) || f.length <= 0
          || f.offset < 8 || f.offset + f.length > headerStart) bad(`texture ${t.name} face ${fi} is outside the payload`);
        ranges.push([f.offset, f.offset + f.length, `${t.name} face ${fi}`]);
        return { offset: f.offset, length: f.length };
      });
      return { name: t.name, format: t.format, bytesPerPixel: t.bytesPerPixel, faces };
    });
    ranges.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) bad(`overlapping streams (${ranges[i - 1][2]} and ${ranges[i][2]})`);

    const src = {
      blob, header, size: P, bakeSize: N, info: header.info, textures,
      /** inflate one face; returns Uint8Array of exactly P*P*bytesPerPixel bytes */
      async face(texture, f) {
        if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        const item = texture.faces[f];
        if (!item) bad('missing face');
        if (typeof DecompressionStream !== 'function') bad('this browser lacks DecompressionStream');
        const stream = blob.slice(item.offset, item.offset + item.length).stream().pipeThrough(new DecompressionStream('deflate'));
        const reader = stream.getReader();
        const chunks = [];
        let n = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          n += value.length;
          if (n > P * P * texture.bytesPerPixel) bad(`face ${f} of ${texture.name} is too large`);
        }
        reader.releaseLock?.();
        const expected = P * P * texture.bytesPerPixel;
        if (n !== expected) bad(`face ${f} of ${texture.name} inflated to ${n} bytes, expected ${expected}`);
        const out = new Uint8Array(expected);
        let at = 0;
        for (const c of chunks) { out.set(c, at); at += c.length; }
        if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        return out;
      },
    };
    opts.onProgress?.(0.05, `Read ${textures.length} maps · ${P}² faces`);
    return src;
  }

  T.baked = { read, face: (src, texture, f) => src.face(texture, f), FORMATS };
})();
