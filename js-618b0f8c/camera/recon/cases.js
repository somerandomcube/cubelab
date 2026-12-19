// Last-layer case recognition from cube STATE, modulo pre- and post-AUF.
//
// Tables are generated from the MIT alg lists in js/camera/data/algs/ (spencerchubb/cubingapp,
// © 2024 Spencer Chubb): each case state = solved cube with the alg's inverse applied.
// Verified in js/camera/tests/cases.test.js (all 57 OLL / 21 PLL distinct and complete).
//
// Keys work in the "LL frame": the state rotated so the cross colour is on D (last layer on U).
//   OLL key  — which LL stickers show the LL colour, minimised over 4 pre-AUFs.
//   full key — LL sticker colours, minimised over 4 pre-AUFs × 4 side-colour relabellings
//              (= post-AUF / viewing side). Used for PLL, ZBLL and 1LLL.
//   COLL key — corner sticker colours + edge orientation, same minimisation.

import * as C from '../cube/cube.js';

const U_FACE = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const SIDE_TOP = [9, 10, 11, 18, 19, 20, 36, 37, 38, 45, 46, 47];
export const LL_IDX = [...U_FACE, ...SIDE_TOP];
const CORNER_IDX = [0, 2, 6, 8, 9, 11, 18, 20, 36, 38, 45, 47];
const EDGE_IDX = [1, 3, 5, 7, 10, 19, 37, 46];
// side centres in the order a U turn carries stickers: F → L → B → R → F
const SIDE_CENTRES = [22, 40, 49, 13];

/** Rotate a state so colour `c` is the D centre (LL on U). */
export function toLLFrame(s, c) {
  for (const { gather } of C.ROTATIONS) {
    if (s[gather[31]] !== c) continue;
    const out = new Uint8Array(54);
    for (let j = 0; j < 54; j++) out[j] = s[gather[j]];
    return out;
  }
  throw new Error('colour not a centre');
}

/** First two layers solved (in LL frame): everything except the LL stickers matches its centre. */
export function f2lSolved(t) {
  for (let f = 0; f < 6; f++) {
    if (f === 0) continue;
    const c = t[f * 9 + 4];
    for (let k = f === 3 ? 0 : 3; k < 9; k++) if (t[f * 9 + k] !== c) return false;
  }
  return true;
}

function relabel(t, b) {
  if (!b) return (x) => x;
  const cols = SIDE_CENTRES.map((i) => t[i]);
  const m = new Map(cols.map((c, i) => [c, cols[(i + b) % 4]]));
  return (x) => (m.has(x) ? m.get(x) : x);
}

function keyOf(t, idx, kind, llColour) {
  let best = null;
  for (let a = 0; a < 4; a++) {
    const u = a ? C.apply(t, 'U', a) : t;
    for (let b = 0; b < (kind === 'oll' ? 1 : 4); b++) {
      const rl = relabel(u, b);
      let s = '';
      for (const i of idx) {
        if (kind === 'oll') s += u[i] === llColour ? 'x' : '.';
        else if (kind === 'coll' && EDGE_IDX.includes(i)) s += u[i] === llColour ? 'x' : '.';
        else s += String.fromCharCode(97 + rl(u[i]));
      }
      if (best === null || s < best) best = s;
    }
  }
  return best;
}

const CENTRES = [4, 13, 22, 31, 40, 49];
/** the same cube with its colours renamed so every centre is home (a white cross and a yellow one look alike) */
export function homeColours(t) { const m = []; CENTRES.forEach((i, f) => { m[t[i]] = f; }); return t.map((c) => m[c]); }

export function llKeys(state) {
  const t = homeColours(state), ll = t[4];
  return {
    oll: keyOf(t, LL_IDX, 'oll', ll),
    full: keyOf(t, LL_IDX, 'full', ll),
    coll: keyOf(t, LL_IDX, 'coll', ll),
  };
}

export const isLLOriented = (t) => U_FACE.every((i) => t[i] === t[4]);
export const llEdgesOriented = (t) => [1, 3, 5, 7].every((i) => t[i] === t[4]);
export const llCornersOriented = (t) => [0, 2, 6, 8].every((i) => t[i] === t[4]);

/** LL solved up to a final AUF? */
export function llSolvedModAUF(t) {
  for (let a = 0; a < 4; a++) if (C.isSolved(a ? C.apply(t, 'U', a) : t)) return true;
  return false;
}

/** corners solved relative to each other (any AUF) and oriented */
export function llCornersSolved(t) {
  for (let a = 0; a < 4; a++) {
    const u = a ? C.apply(t, 'U', a) : t;
    if (CORNER_IDX.every((i) => (i < 9 ? u[i] === u[4] : u[i] === u[(((i / 9) | 0) * 9) + 4]))) return true;
  }
  return false;
}

export const OLL_NICKNAMES = { 21: 'H', 22: 'Pi', 23: 'Headlights', 24: 'Chameleon', 25: 'Bowtie', 26: 'Antisune', 27: 'Sune' };
export const NAMED_ALGS = { "R U R' U R U2 R'": 'Sune', "R U2 R' U' R U' R'": 'Antisune' };

let TABLES = null;
/** Build all tables (cached). */
export async function loadCaseTables(base = new URL('../data/algs/', import.meta.url).href) {
  if (TABLES) return TABLES;
  const get = async (n) => (await (await fetch(base + n + '.json')).json()).cases;
  const [oll, pll, coll, zbll] = await Promise.all(['OLL', 'PLL', 'COLL', 'ZBLL'].map(get));
  TABLES = buildTables({ oll, pll, coll, zbll });
  return TABLES;
}

export function caseState(alg) {
  return C.applyAlg(C.solved(), C.invertAlg(C.parseAlg(alg)));
}

export function buildTables({ oll, pll, coll, zbll }) {
  const T = { oll: new Map(), pll: new Map(), coll: new Map(), zbll: new Map(), algs: { oll: [], coll: [] }, problems: [] };
  const add = (map, key, entry, label) => {
    if (map.has(key) && map.get(key).name !== entry.name) T.problems.push(`${label}: ${entry.name} has the same key as ${map.get(key).name}`);
    else map.set(key, entry);
  };
  const each = (cases, fn) => { for (const [name, c] of Object.entries(cases)) for (const alg of Object.keys(c.algs)) fn(name, c, alg); };
  each(oll, (name, c, alg) => {
    const t = toLLFrame(caseState(alg), 3);
    if (!f2lSolved(t)) T.problems.push(`${name}: "${alg}" breaks F2L`);
    const num = +name.split(' ')[1];
    add(T.oll, llKeys(t).oll, { name, num, nick: OLL_NICKNAMES[num] || null, subset: c.subset }, 'OLL');
    T.algs.oll.push({ name, alg });
  });
  each(pll, (name, c, alg) => {
    const t = toLLFrame(caseState(alg), 3);
    if (!f2lSolved(t) || !isLLOriented(t)) T.problems.push(`${name}: "${alg}" is not a PLL`);
    add(T.pll, llKeys(t).full, { name: name.replace(' perm', ''), subset: c.subset }, 'PLL');
  });
  each(coll, (name, c, alg) => {
    const t = toLLFrame(caseState(alg), 3);
    if (!f2lSolved(t) || !llEdgesOriented(t)) T.problems.push(`${name}: "${alg}" is not a COLL`);
    add(T.coll, llKeys(t).coll, { name, subset: c.subset }, 'COLL');
    T.algs.coll.push({ name, alg });
  });
  each(zbll, (name, c, alg) => {
    const t = toLLFrame(caseState(alg), 3);
    if (!f2lSolved(t) || !llEdgesOriented(t)) T.problems.push(`${name}: "${alg}" is not a ZBLL`);
    add(T.zbll, llKeys(t).full, { name, subset: c.subset }, 'ZBLL');
  });
  return T;
}
