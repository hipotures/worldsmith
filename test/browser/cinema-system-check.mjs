#!/usr/bin/env node
// Browser check of the cinematography of systems (src/cinema/system-shots.js), in headless Chrome through tools/shoot.mjs (Node >= 22, Google Chrome):
//   node test/browser/cinema-system-check.mjs
// 1. the legacy moons of the presets (records without `v: 2`) are where the gas renderer puts them: WS.cinema.systemModel repeats the renderer's setupMoons
//    (a start search, and transitPosition for the showpiece moon), and here its start positions and its places at three times are compared with the
//    renderer's own (inst.moons), for several giants;
// 2. the director offers a giant with moons the system patterns and a moon under a giant its own, seek() puts the world's clock where the film has it and
//    release() gives it back, and a live play keeps the world's clock on the film's (time0 + rate * ts * t) and puts it back when it stops.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WAIT = 'window.__ws.fatal || (window.__ws.app && window.__ws.app.engine.instance && window.__ws.app.engine.instance.isComplete())';
let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) failed++; };
function inPage(url, script) {
  const r = spawnSync('node', [path.join(ROOT, 'tools/shoot.mjs'), '--url', url, '--out', path.join(process.env.TMPDIR || '/tmp', 'ws-system-check.png'), '--width', '480', '--height', '270', '--timeout', '120000', '--wait-for', WAIT, '--eval-after', script], { encoding: 'utf8', cwd: ROOT });
  const m = /result: (".*")/.exec(r.stdout);
  if (!m) throw new Error(`no result from the page: ${r.stdout.slice(-600)} ${r.stderr.slice(-300)}`);
  return JSON.parse(JSON.parse(m[1]));
}

// 1. the legacy placement against the renderer's
const legacy = `(() => {
  const eng = WS.app.engine, inst = eng.instance, spec = eng.spec, M = WS.core.math;
  const sun = { az: eng.settings.sunAzimuth ?? spec.star.azimuth, el: eng.settings.sunElevation ?? spec.star.elevation };
  const sys = WS.cinema.systemModel(spec, { sun }), eq = inst.equator(eng.sunDirection(spec));
  return JSON.stringify(sys.moons.map((b) => {
    const m = inst.moons.find((x) => x.src === b.record);
    const err = [0, 50, 400, 3000].map((t) => { const ren = m.v2 ? M.m3.apply(eq, WS.gen.system.orbitPosition(m, t, inst.moonClock)) : M.m3.apply(eq, M.v3.rotate(m.p, m.n, -t * m.rate)), me = b.pos(t); return Math.hypot(ren[0] - me[0], ren[1] - me[1], ren[2] - me[2]); });
    return { id: b.id, legacy: !b.v2, transit: !!b.record.transit, err: Math.max(...err) };
  }));
})()`;
for (const [type, seed] of [['gas-giant', 3], ['hot-gas-giant', 2], ['ice-giant', 5], ['cold-gas-giant', 1], ['gas-hydrogen', 4], ['verdant-giant', 2]]) {
  const out = inPage(`index.html?shot=1&ui=0&type=${type}&seed=${seed}&q=low`, legacy);
  check(out.length > 0 && out.every((m) => m.err < 1e-6), `${type} #${seed}: ${out.length} moons, ${out.filter((m) => m.legacy).length} legacy${out.some((m) => m.transit) ? ' (one the showpiece moon)' : ''}, placed as the renderer places them (worst error ${Math.max(...out.map((m) => m.err)).toExponential(1)})`);
}

// 2. the director and the world's clock (a giant, then a moon under a giant)
const director = (pattern, other) => `(async () => {
  const eng = WS.app.engine, c = WS.app.cinema, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { offered: c.patterns().map((p) => p.id), shots: c.describe('${pattern}').shots };
  eng.settings.animate = false; const before = eng.time;
  c.seek('${pattern}', 20); out.seekMoved = eng.time !== before; c.release(); out.released = eng.time === before;
  eng.settings.animate = true;
  const b2 = eng.time, h = c.play('${pattern}', { pace: 0.4, hud: 'off', credits: false }), film = h.run.film, worst = [];
  for (let i = 0; i < 8; i++) { await sleep(500); const x = c.info.t; worst.push(Math.abs(eng.time - film.worldTime(x)) / Math.max(film.ts, 1)); }
  c.stop('stopped');
  out.lagSeconds = Math.max(...worst); out.back = Math.abs(eng.time - b2) < 5; out.directed = eng.camera.directed; out.errors = window.__ws.errors.length; out.other = c.offers('${other}');
  return JSON.stringify(out);
})()`;
const giant = inPage('index.html?ui=0&type=gas-giant&seed=3&q=low', director('systour', 'eclipse'));
check(['systour', 'moonhop', 'orrery'].every((id) => giant.offered.includes(id)) && !giant.offered.includes('eclipse'), `a giant with moons is offered ${giant.offered.filter((id) => !['grand', 'orbit', 'descent', 'flyby', 'terminator', 'phases', 'polar', 'timelapse'].includes(id)).join(', ')}`);
check(giant.shots.some((s) => / · /.test(s)), `the steps name the bodies: ${giant.shots.join(' | ')}`);
check(giant.seekMoved && giant.released, 'seek puts the world\'s clock where the film has it, and release gives it back');
check(giant.lagSeconds < 0.6 && giant.back && !giant.directed && giant.errors === 0, `a live play keeps the world's clock on the film's (within ${giant.lagSeconds.toFixed(2)} s, the sampling lag) and puts it back`);
const moon = inPage('index.html?ui=0&type=jungle&seed=5&q=low&o=' + encodeURIComponent(JSON.stringify({ system: { giant: { enabled: true } } })), director('eclipse', 'systour'));
check(['eclipse', 'giantrise'].every((id) => moon.offered.includes(id)) && !moon.offered.includes('systour'), `a moon under a giant is offered ${moon.offered.filter((id) => ['eclipse', 'giantrise'].includes(id)).join(', ')}`);
check(moon.seekMoved && moon.released && moon.lagSeconds < 0.6 && moon.back && moon.errors === 0, 'the same for the moon view');
// 3. the HUD goes with the camera: a play of the system tour has it about a moon while the camera goes by it, and about the giant again after
const hudPlay = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), c = WS.app.cinema, hud = WS.app.engine.hud;
  const h = c.play('systour', { pace: 0.4, hud: 'full', credits: false }), film = h.run.film, rows = [], t0 = performance.now();
  while (performance.now() - t0 < 70000) {
    await sleep(150);
    const info = c.info || {};
    if (info.mode === 'idle' && rows.length > 5) break;
    rows.push({ t: info.t || 0, shot: info.shot || '', id: hud._subject ? hud._subject.id : null, since: hud._since, again: hud._again, name: hud._subject ? hud._subject.content.name : '', alt: hud._subject ? 1 : 0 });
  }
  c.stop('stopped');
  const seq = []; for (const r of rows) if (!seq.length || seq[seq.length - 1].id !== r.id) seq.push({ id: r.id, t: +r.t.toFixed(1), shot: r.shot, name: r.name, since: r.since, again: r.again });
  return JSON.stringify({ seq, expected: film.subjectAt ? [0, 1, 2, 3].map(() => null).length : -1, errors: window.__ws.errors.length });
})()`;
const play = inPage('index.html?ui=0&system=frozen-trio&seed=1&q=low', hudPlay);
const visits = play.seq.filter((q) => q.id);
check(visits.length >= 2 && visits.every((q) => /^moon\d$/.test(q.id) && q.name && /Pass|Hop|Orrery/.test(q.shot)) && play.seq[0].id === null && play.errors === 0,
  `a play of the system tour moves the HUD to a moon for each pass and back: ${play.seq.map((q) => `${q.id || 'giant'}${q.again ? ' again' : ''}@${q.t}s${q.name ? ` (${q.name})` : ''}`).join(' > ')}`);
check(play.seq.some((q, i) => q.id === null && i > 0 && play.seq[i - 1].id) && play.seq.filter((q) => q.id === null).slice(1).every((q) => Number.isFinite(q.since)), 'and the HUD is about the world on screen again after a visit');
// a body has its readout once: the giant at the start, each moon when the camera first comes to it; the giant after a visit is not introduced again
const firsts = play.seq.filter((q) => !q.again).map((q) => q.id || 'giant');
check(new Set(firsts).size === firsts.length && play.seq[0].again === false && play.seq.slice(1).filter((q) => q.id === null).every((q) => q.again === true) && play.seq.filter((q) => q.id).every((q) => q.again === false),
  `each body has its readout once (${firsts.join(', ')}); the world after a visit does not get it again`);
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exitCode = failed ? 1 : 0;
