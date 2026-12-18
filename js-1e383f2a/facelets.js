// 3x3x3 facelet engine — Kociemba facelet numbering (U0-8, R9-17, F18-26, D27-35, L36-44, B45-53).
// Geometry-driven: every facelet has a 3D center; moves are 90° rotations of a layer's
// sticker positions. The same geometry drives the CSS-3D editor so the two can't disagree.

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];

export const COLORS = {
  U: '#f1f5f9', // white
  R: '#ef4444', // red
  F: '#22c55e', // green
  D: '#facc15', // yellow
  L: '#fb923c', // orange
  B: '#3b82f6', // blue
};

export const COLOR_NAMES = { U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue' };

// For each face: outward normal, and the "right"/"down" directions when looking at the
// face from outside (standard Kociemba orientation: y up, z toward viewer through F).
export const FACE_META = {
  U: { n: [0, 1, 0],  right: [1, 0, 0],  down: [0, 0, 1] },
  R: { n: [1, 0, 0],  right: [0, 0, -1], down: [0, -1, 0] },
  F: { n: [0, 0, 1],  right: [1, 0, 0],  down: [0, -1, 0] },
  D: { n: [0, -1, 0], right: [1, 0, 0],  down: [0, 0, -1] },
  L: { n: [-1, 0, 0], right: [0, 0, 1],  down: [0, -1, 0] },
  B: { n: [0, 0, -1], right: [-1, 0, 0], down: [0, -1, 0] },
};

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// Center position of facelet i. Coordinates land on the half-integer grid.
export function faceletPos(i) {
  const face = FACES[Math.floor(i / 9)];
  const { n, right, down } = FACE_META[face];
  const k = i % 9;
  const r = Math.floor(k / 3);
  const c = k % 3;
  return add(add(scale(n, 1.5), scale(right, c - 1)), scale(down, r - 1));
}

const posKey = (p) => p.map((x) => Math.round(x * 2)).join(',');

const INDEX_BY_POS = new Map();
for (let i = 0; i < 54; i++) INDEX_BY_POS.set(posKey(faceletPos(i)), i);

// perm[i] = where the sticker at i ends up after one clockwise turn of `face`.
const PERM_CACHE = new Map();
function movePerm(face) {
  if (PERM_CACHE.has(face)) return PERM_CACHE.get(face);
  const { n } = FACE_META[face];
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const p = faceletPos(i);
    if (dot(p, n) > 0.9) {
      // clockwise (viewed from outside along -n): v' = n(n·v) − n×v
      const rotated = add(scale(n, dot(p, n)), scale(cross(n, p), -1));
      perm[i] = INDEX_BY_POS.get(posKey(rotated));
    } else {
      perm[i] = i;
    }
  }
  PERM_CACHE.set(face, perm);
  return perm;
}

export const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB'.split('');

export function parseAlg(alg) {
  const moves = [];
  for (const tok of String(alg).trim().split(/[\s()[\]]+/)) {
    if (!tok) continue;
    const m = tok.match(/^([URFDLB])(2|'|2')?$/);
    if (!m) throw new Error(`Unsupported move "${tok}" (only outer 3x3 moves work here)`);
    moves.push({ face: m[1], times: m[2] === '2' || m[2] === "2'" ? 2 : m[2] === "'" ? 3 : 1 });
  }
  return moves;
}

export function applyAlg(state, alg) {
  let s = state.slice();
  for (const { face, times } of parseAlg(alg)) {
    const perm = movePerm(face);
    for (let t = 0; t < times; t++) {
      const next = s.slice();
      for (let i = 0; i < 54; i++) next[perm[i]] = s[i];
      s = next;
    }
  }
  return s;
}

export const stateAfter = (alg) => applyAlg(SOLVED, alg);

export function invertAlg(alg) {
  return String(alg)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .reverse()
    .map((t) => (t.endsWith('2') ? t : t.endsWith("'") ? t.slice(0, -1) : t + "'"))
    .join(' ');
}

// --- Validation (facelets -> cubie level), standard Kociemba tables ---
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_COLOR = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B'],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_COLOR = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'], ['D', 'R'], ['D', 'F'],
  ['D', 'L'], ['D', 'B'], ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
];

function permParity(p) {
  let parity = 0;
  for (let i = 0; i < p.length; i++)
    for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) parity ^= 1;
  return parity;
}

// Returns { ok: true } or { ok: false, error: "human readable reason" }
export function validate(state) {
  if (state.some((c) => !c)) return { ok: false, error: 'Some stickers are still unpainted.' };
  for (const f of FACES) {
    const count = state.filter((c) => c === f).length;
    if (count !== 9)
      return { ok: false, error: `Each color must appear exactly 9 times (${COLOR_NAMES[f]} appears ${count}×).` };
  }
  for (let f = 0; f < 6; f++) {
    if (state[f * 9 + 4] !== FACES[f])
      return { ok: false, error: 'Center stickers must stay in the standard orientation.' };
  }

  const cp = [], co = [];
  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELET[i].map((f) => state[f]);
    let ori = cols.findIndex((c) => c === 'U' || c === 'D');
    if (ori < 0) return { ok: false, error: 'Invalid corner piece — one corner has no white/yellow sticker.' };
    const c1 = cols[(ori + 1) % 3], c2 = cols[(ori + 2) % 3];
    const j = CORNER_COLOR.findIndex((cc) => cc[1] === c1 && cc[2] === c2);
    if (j < 0)
      return { ok: false, error: `Invalid corner piece (${cols.map((c) => COLOR_NAMES[c]).join('/')}) — that combination doesn't exist on a real cube.` };
    cp.push(j); co.push(ori);
  }
  if (new Set(cp).size !== 8) return { ok: false, error: 'Duplicate corner piece — the same corner appears twice.' };

  const ep = [], eo = [];
  for (let i = 0; i < 12; i++) {
    const [a, b] = EDGE_FACELET[i].map((f) => state[f]);
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0)
      return { ok: false, error: `Invalid edge piece (${COLOR_NAMES[a]}/${COLOR_NAMES[b]}) — that combination doesn't exist on a real cube.` };
    ep.push(j); eo.push(o);
  }
  if (new Set(ep).size !== 12) return { ok: false, error: 'Duplicate edge piece — the same edge appears twice.' };

  if (co.reduce((a, b) => a + b, 0) % 3 !== 0)
    return { ok: false, error: 'Impossible state: a corner is twisted.' };
  if (eo.reduce((a, b) => a + b, 0) % 2 !== 0)
    return { ok: false, error: 'Impossible state: an edge is flipped.' };
  if (permParity(cp) !== permParity(ep))
    return { ok: false, error: 'Impossible state: two pieces are swapped (parity error).' };
  return { ok: true };
}
