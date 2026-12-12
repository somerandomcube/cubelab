// Observer: any front-end's pose + layer + colour reads → the decoder's per-frame Observation.
//
// Colour reads are re-indexed into world-snapped slots (U = facing up, F = facing you).
// This is invariant to which of the 24 symmetric poses the tracker picked, so a tracker that
// re-acquires the cube in a "different" but equivalent orientation can't corrupt the reads.

import * as C from '../cube/cube.js';
import { snap, mul, transpose, angleBetween } from './orient.js';
import { logTable } from '../decode/beam.js';
import { ColourAdapter } from './colouradapt.js';
import { frameDt, hazard, Hold, REF_DT } from './timebase.js';

export class Observer {
  /** colour: the calibrated ColourModel — when given (and adapt isn't false), colours are re-read
   *  under lighting adapted from the visible centres (track/colouradapt.js) */
  /** Defaults = the old frame-based behaviour in camera time (3 frames at 60 fps = 50 ms, ≥ 2 frames),
   *  colours may still propose a rotation (rotIdleP 0.04). The stricter gate (120 ms + motion ≥ 1.5,
   *  a lost gap or a 700 ms hold; rotIdleP 0.002) did not reduce invented rotations or flips on the
   *  user's clips (stress benchmark, docs/camera-cube-invariance.md §3), drops reads for up to 700 ms
   *  while a rotation is pending, and together with the blur gate took Cubed Core with a turned camera
   *  from 5/6 to 0/6 exact. Kept as options.
   *  rotConfirmMs: camera time the cube must look turned to another 90° orientation before that
   *  counts as a rotation (was 3 frames: 50 ms at 60 fps but 150 ms at 20 fps). A rotation also needs
   *  the whole cube to have MOVED (rotMotion, the front-end's frame motion score, within rotWindowMs),
   *  or the cube to have been lost for ≥ rotGapMs just before (a fast rotation blurs it away), or the
   *  new orientation to hold for rotLongMs: a pose glitch on a still cube is never a rotation.
   *  rotIdleP: P(rotation) on frames without a confirmed one (the decoder may not flip the cube on
   *  colours alone). idleP is per frame at 60 fps and converted to the real frame interval;
   *  evidenceGamma: each frame's colour evidence × (dt / 16.7 ms)^gamma, capped at evidenceMax, so the
   *  evidence per second doesn't fall with the frame rate. */
  /** colourSource: 'net' = the network's own colour (a network with a colour head), 'gauss' = the
   *  calibrated colours (adapted from the centres), 'fuse' = both multiplied, 'auto' = net when the
   *  network has a colour head, else gauss */
  constructor(cam, { idleP = 0.04, hystDeg = 12, maxEventP = 0.6, maxW = 0.97, obsScale = 1, colour = null, adapt = true, rotConfirm = null,
    rotConfirmMs = 50, rotMotion = 0, rotTurnContrast = null, rotWindowMs = 500, rotGapMs = 150, rotLongMs = 700, rotIdleP = 0.04, evidenceGamma = 0, evidenceMax = 3,
    colourSource = 'auto', lWeight = 1, traceAngles = false } = {}) {
    this.cam = cam; this.traceAngles = traceAngles;
    this.adapter = colour && adapt ? new ColourAdapter(colour, { lWeight }) : null;
    this.RwcT = transpose(cam.Rwc);
    this.prevS = null; this.prevW = null; this.pending = 0;
    this.idleP = idleP; this.hystDeg = hystDeg; this.maxEventP = maxEventP; this.maxW = maxW; this.obsScale = obsScale;
    this.colourSource = colourSource;
    // rotConfirm (frames, older callers) → a time at ~25 fps
    this.rotHold = new Hold(rotConfirm != null ? rotConfirm * 40 : rotConfirmMs, rotConfirm != null ? Math.min(2, rotConfirm) : 2);
    Object.assign(this, { rotMotion, rotTurnContrast, rotWindowMs, rotGapMs, rotLongMs, rotIdleP, evidenceGamma, evidenceMax });
    this.prevT = null; this.lastOkT = null; this.candGap = 0; this.motionLog = [];
    this.stats = { rotations: 0, glitches: 0 };
  }

  /** fe: output of FrontEndA.process (or any front-end with the same shape); centreColour[f]: the
   *  tracked colour of the centre on world face f (for colour adaptation) */
  toObs(fe, t, { centreColour = null } = {}) {
    const dt = frameDt(t, this.prevT);
    this.prevT = t;
    const idle = hazard(this.idleP, dt);
    const none = () => ({ t, dt, L: new Float32Array(54 * 6), vis: new Int16Array(0), pEvent: idle, rotP: this.rotIdleP, nVis: 0 });
    // frame motion per 40 ms (front-end B): 0.3–0.8 on a still cube in the user's clips, ≥ 1.2 while turning
    if (fe.ok && fe.quality && fe.quality.m40 != null) {
      this.motionLog.push([t, fe.quality.m40, fe.quality.layerTurn ?? 0]);
      while (this.motionLog.length && this.motionLog[0][0] < t - 2000) this.motionLog.shift();
    }
    const okBefore = this.lastOkT;
    if (fe.ok) this.lastOkT = t;
    // Cube not found: no reads — but the orientation choice is kept, so the cube found again
    // continues where it was (re-snapping from scratch after a lost frame could silently relabel
    // every slot by 90°, which the decoder can only explain with an invented rotation).
    if (!fe.ok) return none();
    const Rw = mul(this.RwcT, fe.R);                 // body → world (front-end's body frame this frame)
    // World-snapped orientation WITH hysteresis. The front-end may pick a different (symmetric)
    // body frame every frame (front-end B re-anchors to the camera each frame), so the previous
    // choice is carried over through the frame-to-frame body change Δ, and kept unless the cube
    // is now clearly closer (by hystDeg) to another 90° orientation. Without this, pose jitter
    // near a 45° boundary flips every slot and the decoder invents rotations.
    let S = snap(Rw);
    let rotated = false;
    if (this.prevS && this.prevW && !fe.reacquired) {
      const Delta = snap(mul(transpose(Rw), this.prevW)).R;   // body(k-1) → body(k)
      const keep = mul(this.prevS, transpose(Delta));          // last frame's choice, in this body frame
      const a = angleBetween(keep, Rw);
      (this.angleLog ||= []).push([t, a]);
      if (this.traceAngles) { const tr = (this.stats.angleTrace ||= []); if (tr.length < 5000) tr.push([Math.round(t), Math.round(a), Math.round(S.angle ?? -1)]); }
      while (this.angleLog.length && this.angleLog[0][0] < t - 2000) this.angleLog.shift();
      if (a < 45 + this.hystDeg) { S = { R: keep, angle: a }; this.rotHold.reset(); }
      else {
        // Turned to another orientation — a rotation only if it STAYS turned for rotConfirmMs and the
        // cube really moved. On the user's clips the pose sometimes jumped 60°+ for a frame or two
        // (fingers over the stickers) and every jump became an invented x/y/z; a real rotation is a
        // motion of the whole cube that stays. Until confirmed, the frame's reads are dropped (its
        // slot labels are suspect).
        if (this.rotHold.since === null) this.candGap = okBefore === null ? 0 : t - okBefore;
        const held = this.rotHold.push(true, t);
        if (!held) return { ...none(), suspect: true };
        const from = this.rotHold.since - this.rotWindowMs;
        // rotTurnContrast (off by default): let motion confirm a rotation only if no single layer was
        // turning (one layer of an axis moving, another still). Tried against check 08-48, where the
        // pose swung 50–90° mid-R-turn: its contrast was 0.30, under any bar that kept real rotations,
        // and at 0.35 it turned the synthetic CFOP solve's y rotations (right after a turn) into
        // D' E' U-style layer moves. Kept for experiments.
        let moved = 0, turn = 0;
        for (const [tm, m, lt] of this.motionLog) if (tm >= from) { if (m > moved) moved = m; if (lt > turn) turn = lt; }
        const byMotion = moved >= this.rotMotion && (this.rotTurnContrast == null || turn < this.rotTurnContrast);
        const ok = byMotion || this.candGap >= this.rotGapMs || this.rotHold.heldMs >= this.rotLongMs;
        if (!ok) { this.stats.glitches++; return { ...none(), suspect: true }; }
        (this.stats.rotLog ||= []).push({ t, gap: this.candGap, moved: +moved.toFixed(2), turn: +turn.toFixed(2), held: this.rotHold.heldMs, angle: +a.toFixed(0), trail: this.angleLog.filter(([tm]) => tm >= t - 800).map(([tm, x]) => [Math.round(tm), Math.round(x)]) });
        rotated = true; this.rotHold.reset(); this.stats.rotations++;
      }
    }
    this.prevS = S.R; this.prevW = Rw;
    const slot = C.slotMap(S.R);
    const P = new Float32Array(54 * 6), w = new Float32Array(54);
    let shifts = null;
    if (this.adapter && centreColour) { this.adapter.update(fe.reads, slot, centreColour, dt); shifts = this.adapter.shifts(); }
    for (let j = 0; j < 54; j++) {
      const r = fe.reads[slot[j]];
      if (!r) continue;
      w[j] = Math.min(this.maxW, r.w);
      const pG = shifts && r.lab ? this.adapter.classify(r.lab, shifts) : r.p;
      const src = this.colourSource === 'auto' ? (r.pNet ? 'net' : 'gauss') : this.colourSource;
      let p = pG;
      if (src === 'net' && r.pNet) p = r.pNet;
      else if (src === 'fuse' && r.pNet) { const q = r.pNet.map((v, c) => v * pG[c]); const z = q.reduce((a, b) => a + b, 0) || 1; p = q.map((v) => v / z); }
      for (let c = 0; c < 6; c++) P[j * 6 + c] = p[c];
    }
    const { L, vis } = logTable(P, w, this.obsScale);
    let pEvent = idle, axisP = null, rotP = this.rotIdleP, t0 = null, pDouble = 0;
    const dtScale = this.evidenceGamma ? Math.min(this.evidenceMax, Math.max(1, dt / REF_DT)) ** this.evidenceGamma : 1;
    // completed layer turns
    for (const ev of fe.events || []) {
      const v = [Rw[ev.axis], Rw[3 + ev.axis], Rw[6 + ev.axis]];
      const ax = v.map(Math.abs).indexOf(Math.max(...v.map(Math.abs)));
      pEvent = this.maxEventP; axisP = [0.08, 0.08, 0.08]; axisP[ax] = 0.84; t0 = ev.t0;
      if (Math.abs(ev.q) >= 2) pDouble = 0.2;
    }
    // whole-cube orientation change (the hysteresis above decided the snap switched)
    if (rotated) { pEvent = Math.max(pEvent, this.maxEventP); rotP = 0.8; }
    // slot[j] = front-end body slot shown at world slot j; Rw/S (continuous / snapped body → world)
    // let the live 3D cube show the cube exactly as held: a world slot p sits at Rw·Sᵀ·p
    return { t, dt, dtScale, L, vis, pEvent, axisP, rotP, t0, pDouble, nVis: vis.length, snapAngle: S.angle, rotated, P, w, slot, Rw, S: S.R,
      quality: fe.quality || null };
  }
}
