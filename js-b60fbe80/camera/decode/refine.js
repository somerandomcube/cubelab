// After-the-solve refinement for the product (runs in offline.worker.js): the bidirectional
// offline pass with both constraints — start = the scrambled state (any grip), end = solved —
// plus one guard the evaluation didn't need: the end constraint must never turn an unsolved cube
// into a "solved" reconstruction. If the best path that ends solved is clearly worse than the best
// path overall, the solve is reported as not solved and the unconstrained reading is returned.

import * as C from '../cube/cube.js';
import { allOrientations } from './beam.js';
import { refineOffline } from './offline.js';
import { moveEvidence } from './confidence.js';
import { SOLVE_PRIOR } from './ngram.js';

export const END_GAP_NATS = 15;

/**
 * Does what was read live end solved by itself? The live reading knows only the start, so ending solved is a check it can't pass by
 * accident on a real solve; the pass below is made to end solved and passes it always. On 649 benchmark runs (30 Dec 2026, scoreboard
 * log 25) keeping such a reading saved 39 answers the pass had replaced with a wrong one, and lost none.
 */
export function liveEndsSolved(live, start) {
  if (!live || !live.path || !live.path.some((n) => !C.isRotation(n.face))) return false;
  let s = allOrientations(start)[live.startIdx];
  if (!s) return false;
  for (const n of live.path) s = C.apply(s, n.face, n.amount);
  return C.isSolved(s);
}

/**
 * @param live   { path, startIdx } as read during the solve: kept when it ends solved
 * @param obs    decoder observations of the attempt (tracking start … stop + post-roll)
 * @param start  state at tracking start (the scrambled state), any grip
 * @returns { path: [{face, amount, t, t0}], startIdx, endSolved, gap, evidence: [nats | null per path move] }
 */
export function refineSolve(obs, start, { beam = 600, scale = 1, onProgress, ngram = SOLVE_PRIOR, live = null } = {}) {
  const starts = allOrientations(start), ends = allOrientations(C.solved());
  if (liveEndsSolved(live, start)) {
    return { path: live.path.map((n) => ({ face: n.face, amount: n.amount, t: n.t, t0: n.t0 })), startIdx: live.startIdx, endSolved: true,
      evidence: moveEvidence(obs, live.path, starts[live.startIdx], { scale }), gap: null, keptLive: true };
  }
  const r = refineOffline(obs, starts, ends, { beam, backBeam: beam, scale, onProgress, ngram });
  const best = r.decoder.hyps[0];
  const gap = r.solved ? best.score - r.hyp.score : Infinity;
  const endSolved = r.solved && gap <= END_GAP_NATS;
  const use = endSolved ? r.hyp : best;
  const path = endSolved ? r.path : pathOf(best.hist);
  // how strongly the reads support each move (for the correction editor's highlighting)
  const evidence = moveEvidence(obs, path, starts[use.start], { scale });
  return { path: path.map((n) => ({ face: n.face, amount: n.amount, t: n.t, t0: n.t0 })), startIdx: use.start, endSolved, evidence,
    gap: Number.isFinite(gap) ? +gap.toFixed(2) : null };
}

function pathOf(hist) { const out = []; for (let n = hist; n; n = n.parent) out.push(n); return out.reverse(); }
