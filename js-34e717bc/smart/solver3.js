// Two-phase 3x3 solver (Kociemba's method), written for CubeLab: short solutions in milliseconds
// once its tables are built (about half a second, so it normally runs in solver3.worker.js).
// Used to route a mis-scrambled smart cube back onto its scramble and to make random-state
// scrambles for a given last-layer case.

import * as C from '../camera/cube/cube.js';
import { toCubies, mul, inverse, isReal } from './cubie.js';

const FACES = 'URFDLB';
const MOVES = []; // 18: U U2 U' R …
for (const f of FACES) for (let q = 1; q <= 3; q++) MOVES.push({ name: f + ['', '2', "'"][q - 1], cub: toCubies(C.apply(C.solved(), f, q)), face: FACES.indexOf(f) });
const P2 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U* D* R2 F2 L2 B2

const perm2idx = (p) => { let r = 0; const n = p.length; for (let i = 0; i < n; i++) { let k = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) k++; r = r * (n - i) + k; } return r; };
function idx2perm(r, n) {
  const d = []; for (let i = 1; i <= n; i++) { d.unshift(r % i); r = (r / i) | 0; }
  const pool = Array.from({ length: n }, (_, i) => i);
  return d.map((k) => pool.splice(k, 1)[0]);
}
const SLICE = []; const sliceIdx = new Map(); // which 4 of the 12 places hold the E-slice edges
for (let m = 0; m < 4096; m++) { let c = 0; for (let b = m; b; b &= b - 1) c++; if (c === 4) { sliceIdx.set(m, SLICE.length); SLICE.push(m); } }
const maskOf = (ep) => ep.reduce((a, e, i) => (e >= 8 ? a | (1 << i) : a), 0);

let T = null;
function tables() {
  if (T) return T;
  const t = {};
  t.co = new Uint16Array(2187 * 18); t.eo = new Uint16Array(2048 * 18); t.sl = new Uint16Array(495 * 18);
  for (let i = 0; i < 2187; i++) {
    const co = []; let r = i, s = 0; for (let k = 6; k >= 0; k--) { co[k] = r % 3; s += co[k]; r = (r / 3) | 0; } co[7] = (3 - (s % 3)) % 3;
    MOVES.forEach(({ cub }, m) => { let v = 0; for (let k = 0; k < 7; k++) v = v * 3 + ((co[cub.cp[k]] + cub.co[k]) % 3); t.co[i * 18 + m] = v; });
  }
  for (let i = 0; i < 2048; i++) {
    const eo = []; let r = i, s = 0; for (let k = 10; k >= 0; k--) { eo[k] = r & 1; s ^= r & 1; r >>= 1; } eo[11] = s;
    MOVES.forEach(({ cub }, m) => { let v = 0; for (let k = 0; k < 11; k++) v = v * 2 + (eo[cub.ep[k]] ^ cub.eo[k]); t.eo[i * 18 + m] = v; });
  }
  SLICE.forEach((mask, i) => MOVES.forEach(({ cub }, m) => { let v = 0; for (let k = 0; k < 12; k++) if (mask & (1 << cub.ep[k])) v |= 1 << k; t.sl[i * 18 + m] = sliceIdx.get(v); }));
  t.cp = new Uint16Array(40320 * 10); t.ep = new Uint16Array(40320 * 10); t.sp = new Uint8Array(24 * 10);
  const q = new Array(8);
  for (let i = 0; i < 40320; i++) {
    const p = idx2perm(i, 8);
    P2.forEach((mi, m) => {
      const { cp, ep } = MOVES[mi].cub;
      for (let k = 0; k < 8; k++) q[k] = p[cp[k]];
      t.cp[i * 10 + m] = perm2idx(q);
      for (let k = 0; k < 8; k++) q[k] = p[ep[k]];
      t.ep[i * 10 + m] = perm2idx(q);
    });
  }
  for (let i = 0; i < 24; i++) { const p = idx2perm(i, 4); P2.forEach((mi, m) => { t.sp[i * 10 + m] = perm2idx([0, 1, 2, 3].map((k) => p[MOVES[mi].cub.ep[8 + k] - 8])); }); }
  const bfs = (na, nb, ta, tb, nm, a0, b0) => {
    const d = new Uint8Array(na * nb).fill(255); let cur = [a0 * nb + b0]; d[cur[0]] = 0;
    for (let depth = 1; cur.length; depth++) {
      const next = [];
      for (const x of cur) { const a = (x / nb) | 0, b = x % nb; for (let m = 0; m < nm; m++) { const y = ta[a * nm + m] * nb + tb[b * nm + m]; if (d[y] === 255) { d[y] = depth; next.push(y); } } }
      cur = next;
    }
    return d;
  };
  t.slice0 = sliceIdx.get(0xf00);
  t.pCo = bfs(2187, 495, t.co, t.sl, 18, 0, t.slice0);
  t.pEo = bfs(2048, 495, t.eo, t.sl, 18, 0, t.slice0);
  t.pCp = bfs(40320, 24, t.cp, t.sp, 10, 0, 0);
  t.pEp = bfs(40320, 24, t.ep, t.sp, 10, 0, 0);
  return (T = t);
}
export const warmUp = () => { tables(); };

const skip = (last, f) => last >= 0 && (last === f || last === f + 3); // no U U, and D before U only once

/** Moves that solve the cubies: the shortest found within `ms`, or null if they can't be real. */
export function solveCubies(cub, { ms = 60, maxLen = 23, good = 20 } = {}) {
  if (!isReal(cub)) return null;
  const t = tables(), t0 = performance.now();
  let best = null, limit = maxLen + 1, over = false, nodes = 0;
  const path = [];
  const co0 = cub.co.slice(0, 7).reduce((a, b) => a * 3 + b, 0), eo0 = cub.eo.slice(0, 11).reduce((a, b) => a * 2 + b, 0), sl0 = sliceIdx.get(maskOf(cub.ep));
  function phase2(n1) {
    let c = cub; for (const m of path) c = mul(c, MOVES[m].cub);
    const cp = perm2idx(c.cp), ep = perm2idx(c.ep.slice(0, 8)), sp = perm2idx(c.ep.slice(8).map((x) => x - 8));
    const h = Math.max(t.pCp[cp * 24 + sp], t.pEp[ep * 24 + sp]);
    const last1 = n1 ? MOVES[path[n1 - 1]].face : -1;
    const tail = [];
    const dfs = (a, b, s, left, last) => {
      if (Math.max(t.pCp[a * 24 + s], t.pEp[b * 24 + s]) > left) return false;
      if (!left) return true;
      for (let m = 0; m < 10; m++) {
        const f = MOVES[P2[m]].face; if (skip(last, f)) continue;
        tail.push(P2[m]);
        if (dfs(t.cp[a * 10 + m], t.ep[b * 10 + m], t.sp[s * 10 + m], left - 1, f)) return true;
        tail.pop();
      }
      return false;
    };
    for (let d = h; d <= Math.min(10, limit - 1 - n1); d++) {
      if (dfs(cp, ep, sp, d, last1)) { best = [...path, ...tail]; limit = best.length; return; }
      if (performance.now() - t0 > ms && best) { over = true; return; }
    }
  }
  function phase1(co, eo, sl, left, last) {
    if (over || (++nodes % 2048 === 0 && best && performance.now() - t0 > ms)) { over = true; return; }
    if (Math.max(t.pCo[co * 495 + sl], t.pEo[eo * 495 + sl]) > left) return;
    if (!left) { if (path.length < limit) phase2(path.length); return; }
    for (let m = 0; m < 18 && !over; m++) {
      const f = MOVES[m].face; if (skip(last, f)) continue;
      path.push(m);
      phase1(t.co[co * 18 + m], t.eo[eo * 18 + m], t.sl[sl * 18 + m], left - 1, f);
      path.pop();
    }
  }
  for (let d = 0; d < limit && d <= 13 && !over && !(best && best.length <= good); d++) phase1(co0, eo0, sl0, d, -1);
  return best && best.map((m) => MOVES[m].name);
}

/** Moves taking the cube from state a to state b (both with centres home). */
export function route(a, b, opts) { return solveCubies(mul(inverse(toCubies(b)), toCubies(a)), opts); }
/** A scramble that gives exactly this state from solved. */
export const scrambleTo = (state, opts) => route(C.solved(), state, opts);
export { MOVES };
