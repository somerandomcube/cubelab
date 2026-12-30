// 4x4 BLD engine — 96-sticker model: outer turns, inner slices, 2- and 3-layer wide turns,
// rotations, commutator/conjugate notation, inversion and cancellation.
// (Same conventions as js/bld/cube.js: state[slot] = home slot of the sticker sitting there;
// perm[i] = slot the content of slot i moves to.)
//
// Slots: 16 per face in the order U R F D L B, row by row as in the standard net.
//
// Tokens: R (outer), 2R (inner slice), Rw (two layers), 3Rw (three layers), x y z.
// In algorithms a lowercase letter is the inner slice (r = 2R, the r2 in "r2 method");
// in scrambles it is the wide turn (SiGN), see parse option `lower`.

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
export const NORMAL = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };
export const N = 96;
export const faceOf = (slot) => FACES[slot >> 4];
export const faceIdx = (slot) => slot >> 4;

function facePos(f, r, c) {
  const a = 2 * c - 3, b = 3 - 2 * r;
  switch (f) {
    case 'U': return [a, 3, -b];
    case 'D': return [a, -3, b];
    case 'F': return [a, b, 3];
    case 'B': return [-a, b, -3];
    case 'R': return [3, b, -a];
    default: return [-3, b, a]; // L
  }
}

export const POS = [];
export const NRM = [];
for (const f of FACES)
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) { POS.push(facePos(f, r, c)); NRM.push(NORMAL[f]); }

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

// base move -> { axis, sign (+1 for U R F), layers (coordinates on the axis), dq }
const AXIS_OF = { U: 'y', D: 'y', R: 'x', L: 'x', F: 'z', B: 'z' };
const DEFS = {};
for (const f of FACES) {
  const s = 'URF'.includes(f) ? 1 : -1;
  const dq = -s; // clockwise seen from that face
  const axis = AXIS_OF[f];
  DEFS[f] = { axis, dq, layers: [3 * s] };
  DEFS['2' + f] = { axis, dq, layers: [s] };
  DEFS[f + 'w'] = { axis, dq, layers: [3 * s, s] };
  DEFS['3' + f + 'w'] = { axis, dq, layers: [3 * s, s, -s] };
}
for (const r of ['x', 'y', 'z']) DEFS[r] = { axis: r, dq: -1, layers: [3, 1, -1, -3] };
export const AXIS = Object.fromEntries(Object.entries(DEFS).map(([k, v]) => [k, v.axis]));

const SUFFIX = { 1: '', 2: '2', 3: "'" };
const AMOUNT = { '': 1, 2: 2, "'": 3 };
const COORD = { x: 0, y: 1, z: 2 };

export const MOVE_PERM = {};
for (const [b, { axis, dq, layers }] of Object.entries(DEFS)) {
  for (const q of [1, 2, 3]) {
    const perm = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      perm[i] = layers.includes(POS[i][COORD[axis]])
        ? INDEX.get(vkey(rot(POS[i], axis, dq * q), rot(NRM[i], axis, dq * q))) : i;
    }
    MOVE_PERM[b + SUFFIX[q]] = perm;
  }
}

const BASE = {}, AMT = {};
for (const b of Object.keys(DEFS)) for (const q of [1, 2, 3]) { BASE[b + SUFFIX[q]] = b; AMT[b + SUFFIX[q]] = q; }
export const baseOf = (tok) => BASE[tok];
export const amountOf = (tok) => AMT[tok];
const tokFor = (b, q) => b + SUFFIX[((q % 4) + 4) % 4];
export const isSlice = (b) => b[0] === '2';
export const isWide = (b) => b.endsWith('w');

// ---------- parsing ----------

const TOKEN_RE = /^(\d?)([URFDLBurfdlb])(w?)(\d*)('?)$/;
const OPP = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };

// lower: 'slice' → r = inner slice (BLD algorithms); 'wide' → r = Rw (SiGN scrambles)
function parseToken(raw, lower) {
  const t = raw.replace(/[’′`´]/g, "'");
  const bad = () => { throw new Error(`Unknown move "${raw}"`); };
  const amt = (d, p) => { let q = d ? parseInt(d, 10) : 1; if (p) q = -q; return ((q % 4) + 4) % 4; };
  const rm = t.match(/^([xyz])(\d*)('?)$/);
  if (rm) { const q = amt(rm[2], rm[3]); return q ? tokFor(rm[1], q) : null; }
  const m = t.match(TOKEN_RE);
  if (!m) bad();
  const [, pre, letter, w, digits, prime] = m;
  let q = amt(digits, prime);
  if (!q) return null;
  const up = letter.toUpperCase();
  const isLower = letter !== up;
  if (isLower && w) bad();
  let layers; // 'outer' | 'slice' | 'wide' | 'wide3'
  const wide = !!w || (isLower && (lower === 'wide' || pre));
  if (wide) layers = { '': 'wide', 1: 'outer', 2: 'wide', 3: 'wide3' }[pre];
  else if (isLower) layers = 'slice';
  else layers = { '': 'outer', 1: 'outer', 2: 'slice', 3: 'third', 4: 'fourth' }[pre];
  if (!layers) bad();
  let base = up;
  if (layers === 'slice') base = '2' + up;
  else if (layers === 'wide') base = up + 'w';
  else if (layers === 'wide3') base = '3' + up + 'w';
  else if (layers === 'third') { base = '2' + OPP[up]; q = 4 - q; }
  else if (layers === 'fourth') { base = OPP[up]; q = 4 - q; }
  return tokFor(base, q);
}

// Full notation: moves, (groups)N, [A, B] commutators, [A: B] conjugates.
export function expand(text, { lower = 'slice' } = {}) {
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
      const t = parseToken(s.slice(pos, j), lower);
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

// Cancel/merge moves layer by layer: turns on the same axis commute, R 2R → Rw, Rw R' → 2R.
export function simplify(moves) {
  let cur = moves;
  for (let guard = 0; guard < 20; guard++) {
    const next = [];
    for (let i = 0; i < cur.length;) {
      const ax = AXIS[baseOf(cur[i])];
      let j = i;
      while (j < cur.length && AXIS[baseOf(cur[j])] === ax) j++;
      next.push(...mergeAxis(cur.slice(i, j), ax));
      i = j;
    }
    if (next.length === cur.length && next.every((t, k) => t === cur[k])) return next;
    cur = next;
  }
  return cur;
}

const POS_FACE = { x: 'R', y: 'U', z: 'F' };
function mergeAxis(group, ax) {
  if (group.length === 1) return group;
  const layer = { 3: 0, 1: 0, '-1': 0, '-3': 0 };
  let turn = 0; // rotations are kept apart so they never get rewritten as layers
  for (const t of group) {
    const d = DEFS[baseOf(t)];
    if (d.layers.length === 4) { turn += amountOf(t); continue; }
    for (const l of d.layers) layer[l] = (layer[l] + d.dq * amountOf(t) + 8) % 4;
  }
  const P = POS_FACE[ax], M = OPP[P];
  // clockwise amounts as seen from the positive / negative face
  const p = [layer[3], layer[1], layer['-1']].map((v) => (4 - v) % 4);
  const m = [layer['-3'], layer['-1'], layer[1]];
  const out = [];
  const add = (b, q) => { if (q) out.push(tokFor(b, q)); };
  if (p[0] && p[0] === p[1] && p[1] === p[2]) { add('3' + P + 'w', p[0]); add(M, m[0]); }
  else if (m[0] && m[0] === m[1] && m[1] === m[2]) { add('3' + M + 'w', m[0]); add(P, p[0]); }
  else {
    if (p[0] && p[0] === p[1]) add(P + 'w', p[0]); else { add(P, p[0]); add('2' + P, p[1]); }
    if (m[0] && m[0] === m[1]) add(M + 'w', m[0]); else { add(M, m[0]); add('2' + M, m[1]); }
  }
  add(ax, turn % 4);
  return out.length < group.length ? out : sameTurns(group) ? out : group;
}
// the group turns some base twice → it must be rewritten even if not shorter
const sameTurns = (g) => new Set(g.map(baseOf)).size !== g.length;

// style 'r': inner slices as r u f …   style '2R': as 2R 2U 2F … (wide turns are always Rw)
export function format(moves, style = 'r') {
  return moves.map((t) => (style === 'r' && t[0] === '2' ? t[1].toLowerCase() + t.slice(2) : t)).join(' ');
}

// ---------- states & perms ----------

export const identity = () => Uint8Array.from({ length: N }, (_, i) => i);

export function applyMoves(state, moves) {
  let s = state;
  for (const t of moves) {
    const p = MOVE_PERM[t];
    const n = new Uint8Array(N);
    for (let i = 0; i < N; i++) n[p[i]] = s[i];
    s = n;
  }
  return s;
}

export function permOf(moves) {
  const p = identity();
  for (const t of moves) {
    const m = MOVE_PERM[t];
    for (let i = 0; i < N; i++) p[i] = m[p[i]];
  }
  return p;
}

export function applyPerm(state, perm) {
  const n = new Uint8Array(N);
  for (let i = 0; i < N; i++) n[perm[i]] = state[i];
  return n;
}

// "first a, then b"
export const compose = (a, b) => a.map((x) => b[x]);

export function invertPerm(p) {
  const q = new Uint8Array(N);
  for (let i = 0; i < N; i++) q[p[i]] = i;
  return q;
}

export function samePerm(a, b) {
  for (let i = 0; i < N; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Moved slots of a perm as a canonical string key.
export function keyOf(p) {
  let k = '';
  for (let i = 0; i < N; i++) if (p[i] !== i) k += i + '>' + p[i] + ',';
  return k;
}

export function movedSlots(p) {
  const out = [];
  for (let i = 0; i < N; i++) if (p[i] !== i) out.push(i);
  return out;
}
