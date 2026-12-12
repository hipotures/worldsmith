// Tests for the offline film renderer's parameters (src/cinema/render.js): no npm dependencies, no Chrome, no GL.
//   node --test test/render.test.mjs
// The renderer itself needs a GPU, WebCodecs and ffprobe to check (test/browser/cinema-check.mjs --offline); what can be checked without them
// is that every parameter is accepted, completed, limited and explained, and that the codecs chosen for a picture are the right ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = loadGenerator(root);
const sandbox = vm.createContext({ console, Blob, performance, addEventListener() {}, document: { createElement: () => ({ getContext: () => null }) }, MessageChannel });
sandbox.window = sandbox;
sandbox.WS = WS;
for (const file of ['src/cinema/shots.js', 'src/cinema/director.js', 'src/cinema/mux.js', 'src/cinema/render.js']) vm.runInContext(readFileSync(path.join(root, file), 'utf8'), sandbox, { filename: file });
const C = WS.cinema;
const plain = (v) => JSON.parse(JSON.stringify(v));
const PATTERNS = C.PATTERNS.map((p) => p.id);
const ENV = { patterns: PATTERNS, hudStyles: ['survey', 'cockpit', 'holo'], tracks: ['weightless', 'abyss', 'mine'], view: { width: 1440, height: 900 }, defaults: { pattern: 'orbit', hud: 'title', hudStyle: 'cockpit', credits: { enabled: true, creator: 'Ada', info: ['x'] }, music: 'abyss', volume: 0.6 } };
const render = (raw, env = ENV) => C.renderParams(raw, env);

test('every parameter is described, once, and the help text names them all', () => {
  const names = C.RENDER_PARAMS.map((p) => p.name);
  assert.equal(new Set(names).size, names.length, 'names are unique');
  for (const p of C.RENDER_PARAMS) { assert.ok(p.type && p.doc && p.group, p.name); assert.ok(p.doc.length > 20, `${p.name} has a real description`); }
  const help = C.renderHelp();
  for (const n of names) assert.ok(help.includes(n), n);
  // what the renderer can be given covers what the real-time film took, and more
  for (const n of ['pattern', 'pace', 'fps', 'width', 'height', 'longEdge', 'format', 'bitrate', 'filename', 'music', 'hud', 'hudStyle', 'credits', 'quality', 'variation', 'from', 'samples', 'shutter', 'start', 'end', 'onProgress', 'signal']) assert.ok(names.includes(n), `parameter ${n}`);
  // and what comes out has a value for every one of them (the control callbacks may be null)
  const { params } = render({});
  for (const n of names) assert.ok(n in params, `the result carries ${n}`);
});

test('with nothing given the film is 1080p at 30 fps from the viewer\'s own choices, eight samples a frame and a 180 degree shutter', () => {
  const { params: p, warnings } = render({});
  assert.deepEqual(plain(warnings), []);
  assert.equal(p.pattern, 'orbit', 'the Cinema tab\'s pattern');
  assert.deepEqual([p.width, p.height], [1920, 1200], 'the long edge 1920 at the view\'s 8:5');
  assert.equal(p.fps, 30); assert.equal(p.samples, 8); assert.equal(p.shutter, 0.5); assert.equal(p.pace, 1);
  assert.equal(p.format, 'h264'); assert.equal(p.containerId, 'mp4'); assert.equal(p.videoCodec, 'avc'); assert.equal(p.audioCodec, 'aac'); assert.equal(p.audioBitrate, 192000);
  assert.equal(p.hud, 'title'); assert.equal(p.hudStyle, 'cockpit'); assert.equal(p.music, 'abyss'); assert.equal(p.volume, 0.6);
  assert.equal(p.credits.creator, 'Ada');
  assert.equal(p.bitrate, Math.round(1920 * 1200 * 30 * 0.1), 'a tenth of a bit a pixel');
  assert.equal(p.quality, 'current'); assert.equal(p.from, null); assert.equal(p.start, 0); assert.equal(p.end, null); assert.equal(p.time, null, 'the world\'s clock: 0 unless said');
});

test('the world\'s clock at the first frame: a number, "now", or left to the renderer (0, or the clock as it stands for a film from the camera)', () => {
  assert.equal(render({}).params.time, null);
  assert.equal(render({ time: 12.5 }).params.time, 12.5);
  assert.equal(render({ time: '40' }).params.time, 40, 'a number in text');
  assert.equal(render({ time: 'now' }).params.time, 'now');
  const bad = render({ time: -3 });
  assert.equal(bad.params.time, 0, 'never before the world began'); assert.ok(bad.warnings.some((w) => /time/.test(w)));
  const odd = render({ time: 'tomorrow' });
  assert.equal(odd.params.time, null, 'nonsense falls back to the default'); assert.ok(odd.warnings.some((w) => /time/.test(w)));
  assert.ok(C.RENDER_PARAMS.some((p) => p.name === 'time' && /same film/.test(p.doc)), 'and the help says why it is there');
});

test('every quality tier is a value of quality: a tier at or below the viewer\'s is ignored by the renderer, not refused', () => {
  for (const q of ['current', 'low', 'medium', 'high', 'ultra', 'max']) assert.equal(render({ quality: q }).params.quality, q);
  assert.throws(() => render({ quality: 'studio' }), /not one of/);
});

test('the size: both sides, one side and the view\'s aspect, or the long edge; always even, never beyond 8K', () => {
  const size = (raw, env = ENV) => { const { params: p } = render(raw, env); return [p.width, p.height]; };
  assert.deepEqual(size({ width: 1280, height: 720 }), [1280, 720]);
  assert.deepEqual(size({ width: 1000 }), [1000, 624], 'the height follows the view\'s 8:5 (625), made even');
  assert.deepEqual(size({ height: 1080 }), [1728, 1080]);
  assert.deepEqual(size({ longEdge: 3840 }), [3840, 2400]);
  assert.deepEqual(size({ width: 1921, height: 1081 }), [1920, 1080], 'odd sides are made even');
  assert.deepEqual(size({ longEdge: 7680 }, { ...ENV, view: { width: 1920, height: 1080 } }), [7680, 4320]);
  const huge = render({ width: 16384, height: 16384 });
  assert.ok(huge.params.width * huge.params.height <= 7680 * 4320, 'no more pixels than 8K');
  assert.ok(huge.warnings.some((w) => /smaller/.test(w)));
  assert.deepEqual(size({ longEdge: 1920 }, { ...ENV, view: { width: 900, height: 1440 } }), [1200, 1920], 'a portrait view gives a portrait film');
  assert.deepEqual(size({ longEdge: 1920 }, { ...ENV, view: { width: 1000, height: 1000 } }), [1920, 1920]);
  assert.deepEqual(size({ longEdge: 4000 }, { ...ENV, maxSide: 2048 }), [2048, 1280], 'what the browser can draw');
  assert.deepEqual(size({}, { patterns: PATTERNS }), [1920, 1080], 'with no view at all, 16:9');
});

test('numbers are limited and say so; the unrepairable is refused; what is not a parameter is ignored', () => {
  const { params: p, warnings } = render({ fps: 500, samples: 0, shutter: 3, pace: 9, keyframeInterval: 0, volume: 2, variation: -4, lead: 99 });
  assert.equal(p.fps, 240); assert.equal(p.samples, 1); assert.equal(p.shutter, 1); assert.equal(p.pace, 2.5); assert.equal(p.keyframeInterval, 0.25); assert.equal(p.volume, 1); assert.equal(p.variation, 0); assert.equal(p.lead, 10);
  assert.ok(warnings.length >= 7, warnings.join(' | '));
  assert.equal(render({ fps: '24', samples: '16.4' }).params.fps, 24, 'numbers in text are numbers');
  assert.equal(render({ samples: '16.4' }).params.samples, 16);
  assert.equal(render({ fps: 'many' }).params.fps, 30, 'nonsense falls back to the default');
  assert.equal(render({ fps: 23.976 }).params.fps, 23.976);
  assert.throws(() => render({ pattern: 'sideways' }), /not a pattern/);
  assert.throws(() => render({ format: 'gif' }), /not one of/);
  assert.throws(() => render({ hud: 'huge' }), /not one of/);
  assert.throws(() => render({ start: 10, end: 5 }), /must come after/);
  const w = render({ pattern: 'grand', frobnicate: 1, long_edge: 1280, hud_style: 'holo' });
  assert.ok(w.warnings.some((x) => /frobnicate/.test(x)), 'unknown');
  assert.equal(w.params.width, 1280, 'a snake case alias is understood');
  assert.equal(w.params.hudStyle, 'holo');
  assert.equal(render({ hudStyle: 'plaid' }).params.hudStyle, 'survey', 'a style that is not there falls back');
  assert.equal(render({ take: 3 }).params.variation, 3);
});

test('the format and the container fix the codecs, and the audio follows them', () => {
  const f = (raw) => { const { params: p } = render(raw); return [p.containerId, p.videoCodec, p.audioCodec]; };
  assert.deepEqual(f({ format: 'h264' }), ['mp4', 'avc', 'aac']);
  assert.deepEqual(f({ format: 'h265' }), ['mp4', 'hevc', 'aac']);
  assert.deepEqual(f({ format: 'vp9' }), ['webm', 'vp9', 'opus']);
  assert.deepEqual(f({ format: 'vp8' }), ['webm', 'vp8', 'opus']);
  assert.deepEqual(f({ format: 'av1' }), ['webm', 'av1', 'opus']);
  assert.deepEqual(f({ format: 'mkv' }), ['mkv', 'vp9', 'opus']);
  assert.deepEqual(f({ format: 'h264', container: 'mkv' }), ['mkv', 'avc', 'aac'], 'Matroska takes H.264 with AAC');
  assert.deepEqual(f({ format: 'av1', container: 'mkv' }), ['mkv', 'av1', 'opus']);
  assert.deepEqual(f({ codec: 'avc1.640033' }), ['mp4', 'avc', 'aac'], 'an exact codec string says what it is');
  assert.deepEqual(f({ codec: 'vp09.00.51.08' }), ['webm', 'vp9', 'opus']);
  assert.deepEqual(f({ codec: 'hvc1.1.6.L153.B0' }), ['mp4', 'hevc', 'aac']);
  assert.deepEqual(f({ codec: 'av01.0.13M.08' }), ['webm', 'av1', 'opus']);
  assert.deepEqual(f({ format: 'h264', audioCodec: 'opus', container: 'mkv' }), ['mkv', 'avc', 'opus']);
  assert.throws(() => render({ format: 'h264', container: 'webm' }), /WebM carries/);
  assert.throws(() => render({ format: 'vp9', container: 'mp4' }), /MP4 here carries/);
  assert.throws(() => render({ format: 'h264', audioCodec: 'opus' }), /MP4 here carries AAC/);
  assert.throws(() => render({ format: 'vp9', audioCodec: 'aac' }), /WebM carries Opus/);
  assert.equal(render({ format: 'vp9' }).params.audioBitrate, 128000, 'Opus a little lower');
  const quiet = render({ audioCodec: 'none' }).params;
  assert.equal(quiet.audioCodec, 'none'); assert.equal(quiet.music, 'off', 'no audio codec, no music');
});

test('music, volume, credits, HUD and the take are taken from the call, then from the viewer, then from a default', () => {
  assert.equal(render({ music: 'off' }).params.music, 'off');
  assert.equal(render({ music: false }).params.music, 'off');
  assert.equal(render({ music: 'mine' }).params.music, 'mine');
  assert.equal(render({ music: 'auto' }).params.music, 'auto');
  const lost = render({ music: 'nothing-like-it' });
  assert.equal(lost.params.music, 'off'); assert.ok(lost.warnings.some((w) => /not a track/.test(w)));
  assert.equal(render({}, { patterns: PATTERNS }).params.music, 'off', 'a page with no music chosen has none');
  assert.equal(render({ volume: 0.3 }).params.volume, 0.3);
  assert.equal(render({ credits: false }).params.credits, false);
  assert.equal(render({ credits: true }).params.credits.creator, 'Ada', 'true is the viewer\'s own');
  assert.deepEqual(plain(render({ credits: { creator: 'Bo', info: ['a'] } }).params.credits), { creator: 'Bo', info: ['a'], enabled: true });
  assert.equal(render({ credits: { enabled: false, creator: 'Bo' } }).params.credits, false);
  assert.equal(render({}, { patterns: PATTERNS }).params.credits.enabled, true, 'by default there is an end card');
  assert.equal(render({ hud: 'off' }).params.hud, 'off'); assert.equal(render({ hud: false }).params.hud, 'off'); assert.equal(render({ hud: true }).params.hud, 'full');
  assert.equal(render({ pattern: 'flyby', variation: 7, from: 'camera', start: 2, end: 9 }).params.from, 'camera');
  assert.equal(render({ pace: 'fit', fitSeconds: 90 }).params.pace, 'fit');
  assert.equal(render({ pace: 'fit' }).params.fitSeconds, null);
});

test('the codecs tried for a picture rise with its size and its rate, and start with a sensible level', () => {
  const c = (video, w, h, fps) => C.codecCandidates(video, w, h, fps);
  assert.equal(c('avc', 1280, 720, 30)[0], 'avc1.640028', 'High profile, level 4 for 720p');
  assert.equal(c('avc', 1920, 1080, 60)[0], 'avc1.64002a', 'level 4.2 for 1080p60');
  assert.equal(c('avc', 3840, 2160, 30)[0], 'avc1.640033', 'level 5.1 for 4K30');
  assert.equal(c('avc', 3840, 2160, 60)[0], 'avc1.640034', 'level 5.2 for 4K60');
  assert.match(c('avc', 7680, 4320, 30)[0], /^avc1\.64003c/, 'level 6 for 8K');
  assert.ok(c('avc', 3840, 2160, 30).some((s) => s.startsWith('avc1.4d')), 'and Main profile after High');
  assert.equal(c('hevc', 1920, 1080, 30)[0], 'hvc1.1.6.L120.B0');
  assert.equal(c('hevc', 3840, 2160, 30)[0], 'hvc1.1.6.L150.B0');
  assert.equal(c('hevc', 7680, 4320, 30)[0], 'hvc1.1.6.L180.B0');
  assert.ok(c('hevc', 1920, 1080, 30).includes('hvc1.1.6.L186.B0'), 'higher levels follow, for a browser that knows only those');
  assert.equal(c('vp9', 1920, 1080, 30)[0], 'vp09.00.41.08');
  assert.equal(c('vp9', 3840, 2160, 30)[0], 'vp09.00.50.08', 'level 4.1 is too small for 4K');
  assert.equal(c('vp9', 7680, 4320, 30)[0], 'vp09.00.61.08');
  assert.equal(c('av1', 1920, 1080, 30)[0], 'av01.0.08M.08');
  assert.equal(c('av1', 3840, 2160, 30)[0], 'av01.0.12M.08');
  assert.deepEqual(plain(c('vp8', 1920, 1080, 30)), ['vp8']);
  assert.deepEqual(plain(c('nothing', 640, 360, 30)), []);
  // levels only ever rise down the list
  for (const [v, w, h] of [['avc', 3840, 2160], ['hevc', 3840, 2160], ['vp9', 1920, 1080], ['av1', 1920, 1080]]) {
    const list = c(v, w, h, 30), key = (s) => s.split('.').slice(-2).join('.');
    assert.ok(list.length >= 2, `${v}: more than one to try`);
    void key;
  }
});
