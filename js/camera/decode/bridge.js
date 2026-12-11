// Multi-move bridge: explain a sharp frame that no hypothesis fits by several turns at once.
//
// Between two frames the beam (beam.js) adds at most one move per hypothesis (two with a double-move
// cue). That is plenty at 60 fps, but at 20 fps, through a frame hole (the phone stalled for 1.4 s) or
// through a run of blurred frames whose reads were dropped, a fast trigger (R U R' U'), a U2 + M2 or a
// whole insert can pass between two usable frames, and the intermediate states never had any evidence
// to stay in the beam. Then the next sharp frame matches no hypothesis, and the old decoder either
// invented a cheap single move that fit a few stickers or ignored the frame.
//
// The bridge searches, from the best few hypotheses, every canonical sequence of up to `depth` face
// and slice turns (no rotations: the observer decides those from the pose), scoring each end state
// against the frame's colours incrementally (only the stickers a turn changes are re-scored). The
// best end states go into the beam as ordinary hypotheses carrying their real move history and
// prior cost per move, so they survive only if the following frames agree. Nothing is filled in
// with a solver: a bridge is a short legal path that the frames on both sides pin down.

import * as C from '../cube/cube.js';

const AXIS = { R: 0, L: 0, M: 0, U: 1, D: 1, E: 1, F: 2, B: 2, S: 2 };
const ORD = { R: 0, L: 1, M: 2, U: 0, D: 1, E: 2, F: 0, B: 1, S: 2 };
const ID = Uint8Array.from({ length: 54 }, (_, i) => i);

export const BRIDGE_MOVES = [];
for (const face of 'RLMUDEFBS') for (const amount of [1, -1, 2]) {
  const g = C.apply(ID, face, amount);
  const changed = [];
  for (let j = 0; j < 54; j++) if (g[j] !== j) changed.push(j);
  BRIDGE_MOVES.push({ face, amount, axis: AXIS[face], ord: ORD[face], g, changed: Int16Array.from(changed), slice: 'MES'.includes(face) });
}

/**
 * States up to `depth` bridge moves from s0 that best explain the frame's colours. Ranked by fit:
 * the raw colour log-likelihood gain over s0 (obs.L, before the decoder's evidence scale) minus
 * `movePen` per move, so a longer path must explain more stickers. Ranking by the decoder's own
 * score instead (scale·fit + move priors) never picked a long bridge: when the decoder is lost its
 * measured misread rate rises, its evidence scale drops to 0.15, and a 4-turn trigger that explains 7
 * stickers scored below any single turn (measured on the user's check clips, where R U R' U' passes
 * inside one ~1 s frame hole). Returns up to `limit` of { s, moves: [{ face, amount }], dll, lp, gain }
 * best first, where gain = scale·dll + lp is the score the decoder gives the candidate. Canonical
 * sequences only: never the same layer twice in a row, and turns on one axis (which commute) in one
 * fixed order.
 */
export function bridgeSearch(s0, obs, { depth = 3, scale = 1, lpFace = -3.5, lpSlice = -5.5, lpDouble = -0.4, limit = 12, movePen = 1.5 } = {}) {
  const { L, vis } = obs;
  const isVis = new Uint8Array(54);
  for (let k = 0; k < vis.length; k++) isVis[vis[k]] = 1;
  // per move: the visible slots it changes (only those change the score)
  const mv = BRIDGE_MOVES.map((m) => ({ ...m, cv: Int16Array.from([...m.changed].filter((j) => isVis[j])) }));
  const bufs = Array.from({ length: depth + 1 }, () => new Uint8Array(54));
  bufs[0].set(s0);
  const best = [];   // kept sorted descending by rank, length ≤ limit
  const path = new Array(depth);
  const floor = () => (best.length >= limit ? best[best.length - 1].rank : -Infinity);
  const consider = (d, s, dll, lp) => {
    const rank = dll - movePen * d;
    if (rank <= floor()) return;
    const item = { s: s.slice(), moves: path.slice(0, d).map((m) => ({ face: m.face, amount: m.amount })), dll, lp, rank, gain: scale * dll + lp };
    let i = best.length;
    while (i > 0 && best[i - 1].rank < rank) i--;
    best.splice(i, 0, item);
    if (best.length > limit) best.pop();
  };
  const rec = (d, dll, lp, lastAxis, lastOrd) => {
    const s = bufs[d], out = bufs[d + 1], leaf = d + 1 === depth;
    for (const m of mv) {
      if (m.axis === lastAxis && m.ord <= lastOrd) continue;
      const g = m.g;
      let delta = 0;
      for (let k = 0; k < m.cv.length; k++) { const j = m.cv[k]; delta += L[j * 6 + s[g[j]]] - L[j * 6 + s[j]]; }
      const dll2 = dll + delta, lp2 = lp + (m.slice ? lpSlice : lpFace) + (m.amount === 2 ? lpDouble : 0);
      path[d] = m;
      // the end state is only built when it ranks (most nodes are leaves)
      if (leaf && dll2 - movePen * (d + 1) <= floor()) continue;
      for (let j = 0; j < 54; j++) out[j] = s[g[j]];
      consider(d + 1, out, dll2, lp2);
      if (!leaf) rec(d + 1, dll2, lp2, m.axis, m.ord);
    }
  };
  if (depth > 0) rec(0, 0, 0, -1, -1);
  return best;
}

/** Confident colour reads of an observation that a state gets wrong: { n, wrong } (best colour beats
 *  the runner-up by `margin` nats). */
export function disagreement(s, obs, margin = 0.5) {
  const { L, vis } = obs;
  let n = 0, wrong = 0;
  for (let k = 0; k < vis.length; k++) {
    const j = vis[k];
    let b = 0, b2 = -Infinity;
    for (let c = 1; c < 6; c++) if (L[j * 6 + c] > L[j * 6 + b]) b = c;
    for (let c = 0; c < 6; c++) if (c !== b && L[j * 6 + c] > b2) b2 = L[j * 6 + c];
    if (L[j * 6 + b] - b2 <= margin) continue;
    n++; if (s[j] !== b) wrong++;
  }
  return { n, wrong };
}
