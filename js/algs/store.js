// Progress on every case, in this browser (cubelab.algs.v1): your algs, your times, and when a case is
// due again. A case only counts as known once you've got it right after real breaks: 10 minutes, 8 hours
// and a day. Drilling it ten times in a row doesn't move it on.

const KEY = 'cubelab.algs.v1', KEEP = 40;
export const GAPS = [0, 10 * 60e3, 8 * 3600e3, 24 * 3600e3, 3 * 86400e3, 8 * 86400e3, 21 * 86400e3, 60 * 86400e3];
export const KNOWN = 4; // level reached after the one-day gap
const DEF = { set: 'pll', cross: 'W', mode: 'cube', order: 'smart', auf: true, tab: 'cases', slots: [0, 1, 2, 3], cases: {}, pick: {} };
export const A = (() => { try { return { ...DEF, ...(JSON.parse(localStorage.getItem(KEY) || '{}') || {}) }; } catch { return { ...DEF }; } })();
let timer = 0;
export function save(now = false) { clearTimeout(timer); const w = () => { try { localStorage.setItem(KEY, JSON.stringify(A)); } catch { /* storage off */ } document.dispatchEvent(new CustomEvent('algs-changed')); }; if (now) w(); else timer = setTimeout(w, 150); }
addEventListener('pagehide', () => save(true));
// another tab practised, or brought in progress from another device
addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) try { A.cases = JSON.parse(e.newValue).cases || {}; } catch { /* keep ours */ } });
// your cross colour is shared with the timer when you've set it there
try { const t = JSON.parse(localStorage.getItem('cubelab.timer.opts.v1') || '{}'); if (!localStorage.getItem(KEY) && t.cross) A.cross = t.cross; } catch { /* fine */ }

export const rec = (id) => A.cases[id] || null;
const own = (id) => (A.cases[id] ||= {});
/** all algs for a case: yours first-class, the list's, and which one is the main one */
export function algsOf(cs) { const r = rec(cs.id) || {}; const list = [...cs.algs, ...(r.own || []).map((o) => ({ ...o, own: true, note: '' }))]; return list.filter((a) => !(r.hide || []).includes(a.alg)); }
export function mainAlg(cs, slot = null) { const r = rec(cs.id) || {}, list = algsOf(cs), fit = slot === null ? list : list.filter((a) => (a.slot ?? 0) === slot); const m = slot === null ? r.main : (r.mains || {})[slot]; return fit.find((a) => a.alg === m) || fit[0] || null; }
export function setMain(cs, alg, slot = null) { const r = own(cs.id); if (slot === null) r.main = alg; else (r.mains ||= {})[slot] = alg; save(); }
export function addOwn(cs, alg, slot) { const r = own(cs.id); if (!algsOf(cs).some((a) => a.alg === alg)) (r.own ||= []).push(slot === undefined ? { alg } : { alg, slot }); r.hide = (r.hide || []).filter((x) => x !== alg); if (slot === undefined) r.main = alg; else (r.mains ||= {})[slot] = alg; save(); }
export function dropOwn(cs, alg) { const r = own(cs.id); r.own = (r.own || []).filter((x) => x.alg !== alg); if (r.main === alg) delete r.main; save(); }

// ---------------------------------------------------------------- results
/** one go at a case: { recog, exec, ok, alg, mode, shown } (ms; recog null when it wasn't timed). Goes with the
    alg on screen (shown) don't count as times and don't move the case on. */
export function log(id, { recog = null, exec = null, ok = true, alg = null, mode = 'cube', shown = false }) {
  const r = own(id), now = Date.now(), first = !(r.r && r.r.length), round = (v) => (v === null ? null : Math.round(v));
  (r.r ||= []).push([now, round(recog), round(exec), ok ? 1 : 0, alg, shown && ok ? 's' : mode[0]]); if (r.r.length > KEEP) r.r.splice(0, r.r.length - KEEP);
  const lv = r.lv || 0, due = r.due || 0;
  if (!ok) { r.lv = Math.max(0, lv - 2); r.due = now + 60e3; delete r.mark; } else if (shown) r.seen = (r.seen || 0) + 1;
  else if (first) { r.lv = 2; r.due = now + GAPS[2]; } // right first time, unseen: you know this one already
  else if (now >= due) { r.lv = Math.min(GAPS.length - 1, lv + 1); r.due = now + GAPS[r.lv]; }
  save(); return r;
}
/** show the alg? new cases, until you've done them twice with it on screen */
export const needsAlg = (id) => { const r = rec(id); return !!r && (r.lv || 0) === 0 && !!(r.r && r.r.length) && (r.seen || 0) < 2; };
export function undo(id) { const r = rec(id); if (r && r.r && r.r.length) { r.r.pop(); save(); } }
export const statusOf = (id) => { const r = rec(id); return !r ? 'new' : r.mark === 'known' || (r.lv || 0) >= KNOWN ? 'known' : (r.r && r.r.length) || r.mark ? 'learning' : 'new'; };
/** say it yourself: 'known' | 'learning' | 'new' */
export function mark(id, st) { const r = own(id); if (st === 'new') { delete r.mark; delete r.lv; delete r.due; delete r.r; } else if (st === 'known') { r.mark = 'known'; r.lv = Math.max(r.lv || 0, KNOWN); r.due = Date.now() + GAPS[r.lv]; } else { r.mark = 'learning'; r.lv = Math.min(r.lv || 1, KNOWN - 1); } save(); }
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
/** recent means over the last 12 good goes: { n, miss, recog, exec, total, quiz, best } */
export function times(id) {
  const all = (rec(id) || {}).r || [], good = all.filter((x) => x[3] && x[5] !== 'q' && x[5] !== 's' && x[2] !== null).slice(-12), q = all.filter((x) => x[3] && x[5] === 'q').slice(-12);
  const split = good.filter((x) => x[1] !== null);
  const recog = avg(split.map((x) => x[1])), exec = avg(split.map((x) => x[2])), total = avg(good.map((x) => (x[1] || 0) + x[2]));
  return { n: all.length, miss: all.filter((x) => !x[3]).length, recog, exec, total, quiz: avg(q.map((x) => x[1])), best: good.length ? Math.min(...good.map((x) => (x[1] || 0) + x[2])) : null };
}
/** mean turning time per alg you really used: Map(alg → { n, exec }) */
export function perAlg(id) { const m = new Map(); for (const x of (rec(id) || {}).r || []) if (x[3] && x[4] && x[5] === 'c') { const o = m.get(x[4]) || { n: 0, exec: 0 }; o.exec = (o.exec * o.n + x[2]) / (o.n + 1); o.n++; m.set(x[4], o); } return m; }

/** how a set is going: known, learning, mean time weighted by how often each case comes up, and where time goes */
export function summary(cases) {
  const st = { known: 0, learning: 0, new: 0 }, t = []; for (const c of cases) { st[statusOf(c.id)]++; const x = times(c.id); if (x.total !== null) t.push({ c, x }); }
  const w = t.reduce((a, b) => a + b.c.odds, 0), mean = (f) => (w ? t.reduce((a, b) => a + b.c.odds * f(b.x), 0) / w : null);
  const total = mean((x) => x.total), target = t.length ? [...t].sort((a, b) => a.x.total - b.x.total)[Math.floor(t.length / 4)].x.total : null;
  const gain = t.map(({ c, x }) => ({ c, x, save: (c.odds / Math.max(w, 1e-9)) * Math.max(0, x.total - target) })).filter((g) => g.save > 0).sort((a, b) => b.save - a.save);
  const s = t.filter(({ x }) => x.recog !== null), ws = s.reduce((a, b) => a + b.c.odds, 0);
  return { ...st, timed: t.length, total, recog: ws ? s.reduce((a, b) => a + b.c.odds * b.x.recog, 0) / ws : null, exec: ws ? s.reduce((a, b) => a + b.c.odds * b.x.exec, 0) / ws : null, gain, target };
}

// ---------------------------------------------------------------- what comes next
const LEARN_AT_ONCE = 4;
export const dueCount = (cases) => { const now = Date.now(); return cases.filter((c) => { const r = rec(c.id); return r && r.due && r.due <= now && ((r.r && r.r.length) || r.mark); }).length; };
/** picks the next case. order: smart (due, then a few new ones, then where you lose most time) | odds | random | once */
export class Picker {
  constructor(cases, order) { this.cases = cases; this.order = order; this.recent = []; this.bag = []; this.back = []; this.done = 0; }
  /** show this one again soon (after a miss) */
  again(c, inN = 3) { this.back.push({ c, n: inN }); }
  next() {
    this.back.forEach((b) => b.n--); const b = this.back.findIndex((x) => x.n <= 0);
    const c = b >= 0 ? this.back.splice(b, 1)[0].c : this._pick(); this.recent.push(c); if (this.recent.length > 3) this.recent.shift(); this.done++; return c;
  }
  _pick() {
    const list = this.cases; if (list.length === 1) return list[0];
    const lately = new Set(this.recent.slice(-Math.min(2, list.length - 1)).map((c) => c.id)), free = list.filter((c) => !lately.has(c.id));
    if (this.order === 'once') { if (!this.bag.length) { this.bag = [...list]; for (let i = this.bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]; } } return this.bag.pop(); }
    if (this.order === 'random') return free[Math.floor(Math.random() * free.length)];
    const weigh = (f) => { const w = free.map(f), sum = w.reduce((a, v) => a + v, 0); let r = Math.random() * sum; for (let i = 0; i < free.length; i++) { r -= w[i]; if (r <= 0) return free[i]; } return free[free.length - 1]; };
    if (this.order === 'odds') return weigh((c) => c.odds);
    const now = Date.now(), info = free.map((c) => ({ c, r: rec(c.id) })), due = info.filter(({ r }) => r && r.due && r.due <= now && ((r.r && r.r.length) || r.mark)).sort((a, z) => a.r.due - z.r.due);
    if (due.length) return due[Math.floor(Math.random() * Math.min(3, due.length))].c;
    const young = list.filter((c) => { const r = rec(c.id); return statusOf(c.id) === 'learning' && (r.lv || 0) < 2; }).length, fresh = info.filter(({ c }) => statusOf(c.id) === 'new');
    if (fresh.length && young < LEARN_AT_ONCE) return fresh.sort((a, z) => z.c.odds - a.c.odds || 0)[0].c;
    const seen = free.filter((c) => statusOf(c.id) !== 'new'); if (!seen.length) return free[Math.floor(Math.random() * free.length)];
    const t = new Map(seen.map((c) => [c.id, times(c.id)])), known = [...t.values()].map((x) => x.total).filter((x) => x !== null), base = known.length ? known.reduce((a, v) => a + v, 0) / known.length : 1;
    const score = (c) => { if (!t.has(c.id)) return 0; const x = t.get(c.id); return (0.4 + ((x.total ?? base * 1.5) / base) ** 2) * (1 + (2 * x.miss) / Math.max(4, x.n)); };
    return weigh(score);
  }
}
