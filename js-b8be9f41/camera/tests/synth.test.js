import { test, assert, eq, rng } from './harness.js';
import * as C from '../cube/cube.js';
import { Scenario, timeSequence, algSoup, loadAlgs, turnInBody } from '../synth/scenario.js';
import { rotationMatrix, I3 } from '../track/orient.js';

test('synth: body-frame turn conversion matches the engine', () => {
  const r = rng(2);
  const faces = ['U', 'R', 'F', 'D', 'L', 'B', 'M', 'E', 'S', 'r', 'l', 'u', 'd', 'f', 'b'];
  const rots = ['', 'x', 'y', 'z', "x'", 'y2', 'x y', "z y'", 'x2 z'];
  for (let k = 0; k < 300; k++) {
    const rot = rots[(r() * rots.length) | 0];
    const O = rot ? rotationMatrix(rot) : I3;
    const face = faces[(r() * faces.length) | 0], amount = [1, -1, 2][(r() * 3) | 0];
    const b = turnInBody(face, amount, O);
    // body move applied to the body state, then the rotation, == rotation then solver move
    const start = C.applyAlg(C.solved(), "R U2 F' L D B2 M' x");
    const viaBody = C.applyAlg(C.apply(start, b.name, b.amount), rot);
    const viaUser = C.apply(C.applyAlg(start, rot), face, amount);
    assert(C.equal(viaBody, viaUser), `${rot} ${face}${amount}`);
  }
});

test('synth: scenario truth at the end == start + whole sequence', async () => {
  const algs = await loadAlgs();
  for (let seed = 1; seed <= 20; seed++) {
    const r = rng(seed);
    const { tokens } = algSoup(r, algs);
    const { events, end } = timeSequence(r, tokens, { tps: 6 + (seed % 8) });
    const start = C.applyAlg(C.solved(), "D2 F' R U L2 B");
    const sc = new Scenario(r, { startState: start, events, end });
    const expect = C.applyAlg(start, tokens);
    assert(C.equal(sc.truthState(end + 1), expect), 'seed ' + seed);
    // midway truth: after event k
    const k = (events.length / 2) | 0;
    const mid = C.applyAlg(start, tokens.slice(0, k + 1));
    assert(C.equal(sc.truthState(events[k].t1 + 0.01), mid), 'mid seed ' + seed);
  }
});

test('synth: overall TPS matches the target', async () => {
  const algs = await loadAlgs();
  for (const tps of [5, 8, 12]) {
    const r = rng(tps);
    const { tokens } = algSoup(r, algs);
    const { events } = timeSequence(r, tokens, { tps, t0: 0 });
    const turns = events.filter((e) => !'xyz'.includes(e.face)).length;
    const dur = (events[events.length - 1].t1 - events[0].t0) / 1000;
    const got = turns / dur;
    assert(Math.abs(got - tps) / tps < 0.25, `tps ${tps} got ${got.toFixed(2)}`);
  }
});

test('synth: camera-snapped slot labels are one rigid rotation (centres → centres) even when tilted', async () => {
  const { cameraSlots, viewBasis, randomScene } = await import('../synth/datagen.js');
  const { axisAngle, mul } = await import('../track/orient.js');
  const r = rng(41);
  for (let k = 0; k < 300; k++) {
    const sc = randomScene(r);
    if (k % 3 === 0) sc.R = mul(axisAngle([1, 0, 0], 20 + r() * 24), sc.R); // tilted past the old bug's limit
    const m = cameraSlots({ cube: { R: sc.R }, turn: null }, viewBasis(sc.cam));
    eq(new Set(m.slot).size, 54, 'bijection');
    for (const c of [4, 13, 22, 31, 40, 49]) assert([4, 13, 22, 31, 40, 49].includes(m.slot[c]), `centre ${c} → ${m.slot[c]}`);
    // adjacency is preserved: the facelet next to a centre stays next to that centre's image
    for (const [a, b] of [[4, 1], [22, 25], [13, 14]]) {
      const d = C.POS[m.slot[a]].map((v, i) => v - C.POS[m.slot[b]][i]);
      eq(Math.round(Math.hypot(...d)), 2, 'adjacency');
    }
  }
});
