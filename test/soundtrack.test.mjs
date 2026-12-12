// The soundtrack that ships: every track is listed, and its script chunk holds exactly the bytes of its file (a changed
// file without a rebuilt chunk would otherwise go unnoticed). No Chrome, no ffmpeg needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { slug } from '../tools/pack-music.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'music', 'soundtrack');

test('the packed soundtrack matches its files', () => {
  const listed = [], ctx = vm.createContext({});
  ctx.window = ctx;
  ctx.WS = { audio: { addToLibrary: (l) => listed.push(...l) } };
  vm.runInContext(readFileSync(path.join(DIR, 'pack', 'library.js'), 'utf8'), ctx);
  const files = readdirSync(DIR).filter((f) => f.endsWith('.mp3'));
  assert.ok(files.length > 0);
  assert.deepEqual(Array.from(listed, (e) => e.id).sort(), files.map(slug).sort());
  for (const file of files) {
    const entry = listed.find((e) => e.id === slug(file));
    assert.equal(entry.ns, 'ost', `${file}: listed apart from the user's own tracks`);
    assert.equal(entry.group, 'Soundtrack');
    assert.equal(entry.chunk, `music/soundtrack/pack/${entry.id}.js`);
    vm.runInContext(readFileSync(path.join(ROOT, entry.chunk), 'utf8'), ctx);
    assert.ok(Buffer.from(ctx.WS.audio.chunks[entry.id].base64, 'base64').equals(readFileSync(path.join(DIR, file))), `${file}: the chunk is stale, run tools/pack-music.mjs`);
  }
});
