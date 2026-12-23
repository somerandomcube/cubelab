// The live 3D cube: your cube's colours, its turns animated as you make them, and its tilt from the
// gyro. Drag to look from another side (the gyro keeps working), double-click to put the view back.

import { mat4, compile, mesh, quadGeom, cross } from '../camera/synth/gl.js';
import * as C from '../camera/cube/cube.js';
import { qmul, qaxis, qmat, slerp, qangle, qnorm, ORI } from './quat.js';

const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUV;
uniform mat4 uM, uVP; out vec3 vN, vP; out vec2 vUV;
void main() { vec4 w = uM * vec4(aPos, 1.0); vN = mat3(uM) * aNrm; vP = w.xyz; vUV = aUV; gl_Position = uVP * w; }`;
const FS = `#version 300 es
precision highp float;
in vec3 vN, vP; in vec2 vUV; uniform vec3 uColor, uEye; uniform int uKind; out vec4 o;
void main() {
  vec2 q = abs(vUV - 0.5) * 2.0; float r = uKind == 1 ? 0.24 : 0.16, e = uKind == 1 ? 0.95 : 1.0;
  vec2 d = q - vec2(e - r); float s = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
  if (uKind == 1 && s > 0.0) discard;
  vec3 n = normalize(vN), v = normalize(uEye - vP), L = normalize(vec3(0.3, 0.95, 0.55));
  float dif = 0.62 + 0.38 * max(dot(n, L), 0.0), sp = pow(max(dot(n, normalize(L + v)), 0.0), 40.0);
  float edge = uKind == 1 ? 1.0 - 0.22 * smoothstep(-0.14, 0.0, s) : 1.0;
  o = vec4(uColor * dif * edge + vec3(uKind == 1 ? 0.13 : 0.05) * sp, 1.0);
}`;
export const COLOURS = [[0.96, 0.96, 0.95], [0.85, 0.11, 0.15], [0.07, 0.68, 0.31], [0.98, 0.85, 0.1], [0.99, 0.49, 0.06], [0.1, 0.36, 0.88]];
const DARK = [0.06, 0.065, 0.08], GREY = [0.3, 0.32, 0.36];
const TILES = C.POS.map((p, i) => { const n = C.NORMAL[i], u = n[0] ? [0, 1, 0] : [1, 0, 0]; return { cubie: p.map((v, a) => Math.round((v - n[a]) / 2)), n, u, v: cross(n, u) }; });
const CUBIES = [];
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) CUBIES.push([x, y, z]);
const frame = (n, u, v, c, s) => [u[0] * s, u[1] * s, u[2] * s, 0, v[0] * s, v[1] * s, v[2] * s, 0, n[0], n[1], n[2], 0, c[0], c[1], c[2], 1];
const BODY = CUBIES.flatMap((c) => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((n) => { const u = n[0] ? [0, 1, 0] : [1, 0, 0]; return { cubie: c, m: frame(n, u, cross(n, u), c.map((v, a) => v + n[a] * 0.49), 0.985) }; }));
const VIEW0 = { yaw: -32, pitch: 27 };
const LAG = 220; // ms: a turn the picture is this far behind on is shown done

export class CubeView {
  /** opts.home: orientation shown without a gyro; opts.mask: Uint8Array(54) of stickers to grey out;
   *  opts.manual: nothing moves by itself, pictures only come from pose() at the canvas's own size (videos) */
  constructor(canvas, { turnMs = 90, home = 0, drag = true, mask = null, yaw = VIEW0.yaw, pitch = VIEW0.pitch, manual = false } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: manual });
    if (!gl) throw new Error('WebGL2 unavailable');
    Object.assign(this, { gl, canvas, turnMs, mask, yaw, pitch, yaw0: yaw, pitch0: pitch, state: C.solved(), queue: [], anim: null, dirty: true, last: 0, manual });
    this.q = ORI[home].q; this.target = this.q;
    this.prog = compile(gl, VS, FS); this.quad = mesh(gl, quadGeom());
    this.alive = true;
    if (manual) return;
    const loop = (now) => { if (!this.alive) return; if (canvas.isConnected) this.step(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    this.ro = new ResizeObserver(() => { this.dirty = true; }); this.ro.observe(canvas);
    if (drag) this._drag();
  }
  _drag() {
    const c = this.canvas; let p = null;
    c.style.touchAction = 'none'; c.style.cursor = 'grab';
    c.addEventListener('pointerdown', (e) => { p = [e.clientX, e.clientY, this.yaw, this.pitch]; c.setPointerCapture(e.pointerId); c.style.cursor = 'grabbing'; });
    c.addEventListener('pointermove', (e) => { if (!p) return; this.yaw = p[2] - (e.clientX - p[0]) * 0.5; this.pitch = Math.max(-89, Math.min(89, p[3] + (e.clientY - p[1]) * 0.5)); this.dirty = true; });
    const up = () => { p = null; c.style.cursor = 'grab'; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('dblclick', () => { this.yaw = this.yaw0; this.pitch = this.pitch0; this.dirty = true; });
  }
  /** jump to a state, no animation */
  set(state) { this.state = state.slice(); this.queue = []; this.anim = null; this.dirty = true; }
  /** one quarter turn in the cube's own frame ("R", "R'") */
  turn(m) {
    const before = this.queue.length ? this.queue[this.queue.length - 1].after : this.anim ? this.anim.after : this.state;
    const dir = m.length > 1 ? -1 : 1;
    this.queue.push({ before, after: C.apply(before, m[0], dir), f: m[0], dir, at: performance.now() }); this.dirty = true;
    if (document.hidden) { this.set(this.queue[this.queue.length - 1].after); }
  }
  /** draw one picture now: `state` held at `q`, with layer `face` part of the way round (`quarters` signed quarter turns) */
  pose(state, q, face = null, quarters = 0) {
    this.state = state; this.q = this.target = q; const d = face && C.MOVE_DEFS[face];
    this.draw(d && quarters ? { ...d, m: mat4.fromRot3(qmat(qaxis(d.axis, d.dir * 90 * quarters))), state } : null);
  }
  orient(q, now = false) { this.target = q; if (now) this.q = q; this.dirty = true; }
  step(now) {
    const dt = Math.min(100, now - this.last); this.last = now;
    if (qangle(this.q, this.target) > 0.05) { this.q = qnorm(slerp(this.q, this.target, 1 - Math.exp(-dt / 55))); this.dirty = true; }
    let turn = null;
    // Each turn plays from when it came in (or when the one before ended), on the clock, not one per picture: a
    // busy page that draws few pictures used to fall further behind with every turn, and the cube kept turning after
    // the solve was over. Turns waiting go faster, and one that came in more than LAG ms ago is shown done at once.
    for (;;) {
      if (!this.anim && this.queue.length) { const q = this.queue.shift(); this.anim = { ...q, t0: Math.max(this.end || 0, q.at), dur: this.turnMs / (1 + this.queue.length) }; }
      if (!this.anim) break;
      this.dirty = true;
      const p = (now - this.anim.t0) / this.anim.dur;
      if (p >= 1 || now - this.anim.at > LAG) { this.state = this.anim.after; this.end = Math.min(now, this.anim.t0 + this.anim.dur); this.anim = null; continue; }
      const d = C.MOVE_DEFS[this.anim.f], e = Math.max(0, p); turn = { ...d, m: mat4.fromRot3(qmat(qaxis(d.axis, d.dir * this.anim.dir * 90 * (1 - (1 - e) ** 2)))), state: this.anim.before };
      break;
    }
    if (this.dirty) { this.dirty = false; this.draw(turn); }
  }
  draw(turn = null) {
    const { gl, canvas: c } = this, dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.manual ? c.width : Math.max(1, Math.round(c.clientWidth * dpr)), h = this.manual ? c.height : Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.prog.p); const u = this.prog.u;
    const ya = (this.yaw * Math.PI) / 180, pi = (this.pitch * Math.PI) / 180, D = 11.5 / Math.min(1, (w / h) * 1.02);
    const eye = [-Math.sin(ya) * Math.cos(pi) * D, Math.sin(pi) * D, Math.cos(ya) * Math.cos(pi) * D];
    gl.uniformMatrix4fv(u.uVP, false, mat4.mul(mat4.perspective(27, w / h, 1, 100), mat4.lookAt(eye, [0, 0, 0], [0, 1, 0]))); gl.uniform3fv(u.uEye, eye);
    const base = mat4.fromRot3(qmat(this.q)), moving = turn && mat4.mul(base, turn.m);
    const place = (cb) => (turn && turn.layers.includes(cb[turn.axis]) ? moving : base);
    const s = turn ? turn.state : this.state;
    gl.bindVertexArray(this.quad.vao);
    gl.uniform3fv(u.uColor, DARK); gl.uniform1i(u.uKind, 0);
    for (const b of BODY) { gl.uniformMatrix4fv(u.uM, false, mat4.mul(place(b.cubie), b.m)); gl.drawArrays(gl.TRIANGLES, 0, this.quad.count); }
    gl.uniform1i(u.uKind, 1);
    TILES.forEach((t, i) => {
      gl.uniform3fv(u.uColor, this.mask && this.mask[i] ? GREY : COLOURS[s[i]]);
      gl.uniformMatrix4fv(u.uM, false, mat4.mul(place(t.cubie), frame(t.n, t.u, t.v, t.cubie.map((v, a) => v + t.n[a] * 0.5), 0.93)));
      gl.drawArrays(gl.TRIANGLES, 0, this.quad.count);
    });
    gl.bindVertexArray(null);
  }
  destroy() { this.alive = false; this.ro?.disconnect(); const x = this.gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
}
