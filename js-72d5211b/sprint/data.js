// BLD Sprint storage and stats.
//
// - Sprint progress (which blocks are done, drills, letter-flash times, comp results) lives in
//   localStorage 'cubelab.sprint.v1'.
// - Every 3BLD/4BLD attempt is a normal timer solve in the timer's 3BLD/4BLD session (so the Timer
//   page, its stats and the csTimer export see them), with an extra `bld` field:
//     { day, kind: 'attempt' | 'sighted' | 'comp', mode, memo: 'story' | 'palace' | 'current' | null,
//       cause: 'memo' | 'exec' | 'trace' | 'parity' | 'other' (DNFs), off: text }
// - Letter-pair progress is the Pair trainer's own (recall mode), so both pages agree.

import { store, createSession, addSolve, deleteSolve, updateSolve, save as saveTimer, emit, uid } from '../state.js';
import { getWord, letters, allPairs } from '../pairs/store.js';
import { LEARNED } from '../pairs/train.js';
import {
  dayKey, fmtDay, START, END, COMP, setsTargetBy, setsOn, LAST_NEW_SET_DAY, TEST_N, CHECKPOINTS, WEEKS, weekOf, CAUSES, testMethodFor, causeLabel,
} from './plan.js';

const KEY = 'cubelab.sprint.v1';
const PT_STATS = 'cubelab.pairtrain.stats.v1';
const PT_SET = 'cubelab.pairtrain.v1';

const blank = () => ({
  v: 1, days: {}, setup: {}, locked: null, lockedOn: null, learnedOn: {},
  memo: [], exec: [], flash: {}, comp: { bld3: [], bld4: [], fto: [] }, pools: 'corners', track: 'standard', trackOn: null,
});

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && v.v === 1) return { ...blank(), ...v, comp: { bld3: [], bld4: [], fto: [], ...(v.comp || {}) } };
  } catch { /* fresh */ }
  return blank();
}
export const S = load();
let saveFailed = false;
export const storageFailed = () => saveFailed;
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; } catch { saveFailed = true; }
  document.dispatchEvent(new CustomEvent('sprint-changed'));
}
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  try { Object.assign(S, load()); document.dispatchEvent(new CustomEvent('sprint-changed')); } catch { /* ignore */ }
});

export const today = () => dayKey();
export function day(k) {
  if (!S.days[k]) S.days[k] = { light: false, stopped: false, blocks: {}, reviewed: [], extraSets: 0 };
  const d = S.days[k];
  d.blocks ||= {}; d.reviewed ||= []; d.extraSets ||= 0;
  return d;
}

// ------------------------------------------------------------------ attempts (timer store)

const EV_NAME = { '333bf': '3BLD', '444bf': '4BLD', fto: 'FTO' };
export function sessionFor(event) {
  const id = store.order.find((x) => store.sessions[x].event === event);
  return id || createSession(EV_NAME[event], event);
}

export function attempts(event) {
  const out = [];
  for (const id of store.order) {
    const s = store.sessions[id];
    if (s.event !== event) continue;
    for (const x of s.solves) if (x.bld) out.push({ ...x, sid: id });
  }
  return out.sort((a, b) => a.ts - b.ts);
}
export const isOk = (x) => x.pen !== 'dnf';
export const effMs = (x) => (x.pen === 'dnf' ? Infinity : x.ms + (x.pen === 2 ? 2000 : 0));
export const memoMs = (x) => (x.splits && x.splits.length ? x.splits[0] : null);
// real attempts (not the sighted 4BLD run)
export const real = (list) => list.filter((x) => x.bld.kind !== 'sighted');

export function logAttempt(event, { ms, pen, scr, splits, meta, bt = null }) {
  const sid = sessionFor(event);
  const solve = { id: uid(), ms, pen, scr: scr || '', ts: Date.now(), bld: meta };
  if (splits && splits.length) solve.splits = splits;
  if (bt) solve.bt = bt;
  const c = commentOf(pen, meta);
  if (c) solve.comment = c;
  addSolve(solve, sid);
  return solve;
}
export function removeAttempt(x) { return deleteSolve(x.sid, x.id); }
const commentOf = (pen, meta) => [meta.memo && meta.memo !== 'current' ? meta.memo : '', pen === 'dnf' && meta.cause ? `DNF: ${causeLabel(meta.cause).toLowerCase()}` : '', meta.off || '', meta.kind === 'sighted' ? 'sighted' : ''].filter(Boolean).join(' · ');
// change the result of a saved attempt: { pen, cause, off }
export function updateAttempt(x, { pen = x.pen, cause = x.bld.cause, off = x.bld.off } = {}) {
  const bld = { ...x.bld, cause: pen === 'dnf' ? cause || null : null, off: off || null };
  updateSolve(x.sid, x.id, { pen, bld, comment: commentOf(pen, bld) || undefined });
}

export const attemptsOn = (event, k, kinds = null) => attempts(event).filter((x) => x.bld.day === k && (!kinds || kinds.includes(x.bld.kind)));

// ------------------------------------------------------------------ what the smart cube measured
// bld.u = [[type 'e' | 'c' | 'p', letters, pause ms, turning ms], …] for every letter that was read off the turns

/** { n, recall: [{ k, ms, n }] slowest pairs to remember, exec: slowest letters to turn, broke: { letter: n }, perLetter } */
export function cubeStats(list = attempts('333bf')) {
  const rows = list.filter((x) => x.bld.u && x.bld.u.length).slice(-40), pair = {}, one = {}, broke = {};
  let pause = 0, turn = 0, n = 0;
  for (const x of rows) {
    const u = x.bld.u;
    for (let i = 0; i < u.length; i++) {
      const [t, l, p, e] = u[i]; if (t === 'p') continue;
      pause += p; turn += e; n += l.length; (one[`${t}:${l}`] ||= []).push(e);
      if (l.length > 1) (pair[`${t}:${l}`] ||= []).push(p);
      else { let q = i; while (q > 0 && u[q - 1][0] === t) q--; if ((i - q) % 2 === 0 && i) { const nx = u[i + 1]; (pair[`${t}:${l}${nx && nx[0] === t ? nx[1] : ''}`] ||= []).push(p); } }
    }
    if (x.bld.slip) broke[x.bld.slip] = (broke[x.bld.slip] || 0) + 1;
  }
  const top = (o) => Object.entries(o).map(([k, a]) => ({ k, type: k[0], l: k.slice(2), n: a.length, ms: a.reduce((p, q) => p + q, 0) / a.length })).sort((a, b) => b.ms - a.ms);
  return { n: rows.length, recall: top(pair), exec: top(one), broke: Object.entries(broke).sort((a, b) => b[1] - a[1]), pause: n ? pause / n : null, turn: n ? turn / n : null };
}

// ------------------------------------------------------------------ memo method test

export function memoTest() {
  const all = attempts('333bf').filter((x) => x.bld.mode === 'test' && (x.bld.memo === 'story' || x.bld.memo === 'palace'));
  const res = {};
  for (const m of ['story', 'palace']) {
    const list = all.filter((x) => x.bld.memo === m).slice(0, TEST_N);
    const ok = list.filter(isOk);
    res[m] = {
      n: list.length, ok: ok.length, rate: list.length ? ok.length / list.length : null,
      mean: ok.length ? ok.reduce((a, x) => a + effMs(x), 0) / ok.length : null,
    };
  }
  res.done = res.story.n >= TEST_N && res.palace.n >= TEST_N;
  const s = res.story, p = res.palace;
  if (s.n && p.n) {
    if (s.rate !== p.rate) res.leader = s.rate > p.rate ? 'story' : 'palace';
    else if (s.mean != null && p.mean != null) res.leader = s.mean <= p.mean ? 'story' : 'palace';
    else res.leader = s.mean != null ? 'story' : p.mean != null ? 'palace' : null;
  } else res.leader = null;
  return res;
}
export const testCounts = () => { const t = memoTest(); return { story: t.story.n, palace: t.palace.n }; };

// memo method for the next 3BLD attempt in a block of this mode
export function memoFor(mode, k) {
  if (mode === 'warmup' || mode === 'baseline') return 'current';
  if (mode === 'test') return testMethodFor(k, testCounts()) || S.locked || memoTest().leader || 'palace';
  return S.locked || memoTest().leader || null;
}

export function lockMemo(m) { S.locked = m; S.lockedOn = today(); save(); }

// ------------------------------------------------------------------ DNF causes / focus

export function causes(list) {
  const c = Object.fromEntries(CAUSES.map((x) => [x.id, 0]));
  for (const x of list) if (!isOk(x) && x.bld.cause && c[x.bld.cause] !== undefined) c[x.bld.cause]++;
  return c;
}
export function topCause(list) {
  const c = causes(list);
  let best = null;
  for (const { id } of CAUSES) if (c[id] && (!best || c[id] > c[best])) best = id;
  return best;
}
// the cause that gets extra drill time in week n: the previous week's most common
export function focusFor(k) {
  const w = weekOf(k);
  if (!w || w.n < 2) return null;
  const prev = WEEKS.find((x) => x.n === w.n - 1);
  const list = [...real(attempts('333bf')), ...real(attempts('444bf'))].filter((x) => x.bld.day >= prev.from && x.bld.day <= prev.to);
  return topCause(list);
}

// ------------------------------------------------------------------ letter pairs (Pair trainer progress)

export function ptStats() {
  try {
    const v = JSON.parse(localStorage.getItem(PT_STATS) || 'null');
    if (v && typeof v === 'object') return { recall: {}, reverse: {}, ...v };
  } catch { /* fresh */ }
  return { recall: {}, reverse: {} };
}
export function ptSlowMs() {
  try { const v = JSON.parse(localStorage.getItem(PT_SET) || '{}'); return (Number(v.slow) || 2) * 1000; } catch { return 2000; }
}
export function ptRecord(k, st = ptStats()) {
  const r = st.recall[k];
  return r && r.w === getWord(k) ? r : undefined;
}
// read-modify-write, so an open Pair trainer tab loses as little as possible
export function ptWrite(k, rec) {
  const st = ptStats();
  st.recall[k] = { ...rec, w: getWord(k) };
  try { localStorage.setItem(PT_STATS, JSON.stringify(st)); } catch { saveFailed = true; }
}

export const setKeys = (l) => allPairs(letters(), l).filter((k) => getWord(k));
export function setStatus(l, st = ptStats()) {
  const keys = setKeys(l);
  let learned = 0, started = 0;
  for (const k of keys) {
    const r = ptRecord(k, st);
    if (r && r.box !== null && r.box !== undefined) started++;
    if (r && r.box >= LEARNED) learned++;
  }
  return { letter: l, keys, total: keys.length, learned, started, done: keys.length > 0 && learned === keys.length };
}

// all sets; records the day each set first came out fully learned
export function sets(k = today()) {
  const st = ptStats();
  const list = letters().map((l) => setStatus(l, st));
  let changed = false;
  for (const s of list) if (s.done && !S.learnedOn[s.letter]) { S.learnedOn[s.letter] = k; changed = true; }
  if (changed) save();
  return list;
}

// what the letter-pair block asks for on day k
export function pairPlan(k = today()) {
  const list = sets(k);
  const learnedBefore = list.filter((s) => S.learnedOn[s.letter] && S.learnedOn[s.letter] < k);
  const target = setsTargetBy(k, S.track);
  const scheduled = setsOn(k, S.track);
  const behind = Math.max(0, target - learnedBefore.length);
  const extra = day(k).extraSets || 0;
  const want = k <= LAST_NEW_SET_DAY ? Math.min(Math.max(scheduled ? 1 : 0, Math.min(2, behind)), 2) + extra : extra;
  const open = list.filter((s) => s.total && !(S.learnedOn[s.letter] && S.learnedOn[s.letter] < k));
  const newSets = open.slice(0, want);
  // review: the three sets learned most recently before today, plus pairs slipping in older sets
  const order = (a, b) => (S.learnedOn[b.letter] || '').localeCompare(S.learnedOn[a.letter] || '') || a.letter.localeCompare(b.letter);
  const prior = learnedBefore.slice().sort(order);
  const reviewSets = prior.slice(0, 3);
  const st = ptStats();
  const slipping = prior.slice(3).flatMap((s) => s.keys.filter((key) => { const r = ptRecord(key, st); return !r || r.box < LEARNED; })).slice(0, 20);
  const reviewKeys = [...reviewSets.flatMap((s) => s.keys), ...slipping];
  const done = new Set(day(k).reviewed);
  return {
    list, target, scheduled, behind, ahead: Math.max(0, learnedBefore.length + newSets.filter((s) => s.done).length - target),
    learnedCount: list.filter((s) => S.learnedOn[s.letter]).length, newSets, reviewSets, slipping,
    reviewKeys, reviewLeft: reviewKeys.filter((x) => !done.has(x)), nextOpen: open[want] || null,
  };
}

// ------------------------------------------------------------------ drills

export function addMemoDrill(rec) { S.memo.push({ ts: Date.now(), day: today(), ...rec }); save(); }
export function addExec(rec) { S.exec.push({ ts: Date.now(), day: today(), ...rec }); save(); }
export const memoOn = (k) => S.memo.filter((x) => x.day === k);
export const execOn = (k, kind) => S.exec.filter((x) => x.day === k && (!kind || x.kind === kind));
export function addFlash(key, ms) {
  const a = (S.flash[key] ||= []);
  a.push(Math.round(ms));
  if (a.length > 8) a.splice(0, a.length - 8);
}
export const flashAvg = (key) => { const a = S.flash[key]; return a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };

// ------------------------------------------------------------------ gates and goals

const fmt = (ms) => {
  if (ms == null || !Number.isFinite(ms)) return '—';
  const s = ms / 1000;
  if (s < 60) return s.toFixed(2);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
};
export { fmt as fmtMs };

export function gateStatus(id, k = today()) {
  if (id === 'g1') {
    const t = memoTest();
    if (S.locked) return { state: 'passed', text: `Locked: ${S.locked === 'story' ? 'story / audio' : 'memory palace'}${S.lockedOn ? ` on ${fmtDay(S.lockedOn, false)}` : ''}` };
    return { state: k > '2026-12-18' ? 'missed' : 'open', text: `Story ${t.story.n}/${TEST_N} · palace ${t.palace.n}/${TEST_N}` };
  }
  if (id === 'g2') {
    const ok = real(attempts('444bf')).filter(isOk);
    if (ok.length) return { state: 'passed', text: `First success on ${fmtDay(ok[0].bld.day, false)} · ${fmt(effMs(ok[0]))}` };
    const n = real(attempts('444bf')).length;
    return { state: k > '2026-12-25' ? 'missed' : 'open', text: n ? `${n} attempt${n > 1 ? 's' : ''}, no success yet` : 'No attempts yet' };
  }
  const c = S.comp;
  const ok3 = c.bld3.some((a) => a && a.ok), fin4 = c.bld4.some((a) => a && a.ms);
  if (ok3 || fin4) return { state: ok3 && fin4 ? 'passed' : 'open', text: `${ok3 ? '3BLD success' : '3BLD —'} · ${fin4 ? '4BLD finished' : '4BLD —'}` };
  return { state: k > COMP.date ? 'missed' : 'open', text: 'Sat 2 Jan' };
}

// ------------------------------------------------------------------ FTO

// every solve of an FTO session (imported csTimer ones too), oldest first
export function ftoSolves() {
  const out = [];
  for (const id of store.order) {
    const s = store.sessions[id];
    if (s.event === 'fto') for (const x of s.solves) out.push({ ...x, sid: id });
  }
  return out.sort((a, b) => a.ts - b.ts);
}
export const ftoOn = (k, block) => ftoSolves().filter((x) => x.fto && x.fto.day === k && (!block || x.fto.block === block));
export function logFto({ ms, pen, scr, day: k, block }) {
  const solve = { id: uid(), ms, pen, scr: scr || '', ts: Date.now(), fto: { day: k, block } };
  addSolve(solve, sessionFor('fto'));
  return solve;
}
const fteff = (x) => (x.pen === 'dnf' ? Infinity : x.ms + (x.pen === 2 ? 2000 : 0));
// best rolling aoN (trimmed 5% each side, at least 1)
export function bestAo(list, n) {
  let best = null;
  const eff = list.map(fteff);
  for (let i = n; i <= eff.length; i++) {
    const w = eff.slice(i - n, i).sort((a, b) => a - b);
    const t = Math.max(1, Math.ceil(n * 0.05));
    const mid = w.slice(t, n - t);
    if (mid.some((v) => !Number.isFinite(v))) continue;
    const a = mid.reduce((x, y) => x + y, 0) / mid.length;
    if (best == null || a < best) best = a;
  }
  return best;
}
export function currentAo(list, n) {
  if (list.length < n) return null;
  const w = list.slice(-n).map(fteff).sort((a, b) => a - b);
  const t = Math.max(1, Math.ceil(n * 0.05));
  const mid = w.slice(t, n - t);
  return mid.some((v) => !Number.isFinite(v)) ? Infinity : mid.reduce((x, y) => x + y, 0) / mid.length;
}

// FTO alg study progress, read from the FTO Algs page's own storage
export function algCounts() {
  let l3t = 0;
  try { l3t = Object.values(JSON.parse(localStorage.getItem('cubelab.l3t.times.v1') || '{}')).reduce((a, t) => a + (Array.isArray(t) ? t.length : 0), 0); } catch { /* none */ }
  return { l3t };
}
// today's progress = now minus what it was when the day's first look happened
export function algsToday(k = today()) {
  const d = day(k);
  const now = algCounts();
  if (!d.algs0) { if (k !== today()) return { l3t: 0, total: now }; d.algs0 = now; save(); }
  return { l3t: now.l3t - d.algs0.l3t, total: now };
}

// ------------------------------------------------------------------ the Delusional track

export function setTrack(t) { S.track = t; S.trackOn = today(); save(); }
export const delusional = () => S.track === 'delusional';

// A checkpoint counts only with what you'd done by the end of its day.
export function checkpointStatus(id, k = today()) {
  const cp = CHECKPOINTS.find((c) => c.id === id);
  const by = k < cp.date ? k : cp.date;
  const a3 = real(attempts('333bf')).filter((x) => x.bld.day <= by);
  const ok3 = a3.filter(isOk).map(effMs);
  const last20 = a3.slice(-20);
  const rate = last20.length ? last20.filter(isOk).length / last20.length : 0;
  const under = (ms) => ok3.some((t) => t < ms);
  const best = ok3.length ? fmt(Math.min(...ok3)) : null;
  let checks;
  if (id === 'd1') checks = [[under(120000), best ? `best ${best}` : 'no success yet'], [last20.length >= 10 && rate >= 0.4, `${Math.round(rate * 100)}% of ${last20.length}`], [!!(S.locked && S.lockedOn && S.lockedOn <= by), S.locked ? 'locked' : 'not locked']];
  else if (id === 'd2') {
    const list = sets(k).filter((x) => x.total);
    const n = list.filter((x) => S.learnedOn[x.letter] && S.learnedOn[x.letter] <= by).length;
    checks = [[under(80000), best ? `best ${best}` : 'no success yet'], [last20.length >= 20 && rate >= 0.5, `${Math.round(rate * 100)}% of ${last20.length}`], [list.length > 0 && n === list.length, `${n}/${list.length} sets`]];
  } else if (id === 'd3') checks = [[under(65000), best ? `best ${best}` : 'no success yet']];
  else {
    const ok4 = real(attempts('444bf')).filter((x) => x.bld.day <= by && isOk(x));
    checks = [[ok4.length > 0, ok4.length ? `first on ${fmtDay(ok4[0].bld.day, false)}` : 'no success yet']];
  }
  const all = checks.every((c) => c[0]);
  return { state: all ? 'passed' : k > cp.date ? 'missed' : 'open', checks };
}

// goal ladder: for each goal, which levels are reached, plus a short "now" line
export function goalStatus() {
  const a3 = real(attempts('333bf'));
  const a4 = real(attempts('444bf'));
  const last20 = a3.slice(-20);
  const ok3 = a3.filter(isOk).map(effMs);
  const recent5 = a3.filter(isOk).slice(-5).map(effMs).sort((x, y) => x - y);
  const median5 = recent5.length === 5 ? recent5[2] : null;
  const rate20 = last20.length ? last20.filter(isOk).length / last20.length : null;
  const ok4 = a4.filter(isOk);
  const c3 = S.comp.bld3.filter((x) => x && x.ok).map((x) => x.ms);
  const c4 = S.comp.bld4.filter(Boolean);
  const fs = ftoSolves();
  const ao50 = bestAo(fs, 50), ao12 = bestAo(fs, 12);
  const cf = (S.comp.fto || []).map((x) => x && x.ms).filter(Boolean);
  return {
    pf: {
      hit: [ao50 != null && ao50 < 25000, ao50 != null && ao50 < 22000, ao12 != null && ao12 < 19000],
      now: fs.length ? `best ao12 ${fmt(ao12)} · ao50 ${fmt(ao50)}` : 'No FTO solves yet',
    },
    cf: { hit: [cf.some((t) => t < 25000), cf.some((t) => t < 22000), cf.some((t) => t < 19000)], now: cf.length ? `Best ${fmt(Math.min(...cf))}` : 'On 2 Jan' },
    p3: {
      hit: [last20.length >= 20 && rate20 >= 0.5, median5 !== null && median5 < 90000, ok3.some((t) => t < 60000)],
      now: a3.length ? `${Math.round(rate20 * 100)}% of last ${last20.length} · best ${fmt(ok3.length ? Math.min(...ok3) : null)}` : 'No attempts yet',
    },
    c3: { hit: [c3.length > 0, c3.some((t) => t < 90000), c3.some((t) => t < 75000)], now: c3.length ? `Best ${fmt(Math.min(...c3))}` : 'On 2 Jan' },
    p4: {
      hit: [ok4.some((x) => x.bld.day <= '2026-12-23'), ok4.length >= 2, ok4.some((x) => effMs(x) < 12 * 60000)],
      now: a4.length ? `${ok4.length}/${a4.length} successes${ok4.length ? ` · best ${fmt(Math.min(...ok4.map(effMs)))}` : ''}` : 'No attempts yet',
    },
    c4: {
      hit: [c4.some((x) => x.ms && x.ms < COMP.bld4.limitMs), c4.some((x) => x.ok), c4.some((x) => x.ok && x.ms < 10 * 60000)],
      now: c4.length ? `${c4.filter((x) => x.ok).length} success${c4.filter((x) => x.ok).length === 1 ? '' : 'es'}` : 'On 2 Jan',
    },
  };
}

// ------------------------------------------------------------------ the log table from the plan doc

export function logRows() {
  const rows = [];
  for (const ev of ['333bf', '444bf']) {
    const byDay = new Map();
    for (const x of attempts(ev)) {
      if (!byDay.has(x.bld.day)) byDay.set(x.bld.day, []);
      byDay.get(x.bld.day).push(x);
    }
    for (const [k, list] of byDay) {
      const r = real(list), ok = r.filter(isOk), memos = r.map(memoMs).filter((m) => m != null);
      rows.push({
        k, ev, sighted: list.length - r.length, n: r.length, ok: ok.length,
        best: ok.length ? Math.min(...ok.map(effMs)) : null,
        memo: memos.length ? memos.reduce((a, b) => a + b, 0) / memos.length : null,
        cause: topCause(r),
      });
    }
  }
  return rows.sort((a, b) => b.k.localeCompare(a.k) || a.ev.localeCompare(b.ev));
}

// ------------------------------------------------------------------ backup

export function backup() {
  const solves = {};
  for (const ev of ['333bf', '444bf']) solves[ev] = attempts(ev).map(({ sid, ...x }) => x);
  return { cubelabSprint: 1, saved: new Date().toISOString(), sprint: S, pairtrain: ptStats(), solves };
}
export function restore(data) {
  if (!data || data.cubelabSprint !== 1 || !data.sprint) throw new Error('Not a BLD Sprint backup');
  const s = data.sprint;
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, blank(), s);
  save();
  // pair progress: keep whichever record has more answers
  if (data.pairtrain && data.pairtrain.recall) {
    const st = ptStats();
    for (const [key, r] of Object.entries(data.pairtrain.recall)) if (!st.recall[key] || (r.n || 0) > (st.recall[key].n || 0)) st.recall[key] = r;
    try { localStorage.setItem(PT_STATS, JSON.stringify(st)); } catch { /* ignore */ }
  }
  let added = 0;
  for (const ev of ['333bf', '444bf']) {
    const sid = sessionFor(ev);
    const have = new Set(attempts(ev).map((x) => x.id));
    for (const x of data.solves?.[ev] || []) if (!have.has(x.id)) { store.sessions[sid].solves.push(x); added++; }
    store.sessions[sid].solves.sort((a, b) => a.ts - b.ts);
  }
  saveTimer();
  emit('solves-changed');
  return added;
}

export const inPlan = (k) => k >= START && k <= END;
