// Per-move evidence: how much the camera's colour reads prefer each decoded move over its
// alternatives. For move i (physical frame, from the decoder path) and each alternative a
// (no move; the other amounts of the same face; the other turns on the same axis), both
// histories are played forward over the next `windowMs` of frames — later moves applied to both —
// and the log-likelihood difference of the observations is summed. The move's evidence is the
// smallest such margin, in the decoder's nats:
//   ≥ 6    clearly seen
//   2 … 6  probably right
//   0 … 2  weak
//   ≤ 0    inferred: the reads don't prefer it; it is there because the start (scramble) and end
//          (solved) constraints require it.

import * as C from '../cube/cube.js';
import { AXIS_MOVES } from './beam.js';

const AMOUNTS = [1, -1, 2];
export const LEVELS = { high: 6, mid: 2, weak: 0 };
export const level = (d) => (d === null || d === undefined ? null : d >= LEVELS.high ? 'high' : d >= LEVELS.mid ? 'mid' : d > LEVELS.weak ? 'weak' : 'inferred');

function ll(o, s, scale) {
  let v = 0;
  const { L, vis } = o;
  for (let k = 0; k < vis.length; k++) { const j = vis[k]; v += L[j * 6 + s[j]]; }
  return scale * v;
}

/**
 * @param obs        observations (t, L, vis) of the attempt
 * @param path       decoder path [{face, amount, t}] (physical frame), in order
 * @param physStart  physical state at the first observation (the scrambled state in its grip)
 * @returns array (aligned with path) of evidence in nats; rotations get null
 */
export function moveEvidence(obs, path, physStart, { scale = 1, windowMs = 750 } = {}) {
  // frame index of each move (the first frame whose time is ≥ the move's time)
  const fIdx = [];
  let f = 0;
  for (const n of path) { while (f < obs.length && obs[f].t < n.t) f++; fIdx.push(Math.min(f, obs.length - 1)); }
  // state before each move
  const before = [];
  let s = physStart.slice();
  for (const n of path) { before.push(s); s = C.apply(s, n.face, n.amount); }
  const out = [];
  for (let i = 0; i < path.length; i++) {
    const n = path[i];
    if (C.isRotation(n.face)) { out.push(null); continue; }
    const axis = AXIS_MOVES.findIndex((a) => a.includes(n.face));
    const alts = [null];   // null = no move
    for (const a of AMOUNTS) if (a !== n.amount) alts.push({ face: n.face, amount: a });
    for (const face of AXIS_MOVES[axis]) if (face !== n.face && !C.isRotation(face)) for (const a of AMOUNTS) alts.push({ face, amount: a });
    const t1 = n.t + windowMs;
    let worst = Infinity;
    for (const alt of alts) {
      let sm = C.apply(before[i], n.face, n.amount), sa = alt ? C.apply(before[i], alt.face, alt.amount) : before[i].slice();
      let d = 0, k = i + 1;
      for (let g = fIdx[i]; g < obs.length && obs[g].t <= t1; g++) {
        while (k < path.length && fIdx[k] <= g) { sm = C.apply(sm, path[k].face, path[k].amount); sa = C.apply(sa, path[k].face, path[k].amount); k++; }
        d += ll(obs[g], sm, scale) - ll(obs[g], sa, scale);
      }
      if (d < worst) worst = d;
      if (worst <= 0) break;
    }
    out.push(+worst.toFixed(2));
  }
  return out;
}
