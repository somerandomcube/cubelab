// Turning a decoded attempt into the reconstruction you read: moves in your frame (rotations
// kept), inspection vs solve split at the timer start, quarter turns done in one motion merged,
// CFOP steps from the cube *state* (recon/steps.js), stats and the text format from the brief.

import * as C from '../cube/cube.js';
import { toNotation } from '../track/frames.js';
import { mergeQuarterTurns, writeMove, countSTM, countETM } from '../recon/moves.js';
import { detectSteps, formatReconstruction } from '../recon/steps.js';
import { loadCaseTables } from '../recon/cases.js';

let tablesP = null;
export const caseTables = () => (tablesP ||= loadCaseTables());

/** Only what the decoder needs (the observer's extra per-frame arrays stay behind). */
export const slimObs = (o) => ({ t: o.t, dt: o.dt, dtScale: o.dtScale, hold: o.hold, L: o.L, vis: o.vis, pEvent: o.pEvent, axisP: o.axisP, rotP: o.rotP, t0: o.t0, pDouble: o.pDouble });

/**
 * @param path      decoder path in the physical frame from tracking start [{face, amount, t, t0}]
 * @param startIdx  which grip the attempt started in (index into C.ROTATIONS)
 * @param start     state at tracking start (the scrambled state, WCA orientation)
 * @param scramble  the scramble text (for the header)
 * @param startT / stopT  timer start and stop, same clock as the path's times
 */
export async function buildReconstruction({ path, startIdx, start, scramble, startT, stopT, holdMs = 220, evidence = null }) {
  const notation = toNotation(path, { holdMs });
  const at = (m) => m.t0 ?? m.t;
  const keep = notation.filter((m) => m.t <= stopT + 150);
  // per-move evidence (nats) by time: toNotation keeps each turn's frame time; a merged half turn
  // takes the weaker of its two quarters
  const evAt = new Map();
  if (evidence) path.forEach((n, i) => { const e = evidence[i]; if (e !== null && e !== undefined) evAt.set(n.t, Math.min(evAt.get(n.t) ?? Infinity, e)); });
  const ev = (ms) => ms.map((m) => ({ face: m.face, amount: m.amount, t0: at(m) - startT, t1: m.t - startT, conf: evAt.has(m.t) ? evAt.get(m.t) : null }));
  const insp = mergeQuarterTurns(ev(keep.filter((m) => at(m) < startT)));
  const solve = mergeQuarterTurns(ev(keep.filter((m) => at(m) >= startT)));
  // the state in your grip at the solve start: the scrambled cube as you held it, after inspection
  let s = C.applyAlg(start, C.ROTATIONS[startIdx].alg);
  for (const m of insp) s = C.apply(s, m.face, m.amount);
  const steps = detectSteps(s, solve, { tables: await caseTables(), solveStart: 0 });
  let e = s; for (const m of solve) e = C.apply(e, m.face, m.amount);
  const solveMs = stopT - startT;
  // how you picked the cube up relative to the scramble's orientation, written as the first
  // inspection rotation (as a person would: "x2 y // inspection") so the text/alg replay correctly
  const grip = C.parseAlg(C.ROTATIONS[startIdx].alg).map((m) => ({ face: m.face, amount: m.amount }));
  const inspAll = [...grip, ...insp];
  const conf = (m) => (m.conf === null || m.conf === undefined || !evidence ? null : +m.conf.toFixed(1));
  return {
    text: formatReconstruction({ scramble: scramble || '(no scramble)', inspection: inspAll, steps, solveMs }),
    steps: steps.map((st) => ({ label: st.label, moves: st.moves.map((m) => writeMove(m)).join(' '), kind: st.kind || null,
      time: Math.round(st.stats.time), recog: Math.round(st.stats.recog), stm: st.stats.stm, tps: +st.stats.tpsStm.toFixed(2) })),
    inspection: inspAll.map((m) => writeMove(m)).join(' '),
    solution: solve.map((m) => writeMove(m)).join(' '),
    // alg text for players / alg.cubing.net: inspection, then one line per step with its label
    alg: [inspAll.length ? `${inspAll.map((m) => writeMove(m)).join(' ')} // inspection` : '',
      ...steps.filter((st) => st.moves.length).map((st) => `${st.moves.map((m) => writeMove(m)).join(' ')} // ${st.label}`)].filter(Boolean).join('\n'),
    stm: countSTM(solve), etm: countETM(solve), solveMs, startIdx,
    // every move with its time (ms from the timer start; inspection < 0) and step, for replay
    // (the start grip is not in the timeline: replay applies it as startIdx). c = evidence in nats
    timeline: [...insp.map((m) => ({ m: writeMove(m), t0: Math.round(m.t0), t1: Math.round(m.t1), step: 'inspection', c: conf(m) })),
      ...steps.flatMap((st) => st.moves.map((m) => ({ m: writeMove(m), t0: Math.round(m.t0), t1: Math.round(m.t1), step: st.label, c: conf(m) })))],
    stateSolved: C.sameUpToRotation(e, C.solved()) !== null,
  };
}

/** Moves that differ between two written move strings (edit distance on tokens). */
export function movesDiffer(a, b) {
  const x = a ? a.split(' ') : [], y = b ? b.split(' ') : [];
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...new Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return d[x.length][y.length];
}

/** Runs the refinement in a worker. onProgress(text). Resolves with the worker's result. */
let worker = null, nextId = 1;
export function refineInWorker({ obs, start, scale, beam = 600, live = null }, onProgress = () => {}) {
  if (!worker) worker = new Worker(new URL('../decode/offline.worker.js', import.meta.url), { type: 'module' });
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onMsg = (e) => {
      if (e.data.id !== id) return;
      if (e.data.progress) onProgress(e.data.progress);
      else {
        worker.removeEventListener('message', onMsg);
        if (e.data.error) reject(new Error(e.data.error)); else resolve(e.data);
      }
    };
    worker.addEventListener('message', onMsg);
    worker.postMessage({ id, obs: obs.map(slimObs), start: Array.from(start), beam, scale, live });
  });
}
