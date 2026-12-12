// Tests for tools/pack-music.mjs and the library ids of src/audio/library.js: no Chrome, no ffmpeg needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (from, out) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/pack-music.mjs'), '--from', from, '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};

test('names and paths never become code, the list holds no paths, and a later run clears the pack', (t) => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-pack-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  // U+2028 ends a // comment like a newline does (Windows allows no newline in a name)
  const odd = process.platform === 'win32' ? '' : '\nglobalThis.hacked=2;';
  const from = path.join(tmp, `private\u2028globalThis.hacked=1;${odd}`), out = path.join(tmp, 'out'), pack = path.join(out, 'pack');
  mkdirSync(from);
  for (const name of [`a\u2028globalThis.hacked=3;${odd}.mp3`, 'Library.mp3', 'Weightless.mp3']) writeFileSync(path.join(from, name), 'x');
  run(from, out);
  const files = readdirSync(pack).sort();
  assert.equal(files.length, 4, 'three chunks and the list: a track called "library" does not overwrite it');
  assert.ok(files.includes('library.js') && files.includes('library-2.js'));
  const ctx = vm.createContext({}), listed = [];
  ctx.window = ctx;
  ctx.WS = { audio: { addToLibrary: (l) => listed.push(...l) } };
  for (const f of files) {
    const code = readFileSync(path.join(pack, f), 'utf8');
    assert.ok(!code.includes(tmp) && !code.includes('source'), `${f} names no path`);
    for (const line of code.split(/[\n\r\u2028\u2029]/).filter((l) => l.startsWith('//'))) assert.doesNotMatch(line, /hacked|private|Weightless/);
    vm.runInContext(code, ctx);
  }
  assert.equal(ctx.hacked, undefined);
  assert.equal(listed.length, 3);
  for (const e of listed) assert.ok(ctx.WS.audio.chunks[e.id], `chunk of ${e.id}`);

  const empty = path.join(tmp, 'empty');
  mkdirSync(empty);
  run(empty, out);
  assert.deepEqual(readdirSync(pack), ['library.js']);
  listed.length = 0;
  vm.runInContext(readFileSync(path.join(pack, 'library.js'), 'utf8'), ctx);
  assert.equal(listed.length, 0);
});

test('a file named like a generated track is listed beside it', () => {
  const A = loadGenerator(ROOT, /^src\/audio\/(audio|tracks|library)\.js$/).audio;
  const generated = A.tracks.map((t) => t.id);
  A.addToLibrary(['weightless', 'aurora'].map((id) => ({ id, name: `My ${id}`, chunk: `music/pack/${id}.js` })));
  assert.deepEqual(Array.from(A.tracks, (t) => t.id), [...generated, 'my:weightless', 'my:aurora']);
  assert.equal(A.get('weightless').file, undefined);
  assert.equal(A.get('my:weightless').name, 'My weightless');
});
