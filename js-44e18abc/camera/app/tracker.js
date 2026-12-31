// Live tracking pipeline for the product pages: frame → front-end B → observer → beam decoder.
// Shared by the wizard's move check and (next phase) the live view.

import * as C from '../cube/cube.js';
import { Observer } from '../track/observer.js';
import { acquire, newAcquireState } from './acquire.js';
import { BeamDecoder, allOrientations } from '../decode/beam.js';
import { toNotation } from '../track/frames.js';
import { CENTRE_SLOTS } from '../track/colouradapt.js';
import { emaAlpha } from '../track/timebase.js';
import { SOLVE_PRIOR } from '../decode/ngram.js';

// OFF by default (normInput): it feeds on itself — a wrong tracked state picks the wrong "white" stickers,
// the gain shifts every colour, and the reads get worse. Measured: no gain on the user's clips (±1 clip
// per condition), Cubed Core with a turned camera 4/6 → 0/6 exact with it on.
// White balance + exposure for the network input, from the stickers the tracked state says are white
// (colour 0, the U colour of the solved cube = white in the standard scheme). A white sticker is a
// neutral reflector, so its mean colour IS the light's colour: dividing it out (per channel, in linear
// light) makes a dim warm room and a bright cool one look alike to the network, which was trained on
// a limited range of light. Target: white at linear luminance WHITE_Y (sRGB ≈ 200).
const WHITE_Y = 0.6;
function labToLinear([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const finv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = finv(fx) * 0.95047, Y = finv(fy), Z = finv(fz) * 1.08883;
  return [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z].map((v) => Math.max(1e-3, v));
}

// Real-video settings measured on held-out solves (docs/camera-cube-gap-report.md); the decoder
// adapts its evidence weight to the misread rate it measures.
export const REAL_OBSERVER = { idleP: 0.01, maxW: 0.55, maxEventP: 0.3, obsScale: 1 };
// A timed solve, tracked from the known scrambled state: the pictures count for more. With the settings above the decoder
// listened too little as soon as it noticed misreads, and drifted off. 69 GAN solves the general network never saw, read
// right live: 34 -> 56, and 18 -> 48 at 30 pictures a second (31 Dec 2026, scoreboard log 26). Not for following a scramble
// (57 -> 54 of 69) or for tracking without a known start.
export const SOLVE_TRACKING = { observer: { ...REAL_OBSERVER, maxW: 0.7, idleP: 0.02 }, adapt: { lo: 0.7 }, ngram: SOLVE_PRIOR };

export class LiveTracker {
  /** fe: initialised FrontEndB (its colour model = the calibrated one); cam: CameraModel with calibrated Rwc/z0 */
  /** normInput: white balance + exposure for the network input from the tracked white stickers;
   *  bridge: the decoder's multi-move bridge settings (decode/beam.js BRIDGE_DEFAULT; false = off) */
  /** acquireRuns: network runs per frame for finding a lost cube (app/acquire.js); Infinity = all at once */
  /** ngram: the decoder's n-gram move prior (decode/ngram.js; null = off, true / options = on). EXPERIMENTAL */
  constructor(fe, cam, { observer = REAL_OBSERVER, beam = 400, holdMs = 220, normInput = false, bridge = undefined, debugBridge = false, acquireRuns = Infinity, adapt = true, ngram = null } = {}) {
    this.debugBridge = debugBridge; this.acquireRuns = acquireRuns; this.adaptOpts = adapt;   // adapt: the decoder's evidence weight (true = ADAPT_DEFAULT, or overrides)
    this.ngramOpts = ngram;
    this.fe = fe; this.cam = cam; this.beam = beam; this.holdMs = holdMs; this.normInput = normInput; this.bridgeOpts = bridge;
    this.obsOpts = observer;
    this.reset(C.solved());
  }

  /** Start from a known state (any grip: all 24 orientations are tried). */
  /** opts: ngram (the n-gram move prior; null = off), observer, adapt for this attempt, instead of the constructor's */
  reset(state, opts = {}) {
    this.epoch = (this.epoch || 0) + 1;   // a picture still on its way through the network belongs to the attempt before
    const ngram = 'ngram' in opts ? opts.ngram : this.ngramOpts;
    const fe = this.fe; fe.box = null; fe.prevPose = null; fe.moving = null; fe.idle = 0;
    this.logGain = [0, 0, 0]; this.gainT = null;
    if (fe.setInputGain) fe.setInputGain([1, 1, 1]);
    // colours adapt to the lighting from the visible centres (unless observer.adapt === false)
    this.observer = new Observer(this.cam, { colour: fe.colour, ...(opts.observer || this.obsOpts) });
    this.inspecting = false;   // true: only the whole cube can turn (inspection)
    this.starts = allOrientations(state);
    this.dec = new BeamDecoder({ start: this.starts, beam: this.beam, adapt: opts.adapt ?? this.adaptOpts, ...(this.bridgeOpts !== undefined ? { bridge: this.bridgeOpts } : {}),
      ...(ngram ? { ngram } : {}) });
    if (this.debugBridge) this.dec.debug = [];
    this.frames = 0; this.tracked = 0; this.inferMs = 0;
    // stage times (ms, summed over frames; maxima per frame) for profiling (tools/camera/stress_bench.py reports them)
    this.prof = { n: 0, acq: 0, acqN: 0, acqMax: 0, fe: 0, obs: 0, dec: 0, decMax: 0 };
    this.lastObs = null;
    this.log = []; this.recording = false;   // observations of the current attempt (offline refinement)
    this.acq = newAcquireState();
  }

  /** Can it take another picture while the last one is still in the network? Yes if the network is (nearly) free by the
   *  time it gets there: a picture that waits longer than that only shows an older cube. */
  ready() { return !!this.fe.box && this.fe.idle <= 2 && this.fe.netWait() < 20; }

  /** One picture. The next one may come before this one is done (see ready): it goes into the network then, and is
   *  decoded after this one. then(result) runs before the next picture is decoded. */
  async frame(img, t, then = null) {
    const before = this.tail; let done; this.tail = new Promise((r) => { done = r; });
    try { const r = await this._frame(img, t, before); if (then) await then(r); return r; } finally { done(); }
  }
  async _frame(img, t, before) {
    const fe = this.fe, now = () => performance.now(), epoch = this.epoch, lost = () => !fe.box || fe.idle > 2;
    const seen = lost() ? null : fe.see(img, t); let i0 = now();
    if (before) await before;
    const P = this.prof; let a = now(), out;
    if (seen) out = await fe.read(seen);
    else {
      if (lost()) { await acquire(fe, img, this.cam, this.acq, t, { maxRuns: this.acquireRuns }); const d = now() - a; P.acq += d; P.acqN++; P.acqMax = Math.max(P.acqMax, d); }
      i0 = now(); out = fe.box ? await fe.process(img, t) : { ok: false, t };
    }
    if (epoch !== this.epoch) { fe.box = null; fe.prevPose = null; fe.moving = null; out = { ok: false, t }; }   // started over meanwhile
    if (out.ok) { this.acq.gotOk = true; this.acq.lastBox = { ...fe.box }; this.acq.lastOkT = t; }
    this.inferMs += now() - i0; P.fe += now() - i0;
    const s = this.dec.best().s;
    a = now();
    const obs = this.observer.toObs(out, t, { centreColour: CENTRE_SLOTS.map((j) => s[j]), state: s });
    P.obs += now() - a;
    if (this.inspecting) obs.hold = true;
    if (this.normInput && out.ok) this._updateGain(out, obs, s, t);
    a = now();
    this.dec.step(obs);
    { const d = now() - a; P.dec += d; P.decMax = Math.max(P.decMax, d); }
    P.n++;
    if (this.recording) this.log.push(obs);
    this.frames++; if (out.ok) this.tracked++;
    this.lastObs = obs;
    return { ok: out.ok, obs, box: fe.box, nCorr: out.nCorr || 0, rms: out.rms ?? null, tc: out.tc || null };
  }

  /** Per-channel input gains from this frame's white stickers (sharp, unclipped, well-read ones),
   *  smoothed over ~0.5 s of camera time in the log domain; used from the next frame on. */
  _updateGain(out, obs, s, t) {
    if (!obs.slot || !obs.w) return;
    const lin = [0, 0, 0];
    let n = 0;
    for (let j = 0; j < 54; j++) {
      if (s[j] !== 0 || !(obs.w[j] > 0.2)) continue;
      const r = out.reads[obs.slot[j]];
      if (!r || !r.lab || (r.sharp ?? 1) < 0.5 || (r.glare ?? 0) > 0.2) continue;
      const c = labToLinear(r.lab);
      for (let k = 0; k < 3; k++) lin[k] += c[k];
      n++;
    }
    if (n < 2) return;
    // the gains the camera's picture had when these stickers were read: they were read from the raw
    // picture, so the target is absolute (no feedback through the gain being applied)
    const want = lin.map((v) => Math.log(Math.min(4, Math.max(0.5, WHITE_Y / (v / n)))));
    const a = this.gainT === null ? 1 : emaAlpha(t - this.gainT, 500);
    this.logGain = this.logGain.map((g, k) => g + a * (want[k] - g));
    this.gainT = t;
    // linear-light gain → sRGB multiplier (the network input is sRGB)
    this.fe.setInputGain(this.logGain.map((g) => Math.exp(g / 2.2)));
  }

  /** Moves so far in your frame (rotations included), from the best hypothesis or the
   *  confirmed prefix (all near-best hypotheses agree). */
  moves({ confirmed = false } = {}) {
    return this.movesOf(confirmed ? this.dec.confirmed(8) : BeamDecoder.path(this.dec.best().hist));
  }
  /** a decoder path as moves in your frame */
  movesOf(path) {
    return toNotation(path.map((n) => ({ face: n.face, amount: n.amount, t: n.t, t0: n.t0 })), { holdMs: this.holdMs });
  }
  movesText(opts) { return this.moves(opts).map((m) => C.formatMove(m.face, m.amount)).join(' '); }
  state() { return this.dec.best().s; }
  misread() { return this.dec.misread(); }
}
