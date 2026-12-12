#!/usr/bin/env node
// Checks selecting bodies by clicking on them, in headless Chrome with REAL mouse and key events (Input.dispatchMouseEvent), on
// scenes: a giant with three moons and a swarm, a moon under a huge giant, a rocky world with moons of its own (with a finger, and with the
// survey map open beside it).  Needs Google
// Chrome and Node >= 22.
//
//   node test/browser/pick-check.mjs [--out dir] [--scenes trio,colossus,own,touch,survey] [--width 1280] [--height 800] [--q low] [--timeout ms]
//
// Per scene: a click on a moon GOES to it (a world, and a body, which is visited as the world it would be), a click on the giant in a moon's
// sky goes back to the giant, a click on another moon in that sky goes to that moon, Enter goes to the selected body; a selected moon has its
// card open, aria-current and a ring, the giant in its own view is selected by a click (the panel goes to its groups), a click on empty space
// and Escape let go, [ and ] step, a drag and a wheel never select or go, the pointer and the label ("Click to go there") on hover; and nothing
// logs an error.
// Stills (selected states, 1280x800 by default) go to --out.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const CHROME = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Chromium\\Application\\chrome.exe`]),
].find((p) => existsSync(p));
if (!CHROME) { console.error('Chrome not found. Set CHROME_BIN.'); process.exit(2); }

const width = +opt('width', 1280), height = +opt('height', 800), quality = opt('q', 'low'), timeout = +opt('timeout', 90000);
const outDir = path.resolve(opt('out', path.join(tmpdir(), 'ws-pick-check')));
const wanted = opt('scenes', 'trio,colossus,own,touch,survey').split(',');
mkdirSync(outDir, { recursive: true });

const checks = [];
const check = (ok, text) => { checks.push([ok, text]); console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = mkdtempSync(path.join(process.env.SHOOT_TMP || tmpdir(), 'ws-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
  '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--disable-background-networking', '--disable-component-update',
  '--disable-sync', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars', '--mute-audio', '--allow-file-access-from-files', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const cleanup = () => { try { chrome.kill('SIGKILL'); } catch {} try { rmSync(profile, { recursive: true, force: true }); } catch {} };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));

async function devtoolsUrl() {
  const f = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200; i++) {
    if (existsSync(f)) { const [port, p] = readFileSync(f, 'utf8').trim().split('\n'); if (p) return `ws://127.0.0.1:${port}${p}`; }
    await sleep(100);
  }
  throw new Error('Chrome did not start');
}

const main = async () => {
  const ws = new WebSocket(await devtoolsUrl());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map(), listeners = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id) { const p = pending.get(msg.id); if (!p) return; pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); } else for (const l of listeners) l(msg);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable');
  let errors = [];
  listeners.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') { const d = msg.params.exceptionDetails; errors.push(`exception: ${d.exception?.description || d.text}`.slice(0, 600)); }
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`.slice(0, 600));
    else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error' && !msg.params.entry.url?.endsWith('/music/pack/library.js')) errors.push(`log: ${msg.params.entry.text}`.slice(0, 600));
  });
  const evaluate = async (expression) => {
    const r = await S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await S('Page.captureScreenshot', { format: 'png' });
    const file = path.join(outDir, `${name}.png`);
    writeFileSync(file, Buffer.from(r.data, 'base64'));
    console.log(`     still ${file}`);
  };

  // ----------------------------------------------------------------------------------------------------- real input
  const mouse = (type, x, y, extra = {}) => S('Input.dispatchMouseEvent', { type, x, y, button: 'none', buttons: 0, ...extra });
  const move = (x, y) => mouse('mouseMoved', x, y);
  async function click(x, y, count = 1) {
    await move(x, y);
    for (let k = 1; k <= count; k++) {
      await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: k });
      await sleep(45);
      await mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: k });
      await sleep(45);
    }
  }
  async function drag(x, y, dx, dy) {
    await move(x, y);
    await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 6; i++) { await mouse('mouseMoved', x + (dx * i) / 6, y + (dy * i) / 6, { button: 'left', buttons: 1 }); await sleep(20); }
    await mouse('mouseReleased', x + dx, y + dy, { button: 'left', buttons: 0, clickCount: 1 });
    await sleep(60);
  }
  // a finger: a list of points {x, y, id}
  const touch = (type, points) => S('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i + 1, radiusX: 4, radiusY: 4, force: 1 })) });
  async function tap(x, y) { await touch('touchStart', [{ x, y }]); await sleep(60); await touch('touchEnd', []); await sleep(100); }
  const key = async (k, code, vk) => {
    await S('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, text: k.length === 1 ? k : undefined });
    await S('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
    await sleep(120);
  };

  // --------------------------------------------------------------------------------------------------- page helpers
  const sel = () => evaluate('JSON.stringify(WS.app.selection)');
  const where = async (k) => { await settle(); return JSON.parse(await evaluate(`JSON.stringify(WS.ui.instance.selection.screenOf(${JSON.stringify(k)}))`)); };
  const ready = (family) => evaluate(`(() => { const a = WS.app, i = a.engine.instance; return !!(i && i.__spec && i.__spec.typeId === a.spec.typeId && i.isReady() && !a.engine.pending && ${family ? `a.spec.family === '${family}'` : 'true'}); })()`);
  async function load(url, family) {
    errors.length = 0;
    await S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await S('Page.navigate', { url: 'about:blank' });
    await S('Page.navigate', { url: pathToFileURL(path.join(ROOT, 'index.html')).href + url });
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { try { if (await ready(family)) break; } catch {} await sleep(150); }
    await sleep(1200);
    await evaluate('WS.app.setSetting("animate", false)');       // a still world: a body is where its ring says
    await evaluate('WS.ui.instance.setPanel("browser", false, { persist: false })');      // the world list would cover half of a wide scene
    await evaluate('WS.ui.instance.openTab("tune")');
    await sleep(500);
  }
  /** wait for the camera to come to rest after a drag or a wheel (it glides) */
  async function settle() {
    for (let i = 0; i < 60; i++) {
      if (await evaluate('(() => { const c = WS.app.engine.camera, s = c.state, g = c.goal; return Math.abs(s.yaw - g.yaw) + Math.abs(s.pitch - g.pitch) + Math.abs(s.distance - g.distance) < 2e-4; })()')) break;
      await sleep(100);
    }
    await sleep(150);
  }
  async function arrive(family) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { try { if (await ready(family)) break; } catch {} await sleep(150); }
    await sleep(1200);
  }
  const ringBox = () => evaluate(`(() => { const r = document.querySelector('.ws-pick-ring.is-sel'); if (!r || !r.classList.contains('is-on')) return null; const b = r.getBoundingClientRect(); return JSON.stringify({ x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }); })()`).then((v) => v && JSON.parse(v));
  const labelText = (cls) => evaluate(`(() => { const l = document.querySelector('.ws-pick-label.${cls}'); return l && l.classList.contains('is-on') ? l.textContent : null; })()`);
  const cardState = (groupTitle) => evaluate(`JSON.stringify([...document.querySelectorAll('.ws-ctl-group')].filter((s) => s.querySelector('.ws-kicker').textContent.trim() === ${JSON.stringify(groupTitle)}).map((s) => ({ collapsed: s.dataset.collapsed, cards: [...s.querySelectorAll('.ws-moon')].map((c) => ({ open: c.dataset.open, current: c.getAttribute('aria-current') })) }))[0] || null)`).then(JSON.parse);
  const visibleGroup = (title) => evaluate(`(() => { const g = [...document.querySelectorAll('.ws-ctl-group')].find((s) => s.querySelector('.ws-kicker').textContent.trim() === ${JSON.stringify(title)}); if (!g) return null; const p = g.closest('.ws-tabpanel').getBoundingClientRect(), b = g.getBoundingClientRect(); return JSON.stringify({ collapsed: g.dataset.collapsed, inView: b.bottom > p.top && b.top < p.bottom }); })()`).then((v) => v && JSON.parse(v));

  const scenes = {
    // ------------------------------------------------------------------------------------------------ a giant with moons
    async trio() {
      console.log('\n== frozen-trio: a giant with three moons and a swarm');
      await load(`?system=frozen-trio&seed=1&q=${quality}`, 'gas');
      const keys = await evaluate('JSON.stringify(WS.ui.instance.selection.keys())').then(JSON.parse);
      check(keys.includes('giant') && keys.includes('moon:0') && keys.includes('moon:1') && keys.includes('moon:2'), `the bodies are there: ${keys.filter((k) => !k.startsWith('point')).join(', ')} and ${keys.filter((k) => k.startsWith('point')).length} points`);
      check((await sel()) === 'null', 'nothing is selected to begin with');
      const m0 = await where('moon:0');
      check(m0 && m0.onScreen && !m0.hidden, `the first moon is in view at ${Math.round(m0.x)}, ${Math.round(m0.y)} (${m0.rpx.toFixed(1)} px)`);
      await move(m0.x, m0.y);
      await sleep(350);
      check((await evaluate('document.querySelector("#view").style.cursor')) === 'pointer', 'the pointer is a hand over a moon');
      check(/world|body/.test((await labelText('is-hover')) || ''), `a quiet label shows on hover: ${await labelText('is-hover')}`);
      check(/Click to go there/.test((await labelText('is-hover')) || ''), 'and it says a click goes there');
      // (a moon is selected by its card, [ and ], or a call: a click on it in the picture goes to it, which is looked at at the end)
      await evaluate('WS.app.select({ kind: "moon", index: 0 })');
      await sleep(900);
      check((await sel()) === '{"kind":"moon","index":0}', `a moon is selected: ${await sel()}`);
      const ring = await ringBox();
      check(ring && Math.hypot(ring.x - m0.x, ring.y - m0.y) < 3, `a ring is on it (${ring && Math.round(ring.x)}, ${ring && Math.round(ring.y)}, ${ring && Math.round(ring.w)} px wide)`);
      check(/world|body/.test((await labelText('is-sel')) || ''), `and a label: ${await labelText('is-sel')}`);
      let moons = await cardState('Moons');
      check(moons && moons.collapsed === 'false' && moons.cards[0].current === 'true' && moons.cards.slice(1).every((c) => !c.current), `its row in the list is marked and the others are not: ${JSON.stringify(moons && moons.cards)}`);
      check((await visibleGroup('Moons'))?.inView, 'and the Moons group is scrolled into view');
      await evaluate(`document.querySelector('.ws-moons--list').scrollIntoView({ block: 'center', behavior: 'instant' })`);
      await sleep(600);
      await shot('trio-moon-selected');
      // the list is plain: a row per moon with no fields of its own, no Visit, Edit or Back button with a label (the switches are icons)
      const plain = await evaluate(`JSON.stringify({ rows: document.querySelectorAll('.ws-moons--list .ws-moon').length, bodies: document.querySelectorAll('.ws-moons--list .ws-moon-body').length, sliders: document.querySelectorAll('.ws-moons--list input[type=range]').length, words: [...document.querySelectorAll('.ws-moons--list button')].map((b) => b.textContent.toLowerCase()).filter((t) => /visit|edit this|make it a world|back to the giant/.test(t)).length })`).then(JSON.parse);
      check(plain.rows === 3 && plain.bodies === 0 && plain.sliders === 0 && plain.words === 0, `the Moons list is plain: ${JSON.stringify(plain)}`);
      // the three switches of a row: hide a moon, make it a world, remove it (and add it again)
      const state = () => evaluate(`JSON.stringify(WS.app.spec.gas.moons.list.map((m) => m.kind + ':' + (m.visible === false ? 'hidden' : 'shown')))`).then(JSON.parse);
      const press = (i, n) => evaluate(`document.querySelectorAll('.ws-moons--list .ws-moon')[${i}].querySelectorAll('.ws-moon-actions button')[${n}].click()`);
      const s0 = await state();
      await press(2, 1);
      await sleep(700);
      const s1 = await state();
      check(s0[2] === 'body:shown' && s1[2] === 'body:hidden' && /hidden/.test(await evaluate(`document.querySelectorAll('.ws-moons--list .ws-moon-sub')[2].textContent`)), `the eye hides a moon (${s0[2]} to ${s1[2]}) and the row says so`);
      await press(2, 1);
      await sleep(700);
      check((await state())[2] === 'body:shown', 'and shows it again');
      await press(2, 0);
      await sleep(700);
      check((await state())[2] === 'world:shown', 'the globe makes a body a world (up to six of them)');
      await press(2, 0);
      await sleep(700);
      check((await state())[2] === 'body:shown', 'and a world a plain ball again');
      await press(0, 0);
      await sleep(700);
      check((await state())[0].startsWith('body:'), 'a world is drawn as a plain ball by its switch');
      await press(0, 0);
      await sleep(700);
      check((await state())[0].startsWith('world:'), 'and as a real world again');
      await evaluate(`document.querySelectorAll('.ws-moons--list .ws-moons-add button, .ws-moons-add button')[0].click()`);
      await sleep(900);
      const added = await state();
      check(added.length === 4 && (await sel()) === '{"kind":"moon","index":3}', `a moon is added (${added.length}) and selected: ${await sel()}`);
      await press(3, 2);
      await sleep(900);
      check((await state()).length === 3 && (await sel()) === 'null', 'and removed again with its cross');
      await evaluate('WS.app.select(null)');
      // a moon in the list is shown in the picture while the pointer is over its row
      await evaluate('WS.app.select(null)');
      await evaluate(`document.querySelectorAll('.ws-moons--list .ws-moon-main')[1].dispatchEvent(new PointerEvent('pointerenter'))`);
      await sleep(500);
      const hv = await labelText('is-hover');
      check(hv && /Click to go there/.test(hv), `the pointer over a row shows that moon in the picture: ${hv}`);
      await evaluate(`document.querySelectorAll('.ws-moons--list .ws-moon-main')[1].dispatchEvent(new PointerEvent('pointerleave'))`);
      await sleep(300);
      check(!(await labelText('is-hover')), 'and lets it go when the pointer leaves');
      await evaluate('WS.app.select({ kind: "moon", index: 1 })');
      await sleep(500);
      const m1 = await where('moon:1'), ring1 = await ringBox();
      check(ring1 && m1 && Math.hypot(ring1.x - m1.x, ring1.y - m1.y) < 3, 'a selected moon has the ring on it');
      // [ and ]
      await key(']', 'BracketRight', 221);
      check((await sel()) === '{"kind":"moon","index":2}', `] steps to the next body: ${await sel()}`);
      await key('[', 'BracketLeft', 219);
      await key('[', 'BracketLeft', 219);
      check((await sel()) === '{"kind":"moon","index":0}', `[ steps back: ${await sel()}`);
      // the giant
      await key('Escape', 'Escape', 27);
      check((await sel()) === 'null', 'Escape lets go');
      const g = await where('giant');
      await click(g.x - g.rpx * 0.3, g.y + g.rpx * 0.2);
      await sleep(900);
      check((await sel()) === '{"kind":"giant"}', `a click on the giant selects the giant: ${await sel()}`);
      moons = await cardState('Moons');
      check(moons.cards.every((c) => !c.current), 'no card is highlighted');
      const size = await visibleGroup('Size');
      check(size && size.collapsed === 'false' && size.inView, `the panel goes to the giant's own groups: ${JSON.stringify(size)}`);
      const gr = await ringBox();
      check(gr && gr.w > 100, `a ring is round the giant (${gr && Math.round(gr.w)} px wide)`);
      await shot('trio-giant-selected');
      // a point of the swarm
      await key('Escape', 'Escape', 27);
      const pk = JSON.parse(await evaluate('JSON.stringify(WS.ui.instance.selection.keys().filter((k) => k.startsWith("point")))'));
      let tried = 0, hitSwarm = false;
      for (const k of pk) {
        const p = await where(k);
        if (!p || p.hidden || !p.onScreen || p.x > width - 330 || p.x < 20 || p.y < 20 || p.y > height - 20) continue;
        tried++;
        await click(p.x, p.y);
        await sleep(300);
        if ((await sel()) === '{"kind":"swarm"}') { hitSwarm = true; break; }
        if (tried >= 12) break;
      }
      check(hitSwarm, `a click on a point of light selects the swarm (tried ${tried})`);
      if (hitSwarm) {
        const v = await visibleGroup('Minor moons');
        check(v && v.collapsed === 'false' && v.inView, 'and the Minor moons group is open in view');
        check(/Minor moons/.test((await labelText('is-sel')) || ''), `with its label: ${await labelText('is-sel')}`);
        await shot('trio-swarm-selected');
      }
      await key('Escape', 'Escape', 27);
      // a drag or a wheel never selects, and neither does a click that was a drag
      const mm = await where('moon:0');
      const yaw0 = await evaluate('WS.app.engine.camera.goal.yaw');
      await drag(mm.x + 2, mm.y, 60, 12);
      check((await sel()) === 'null', 'a drag that began on a moon selects nothing');
      check(Math.abs((await evaluate('WS.app.engine.camera.goal.yaw')) - yaw0) > 0.01, 'and still turns the camera');
      const m0b = await where('moon:0');
      await mouse('mouseWheel', m0b.x, m0b.y, { deltaX: 0, deltaY: 120 });
      await sleep(300);
      check((await sel()) === 'null', 'a wheel zoom selects nothing');
      // a click on empty space lets go
      await evaluate('WS.app.select({ kind: "moon", index: 1 })');
      await sleep(300);
      check((await sel()) === '{"kind":"moon","index":1}', 'a moon is selected again');
      await drag(width - 420, height - 60, -70, -10);
      await mouse('mouseWheel', width / 2 - 100, height / 2, { deltaX: 0, deltaY: -90 });
      await sleep(300);
      await click(width / 2 - 200, height - 40);
      await sleep(300);
      check((await sel()) === 'null', 'a click on empty space lets go');
      await evaluate('WS.app.engine.camera.reset(true)');
      // a click on a world moon goes to it: the moon becomes the world on screen, with the giant in its sky
      const w = await where('moon:0');
      await click(w.x, w.y);
      await arrive('terrestrial');
      const family = await evaluate('WS.app.spec.family + " " + !!WS.app.spec.system?.giant?.enabled + " " + WS.app.spec.system?.index');
      check(family === 'terrestrial true 0', `a click on a world moon goes to it: ${family}`);
      check((await sel()) === 'null', 'with nothing selected there');
      await shot('trio-visited');
      // from there another moon in the sky is a click away (one that is in view; else the call a click makes), and so is the giant
      const sk = JSON.parse(await evaluate('JSON.stringify(WS.ui.instance.selection.keys().filter((k) => k.startsWith("sibling")))'));
      let hopped = null;
      for (const k of sk) {
        const p = await where(k);
        if (!p || p.hidden || !p.onScreen || p.x > width - 330 || p.x < 20 || p.y < 20 || p.y > height - 20) continue;
        await click(p.x, p.y);
        await arrive('terrestrial');
        hopped = `${k} by a click: ${await evaluate('WS.app.spec.system.index + " of " + (WS.app.spec.system.siblings.length + 1)')}`;
        break;
      }
      if (!hopped) {
        await evaluate('WS.app.goTo({ kind: "sibling", index: 0 })');
        await arrive('terrestrial');
        hopped = `sibling:0 by goTo (none was in view): ${await evaluate('WS.app.spec.system.index + " of " + (WS.app.spec.system.siblings.length + 1)')}`;
      }
      check(/^sibling:\d (by a click|by goTo \(none was in view\)): [1-2] of 3$/.test(hopped), `from a moon, another moon of the giant is gone to in one step: ${hopped}`);
      check((await evaluate('WS.app.spec.family + " " + WS.app.spec.system.giant.enabled')) === 'terrestrial true', 'and it is a world with the giant in its sky');
      await shot('trio-hopped');
      const gk = await where('giant');
      const mm2 = await where('main');
      const dd = [gk.x - mm2.x, gk.y - mm2.y], ll = Math.hypot(...dd) || 1;
      await click(Math.min(width - 340, Math.max(30, gk.x + (dd[0] / ll) * Math.min(gk.rpx * 0.5, 120))), Math.min(height - 30, Math.max(30, gk.y + (dd[1] / ll) * Math.min(gk.rpx * 0.5, 120))));
      await arrive('gas');
      check((await evaluate('WS.app.spec.family')) === 'gas', 'a click on the giant in the moon\'s sky goes back to the giant');
      check((await evaluate('JSON.stringify(WS.app.spec.gas.moons.list.length)')) === '3', 'with its three moons');
      // a body (an airless ball) is gone to as well, and comes back as it was
      const before = await evaluate('JSON.stringify(WS.app.spec.gas.moons.list.map((m) => m.kind + ":" + m.type))');
      await evaluate('WS.app.select({ kind: "moon", index: 2 })');
      await sleep(300);
      await key('Enter', 'Enter', 13);
      await arrive('terrestrial');
      check((await evaluate('WS.app.spec.family + " " + WS.app.spec.system?.index')) === 'terrestrial 2', 'Enter goes to the selected moon');
      await evaluate('WS.app.leaveMoon()');
      await arrive('gas');
      check((await evaluate('JSON.stringify(WS.app.spec.gas.moons.list.map((m) => m.kind + ":" + m.type))')) === before, `and the way back leaves the moons as they were: ${before}`);
      // a click on a row of the list goes to that moon as well
      await evaluate(`document.querySelectorAll('.ws-moons--list .ws-moon-main')[1].click()`);
      await arrive('terrestrial');
      check((await evaluate('WS.app.spec.family + " " + WS.app.spec.system?.index')) === 'terrestrial 1', 'a click on a row of the Moons list goes to that moon');
      await evaluate('WS.app.leaveMoon()');
      await arrive('gas');
      errorCheck('trio');
    },

    // --------------------------------------------------------------------------------------- a moon under a huge giant
    async colossus() {
      console.log('\n== verdant-colossus: a moon under a huge giant');
      await load(`?system=verdant-colossus&seed=1&q=${quality}`, 'terrestrial');
      const keys = await evaluate('JSON.stringify(WS.ui.instance.selection.keys())').then(JSON.parse);
      check(keys.includes('main') && keys.includes('giant'), `the bodies: ${keys.join(', ')}`);
      const g = await where('giant');
      check(g && g.onScreen, `the giant is in view, ${Math.round(g.rpx)} px across`);
      // a point on the giant clear of the moon: away from the moon's centre
      const mn = await where('main');
      const dir = [g.x - mn.x, g.y - mn.y], dl = Math.hypot(...dir) || 1;
      const gx = Math.min(width - 340, Math.max(30, g.x + (dir[0] / dl) * Math.min(g.rpx * 0.5, 120))), gy = Math.min(height - 30, Math.max(30, g.y + (dir[1] / dl) * Math.min(g.rpx * 0.5, 120)));
      await move(gx, gy);
      await sleep(400);
      check(/Click to go there/.test((await labelText('is-hover')) || ''), `the giant in the sky says a click goes there: ${await labelText('is-hover')}`);
      await evaluate('WS.app.select({ kind: "giant" })');       // (a click on it goes back to the giant, below; the card and the ring of a selection are looked at here)
      await sleep(900);
      check((await sel()) === '{"kind":"giant"}', `the giant in the sky is selected: ${await sel()}`);
      const v = await visibleGroup('Giant in the sky');
      check(v && v.collapsed === 'false' && v.inView, `the Giant in the sky group opens and is in view: ${JSON.stringify(v)}`);
      const ring = await ringBox();
      check(ring && ring.w > 50, `the ring is round the giant (${ring && Math.round(ring.w)} px)`);
      check(/giant/i.test((await labelText('is-sel')) || '') && /RJ/.test((await labelText('is-sel')) || ''), `the label says what it is and how large: ${await labelText('is-sel')}`);
      await shot('colossus-giant-selected');
      // the moon you are on
      const m = await where('main');
      await click(m.x, m.y);
      await sleep(500);
      check((await sel()) === 'null', 'a click on the moon you are on is back to the normal panel');
      // the other moons in the sky: a click on one goes to it
      const sibs = keys.filter((k) => k.startsWith('sibling'));
      const here = await evaluate('WS.app.spec.system.index + ":" + WS.app.spec.typeId');
      let sibHit = false, tried = 0;
      for (const k of sibs) {
        const p = await where(k);
        if (!p || p.hidden || !p.onScreen || p.x > width - 330) continue;
        tried++;
        await click(p.x, p.y);
        await arrive('terrestrial');
        const now = await evaluate('WS.app.spec.system.index + ":" + WS.app.spec.typeId + " " + WS.app.spec.system.siblings.length');
        sibHit = now.split(' ')[0] !== here;
        if (sibHit) { await shot('colossus-sibling-visited'); break; }
      }
      check(!tried || sibHit, tried ? `a click on another moon in the sky ${sibHit ? 'goes to it' : 'did not go anywhere'}` : 'no other moon is in view in this sky (the trio scene looks at one)');
      if (sibHit) await load(`?system=verdant-colossus&seed=1&q=${quality}`, 'terrestrial');
      // a click on the giant: back to the giant
      await key('Escape', 'Escape', 27);
      const g2 = await where('giant');
      const mx = await where('main');
      const d2 = [g2.x - mx.x, g2.y - mx.y], l2 = Math.hypot(...d2) || 1;
      await click(Math.min(width - 340, Math.max(30, g2.x + (d2[0] / l2) * Math.min(g2.rpx * 0.5, 120))), Math.min(height - 30, Math.max(30, g2.y + (d2[1] / l2) * Math.min(g2.rpx * 0.5, 120))));
      await arrive('gas');
      check((await evaluate('WS.app.spec.family')) === 'gas', 'a click on the giant goes back to the giant');
      errorCheck('colossus');
    },

    // ------------------------------------------------------------------------------------- a rocky world with its moons
    async own() {
      console.log('\n== a rocky world with moons of its own');
      await load(`?type=desert&seed=1&q=${quality}&dist=11`, 'terrestrial');
      const keys = await evaluate('JSON.stringify(WS.ui.instance.selection.keys())').then(JSON.parse);
      check(keys.includes('main') && keys.includes('own:0'), `the bodies: ${keys.join(', ')}`);
      const o = await where('own:0');
      check(o && o.onScreen && !o.hidden, `the first moon is in view at ${Math.round(o.x)}, ${Math.round(o.y)} (${o.rpx.toFixed(1)} px)`);
      await click(o.x, o.y);
      await sleep(900);
      check((await sel()) === '{"kind":"own","index":0}', `a click on the moon selects it: ${await sel()}`);
      const cards = await cardState('Rings and moons');
      check(cards && cards.collapsed === 'false' && cards.cards[0].open === 'true' && cards.cards[0].current === 'true', `its card in Rings and moons is open and current: ${JSON.stringify(cards && cards.cards)}`);
      check((await visibleGroup('Rings and moons'))?.inView, 'and in view');
      const ring = await ringBox();
      check(ring && Math.hypot(ring.x - o.x, ring.y - o.y) < 3, 'with a ring on the moon');
      await shot('own-moon-selected');
      // the planet is the main body: a click clears
      const p = await where('main');
      await click(p.x, p.y);
      await sleep(400);
      check((await sel()) === 'null', 'a click on the planet is back to the normal panel');
      check((await cardState('Rings and moons')).cards.every((c) => !c.current), 'no card is current');
      // a press and release within 5 px is a click, 8 px is a drag (which also turns the camera, so the moon is found again each time)
      const o2 = await where('own:0');
      await drag(o2.x, o2.y, 8, 0);
      check((await sel()) === 'null', 'a press and release 8 px apart is a drag');
      const o3 = await where('own:0');
      await mouse('mousePressed', o3.x, o3.y, { button: 'left', buttons: 1, clickCount: 1 });
      await sleep(30);
      await mouse('mouseMoved', o3.x + 3, o3.y, { button: 'left', buttons: 1 });
      await mouse('mouseReleased', o3.x + 3, o3.y, { button: 'left', buttons: 0, clickCount: 1 });
      await sleep(400);
      check((await sel()) === '{"kind":"own","index":0}', 'one that moved 3 px is a click');
      await key('Escape', 'Escape', 27);
      // a slow press (more than 400 ms) is not a click
      const o4 = await where('own:0');
      await mouse('mousePressed', o4.x, o4.y, { button: 'left', buttons: 1, clickCount: 1 });
      await sleep(550);
      await mouse('mouseReleased', o4.x, o4.y, { button: 'left', buttons: 0, clickCount: 1 });
      await sleep(300);
      check((await sel()) === 'null', 'a press that is held for half a second is not a click');
      // the interface hidden: the picture cannot be selected in
      await evaluate('WS.ui.instance.setHidden(true)');
      await sleep(300);
      await click(o4.x, o4.y);
      check((await sel()) === 'null', 'with the interface hidden a click selects nothing');
      await evaluate('WS.ui.instance.setHidden(false)');
      errorCheck('own');
    },

    // ------------------------------------------------------------------------------------------------ a finger on the screen
    async touch() {
      console.log('\n== a finger: a tap selects, a swipe and a pinch do not');
      await load(`?type=desert&seed=1&q=${quality}&dist=11`, 'terrestrial');
      await S('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      const o = await where('own:0');
      check(o && o.onScreen && !o.hidden, `the moon is in view at ${Math.round(o.x)}, ${Math.round(o.y)}`);
      await tap(o.x, o.y);
      await sleep(500);
      check((await sel()) === '{"kind":"own","index":0}', `a tap on the moon selects it: ${await sel()}`);
      const ring = await ringBox();
      check(ring && Math.hypot(ring.x - o.x, ring.y - o.y) < 3, 'with the ring on it');
      await tap(width / 2 - 300, height - 60);
      await sleep(400);
      check((await sel()) === 'null', 'a tap on empty space lets go');
      // a swipe that begins on the moon turns the camera and selects nothing
      const o1 = await where('own:0'), yaw0 = await evaluate('WS.app.engine.camera.goal.yaw');
      await touch('touchStart', [{ x: o1.x, y: o1.y }]);
      for (let i = 1; i <= 6; i++) { await sleep(25); await touch('touchMove', [{ x: o1.x - 8 * i, y: o1.y + 2 * i }]); }
      await touch('touchEnd', []);
      await sleep(300);
      check((await sel()) === 'null', 'a swipe that began on the moon selects nothing');
      check(Math.abs((await evaluate('WS.app.engine.camera.goal.yaw')) - yaw0) > 0.005, 'and the camera turned');
      // a pinch: two fingers, the second one down on the moon
      const o2 = await where('own:0');
      await touch('touchStart', [{ x: o2.x, y: o2.y, id: 1 }, { x: o2.x - 120, y: o2.y + 80, id: 2 }]);
      for (let i = 1; i <= 5; i++) { await sleep(25); await touch('touchMove', [{ x: o2.x, y: o2.y, id: 1 }, { x: o2.x - 120 - 12 * i, y: o2.y + 80 + 8 * i, id: 2 }]); }
      await touch('touchEnd', []);
      await sleep(300);
      check((await sel()) === 'null', 'a pinch selects nothing');
      // two fingers that lift without moving are still not a tap
      const o3 = await where('own:0');
      await touch('touchStart', [{ x: o3.x, y: o3.y, id: 1 }, { x: o3.x - 150, y: o3.y + 90, id: 2 }]);
      await sleep(80);
      await touch('touchEnd', []);
      await sleep(300);
      check((await sel()) === 'null', 'two fingers down together are not a tap');
      await S('Emulation.setTouchEmulationEnabled', { enabled: false });
      errorCheck('touch');
    },

    // ------------------------------------------------------------------------------------------- the survey map beside the globe
    async survey() {
      console.log('\n== the survey map: split view, full-screen chart');
      await load(`?type=desert&seed=1&q=${quality}&dist=11`, 'terrestrial');
      await evaluate('WS.ui.instance.survey.setMode("split")');
      await sleep(1800);
      await evaluate('WS.app.engine.camera.goal.distance = 15');
      await settle();
      const view = await evaluate('JSON.stringify(WS.app.engine.canvas.getBoundingClientRect())').then(JSON.parse);
      check(view.width < width - 300, `the globe has the left part of the page: ${Math.round(view.width)} px wide`);
      let o = await where('own:0');
      check(o && o.onScreen && !o.hidden, `the moon is in view at ${Math.round(o && o.x)}, ${Math.round(o && o.y)}`);
      if (o && o.onScreen) {
        await click(o.x, o.y);
        await sleep(600);
        check((await sel()) === '{"kind":"own","index":0}', `a click on the moon beside the chart selects it: ${await sel()}`);
        const ring = await ringBox();
        check(ring && Math.hypot(ring.x - o.x, ring.y - o.y) < 3, 'with the ring on it');
        const lb = await evaluate(`(() => { const l = document.querySelector('.ws-pick-label.is-sel'); if (!l || !l.classList.contains('is-on')) return null; const b = l.getBoundingClientRect(); return JSON.stringify({ l: b.left, r: b.right }); })()`).then((v) => v && JSON.parse(v));
        check(lb && lb.l >= view.left && lb.r <= view.right + 1, `and the label stays over the globe (${lb && Math.round(lb.l)} to ${lb && Math.round(lb.r)}, the globe ends at ${Math.round(view.right)})`);
        check((await evaluate('WS.ui.instance.open.inspector')) === false, 'the folded Tune panel stays folded');
        await shot('survey-split-selected');
      }
      // the full-screen chart: the globe is a small inset, so the ring and the clicks are put away
      await evaluate('WS.ui.instance.survey.setMode("full")');
      await sleep(1500);
      check((await ringBox()) === null, 'in the full-screen chart there is no ring on the picture');
      await evaluate('WS.ui.instance.survey.setMode("closed")');
      await sleep(1200);
      o = await where('own:0');
      check((await ringBox()) !== null || !(o && o.onScreen), 'back on the globe the ring is back');
      errorCheck('survey');
    },
  };
  function errorCheck(name) {
    const mine = errors.filter((e) => !/favicon/i.test(e));
    check(mine.length === 0, `${name}: nothing logged an error${mine.length ? '\n       ' + mine.slice(0, 5).join('\n       ') : ''}`);
  }

  for (const name of wanted) {
    if (!scenes[name]) { console.error(`unknown scene ${name}`); continue; }
    try { await scenes[name](); } catch (e) { check(false, `${name}: ${e.message}`); }
  }
  const failed = checks.filter(([ok]) => !ok).length;
  console.log(`\n${checks.length - failed} of ${checks.length} checks passed; stills in ${outDir}`);
  await send('Browser.close').catch(() => {});
  process.exitCode = failed ? 1 : 0;
};
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 200));
