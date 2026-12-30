// Scramble guidance from the tracked cube state (plan §5).
//
// Progress = the longest prefix of the scramble whose state equals the tracked state, compared up
// to a whole-cube rotation (so it doesn't matter how you hold the cube). A half-done double turn
// (one quarter of R2) counts as "in progress", not a mistake. Off the path, the correction is the
// inverse of the turns made since the state last matched a prefix — what you actually did,
// undone — in physical names (U = the face pointing up, F = the face pointing at you).

import * as C from '../cube/cube.js';
import { allOrientations, hashState } from '../decode/beam.js';

/** Combine adjacent turns of the same face (D D' → nothing, R R → R2), repeatedly. A tracker
 *  that flickers between two states while unsure would otherwise grow D D' D D' … */
export function simplify(moves) {
  const out = [];
  for (const m of moves) {
    const top = out[out.length - 1];
    if (top && top.face === m.face) {
      const a = (((top.amount + m.amount) % 4) + 4) % 4;
      if (a === 0) out.pop(); else top.amount = a === 3 ? -1 : a;
    } else out.push({ face: m.face, amount: m.amount });
  }
  return out;
}

export function invertAlg(moves) {
  return moves.slice().reverse().map((m) => ({ face: m.face, amount: m.amount === 2 ? 2 : -m.amount }));
}
const fmt = (moves) => moves.map((m) => C.formatMove(m.face, m.amount)).join(' ');

export class ScrambleGuide {
  constructor(scramble) {
    this.scramble = scramble;
    this.moves = C.parseAlg(scramble).filter((m) => !C.isRotation(m.face));
    this.states = [C.solved()];
    for (const m of this.moves) this.states.push(C.apply(this.states[this.states.length - 1], m.face, m.amount));
    // halfway through a double turn: either quarter of it
    this.half = this.moves.map((m, k) => (Math.abs(m.amount) === 2 ? [C.apply(this.states[k], m.face, 1), C.apply(this.states[k], m.face, -1)] : []));
    // every on-path state in every grip, for the decoder's plan prior (BeamDecoder.setPlan)
    this.planKeys = new Set();
    for (const st of [...this.states, ...this.half.flat()]) for (const o of allOrientations(st)) this.planKeys.add(hashState(o));
    this.k = 0;            // matched prefix length
    this.matchAt = 0;      // index in the physical move list where that match was seen
  }

  /** Off the path for a while? Offer the decoder the nearby on-path states (every grip) at a
   *  penalty. If the colours say you're at move k after all, it re-syncs; if you really went off,
   *  the colours reject them. Call every ~15 frames while off. Returns how many were added. */
  resync(dec, { penalty = 10, behind = 1, ahead = 3 } = {}) {
    const lo = Math.max(0, this.k - behind), hi = Math.min(this.moves.length, this.k + ahead);
    const states = [];
    for (let i = lo; i <= hi; i++) states.push(...allOrientations(this.states[i]));
    return dec.inject(states, penalty);
  }

  /**
   * @param state   tracked physical state (decoder's best hypothesis)
   * @param moves   physical turns so far [{face, amount}] (rotations excluded), oldest first
   * @returns { k, n, done, half, off, correction, next, holdHint }
   */
  update(state, moves) {
    const n = this.moves.length;
    let k = -1;
    for (let i = n; i >= 0; i--) if (C.sameUpToRotation(state, this.states[i]) !== null) { k = i; break; }
    let half = false;
    if (k < 0) for (let i = n - 1; i >= 0; i--) if (this.half[i].some((h) => C.sameUpToRotation(state, h) !== null)) { k = i; half = true; break; }
    if (k >= 0) { this.k = k; this.matchAt = moves.length; }
    const off = k < 0;
    const stray = off ? simplify(moves.slice(this.matchAt)) : [];
    // the scramble assumes white on top, green in front
    const holdHint = state[4] !== 0 || state[22] !== 2;
    return {
      k: this.k, n, done: !off && !half && this.k === n, half, off,
      correction: off ? fmt(invertAlg(stray)) : '', strayCount: stray.length,
      next: !off && this.k < n ? C.formatMove(this.moves[this.k].face, this.moves[this.k].amount) : '',
      holdHint,
    };
  }
}
