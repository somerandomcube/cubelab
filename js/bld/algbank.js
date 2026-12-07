// Algorithm bank: standard BLD algorithms + generic generators.
//
// Everything here is matched by *effect* (the permutation an algorithm performs), so
// a method never trusts a label: it asks "which algorithm does exactly this?" and the
// self-test re-verifies every table entry against the cube model.

import {
  MOVE_PERM, AXIS, POS, baseOf, amountOf, expand, invert, simplify, permOf, compose,
  invertPerm, keyOf, movedSlots, identity, format,
} from './cube.js';
import { TYPE, PIECE, aligned, slotOf } from './pieces.js';

// ---------------------------------------------------------------- standard algs

export const ALG = {
  T: "R U R' U' R' F R2 U' R' U' R U R' F'",
  // J perms that swap UR with UB / UF and UFR with UBR — same side effect as the T perm
  Ja: "x R2 F R F' R U2 r' U r U2 x'",
  Jb: "R U R' F' R U R' U' R' F R2 U' R' U'",
  // Old Pochmann corners: Y perm without the outer F … F' (swaps UBL↔DFR and UB↔UL)
  Y: "R U' R' U' R U R' F' R U R' U' R' F R",
  // J Perm's Old Pochmann parity (an R perm): swaps UFR↔UBR and UB↔UL
  OPparity: "R U' R' U' R U R D R' U' R D' R' U2 R' U'",
  // M2 parity: swaps UB↔UL and restores the M slice (centres + UF/DB)
  M2parity: "D' L2 D M2 D' L2 D",
};

// M2 (buffer DF, target UB). Keyed by target sticker. Each alg performs
// "swap DF↔target, then M2's side effect (UF↔DB + M-slice centres)".
export const M2_CLASSIC = {
  UB: 'M2',
  UR: "R U R' U' M2 U R U' R'",
  UF: "U2 M' U2 M'",
  UL: "L' U' L U M2 U' L' U L",
  LU: "B L' B' M2 B L B'",
  LF: "B L2 B' M2 B L2 B'",
  LD: "B L B' M2 B L' B'",
  LB: "L' B L B' M2 B L' B' L",
  FU: "D M' U R2 U' M U R2 U' D' M2",
  FR: "U R U' M2 U R' U'",
  FL: "U' L' U M2 U' L U",
  RU: "B' R B M2 B' R' B",
  RB: "R' B' R B M2 B' R' B R",
  RD: "B' R' B M2 B' R B",
  RF: "B' R2 B M2 B' R2 B",
  BU: "U B' R U' B M2 B' U R' B U'",
  BL: "U' L U M2 U' L' U",
  BD: "M2 D U R2 U' M' U R2 U' M D'",
  BR: "U R' U' M2 U R U'",
  DR: "U R2 U' M2 U R2 U'",
  DB: 'M U2 M U2',
  DL: "U' L2 U M2 U' L2 U",
};
// The "advanced" special cases supplied by the user (all verified).
export const M2_ADVANCED = {
  ...M2_CLASSIC,
  BU: "U R' F' R S R' F R S' U M' U2 M'",
  FU: "U' R' F' R S R' F R S' U M2",
  BD: "M2 U' S R' F' R S' R' F R U",
  UF: "U2 M' U2 M'",
  DB: 'M U2 M U2',
};

// Orozco (speedsolving wiki). Each listed alg performs helper → target → buffer;
// the first target of a pair uses its inverse.
export const OROZCO_CORNERS = { // buffer UFR, helper UBR
  UBL: "[x R2: [D2, R U R']]", UFL: "[x' R2: [R' U' R, D2]]", LUB: "[R2: [R' U R, D]]",
  LUF: "[R2: [D', R U' R']]", LDF: "[R' D R, U]", LDB: "[U', R D' R']", FUL: "[R2: [R' U2 R, D]]",
  FDR: "[D' R' D R, U]", FDL: "[D R' D' R, U]", RDB: "[U', R D R']", RDF: "[R' D' R, U]",
  BUL: "[R2: [D', R U2 R']]", BDL: "[U', D' R D R']", BDR: "[U', D R D' R']", DFL: "[F2, l U l']",
  DFR: "R' D R U' R D' R' U R D R' U R' D' R U'", DBR: "U' R D' R' U R' D R U R' D' R U' R D R'",
  DBL: "[l' U' l, B2]",
  RUB: "[U, R' D' R D R' D' R]", BUR: "[U, R' D R D' R' D R]", // helper twists
};
export const OROZCO_EDGES = { // buffer UF, helper UR
  UB: "M2 u' M' u2 M' u' M2", UL: "[M2 U: [M, U2]]", LU: "[S', L F' L']", LF: "[U', R' E R]",
  LD: "[M D M', U]", LB: "[U', R E' R']", FR: "[M U M' U', R]", FD: "[M', R U' R' U]",
  FL: "[U', R E2 R']", RB: "[U2: [U', L' E L]]", RD: "[U', R' E' R]", RF: "[U2: [U', L E' L']]",
  BU: "[M, R' U' R U]", BL: "L' U' L' U' L U L U L U'", BD: 'U M U M\' U M U M\'',
  BR: "R U R U R U' R' U' R' U'", DF: "M U2 M U M' U2 M' U'", DR: "U R' U' R U R U R U' R' U2",
  DB: "[R': [M2, U' R U]]", DL: "U' L' U' L U L U L U' L'",
  RU: "R' F R U' M' U2 M U' S R' F' R S'", // helper flip
};

export const PLL = {
  Aa: "x R' U R' D2 R U' R' D2 R2 x'", Ab: "x R2 D2 R U R' D2 R U' R x'",
  E: "x' R U' R' D R U R' D' R U R' D R U' R' D' x", F: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
  Ga: "R2 U R' U R' U' R U' R2 U' D R' U R D'", Gb: "R' U' R U D' R2 U R' U R U' R U' R2 D",
  Gc: "R2 U' R U' R U R' U R2 U D' R U' R' D", Gd: "R U R' U' D R2 U' R U' R' U R' U R2 D'",
  H: 'M2 U M2 U2 M2 U M2', Ja: "x R2 F R F' R U2 r' U r U2 x'", Jb: "R U R' F' R U R' U' R' F R2 U' R'",
  Na: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'",
  Nb: "R' U R U' R' F' U' F R U R' F R' F' R U' R",
  Ra: "R U' R' U' R U R D R' U' R D' R' U2 R'", Rb: "R' U2 R U2 R' F R U R' U' R' F' R2",
  T: "R U R' U' R' F R2 U' R' U' R U R' F'", Ua: "M2 U M U2 M' U M2", Ub: "M2 U' M U2 M' U' M2",
  Y: "F R U' R' U' R U R' F' R U R' U' R' F R F'", Z: "M' U M2 U M2 U M' U2 M2",
};

// ---------------------------------------------------------------- scoring

// Rough "how pleasant is this move" weights (U/R easiest; B, S, E and wide moves rarer
// in commonly used commutators).
const MOVE_W = {
  U: 1, R: 1, D: 1.1, F: 1.15, L: 1.15, B: 1.6, M: 1.1, E: 1.5, S: 1.6,
  u: 1.45, d: 1.45, r: 1.3, l: 1.3, f: 1.5, b: 1.7, x: 0.9, y: 0.9, z: 1.1,
};
export function score(moves) {
  let s = 0;
  for (const t of moves) s += MOVE_W[baseOf(t)] + (amountOf(t) === 2 ? 0.05 : 0);
  return s;
}

const tri = (b) => [b, b + "'", b + '2'];
export const MOVESET = {
  FACE: ['U', 'R', 'F', 'D', 'L', 'B'].flatMap(tri),
  WIDE: ['u', 'r', 'f', 'd', 'l', 'b'].flatMap(tri),
  SLICE: ['M', 'E', 'S'].flatMap(tri),
};

// display: lowercase wide moves in notation strings → Rw style if requested
export function styleNotation(str, wide) {
  if (wide !== 'Rw') return str;
  return str.replace(/(^|[\s[(:,])([urfdlb])(?=(2|'|2')?(?=[\s\]),:]|$))/g, (m, pre, w) => pre + w.toUpperCase() + 'w');
}

// ---------------------------------------------------------------- effects

// Aligned piece swap between the buffer slot b and slot x: what a BLD "target"
// does to the virtual cube (content of b → x, x → b, rest of both pieces follows).
export function tau(b, x) {
  const p = identity();
  const bp = aligned(b), xp = aligned(x);
  for (let k = 0; k < bp.length; k++) { p[bp[k]] = xp[k]; p[xp[k]] = bp[k]; }
  return p;
}
export const tauSeq = (b, targets) => targets.reduce((acc, t) => compose(acc, tau(b, t)), identity());

const CENTERS = [4, 13, 22, 31, 40, 49];
export function classify(p) {
  const moved = movedSlots(p);
  const c = new Set(), e = new Set();
  let centres = false;
  for (const i of moved) {
    if (TYPE[i] === 'c') c.add(PIECE[i]);
    else if (TYPE[i] === 'e') e.add(PIECE[i]);
    else centres = true;
  }
  // pieces that changed position (not just orientation)
  const relocated = (type) => moved.filter((i) => TYPE[i] === type && !(TYPE[p[i]] === type && PIECE[p[i]] === PIECE[i])).length;
  return { moved, corners: c.size, edges: e.size, centres, cMoving: relocated('c'), eMoving: relocated('e') };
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
function setupList(moves, maxLen) {
  const ck = moves.join(' ') + '|' + maxLen;
  if (setupCache.has(ck)) return setupCache.get(ck);
  const out = [{ moves: [], perm: identity() }];
  let frontier = out.slice();
  for (let L = 1; L <= maxLen; L++) {
    const next = [];
    for (const s of frontier) {
      const last = s.moves[s.moves.length - 1];
      for (const m of moves) {
        if (last) {
          if (baseOf(last) === baseOf(m)) continue;
          // same axis: keep one canonical order
          if (AXIS[baseOf(last)] === AXIS[baseOf(m)] && baseOf(last) > baseOf(m)) continue;
        }
        const mp = MOVE_PERM[m];
        const perm = new Uint8Array(54);
        for (let i = 0; i < 54; i++) perm[i] = mp[s.perm[i]];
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

function seqPerm(seq) { return permOf(seq); }

const pureCache = {};
function pureComms(type) {
  if (pureCache[type]) return pureCache[type];
  const { FACE, WIDE, SLICE } = MOVESET;
  const inserts = [];
  let inter;
  if (type === 'c') {
    for (const x of [...FACE, ...WIDE]) for (const y of FACE)
      if (AXIS[baseOf(x)] !== AXIS[baseOf(y)]) inserts.push([x, y, ...invert([x])]);
    inter = FACE;
  } else {
    const all = [...FACE, ...SLICE, ...WIDE];
    for (const x of all) for (const y of all)
      if (AXIS[baseOf(x)] !== AXIS[baseOf(y)]) inserts.push([x, y, ...invert([x])]);
    for (const s of all) inserts.push([s]);
    inter = all;
  }
  const dict = new Map();
  const want = type === 'c' ? 9 : 6;
  const interP = inter.map((m) => [m, MOVE_PERM[m], MOVE_PERM[invert([m])[0]]]);
  for (const A of inserts) {
    const pA = seqPerm(A), pAi = invertPerm(pA);
    for (const [b, pB, pBi] of interP) {
      if (A.length === 1 && AXIS[baseOf(A[0])] === AXIS[baseOf(b)]) continue;
      // [A, B] = A B A' B'
      const p = new Array(54);
      let moved = 0, ok = true;
      for (let i = 0; i < 54; i++) {
        const v = pBi[pAi[pB[pA[i]]]];
        p[i] = v;
        if (v !== i) {
          if (TYPE[i] !== type) { ok = false; break; }
          moved++;
        }
      }
      if (!ok || moved !== want) continue;
      const full = simplify([...A, b, ...invert(A), ...invert([b])]);
      const sc = score(full) + 0.01 * (A.length + 1);
      const k1 = keyOf(p);
      if (!dict.has(k1) || dict.get(k1).score > sc) dict.set(k1, { A, B: [b], score: sc });
      const k2 = keyOf(invertPerm(p));
      if (!dict.has(k2) || dict.get(k2).score > sc) dict.set(k2, { A: [b], B: A, score: sc });
    }
  }
  pureCache[type] = dict;
  return dict;
}

// twist / flip / PLL bases: key -> {name, notation, moves}
function baseDict(list) {
  const dict = new Map();
  for (const { name, notation } of list) {
    const moves = expand(notation);
    const k = keyOf(permOf(moves));
    const sc = score(simplify(moves));
    if (!dict.has(k) || dict.get(k).score > sc) dict.set(k, { name, notation, moves, score: sc });
  }
  return dict;
}

let twistDict, flipDict, pllDict;
function twists() {
  if (!twistDict) {
    const X = "R' D' R D R' D' R";
    twistDict = baseDict(['U', 'U2', "U'"].flatMap((u) => [
      { name: 'twist', notation: `[${u}, ${X}]` }, { name: 'twist', notation: `[${X}, ${u}]` },
    ]));
  }
  return twistDict;
}
function flips() {
  if (!flipDict) {
    flipDict = baseDict([
      { name: 'flip', notation: "M' U M' U M' U2 M U M U M U2" },
      { name: 'flip', notation: "R' F R U' M' U2 M U' S R' F' R S'" },
      { name: 'flip', notation: "[R E R2 E2 R, U]" },
    ]);
  }
  return flipDict;
}
function plls() {
  if (!pllDict) {
    const list = [];
    for (const [n, a] of Object.entries(PLL)) {
      for (const auf of ['', 'U', 'U2', "U'"]) list.push({ name: n + ' perm', notation: auf ? `${a} ${auf}` : a });
    }
    list.push({ name: 'R perm (OP parity)', notation: ALG.OPparity });
    pllDict = baseDict(list);
  }
  return pllDict;
}

// Best conjugate S·core·S⁻¹ (S from setups) whose effect is exactly T.
function conjSearch(T, dict, setups, mk) {
  const moved = movedSlots(T);
  let best = null;
  for (const s of setups) {
    const e = dict.get(conjKey(T, moved, s.perm));
    if (!e) continue;
    const core = mk(e);
    const full = simplify([...s.moves, ...core.moves, ...invert(s.moves)]);
    const sc = score(full) + 0.6 * s.moves.length + (core.bias || 0);
    if (!best || sc < best.score) best = { ...core, setup: s.moves, moves: full, score: sc };
  }
  return best;
}

const commMoves = (e) => ({
  moves: [...e.A, ...e.B, ...invert(e.A), ...invert(e.B)], A: e.A, B: e.B, kind: 'comm',
});

/**
 * Find an algorithm whose effect is exactly the permutation T.
 * preferred: optional Map(key -> {notation, moves, name}) checked first (exact only).
 * Returns { moves, setup, A, B, notation(wideStyle) , kind } or null.
 */
export function findAlg(T, { preferred = null } = {}) {
  const moved = movedSlots(T);
  if (!moved.length) return { moves: [], kind: 'none', setup: [], notation: () => '' };
  const k = keyOf(T);
  if (preferred && preferred.has(k)) {
    const e = preferred.get(k);
    return { moves: e.moves, kind: 'table', name: e.name, label: e.label, setup: [], tableNotation: e.notation, inverse: !!e.inverse };
  }
  const info = classify(T);
  const { FACE, SLICE } = MOVESET;
  let res = null;
  if (!info.centres && ((info.corners === 3 && info.edges === 0) || (info.edges === 3 && info.corners === 0))) {
    const type = info.corners ? 'c' : 'e';
    const dict = pureComms(type);
    const su = type === 'c' ? FACE : [...FACE, ...SLICE];
    res = conjSearch(T, dict, setupList(su, 2), commMoves) || conjSearch(T, dict, setupList(FACE, 3), commMoves);
  } else if (!info.centres && info.cMoving === 0 && info.eMoving === 0 && (info.corners === 2 || info.edges === 2) && info.corners + info.edges === 2) {
    const dict = info.corners ? twists() : flips();
    const mk = (e) => ({ moves: e.moves, kind: info.corners ? 'twist' : 'flip', baseNotation: e.notation });
    res = conjSearch(T, dict, setupList(FACE, 2), mk) || conjSearch(T, dict, setupList(FACE, 3), mk)
      || (info.edges ? conjSearch(T, dict, setupList([...FACE, ...SLICE], 3), mk) : null);
  }
  if (!res && !info.centres) {
    const mk = (e) => ({ moves: e.moves, kind: 'pll', name: e.name, baseNotation: e.notation });
    res = conjSearch(T, plls(), setupList(FACE, 2), mk) || conjSearch(T, plls(), setupList(FACE, 3), mk)
      || conjSearch(T, plls(), setupList(FACE, 4), mk);
  }
  return res;
}

// [setup: T perm] that shares one edge with the edge swap and one corner with the
// corner swap of residual `state` — what is left afterwards is at most one edge
// 3-cycle and one corner 3-cycle (used when no single parity alg fits).
export function parityBridge(state) {
  const T = expand(PLL.T);
  const pT = permOf(T);
  for (const s of setupList(MOVESET.FACE, 4)) {
    const inv = invertPerm(Array.from(s.perm));
    const conj = new Array(54);
    for (let i = 0; i < 54; i++) conj[i] = inv[pT[s.perm[i]]];
    // state after applying the conjugate
    const after = new Array(54);
    for (let i = 0; i < 54; i++) after[conj[i]] = state[i];
    const info = classify(after);
    const okC = info.corners === 0 || (info.corners === 3 && info.cMoving === 9) || (info.corners === 2 && info.cMoving === 0);
    const okE = info.edges === 0 || (info.edges === 3 && info.eMoving === 6) || (info.edges === 2 && info.eMoving === 0);
    if (!info.centres && okC && okE) {
      return { moves: simplify([...s.moves, ...T, ...invert(s.moves)]), setup: s.moves, after };
    }
  }
  return null;
}

// Build a Map(key -> entry) from a {name: notation} table (for findAlg's `preferred`),
// registering both the alg and its inverse.
export function tableDict(table, label = '') {
  const dict = new Map();
  for (const [name, notation] of Object.entries(table)) {
    const moves = expand(notation);
    const p = permOf(moves);
    dict.set(keyOf(p), { name, notation, moves, label, inverse: false });
    const inv = invert(moves);
    const ki = keyOf(invertPerm(p));
    if (!dict.has(ki)) dict.set(ki, { name, notation: `(${notation})'`, moves: inv, label, inverse: true });
  }
  return dict;
}

// Human-readable notation for a findAlg result.
export function notationOf(r, wide) {
  if (!r) return '';
  const f = (m) => format(m, wide);
  if (r.kind === 'none') return '';
  if (r.kind === 'table') return styleNotation(r.tableNotation, wide);
  let core;
  if (r.kind === 'comm') core = `[${f(r.A)}, ${f(r.B)}]`;
  else core = styleNotation(r.baseNotation, wide);
  if (r.kind === 'pll' && r.name) core = `${r.name}: ${core}`;
  if (!r.setup.length) return core;
  return r.kind === 'comm' ? `[${f(r.setup)}: ${core}]` : `[${f(r.setup)}: (${core})]`;
}

// ---------------------------------------------------------------- setup moves

/**
 * Shortest move sequences bringing sticker `from` onto one of `dests`, using only
 * moves that never disturb `protect` slots. Ties broken by score and `prefer` order.
 * Returns { moves, dest } or null.
 */
export function findSetup(from, dests, protect, moves, { maxDepth = 6, prefer = null } = {}) {
  const allowed = moves.filter((m) => protect.every((s) => MOVE_PERM[m][s] === s));
  const destSet = new Set(dests);
  if (destSet.has(from)) return { moves: [], dest: from };
  // reverse BFS distances to the destination set
  const dist = new Map([...destSet].map((d) => [d, 0]));
  let frontier = [...destSet];
  for (let d = 1; d <= maxDepth && frontier.length; d++) {
    const next = [];
    for (const s of frontier) for (const m of allowed) {
      const inv = MOVE_PERM[invert([m])[0]];
      const prev = inv[s];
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
  // Equal-length setups: fewer half turns / wide moves, then (as in J Perm's tables)
  // routes that pass through the front of the cube, then the preferred move order.
  const z = (slot) => POS[slot][2];
  const rank = (seq) => {
    let r = seq.length, pos = from;
    seq.forEach((m, i) => {
      if (amountOf(m) === 2) r += 0.05;
      if ('urfdlb'.includes(baseOf(m))) r += 0.02;
      if ('ES'.includes(baseOf(m))) r += 0.03;
      if (baseOf(m) === 'B') r += 0.02;
      pos = MOVE_PERM[m][pos];
      if (i < seq.length - 1) r -= (0.01 * z(pos)) / ((i + 1) * (i + 1));
      if (prefer) r += 0.0001 * (prefer.indexOf(baseOf(m)) + 1) / (i + 1);
    });
    return r;
  };
  found.sort((a, b) => rank(a) - rank(b));
  const best = found[0];
  return { moves: best, dest: permOf(best)[from] };
}

// Fallback when single moves can't avoid the protected pieces: sequences whose
// *net* effect leaves `protect` untouched (they may move it temporarily).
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

export { slotOf };
