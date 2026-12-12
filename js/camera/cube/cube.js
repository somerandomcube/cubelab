// Camera Cube — fast facelet-level 3x3 engine.
//
// Same facelet numbering and geometry as js/facelets.js (Kociemba: U0-8 R9-17 F18-26
// D27-35 L36-44 B45-53; x right, y up, z toward the viewer through F), extended to every
// move a human uses: outer turns, wide turns (r / Rw), slices (M E S) and rotations (x y z).
// A state is a Uint8Array(54) of colour indices 0..5 (0=U colour, 1=R, 2=F, 3=D, 4=L, 5=B
// in the solved cube). Centres move with slices, wide turns and rotations, so a state also
// encodes how the cube is held. Moves are precomputed gather tables, so applying one is a
// 54-byte copy — fast enough for a beam search doing ~10^5 expansions per second.
//
// Cross-checked against cubing.js (kpuzzle) and js/facelets.js in js/camera/tests/.

export const FACES = 'URFDLB';
export const N = 54;

// Doubled integer coordinates: face centre at 3·n, stickers offset by 2 along right/down.
const META = {
  U: { n: [0, 1, 0], right: [1, 0, 0], down: [0, 0, 1] },
  R: { n: [1, 0, 0], right: [0, 0, -1], down: [0, -1, 0] },
  F: { n: [0, 0, 1], right: [1, 0, 0], down: [0, -1, 0] },
  D: { n: [0, -1, 0], right: [1, 0, 0], down: [0, 0, -1] },
  L: { n: [-1, 0, 0], right: [0, 0, 1], down: [0, -1, 0] },
  B: { n: [0, 0, -1], right: [-1, 0, 0], down: [0, -1, 0] },
};

/** POS[i] = doubled 3D centre of facelet i; NORMAL[i] = outward unit normal. */
export const POS = [];
export const NORMAL = [];
for (let i = 0; i < N; i++) {
  const { n, right, down } = META[FACES[(i / 9) | 0]];
  const r = ((i % 9) / 3) | 0, c = i % 3;
  POS.push([0, 1, 2].map((a) => 3 * n[a] + 2 * (c - 1) * right[a] + 2 * (r - 1) * down[a]));
  NORMAL.push(n.slice());
}
const key = (p) => p.join(',');
const INDEX = new Map(POS.map((p, i) => [key(p), i]));
/** Facelet index at a doubled position (rounded), or -1. */
export const indexOfPos = (p) => INDEX.get(key(p.map((v) => Math.round(v)))) ?? -1;

/**
 * slotMap(Rm)[j] = body facelet that shows at user-frame slot j when the cube body is held
 * with discrete orientation Rm (row-major 3x3, body→user). Used to read colours in the
 * world-snapped frame.
 */
export function slotMap(Rm) {
  const out = new Uint8Array(N);
  for (let j = 0; j < N; j++) {
    const p = POS[j];
    // body position = Rmᵀ · p
    const b = [0, 1, 2].map((c) => Rm[c] * p[0] + Rm[3 + c] * p[1] + Rm[6 + c] * p[2]);
    out[j] = indexOfPos(b);
  }
  return out;
}

/** Layer (-1, 0, 1) of facelet i along axis a (0=x, 1=y, 2=z). */
export const layerOf = (i, a) => {
  const v = POS[i][a];
  return v >= 2 ? 1 : v <= -2 ? -1 : 0;
};

// +90° (right-hand rule) rotation of a doubled position about an axis.
function rot90(p, axis) {
  const [x, y, z] = p;
  if (axis === 0) return [x, -z, y];
  if (axis === 1) return [z, y, -x];
  return [-y, x, z];
}

/**
 * Move definitions. dir = +1 means +90° about the positive axis (right-hand rule).
 * R is clockwise seen from +x, i.e. −90° about +x; L/M follow L, i.e. +90° about +x.
 */
export const MOVE_DEFS = {
  R: { axis: 0, layers: [1], dir: -1 },  L: { axis: 0, layers: [-1], dir: 1 },  M: { axis: 0, layers: [0], dir: 1 },
  U: { axis: 1, layers: [1], dir: -1 },  D: { axis: 1, layers: [-1], dir: 1 },  E: { axis: 1, layers: [0], dir: 1 },
  F: { axis: 2, layers: [1], dir: -1 },  B: { axis: 2, layers: [-1], dir: 1 },  S: { axis: 2, layers: [0], dir: -1 },
  r: { axis: 0, layers: [0, 1], dir: -1 }, l: { axis: 0, layers: [-1, 0], dir: 1 },
  u: { axis: 1, layers: [0, 1], dir: -1 }, d: { axis: 1, layers: [-1, 0], dir: 1 },
  f: { axis: 2, layers: [0, 1], dir: -1 }, b: { axis: 2, layers: [-1, 0], dir: 1 },
  x: { axis: 0, layers: [-1, 0, 1], dir: -1 },
  y: { axis: 1, layers: [-1, 0, 1], dir: -1 },
  z: { axis: 2, layers: [-1, 0, 1], dir: -1 },
};
export const MOVE_NAMES = Object.keys(MOVE_DEFS);
export const isRotation = (f) => f === 'x' || f === 'y' || f === 'z';
export const isSlice = (f) => f === 'M' || f === 'E' || f === 'S';
export const isWide = (f) => 'rlufdb'.includes(f);

// GATHER[name][q] for q = 1,2,3 quarter turns (in the move's own direction):
// out[j] = state[g[j]].
const GATHER = {};
for (const [name, { axis, layers, dir }] of Object.entries(MOVE_DEFS)) {
  const dest = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!layers.includes(layerOf(i, axis))) { dest[i] = i; continue; }
    let p = POS[i];
    for (let k = 0; k < (dir > 0 ? 1 : 3); k++) p = rot90(p, axis);
    dest[i] = INDEX.get(key(p));
  }
  const g1 = new Uint8Array(N);
  for (let i = 0; i < N; i++) g1[dest[i]] = i;
  const g2 = compose(g1, g1), g3 = compose(g2, g1);
  GATHER[name] = [null, g1, g2, g3];
}
// gather for "a then b": out[j] = s_after_a[gb[j]] = s[ga[gb[j]]]
function compose(ga, gb) {
  const g = new Uint8Array(N);
  for (let j = 0; j < N; j++) g[j] = ga[gb[j]];
  return g;
}

export function solved() {
  const s = new Uint8Array(N);
  for (let i = 0; i < N; i++) s[i] = (i / 9) | 0;
  return s;
}

/** Apply `amount` quarter turns (any integer; sign = direction) of move `name`. New array. */
export function apply(state, name, amount = 1) {
  const q = ((amount % 4) + 4) % 4;
  if (!q) return state.slice();
  const g = GATHER[name][q];
  if (!g) throw new Error('unknown move ' + name);
  const out = new Uint8Array(N);
  for (let j = 0; j < N; j++) out[j] = state[g[j]];
  return out;
}

/** The gather table of `amount` quarter turns of a move (out[j] = state[g[j]]), or null for no change. */
export function gather(name, amount = 1) {
  const q = ((amount % 4) + 4) % 4;
  return q ? GATHER[name][q] : null;
}

/** In-place variant used by hot loops: writes into `out` (must not alias `state`). */
export function applyInto(out, state, name, amount = 1) {
  const q = ((amount % 4) + 4) % 4;
  if (!q) { out.set(state); return out; }
  const g = GATHER[name][q];
  for (let j = 0; j < N; j++) out[j] = state[g[j]];
  return out;
}

// ---------- notation ----------

const TOKEN = /^([URFDLBMESxyzurfdlb])(w?)(\d*)('?)$/;

/**
 * Parse one WCA-style token: R R' R2 R2' Rw r M x2 ... → { face, amount, token }.
 * `face` is the engine move name (Rw → r). amount is signed quarter turns (R2' → -2).
 */
export function parseMove(token) {
  const t = token.replace(/[’`]/g, "'");
  const m = TOKEN.exec(t);
  if (!m) throw new Error(`Unsupported move "${token}"`);
  let [, f, w, num, prime] = m;
  if (w) {
    if (!'URFDLB'.includes(f)) throw new Error(`Unsupported move "${token}"`);
    f = f.toLowerCase();
  }
  const n = num ? parseInt(num, 10) : 1;
  return { face: f, amount: prime ? -n : n, token: t };
}

/** Parse an alg string; strips comments (//...), brackets and commas. */
export function parseAlg(alg) {
  const out = [];
  for (const line of String(alg).split('\n')) {
    const code = line.split('//')[0];
    for (const tok of code.split(/[\s()[\],]+/)) if (tok) out.push(parseMove(tok));
  }
  return out;
}

export function applyAlg(state, alg) {
  let s = state;
  for (const m of typeof alg === 'string' ? parseAlg(alg) : alg) s = apply(s, m.face, m.amount);
  return s;
}

/** Format a move. wideStyle: 'lower' (r) or 'w' (Rw). */
export function formatMove(face, amount, wideStyle = 'lower') {
  let f = face;
  if (isWide(face) && wideStyle === 'w') f = face.toUpperCase() + 'w';
  const a = Math.abs(amount) % 4 === 0 ? 0 : amount;
  if (a === 1 || a === -3) return f;
  if (a === -1 || a === 3) return f + "'";
  if (a === 2) return f + '2';
  if (a === -2) return f + "2'";
  return f + amount;
}

export function invertAlg(moves) {
  return moves.slice().reverse().map((m) => ({ ...m, amount: -m.amount }));
}

// ---------- state predicates ----------

/** Solved regardless of how the cube is held (every face one colour). */
export function isSolved(s) {
  for (let f = 0; f < 6; f++) {
    const c = s[f * 9 + 4];
    for (let k = 0; k < 9; k++) if (s[f * 9 + k] !== c) return false;
  }
  return true;
}

export const stateKey = (s) => String.fromCharCode.apply(null, s);
export const equal = (a, b) => { for (let i = 0; i < N; i++) if (a[i] !== b[i]) return false; return true; };

// The 24 whole-cube orientations, as rotation algs and gathers.
export const ROTATIONS = [];
{
  const seen = new Set();
  const pre = ['', 'x', 'x2', "x'", 'z', "z'"];
  const post = ['', 'y', 'y2', "y'"];
  for (const a of pre) for (const b of post) {
    const alg = [a, b].filter(Boolean).join(' ');
    const s = applyAlg(solved(), alg);
    const k = stateKey(s);
    if (seen.has(k)) continue;
    seen.add(k);
    // gather table for this rotation
    const g = new Uint8Array(N);
    const id = new Uint8Array(N); for (let i = 0; i < N; i++) id[i] = i;
    let t = id;
    for (const m of parseAlg(alg)) t = applyGatherIdx(t, m);
    g.set(t);
    ROTATIONS.push({ alg, gather: g });
  }
}
function applyGatherIdx(idx, m) {
  const q = ((m.amount % 4) + 4) % 4;
  if (!q) return idx;
  const g = GATHER[m.face][q];
  const out = new Uint8Array(N);
  for (let j = 0; j < N; j++) out[j] = idx[g[j]];
  return out;
}

/**
 * Same cube state up to how it is held? Returns the rotation alg r with
 * apply(a, r) == b, or null. (Used for "is the tracked state the scrambled state".)
 */
export function sameUpToRotation(a, b) {
  for (const { alg, gather } of ROTATIONS) {
    let ok = true;
    for (let j = 0; j < N && ok; j++) if (a[gather[j]] !== b[j]) ok = false;
    if (ok) return alg;
  }
  return null;
}

/** Rotate a state so that its centres are in the solved positions (U colour on top, F colour in front). */
export function normalizeOrientation(s) {
  for (const { gather } of ROTATIONS) {
    if (s[gather[4]] === 0 && s[gather[22]] === 2) {
      const out = new Uint8Array(N);
      for (let j = 0; j < N; j++) out[j] = s[gather[j]];
      return out;
    }
  }
  throw new Error('invalid centres');
}

/** Facelet-string form (Kociemba letters, by colour) for debugging and cross-checks. */
export const toFaceletString = (s) => Array.from(s, (c) => FACES[c]).join('');
export const fromFaceletString = (str) => Uint8Array.from(str, (ch) => FACES.indexOf(ch));
