// Stage-practice scrambles for the Bencisco method.
//
// For a split, every stage BEFORE it is solved and every other piece is
// uniformly random (among reachable states). The state is built piece by
// piece in core.js's facelet model, then csTimer's random-state FTO solver
// (vendored, js/fto/vendor/cstimer-fto.js) finds a short sequence reaching
// it, so scrambles look like normal ~25–30 move FTO scrambles and give no
// hint of the solution.
//
// FTO = direct product of its orbits, so each orbit is sampled on its own:
//   corners  6 pieces, even permutation, 2 reachable twists each with an even
//            total — sampled exactly from the BFS-enumerated 11520 corner states
//   edges    12 pieces, no flips, even permutation
//   centers  two orbits of 12 triangles (4 colours × 3) — any arrangement
//
// Stage slot sets = optimal.js STAGE_SLOTS (cubing.js Bencisco stickering masks).

import * as C from './core.js';
import { ftoSolver } from './vendor/cstimer-fto.js';
import { SPLITS } from './practice-splits.js';

export { SPLITS };

// ------------------------------------------------------------------ pieces
const FACE = Object.fromEntries(C.FACE_NAMES.map((n, i) => [n, i]));
const cornerPieces = (() => {
  const byVertex = new Map();
  for (let i = 0; i < 72; i++) {
    const f = C.facelets[i];
    if (f.type !== 'c') continue;
    const ax = f.centroid.map(Math.abs), k = ax.indexOf(Math.max(...ax));
    const key = `${k},${Math.sign(f.centroid[k])}`;
    if (!byVertex.has(key)) byVertex.set(key, []);
    byVertex.get(key).push(i);
  }
  return [...byVertex.values()];
})();
const edgePieces = C.edgePositions;
const centerFacelets = [];
for (let i = 0; i < 72; i++) if (C.facelets[i].type === 'x') centerFacelets.push(i);

// cumulative solved-facelet sets after each stage (same algebra as optimal.js)
export const STAGE_SLOTS = (() => {
  const pieces = [...centerFacelets.map((i) => [i]), ...cornerPieces, ...edgePieces];
  const masks = [
    (p) => p.U && !(p.F || p.BL || p.BR),                                           // FC
    (p) => p.U && !p.F,                                                              // F2T
    (p) => (p.U && !p.F) || (p.F && !(p.U || p.BL || p.BR)),                         // SC
    (p) => !((p.U && p.F) || (p.F && p.BL) || (p.F && p.BR) || (p.BL && p.BR)),      // L2C
    (p) => !((p.F && p.BL) || (p.F && p.BR) || (p.BL && p.BR)),                      // LBT
    () => true,                                                                       // L3T
  ];
  return masks.map((mask) => {
    const set = new Uint8Array(72);
    for (const piece of pieces) {
      const p = {};
      for (const name of ['U', 'F', 'BL', 'BR']) p[name] = piece.some((fi) => C.moveMoving[FACE[name] * 2].includes(fi));
      if (mask(p)) for (const fi of piece) set[fi] = 1;
    }
    return set;
  });
})();

// ------------------------------------------------------------- corner table
// every reachable colouring of the 24 corner facelets (BFS, 11520 states)
let cornerVecs = null;
function cornerStates() {
  if (cornerVecs) return cornerVecs;
  const cf = C.cornerFaceletIdx;
  const slotOf = new Int8Array(72).fill(-1);
  cf.forEach((fi, k) => { slotOf[fi] = k; });
  const dst = [];
  for (let m = 0; m < 16; m++) dst.push(Uint8Array.from(cf, (fi) => slotOf[C.movePerm[m][fi]]));
  const solved = Uint8Array.from(cf, (fi) => C.SOLVED_STATE[fi]);
  const seen = new Set([String.fromCharCode(...solved)]);
  const vecs = [solved];
  for (let q = 0; q < vecs.length; q++) {
    for (let m = 0; m < 16; m++) {
      const v = vecs[q], d = dst[m], v2 = new Uint8Array(24);
      for (let k = 0; k < 24; k++) v2[d[k]] = v[k];
      const key = String.fromCharCode(...v2);
      if (!seen.has(key)) { seen.add(key); vecs.push(v2); }
    }
  }
  if (vecs.length !== 11520) throw new Error(`corner BFS found ${vecs.length} states, want 11520`);
  cornerVecs = vecs;
  return vecs;
}

// edges never flip: for piece p sitting at position q, which colour lands on
// which of q's two facelets is forced. Found by tracking each edge through moves.
let edgeOrient = null; // edgeOrient[p][q] = [colour on edgePositions[q][0], colour on [1]]
function edgeOrientation() {
  if (edgeOrient) return edgeOrient;
  const posOf = new Int8Array(72).fill(-1);
  edgePieces.forEach((pair, e) => { for (const fi of pair) posOf[fi] = e; });
  edgeOrient = edgePieces.map(([a, b]) => {
    const ca = C.SOLVED_STATE[a], cb = C.SOLVED_STATE[b];
    const at = new Array(12).fill(null);
    const queue = [[a, b]];
    at[posOf[a]] = [ca, cb];
    while (queue.length) {
      const [fa, fb] = queue.shift();
      for (let m = 0; m < 16; m++) {
        const ga = C.movePerm[m][fa], gb = C.movePerm[m][fb];
        const q = posOf[ga], pair = edgePieces[q];
        const cols = ga === pair[0] ? [ca, cb] : [cb, ca];
        if (at[q] === null) { at[q] = cols; queue.push([ga, gb]); }
        else if (at[q][0] !== cols[0]) throw new Error('edge flip reachable?');
      }
    }
    return at;
  });
  return edgeOrient;
}

// ----------------------------------------------------------------- random
const rand = (n) => { // uniform integer in [0, n)
  const buf = new Uint32Array(1), lim = Math.floor(0x100000000 / n) * n;
  for (;;) { crypto.getRandomValues(buf); if (buf[0] < lim) return buf[0] % n; }
};
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// random reachable state with every facelet in `fixed` solved
export function randomStateFixing(fixed) {
  const st = new Uint8Array(72);
  // corners: uniform among the reachable colourings that keep fixed corners
  const cf = C.cornerFaceletIdx;
  const fixedCornerSlots = [];
  cf.forEach((fi, k) => { if (fixed[fi]) fixedCornerSlots.push(k); });
  const cand = cornerStates().filter((v) => fixedCornerSlots.every((k) => v[k] === C.SOLVED_STATE[cf[k]]));
  const cv = cand[rand(cand.length)];
  cf.forEach((fi, k) => { st[fi] = cv[k]; });
  // edges: random even permutation of the free ones
  const free = [];
  edgePieces.forEach(([a], e) => { if (!fixed[a]) free.push(e); });
  const where = edgePieces.map((_, e) => e); // where[piece] = position
  const perm = shuffle(free.slice());
  free.forEach((p, i) => { where[p] = perm[i]; });
  if (permParity(where) && free.length >= 2) [where[free[0]], where[free[1]]] = [where[free[1]], where[free[0]]];
  const eo = edgeOrientation();
  where.forEach((q, p) => {
    const [c0, c1] = eo[p][q];
    st[edgePieces[q][0]] = c0;
    st[edgePieces[q][1]] = c1;
  });
  // centers: per orbit, shuffle the colours of the free triangles
  for (const orbit of [C.centerAIdx, C.centerBIdx]) {
    const freeSlots = orbit.filter((fi) => !fixed[fi]);
    const cols = shuffle(freeSlots.map((fi) => C.SOLVED_STATE[fi]));
    orbit.forEach((fi) => { if (fixed[fi]) st[fi] = C.SOLVED_STATE[fi]; });
    freeSlots.forEach((fi, i) => { st[fi] = cols[i]; });
  }
  return st;
}

function permParity(p) {
  const seen = new Uint8Array(p.length);
  let parity = 0;
  for (let i = 0; i < p.length; i++) {
    if (seen[i]) continue;
    let len = 0;
    for (let j = i; !seen[j]; j = p[j]) { seen[j] = 1; len++; }
    parity ^= (len - 1) & 1;
  }
  return parity;
}

// ----------------------------------------------- csTimer facelet bridge
// PHI[csTimer facelet] = core.js facelet; derived (and re-checked below) by
// matching both models' move permutations — the unique bijection that also
// agrees on colours. csTimer's face order is U F BR BL D B R L.
const PHI = [0, 3, 6, 4, 1, 7, 5, 8, 2, 9, 12, 15, 13, 10, 16, 14, 17, 11, 54, 57, 60, 58, 55, 61, 59, 62, 56,
  63, 66, 69, 67, 64, 70, 68, 71, 65, 36, 40, 42, 39, 38, 44, 41, 43, 37, 45, 49, 51, 48, 47, 53, 50, 52, 46,
  18, 22, 24, 21, 20, 26, 23, 25, 19, 27, 31, 33, 30, 29, 35, 32, 34, 28];
const MY_TO_CS_COLOUR = [0, 1, 6, 7, 4, 5, 2, 3];
const CS_MOVES = ["U", "U'", "F", "F'", "BR", "BR'", "BL", "BL'", "D", "D'", "B", "B'", "R", "R'", "L", "L'"];
const toCsFacelets = (st) => PHI.map((i) => MY_TO_CS_COLOUR[st[i]]);
{
  const { FtoCubie } = ftoSolver;
  CS_MOVES.forEach((name, m) => {
    const cs = FtoCubie.FtoMult(new FtoCubie(), FtoCubie.moveCube[m], null).toFaceCube();
    const mine = toCsFacelets(C.applyMoveToState(C.SOLVED_STATE, C.parseMoves(name)[0]));
    for (let j = 0; j < 72; j++) if (cs[j] !== mine[j]) throw new Error(`csTimer bridge mismatch on ${name}`);
  });
}

function applyMoves(state, moves) {
  let st = state;
  for (const m of moves) st = C.applyMoveToState(st, m);
  return st;
}

// does b equal a held in some other orientation?
function sameUpToRotation(a, b) {
  return C.rotationPerm.some((r) => { for (let i = 0; i < 72; i++) if (b[r[i]] !== a[i]) return false; return true; });
}

// face relabelling induced by each of the 12 face-reachable rotations
const ROT_FACE_MAPS = C.rotationPerm.map((r) =>
  C.FACE_NAMES.map((_, f) => C.facelets[r[f * 9]].face));

// csTimer's solver may finish in any of the 12 orientations, i.e. solve
// target·ρ⁻¹. Its inverse then reaches the target only *recoloured*; the same
// moves with faces relabelled by ρ reach the target itself, seen from another
// side (FTO has no fixed centres, so that is the same puzzle state).
function orientScramble(rawMoves, target) {
  for (const fm of ROT_FACE_MAPS) {
    const moves = rawMoves.map((m) => fm[m >> 1] * 2 + (m & 1));
    const state = applyMoves(C.SOLVED_STATE, moves);
    if (sameUpToRotation(target, state)) return { moves, state };
  }
  return null;
}

// ---------------------------------------------------------------- public
export function scrambleForSplit(splitId) {
  const split = SPLITS.find((s) => s.id === splitId);
  if (!split) throw new Error(`unknown split ${splitId}`);
  const fixed = split.pre ? STAGE_SLOTS[split.pre - 1] : new Uint8Array(72);
  // redraw the rare states where the practised split is already done (a skip)
  const end = split.pre + split.stages.length - 1;
  let target;
  do target = randomStateFixing(fixed); while (goalMet(target, end));
  const raw = ftoSolver.solveFacelet(toCsFacelets(target), true);
  if (typeof raw !== 'string' || raw.includes('ERROR')) throw new Error('FTO solver rejected the state');
  const res = orientScramble(C.parseMoves(raw), target);
  if (!res) throw new Error('scramble does not reach the target state');
  // The scrambled puzzle is the target, but possibly seen from another side
  // (the pre-solved block not in its usual spot). Which side depends only on
  // the state — csTimer's search is symmetric — so forcing "home" would mean
  // rejecting states and biasing them. Instead: report the whole-puzzle
  // rotation that brings the block home (always none for LBT/L3T in practice).
  return {
    split: split.id,
    alg: C.formatMoves(res.moves),
    moves: res.moves.length,
    state: Array.from(res.state),     // as scrambled (scrambling grip)
    grip: Array.from(split.pre ? target : res.state), // same puzzle, solved part in its home spot
    regrip: split.pre ? regripTokens(res.state, target) : '',
  };
}

// ≤2 whole-puzzle rotations (Uv, Rv, … — Twizzle notation) turning `from` into `to`
const ROT_IDS = Array.from({ length: 16 }, (_, i) => C.EXT_ROT_BASE + i);
function regripTokens(from, to) {
  const eq = (a) => a.every((c, i) => c === to[i]);
  if (eq(from)) return '';
  for (const a of ROT_IDS) {
    const s1 = C.applyMoveToState(from, a);
    if (eq(s1)) return C.MOVE_NAMES[a];
  }
  for (const a of ROT_IDS) {
    const s1 = C.applyMoveToState(from, a);
    for (const b of ROT_IDS) if (eq(C.applyMoveToState(s1, b))) return `${C.MOVE_NAMES[a]} ${C.MOVE_NAMES[b]}`;
  }
  return '?';
}

// is everything up to and including stage k solved, held some way?
function goalMet(state, k) {
  const set = STAGE_SLOTS[k];
  return C.rotationPerm.some((r) => {
    for (let i = 0; i < 72; i++) if (set[i] && state[r[i]] !== C.SOLVED_STATE[i]) return false;
    return true;
  });
}

// for checks: which cumulative stage goals a state already meets
export const stagesSolvedIn = (state) => STAGE_SLOTS.map((_, k) => goalMet(state, k));
