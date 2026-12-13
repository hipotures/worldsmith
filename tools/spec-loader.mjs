// Loads the planet generator (everything needed to build specs, no WebGL) into a Node context, in index.html order.
// Some renderer files register presets too (the Broken family in render/special/broken.js), so those load as well.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const NEEDED = /^src\/(core\/(namespace|rng|math|color|passes)\.js|shaders\/|gen\/(?!terrain\/(baker|baked|tiled)\.js)|render\/terrestrial\/(defaults|atmosphere|rings|moons)\.js|render\/special\/(asteroids|broken)\.js|ui\/controls\/(schema|colorway|tectonics|terrestrial|types|families|moons|sky|studio)\.js)/;

/** returns window.WS with the generator and the control schema; `extra` (a RegExp on the script path) loads more of index.html's scripts */
export function loadGenerator(root, extra) {
  const html = readFileSync(path.join(root, 'index.html'), 'utf8');
  const ctx = vm.createContext({
    console, performance, TextEncoder, TextDecoder, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, location: { search: '', hash: '', protocol: 'file:' },
    navigator: { userAgent: '' }, addEventListener() {},
    document: { createElement: () => ({ getContext: () => null, style: {} }), addEventListener() {}, querySelector: () => null },
  });
  ctx.window = ctx;
  for (const [, src] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    if (NEEDED.test(src) || (extra && extra.test(src))) vm.runInContext(readFileSync(path.join(root, src), 'utf8'), ctx, { filename: src });
  }
  return ctx.WS;
}
