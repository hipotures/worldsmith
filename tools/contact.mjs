#!/usr/bin/env node
// QA contact sheets: render many types with the screenshot harness and tile them into labelled sheets.
//
//   node tools/contact.mjs --out /tmp/qa [--types all|id,id | --looks all|id,id] [--seed 3] [--view "az=40"] [--page index.html]
//        [--q high] [--width 960] [--height 640] [--cols 4] [--rows 3] [--timeout 120000]
// Writes <out>/<type><suffix>.png, <out>/sheet<suffix>-N.png and <out>/report<suffix>.json
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadGenerator } from './spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const out = path.resolve(opt('out', 'qa'));
mkdirSync(out, { recursive: true });
const page = opt('page', 'index.html');
const pageUrl = /^file:/.test(page) ? page : pathToFileURL(path.resolve(root, page)).href;
const seed = opt('seed', '3');
const view = opt('view', '');
const suffix = opt('suffix', view ? '-' + view.replace(/[^a-z0-9]+/gi, '_') : '');
const q = opt('q', 'high');
const W = +opt('width', 960), H = +opt('height', 640);
const cols = +opt('cols', 4), rows = +opt('rows', 3);
const timeout = +opt('timeout', 120000);

const ctx = vm.createContext({ window: { WS: {} } });
ctx.window.WS.gen = {};
vm.runInContext(readFileSync(path.join(root, 'src/gen/types.js'), 'utf8'), ctx);
const all = ctx.window.WS.gen.TYPES.filter((t) => !t.hidden).map((t) => t.id); // hidden types only when named
// --looks renders every look of the named types (or all): one cell per type and look
const looks = opt('looks', '');
const types = looks ? lookCells(looks) : opt('types', 'all') === 'all' ? all : opt('types').split(',').map((s) => s.trim()).filter(Boolean);
function lookCells(list) {
  const { gen } = loadGenerator(root);
  const ids = list === 'all' ? gen.visibleTypes().map((t) => t.id) : list.split(',').map((s) => s.trim()).filter(Boolean);
  return ids.flatMap((id) => {
    if (!gen.type(id)) throw new Error(`Unknown world type "${id}"`);
    // 'default' is a look of its own only where the type has one (Haze Veil, City Lights); elsewhere it is the plain world
    const own = gen.looks(id).find((l) => l.isDefault);
    return gen.lookOptions(id).flatMap(([v]) => (v !== 'default' ? [v] : own ? [own.id] : [])).map((v) => `${id}~${v}`);
  });
}
const query = (cell) => { const [type, look] = cell.split('~'); return `type=${type}&seed=${seed}${look ? `&o=${encodeURIComponent(JSON.stringify({ look }))}` : ''}`; };

const jobs = types.map((t) => ({ url: `${pageUrl}?shot=1&${query(t)}&q=${q}${view ? '&' + view : ''}`, out: path.join(out, `${t}${suffix}.png`), width: W, height: H, timeout }));
const jobsFile = path.join(out, `jobs${suffix}.json`);
writeFileSync(jobsFile, JSON.stringify(jobs));
const report = path.join(out, `report${suffix}.json`);
const r = spawnSync(process.execPath, [path.join(root, 'tools/shoot.mjs'), '--batch', jobsFile, '--keep-going', '--report', report], { stdio: 'inherit', env: { ...process.env, SHOOT_TMP: out } });

const rep = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : [];
const status = new Map(rep.map((e, i) => [types[i], e]));
const per = cols * rows;
const sheetJobs = [];
for (let s = 0; s * per < types.length; s++) {
  const chunk = types.slice(s * per, (s + 1) * per);
  const cells = chunk.map((t) => {
    const f = path.join(out, `${t}${suffix}.png`);
    const e = status.get(t);
    const label = `${t}${e && !e.ok ? ' ✗ ' + (e.error || '').slice(0, 80) : ''}${e ? `  ${(e.ms / 1000).toFixed(1)}s` : ''}`;
    return `<figure><img src="${pathToFileURL(f).href}"><figcaption>${label.replace(/</g, '&lt;')}</figcaption></figure>`;
  }).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#222;display:grid;grid-template-columns:repeat(${cols},480px);gap:4px;padding:4px}figure{margin:0;position:relative}img{width:480px;height:${Math.round(480 * H / W)}px;display:block;background:#000}figcaption{position:absolute;left:6px;top:4px;color:#fff;font:600 14px system-ui;text-shadow:0 0 4px #000,0 0 2px #000}</style>${cells}<script>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))).then(()=>window.__done=1)</script>`;
  const htmlFile = path.join(out, `sheet${suffix}-${s + 1}.html`);
  writeFileSync(htmlFile, html);
  const rowsUsed = Math.ceil(chunk.length / cols);
  sheetJobs.push({ url: pathToFileURL(htmlFile).href, out: path.join(out, `sheet${suffix}-${s + 1}.png`), width: cols * 484 + 4, height: rowsUsed * (Math.round(480 * H / W) + 4) + 4, waitFor: 'window.__done', timeout: 30000 });
}
const sheetFile = path.join(out, `sheetjobs${suffix}.json`);
writeFileSync(sheetFile, JSON.stringify(sheetJobs));
spawnSync(process.execPath, [path.join(root, 'tools/shoot.mjs'), '--batch', sheetFile, '--keep-going'], { stdio: 'inherit', env: { ...process.env, SHOOT_TMP: out } });
const failed = rep.filter((e) => !e.ok);
console.log(`\n${rep.length - failed.length}/${types.length} rendered OK. Sheets: ${sheetJobs.map((j) => j.out).join(' ')}`);
process.exitCode = r.status;
