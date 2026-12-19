// A finished smart-cube solve → steps, splits, recognition and execution times, and a reconstruction.
// The raw turns are kept with the solve in a compact string; everything else is worked out on demand.

import * as C from '../camera/cube/cube.js';
import { detectSteps, crossSolved } from '../camera/recon/steps.js';
import { toLLFrame, loadCaseTables, llKeys } from '../camera/recon/cases.js';
import { humanMoves, joinHalves, writeHuman, reported } from './human.js';
import { ORI, nearestOri } from './quat.js';

// "R120u95…": letter (lower case = anticlockwise) + ms since the previous turn
export const packTurns = (turns) => { let p = 0; return turns.map((x) => { const t = Math.max(p, Math.round(x.t)), d = t - p; p = t; return (x.m.length > 1 ? x.m[0].toLowerCase() : x.m[0]) + d; }).join(''); };
export function unpackTurns(s) {
  let t = 0;
  return [...String(s || '').matchAll(/([URFDLBurfdlb])(\d+)/g)].map(([, f, d]) => { t += +d; const up = f.toUpperCase(); return { m: up + (f === up ? '' : "'"), t }; });
}
// how the cube was held: "orientation@turn index" at every change (from the gyro)
export function packHold(turns) {
  const out = []; let cur = -1;
  turns.forEach((x, i) => { if (!x.q) return; const { i: o, deg } = nearestOri(x.q); if (o !== cur && deg < 40) { cur = o; out.push(`${o}@${i}`); } });
  return out.join(',');
}
export function unpackHold(s, turns) {
  const marks = String(s || '').split(',').filter(Boolean).map((x) => x.split('@').map(Number));
  let k = -1;
  return turns.map((x, i) => { while (k + 1 < marks.length && marks[k + 1][1] <= i) k++; return k >= 0 ? { ...x, q: ORI[marks[k][0]].q } : x; });
}

/** The scrambled state with centres home: rotations and wide turns in the scramble are allowed. */
export const scrambledState = (scramble) => C.normalizeOrientation(C.applyAlg(C.solved(), scramble));
export const stateAfterTurns = (state, turns) => turns.reduce((s, x) => C.apply(s, x.m[0], x.m.length > 1 ? -1 : 1), state);

function findCross(state, turns) {
  let s = state;
  const look = (cols) => { s = state; for (let k = 0; k <= turns.length; k++) { for (const c of cols) if (crossSolved(toLLFrame(s, c))) return c; if (k < turns.length) s = C.apply(s, turns[k].m[0], turns[k].m.length > 1 ? -1 : 1); } return null; };
  // ignore a "cross" that's gone again by the time the cube is solved step by step: white/yellow first
  return look([0, 3]) ?? look([1, 2, 4, 5]);
}

/**
 * @param scramble  text, or pass `state`
 * @param turns     [{ m, t, q? }], t in ms from the start of the solve
 * @returns { steps: [{ label, kind, moves, time, recog, exec, stm, tps }], text, stm, tps, exec, pause, solved }
 */
export async function analyseSolve({ scramble, state = null, turns, ms }) {
  const start = state || scrambledState(scramble);
  const cross = findCross(start, turns);
  const h = humanMoves(turns, { cross });
  const held = C.applyAlg(start, ORI[h.start].alg);
  const tables = await loadCaseTables();
  const raw = detectSteps(held, h.moves, { tables, crossColours: cross === null ? [0, 3] : [cross], solveStart: 0 });
  const steps = raw.filter((s) => s.kind !== 'auf' || s.moves.length).map((s) => {
    const list = joinHalves(s.moves), n = list.filter((m) => !C.isRotation(m.face)).length, exec = Math.round(s.stats.time - s.stats.recog);
    return { label: s.label, kind: s.kind || null, moves: writeHuman(list), n, time: Math.round(s.stats.time), recog: Math.round(s.stats.recog), exec, tps: exec > 0 ? n / (exec / 1000) : 0, list };
  });
  const stm = steps.reduce((a, s) => a + s.n, 0);
  const total = ms ?? (turns.length ? turns[turns.length - 1].t : 0);
  const pause = steps.reduce((a, s) => a + s.recog, 0);
  const end = stateAfterTurns(start, turns);
  const hold = ORI[h.start].alg;
  return {
    steps, hold, stm, total, pause, exec: total - pause, tps: total ? stm / (total / 1000) : 0, solved: C.isSolved(end), cross,
    alg: [hold && `${hold} // inspection`, ...steps.filter((s) => s.moves).map((s) => `${s.moves} // ${s.label}`)].filter(Boolean).join('\n'),
  };
}

/** four numbers per solve for averages: cross, F2L, OLL, PLL (with its AUF), in ms; null if it isn't CFOP */
export function splitsOf(a) {
  const out = { cross: 0, f2l: 0, oll: 0, pll: 0, pause: a.pause };
  let seen = false;
  for (const s of a.steps) {
    if (s.kind === 'cross') { out.cross += s.time; seen = true; } else if (s.kind === 'f2l') out.f2l += s.time;
    else if (s.kind === 'oll') out.oll += s.time; else if (['pll', 'auf', 'zbll', '1lll', 'll'].includes(s.kind)) out.pll += s.time;
    else return null;
  }
  return seen ? out : null;
}
export { llKeys, reported, loadCaseTables };

const cache = new Map();
/** analysis of a saved solve (solve.bt = { m: packed turns, h: packed hold }), worked out once */
export function analysisOf(solve) {
  if (!solve || !solve.bt) return Promise.resolve(null);
  const key = solve.id + '|' + solve.bt.m.length;
  if (!cache.has(key)) cache.set(key, analyseSolve({ scramble: solve.scr, turns: turnsOf(solve), ms: solve.ms }).catch((e) => { console.warn(e); return null; }));
  return cache.get(key);
}
export const turnsOf = (solve) => unpackHold(solve.bt.h, unpackTurns(solve.bt.m));
