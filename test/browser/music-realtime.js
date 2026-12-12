// Evaluated in the page by `node test/browser/music-check.mjs --realtime` (the scripts are loaded, Chrome is muted): the real-time
// path of WS.audio. Resolves {checks: [{name, ok, detail}], ...numbers}. Takes about a minute.
(async () => {
  const A = WS.audio, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const db = (x) => (x > 1e-6 ? +(20 * Math.log10(x)).toFixed(1) : -120);
  const checks = [];
  const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail }); };
  const sample = async (ms, step = 100) => { const a = []; for (let t = 0; t < ms; t += step) { await sleep(step); a.push(db(A.level().rms)); } return a; };
  const out = { supported: A.supported };
  if (!A.supported) return { ...out, checks: [{ name: 'supported', ok: false, detail: 'no AudioContext here' }] };

  // ---- play
  A.setWorld({ typeId: 'terran', seed: 11, family: 'terrestrial', category: 'Telluric / Fertile' });
  A.setVolume(1);
  A.select('auto');
  check('auto resolves to a track for a temperate world', A.state.resolved === 'weightless', A.state.resolved);
  A.select('weightless');
  const t0 = performance.now();
  const ok = await A.play();
  const ctx = A.debug.ctx;
  out.sampleRate = ctx.sampleRate; out.baseLatency = ctx.baseLatency;
  check('play() resolves true and the context runs', ok && ctx.state === 'running', `${ok} ${ctx.state}`);
  check('state says playing, resolved weightless', A.state.playing && A.state.resolved === 'weightless', JSON.stringify(A.state));
  let rise = null; const first = [];
  for (let i = 0; i < 60; i++) { await sleep(100); const r = A.level().rms; first.push(db(r)); if (rise === null && r > 0.003) rise = Math.round(performance.now() - t0); }
  out.levelFirst6s = first.filter((_, i) => i % 5 === 0);
  out.audibleAfterMs = rise;
  check('sound is audible within 3 s', rise !== null && rise < 3000, `${rise} ms`);
  const steady1 = Math.max(...(await sample(2000)));
  check('level is plausible after the intro (-40 .. -5 dB rms)', steady1 > -40 && steady1 < -5, steady1);

  // ---- crossfade to another track: no hole in the middle
  const before = steady1;
  A.select('tidal');
  const cross = await sample(8000, 100);
  out.crossfade = cross.filter((_, i) => i % 4 === 0);
  const hole = Math.min(...cross.slice(3));
  check('crossfade to another track has no silent hole', hole > before - 12, `lowest ${hole} dB against ${before} dB before`);
  check('the old composition is released after the crossfade', A.debug.instances.filter((i) => i.endAt === undefined).length === 1 && A.state.resolved === 'tidal', `${A.debug.instances.length} instances`);
  await sleep(2500);
  check('and freed', A.debug.instances.length === 1, `${A.debug.instances.length} instances`);

  // ---- energy: the director sets it every frame; changes must not click or stall
  const loud = [];
  for (const e of [0.1, 0.9, 0.5]) { A.setEnergy(e); await sleep(1800); loud.push(db(A.level().rms)); }
  out.energyLevels = loud;
  check('energy 0.1 -> 0.9 -> 0.5 keeps the music running', loud.every((x) => x > -45), loud.join(' '));

  // ---- the auto mapping follows the world, with a settle time, and does not restart for the same track
  A.select('auto');
  await sleep(500);
  A.setWorld({ typeId: 'lava', seed: 4, family: 'terrestrial', category: 'Telluric / Sterile' });
  await sleep(600);
  check('a new world does not change the music instantly', A.state.resolved !== 'ember' || A.state.track !== 'auto', A.state.resolved);
  await sleep(1700);
  check('auto switches to the new world\'s track after it settles', A.state.resolved === 'ember', A.state.resolved);
  await sleep(3500);
  const age1 = A.debug.age();
  A.setWorld({ typeId: 'desert', seed: 9, family: 'terrestrial', category: 'Telluric / Dry' });
  await sleep(2200);
  const age2 = A.debug.age();
  check('a world with the same track does not restart or re-seed the music', A.state.resolved === 'ember' && age2 > age1 + 1.5, `age ${age1?.toFixed(1)} -> ${age2?.toFixed(1)}`);

  // ---- volume and monitor
  A.setVolume(0);
  await sleep(500);
  check('volume 0 silences the meter (the master level is what is recorded)', db(A.level().rms) < -60, db(A.level().rms));
  A.setVolume(1);
  A.setMonitor(false);
  await sleep(800);
  check('monitor off: the meter (and so the recording tap) still sees the music', db(A.level().rms) > -45, db(A.level().rms));
  check('monitor off mutes only the speakers', A.debug.master.monitor.gain.value < 0.05, A.debug.master.monitor.gain.value);
  A.setMonitor(true);

  // ---- stop
  await A.stop({ fade: 1 });
  await sleep(1800);
  check('stop() fades to silence and frees the nodes', A.level().rms === 0 && A.debug.instances.length === 0 && !A.state.playing, `${A.debug.instances.length} instances`);

  // ---- recording: with nothing playing before
  const record = async (ms, opts = {}) => {
    const rec = await A.startRecording(opts);
    if (!rec) return null;
    const age = A.debug.age();
    const mr = new MediaRecorder(new MediaStream([rec.track]), { mimeType: 'audio/webm;codecs=opus' }), chunks = [];
    mr.ondataavailable = (e) => chunks.push(e.data);
    mr.start(250);
    await sleep(ms);
    const stopped = rec.stop(opts.fadeOut ?? 1.0);
    await stopped;
    mr.stop();
    await new Promise((r) => { mr.onstop = r; });
    const buf = await new Blob(chunks).arrayBuffer(), bytes = buf.byteLength;
    const audio = await new (window.OfflineAudioContext)(1, 1, 44100).decodeAudioData(buf);
    const d = audio.getChannelData(0), win = Math.floor(audio.sampleRate * 0.25), env = [];
    for (let at = 0; at + win <= d.length; at += win) { let s = 0; for (let i = 0; i < win; i++) s += d[at + i] * d[at + i]; env.push(db(Math.sqrt(s / win))); }
    return { age, duration: audio.duration, env, bytes };
  };
  A.select('weightless');
  const r1 = await record(6000);
  check('startRecording() returns a track and the music begins at once', r1 && r1.age !== null && r1.age < 0.6, r1 && `age ${r1.age?.toFixed(2)} s`);
  out.recording1 = r1 && { duration: +r1.duration.toFixed(2), bytes: r1.bytes, envelopePer250ms: r1.env };
  const mid = r1 ? Math.max(...r1.env.slice(8, 20)) : -120;
  check('the recording holds audible music', mid > -45, `${mid} dB rms in the middle`);
  check('the recording fades in', r1 && r1.env[0] < mid - 6, r1 && `first ${r1.env[0]} dB, middle ${mid} dB`);
  const tail = r1 ? r1.env.slice(-3) : [0];
  check('the recording fades out at the end', r1 && tail[tail.length - 1] < mid - 10, tail.join(' '));
  await sleep(1500);
  check('music stops after a recording when it was not playing before', !A.state.playing && A.debug.instances.length <= 1, `${A.debug.instances.length} instances`);

  // ---- again, from the beginning, and the same envelope (same seed)
  const r2 = await record(6000);
  if (r1 && r2) {
    const n = Math.min(r1.env.length, r2.env.length, 20);
    let diff = 0; for (let i = 4; i < n - 4; i++) diff += Math.abs(r1.env[i] - r2.env[i]);
    check('a second recording starts from the beginning with the same music', r2.age < 0.6 && diff / (n - 8) < 3, `age ${r2.age?.toFixed(2)}, mean envelope difference ${(diff / (n - 8)).toFixed(1)} dB`);
  }
  await sleep(1500);

  // ---- recording while the music already plays: restart, and nothing of the old music in the film
  await A.play();
  await sleep(4000);
  A.setMonitor(false);
  const r3 = await record(4000, { fadeIn: 0.8 });
  A.setMonitor(true);
  check('a recording that starts over playing music restarts it (no old tail in the first 250 ms)', r3 && r3.age < 0.6 && r3.env[0] < -50, r3 && `age ${r3.age?.toFixed(2)}, first window ${r3.env[0]} dB`);
  check('and the music keeps playing afterwards (it was playing before)', A.state.playing, JSON.stringify(A.state));
  out.recording3 = r3 && { envelopePer250ms: r3.env };

  // ---- the film fade (fadeOut) silences the master but the music keeps running until stopped
  const lvl = [];
  A.fadeOut(1).then(() => {});
  for (let i = 0; i < 16; i++) { await sleep(100); lvl.push(db(A.level().rms)); }
  check('fadeOut(1) reaches silence', lvl[lvl.length - 1] < -60, lvl.join(' '));
  const ok2 = await A.play();
  await sleep(600);
  check('play() restores the level after a fade-out', ok2 && db(A.level().rms) > -45, db(A.level().rms));

  // ---- a main thread that stalls for longer than the look-ahead (a shader compile, an 8K frame): the music must carry on afterwards
  A.stop({ fade: 0 }); await sleep(300);
  A.select('weightless'); await A.play();
  await sleep(9000);
  const calm = Math.max(...(await sample(1500)));
  const spin = performance.now(); while (performance.now() - spin < 6000) { /* block the main thread for 6 s */ }
  const after = await sample(4000, 100);
  const burst = Math.max(...after), quiet = Math.min(...after.slice(0, 5));
  check('after a 6 s stall there is no burst of old notes', burst < calm + 6, `loudest ${burst} dB against ${calm} dB before`);
  check('and the sustained harmony is still there (no hole)', quiet > calm - 15, `quietest ${quiet} dB against ${calm} dB before`);
  check('the scheduler worked out its backlog', A.stats.maxMs < 120, `${A.stats.maxMs.toFixed(1)} ms for the worst tick`);

  // ---- every track plays in real time (its voices are created by the live graph, not the offline one)
  const each = {};
  for (const tr of A.tracks) {
    A.select(tr.id);
    await A.play();
    await sleep(5500);
    const lv = db(A.level().rms);
    each[tr.id] = lv;
    check(`${tr.id} plays in real time`, lv > -45 && lv < -5, `${lv} dB rms after 5.5 s`);
    await A.stop({ fade: 0.1 });
  }
  out.eachTrackLevelDb = each;

  // ---- cost
  A.select('weightless'); await A.play();
  await sleep(6000);
  out.scheduler = { ticks: A.stats.ticks, averageMs: +(A.stats.totalMs / Math.max(1, A.stats.ticks)).toFixed(3), maxMs: +A.stats.maxMs.toFixed(2) };
  out.ticker = A.debug.ticker;
  check('the scheduler runs from a worker, so a background tab keeps its pace', A.debug.ticker === 'worker', A.debug.ticker);
  check('scheduler tick is cheap (average under 2 ms)', out.scheduler.averageMs < 2, JSON.stringify(out.scheduler));
  if ('renderCapacity' in ctx) {
    const cap = await new Promise((resolve) => {
      const rc = ctx.renderCapacity, got = [];
      rc.addEventListener('update', (e) => { got.push(e); if (got.length >= 4) { rc.stop(); resolve(got); } });
      rc.start({ updateInterval: 1 });
      setTimeout(() => { try { rc.stop(); } catch { /* stopped */ } resolve(got); }, 7000);
    });
    out.renderCapacity = cap.length ? { averageLoad: +(cap.reduce((s, e) => s + e.averageLoad, 0) / cap.length).toFixed(3), peakLoad: +Math.max(...cap.map((e) => e.peakLoad)).toFixed(3), underrunRatio: +Math.max(...cap.map((e) => e.underrunRatio)).toFixed(4) } : 'no updates';
    check('audio render load is low and there are no underruns', cap.length && out.renderCapacity.averageLoad < 0.4 && out.renderCapacity.underrunRatio === 0, JSON.stringify(out.renderCapacity));
  } else out.renderCapacity = 'not available in this Chrome';
  if (ctx.playoutStats) { try { out.playoutStats = JSON.parse(JSON.stringify(ctx.playoutStats)); } catch { /* not serialisable */ } }
  await A.stop({ fade: 0.2 });
  check('no errors were reported by the page', window.__ws.errors.length === 0, window.__ws.errors.join(' | '));
  return { ...out, failed: checks.filter((c) => !c.ok).length, checks };
})()
