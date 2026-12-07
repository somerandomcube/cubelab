// Observer: any front-end's pose + layer + colour reads → the decoder's per-frame Observation.
//
// Colour reads are re-indexed into world-snapped slots (U = facing up, F = facing you).
// This is invariant to which of the 24 symmetric poses the tracker picked, so a tracker that
// re-acquires the cube in a "different" but equivalent orientation can't corrupt the reads.

import * as C from '../cube/cube.js';
import { snap, mul, transpose, angleBetween } from './orient.js';
import { logTable } from '../decode/beam.js';
import { ColourAdapter } from './colouradapt.js';

export class Observer {
  /** colour: the calibrated ColourModel — when given (and adapt isn't false), colours are re-read
   *  under lighting adapted from the visible centres (track/colouradapt.js) */
  /** rotConfirm: frames in a row the cube must look turned to another 90° orientation before
   *  that counts as a rotation (1 = at once) */
  /** colourSource: 'net' = the network's own colour (a network with a colour head), 'gauss' = the
   *  calibrated colours (adapted from the centres), 'fuse' = both multiplied, 'auto' = net when the
   *  network has a colour head, else gauss */
  constructor(cam, { idleP = 0.04, hystDeg = 12, maxEventP = 0.6, maxW = 0.97, obsScale = 1, colour = null, adapt = true, rotConfirm = 3,
    colourSource = 'auto' } = {}) {
    this.cam = cam;
    this.adapter = colour && adapt ? new ColourAdapter(colour) : null;
    this.RwcT = transpose(cam.Rwc);
    this.prevS = null; this.prevW = null; this.pending = 0;
    this.idleP = idleP; this.hystDeg = hystDeg; this.maxEventP = maxEventP; this.maxW = maxW; this.obsScale = obsScale;
    this.rotConfirm = rotConfirm; this.colourSource = colourSource;
  }

  /** fe: output of FrontEndA.process (or any front-end with the same shape); centreColour[f]: the
   *  tracked colour of the centre on world face f (for colour adaptation) */
  toObs(fe, t, { centreColour = null } = {}) {
    const none = () => ({ t, L: new Float32Array(54 * 6), vis: new Int16Array(0), pEvent: this.idleP, nVis: 0 });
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
      if (a < 45 + this.hystDeg) { S = { R: keep, angle: a }; this.pending = 0; }
      // Turned to another orientation — a rotation only if it STAYS turned for rotConfirm frames.
      // On the user's clips the pose sometimes jumped 60°+ for a frame or two (fingers over the
      // stickers) and every jump became an invented x/y/z; a real rotation is a continuous motion
      // that stays. Until confirmed, the frame's reads are dropped (its slot labels are suspect).
      else if (++this.pending < this.rotConfirm) return { ...none(), suspect: true };
      else { rotated = true; this.pending = 0; }
    }
    this.prevS = S.R; this.prevW = Rw;
    const slot = C.slotMap(S.R);
    const P = new Float32Array(54 * 6), w = new Float32Array(54);
    let shifts = null;
    if (this.adapter && centreColour) { this.adapter.update(fe.reads, slot, centreColour); shifts = this.adapter.shifts(); }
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
    let pEvent = this.idleP, axisP = null, rotP = 0.04, t0 = null, pDouble = 0;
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
    return { t, L, vis, pEvent, axisP, rotP, t0, pDouble, nVis: vis.length, snapAngle: S.angle, rotated, P, w, slot, Rw, S: S.R };
  }
}
