// What the 3×3 Sprint remembers, in this browser (cubelab.sprint3.v1): per day the focus, the length, the
// cross and F2L runs and the algs to do. Solves are normal timer solves in your 3×3 session with
// s3: { day, block }, so the timer, Stats and the csTimer export have them too.

import { store, addSolve, createSession, uid, effMs, avgMs } from '../state.js';

const KEY = 'cubelab.sprint3.v1';
const blank = () => ({ v: 1, len: 'normal', goal: 0, pair: false, insp: { cold: true, focus: false }, days: {} });
function load() { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && v.v === 1) return { ...blank(), ...v }; } catch { /* fresh */ } return blank(); }
export const S = load();
export function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage off */ } document.dispatchEvent(new CustomEvent('sprint3-changed')); }
addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { Object.assign(S, load()); document.dispatchEvent(new CustomEvent('sprint3-changed')); } });

/** days turn over at 04:00 */
export const dayKey = (ts = Date.now()) => { const d = new Date(ts - 4 * 3600e3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const dayBefore = (k, n = 1) => { const [y, m, d] = k.split('-').map(Number), t = new Date(y, m - 1, d - n, 12); return dayKey(t.getTime()); };
export const dayName = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); };
export function day(k) { const d = (S.days[k] ||= {}); d.cross ||= []; d.flow ||= []; d.skip ||= {}; return d; }

// ---------------------------------------------------------------- solves
const plain = (s) => s.event === '333' && !s.sub;
/** the session your solves go into: the one open in the timer, or the 3×3 one you used last */
export function mainSession() {
  const at = store.sessions[store.current]; if (at && plain(at) && at.solves.length) return store.current;
  const ids = store.order.filter((id) => plain(store.sessions[id])).sort((a, b) => (store.sessions[b].solves.at(-1)?.ts || 0) - (store.sessions[a].solves.at(-1)?.ts || 0));
  return ids[0] || createSession('3×3', '333');
}
/** your last recorded solves, like on the Stats page */
export const recorded = (n = 100) => store.order.map((id) => store.sessions[id]).filter((s) => s.event === '333' && (!s.sub || s.sub === 'daily')).flatMap((s) => s.solves).filter((x) => x.bt && x.pen !== 'dnf' && x.ms > 0).sort((a, b) => a.ts - b.ts).slice(-n);
/** today's solves for a block, with the session they're in */
export const solvesOn = (k, block) => store.order.flatMap((sid) => store.sessions[sid].solves.filter((x) => x.s3 && x.s3.day === k && x.s3.block === block).map((x) => ({ ...x, sid }))).sort((a, b) => a.ts - b.ts);
export function logSolve(x, k, block) { const solve = { id: uid(), ts: Date.now(), ...x, s3: { day: k, block } }; addSolve(solve, mainSession()); return solve; }

/** [{ k, ao5 }] for every day with a whole cold average, oldest first (a DNF average is null) */
export function coldAverages() {
  const by = new Map(); for (const s of Object.values(store.sessions)) for (const x of s.solves) if (x.s3 && x.s3.block === 'cold') { if (!by.has(x.s3.day)) by.set(x.s3.day, []); by.get(x.s3.day).push(x); }
  return [...by].filter(([, l]) => l.length >= 5).map(([k, l]) => { const v = avgMs(l.sort((a, b) => a.ts - b.ts).slice(0, 5).map(effMs), 5); return { k, ao5: Number.isFinite(v) ? v : null }; }).sort((a, b) => (a.k < b.k ? -1 : 1));
}

// ---------------------------------------------------------------- progress
export const count = (k, id) => { const d = day(k); return id === 'cross' || id === 'flow' ? d[id].length : id === 'algs' ? (d.algs || []).reduce((a, p) => a + p.got, 0) : solvesOn(k, id).length; };
export const isDone = (k, b) => count(k, b.id) >= b.n;
/** 'done' | 'skipped' | 'part' | 'open' */
export const stateOf = (k, b) => (isDone(k, b) ? 'done' : day(k).skip[b.id] ? 'skipped' : count(k, b.id) ? 'part' : 'open');
/** for the menu and the row of days */
export function note(k, list) { const s = { done: list.filter((b) => /done|skipped/.test(stateOf(k, b))).length, total: list.length, any: list.some((b) => count(k, b.id) > 0) }, d = day(k); if (JSON.stringify(d.summary) !== JSON.stringify(s)) { d.summary = s; save(); } }

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
/** means of the cross and F2L runs of the days before k (the last `days` with any) */
export function before(k, id, f, days = 7) { const ks = Object.keys(S.days).filter((d) => d < k && (S.days[d][id] || []).length).sort().slice(-days); return mean(ks.flatMap((d) => S.days[d][id].map(f)).filter((v) => v !== null && v !== undefined)); }
