import { test, eq, assert, rng } from './harness.js';
import * as C from '../cube/cube.js';
import { logTable, allOrientations } from '../decode/beam.js';
import { refineSolve, liveEndsSolved, solvedAt, turnedEarly } from '../decode/refine.js';
import { meet, reversed } from '../decode/meet.js';
import { BeamDecoder } from '../decode/beam.js';
import { slimObs } from '../app/reconstruct.js';
import { buildReconstruction } from '../app/reconstruct.js';
import { buildSolve } from './solves.js';

// clean observations of a cube seen from one side (U, R, F slots), one move every `gap` frames
function stream(start, alg, { gap = 24, tail = 90 } = {}) {
  const moves = C.parseAlg(alg);
  const AX = { R: 0, L: 0, U: 1, D: 1, F: 2, B: 2 };
  const out = []; let s = start.slice();
  const T = 60 + moves.length * gap + tail;
  for (let f = 0; f < T; f++) {
    const k = (f - 60) / gap;
    let ev = null;
    if (f >= 60 && Number.isInteger(k) && k < moves.length) { s = C.apply(s, moves[k].face, moves[k].amount); ev = AX[moves[k].face]; }
    const P = new Float32Array(54 * 6), w = new Float32Array(54);
    for (let j = 0; j < 27; j++) { P.fill(0.01, j * 6, j * 6 + 6); P[j * 6 + s[j]] = 0.95; w[j] = 0.55; }
    const { L, vis } = logTable(P, w);
    const axisP = ev === null ? null : [0.08, 0.08, 0.08]; if (axisP) axisP[ev] = 0.84;
    out.push({ t: f * 16.7, L, vis, pEvent: ev === null ? 0.01 : 0.3, axisP, rotP: 0.04, t0: null, pDouble: 0 });
  }
  return out;
}
const txt = (path) => path.map((n) => C.formatMove(n.face, n.amount)).join(' ');
const scrambledFor = (alg) => C.applyAlg(C.solved(), C.invertAlg(C.parseAlg(alg)).map((m) => C.formatMove(m.face, m.amount)).join(' '));

test('refine: a solve that ends solved comes back exactly, start grip found', () => {
  const alg = "R U R' U' F R F' U2 R U' R'";
  const start = C.applyAlg(C.solved(), C.invertAlg(C.parseAlg(alg)).map((m) => C.formatMove(m.face, m.amount)).join(' '));
  const r = refineSolve(stream(start, alg), start, { beam: 200 });
  eq([r.endSolved, txt(r.path), C.ROTATIONS[r.startIdx].alg], [true, alg, '']);
});

test('refine: an unsolved ending is NOT forced to "solved" (no invented last move)', () => {
  const full = "R U R' U' F R F' U2 R U' R'";
  const start = C.applyAlg(C.solved(), C.invertAlg(C.parseAlg(full)).map((m) => C.formatMove(m.face, m.amount)).join(' '));
  const short = "R U R' U' F R F' U2 R U'";            // stopped one move early: a DNF
  const r = refineSolve(stream(start, short), start, { beam: 200 });
  eq([r.endSolved, txt(r.path)], [false, short]);
});

test('refine: what was read live is kept when it ends solved, and only then', () => {
  const alg = "R U R' U' F R F' U2 R U' R'";
  const start = C.applyAlg(C.solved(), C.invertAlg(C.parseAlg(alg)).map((m) => C.formatMove(m.face, m.amount)).join(' '));
  const read = (a, startIdx = 0) => ({ startIdx, path: C.parseAlg(a).map((m, i) => ({ face: m.face, amount: m.amount, t: 100 * i + 90, t0: 100 * i })) });
  const same = allOrientations(start).findIndex((s) => s.join() === start.join());
  // the observations say something else (the solve with one move missing): a live reading that ends solved wins from them
  const obs = stream(start, "R U R' U' F R F' U2 R U'");
  const kept = refineSolve(obs, start, { beam: 200, live: read(alg, same) });
  eq([kept.keptLive, kept.endSolved, txt(kept.path), kept.startIdx, kept.evidence.length, kept.path[1].t0], [true, true, alg, same, 11, 100]);
  // a turn missing, the wrong grip, no turns at all, nothing: decoded again
  const good = stream(start, alg);
  for (const live of [read("R U R' U' F R F' U2 R U'", same), read(alg, (same + 1) % 24), read('y', same), read('', same), null]) {
    const r = refineSolve(good, start, { beam: 100, live, steps: [{ meet: true, beam: 100, adapt: { lo: 0.4 } }, { meet: false }] });   // (small lists: what is tested is which reading is taken)
    eq([!!r.keptLive, r.endSolved, txt(r.path)], [false, true, alg]);
  }
  assert(!liveEndsSolved(read('y'), C.solved()), 'turning the whole solved cube is not a solve');
  assert(!liveEndsSolved(read("U U'"), C.solved()), 'nor a turn there and back on a solved cube');
  // a scramble of three turns: read live, and decoded again
  const few = "R U F'", s3 = scrambledFor(few), i3 = allOrientations(s3).findIndex((x) => x.join() === s3.join());
  assert(liveEndsSolved(read(few, i3), s3), 'a short solve counts');
  const r3 = refineSolve(stream(s3, few), s3, { beam: 200 }); eq([r3.endSolved, txt(r3.path)], [true, few]);
});

const ALG = "R U R' U' F R F' U2 R U' R' D L F2 B' U";
const pathFor = (alg, gap = 24) => C.parseAlg(alg).map((m, i) => ({ face: m.face, amount: m.amount, t: (60 + i * gap) * 16.7, t0: null }));

test('refine: turns read while the solved cube is put down are left out; a last layer really turned too far is not', () => {
  const start = scrambledFor(ALG), startIdx = allOrientations(start).findIndex((s) => s.join() === start.join()), live = { startIdx, path: pathFor(ALG + " y U") }, n = pathFor(ALG).length;
  eq(solvedAt(live, start), n + 1, 'without the pictures: up to the last moment it was solved');
  // nothing seen after the solved moment
  const hidden = stream(start, ALG).map((o, i) => (i < 60 + n * 24 - 20 ? o : { ...o, L: new Float32Array(54 * 6), vis: new Int16Array(0), pEvent: 0.05 }));
  const r = refineSolve(hidden, start, { beam: 100, live });
  eq([r.keptLive, r.endSolved, txt(r.path)], [true, true, ALG + ' y']);
  // the same turns, and the cube is seen with them in it
  eq(solvedAt({ startIdx, path: pathFor(ALG + " U") }, start, stream(start, ALG + " U"), 1), 0);
});

test('refine: two turns behind a hand: the readings from both ends meet', () => {
  const start = scrambledFor(ALG), obs = stream(start, ALG);
  const bad = obs.map((o, i) => (i < 226 || i > 262 ? o : { ...o, L: new Float32Array(54 * 6), vis: new Int16Array(0), pEvent: 0.05, axisP: null }));
  const m = meet(bad, allOrientations(start), allOrientations(C.solved()), { beam: 200 });
  assert(m, 'they meet');
  eq(txt(m.path), ALG);
  const back = reversed(reversed(obs)); eq([back.length, back[0].t, back[100].vis.length], [obs.length, 0, obs[100].vis.length]);
});

test('inspection: only the whole cube turns, whatever the colours say; the page hands that on to the pass after the solve', () => {
  const start = scrambledFor(ALG), obs = stream(start, "y U R", { tail: 30 }).map((o) => ({ ...o, hold: true, rotP: 0.3 })), dec = new BeamDecoder({ start: allOrientations(start), beam: 100 });
  for (const o of obs) dec.step(o);
  assert(dec.hyps.length === 24, 'only the 24 grips: ' + dec.hyps.length);
  assert(BeamDecoder.path(dec.best().hist).every((n) => C.isRotation(n.face)), 'no face turn');
  const s = slimObs({ ...obs[0], dt: 33, dtScale: 2, P: 1 }); eq([s.hold, s.dt, s.dtScale, s.P], [true, 33, 2, undefined]);
});

test('inspection: a first turn made before the start is noticed, a quick first turn after it is not', () => {
  for (const [startAt, early] of [[60 + 40, true], [60 - 4, false]]) {   // the first turn is made at picture 60
    const start = scrambledFor(ALG), obs = stream(start, ALG).map((o, i) => (i < startAt ? { ...o, hold: true } : o)), startT = startAt * 16.7 - 1, dec = new BeamDecoder({ start: allOrientations(start), beam: 200 });
    for (const o of obs) dec.step(o);
    const way = { path: BeamDecoder.path(dec.best().hist), startIdx: dec.best().start };
    if (!early) eq(txt(way.path), ALG);   // (made early, it is read as a whole-cube turn and the rest of it after the start)
    eq([solvedAt(way, start) > 0, turnedEarly(obs, way, start, startT)], [true, early]);
  }
});

test('reconstruction: a CFOP solve (real algs, y rotations) → cross, F2L 1-4, OLL, PLL, AUF; moves round-trip', async () => {
  const r = rng(41);
  for (let k = 0; k < 6; k++) {
    const { solution, scramble, expect } = await buildSolve(r, 'cfop');
    let t = 1000;
    const path = C.parseAlg(solution).map((m) => { t += C.isRotation(m.face) ? 400 : 120; return { face: m.face, amount: m.amount, t, t0: t - 80 }; });
    const rec = await buildReconstruction({ path, startIdx: 0, start: C.applyAlg(C.solved(), scramble), scramble, startT: 900, stopT: t + 50 });
    const kinds = rec.steps.map((s) => s.kind);
    if (rec.steps[0].label.startsWith('x')) continue;   // accidental xcross
    eq(kinds, ['cross', 'f2l', 'f2l', 'f2l', 'f2l', 'oll', 'pll', 'auf'], solution);
    assert(rec.steps[5].label.startsWith(`OLL ${expect.oll}`), rec.steps[5].label);
    eq(rec.steps[6].label, `PLL ${expect.pll}`);
    assert(rec.stateSolved, 'ends solved');
    eq(rec.solution.replace(/\s+/g, ' '), C.parseAlg(solution).map((m) => C.formatMove(m.face, m.amount)).join(' ').replace(/\bU U\b/g, 'U2'), 'moves round-trip');
    assert(rec.text.startsWith('Scramble: ') && rec.text.includes('// PLL'), rec.text);
  }
});

test('replay: timeline from the reconstruction (or the live track), and the move shown at a time', async () => {
  const { replayTimeline, moveAt } = await import('../app/replay.js');
  const refined = { camera: { recon: { startIdx: 3, timeline: [{ m: 'y', t0: -500, t1: -300, step: 'inspection' }, { m: 'R', t0: 100, t1: 180, step: 'cross' }, { m: 'U', t0: 300, t1: 380, step: 'cross' }] } } };
  const a = replayTimeline(refined);
  eq([a.refined, a.startIdx, a.moves.length], [true, 3, 3]);
  eq([moveAt(a.moves, -600), moveAt(a.moves, -300), moveAt(a.moves, 200), moveAt(a.moves, 10000)], [-1, 0, 1, 2]);
  const live = { camera: { startIdx: 1, inspection: [{ m: 'x', t: -400, t1: -200 }], live: [{ m: 'F', t: 50, t1: 120 }] } };
  const b = replayTimeline(live);
  eq([b.refined, b.startIdx, b.moves.map((x) => x.m).join(' '), b.moves[1].t0], [false, 1, 'x F', 50]);
});

test('evidence: moves the camera sees are clear; a move it cannot see is "inferred"', async () => {
  const { moveEvidence, level } = await import('../decode/confidence.js');
  // only the F face is visible: R and U change it (and wide/slice alternatives would look
  // different), the final B turn never touches F
  const alg = 'R U B';
  const start = C.solved();
  const moves = C.parseAlg(alg);
  const obs = []; let s = start.slice(); const path = [];
  for (let f = 0; f < 200; f++) {
    const k = (f - 20) / 30;
    if (f >= 20 && Number.isInteger(k) && k < moves.length) { s = C.apply(s, moves[k].face, moves[k].amount); path.push({ face: moves[k].face, amount: moves[k].amount, t: f * 16.7 }); }
    const P = new Float32Array(54 * 6), w = new Float32Array(54);
    for (let j = 18; j < 27; j++) { P.fill(0.01, j * 6, j * 6 + 6); P[j * 6 + s[j]] = 0.95; w[j] = 0.55; }
    obs.push({ t: f * 16.7, ...logTable(P, w) });
  }
  const ev = moveEvidence(obs, path, start);
  eq(ev.map(level), ['high', 'high', 'inferred'], JSON.stringify(ev));
});

test('editor: checks against the scramble, keeps video times, marks your moves, re-runs steps, keeps the original', async () => {
  const { checkEdit, applyEdit, splitAlg } = await import('../app/editor.js');
  const { solution, scramble } = await buildSolve(rng(43), 'cfop');
  let t = 0;
  const path = C.parseAlg(solution).map((m) => { t += C.isRotation(m.face) ? 400 : 120; return { face: m.face, amount: m.amount, t, t0: t - 80 }; });
  const rec = await buildReconstruction({ path, startIdx: 0, start: C.applyAlg(C.solved(), scramble), scramble, startT: 0, stopT: t + 50,
    evidence: path.map(() => 9) });
  const solve = { scr: scramble, ms: t + 50, camera: { recon: rec } };
  eq(checkEdit(scramble, rec.alg).ok, true);
  const broken = rec.alg.replace(/\bR\b/, 'L');
  const bad = checkEdit(scramble, broken);
  eq(bad.ok, false); assert(bad.off > 0, 'stickers off');
  eq((await applyEdit(solve, broken)).ok, false);
  // an equivalent edit: the first R2 written as R R
  const edited = rec.alg.replace(/\bR2\b/, 'R R');
  assert(edited !== rec.alg, 'test solve should contain an R2');
  const r = await applyEdit(solve, edited);
  eq(r.ok, true);
  eq(r.recon.steps.map((s) => s.kind), rec.steps.map((s) => s.kind));
  eq(r.recon.editedMoves, 2);
  const kept = r.recon.timeline.filter((x) => !x.edited);
  assert(kept.every((x) => rec.timeline.some((o) => o.m === x.m && o.t1 === x.t1)), 'kept moves keep their times');
  assert(r.recon.timeline.filter((x) => x.edited).every((x) => x.c === null && x.t1 > 0), 'your moves: timed, no camera confidence');
  eq(splitAlg('x2 y // inspection\nR U // cross').insp.length, 2);
});
