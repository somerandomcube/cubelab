// How an attempt went, as one of FSRS's four grades. Again: too many turns, or it needed a hint.
// Hard: slow to recognise or a long pause on the way. Easy: fast and clean. Good: everything else.

import { countMoves } from './algs.js';

export const GRADES = ['', 'Again', 'Hard', 'Good', 'Easy'];
export const SPARE = 4, AWAY = 30000; // turns over the alg's length that are still fine; longer than this and you weren't looking
const FIXED = { rec: 5000, gap: 1500, easyRec: 2000, easyMove: 230 }, ENOUGH = 5;

/** turns: [{ m, t }], ready: when the case was on the cube */
export function measure(turns, ready) {
  const rec = turns.length ? turns[0].t - ready : null, exec = turns.length ? turns[turns.length - 1].t - turns[0].t : 0; let gap = 0;
  for (let i = 1; i < turns.length; i++) gap = Math.max(gap, turns[i].t - turns[i - 1].t);
  return { rec: rec !== null && rec <= AWAY ? Math.max(0, Math.round(rec)) : null, exec: Math.round(exec), gap: Math.round(gap), moves: countMoves(turns) };
}
const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
/** your usual times: half from this case, half from all of them. null until this case has five clean solves */
export function usual(reviews, id) {
  const clean = reviews.filter((r) => r.g > 1 && !r.h && r.r != null && r.n), mine = clean.filter((r) => r.c === id).slice(-12); if (mine.length < ENOUGH) return null;
  const all = clean.slice(-120), of = (f) => (median(mine.map(f)) + median(all.map(f))) / 2;
  return { rec: of((r) => r.r), move: of((r) => r.e / r.n), gap: of((r) => r.p) };
}
/** x = measure(), alg = turns of the alg it was, base = usual() → { g, why } */
export function grade(x, { alg, failed = false, hint = false, base = null }) {
  if (failed) return { g: 1, why: 'not solved' }; if (hint) return { g: 1, why: 'needed a hint' };
  if (alg && x.moves > alg + SPARE) return { g: 1, why: `${x.moves - alg} turns too many` };
  const rec = x.rec ?? 0, move = x.exec / Math.max(1, x.moves);
  const slow = base ? rec > base.rec * 1.6 && rec > base.rec + 800 : rec > FIXED.rec, stop = base ? x.gap > Math.max(1000, base.gap * 2.2) : x.gap > FIXED.gap;
  if (slow) return { g: 2, why: 'slow to recognise' }; if (stop) return { g: 2, why: 'a long pause' };
  const quick = x.rec !== null && (base ? rec < base.rec * 0.85 && move < base.move * 0.95 : rec < FIXED.easyRec && move < FIXED.easyMove);
  return quick && (!alg || x.moves <= alg) ? { g: 4, why: 'fast and clean' } : { g: 3, why: '' };
}
