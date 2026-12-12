#!/usr/bin/env node
// Browser check of the giant-and-moons renderers, in headless Chrome through tools/shoot.mjs (Node >= 22, Google Chrome):
//   node test/browser/system-check.mjs
// 1. bodies hide each other by what stands where along each ray, not by the order the passes run in: two moons that overlap in the picture,
//    a world and a body, each way round (and on either side of the giant's centre, which is where the passes change order); the pixels
//    inside the nearer one must be what that moon looks like alone;
// 2. quality: every moon world is built at the tier on screen (the same cube size, ray steps and hydrology size as the world you look at);
// 3. the giant's night side is quiet unless it is switched on (the renderer's own uniform), and comes back with the switch.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../../tools/spec-loader.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WS = loadGenerator(ROOT), S = WS.gen.system, { v3, m3 } = WS.core.math;
const DEG = Math.PI / 180, W = 480, H = 270;
let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) failed++; };
function inPage(url, script, wait) {
  const args = [path.join(ROOT, 'tools/shoot.mjs'), '--url', url, '--out', path.join(process.env.TMPDIR || '/tmp', 'ws-system-check.png'), '--width', String(W), '--height', String(H), '--timeout', '180000', '--eval-after', script];
  if (wait) args.push('--wait-for', wait);
  const r = spawnSync('node', args, { encoding: 'utf8', cwd: ROOT });
  const m = /result: (".*")/.exec(r.stdout);
  if (!m) throw new Error(`no result from the page: ${r.stdout.slice(-600)} ${r.stderr.slice(-300)}`);
  return JSON.parse(JSON.parse(m[1]));
}
const enc = (o) => encodeURIComponent(JSON.stringify(o));
const COMPLETE = 'window.__ws.fatal || (window.__ws.app && window.__ws.app.engine.instance && window.__ws.app.engine.instance.isComplete() && window.__ws.ready)';

// ------------------------------------------------------------------------------------------------ 1. who hides whom
const pixels = (pts) => `(async () => {
  const img = new Image(); img.src = WS.app.engine.capture(); await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  return JSON.stringify(${JSON.stringify(pts)}.map(([x, y]) => Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3))));
})()`;
const type = 'gas-giant', seed = 4, km = 40000, star = { azimuth: 40, elevation: 10 };
const g0 = WS.gen.createSpec(type, seed, { physical: { radiusKm: km }, star });
const sun = v3.fromAzEl(g0.star.azimuth * DEG, g0.star.elevation * DEG), eq = S.equatorOf(g0.display, g0.gas, sun);
const mk = (kind, orbit, phase, typeId, wseed) => S.normalizeMoon({ v: 2, kind, type: 'rock', sizeKm: 12000, orbit, phase, seed: wseed, lock: true, ...(kind === 'world' ? { world: { typeId, seed: wseed, overrides: {} } } : {}) }, km);
const pos = (rec) => m3.apply(eq, S.orbitPosition(rec, 0, 1));
const fov = 30;

/** a camera on the line from `far` through `near`, nine radii beyond it, a little off the line so the two discs overlap only in part */
function scene(near, far) {
  const pn = pos(near), pf = pos(far), u = v3.normalize(v3.sub(pn, pf));
  let cam = v3.add(pn, v3.scale(u, 9));
  cam = v3.add(cam, v3.scale(v3.normalize(v3.cross(u, [0, 1, 0])), 0.25));
  const d = v3.normalize(cam), view = { yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(d[1]), distance: v3.len(cam), fov };
  const px = (p, r) => { const s = S.screenOf(p, view); return { x: (s.x / (W / H) * 0.5 + 0.5) * W, y: (0.5 - s.y * 0.5) * H, r: (r / s.depth) / Math.tan(fov * DEG / 2) * H / 2 }; };
  return { view, near: px(pn, near.sizeKm / km), far: px(pf, far.sizeKm / km), dg: v3.len(cam), dn: v3.len(v3.sub(pn, cam)), df: v3.len(v3.sub(pf, cam)) };
}
const url = (list, view) => `index.html?shot=1&ui=0&type=${type}&seed=${seed}&q=high&aa=8&o=${enc({ physical: { radiusKm: km }, star, gas: { moons: { visible: true, list }, rings: { enabled: false } }, camera: { yaw: +view.yaw.toFixed(4), pitch: +view.pitch.toFixed(4), distance: +view.distance.toFixed(3), fov } })}`;
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const dist3 = (a, b) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

const W1 = mk('world', 3.0, 1.0, 'terran', 3), B1 = mk('body', 4.6, 1.5), B2 = mk('body', 3.0, 1.0), W2 = mk('world', 4.6, 1.5, 'terran', 3);
const cases = [
  ['a world in front of a body (the world is on this side of the giant, the body beyond it)', W1, B1],
  ['a body in front of a world (the world is between the giant and the camera)', B2, W2],
  ['a world in front of a body, both beyond the giant', W2, B2],
  ['a body in front of a world, both beyond the giant', B1, W1],
];
for (const [label, near, far] of cases) {
  const sc = scene(near, far), samples = [];
  for (let a = 0; a < 12; a++) for (const f of [0.3, 0.6, 0.85]) samples.push([Math.round(sc.near.x + Math.cos(a * Math.PI / 6) * sc.near.r * f), Math.round(sc.near.y + Math.sin(a * Math.PI / 6) * sc.near.r * f)]);
  const take = (list) => inPage(url(list, sc.view), pixels(samples), COMPLETE);
  const both = take([near, far]), alone = take([near]), other = take([far]), empty = take([]);
  // the pixels inside the nearer moon where the farther one would show if it were drawn on top
  const idx = samples.map((_, i) => i).filter((i) => dist3(other[i], empty[i]) > 25);
  const worst = idx.length ? Math.max(...idx.map((i) => dist3(both[i], alone[i]))) : NaN;
  check(idx.length >= 3 && worst < 14, `${label}: ${idx.length} pixels where the far moon would show, the nearer moon's own colour kept (largest difference ${worst.toFixed(1)}; camera ${sc.dg.toFixed(1)} from the giant, moons at ${sc.dn.toFixed(1)} and ${sc.df.toFixed(1)})`);
}

// ------------------------------------------------------------------------------------------------ 2. quality for every body
const tiers = (id) => `(() => {
  const eng = WS.app.engine, inst = eng.instance, q = eng.quality;
  const of = (c) => ({ cube: c.cubeSize, hydro: c.hydroSize, march: c.marchSteps, atmo: c.atmoSteps, cloud: c.cloudDetail, preview: c.previewSize });
  return JSON.stringify({ id: q.id, main: of(q), worlds: (inst.worlds || []).map((w) => of(w.renderer.ctx.quality)) });
})()`;
for (const q of ['low', 'high', 'ultra']) {
  const out = inPage(`index.html?shot=1&ui=0&system=frozen-trio&seed=1&q=${q}&aa=1`, tiers(q), 'window.__ws.fatal || (window.__ws.app && window.__ws.app.engine.instance)');
  const same = out.worlds.every((w) => JSON.stringify(w) === JSON.stringify(out.main));
  check(out.worlds.length >= 1 && same, `${q}: ${out.worlds.length} moon world${out.worlds.length === 1 ? '' : 's'}, each at the tier on screen (cube ${out.main.cube}, ${out.main.march} ray steps, hydrology ${out.main.hydro})`);
}
{
  const big = inPage('index.html?shot=1&ui=0&type=gas-giant&seed=4&q=low', '(() => JSON.stringify([WS.render.memoryGuard({ cubeSize: 2048, hydroSize: 384, previewSize: 192 }), WS.render.memoryGuard({ cubeSize: 6144, hydroSize: 768, previewSize: 192 })]))()');
  check(Object.keys(big[0]).length === 0 && big[1].cubeSize === 2048 && big[1].hydroSize === 384, 'only the Max tier\'s 6k cube is held back for the bodies that are not the subject (to Ultra\'s size); nothing below Max is reduced');
}

// ------------------------------------------------------------------------------------------------ 3. the night side
const rate = `(() => { const i = WS.app.engine.instance; return JSON.stringify(i.uniforms().uLightRate); })()`;
for (const [t, s] of [['gas-giant', 4], ['ice-giant', 2], ['gas-hydrogen', 3]]) {
  const off = inPage(`index.html?shot=1&ui=0&type=${t}&seed=${s}&q=low`, rate);
  const on = inPage(`index.html?shot=1&ui=0&type=${t}&seed=${s}&q=low&o=${enc({ gas: { lightning: { night: true } } })}`, rate);
  check(off === 0 && on > 0, `${t}: the dark side is quiet by default (rate ${off}), and the switch brings the flashes back (rate ${on})`);
}
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exitCode = failed ? 1 : 0;
