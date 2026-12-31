// The numbers the 3×3 Sprint shows after each go, read from the cube's turns.

import { toLLFrame, f2lSolved } from '../camera/recon/cases.js';
import { crossSolved, solvedPairs } from '../camera/recon/steps.js';
import * as C from '../camera/cube/cube.js';
import { scrambledState, analyseSolve } from '../smart/recon.js';
import { parts } from '../smart/study.js';
import { canon } from '../algs/data.js';

const sec = (ms) => (ms / 1000).toFixed(2);
// ---------------------------------------------------------------- when is it done?
const frame = (s, pairs) => { for (const c of [0, 3, 1, 2, 4, 5]) { const t = toLLFrame(s, c); if (crossSolved(t) && pairs(t)) return c; } return null; };
/** the colour whose cross is solved (0-5), or null */
export const crossOf = (s) => frame(s, () => true);
export const crossPair = (s) => frame(s, (t) => solvedPairs(t).some(Boolean));
export const f2lOf = (s) => frame(s, f2lSolved);

/** turns as you'd count them: R2 is one, R and L at the same time are two */
export const turnCount = (turns) => canon(turns.map((x) => x.m)).reduce((a, g) => a + g.length / 2, 0);

/** a cross (and a pair) on a scramble: { colour, n, ms, stop, pair? } ; stop = the longest gap between two turns of the cross */
export function readCross(scr, turns) {
  let s = scrambledState(scr); const gap = (a, b) => { let g = 0; for (let i = a + 1; i < b; i++) g = Math.max(g, turns[i].t - turns[i - 1].t); return g; };
  for (let i = 0; i < turns.length; i++) {
    s = C.apply(s, turns[i].m[0], turns[i].m.length > 1 ? -1 : 1); const colour = crossOf(s); if (colour === null) continue;
    const end = turns[turns.length - 1].t, out = { colour, n: turnCount(turns.slice(0, i + 1)), ms: Math.round(turns[i].t - turns[0].t), stop: Math.round(gap(0, i + 1)) };
    if (i < turns.length - 1) out.pair = { find: Math.round(turns[i + 1].t - turns[i].t), ms: Math.round(end - turns[i].t) };
    return out;
  }
  return null;
}

/** Where the turning stopped during F2L. A stop is a gap more than twice as long as your usual one in the same go, so slow and even has none. */
export async function readFlow(scr, turns, ms) {
  const a = await analyseSolve({ scramble: scr, turns, ms }), f = a.steps.filter((s) => s.kind === 'f2l'); if (!f.length) return null;
  const from = Math.max(1, f[0].from), to = f[f.length - 1].to, gaps = []; for (let i = from; i < to; i++) gaps.push(turns[i].t - turns[i - 1].t);
  const real = gaps.filter((g) => g > 30).sort((x, y) => x - y), mid = real.length ? real[Math.floor(real.length / 2)] : 0, limit = Math.max(300, 2 * mid), stops = [];
  for (const s of f) for (let i = Math.max(1, s.from); i < s.to; i++) { const g = turns[i].t - turns[i - 1].t; if (g > limit) stops.push({ ms: Math.round(g), at: `${i === s.from ? 'before' : 'during'} pair ${s.pair.replace('+', ' and ')}` }); }
  return { stops, n: stops.length, lost: Math.round(stops.reduce((x, s) => x + s.ms - mid, 0)), ms: Math.round(turns[to - 1].t - turns[from - 1].t) };
}

// ---------------------------------------------------------------- a whole solve
const GROUPS = [['cross', 'Cross', ['cross']], ['f2l', 'F2L', ['f1', 'f2', 'f3', 'f4']], ['oll', 'OLL', ['oll']], ['pll', 'PLL', ['pll']]];
const sum = (a) => a.reduce((x, y) => x + y, 0);
/** [{ id, name, ms }] of a studied solve (smart/study.js) */
export const groupsOf = (st) => { const p = parts(st); return GROUPS.map(([id, name, ks]) => ({ id, name, ms: sum(ks.map((k) => p[k].recog + p[k].exec)) })); };
/** the same for your usual solve (summary) or a goal (goalSplits): { cross, f2l, oll, pll } */
export const usualGroups = (u) => Object.fromEntries(GROUPS.map(([id, , ks]) => [id, sum(u.rows.filter((r) => ks.includes(r.key)).map((r) => r.time))]));
export const goalGroups = (g) => Object.fromEntries(GROUPS.map(([id, , ks]) => [id, sum(g.parts.filter((p) => ks.includes(p.key)).map((p) => p.want))]));

/** the one number to look at for today's focus: value(st), usual(u), and how to write it; less is better except for speed */
export const METER = {
  look: { head: 'waiting', of: (st) => st.wait, usual: (u) => u.wait, show: (v) => `${sec(v)} s`, line: (v) => `Waiting ${v}` },
  moves: { head: 'turns', of: (st) => st.stm, usual: (u) => u.moves, show: (v) => `${v.toFixed(Number.isInteger(v) ? 0 : 1)}`, line: (v) => `${v} turns` },
  speed: { head: 'tps', of: (st) => st.turnTps, usual: (u) => u.tps, show: (v) => v.toFixed(1), line: (v) => `${v} turns a second, waiting left out`, up: true },
  cases: { head: 'OLL + PLL', of: (st) => sum(groupsOf(st).slice(2).map((g) => g.ms)), usual: (u) => { const g = usualGroups(u); return g.oll + g.pll; }, show: (v) => `${sec(v)} s`, line: (v) => `OLL and PLL ${v}` },
};
