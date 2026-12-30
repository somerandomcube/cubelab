// What the Hands page keeps (cubelab.hands.v1) and the numbers it makes of it.
//   goes[trick][hand] = [[when, turns a second × 100, clean 0 | 1], …]    every go, the last KEEP per hand
//   tests = [{ t, r: { trick: { R: [tps…], L: [tps…], sR, sL, gR: [ms per turn of the trick…], gL } } }]    finished comparisons
//   pace[trick] = the speed the left hand is asked for in training

import { TRICKS, TEST, trickById, fingersOf, FINGERS } from './tricks.js';

const KEY = 'cubelab.hands.v1', KEEP = 80, TESTS = 100;
const blank = () => ({ v: 1, goes: {}, tests: [], pace: {}, trained: [] });
export const H = (() => { try { return { ...blank(), ...(JSON.parse(localStorage.getItem(KEY) || '{}') || {}) }; } catch { return blank(); } })();
export function save() { try { localStorage.setItem(KEY, JSON.stringify(H)); } catch { /* storage off or full */ } }
addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) try { Object.assign(H, JSON.parse(e.newValue)); document.dispatchEvent(new Event('hands-changed')); } catch { /* keep ours */ } });

export const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const DAY = 864e5;

export function addGo(id, hand, { tps = 0, ok = true }) { const g = ((H.goes[id] ||= {})[hand] ||= []); g.push([Date.now(), Math.round(tps * 100), ok ? 1 : 0]); if (g.length > KEEP) g.splice(0, g.length - KEEP); }
const goesOf = (id, hand) => (H.goes[id] || {})[hand] || [];
/** what a hand usually does on a trick: the median of its last 10 clean goes, or null */
export const usual = (id, hand) => { const g = goesOf(id, hand).filter((x) => x[2]).slice(-10); return g.length >= 3 ? median(g.map((x) => x[1] / 100)) : null; };
/** share of the last 20 goes that went wrong */
export const slips = (id, hand) => { const g = goesOf(id, hand).slice(-20); return g.length ? g.filter((x) => !x[2]).length / g.length : null; };

/** the middle time of each turn of the trick over a few goes (the first turn of a go has none) */
export function perTurn(gaps, unit) { const by = Array.from({ length: unit }, () => []); for (const g of gaps) g.forEach((ms, i) => { if (ms !== null) by[i % unit].push(ms); }); return by.map((x) => (x.length ? Math.round(median(x)) : null)); }

/**
 * One finished comparison → { rows: [{ id, R, L, ratio, sR, sL }], ratio, range, R, L }
 * ratio: the left hand's speed as a part of the right hand's, the same weight for every trick (a mean of logarithms);
 * range: how far it could be off, from how much the goes of one hand on one trick differ (about 19 times in 20)
 */
export function judge(test) {
  const rows = [], spread = [];
  for (const [id, x] of Object.entries(test.r)) {
    if (!trickById(id) || !x.R.length || !x.L.length) continue; const R = median(x.R), L = median(x.L);
    rows.push({ id, R, L, ratio: L / R, sR: x.sR, sL: x.sL, nR: x.R.length, nL: x.L.length });
    for (const g of [x.R, x.L]) if (g.length > 1) { const l = g.map(Math.log), m = mean(l); spread.push(l.reduce((a, v) => a + (v - m) ** 2, 0) / (l.length - 1)); }
  }
  if (!rows.length) return null;
  const goes = mean(rows.flatMap((r) => [r.nR, r.nL])), se = 1.25 * Math.sqrt(((mean(spread) || 0) * 2) / goes / rows.length), g = (k) => Math.exp(mean(rows.map((r) => Math.log(r[k])))); // 1.25: a median moves more than a mean
  const ratio = g('ratio'); return { rows, ratio, range: ratio * 2 * se, sure: Math.abs(Math.log(ratio)) > 2 * se, R: g('R'), L: g('L'), sR: rows.reduce((a, r) => a + r.sR, 0), sL: rows.reduce((a, r) => a + r.sL, 0) };
}

/** per finger: the left one against the right one at the same place in the mirrored trick → [{ id, name, R, L (turns a second), ratio, n }] */
export function fingers(test) {
  const by = {};
  for (const [id, x] of Object.entries(test.r)) {
    const trick = trickById(id); if (!trick || !x.gR || !x.gL) continue;
    fingersOf(trick).forEach((who, i) => { const a = x.gR[i], b = x.gL[i]; if (!who || !a || !b) return; const [f, hand] = who; (by[f] ||= []).push(hand === 'R' ? [a, b] : [b, a]); }); // [right hand's ms, left hand's ms]
  }
  return FINGERS.filter(([f]) => by[f]).map(([f, name]) => { const g = (k) => Math.exp(mean(by[f].map((p) => Math.log(p[k])))), r = g(0), l = g(1); return { id: f, name, R: 1000 / r, L: 1000 / l, ratio: r / l, n: by[f].length }; });
}

export const lastTest = () => H.tests[H.tests.length - 1] || null;
export function addTest(r) { H.tests.push({ t: Date.now(), r }); if (H.tests.length > TESTS) H.tests.shift(); for (const x of H.tests.slice(0, -10)) for (const y of Object.values(x.r)) { delete y.gR; delete y.gL; } for (const id of Object.keys(r)) delete H.pace[id]; save(); }

/** right and left on a trick, best known: from the last comparison, or from practice since */
export function speeds(id) { const t = lastTest(), x = t && t.r[id]; return { R: x && x.R.length ? median(x.R) : usual(id, 'R'), L: usual(id, 'L') ?? (x && x.L.length ? median(x.L) : null) }; }

// ---------------------------------------------------------------- training
const today = (t) => new Date(t - 4 * 3600e3).toDateString(); // days turn over at 04:00, as everywhere here
/** the tricks where the left hand is furthest behind; one that was trained today already counts half */
export function toTrain(n = 4) {
  const done = new Set(H.trained.filter((x) => today(x[0]) === today(Date.now())).map((x) => x[1]));
  return TRICKS.map((x) => { const { R, L } = speeds(x.id), gap = R && L ? Math.log(R / L) : null; return { x, gap: gap === null ? null : gap * (done.has(x.id) ? 0.5 : 1) }; }).filter((y) => y.gap !== null).sort((a, b) => b.gap - a.gap).slice(0, n).map((y) => y.x);
}
/** the speed asked for: where the left hand is now, and then up and down with what it does */
export const paceOf = (id) => H.pace[id] || speeds(id).L || null;
/** a clean go at the pace: a little faster; two in a row that went wrong: slower. Never far from what the hand did last */
export function nextPace(pace, go, wrong) { return go.ok ? (go.tps >= pace ? Math.min(pace * 1.03, go.tps * 1.03) : pace * 0.99) : wrong >= 2 ? pace * 0.96 : pace; }
export function setPace(id, pace) { H.pace[id] = Math.round(pace * 100) / 100; }
export function trained(id) { H.trained.push([Date.now(), id]); if (H.trained.length > 400) H.trained.shift(); save(); }
/** days with training since the last comparison */
export const daysSinceTest = () => { const t = lastTest(); return t ? new Set(H.trained.filter((x) => x[0] > t.t).map((x) => today(x[0]))).size : 0; };
export { TEST };
