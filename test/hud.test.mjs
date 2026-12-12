// Tests for the in-picture HUD: no npm dependencies, no Chrome, no GL.
//   node --test test/hud.test.mjs
// The content model (Hud.describe) is checked for every world type, the timeline maths for monotonic reveals and an outro that
// reaches zero, the telemetry against known orbital numbers, and the painter with a recording 2D context: it must not throw
// for any world, any size or any time, and must never draw 'undefined', 'NaN' or 'null'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = loadGenerator(root);
const sandbox = vm.createContext({ console, performance, addEventListener() {}, document: { createElement: () => ({ getContext: () => null }) } });
sandbox.window = sandbox;
sandbox.WS = WS;
vm.runInContext(readFileSync(path.join(root, 'src/render/hud.js'), 'utf8'), sandbox, { filename: 'src/render/hud.js' });
vm.runInContext(readFileSync(path.join(root, 'src/render/hud-styles.js'), 'utf8'), sandbox, { filename: 'src/render/hud-styles.js' });
const Hud = WS.render.Hud;
const plain = (v) => JSON.parse(JSON.stringify(v));
const types = WS.gen.visibleTypes();
const SEEDS = [1, 7];
const BAD = /undefined|NaN|\bnull\b|\[object/;
const specOf = (id, seed) => plain(WS.gen.createSpec(id, seed));

/** a 2D context that records what is drawn; measureText is a plausible 0.55 em per character */
function recorder() {
  const calls = [], texts = [];
  let font = '10px sans';
  const target = {
    set font(v) { font = v; }, get font() { return font },
    measureText: (s) => ({ width: String(s).length * (parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10) * 0.55) }),
    createLinearGradient: (...a) => { calls.push(['createLinearGradient', ...a]); return { addColorStop: (k, c) => { calls.push(['addColorStop', k, c]); } }; },
    createRadialGradient: (...a) => { calls.push(['createRadialGradient', ...a]); return { addColorStop: (k, c) => { calls.push(['addColorStop', k, c]); } }; },
    fillText: (s, x, y) => { texts.push(String(s)); calls.push(['fillText', s, x, y]); },
  };
  const g = new Proxy(target, {
    get(t, k) { if (k in t) return t[k]; if (k === 'letterSpacing') return '0px'; return (...a) => { calls.push([k, ...a]); }; },
    set(t, k, v) { t[k] = v; return true; },
    has(t, k) { return k in t || k === 'letterSpacing'; },
  });
  return { g, calls, texts };
}
const finiteArgs = (calls) => calls.filter(([k]) => ['fillRect', 'strokeRect', 'moveTo', 'lineTo', 'arc', 'arcTo', 'ellipse', 'fillText', 'translate', 'scale', 'rotate', 'rect', 'clearRect', 'quadraticCurveTo'].includes(k))
  .every((c) => c.slice(1).filter((v) => typeof v === 'number').every(Number.isFinite));

test('describe() builds a clean model for every world type', () => {
  for (const t of types) {
    for (const seed of SEEDS) {
      const spec = specOf(t.id, seed);
      const c = Hud.describe(spec);
      const tag = `${t.id}#${seed}`;
      assert.ok(c.name && c.type && c.overline && c.subtitle, `${tag}: names`);
      assert.equal(c.type, spec.typeName, `${tag}: type`);
      assert.ok(c.subtitle.includes(spec.typeName.toUpperCase()), `${tag}: subtitle`);
      assert.ok(c.seed.startsWith('SEED '), `${tag}: seed`);
      assert.ok(c.rows.length >= 4, `${tag}: only ${c.rows.length} data rows`);
      assert.equal(new Set(c.rows.map((r) => r.key)).size, c.rows.length, `${tag}: row keys are unique`);
      for (const r of c.rows) {
        assert.ok(r.label && r.text, `${tag}: row ${r.key}`);
        assert.ok(!BAD.test(`${r.label} ${r.text} ${r.unit}`), `${tag}: row ${r.key} says ${r.text}`);
        if (r.value !== null) assert.ok(Number.isFinite(r.value), `${tag}: ${r.key} value`);
      }
      assert.ok(strings(c).every((x) => !BAD.test(x)), `${tag}: ${strings(c).find((x) => BAD.test(x))}`);
      for (let i = 1; i < c.atmosphere.length; i++) assert.ok(c.atmosphere[i - 1].pct >= c.atmosphere[i].pct, `${tag}: gases sorted`);
      for (const g of c.atmosphere) assert.ok(g.formula && g.text.endsWith('%'), `${tag}: gas ${g.formula}`);
      if (c.habitability) assert.ok(c.habitability.score >= 0 && c.habitability.score <= 100 && c.habitability.rating, `${tag}: habitability`);
      for (const r of c.resources) assert.ok(r.abundance === null || (r.abundance >= 0 && r.abundance <= 5), `${tag}: resource pips`);
      if (c.globe) assert.ok(['terrestrial', 'gas', 'shrouded', 'broken', 'crescent'].includes(c.family), `${tag}: globe family`);
      assert.ok(c.description.length <= 120, `${tag}: description length`);
      // the same numbers as the Data tab for the first rows
      const radius = c.rows.find((r) => r.key === 'radius');
      if (spec.physical?.radiusKm) assert.ok(radius && radius.value === spec.physical.radiusKm, `${tag}: radius`);
      const mass = c.rows.find((r) => r.key === 'mass');
      if (spec.physical?.massEarth !== undefined) assert.ok(mass && mass.value === spec.physical.massEarth, `${tag}: mass`);
    }
  }
});

/** every string in a value (the model holds `null` where there is no data: that is not text) */
const strings = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out); return out; };

test('describe() copes with a nearly empty spec', () => {
  for (const spec of [undefined, null, {}, { name: 'X' }, { physical: {}, game: {} }, { physical: { radiusKm: NaN, atmosphere: [null, { gas: 'N2' }, { gas: 'Ar', pct: 'x' }] }, game: { hazards: [null, { name: 'Heat' }], resources: [null, 'Ore'] } }]) {
    const c = Hud.describe(spec);
    assert.ok(c.name && strings(c).every((x) => !BAD.test(x)), JSON.stringify(spec));
    assert.ok(Array.isArray(c.rows) && Array.isArray(c.atmosphere) && Array.isArray(c.hazards));
  }
});

test('formatting follows the Data tab', () => {
  const f = Hud.fmt;
  assert.equal(f.nice(6414), '6,414');
  assert.equal(f.nice(0.993), '0.99');
  assert.equal(f.nice(56601553), '56.6 M');
  assert.equal(f.nice(184), '184');
  assert.equal(f.nice(14.04), '14');
  assert.equal(f.nice(2.7e-5), '2.7e−5');
  assert.equal(f.signed(34.2), '+34');
  assert.equal(f.signed(-5.5, 1), '−5.5');
  assert.equal(f.clock(0), '00:00');
  assert.equal(f.clock(75.9), '01:15');
  assert.equal(f.altText(3812.4), '3,812');
  assert.equal(f.altText(86.34), '86.3');
  assert.equal(f.altText(161e6), '161 M');
  assert.equal(f.subscript('CO2'), 'CO₂');
  const row = { key: 'radius', text: '6,414', value: 6414 };
  assert.equal(f.countText(row, 1), '6,414');
  assert.equal(f.countText(row, 0.5), '3,207');
  assert.equal(f.countText({ key: 'day', text: 'Locked', value: null }, 0.3), 'Locked');
});

test('the timeline reveals monotonically and the outro reaches zero', () => {
  const T = Hud.timeline;
  for (let i = 0; i < 12; i++) {
    let last = -1;
    for (let t = 0; t <= 20; t += 0.05) {
      const p = T.rowProgress(t, i);
      assert.ok(p >= 0 && p <= 1 && p >= last - 1e-12, `row ${i} at ${t}`);
      last = p;
    }
    assert.equal(T.rowProgress(0, i), 0);
    assert.equal(T.rowProgress(20, i), 1);
    if (i) assert.ok(T.rowProgress(5, i) <= T.rowProgress(5, i - 1) + 1e-12, 'later rows reveal later');
  }
  let last = -1;
  for (let t = 0; t <= 6; t += 0.02) { const n = T.nameChars(t, 17); assert.ok(n >= last && n >= 0 && n <= 17); last = n; }
  assert.equal(T.nameChars(0, 17), 0);
  assert.equal(T.nameChars(10, 17), 17);
  // the outro: untouched before it starts, zero once it is over, never up again
  let prev = 2;
  for (let t = 0; t <= 20; t += 0.05) { const o = T.outro(t, 8, 2.5); assert.ok(o <= prev + 1e-12 && o >= 0 && o <= 1); prev = o; }
  assert.equal(T.outro(7.9, 8, 2.5), 1);
  assert.equal(T.outro(10.5, 8, 2.5), 0);
  assert.equal(T.outro(3, null, 2.5), 1);
  // the title card: nothing before 1.8 s (the film is still fading in), fully there in the middle of its hold, gone after
  assert.equal(T.titleAlpha(1.0), 0);
  assert.ok(T.titleAlpha(T.titleMid) > 0.99);
  assert.equal(T.titleAlpha(T.titleHoldEnd + T.titleOut + 0.1), 0);
  assert.ok(T.titleStart >= 1.6, 'starts after the 1.6 s film fade-in');
  // the intro is over when the last element has appeared
  assert.ok(T.settledAt({ rows: new Array(11) }) > T.afterRows(11) + 2);
});

test('telemetry gives the numbers an orbit has', () => {
  const content = { globe: true, radiusKm: 6371, massEarth: 1, surfaceRadius: 1, family: 'terrestrial' };
  const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // 400 km up (the camera is on +x, the star straight above it): the ISS number
  const r = 1 + 400 / 6371;
  const tel = Hud.telemetry(content, { camera: { pos: [r, 0, 0] }, invRotation: identity, sunDir: [1, 0, 0] });
  assert.ok(Math.abs(tel.altitude - 400) < 1e-6);
  assert.ok(Math.abs(tel.velocity - 7.67) < 0.02, `orbital speed ${tel.velocity}`);
  assert.ok(Math.abs(tel.lat) < 1e-9 && Math.abs(tel.lon) < 1e-9 && Math.abs(tel.sun - 90) < 1e-6);
  // above the north pole, then over lon +90 (the survey map's convention: lon = atan2(-z, x))
  assert.ok(Math.abs(Hud.telemetry(content, { camera: { pos: [0, 2, 0] }, invRotation: identity, sunDir: [0, 1, 0] }).lat - 90) < 1e-6);
  assert.ok(Math.abs(Hud.telemetry(content, { camera: { pos: [0, 0, -2] }, invRotation: identity, sunDir: [1, 0, 0] }).lon - 90) < 1e-6);
  assert.ok(Hud.telemetry(content, { camera: { pos: [0, 0, 2] }, invRotation: identity, sunDir: [1, 0, 0] }).lon < -89);
  // a ring or a swarm has no altitude: a range from its centre
  const ring = Hud.telemetry({ globe: false, radiusKm: 1000 }, { camera: { pos: [0, 3, 4] } });
  assert.equal(ring.altitude, undefined);
  assert.ok(Math.abs(ring.range - 5000) < 1e-9);
  assert.deepEqual(plain(Hud.telemetry(null, {})), {});
  assert.deepEqual(plain(Hud.telemetry(content, {})), {});
  // readouts are strings the painter can draw
  const cells = Hud.readouts(tel, content);
  assert.deepEqual(plain(cells.map((c) => c.id)), ['alt', 'vel', 'sun', 'lat', 'lon']);
  assert.ok(cells.every((c) => c.label && c.text && !BAD.test(c.text + c.unit)));
  // the degree sign sits on the number; the unit is only the hemisphere; latitude and longitude have a fixed width
  const fmt = (t) => plain(Hud.readouts(t, content).map((c) => `${c.label} ${c.text}${c.unit ? ' ' + c.unit : ''}`));
  assert.deepEqual(fmt({ altitude: 17638, velocity: 4.06, sun: -7.4, lat: -5.24, lon: 49.87 }), ['ALT 17,638 km', 'VEL 4.06 km/s', 'SUN −7°', 'LAT 05.2° S', 'LON 049.9° E']);
  assert.deepEqual(fmt({ range: 123456 }), ['RANGE 123,456 km']);
  assert.deepEqual(fmt({ lat: 12.34, lon: -170.04 }), ['LAT 12.3° N', 'LON 170.0° W']);
});

test('the painter draws every world at every size and time without bad text or numbers', () => {
  const sizes = [[1920, 1080], [1280, 720], [640, 360], [1080, 1920], [2560, 1080], [800, 800]];
  const times = [0, 0.5, 2, 3.5, 5, 7, 12, 40];
  const pick = ['terran', 'gas-giant', 'ring-world', 'asteroids', 'dyson-swarm', 'lava', 'noetic-loom', 'shattered', 'shrouded', 'crescent', 'broken']
    .filter((id) => types.some((t) => t.id === id));
  const tidal = types.find((t) => specOf(t.id, 3).display?.tidallyLocked);
  if (tidal) pick.push(tidal.id);
  for (const id of pick) {
    const spec = specOf(id, 7);
    const content = Hud.describe(spec);
    for (const [W, H] of sizes) {
      for (const mode of ['full', 'title']) {
        for (const t of times) {
          const { g, calls, texts } = recorder();
          const frame = { camera: { pos: [0, 0.3, 3.4] }, invRotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], sunDir: [0.6, 0.3, 0.74] };
          const cells = Hud.readouts(Hud.telemetry(content, frame), content);
          Hud.paint(g, W, H, { content, accent: [140, 200, 255], mode, t, readouts: cells, ladderValue: 9000, clockText: Hud.fmt.clock(t), caption: { text: 'Descent', prev: 'Orbit', k: 0.4 } });
          const tag = `${id} ${W}x${H} ${mode} t=${t}`;
          assert.ok(texts.every((s) => !BAD.test(s)), `${tag}: drew ${texts.find((s) => BAD.test(s))}`);
          assert.ok(finiteArgs(calls), `${tag}: a coordinate is not finite`);
        }
      }
    }
    // fully revealed: the name, the type and the data are there
    const { g, texts } = recorder();
    Hud.paint(g, 1920, 1080, { content, accent: [140, 200, 255], mode: 'full', t: Hud.timeline.settledAt(content), readouts: [], clockText: '', caption: { text: null, prev: null, k: 1 } });
    const said = texts.join(' ');
    assert.ok(said.includes(content.name.split(' ')[0]), `${id}: the name is drawn`);
    assert.ok(said.includes(content.rows[0].label) && said.includes(content.rows[0].text), `${id}: the first data row is drawn`);
    // before the film's own fade-in is over nothing is drawn yet
    const early = recorder();
    Hud.paint(early.g, 1920, 1080, { content, accent: [140, 200, 255], mode: 'full', t: 0.2, readouts: [], clockText: '', caption: { text: null, prev: null, k: 1 } });
    assert.equal(early.texts.filter((s) => s.trim()).length, 0, `${id}: nothing is written at t = 0.2 s`);
  }
});

test('the HUD object is safe at any time and keeps its promises', () => {
  const gl = { drawingBufferWidth: 100, drawingBufferHeight: 100 };
  const settings = { hud: 'off' };
  const hud = new Hud({ glu: { gl }, gl, settings });
  // before any world, and while off
  hud.begin(); hud.end(1); hud.seek(2); hud.seek(null); hud.seek(Infinity); hud.seek(null); hud.caption = 'x'; hud.caption = null;
  assert.equal(hud.mode, 'off');
  assert.equal(hud.render({}, { alpha: 1 }), undefined, 'render before a world is a no-op');
  // settings.hud is the switch: assigning it sets the mode, and enabling restarts the intro
  hud.setWorld(specOf('terran', 7), null);
  assert.equal(hud.content.name, specOf('terran', 7).name);
  hud.t0 -= 60000;
  settings.hud = 'full';
  assert.equal(hud.mode, 'full');
  assert.ok(hud._now() < 1, 'switching on restarts the intro');
  // seek: freezes; Infinity is the fully revealed state; null runs on; begin() runs on from zero
  hud.seek(3);
  assert.equal(hud._now(), 3);
  hud.seek(Infinity);
  assert.ok(hud._now() >= Hud.timeline.settledAt(hud.content));
  settings.hud = 'title';
  hud.seek(Infinity);
  assert.equal(hud._now(), Hud.timeline.titleMid, 'a title card seeks to the middle of its hold');
  hud.seek(null);
  assert.ok(hud._now() < 1);
  // end(): the outro runs from now
  settings.hud = 'full';
  hud.t0 -= 20000;
  hud.end(2);
  assert.ok(Math.abs(hud._endAt - hud._now()) < 0.05 && hud._endFor === 2);
  hud.begin();
  assert.equal(hud._endAt, null, 'begin() cancels an outro');
  // caption: assigning the same text again does nothing
  hud.caption = 'Dive';
  const at = hud._capAt;
  hud.caption = 'Dive';
  assert.equal(hud._capAt, at);
  hud.caption = 'Skim';
  assert.equal(hud._capPrev, 'Dive');
  assert.equal(hud.caption, 'Skim');
  settings.hud = 'off';
  assert.equal(hud.mode, 'off');
  assert.deepEqual(plain(Object.keys(settings)), ['hud'], 'the settings object keeps its shape');
  assert.equal(JSON.parse(JSON.stringify(settings)).hud, 'off');
});

/** a GL stand-in: constants are numbers, every method is recorded, and a method can be made to throw */
function fakeGL(failOn) {
  const calls = [];
  const found = { unit: 33989, program: { name: 'the pass before' }, tex0: { name: 'bound on unit 0' }, current: { name: 'cached program' } };
  const consts = { TEXTURE0: 33984, TEXTURE_2D: 3553, ACTIVE_TEXTURE: 34016, CURRENT_PROGRAM: 35725, TEXTURE_BINDING_2D: 32873 };
  let n = 100;
  const gl = new Proxy({ drawingBufferWidth: 320, drawingBufferHeight: 180, found }, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      if (k === 'getParameter') return (p) => (p === consts.ACTIVE_TEXTURE ? found.unit : p === consts.CURRENT_PROGRAM ? found.program : p === consts.TEXTURE_BINDING_2D ? found.tex0 : 0);
      if (/^[A-Z0-9_]+$/.test(k)) return consts[k] ?? ++n;
      return (...a) => { calls.push([k, ...a]); if (k === failOn) throw new Error('boom'); return k.startsWith('create') ? {} : undefined; };
    },
  });
  const glu = {
    gl, current: found.current,
    screen: () => ({ use() { calls.push(['use']); return { set: (u) => { calls.push(['set', Object.keys(u).join()]); } }; } }),
    bindScreen: (...a) => calls.push(['glu.bindScreen', ...a]),
    blend: (m) => calls.push(['glu.blend', m]),
    drawFullscreen: () => { calls.push(['glu.drawFullscreen']); if (failOn === 'drawFullscreen') throw new Error('boom'); },
    resetState: () => calls.push(['glu.resetState']),
  };
  return { gl, glu, calls };
}
const withCanvas = (fn) => {
  const was = sandbox.document.createElement;
  const { g } = recorder();
  sandbox.document.createElement = () => ({ width: 0, height: 0, getContext: () => g });
  try { return fn(); } finally { sandbox.document.createElement = was; }
};

test('mode off costs nothing: not one GL or 2D call', () => {
  const { gl, glu, calls } = fakeGL();
  const hud = new Hud({ glu, gl, settings: { hud: 'off' } });
  hud.setWorld(specOf('terran', 7), null);
  for (let i = 0; i < 30; i++) hud.render({ camera: { pos: [0, 0, 3] } }, { alpha: 1 });
  assert.equal(calls.length, 0, `drew while off: ${calls.map((c) => c[0]).join()}`);
  assert.equal(hud.stats.renders, 0);
  // and with no world there is nothing to say, even when on
  const bare = fakeGL();
  const none = new Hud({ glu: bare.glu, gl: bare.gl, settings: { hud: 'full' } });
  none.render({}, { alpha: 1 });
  assert.equal(bare.calls.length, 0);
  // fully faded out (the film is black): nothing is drawn either
  const black = fakeGL();
  const dark = new Hud({ glu: black.glu, gl: black.gl, settings: { hud: 'full' } });
  dark.setWorld(specOf('terran', 7), null);
  dark.render({ camera: { pos: [0, 0, 3] } }, { alpha: 0 });
  assert.ok(!black.calls.some((c) => c[0] === 'glu.drawFullscreen'));
});

test('render() leaves the GL state as found, even when something throws', () => {
  withCanvas(() => {
    for (const failOn of [null, 'texSubImage2D', 'drawFullscreen']) {
      const { gl, glu, calls } = fakeGL(failOn);
      const hud = new Hud({ glu, gl, settings: { hud: 'full' } });
      hud.setWorld(specOf('terran', 7), null);
      hud.seek(Infinity);
      const frame = { camera: { pos: [0, 0.3, 3.4] }, invRotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], sunDir: [0.6, 0.3, 0.74] };
      if (failOn) assert.throws(() => hud.render(frame, { alpha: 1 }), /boom/); else hud.render(frame, { alpha: 1 });
      const names = calls.map((c) => c.map(String).join(' '));
      assert.ok(calls.some((c) => c[0] === 'texStorage2D'), 'the texture is allocated once, immutable');
      // the tail of the call list is the clean-up, whatever happened before it: the engine's reset, then what was found is bound again
      const f = gl.found;
      assert.deepEqual(calls.slice(-5).map((c) => c.map((v) => (v === f.tex0 ? 'tex0' : v === f.program ? 'program' : String(v))).join(' ')),
        ['glu.resetState', `activeTexture ${gl.TEXTURE0}`, `bindTexture ${gl.TEXTURE_2D} tex0`, `activeTexture ${f.unit}`, 'useProgram program'], `${failOn}: ${names.slice(-6).join(' | ')}`);
      assert.equal(glu.current, f.current, 'the program cache is as it was');
      if (!failOn) assert.ok(calls.some((c) => c[0] === 'glu.blend' && c[1] === 'premultiplied'), 'composited premultiplied');
    }
  });
});

test('a second frame with nothing new neither repaints nor uploads', () => {
  withCanvas(() => {
    const { gl, glu, calls } = fakeGL();
    const hud = new Hud({ glu, gl, settings: { hud: 'full' } });
    hud.setWorld(specOf('terran', 7), null);
    hud.seek(Infinity);
    const frame = { camera: { pos: [0, 0.3, 3.4] }, invRotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], sunDir: [0.6, 0.3, 0.74] };
    hud.render(frame, { alpha: 1 });
    const uploads = () => calls.filter((c) => c[0] === 'texSubImage2D').length;
    assert.equal(uploads(), 1);
    for (let i = 0; i < 10; i++) hud.render(frame, { alpha: 1 });
    assert.equal(uploads(), 1, 'the picture is still: the same texture is composited again, not uploaded again');
    assert.equal(calls.filter((c) => c[0] === 'glu.drawFullscreen').length, 11, 'it is composited on every frame');
    hud.caption = 'Skim';
    hud.render(frame, { alpha: 1 });
    assert.equal(uploads(), 2, 'a new caption repaints');
    hud.render({ ...frame, camera: { pos: [0, 0.3, 3.0] } }, { alpha: 1 });
    // the live readouts changed: repainted (at most 30 times a second, so allow the throttle)
    hud._drawnAt = -1e9;
    hud.render({ ...frame, camera: { pos: [0, 0.3, 2.9] } }, { alpha: 1 });
    assert.equal(uploads(), 3, 'new telemetry repaints');
  });
});

// ------------------------------------------------------------------------------------------------------------------ styles
const STYLE_IDS = ['survey', 'cockpit', 'mission', 'terminal', 'holo', 'documentary', 'arcade'];
const DEG = Math.PI / 180;
/** a frame from a place and an attitude: lat/lon/alt over the planet, heading/pitch/bank against the local horizon (spin axis +Y, no rotation) */
function frameFrom(content, v) {
  const K = Hud.kit, R = content.radiusKm || 6371, s = content.surfaceRadius || 1;
  const la = v.lat * DEG, lo = v.lon * DEG;
  const U = [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)];
  const N = K.vnorm([-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo)]);
  const E = K.vnorm(K.vcross(N, U));
  const h = (v.heading || 0) * DEG, p = (v.pitch ?? -90) * DEG, b = (v.bank || 0) * DEG;
  const F = [0, 1, 2].map((i) => Math.cos(p) * (Math.cos(h) * N[i] + Math.sin(h) * E[i]) + Math.sin(p) * U[i]);
  const ud = K.vdot(U, F);
  const up0 = K.vnorm([0, 1, 2].map((i) => U[i] - F[i] * ud)), right0 = K.vnorm(K.vcross(F, up0));
  const up = [0, 1, 2].map((i) => up0[i] * Math.cos(b) + right0[i] * Math.sin(b));
  const right = K.vnorm(K.vcross(F, up));
  const d = s + (v.alt ?? 400) / R;
  return { camera: { pos: U.map((x) => x * d), forward: F, right, up, tanHalfFov: Math.tan(17.5 * DEG), aspect: 16 / 9 }, rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], invRotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], sunDir: K.vnorm(v.sun || [0.6, 0.35, 0.72]) };
}

test('Hud.STYLES lists the styles in order, each well formed and able to draw both modes', () => {
  const ids = Hud.STYLES.map((x) => x.id);
  assert.deepEqual(plain(ids.slice(0, STYLE_IDS.length)), STYLE_IDS);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const x of Hud.STYLES) {
    assert.ok(/^[a-z][a-z0-9-]*$/.test(x.id) && x.name.length >= 3 && x.blurb.length >= 30, x.id);
    const def = Hud.styleOf(x.id);
    assert.equal(def.id, x.id);
    assert.equal(typeof def.full, 'function', `${x.id}: full()`);
    assert.equal(typeof def.title, 'function', `${x.id}: title()`);
  }
  assert.equal(Hud.styleOf('no-such-style').id, 'survey', 'an unknown id is the first style');
  assert.throws(() => Hud.registerStyle({ id: 'x' }), /needs an id/);
});

test('every style paints every world type at several sizes and times without bad text or numbers', () => {
  const frames = (content) => [
    { lat: 10, lon: -50, alt: 17638, heading: 0, pitch: -90 },
    { lat: -33, lon: 130, alt: 420, heading: 247, pitch: -7, bank: 12 },
    { lat: 89.5, lon: 10, alt: 90, heading: 10, pitch: 0, bank: -40 },
  ].map((v) => frameFrom(content, v));
  const track = [{ lat: 1, lon: -170 }, { lat: 3, lon: 175 }, { lat: 5, lon: 160 }, { lat: 7, lon: 140 }];
  const state = (content, frame, mode, style, t, extra = {}) => ({
    ...Hud.snapshot(content, frame, mode === 'full'), content, accent: [140, 200, 255], mode, style, t, clockText: Hud.fmt.clock(t), track, vs: -0.4,
    warn: extra.warn ?? null, caption: { text: 'Descent', prev: 'Orbit', k: extra.k ?? 0.4 }, chapter: { index: 2, text: 'Descent', age: extra.age ?? 2 }, recording: !!extra.rec, frozen: false,
  });
  const warn = { id: 'low', kind: 'warning', text: 'LOW ALTITUDE', sub: 'BELOW SAFE MARGIN', age: 0.5 };
  const wanted = ['terran', 'gas-giant', 'ring-world', 'asteroids', 'dyson-swarm', 'lava', 'noetic-loom', 'shattered', 'shrouded', 'crescent', 'broken'].filter((id) => types.some((x) => x.id === id));
  const sizes = [[1920, 1080], [1280, 720], [640, 360], [1080, 1920], [2560, 1080], [800, 800]];
  const times = [0, 0.4, 1.8, 2.6, 3.5, 5, 8, 14, 60];
  for (const style of STYLE_IDS) {
    // every visible type, two sizes, the end of the intro and a title card
    for (const ty of types) {
      const content = Hud.describe(specOf(ty.id, 3));
      for (const [W, H] of [[1920, 1080], [1080, 1920]]) {
        for (const mode of ['full', 'title']) {
          const { g, calls, texts } = recorder();
          Hud.paint(g, W, H, state(content, frames(content)[1], mode, style, mode === 'full' ? 12 : 4.5, { warn: mode === 'full' ? warn : null }));
          const tag = `${style} ${ty.id} ${W}x${H} ${mode}`;
          assert.ok(texts.every((s) => !BAD.test(s)), `${tag}: drew ${texts.find((s) => BAD.test(s))}`);
          assert.ok(finiteArgs(calls), `${tag}: a coordinate is not finite`);
          assert.ok(texts.some((s) => s.trim()), `${tag}: nothing written`);
        }
      }
    }
    // some worlds at every size, time and attitude
    for (const id of wanted) {
      const content = Hud.describe(specOf(id, 7));
      for (const [W, H] of sizes) for (const mode of ['full', 'title']) for (const t of times) for (const fr of frames(content)) {
        const { g, calls, texts } = recorder();
        Hud.paint(g, W, H, state(content, fr, mode, style, t, { rec: t > 5, k: t / 10 % 1, age: t % 6 }));
        const tag = `${style} ${id} ${W}x${H} ${mode} t=${t}`;
        assert.ok(texts.every((s) => !BAD.test(s)), `${tag}: drew ${texts.find((s) => BAD.test(s))}`);
        assert.ok(finiteArgs(calls), `${tag}: a coordinate is not finite`);
      }
      // at the very first instant nothing is written yet (the film is still fading in)
      const early = recorder();
      Hud.paint(early.g, 1920, 1080, state(content, frames(content)[0], 'full', style, 0.2));
      assert.equal(early.texts.filter((s) => s.trim()).length, 0, `${style} ${id}: nothing is written at t = 0.2 s`);
    }
  }
});

test('attitude gives back the heading, pitch and bank a camera was built from', () => {
  const content = { globe: true, radiusKm: 6371, massEarth: 1, surfaceRadius: 1 };
  for (const [lat, lon, h, p, b] of [[10, -50, 0, -90, 0], [-33, 130, 247, -7, 12], [60, 20, 90, 15, -30], [0, 0, 359, 0, 0], [-85, 170, 180, -45, 25]]) {
    const att = Hud.attitude(content, frameFrom(content, { lat, lon, alt: 500, heading: h, pitch: p, bank: b }));
    const tag = `lat ${lat} lon ${lon} h ${h} p ${p} b ${b}`;
    assert.ok(Math.abs(att.pitch - p) < 1e-6, `${tag}: pitch ${att.pitch}`);
    if (p > -89) {
      const dh = Math.abs(((att.heading - h + 540) % 360) - 180);
      assert.ok(dh < 1e-5, `${tag}: heading ${att.heading}`);
      assert.ok(Math.abs(att.bank - b) < 1e-5, `${tag}: bank ${att.bank}`);
    } else assert.equal(att.heading, null, 'looking straight down has no heading');
  }
  // a world that is not one body uses its own axes: level and north for a camera looking along -Z
  const ring = Hud.attitude({ globe: false }, { camera: { pos: [0, 0, 5], forward: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0] } });
  assert.ok(Math.abs(ring.pitch) < 1e-9 && Math.abs(ring.heading) < 1e-9 && Math.abs(ring.bank) < 1e-9);
  assert.equal(Hud.attitude(content, {}), null);
});

test('the sun in object space and the terminator are consistent', () => {
  const info = Hud.sunInfo({ sunDir: [0, 0, -1], invRotation: [1, 0, 0, 0, 1, 0, 0, 0, 1] });
  assert.ok(Math.abs(info.lat) < 1e-9 && Math.abs(info.lon - 90) < 1e-9, 'the survey map\'s convention: lon = atan2(-z, x)');
  for (const s of [[0.6, 0.35, 0.72], [-0.3, 0.8, 0.1], [0.2, -0.5, -0.7], [1, 0, 0]]) {
    const n = Math.hypot(...s), sd = s.map((v) => v / n);
    for (let lon = -180; lon <= 180; lon += 20) {
      const lat = Hud.terminatorLat(sd, lon) * DEG, l = lon * DEG;
      const p = [Math.cos(lat) * Math.cos(l), Math.sin(lat), -Math.cos(lat) * Math.sin(l)];
      if (Math.abs(sd[1]) > 0.01) assert.ok(Math.abs(p[0] * sd[0] + p[1] * sd[1] + p[2] * sd[2]) < 1e-9, `sun ${sd} lon ${lon}: the point is not on the terminator`);
    }
  }
  // where the planet is: straight ahead, its size from its distance
  const content = { globe: true, radiusKm: 6371, surfaceRadius: 1 };
  const tg = Hud.project(content, { camera: { pos: [0, 0, 3], forward: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0], tanHalfFov: 0.3, aspect: 2 } });
  assert.ok(Math.abs(tg.x) < 1e-9 && Math.abs(tg.y) < 1e-9);
  assert.ok(Math.abs(tg.r - Math.tan(Math.asin(1 / 3)) / 0.3) < 1e-9);
  assert.equal(Hud.project(content, { camera: { pos: [0, 0, 3], forward: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0], tanHalfFov: 0.3, aspect: 2 } }), null, 'behind the camera');
});

test('the session remembers vertical speed, the ground track and which warnings have fired', () => {
  const content = { radiusKm: 1000, atmosphere: [{ gas: 'N2' }], family: 'terrestrial', globe: true };
  const ses = new Hud.Session();
  // descending at 10 km/s: the smoothed vertical speed converges on it
  let alt = 5000;
  for (let i = 0; i < 120; i++) { ses.update(i * 0.05, { altitude: alt, lat: 0, lon: i }, content); alt -= 0.5; }
  assert.ok(Math.abs(ses.vs + 10) < 0.5, `vertical speed ${ses.vs}`);
  assert.ok(ses.track.length >= 25 && ses.track.length <= 31, `a sample about every 0.2 s: ${ses.track.length}`);
  // warnings fire once, on the way down, and only when the camera crosses (not when it starts below)
  const w = new Hud.Session(), seen = [];
  for (const [i, a] of [3000, 1800, 1400, 900, 300, 120, 100, 60, 90, 400, 120, 70].entries()) { w.update(i, { altitude: a }, content); if (w.warn && w.warn.at === i) seen.push(w.warn.id); }
  assert.deepEqual(seen, ['orbit', 'interface', 'low', 'terrain', 'periapsis', 'low', 'terrain'], 'each fires on the way down, the closest approach is announced when it starts to open, and after climbing back they are armed again (a banner is not repeated while it hovers)');
  assert.ok(seen.includes('orbit') && seen.includes('interface') && seen.includes('low') && seen.includes('terrain'), seen.join());
  assert.ok(seen.filter((x) => x === 'orbit').length === 1, 'the orbit banner fired once');
  const b = new Hud.Session();
  b.update(0, { altitude: 50 }, content);
  b.update(1, { altitude: 49 }, content);
  assert.equal(b.warn, null, 'starting low is not a crossing');
  assert.equal(w.active(1000), null, 'a banner ends');
  assert.equal(new Hud.Session().active(0), null);
  // a gap is not differentiated across
  const g2 = new Hud.Session();
  g2.update(0, { altitude: 1000 }, content); g2.update(0.1, { altitude: 900 }, content); g2.update(5, { altitude: 100 }, content);
  assert.equal(g2.vs, 0);
});

test('the vertical speed of a camera that outruns any craft reads as a flight path angle of the speed shown', () => {
  const content = { radiusKm: 6000, family: 'terrestrial', globe: true };
  // a straight dive that sinks 2000 km every second, over one point of the ground: the whole orbital speed, downwards
  const dive = new Hud.Session();
  let alt = 20000;
  for (let i = 0; i < 100; i++) { dive.update(i * 0.05, { altitude: alt, lat: 10, lon: 20, velocity: 4 }, content); alt -= 100; }
  assert.ok(Math.abs(dive.vs + 4) < 0.2, `a straight dive reads as the speed shown: ${dive.vs}`);
  // a level pass at one height covering ground at a few thousand km/s: none
  const level = new Hud.Session();
  for (let i = 0; i < 100; i++) level.update(i * 0.05, { altitude: 500, lat: 0, lon: i * 2, velocity: 4 }, content);
  assert.ok(Math.abs(level.vs) < 0.05, `a level pass reads as none: ${level.vs}`);
  // a slanting descent is between the two, and never faster than the speed shown; a climb is the other sign
  const slant = new Hud.Session(), climb = new Hud.Session();
  for (let i = 0; i < 100; i++) {
    slant.update(i * 0.05, { altitude: 20000 - i * 100, lat: 0, lon: i * 0.5, velocity: 4 }, content);
    climb.update(i * 0.05, { altitude: 1000 + i * 100, lat: 0, lon: i * 0.5, velocity: 4 }, content);
  }
  assert.ok(slant.vs < -0.5 && slant.vs > -4, `a slanting descent: ${slant.vs}`);
  assert.ok(climb.vs > 0.5 && climb.vs < 4, `a climb: ${climb.vs}`);
  // the longitude wraps: going from 179 to -179 degrees is a short way, not a lap
  const wrap = new Hud.Session();
  wrap.update(0, { altitude: 500, lat: 0, lon: 179, velocity: 4 }, content);
  wrap.update(0.1, { altitude: 500, lat: 0, lon: -179, velocity: 4 }, content);
  assert.ok(Math.abs(wrap.vs) < 0.01, `no lap: ${wrap.vs}`);
});

test('the phase of the flight is what a flight computer would say: read from the height and the motion, never the name of a shot', () => {
  const air = { radiusKm: 6000, atmosphere: [{ gas: 'N2' }], family: 'terrestrial' };
  const airless = { radiusKm: 1700, atmosphere: [], family: 'terrestrial' };
  const gas = { radiusKm: 70000, atmosphere: [{ gas: 'H2' }], family: 'gas' };
  const at = (c, h, climb, more = {}) => (Hud.phaseOf(c, { value: h * c.radiusKm, globe: true, climb, ...more }) || {}).label;
  const S = Hud.PHASE.steady * 4; // clearly closing or opening
  // far off, in a high orbit, in a medium one, in a low one: holding, closing and opening
  assert.equal(at(air, 9, 0), 'LONG-RANGE SCAN');
  assert.equal(at(air, 9, -S), 'APPROACH');
  assert.equal(at(air, 9, S), 'OUTBOUND');
  assert.equal(at(air, 4, 0), 'HIGH ORBIT');
  assert.equal(at(air, 1, 0), 'MEDIUM ORBIT');
  assert.equal(at(air, 1, -S), 'INBOUND');
  assert.equal(at(air, 1, S), 'OUTBOUND');
  assert.equal(at(air, 0.2, 0), 'LOW ORBIT');
  assert.equal(at(air, 0.2, -S), 'ATMOSPHERIC ENTRY', 'with an atmosphere to enter');
  assert.equal(at(airless, 0.2, -S), 'DESCENT', 'without one');
  assert.equal(at(air, 0.2, S), 'ASCENT');
  // over the surface, and over the cloud tops of a gas giant
  assert.equal(at(air, 0.05, 0), 'SURFACE SURVEY');
  assert.equal(at(air, 0.05, -S), 'TERRAIN APPROACH');
  assert.equal(at(air, 0.05, S), 'CLIMB OUT');
  assert.equal(at(gas, 0.05, 0), 'CLOUD-TOP SURVEY');
  assert.equal(at(gas, 0.05, -S), 'CLOUD-TOP APPROACH');
  // holding a height, what is below says more: the terminator, a pole, the night side (not while the height changes)
  assert.equal(at(air, 0.5, 0, { sun: 2 }), 'TERMINATOR CROSSING');
  assert.equal(at(air, 0.5, 0, { lat: -80, sun: 30 }), 'POLAR PASS');
  assert.equal(at(air, 0.5, 0, { sun: -30, lat: 10 }), 'NIGHT PASS');
  assert.equal(at(air, 0.5, 0, { sun: 40, lat: 10 }), 'MEDIUM ORBIT');
  assert.equal(at(air, 0.5, -Hud.PHASE.steady * 2, { sun: 2 }), 'TERMINATOR CROSSING', 'a slow drift still crosses it');
  assert.equal(at(air, 0.5, -S, { sun: 2 }), 'INBOUND', 'a descent is a descent over the terminator too');
  assert.equal(at(air, 9, 0, { sun: 2 }), 'LONG-RANGE SCAN', 'and far off the ground is not what matters');
  // a ring, a swarm or a field has a range from its centre and no ground
  const ring = { radiusKm: 100000, atmosphere: [], family: 'special' };
  const far = (h, climb) => (Hud.phaseOf(ring, { value: h * ring.radiusKm, globe: false, climb }) || {}).label;
  assert.deepEqual([far(5, 0), far(5, -S), far(2, 0), far(2, -S), far(2, S), far(0.8, 0), far(0.8, -S), far(0.8, S)],
    ['LONG-RANGE SCAN', 'APPROACH', 'STANDOFF ORBIT', 'INBOUND', 'OUTBOUND', 'CLOSE PASS', 'CLOSE APPROACH', 'BREAKING AWAY']);
  // nothing is known: nothing is said
  assert.equal(Hud.phaseOf(null, { value: 5 }), null);
  assert.equal(Hud.phaseOf(air, { value: undefined }), null);
  assert.equal(Hud.phaseOf({ radiusKm: 0 }, { value: 5 }), null);
  // none of the words the camera uses for its shots
  for (const label of Object.values(Hud.PHASES)) assert.ok(!/ARRIVAL|FLYBY|DEPARTURE|\bDIVE\b|SKIM|PHASES|TIME-LAPSE|\bPOLE\b/.test(label), label);
});

test('a phase is announced once it has lasted, a still takes it at once, and the closest approach of a pass is announced once', () => {
  const content = { radiusKm: 6000, atmosphere: [{ gas: 'N2' }], family: 'terrestrial' };
  const feed = (alt, seconds, ses, t0 = 0, immediate = false) => {
    for (let t = t0, i = 0; t <= t0 + seconds + 1e-9; t += 0.05, i++) ses.update(t, { altitude: alt(t) * 6000, lat: 0, lon: t * 2, velocity: 5, sun: 40 }, content, immediate);
    return t0 + seconds;
  };
  // it holds one radius, then sinks (0.4 of its height per second)
  const ses = new Hud.Session();
  let t = feed(() => 1, 2, ses);
  assert.equal(ses.phase.label, 'MEDIUM ORBIT');
  t = feed((x) => Math.exp(-0.4 * (x - 2)), 0.5, ses, t);
  assert.equal(ses.phase.label, 'MEDIUM ORBIT', 'closing for half a second is not yet a phase');
  assert.ok(ses.cand && ses.cand.label === 'INBOUND', 'it is waiting to see');
  feed((x) => Math.exp(-0.4 * (x - 2)), 1.6, ses, t);
  assert.equal(ses.phase.label, 'INBOUND', 'once it has lasted');
  // a glance at a threshold and back is never announced
  const blink = new Hud.Session();
  feed(() => 1, 2, blink);
  feed((x) => 1 - 0.04 * Math.min(1, (x - 2) / 0.4), 0.4, blink, 2); // a 4 % dip in 0.4 s, then level: closing for well under a second
  feed(() => 0.96, 3, blink, 2.4);
  assert.equal(blink.phase.label, 'MEDIUM ORBIT');
  const wobble = new Hud.Session(); // a height that wavers about a radius is not a series of phases
  for (let t = 0; t <= 8; t += 0.05) wobble.update(t, { altitude: (1 + 0.02 * Math.sin(Math.PI * t)) * 6000, lat: 0, lon: t, velocity: 5, sun: 40 }, content);
  assert.equal(wobble.phase.label, 'MEDIUM ORBIT');
  // a frozen picture has no time to wait
  const still = new Hud.Session();
  still.update(0, { altitude: 6000, lat: 0, lon: 0, velocity: 5, sun: 40 }, content, true);
  assert.equal(still.phase.label, 'MEDIUM ORBIT');
  still.update(0.1, { altitude: 300, lat: 0, lon: 0, velocity: 5, sun: 40 }, content, true);
  assert.notEqual(still.phase.label, 'MEDIUM ORBIT', 'taken at once');
  // a flyby: closing, a closest approach, opening. One banner for it, not two
  const pass = new Hud.Session(), banners = [];
  for (let t = 0; t <= 10; t += 0.05) {
    pass.update(t, { altitude: (0.3 + 0.8 * Math.abs(t - 5) ** 1.2) * 6000, lat: 0, lon: t, velocity: 5, sun: 40 }, content);
    if (pass.warn && pass.warn.at === t) banners.push(pass.warn.id);
  }
  assert.equal(banners.filter((id) => id === 'periapsis').length, 1, banners.join());
  assert.equal(pass.warn.id, 'periapsis');
  assert.equal(pass.warn.text, 'PERIAPSIS');
  // a long skim is a low pass, not a closest approach
  const skim = new Hud.Session(), seen = [];
  const h = (t) => (t < 3 ? 2 - 0.55 * t : t < 13 ? 0.35 : 0.35 + 0.5 * (t - 13));
  for (let t = 0; t <= 16; t += 0.05) {
    skim.update(t, { altitude: h(t) * 6000, lat: 0, lon: t, velocity: 5, sun: 40 }, content);
    if (skim.warn && skim.warn.at === t) seen.push(skim.warn.id);
  }
  assert.ok(!seen.includes('periapsis'), seen.join());
  // the banner that says an orbit is established does not say so of a plunge
  const gentle = new Hud.Session(), plunge = new Hud.Session();
  for (let t = 0; t <= 30; t += 0.05) gentle.update(t, { altitude: (2 - 0.02 * t) * 6000, lat: 0, lon: t, velocity: 5 }, content);
  for (let t = 0; t <= 3; t += 0.05) plunge.update(t, { altitude: (3 - 0.7 * t) * 6000, lat: 0, lon: t, velocity: 5 }, content);
  assert.equal(Hud.WARNINGS[0].text(content, gentle), 'ORBIT ESTABLISHED');
  assert.equal(Hud.WARNINGS[0].text(content, plunge), 'PROXIMITY ALERT');
  assert.equal(Hud.WARNINGS[0].sub(content, plunge), 'CLOSING FAST');
  assert.equal(Hud.WARNINGS[1].text({ atmosphere: [], family: 'terrestrial' }), 'SURFACE APPROACH', 'no "periapsis": that is the pass\'s own banner');
});

test('the HUD names the phase from the telemetry on its own; a caption set by hand takes over until it is cleared', () => {
  withCanvas(() => {
    const { gl, glu } = fakeGL();
    const hud = new Hud({ glu, gl, settings: { hud: 'full' } });
    hud.setWorld(specOf('terran', 7), null);
    hud.seek(Infinity);
    const frame = { camera: { pos: [0, 0.3, 3.4] }, invRotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], sunDir: [0.6, 0.3, 0.74] };
    assert.equal(hud.caption, null);
    hud.render(frame, { alpha: 1 });
    assert.equal(hud.caption, 'MEDIUM ORBIT', 'about two and a half radii up, holding it');
    hud.caption = 'Hand made';
    hud.render(frame, { alpha: 1 });
    assert.equal(hud.caption, 'Hand made', 'a text set by hand is left alone');
    hud.caption = null;
    hud.render(frame, { alpha: 1 });
    assert.equal(hud.caption, 'MEDIUM ORBIT', 'and cleared, the phase comes back');
    // a new film does not start under the last one's phase
    hud.begin();
    assert.equal(hud.caption, null);
  });
});

test('changing the style cuts when nothing is shown or the picture is frozen, and cross-fades while it plays', () => {
  withCanvas(() => {
    const { gl, glu } = fakeGL();
    const settings = { hud: 'full' };
    const hud = new Hud({ glu, gl, settings });
    hud.setWorld(specOf('terran', 7), null);
    const frame = frameFrom(hud.content, { lat: 10, lon: -50, alt: 5000, heading: 0, pitch: -60 });
    hud.style = 'cockpit';
    assert.equal(hud.style, 'cockpit', 'the style that is asked for');
    assert.equal(hud._style, 'survey', 'taken up by the next render');
    hud.render(frame, { alpha: 1 });
    assert.equal(hud._style, 'cockpit');
    assert.equal(hud._prev, null, 'nothing was on screen: a cut');
    // now it plays: a change is a cross-fade, and the new style starts its intro
    hud.t0 -= 20000;
    hud.style = 'terminal';
    hud.render(frame, { alpha: 1 });
    assert.equal(hud._style, 'terminal');
    assert.equal(hud._prev.id, 'cockpit', 'the old style fades out');
    assert.ok(hud._now() < 1, 'the new style plays its intro');
    hud._styleAt -= 1000; hud._drawnAt = -1e9;
    hud.render(frame, { alpha: 1 });
    assert.equal(hud._prev, null, 'the fade is over');
    // frozen: a cut, and the freeze is kept
    hud.seek(Infinity);
    hud.style = 'holo';
    hud.render(frame, { alpha: 1 });
    assert.equal(hud._style, 'holo');
    assert.equal(hud._prev, null);
    assert.equal(hud._freeze, Infinity);
    assert.ok(hud._now() >= Hud.styleOf('holo').settled(hud.content), 'a frozen style shows its settled state');
    // unknown ids are the first style; the same id again changes nothing
    hud.style = 'nope';
    assert.equal(hud.style, 'survey');
    hud.style = 'survey';
    hud.render(frame, { alpha: 1 });
    assert.equal(hud._style, 'survey');
  });
});

test('a style that throws does not take the HUD with it: the first style stands in and the failure is reported', () => {
  withCanvas(() => {
    const reported = [];
    WS.reportError = (msg) => reported.push(msg);
    let calls = 0;
    Hud.registerStyle({ id: 'boom', name: 'Boom', blurb: 'A style that always fails, for the test of the fallback.', full() { calls++; throw new Error('boom'); }, title() { throw new Error('boom'); } });
    const { gl, glu } = fakeGL();
    const hud = new Hud({ glu, gl, settings: { hud: 'full' } });
    hud.setWorld(specOf('terran', 7), null);
    const frame = frameFrom(hud.content, { lat: 10, lon: -50, alt: 5000, heading: 0, pitch: -60 });
    hud.style = 'boom';
    hud.render(frame, { alpha: 1 });
    assert.equal(hud._style, 'survey', 'the first style stands in');
    assert.equal(hud.style, 'survey');
    assert.equal(calls, 1);
    assert.ok(reported.some((m) => /hud style boom/.test(m)), 'the failure is reported once');
    hud.style = 'boom';
    assert.equal(hud.style, 'survey', 'a broken style is not asked for again');
    hud.render(frame, { alpha: 1 });
    assert.equal(calls, 1);
    assert.equal(reported.length, 1);
    delete WS.reportError;
    // leave the list as it was
    const at = Hud.STYLES.findIndex((x) => x.id === 'boom');
    if (at >= 0) Hud.STYLES.splice(at, 1);
  });
});

test('accent colours are legible on dark glass', () => {
  for (const t of types) {
    const [r, g, b] = Hud.accentFor(WS.gen.type(t.id).swatch);
    for (const v of [r, g, b]) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255, `${t.id}`);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    assert.ok(luma > 110, `${t.id}: accent is too dark (${luma.toFixed(0)})`);
  }
});

// ------------------------------------------------------------------------------------------------------------------ a body has its readout once
test('the survey card is left out for a body that has had it: the frame, the ladder and the telemetry stay; a style that cannot do it ignores the request', () => {
  const content = Hud.describe(specOf('gas-giant', 7));
  const frame = frameFrom(content, { lat: 10, lon: -50, alt: 5000, heading: 0, pitch: -60 });
  const snap = Hud.snapshot(content, frame, true);
  const state = (style, card) => ({ ...snap, content, accent: [140, 200, 255], mode: 'full', style, t: Hud.timeline.settledAt(content), clockText: '01:02', card, caption: { text: 'Descent', prev: null, k: 1 }, track: [], vs: 0, warn: null });
  const said = (style, card) => { const r = recorder(); Hud.paint(r.g, 1920, 1080, state(style, card)); return { text: r.texts.join(' | '), n: r.texts.length, calls: r.calls.length }; };
  assert.equal(Hud.styleOf('survey').cards, true);
  const withCard = said('survey', undefined), without = said('survey', false);
  for (const need of [content.name, content.overline, content.subtitle, content.rows[0].label, content.rows[0].text]) assert.ok(withCard.text.includes(need), `the card says ${need}`);
  for (const gone of [content.name, content.overline, content.subtitle, ...content.rows.map((r) => r.label)]) assert.ok(!without.text.includes(gone), `without the card: ${gone} is not drawn`);
  for (const stays of ['ALTITUDE', 'T+', 'DESCENT', snap.readouts[0].label]) assert.ok(without.text.includes(stays), `the live part stays: ${stays} (${without.text.slice(0, 160)})`);
  assert.ok(without.n < withCard.n / 2 && without.calls < withCard.calls, `less is drawn: ${without.n} texts against ${withCard.n}`);
  // a style that has no card of its own to leave out paints as it always did
  for (const id of STYLE_IDS.filter((x) => x !== 'survey')) {
    assert.ok(!Hud.styleOf(id).cards, `${id} does not claim it`);
    assert.equal(said(id, false).text, said(id, undefined).text, `${id}: the request is ignored`);
  }
  // and no world's card, at any size, is drawn badly without the card
  for (const t of types.slice(0, 12)) for (const [W, H] of [[1920, 1080], [1080, 1920], [640, 360]]) {
    const c = Hud.describe(specOf(t.id, 3)), r = recorder();
    Hud.paint(r.g, W, H, { ...state('survey', false), ...Hud.snapshot(c, frameFrom(c, { lat: 5, lon: 20, alt: 900, heading: 30, pitch: -40 }), true), content: c });
    assert.ok(r.texts.every((x) => !BAD.test(x)) && finiteArgs(r.calls), `${t.id} ${W}x${H}`);
  }
});

test('a body has its readout once: the HUD plays it for a body the film comes to, and shows it settled, or not at all, when the film comes back', () => {
  withCanvas(() => {
    const seen = [];
    Hud.registerStyle({ id: 'spy-once', name: 'Spy', blurb: 'A style that notes what it is asked to draw, for the test of the readout once.', cards: true,
      full(g, L, P) { seen.push({ mode: 'full', t: P.t, card: P.card, name: P.content.name }); }, title(g, L, P) { seen.push({ mode: 'title', t: P.t, name: P.content.name }); } });
    let ms = 0;
    Hud.setClock(() => ms);
    try {
      const { gl, glu, calls } = fakeGL();
      const settings = { hud: 'full' };
      const hud = new Hud({ glu, gl, settings });
      hud.setWorld(specOf('gas-giant', 7), null);
      hud.style = 'spy-once';
      const frame = { camera: { pos: [0, 0.3, 3.4] }, invRotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], sunDir: [0.6, 0.3, 0.74] };
      const moon = (id, since, seed) => ({ id, since, content: Hud.describe(specOf('terran', seed)), accent: [200, 160, 90], at: () => ({ center: [3, 0, 0], rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], invRotation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }) });
      const drawAt = (sec) => { ms = sec * 1000; hud._dirty = true; hud._drawnAt = -1e9; const n = seen.length; hud.render(frame, { alpha: 1 }); return seen.length > n ? seen[seen.length - 1] : null; };
      const worldName = hud.content.name, a = moon('moon-a', 12, 3), b = moon('moon-b', 40, 4), settled = (c) => Hud.timeline.settledAt(c);
      hud.begin();
      // the world, as it plays from the start of the film
      let s = drawAt(10);
      assert.deepEqual([s.name, s.card, s.t], [worldName, true, 10]);
      // a moon the film comes to: its own readout, from where a body that is moved to begins (the frame is already there), card and all
      hud.setSubject(a, null, false);
      s = drawAt(14);
      assert.deepEqual([s.name, s.card, s.t], [a.content.name, true, Hud.RETARGET + 2], 'the moon plays its readout for two seconds since it came');
      // the world after the visit: it has had its readout, so it is shown settled, without the card (and not replayed)
      hud.setSubject(null, 20, true);
      s = drawAt(21);
      assert.deepEqual([s.name, s.card, s.t], [worldName, false, settled(hud.content)], 'the world again: no card, nothing playing');
      // the same moon again: not introduced a second time
      hud.setSubject(moon('moon-a', 30, 3), null, true);
      s = drawAt(32);
      assert.deepEqual([s.name, s.card, s.t], [a.content.name, false, settled(a.content)]);
      // another moon, met for the first time: its own readout
      hud.setSubject(b, null, false);
      s = drawAt(42);
      assert.deepEqual([s.name, s.card, s.t], [b.content.name, true, Hud.RETARGET + 2]);
      // a world that was never shown (the film began at a moon) plays its readout when it is first on screen
      hud.setSubject(null, 50, false);
      s = drawAt(52);
      assert.deepEqual([s.name, s.card, s.t], [worldName, true, Hud.RETARGET + 2]);
      // begin() forgets all of it: a new film
      hud.setSubject(null, 60, true);
      hud.begin();
      assert.equal(hud._again, false);

      // the title card: once for each body, on that body's own clock, and nothing when the film comes back
      settings.hud = 'title';
      ms = 0;
      hud.begin();
      s = drawAt(3);
      assert.deepEqual([s.mode, s.name, s.t], ['title', worldName, 3]);
      hud.setSubject(a, null, false);
      s = drawAt(14);
      assert.deepEqual([s.mode, s.name, s.t], ['title', a.content.name, Hud.timeline.titleStart + 2], 'the moon has its title card, from its beginning');
      const composites = () => calls.filter((c) => c[0] === 'glu.drawFullscreen').length;
      hud.setSubject(null, 20, true);
      let before = composites();
      assert.equal(drawAt(21), null, 'the world is not announced again');
      assert.equal(composites(), before, 'and nothing is composited');
      hud.setSubject(moon('moon-a', 30, 3), null, true);
      assert.equal(drawAt(32), null, 'nor the same moon');
      hud.setSubject(b, null, false);
      assert.equal(drawAt(42).name, b.content.name, 'a new moon has its title');
      before = composites();
      assert.equal(drawAt(60), null, 'and the title is over after its hold');
      assert.equal(composites(), before);
      // frozen (a still): the fully revealed state of what is on screen
      hud.setSubject(a, null, false);
      hud.seek(Infinity);
      s = drawAt(70);
      assert.deepEqual([s.mode, s.t], ['title', Hud.timeline.titleMid]);
      settings.hud = 'full';
      s = drawAt(70);
      assert.deepEqual([s.mode, s.t], ['full', settled(a.content)]);
    } finally { Hud.setClock(null); }
  });
});
