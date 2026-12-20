import { test, assert, eq, near, rng } from './harness.js';
import * as C from '../cube/cube.js';
import { BeamDecoder, logTable, scaleForMisread, ADAPT_DEFAULT, hashState } from '../decode/beam.js';

test('decode: evidence weight follows the misread rate (clean → 1, noisy → 0.15, linear between)', () => {
  eq(scaleForMisread(0), 1);
  eq(scaleForMisread(0.03), 1);
  eq(scaleForMisread(0.2), 0.15);
  near(scaleForMisread(0.065), (1 + 0.15) / 2, 1e-9);
  eq(scaleForMisread(null), ADAPT_DEFAULT.init);
});

test('decode: logTable scale multiplies every entry', () => {
  const P = new Float32Array(54 * 6).fill(1 / 6), w = new Float32Array(54);
  for (let j = 0; j < 9; j++) { w[j] = 0.55; P.fill(0.01, j * 6, j * 6 + 6); P[j * 6 + (j % 6)] = 0.95; }
  const a = logTable(P, w), b = logTable(P, w, 0.15);
  eq(Array.from(a.vis), Array.from(b.vis));
  for (let k = 0; k < 54 * 6; k++) near(b.L[k], 0.15 * a.L[k], 1e-6);
});

// Observation stream for a known solve seen from a fixed camera (U, R, F faces visible), with
// misreads that persist for `runLen` frames, like real video.
function stream(alg, { startRate, runLen = 5, seed = 3, gap = 30 }) {
  const r = rng(seed);
  const moves = C.parseAlg(alg);
  const vis = []; for (let j = 0; j < 27; j++) vis.push(j);         // U, R, F (Kociemba order)
  const AX = { R: 0, L: 0, U: 1, D: 1, F: 2, B: 2 };
  const out = []; const bad = new Map();
  let s = C.solved(), wrong = 0, total = 0;
  const T = 120 + moves.length * gap + 120;
  for (let f = 0; f < T; f++) {
    const k = (f - 120) / gap;
    let ev = null;
    if (f >= 120 && Number.isInteger(k) && k < moves.length) { s = C.apply(s, moves[k].face, moves[k].amount); ev = AX[moves[k].face]; }
    const P = new Float32Array(54 * 6), w = new Float32Array(54);
    for (const j of vis) {
      if (bad.has(j)) { const b = bad.get(j); b.left--; if (b.left <= 0) bad.delete(j); }
      else if (r() < startRate) bad.set(j, { c: (s[j] + 1 + Math.floor(r() * 5)) % 6, left: runLen });
      const c = bad.has(j) ? bad.get(j).c : s[j];
      wrong += c !== s[j]; total++;
      P.fill(0.01, j * 6, j * 6 + 6); P[j * 6 + c] = 0.95; w[j] = 0.55;
    }
    const { L, vis: v } = logTable(P, w);
    const axisP = ev === null ? null : [0.08, 0.08, 0.08]; if (axisP) axisP[ev] = 0.84;
    out.push({ t: f * 16.7, L, vis: v, pEvent: ev === null ? 0.01 : 0.3, axisP, rotP: 0.04, t0: null, pDouble: 0 });
  }
  return { obs: out, rate: wrong / total, end: s };
}

for (const [name, startRate] of [['clean', 0], ['noisy (~20% misread, 5-frame runs)', 0.05]]) {
  test(`decode: adaptive weight on a ${name} stream measures the rate and decodes the solve exactly`, () => {
    const alg = "R U R' U' F R F' U2 R' D R D'";
    const { obs, rate } = stream(alg, { startRate });
    const dec = new BeamDecoder({ start: C.solved(), beam: 200, adapt: true });
    for (const o of obs) dec.step(o);
    const mr = dec.misread();
    near(mr.eps, rate, 0.04, 'estimated misread rate');
    eq(mr.scale, startRate === 0 ? 1 : 0.15);
    const path = BeamDecoder.path(dec.best().hist).map((n) => C.formatMove(n.face, n.amount)).join(' ');
    eq(path, alg);
    assert(rate === 0 || rate > 0.12, `test stream should be noisy, got ${rate}`);
  });
}

// The fast step (incremental keys, one score per distinct state) must give exactly what the plain
// reference step gives: same hypotheses, same scores, same order, same paths — with the plan prior,
// the multi-move bridge and an offline-style rank function.
function sameBeams(a, b, label) {
  eq(a.hyps.length, b.hyps.length, label + ' beam size');
  for (let i = 0; i < a.hyps.length; i++) {
    const x = a.hyps[i], y = b.hyps[i];
    if (x.key !== y.key || x.score !== y.score || x.start !== y.start) throw new Error(`${label}: hypothesis ${i} differs (${x.score} vs ${y.score})`);
    const px = BeamDecoder.path(x.hist).map((n) => C.formatMove(n.face, n.amount) + '@' + n.t).join(' ');
    const py = BeamDecoder.path(y.hist).map((n) => C.formatMove(n.face, n.amount) + '@' + n.t).join(' ');
    if (px !== py) throw new Error(`${label}: path ${i} differs: ${px} | ${py}`);
  }
}
test('decode: fast step = reference step (noisy stream, plan prior, bridge, rank)', () => {
  const alg = "R U R' U' F R F' U2 R' D R D' L' B2";
  for (const variant of ['plain', 'plan', 'rank', 'holes']) {
    let { obs } = stream(alg, { startRate: 0.05, seed: 11 });
    if (variant === 'holes') obs = obs.filter((o, i) => i % 23 > 15 || i < 120);   // frame holes: the bridge has work
    const mk = () => new BeamDecoder({ start: C.allOrientations ? C.solved() : C.solved(), beam: 120, adapt: true });
    const a = mk(), b = mk();
    if (variant === 'plan') {
      const keys = new Set(); let s = C.solved();
      for (const m of C.parseAlg(alg)) { s = C.apply(s, m.face, m.amount); keys.add(hashState(s)); }
      a.setPlan(keys); b.setPlan(keys);
    }
    const rank = variant === 'rank' ? (h) => h.score + ((h.key % 7) - 3) * 0.5 : null;
    for (const o of obs) { a.step(o, rank); b._stepRef(o, rank); }
    sameBeams(a, b, variant);
  }
});
