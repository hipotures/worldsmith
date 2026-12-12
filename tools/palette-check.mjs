#!/usr/bin/env node
// Measures how different the planet types look in colour. For every image it samples the lit part of the central
// disc, converts to CIELAB and compares mean colour plus the spread over the a*/b* plane, then lists the most
// similar pairs.   node tools/palette-check.mjs --dir qa [--suffix ""] [--limit 25] [--min 14]
import { readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const dir = path.resolve(opt('dir', 'qa'));
const suffix = opt('suffix', '');
const limit = +opt('limit', 25), min = +opt('min', 14);
const files = readdirSync(dir).filter((f) => f.endsWith(suffix + '.png') && !/^sheet/.test(f) && (suffix || !/-[a-z]+_/.test(f))).sort();
const list = files.map((f) => ({ name: f.slice(0, -(suffix.length + 4)), url: pathToFileURL(path.join(dir, f)).href }));
const page = path.join(dir, `palette${suffix}.html`);
writeFileSync(page, `<!doctype html><meta charset="utf-8"><script>
const list = ${JSON.stringify(list)};
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
function lab(r, g, b) {
  const R = lin(r / 255), G = lin(g / 255), B = lin(b / 255);
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, y = 0.2126 * R + 0.7152 * G + 0.0722 * B, z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
async function stats(item) {
  const img = new Image(); img.src = item.url; await img.decode();
  const W = 320, H = Math.round(W * img.height / img.width), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, rad = H * 0.36;
  const mean = [0, 0, 0], hist = new Float64Array(100); let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (Math.hypot(x - W / 2, y - H / 2) > rad) continue;
    const i = (y * W + x) * 4; if (Math.max(d[i], d[i + 1], d[i + 2]) < 22) continue;
    const L = lab(d[i], d[i + 1], d[i + 2]); mean[0] += L[0]; mean[1] += L[1]; mean[2] += L[2]; n++;
    const bin = (v) => Math.max(0, Math.min(9, Math.floor((v + 50) / 10)));
    hist[bin(L[1]) * 10 + bin(L[2])]++;
  }
  if (!n) return { name: item.name, mean: [0, 0, 0], hist: [...hist], lit: 0 };
  return { name: item.name, mean: mean.map((v) => v / n), hist: [...hist].map((v) => v / n), lit: n };
}
(async () => { const out = []; for (const it of list) out.push(await stats(it).catch((e) => ({ name: it.name, error: String(e) }))); window.__result = out; })();
</script>`);
const jobs = path.join(dir, `palette-jobs${suffix}.json`), rep = path.join(dir, `palette-report${suffix}.json`);
writeFileSync(jobs, JSON.stringify([{ url: pathToFileURL(page).href, out: null, waitFor: 'window.__result', evalAfter: 'window.__result', timeout: 60000 }]));
spawnSync(process.execPath, [path.join(root, 'tools/shoot.mjs'), '--batch', jobs, '--report', rep], { stdio: 'ignore', env: { ...process.env, SHOOT_TMP: dir } });
const data = JSON.parse(readFileSync(rep, 'utf8'))[0].result.filter((s) => !s.error && s.lit);
const dist = (a, b) => {
  const dE = Math.hypot((a.mean[0] - b.mean[0]) * 0.6, a.mean[1] - b.mean[1], a.mean[2] - b.mean[2]);
  let overlap = 0; for (let i = 0; i < 100; i++) overlap += Math.min(a.hist[i], b.hist[i]);
  return dE * 0.7 + (1 - overlap) * 22;
};
const pairs = [];
for (let i = 0; i < data.length; i++) for (let j = i + 1; j < data.length; j++) pairs.push([dist(data[i], data[j]), data[i].name, data[j].name]);
pairs.sort((a, b) => a[0] - b[0]);
console.log(`${data.length} images. Mean colour (L a b):`);
for (const s of data) console.log(`  ${s.name.padEnd(22)} ${s.mean.map((v) => v.toFixed(0).padStart(4)).join(' ')}`);
const close = pairs.filter((p) => p[0] < min);
console.log(`\nPairs that look alike in colour (score < ${min}): ${close.length}`);
for (const [d, a, b] of close.slice(0, limit)) console.log(`  ${d.toFixed(1).padStart(5)}  ${a}  ~  ${b}`);
const nn = data.map((s) => Math.min(...pairs.filter((p) => p[1] === s.name || p[2] === s.name).map((p) => p[0])));
console.log(`median nearest-neighbour distance: ${nn.sort((a, b) => a - b)[Math.floor(nn.length / 2)]?.toFixed(1)}`);
