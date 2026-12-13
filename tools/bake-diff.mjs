#!/usr/bin/env node
// Bit-exactness check of the bakes: every baked map of a world, read back and hashed, against a reference checkout.
// Shader restructuring (splitting a program into passes, moving it onto the passes manager) must not change a single bit.
//
//   node tools/bake-diff.mjs                                  # HEAD (exported to a temporary folder) against the working tree
//   node tools/bake-diff.mjs --types terran,barren,ocean --seed 7 --q medium --angle d3d11
//   node tools/bake-diff.mjs --base ../worldsmith-main --keep-going
//   node tools/bake-diff.mjs --only current                   # just hash the working tree (prints the hashes)
//
// Both sides run in the same headless Chrome build (tools/shoot.mjs) with the same ANGLE backend (--angle; default: the
// browser's own, D3D11 on Windows, Metal on macOS). Worlds load with an explicit sky (--sky, default classic) so that a
// change of the default sky does not count. A map differs when any texel of level 0, on any face, differs in any bit.
// Exit code 1 when a map differs or a world fails to bake.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes('--' + name);
const types = opt('types', 'terran,barren,ocean,glacial,dune,volcanic').split(',');
const seed = +opt('seed', 7);
const q = opt('q', 'medium');
const sky = opt('sky', 'classic');
const angle = opt('angle');
const timeout = +opt('timeout', 120000);
const only = opt('only');
const curQuery = opt('current-query', '');   // e.g. passes=split: the working tree as a slow compiler sees it

const tmp = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-bakediff-'));
let base = opt('base');
if (!base && only !== 'current') {
  base = path.join(tmp, 'base');
  const tar = path.join(tmp, 'base.tar');
  let r = spawnSync('git', ['archive', '--format=tar', '-o', tar, opt('ref', 'HEAD')], { cwd: ROOT, encoding: 'utf8' });
  if (r.status) { console.error('git archive failed: ' + r.stderr); process.exit(2); }
  spawnSync(process.platform === 'win32' ? 'cmd' : 'mkdir', process.platform === 'win32' ? ['/c', 'mkdir', base] : ['-p', base]);
  // Windows: its own bsdtar (a GNU tar from Git or MSYS reads C: as a remote host)
  const sysTar = process.platform === 'win32' && path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  r = spawnSync(sysTar && existsSync(sysTar) ? sysTar : 'tar', ['-xf', tar, '-C', base], { encoding: 'utf8' });
  if (r.status) { console.error('tar failed: ' + r.stderr); process.exit(2); }
}

// page side: wait for the world and its sky, then read every baked map back and hash it
const WAIT = `window.__ws && (window.__ws.fatal || (window.WS && WS.app && WS.app.engine && !WS.app.engine.pending && WS.app.engine.instance
  && WS.app.engine.instance.baker && WS.app.engine.instance.baker.done && (!WS.app.engine.sky || WS.app.engine.sky.isComplete())))`;
const HASH = `(async () => {
  const eng = WS.app.engine, gl = eng.glu.gl, inst = eng.instance;
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
  async function read(tex) {
    if (!tex || !tex.handle || tex.width <= 1) return null;
    const w = tex.width, h = tex.height, faces = tex.cube ? 6 : 1, f = tex.format;
    let type = gl.UNSIGNED_BYTE, Arr = Uint8Array, comps = 4;
    if (/f$/.test(f)) { type = gl.FLOAT; Arr = Float32Array; }
    else if (f === 'rgb10a2') { type = gl.UNSIGNED_INT_2_10_10_10_REV; Arr = Uint32Array; comps = 1; }
    const parts = [];
    for (let i = 0; i < faces; i++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex.cube ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + i : gl.TEXTURE_2D, tex.handle, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return { format: f, size: w, error: 'not readable' };
      const px = new Arr(w * h * comps);
      gl.readPixels(0, 0, w, h, gl.RGBA, type, px);
      parts.push(new Uint8Array(px.buffer));
    }
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    // every 61st texel, to say how large a difference is
    const vals = new Arr(all.buffer), sample = [];
    for (let i = 0; i < vals.length; i += 61 * comps) for (let c = 0; c < comps; c++) sample.push(vals[i + c]);
    return { format: f, size: w, sha: hex(await crypto.subtle.digest('SHA-256', all)).slice(0, 24), sample };
  }
  const maps = {};
  for (const [k, t] of Object.entries(inst.baker.textures || {})) { const r = await read(t); if (r) maps[k] = r; }
  if (eng.sky && eng.sky.cube) maps['sky'] = await read(eng.sky.cube);
  if (eng.sky && eng.sky.pop) maps['sky-pop'] = await read(eng.sky.pop);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb);
  const sh = window.__ws.shaders || {};
  return { maps, renderer: sh.renderer, compiled: (sh.compiled || []).map((c) => [c.name, c.ms]) };
})()`;

function run(side, dir) {
  const extra = side === 'current' && curQuery ? '&' + curQuery : '';
  const jobs = types.map((t) => ({
    url: pathToFileURL(path.join(dir, 'index.html')).href + `?q=${q}&skykind=${sky}${extra}#type=${t}&seed=${seed}`,
    waitFor: WAIT, evalAfter: HASH, timeout,
  }));
  const jobFile = path.join(tmp, side + '-jobs.json'), report = path.join(tmp, side + '-report.json');
  writeFileSync(jobFile, JSON.stringify(jobs));
  console.log(`-- ${side}: ${dir}`);
  spawnSync(process.execPath, [path.join(ROOT, 'tools', 'shoot.mjs'), '--batch', jobFile, '--report', report, '--keep-going', ...(angle ? ['--angle', angle] : [])],
    { stdio: ['ignore', 'ignore', 'inherit'] });
  const out = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : [];
  return types.map((t, i) => ({ type: t, entry: out[i] }));
}

let failed = 0;
const cur = run('current', ROOT);
const ref = only === 'current' ? null : run('base', base);
for (let i = 0; i < types.length; i++) {
  const c = cur[i].entry, b = ref && ref[i].entry;
  console.log(`\n${types[i]} (seed ${seed}, q ${q}${c?.result?.renderer ? ', ' + c.result.renderer : ''})`);
  if (!c?.ok || !c.result) { console.log(`  current: FAILED ${c?.error || 'no result'}`); failed++; continue; }
  if (!ref) { for (const [k, m] of Object.entries(c.result.maps)) console.log(`  ${k.padEnd(10)} ${m.format.padEnd(11)} ${String(m.size).padStart(5)}  ${m.sha || m.error}`); continue; }
  if (!b?.ok || !b.result) { console.log(`  base: FAILED ${b?.error || 'no result'}`); failed++; continue; }
  const names = [...new Set([...Object.keys(b.result.maps), ...Object.keys(c.result.maps)])];
  for (const k of names) {
    const x = b.result.maps[k], y = c.result.maps[k];
    const same = x && y && x.sha && x.sha === y.sha && x.size === y.size && x.format === y.format;
    if (!same) failed++;
    let how = '';
    if (!same && x?.sample && y?.sample) {
      let n = 0, max = 0, sum = 0;
      for (let j = 0; j < x.sample.length; j++) { const d = Math.abs(x.sample[j] - y.sample[j]); if (d) n++; max = Math.max(max, d); sum += d; }
      how = `  sampled values differing ${(100 * n / x.sample.length).toFixed(3)}%, max ${+max.toPrecision(3)}, mean ${+(sum / x.sample.length).toPrecision(3)}`;
    }
    console.log(`  ${same ? 'same' : 'DIFF'}  ${k.padEnd(10)} ${(y || x).format.padEnd(11)} ${String((y || x).size).padStart(5)}  ${x ? x.sha || x.error : '-'}  ${y ? y.sha || y.error : '-'}${how}`);
  }

  console.log(`  wall: base ${Math.round(b.ms / 1000)} s, current ${Math.round(c.ms / 1000)} s`);
}
if (!flag('keep')) rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} difference(s) or failure(s)` : '\nall maps bit-identical');
process.exitCode = failed ? 1 : 0;
