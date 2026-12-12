// Tests for the container writers of the offline film renderer (src/cinema/mux.js): no npm dependencies, no Chrome.
//   node --test test/mux.test.mjs
// The files are written from made-up samples that can be recognised again, then read back with a small parser: every box and element
// where it should be, the sample tables adding up, every sample found at its offset, key frames and indexes pointing the right way.
// The real thing (encoded frames, ffprobe, a decoder) is checked by test/browser/cinema-check.mjs --offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = loadGenerator(root);
const sandbox = vm.createContext({ console, Blob, performance, addEventListener() {}, document: { createElement: () => ({ getContext: () => null }) } });
sandbox.window = sandbox;
sandbox.WS = WS;
vm.runInContext(readFileSync(path.join(root, 'src/cinema/mux.js'), 'utf8'), sandbox, { filename: 'src/cinema/mux.js' });
const mux = WS.cinema.mux;
const plain = (v) => JSON.parse(JSON.stringify(v));

// ----------------------------------------------------------------------------------------------------------- made-up samples
/** a sample of `size` bytes that says what it is: stream, index, then a counting pattern */
function sample(stream, index, size) {
  const b = new Uint8Array(size);
  b[0] = stream; b[1] = (index >> 8) & 255; b[2] = index & 255;
  for (let i = 3; i < size; i++) b[i] = (i * 7 + index) & 255;
  return b;
}
const sizeOfVideo = (i) => (i % 30 === 0 ? 900 : 120 + (i % 17) * 11);
const sizeOfAudio = (i) => 90 + (i % 23) * 5;

// ---------------------------------------------------------------------------------------------------------------- MP4 parser
const be = (b, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
const tag = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
/** the boxes between `from` and `to`: [{type, start, end, body}] */
function boxes(b, from = 0, to = b.length) {
  const out = [];
  for (let at = from; at < to;) {
    const size = be(b, at, 4), type = tag(b, at + 4);
    assert.ok(size >= 8 && at + size <= to, `box ${type} at ${at} has size ${size} (room for ${to - at})`);
    out.push({ type, start: at, end: at + size, body: at + 8 });
    at += size;
  }
  return out;
}
const child = (b, parent, type, skip = 0) => boxes(b, parent.body + skip, parent.end).find((x) => x.type === type);
const children = (b, parent, type, skip = 0) => boxes(b, parent.body + skip, parent.end).filter((x) => x.type === type);

/** everything a player needs to know about one track, read back from the file */
function track(b, trak) {
  const mdia = child(b, trak, 'mdia'), minf = child(b, mdia, 'minf'), stbl = child(b, minf, 'stbl');
  const t = { id: be(b, child(b, trak, 'tkhd').body + 12, 4), tkhdDuration: be(b, child(b, trak, 'tkhd').body + 20, 4) };
  const mdhd = child(b, mdia, 'mdhd');
  t.timescale = be(b, mdhd.body + 12, 4); t.duration = be(b, mdhd.body + 16, 4);
  t.handler = tag(b, child(b, mdia, 'hdlr').body + 8);
  const stsd = child(b, stbl, 'stsd');
  t.entry = boxes(b, stsd.body + 8, stsd.end)[0];
  const full = (type) => child(b, stbl, type);
  const stts = full('stts'); t.stts = []; for (let i = 0; i < be(b, stts.body + 4, 4); i++) t.stts.push([be(b, stts.body + 8 + i * 8, 4), be(b, stts.body + 12 + i * 8, 4)]);
  const stsz = full('stsz'); t.sizes = []; for (let i = 0; i < be(b, stsz.body + 8, 4); i++) t.sizes.push(be(b, stsz.body + 12 + i * 4, 4));
  const stsc = full('stsc'); t.stsc = []; for (let i = 0; i < be(b, stsc.body + 4, 4); i++) t.stsc.push([be(b, stsc.body + 8 + i * 12, 4), be(b, stsc.body + 12 + i * 12, 4)]);
  const stco = full('stco'); t.chunks = []; for (let i = 0; i < be(b, stco.body + 4, 4); i++) t.chunks.push(be(b, stco.body + 8 + i * 4, 4));
  const stss = full('stss'); t.keys = stss ? Array.from({ length: be(b, stss.body + 4, 4) }, (_, i) => be(b, stss.body + 8 + i * 4, 4)) : null;
  const ctts = full('ctts'); t.ctts = ctts ? Array.from({ length: be(b, ctts.body + 4, 4) }, (_, i) => [be(b, ctts.body + 8 + i * 8, 4), be(b, ctts.body + 12 + i * 8, 4)]) : null;
  const edts = child(b, trak, 'edts');
  t.edit = edts ? { segment: be(b, child(b, edts, 'elst').body + 8, 4), mediaTime: be(b, child(b, edts, 'elst').body + 12, 4) } : null;
  // where each sample is: chunks hold `count` samples as the table says, one after another
  t.offsets = [];
  let sample = 0;
  t.chunks.forEach((offset, ci) => {
    let count = 0;
    for (const [first, c] of t.stsc) if (ci + 1 >= first) count = c;
    let at = offset;
    for (let i = 0; i < count; i++) { t.offsets.push(at); at += t.sizes[sample++]; }
  });
  return t;
}

function mp4Parts(blob) {
  return blob.arrayBuffer().then((ab) => {
    const b = new Uint8Array(ab);
    const top = boxes(b);
    const moov = top.find((x) => x.type === 'moov');
    const traks = children(b, moov, 'trak').map((tr) => track(b, tr));
    return { b, top, moov, traks, mvhd: child(b, moov, 'mvhd') };
  });
}

function buildMp4({ seconds = 3, fps = 30, withAudio = true, order = null, audioPriming = 1024 } = {}) {
  const avcC = Uint8Array.from([1, 0x64, 0, 0x2a, 0xff, 0xe1, 0, 4, 0x67, 1, 2, 3, 1, 0, 2, 0x68, 9]);
  const asc = Uint8Array.from([0x11, 0x90]);
  const m = mux.create('mp4', { width: 1280, height: 720, fps, video: { codec: 'avc', description: avcC }, audio: withAudio ? { codec: 'aac', sampleRate: 48000, channels: 2, description: asc, priming: audioPriming } : undefined });
  const frames = Math.round(seconds * fps), packets = Math.ceil((seconds * 48000) / 1024);
  const video = [], audio = [];
  for (let i = 0; i < frames; i++) video.push({ i, ts: Math.round((i * 1e6) / fps) });
  if (order) order(video);
  for (let i = 0; i < packets; i++) audio.push({ i, ts: Math.round((i * 1024 * 1e6) / 48000) });
  // the two streams arrive as the encoders answer: audio a little behind, in uneven bursts
  let ai = 0;
  video.forEach((f, k) => {
    m.addVideo(sample(1, f.i, sizeOfVideo(f.i)), f.ts, Math.round(1e6 / fps), f.i % 30 === 0);
    if (withAudio && k % 3 === 2) for (let n = 0; n < 4 && ai < audio.length; n++, ai++) m.addAudio(sample(2, ai, sizeOfAudio(ai)), audio[ai].ts, 21333);
    if (k % 20 === 19) m.flush(f.ts / 1e6 - 1.5); // the renderer lets the oldest seconds go as it works
  });
  if (withAudio) for (; ai < audio.length; ai++) m.addAudio(sample(2, ai, sizeOfAudio(ai)), audio[ai].ts, 21333);
  return { m, frames, packets, avcC, asc };
}

// ---------------------------------------------------------------------------------------------------------------------- tests
test('an MP4 has its index first, then the media, and every table adds up', async () => {
  const { m, frames, packets } = buildMp4();
  const blob = m.finish();
  assert.equal(blob.type, 'video/mp4');
  const { b, top, traks, mvhd } = await mp4Parts(blob);
  assert.deepEqual(plain(top.map((x) => x.type)), ['ftyp', 'moov', 'mdat'], 'fast start: the index before the media');
  assert.equal(top[top.length - 1].end, b.length, 'the last box ends the file');
  assert.equal(tag(b, top[0].body), 'isom');
  assert.equal(traks.length, 2);
  const [v, a] = traks;
  assert.equal(v.handler, 'vide'); assert.equal(a.handler, 'soun');
  assert.equal(tag(b, v.entry.start + 4), 'avc1'); assert.equal(tag(b, a.entry.start + 4), 'mp4a');
  assert.equal(be(b, mvhd.body + 12, 4), 1000, 'the movie counts milliseconds');
  assert.equal(be(b, mvhd.body + 16, 4), 3000, 'three seconds of video');
  // video: one frame every 1000 ticks of 30000 per second, as many as were given
  assert.equal(v.timescale, 30000);
  assert.deepEqual(plain(v.stts), [[frames, 1000]]);
  assert.equal(v.duration, frames * 1000);
  assert.equal(v.sizes.length, frames);
  assert.deepEqual(plain(v.keys), [1, 31, 61], 'key frames at the first, 31st and 61st frames');
  assert.equal(v.ctts, null, 'frames in order need no composition offsets');
  assert.equal(v.edit, null);
  // audio: 1024 samples to a packet, an edit list that skips the encoder's priming
  assert.equal(a.timescale, 48000);
  assert.deepEqual(plain(a.stts), [[packets, 1024]]);
  assert.equal(a.sizes.length, packets);
  assert.equal(a.edit.mediaTime, 1024, 'the priming is skipped');
  assert.equal(a.edit.segment, Math.round(((packets * 1024 - 1024) / 48000) * 1000), 'and the segment is what remains, in milliseconds');
});

test('every sample is where the table says: the bytes at its offset are the bytes it was given', async () => {
  const { m, frames, packets, avcC, asc } = buildMp4({ seconds: 4 });
  const { b, traks } = await mp4Parts(m.finish());
  const [v, a] = traks;
  for (let i = 0; i < v.sizes.length; i++) assert.deepEqual(plain(Array.from(b.subarray(v.offsets[i], v.offsets[i] + v.sizes[i]))), plain(Array.from(sample(1, i, sizeOfVideo(i)))), `video sample ${i}`);
  for (let i = 0; i < a.sizes.length; i++) assert.deepEqual(plain(Array.from(b.subarray(a.offsets[i], a.offsets[i] + a.sizes[i]))), plain(Array.from(sample(2, i, sizeOfAudio(i)))), `audio sample ${i}`);
  assert.equal(v.sizes.length, Math.round(4 * 30));
  assert.equal(a.sizes.length, Math.ceil((4 * 48000) / 1024));
  // the codec's own configuration is in the sample entries, byte for byte
  const find = (entry, type, skip) => boxes(b, entry.body + skip, entry.end).find((x) => x.type === type);
  const avcc = find(traks[0].entry, 'avcC', 78);
  assert.deepEqual(plain(Array.from(b.subarray(avcc.body, avcc.end))), plain(Array.from(avcC)));
  assert.ok(find(traks[0].entry, 'colr', 78), 'the colour is tagged');
  const esds = find(traks[1].entry, 'esds', 28);
  const bytes = Array.from(b.subarray(esds.body, esds.end));
  const at = bytes.findIndex((x, i) => x === 0x05 && bytes[i + 4] === asc.length && bytes[i + 5] === asc[0] && bytes[i + 6] === asc[1]);
  assert.ok(at > 0, 'the AAC configuration is in the esds box');
  void frames; void packets;
});

test('the media is grouped by the second, video then audio, and chunk offsets only go forward', async () => {
  const { m } = buildMp4({ seconds: 5 });
  const { traks } = await mp4Parts(m.finish());
  const [v, a] = traks;
  assert.equal(v.chunks.length, 5, 'one video chunk a second');
  assert.equal(a.chunks.length, 5, 'one audio chunk a second');
  const all = [...v.chunks.map((o) => [o, 'v']), ...a.chunks.map((o) => [o, 'a'])].sort((x, y) => x[0] - y[0]).map((x) => x[1]).join('');
  assert.equal(all, 'vavavavava', 'the two streams are woven, a second of each in turn');
  for (const t of [v, a]) for (let i = 1; i < t.chunks.length; i++) assert.ok(t.chunks[i] > t.chunks[i - 1]);
  // the samples per chunk table is run-length coded over the chunk numbers
  assert.deepEqual(plain(v.stsc), [[1, 30]], 'thirty video frames in every chunk');
});

test('frames that come out of order get composition offsets and an edit that hides the delay; a video alone is fine', async () => {
  // B-frame style: pairs swapped, so a frame is shown before the one that came ahead of it
  const swapped = buildMp4({ seconds: 2, order: (list) => { for (let i = 1; i + 1 < list.length; i += 3) { const t = list[i]; list[i] = list[i + 1]; list[i + 1] = t; } } });
  const { traks } = await mp4Parts(swapped.m.finish());
  const v = traks[0];
  assert.ok(v.ctts && v.ctts.length > 1, 'composition offsets');
  assert.ok(v.ctts.every(([c, d]) => c > 0 && d >= 0), 'never negative');
  assert.ok(v.edit && v.edit.mediaTime > 0, 'the delay is hidden by an edit');
  const alone = buildMp4({ seconds: 2, withAudio: false });
  const { traks: one, top } = await mp4Parts(alone.m.finish());
  assert.equal(one.length, 1);
  assert.deepEqual(plain(top.map((x) => x.type)), ['ftyp', 'moov', 'mdat']);
});

test('an MP4 of an hour of audio packets is built without choking on the size of its tables', async () => {
  const m = mux.create('mp4', { width: 640, height: 360, fps: 30, video: { codec: 'avc', description: Uint8Array.from([1, 2, 3]) }, audio: { codec: 'aac', sampleRate: 48000, channels: 2, description: Uint8Array.from([0x11, 0x90]), priming: 1024 } });
  const packets = 140000; // more than three hours: more than any argument list may hold
  for (let i = 0; i < packets; i++) m.addAudio(Uint8Array.from([i & 255]), Math.round((i * 1024 * 1e6) / 48000), 21333);
  m.addVideo(Uint8Array.from([1, 2]), 0, 33333, true);
  const { traks } = await mp4Parts(m.finish());
  assert.equal(traks[1].sizes.length, packets);
  assert.equal(traks[1].offsets.length, packets);
});

// ------------------------------------------------------------------------------------------------------------------ EBML parser
/** the elements between `from` and `to`: [{id, start, size, body, end}] */
function elements(b, from = 0, to = b.length) {
  const out = [];
  for (let at = from; at < to;) {
    let idLen = 1; while (idLen < 4 && !(b[at] & (0x80 >> (idLen - 1)))) idLen++;
    const id = be(b, at, idLen);
    let sLen = 1; while (sLen <= 8 && !(b[at + idLen] & (0x80 >> (sLen - 1)))) sLen++;
    let size = b[at + idLen] & ((0x80 >> (sLen - 1)) - 1);
    for (let i = 1; i < sLen; i++) size = size * 256 + b[at + idLen + i];
    const body = at + idLen + sLen;
    assert.ok(body + size <= to, `element ${id.toString(16)} at ${at}: ${size} bytes, ${to - body} left`);
    out.push({ id, start: at, size, body, end: body + size });
    at = body + size;
  }
  return out;
}
const uintOf = (b, e) => be(b, e.body, e.size);
const find = (b, parent, id) => elements(b, parent.body, parent.end).find((e) => e.id === id);
const findAll = (b, parent, id) => elements(b, parent.body, parent.end).filter((e) => e.id === id);
const EL = { EBML: 0x1a45dfa3, Segment: 0x18538067, SeekHead: 0x114d9b74, Seek: 0x4dbb, SeekID: 0x53ab, SeekPosition: 0x53ac, Info: 0x1549a966, Tracks: 0x1654ae6b, Cluster: 0x1f43b675, Cues: 0x1c53bb6b, Timecode: 0xe7, SimpleBlock: 0xa3, TrackEntry: 0xae, CodecID: 0x86, CodecPrivate: 0x63a2, CodecDelay: 0x56aa, DocType: 0x4282, CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueClusterPosition: 0xf1, Duration: 0x4489, TrackNumber: 0xd7, PixelWidth: 0xb0, DefaultDuration: 0x23e383, Video: 0xe0 };

function buildMatroska(container, vcodec, acodec, { seconds = 3, fps = 30 } = {}) {
  const opusHead = Uint8Array.from([79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0]);
  const m = mux.create(container, { width: 1920, height: 1080, fps, video: { codec: vcodec, description: vcodec === 'avc' ? Uint8Array.from([1, 100, 0, 42]) : null }, audio: { codec: acodec, sampleRate: 48000, channels: 2, description: acodec === 'opus' ? opusHead : Uint8Array.from([0x11, 0x90]), priming: 312 } });
  const frames = Math.round(seconds * fps), packets = Math.round(seconds * 50);
  for (let i = 0; i < frames; i++) m.addVideo(sample(1, i, sizeOfVideo(i)), Math.round((i * 1e6) / fps), Math.round(1e6 / fps), i % 30 === 0);
  for (let i = 0; i < packets; i++) m.addAudio(sample(2, i, sizeOfAudio(i)), i * 20000, 20000);
  return { m, frames, packets, opusHead };
}
async function mkvParts(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  const top = elements(b);
  const segment = top.find((e) => e.id === EL.Segment);
  return { b, top, segment };
}

for (const [container, vcodec, acodec, doctype, codecId, mime] of [['webm', 'vp9', 'opus', 'webm', 'V_VP9', 'video/webm'], ['mkv', 'avc', 'aac', 'matroska', 'V_MPEG4/ISO/AVC', 'video/x-matroska'], ['webm', 'av1', 'opus', 'webm', 'V_AV1', 'video/webm']]) {
  test(`a ${doctype} file with ${vcodec} and ${acodec}: header, tracks, clusters by the second, blocks in time, and an index that points at clusters`, async () => {
    const { m, frames, packets, opusHead } = buildMatroska(container, vcodec, acodec);
    const blob = m.finish();
    assert.equal(blob.type, mime);
    const { b, top, segment } = await mkvParts(blob);
    assert.deepEqual(plain(top.map((e) => e.id)), [EL.EBML, EL.Segment]);
    assert.equal(top[1].end, b.length, 'the segment ends the file');
    const header = top[0];
    assert.equal(String.fromCharCode(...b.subarray(find(b, header, EL.DocType).body, find(b, header, EL.DocType).end)), doctype);
    const parts = elements(b, segment.body, segment.end);
    assert.deepEqual(plain(parts.slice(0, 3).map((e) => e.id)), [EL.SeekHead, EL.Info, EL.Tracks]);
    // the seek head says where the others are, counted from the segment's payload
    const seeks = findAll(b, parts[0], EL.Seek).map((s) => ({ id: be(b, find(b, s, EL.SeekID).body, find(b, s, EL.SeekID).size), pos: uintOf(b, find(b, s, EL.SeekPosition)) }));
    for (const s of seeks) assert.equal(be(b, segment.body + s.pos, 4), s.id, `seek entry ${s.id.toString(16)}`);
    assert.deepEqual(plain(seeks.map((s) => s.id).sort()), plain([EL.Info, EL.Tracks, EL.Cluster, EL.Cues].sort()));
    // tracks
    const entries = findAll(b, parts[2], EL.TrackEntry);
    assert.equal(entries.length, 2);
    const idOf = (e) => String.fromCharCode(...b.subarray(find(b, e, EL.CodecID).body, find(b, e, EL.CodecID).end));
    assert.equal(idOf(entries[0]), codecId);
    assert.equal(idOf(entries[1]), acodec === 'opus' ? 'A_OPUS' : 'A_AAC');
    assert.equal(uintOf(b, find(b, find(b, entries[0], EL.Video), EL.PixelWidth)), 1920);
    assert.equal(uintOf(b, find(b, entries[0], EL.DefaultDuration)), Math.round(1e9 / 30));
    if (acodec === 'opus') {
      const priv = find(b, entries[1], EL.CodecPrivate);
      assert.deepEqual(plain(Array.from(b.subarray(priv.body, priv.end))), plain(Array.from(opusHead)), 'OpusHead is the codec private data');
      assert.equal(uintOf(b, find(b, entries[1], EL.CodecDelay)), Math.round((312 / 48000) * 1e9), 'the pre-skip, in nanoseconds');
    }
    // clusters: one a second, blocks in time order, relative timecodes that add up to the times they were given
    const clusters = parts.filter((e) => e.id === EL.Cluster);
    assert.equal(clusters.length, 3);
    let video = 0, audio = 0, key = 0;
    clusters.forEach((c, ci) => {
      assert.equal(uintOf(b, find(b, c, EL.Timecode)), ci * 1000);
      let last = -Infinity;
      for (const blk of findAll(b, c, EL.SimpleBlock)) {
        const track = b[blk.body] & 0x7f, rel = (b[blk.body + 1] << 8 | b[blk.body + 2]) << 16 >> 16, flags = b[blk.body + 3], ms = ci * 1000 + rel;
        assert.ok(ms >= last, `blocks in time order in cluster ${ci}`); last = ms;
        const data = b.subarray(blk.body + 4, blk.end);
        if (track === 1) { assert.equal(data[0], 1); const i = data[1] * 256 + data[2]; assert.equal(ms, Math.round((i * 1000) / 30)); assert.equal(!!(flags & 0x80), i % 30 === 0); if (flags & 0x80) key++; video++; assert.equal(data.length, sizeOfVideo(i)); }
        else { assert.equal(data[0], 2); const i = data[1] * 256 + data[2]; assert.equal(ms, Math.round((i * 20000 - (acodec === 'aac' ? Math.round((312 / 48000) * 1e6) : 0)) / 1000), 'AAC has its priming taken off its timestamps (Opus says it in CodecDelay)'); audio++; assert.equal(data.length, sizeOfAudio(i)); }
      }
    });
    assert.equal(video, frames); assert.equal(audio, packets); assert.equal(key, 3);
    // the index: one point for each key frame, each pointing at the start of a cluster
    const cues = parts.find((e) => e.id === EL.Cues);
    const points = findAll(b, cues, EL.CuePoint);
    assert.equal(points.length, 3);
    points.forEach((p, i) => {
      assert.equal(uintOf(b, find(b, p, EL.CueTime)), i * 1000);
      const at = segment.body + uintOf(b, find(b, find(b, p, EL.CueTrackPositions), EL.CueClusterPosition));
      assert.equal(be(b, at, 4), EL.Cluster, 'the cue points at a cluster');
      assert.equal(at, clusters[i].start);
    });
    // the duration is what was written, in milliseconds
    const dur = new DataView(b.buffer, b.byteOffset + find(b, parts[1], EL.Duration).body, 8).getFloat64(0);
    assert.ok(Math.abs(dur - 3000) < 40, `duration ${dur}`);
  });
}

test('the containers say what they can carry, and refuse the rest', () => {
  assert.equal(mux.carries('mp4', 'avc', 'aac'), true);
  assert.equal(mux.carries('mp4', 'hevc', null), true);
  assert.match(mux.carries('mp4', 'vp9', 'aac'), /H\.264 and H\.265/);
  assert.match(mux.carries('mp4', 'avc', 'opus'), /AAC/);
  assert.equal(mux.carries('webm', 'av1', 'opus'), true);
  assert.match(mux.carries('webm', 'avc', 'opus'), /VP8, VP9 and AV1/);
  assert.match(mux.carries('webm', 'vp9', 'aac'), /Opus/);
  assert.equal(mux.carries('mkv', 'hevc', 'aac'), true);
  assert.throws(() => mux.create('webm', { width: 2, height: 2, fps: 30, video: { codec: 'avc' } }), /WebM carries/);
  assert.equal(mux.extension('mp4'), 'mp4'); assert.equal(mux.extension('webm'), 'webm'); assert.equal(mux.extension('mkv'), 'mkv');
});
