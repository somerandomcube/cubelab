// Optimal cross solutions for all six colours. One table over the four cross edges (190 080 states,
// built once in well under a second) gives the distance; solutions are read off it.

import * as C from '../camera/cube/cube.js';
import { EDGES } from './cubie.js';
import { ORI } from './quat.js';

const F = 'URFDLB', PIECES = [4, 5, 6, 7]; // DR DF DL DB
let dist = null, mv = null;
// one edge's place and flip as 0-23, and where each face turn sends it
function moveTable() {
  mv = [];
  for (const f of F) for (let q = 1; q <= 3; q++) {
    const perm = C.apply(Uint8Array.from({ length: 54 }, (_, i) => i), f, q), to = new Uint8Array(24), at = new Map();
    EDGES.forEach((e, p) => { at.set(e[0], p * 2); at.set(e[1], p * 2 + 1); });
    const where = new Array(54); perm.forEach((src, dst) => { where[src] = dst; });
    EDGES.forEach((e, p) => { to[p * 2] = at.get(where[e[0]]); to[p * 2 + 1] = at.get(where[e[1]]); });
    mv.push({ name: f + ['', '2', "'"][q - 1], f: F.indexOf(f), to });
  }
}
const pack = (x) => ((x[0] * 24 + x[1]) * 24 + x[2]) * 24 + x[3];
function build() {
  moveTable(); dist = new Uint8Array(24 ** 4).fill(255);
  let cur = [PIECES.map((p) => p * 2)]; dist[pack(cur[0])] = 0;
  for (let d = 1; cur.length; d++) {
    const next = [];
    for (const x of cur) for (const m of mv) { const y = [m.to[x[0]], m.to[x[1]], m.to[x[2]], m.to[x[3]]], k = pack(y); if (dist[k] === 255) { dist[k] = d; next.push(y); } }
    cur = next;
  }
}
function read(s) { // s: the cross colour is on the bottom
  const want = PIECES.map((p) => [s[31], s[EDGES[p][1] - (EDGES[p][1] % 9) + 4]]);
  return want.map(([a, b]) => { for (let p = 0; p < 12; p++) { const [i, j] = EDGES[p]; if (s[i] === a && s[j] === b) return p * 2; if (s[i] === b && s[j] === a) return p * 2 + 1; } return 0; });
}
/** [{ colour: 0-5, hold, n, algs }], shortest first. The hold puts the colour on the bottom from white top, green front. */
export function solveCrosses(state, { max = 3 } = {}) {
  if (!dist) build();
  const holds = { 0: 'z2', 3: '', 1: 'z', 4: "z'", 2: "x'", 5: 'x' };
  return [0, 1, 2, 3, 4, 5].map((colour) => {
    let hold = holds[colour]; if (C.applyAlg(C.solved(), hold)[31] !== colour) hold = ORI.find((o) => o.u2p[3] === colour).alg;
    const x0 = read(C.applyAlg(state, hold)), n = dist[pack(x0)], algs = [], path = [];
    const walk = (x, d, last) => {
      if (!d) { algs.push(path.join(' ')); return; }
      for (const m of mv) { if (algs.length >= max) return; if (m.f === last || (last >= 0 && m.f === last - 3)) continue; const y = [m.to[x[0]], m.to[x[1]], m.to[x[2]], m.to[x[3]]]; if (dist[pack(y)] === d - 1) { path.push(m.name); walk(y, d - 1, m.f); path.pop(); } }
    };
    walk(x0, n, -1);
    return { colour, hold, n, algs };
  }).sort((a, b) => a.n - b.n);
}
