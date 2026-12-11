// Offline refinement (after the solve): bidirectional search over the whole recording with
// both hard constraints — start = camera-verified scrambled state (any grip), end = solved.
//
// 1. Backward beam from the end constraint, through the frames in reverse, undoing moves.
//    For every frame it keeps the best "future score" of each state it saw.
// 2. Forward beam (wider than live) whose ranking adds that future score as a look-ahead, so
//    a hypothesis that still has to end solved survives even when a few frames are ambiguous.
// Moves the backward pass never saw get a fixed penalty instead of being dropped.

import * as C from '../cube/cube.js';
import { BeamDecoder, MOVES, BRIDGE_DEFAULT } from './beam.js';
import { bridgeSearch, disagreement } from './bridge.js';

function hashState(s) { // must match beam.js
  let h1 = 0x811c9dc5 | 0, h2 = 0x9e3779b1 | 0;
  for (let i = 0; i < 54; i++) {
    h1 = Math.imul(h1 ^ s[i], 0x01000193);
    h2 = Math.imul(h2 ^ (s[i] + i * 7), 0x85ebca6b);
  }
  return (h1 >>> 0) * 2097152 + ((h2 >>> 11) & 0x1fffff);
}

/**
 * @param observations array of decoder observations (as fed to BeamDecoder.step)
 * @param starts       start states (e.g. allOrientations(scrambled))
 * @param ends         end states (e.g. allOrientations(solved))
 */
export function refineOffline(observations, starts, ends, { beam = 1500, backBeam = 1500, unseen = -12, scale = 1, onProgress, bridge = BRIDGE_DEFAULT } = {}) {
  // scale: evidence weight per frame — pass the live decoder's misread().scale (see beam.js)
  const T = observations.length;
  const tmp = new BeamDecoder({ start: starts[0], beam: 1, scale, bridge: false });
  const B = bridge ? { ...BRIDGE_DEFAULT, ...(bridge === true ? {} : bridge) } : null;
  let fitT = null;   // backward: camera time of the nearest later frame the best state fitted
  const obsScore = (s, o) => tmp._obsScore(s, o);
  // ---- backward pass ----
  // future[t]: Map(stateKey → best score of observations t..T-1 + moves, given state at frame t)
  const future = new Array(T);
  let hyps = ends.map((s) => ({ s, key: hashState(s), score: 0 }));
  for (let t = T - 1; t >= 0; t--) {
    const o = observations[t];
    // score this frame's observation for the state that held at frame t
    for (const h of hyps) h.score += obsScore(h.s, o);
    hyps.sort((a, b) => b.score - a.score);
    // the same multi-move bridge as the forward beam (beam.js _bridge), run backwards: when the states
    // carried back from later frames don't fit this sharp frame, search several turns at once from
    // the best few (the move set is closed under inverses, so the same search serves both directions)
    if (B && B.on && o.vis && o.vis.length >= (B.fitMinReads ?? B.minReads)) {
      const dis = disagreement(hyps[0].s, o);
      if (dis.n >= (B.fitMinReads ?? B.minReads) && dis.wrong / dis.n <= B.fitFrac) fitT = o.t;
      else if (o.vis.length >= B.minReads && dis.n >= B.minReads && dis.wrong >= B.minWrong && dis.wrong / dis.n >= B.minFrac) {
        // no good fit yet (going backwards): the end state held at the last frame
        const since = (fitT ?? observations[observations.length - 1].t) - o.t;
        const depth = Math.max(B.minDepth, Math.min(B.maxDepth, 1 + Math.ceil(since / B.msPerMove)));
        const sc = scale * (o.dtScale ?? 1);
        const have = new Map(hyps.map((h) => [h.key, h]));
        for (const h of hyps.slice(0, B.from)) {
          for (const r of bridgeSearch(h.s, o, { depth, scale: sc, lpFace: B.lpFace, lpSlice: B.lpSlice, limit: B.limit, movePen: B.movePen })) {
            const key = hashState(r.s), score = h.score + r.gain, prev = have.get(key);
            if (prev && prev.score >= score) continue;
            if (prev) { prev.score = score; prev.s = r.s; } else { const n = { s: r.s, key, score }; have.set(key, n); hyps.push(n); }
          }
        }
        hyps.sort((a, b) => b.score - a.score);
      }
    }
    hyps = hyps.slice(0, backBeam);
    const best = hyps[0].score;
    const m = new Map();
    for (const h of hyps) m.set(h.key, h.score - best);
    future[t] = m;
    // undo the moves that completed between frame t-1 and t (they were cued at frame t)
    const { stay, moves } = tmp._moveCosts(o);
    const top = moves[0].lp;
    const mv = moves.filter((x) => x.lp > top - 12);
    const cand = new Map();
    const push = (s, key, score) => { const p = cand.get(key); if (!p || p.score < score) cand.set(key, { s, key, score }); };
    for (const h of hyps) {
      push(h.s, h.key, h.score + stay);
      for (const { m: mm, lp } of mv) {
        const s2 = C.apply(h.s, mm.face, -mm.amount);
        push(s2, hashState(s2), h.score + lp);
      }
    }
    hyps = [...cand.values()];
    if (onProgress && t % 60 === 0) onProgress(`backward ${T - t}/${T}`);
  }
  // ---- forward pass with look-ahead ----
  const dec = new BeamDecoder({ start: starts, beam, scale });
  // States the backward pass never reached must not look better than states it did reach:
  // their penalty is the worst future seen at that frame, minus a margin (was a fixed −12, which
  // let unseen garbage outrank the true path whenever its future score was below −12).
  const worst = future.map((m) => { let w = 0; for (const v of m.values()) if (v < w) w = v; return w; });
  const lookahead = (t) => (h) => {
    const f = future[t].get(h.key);
    return h.score + (f === undefined ? Math.min(unseen, worst[t] + unseen) : f);
  };
  for (let t = 0; t < T; t++) {
    dec.step(observations[t], lookahead(t));   // the look-ahead decides what survives the cut
    if (onProgress && t % 60 === 0) onProgress(`forward ${t}/${T}`);
  }
  const endKeys = new Set(ends.map(hashState));
  const fin = dec.hyps.find((h) => endKeys.has(h.key)) || dec.bestWhere((s) => C.isSolved(s)) || dec.best();
  return { hyp: fin, path: BeamDecoder.path(fin.hist), solved: C.isSolved(fin.s), decoder: dec };
}

export { MOVES };
