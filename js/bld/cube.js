// BLD engine — 3x3 facelet model with every move type a blindfold solver needs
// (outer faces, wide moves, slices, rotations), commutator/conjugate notation,
// inversion and cancellation.
//
// Facelets use Kociemba numbering (U0-8 R9-17 F18-26 D27-35 L36-44 B45-53), same as
// js/facelets.js. A *state* is an array where state[slot] = home slot of the sticker
// currently sitting in `slot` (solved ⇔ state[i] === i). A *perm* describes an
// algorithm's effect: perm[i] = slot the content of slot i moves to.

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
const NORMAL = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };

function facePos(f, r, c) {
  const a = c - 1, b = 1 - r;
  switch (f) {
    case 'U': return [a, 1, -b];
    case 'D': return [a, -1, b];
    case 'F': return [a, b, 1];
    case 'B': return [-a, b, -1];
    case 'R': return [1, b, -a];
    default: return [-1, b, a]; // L
  }
}

export const POS = [];
export const NRM = [];
for (const f of FACES)
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) { POS.push(facePos(f, r, c)); NRM.push(NORMAL[f]); }

const vkey = (p, n) => p.join(',') + '|' + n.join(',');
const INDEX = new Map(POS.map((p, i) => [vkey(p, NRM[i]), i]));

// q counter-clockwise quarter turns about +axis (right-hand rule)
function rot(v, axis, q) {
  let [x, y, z] = v;
  for (let k = 0; k < ((q % 4) + 4) % 4; k++) {
    if (axis === 'x') [y, z] = [-z, y];
    else if (axis === 'y') [x, z] = [z, -x];
    else [x, y] = [-y, x];
  }
  return [x, y, z];
}

// base move -> [axis, layer test, quarter turns about +axis for one clockwise turn]
const DEFS = {
  U: ['y', (p) => p[1] === 1, -1], D: ['y', (p) => p[1] === -1, 1], E: ['y', (p) => p[1] === 0, 1],
  R: ['x', (p) => p[0] === 1, -1], L: ['x', (p) => p[0] === -1, 1], M: ['x', (p) => p[0] === 0, 1],
  F: ['z', (p) => p[2] === 1, -1], B: ['z', (p) => p[2] === -1, 1], S: ['z', (p) => p[2] === 0, -1],
  u: ['y', (p) => p[1] >= 0, -1], d: ['y', (p) => p[1] <= 0, 1],
  r: ['x', (p) => p[0] >= 0, -1], l: ['x', (p) => p[0] <= 0, 1],
  f: ['z', (p) => p[2] >= 0, -1], b: ['z', (p) => p[2] <= 0, 1],
  x: ['x', () => true, -1], y: ['y', () => true, -1], z: ['z', () => true, -1],
};
export const AXIS = Object.fromEntries(Object.entries(DEFS).map(([k, v]) => [k, v[0]]));

const SUFFIX = { 1: '', 2: '2', 3: "'" };
const AMOUNT = { '': 1, '2': 2, "'": 3 };

export const MOVE_PERM = {};
for (const [b, [axis, inLayer, dq]] of Object.entries(DEFS)) {
  for (const q of [1, 2, 3]) {
    const perm = new Array(54);
    for (let i = 0; i < 54; i++) {
      perm[i] = inLayer(POS[i]) ? INDEX.get(vkey(rot(POS[i], axis, dq * q), rot(NRM[i], axis, dq * q))) : i;
    }
    MOVE_PERM[b + SUFFIX[q]] = perm;
  }
}

export const baseOf = (tok) => tok[0];
export const amountOf = (tok) => AMOUNT[tok.slice(1)];
const tokFor = (b, q) => b + SUFFIX[((q % 4) + 4) % 4];

// ---------- parsing ----------

const TOKEN_RE = /^(?:([URFDLB])w|([URFDLBMESxyzurfdlb]))(\d*)('?)$/;

function parseToken(raw) {
  const t = raw.replace(/[’′`´]/g, "'");
  const m = t.match(TOKEN_RE);
  if (!m) throw new Error(`Unknown move "${raw}"`);
  const base = m[1] ? m[1].toLowerCase() : m[2];
  let q = m[3] ? parseInt(m[3], 10) : 1;
  if (m[4]) q = -q;
  q = ((q % 4) + 4) % 4;
  return q === 0 ? null : tokFor(base, q);
}

// Plain move sequence (no brackets). Accepts Rw / r / 2' / ’ etc.
export function parseMoves(text) {
  const out = [];
  for (const raw of String(text).replace(/\/\/.*$/gm, ' ').split(/[\s,.;]+/)) {
    if (!raw) continue;
    const t = parseToken(raw);
    if (t) out.push(t);
  }
  return out;
}

// Full notation: moves, (groups)N, [A, B] commutators, [A: B] conjugates.
export function expand(text) {
  const s = String(text).replace(/\/\/.*$/gm, ' ').replace(/[’′`´]/g, "'");
  let pos = 0;
  const err = (msg) => { throw new Error(`${msg} in "${text.trim()}"`); };
  function seq(stops) {
    const out = [];
    while (pos < s.length) {
      const c = s[pos];
      if (stops.includes(c)) return out;
      if (/[\s.]/.test(c)) { pos++; continue; }
      if (c === '[') {
        pos++;
        const a = seq(',:');
        const op = s[pos];
        if (op !== ',' && op !== ':') err('Unclosed [');
        pos++;
        const b = seq(']');
        if (s[pos] !== ']') err('Missing ]');
        pos++;
        out.push(...(op === ',' ? [...a, ...b, ...invert(a), ...invert(b)] : [...a, ...b, ...invert(a)]));
        continue;
      }
      if (c === '(') {
        pos++;
        const a = seq(')');
        if (s[pos] !== ')') err('Missing )');
        pos++;
        let n = '';
        while (pos < s.length && /[\dx*']/.test(s[pos])) n += s[pos++];
        const inverse = n.includes("'");
        const count = parseInt(n.replace(/[^\d]/g, ''), 10) || 1;
        const block = inverse ? invert(a) : a;
        for (let k = 0; k < count; k++) out.push(...block);
        continue;
      }
      if (']),:'.includes(c)) err(`Unexpected "${c}"`);
      let j = pos;
      while (j < s.length && !/[\s.[\](),:]/.test(s[j])) j++;
      const t = parseToken(s.slice(pos, j));
      if (t) out.push(t);
      pos = j;
    }
    return out;
  }
  const res = seq('');
  if (pos < s.length) err(`Unexpected "${s[pos]}"`);
  return res;
}

export function invert(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) out.push(tokFor(baseOf(moves[i]), -amountOf(moves[i])));
  return out;
}

// Cancel/merge moves. Moves on the same axis commute, so R L R' → L as well.
export function simplify(moves) {
  const out = [];
  for (const t of moves) {
    const b = baseOf(t);
    let j = out.length - 1;
    while (j >= 0 && baseOf(out[j]) !== b && AXIS[baseOf(out[j])] === AXIS[b]) j--;
    if (j >= 0 && baseOf(out[j]) === b) {
      const q = (amountOf(out[j]) + amountOf(t)) % 4;
      if (q === 0) out.splice(j, 1);
      else out[j] = tokFor(b, q);
    } else out.push(t);
  }
  return out;
}

export function format(moves, wide = 'Rw') {
  return moves.map((t) => {
    const b = baseOf(t);
    if (wide === 'Rw' && 'urfdlb'.includes(b)) return b.toUpperCase() + 'w' + t.slice(1);
    return t;
  }).join(' ');
}

// ---------- states & perms ----------

export const identity = () => Array.from({ length: 54 }, (_, i) => i);

export function applyMoves(state, moves) {
  let s = state;
  for (const t of moves) {
    const p = MOVE_PERM[t];
    const n = new Array(54);
    for (let i = 0; i < 54; i++) n[p[i]] = s[i];
    s = n;
  }
  return s;
}

export function permOf(moves) {
  const p = identity();
  for (const t of moves) {
    const m = MOVE_PERM[t];
    for (let i = 0; i < 54; i++) p[i] = m[p[i]];
  }
  return p;
}

// apply perm to a state: content of slot i moves to perm[i]
export function applyPerm(state, perm) {
  const n = new Array(54);
  for (let i = 0; i < 54; i++) n[perm[i]] = state[i];
  return n;
}

// "first a, then b"
export const compose = (a, b) => a.map((x) => b[x]);

export function invertPerm(p) {
  const q = new Array(54);
  for (let i = 0; i < 54; i++) q[p[i]] = i;
  return q;
}

export const isSolved = (s) => s.every((v, i) => v === i);
export const samePerm = (a, b) => a.every((v, i) => v === b[i]);

// Moved slots of a perm as a canonical string key.
export function keyOf(p) {
  let k = '';
  for (let i = 0; i < 54; i++) if (p[i] !== i) k += i + '>' + p[i] + ',';
  return k;
}

export function movedSlots(p) {
  const out = [];
  for (let i = 0; i < 54; i++) if (p[i] !== i) out.push(i);
  return out;
}

// The state that solving needs: to solve state s, an alg must move each sticker from
// its slot to its home, i.e. its perm must equal s itself.
export const requiredPerm = (s) => s.slice();
