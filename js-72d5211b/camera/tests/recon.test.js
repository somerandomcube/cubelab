import { test, assert, eq, near, rng } from './harness.js';
import * as C from '../cube/cube.js';
import { mergeQuarterTurns, writeMove, countSTM, countETM, tps, stepStats } from '../recon/moves.js';
import { RotationFilter, rotationMatrix, axisAngle, mul, ORIENTATIONS, rotationBetween, I3 } from '../track/orient.js';
import { canonical, scoreMoves } from '../eval/score.js';

const ev = (face, amount, t0, t1) => ({ face, amount, t0, t1, conf: 1 });

test('moves: R R in one motion → R2; R R\' kept; slow R ... R kept apart', () => {
  const w = mergeQuarterTurns([ev('R', 1, 0, 60), ev('R', 1, 70, 130), ev('U', 1, 140, 200), ev('U', -1, 210, 270),
    ev('F', -1, 300, 360), ev('F', -1, 900, 960), ev('r', -1, 1000, 1060), ev('r', -1, 1060, 1120)]);
  eq(w.map((m) => writeMove(m)), ['R2', 'U', "U'", "F'", "F'", 'r2']);
  eq(w[0].raw, [0, 1]);
  eq(writeMove(w[5], { primeHalf: true }), "r2'");
  eq(writeMove(w[5], { wideStyle: 'w' }), 'Rw2');
});

test('moves: STM / ETM / TPS', () => {
  const ms = C.parseAlg("x2 y R U R' U' r U2 M' y").map((m, i) => ({ ...m, t0: i * 100, t1: i * 100 + 80 }));
  eq(countSTM(ms), 7);
  eq(countETM(ms), 10);
  near(tps(54, 9840), 5.488, 0.001);
  const st = stepStats(ms.slice(2, 6), 0);
  eq(st.recog, 200); eq(st.stm, 4); near(st.time, 580, 1e-9);
});

test('orient: rotation matrices compose like the cube engine', () => {
  // 'x' takes the F face (+z) to U (+y)
  const R = rotationMatrix('x');
  eq([R[1] * 0 + R[0] * 0 + R[2] * 1, R[4] * 0 + R[3] * 0 + R[5] * 1, R[8]].map(Math.round), [0, 1, 0]);
  eq(ORIENTATIONS.length, 24);
  for (const o of ORIENTATIONS) eq(rotationBetween(I3, o.R), o.alg, 'spelling round trip');
  // engine agrees: rotating by alg then checking where the F centre went
  for (const o of ORIENTATIONS) {
    const s = C.applyAlg(C.solved(), o.alg);
    // the centre now at position U came from direction R^T·(+y)
    const R2 = o.R, from = [R2[3], R2[4], R2[5]].map(Math.round); // row 1 = Rᵀ·(+y)
    const face = { '0,1,0': 0, '1,0,0': 1, '0,0,1': 2, '0,-1,0': 3, '-1,0,0': 4, '0,0,-1': 5 }[from.join()];
    eq(s[4], face, `U centre after ${o.alg}`);
  }
});

function feedRotation(f, from, axis, deg, t0, dur, hold, step = 1000 / 60) {
  let ev = [];
  for (let t = t0; t <= t0 + dur + hold; t += step) {
    const a = Math.min(1, (t - t0) / dur) * deg;
    const e = f.push(t, mul(axisAngle(axis, a), from));
    if (e) ev.push(e);
  }
  return ev;
}

test('orient: y rotation commits once; back-slot peek and regrip wobble never do', () => {
  let f = new RotationFilter();
  let e = feedRotation(f, I3, [0, 1, 0], -90, 0, 150, 400);
  eq(e.map((x) => x.alg), ['y']);
  assert(e[0].t0 < 50 && e[0].t1 > 100, 'rotation timing');
  // peek: tilt 45° about x and come back within 300 ms
  f = new RotationFilter();
  let out = [];
  for (let t = 0; t < 600; t += 1000 / 60) {
    const a = t < 300 ? -45 * Math.sin((Math.PI * t) / 300) : 0;
    const r = f.push(t, axisAngle([1, 0, 0], a));
    if (r) out.push(r);
  }
  eq(out, [], 'peek must not commit');
  // regrip wobble ±20° for a second
  f = new RotationFilter(); out = [];
  for (let t = 0; t < 1000; t += 1000 / 60) { const r = f.push(t, axisAngle([0, 1, 0], 20 * Math.sin(t / 50))); if (r) out.push(r); }
  eq(out, [], 'wobble must not commit');
  // x2 done as one motion
  f = new RotationFilter();
  e = feedRotation(f, I3, [1, 0, 0], -180, 0, 250, 400);
  eq(e.map((x) => x.alg), ['x2']);
});

test('score: canonical fixed-frame turns reproduce the cube state (all move types)', () => {
  const r = rng(5);
  const pool = ['U', 'R', 'F', 'D', 'L', 'B', 'M', 'E', 'S', 'r', 'l', 'u', 'd', 'f', 'b', 'x', 'y', 'z'];
  for (let k = 0; k < 400; k++) {
    const alg = Array.from({ length: 25 }, () => pool[(r() * pool.length) | 0] + ['', "'", '2'][(r() * 3) | 0]).join(' ');
    const can = canonical(alg).map(([f, q]) => C.formatMove(f, q)).join(' ');
    assert(C.equal(C.normalizeOrientation(C.applyAlg(C.solved(), alg)), C.applyAlg(C.solved(), can)), alg);
  }
});

test('score: notation-equivalent reconstructions score as exact', () => {
  eq(scoreMoves("z2 y D2 L D' F D2 R", "x2 y' U2 R U' F U2 L").exact, false); // different frames
  assert(scoreMoves("R U R' U'", "R U R' U'").exact);
  assert(scoreMoves("r U R'", "L x U R'").exact, 'r == L x');
  assert(scoreMoves("R L R'", 'L').exact, 'commuting');
  assert(scoreMoves("U2", "U U").exact, 'U U');
  const s = scoreMoves("R U R' U2", "R U R' U'");
  eq(s.dist, 1);
});
