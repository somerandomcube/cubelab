// 2×2 scrambles written like the official ones: a random state (every state equally likely, except those
// that solve in under 4 moves, WCA rule 4b3b) and always 11 moves of R, U and F. cubing.js also uses L.
//
// The corner at the back, bottom left never moves with R, U and F, so it is left out. The other seven are
// URF UFL ULB UBR DFR DLF DRB; a state is p (which corner is where, 0..5039) and t (their twists, 0..728).
// Every state can be reached in exactly 11 moves (all 3,674,160 checked in dev/scramble222-test.js).

const LENGTH = 11, EASY = 3, FACES = ['U', 'R', 'F'], TURNS = ['', '2', "'"];
const FROM = [[3, 0, 1, 2, 4, 5, 6], [4, 1, 2, 0, 6, 5, 3], [1, 5, 2, 3, 0, 4, 6]]; // which place each corner comes from
const TWIST = [[0, 0, 0, 0, 0, 0, 0], [2, 0, 0, 1, 1, 0, 2], [1, 2, 0, 0, 2, 1, 0]];
export const PERMS = 5040, TWISTS = 729;

function permOf(n) { const left = [0, 1, 2, 3, 4, 5, 6], out = []; for (let i = 7, f = 720; i > 0; i--) { out.push(left.splice(Math.floor(n / f), 1)[0]); n %= f; f /= i - 1 || 1; } return out; }
function permIndex(p) { let n = 0; for (let i = 0; i < 7; i++) { let less = 0; for (let j = i + 1; j < 7; j++) if (p[j] < p[i]) less++; n = n * (7 - i) + less; } return n; }
function twistOf(n) { const out = []; let sum = 0; for (let i = 0; i < 6; i++) { out.push(n % 3); sum += n % 3; n = Math.floor(n / 3); } out.push((3 - (sum % 3)) % 3); return out; }
function twistIndex(t) { let n = 0; for (let i = 5; i >= 0; i--) n = n * 3 + t[i]; return n; }

let tables = null;
/** after[face][state]: the state a quarter turn later; far[state]: the fewest moves that put p (or t) right */
export function make() {
  if (tables) return tables;
  const table = (size, turn) => {
    const after = FACES.map((_, f) => Uint16Array.from({ length: size }, (_, n) => turn(n, f))), far = new Uint8Array(size).fill(99);
    far[0] = 0;
    for (let row = [0], d = 1; row.length; d++) {
      const next = [];
      for (const s of row) for (const a of after) for (let k = 0, x = s; k < 3; k++) { x = a[x]; if (far[x] === 99) { far[x] = d; next.push(x); } }
      row = next;
    }
    return { after, far };
  };
  return tables = {
    P: table(PERMS, (n, f) => { const p = permOf(n); return permIndex(FROM[f].map((i) => p[i])); }),
    T: table(TWISTS, (n, f) => { const t = twistOf(n); return twistIndex(FROM[f].map((i, at) => (t[i] + TWIST[f][at]) % 3)); }),
  };
}

/** moves that solve the state in exactly n moves, as [face, quarter turns] pairs, or null */
export function solveIn(p, t, n, order = [0, 1, 2]) {
  const { P, T } = make(), path = [];
  const go = (p, t, n, last) => {
    if (P.far[p] > n || T.far[t] > n) return false;
    if (!n) return true; // both are 0 moves away: solved
    for (const f of order) {
      if (f === last) continue;
      for (let k = 1, x = p, y = t; k < 4; k++) { x = P.after[f][x]; y = T.after[f][y]; path.push([f, k]); if (go(x, y, n - 1, f)) return true; path.pop(); }
    }
    return false;
  };
  return go(p, t, n, -1) ? path : null;
}
export const tooEasy = (p, t) => { for (let n = 0; n <= EASY; n++) if (solveIn(p, t, n)) return true; return false; };

/** a whole number below n, every one equally likely */
function random(n) { const top = 4294967296 - (4294967296 % n), box = new Uint32Array(1); do crypto.getRandomValues(box); while (box[0] >= top); return box[0] % n; }

export function scramble222(roll = random) {
  for (;;) {
    const p = roll(PERMS), t = roll(TWISTS);
    if (tooEasy(p, t)) continue;
    const order = [0, 1, 2]; for (let i = 2; i > 0; i--) { const j = roll(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    return solveIn(p, t, LENGTH, order).reverse().map(([f, k]) => FACES[f] + TURNS[3 - k]).join(' '); // the solution backwards
  }
}
