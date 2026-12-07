// FTO (Face-Turning Octahedron) core model — everything is DERIVED from geometry.
//
// The octahedron has vertices (±1,0,0),(0,±1,0),(0,0,±1); its 8 faces are the 8
// sign-octants. Each face is subdivided into 9 triangular facelets (72 total).
// A face turn is a 120° rotation about the face's normal; the turning layer is
// everything on the face's side of the plane  dot(p, signs) = 1/3.  Move
// permutations are computed by rotating facelet centroids and matching, so the
// solver and the 3D viewer can never disagree about what a move does.
//
// Face order/notation (standard FTO, matching cubing.js/fto.gg): U F R L D B
// BR BL, letter = 120° clockwise looking at that face from outside, apostrophe
// = counterclockwise. Opposite pairs: U/D, F/B, R/BL, L/BR.
// Official layout: U on top; the upper band (edge-adjacent to U, pointing down
// in a front view) is R (front-right), L (front-left), B (back); the lower
// band (pointing up) is F (front-center), BL (back-left), BR (back-right).
// So U and F share only a vertex. Verified against the cubing.js FTO
// definition (net + colors).
// "Class A" faces {U,F,BL,BR} are pairwise non-adjacent (one tetrahedral
// half); each center orbit lives on one class.

export const FACE_NAMES = ['U', 'F', 'R', 'L', 'D', 'B', 'BR', 'BL'];
export const FACE_SIGNS = [
  [ 1,  1,  1], // U   top
  [ 1, -1, -1], // F   front, lower band
  [ 1,  1, -1], // R   front-right, upper band
  [ 1, -1,  1], // L   front-left, upper band
  [-1, -1, -1], // D   bottom
  [-1,  1,  1], // B   back, upper band
  [-1,  1, -1], // BR  back-right, lower band
  [-1, -1,  1], // BL  back-left, lower band
];
export const OPPOSITE_FACE = [4, 5, 7, 6, 0, 1, 3, 2];
export const CLASS_A_FACES = [0, 1, 6, 7];           // U F BR BL
export const CLASS_B_FACES = [2, 3, 4, 5];           // R L D B
// move id = face*2 + (0 = CW, 1 = CCW)
export const N_MOVES = 16;
export const MOVES_A = [0, 1, 2, 3, 12, 13, 14, 15]; // U U' F F' BR BR' BL BL'

// official cubing.js FTO color scheme
export const COLORS = [
  '#ffffff', // U white
  '#44ee00', // F green
  '#ff0000', // R red
  '#8800dd', // L purple
  '#f4f400', // D yellow
  '#2266ff', // B blue
  '#aaaaaa', // BR grey
  '#ff8000', // BL orange
];

function assert(cond, msg) { if (!cond) throw new Error('FTO core: ' + msg); }

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const normalize = (a) => scale(a, 1 / norm(a));

// Rodrigues rotation matrix: angle theta (right-hand rule) about unit axis n.
function rotationMatrix(n, theta) {
  const c = Math.cos(theta), s = Math.sin(theta), t = 1 - c;
  const [x, y, z] = n;
  return [
    [t * x * x + c,     t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c,     t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}
const applyMat = (M, p) => [dot(M[0], p), dot(M[1], p), dot(M[2], p)];

// ---------------------------------------------------------------------------
// Facelets. Local layout per face (vertices P0,P1,P2 = the face's 3 octahedron
// vertices), barycentric thirds. Types: 'c' corner, 'e' edge, 'x' center.
// local 0..2: corner facelet at P_i;  3..5: edge facelet on side 01, 02, 12;
// local 6..8: center facelet (down-pointing) nearest P_i.
// ---------------------------------------------------------------------------
const LOCAL_TRIS = [ // corner coords in barycentric ninths (each row sums to 3, /3 later)
  { t: 'c', tri: [[3,0,0],[2,1,0],[2,0,1]] },
  { t: 'c', tri: [[0,3,0],[0,2,1],[1,2,0]] },
  { t: 'c', tri: [[0,0,3],[1,0,2],[0,1,2]] },
  { t: 'e', tri: [[2,1,0],[1,2,0],[1,1,1]] },
  { t: 'e', tri: [[2,0,1],[1,0,2],[1,1,1]] },
  { t: 'e', tri: [[0,2,1],[0,1,2],[1,1,1]] },
  { t: 'x', tri: [[1,1,1],[2,0,1],[2,1,0]] },
  { t: 'x', tri: [[0,2,1],[1,1,1],[1,2,0]] },
  { t: 'x', tri: [[0,1,2],[1,0,2],[1,1,1]] },
];

export const facelets = []; // {face, local, type, verts:[p,p,p], centroid, normal}
for (let f = 0; f < 8; f++) {
  const s = FACE_SIGNS[f];
  const P = [[s[0], 0, 0], [0, s[1], 0], [0, 0, s[2]]];
  const bary = (b) => scale(add(add(scale(P[0], b[0]), scale(P[1], b[1])), scale(P[2], b[2])), 1 / 3);
  for (let l = 0; l < 9; l++) {
    const { t, tri } = LOCAL_TRIS[l];
    const verts = tri.map(bary);
    const centroid = scale(add(add(verts[0], verts[1]), verts[2]), 1 / 3);
    facelets.push({ face: f, local: l, type: t, verts, centroid, normal: normalize(s) });
  }
}
assert(facelets.length === 72, 'facelet count');

export const SOLVED_STATE = new Uint8Array(72);
for (let i = 0; i < 72; i++) SOLVED_STATE[i] = facelets[i].face;

// ---------------------------------------------------------------------------
// Move permutations, derived by rotation + centroid matching.
// movePerm[m][i] = j  means: the sticker at position i goes to position j.
// moveSrc[m][j]  = i  (inverse; state application: new[j] = old[moveSrc[j]]).
// ---------------------------------------------------------------------------
function matchFacelet(p) {
  for (let j = 0; j < 72; j++) {
    const c = facelets[j].centroid;
    if (Math.abs(c[0] - p[0]) + Math.abs(c[1] - p[1]) + Math.abs(c[2] - p[2]) < 1e-9) return j;
  }
  return -1;
}

export const movePerm = [];   // dst-mapping per move
export const moveSrc = [];    // inverse mapping per move
export const moveMoving = []; // facelet index list per move (for the viewer)
export const moveAxis = [];   // {axis:[x,y,z] unit, angle: signed radians} per move
export const MOVE_NAMES = [];

for (let f = 0; f < 8; f++) {
  const s = FACE_SIGNS[f];
  const axis = normalize(s);
  const moving = [];
  for (let i = 0; i < 72; i++) if (dot(facelets[i].centroid, s) > 0.34) moving.push(i);
  assert(moving.length === 27, `face ${FACE_NAMES[f]}: layer has ${moving.length} facelets, want 27`);
  for (let dir = 0; dir < 2; dir++) {
    const angle = dir === 0 ? -2 * Math.PI / 3 : 2 * Math.PI / 3; // CW from outside = -120° RH
    const M = rotationMatrix(axis, angle);
    const dst = new Uint8Array(72);
    for (let i = 0; i < 72; i++) dst[i] = i;
    for (const i of moving) {
      const j = matchFacelet(applyMat(M, facelets[i].centroid));
      assert(j >= 0, `move ${FACE_NAMES[f]} dir ${dir}: no match for facelet ${i}`);
      assert(j !== i, `move ${FACE_NAMES[f]}: facelet ${i} fixed but in layer`);
      dst[i] = j;
    }
    const seen = new Uint8Array(72);
    for (let i = 0; i < 72; i++) { assert(!seen[dst[i]], 'perm not bijective'); seen[dst[i]] = 1; }
    const src = new Uint8Array(72);
    for (let i = 0; i < 72; i++) src[dst[i]] = i;
    movePerm.push(dst); moveSrc.push(src); moveMoving.push(moving); moveAxis.push({ axis, angle });
    MOVE_NAMES.push(FACE_NAMES[f] + (dir ? "'" : ''));
  }
}
// structural check: each move has order 3
for (let m = 0; m < N_MOVES; m++) {
  const d = movePerm[m];
  for (let i = 0; i < 72; i++) assert(d[d[d[i]]] === i, `move ${MOVE_NAMES[m]} order != 3`);
}

// ---------------------------------------------------------------------------
// Permutation / state helpers
// ---------------------------------------------------------------------------
export function identityPerm() { const p = new Uint8Array(72); for (let i = 0; i < 72; i++) p[i] = i; return p; }
// compose: apply a first, then b  →  (a·b)[i] = b[a[i]]
export function compose(a, b) { const r = new Uint8Array(72); for (let i = 0; i < 72; i++) r[i] = b[a[i]]; return r; }
export function inverse(a) { const r = new Uint8Array(72); for (let i = 0; i < 72; i++) r[a[i]] = i; return r; }
export function permIsIdentity(a) { for (let i = 0; i < 72; i++) if (a[i] !== i) return false; return true; }
export function permOfMoves(moves) { let p = identityPerm(); for (const m of moves) p = compose(p, movePerm[m]); return p; }

export function applyMoveToState(state, m) {
  const src = moveSrc[m], out = new Uint8Array(72);
  for (let i = 0; i < 72; i++) out[i] = state[src[i]];
  return out;
}
export function stateOfPerm(perm) { // state = perm applied to solved
  const out = new Uint8Array(72), inv = inverse(perm);
  for (let i = 0; i < 72; i++) out[i] = SOLVED_STATE[inv[i]];
  return out;
}
export function isVisiblySolved(state) {
  for (let i = 0; i < 72; i++) if (state[i] !== SOLVED_STATE[i]) return false;
  return true;
}

export const invertMove = (m) => (m ^ 1);
export function invertMoves(moves) { return moves.slice().reverse().map(invertMove); }

// ---------------------------------------------------------------------------
// Extended moves for scrambles/reconstructions (community notation):
//   ids 16..31  whole-puzzle rotations Xv (about face X's axis, X's direction)
//   ids 32..47  wide moves x / Xw (everything except the opposite face layer,
//               e.g. r = Rv BL)
// invertMove (id^1) and the viewer work uniformly across all 48 ids; the
// solver itself only ever emits the 16 base moves.
// ---------------------------------------------------------------------------
export const EXT_ROT_BASE = 16;
export const EXT_WIDE_BASE = 32;
export function permFromMatrix(M) {
  const perm = new Uint8Array(72);
  for (let i = 0; i < 72; i++) {
    const j = matchFacelet(applyMat(M, facelets[i].centroid));
    assert(j >= 0, 'rotation facelet match');
    perm[i] = j;
  }
  return perm;
}
{
  const ALL_FACELETS = Array.from({ length: 72 }, (_, i) => i);
  for (let f = 0; f < 8; f++) {
    const axis = normalize(FACE_SIGNS[f]);
    for (let dir = 0; dir < 2; dir++) {
      const angle = dir === 0 ? -2 * Math.PI / 3 : 2 * Math.PI / 3;
      const dst = permFromMatrix(rotationMatrix(axis, angle));
      const src = new Uint8Array(72);
      for (let i = 0; i < 72; i++) src[dst[i]] = i;
      movePerm.push(dst); moveSrc.push(src);
      moveMoving.push(ALL_FACELETS); moveAxis.push({ axis, angle });
      MOVE_NAMES.push(FACE_NAMES[f] + 'v' + (dir ? "'" : ''));
    }
  }
  for (let f = 0; f < 8; f++) {
    const o = OPPOSITE_FACE[f];
    const axis = normalize(FACE_SIGNS[f]);
    for (let dir = 0; dir < 2; dir++) {
      const angle = dir === 0 ? -2 * Math.PI / 3 : 2 * Math.PI / 3;
      const dst = compose(movePerm[EXT_ROT_BASE + f * 2 + dir], movePerm[o * 2 + dir]);
      // sanity: acts as X on X's layer, fixes the opposite layer
      for (const i of moveMoving[f * 2]) assert(dst[i] === movePerm[f * 2 + dir][i], 'wide move mismatch on own layer');
      for (const i of moveMoving[o * 2]) assert(dst[i] === i, 'wide move must fix the opposite layer');
      const src = new Uint8Array(72);
      for (let i = 0; i < 72; i++) src[dst[i]] = i;
      movePerm.push(dst); moveSrc.push(src);
      moveMoving.push(ALL_FACELETS.filter((i) => dot(facelets[i].centroid, FACE_SIGNS[o]) < 0.34));
      moveAxis.push({ axis, angle });
      MOVE_NAMES.push(FACE_NAMES[f].toLowerCase() + (dir ? "'" : ''));
    }
  }
}

// T / T' (ids 48, 49): 90° whole-puzzle rotation about the front vertex (+x,
// the vertex shared by U F R L), clockwise seen from the front. Bencisco
// notation; unlike the Xv rotations it swaps the two center orbits' faces.
export const T_MOVE = 48;
{
  const ALL_FACELETS = Array.from({ length: 72 }, (_, i) => i);
  const axis = [1, 0, 0];
  for (let dir = 0; dir < 2; dir++) {
    const angle = dir === 0 ? -Math.PI / 2 : Math.PI / 2;
    const dst = permFromMatrix(rotationMatrix(axis, angle));
    const src = new Uint8Array(72);
    for (let i = 0; i < 72; i++) src[dst[i]] = i;
    movePerm.push(dst); moveSrc.push(src);
    moveMoving.push(ALL_FACELETS); moveAxis.push({ axis, angle });
    MOVE_NAMES.push('T' + (dir ? "'" : ''));
  }
}
export const isRotationMove = (m) => (m >= 16 && m < 32) || m >= 48;

// All 24 orientations of the octahedron (signed axis permutations, det +1).
// A rotated solved puzzle is solved however it is held.
export const orientationPerm = [];
{
  const AXP = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const PAR = [1, -1, -1, 1, 1, -1];
  AXP.forEach((p, pi) => {
    for (let s = 0; s < 8; s++) {
      const sg = [(s & 1) ? -1 : 1, (s & 2) ? -1 : 1, (s & 4) ? -1 : 1];
      if (PAR[pi] * sg[0] * sg[1] * sg[2] !== 1) continue;
      const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (let r = 0; r < 3; r++) M[r][p[r]] = sg[r];
      orientationPerm.push(permFromMatrix(M));
    }
  });
  assert(orientationPerm.length === 24, 'octahedral rotations');
}
export const solvedStatesAnyOrientation = orientationPerm.map((r) => stateOfPerm(r));
export function isSolvedAnyOrientation(state) {
  outer: for (const s of solvedStatesAnyOrientation) {
    for (let i = 0; i < 72; i++) if (state[i] !== s[i]) continue outer;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// The 12 tetrahedral whole-puzzle rotations (the ones preserving the two
// center orbits). They are all *reachable* by face turns (verified in the
// self-test), so a state is physically solved iff it matches any of the 12
// rotated solved states — solvers and the UI treat "solved" mod these.
// ---------------------------------------------------------------------------
export const rotationPerm = [];
{
  const mats = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]]];
  for (const f of CLASS_A_FACES) {
    const ax = normalize(FACE_SIGNS[f]);
    mats.push(rotationMatrix(ax, 2 * Math.PI / 3), rotationMatrix(ax, -2 * Math.PI / 3));
  }
  for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) mats.push(rotationMatrix(ax, Math.PI));
  for (const M of mats) {
    const perm = new Uint8Array(72);
    for (let i = 0; i < 72; i++) {
      const j = matchFacelet(applyMat(M, facelets[i].centroid));
      assert(j >= 0, 'rotation facelet match');
      perm[i] = j;
    }
    rotationPerm.push(perm);
  }
  assert(new Set(rotationPerm.map((p) => String.fromCharCode(...p))).size === 12, 'rotations distinct');
}
export const solvedStatesModRotation = rotationPerm.map((r) => stateOfPerm(r));
export function isSolvedModRotation(state) {
  outer: for (const s of solvedStatesModRotation) {
    for (let i = 0; i < 72; i++) if (state[i] !== s[i]) continue outer;
    return true;
  }
  return false;
}

// canonicalize a move sequence: merges/cancels same-face moves, including
// across commuting (opposite-face) neighbors, e.g. U D U' → D. Only handles
// plain face moves (solver output); sequences with rotations/wide moves are
// returned unchanged.
export function simplifyMoves(moves) {
  if (moves.some((m) => m >= 16)) return moves.slice();
  const seq = moves.map((m) => ({ face: m >> 1, pow: (m & 1) ? 2 : 1 }));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i + 1 < seq.length; i++) {
      if (OPPOSITE_FACE[seq[i].face] === seq[i + 1].face && seq[i].face > seq[i + 1].face) {
        [seq[i], seq[i + 1]] = [seq[i + 1], seq[i]];
        changed = true;
      }
    }
    for (let i = 0; i + 1 < seq.length; i++) {
      if (seq[i].face === seq[i + 1].face) {
        const p = (seq[i].pow + seq[i + 1].pow) % 3;
        seq.splice(i, 2, ...(p ? [{ face: seq[i].face, pow: p }] : []));
        changed = true;
        break;
      }
    }
  }
  return seq.map((x) => x.face * 2 + (x.pow === 2 ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Notation
// ---------------------------------------------------------------------------
const NAME_TO_FACE = Object.fromEntries(FACE_NAMES.map((n, i) => [n, i]));
// Accepts community FTO notation: face moves (U, BR'), whole-puzzle rotations
// (Uv / Uo, Rv'), T rotations (T, T', T2), wide moves (r, u', Rw), 2/2'
// suffixes (order-3 turns: X2 ≡ X'), // line comments and () [] grouping.
export function parseMoves(str) {
  const clean = str.replace(/\/\/[^\n]*/g, ' ').replace(/[()[\]]/g, ' ');
  const out = [];
  for (const tok of clean.trim().split(/[\s,]+/)) {
    if (!tok) continue;
    const t = tok.match(/^T(2'|'2|2|')?$/);
    if (t) {
      const suf = t[1] || '';
      if (suf === '') out.push(T_MOVE);
      else if (suf === "'") out.push(T_MOVE + 1);
      else if (suf === '2') out.push(T_MOVE, T_MOVE);
      else out.push(T_MOVE + 1, T_MOVE + 1);
      continue;
    }
    const m = tok.match(/^(BR|BL|Br|Bl|br|bl|[UFRLDB]|[ufrldb])(v|V|o|O|w|W)?(2'|'2|2|')?$/);
    if (!m) throw new Error(`bad move token: "${tok}"`);
    const face = NAME_TO_FACE[m[1].toUpperCase()];
    const isLower = m[1] === m[1].toLowerCase();
    const mod = (m[2] || '').toLowerCase();
    const suf = m[3] || '';
    const ccw = suf === "'" || suf === '2'; // X2 ≡ X'; X2' ≡ X'2 ≡ X
    const kind = (mod === 'v' || mod === 'o') ? EXT_ROT_BASE : (mod === 'w' || isLower) ? EXT_WIDE_BASE : 0;
    out.push(kind + face * 2 + (ccw ? 1 : 0));
  }
  return out;
}
export function formatMoves(moves) { return moves.map((m) => MOVE_NAMES[m]).join(' '); }

// ---------------------------------------------------------------------------
// Piece structure (positions of corners / edges / center orbits)
// ---------------------------------------------------------------------------
const vkey = (p) => p.map((x) => Math.round(x)).join(',');

// 12 octahedron edges: pairs of edge-type facelets whose facelet sits at the
// midpoint of the same octahedron edge.
const edgeMap = new Map();
for (let i = 0; i < 72; i++) {
  const fl = facelets[i];
  if (fl.type !== 'e') continue;
  const k = vkey(scale(fl.centroid, 9 / 4).map((x) => x)); // edge facelet centroid = (4a+4b+..)/9 → midpoint*(8/9); just use rounded direction
  // robust key: midpoint of the octahedron edge this facelet touches = the two
  // face vertices with barycentric weight 4 (centroid = (4A+4B+1C)/9).
  const s = FACE_SIGNS[fl.face];
  const P = [[s[0], 0, 0], [0, s[1], 0], [0, 0, s[2]]];
  const sideVerts = [[0, 1], [0, 2], [1, 2]][fl.local - 3].map((vi) => P[vi]);
  const mid = scale(add(sideVerts[0], sideVerts[1]), 0.5);
  const key = vkey(scale(mid, 2)); // integer coords
  if (!edgeMap.has(key)) edgeMap.set(key, []);
  edgeMap.get(key).push(i);
}
assert(edgeMap.size === 12, `edge count ${edgeMap.size}`);
export const edgePositions = [...edgeMap.values()].map((pair) => pair.sort((a, b) => a - b));
edgePositions.sort((a, b) => a[0] - b[0]);
for (const pair of edgePositions) assert(pair.length === 2, 'edge facelet pair');

// per-move permutation of the 12 edge positions
const edgeIndexOfFacelet = new Int8Array(72).fill(-1);
edgePositions.forEach((pair, e) => { for (const i of pair) edgeIndexOfFacelet[i] = e; });
export const moveEdgeDst = []; // moveEdgeDst[m][e] = e'
for (let m = 0; m < N_MOVES; m++) {
  const dst = movePerm[m], out = new Uint8Array(12);
  for (let e = 0; e < 12; e++) {
    const [a, b] = edgePositions[e];
    const e2 = edgeIndexOfFacelet[dst[a]];
    assert(e2 >= 0 && e2 === edgeIndexOfFacelet[dst[b]], 'edge pair torn apart by move');
    out[e] = e2;
  }
  moveEdgeDst.push(out);
}
// solved: which piece (= unordered color pair) lives at each position; pieces are
// numbered by their solved position.
const edgeColorKey = (c1, c2) => (c1 < c2 ? c1 * 8 + c2 : c2 * 8 + c1);
const edgePieceByColors = new Map();
edgePositions.forEach((pair, e) => {
  const k = edgeColorKey(SOLVED_STATE[pair[0]], SOLVED_STATE[pair[1]]);
  assert(!edgePieceByColors.has(k), 'duplicate edge color pair');
  edgePieceByColors.set(k, e);
});
export function edgePermOfState(state) { // where[piece] = position
  const where = new Uint8Array(12);
  for (let e = 0; e < 12; e++) {
    const [a, b] = edgePositions[e];
    const piece = edgePieceByColors.get(edgeColorKey(state[a], state[b]));
    assert(piece !== undefined, 'unrecognized edge colors');
    where[piece] = e;
  }
  return where;
}

// corner facelet positions (used as an opaque 24-cell color vector)
export const cornerFaceletIdx = [];
for (let i = 0; i < 72; i++) if (facelets[i].type === 'c') cornerFaceletIdx.push(i);
assert(cornerFaceletIdx.length === 24, 'corner facelets');

// center orbits: A = centers on class-A faces, B = on class-B faces (12 each)
export const centerAIdx = [], centerBIdx = [];
for (let i = 0; i < 72; i++) {
  if (facelets[i].type !== 'x') continue;
  (CLASS_A_FACES.includes(facelets[i].face) ? centerAIdx : centerBIdx).push(i);
}
assert(centerAIdx.length === 12 && centerBIdx.length === 12, 'center orbits');
// verify orbit closure: moves never map an A-center facelet to a B-center slot
for (let m = 0; m < N_MOVES; m++) {
  for (const i of centerAIdx) assert(centerAIdx.includes(movePerm[m][i]), 'A-orbit not closed');
}
// color remap (4 colors per orbit → 0..3)
export const centerAColorOf = new Int8Array(8).fill(-1);
CLASS_A_FACES.forEach((f, k) => { centerAColorOf[f] = k; });
export const centerBColorOf = new Int8Array(8).fill(-1);
CLASS_B_FACES.forEach((f, k) => { centerBColorOf[f] = k; });

// per-move dst-permutation of the 12 A (resp. B) center slots
function centerDstTable(idxList) {
  const slotOf = new Int8Array(72).fill(-1);
  idxList.forEach((fi, k) => { slotOf[fi] = k; });
  const out = [];
  for (let m = 0; m < N_MOVES; m++) {
    const dst = new Uint8Array(12);
    idxList.forEach((fi, k) => { dst[k] = slotOf[movePerm[m][fi]]; });
    out.push(dst);
  }
  return out;
}
export const moveCenterADst = centerDstTable(centerAIdx);
export const moveCenterBDst = centerDstTable(centerBIdx);

export function centerColorsOfState(state, orbit) { // → Uint8Array(12) of colors 0..3
  const idx = orbit === 'A' ? centerAIdx : centerBIdx;
  const map = orbit === 'A' ? centerAColorOf : centerBColorOf;
  const out = new Uint8Array(12);
  for (let k = 0; k < 12; k++) {
    const c = map[state[idx[k]]];
    assert(c >= 0, 'center color not in orbit palette');
    out[k] = c;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Ranking: multiset permutations (centers) and partial permutations (edges)
// ---------------------------------------------------------------------------
// centers: 12 slots, colors 0..3, three of each → 12!/(3!^4) = 369600
const factorial = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
// multinomial(c0,c1,c2,c3) precomputed for all counts 0..3 (key = base-4 digits)
const MULTI = new Float64Array(256);
for (let k = 0; k < 256; k++) {
  const c = [k & 3, (k >> 2) & 3, (k >> 4) & 3, (k >> 6) & 3];
  MULTI[k] = factorial(c[0] + c[1] + c[2] + c[3]) / (factorial(c[0]) * factorial(c[1]) * factorial(c[2]) * factorial(c[3]));
}
export const N_CENTER = 369600;
export function rankCenters(colors) {
  let key = 0xff; // counts (3,3,3,3)
  let r = 0;
  for (let k = 0; k < 12; k++) {
    const c = colors[k];
    for (let c2 = 0; c2 < c; c2++) {
      if ((key >> (c2 * 2)) & 3) r += MULTI[key - (1 << (c2 * 2))];
    }
    key -= 1 << (c * 2);
  }
  return r;
}
export function unrankCenters(rank) {
  let key = 0xff;
  const out = new Uint8Array(12);
  for (let k = 0; k < 12; k++) {
    for (let c = 0; c < 4; c++) {
      if (((key >> (c * 2)) & 3) === 0) continue;
      const block = MULTI[key - (1 << (c * 2))];
      if (rank < block) { out[k] = c; key -= 1 << (c * 2); break; }
      rank -= block;
    }
  }
  return out;
}

// edges: positions of 6 tracked pieces among 12 slots → 12·11·10·9·8·7 = 665280
export const N_EDGE6 = 665280;
export function rankEdge6(pos) { // pos: Uint8Array(6), distinct values 0..11
  let r = 0;
  for (let i = 0; i < 6; i++) {
    let c = pos[i];
    for (let j = 0; j < i; j++) if (pos[j] < pos[i]) c--;
    r = r * (12 - i) + c;
  }
  return r;
}
export function unrankEdge6(rank) {
  const digits = new Uint8Array(6);
  for (let i = 5; i >= 0; i--) { digits[i] = rank % (12 - i); rank = (rank - digits[i]) / (12 - i); }
  const avail = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], out = new Uint8Array(6);
  for (let i = 0; i < 6; i++) out[i] = avail.splice(digits[i], 1)[0];
  return out;
}
