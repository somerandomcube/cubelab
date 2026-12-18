// Cubie-level view of the 54-sticker states in js/camera/cube/cube.js (Kociemba order:
// corners URF UFL ULB UBR DFR DLF DBL DRB, edges UR UF UL UB DR DF DL DB FR FL BL BR).
// cp[i] = which corner sits at place i, co[i] = its twist there; same for edges.

import * as C from '../camera/cube/cube.js';

export const CORNERS = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
export const EDGES = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const face = (i) => (i / 9) | 0;
const cKey = new Map(), eKey = new Map();
CORNERS.forEach((c, j) => { for (let r = 0; r < 3; r++) cKey.set([0, 1, 2].map((k) => face(c[(k + r) % 3])).join(), [j, (3 - r) % 3]); });
EDGES.forEach((e, j) => { for (let r = 0; r < 2; r++) eKey.set([0, 1].map((k) => face(e[(k + r) % 2])).join(), [j, r]); });

export const solvedCubies = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) });

/** 54-sticker state (centres home) → cubies; throws on a state with impossible pieces. */
export function toCubies(s) {
  const out = { cp: [], co: [], ep: [], eo: [] };
  for (const c of CORNERS) {
    const hit = cKey.get(c.map((i) => s[i]).join());
    if (!hit) throw new Error('not a real corner');
    out.cp.push(hit[0]); out.co.push(hit[1]);
  }
  for (const e of EDGES) {
    const hit = eKey.get(e.map((i) => s[i]).join());
    if (!hit) throw new Error('not a real edge');
    out.ep.push(hit[0]); out.eo.push(hit[1]);
  }
  return out;
}

export function toState({ cp, co, ep, eo }) {
  const s = C.solved();
  for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) s[CORNERS[i][(k + co[i]) % 3]] = face(CORNERS[cp[i]][k]);
  for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) s[EDGES[i][(k + eo[i]) % 2]] = face(EDGES[ep[i]][k]);
  return s;
}

/** "first a, then b" */
export function mul(a, b) {
  return {
    cp: b.cp.map((p) => a.cp[p]), co: b.cp.map((p, i) => (a.co[p] + b.co[i]) % 3),
    ep: b.ep.map((p) => a.ep[p]), eo: b.ep.map((p, i) => (a.eo[p] + b.eo[i]) % 2),
  };
}
export function inverse(a) {
  const o = solvedCubies();
  a.cp.forEach((p, i) => { o.cp[p] = i; o.co[p] = (3 - a.co[i]) % 3; });
  a.ep.forEach((p, i) => { o.ep[p] = i; o.eo[p] = a.eo[i]; });
  return o;
}
const parity = (p) => { let n = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) n ^= 1; return n; };
export const isReal = (c) => new Set(c.cp).size === 8 && new Set(c.ep).size === 12
  && c.co.reduce((a, b) => a + b, 0) % 3 === 0 && c.eo.reduce((a, b) => a + b, 0) % 2 === 0 && parity(c.cp) === parity(c.ep);
export { parity };
