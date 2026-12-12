// Orbit camera with damping. Drag = orbit, wheel / pinch = zoom (altitude-aware), right/shift drag = pan,
// double click = reset. surfaceRadius makes zoom and rotation slow down near a body.
// The cinematic director (src/cinema) also drives it: place() takes a `roll` (radians, positive turns the picture
// clockwise) and a `look` point to aim at instead of the orbit target, so a camera that sits close above the surface
// can look along the horizon. `directed` tells the engine that the motion is scripted, not a hand on the mouse.
(function () {
  'use strict';
  const WS = window.WS;
  const { v3, m4, clamp, DEG } = WS.core.math;

  class OrbitCamera {
    constructor(element) {
      this.element = element;
      this.state = { yaw: 0, pitch: 0.15, distance: 3.3, target: [0, 0, 0] };
      this.goal = { yaw: 0, pitch: 0.15, distance: 3.3, target: [0, 0, 0] };
      this.defaults = { yaw: 0, pitch: 0.15, distance: 3.3, target: [0, 0, 0], fov: 35, minDistance: 1.06, maxDistance: 40, surfaceRadius: 1, near: null, far: null, pan: false };
      this.config = { ...this.defaults };
      this.fov = 35;
      this.roll = 0;           // radians about the view axis (director only; 0 = the horizon stays level)
      this.look = null;        // point to aim at instead of state.target (director only)
      this.directed = false;   // true while a script moves the camera: the engine treats it like a gliding camera
      this.moved = true;
      this.pointers = new Map();
      this.bind(element);
    }
    setDefaults(d, { keepView = false } = {}) {
      this.config = { ...this.defaults, ...(d || {}) };
      this.fov = this.config.fov;
      if (!keepView) this.reset(true);
      else this.goal.distance = clamp(this.goal.distance, this.config.minDistance, this.config.maxDistance);
      this.moved = true;
    }
    reset(snap = false) {
      const c = this.config;
      Object.assign(this.goal, { yaw: c.yaw, pitch: c.pitch, distance: c.distance, target: [...c.target] });
      if (snap) Object.assign(this.state, { yaw: c.yaw, pitch: c.pitch, distance: c.distance, target: [...c.target] });
      this.roll = 0;
      this.look = null;
      this.moved = true;
    }
    /** set view immediately (radians); roll (radians) and look (a point, or null for the target) are for scripted shots */
    place({ yaw, pitch, distance, target, fov, roll, look } = {}) {
      for (const o of [this.goal, this.state]) {
        if (yaw !== undefined) o.yaw = yaw;
        if (pitch !== undefined) o.pitch = pitch;
        if (distance !== undefined) o.distance = distance;
        if (target !== undefined) o.target = [...target];
      }
      if (fov !== undefined) this.fov = fov;
      if (roll !== undefined) this.roll = roll;
      if (look !== undefined) this.look = look ? [...look] : null;
      this.moved = true;
    }
    bind(el) {
      el.style.touchAction = 'none';
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey });
      });
      const up = (e) => { this.pointers.delete(e.pointerId); this.pinch = null; };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointermove', (e) => {
        const p = this.pointers.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (this.pointers.size >= 2) {
          const pts = [...this.pointers.values()];
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (this.pinch) this.zoom(Math.log(this.pinch / Math.max(1, d)));
          this.pinch = d;
          return;
        }
        if ((p.button === 2 || p.shift) && this.config.pan) this.panBy(dx, dy);
        else {
          const alt = this.state.distance - this.config.surfaceRadius;
          const k = clamp(alt / (this.config.distance - this.config.surfaceRadius || 1), this.config.minRotate ?? 0.04, 1) * 0.0052;
          this.goal.yaw -= dx * k;
          this.goal.pitch = clamp(this.goal.pitch + dy * k, -89 * DEG, 89 * DEG);
        }
        this.moved = true;
      });
      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 600 : 1;
        this.zoom(clamp(e.deltaY * unit, -400, 400) * 0.0016);
      }, { passive: false });
      el.addEventListener('dblclick', () => this.reset());
    }
    zoom(amount) {
      const s = this.config.surfaceRadius;
      const alt = Math.max(1e-4, this.goal.distance - s);
      this.goal.distance = clamp(s + alt * Math.exp(amount), this.config.minDistance, this.config.maxDistance);
      this.moved = true;
    }
    panBy(dx, dy) {
      const b = this.basis();
      const k = this.state.distance * Math.tan((this.fov * DEG) / 2) * 2 / Math.max(1, this.element.clientHeight);
      this.goal.target = v3.add(this.goal.target, v3.add(v3.scale(b.right, -dx * k), v3.scale(b.up, dy * k)));
      this.moved = true;
    }
    /** advance damping; returns true if the view changed this frame */
    update(dt) {
      const a = 1 - Math.exp(-dt * 12);
      const s = this.state, g = this.goal;
      let delta = 0;
      for (const k of ['yaw', 'pitch', 'distance']) {
        const d = (g[k] - s[k]) * a;
        s[k] += d;
        delta += Math.abs(d) / (k === 'distance' ? Math.max(0.05, s.distance - this.config.surfaceRadius) : 1);
      }
      const t = v3.lerp(s.target, g.target, a);
      delta += v3.len(v3.sub(t, s.target));
      s.target = t;
      const moved = this.moved || delta > 2e-5;
      this.moved = false;
      return moved;
    }
    basis() {
      const s = this.state;
      // optional renderer-defined camera path (cameraDefaults().rig): returns {position, forward, right, up, fov, rigged}
      if (this.config.rig) {
        const r = this.config.rig(s, this.fov);
        if (r) return r;
      }
      const offset = v3.scale(v3.fromAzEl(s.yaw, s.pitch), s.distance);
      const position = v3.add(s.target, offset);
      const forward = v3.normalize(v3.sub(this.look || s.target, position));
      let right = v3.normalize(v3.cross(forward, [0, 1, 0]));
      let up = v3.cross(right, forward);
      if (!this.roll && !this.look) return { position, forward, right, up };
      if (this.roll) { // bank: turn right and up about the view axis
        const c = Math.cos(this.roll), n = Math.sin(this.roll);
        [right, up] = [v3.add(v3.scale(right, c), v3.scale(up, n)), v3.sub(v3.scale(up, c), v3.scale(right, n))];
      }
      return { position, forward, right, up, aimed: true };
    }
    /** full per-frame camera description; jitter in pixels */
    frame(width, height, jitter = [0, 0]) {
      const b = this.basis();
      const aspect = width / height;
      const fovY = (b.fov ?? this.fov) * DEG;
      const alt = Math.max(1e-4, this.state.distance - this.config.surfaceRadius);
      const near = this.config.near ?? Math.max(0.0005, alt * 0.05);
      const far = this.config.far ?? this.state.distance * 4 + 100;
      const view = b.rigged || b.aimed ? m4.lookAt(b.position, v3.add(b.position, b.forward), b.up) : m4.lookAt(b.position, this.state.target, [0, 1, 0]);
      const proj = m4.perspective(fovY, aspect, near, far);
      proj[8] += (2 * jitter[0]) / width;
      proj[9] += (2 * jitter[1]) / height;
      const viewProj = m4.mul(proj, view);
      return {
        pos: b.position, forward: b.forward, right: b.right, up: b.up,
        fovY, tanHalfFov: Math.tan(fovY / 2), aspect, near, far,
        view, proj, viewProj, invViewProj: m4.invert(viewProj),
        distance: this.state.distance, target: [...this.state.target],
      };
    }
  }

  WS.core.OrbitCamera = OrbitCamera;
})();
