// From what the cube reports to what you did. A smart cube names every turn by its centre colour, never
// reports rotations, and shows a slice as two outer turns and a wide turn as the opposite face. This finds
// the most natural reading in your own frame (R U R' U', r, M', y …): a cheapest path over the 24 ways of
// holding the cube, where awkward turns and rotations cost more, plus the gyro when there is one.

import * as C from '../camera/cube/cube.js';
import { ORI, REL, turnOri, qangle } from './quat.js';

const F = 'URFDLB', OPP = [3, 4, 5, 0, 1, 2];
const PLAIN = { U: 0, R: 0, F: 0.8, D: 1.1, L: 0.9, B: 2.2 };
// turning wide w is reported as a turn of the opposite face, and the cube's centres go round with it
const WIDE = { r: ['x', 1, 0.5], l: ['x', -1, 1.5], u: ['y', 1, 1.5], d: ['y', -1, 1.6], f: ['z', 1, 1.4], b: ['z', -1, 3] };
// slice → the two outer turns it is reported as, and how the centres went round
const SLICES = { M: { a: ['R', 1], b: ['L', -1], rot: ['x', -1], cost: 0.7 }, S: { a: ['B', 1], b: ['F', -1], rot: ['z', 1], cost: 1.8 }, E: { a: ['U', 1], b: ['D', -1], rot: ['y', -1], cost: 2.4 } };
const tok = (f, a) => f + (a === 2 || a === -2 ? '2' : a < 0 ? "'" : '');
const ROTCOST = ORI.map(({ alg }) => (alg === '' ? 0 : /^y'?$/.test(alg) ? 2.6 : alg === 'y2' ? 3.2 : /^[xz]'?$/.test(alg) ? 4.5 : 7));

// per orientation and reported quarter turn: the ways to read it
const READ = ORI.map((o, i) => F.split('').map((_, p) => [1, -1].map((dir) => {
  const u = o.p2u[p], out = [{ face: F[u], amount: dir, to: i, cost: PLAIN[F[u]] }];
  const w = F[OPP[u]].toLowerCase(), [rf, rs, cost] = WIDE[w];
  out.push({ face: w, amount: dir, to: turnOri(i, tok(rf, rs * dir)), cost });
  return out;
})));
const SLICE_READ = ORI.map((o, i) => {
  const m = new Map();
  for (const [name, s] of Object.entries(SLICES)) for (const q of [1, -1]) {
    const A = o.u2p[F.indexOf(s.a[0])] * 2 + (s.a[1] * q > 0 ? 0 : 1), B = o.u2p[F.indexOf(s.b[0])] * 2 + (s.b[1] * q > 0 ? 0 : 1);
    const r = { face: name, amount: q, to: turnOri(i, tok(s.rot[0], s.rot[1] * q)), cost: s.cost };
    m.set(A * 12 + B, r); m.set(B * 12 + A, r);
  }
  return m;
});

/**
 * @param turns  reported quarter turns [{ m: "R" | "R'", t: ms, q?: cube orientation quaternion }]
 * @param o.cross     physical face (0-5) that should point down if known (cross colour)
 * @param o.start     orientation index the hold started in, if known
 * @param o.rotCost   multiply the price of rotating the cube (blind solvers don't)
 * @param o.lean      the price per turn of holding it another way up than `cross` says (0 for Roux: slices move the centres)
 * @param o.sliceMs   two opposite turns this close together can be one slice
 * @returns { start, moves: [{ face, amount, t0, t1, n }], end }  rotations are moves too; n = reported turns used
 */
export function humanMoves(turns, { cross = null, start = null, rotCost = 1, sliceMs = 160, gyroWeight = 2.5, wide = true, lean: tilt = 0.35 } = {}) {
  const n = turns.length;
  const code = turns.map((x) => ({ p: F.indexOf(x.m[0]), d: x.m.length > 1 ? 1 : 0 }));
  const gyro = turns.map((x) => (x.q ? ORI.map((o) => Math.min(6, gyroWeight * (qangle(o.q, x.q) / 45) ** 2)) : null));
  const lean = ORI.map((o) => (cross === null || o.u2p[3] === cross ? 0 : tilt));
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(24).fill(Infinity)), from = Array.from({ length: n + 1 }, () => new Array(24).fill(null));
  for (let o = 0; o < 24; o++) cost[0][o] = start === null ? (cross === null || ORI[o].u2p[3] === cross ? 0 : 3) + (o ? 0.01 : 0) : o === start ? 0 : 1e6;
  for (let i = 0; i < n; i++) {
    // rotate first (free to stay), then read the next turn
    const base = cost[i], best = new Float64Array(24), via = new Int8Array(24);
    for (let b = 0; b < 24; b++) {
      best[b] = base[b]; via[b] = b;
      if (i) for (let a = 0; a < 24; a++) { if (a === b) continue; const c = base[a] + ROTCOST[REL[a][b]] * rotCost; if (c < best[b]) { best[b] = c; via[b] = a; } }
    }
    const { p, d } = code[i], nx = i + 1 < n && turns[i + 1].t - turns[i].t <= sliceMs ? code[i + 1] : null;
    for (let o = 0; o < 24; o++) {
      if (best[o] === Infinity) continue;
      const here = best[o] + lean[o] + (gyro[i] ? gyro[i][o] : 0);
      for (const r of READ[o][p][d]) {
        if (!wide && r.to !== o) continue;
        const c = here + r.cost;
        if (c < cost[i + 1][r.to]) { cost[i + 1][r.to] = c; from[i + 1][r.to] = { i, o, via: via[o], r }; }
      }
      if (nx) {
        const r = SLICE_READ[o].get((p * 2 + d) * 12 + nx.p * 2 + nx.d);
        if (r && here + r.cost < cost[i + 2][r.to]) { cost[i + 2][r.to] = here + r.cost; from[i + 2][r.to] = { i, o, via: via[o], r }; }
      }
    }
  }
  let o = 0; for (let k = 1; k < 24; k++) if (cost[n][k] < cost[n][o]) o = k;
  const end = o, steps = [];
  for (let i = n; i > 0;) { const f = from[i][o]; steps.unshift({ ...f, j: i }); i = f.i; o = f.via; }
  const moves = [];
  for (const s of steps) {
    const t1 = turns[s.j - 1].t, before = s.i ? turns[s.i - 1].t : t1 - 90, t0 = Math.max(before, turns[s.i].t - 90);
    if (s.via !== s.o) for (const m of C.parseAlg(ORI[REL[s.via][s.o]].alg)) moves.push({ face: m.face, amount: m.amount, t0: before, t1: t0, n: 0 });
    moves.push({ face: s.r.face, amount: s.r.amount, t0, t1, n: s.j - s.i });
  }
  return { start: o, moves, end };
}

/** two quarter turns of one layer in one go are a half turn */
export function joinHalves(moves, gap = 320) {
  const out = [];
  for (const m of moves) {
    const last = out[out.length - 1];
    if (last && m.n && last.face === m.face && last.amount === m.amount && Math.abs(m.amount) === 1 && m.t1 - last.t1 < gap) { last.amount *= 2; last.t1 = m.t1; last.n += m.n; } else out.push({ ...m });
  }
  return out;
}

export const writeHuman = (moves) => moves.map((m) => C.formatMove(m.face, Math.abs(m.amount) === 2 ? 2 : m.amount)).join(' ');

/** An alg in your frame → the quarter turns a smart cube would report, starting in orientation `ori`. */
export function reported(alg, ori = 0) {
  const turns = []; let o = ori;
  for (const m of typeof alg === 'string' ? C.parseAlg(alg) : alg) {
    const reps = Math.abs(m.amount) % 4, dir = Math.sign(m.amount);
    for (let k = 0; k < reps; k++) {
      const name = (f, q) => F[ORI[o].u2p[F.indexOf(f)]] + (q > 0 ? '' : "'");
      if (C.isRotation(m.face)) o = turnOri(o, tok(m.face, dir));
      else if (C.isSlice(m.face)) { const s = SLICES[m.face]; turns.push({ m: name(s.a[0], s.a[1] * dir), pair: true }, { m: name(s.b[0], s.b[1] * dir) }); o = turnOri(o, tok(s.rot[0], s.rot[1] * dir)); }
      else if (C.isWide(m.face)) { const [rf, rs] = WIDE[m.face]; turns.push({ m: name(F[OPP[F.indexOf(m.face.toUpperCase())]], dir) }); o = turnOri(o, tok(rf, rs * dir)); }
      else turns.push({ m: name(m.face, dir) });
    }
  }
  return { turns, end: o };
}
