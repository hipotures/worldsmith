#!/usr/bin/env node
// Browser check of what a system keeps at the quality on screen, in headless Chrome through tools/shoot.mjs (Node >= 22, Google Chrome):
//   node test/browser/worlds-check.mjs
// 1. going from a giant to one of its moons (and back) keeps the picture the viewer has until the new world is FINISHED: it never shows a preview that
//    refines, and the world that was left is kept resident, so that the way back is the very same instance, with no bake;
// 2. a giant view draws two worlds at a time; pinWorlds makes all of them real (as many as the memory budget of the tier allows), finished, and
//    gives the usual two back;
// 3. a film of a system has every moon world it goes by real and finished before its clock starts, and the two again after it.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) failed++; };
function inPage(url, script) {
  const args = [path.join(ROOT, 'tools/shoot.mjs'), '--url', url, '--out', path.join(process.env.TMPDIR || '/tmp', 'ws-worlds-check.png'), '--width', '640', '--height', '360', '--timeout', '400000', '--wait-for', 'window.__ws.fatal || (window.__ws.app && window.__ws.app.engine.instance)', '--eval-after', script];
  const r = spawnSync('node', args, { encoding: 'utf8', cwd: ROOT, maxBuffer: 1 << 26 });
  const m = /result: (".*")/.exec(r.stdout);
  if (!m) throw new Error(`no result from the page: ${r.stdout.slice(-600)} ${r.stderr.slice(-300)}`);
  return JSON.parse(JSON.parse(m[1]));
}
const WAIT = `const wait = async (fam, inst0) => { for (let i = 0; i < 1500; i++) { const a = WS.app, e = a.engine, inst = e.instance; if (inst && a.spec.family === fam && inst.isComplete() && !e.pending && !e.creating) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };`;

// 1. hold and the stash
const hold = inPage('index.html?ui=0&system=frozen-trio&seed=1&q=high', `(async () => {
  ${WAIT}
  const e = WS.app.engine, out = { sawPreview: false };
  await wait('gas');
  const giant = e.instance, count0 = (giant.worlds || []).length;
  // watch every frame: an instance that is on screen must be finished
  let watching = true;
  const watch = () => { const i = e.instance; if (i && e.spec && !i.isComplete() && i !== giant) out.sawPreview = true; if (watching) requestAnimationFrame(watch); };
  requestAnimationFrame(watch);
  const t0 = performance.now();
  WS.app.goTo({ kind: 'moon', index: 0 });
  out.keptPicture = e.instance === giant;               // the giant is still what is on screen while the moon bakes
  await wait('terrestrial');
  out.visitMs = Math.round(performance.now() - t0);
  const moon = e.instance;
  out.stashed = e.stash.includes(giant);
  const t1 = performance.now();
  WS.app.goTo({ kind: 'giant' });
  await wait('gas');
  out.backMs = Math.round(performance.now() - t1);
  out.sameGiant = e.instance === giant;
  out.stashHasMoon = e.stash.includes(moon);
  const t2 = performance.now();
  WS.app.goTo({ kind: 'moon', index: 0 });
  await wait('terrestrial');
  out.againMs = Math.round(performance.now() - t2);
  out.sameMoon = e.instance === moon;
  watching = false;
  out.worlds = count0; out.errors = window.__ws.errors.length;
  return JSON.stringify(out);
})()`);
check(!hold.sawPreview && hold.keptPicture, `going to a moon keeps the picture until the new world is finished (it was never shown as a preview), after ${hold.visitMs} ms`);
check(hold.stashed && hold.sameGiant && hold.backMs < 1500, `and the way back is the very same finished giant, kept resident: ${hold.backMs} ms, no bake`);
check(hold.stashHasMoon && hold.sameMoon && hold.againMs < 1500, `as is the moon again: ${hold.againMs} ms`);
check(hold.errors === 0, 'with nothing logged');

// 2. pinned worlds
const system = (n) => {
  const list = [];
  for (let i = 0; i < n; i++) list.push({ v: 2, kind: 'world', type: 'rock', sizeKm: 3500 + 500 * i, orbit: 4 + 2.2 * i, phase: i * 1.3, incl: 0, node: 0, seed: 10 + i, lock: true, world: { typeId: ['jungle', 'archipelago', 'emerald-world', 'terran', 'desert'][i % 5], seed: 20 + i, overrides: {} } });
  return list;
};
const url = (n, q) => `index.html?ui=0&type=gas-giant&seed=4&q=${q}&o=${encodeURIComponent(JSON.stringify({ physical: { radiusKm: 118000 }, gas: { moons: { visible: true, list: system(n) } } }))}`;
const pins = inPage(url(4, 'low'), `(async () => {
  ${WAIT}
  const e = WS.app.engine;
  await wait('gas');
  const inst = e.instance, out = { usual: inst.worlds.length, affordable: WS.render.worldsAffordable(e.quality) };
  out.pinned = inst.pinWorlds([3, 1, 0, 2]);
  await wait('gas');
  out.real = inst.worlds.length; out.finished = inst.isComplete();
  out.order = inst.worlds.map((w) => w.record.seed).join(',');
  out.none = inst.pinWorlds([]); await wait('gas'); out.after = inst.worlds.length;
  out.budget = ['low', 'medium', 'high', 'ultra', 'max'].map((q) => WS.render.worldsAffordable(WS.render.QUALITY[q]));
  out.errors = window.__ws.errors.length;
  return JSON.stringify(out);
})()`);
check(pins.usual === 2 && pins.pinned === 4 && pins.real === 4 && pins.finished && pins.after === 2, `a giant view draws ${pins.usual} worlds; pinWorlds makes ${pins.real} real and finished, and gives the usual ${pins.after} back`);
check(pins.order === '13,11,10,12', `in the order the film comes to them: ${pins.order}`);
check(pins.budget.every((n, i, a) => n >= 2 && (i === 0 || n <= a[i - 1])) && pins.budget[3] >= 3, `the budget of a tier falls with its size (low to max: ${pins.budget.join(', ')} worlds)`);

// 3. a film
const film = inPage(url(4, 'low'), `(async () => {
  ${WAIT}
  const e = WS.app.engine, c = WS.app.cinema;
  await wait('gas');
  const inst = e.instance, out = { usual: inst.worlds.length };
  const h = c.play('systour', { pace: 0.4, hud: 'off', credits: false });
  out.prepStarted = !!h.run.prep;
  let t0 = performance.now();
  while (h.run.prep && performance.now() - t0 < 120000) await new Promise((r) => setTimeout(r, 50));
  out.prepMs = Math.round(performance.now() - t0);
  out.realAtStart = inst.worlds.length; out.finishedAtStart = inst.isComplete();
  out.cast = Object.values(h.run.film.cast || {}).filter((id) => /^moon\\d+$/.test(id || '')).map((id) => 10 + Number(/\\d+/.exec(id)[0]));        // the seeds of the moons the film goes by
  out.seeds = inst.worlds.map((w) => w.record.seed);
  c.stop('stopped');
  await new Promise((r) => setTimeout(r, 500));
  out.after = inst.worlds.length; out.errors = window.__ws.errors.length;
  return JSON.stringify(out);
})()`);
check(film.prepStarted && film.cast.length >= 2 && film.cast.every((s) => film.seeds.includes(s)) && film.finishedAtStart && film.after === 2 && film.errors === 0, `a film that goes by moons (seeds ${film.cast.join(', ')}) waited ${film.prepMs} ms with the worlds it visits real and finished (${film.seeds.join(', ')}), and gives the usual ${film.after} back`);
// 4. the expedition of the ringed colossus: all four living moons are real and finished before the first frame, at the tier on screen
const expedition = inPage('index.html?ui=0&system=ringed-colossus&seed=1&q=low', `(async () => {
  ${WAIT}
  const e = WS.app.engine, c = WS.app.cinema;
  await wait('gas');
  const inst = e.instance, out = { usual: inst.worlds.length, offered: c.patterns().some((p) => p.id === 'expedition') };
  const h = c.play('expedition', { pace: 0.4, hud: 'full', credits: false });
  out.prep = !!h.run.prep;
  const t0 = performance.now();
  while (h.run.prep && performance.now() - t0 < 300000) await new Promise((r) => setTimeout(r, 50));
  out.prepMs = Math.round(performance.now() - t0);
  out.real = inst.worlds.length; out.finished = inst.isComplete();
  out.types = inst.worlds.map((w) => w.record.world.typeId).sort().join(',');
  await new Promise((r) => setTimeout(r, 3000));
  out.running = c.info.mode === 'live' && c.info.t > 1;
  c.stop('stopped');
  await new Promise((r) => setTimeout(r, 400));
  out.after = inst.worlds.length; out.errors = window.__ws.errors.length;
  return JSON.stringify(out);
})()`);
check(expedition.offered && expedition.prep && expedition.real === 4 && expedition.finished && expedition.running && expedition.after === 2 && expedition.errors === 0, `the expedition waited ${expedition.prepMs} ms for its ${expedition.real} living worlds (${expedition.types}), then ran, and gave the usual ${expedition.after} back`);
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exitCode = failed ? 1 : 0;
