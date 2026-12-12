// Observer options added for the one-face problem of the 12 Dec 2026 recordings: the one-face rotation
// gate (rotNeedFaces) and the colour relabel (relabel). Both are off by default.
import { test, assert, eq } from './harness.js';
import * as C from '../cube/cube.js';
import { Observer } from '../track/observer.js';
import { axisAngle, I3 } from '../track/orient.js';

const CAM = { Rwc: I3 };
const argmax = (P, j) => { let b = 0; for (let c = 1; c < 6; c++) if (P[j * 6 + c] > P[j * 6 + b]) b = c; return b; };

/** A front-end frame: pose R (body → camera = world here), reads on the given body slots with colours. */
function frame(R, colours) {
  const reads = new Array(54).fill(null);
  for (const [k, c] of colours) { const p = new Array(6).fill(0.01); p[c] = 0.95; reads[k] = { p, w: 0.9 }; }
  return { ok: true, R, reads, events: [], quality: null, nCorr: 20 };
}
// one face (body U) in view, as solved: white
const oneFace = (colour = 0) => Array.from({ length: 9 }, (_, i) => [i, colour]);
// two faces (body U and F) in view, as solved
const twoFaces = () => [...oneFace(0), ...Array.from({ length: 9 }, (_, i) => [18 + i, 2])];

/** The cube turned slowly by 90° about x (a real-looking rotation), then held; returns the rotations seen. */
function slowTurn(obs, colours) {
  let rot = 0, t = 0;
  for (const deg of [0, 0, 0, 15, 30, 45, 60, 75, 90, 90, 90, 90, 90, 90, 90, 90]) {
    const o = obs.toObs(frame(axisAngle([1, 0, 0], deg), colours), t);
    if (o.rotated) rot++;
    t += 40;
  }
  return rot;
}

test('observer: a slow 90° turn seen with one face is a rotation by default, not with rotNeedFaces 2', () => {
  eq(slowTurn(new Observer(CAM, {}), oneFace()), 1);
  const gated = new Observer(CAM, { rotNeedFaces: 2 });
  eq(slowTurn(gated, oneFace()), 0);
  assert(gated.stats.unreliableTurned > 0, 'the unreliable turned frames are counted');
  // with two faces in view the gate lets the rotation through
  eq(slowTurn(new Observer(CAM, { rotNeedFaces: 2 }), twoFaces()), 1);
});

test('observer: colour relabel puts a lone face where its centre colour says, without a rotation', () => {
  // the pose says the visible face is U, but its stickers (centre included) are green: by the
  // decoder's state (solved, green = F) it is the F face, mislabelled
  const s = C.solved();
  const run = (relabel) => {
    const obs = new Observer(CAM, relabel ? { relabel } : {});
    let o = null;
    for (const t of [0, 300, 600, 640]) o = obs.toObs(frame(I3, oneFace(2)), t, { state: s });
    return { o, obs };
  };
  const off = run(null);
  eq(argmax(off.o.P, 4), 2, 'off: the green centre is read at world U');
  eq(off.obs.stats.relabels, 0);
  const on = run({});
  assert(!on.o.rotated, 'a relabel is not a rotation');
  assert(on.obs.stats.relabels >= 1, 'relabelled');
  eq(argmax(on.o.P, 22), 2, 'on: the green centre is read at world F');
  eq(on.o.w[4], 0, 'nothing is read at world U any more');
  // before afterMs nothing changes (the decoder's orientation hasn't settled)
  const early = new Observer(CAM, { relabel: { afterMs: 10000 } });
  for (const t of [0, 300, 600]) early.toObs(frame(I3, oneFace(2)), t, { state: s });
  eq(early.stats.relabels, 0);
  // two faces in view: the pose decides, no relabel
  const two = new Observer(CAM, { relabel: {} });
  const bad = [...oneFace(2), ...Array.from({ length: 9 }, (_, i) => [18 + i, 3])];
  for (const t of [0, 300, 600, 640]) two.toObs(frame(I3, bad), t, { state: s });
  eq(two.stats.relabels, 0);
});
