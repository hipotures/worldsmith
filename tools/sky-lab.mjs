#!/usr/bin/env node
// The sky laboratory: renders a set of standard scenes with the headless-Chrome harness (tools/shoot.mjs) and makes a contact sheet.
// No dependencies beyond Node >= 22, Chrome and (for the sheet) Python 3 with Pillow.  See docs/SKY.md.
//
//   node tools/sky-lab.mjs --out /abs/dir [--scenes blue,crescent,gas,moon,rings,lava,ice,desert,wide0,wide90,wide180,wide270,pano]
//                          [--q ultra] [--size 1920x1080] [--extra "skykind=cosmos&skylayers=galaxy&skycfg=%7B...%7D"] [--sheet] [--bake]
//
//   scenes:  blue      a Terran world, default view                       crescent  a Terran world lit from the side (az=130)
//            gas       a banded gas giant                                 moon      an airless world (the sky matters most)
//            rings     the Ringed colossus system                         lava      a lava world         ice  an ice giant       desert  a desert world
//            far       the Terran world seen from farther away (dist 5.5)   vista  the same from very far (dist 11): a small world in a big sky
//            wide0..   the sky alone, 100 degrees across, looking along yaw 0, 90, 180, 270 (no world, no sun)
//            pano      the whole baked sky as one equirectangular picture (2:1), no world, no stars
//   --query "type=barren&seed=8&skyonly=1&fov=40&yaw=30&pitch=10"   the scene `custom`: any URL query of the page (docs/ARCHITECTURE.md section 7)
//   --seed N  the seed of the world (and so of its sky) in every scene instead of the scene's own
//   --extra  more URL parameters for every scene (skykind, skylayers, skycfg, o, ...);  --bake  also report the time of a full bake (GPU, ms)
//   --root   the project root to run in (default: where this file is);  --base  a URL prefix instead of file:// (default index.html relative to the root)
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes('--' + n);
const ROOT = path.resolve(opt('root', path.join(HERE, '..')));
const OUT = path.resolve(opt('out', path.join(ROOT, 'sky-lab-out')));
const Q = opt('q', 'ultra');
const [W, H] = opt('size', '1920x1080').split('x').map(Number);
const EXTRA = opt('extra', '');
const PANOEXP = +opt('panoexp', 4);     // the panorama is shown with this exposure (the band is dim: 1 is the exposure of a view)
const SEED = opt('seed', null);
const NOSUN = encodeURIComponent(JSON.stringify({ star: { visible: false } }));

const SCENES = {
  custom: { q: opt('query', 'type=barren&seed=8&skyonly=1') },
  blue: { q: 'type=terran&seed=11' },
  crescent: { q: 'type=terran&seed=3&az=130' },
  gas: { q: 'type=gas-giant&seed=5' },
  moon: { q: 'type=barren&seed=8&az=70' },
  rings: { q: 'system=ringed-colossus&seed=2' },
  far: { q: 'type=terran&seed=11&dist=5.5' },
  vista: { q: 'type=terran&seed=11&dist=11' },
  lava: { q: 'type=lava&seed=2&az=60' },
  ice: { q: 'type=ice-giant&seed=4&az=40' },
  desert: { q: 'type=desert&seed=9&az=100' },
  wide0: { q: `type=barren&seed=8&skyonly=1&fov=100&yaw=0&o=${NOSUN}` },
  wide90: { q: `type=barren&seed=8&skyonly=1&fov=100&yaw=90&o=${NOSUN}` },
  wide180: { q: `type=barren&seed=8&skyonly=1&fov=100&yaw=180&o=${NOSUN}` },
  wide270: { q: `type=barren&seed=8&skyonly=1&fov=100&yaw=270&o=${NOSUN}` },
  pano: {
    q: `type=barren&seed=8&skyonly=1&o=${NOSUN}`, size: [2048, 1024],
    evalAfter: `(async () => { const e = WS.app.engine; e.suspended = true; const c = document.getElementById("view"); e.sky.drawPanorama(c.width, c.height, { exposure: ${PANOEXP} }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return { pano: true, info: e.sky.bakeInfo }; })()`,
  },
};

// At most --slots (default 3) laboratories use the GPU at once, on this machine, whoever started them: a lock directory per slot.
const LOCKS = process.env.SKY_LAB_LOCKS || path.join(tmpdir(), 'sky-lab-locks');
const SLOTS = +opt('slots', 3);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
function acquire() {
  mkdirSync(LOCKS, { recursive: true });
  for (;;) {
    for (let i = 0; i < SLOTS; i++) {
      const dir = path.join(LOCKS, 'slot' + i);
      try { mkdirSync(dir); writeFileSync(path.join(dir, 'pid'), String(process.pid)); return dir; } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        let pid = 0;
        try { pid = +readFileSync(path.join(dir, 'pid'), 'utf8'); } catch { /* being written */ }
        if (pid && !alive(pid)) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* another process took it */ } }
      }
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);   // wait 1 s (no Unix sleep command on Windows)
  }
}
const slot = acquire();
const release = () => { try { rmSync(slot, { recursive: true, force: true }); } catch { /* gone */ } };
process.on('exit', release);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

if (process.env.SHOOT_TMP) mkdirSync(process.env.SHOOT_TMP, { recursive: true });   // tools/shoot.mjs needs its scratch folder to exist
const names = opt('scenes', 'blue,crescent,gas,moon,rings').split(',').filter(Boolean);
mkdirSync(OUT, { recursive: true });
const base = opt('base', 'index.html');
const jobs = names.map((n) => {
  const sc = SCENES[n];
  if (!sc) { console.error('unknown scene ' + n); process.exit(2); }
  const [w, h] = sc.size || [W, H];
  const q = SEED === null ? sc.q : sc.q.replace(/seed=\d+/, 'seed=' + SEED);
  const url = `${base}?shot=1&ui=0&q=${Q}&${q}${EXTRA ? '&' + EXTRA : ''}`;
  const job = { url, out: path.join(OUT, n + '.png'), width: w, height: h, timeout: 600000 };
  const probe = flag('bake') ? '; const s = WS.app.engine.sky; out.bake = s.measureBake()' : '';
  job.evalAfter = sc.evalAfter ? sc.evalAfter : `(() => { const out = { info: WS.app.engine.sky.bakeInfo, mode: WS.app.engine.sky.mode }${probe}; return out; })()`;
  if (sc.evalAfter && flag('bake')) job.evalAfter = job.evalAfter.replace('return { pano: true, info: e.sky.bakeInfo }', 'return { pano: true, info: e.sky.bakeInfo, bake: e.sky.measureBake() }');
  return job;
});
const jobFile = path.join(OUT, 'jobs.json');
writeFileSync(jobFile, JSON.stringify(jobs, null, 1));
const run = spawnSync('node', [path.join(ROOT, 'tools/shoot.mjs'), '--batch', jobFile, '--keep-going', '--report', path.join(OUT, 'report.json')], { cwd: ROOT, stdio: 'inherit' });
const report = existsSync(path.join(OUT, 'report.json')) ? JSON.parse(readFileSync(path.join(OUT, 'report.json'), 'utf8')) : [];
if (flag('sheet')) {
  const files = jobs.map((j) => j.out).filter((f) => existsSync(f));
  const sheet = path.join(OUT, 'sheet.png');
  if (!files.length) console.log('no pictures, no sheet');
  else {
    const made = spawnSync('python3', [path.join(HERE, 'sky-sheet.py'), sheet, '--cols', opt('cols', '2'), '--width', opt('sheetWidth', '1280'), ...files], { stdio: 'inherit' });
    if (made.status === 0) console.log('sheet: ' + sheet);
  }
}
const bad = report.filter((r) => !r.ok);
console.log(`${report.length - bad.length}/${report.length} scenes ok in ${OUT}`);
for (const r of bad) console.log('FAILED ' + r.url + ' ' + (r.error || ''));
process.exitCode = run.status || (bad.length ? 1 : 0);
