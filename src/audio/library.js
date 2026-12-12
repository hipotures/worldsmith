// Your own music: the tracks listed in music/pack/library.js (written by tools/pack-music.mjs) become tracks of the music
// system next to the generated ones. A page opened from file:// cannot fetch audio files but can load scripts, so each track's
// encoded file sits in a script chunk (music/pack/<id>.js, base64) that is loaded the first time the track is needed.
//
//   WS.audio.addToLibrary([{id, name, mood, blurb, group, seconds, gainDb, chunk, type}])   // called by music/pack/library.js
//   WS.audio.library                                                                         // the entries, in order
//
// In the music system a library track's id is "my:<id>" ("ost:<id>" for the soundtrack that ships in music/soundtrack),
// so a file named like a generated track keeps both.
//
// The engine side (decoding, playing, looping, recording) is WS.audio.defineFile in audio.js; this file only knows where
// the bytes are.
(function () {
  'use strict';
  const WS = window.WS;
  const A = WS.audio;

  A.library = A.library || [];
  A.chunks = A.chunks || {};
  const bytesOf = new Map();    // chunk -> ArrayBuffer of the encoded file (small: the file as it is on disk)
  const loading = new Map();    // chunk -> Promise<ArrayBuffer>
  let pending = [];

  const decode64 = (text) => {
    const bin = atob(text), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  };

  /** the encoded file of a library track: a fresh copy each time (decodeAudioData takes its buffer away) */
  function load(entry) {
    if (bytesOf.has(entry.chunk)) return Promise.resolve(bytesOf.get(entry.chunk).slice(0));
    if (loading.has(entry.chunk)) return loading.get(entry.chunk).then((b) => b.slice(0));
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = entry.chunk;
      script.async = true;
      script.onload = () => {
        script.remove();
        const chunk = A.chunks[entry.id];
        if (!chunk) { reject(new Error(`The music chunk ${entry.chunk} did not define "${entry.id}".`)); return; }
        const buffer = decode64(chunk.base64);
        delete A.chunks[entry.id]; // the big string is not needed once the bytes exist
        bytesOf.set(entry.chunk, buffer);
        resolve(buffer);
      };
      script.onerror = () => { script.remove(); reject(new Error(`Could not load ${entry.chunk}. Run "node tools/pack-music.mjs" again.`)); };
      document.head.appendChild(script);
    }).finally(() => loading.delete(entry.chunk));
    loading.set(entry.chunk, promise);
    return promise.then((b) => b.slice(0));
  }

  function register(entry) {
    const ns = /^[a-z]+$/.test(entry.ns || '') ? entry.ns : 'my';
    const id = ns + ':' + entry.id;   // a namespace of its own: no generated track or slug has a colon
    if (A.get?.(id)) return;
    A.defineFile({
      id, name: entry.name, mood: entry.mood, blurb: entry.blurb, group: entry.group || 'Your music',
      seconds: entry.seconds || 0, gainDb: Number.isFinite(entry.gainDb) ? entry.gainDb : -3, load: () => load(entry),
    });
  }

  /** add tracks to the library (and to the music system, as soon as it can take files) */
  A.addToLibrary = (entries) => {
    for (const e of Array.isArray(entries) ? entries : []) {
      if (!e || !e.id || !e.chunk || A.library.some((x) => x.id === e.id)) continue;
      A.library.push(e);
      if (typeof A.defineFile === 'function') register(e); else pending.push(e);
    }
  };
  // the engine may be loaded after the list (or not support files at all): try again once the page is ready
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof A.defineFile !== 'function') return;
    const list = pending; pending = [];
    for (const e of list) register(e);
  });
})();
