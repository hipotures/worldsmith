// Tests for the companion sun (spec.star2, drawn by src/render/sky.js and the flare of src/render/post.js): no npm dependencies, no Chrome.
//   node --test test/companion.test.mjs
// The pure parts are checked: when a world has one, where it stands (measured from the star, so a star that is moved takes it along), how it appears,
// that its fields survive the sanitizer and the visit between a giant and its moon, and that the cinema's model knows where it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGenerator } from '../tools/spec-loader.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = loadGenerator(root, /^src\/(core\/camera|cinema\/(shots|system-shots)|render\/sky)\.js$/);
const R = WS.render, S = WS.gen.system, { v3 } = WS.core.math;
const DEG = Math.PI / 180;
const plain = (v) => JSON.parse(JSON.stringify(v));

test('a world has a companion sun only when it is switched on, and it keeps its place beside the star', () => {
  const none = WS.gen.createSpec('gas-giant', 3), on = WS.gen.createSpec('gas-giant', 3, { star2: { visible: true } });
  assert.equal(R.companion(none), null);
  assert.equal(R.companionDirection(none), null);
  assert.equal(R.companion({ ...none, star2: { visible: false, offsetAz: 90 } }), null, 'visible must be true');
  const c = R.companion(on);
  assert.deepEqual([c.offsetAz, c.offsetEl, c.angularRadius, c.temperature, c.intensity], [70, -6, 0.0036, 3300, 0.6], 'the defaults');
  const az = on.star.azimuth, el = on.star.elevation, want = v3.fromAzEl((az + 70) * DEG, (el - 6) * DEG);
  const d = R.companionDirection(on);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(d[i] - want[i]) < 1e-12);
  // the star moved by the viewer (or a film): the companion goes with it
  const moved = R.companionDirection(on, { sunAzimuth: az + 30, sunElevation: el + 10 }), want2 = v3.fromAzEl((az + 30 + 70) * DEG, (el + 10 - 6) * DEG);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(moved[i] - want2[i]) < 1e-12);
  // its own numbers win, and the sky never goes past the pole
  const own = R.companion({ ...on, star2: { visible: true, offsetAz: -40, angularRadius: 0.01 } });
  assert.equal(own.offsetAz, -40);
  assert.equal(own.angularRadius, 0.01);
  const high = R.companionDirection({ ...on, star: { ...on.star, elevation: 80 }, star2: { visible: true, offsetEl: 30 } });
  assert.ok(Math.asin(high[1]) / DEG <= 89.0001);
});

test('its disc is drawn from its own size, temperature and brightness', () => {
  const spec = WS.gen.createSpec('gas-giant', 3, { star2: { visible: true, angularRadius: 0.008, temperature: 3000, intensity: 1.5 } });
  const a = R.starAppearance(R.companion(spec), Math.tan(20 * DEG), 900), b = R.sunAppearance(spec, Math.tan(20 * DEG), 900);
  assert.equal(a.radius, 0.008);
  assert.ok(a.pixelRadius > 0 && a.pixelRadius < b.pixelRadius * 3);
  assert.ok(a.color[0] > a.color[2], 'a cool star is red');
  assert.ok(b.color[2] / b.color[0] > a.color[2] / a.color[0], 'and the star is whiter than it');
});

test('its fields survive the sanitizer and the way from a giant to a moon and back', () => {
  const o = { star2: { visible: true, offsetAz: 76, offsetEl: -9, angularRadius: 0.0034, temperature: 3400, intensity: 0.8 } };
  assert.deepEqual(plain(WS.controls.sanitize(plain(o))), o);
  const p = S.preset('ringed-colossus', 2), giantSpec = WS.gen.createSpec(p.type, p.seed, WS.gen.deepMerge(p.overrides, { star2: { visible: true, offsetAz: 76, offsetEl: -9, angularRadius: 0.0034, temperature: 3400, intensity: 0.8 } }));
  assert.equal(giantSpec.star2.visible, true);
  const list = giantSpec.gas.moons.list, to = S.visit({ type: p.type, seed: p.seed, overrides: p.overrides }, list, 0, giantSpec);
  assert.deepEqual(plain(to.overrides.star2), plain(giantSpec.star2), 'the moon has the same companion');
  const moon = WS.gen.createSpec(to.type, to.seed, plain(WS.controls.sanitize(plain(to.overrides))));
  assert.equal(moon.star2.visible, true);
  const back = S.leave(moon, { type: to.type, seed: to.seed, overrides: plain(WS.controls.sanitize(plain(to.overrides))) });
  const again = WS.gen.createSpec(back.type, back.seed, back.overrides);
  assert.deepEqual(plain(again.star2), plain(giantSpec.star2), 'and the giant comes back with it');
  assert.equal(JSON.stringify(back.overrides.star2) === JSON.stringify(p.overrides.star2), true, 'untouched: the giant that was left');
});

test('the cinema\'s model knows where the companion is, and follows the star it is shown with', () => {
  const p = S.preset('ringed-colossus', 1), spec = WS.gen.createSpec(p.type, p.seed, WS.gen.deepMerge(p.overrides, { star2: { visible: true, offsetAz: 76, offsetEl: -9, angularRadius: 0.0034, temperature: 3400, intensity: 0.8 } }));
  const m = WS.cinema.systemModel(spec, { sun: { az: 20, el: 8 } });
  const want = R.companionDirection(spec, { sunAzimuth: 20, sunElevation: 8 });
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(m.sun2Dir[i] - want[i]) < 1e-12);
  assert.equal(WS.cinema.systemModel(WS.gen.createSpec('gas-giant', 3), {}).sun2Dir, null);
});
