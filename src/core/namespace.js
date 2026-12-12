// Worldsmith — procedural planet generator.
// Classic scripts (no ES modules) so the app runs from file:// and bundles into one HTML file.
(function () {
  'use strict';
  const WS = (window.WS = window.WS || {});
  WS.core = WS.core || {};
  WS.glsl = WS.glsl || {};     // named GLSL chunks, pulled in with  #include "name"
  WS.gen = WS.gen || {};       // type registry, spec generation, bake pipelines
  WS.render = WS.render || {}; // renderers
  WS.ui = WS.ui || {};
  WS.audio = WS.audio || {};   // generative music (src/audio): tracks, mixer, recording tap
  WS.cinema = WS.cinema || {}; // cinematic camera (src/cinema): shots, patterns, director
  WS.VERSION = '1.0.0';

  const families = new Map();
  /** Register a renderer family. def = { create(ctx, spec) -> instance | Promise<instance> } */
  WS.registerFamily = (id, def) => families.set(id, def);
  WS.getFamily = (id) => families.get(id);
  WS.familyIds = () => [...families.keys()];

  window.__ws = window.__ws || { ready: false, fatal: null, errors: [] };
  WS.reportError = (msg, err) => {
    const text = msg + (err ? ': ' + (err.stack || err.message || err) : '');
    console.error(text);
    window.__ws.errors.push(text);
  };
  window.addEventListener('error', (e) => window.__ws.errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => {
    WS.reportError('Unhandled rejection', e.reason);
  });
})();
