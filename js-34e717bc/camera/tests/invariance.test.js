// Frame-rate / frame-hole invariance of the decoder, the time base, and the multi-move bridge.
import { test, assert, eq, near, rng } from './harness.js';
import * as C from '../cube/cube.js';
import { BeamDecoder, logTable } from '../decode/beam.js';
import { bridgeSearch } from '../decode/bridge.js';
import { REF_DT, hazard, emaAlpha, frameDt, Hold } from '../track/timebase.js';

test('timebase: per-frame probabilities and smoothing are per second of camera time', () => {
  near(hazard(0.04, REF_DT), 0.04, 1e-12);
  // three 60 fps frames = one 20 fps frame
  near(hazard(0.04, 3 * REF_DT), 1 - 0.96 ** 3, 1e-12);
  near(1 - hazard(0.04, 50), (1 - hazard(0.04, 25)) ** 2, 1e-12);
  // EMA: two half-steps = one full step
  near(1 - emaAlpha(100, 400), (1 - emaAlpha(50, 400)) ** 2, 1e-12);
  eq(frameDt(1000, null), 33);
  eq(frameDt(1000, 999.5), 4);
  eq(frameDt(5000, 1000), 1500);
});

test('timebase: Hold needs both the time and the frames', () => {
  const h = new Hold(120, 2);
  assert(!h.push(true, 0), 'first frame never holds');
  assert(!h.push(true, 60), '60 ms is not 120 ms');
  assert(h.push(true, 130), '130 ms over 3 frames holds');
  h.reset();
  assert(!h.push(true, 0), 'reset starts over');
  assert(!h.push(false, 200), 'off resets');
  assert(!h.push(true, 400), 'a single frame after a gap never holds');
});

// Clean observation of a state from a fixed camera (U, R, F visible), as the observer builds it.
function frameOf(s, { wrong = [], seed = 1 } = {}) {
  const r = rng(seed);
  const P = new Float32Array(54 * 6), w = new Float32Array(54);
  for (let j = 0; j < 27; j++) {
    const c = wrong.includes(j) ? (s[j] + 1 + Math.floor(r() * 5)) % 6 : s[j];
    P.fill(0.01, j * 6, j * 6 + 6); P[j * 6 + c] = 0.95; w[j] = 0.55;
  }
  return logTable(P, w);
}

test('bridge: a whole trigger between two frames is found from the frame alone, even at a low evidence weight', () => {
  const end = C.applyAlg(C.solved(), "R U R' U'");
  const { L, vis } = frameOf(end);
  // scale 0.15 = what the decoder uses on real phone video; ranking must not depend on it
  const res = bridgeSearch(C.solved(), { L, vis }, { depth: 4, scale: 0.15 });
  const top = res[0];
  eq(top.moves.map((m) => C.formatMove(m.face, m.amount)).join(' '), "R U R' U'");
  near(top.gain, 0.15 * top.dll + top.lp, 1e-9);
  assert(res.every((x, i) => i === 0 || x.rank <= res[i - 1].rank), 'ranked best first');
});

// Noisy observation stream of a solve (misreads persisting runLen frames), at any frame interval,
// optionally with a hole (no frames at all) from holeFrom to holeTo ms.
function stream(alg, { dt = REF_DT, startRate = 0.05, runLenMs = 83, seed = 5, gapMs = 500, holeFrom = null, holeTo = null, dup = 1 }) {
  const r = rng(seed);
  const moves = C.parseAlg(alg);
  const AX = { R: 0, L: 0, U: 1, D: 1, F: 2, B: 2 };
  const out = [], bad = new Map();
  let s = C.solved(), k = 0;
  const T = 2000 + moves.length * gapMs + 2000;
  for (let t = 0; t < T; t += dt) {
    let ev = null;
    while (k < moves.length && 2000 + k * gapMs <= t) { s = C.apply(s, moves[k].face, moves[k].amount); ev = AX[moves[k].face]; k++; }
    if (holeFrom !== null && t >= holeFrom && t < holeTo) continue;
    const P = new Float32Array(54 * 6), w = new Float32Array(54);
    for (let j = 0; j < 27; j++) {
      if (bad.has(j) && t >= bad.get(j).until) bad.delete(j);
      if (!bad.has(j) && r() < startRate * dt / REF_DT) bad.set(j, { c: (s[j] + 1 + Math.floor(r() * 5)) % 6, until: t + runLenMs });
      const c = bad.has(j) ? bad.get(j).c : s[j];
      P.fill(0.01, j * 6, j * 6 + 6); P[j * 6 + c] = 0.95; w[j] = 0.55;
    }
    const { L, vis } = logTable(P, w);
    const axisP = ev === null ? null : [0.08, 0.08, 0.08]; if (axisP) axisP[ev] = 0.84;
    const pEvent = ev === null ? hazard(0.01, dt) : 0.3;
    for (let d = 0; d < dup; d++) out.push({ t: t + d * dt / dup, dt: dt / dup, L, vis, pEvent: d ? hazard(0.01, dt / dup) : pEvent, axisP: d ? null : axisP, rotP: 0.002, t0: null, pDouble: 0 });
  }
  return out;
}

const decode = (obs, opts = {}) => {
  const dec = new BeamDecoder({ start: C.solved(), beam: 200, adapt: true, ...opts });
  for (const o of obs) dec.step(o);
  return BeamDecoder.path(dec.best().hist).map((n) => C.formatMove(n.face, n.amount)).join(' ');
};

for (const [name, dt, dup] of [['20 fps', 50, 1], ['30 fps', 1000 / 30, 1], ['60 fps', REF_DT, 1], ['120 fps (each frame read twice)', REF_DT, 2]]) {
  test(`frame rate: the same noisy solve decodes exactly at ${name}`, () => {
    const alg = "R U R' U' F R F' U2 R' D R D'";
    eq(decode(stream(alg, { dt, dup })), alg);
  });
}

test('frame hole: a 1.2 s hole over a whole trigger is bridged (noisy reads, low evidence weight)', () => {
  const alg = "F R U R' U' F'";
  // moves at 2000, 2500, … ms: R U R' U' at 2500–4000; the hole swallows all four
  const obs = stream(alg, { dt: 50, gapMs: 500, holeFrom: 2300, holeTo: 4200 });
  eq(decode(obs), alg);
  // and it is the bridge that does it: one move per hypothesis per frame can't cross the hole
  const without = decode(obs, { bridge: false });
  assert(without !== alg, `without the bridge it should fail, got ${without}`);
});
