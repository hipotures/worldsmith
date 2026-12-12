// Tests for build.mjs, on a tiny copy of the project.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('inlined scripts cannot end or swallow their element, and the music list is optional', (t) => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-build-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  copyFileSync(path.join(ROOT, 'build.mjs'), path.join(tmp, 'build.mjs'));
  writeFileSync(path.join(tmp, 'index.html'), '<!doctype html>\n<script src="a.js"></script>\n<script src="music/pack/library.js"></script><!-- yours -->\n<script src="b.js"></script>\n');
  // the values these give must survive the escaping, also in a regular expression with the u flag
  const a = 'globalThis.a = ["<!--<script>", `</SCRIPT><!--`, /<!--/u.source.length > 0 && /<!--/u.test("<!--")]; // <!--';
  writeFileSync(path.join(tmp, 'a.js'), a);
  writeFileSync(path.join(tmp, 'b.js'), 'globalThis.b = "</script>";');
  const build = () => {
    const r = spawnSync(process.execPath, [path.join(tmp, 'build.mjs')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const html = readFileSync(path.join(tmp, 'dist', 'worldsmith.html'), 'utf8');
    const bodies = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
    const ctx = vm.createContext({});
    for (const code of bodies) { assert.ok(!code.includes('<!--')); vm.runInContext(code, ctx); }
    assert.deepEqual(JSON.parse(JSON.stringify([ctx.a, ctx.b])), [['<!--<script>', '</SCRIPT><!--', true], '</script>']);
    assert.ok(!html.includes('<script src='));
    return { ctx, bodies };
  };
  assert.equal(build().bodies.length, 2, 'without packed music');
  assert.ok(!existsSync(path.join(tmp, 'dist', 'music')));
  const pack = path.join(tmp, 'music', 'pack');
  mkdirSync(pack, { recursive: true });
  writeFileSync(path.join(pack, 'library.js'), 'globalThis.listed = true;');
  writeFileSync(path.join(pack, 'song.js'), '// chunk');
  const packed = build();
  assert.equal(packed.bodies.length, 3);
  assert.equal(packed.ctx.listed, true);
  assert.deepEqual(readdirSync(path.join(tmp, 'dist', 'music', 'pack')), ['song.js']);
});

test('--site makes a folder to publish: the single file, the shipped soundtrack, the licences, nothing of your own', (t) => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'ws-site-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  copyFileSync(path.join(ROOT, 'build.mjs'), path.join(tmp, 'build.mjs'));
  const put = (file, text) => { mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true }); writeFileSync(path.join(tmp, file), text); };
  put('index.html', '<script src="a.js"></script>\n<script src="music/pack/library.js"></script>\n');
  put('a.js', 'globalThis.a = 1;');
  put('music/pack/library.js', 'globalThis.mine = 1;');
  put('music/pack/mine.js', '// chunk');
  put('music/soundtrack/pack/shipped.js', '// chunk');
  put('music/soundtrack/LICENSE.md', 'CC BY 4.0');
  put('LICENSE', 'MIT');
  const r = spawnSync(process.execPath, [path.join(tmp, 'build.mjs'), '--site'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const site = (file) => path.join(tmp, 'dist', 'site', file);
  assert.ok(!readFileSync(site('index.html'), 'utf8').includes('globalThis.mine'));
  assert.deepEqual(readdirSync(site('music')), ['soundtrack']);
  for (const file of ['music/soundtrack/pack/shipped.js', 'music/soundtrack/LICENSE.md', 'LICENSE']) assert.ok(existsSync(site(file)), file);
});
