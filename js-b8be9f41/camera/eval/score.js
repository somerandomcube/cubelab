// Scoring a predicted reconstruction against a true one.
//
// Notation-independent comparison: both sides are converted to fixed-centre face turns in
// the starting frame (rotations, wide moves and slices folded into a face map), runs of
// same-axis turns (which commute) are merged per face, then Levenshtein distance is taken.
// The same method scored RicoReco in docs/camera-cube-plan.md §2.1. Rotations are scored
// separately (rotation edit distance on the written sequence).

import { parseAlg, isRotation } from '../cube/cube.js';

const ROT = {
  x: (m) => ({ ...m, U: m.F, F: m.D, D: m.B, B: m.U }),
  y: (m) => ({ ...m, L: m.F, B: m.L, R: m.B, F: m.R }),
  z: (m) => ({ ...m, R: m.U, D: m.R, L: m.D, U: m.L }),
};
const turnMap = (m, axis, q) => { for (let i = 0; i < ((q % 4) + 4) % 4; i++) m = ROT[axis](m); return m; };
// wide/slice → (face turns in the current frame, then a rotation)
const FOLD = {
  r: [[['L', 1]], 'x', 1], l: [[['R', 1]], 'x', -1], u: [[['D', 1]], 'y', 1],
  d: [[['U', 1]], 'y', -1], f: [[['B', 1]], 'z', 1], b: [[['F', 1]], 'z', -1],
  M: [[['R', 1], ['L', -1]], 'x', -1], E: [[['U', 1], ['D', -1]], 'y', -1], S: [[['F', -1], ['B', 1]], 'z', 1],
};
const AXIS = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
const ORDER = 'URFDLB';

/** Fixed-frame canonical face-turn sequence: [[face, q(1..3)], ...]. */
export function canonical(alg) {
  const moves = typeof alg === 'string' ? parseAlg(alg) : alg;
  let m = { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' };
  const raw = [];
  for (const { face, amount } of moves) {
    if (isRotation(face)) { m = turnMap(m, face, amount); continue; }
    if (FOLD[face]) {
      const [turns, axis, sgn] = FOLD[face];
      for (const [f, s] of turns) raw.push([m[f], s * amount]);
      m = turnMap(m, axis, sgn * amount);
      continue;
    }
    raw.push([m[face], amount]);
  }
  // merge commuting same-axis runs
  const out = [];
  let i = 0;
  while (i < raw.length) {
    const ax = AXIS[raw[i][0]];
    const acc = {};
    while (i < raw.length && AXIS[raw[i][0]] === ax) { acc[raw[i][0]] = (acc[raw[i][0]] || 0) + raw[i][1]; i++; }
    let grp = Object.entries(acc).map(([f, q]) => [f, ((q % 4) + 4) % 4]).filter(([, q]) => q);
    if (out.length && grp.length && AXIS[out[out.length - 1][0]] === ax) {
      // previous group is on the same axis now that something in between cancelled
      const prev = {};
      while (out.length && AXIS[out[out.length - 1][0]] === ax) { const [f, q] = out.pop(); prev[f] = (prev[f] || 0) + q; }
      for (const [f, q] of grp) prev[f] = (prev[f] || 0) + q;
      grp = Object.entries(prev).map(([f, q]) => [f, ((q % 4) + 4) % 4]).filter(([, q]) => q);
    }
    grp.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
    out.push(...grp);
  }
  return out;
}

/** Levenshtein distance + alignment (pairs of indices matched as equal). */
export function align(a, b, same = (x, y) => x === y) {
  const n = a.length, m = b.length;
  const D = Array.from({ length: n + 1 }, (_, i) => { const r = new Int32Array(m + 1); r[0] = i; return r; });
  for (let j = 0; j <= m; j++) D[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (same(a[i - 1], b[j - 1]) ? 0 : 1));
  const pairs = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    if (D[i][j] === D[i - 1][j - 1] + (same(a[i - 1], b[j - 1]) ? 0 : 1)) {
      if (same(a[i - 1], b[j - 1])) pairs.push([i - 1, j - 1]);
      i--; j--;
    } else if (D[i][j] === D[i - 1][j] + 1) i--;
    else j--;
  }
  return { dist: D[n][m], pairs: pairs.reverse() };
}

/** Score predicted vs true written algs (strings or parsed). */
export function scoreMoves(pred, truth) {
  const A = canonical(pred), B = canonical(truth);
  const { dist, pairs } = align(A.map(String), B.map(String));
  const rot = (x) => (typeof x === 'string' ? parseAlg(x) : x).filter((m) => isRotation(m.face)).map((m) => m.face + m.amount);
  const r = align(rot(pred), rot(truth));
  // recall: true moves recovered in order; precision: decoded moves that are real (via the alignment)
  return { dist, len: B.length, acc: Math.max(0, 1 - dist / Math.max(1, B.length)), exact: dist === 0,
    matched: pairs.length, recall: pairs.length / Math.max(1, B.length), precision: pairs.length / Math.max(1, A.length), predLen: A.length,
    rotDist: r.dist, rotLen: rot(truth).length };
}
