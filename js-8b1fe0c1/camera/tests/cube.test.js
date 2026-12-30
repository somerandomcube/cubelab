import { test, assert, eq, rng } from './harness.js';
import * as C from '../cube/cube.js';
import * as F from '../../facelets.js';
import { loadCubing } from '../../vendor.js';

const S = (alg) => C.applyAlg(C.solved(), alg);
const same = (a, b) => C.equal(S(a), S(b));

test('cube: outer turns match js/facelets.js (verified CubeLab engine)', () => {
  const r = rng(7);
  const faces = 'URFDLB';
  for (let k = 0; k < 300; k++) {
    const alg = Array.from({ length: 25 }, () => faces[(r() * 6) | 0] + ['', "'", '2'][(r() * 3) | 0]).join(' ');
    eq(C.toFaceletString(S(alg)), F.applyAlg(F.SOLVED, alg).join(''), alg);
  }
});

test('cube: R moves F stickers to U (direction sanity)', () => {
  const s = S('R');
  eq(C.FACES[s[8]], 'F', 'U9 after R');      // U bottom-right came from F
  eq(C.FACES[s[45]], 'U', 'B top-left after R'); // U stickers went to B (B's left column is +x)
});

test('cube: wide/slice/rotation identities', () => {
  const ids = [
    ['r', "R M'"], ['r', 'L x'], ['l', "L M"], ['l', "R x'"], ['u', "U E'"], ['u', 'D y'],
    ['d', 'D E'], ['d', "U y'"], ['f', 'F S'], ['f', 'B z'], ['b', "B S'"], ['b', "F z'"],
    ['M', "R L' x'"], ['E', "U D' y'"], ['S', "F' B z"],
    ['x', "R M' L'"], ['y', "U E' D'"], ['z', "F S B'"],
    ["x U x'", 'F'], ["y R y'", 'B'], ["z U z'", 'L'], ["x' F x", 'U'],
    ['Rw', 'r'], ["Rw2'", 'r2'], ["R2'", 'R2'], ['R3', "R'"],
  ];
  for (const [a, b] of ids) assert(same(a, b), `${a} != ${b}`);
  assert(C.isSolved(S("R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'")), 'sexy^6');
  assert(!same('r', 'R'), 'r == R ?!');
  assert(!same('M', "M'"), "M == M' ?!");
});

test('cube: 24 distinct rotations; sameUpToRotation / normalizeOrientation', () => {
  eq(C.ROTATIONS.length, 24);
  eq(new Set(C.ROTATIONS.map((r) => C.stateKey(S(r.alg)))).size, 24);
  const r = rng(3);
  for (let k = 0; k < 50; k++) {
    const scr = Array.from({ length: 20 }, () => 'URFDLB'[(r() * 6) | 0] + ['', "'", '2'][(r() * 3) | 0]).join(' ');
    const rot = C.ROTATIONS[(r() * 24) | 0].alg;
    const held = C.applyAlg(S(scr), rot);
    assert(C.sameUpToRotation(S(scr), held) !== null, 'rotated copy not matched');
    assert(C.equal(C.normalizeOrientation(held), S(scr)), 'normalize');
    assert(C.sameUpToRotation(S(scr), C.applyAlg(held, 'R')) === null, 'R should break equality');
  }
  assert(C.isSolved(S('x y2 z')), 'rotated solved cube is solved');
});

test('cube: parse / format round trip', () => {
  for (const t of ['R', "R'", 'R2', "R2'", 'r', "r'", 'Rw', "Rw2", 'M', "M2'", 'x', "y'", 'z2', 'E', "S'"]) {
    const m = C.parseMove(t);
    const back = C.formatMove(m.face, m.amount, t.includes('w') ? 'w' : 'lower');
    eq(back, t, 'round trip');
  }
  eq(C.parseAlg("R U R' // comment\n(U2 R')").map((m) => m.token), ['R', 'U', "R'", 'U2', "R'"]);
});

// ---- cubing.js kpuzzle cross-check (slices, wide moves, rotations, long random algs) ----
const REID = {
  EDGES: ['UF', 'UR', 'UB', 'UL', 'DF', 'DR', 'DB', 'DL', 'FR', 'FL', 'BR', 'BL'],
  CORNERS: ['UFR', 'URB', 'UBL', 'ULF', 'DRF', 'DFL', 'DLB', 'DBR'],
  CENTERS: ['U', 'L', 'F', 'R', 'B', 'D'],
};
const NRM = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
// facelet indices of the piece slot named `name`, in name order
function slotFacelets(name) {
  const cub = [0, 1, 2].map((a) => [...name].reduce((s, f) => s + NRM[f][a], 0));
  return [...name].map((f) => {
    for (let i = 0; i < 54; i++) {
      const p = C.POS[i], n = C.NORMAL[i];
      if (n.join() === NRM[f].join() && [0, 1, 2].every((a) => C.layerOf(i, a) === cub[a])) return i;
    }
    throw new Error('no facelet ' + name);
  });
}
function kpatternToFacelets(pattern, sign) {
  const out = new Array(54).fill('?');
  for (const orbit of ['EDGES', 'CORNERS', 'CENTERS']) {
    const { pieces, orientation } = pattern.patternData[orbit];
    REID[orbit].forEach((slot, p) => {
      const fl = slotFacelets(slot);
      const piece = REID[orbit][pieces[p]];
      const n = fl.length, o = orbit === 'CENTERS' ? 0 : orientation[p];
      for (let k = 0; k < n; k++) out[fl[k]] = piece[(((k + sign * o) % n) + n) % n];
    });
  }
  return out.join('');
}

test('cube: matches cubing.js kpuzzle on 1500 random algs with every move type', async () => {
  const { cube3x3x3 } = await loadCubing('puzzles');
  const kp = await cube3x3x3.kpuzzle();
  const solvedP = kp.defaultPattern();
  // pick the orientation convention using outer turns only (verified above vs js/facelets.js)
  let sign = null;
  for (const sg of [1, -1]) {
    if (['R', 'F', "U R F' D2 L B'"].every((a) => kpatternToFacelets(solvedP.applyAlg(a), sg) === C.toFaceletString(S(a)))) sign = sg;
  }
  assert(sign !== null, 'could not map cubing.js pattern to facelets with outer moves');
  const r = rng(11);
  const pool = ['U', 'R', 'F', 'D', 'L', 'B', 'M', 'E', 'S', 'r', 'l', 'u', 'd', 'f', 'b', 'x', 'y', 'z'];
  for (let k = 0; k < 1500; k++) {
    const alg = Array.from({ length: 30 }, () => pool[(r() * pool.length) | 0] + ['', "'", '2'][(r() * 3) | 0]).join(' ');
    const mine = C.toFaceletString(S(alg));
    const theirs = kpatternToFacelets(solvedP.applyAlg(alg), sign);
    if (mine !== theirs) throw new Error(`mismatch on ${alg}\n mine   ${mine}\n cubing ${theirs}`);
  }
});
