import { test, assert, eq, rng } from './harness.js';
import * as C from '../cube/cube.js';
import { toNotation } from '../track/frames.js';

const seq = (str, times) => C.parseAlg(str).map((m, i) => ({ ...m, t: times ? times[i] : i * 400, t0: (times ? times[i] : i * 400) - 60 }));
const fmt = (ms) => ms.map((m) => C.formatMove(m.face, m.amount)).join(' ');

test('notation: committed y stays; turns after it keep their names', () => {
  eq(fmt(toNotation(seq("R y R"))), "R y R");
});

test('notation: a peek (x\' then x within the hold) disappears and the turn inside is renamed', () => {
  const out = toNotation(seq("R x' U x R", [0, 1000, 1080, 1180, 1500]));
  eq(fmt(out), "R B R");
});

test('notation: y … y within the hold becomes one y2', () => {
  const out = toNotation(seq("R y y U", [0, 1000, 1100, 1500]));
  eq(fmt(out), "R y2 U");
});

test('notation: random physical sequences keep the exact cube state', () => {
  const r = rng(9);
  const pool = ['U', 'R', 'F', 'D', 'L', 'B', 'M', 'r', 'u', 'x', 'y', 'z'];
  for (let k = 0; k < 300; k++) {
    let t = 0;
    const ms = Array.from({ length: 30 }, () => {
      t += r() < 0.3 ? 50 + r() * 100 : 150 + r() * 400;
      const f = pool[(r() * pool.length) | 0];
      return { ...C.parseMove(f + ['', "'", '2'][(r() * 3) | 0]), t, t0: t - 40 };
    });
    const out = toNotation(ms);
    const a = C.applyAlg(C.solved(), ms), b = C.applyAlg(C.solved(), out);
    assert(C.equal(a, b), fmt(ms) + '  →  ' + fmt(out));
  }
});
