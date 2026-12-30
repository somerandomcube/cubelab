// Live 3D cube for Camera Cube: shows the tracked cube the way you are holding it, every frame.
//
// Two inputs per analysed frame (LiveView.update):
//   • the tracked state (decoder's best hypothesis) — colours at the world-snapped slots, and
//     the decoder node it ends on, so turns it just added can be animated;
//   • the measured pose — Rw (cube body → world, continuous, from the network + PnP) and S (the
//     snapped 90° orientation the observer filed this frame's reads under).
// A sticker at world-snapped slot p sits physically at Rw · Sᵀ · p. Rw is continuous (no 90°
// jumps), so smoothing it between camera frames can never spin the cube; S only relabels the
// state when you rotate the cube, and the state rotates with it in the same frame.
//
// World frame: x → your right, y → up, z → toward you. "Your view" looks at the cube from where
// your eyes are (behind and above it); "camera view" from where the camera is.

import { mat4, compile, mesh, boxGeom, quadGeom, sub, cross, norm } from '../synth/gl.js';
import { POS, NORMAL, MOVE_DEFS, isRotation, apply } from '../cube/cube.js';

const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUV;
uniform mat4 uM, uVP;
out vec3 vN; out vec2 vUV;
void main() { vN = mat3(uM) * aNrm; vUV = aUV; gl_Position = uVP * uM * vec4(aPos, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec3 vN; in vec2 vUV;
uniform vec3 uColor; uniform int uKind; uniform vec3 uLight; uniform float uAlpha;
out vec4 o;
void main() {
  if (uKind == 1) {   // rounded tile (stickerless cube): discard outside a rounded square
    vec2 q = abs(vUV - 0.5) * 2.0;
    vec2 d = q - vec2(0.92 - 0.2);
    if (length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.2 > 0.0) discard;
  }
  vec3 n = normalize(vN);
  float l = 0.42 + 0.58 * max(dot(n, uLight), 0.0);
  o = vec4(uColor * l, uAlpha);
}`;

// display colours (sRGB) for colour indices 0..5 = the solved cube's U R F D L B
const PALETTE = [[0.95, 0.95, 0.93], [0.86, 0.1, 0.14], [0.1, 0.72, 0.32], [0.98, 0.86, 0.1], [1, 0.5, 0.08], [0.1, 0.38, 0.9]];
const PLASTIC = [0.07, 0.07, 0.08];

// tile frames: cubie (integer coords), normal, and an in-plane axis
const TILES = POS.map((p, i) => {
  const n = NORMAL[i];
  const cubie = p.map((v, a) => Math.round((v - n[a]) / 2));
  const u = n[0] ? [0, 1, 0] : [1, 0, 0];
  return { cubie, n, u, v: cross(n, u) };
});
const CUBIES = [];
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) CUBIES.push([x, y, z]);

// ---- small rotation helpers (row-major 3×3 ↔ quaternion [w, x, y, z]) ----
function quatFrom(R) {
  const [a, b, c, d, e, f, g, h, k] = R, tr = a + e + k;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [s / 4, (h - f) / s, (c - g) / s, (d - b) / s]; }
  else if (a > e && a > k) { const s = Math.sqrt(1 + a - e - k) * 2; q = [(h - f) / s, s / 4, (b + d) / s, (c + g) / s]; }
  else if (e > k) { const s = Math.sqrt(1 + e - a - k) * 2; q = [(c - g) / s, (b + d) / s, s / 4, (f + h) / s]; }
  else { const s = Math.sqrt(1 + k - a - e) * 2; q = [(d - b) / s, (c + g) / s, (f + h) / s, s / 4]; }
  const l = Math.hypot(...q); return q.map((v) => v / l);
}
function matFrom([w, x, y, z]) {
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
}
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map((v) => -v); d = -d; }
  if (d > 0.9995) { const q = a.map((v, i) => v + (b[i] - v) * t); const l = Math.hypot(...q); return q.map((v) => v / l); }
  const th = Math.acos(d), s = Math.sin(th);
  return a.map((v, i) => (Math.sin((1 - t) * th) * v + Math.sin(t * th) * b[i]) / s);
}
const mul3 = (A, B) => { const C = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]; return C; };
const T3 = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const quatMul = ([a1, b1, c1, d1], [a2, b2, c2, d2]) => [a1 * a2 - b1 * b2 - c1 * c2 - d1 * d2, a1 * b2 + b1 * a2 + c1 * d2 - d1 * c2,
  a1 * c2 - b1 * d2 + c1 * a2 + d1 * b2, a1 * d2 + b1 * c2 - c1 * b2 + d1 * a2];
const quatConj = ([w, x, y, z]) => [w, -x, -y, -z];
const angDeg = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180 / Math.PI;
// the 24 cube rotations as quaternions (to snap a relabelling to an exact 90° multiple)
const ROT24 = (() => {
  const out = [], h = Math.SQRT1_2;
  const up = [[1, 0, 0, 0], [h, h, 0, 0], [0, 1, 0, 0], [h, -h, 0, 0], [h, 0, 0, h], [h, 0, 0, -h]];
  const spin = [[1, 0, 0, 0], [h, 0, h, 0], [0, 0, 1, 0], [h, 0, -h, 0]];
  for (const b of up) for (const sp of spin) out.push(quatMul(b, sp));
  return out;
})();
const snapQuat = (q) => ROT24.reduce((best, r) => (angDeg(r, q) < angDeg(best, q) ? r : best), ROT24[0]);
/** is a an ancestor of (or equal to) b, within depth steps of the decoder's node chain? */
const isAncestor = (a, b, depth) => { for (let n = b, k = 0; n && k <= depth; n = n.parent, k++) if (n === a) return true; return false; };
function axisRot4(axis, deg) {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  if (axis === 0) return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
  if (axis === 1) return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

export class LiveCubeView {
  /** canvas: a <canvas> sized by CSS; opts.view 'you' | 'camera'; opts.cam (CameraModel) for the camera view */
  /** Pose filtering (measured on the user's clips, held still: orientation jumps > 20° came from poses on
   *  few stickers, median 7 vs 13, and a poor fit, 6.7 px vs 4.1): minCorr / maxRms reject those,
   *  a jump bigger than jumpDeg must last jumpMs of camera time (and 2+ frames), and a One-Euro filter
   *  (minCutoff Hz + beta per °/s, already time-based) smooths hard while the cube is still and lightly
   *  while it turns. switchMs: camera time the decoder must prefer a different reading before the
   *  cube shown changes (no flicker). Both were 3 frames: 50 ms at 60 fps, 150 ms at 20 fps. */
  constructor(canvas, { view = 'you', cam = null, smoothMs = 30, turnMs = 110, minCorr = 8, maxRms = 6, maxRmsRel = 0.032, jumpDeg = 40,
    minCutoff = 0.8, beta = 0.012, switchMs = 110, jumpMs = 110 } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl; this.canvas = canvas; this.view = view; this.cam = cam;
    this.smoothMs = smoothMs; this.turnMs = turnMs;
    Object.assign(this, { minCorr, maxRms, maxRmsRel, jumpDeg, minCutoff, beta, switchMs, jumpMs });
    this.prog = compile(gl, VS, FS);
    this.box = mesh(gl, boxGeom()); this.quad = mesh(gl, quadGeom());
    this.reset(null);
    this.running = true;
    const loop = (now) => { if (!this.running) return; this.draw(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  /** Forget the motion history (new attempt). state: Uint8Array(54) or null (solved). */
  reset(state) {
    this.shown = state ? state.slice() : Uint8Array.from({ length: 54 }, (_, i) => (i / 9) | 0);
    this.S = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    // Q = Rw·Sᵀ: world-snapped state frame → world. Unlike Rw it doesn't change when the network
    // re-picks its own body frame (every time the cube passes 45° to the camera); it turns by 90° only
    // when the cube is rotated, together with the state. qF: One-Euro filtered Q, qShown: drawn.
    this.qTarget = null; this.qShown = null; this.qF = null; this.tF = null; this.speedF = 0; this.jumpRun = 0; this.jumpT = null; this.qRaw = null;
    this.lastNode = null; this.queue = []; this.anim = null; this.pend = null; this.final = null;
    this.tracked = false; this.lastPoseT = -1e9; this.alpha = 1;
    this.stats = { anims: 0, snaps: 0, flips: 0, rejected: 0, heldJumps: 0 };
  }

  /**
   * One analysed frame. { state, node, S, Rw, ok, rotated, nCorr, rms, t }: node = the decoder node the
   * best path ends on (BeamDecoder hist); S/Rw/rotated from the observer (absent when the cube
   * wasn't found or the frame is suspect); nCorr / rms = stickers the pose rests on / its fit (px).
   */
  update({ state, node, S, Rw, ok, rotated = false, nCorr = 99, rms = 0, size = 0, t = performance.now() }) {
    this.tracked = !!ok;
    // fit error relative to the cube's size in the picture when known (size = tracking box, px): a cube
    // held close shows the same angular error as more pixels (the user's live session: box ~450 px,
    // 6 px absolute rejected half of all frames); else the absolute limit measured on ~200 px boxes
    const fitOk = size > 0 ? (rms ?? 0) / size <= this.maxRmsRel : (rms ?? 0) <= this.maxRms;
    if (ok && Rw && S) this._pose(mul3(Rw, T3(S)), { rotated, good: nCorr >= this.minCorr && fitOk, t });
    // The state shown. Turns the best path adds on top of what is on screen are animated. Any other
    // change (the decoder changed its mind) waits until the decoder has preferred it for switchMs
    // frames, so a reading that flickers for a frame or two never reaches the screen; except with
    // a rotation, which must change together with Q (they describe the same 90° relabelling).
    const added = [];
    let n = node, found = node === this.lastNode;
    while (!found && n && added.length < 4) { added.unshift(n); n = n.parent; found = n === this.lastNode; }
    const turnsOnly = found && added.every((a) => !isRotation(a.face));
    if (found && added.length && turnsOnly && !rotated) {
      let s = this.queue.length ? this.queue[this.queue.length - 1].after : this.anim ? this.anim.after : this.shown;
      for (const m of added) { const after = apply(s, m.face, m.amount); this.queue.push({ before: s, after, m }); s = after; }
      this.final = state.slice();
      this.stats.anims += added.length;
      this.lastNode = node; this.pend = null;
    } else if (!found || added.length) {
      const prev = this.final || this.shown;
      const differs = prev.some((v, i) => v !== state[i]);
      if (!differs) { this.lastNode = node; this.pend = null; return; }
      // same reading as last frame's candidate (or one that grew from it)?
      if (this.pend && isAncestor(this.pend.node, node, 6)) this.pend.count++;
      else this.pend = { node, count: 1, t };
      if (!rotated && (this.pend.count < 2 || t - this.pend.t < this.switchMs)) return;
      this.stats.snaps++; if ([4, 13, 22, 31, 40, 49].some((i) => prev[i] !== state[i])) this.stats.flips++;
      this.queue = []; this.anim = null; this.shown = state.slice(); this.final = null;
      this.lastNode = node; this.pend = null;
    } else this.pend = null;
  }

  /** feed one measured Q (see reset) through the quality gate, the jump check and the One-Euro filter */
  _pose(Q, { rotated, good, t }) {
    const q = quatFrom(Q);
    if (rotated && this.qF && this.qRaw) {
      // the cube was rotated: Q turned by a 90° relabelling; carry the filter over the same
      // relabelling (otherwise it would swing the drawing through 90°)
      const Js = snapQuat(quatMul(quatConj(this.qRaw), q));
      this.qF = quatMul(this.qF, Js); this.qShown = quatMul(this.qShown, Js); this.qTarget = this.qF;
    }
    this.qRaw = q;
    if (!good) { this.stats.rejected++; return; }
    this.lastPoseT = performance.now();
    if (!this.qF) { this.qF = q; this.qShown = q; this.qTarget = q; this.tF = t; return; }
    const a = angDeg(q, this.qF), dt = Math.min(0.25, Math.max(0.01, (t - this.tF) / 1000));
    if (a > this.jumpDeg) {   // not (yet) a real move: it has to stay for jumpMs
      if (this.jumpT === null) this.jumpT = t;
      if (++this.jumpRun < 2 || t - this.jumpT < this.jumpMs) { this.stats.heldJumps++; return; }
    }
    this.jumpRun = 0; this.jumpT = null;
    const lp = (cut) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
    this.speedF += lp(1) * (a / dt - this.speedF);
    this.qF = slerp(this.qF, q, lp(this.minCutoff + this.beta * this.speedF));
    this.qTarget = this.qF; this.tF = t;
  }

  _vp(aspect) {
    const P = mat4.perspective(26, aspect, 1, 100);
    if (this.view === 'camera' && this.cam) {
      // the calibrated camera: Rwc = world → camera (OpenCV: x right, y down, z forward), so its
      // rows are the camera axes in world coordinates; the cube sits on its optical axis
      const R = this.cam.Rwc;
      const fwd = [R[6], R[7], R[8]], up = [-R[3], -R[4], -R[5]];
      const eye = fwd.map((v) => -v * 12.2);   // same distance as your view (the cube stays the same size)
      return mat4.mul(P, mat4.lookAt(eye, [0, 0, 0], up));
    }
    return mat4.mul(P, mat4.lookAt([0, 6.2, 10.5], [0, -0.2, 0], [0, 1, 0]));
  }

  draw(now) {
    const gl = this.gl, c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    // ease the shown orientation toward the measured one (frame-rate independent)
    const dt = Math.min(100, now - (this.lastDraw || now)); this.lastDraw = now;
    if (this.qTarget) this.qShown = slerp(this.qShown, this.qTarget, 1 - Math.exp(-dt / this.smoothMs));
    // layer-turn animation queue: faster when several turns are waiting
    if (!this.anim && this.queue.length) { this.anim = { ...this.queue.shift(), t0: now }; }
    let turn = null;
    if (this.anim) {
      const dur = this.turnMs / Math.max(1, this.queue.length + 1);
      const p = Math.min(1, (now - this.anim.t0) / dur);
      if (p >= 1) {
        this.shown = this.anim.after; this.anim = null;
        if (!this.queue.length && this.final) { this.shown = this.final; this.final = null; }
      } else {
        const d = MOVE_DEFS[this.anim.m.face], e = 1 - (1 - p) * (1 - p);   // ease out
        turn = { axis: d.axis, layers: d.layers, deg: d.dir * this.anim.m.amount * 90 * e, state: this.anim.before };
      }
    }
    const state = turn ? turn.state : this.shown;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.prog.p);
    const u = this.prog.u;
    gl.uniformMatrix4fv(u.uVP, false, this.vp = this._vp(w / h));
    gl.uniform3fv(u.uLight, norm([0.35, 0.9, 0.6]));
    // lost for a while (not a dropped frame or two): keep the last pose and fade the cube gently
    const want = performance.now() - this.lastPoseT < 1000 ? 1 : 0.6;
    this.alpha += (want - this.alpha) * Math.min(1, dt / 250);
    gl.uniform1f(u.uAlpha, this.alpha);
    const base = mat4.fromRot3(this.qShown ? matFrom(this.qShown) : [1, 0, 0, 0, 1, 0, 0, 0, 1]);   // world-snapped state frame → world
    const layerM = (cubie) => (turn && turn.layers.includes(cubie[turn.axis]) ? axisRot4(turn.axis, turn.deg) : null);
    const drawM = (geo, m, col, kind) => {
      gl.uniformMatrix4fv(u.uM, false, m); gl.uniform3fv(u.uColor, col); gl.uniform1i(u.uKind, kind);
      gl.bindVertexArray(geo.vao); gl.drawArrays(gl.TRIANGLES, 0, geo.count);
    };
    for (const cb of CUBIES) {
      const L = layerM(cb), M0 = mat4.mul(mat4.translate(cb), mat4.scale([0.98, 0.98, 0.98]));
      drawM(this.box, mat4.mul(base, L ? mat4.mul(L, M0) : M0), PLASTIC, 0);
    }
    for (let i = 0; i < 54; i++) {
      const t = TILES[i], L = layerM(t.cubie);
      const ctr = t.cubie.map((v, a) => v + t.n[a] * 0.495);
      const B = [t.u[0], t.u[1], t.u[2], 0, t.v[0], t.v[1], t.v[2], 0, t.n[0], t.n[1], t.n[2], 0, ctr[0], ctr[1], ctr[2], 1];
      const M0 = mat4.mul(B, mat4.scale([0.96, 0.96, 1]));
      drawM(this.quad, mat4.mul(base, L ? mat4.mul(L, M0) : M0), PALETTE[state[i]], 1);
    }
    gl.bindVertexArray(null);
  }

  destroy() { this.running = false; }
}

/** Is WebGL2 available here (else the page keeps the plain twisty player)? */
export function webgl2Available() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

// exported for tests
export const _internal = { quatFrom, matFrom, slerp, sub, quatMul, snapQuat, angDeg, ROT24 };
