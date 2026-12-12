// Container writers for the offline film renderer: MP4 (H.264 or H.265 with AAC) and Matroska / WebM (VP8, VP9, AV1, H.264 or H.265
// with Opus or AAC). No dependencies, no DOM beyond Blob: the encoded frames and audio packets that WebCodecs hands over are
// written into a file, with the tables a player needs (sample sizes, times, key frames, chunk offsets, an index to seek by).
//
//   const m = WS.cinema.mux.create('mp4', {
//     width, height, fps,
//     video: { codec: 'avc' | 'hevc' | 'vp9' | 'vp8' | 'av1', description: Uint8Array | null },   // description: avcC, hvcC, av1C or nothing
//     audio: { codec: 'aac' | 'opus', sampleRate, channels, description, priming },              // priming: samples the decoder skips
//   });
//   m.addVideo(bytes, timestampMicroseconds, durationMicroseconds, isKeyFrame);
//   m.addAudio(bytes, timestampMicroseconds, durationMicroseconds);
//   m.flush(seconds);        // optional: everything older than this is written out and its bytes released
//   const blob = m.finish(); // a Blob of the whole file (m.mimeType)
//
// Samples may arrive in any order between the two streams (an encoder answers when it is ready); within one stream they must be in
// decode order. The file is written with its index first ("fast start") and the media in one second groups, video then audio, so a
// player can start at once and read both streams together.
(function () {
  'use strict';
  const WS = window.WS;
  const M = (WS.cinema.mux = {});

  // ------------------------------------------------------------------------------------------------------------------ bytes
  const u8 = (...v) => Uint8Array.from(v);
  const u16 = (n) => u8((n >>> 8) & 255, n & 255);
  const u32 = (n) => u8((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const zeros = (n) => new Uint8Array(n);
  /** concatenate a list of Uint8Arrays (any length of list) */
  function catAll(list) {
    let n = 0;
    for (const p of list) n += p.length;
    const out = new Uint8Array(n);
    let at = 0;
    for (const p of list) { out.set(p, at); at += p.length; }
    return out;
  }
  const cat = (...parts) => catAll(parts);
  /** a table of 32 bit values, as bytes (a list of any length) */
  function u32s(list) {
    const out = new Uint8Array(list.length * 4), dv = new DataView(out.buffer);
    for (let i = 0; i < list.length; i++) dv.setUint32(i * 4, list[i] >>> 0);
    return out;
  }
  const f64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return b; };
  const toBytes = (d) => (d instanceof Uint8Array ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : Uint8Array.from(d || []));
  const sizeOf = (d) => (d.byteLength !== undefined ? d.byteLength : d.length);

  // ------------------------------------------------------------------------------------------------------------------- MP4
  const box = (type, ...kids) => { const body = catAll(kids); return cat(u32(8 + body.length), str(type), body); };
  const fullBox = (type, version, flags, ...kids) => box(type, u8(version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255), ...kids);
  const MATRIX = cat(u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000));
  /** run-length pairs [count, value] of a list of numbers */
  function runs(list) {
    const out = [];
    for (const v of list) { const last = out[out.length - 1]; if (last && last[1] === v) last[0]++; else out.push([1, v]); }
    return out;
  }
  /** an MPEG-4 descriptor with a four byte length, the form every player reads */
  const descriptor = (tag, ...kids) => {
    const body = catAll(kids), n = body.length;
    return cat(u8(tag, 0x80 | ((n >>> 21) & 0x7f), 0x80 | ((n >>> 14) & 0x7f), 0x80 | ((n >>> 7) & 0x7f), n & 0x7f), body);
  };

  /** the colour of an HD picture as the browsers' encoders tag it: BT.709 primaries, transfer and matrix, limited range */
  const COLOUR = { primaries: 1, transfer: 1, matrix: 1, range: 0 };

  class Mp4Muxer {
    constructor(o) {
      this.o = o;
      this.mimeType = 'video/mp4';
      this.video = { samples: [], chunks: [], next: 0 };
      this.audio = o.audio ? { samples: [], chunks: [], next: 0 } : null;
      this.groups = [];     // written groups: Blobs, in file order
      this.size = 0;        // bytes of media written so far (the payload of the mdat box)
      this.nextGroup = 0;   // the next second to be written
    }
    addVideo(bytes, ts, dur, key) { this.video.samples.push({ data: toBytes(bytes), size: sizeOf(bytes), ts, dur, key: !!key }); }
    addAudio(bytes, ts, dur) { if (this.audio) this.audio.samples.push({ data: toBytes(bytes), size: sizeOf(bytes), ts, dur }); }

    /** write out every complete one second group older than `seconds` (the bytes are then released) */
    flush(seconds) {
      const second = (s) => Math.floor(s.ts / 1e6);
      for (;;) {
        const k = this.nextGroup;
        if (k + 1 > seconds) break;
        const v = this.video, a = this.audio;
        const vs = [], as = [];
        while (v.next + vs.length < v.samples.length && second(v.samples[v.next + vs.length]) <= k) vs.push(v.samples[v.next + vs.length]);
        while (a && a.next + as.length < a.samples.length && second(a.samples[a.next + as.length]) <= k) as.push(a.samples[a.next + as.length]);
        const more = v.next + vs.length < v.samples.length || (a && a.next + as.length < a.samples.length);
        if (!vs.length && !as.length && !more) break;
        const parts = [];
        const lay = (stream, list) => {
          if (!list.length) return;
          stream.chunks.push({ first: stream.next, count: list.length, offset: this.size });
          for (const s of list) { s.offset = this.size; parts.push(s.data); this.size += s.size; s.data = null; }
          stream.next += list.length;
        };
        lay(v, vs);
        if (a) lay(a, as);
        if (parts.length) this.groups.push(new Blob(parts));
        this.nextGroup++;
      }
    }

    ftyp() {
      const compat = ['isom', 'iso2', this.o.video.codec === 'hevc' ? 'hvc1' : 'avc1', 'mp41'];
      return box('ftyp', str('isom'), u32(0x200), ...compat.map(str));
    }

    /** the moov box; `base` is where the media payload starts in the file (the offsets in the chunk tables count from the file's start) */
    moov(base) {
      const o = this.o, v = this.video, a = this.audio;
      const MS = 1000;
      const vts = Math.round(o.fps * 1000);                    // video ticks per second: one frame is `step` ticks
      const step = Math.max(1, Math.round(vts / o.fps));
      const n = v.samples.length;
      // decode order times are one frame apart; a stream that is out of order, or starts late, gets composition offsets (never negative)
      const pts = v.samples.map((s) => Math.round((s.ts * vts) / 1e6));
      let shift = 0;
      const lead = pts.map((p, i) => p - i * step);
      for (const d of lead) shift = Math.min(shift, d);
      const offsets = lead.map((d) => d - shift);
      const vdur = n * step;
      const aticks = a ? a.samples.map((x) => (x.dur ? Math.round((x.dur * o.audio.sampleRate) / 1e6) : 1024)) : [];
      const adur = aticks.reduce((s, x) => s + x, 0);
      const priming = a ? (o.audio.priming || 0) : 0;
      const videoMs = Math.round(((vdur + shift) / vts) * MS);
      // the audio ends with the video: an encoder's padding after the last sample is cut by the edit list
      const audioMs = a ? Math.min(Math.round(((adur - priming) / o.audio.sampleRate) * MS), videoMs || Infinity) : 0;
      const movieMs = Math.max(videoMs, audioMs);

      const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(MS), u32(movieMs), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(a ? 3 : 2));
      const stbl = (kind) => {
        const s = kind === 'vide' ? v : a;
        const tables = [fullBox('stsd', 0, 0, u32(1), kind === 'vide' ? this.videoEntry() : this.audioEntry())];
        if (kind === 'vide') {
          tables.push(fullBox('stts', 0, 0, u32(1), u32(n), u32(step)));
          if (offsets.some((d) => d !== 0)) { const r = runs(offsets); tables.push(fullBox('ctts', 0, 0, u32(r.length), u32s(r.flatMap(([c, d]) => [c, d])))); }
          const keys = []; v.samples.forEach((x, i) => { if (x.key) keys.push(i + 1); });
          if (keys.length) tables.push(fullBox('stss', 0, 0, u32(keys.length), u32s(keys)));
        } else {
          const r = runs(aticks);
          tables.push(fullBox('stts', 0, 0, u32(r.length), u32s(r.flatMap(([c, d]) => [c, d]))));
        }
        const per = runs(s.chunks.map((c) => c.count)); // samples per chunk, run-length coded over the chunk numbers
        let first = 1;
        const stsc = [];
        for (const [c, count] of per) { stsc.push(first, count, 1); first += c; }
        tables.push(fullBox('stsc', 0, 0, u32(per.length), u32s(stsc)));
        tables.push(fullBox('stsz', 0, 0, u32(0), u32(s.samples.length), u32s(s.samples.map((x) => x.size))));
        tables.push(fullBox('stco', 0, 0, u32(s.chunks.length), u32s(s.chunks.map((c) => base + c.offset))));
        return box('stbl', ...tables);
      };
      const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1)));
      const trak = (kind, id) => {
        const video = kind === 'vide';
        const timescale = video ? vts : o.audio.sampleRate;
        const dur = video ? vdur : adur;
        const tkhd = fullBox('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(Math.round((dur / timescale) * MS)), zeros(8), u16(0), u16(0), u16(video ? 0 : 0x0100), u16(0), MATRIX, u32(video ? o.width * 65536 : 0), u32(video ? o.height * 65536 : 0));
        // an edit list hides what a decoder produces before the first real sample: an audio encoder's priming, a video start delay
        const skip = video ? -shift : priming;
        const segMs = video ? Math.round(((dur - skip) / timescale) * MS) : audioMs;
        const edts = skip > 0 || (!video && audioMs < Math.round((dur / timescale) * MS)) ? box('edts', fullBox('elst', 0, 0, u32(1), u32(Math.max(0, segMs)), u32(skip), u16(1), u16(0))) : new Uint8Array(0);
        const mdhd = fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(dur), u16(0x55c4), u16(0));
        const hdlr = fullBox('hdlr', 0, 0, u32(0), str(kind), zeros(12), str(video ? 'VideoHandler\0' : 'SoundHandler\0'));
        const minf = box('minf', video ? fullBox('vmhd', 0, 1, zeros(8)) : fullBox('smhd', 0, 0, zeros(4)), dinf, stbl(kind));
        return box('trak', tkhd, edts, box('mdia', mdhd, hdlr, minf));
      };
      return box('moov', mvhd, trak('vide', 1), ...(a ? [trak('soun', 2)] : []));
    }
    videoEntry() {
      const o = this.o, hevc = o.video.codec === 'hevc';
      const name = hevc ? 'HEVC' : 'AVC';
      const compressor = cat(u8(name.length), str(name), zeros(31 - name.length));
      const config = box(hevc ? 'hvcC' : 'avcC', toBytes(o.video.description));
      const colr = box('colr', str('nclx'), u16(COLOUR.primaries), u16(COLOUR.transfer), u16(COLOUR.matrix), u8(COLOUR.range ? 0x80 : 0));
      return box(hevc ? 'hvc1' : 'avc1', zeros(6), u16(1), u16(0), u16(0), zeros(12), u16(o.width), u16(o.height), u32(0x00480000), u32(0x00480000), u32(0), u16(1), compressor, u16(0x0018), u16(0xffff), config, colr);
    }
    audioEntry() {
      const a = this.o.audio;
      const asc = toBytes(a.description);
      const esds = fullBox('esds', 0, 0, descriptor(0x03, u16(0), u8(0), descriptor(0x04, u8(0x40, 0x15), u8(0, 0, 0), u32(0), u32(0), descriptor(0x05, asc)), descriptor(0x06, u8(2))));
      return box('mp4a', zeros(6), u16(1), zeros(8), u16(a.channels), u16(16), u16(0), u16(0), u32(a.sampleRate * 65536), esds);
    }

    finish() {
      this.flush(Infinity);
      const ftyp = this.ftyp();
      const probe = this.moov(0);                               // the same size whatever the offsets are
      const base = ftyp.length + probe.length + 8;
      if (base + this.size > 0xffffffff) throw new Error('This film is larger than an MP4 file can hold (4 GB). Choose a smaller size or a lower bitrate.');
      const moov = this.moov(base);
      return new Blob([ftyp, moov, u32(8 + this.size), str('mdat'), ...this.groups], { type: this.mimeType });
    }
  }

  // ---------------------------------------------------------------------------------------------------------- Matroska / WebM
  /** EBML data size */
  function vsize(n) {
    for (let len = 1; len <= 8; len++) {
      if (n < Math.pow(2, 7 * len) - 1) {
        const out = new Uint8Array(len);
        let v = n;
        for (let i = len - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
        out[0] |= 1 << (8 - len);
        return out;
      }
    }
    throw new Error('EBML size too large');
  }
  const idb = (n) => { const out = []; for (let v = n; v > 0; v = Math.floor(v / 256)) out.unshift(v % 256); return Uint8Array.from(out); };
  const el = (id, ...kids) => { const body = catAll(kids); return cat(idb(id), vsize(body.length), body); };
  const uint = (n) => { if (n === 0) return u8(0); const out = []; for (let v = n; v > 0; v = Math.floor(v / 256)) out.unshift(v % 256); return Uint8Array.from(out); };
  const uintEl = (id, n) => el(id, uint(n));
  const floatEl = (id, v) => el(id, f64(v));
  const strEl = (id, s) => el(id, str(s));
  const ID = {
    EBML: 0x1a45dfa3, Segment: 0x18538067, SeekHead: 0x114d9b74, Seek: 0x4dbb, SeekID: 0x53ab, SeekPosition: 0x53ac, Info: 0x1549a966, Tracks: 0x1654ae6b, Cluster: 0x1f43b675, Cues: 0x1c53bb6b,
    TimecodeScale: 0x2ad7b1, Duration: 0x4489, MuxingApp: 0x4d80, WritingApp: 0x5741, TrackEntry: 0xae, TrackNumber: 0xd7, TrackUID: 0x73c5, TrackType: 0x83, FlagLacing: 0x9c,
    CodecID: 0x86, CodecPrivate: 0x63a2, DefaultDuration: 0x23e383, CodecDelay: 0x56aa, SeekPreRoll: 0x56bb, Video: 0xe0, PixelWidth: 0xb0, PixelHeight: 0xba, Colour: 0x55b0,
    MatrixCoefficients: 0x55b1, Range: 0x55b9, TransferCharacteristics: 0x55ba, Primaries: 0x55bb, Audio: 0xe1, SamplingFrequency: 0xb5, Channels: 0x9f, BitDepth: 0x6264,
    Timecode: 0xe7, SimpleBlock: 0xa3, CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueTrack: 0xf7, CueClusterPosition: 0xf1,
    EBMLVersion: 0x4286, EBMLReadVersion: 0x42f7, EBMLMaxIDLength: 0x42f2, EBMLMaxSizeLength: 0x42f3, DocType: 0x4282, DocTypeVersion: 0x4287, DocTypeReadVersion: 0x4285,
  };
  const CODEC_ID = { vp9: 'V_VP9', vp8: 'V_VP8', av1: 'V_AV1', avc: 'V_MPEG4/ISO/AVC', hevc: 'V_MPEGH/ISO/HEVC', opus: 'A_OPUS', aac: 'A_AAC' };

  class MatroskaMuxer {
    constructor(o, doctype) {
      this.o = o;
      this.doctype = doctype;
      this.mimeType = doctype === 'webm' ? 'video/webm' : 'video/x-matroska';
      this.video = { samples: [], next: 0 };
      this.audio = o.audio ? { samples: [], next: 0 } : null;
      this.clusters = [];   // {bytes, keys: [ms of each key frame in it], time}
      this.nextGroup = 0;
    }
    addVideo(bytes, ts, dur, key) { this.video.samples.push({ data: toBytes(bytes), ts, dur, key: !!key }); }
    addAudio(bytes, ts, dur) {
      if (!this.audio) return;
      // Opus says how much its decoder skips (CodecDelay); AAC has no such field in Matroska, so what the encoder starts with is taken off
      // the timestamps instead: the first packets begin before zero, and the sound itself begins with the picture
      const a = this.o.audio, early = a.codec === 'aac' ? Math.round(((a.priming || 0) / a.sampleRate) * 1e6) : 0;
      this.audio.samples.push({ data: toBytes(bytes), ts: ts - early, dur });
    }

    /** write out every complete one second cluster older than `seconds` (the bytes are then released) */
    flush(seconds) {
      const second = (s) => Math.floor(s.ts / 1e6);
      for (;;) {
        const k = this.nextGroup;
        if (k + 1 > seconds) break;
        const v = this.video, a = this.audio;
        const list = [];
        while (v.next < v.samples.length && second(v.samples[v.next]) <= k) list.push({ track: 1, s: v.samples[v.next++] });
        while (a && a.next < a.samples.length && second(a.samples[a.next]) <= k) list.push({ track: 2, s: a.samples[a.next++] });
        if (!list.length) {
          if (v.next >= v.samples.length && (!a || a.next >= a.samples.length)) break;
          this.nextGroup++;
          continue;
        }
        list.sort((x, y) => x.s.ts - y.s.ts || x.track - y.track);
        const base = k * 1000;
        const blocks = [], keys = [];
        for (const { track, s } of list) {
          const ms = Math.round(s.ts / 1000);
          const rel = Math.max(-32768, Math.min(32767, ms - base));
          const header = u8(0x80 | track, (rel >> 8) & 255, rel & 255, track === 1 && s.key ? 0x80 : 0);
          blocks.push(cat(idb(ID.SimpleBlock), vsize(header.length + s.data.length), header, s.data));
          if (track === 1 && s.key) keys.push(ms);
          s.data = null;
        }
        const body = catAll([uintEl(ID.Timecode, base), ...blocks]);
        this.clusters.push({ bytes: cat(idb(ID.Cluster), vsize(body.length), body), keys, time: base });
        this.nextGroup++;
      }
    }

    finish() {
      this.flush(Infinity);
      const o = this.o, v = o.video, a = o.audio;
      const tailOf = (stream, fallback) => { const s = stream && stream.samples[stream.samples.length - 1]; return s ? (s.ts + (s.dur || fallback)) / 1000 : 0; };
      const lastMs = Math.max(tailOf(this.video, 1e6 / o.fps), tailOf(this.audio, 20000));
      const ebml = el(ID.EBML, uintEl(ID.EBMLVersion, 1), uintEl(ID.EBMLReadVersion, 1), uintEl(ID.EBMLMaxIDLength, 4), uintEl(ID.EBMLMaxSizeLength, 8), strEl(ID.DocType, this.doctype), uintEl(ID.DocTypeVersion, 4), uintEl(ID.DocTypeReadVersion, 2));
      const info = el(ID.Info, uintEl(ID.TimecodeScale, 1000000), strEl(ID.MuxingApp, 'Worldsmith'), strEl(ID.WritingApp, 'Worldsmith'), floatEl(ID.Duration, lastMs));
      const colour = el(ID.Colour, uintEl(ID.MatrixCoefficients, COLOUR.matrix), uintEl(ID.TransferCharacteristics, COLOUR.transfer), uintEl(ID.Primaries, COLOUR.primaries), uintEl(ID.Range, COLOUR.range ? 2 : 1));
      const privateOf = (d) => (d && toBytes(d).length ? [el(ID.CodecPrivate, toBytes(d))] : []);
      const videoTrack = el(ID.TrackEntry, uintEl(ID.TrackNumber, 1), uintEl(ID.TrackUID, 1), uintEl(ID.TrackType, 1), uintEl(ID.FlagLacing, 0), strEl(ID.CodecID, CODEC_ID[v.codec]), ...privateOf(v.description),
        uintEl(ID.DefaultDuration, Math.round(1e9 / o.fps)), el(ID.Video, uintEl(ID.PixelWidth, o.width), uintEl(ID.PixelHeight, o.height), colour));
      const audioTrack = a ? el(ID.TrackEntry, uintEl(ID.TrackNumber, 2), uintEl(ID.TrackUID, 2), uintEl(ID.TrackType, 2), uintEl(ID.FlagLacing, 0), strEl(ID.CodecID, CODEC_ID[a.codec]), ...privateOf(a.description),
        ...(a.codec === 'opus' ? [uintEl(ID.CodecDelay, Math.round(((a.priming || 0) / 48000) * 1e9)), uintEl(ID.SeekPreRoll, 80000000)] : []),
        el(ID.Audio, floatEl(ID.SamplingFrequency, a.sampleRate), uintEl(ID.Channels, a.channels), uintEl(ID.BitDepth, 32))) : new Uint8Array(0);
      const tracks = el(ID.Tracks, videoTrack, audioTrack);

      // where things are, counted from the start of the segment's payload: the seek head's entries have fixed sizes, so its size is known
      const seek = (id, pos) => el(ID.Seek, el(ID.SeekID, idb(id)), el(ID.SeekPosition, u32(pos)));
      const headOf = (p) => el(ID.SeekHead, seek(ID.Info, p.info), seek(ID.Tracks, p.tracks), seek(ID.Cluster, p.cluster), seek(ID.Cues, p.cues));
      const headSize = headOf({ info: 0, tracks: 0, cluster: 0, cues: 0 }).length;
      const pos = { info: headSize, tracks: headSize + info.length };
      pos.cluster = pos.tracks + tracks.length;
      let at = pos.cluster;
      const clusterAt = this.clusters.map((c) => { const p = at; at += c.bytes.length; return p; });
      pos.cues = at;
      const points = [];
      this.clusters.forEach((c, i) => { for (const ms of c.keys) points.push(el(ID.CuePoint, uintEl(ID.CueTime, ms), el(ID.CueTrackPositions, uintEl(ID.CueTrack, 1), uintEl(ID.CueClusterPosition, clusterAt[i])))); });
      const cues = el(ID.Cues, ...points);
      const payload = pos.cues + cues.length;
      const sizeField = new Uint8Array(8); // the segment's size in the eight byte form: 0x01, then seven bytes
      sizeField[0] = 0x01;
      for (let i = 7, r = payload; i >= 1; i--) { sizeField[i] = r % 256; r = Math.floor(r / 256); }
      return new Blob([ebml, cat(idb(ID.Segment), sizeField), headOf(pos), info, tracks, ...this.clusters.map((c) => c.bytes), cues], { type: this.mimeType });
    }
  }

  // ----------------------------------------------------------------------------------------------------------------- factory
  /** whether a container carries a combination of codecs: true, or the reason it cannot */
  M.carries = (container, videoCodec, audioCodec) => {
    if (container === 'mp4' && !['avc', 'hevc'].includes(videoCodec)) return `MP4 here carries H.264 and H.265, not ${videoCodec}`;
    if (container === 'mp4' && audioCodec && audioCodec !== 'aac') return 'MP4 here carries AAC';
    if (container === 'webm' && !['vp8', 'vp9', 'av1'].includes(videoCodec)) return `WebM carries VP8, VP9 and AV1, not ${videoCodec}`;
    if (container === 'webm' && audioCodec && audioCodec !== 'opus') return 'WebM carries Opus';
    return true;
  };
  M.extension = (container) => (container === 'mp4' ? 'mp4' : container === 'webm' ? 'webm' : 'mkv');
  /** container: 'mp4' | 'webm' | 'mkv' */
  M.create = (container, opts) => {
    const ok = M.carries(container, opts.video.codec, opts.audio && opts.audio.codec);
    if (ok !== true) throw new Error(ok);
    return container === 'mp4' ? new Mp4Muxer(opts) : new MatroskaMuxer(opts, container === 'webm' ? 'webm' : 'matroska');
  };
  M.Mp4Muxer = Mp4Muxer;
  M.MatroskaMuxer = MatroskaMuxer;
})();
