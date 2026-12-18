// Time base for the tracker: every rate, filter and wait in milliseconds, never in frames.
//
// The camera delivers anything from ~15 to 60+ frames a second, and the rate changes during a
// session (a phone drops to ~20 fps in dim light). Settings counted in frames meant different
// things at different rates: "3 frames" was 50 ms at 60 fps and 150 ms at 20 fps. The per-frame
// probabilities the decoder was tuned with were measured at 60 fps (Cubed Core frames), so they are
// converted to the actual interval between frames here.

/** The frame interval the per-frame settings were tuned at (Cubed Core frames, 60 fps). */
export const REF_DT = 1000 / 60;

/** Interval between two frames for the per-frame maths: clamped so a stalled camera (a 1.4 s hole)
 *  or two frames with the same timestamp can't make a probability 0 or 1. */
export function frameDt(t, prevT, { min = 4, max = 1500, first = 33 } = {}) {
  if (prevT == null || !Number.isFinite(prevT)) return first;
  return Math.min(max, Math.max(min, t - prevT));
}

/** A per-frame probability p tuned at REF_DT, for an interval of dt ms: the chance of at least one
 *  event in dt at the same rate (1 − (1 − p)^(dt/REF_DT)). */
export function hazard(p, dt, ref = REF_DT) {
  return 1 - Math.pow(1 - Math.min(0.999, Math.max(0, p)), dt / ref);
}

/** Exponential smoothing weight for one step of dt ms with time constant tauMs. */
export function emaAlpha(dt, tauMs) { return 1 - Math.exp(-Math.max(0, dt) / Math.max(1e-3, tauMs)); }

/** The same smoothing as a per-frame alpha tuned at refDt, for an interval of dt. */
export function alphaFor(alphaAtRef, dt, refDt = REF_DT) { return 1 - Math.pow(1 - alphaAtRef, dt / refDt); }

/**
 * A condition that has to hold for `ms` of camera time (and at least `minFrames` frames, so one
 * late frame after a stall can't satisfy it alone) before it counts. push(on, t) → true once held.
 */
export class Hold {
  constructor(ms, minFrames = 2) { this.ms = ms; this.minFrames = minFrames; this.reset(); }
  reset() { this.since = null; this.n = 0; }
  push(on, t) {
    if (!on) { this.reset(); return false; }
    if (this.since === null) this.since = t;
    this.n++; this.last = t;
    return this.n >= this.minFrames && t - this.since >= this.ms;
  }
  get heldMs() { return this.since === null ? 0 : this.last - this.since; }
}
