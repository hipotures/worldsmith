import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

test('embedded terrain worker preserves layout buffers and coast distances', async (t) => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const dir = mkdtempSync(path.join(tmpdir(), 'ws-layout-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'engine.js');
  execFileSync(process.execPath, ['build-engine.mjs', '--out', file], { cwd: root });
  const source = JSON.parse(readFileSync(file, 'utf8').match(/^window.WS.gen.terrain.layoutWorkerSource = (.+);$/m)[1]);
  const WS = loadGenerator(root);
  const T = WS.gen.terrain;
  T.layoutWorkerSource = source;
  class BrowserWorker extends Worker {
    constructor() {
      super(`
        const {parentPort} = require('node:worker_threads');
        const self = {postMessage: (data, buffers) => parentPort.postMessage(data, buffers)};
        ${source}
        parentPort.once('message', data => self.onmessage({data}));
      `, { eval: true });
      this.once('message', data => this.onmessage({ data }));
      this.once('error', err => this.onerror(err));
    }
  }
  vm.runInNewContext(readFileSync(path.join(root, 'src/gen/terrain/baker.js'), 'utf8'),
    { window: { WS }, Worker: BrowserWorker, URL, Blob, performance, console });
  const baker = Object.create(T.Baker.prototype);
  baker.info = { timings: {} };
  baker.t0 = performance.now();
  for (const [type, seed] of [['desert', 42], ['ocean', 12345]]) {
    const spec = WS.gen.createSpec(type, seed);
    delete baker.info.timings.layoutWorker;
    const { crustAt, ...result } = await baker.buildLayout(spec);
    assert.ok(baker.info.timings.layoutWorker > 0);
    const { crustAt: coast, ...expected } = T.buildLayout(spec);
    assert.deepEqual(result, structuredClone(expected));
    for (const dir of [[1, 0, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      assert.equal(crustAt(dir), coast(dir));
    }
  }
  const pending = baker.buildLayout(WS.gen.createSpec('desert', 1));
  baker.disposed = true;
  baker.cancelLayout();
  await assert.rejects(pending);
  assert.equal(baker.cancelLayout, null);
});
