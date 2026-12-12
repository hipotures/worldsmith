#!/usr/bin/env node
// Bundle index.html + every referenced script into one self-contained dist/worldsmith.html (no dependencies).
// With --site it also makes dist/site, the folder a web host serves (the GitHub Pages workflow publishes it): that file as
// index.html, the shipped soundtrack beside it and the licences. Your own packed tracks are never part of it.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, cpSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.dirname(fileURLToPath(import.meta.url));
const forSite = process.argv.includes('--site');
let html = readFileSync(path.join(root, 'index.html'), 'utf8');
let count = 0, failed = 0;
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
  const file = path.join(root, src);
  if (src === 'music/pack/library.js' && (forSite || !existsSync(file))) return '';   // no music of your own to list
  // inside <script>, "</script" ends the element and "<!--" can stop the real end tag from doing so; both escapes
  // mean the same in strings, templates and regular expressions, and the syntax check sees the code as it is written out
  const code = readFileSync(file, 'utf8').replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '\\x3C!--');
  try { new vm.Script(code, { filename: src }); } catch (e) { console.error(`Syntax error in ${src}: ${e.message}`); failed++; }
  count++;
  return `<script>/* ${src} */\n${code}\n</script>`;
});
if (failed) process.exit(1);
mkdirSync(path.join(root, 'dist'), { recursive: true });
writeFileSync(path.join(root, 'dist', 'worldsmith.html'), html);
console.log(`dist/worldsmith.html: ${count} scripts, ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
// music (tools/pack-music.mjs): the track lists are inlined above, each track's data chunk is loaded when it is chosen
rmSync(path.join(root, 'dist', 'music'), { recursive: true, force: true });
for (const pack of ['music/soundtrack/pack', ...(forSite ? [] : ['music/pack'])]) {     // the soundtrack, then your own
  const packed = path.join(root, pack);
  if (!existsSync(packed) || !readdirSync(packed).some((f) => f !== 'library.js')) continue;
  cpSync(packed, path.join(root, 'dist', pack), { recursive: true, filter: (f) => path.basename(f) !== 'library.js' });
  console.log(`dist/${pack}: music chunks (keep the dist/music folder next to the html)`);
}
if (forSite) {
  const site = path.join(root, 'dist', 'site');
  rmSync(site, { recursive: true, force: true });
  mkdirSync(site, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), html);
  for (const f of ['dist/music', 'LICENSE', 'CREDITS.md', 'music/soundtrack/LICENSE.md']) {
    if (existsSync(path.join(root, f))) cpSync(path.join(root, f), path.join(site, f.replace('dist/', '')), { recursive: true });
  }
  console.log('dist/site: the folder to publish');
}
