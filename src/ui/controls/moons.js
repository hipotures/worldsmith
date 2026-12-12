// Giants, moons and the sizes of worlds in the Tune panel (docs/CONTROLS.md; the model is src/gen/system.js).
//
//   every rocky and gas world   the group "Size" (id `size`): the radius in km on a slider that feels like a ratio, with Earth or Jupiter
//                               radii beside it, and a select of named size classes (Mars-sized ... Mega-Earth, Neptune-sized ... Huge giant)
//   rocky worlds                "Rings and moons" gains a block "Moons of this world": a card for each of the (up to four) moons the
//                               world has of its own (spec.moons): type, size in km with Earth and Moon radii, distance, start, speed
//   rocky worlds                the group "Giant in the sky" (id `system`): put a gas or ice giant in the sky, place the world on its
//                               orbit, and look at the giant (its size in the sky, its phase, its light, its shadow); "Start from a system"
//   gas giants                  the group "Moons": a plain list of the moons (a click on a row, or on the moon in the picture, goes to it: its own panel edits it;
//                               each row can be drawn as a real world, hidden or removed), add, scale them all, generate a whole system,
//                               and the system's clock, light and eclipses; the group "Minor moons": the swarm of small ones a big giant has
//
//   WS.controls.moonLogic   list logic with no DOM (add, remove, convert, caps, orbits, sizes, defaults), run by test/system-ui.test.mjs
//   WS.controls.moonList / ownMoons / sizeClasses / systemStarter   the widgets the panel builds with `ui` (CT.plateStudio is the pattern)
//
// Units, as in the model: orbits in giant radii, sizes of moons in km, angles in radians (the panel shows degrees through `scale`), time in
// animation seconds.  A world's own moons are the renderer's: radius and distance in planet radii, angles in degrees, speed in rad/s.
// Everything a control writes is plain JSON and passes WS.controls.sanitize.  The limits of the model are read from WS.gen.system when a
// control is built, never copied here.
(function () {
  'use strict';
  const WS = window.WS;
  const CT = WS.controls;
  const S = WS.gen.system;
  const { v3, m3 } = WS.core.math;
  const LIM = S.LIMITS;
  const DEG = Math.PI / 180, TO_DEG = 180 / Math.PI;

  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round = (v, p = 0) => { const k = Math.pow(10, p); return Math.round(v * k) / k; };
  const isPlain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  const wrapDeg = (rad) => (((rad * TO_DEG) % 360) + 360) % 360;
  const withCommas = (n) => Math.round(n).toLocaleString('en-US');
  const earths = (km) => (km / S.R_EARTH).toFixed(2);
  const kmText = (km) => `${withCommas(km)} km · ${earths(km)} R⊕`;
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  const BODY_NAMES = { rock: 'Rocky body', ice: 'Icy body', sulfur: 'Sulfur body', dark: 'Dark body', rust: 'Rust body', tholin: 'Tholin body' };
  const AIR_NAMES = { auto: 'Automatic', none: 'None', thin: 'Thin', standard: 'Standard', dense: 'Dense' };
  /** orbit positions the moon view offers as buttons: degrees from the star's side (0 full giant, 180 new giant) */
  const POSITIONS = [['Full', 0], ['Gibbous', 55], ['Half', 90], ['Crescent', 140], ['Eclipse', 180]];

  // ================================================================================================================ the logic
  const giantKm = (spec) => clamp(num(spec?.physical?.radiusKm, 70000), LIM.giantKm[0], LIM.giantKm[1]);
  const ringOuter = (spec) => (spec?.gas?.rings?.enabled ? num(spec.gas.rings.outer, 0) : 0);
  /** a giant's spec as the generator wants it */
  const giantOf = (spec) => ({ typeId: spec?.typeId, radiusKm: giantKm(spec), ringOuter: ringOuter(spec) });
  const listOf = (spec) => (Array.isArray(spec?.gas?.moons?.list) ? spec.gas.moons.list : []);
  /** a moon is never more than a share of its giant, and never beyond the model's own size limit */
  const maxSizeKm = (km) => Math.min(LIM.moonKm[1], num(LIM.moonShare, 1) * km);
  const swarmOf = (spec) => S.normalizeSwarm(spec?.gas?.moons?.swarm);
  const rollOf = (spec) => Math.max(0, Math.round(num(spec?.gas?.moons?.generator?.roll, 0)));
  /** a random stream for one action: the giant's own seed, what the action is, and how many have been rolled before (kept in the spec) */
  const rngFor = (spec, what) => WS.core.rng.create(`${num(spec?.noiseSeed, 0)}|moons|${what}|${rollOf(spec)}`);
  /** the entry that records an action, so the next one rolls differently; `extra` is anything else worth remembering (the mode) */
  const bumpRoll = (spec, extra) => ['gas.moons.generator', { ...(isPlain(spec?.gas?.moons?.generator) ? spec.gas.moons.generator : {}), ...extra, roll: rollOf(spec) + 1 }];

  function counts(list) {
    let worlds = 0;
    for (const m of list) if (isPlain(m) && m.kind === 'world') worlds++;
    return { cards: list.length, worlds, bodies: list.length - worlds };
  }
  /** the moons of a giant: the listed ones, the minor moons, and all of them */
  function totals(spec) {
    const c = counts(listOf(spec)), swarm = swarmOf(spec).count;
    return { ...c, swarm, total: c.cards + swarm };
  }

  /** may another moon of this kind be added?  The reason is a sentence for the viewer when not */
  function canAdd(list, kind) {
    if (list.length >= LIM.moons) return { ok: false, reason: `All ${LIM.moons} moon places are in use. The minor moons are separate.` };
    if (kind === 'world' && counts(list).worlds >= LIM.worlds) return { ok: false, reason: `At most ${LIM.worlds} of the moons can be worlds.` };
    return { ok: true, reason: '' };
  }

  /** the types of world a moon can be, by kind (the ones the generator draws from): [[kind, [type ids]]], in the order of the kinds */
  const worldKinds = () => S.KINDS.map((k) => [k, k.types.filter((id) => { const t = WS.gen.type(id); return t && !t.hidden; })]).filter(([, ids]) => ids.length);
  const worldTypes = () => worldKinds().flatMap(([, ids]) => ids);

  const SPACING = 1.3;   // a new moon sits this many times farther out than the last one: the middle of the generator's spacing
  /** the next free orbit slot (giant radii): outside the last moon and the rings, above the limit inside which a moon is torn apart */
  function nextOrbit(list, giant = {}) {
    const floor = Math.max(LIM.orbit[0] + 0.2, giant.ringOuter ? giant.ringOuter + 0.3 : 0);
    const top = LIM.orbit[1];
    const orbits = list.filter(isPlain).map((m) => num(m.orbit, 0)).filter((a) => a > floor).sort((a, b) => a - b);
    const outside = orbits.length ? orbits[orbits.length - 1] * SPACING : Math.max(floor, 3.2);
    if (outside <= top) return round(outside, 3);
    // the outside is full: use the widest gap between neighbours (by ratio), if a moon fits in it
    const chain = [floor, ...orbits, top];
    let best = -1, ratio = 1.12;
    for (let i = 0; i + 1 < chain.length; i++) if (chain[i + 1] / chain[i] >= ratio) { ratio = chain[i + 1] / chain[i]; best = i; }
    return best < 0 ? null : round(Math.sqrt(chain[best] * chain[best + 1]), 3);
  }

  /** any record as a v2 record, normalized.  A legacy body (what the presets write) becomes a v2 body with its own size. */
  function toV2(rec, km = 70000) {
    if (!isPlain(rec)) return S.normalizeMoon({ v: 2, kind: 'body', sizeKm: 1000, orbit: 4 }, km);
    if (S.isV2(rec)) return S.normalizeMoon(rec, km);
    return S.normalizeMoon({ ...rec, v: 2, kind: 'body', sizeKm: S.kmOf(rec, km) }, km);
  }
  const replaceAt = (list, i, rec) => { const out = list.slice(); out[i] = rec; return out; };

  /**
   * one more moon, made by the generator for this giant and put on the next free orbit.  `rng` is a stream (WS.core.rng.create); `typeId`: the type of world to add
   * (a viewer chooses it; one that is not a world type is left to the generator, which picks by the heat of the giant)
   */
  function add(spec, kind, rng, typeId = null) {
    const list = listOf(spec).slice(), ok = canAdd(list, kind);
    if (!ok.ok) return { error: ok.reason };
    const giant = giantOf(spec), orbit = nextOrbit(list, giant);
    if (orbit === null) return { error: 'There is no room left between the orbits.' };
    const made = S.generate(giant, rng, { mode: 'auto', count: 1, worlds: kind === 'world' ? 1 : 0, minOrbit: orbit, typeId: kind === 'world' && worldTypes().includes(typeId) ? typeId : undefined })[0];
    const rec = S.normalizeMoon({ ...made, orbit }, giant.radiusKm);
    list.push(rec);
    return { list, index: list.length - 1, record: rec };
  }
  const remove = (list, index) => list.filter((_, i) => i !== index);

  /** change fields of one moon.  `patch.world` merges into the world; a legacy record is converted first, other records stay as they are */
  function change(list, index, patch, km = 70000) {
    const rec = toV2(list[index], km), next = { ...rec, ...patch };
    if (rec.world || patch.world) next.world = { ...(rec.world || {}), ...(patch.world || {}) };
    return replaceAt(list, index, S.normalizeMoon(next, km));
  }
  /** the kind of moon whose airless ball a body type is (rock: airless, ice: frozen, ...) */
  const kindForBody = (type) => S.KINDS.find((k) => k.body === type) || S.kindById('airless');
  /** the body type a world of this type has when it is drawn as a ball */
  const bodyForType = (typeId) => S.kindById(S.kindOf(typeId))?.body || 'rock';
  /** turn a body into a world or back.  The cap is the model's: LIM.worlds of the moons can be worlds. */
  function setKind(list, index, kind, km = 70000) {
    const rec = toV2(list[index], km);
    if (rec.kind === kind) return { list: list.slice() };
    if (kind === 'world') {
      if (counts(list).worlds >= LIM.worlds) return { error: `At most ${LIM.worlds} of the moons can be worlds.` };
      const types = kindForBody(rec.type).types;
      const world = { typeId: types[(rec.seed - 1) % types.length], seed: rec.seed, overrides: {} };
      return { list: replaceAt(list, index, S.normalizeMoon({ ...rec, kind: 'world', world }, km)) };
    }
    const body = { ...rec, kind: 'body' };
    delete body.world;
    return { list: replaceAt(list, index, S.normalizeMoon(body, km)) };
  }
  /** a body's surface: the type, with the colours and the crater strength that belong to it */
  function setBodyType(list, index, type, km = 70000) {
    const t = S.BODY_TYPES[type];
    if (!t) return list.slice();
    const hex = WS.core.color.hex;
    return change(list, index, { type, color: hex(t[0]), color2: hex(t[1]), craters: t[2] }, km);
  }
  /** a world's type (and the ball it is drawn as when it is far) */
  const setWorldType = (list, index, typeId, km = 70000) => change(list, index, { type: bodyForType(typeId), world: { typeId } }, km);

  /** which moons are drawn as spheres: the largest LIM.featured of the visible ones (the rest, and the swarm, are points of light) */
  function featured(list, km = 70000) {
    const rows = list.map((m, i) => ({ i, km: isPlain(m) ? S.kmOf(m, km) : 0, hidden: !isPlain(m) || m.visible === false }));
    return new Set(rows.filter((r) => !r.hidden).sort((a, b) => b.km - a.km || a.i - b.i).slice(0, LIM.featured).map((r) => r.i));
  }

  /** a whole system for a giant: the listed moons (the generator) and the minor moons (the swarm), sized by how big the giant is */
  function generateSystem(spec, mode, rng) {
    const giant = giantOf(spec), n = S.moonCounts(giant.radiusKm);
    const showcase = mode === 'showcase';
    const count = showcase ? clamp(n.featured, 3, 5) : n.featured;
    const worlds = showcase ? 1 : count >= 5 ? 2 : 1;
    return {
      list: S.generate(giant, rng.fork('moons'), { mode: showcase ? 'showcase' : 'auto', count, worlds }),
      swarm: S.generateSwarm(giant, rng.fork('swarm'), { count: n.swarm }),
    };
  }

  // What a world card needs to show: the cloud cover and the sea level the world has of its own (cached; making a world is not free).
  const baseCache = new Map();
  function worldBase(rec) {
    const w = rec.world, key = `${w.typeId}|${w.seed}|${w.look || ''}|${JSON.stringify(w.overrides)}`;
    let hit = baseCache.get(key);
    if (!hit) {
      const own = WS.gen.deepMerge(S.expand(w.overrides), w.look ? { look: w.look } : {});
      const spec = WS.gen.createSpec(w.typeId, w.seed, own);
      hit = { clouds: spec.clouds ? clamp(num(spec.clouds.coverage, 0), 0, 1) : null, sea: spec.ocean?.enabled ? clamp(num(spec.ocean.coverage, 0), 0, 1) : null };
      if (baseCache.size > 12) baseCache.delete(baseCache.keys().next().value);
      baseCache.set(key, hit);
    }
    return hit;
  }

  // ---- the moon view: where the giant is, from this world
  /** the giant's equator, its info and the moon (with its orbit position applied) at this star */
  function systemFrame(spec, sun) {
    const sys = spec.system, info = S.giantInfo(sys.giant), eq = S.equatorOf(info.spec.display, info.spec.gas, sun);
    return { info, eq, moon: S.resolveMoon(sys, eq, sun) };
  }
  const starDirection = (spec) => v3.fromAzEl(num(spec?.star?.azimuth, 48) * DEG, num(spec?.star?.elevation, 12) * DEG);
  const hasGiant = (spec) => !!spec?.system?.giant?.enabled && isPlain(spec.system.moon);
  /** the next time (animation seconds, after `time`) the giant hides the star from this world, or null within an orbit and a bit */
  function nextEclipse(spec, time, sun = starDirection(spec)) {
    if (!hasGiant(spec) || !(num(spec.system.clock, 1) > 0)) return null;
    const { eq, moon } = systemFrame(spec, sun);
    return S.nextEvent(moon, eq, sun, Math.max(0, time), 'eclipse', num(spec.system.clock, 1));
  }
  /** the camera (yaw, pitch) that puts the giant beside this world, the way the world opens: from the orbit as it is at `time` */
  function framing(spec, time, sun = starDirection(spec), aspect = 1.6, distance = num(spec?.camera?.distance, 5)) {
    if (!hasGiant(spec)) return null;
    const { info, eq, moon } = systemFrame(spec, sun);
    const P = m3.apply(eq, S.orbitPosition(moon, Math.max(0, time), num(spec.system.clock, 1)));
    const sky = S.giantSky(P, sun, info.tint);
    return S.frameMoonView(sky.toGiant, sky.theta, sun, { fov: num(spec.camera?.fov, 40), distance, aspect });
  }
  /** the width of the giant in this world's sky, degrees */
  const skyWidth = (orbit) => S.giantWidthDeg(orbit);

  /** every moon of the list, scaled in size.  A legacy record is converted (it was edited); the model's limits hold: the moon range and half the giant. */
  function scaleAll(list, factor, km = 70000) {
    return list.map((m) => { const r = toV2(m, km); return S.normalizeMoon({ ...r, sizeKm: r.sizeKm * factor }, km); });
  }

  // ---- the size of a world: the range it is offered in, and the named class a size falls in
  const R_JUPITER = 69911, R_MOON = 1737.4;
  const worldRange = (family) => S.WORLD_KM[family] || S.WORLD_KM.terrestrial;
  /** the class a size matches (within 1%: exact) or, failing that, the nearest one by ratio; null for a family with no classes */
  function sizeClass(family, km) {
    let best = null;
    for (const [name, size] of S.SIZE_CLASSES[family] || []) {
      const off = Math.abs(Math.log(Math.max(km, 1) / size));
      if (!best || off < best.off) best = { name, km: size, off };
    }
    return best && { name: best.name, km: best.km, exact: Math.abs(best.km - km) / best.km < 0.01 };
  }
  /** a world's size as the panel says it: km, and Earth radii (rocky) or Jupiter radii (giants) beside it */
  const worldText = (family, km) => (family === 'gas' ? `${withCommas(km)} km · ${(km / R_JUPITER).toFixed(2)} RJ` : kmText(km));

  // ---- a terrestrial world's own moons (spec.moons, up to four, drawn by render/terrestrial/moons.js): radius in planet radii, distance
  //      in planet radii from the centre, where the moon starts (azimuth and elevation in degrees in the opening view), speed in rad/s
  const OWN = { max: 4, radius: [0.01, 2], distance: [1.4, 40], speed: [0, 0.1], azimuth: [-180, 180], elevation: [-80, 80] };
  const OWN_NAMES = { rocky: 'Rocky', regolith: 'Regolith', icy: 'Icy', rust: 'Rust', dark: 'Dark', sulfur: 'Sulfur', lava: 'Lava' };
  const ownTypes = () => Object.keys(WS.render?.terrestrial?.MOON_TYPES || {});
  const ownListOf = (spec) => (Array.isArray(spec?.moons) ? spec.moons : []);
  const planetKm = (spec) => clamp(num(spec?.physical?.radiusKm, 6371), S.WORLD_KM.terrestrial[0], S.WORLD_KM.terrestrial[1]);
  const ownRadius = (m) => clamp(num(m?.radius, 0.15), OWN.radius[0], OWN.radius[1]);
  const ownKm = (m, pk) => ownRadius(m) * pk;
  /** the nearest a moon may sit: the renderer keeps it clear of the planet's surface */
  const ownFloor = (m) => OWN.distance[0] + ownRadius(m);
  const ownDistance = (m) => Math.max(num(m?.distance, 4), ownFloor(m));
  const ownText = (km) => `${withCommas(km)} km · ${earths(km)} R⊕ · ${(km / R_MOON).toFixed(2)}× Moon`;
  /** how long one orbit takes at this speed (rad/s), as a short phrase */
  function periodText(speed) {
    const v = Math.abs(num(speed, 0));
    if (v < 1e-6) return 'still';
    const s = (2 * Math.PI) / v;
    return s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${(s / 60).toFixed(1)} min` : `${(s / 3600).toFixed(1)} h`;
  }
  function canAddOwn(list) {
    return list.length >= OWN.max ? { ok: false, reason: `A world can have at most ${OWN.max} moons.` } : { ok: true, reason: '' };
  }
  const ICE_WORLDS = ['ice', 'frozen', 'snow', 'glacial', 'arctic'], HOT_WORLDS = ['lava', 'molten', 'sulfuric', 'geothermal'], DRY_WORLDS = ['desert', 'dune', 'badlands', 'arid'];
  /** one more moon for a world, made the way the generator makes them: a small to middling moon on the next free distance, beside and a little behind the planet */
  function makeOwnMoon(spec, rng, list = ownListOf(spec)) {
    const id = spec?.baseType || spec?.typeId, types = WS.render.terrestrial.MOON_TYPES, hex = WS.core.color.hex;
    const kinds = ICE_WORLDS.includes(id) ? [['icy', 3], ['rocky', 1], ['regolith', 1]]
      : HOT_WORLDS.includes(id) ? [['sulfur', 2], ['lava', 1], ['rocky', 2]]
        : DRY_WORLDS.includes(id) ? [['rust', 2], ['rocky', 3], ['regolith', 1]]
          : [['rocky', 5], ['regolith', 2], ['icy', 2], ['rust', 1], ['dark', 1]];
    const type = rng.weighted(kinds), base = types[type];
    const jitter = (c, k) => c.map((x) => clamp(x * (1 + rng.range(-k, k)), 0, 1));
    const far = list.length ? Math.max(...list.map(ownDistance)) : 0;
    const distance = round(list.length ? Math.min(OWN.distance[1], Math.max(far + rng.range(1, 2.2), rng.range(3.6, 8))) : rng.range(3.6, 5.6), 3);
    return {
      radius: round(rng.range(0.05, 0.27), 3), distance,
      azimuth: round((list.length % 2 ? -1 : 1) * rng.range(134, 152), 1), elevation: round((rng.chance(0.5) ? 1 : -1) * rng.range(7, 18), 1),
      speed: round(0.014 * Math.pow(4 / distance, 1.5), 5),
      type, color: jitter(hex(base.color), 0.12), color2: jitter(hex(base.color2), 0.12),
      craters: round(base.craters * rng.range(0.8, 1.2), 3), maria: round(base.maria * rng.range(0.6, 1.3), 3),
      relief: base.relief, lineae: base.lineae, glow: base.glow, seed: rng.int(1, 999999),
    };
  }
  /** a random stream for an action on a world's own moons: the planet's seed, the action, and how many moons there are now */
  const ownRng = (spec, what) => WS.core.rng.create(`${num(spec?.noiseSeed, 0)}|ownmoons|${what}|${ownListOf(spec).length}|${ownListOf(spec).map((m) => num(m?.seed, 0)).join(',')}`);
  function ownAdd(spec, rng) {
    const list = ownListOf(spec).slice(), ok = canAddOwn(list);
    if (!ok.ok) return { error: ok.reason };
    const rec = makeOwnMoon(spec, rng, list);
    list.push(rec);
    return { list, index: list.length - 1, record: rec };
  }
  /** change fields of one moon.  The other fields stay as they are; what is changed is held to what the renderer draws */
  function ownChange(list, index, patch) {
    const rec = { ...(isPlain(list[index]) ? list[index] : {}), ...patch };
    if ('radius' in patch) rec.radius = round(ownRadius(rec), 4);
    if ('radius' in patch || 'distance' in patch) rec.distance = round(Math.max(ownDistance(rec), ownFloor(rec)), 3);
    if ('azimuth' in patch) rec.azimuth = round((((num(rec.azimuth, 140) + 180) % 360) + 360) % 360 - 180, 1);
    if ('elevation' in patch) rec.elevation = round(clamp(num(rec.elevation, 12), -89, 89), 1);
    if ('speed' in patch) rec.speed = clamp(num(rec.speed, 0.014), -0.5, 0.5);
    if ('seed' in patch) rec.seed = Math.max(1, Math.round(num(rec.seed, 1)));
    return replaceAt(list, index, rec);
  }
  /** a moon's type, with the colours, craters and the rest that belong to it */
  function ownSetType(list, index, type) {
    const t = WS.render.terrestrial.MOON_TYPES[type];
    if (!t) return list.slice();
    const hex = WS.core.color.hex;
    return ownChange(list, index, { type, color: hex(t.color), color2: hex(t.color2), craters: t.craters, maria: t.maria, relief: t.relief, lineae: t.lineae, glow: t.glow });
  }

  /** what a moon's card calls it: its own name, else what it is (the type of its world, or the kind of body) */
  const cardTitle = (rec) => rec.name || (rec.kind === 'world' && rec.world ? WS.gen.type(rec.world.typeId)?.name || rec.world.typeId : BODY_NAMES[rec.type] || rec.type);
  /** what the card of a world's own moon calls it */
  const ownTitle = (rec) => `${OWN_NAMES[rec && OWN_NAMES[rec.type] ? rec.type : 'rocky']} moon`;

  CT.moonLogic = {
    LIMITS: LIM, POSITIONS, BODY_NAMES, AIR_NAMES, OWN, OWN_NAMES, R_JUPITER, R_MOON, cardTitle, ownTitle,
    giantKm, giantOf, listOf, maxSizeKm, swarmOf, rollOf, rngFor, bumpRoll, counts, totals, canAdd, nextOrbit,
    worldKinds, worldTypes, toV2, add, remove, change, setKind, setBodyType, setWorldType, kindForBody, bodyForType, featured, generateSystem, worldBase, scaleAll,
    systemFrame, nextEclipse, framing, skyWidth, kmText, earths,
    worldRange, sizeClass, worldText,
    ownTypes, ownListOf, planetKm, ownRadius, ownKm, ownFloor, ownDistance, ownText, periodText, canAddOwn, makeOwnMoon, ownRng, ownAdd, ownChange, ownSetType,
  };
  const L = CT.moonLogic;

  // ======================================================================================================= schema: moon view
  CT.GROUPS.system = ['Giant in the sky', 71];
  const giantOn = (s) => !!s.system?.giant?.enabled;
  const gasTypes = () => WS.gen.visibleTypes().filter((t) => t.family === 'gas').map((t) => [t.id, t.name]);

  CT.register('terrestrial', () => {
    const r = (path, label, min, max, step, hint, extra) => Object.assign({ path, label, min, max, step, hint, cost: 'live', random: false, when: giantOn }, extra);
    const t = (path, label, hint, extra) => Object.assign({ path, label, type: 'toggle', hint, cost: 'live', random: false, when: giantOn }, extra);
    const controls = [
      t('system.giant.enabled', 'Show a giant', 'Puts a gas or ice giant in the sky: this world becomes one of its moons.', { def: false, cost: 'rebuild', when: undefined }),
      { path: 'system.giant.typeId', label: 'Giant', type: 'select', options: gasTypes(), hint: 'The kind of giant that fills the sky.', cost: 'rebuild', random: false, when: giantOn },
      { path: 'system.giant.seed', label: 'Giant seed', type: 'seed', min: 1, max: 999999, hint: 'Rolls another giant of the same kind.', cost: 'rebuild', random: false, when: giantOn },
    ];
    controls.push(
      r('system.moon.orbit', 'Orbit distance', LIM.orbit[0], LIM.orbit[1], 0.1, 'Distance from the giant\'s centre in giant radii: the nearer, the larger it looms. The width shown is the giant\'s, seen from here.',
        { def: 4, curve: 'log', format: (v) => `${v.toFixed(v < 10 ? 1 : 0)} R · ${Math.round(skyWidth(v))}° wide`, random: [3.2, 14] }),
      r('system.position', 'Orbit position', 0, 360, 1, 'Where the moon is on its orbit, from the star\'s side: 0° a full giant, 90° half, 180° a new giant (and an eclipse when the orbit lines up).',
        { def: 55, format: 'deg', random: [0, 360] }),
      { type: 'action', label: 'Orbit position presets', when: giantOn, buttons: POSITIONS.map(([label, deg]) => ({ label, hint: `Orbit position ${deg}°`, run: (app) => app.patch('system.position', deg) })) },
      r('system.moon.ecc', 'Eccentricity', LIM.ecc[0], LIM.ecc[1], 0.01, 'How stretched the orbit is: the giant grows and shrinks in the sky.', { def: 0, random: [0, 0.12] }),
      r('system.moon.incl', 'Inclination', LIM.incl[0], LIM.incl[1], DEG, 'Tilt of the orbit against the giant\'s equator.', { def: 0, scale: TO_DEG, format: 'deg', random: [-8 * DEG, 8 * DEG] }),
      t('system.moon.retro', 'Retrograde orbit', 'Orbits against the way the giant turns.', { def: false }),
      t('system.moon.lock', 'Locked to the giant', 'Tidal lock: one face always looks at the giant, which then hangs in one place in its sky.', { def: true }),
      r('system.moon.spinHours', 'Day length', LIM.spinHours[0], LIM.spinHours[1], 1, 'Hours for one turn of this world, when it is not locked to the giant.',
        { def: 36, format: (v) => `${Math.round(v)} h`, when: (s) => giantOn(s) && s.system.moon?.lock === false }),
      r('system.moon.tilt', 'Axial tilt', LIM.tilt[0], LIM.tilt[1], DEG, 'Tilt of the spin axis against the orbit.', { def: 0, scale: TO_DEG, format: 'deg', random: [0, 25 * DEG] }),
      r('system.shine', 'Giantshine', LIM.shine[0], LIM.shine[1], 0.05, 'How strongly the light the giant reflects falls on this world.', { def: 1, format: 'x' }),
      r('system.clock', 'Orbit clock', LIM.clock[0], LIM.clock[1], 0.05, 'How fast the orbit runs against the world\'s own time: 1 is the natural pace.',
        { def: 1, curve: 'cbrt', format: (v) => (v >= 10 ? `${Math.round(v)}×` : `${v.toFixed(2)}×`) }),
      t('system.eclipses', 'Eclipses', 'The giant can hide the star from this world, and the star\'s light reddens at the giant\'s edge.', { def: true }),
      t('system.showSiblings', 'Other moons in the sky', 'Draws the giant\'s other moons beside it.', { def: true }),
      {
        type: 'action', label: 'Giant tools', when: giantOn,
        buttons: [
          { label: 'Next eclipse', hint: 'Sets the clock to the moment the giant next covers the star.', run: (app, ui) => nextEclipseAction(app, ui) },
          { label: 'Reframe camera', hint: 'Puts the camera where the giant stands beside this world, as the world opens.', run: (app, ui) => reframeAction(app, ui) },
        ],
      },
    );
    return [{ id: 'system', title: 'Giant in the sky', order: 71, widget: (ui) => CT.systemStarter(ui), controls }];
  });

  // ======================================================================================================== schema: a companion sun
  // A second star in the sky (spec.star2, drawn by render/sky.js): a distant partner of the star, with its own disc and corona and no light of its own.
  // Its place is measured from the star, so a star that is moved takes it along.
  CT.GROUPS.star2 = ['Companion sun', 68];
  CT.register(['gas', 'terrestrial'], () => {
    const on = (s) => s.star2?.visible === true;
    const r = (path, label, min, max, step, hint, extra) => Object.assign({ path, label, min, max, step, hint, cost: 'live', random: false, when: on }, extra);
    return [{
      id: 'star2', title: 'Companion sun', order: 68,
      controls: [
        { path: 'star2.visible', label: 'Companion sun', type: 'toggle', def: false, cost: 'live', random: false, hint: 'A second star in the sky, a distant partner of the first: its own disc and corona. It gives no light of its own and casts no shadows.' },
        r('star2.offsetAz', 'Distance from the star', -180, 180, 1, 'How far round the sky it stands from the star, in degrees of azimuth.', { def: 70, format: 'deg' }),
        r('star2.offsetEl', 'Height against the star', -45, 45, 1, 'How much higher (or lower) than the star it stands, in degrees.', { def: -6, format: 'deg' }),
        r('star2.angularRadius', 'Size', 0.001, 0.02, 0.0002, 'The radius of its disc as seen from here, in radians (the star is 0.0047).', { def: 0.0036, curve: 'log', format: (v) => `${(v / 0.0047).toFixed(2)}× the star` }),
        r('star2.temperature', 'Temperature', 2400, 9000, 50, 'Its colour as a temperature in kelvin: red dwarfs are cool, white and blue stars hot.', { def: 3300, format: (v) => `${Math.round(v)} K` }),
        r('star2.intensity', 'Brightness', 0, 2, 0.02, 'How bright its disc and corona are.', { def: 0.6, format: 'x' }),
      ],
    }];
  });

  // ======================================================================================================== schema: size of a world
  // Every terrestrial and gas world has a size (physical.radiusKm): live, no re-bake.  Its picture is always radius 1; the size says how large
  // it is beside its giant and its moons, and gives the data tab its mass and gravity.  In the moon view the same control sizes the moon.
  CT.GROUPS.size = ['Size', 12];
  CT.register(['terrestrial', 'gas'], ({ spec }) => {
    const family = spec.family, [lo, hi] = L.worldRange(family), gas = family === 'gas';
    return [{
      id: 'size', title: 'Size', order: 12, widget: (ui) => CT.sizeClasses(ui),
      controls: [{
        path: 'physical.radiusKm', label: 'Radius', min: lo, max: hi, step: gas ? 100 : 10, def: gas ? 69900 : 6371, curve: 'log', cost: 'live', random: false,
        format: (v) => L.worldText(family, v),
        hint: gas ? 'Radius of the giant in km (RJ is Jupiter\'s radius, 69,911 km). Its moons keep their sizes in km and their orbits in giant radii, so a larger giant has larger orbits.' : 'Radius of this world in km. It sets how large it is beside a giant and its own moons, and the mass and gravity on the Data tab.',
      }],
    }];
  });
  // a world's own moons sit in "Rings and moons", after its rings and the switch that shows them
  CT.register('terrestrial', () => [{ id: 'rings', widget: (ui) => CT.ownMoons(ui), widgetEnd: true, controls: [] }]);

  function nextEclipseAction(app, ui) {
    const spec = app.spec, ev = L.nextEclipse(spec, app.engine.time, app.engine.sunDirection(spec));
    if (!ev) {
      const stopped = !(num(spec?.system?.clock, 1) > 0);
      ui?.toast?.({ title: 'No eclipse coming', message: stopped ? 'The orbit clock is stopped.' : 'The star stays too far from this orbit\'s plane. Lower the star, or bring the moon closer.', timeout: 4200, key: 'moon-eclipse' });
      return false;
    }
    app.setTime(ev.t);
    ui?.toast?.({ kind: 'ok', title: 'The giant meets the star', message: 'The clock stands at the start of an eclipse. Reframe camera brings the giant back into view.', timeout: 4200, key: 'moon-eclipse' });
    return true;
  }
  function reframeAction(app, ui) {
    const spec = app.spec, e = app.engine, size = e.targets;
    const view = L.framing(spec, e.time, e.sunDirection(spec), size ? size.width / size.height : 1.6, e.camera.state.distance);
    if (!view) { ui?.toast?.({ title: 'There is no giant to frame', timeout: 2600, key: 'moon-frame' }); return false; }
    e.camera.place({ yaw: view.yaw, pitch: view.pitch });
    e.invalidate();
    return true;
  }

  // ========================================================================================================== schema: giants
  CT.register('gas', () => {
    const sw = S.normalizeSwarm({});     // the swarm's own defaults: a control with no value yet shows what the renderer will use
    const swarmOn = (s) => num(s.gas?.moons?.swarm?.count, 0) > 0;
    const s = (key, label, min, max, step, hint, extra) => Object.assign({ path: `gas.moons.swarm.${key}`, label, min, max, step, hint, cost: 'live', def: sw[key], when: swarmOn }, extra);
    const R = (v) => `${v.toFixed(v < 10 ? 1 : 0)} R`;
    const km = (v) => `${withCommas(v)} km`;
    return [
      // the moons moved out of "Rings and moons" into groups of their own
      { id: 'gas-rings', title: 'Rings', order: 70, controls: [] },
      {
        id: 'gas-moons', title: 'Moons', order: 71, widget: (ui) => CT.moonList(ui),
        controls: [
          { path: 'gas.moons.visible', label: 'Show the moons', type: 'toggle', def: true, cost: 'live', random: false, hint: 'Draws the orbiting moons and their shadows.' },
          { path: 'gas.moons.clock', label: 'Orbit clock', min: LIM.clock[0], max: LIM.clock[1], step: 0.05, def: 1, curve: 'cbrt', cost: 'live', random: false,
            format: (v) => (v >= 10 ? `${Math.round(v)}×` : `${v.toFixed(2)}×`), hint: 'How fast the moons run along their orbits: 1 is the natural pace.' },
          { path: 'gas.moons.shine', label: 'Giantshine', min: LIM.shine[0], max: LIM.shine[1], step: 0.05, def: 1, format: 'x', cost: 'live', random: false, hint: 'How strongly the light the giant reflects falls on its moons.' },
          { path: 'gas.moons.eclipses', label: 'Eclipses', type: 'toggle', def: true, cost: 'live', random: false, hint: 'Moons darken in the giant\'s shadow and throw theirs on it.' },
        ],
      },
      {
        id: 'gas-swarm', title: 'Minor moons', order: 71.5,
        actions: [{ label: 'Re-roll the minor moons', hint: 'A new swarm with the same numbers.', when: swarmOn, run: (app) => rerollSwarm(app) }],
        controls: [
          s('count', 'Minor moons', LIM.swarm.count[0], LIM.swarm.count[1], 1, 'How many small moons circle the giant, drawn as points of light. Large giants have the most.', { format: 'int', when: undefined, random: [0, 120] }),
          s('inner', 'Inner orbit', LIM.swarm.orbit[0], LIM.swarm.orbit[1], 0.1, 'Where the swarm begins, in giant radii.', { curve: 'log', format: R }),
          s('outer', 'Outer orbit', LIM.swarm.orbit[0], LIM.swarm.orbit[1], 0.1, 'Where the swarm ends. Never inside its inner edge.', { curve: 'log', format: R }),
          s('minKm', 'Smallest moon', LIM.swarm.km[0], LIM.swarm.km[1], 1, 'Radius of the smallest minor moon.', { curve: 'log', format: km, random: false }),
          s('maxKm', 'Largest minor moon', LIM.swarm.km[0], LIM.swarm.km[1], 1, 'Radius of the largest minor moon. Most are much smaller.', { curve: 'log', format: km, random: false }),
          s('ecc', 'Eccentricity', LIM.swarm.ecc[0], LIM.swarm.ecc[1], 0.01, 'How stretched the orbits are, at the far edge of the swarm.'),
          s('incl', 'Inclination', LIM.swarm.incl[0], LIM.swarm.incl[1], DEG, 'How far the orbits lean out of the giant\'s equator.', { scale: TO_DEG, format: 'deg' }),
          s('retro', 'Retrograde share', LIM.swarm.retro[0], LIM.swarm.retro[1], 0.01, 'The share of minor moons that circle against the giant\'s turning.', { format: 'pct' }),
          s('glow', 'Dot glow', LIM.swarm.glow[0], LIM.swarm.glow[1], 1, 'How much brighter than the truth the dots are drawn: such small moons reflect almost nothing, so they are lifted to be seen.',
            { curve: 'log', format: (v) => `${Math.round(v)}×`, random: false }),
        ],
      },
    ];
  });

  function rerollSwarm(app) {
    const spec = app.spec, rng = L.rngFor(spec, 'swarm');
    app.patchMany([['gas.moons.swarm.seed', rng.int(1, 999999)], L.bumpRoll(spec)]);
    return true;
  }

  // ============================================================================================================ the card widget
  const CSS = `
.ws-moons { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.ws-moons-summary { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font: 500 10.5px/1.4 var(--ws-mono); color: var(--ws-ink-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ws-moons-summary b { font-weight: 500; color: var(--ws-ink-2); }
.ws-moons-list { display: flex; flex-direction: column; gap: 6px; }
.ws-moons-empty { padding: 8px 2px; }
.ws-moon { border: 1px solid var(--ws-line); border-radius: 5px; background: rgba(8, 12, 21, 0.5); transition: border-color 0.14s, background-color 0.14s; }
.ws-moon[data-open="true"] { border-color: var(--ws-line-2); background: rgba(8, 12, 21, 0.72); }
.ws-moon-head { position: relative; }
.ws-moon-main { width: 100%; display: flex; align-items: flex-start; gap: 6px; padding: 6px 8px 7px 7px; text-align: left; border-radius: 5px; }
.ws-moon-main .ws-ico { flex: none; width: 12px; height: 12px; margin-top: 5px; color: var(--ws-ink-3); transition: transform 0.18s; }
.ws-moon[data-open="false"] .ws-moon-main .ws-ico { transform: rotate(-90deg); }
.ws-moon-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.ws-moon-line { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 22px; padding-right: 28px; }
.ws-moon[data-kind="world"] .ws-moon-line { padding-right: 70px; }
.ws-moon-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--ws-ink); }
.ws-moon[data-hidden="true"] .ws-moon-title, .ws-moon[data-hidden="true"] .ws-moon-sub { opacity: 0.5; }
.ws-moon-badge { flex: none; height: 15px; padding: 0 5px; border: 1px solid var(--ws-line-2); border-radius: 3px; font: 650 8.5px/13px var(--ws-font); letter-spacing: 0.12em; text-transform: uppercase; color: var(--ws-ink-3); }
.ws-moon[data-kind="world"] .ws-moon-badge { color: var(--ws-accent); border-color: var(--ws-accent-line); background: var(--ws-accent-wash); }
.ws-moon-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 500 10px/1.35 var(--ws-mono); color: var(--ws-ink-3); font-variant-numeric: tabular-nums; }
.ws-moon-actions { position: absolute; top: 6px; right: 6px; display: flex; gap: 2px; }
.ws-moon-actions .ws-btn { flex: none; height: 22px; padding: 0 7px; font-size: 9px; letter-spacing: 0.08em; }
.ws-moon-actions .ws-btn--icon { width: 22px; padding: 0; }
.ws-moon-actions .ws-btn--icon .ws-ico { width: 12px; height: 12px; }
.ws-moon-body { display: flex; flex-direction: column; gap: 8px; padding: 8px 10px 10px; border-top: 1px solid var(--ws-line); }
.ws-moon[data-open="false"] .ws-moon-body { display: none; }
.ws-moon-block { display: flex; align-items: center; gap: 8px; margin-top: 2px; }
.ws-moon-block .ws-kicker { font-size: 9px; letter-spacing: 0.16em; white-space: nowrap; }
.ws-moon-block i { flex: 1; height: 1px; background: var(--ws-line); }
.ws-moon-foot { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 2px; }
.ws-moon-foot .ws-btn { height: 25px; padding: 0 8px; font-size: 9.5px; }
.ws-moons--list .ws-moon-line, .ws-moons--list .ws-moon[data-kind="world"] .ws-moon-line { padding-right: 78px; }
.ws-moons--list .ws-moon-main { cursor: pointer; }
.ws-moons--list .ws-moon-main:hover .ws-moon-title { color: #fff; }
.ws-moons--list .ws-moon-actions .ws-btn--toggle[aria-pressed="false"] { opacity: 0.5; }
.ws-moons-tip { margin-top: -2px; font-size: 11px; line-height: 1.45; }
.ws-moons-add { display: flex; gap: 6px; }
.ws-moons-add .ws-btn { flex: 1 1 0; min-width: 0; height: 28px; padding: 0 6px; font-size: 9.5px; }
.ws-moons-add .ws-ico, .ws-moons-gen .ws-ico { width: 13px; height: 13px; }
.ws-moons-gen { display: flex; flex-direction: column; gap: 6px; padding-top: 7px; border-top: 1px solid var(--ws-line); }
.ws-moons-gen .ws-btn { width: 100%; height: 28px; font-size: 9.5px; }
.ws-moons-gen .ws-btn--quiet { height: 24px; }
.ws-moons-hint { margin-top: -2px; font-size: 11px; line-height: 1.45; }
.ws-moon-note { margin-top: -5px; font-size: 10.5px; line-height: 1.3; }
.ws-moon-dot { flex: none; width: 10px; height: 10px; margin: 0 2px 0 1px; border-radius: 50%; box-shadow: 0 0 0 1px var(--ws-line-2); }
.ws-start { gap: 5px; }
.ws-start .ws-select { flex: none; width: 100%; }
.ws-start-hint { font-size: 11px; line-height: 1.45; }
`;
  function injectCSS() {
    if (document.getElementById('ws-moons-styles')) return;
    const style = document.createElement('style');
    style.id = 'ws-moons-styles';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  /**
   * "Start from a system": the ready-made systems (WS.gen.system.PRESETS), each a world with a giant in its sky or a giant with its
   * moons.  Choosing one replaces the world on screen (WS.app.openSystem), as choosing a look does; the select then names the system
   * this world began as, and the line under it says what it is.  ui = { h, app, toast }
   */
  function starterRow(ui) {
    injectCSS();
    const { h, app } = ui;
    const sel = h('select', { 'aria-label': 'Start from a system' });
    const hint = h('p', { class: 'ws-note ws-start-hint' });
    const el = h('div', { class: 'ws-field ws-start' },
      h('div', { class: 'ws-field-head' }, h('span', { class: 'ws-field-label' }, 'Start from a system')), h('span', { class: 'ws-select' }, sel), hint);
    const options = (view) => S.PRESETS.filter((p) => p.view === view).map((p) => h('option', { value: p.id, title: p.blurb }, p.name));
    sel.append(h('option', { value: '' }, 'Choose a system…'),
      h('optgroup', { label: 'A world under a giant' }, options('moon')), h('optgroup', { label: 'A giant and its moons' }, options('giant')));
    const FIRST = 'Six ready-made systems. Choosing one replaces this world.';
    let current = '';
    const paint = () => {
      sel.value = current;
      hint.textContent = S.PRESETS.find((p) => p.id === current)?.blurb || FIRST;
    };
    sel.addEventListener('change', () => {
      const id = sel.value;
      if (!id || ui.busy) { paint(); return; }
      if (!app.openSystem || app.openSystem(id, app.seed) === false) ui.toast?.({ title: 'That system is not available', timeout: 2800, key: 'moon-start' });
      else current = id;
      paint();
    });
    paint();
    return {
      el,
      /** the system this world began as, while it is still that world */
      update(spec) {
        const start = app.systemPreset;
        current = start && spec && start.type === spec.typeId && start.seed === spec.seed ? start.id : '';
        paint();
      },
    };
  }
  /** the widget of the "Giant in the sky" group: the starting systems, above the controls */
  CT.systemStarter = (ui) => {
    const row = starterRow(ui);
    row.update(ui.app?.spec);
    return { el: row.el, update: row.update, destroy() {} };
  };

  const memory = { mode: 'auto', worldType: '' };   // how the viewer last chose to generate a system, and the type of world to add ('' = by the heat of the giant)

  // ---- small fields the cards of a world's own moons share
  /** a labelled <select>; items are [{value, label}] or [{group, options: [{value, label}]}] */
  function selectRowOf(ui, label, onChange) {
    const { h } = ui;
    const sel = h('select', { 'aria-label': label });
    const el = h('div', { class: 'ws-row' }, h('span', { class: 'ws-field-label' }, label), h('span', { class: 'ws-select' }, sel));
    sel.addEventListener('change', () => onChange?.(sel.value));
    let key = '';
    return {
      el,
      setOptions(items) {
        const k = JSON.stringify(items);
        if (k === key) return;
        key = k;
        sel.replaceChildren(...items.map((it) => (it.group
          ? h('optgroup', { label: it.group }, it.options.map((o) => h('option', { value: o.value }, o.label)))
          : h('option', { value: it.value }, it.label))));
      },
      set(v) { sel.value = String(v); },
    };
  }
  function seedRowOf(ui, onCommit, onRoll) {
    const { h } = ui;
    const input = h('input', { type: 'number', class: 'ws-ctl-seed-input', min: '1', max: '999999', step: '1', 'aria-label': 'Seed' });
    const dice = ui.button({ label: 'Roll a new seed', icon: 'dice', iconOnly: true, variant: 'quiet', cls: 'ws-ctl-seed-btn', onClick: onRoll });
    const el = h('div', { class: 'ws-field ws-ctl-seed' }, h('div', { class: 'ws-field-head' }, h('span', { class: 'ws-field-label' }, 'Seed')), h('div', { class: 'ws-ctl-seed-row' }, input, dice));
    input.addEventListener('change', () => { const n = Math.floor(Number(input.value)); if (Number.isFinite(n)) onCommit(clamp(n, 1, 999999)); });
    return { el, set(v) { if (document.activeElement !== input) input.value = String(v); } };
  }
  const blockOf = (ui, text) => ui.h('div', { class: 'ws-moon-block' }, ui.h('span', { class: 'ws-kicker' }, text), ui.h('i'));

  /** the widget of the "Size" group: a select of named size classes that sets the radius; the slider under it sets it exactly */
  CT.sizeClasses = (ui) => {
    injectCSS();
    const { h, app } = ui;
    const sel = h('select', { 'aria-label': 'Size class' });
    const el = h('div', { class: 'ws-row' },
      h('span', { class: 'ws-field-label', title: 'Starts the radius from a named class; the slider sets it exactly.' }, 'Size class'), h('span', { class: 'ws-select' }, sel));
    let key = '';
    sel.addEventListener('change', () => {
      const km = Number(sel.value);
      if (Number.isFinite(km) && km > 0 && !ui.busy) app.patch('physical.radiusKm', km);
    });
    const widget = {
      el,
      update(spec) {
        if (!spec) return;
        const family = spec.family, cls = L.sizeClass(family, num(spec.physical?.radiusKm, 0)), exact = !!cls && cls.exact;
        const k = `${family}|${exact ? '' : cls ? cls.name : '-'}`;
        if (k !== key) {
          key = k;
          const options = (S.SIZE_CLASSES[family] || []).map(([name, size]) => h('option', { value: String(size) }, name));
          if (!exact) options.unshift(h('option', { value: '', title: cls ? `A custom size, near ${cls.name}` : 'A custom size' }, cls ? `≈ ${cls.name}` : 'Custom'));
          sel.replaceChildren(...options);
        }
        sel.value = exact ? String(cls.km) : '';
      },
      destroy() {},
    };
    widget.update(app.spec);
    return widget;
  };

  /**
   * The moons of a giant as a plain list; ui = { h, button, segmented, icon, toast, app }.  A row for each moon says what it is, how big and how far,
   * and has three small switches: drawn as a real world (the giant view draws a few of its moons as worlds; the others are balls), shown or hidden, and
   * remove.  A click on a row goes to that moon, as a click on it in the picture does: a moon is a world with a giant for its parent, so its orbit,
   * size, air and seas are the controls every world has (its Size group, its Giant in the sky group, and the rest), not a second set in a card.
   * Below the list: add a moon, scale them all, generate a whole system, and back to the original moons.
   */
  CT.moonList = (ui) => {
    injectCSS();
    const { h, app } = ui;
    const rows = [];
    let lastSig = '';

    // ----------------------------------------------------------------------------------------------------------------- edits
    function write(entries) {
      try { return app.patchMany(entries); } catch (e) {
        WS.reportError?.('moon list', e);
        ui.toast?.({ kind: 'error', title: 'The moons could not be changed', message: String(e?.message || e), key: 'moon-list' });
        return null;
      }
    }
    function addMoon(kind) {
      const spec = app.spec, res = L.add(spec, kind, L.rngFor(spec, `add-${kind}`), memory.worldType || null);
      if (res.error) { ui.toast?.({ title: 'No room for another moon', message: res.error, timeout: 3600, key: 'moon-list' }); return; }
      write([['gas.moons.list', res.list], L.bumpRoll(spec), ['gas.moons.visible', true]]);
      app.select?.({ kind: 'moon', index: res.index });         // the new moon is ringed in the picture and its row is marked
    }
    function removeMoon(index) {
      const spec = app.spec;
      if (WS.ui?.pick) app.select?.(WS.ui.pick.afterRemove(app.selection, 'moon', index));       // the later moons move up, the removed one is let go
      write([['gas.moons.list', L.remove(L.listOf(spec), index)]]);
    }
    function setKind(index, kind) {
      const spec = app.spec, res = L.setKind(L.listOf(spec), index, kind, L.giantKm(spec));
      if (res.error) { ui.toast?.({ title: 'Not a real world', message: res.error, timeout: 3600, key: 'moon-list' }); return; }
      write([['gas.moons.list', res.list]]);
    }
    function setVisible(index, on) {
      const spec = app.spec;
      write([['gas.moons.list', L.change(L.listOf(spec), index, { visible: on }, L.giantKm(spec))]]);
    }
    const goTo = (index) => (ui.busy ? false : app.goTo?.({ kind: 'moon', index }));
    function generate() {
      const spec = app.spec, mode = memory.mode, res = L.generateSystem(spec, mode, L.rngFor(spec, `system-${mode}`));
      write([['gas.moons.list', res.list], ['gas.moons.swarm', res.swarm], ['gas.moons.visible', true], L.bumpRoll(spec, { mode })]);
    }
    function restore() { app.unset(['gas.moons.list', 'gas.moons.swarm', 'gas.moons.generator']); }
    function scaleMoons(factor) {
      const spec = app.spec, before = L.listOf(spec), list = L.scaleAll(before, factor, L.giantKm(spec));
      if (JSON.stringify(list) === JSON.stringify(before)) {
        ui.toast?.({ title: 'Already at the limit', message: `The moons cannot get ${factor < 1 ? 'smaller than' : 'larger than'} the model allows: ${L.kmText(factor < 1 ? LIM.moonKm[0] : L.maxSizeKm(L.giantKm(spec)))}.`, timeout: 3200, key: 'moon-scale' });
        return;
      }
      write([['gas.moons.list', list]]);
    }
    /** the moon the pointer is over in the list is shown in the picture (a quiet ring and label, as when the pointer is over it there) */
    const hover = (index) => WS.ui?.instance?.selection?.setHover?.(index === null ? null : { kind: 'moon', index });

    // ------------------------------------------------------------------------------------------------------------------ rows
    function makeRow() {
      const c = { index: 0, rec: null };
      const root = h('div', { class: 'ws-moon', role: 'listitem', 'data-kind': 'body' });
      c.el = root;
      const badge = h('span', { class: 'ws-moon-badge' });
      const title = h('span', { class: 'ws-moon-title' });
      const sub = h('span', { class: 'ws-moon-sub' });
      const main = h('button', { type: 'button', class: 'ws-moon-main' }, h('span', { class: 'ws-moon-text' }, h('span', { class: 'ws-moon-line' }, badge, title), sub));
      const worldBtn = ui.button({ label: 'Draw as a real world', icon: 'globe', iconOnly: true, variant: 'quiet', cls: 'ws-btn--toggle', onClick: () => setKind(c.index, c.rec?.kind === 'world' ? 'body' : 'world') });
      const eyeBtn = ui.button({ label: 'Hide this moon', icon: 'eye', iconOnly: true, variant: 'quiet', onClick: () => setVisible(c.index, c.rec?.visible === false) });
      const removeBtn = ui.button({ label: 'Remove this moon', icon: 'close', iconOnly: true, variant: 'quiet', onClick: () => removeMoon(c.index) });
      root.append(h('div', { class: 'ws-moon-head' }, main, h('div', { class: 'ws-moon-actions' }, worldBtn, eyeBtn, removeBtn)));
      main.addEventListener('click', () => goTo(c.index));
      for (const el of [main, worldBtn, eyeBtn, removeBtn]) {
        el.addEventListener('pointerenter', () => hover(c.index));
        el.addEventListener('pointerleave', () => hover(null));
        el.addEventListener('focus', () => hover(c.index));
        el.addEventListener('blur', () => hover(null));
      }
      c.mark = (on) => { if (on) root.setAttribute('aria-current', 'true'); else root.removeAttribute('aria-current'); };
      /** show this record at this index */
      c.set = (rec, index, km, sphere, listLength) => {
        c.index = index;
        c.rec = rec;
        const world = rec.kind === 'world', hidden = rec.visible === false;
        root.dataset.kind = rec.kind;
        root.dataset.hidden = String(hidden);
        badge.textContent = world ? 'World' : 'Body';
        title.textContent = L.cardTitle(rec);
        const flags = [];
        if (hidden) flags.push('hidden');
        else if (listLength > LIM.featured && !sphere) flags.push('dot');
        sub.textContent = [kmText(rec.sizeKm), `orbit ${rec.orbit.toFixed(rec.orbit < 10 ? 1 : 0)} R`, ...flags].join(' · ');
        main.title = `${title.textContent}: ${sub.textContent}. Click to go to this moon${flags.includes('dot') ? `; only the ${LIM.featured} largest moons are drawn as spheres, this one is a point of light` : ''}.`;
        worldBtn.setAttribute('aria-pressed', String(world));
        worldBtn.title = worldBtn.ariaLabel = world ? 'Drawn as a real world: press to draw it as a plain ball' : `Make it a world (at most ${LIM.worlds}); the giant view draws two at a time as real worlds, a film or a visit shows any of them`;
        eyeBtn.replaceChildren(ui.icon(hidden ? 'eyeOff' : 'eye'));
        eyeBtn.title = eyeBtn.ariaLabel = hidden ? 'Show this moon' : 'Hide this moon';
        removeBtn.title = removeBtn.ariaLabel = `Remove ${title.textContent}`;
      };
      return c;
    }

    // ------------------------------------------------------------------------------------------------- the selection (src/ui/selection.js)
    /** the row of the selected moon is marked (aria-current); returns it so the panel can scroll to it */
    function applySelection() {
      const sel = app.selection, idx = sel && sel.kind === 'moon' ? sel.index : -1;
      rows.forEach((c, i) => c.mark(i === idx));
      return idx >= 0 && rows[idx] ? rows[idx].el : null;
    }

    // --------------------------------------------------------------------------------------------- the widget: the list, the buttons
    const summary = h('div', { class: 'ws-moons-summary' });
    const listEl = h('div', { class: 'ws-moons-list', role: 'list', 'aria-label': 'Moons' });
    const empty = h('p', { class: 'ws-note ws-moons-empty' }, 'No moons yet. Add one, or generate a whole system.');
    const tip = h('p', { class: 'ws-note ws-moons-tip' }, 'Click a moon here, or in the picture, to go to it: its orbit, size, air and seas are the controls of its own panel.');
    const addBody = ui.button({ label: 'Add a body', icon: 'plus', title: 'An airless ball: rock, ice, sulfur, dust', onClick: () => addMoon('body') });
    const addWorld = ui.button({ label: 'Add a world', icon: 'plus', title: 'A real world: seas, air, cloud, ice, fire', onClick: () => addMoon('world') });
    // the type of world "Add a world" makes: any (by the heat of this giant), or one of the types a moon can be, grouped by kind
    const typeSel = h('select', { 'aria-label': 'Type of the world to add' },
      h('option', { value: '' }, 'Any, by the heat of this giant'),
      L.worldKinds().map(([k, ids]) => h('optgroup', { label: k.name }, ids.map((id) => h('option', { value: id }, WS.gen.type(id).name || id)))));
    typeSel.value = memory.worldType;
    typeSel.addEventListener('change', () => { memory.worldType = typeSel.value; });
    const typeRow = h('div', { class: 'ws-row ws-moons-type' },
      h('span', { class: 'ws-field-label', title: 'The type of world that "Add a world" makes: any, which the generator picks by the heat of this giant and the moon\'s distance, or one of these.' }, 'World to add'),
      h('span', { class: 'ws-select' }, typeSel));
    const hint = h('p', { class: 'ws-note ws-moons-hint', role: 'status' });
    const MODES = { auto: 'Moons chosen by the heat of this giant, spaced like a resonance chain.', showcase: 'One large world with a few small companions.' };
    const modeHint = h('p', { class: 'ws-note ws-moons-hint' }, MODES[memory.mode]);
    const modeSeg = ui.segmented({
      options: [{ value: 'auto', label: 'Auto', title: MODES.auto }, { value: 'showcase', label: 'Showcase', title: MODES.showcase }],
      value: memory.mode, onChange: (v) => { memory.mode = v; modeHint.textContent = MODES[v]; },
    });
    modeSeg.el.setAttribute('aria-label', 'How to generate a system');
    const genBtn = ui.button({ label: 'Generate system', icon: 'dice', title: 'Replaces the moons and the minor moons with a new system for this giant', onClick: generate });
    const restoreBtn = ui.button({ label: 'Back to the original moons', icon: 'reset', variant: 'quiet', title: 'Drops every change to the moons and the minor moons', onClick: restore });
    const starter = starterRow(ui);
    // one step up or down for every moon in the list (the model's limits hold: a moon is never more than half its giant)
    const SCALES = [['×0.5', 0.5], ['×0.8', 0.8], ['×1.25', 1.25], ['×2', 2]];
    const scaleBtns = SCALES.map(([label, f]) => h('button', { type: 'button', title: `Every moon in the list ${f < 1 ? 'smaller' : 'larger'}: sizes ${label}`, onclick: () => scaleMoons(f) }, label));
    const scaleRow = h('div', { class: 'ws-field' },
      h('div', { class: 'ws-field-head' }, h('span', { class: 'ws-field-label', title: 'Multiplies the size of every moon in the list. The minor moons have their own sizes below.' }, 'Scale all moons')),
      h('div', { class: 'ws-seg', role: 'group', 'aria-label': 'Scale all moons' }, scaleBtns));
    const el = h('section', { class: 'ws-moons ws-moons--list', 'aria-label': 'Moons' },
      starter.el, summary, listEl, empty, tip,
      typeRow, h('div', { class: 'ws-moons-add' }, addBody, addWorld), hint, scaleRow,
      h('div', { class: 'ws-moons-gen' }, modeSeg.el, modeHint, genBtn, restoreBtn));

    function paint(spec) {
      const list = L.listOf(spec), km = L.giantKm(spec), t = L.totals(spec), shown = Math.min(list.length, LIM.moons);
      const spheres = L.featured(list, km);
      while (rows.length > shown) rows.pop().el.remove();
      while (rows.length < shown) { const c = makeRow(); rows.push(c); listEl.append(c.el); }
      for (let i = 0; i < shown; i++) rows[i].set(L.toV2(list[i], km), i, km, spheres.has(i), list.length);
      empty.classList.toggle('ws-hidden', shown > 0);
      tip.classList.toggle('ws-hidden', !shown);
      summary.replaceChildren(
        h('span', null, h('b', null, plural(t.cards, 'moon')), t.cards ? ` · ${plural(t.worlds, 'world')}` : ''),
        ' ', h('span', null, t.swarm ? h('b', null, `+ ${t.swarm} minor`) : 'no minor moons', t.swarm ? ` = ${t.total}` : ''));
      const body = L.canAdd(list, 'body'), world = L.canAdd(list, 'world');
      addBody.disabled = !body.ok;
      addWorld.disabled = !world.ok;
      addBody.title = body.ok ? 'An airless ball: rock, ice, sulfur, dust' : body.reason;
      addWorld.title = world.ok ? 'A real world: seas, air, cloud, ice, fire' : world.reason;
      hint.textContent = body.ok ? (world.ok ? '' : world.reason) : body.reason;
      hint.classList.toggle('ws-hidden', !hint.textContent);
      const edited = isPlain(app.overrides?.gas?.moons) && ['list', 'swarm', 'generator'].some((k) => app.overrides.gas.moons[k] !== undefined);
      restoreBtn.classList.toggle('ws-hidden', !edited);
      modeSeg.set(memory.mode);
      typeSel.value = memory.worldType;
      modeHint.textContent = MODES[memory.mode];
      scaleRow.classList.toggle('ws-hidden', !shown);
    }

    return {
      el,
      update(spec) {
        if (!spec) return;
        starter.update(spec);
        const sig = JSON.stringify([L.listOf(spec), L.swarmOf(spec).count, L.giantKm(spec), spec.gas?.moons?.generator, !!app.overrides?.gas?.moons]);
        if (sig !== lastSig) { lastSig = sig; paint(spec); }
        applySelection();
      },
      /** the selection changed: mark the row of the moon and return it so the panel can scroll to it */
      select() { return applySelection(); },
      destroy() { hover(null); },
    };
  };

  // ================================================================================================ a world's own moons (cards)
  const ownMemory = { open: new Set(), world: '' };

  /**
   * The moons a rocky world has of its own (spec.moons: up to four, drawn by render/terrestrial/moons.js), one card each: type, size in
   * km (with Earth and Moon radii beside it), distance, where it starts, how fast it orbits.  Edits write the whole list (app.patch('moons')).
   * ui = { h, button, slider, icon, toast, app }
   */
  CT.ownMoons = (ui) => {
    injectCSS();
    const { h, app } = ui;
    const cards = [];
    const pending = new Map();
    let timer = 0, lastFlush = 0, lastSig = '', shownOnce = false;
    const selectRow = (label, onChange) => selectRowOf(ui, label, onChange);

    function write(entries) {
      try { return app.patchMany(entries); } catch (e) {
        WS.reportError?.('own moons', e);
        ui.toast?.({ kind: 'error', title: 'The moons could not be changed', message: String(e?.message || e), key: 'own-moons' });
        return null;
      }
    }
    function queue(index, patch) {
      pending.set(index, { ...pending.get(index), ...patch });
      if (!timer) timer = setTimeout(flush, Math.max(0, 90 - (performance.now() - lastFlush)));
    }
    function commit(index, patch) { queue(index, patch); flush(); }
    function flush() {
      clearTimeout(timer);
      timer = 0;
      if (!pending.size) return;
      const before = L.ownListOf(app.spec);
      let list = before.slice();
      for (const [i, patch] of pending) if (i < list.length) list = L.ownChange(list, i, patch);
      pending.clear();
      lastFlush = performance.now();
      if (JSON.stringify(list) !== JSON.stringify(before)) write([['moons', list]]);
    }
    function addMoon() {
      flush();
      const spec = app.spec, res = L.ownAdd(spec, L.ownRng(spec, 'add'));
      if (res.error) { ui.toast?.({ title: 'No room for another moon', message: res.error, timeout: 3200, key: 'own-moons' }); return; }
      ownMemory.open.add(res.index);
      write([['moons', res.list]]);
    }
    function removeMoon(index) {
      flush();
      ownMemory.open = new Set([...ownMemory.open].filter((k) => k !== index).map((k) => (k > index ? k - 1 : k)));
      cards.splice(index, 1)[0]?.el.remove();
      cards.forEach((c, i) => { c.index = i; });
      if (WS.ui?.pick) app.select?.(WS.ui.pick.afterRemove(app.selection, 'own', index));
      write([['moons', L.ownListOf(app.spec).filter((_, i) => i !== index)]]);
    }
    function reroll(index) {
      flush();
      const spec = app.spec;
      write([['moons', L.ownChange(L.ownListOf(spec), index, { seed: L.ownRng(spec, `seed-${index}`).int(1, 999999) })]]);
    }
    function restore() {
      flush();
      ownMemory.open = new Set();
      app.unset('moons');
    }

    function makeCard() {
      const c = { index: 0, open: false, rec: null, pk: 6371, key: '', drawn: '' };
      const root = h('div', { class: 'ws-moon', role: 'listitem', 'data-open': 'false', 'data-kind': 'body' });
      c.el = root;
      const dot = h('i', { class: 'ws-moon-dot' });
      const title = h('span', { class: 'ws-moon-title' });
      const sub = h('span', { class: 'ws-moon-sub' });
      const main = h('button', { type: 'button', class: 'ws-moon-main', 'aria-expanded': 'false' }, ui.icon('chevronDown'),
        h('span', { class: 'ws-moon-text' }, h('span', { class: 'ws-moon-line' }, dot, title), sub));
      const removeBtn = ui.button({ label: 'Remove this moon', icon: 'close', iconOnly: true, variant: 'quiet', onClick: () => removeMoon(c.index) });
      root.append(h('div', { class: 'ws-moon-head' }, main, h('div', { class: 'ws-moon-actions' }, removeBtn)));

      const type = selectRow('Type', (v) => { flush(); write([['moons', L.ownSetType(L.ownListOf(app.spec), c.index, v)]]); });
      type.setOptions(L.ownTypes().map((id) => ({ value: id, label: L.OWN_NAMES[id] || id })));
      const sizeShape = () => CT.curve('log', L.OWN.radius[0] * c.pk, L.OWN.radius[1] * c.pk);
      const sizeNote = h('p', { class: 'ws-note ws-moon-note' });
      const sizeNoteOf = (km) => `${earths(km)} Earth radii · ${(km / L.R_MOON).toFixed(2)} Moon radii`;
      const size = ui.slider({
        label: 'Size', toPos: (v) => sizeShape().toPos(v), fromPos: (p) => sizeShape().fromPos(p), value: 1000, format: (v) => `${withCommas(v)} km`,
        hint: 'Radius of the moon in km; the Earth and Moon radii under it are for comparison.',
        onInput: (v) => { sizeNote.textContent = sizeNoteOf(v); queue(c.index, { radius: v / c.pk }); }, onChange: (v) => commit(c.index, { radius: v / c.pk }),
      });
      const distShape = () => CT.curve('log', Math.min(L.ownFloor(c.rec || {}), L.OWN.distance[1] - 1), L.OWN.distance[1]);
      const distance = ui.slider({
        label: 'Distance', toPos: (v) => distShape().toPos(v), fromPos: (p) => distShape().fromPos(p), value: 5, format: (v) => `${v.toFixed(v < 10 ? 1 : 0)} R`,
        hint: 'Distance from the planet\'s centre in planet radii.',
        onInput: (v) => queue(c.index, { distance: v }), onChange: (v) => commit(c.index, { distance: v }),
      });
      const degrees = (v) => `${Math.round(v)}°`;
      const azimuth = ui.slider({ label: 'Starts around', min: L.OWN.azimuth[0], max: L.OWN.azimuth[1], step: 1, value: 140, format: degrees, hint: 'Where the moon starts, in degrees around the planet from the camera\'s direction when the world opens. 140° is beside and a little behind it.', onInput: (v) => queue(c.index, { azimuth: v }), onChange: (v) => commit(c.index, { azimuth: v }) });
      const elevation = ui.slider({ label: 'Starts above', min: L.OWN.elevation[0], max: L.OWN.elevation[1], step: 1, value: 12, format: degrees, hint: 'How far above (or below) the planet\'s horizon in that view the moon starts.', onInput: (v) => queue(c.index, { elevation: v }), onChange: (v) => commit(c.index, { elevation: v }) });
      const speedShape = CT.curve('cbrt', L.OWN.speed[0], L.OWN.speed[1]);
      const speedNote = h('p', { class: 'ws-note ws-moon-note' });
      const speed = ui.slider({
        label: 'Orbit speed', toPos: speedShape.toPos, fromPos: speedShape.fromPos, value: 0.014, format: (v) => `${v.toFixed(4)} rad/s`,
        hint: 'How fast the moon goes round, in radians per second of animation time; one orbit takes 2π over this.',
        onInput: (v) => { speedNote.textContent = `One orbit in ${L.periodText(v)}.`; queue(c.index, { speed: v }); }, onChange: (v) => commit(c.index, { speed: v }),
      });
      const seed = seedRowOf(ui, (n) => commit(c.index, { seed: n }), () => reroll(c.index));
      root.append(h('div', { class: 'ws-moon-body' }, type.el, size.el, sizeNote, distance.el, azimuth.el, elevation.el, speed.el, speedNote, seed.el));

      function fill() {
        const rec = c.rec;
        type.set(rec.type || 'rocky');
        size.set(L.ownKm(rec, c.pk));
        sizeNote.textContent = sizeNoteOf(L.ownKm(rec, c.pk));
        distance.set(L.ownDistance(rec));
        azimuth.set(num(rec.azimuth, 140));
        elevation.set(num(rec.elevation, 12));
        speed.set(Math.abs(num(rec.speed, 0.014)));
        speedNote.textContent = `One orbit in ${L.periodText(rec.speed)}.`;
        seed.set(Math.max(1, Math.round(num(rec.seed, 1))));
      }
      const refill = () => { if (c.open && c.rec && c.drawn !== c.key) { c.drawn = c.key; fill(); } };
      const setOpen = (on) => {
        c.open = on;
        root.dataset.open = String(on);
        main.setAttribute('aria-expanded', String(on));
        if (on) ownMemory.open.add(c.index); else ownMemory.open.delete(c.index);
        refill();
      };
      c.setOpen = setOpen;
      c.mark = (on) => { if (on) root.setAttribute('aria-current', 'true'); else root.removeAttribute('aria-current'); };
      main.addEventListener('click', () => {
        const was = c.open, me = { kind: 'own', index: c.index };
        setOpen(!was);
        if (!was) { app.select?.(me); applySelection(true); } else if (selected(me)) app.select?.(null);
      });

      c.set = (rec, index, pk) => {
        c.key = JSON.stringify([rec, index, pk]);
        c.index = index;
        c.pk = pk;
        c.rec = rec;
        const t = rec.type && L.OWN_NAMES[rec.type] ? rec.type : 'rocky';
        const km = L.ownKm(rec, pk);
        dot.style.background = Array.isArray(rec.color) && rec.color.length === 3 ? WS.core.color.toHex(rec.color.map((x) => clamp(num(x, 0), 0, 1))) : '#8a847c';
        title.textContent = L.ownTitle(rec);
        sub.textContent = L.ownText(km);
        main.title = `${title.textContent}: ${sub.textContent}`;
        removeBtn.title = `Remove the ${title.textContent.toLowerCase()}`;
        setOpen(ownMemory.open.has(index));
      };
      return c;
    }

    const selected = (me) => !!app.selection && !!WS.ui?.pick?.same(app.selection, me);
    function applySelection(open) {
      const sel = app.selection, idx = sel && sel.kind === 'own' ? sel.index : -1;
      cards.forEach((c, i) => c.mark(i === idx));
      if (open && idx >= 0 && cards[idx]) { ownMemory.open = new Set([idx]); cards.forEach((c, i) => c.setOpen(i === idx)); }
      return idx >= 0 && cards[idx] ? cards[idx].el : null;
    }
    const listEl = h('div', { class: 'ws-moons-list', role: 'list', 'aria-label': 'Moons of this world' });
    const empty = h('p', { class: 'ws-note ws-moons-empty' }, 'This world has no moons.');
    const addBtn = ui.button({ label: 'Add a moon', icon: 'plus', title: 'A small or middling moon on the next free distance', onClick: addMoon });
    const hint = h('p', { class: 'ws-note ws-moons-hint', role: 'status' });
    const restoreBtn = ui.button({ label: 'Back to the original moons', icon: 'reset', variant: 'quiet', title: 'Drops every change to this world\'s moons', onClick: restore });
    const head = h('div', { class: 'ws-moon-block' }, h('span', { class: 'ws-kicker' }, 'Moons of this world'), h('i'));
    const el = h('section', { class: 'ws-moons ws-own', 'aria-label': 'Moons of this world' }, head, listEl, empty, h('div', { class: 'ws-moons-add' }, addBtn), hint, restoreBtn);

    function paint(spec) {
      const list = L.ownListOf(spec), pk = L.planetKm(spec), shown = Math.min(list.length, L.OWN.max);
      while (cards.length > shown) cards.pop().el.remove();
      while (cards.length < shown) { const c = makeCard(); cards.push(c); listEl.append(c.el); }
      for (let i = 0; i < shown; i++) cards[i].set(isPlain(list[i]) ? list[i] : {}, i, pk);
      empty.classList.toggle('ws-hidden', shown > 0);
      const add = L.canAddOwn(list);
      addBtn.disabled = !add.ok;
      addBtn.title = add.ok ? 'A small or middling moon on the next free distance' : add.reason;
      hint.textContent = add.ok ? (spec.display?.moons === false && shown ? 'The Moons switch above is off: these moons are hidden.' : '') : add.reason;
      hint.classList.toggle('ws-hidden', !hint.textContent);
      restoreBtn.classList.toggle('ws-hidden', app.overrides?.moons === undefined);
    }

    return {
      el,
      update(spec) {
        if (!spec) return;
        const world = `${spec.typeId}|${spec.seed}`;
        if (ownMemory.world !== world) { ownMemory.world = world; ownMemory.open = new Set(); lastSig = ''; }
        const sig = JSON.stringify([L.ownListOf(spec), L.planetKm(spec), spec.display?.moons, app.overrides?.moons === undefined]);
        if (sig !== lastSig) { lastSig = sig; paint(spec); }
        applySelection(!shownOnce);
        shownOnce = true;
      },
      select() { return applySelection(true); },
      destroy() { clearTimeout(timer); timer = 0; pending.clear(); },
    };
  };
})();
