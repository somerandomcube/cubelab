// 4x4 algorithm bank: published r2 / U2 lists and parity algs + generic generators.
// As in js/bld/algbank.js everything is matched by *effect*, never by label, and the
// self-test re-verifies every table entry. Lowercase = inner slice, Rw = two layers.

import {
  MOVE_PERM, AXIS, POS, NRM, N, baseOf, amountOf, expand, invert, simplify, permOf, compose, isSlice, isWide,
  invertPerm, keyOf, movedSlots, identity, format, samePerm, faceIdx,
} from './cube.js';
import { TYPE, PIECE, aligned, slotOf, stickerName } from './pieces.js';
import { ALG as ALG3, OROZCO_CORNERS, PLL as PLL3 } from '../bld/algbank.js';

export { OROZCO_CORNERS };
export const ALG = { T: ALG3.T, Y: ALG3.Y };

// ---------------------------------------------------------------- published lists

// r2 wings (buffer DFr, target spot UBr), Noah Arthurs' 4BLD tutorial. Keyed by the
// right-hand sticker of the target. Each performs "swap DFr↔target, then r2's side effect".
export const R2_NOAH = {
  UBr: 'r2',
  URf: "R' U R U' r2 U R' U' R",
  UFl: "l' B' R B U R2 U' r2 U R2 U' B' R' B l",
  ULb: "L U' L' U r2 U' L U L'",
  LUf: "B L' B' r2 B L B'",
  LFd: "B L2 B' r2 B L2 B'",
  LDb: "B L B' r2 B L' B'",
  LBu: "L' B L B' r2 B L' B' L",
  FUr: "D r U R2 U' r' U R2 U' D' r2",
  FRd: "U R U' r2 U R' U'",
  FDl: "l2 B' R B U R2 U' r2 U R2 U' B' R' B l2",
  FLu: "U' L' U r2 U' L U",
  RUb: "B' R B r2 B' R' B",
  RBd: "R B' R' B r2 B' R B R'",
  RDf: "B' R' B r2 B' R B",
  RFu: "B' R2 B r2 B' R2 B",
  BUl: "B' R B U R2 U' r2 U R2 U' B' R' B",
  BLd: "U' L U r2 U' L' U",
  BDr: "r2 D U R2 U' r U R2 U' r' D'",
  BRu: "U R' U' r2 U R U'",
  DRb: "U R2 U' r2 U R2 U'",
  DBl: "l B' R B U R2 U' r2 U R2 U' B' R' B l'",
  DLf: "U' L2 U r2 U' L2 U",
};
// SpeedSolving wiki's algs for the l/r-slice wings
export const R2_WIKI = {
  ...R2_NOAH,
  FUr: "F d R U R' d' R U' R' F' r2",
  BDr: "r2 F R U R' d R U' R' d' F'",
  BUl: "x' F U' R F' U r2 U' F R' U F' x",
  UFl: "x' l' F U' R F' U r2 U' F R' U F' l x",
  FDl: "x' l2 F U' R F' U r2 U' F R' U F' l2 x",
  DBl: "x' l F U' R F' U r2 U' F R' U F' l' x",
};
// Your own algs, the default list (2026-12-10). C is [U' f2 L2 f2 U: r2]; K, Q and W turn
// the l slice to bring their wing to C's spot first.
const R2_C = "U' f2 L2 f2 U r2 U' f2 L2 f2 U";
export const R2_MINE = {
  ...R2_NOAH,
  UFl: R2_C, FDl: `[l': ${R2_C}]`, BUl: `[l: ${R2_C}]`, DBl: `[l2: ${R2_C}]`,
};

// U2 centres (buffer Ubr, target spot Ufl), Noah Arthurs' 4BLD tutorial.
export const U2_CENTRES = {
  Ufl: 'U2',
  Ubl: "r' u r U r' u' r U r' u r U2 r' u' r U2",
  Ufr: "r' u r U' r' u' r U' r' u r U2 r' u' r U2",
  Lub: "f u2 f' U2 f u2 f'", Luf: "l' u l U2 l' u' l", Ldf: "d f' d' f U2 f' d f d'", Ldb: "l d l' U2 l d' l'",
  Ful: "f u' f' U2 f u f'", Fur: "l' u2 l U2 l' u2 l", Fdr: "f' d' f U2 f' d f", Fdl: "d l d' l' U2 l d l' d'",
  Ruf: "u' f u f' U2 f u' f' u", Rub: "l' u' l U2 l' u l", Rdb: "f' d2 f U2 f' d2 f", Rdf: "l d' l' U2 l d l'",
  Bur: "f u f' U2 f u' f'", Bul: "u' l' u l U2 l' u' l u", Bdl: "f' d f U2 f' d' f", Bdr: "l d2 l' U2 l d2 l'",
  Dfl: "D' l B2 d2 B2 l' U2 l B2 d2 B2 l' D", Dfr: "D2 l B2 d2 B2 l' U2 l B2 d2 B2 l' D2",
  Dbr: "D l B2 d2 B2 l' U2 l B2 d2 B2 l' D'", Dbl: "l B2 d2 B2 l' U2 l B2 d2 B2 l'",
};

// Your own U2 algs for buffer Ubl (A), target spot Ufr (C). B and D are a commutator plus U2
// (D's is B's backwards); the D face is V's alg after a D turn. Every other letter stays
// Noah's list turned to Ubl.
const U2_V = "r2 D' r2 D r2 U2 r2 D' r2 D r2";
export const U2_MINE = {
  buffer: 'Ubl',
  algs: {
    Ubr: "Rw' F' U r U' l' U r' U' l F Rw U2", Ufl: "U2 Rw' F' l' U r U' l U r' U' F Rw",
    Dfr: U2_V, Dfl: `[D: ${U2_V}]`, Dbl: `[D2: ${U2_V}]`, Dbr: `[D': ${U2_V}]`,
  },
};

// The same list for any U buffer (target: the diagonal opposite). Turning or mirroring the
// whole cube around the U layer keeps U2 as it is, so each target has two versions; the
// easier one is used.
const u2Tables = new Map();
export function u2Table(buffer) {
  if (u2Tables.has(buffer)) return u2Tables.get(buffer);
  const from = slotOf('Ubr');
  let table = U2_CENTRES;
  if (buffer !== from) {
    const vkey = (p, n) => `${p}|${n}`;
    const index = new Map(POS.map((p, i) => [vkey(p, NRM[i]), i]));
    const flip = ([x, y, z]) => [-x || 0, y, z];
    const mirror = POS.map((p, i) => index.get(vkey(flip(p), flip(NRM[i]))));
    const token = new Map(ALL_MOVES.map((m) => [keyOf(MOVE_PERM[m]), m]));
    const best = {};
    for (const m of [identity(), mirror]) for (const y of [[], ['y'], ['y2'], ["y'"]]) {
      const q = compose(m, permOf(y));
      if (q[from] !== buffer) continue;
      const relabel = (t) => {
        const p = new Uint8Array(N);
        for (let i = 0; i < N; i++) p[q[i]] = q[MOVE_PERM[t][i]];
        return token.get(keyOf(p));
      };
      for (const [name, alg] of Object.entries(U2_CENTRES)) {
        const moves = expand(alg).map(relabel);
        const target = stickerName(q[slotOf(name)]);
        const sc = score(moves);
        if (!best[target] || sc < best[target].sc) best[target] = { sc, alg: format(moves, 'r') };
      }
    }
    table = Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v.alg]));
  }
  u2Tables.set(buffer, table);
  return table;
}

// Parity algs. They are conjugated with setup moves to reach the pieces a solve needs.
export const PARITY = [
  { name: 'wing parity', notation: "l' U2 l' U2 F2 l' F2 r U2 r' U2 l2" }, // UFr ↔ UBr
  { name: 'wing parity', notation: "r2 B2 U2 l U2 r' U2 r U2 F2 r F2 l' B2 r2" }, // UFl ↔ UFr
  { name: 'PLL parity', notation: 'Uw2 Rw2 U2 r2 U2 Rw2 Uw2' }, // two edge pairs
  { name: 'PLL parity', notation: 'r2 U2 r2 Uw2 r2 u2' },
  { name: 'corner parity', notation: "R U R' U' R' F R2 U' R' U' R U R' F' U' Rw2 F2 U2 r2 U2 F2 Rw2 U" }, // UFR ↔ UBR
];
// standard full forms, preferred when they do exactly what is needed
export const PARITY_STD = [
  { name: 'wing parity', notation: "[D' L' F: (l' U2 l' U2 F2 l' F2 r U2 r' U2 l2)]" }, // DFr ↔ UBr (r2)
  { name: 'wing parity', notation: "l' U2 l' U2 F2 l' F2 r U2 r' U2 l2" }, // UFr ↔ UBr (Orozco)
  // UB ↔ UL (Old Pochmann's odd corners): your own alg, no setup; it also turns the U centres
  // within U. Was [B U' B': (Uw2 Rw2 U2 r2 U2 Rw2 Uw2)].
  { name: 'PLL parity', notation: "Rw U r' U R' U' r U R U' Rw' U Rw' U' Rw2 U' Rw' U Rw' U Rw U2" },
  { name: 'corner parity', notation: "R U R' U' R' F R2 U' R' U' R U R' F' U' Rw2 F2 U2 r2 U2 F2 Rw2 U" },
];

// ---------------------------------------------------------------- scoring & movesets

const MOVE_W = {
  U: 1, R: 1, D: 1.1, F: 1.15, L: 1.15, B: 1.6,
  '2U': 1.25, '2D': 1.3, '2R': 1.15, '2L': 1.2, '2F': 1.4, '2B': 1.7,
  Uw: 1.2, Dw: 1.35, Rw: 1.15, Lw: 1.25, Fw: 1.4, Bw: 1.7,
  x: 0.9, y: 0.9, z: 1.1,
};
export function score(moves) {
  let s = 0;
  for (const t of moves) s += (MOVE_W[baseOf(t)] ?? 1.6) + (amountOf(t) === 2 ? 0.05 : 0);
  return s;
}

const tri = (b) => [b, b + "'", b + '2'];
const F6 = ['U', 'R', 'F', 'D', 'L', 'B'];
export const MOVESET = {
  FACE: F6.flatMap(tri),
  WIDE: F6.map((f) => f + 'w').flatMap(tri),
  SLICE: F6.map((f) => '2' + f).flatMap(tri),
};
export const ALL_MOVES = [...MOVESET.FACE, ...MOVESET.SLICE, ...MOVESET.WIDE];

// notation strings are written with lowercase slices; show them as 2R if asked
export function styleNotation(str, style) {
  if (style !== '2R') return str;
  return str.replace(/(^|[\s[(:,])([urfdlb])(?=(?:2|'|2')?(?:[\s\]),:]|$))/g, (m, pre, s) => pre + '2' + s.toUpperCase());
}

// ---------------------------------------------------------------- effects

// Aligned piece swap between buffer slot b and slot x (same hand, for wings).
export function tau(b, x) {
  const p = identity();
  const bp = aligned(b), xp = aligned(x);
  for (let k = 0; k < bp.length; k++) { p[bp[k]] = xp[k]; p[xp[k]] = bp[k]; }
  return p;
}

// Same effect on corners and wings, and every centre ends on the right face. Once the
// centres are solved that is all that matters (outer turns spin same-coloured centres).
export function sameUpToCentres(a, b) {
  for (let i = 0; i < N; i++) {
    if (TYPE[i] === 'x' ? faceIdx(a[i]) !== faceIdx(b[i]) : a[i] !== b[i]) return false;
  }
  return true;
}
export const restrict = (p, type) => p.map((v, i) => (TYPE[i] === type ? v : i));
// the perm with the centres left out
export const withoutCentres = (p) => p.map((v, i) => (TYPE[i] === 'x' ? i : v));

export function classify(p) {
  const moved = movedSlots(p);
  const n = { c: new Set(), w: new Set(), x: new Set() };
  for (const i of moved) n[TYPE[i]].add(PIECE[i]);
  const cMoving = moved.filter((i) => TYPE[i] === 'c' && PIECE[p[i]] !== PIECE[i]).length;
  return { moved, c: n.c.size, w: n.w.size, x: n.x.size, cMoving };
}

// conjugate lookup: alg S·C·S⁻¹ has effect T  ⇔  C has effect need, need[S[i]] = S[T[i]]
function conjKey(T, moved, S) {
  const pairs = [];
  for (const i of moved) pairs.push([S[i], S[T[i]]]);
  pairs.sort((a, b) => a[0] - b[0]);
  let k = '';
  for (const [a, b] of pairs) k += a + '>' + b + ',';
  return k;
}

const setupCache = new Map();
export function setupList(moves, maxLen) {
  const ck = moves.join(' ') + '|' + maxLen;
  if (setupCache.has(ck)) return setupCache.get(ck);
  const out = [{ moves: [], perm: identity() }];
  let frontier = out.slice();
  for (let L = 1; L <= maxLen; L++) {
    const next = [];
    for (const s of frontier) {
      for (const m of moves) {
        // moves on one axis commute: keep one canonical order, no base twice
        let ok = true;
        for (let k = s.moves.length - 1; k >= 0; k--) {
          const l = s.moves[k];
          if (AXIS[baseOf(l)] !== AXIS[baseOf(m)]) break;
          if (baseOf(l) >= baseOf(m)) { ok = false; break; }
        }
        if (!ok) continue;
        const mp = MOVE_PERM[m];
        const perm = new Uint8Array(N);
        for (let i = 0; i < N; i++) perm[i] = mp[s.perm[i]];
        next.push({ moves: [...s.moves, m], perm });
      }
    }
    out.push(...next);
    frontier = next;
  }
  setupCache.set(ck, out);
  return out;
}

// ---------------------------------------------------------------- commutators

// All pure 3-cycles [A, B] of one piece type with A = [x: y] (or one turn) and B one turn.
// Nothing else may move, not even a centre of the same colour, so they can be used at any
// point of the solve.
const pureCache = {};
function pureComms(type) {
  if (pureCache[type]) return pureCache[type];
  const gens = type === 'c' ? MOVESET.FACE : ALL_MOVES;
  const inserts = [];
  for (const x of gens) for (const y of gens) if (AXIS[baseOf(x)] !== AXIS[baseOf(y)]) inserts.push([x, y, ...invert([x])]);
  if (type !== 'c') for (const s of gens) inserts.push([s]);
  const want = { c: 9, w: 6, x: 3 }[type];
  const inter = gens.map((m) => [m, MOVE_PERM[m], MOVE_PERM[invert([m])[0]], AXIS[baseOf(m)]]);
  // check the slots that usually give a non-pure candidate away first
  const order = [...Array(N).keys()].sort((a, b) => (TYPE[a] === type) - (TYPE[b] === type));
  const dict = new Map();
  for (const A of inserts) {
    const pA = permOf(A), pAi = invertPerm(pA);
    const axA = A.length === 1 ? AXIS[baseOf(A[0])] : null;
    for (const [b, pB, pBi, axB] of inter) {
      if (axA === axB) continue;
      const p = new Uint8Array(N);
      let moved = 0, ok = true;
      for (const i of order) {
        const v = pBi[pAi[pB[pA[i]]]];
        p[i] = v;
        if (v !== i && (TYPE[i] !== type || ++moved > want)) { ok = false; break; }
      }
      if (!ok || moved !== want) continue;
      const sc = score(simplify([...A, b, ...invert(A), ...invert([b])])) + 0.01 * (A.length + 1);
      const k1 = keyOf(p);
      if (!dict.has(k1) || dict.get(k1).score > sc) dict.set(k1, { A, B: [b], score: sc });
      const k2 = keyOf(invertPerm(p));
      if (!dict.has(k2) || dict.get(k2).score > sc) dict.set(k2, { A: [b], B: A, score: sc });
    }
  }
  pureCache[type] = dict;
  return dict;
}

function baseDict(list, keyFn = keyOf) {
  const dict = new Map();
  for (const { name, notation } of list) {
    const moves = expand(notation);
    const perm = permOf(moves);
    const k = keyFn(perm);
    const sc = score(simplify(moves));
    if (!dict.has(k) || dict.get(k).score > sc) dict.set(k, { name, notation, moves, perm, score: sc });
  }
  return dict;
}

let twistDict;
function twists() {
  if (!twistDict) {
    const X = "R' D' R D R' D' R";
    twistDict = baseDict(['U', 'U2', "U'"].flatMap((u) => [
      { name: 'twist', notation: `[${u}, ${X}]` }, { name: 'twist', notation: `[${X}, ${u}]` },
    ]));
  }
  return twistDict;
}

// Best conjugate S·core·S⁻¹ (S from setups) whose effect is exactly T.
function conjSearch(T, dict, setups, mk, accept = null) {
  const moved = movedSlots(T);
  let best = null;
  for (const s of setups) {
    const e = dict.get(conjKey(T, moved, s.perm));
    if (!e) continue;
    const core = mk(e);
    const full = simplify([...s.moves, ...core.moves, ...invert(s.moves)]);
    const sc = score(full) + 0.6 * s.moves.length;
    if (best && sc >= best.score) continue;
    if (accept && !accept(full)) continue;
    best = { ...core, setup: s.moves, moves: full, score: sc };
  }
  return best;
}

const commMoves = (e) => ({
  moves: [...e.A, ...e.B, ...invert(e.A), ...invert(e.B)], A: e.A, B: e.B, kind: 'comm',
});

const algCache = new Map();
/**
 * Find an algorithm whose effect is exactly the permutation T (a 3-cycle of one piece type,
 * or a two-corner twist). preferred: Map(key -> entry) checked first.
 */
export function findAlg(T, { preferred = null } = {}) {
  const k = keyOf(T);
  if (!k) return { moves: [], kind: 'none', setup: [] };
  if (preferred && preferred.has(k)) {
    const e = preferred.get(k);
    return { moves: e.moves, kind: 'table', name: e.name, label: e.label, setup: [], tableNotation: e.notation, inverse: !!e.inverse };
  }
  if (algCache.has(k)) return algCache.get(k);
  const info = classify(T);
  const { FACE, SLICE } = MOVESET;
  const total = info.c + info.w + info.x;
  let res = null;
  if (total === 3 && (info.c === 3 || info.w === 3 || info.x === 3)) {
    const type = info.c ? 'c' : info.w ? 'w' : 'x';
    const dict = pureComms(type);
    res = type === 'c'
      ? conjSearch(T, dict, setupList(FACE, 2), commMoves) || conjSearch(T, dict, setupList(FACE, 3), commMoves)
      : conjSearch(T, dict, setupList([...FACE, ...SLICE], 2), commMoves)
        || conjSearch(T, dict, setupList(FACE, 3), commMoves)
        || conjSearch(T, dict, setupList(ALL_MOVES, 2), commMoves);
  } else if (total === 2 && info.c === 2 && info.cMoving === 0) {
    const mk = (e) => ({ moves: e.moves, kind: 'twist', baseNotation: e.notation });
    res = conjSearch(T, twists(), setupList(FACE, 2), mk) || conjSearch(T, twists(), setupList(FACE, 3), mk);
  }
  algCache.set(k, res);
  return res;
}

// ---------------------------------------------------------------- parity

let parityDict, parityPref;
/**
 * Parity alg whose effect on corners and wings is exactly T (centres stay on their faces;
 * with `exactCentres` no centre may move at all). Returns an alg or null.
 */
export function findParity(T, { exactCentres = false } = {}) {
  const want = withoutCentres(T);
  if (!parityDict) {
    const key = (p) => keyOf(withoutCentres(p));
    parityDict = baseDict(PARITY, key);
    parityPref = baseDict(PARITY_STD, key);
  }
  const accept = (moves) => {
    const p = permOf(moves);
    return exactCentres ? samePerm(p, want) : sameUpToCentres(p, want);
  };
  const std = parityPref.get(keyOf(want));
  if (std && accept(std.moves)) return { kind: 'parity', name: std.name, moves: simplify(std.moves), setup: [], baseNotation: std.notation };
  const mk = (e) => ({ moves: e.moves, kind: 'parity', name: e.name, baseNotation: e.notation });
  const { FACE, SLICE } = MOVESET;
  return conjSearch(want, parityDict, setupList(FACE, 2), mk, accept)
    || conjSearch(want, parityDict, setupList(FACE, 3), mk, accept)
    || conjSearch(want, parityDict, setupList([...FACE, ...SLICE], 2), mk, accept)
    || conjSearch(want, parityDict, setupList(FACE, 4), mk, accept);
}

// PLLs that are outer turns only — for Old Pochmann corner swaps with a custom buffer
export const FACE_PLL = Object.entries(PLL3).filter(([, a]) => !/[MESurfdlb]/.test(a));

// [setup: PLL] (outer turns) with exactly the effect T on corners and wings, centres kept on
// their faces — the fallback for Old Pochmann corners with an unusual buffer.
let pllDict;
export function findFacePLL(T) {
  const want = withoutCentres(T);
  if (!pllDict) {
    pllDict = baseDict(FACE_PLL.flatMap(([n, a]) => ['', ' U', ' U2', " U'"].map((auf) => ({ name: `${n} perm`, notation: a + auf }))),
      (p) => keyOf(withoutCentres(p)));
  }
  const mk = (e) => ({ moves: e.moves, kind: 'pll', name: e.name, baseNotation: e.notation });
  const accept = (moves) => sameUpToCentres(permOf(moves), want);
  return conjSearch(want, pllDict, setupList(MOVESET.FACE, 2), mk, accept) || conjSearch(want, pllDict, setupList(MOVESET.FACE, 3), mk, accept);
}

// Build a Map(key -> entry) from a {name: notation} table (for findAlg's `preferred`),
// registering both the alg and its inverse. 3x3 notation that does not carry over to the
// 4x4 simply has a different effect and is never looked up.
export function tableDict(table, label = '') {
  const dict = new Map();
  for (const [name, notation] of Object.entries(table)) {
    const moves = expand(notation);
    const p = permOf(moves);
    dict.set(keyOf(p), { name, notation, moves, label, inverse: false });
    const ki = keyOf(invertPerm(p));
    if (!dict.has(ki)) dict.set(ki, { name, notation, moves: invert(moves), label, inverse: true });
  }
  return dict;
}

// Human-readable notation for a findAlg / findParity result (not for tables).
export function notationOf(r, style) {
  if (!r || r.kind === 'none') return '';
  const f = (m) => format(m, style);
  if (r.kind === 'table') return styleNotation(r.tableNotation, style);
  const core = r.kind === 'comm' ? `[${f(r.A)}, ${f(r.B)}]` : styleNotation(r.baseNotation, style);
  if (!r.setup.length) return core;
  return r.kind === 'comm' ? `[${f(r.setup)}: ${core}]` : `[${f(r.setup)}: (${core})]`;
}

// ---------------------------------------------------------------- setup moves

/**
 * Shortest move sequences bringing sticker `from` onto one of `dests`, using only moves
 * that never disturb `protect` slots. Returns { moves, dest } or null.
 */
export function findSetup(from, dests, protect, moves, { maxDepth = 6, prefer = null } = {}) {
  const allowed = moves.filter((m) => protect.every((s) => MOVE_PERM[m][s] === s));
  const destSet = new Set(dests);
  if (destSet.has(from)) return { moves: [], dest: from };
  const dist = new Map([...destSet].map((d) => [d, 0]));
  let frontier = [...destSet];
  for (let d = 1; d <= maxDepth && frontier.length; d++) {
    const next = [];
    for (const s of frontier) for (const m of allowed) {
      const prev = MOVE_PERM[invert([m])[0]][s];
      if (!dist.has(prev)) { dist.set(prev, d); next.push(prev); }
    }
    frontier = next;
  }
  if (!dist.has(from)) return null;
  const n = dist.get(from);
  const found = [];
  const walk = (slot, path) => {
    if (path.length === n) { if (destSet.has(slot)) found.push(path.slice()); return; }
    const last = path[path.length - 1];
    for (const m of allowed) {
      if (last && baseOf(last) === baseOf(m)) continue;
      const nx = MOVE_PERM[m][slot];
      if (dist.get(nx) === n - path.length - 1) { path.push(m); walk(nx, path); path.pop(); }
    }
  };
  walk(from, []);
  // equal length: outer turns before slices before wide turns, fewer half turns, then
  // routes through the front, then the preferred move order
  const rank = (seq) => {
    let r = seq.length, pos = from;
    seq.forEach((m, i) => {
      const b = baseOf(m);
      if (amountOf(m) === 2) r += 0.05;
      if (isSlice(b)) r += 0.03;
      if (isWide(b)) r += 0.06;
      if (b.includes('B')) r += 0.02;
      pos = MOVE_PERM[m][pos];
      if (i < seq.length - 1) r -= (0.003 * POS[pos][2]) / ((i + 1) * (i + 1));
      if (prefer) r += 0.0001 * (prefer.indexOf(b) + 1) / (i + 1);
    });
    return r;
  };
  found.sort((a, b) => rank(a) - rank(b));
  const best = found[0];
  return { moves: best, dest: permOf(best)[from] };
}

// Sequences whose *net* effect leaves `protect` untouched (outer turns, up to maxDepth).
export function findSetupNet(from, dests, protect, moves, maxDepth = 4) {
  const destSet = new Set(dests);
  if (destSet.has(from)) return { moves: [], dest: from };
  for (let depth = 1; depth <= maxDepth; depth++) {
    let best = null;
    const rec = (pos, prot, path) => {
      if (path.length === depth) {
        if (destSet.has(pos) && prot.every((s, i) => s === protect[i])) {
          const sc = score(path);
          if (!best || sc < best.sc) best = { moves: path.slice(), dest: pos, sc };
        }
        return;
      }
      const last = path[path.length - 1];
      for (const m of moves) {
        if (last && baseOf(last) === baseOf(m)) continue;
        const mp = MOVE_PERM[m];
        path.push(m);
        rec(mp[pos], prot.map((s) => mp[s]), path);
        path.pop();
      }
    };
    rec(from, protect.slice(), []);
    if (best) return { moves: best.moves, dest: best.dest };
  }
  return null;
}

/**
 * For every slot: the best sequence (two halves of up to 2 + 2, then 3 + 2 moves) that
 * brings it to `dest` while each slot in `fixed` and the set `setwise` end where they were.
 * Map(slot -> moves).
 */
export function netSetupTable(dest, fixed, setwise, wanted) {
  const best = new Map();
  const sig = (perm) => {
    let k = '';
    for (const s of fixed) k += String.fromCharCode(perm[s]);
    const im = setwise.map((s) => perm[s]).sort((a, b) => a - b);
    for (const v of im) k += String.fromCharCode(v + 200);
    return k;
  };
  const join = (first, second) => {
    const bySig = new Map();
    for (const B of second) {
      const inv = invertPerm(B.perm);
      const k = sig(inv);
      if (!bySig.has(k)) bySig.set(k, []);
      bySig.get(k).push({ moves: B.moves, inv });
    }
    for (const A of first) {
      const list = bySig.get(sig(A.perm));
      if (!list) continue;
      const aInv = invertPerm(A.perm);
      for (const B of list) {
        const x = aInv[B.inv[dest]];
        const cur = best.get(x);
        const raw = [...A.moves, ...B.moves];
        const rough = score(raw);
        if (cur && cur.score <= rough - 3) continue;
        const moves = simplify(raw);
        const sc = score(moves);
        if (!cur || sc < cur.score) best.set(x, { moves, score: sc });
      }
    }
  };
  const two = setupList(ALL_MOVES, 2);
  join(two, two);
  if (wanted.some((x) => !best.has(x))) join(setupList([...MOVESET.FACE, ...MOVESET.SLICE], 3), two);
  return best;
}

export { slotOf, compose };
