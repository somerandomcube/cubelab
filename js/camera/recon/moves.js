// Turning the raw timestamped quarter-turn log into written WCA moves, plus STM/ETM/TPS.
//
// Raw event: { face, amount, t0, t1, conf, inferred }
//   face   — engine move name in YOUR frame at that moment (U R F D L B M E S r l u d f b x y z)
//   amount — signed quarter turns as observed (normally ±1; ±2 if a half turn was seen as one)
//   t0/t1  — start/end of the motion in ms (timer clock); conf ∈ [0,1]; inferred = filled gap

import { formatMove, isRotation } from '../cube/cube.js';

export const DEFAULTS = {
  mergeGapMs: 90,     // a second quarter turn starting within this of the first ending = one R2
  wideStyle: 'lower', // 'lower' → r, 'w' → Rw
  primeHalf: false,   // write R2' for counter-clockwise half turns (default: plain R2)
};

/**
 * Merge consecutive same-layer, same-direction quarter turns done in one motion into half
 * turns (R R → R2). Opposite directions (R R') are kept: they really happened.
 * Returns written moves: { face, amount, t0, t1, conf, inferred, raw: [indices] }.
 */
export function mergeQuarterTurns(events, opts = {}) {
  const { mergeGapMs } = { ...DEFAULTS, ...opts };
  const out = [];
  events.forEach((e, i) => {
    const prev = out[out.length - 1];
    const sameDir = prev && prev.face === e.face && Math.sign(prev.amount) === Math.sign(e.amount);
    if (sameDir && Math.abs(prev.amount) === 1 && Math.abs(e.amount) === 1 && e.t0 - prev.t1 <= mergeGapMs) {
      prev.amount *= 2;
      prev.t1 = e.t1;
      prev.conf = prev.conf === null || e.conf === null ? (prev.conf ?? e.conf) : Math.min(prev.conf, e.conf);
      prev.inferred = prev.inferred || e.inferred;
      prev.raw.push(i);
    } else {
      out.push({ face: e.face, amount: e.amount, t0: e.t0, t1: e.t1, conf: e.conf === undefined ? 1 : e.conf,
        inferred: !!e.inferred, raw: [i] });
    }
  });
  return out;
}

export function writeMove(m, opts = {}) {
  const { wideStyle, primeHalf } = { ...DEFAULTS, ...opts };
  const amt = !primeHalf && Math.abs(m.amount) === 2 ? 2 : m.amount;
  return formatMove(m.face, amt, wideStyle);
}

export const isTurn = (m) => !isRotation(m.face);

/** STM: face, slice and wide moves = 1, rotations = 0.  ETM: every written move = 1. */
export function countSTM(moves) { return moves.filter(isTurn).length; }
export function countETM(moves) { return moves.length; }

export function tps(count, ms) { return ms > 0 ? count / (ms / 1000) : 0; }

/**
 * Per-step stats. `moves` are the written moves of the step (with t0/t1), `prevEnd` is when
 * the previous step's last move ended (or the solve start).
 */
export function stepStats(moves, prevEnd, stepEnd) {
  if (!moves.length) return { time: 0, recog: 0, exec: 0, stm: 0, etm: 0, tpsStm: 0, tpsEtm: 0 };
  const first = moves[0].t0, last = moves[moves.length - 1].t1;
  const end = stepEnd ?? last;
  const time = end - prevEnd, recog = Math.max(0, first - prevEnd), exec = end - first;
  const stm = countSTM(moves), etm = countETM(moves);
  return { time, recog, exec, stm, etm, tpsStm: tps(stm, time), tpsEtm: tps(etm, time) };
}
