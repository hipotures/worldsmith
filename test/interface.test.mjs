// Tests for what the interface does around a film and a file: stopping a film that is still being got ready, a recording
// that fails, the music after a film, the [ ] keys on layouts that need Option or AltGr, and the quality a world file may ask for.
// No npm dependencies, no Chrome, no GL: the engine, the recorder and the audio are stand-ins.
//   node --test test/interface.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = loadGenerator(root);
const audio = { calls: [], state: { playing: true }, setEnergy() {}, fadeOut() { this.calls.push('fadeOut'); return Promise.resolve(); }, unfade() { this.calls.push('unfade'); } };
const sandbox = vm.createContext({ console, performance, TextEncoder, setTimeout, clearTimeout, requestAnimationFrame: (f) => setImmediate(f), addEventListener() {}, document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, createElement: () => ({ style: {}, getContext: () => null }) } });
sandbox.window = sandbox;
sandbox.WS = WS;
WS.ui = WS.ui || {};
for (const file of ['src/cinema/shots.js', 'src/cinema/director.js', 'src/ui/ui.js', 'src/ui/export.js']) vm.runInContext(readFileSync(path.join(root, file), 'utf8'), sandbox, { filename: file });
WS.audio = audio;

/** a director on a stand-in engine, and a recorder that notes what is asked of it */
function rig({ onRecord } = {}) {
  const log = [];
  const spec = WS.gen.createSpec('terran', 1);
  const camera = { state: { yaw: 0.3, pitch: 0.1, distance: 3.5, target: [0, 0, 0] }, fov: 35, roll: 0, look: null, config: {}, placed: [], place(v) { this.placed.push(v); } };
  const engine = {
    spec, camera, time: 0, last: 0, pending: null, creating: null, canvas: { addEventListener() {} }, on() {}, invalidate() {}, animating: () => true,
    settings: { fade: 1, timeScale: 1, animate: true, sunAzimuth: null, sunElevation: null }, quality: { id: 'high' }, instance: { isComplete: () => true },
  };
  const recording = {
    async stop() { log.push('stop'); if (recording.error) throw recording.error; return { filename: 'film.webm' }; },
    async discard() { log.push('discard'); return null; },
  };
  const app = { engine, type: 'terran', seed: 1, emit() {}, async recordVideo(opts) { log.push('record'); recording.opts = opts; await onRecord?.(director); return recording; } };
  const director = new WS.cinema.Director(app);
  audio.calls.length = 0;
  return { director, engine, camera, log, recording };
}
const turns = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const aborted = (e) => e.name === 'AbortError' && /Nothing was saved/.test(e.message);
/** the view is back: nothing runs, and the fader brings the picture up again */
function restored({ director, engine }) {
  director.update(0); director.update(5000);
  assert.equal(director.active, false);
  assert.equal(director.preparing, false);
  assert.equal(engine.settings.fade, 1, 'the picture is not left black');
}

test('a film stopped while it waits for the world never starts', async () => {
  const r = rig();
  r.engine.instance.isComplete = () => false;
  const film = r.director.film('orbit');
  assert.equal(r.director.preparing, true);
  assert.equal(r.director.stop('escape'), true, 'Escape has something to stop before there is a run');
  await assert.rejects(film, aborted);
  assert.deepEqual(r.log, []);
  restored(r);
});

test('a film stopped in the instant it is asked for never starts, though the world is ready', async () => {
  const r = rig();
  const film = r.director.film('orbit');
  r.director.stop('escape');
  await assert.rejects(film, aborted);
  assert.equal(r.camera.placed.length, 0);
  restored(r);
});

test('a film stopped during the moon bake leaves no black view and records nothing', async () => {
  const r = rig();
  let baked;
  r.director.filmWorlds = () => [0];
  r.director.prepare = () => new Promise((resolve) => { baked = resolve; });
  const film = r.director.film('orbit');
  await turns();
  r.director.stop('escape');
  baked();
  await assert.rejects(film, aborted);
  assert.deepEqual(r.log, []);
  restored(r);
});

test('a film stopped just after it is prepared records nothing', async () => {
  const r = rig();
  const pose = r.director.pose.bind(r.director);
  r.director.pose = (run, t) => { pose(run, t); if (r.director.run === run && r.engine.settings.fade === 0) setImmediate(() => r.director.stop('escape')); };
  await assert.rejects(r.director.film('orbit'), aborted);
  assert.deepEqual(r.log, []);
  restored(r);
});

test('a film stopped while the recording starts discards it', async () => {
  const r = rig({ onRecord: (d) => d.stop('escape') });
  await assert.rejects(r.director.film('orbit'), aborted);
  assert.deepEqual(r.log, ['record', 'discard']);
  restored(r);
});

test('a finished film is saved, and music that was on comes back after it', async () => {
  const r = rig();
  const film = r.director.film('orbit', { credits: false });
  await turns();
  assert.equal(r.director.preparing, false, 'recording');
  r.director.update(1000); r.director.update(1e7);
  const result = await film;
  assert.equal(result.reason, 'end');
  assert.deepEqual(r.log, ['record', 'stop']);
  assert.deepEqual(audio.calls, ['fadeOut', 'unfade']);
});

test('a recording that fails ends the film at once and reports the error', async () => {
  const r = rig();
  const film = r.director.film('orbit', { credits: false });
  await turns();
  r.recording.error = new Error('encoder gave up');
  r.recording.opts.onError(r.recording.error);
  await assert.rejects(film, /encoder gave up/);
  restored(r);
});

test('[ and ] may come with Option or AltGr; other shortcuts may not', () => {
  const k = (key, mods = {}) => WS.ui.chorded({ key, altKey: false, ctrlKey: false, metaKey: false, ...mods });
  assert.equal(k('['), false);
  assert.equal(k(']', { altKey: true }), false, 'Option on a Mac');
  assert.equal(k('[', { altKey: true, ctrlKey: true }), false, 'AltGr on Windows');
  assert.equal(k('[', { metaKey: true }), true);
  assert.equal(k('[', { ctrlKey: true }), true);
  assert.equal(k('r', { altKey: true }), true);
  assert.equal(k('r', { ctrlKey: true }), true);
});

test('a world file may not raise the quality past Ultra; a viewer at Max stays there', () => {
  WS.render = { ...WS.render, QUALITY: { low: {}, medium: {}, high: {}, ultra: {}, max: {} } };
  const asked = (current, q) => {
    let set = current;
    const app = { type: 'terran', engine: { quality: { id: current }, setQuality: (id) => { set = id; }, on: () => () => {} }, setSetting() {}, show() {} };
    WS.ui.export.loadWorld(app, { type: 'terran', seed: 1, view: { q } });
    return set;
  };
  assert.equal(asked('high', 'max'), 'ultra');
  assert.equal(asked('ultra', 'max'), 'ultra');
  assert.equal(asked('max', 'max'), 'max');
  assert.equal(asked('high', 'medium'), 'medium');
});
