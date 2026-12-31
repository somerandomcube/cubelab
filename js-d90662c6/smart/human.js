// From what the cube reports to what you did. A smart cube names every turn by its centre colour, never
// reports rotations, and shows a slice as two outer turns and a wide turn as the opposite face. This finds
// the most natural reading in your own frame (R U R' U', r, M', y …): a cheapest path over the 24 ways of
// holding the cube, where awkward turns and rotations cost more, plus the gyro when there is one.

import * as C from '../camera/cube/cube.js';
import { ORI, REL, turnOri, qangle, qmul, qconj } from './quat.js';

const F = 'URFDLB', OPP = [3, 4, 5, 0, 1, 2];
const PLAIN = { U: 0, R: 0, F: 0.8, D: 1.1, L: 0.9, B: 2.2 };
// turning wide w is reported as a turn of the opposite face, and the cube's centres go round with it
const WIDE = { r: ['x', 1, 0.5], l: ['x', -1, 1.5], u: ['y', 1, 1.5], d: ['y', -1, 1.6], f: ['z', 1, 1.4], b: ['z', -1, 3] };
// slice → the two outer turns it is reported as, and how the centres went round
const SLICES = { M: { a: ['R', 1], b: ['L', -1], rot: ['x', -1], cost: 0.7 }, S: { a: ['B', 1], b: ['F', -1], rot: ['z', 1], cost: 1.8 }, E: { a: ['U', 1], b: ['D', -1], rot: ['y', -1], cost: 2.4 } };
const tok = (f, a) => f + (a === 2 || a === -2 ? '2' : a < 0 ? "'" : '');
const ROTCOST = ORI.map(({ alg }) => (alg === '' ? 0 : /^y'?$/.test(alg) ? 2.6 : alg === 'y2' ? 3.2 : /^[xz]'?$/.test(alg) ? 4.5 : 7));

const HALF = 200, TWICE = 1.35; // the same turn twice within so many ms is one half turn, at this price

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

// from hold a to hold b, seen from the cube itself: one of 24 rotations. HOP[a * 24 + b] says which one of HOPS
const HOPS = [], HOP = new Uint8Array(576);
for (let a = 0; a < 24; a++) for (let b = 0; b < 24; b++) { const x = qmul(qconj(ORI[a].q), ORI[b].q); let k = HOPS.findIndex((y) => qangle(x, y) < 1); if (k < 0) k = HOPS.push(x) - 1; HOP[a * 24 + b] = k; }

/**
 * @param turns  reported quarter turns [{ m: "R" | "R'", t: ms, q?: cube orientation quaternion,
 *               dq?, dq2?: how the hold changed since one turn and two turns before (gyro, body frame) }]
 * @param o.cross     physical face (0-5) that should point down if known (cross colour)
 * @param o.start     orientation index the hold started in, if known
 * @param o.rotCost   multiply the price of rotating the cube (blind solvers don't)
 * @param o.lean      the price per turn of holding it another way up than `cross` says (0 for Roux: slices move the centres)
 * @param o.strict    up to this turn the gyro also has to have seen a wide turn or a slice (it misses the fast ones of a last-layer alg)
 * @param o.sliceMs   two opposite turns this close together can be one slice
 * @returns { start, moves: [{ face, amount, t0, t1, n }], end }  rotations are moves too; n = reported turns used
 */
export function humanMoves(turns, { cross = null, start = null, rotCost = 1, sliceMs = 160, gyroWeight = 2.5, wide = true, lean: tilt = 0.35, strict = 0 } = {}) {
  const n = turns.length;
  const code = turns.map((x) => ({ p: F.indexOf(x.m[0]), d: x.m.length > 1 ? 1 : 0 }));
  const gyro = turns.map((x) => (x.q ? ORI.map((o) => Math.min(6, gyroWeight * (qangle(o.q, x.q) / 45) ** 2)) : null));
  // x.dq: how the cube turned in your hands since the turn before (gyro, body frame), when that is known well:
  // the price of each rotation (from hold a to hold b) is how far it is from what the gyro saw
  // A wide turn or a slice turns the cube too: the count starts at the hold before it (dq2: since two turns before, for the two halves of a slice)
  const hop = (dq) => { if (!dq) return null; const c = new Float64Array(24); for (let k = 0; k < 24; k++) c[k] = Math.min(6, gyroWeight * (qangle(HOPS[k], dq) / 45) ** 2); return c; };
  const turned = turns.map((x) => [hop(x.dq), hop(x.dq2)]);
  const lean = ORI.map((o) => (cross === null || o.u2p[3] === cross ? 0 : tilt));
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(24).fill(Infinity)), from = Array.from({ length: n + 1 }, () => new Array(24).fill(null));
  for (let o = 0; o < 24; o++) cost[0][o] = start === null ? (cross === null || ORI[o].u2p[3] === cross ? 0 : 3) + (o ? 0.01 : 0) : o === start ? 0 : 1e6;
  for (let i = 0; i < n; i++) {
    // rotate first (free to stay), then read the next turn
    const base = cost[i], best = new Float64Array(24), via = new Int8Array(24);
    for (let b = 0; b < 24; b++) {
      const saw = (a) => { const f = i && from[i][a]; if (!f) return 0; const all = f.i < strict, tb = turned[i][all ? i - f.i - 1 : 0]; return tb ? tb[HOP[(all ? f.o : a) * 24 + b]] : 0; };
      best[b] = base[b] + saw(b); via[b] = b;
      if (i) for (let a = 0; a < 24; a++) { if (a === b) continue; const c = base[a] + ROTCOST[REL[a][b]] * rotCost + saw(a); if (c < best[b]) { best[b] = c; via[b] = a; } }
    }
    const { p, d } = code[i], nx = i + 1 < n && turns[i + 1].t - turns[i].t <= Math.max(sliceMs, HALF) ? code[i + 1] : null, near = nx && turns[i + 1].t - turns[i].t <= sliceMs;
    for (let o = 0; o < 24; o++) {
      if (best[o] === Infinity) continue;
      const here = best[o] + lean[o] + (gyro[i] ? gyro[i][o] : 0);
      for (const r of READ[o][p][d]) {
        if (!wide && r.to !== o) continue;
        const c = here + r.cost;
        if (c < cost[i + 1][r.to]) { cost[i + 1][r.to] = c; from[i + 1][r.to] = { i, o, via: via[o], r }; }
      }
      // the same turn twice in one go is a half turn: one layer or both, not first one and then the other
      if (nx && nx.p === p && nx.d === d && turns[i + 1].t - turns[i].t <= HALF) for (const r of READ[o][p][d]) {
        if (!wide && r.to !== o) continue;
        const to = r.to === o ? o : READ[r.to][p][d][1].to, c = here + r.cost * TWICE;
        if (c < cost[i + 2][to]) { cost[i + 2][to] = c; from[i + 2][to] = { i, o, via: via[o], r, mid: r.to }; }
      }
      if (near) {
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
    if (s.mid !== undefined) { const h = turns[s.i].t; moves.push({ face: s.r.face, amount: s.r.amount, t0, t1: h, n: 1 }, { face: s.r.face, amount: s.r.amount, t0: h, t1, n: 1 }); continue; }
    moves.push({ face: s.r.face, amount: s.r.amount, t0, t1, n: s.j - s.i });
  }
  return { start: o, moves, end, cost: cost[n][end], holds: steps.flatMap((s) => (s.mid === undefined ? [{ i: s.i, o: s.o, n: s.j - s.i }] : [{ i: s.i, o: s.o, n: 1 }, { i: s.i + 1, o: s.mid, n: 1 }])) };
}

/** what a piece of a reading costs: the prices above */
export const priceOf = (moves) => moves.reduce((s, m) => s + (C.isRotation(m.face) ? ROTCOST[turnOri(0, tok(m.face, m.amount))] : (PLAIN[m.face] ?? (WIDE[m.face] ? WIDE[m.face][2] : SLICES[m.face].cost)) * Math.abs(m.amount)), 0);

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

/**
 * A last-layer step done with an alg you know. The turns the cube reported can be read many ways once slices and
 * wide turns come in (a Ja done as x R2 F R F' … x' also reads as R2 D R u' B …). If they are exactly one of the
 * algs (in the hold the step starts in, or that turned about U), with only top-layer turns before or after it
 * (the AUF), it is written as that alg. names/times: the cube's turns in the step; o: the hold it starts in.
 * Returns { moves, end } or null.
 */
const AXIS = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
/** turns → one key per run of turns about one axis: how many turns of each face and where they leave it */
function runs(names) {
  const out = []; let cur = null;
  const close = () => { if (cur) out.push(Object.keys(cur.f).sort().map((f) => `${f}${cur.f[f].n}/${((cur.f[f].q % 4) + 4) % 4}`).join()); };
  for (const n of names) {
    const ax = AXIS[n[0]];
    if (!cur || cur.ax !== ax) { close(); cur = { ax, f: {} }; }
    const e = (cur.f[n[0]] ||= { n: 0, q: 0 }); e.n++; e.q += n[1] === "'" ? -1 : 1;
  }
  close(); return out;
}
const parsedAlgs = new Map(), algTurns = new Map(); // the same few hundred algs come by in every solve
function parsedAlg(alg) {
  if (!parsedAlgs.has(alg)) {
    let p = null; try { p = C.parseAlg(alg); } catch { /* not an alg */ }
    if (p) { while (p.length && p[0].face === 'U') p.shift(); while (p.length && p[p.length - 1].face === 'U') p.pop(); } // the AUF is matched on its own
    parsedAlgs.set(alg, p);
  }
  return parsedAlgs.get(alg);
}
function turnsOfAlg(alg, parsed, ori) {
  const key = `${ori}|${alg}`; let x = algTurns.get(key); if (!x) { const S = reported(parsed, ori).turns.map((y) => y.m); algTurns.set(key, x = { len: S.length, want: runs(S) }); } return x;
}
export function snapAlg(names, times, o, algs) {
  if (!names.length || !algs.length) return null;
  const U = reported('U', o).turns[0].m[0], isU = (k) => names[k][0] === U;
  let lead = 0; while (lead < names.length && isU(lead)) lead++;
  const quarter = (n) => (n[1] === "'" ? -1 : 1);
  const turnsOf = (a, b) => { let q = 0; for (let k = a; k < b; k++) q += quarter(names[k]); q = ((q % 4) + 4) % 4; return q === 3 ? -1 : q; };
  for (const [ry, ya] of [['', 0], ['y', 1], ["y'", -1], ['y2', 2]]) {
    const oy = ya ? turnOri(o, tok('y', ya === -1 ? -1 : 1)) : o, o2 = ya === 2 ? turnOri(oy, tok('y', 1)) : oy;
    for (const alg of algs) {
      const parsed = parsedAlg(alg); if (!parsed) continue;
      // the alg's turns against the cube's, in runs of turns about one axis: within a run the order doesn't matter
      // (the halves of a slice, U' D or D U') and a half turn can go either way round (U2 done as U' U')
      const { len, want } = turnsOfAlg(alg, parsed, o2);
      for (let i = 0; i <= lead && i + len <= names.length; i++) {
        const have = runs(names.slice(i, i + len));
        let ok = len > 0 && have.length === want.length; for (let k = 0; ok && k < want.length; k++) ok = have[k] === want[k];
        for (let k = i + len; ok && k < names.length; k++) ok = isU(k);
        if (!ok) continue;
        const moves = [], at = (k) => times[Math.min(times.length - 1, k)];
        let prev = i ? at(0) - 90 : at(0) - 90;
        const auf = (a, b) => { const q = turnsOf(a, b); if (b > a && q) { moves.push({ face: 'U', amount: q, t0: Math.max(prev, at(a) - 90), t1: at(b - 1), n: b - a }); prev = at(b - 1); } else if (b > a) prev = at(b - 1); };
        auf(0, i);
        if (ry) moves.push({ face: 'y', amount: ya, t0: prev, t1: Math.max(prev, at(i) - 90), n: 0 });
        let k = i, oc = o2;
        for (const m of parsed) {
          const r = reported([m], oc), n = r.turns.length; oc = r.end;
          if (!n) { moves.push({ face: m.face, amount: m.amount, t0: prev, t1: Math.max(prev, at(k) - 90), n: 0 }); continue; }
          moves.push({ face: m.face, amount: m.amount, t0: Math.max(prev, at(k) - 90), t1: at(k + n - 1), n }); prev = at(k + n - 1); k += n;
        }
        auf(k, names.length);
        return { moves, end: oc, alg, turned: ry };
      }
    }
  }
  return null;
}
