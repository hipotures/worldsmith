// Tests for the end credits: no npm dependencies, no Chrome, no GL.
//   node --test test/credits.test.mjs
// The plan (what appears when) is checked as pure data, the painter with a recording 2D context: it must say WORLDSMITH, the
// creator and the extra lines that were set and nothing else, keep everything inside the picture at any size, draw nothing before
// the card begins or after it has left, and never write 'undefined', 'NaN' or 'null'.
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
for (const file of ['src/render/hud.js', 'src/render/hud-styles.js', 'src/render/credits.js', 'src/cinema/shots.js', 'src/cinema/director.js']) vm.runInContext(readFileSync(path.join(root, file), 'utf8'), sandbox, { filename: file });
const Credits = WS.render.Credits;
const plain = (v) => JSON.parse(JSON.stringify(v));
const BAD = /undefined|NaN|\bnull\b|\[object/;

/**
 * A 2D context that records the text it draws, in device pixels: where it starts, how big it is, its colour and the global alpha at
 * the time. save, restore, scale and translate are followed; measureText is a plausible 0.55 em per character.
 */
function recorder() {
  const texts = [], calls = [], stack = [];
  let font = '10px sans', fill = '', ga = 1, sc = 1, tx = 0, ty = 0;
  const target = {
    set font(v) { font = v; }, get font() { return font; },
    set fillStyle(v) { fill = v; }, get fillStyle() { return fill; },
    set globalAlpha(v) { ga = v; }, get globalAlpha() { return ga; },
    measureText: (s) => ({ width: String(s).length * (parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10) * 0.55) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    save: () => { stack.push({ ga, sc, tx, ty }); },
    restore: () => { const st = stack.pop(); if (st) ({ ga, sc, tx, ty } = st); },
    scale: (a) => { sc *= a; },
    translate: (dx, dy) => { tx += dx; ty += dy; },
    fillText: (s, x, y) => {
      const size = parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
      texts.push({ s: String(s), x: (x + tx) * sc, y: (y + ty) * sc, size: size * sc, width: String(s).length * size * 0.55 * sc, font, fill, ga });
    },
  };
  const g = new Proxy(target, {
    get(t, k) { if (k in t) return t[k]; if (k === 'letterSpacing') return '0px'; return (...a) => { calls.push([k, ...a]); }; },
    set(t, k, v) { t[k] = v; return true; },
    has(t, k) { return k in t || k === 'letterSpacing'; },
  });
  return { g, texts, calls };
}
const alphaOf = (x) => { const m = /rgba\([^)]*,([\d.]+)\)$/.exec(x.fill); return (m ? +m[1] : 1) * x.ga; };
/** what is on screen at all: not the marker, not anything faded out */
const said = (texts) => texts.filter((x) => x.s !== '▪' && alphaOf(x) > 0.01).map((x) => x.s);
const full = (content) => { const p = Credits.plan(content); const r = recorder(); Credits.paint(r.g, 1600, 900, p, p.shown); return { p, ...r }; };

test('clean() keeps what a viewer typed safe: one line for the creator, six extra lines at most, nothing empty', () => {
  assert.deepEqual(plain(Credits.clean(null)), { creator: '', info: [] });
  assert.deepEqual(plain(Credits.clean({ creator: '  Ada   Lovelace \n', info: 'one\n\n  two  \r\nthree' })), { creator: 'Ada Lovelace', info: ['one', 'two', 'three'] });
  assert.deepEqual(plain(Credits.clean({ info: ['a', '', '  ', 'b'] })), { creator: '', info: ['a', 'b'] });
  assert.equal(Credits.clean({ creator: 'x'.repeat(200) }).creator.length, 60);
  assert.equal(Credits.clean({ info: Array.from({ length: 20 }, (_, i) => `line ${i}`) }).info.length, 6);
  assert.equal(Credits.clean({ info: ['y'.repeat(500)] }).info[0].length, 140);
  assert.ok(Credits.clean({ creator: 'x'.repeat(200) }).creator.endsWith('…'), 'a cut is shown');
  const cut = Credits.clean({ info: [`${'word '.repeat(60)}`] }).info[0];
  assert.ok(cut.endsWith('word…') && cut.length <= 140, `a long line is cut at a word: ${cut.slice(-12)}`);
  assert.equal(Credits.clean({ info: ['exactly fine'] }).info[0], 'exactly fine', 'a line that fits is left alone');
  assert.deepEqual(plain(Credits.clean({ creator: 42, info: 7 })), { creator: '42', info: ['7'] }, 'odd values become text');
});

test('the plan: the frame and the name come first, then the creator, then the extra lines one after the other, and it is never shorter than a breath', () => {
  const none = Credits.plan({}), some = Credits.plan({ creator: 'Ada', info: ['a', 'b', 'c'] });
  assert.deepEqual(plain(none.items.map((i) => i.id)), ['frame', 'over', 'word', 'rule']);
  assert.deepEqual(plain(some.items.map((i) => i.id)), ['frame', 'over', 'word', 'rule', 'role', 'name', 'info0', 'info1', 'info2']);
  const at = (p, id) => p.items.find((i) => i.id === id).at;
  assert.ok(at(some, 'frame') < at(some, 'over') && at(some, 'over') < at(some, 'word') && at(some, 'word') < at(some, 'rule'));
  assert.ok(at(some, 'rule') < at(some, 'role') && at(some, 'role') < at(some, 'name') && at(some, 'name') < at(some, 'info0'));
  assert.ok(at(some, 'info0') < at(some, 'info1') && at(some, 'info1') < at(some, 'info2'), 'the rows open one by one');
  assert.ok(none.seconds >= Credits.TIMELINE.min - 1e-9, 'a card with only the name still holds');
  assert.ok(some.seconds > none.seconds, 'more to read, longer on screen');
  for (const p of [none, some]) {
    assert.ok(p.shown > Math.max(...p.items.map((i) => i.at + i.dur)) - 1e-9 - 0.4 && p.shown < p.outAt, 'everything is up before it starts to leave');
    assert.ok(Math.abs(p.seconds - (p.outAt + p.out)) < 1e-9);
    for (const i of p.items) assert.ok(i.at >= 0 && i.dur > 0 && i.at + i.dur <= p.outAt + 1e-9, `${i.id} is in before the card leaves`);
  }
  // a creator alone, extra lines alone
  assert.deepEqual(plain(Credits.plan({ creator: 'Ada' }).items.map((i) => i.id)), ['frame', 'over', 'word', 'rule', 'role', 'name']);
  assert.deepEqual(plain(Credits.plan({ info: ['a'] }).items.map((i) => i.id)), ['frame', 'over', 'word', 'rule', 'info0']);
  assert.ok(at(Credits.plan({ info: ['a'] }), 'info0') < at(some, 'info0'), 'without a creator the rows come sooner');
});

test('"Label: value" is a row with a label; any other line is a row of its own', () => {
  assert.deepEqual(plain(Credits.rowOf('Music: Weightless Horizon')), { label: 'MUSIC', value: 'Weightless Horizon' });
  assert.deepEqual(plain(Credits.rowOf('Filmed at 12:30 on a Tuesday')), { label: '', value: 'Filmed at 12:30 on a Tuesday' }, 'a colon with no space after it is not a label');
  assert.deepEqual(plain(Credits.rowOf('A world of oceans and storms')), { label: '', value: 'A world of oceans and storms' });
  assert.deepEqual(plain(Credits.rowOf('Something far too long to be a label for anything at all: and a value')), { label: '', value: 'Something far too long to be a label for anything at all: and a value' });
  assert.deepEqual(plain(Credits.rowOf('Site: https://example.org/x')), { label: 'SITE', value: 'https://example.org/x' });
});

test('the card says "made with" WORLDSMITH and what was set, and nothing else', () => {
  assert.deepEqual(plain(said(full({}).texts)), ['MADE WITH', 'WORLDSMITH'], 'nothing set: the name of the program alone');
  assert.deepEqual(plain(said(full({ creator: 'Ada Lovelace' }).texts)), ['MADE WITH', 'WORLDSMITH', 'CREATED BY', 'Ada Lovelace']);
  assert.deepEqual(plain(said(full({ info: ['Music by Someone', 'A world of ice'] }).texts)), ['MADE WITH', 'WORLDSMITH', 'Music by Someone', 'A world of ice'], 'lines of their own');
  assert.deepEqual(plain(said(full({ creator: 'Ada', info: 'one\ntwo' }).texts)), ['MADE WITH', 'WORLDSMITH', 'CREATED BY', 'Ada', 'one', 'two']);
  assert.deepEqual(plain(said(full({ info: ['Music: Weightless Horizon', 'Thanks: everyone'] }).texts)), ['MADE WITH', 'WORLDSMITH', 'MUSIC', 'Weightless Horizon', 'THANKS', 'everyone'], 'rows with labels');
  assert.ok(!said(full({ creator: '   ', info: ['', ' '] }).texts).includes('CREATED BY'), 'a blank creator is no creator');
});

test('the Survey\'s habits: the name types in under a cursor, the rows open one by one, the colour is the world\'s', () => {
  const p = Credits.plan({ creator: 'Ada', info: ['Music: One', 'Two: Three'] });
  const at = (t, accent) => { const r = recorder(); Credits.paint(r.g, 1920, 1080, p, t, accent); return r; };
  const word = p.items.find((i) => i.id === 'word');
  const typedAt = (t) => at(t).texts.filter((x) => x.s !== 'MADE WITH' && /^W[ORLDSMITH]*$/.test(x.s)).map((x) => x.s)[0] || '';
  assert.equal(typedAt(word.at - 0.1), '');
  const mid = typedAt(word.at + word.dur * 0.5);
  assert.ok(mid.length > 0 && mid.length < 10 && 'WORLDSMITH'.startsWith(mid), `half way: ${mid}`);
  assert.equal(typedAt(word.at + word.dur + 0.1), 'WORLDSMITH');
  // the cursor is a filled rectangle in the accent while it types
  const withCursor = at(word.at + word.dur * 0.5, [250, 100, 50]);
  const fills = withCursor.calls.filter((c) => c[0] === 'fillRect');
  assert.ok(fills.length > 0);
  // the colour follows the accent: the overline is in it
  const over = (accent) => at(p.shown, accent).texts.find((x) => x.s === 'MADE WITH').fill;
  assert.match(over([250, 100, 50]), /^rgba\(250,100,50,/);
  assert.match(over(undefined), /^rgba\(140,200,255,/, 'a world with no accent has the default one');
  // rows open one after the other
  const rowsAt = (t) => said(at(t).texts).filter((s) => ['MUSIC', 'One', 'TWO', 'Three'].includes(s)).length;
  const r0 = p.items.find((i) => i.id === 'info0'), r1 = p.items.find((i) => i.id === 'info1');
  assert.equal(rowsAt(r0.at - 0.05), 0);
  assert.ok(r1.at > r0.at && rowsAt(r1.at - 0.01) === 2, 'the second row waits its turn (a label and a value for the first)');
  assert.equal(rowsAt(r1.at + r1.dur), 4);
  assert.equal(rowsAt(p.shown), 4);
});

test('nothing before the card begins, the parts come in order, and nothing once it has left', () => {
  const p = Credits.plan({ creator: 'Ada', info: ['one', 'two'] });
  const at = (t) => { const r = recorder(); Credits.paint(r.g, 1600, 900, p, t); return r; };
  assert.equal(at(-1).texts.length, 0);
  assert.equal(at(-1e-9).texts.length, 0);
  assert.equal(said(at(p.seconds + 0.01).texts).length, 0, 'gone');
  assert.equal(said(at(p.seconds).texts).length, 0, 'gone at the very end');
  // as time passes more is on screen, never less, until it leaves
  let last = 0;
  for (let t = 0; t <= p.outAt; t += 0.1) { const n = said(at(t).texts).length; assert.ok(n >= last, `${t.toFixed(1)} s: ${n} < ${last}`); last = n; }
  assert.equal(last, 6);
  // and then every part fades with the card
  const atOut = at(p.outAt).texts;
  for (let t = p.outAt; t <= p.seconds; t += 0.1) for (const x of at(t).texts) assert.ok(alphaOf(x) <= alphaOf(atOut.find((y) => y.s === x.s) || { fill: 'rgba(0,0,0,1)', ga: 1 }) + 1e-9, `${x.s} at ${t.toFixed(1)}`);
});

test('everything stays inside the picture, at any size and with long lines, and no text is bad', () => {
  const long = { creator: 'A Very Long Creator Name That Goes On And On Until It Has To Be Broken Into Several Rows Of Text', info: ['An extra line that is much too long for one row of a picture of this size and has to wrap onto the next ones, again and again', 'Music: short', 'x'.repeat(140), 'Label: ' + 'word '.repeat(25)] };
  for (const [W, H] of [[1920, 1080], [3840, 2160], [1280, 720], [640, 360], [1080, 1920], [720, 1280], [1000, 1000], [2560, 1080]]) {
    for (const content of [{}, { creator: 'Ada' }, { creator: 'Ada', info: ['Music: One', 'Two'] }, long]) {
      const p = Credits.plan(content), r = recorder();
      Credits.paint(r.g, W, H, p, p.shown);
      assert.ok(r.texts.length >= 1);
      for (const x of r.texts) {
        assert.ok(!BAD.test(x.s), x.s);
        assert.ok(Number.isFinite(x.x) && Number.isFinite(x.y), `${x.s}: ${x.x},${x.y}`);
        assert.ok(x.y > 0 && x.y < H, `${W}x${H} "${x.s}" at y=${x.y.toFixed(0)}`);
        assert.ok(x.x > -1 && x.x + x.width < W + 1, `${W}x${H} "${x.s.slice(0, 20)}…" spills out: ${x.x.toFixed(0)}..${(x.x + x.width).toFixed(0)}`);
      }
      // one column on the middle of the picture: the name of the program and the creator are centred, the whole block is centred up and down
      const centre = (x) => x.x + x.width / 2;
      const word = r.texts.find((x) => x.s === 'WORLDSMITH');
      assert.ok(Math.abs(centre(word) - W / 2) < word.size * 0.6, `${W}x${H}: the name is centred (${centre(word).toFixed(0)} of ${W / 2})`);
      for (const x of r.texts.filter((y) => /Iowan/.test(y.font))) assert.ok(Math.abs(centre(x) - W / 2) < x.size * 0.7, `${W}x${H}: "${x.s.slice(0, 20)}" is centred (${centre(x).toFixed(0)} of ${W / 2})`);
      const lo = Math.min(...r.texts.map((x) => x.x)), hi = Math.max(...r.texts.map((x) => x.x + x.width));
      assert.ok(lo < W / 2 && hi > W / 2, `${W}x${H}: the block spans the middle`);
      assert.ok(Math.abs((lo + hi) / 2 - W / 2) < W * 0.12, `${W}x${H}: the block is balanced about the middle (${lo.toFixed(0)}..${hi.toFixed(0)})`);
      const ys = r.texts.map((x) => x.y), mid = (Math.min(...ys) + Math.max(...ys)) / 2;
      assert.ok(mid > H * 0.3 && mid < H * 0.7, `${W}x${H} centred at ${mid.toFixed(0)}`);
      // the name of the program is the biggest thing on it
      const sizes = r.texts.map((x) => x.size);
      assert.equal(r.texts.find((x) => x.size === Math.max(...sizes)).s, 'WORLDSMITH');
    }
  }
});

test('a Credits layer is safe at any time, hides on request, and costs nothing while it is hidden', () => {
  const calls = [];
  const gl = new Proxy({ drawingBufferWidth: 320, drawingBufferHeight: 180 }, {
    get(t, k) { if (k in t) return t[k]; if (typeof k !== 'string') return undefined; if (k === 'getParameter') return () => 0; if (/^[A-Z0-9_]+$/.test(k)) return 1; return (...a) => { calls.push([k, ...a]); return k.startsWith('create') ? {} : undefined; }; },
  });
  const glu = { gl, current: null, screen: () => ({ use: () => ({ set() {} }) }), bindScreen() {}, blend() {}, drawFullscreen: () => calls.push(['draw']), resetState() {} };
  const was = sandbox.document.createElement;
  const { g } = recorder();
  sandbox.document.createElement = () => ({ width: 0, height: 0, getContext: () => g });
  try {
    const c = new Credits({ glu });
    c.render();
    assert.equal(calls.length, 0, 'not shown: not one GL call');
    assert.equal(c.active, false);
    c.show({ creator: 'Ada' });
    c.render();
    assert.equal(calls.length, 0, 'told what to say, but not yet begun');
    c.seek(-1); assert.equal(c.active, false);
    c.seek(2);
    assert.equal(c.active, true);
    c.render();
    assert.ok(calls.some((x) => x[0] === 'texSubImage2D') && calls.some((x) => x[0] === 'draw'), 'drawn and composited');
    const uploads = () => calls.filter((x) => x[0] === 'texSubImage2D').length;
    c.seek(Infinity);
    for (let i = 0; i < 5; i++) c.render();
    const after = uploads();
    c.seek(c.plan.shown + 0.5); // in the hold: a still picture
    c.render(); c.render();
    const hold = uploads();
    c.render(); c.render(); c.render();
    assert.equal(uploads(), hold, 'a card at rest is composited again, not painted and uploaded again');
    assert.ok(hold >= after);
    c.seek(c.plan.seconds + 1);
    assert.equal(c.active, false, 'it has left');
    c.seek(1); c.hide();
    assert.equal(c.active, false, 'hidden');
    assert.ok(calls.some((x) => x[0] === 'deleteTexture'), 'its texture is freed');
    const n = calls.length;
    c.render();
    assert.equal(calls.length, n);
    c.seek(null);
    assert.equal(c.active, false);
  } finally { sandbox.document.createElement = was; }
});

test('the director gives a film the card\'s length after its pattern, and none to a loop, a switch that is off, or a build without the card', () => {
  const engine = { camera: {}, canvas: { addEventListener() {} }, on() {}, credits: {}, settings: {}, instance: {}, spec: {} };
  const D = new WS.cinema.Director({ engine });
  const { FILM, LIVE, CREDITS } = WS.cinema.TIMING;
  // the viewer's own card: on, nothing set
  assert.equal(D.creditsPlan().seconds, Credits.plan({}).seconds);
  assert.ok(Math.abs(D.tail('film') - (CREDITS.start + Credits.plan({}).seconds + CREDITS.black)) < 1e-9, 'the card, a beat before it and a beat of black after');
  assert.equal(D.tail('film', false), FILM.tail, 'without the card the plain fade-out');
  assert.equal(D.tail('live', false), LIVE.tail);
  // what is set makes it longer; a switch that is off, a loop and a missing layer make it none
  const set = { enabled: true, creator: 'Ada', info: ['one', 'two'] };
  assert.ok(D.tail('film', set) > D.tail('film'));
  assert.ok(Math.abs(D.tail('film', set) - (CREDITS.start + Credits.plan(set).seconds + CREDITS.black)) < 1e-9);
  assert.equal(D.creditsPlan({ ...set, enabled: false }), null);
  assert.equal(D.creditsPlan(set, true), null, 'a loop never ends');
  assert.equal(D.creditsPlan(false), null);
  D.credits = { enabled: false, creator: 'Ada', info: [] };
  assert.equal(D.creditsPlan(), null, 'the viewer turned it off');
  assert.equal(D.creditsPlan(true), null, 'true means the viewer\'s');
  assert.ok(D.creditsPlan(set), 'but a run can ask for its own');
  D.credits = { enabled: true, creator: 'Ada', info: [] };
  assert.equal(D.creditsPlan().content.creator, 'Ada');
  const bare = new WS.cinema.Director({ engine: { ...engine, credits: null } });
  assert.equal(bare.creditsPlan(set), null, 'no layer to draw it');
  assert.equal(bare.tail('film', set), FILM.tail);
  // the card leaves with the last of the light, and the picture is dim while it is up
  assert.ok(CREDITS.level > 0.3 && CREDITS.level < 0.8, 'dim, not black');
  assert.ok(CREDITS.start < Credits.TIMELINE.wordAt + 1, 'the card follows the end of the pattern closely');
});
