import { test, eq, assert } from './harness.js';
import * as C from '../cube/cube.js';
import { ScrambleGuide } from '../app/guide.js';

const SCR = "R U2 F' L D2 B R'";
const run = (g, alg, rot = '') => {
  const moves = C.parseAlg(alg);
  let s = C.solved();
  for (const m of moves) s = C.apply(s, m.face, m.amount);
  return g.update(C.applyAlg(s, rot), moves);   // then the whole cube is held rotated
};

test('guide: progress follows the scramble prefix, any grip', () => {
  const g = new ScrambleGuide(SCR);
  eq(run(g, 'R').k, 1);
  eq(run(g, 'R U2').k, 2);
  const r = run(g, "R U2 F'", 'y');          // holding the cube rotated changes nothing
  eq([r.k, r.off, r.next], [3, false, 'L']);
  assert(r.holdHint, 'rotated grip should get the "white top, green front" hint');
});

test('guide: half of a double turn is progress, not a mistake', () => {
  const g = new ScrambleGuide(SCR);
  const r = run(g, 'R U');
  eq([r.k, r.half, r.off], [1, true, false]);
  eq(run(g, 'R U U').k, 2);
});

test('guide: a wrong turn is undone by inverting what was actually done', () => {
  const g = new ScrambleGuide(SCR);
  run(g, 'R U2');
  const r = run(g, "R U2 F L'");
  eq([r.off, r.k, r.correction], [true, 2, "L F'"]);
  eq(run(g, "R U2 F L' L F'").k, 2);            // after the correction: back on track
});

test('guide: done only at the full scramble, and overshooting is caught', () => {
  const g = new ScrambleGuide(SCR);
  eq(run(g, SCR).done, true);
  const r = run(g, SCR + ' U');
  eq([r.done, r.off, r.correction], [false, true, "U'"]);
});

test('guide: corrections cancel flicker and merge repeats', () => {
  const g = new ScrambleGuide(SCR);
  run(g, 'R U2');
  const r = run(g, "R U2 B D D' D D' D");
  eq(r.correction, "D' B'");
  eq(run(g, "R U2 L L").correction, 'L2');
});
