// After-the-solve refinement for the product (runs in offline.worker.js). The start is known (the scrambled state, any
// grip) and the end should be solved. In this order, until one of them ends solved:
//   1. what was read live;
//   2. a reading forward from the scramble and one backward from solved that meet (meet.js);
//   3. the bidirectional pass, the backward reading steering the forward one (offline.js).
// The end must never turn an unsolved cube into a "solved" reconstruction: 2 and 3 only count when the last turns get to solved
// by themselves too (endsByItself). Otherwise the solve is reported as not solved, as read without an end in mind.

import * as C from '../cube/cube.js';
import { allOrientations, BeamDecoder } from './beam.js';
import { refineOffline } from './offline.js';
import { moveEvidence } from './confidence.js';
import { SOLVE_PRIOR } from './ngram.js';
import { meet, pathScore } from './meet.js';

export const END_GAP_NATS = 15;
// turns read after the solved moment, on real solves: −9 to 8 (nobody made them) and 136 (one that was made). Real solves recoloured to end one
// turn too far: 5 of 45 under 10, where the cube is hardly seen any more after that turn
export const PUT_DOWN_NATS = 10;
// (meet keeps every list of every picture: 1000 states up to about a minute at 60 pictures a second, fewer in a longer solve)
export const AFTER = [{ meet: true, beam: 1000, adapt: { lo: 0.4 } }, { meet: false }];

/**
 * Does what was read live end solved by itself? The live reading knows only the start, so ending solved is a check it can't pass by
 * accident on a real solve; the pass below is made to end solved and passes it always. On 649 benchmark runs (30 Dec 2026, scoreboard
 * log 25) keeping such a reading saved 39 answers the pass had replaced with a wrong one, and lost none.
 */
export function liveEndsSolved(live, start) { return solvedAt(live, start) > 0; }

/**
 * How many entries of the live path it takes until the cube is solved for the last time (0: never). What is read after that is the cube
 * being put down: hands over the stickers, and turns that nobody made. A solve that had been read right to the end was lost to one such
 * turn (31 Dec 2026, scoreboard log 26). From a solved cube it takes ten turns at least,
 * so that it doesn't count at once.
 * With the pictures given (obs, scale) a turn after that is only left out when they don't clearly show it: a last layer turned once
 * too far is not solved.
 */
export function solvedAt(live, start, obs = null, scale = 1) {
  if (!live || !live.path) return 0;
  let s = allOrientations(start)[live.startIdx], turns = 0, at = 0;
  if (!s) return 0;
  const least = C.isSolved(s) ? 10 : 1;
  live.path.forEach((n, i) => { s = C.apply(s, n.face, n.amount); if (!C.isRotation(n.face)) turns++; if (turns >= least && C.isSolved(s)) at = i + 1; });
  if (at && obs && live.path.slice(at).some((n) => !C.isRotation(n.face)) && afterSolved(live, start, at, obs, scale) > PUT_DOWN_NATS) return 0;
  return at;
}

/** How much better the pictures after the solved moment fit with the turns that were read there than with a cube that is only turned over (nats) */
export function afterSolved(live, start, at, obs, scale) {
  let s = allOrientations(start)[live.startIdx]; for (const n of live.path.slice(0, at)) s = C.apply(s, n.face, n.amount);
  const from = live.path[at - 1].t, rest = obs.filter((o) => o.t > from); if (!rest.length) return 0;
  const still = new BeamDecoder({ start: allOrientations(s), beam: 24, scale }); for (const o of rest) still.step({ ...o, hold: true });
  return pathScore(rest, live.path.slice(at), s, scale) - pathScore(rest, pathOf(still.best().hist), allOrientations(s)[still.best().start], scale);
}

/**
 * Was the first turn of the solve already made during inspection? The reading doesn't allow that (obs.hold), so it puts such a turn right after
 * the start. The last pictures of the inspection tell: do they show the cube with the turn in it, or without?
 */
export function turnedEarly(obs, way, start, startT, scale = 1) {
  const i = way.path.findIndex((n) => !C.isRotation(n.face)), first = way.path[i]; if (!first || first.t > startT + 500) return false;
  let s = allOrientations(start)[way.startIdx]; for (const n of way.path.slice(0, i)) s = C.apply(s, n.face, n.amount);
  const seen = obs.filter((o) => o.hold && o.t > startT - 1000), fit = (x) => { const d = new BeamDecoder({ start: allOrientations(x), beam: 24, scale }); for (const o of seen) d.step(o); return d.offset + d.best().score; };
  return seen.length > 0 && fit(C.apply(s, first.face, first.amount)) - fit(s) > END_GAP_NATS;
}

/**
 * A reading that was made to end solved: does it get there by itself too? Its last `turns` turns are read again from the state before them,
 * with nothing said about the end. A cube that was put down one turn short is then read as what it is: the pictures of the
 * last second show it, and a turn nobody made isn't added. @returns the way with those turns as read again, up to solved, or null
 */
export function endsByItself(obs, way, start, { turns = 8, scale = 1, ngram = null, beam = 400 } = {}) {
  let k = way.path.length, n = 0; while (k > 0 && n < turns) if (!C.isRotation(way.path[--k].face)) n++;
  if (!n) return null;
  const head = way.path.slice(0, k), t = k ? head[k - 1].t : -Infinity; let s = allOrientations(start)[way.startIdx]; for (const m of head) s = C.apply(s, m.face, m.amount);
  const dec = new BeamDecoder({ start: s, beam, scale, ...(ngram ? { ngram } : {}) }); for (const o of obs) if (o.t > t) dec.step(o);
  const whole = { path: [...head, ...pathOf(dec.best().hist)], startIdx: way.startIdx }, at = solvedAt(whole, start, obs, scale);
  return at > k ? { path: whole.path.slice(0, at), startIdx: way.startIdx } : null;
}

/**
 * @param live   { path, startIdx } as read during the solve: kept when it ends solved
 * @param obs    decoder observations of the attempt (tracking start … stop + post-roll)
 * @param start  state at tracking start (the scrambled state), any grip
 * @returns { path: [{face, amount, t, t0}], startIdx, endSolved, gap, evidence: [nats | null per path move] }
 */
export function refineSolve(obs, start, { beam = 600, scale = 1, onProgress, ngram = SOLVE_PRIOR, live = null, steps = AFTER } = {}) {
  const starts = allOrientations(start), ends = allOrientations(C.solved());
  const slim = (path) => path.map((n) => ({ face: n.face, amount: n.amount, t: n.t, t0: n.t0 }));
  // evidence: how strongly the reads support each move (for the correction editor's highlighting)
  const answer = (c, more) => ({ path: slim(c.path), startIdx: c.startIdx, endSolved: true, evidence: moveEvidence(obs, c.path, starts[c.startIdx], { scale }), gap: null, ...more });
  const itself = (way) => { for (const turns of [10, 6]) { const w = endsByItself(obs, way, start, { turns, scale, ngram }); if (w) return w; } return null; };
  const till = solvedAt(live, start, obs, scale);
  if (till) return answer({ path: live.path.slice(0, till), startIdx: live.startIdx }, { keptLive: true });
  let free = null, gap = null;
  for (const st of steps) {
    if (st.meet) {
      const m = meet(obs, starts, ends, { scale, onProgress, beam: Math.min(st.beam, Math.round(4e6 / obs.length)), forward: [{ ...(ngram ? { ngram } : {}), adapt: st.adapt }], backward: [{ adapt: st.adapt }] });
      if (!m || m.free - m.score > END_GAP_NATS) continue;
      const w = itself(m); if (w) return answer(w, { gap: +(m.free - m.score).toFixed(2), how: 'met' });
      continue;
    }
    const r = refineOffline(obs, starts, ends, { beam, backBeam: beam, scale, onProgress, ngram }), best = r.decoder.hyps[0], g = r.solved ? best.score - r.hyp.score : null;
    if (r.solved && g <= END_GAP_NATS) { const w = itself({ path: slim(r.path), startIdx: r.hyp.start }); if (w) return answer(w, { gap: +g.toFixed(2), how: 'steered' }); }
    free = best; gap = g;
  }
  const path = free ? pathOf(free.hist) : live ? live.path : [], startIdx = free ? free.start : live ? live.startIdx : 0;
  return { path: slim(path), startIdx, endSolved: false, evidence: moveEvidence(obs, path, starts[startIdx], { scale }), gap: gap === null ? null : +gap.toFixed(2) };
}

function pathOf(hist) { const out = []; for (let n = hist; n; n = n.parent) out.push(n); return out.reverse(); }
