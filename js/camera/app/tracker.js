// Live tracking pipeline for the product pages: frame → front-end B → observer → beam decoder.
// Shared by the wizard's move check and (next phase) the live view.

import * as C from '../cube/cube.js';
import { Observer } from '../track/observer.js';
import { acquire, newAcquireState } from './acquire.js';
import { BeamDecoder, allOrientations } from '../decode/beam.js';
import { toNotation } from '../track/frames.js';
import { CENTRE_SLOTS } from '../track/colouradapt.js';

// Real-video settings measured on held-out solves (docs/camera-cube-gap-report.md); the decoder
// adapts its evidence weight to the misread rate it measures.
export const REAL_OBSERVER = { idleP: 0.01, maxW: 0.55, maxEventP: 0.3, obsScale: 1 };

export class LiveTracker {
  /** fe: initialised FrontEndB (its colour model = the calibrated one); cam: CameraModel with calibrated Rwc/z0 */
  constructor(fe, cam, { observer = REAL_OBSERVER, beam = 400, holdMs = 220 } = {}) {
    this.fe = fe; this.cam = cam; this.beam = beam; this.holdMs = holdMs;
    this.obsOpts = observer;
    this.reset(C.solved());
  }

  /** Start from a known state (any grip: all 24 orientations are tried). */
  reset(state) {
    const fe = this.fe; fe.box = null; fe.prevPose = null; fe.moving = null; fe.idle = 0;
    // colours adapt to the lighting from the visible centres (unless observer.adapt === false)
    this.observer = new Observer(this.cam, { colour: fe.colour, ...this.obsOpts });
    this.starts = allOrientations(state);
    this.dec = new BeamDecoder({ start: this.starts, beam: this.beam, adapt: true });
    this.frames = 0; this.tracked = 0; this.inferMs = 0;
    this.lastObs = null;
    this.log = []; this.recording = false;   // observations of the current attempt (offline refinement)
    this.acq = newAcquireState();
  }

  async frame(img, t) {
    const fe = this.fe;
    if (!fe.box || fe.idle > 2) await acquire(fe, img, this.cam, this.acq, t);
    const i0 = performance.now();
    const out = fe.box ? await fe.process(img, t) : { ok: false, t };
    if (out.ok) { this.acq.gotOk = true; this.acq.lastBox = { ...fe.box }; this.acq.lastOkT = t; }
    this.inferMs += performance.now() - i0;
    const s = this.dec.best().s;
    const obs = this.observer.toObs(out, t, { centreColour: CENTRE_SLOTS.map((j) => s[j]) });
    this.dec.step(obs);
    if (this.recording) this.log.push(obs);
    this.frames++; if (out.ok) this.tracked++;
    this.lastObs = obs;
    return { ok: out.ok, obs, box: fe.box, nCorr: out.nCorr || 0, rms: out.rms ?? null, tc: out.tc || null };
  }

  /** Moves so far in your frame (rotations included), from the best hypothesis or the
   *  confirmed prefix (all near-best hypotheses agree). */
  moves({ confirmed = false } = {}) {
    const path = confirmed ? this.dec.confirmed(8) : BeamDecoder.path(this.dec.best().hist);
    return toNotation(path.map((n) => ({ face: n.face, amount: n.amount, t: n.t, t0: n.t0 })), { holdMs: this.holdMs });
  }
  movesText(opts) { return this.moves(opts).map((m) => C.formatMove(m.face, m.amount)).join(' '); }
  state() { return this.dec.best().s; }
  misread() { return this.dec.misread(); }
}
