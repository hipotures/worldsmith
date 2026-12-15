#!/usr/bin/env node
// Build a headless, self-contained Worldsmith engine bundle (no UI, audio, soundtrack, or cinema)
// into dist/worldsmith-engine.js for embedding in external apps (e.g. SI-Stars).
// Usage: node build-engine.mjs [--out <path>]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.dirname(fileURLToPath(import.meta.url));
const outArgIdx = process.argv.indexOf('--out');
const outFile =
  outArgIdx >= 0 && process.argv[outArgIdx + 1]
    ? path.resolve(process.argv[outArgIdx + 1])
    : path.join(root, 'dist', 'worldsmith-engine.js');

const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const EXCLUDE = new Set([
  'src/render/hud.js',
  'src/render/hud-styles.js',
  'src/render/credits.js',
]);

const scripts = [];
for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  const src = m[1];
  if (
    (src.startsWith('src/core/') ||
      src.startsWith('src/shaders/') ||
      src.startsWith('src/gen/') ||
      src.startsWith('src/render/')) &&
    !EXCLUDE.has(src)
  ) {
    scripts.push(src);
  }
}
scripts.push('src/embed.js');

const header = `/*!
 * Worldsmith Headless Engine Bundle
 * Upstream: https://github.com/ovidiuvio/worldsmith (Copyright (c) 2026 Ovidiu Ionescu)
 * Fork:     https://github.com/hipotures/worldsmith
 * License:  MIT License
 */
`;

let parts = [header];
let failed = 0;
for (const src of scripts) {
  const file = path.join(root, src);
  const code = readFileSync(file, 'utf8');
  try {
    new vm.Script(code, { filename: src });
  } catch (e) {
    console.error(`Syntax error in ${src}: ${e.message}`);
    failed++;
  }
  parts.push(`\n/* === ${src} === */\n${code}\n`);
}
if (failed) process.exit(1);

// Keep the embed self-contained, including the CPU-only terrain worker.
const worker = ['const window = { WS: { core: {}, gen: {}, glsl: {} } };',
  ...['core/math', 'core/rng', 'gen/terrain/hydrology', 'gen/terrain/shaders-elevation', 'layout-worker']
    .map((name) => readFileSync(path.join(root, 'src', name + '.js'), 'utf8')),
].join('\n');
new vm.Script(worker);
parts.push(`window.WS.gen.terrain.layoutWorkerSource = ${JSON.stringify(worker)};\n`);
const bundle = parts.join('');
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, bundle, 'utf8');
console.log(`${outFile}: ${scripts.length} scripts, ${(Buffer.byteLength(bundle) / 1024).toFixed(0)} KB`);
