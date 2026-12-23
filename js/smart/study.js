// What a smart-cube solve says about you: the share of it spent waiting, which case every step was, which
// alg you used, and what cost time. Then the same over many solves: where your time goes, the splits a goal
// time asks for, and which cases to practise. Everything is measured against your own solves; there are no
// numbers from other people in here.

import * as C from '../camera/cube/cube.js';
import { analysisOf, turnsOf } from './recon.js';
import { toCubies, toState, solvedCubies } from './cubie.js';
import { ORI } from './quat.js';
import { loadSet, keyOf, canon, trim, canonOf, splitAuf } from '../algs/data.js';

export const PAUSE = 250; // a gap between two turns longer than this is waiting, not turning (ms)
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const at = (sorted, q) => { if (!sorted.length) return null; const i = q * (sorted.length - 1), k = Math.floor(i); return sorted[k] + (i - k) * ((sorted[k + 1] ?? sorted[k]) - sorted[k]); };
const asc = (a) => [...a].sort((x, y) => x - y);

/** how long one turn takes you while your turns flow (ms): the mean gap between turns, pauses left out */
export function ownTurn(turns) {
  const q = []; for (let i = 1; i < turns.length; i++) { const g = turns[i].t - turns[i - 1].t; if (g >= 0 && g <= PAUSE) q.push(g); }
  return q.length >= 5 ? mean(q) : PAUSE;
}
/** waiting in a stretch of the cube's turns: { wait, turn } in ms; t0 = when the stretch starts. A pause ends with a turn, and that
 *  turn takes its own time (one = ownTurn): counting the whole gap as waiting made 6 turns a second look like 13.6. */
export function waiting(turns, t0 = 0, end = null, one = ownTurn(turns)) {
  let wait = 0, p = t0; for (const x of turns) { if (x.t - p > PAUSE) wait += x.t - p - one; p = Math.max(p, x.t); }
  const all = Math.max(0, (end ?? p) - t0); if (end !== null && end - p > PAUSE) wait += end - p;
  return { wait, turn: Math.max(0, all - wait) };
}

// ---------------------------------------------------------------- cases
/** the F2L case of the pair that got solved between two states: { slot, id } ; id null when a piece sat in another slot */
export function pairCase(before, after, f2l) {
  const a = toCubies(before), b = toCubies(after), ok = (c, k) => c.cp[4 + k] === 4 + k && !c.co[4 + k] && c.ep[8 + k] === 8 + k && !c.eo[8 + k];
  const fresh = [0, 1, 2, 3].filter((k) => ok(b, k) && !ok(a, k)); if (fresh.length !== 1) return null;
  const k = fresh[0], p = a.cp.indexOf(4 + k), q = a.ep.indexOf(8 + k); if ((p > 3 && p !== 4 + k) || (q > 3 && q !== 8 + k)) return { slot: k, id: null };
  const c = solvedCubies(); c.cp[4 + k] = p; c.cp[p] = 4 + k; c.co[p] = a.co[p]; c.ep[8 + k] = q; c.ep[q] = 8 + k; c.eo[q] = a.eo[q];
  const hit = f2l.byKey.get(keyOf('f2l', toState(c))); return { slot: k, id: hit ? hit.id : null };
}
function llCase(s) {
  if (s.kind === 'oll') { let m = /^COLL (.+)$/.exec(s.label); if (m) return `coll/${m[1]}`; m = /^OLL (\d+)/.exec(s.label); return m ? `oll/OLL ${m[1]}` : null; }
  if (s.kind === 'pll') { const m = /PLL ([A-Z][a-d]?)$/.exec(s.label); return m ? `pll/${m[1]} perm` : null; }
  if (s.kind === 'zbll') { const m = /\((ZBLL [^)]+)\)$/.exec(s.label); return m ? `zbll/${m[1]}` : null; }
  if (s.kind === 'cmll') return s.name && !/^(skip|O )/.test(s.name) ? `coll/${s.name}` : null;
  return null;
}
// your turns, named as if you held the cube with the cross down, from each of the four sides
function views(raw, down) { return ORI.map((o, i) => i).filter((i) => ORI[i].u2p[3] === down).map((i) => trim(canon(raw.map((x) => 'URFDLB'[ORI[i].p2u['URFDLB'.indexOf(x.m[0])]] + x.m.slice(1)))).join(' ')); }
const stm = (alg) => splitAuf(alg).alg.split(' ').filter((t) => !/^[xyz]/.test(t)).length;
let sets = null;
const loadSets = () => (sets ||= Promise.all(['f2l', 'oll', 'pll', 'coll', 'zbll'].map(loadSet)).then((l) => Object.fromEntries(l.map((s) => [s.id, s]))));
export const caseOf = async (id) => { const s = (await loadSets())[id.split('/')[0]]; return s && s.byId.get(id); };
const canonMap = new Map();
function known(cs) { if (!canonMap.has(cs.id)) canonMap.set(cs.id, new Map(cs.algs.map((a) => [canonOf(a.alg).join(' '), a.alg]))); return canonMap.get(cs.id); }

// ---------------------------------------------------------------- one solve
const done = new Map();
/** analysis of a saved solve with waiting, cases and algs added; null if it has no cube recording or can't be read */
export function studyOf(solve) {
  if (!solve || !solve.bt) return Promise.resolve(null);
  const key = `${solve.id}|${solve.bt.m.length}|${solve.ms}`;
  if (!done.has(key)) done.set(key, study(solve).catch((e) => { console.warn('study', e); return null; }));
  return done.get(key);
}
async function study(solve) {
  const a = await analysisOf(solve); if (!a || !a.method || !a.solved) return null;
  const S = await loadSets(), turns = turnsOf(solve), one = ownTurn(turns), w = waiting(turns, 0, a.total, one), steps = []; let t0 = 0;
  for (let i = 0; i < a.steps.length; i++) {
    const s = a.steps[i], raw = turns.slice(s.from, s.to), end = raw.length ? raw[raw.length - 1].t : t0, sw = waiting(raw, t0, null, one), x = { label: s.label, kind: s.kind, pair: s.pair, moves: s.moves, n: s.n, time: end - t0, recog: Math.min(s.recog, end - t0), wait: sw.wait, turn: sw.turn, at: t0, from: s.from, to: s.to, case: null };
    x.exec = Math.max(0, x.time - x.recog);
    if (s.kind === 'f2l' && s.before) { const c = pairCase(s.before, (a.steps[i + 1] || {}).before || a.end, S.f2l); if (c) { x.slot = c.slot; x.case = c.id; } } else x.case = llCase(s);
    const cs = x.case && S[x.case.split('/')[0]].byId.get(x.case);
    if (cs && raw.length) {
      const v = views(raw, a.cross), algs = known(cs), hit = v.find((k) => algs.has(k)); x.alg = hit ? algs.get(hit) : null; x.sig = hit || asc2(v)[0];
      // the shortest alg on the list for this case (an F2L case has its own algs per slot, and any slot's does for length)
      x.short = cs.algs.reduce((p, q) => (stm(q.alg) < stm(p.alg) ? q : p)).alg; x.over = s.n - stm(x.short);
    }
    steps.push(x); t0 = end;
  }
  return { id: solve.id, ts: solve.ts, scr: solve.scr, method: a.method, cross: a.cross, total: a.total, stm: a.stm, tps: a.tps, turnMs: one, wait: w.wait, turn: w.turn, fluency: a.total ? w.turn / a.total : 0, turnTps: w.turn ? a.stm / (w.turn / 1000) : 0, steps };
}
const asc2 = (a) => [...a].sort();
/** lets the page draw and answer clicks. Not setTimeout: a tab in the background gets one of those a second (100 solves took a minute) */
const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
/** many solves, a few at a time so the page stays responsive: onStep(done, all) */
export async function studyAll(list, onStep = () => {}) {
  const out = []; let t = performance.now();
  for (let i = 0; i < list.length; i++) { const s = await studyOf(list[i]); if (s) out.push(s); if (performance.now() - t > 40) { onStep(i + 1, list.length); await breathe(); t = performance.now(); } }
  onStep(list.length, list.length); return out;
}

// ---------------------------------------------------------------- the parts of a solve
export const ROWS = {
  cfop: [['cross', 'Cross'], ['f1', '1st pair'], ['f2', '2nd pair'], ['f3', '3rd pair'], ['f4', '4th pair'], ['oll', 'OLL'], ['pll', 'PLL']],
  zz: [['cross', 'EO + cross'], ['f1', '1st pair'], ['f2', '2nd pair'], ['f3', '3rd pair'], ['f4', '4th pair'], ['oll', 'OLL'], ['pll', 'PLL']],
  roux: [['fb', 'First block'], ['sb', 'Second block'], ['cmll', 'CMLL'], ['lse', 'Last six edges']],
};
/** { key: { wait, turn, n } } : waiting before the first turn of a step, and the rest of it, per row. Pairs solved together share. */
export function parts(st) {
  const out = {}, add = (k, s, f = 1) => { const o = (out[k] ||= { recog: 0, exec: 0, n: 0 }); o.recog += s.recog * f; o.exec += s.exec * f; o.n += s.n * f; };
  for (const [k] of ROWS[st.method]) out[k] = { recog: 0, exec: 0, n: 0 };
  let last = null;
  for (const s of st.steps) {
    if (s.kind === 'f2l') { const p = s.pair.split('+'); for (const k of p) add(`f${k}`, s, 1 / p.length); last = `f${p[p.length - 1]}`; } else {
      const k = s.kind === 'auf' ? last : ['zbll', '1lll', 'll'].includes(s.kind) ? 'pll' : s.kind; if (k in out) { add(k, s); last = k; }
    }
  }
  return out;
}

/** Means over many solves of one method, and how good your best quarter is. whole = turns a second over the whole solve, what cubers
 *  call tps; tps = the same without the waiting, so that looking ahead and turning fast can be told apart. */
export function summary(list) {
  if (!list.length) return null; const method = list[0].method, P = list.map(parts);
  const rows = ROWS[method].map(([key, name]) => ({ key, name, recog: mean(P.map((p) => p[key].recog)), exec: mean(P.map((p) => p[key].exec)), n: mean(P.map((p) => p[key].n)) })).map((r) => ({ ...r, time: r.recog + r.exec, tps: r.exec ? r.n / (r.exec / 1000) : 0 }));
  const total = mean(list.map((s) => s.total)), moves = mean(list.map((s) => s.stm)), wait = mean(list.map((s) => s.wait)), turn = total - wait, tps = turn ? moves / (turn / 1000) : 0;
  // what each skill is worth: that one number as good as in your best quarter of solves, the other two as they are
  const few = at(asc(list.map((s) => s.stm)), 0.25), quick = at(asc(list.map((s) => s.turnTps)), 0.75), calm = at(asc(list.map((s) => s.wait)), 0.25);
  return { method, n: list.length, total, moves, wait, turn, tps, whole: total ? moves / (total / 1000) : 0, fluency: total ? turn / total : 0, rows,
    pillars: { wait: { now: wait, good: calm, save: Math.max(0, wait - calm) }, tps: { now: tps, good: quick, save: quick ? Math.max(0, turn - (moves / quick) * 1000) : 0 }, moves: { now: moves, good: few, save: Math.max(0, ((moves - few) / (tps || 1)) * 1000) } } };
}

/**
 * The splits for a goal time, from your own solves: every part gets the time you already reach equally often.
 * share = how often you reach each part's target now (0.3 = three solves in ten); scaled < 1 when even your best
 * tenth of every part isn't enough and the targets had to go below it.
 */
export function goalSplits(list, goal) {
  const method = list[0].method, P = list.map(parts), all = [];
  for (const [key, name] of ROWS[method]) for (const what of ['recog', 'exec']) { const v = asc(P.map((p) => p[key][what])); all.push({ key, name, what, v, now: mean(v) }); }
  const sum = (q) => all.reduce((a, p) => a + at(p.v, q), 0); let lo = 0.1, hi = 1, scaled = 1;
  if (sum(lo) >= goal) { scaled = goal / sum(lo); hi = lo; } else if (sum(1) <= goal) lo = 1; else for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (sum(m) > goal) hi = m; else lo = m; }
  const out = all.map(({ v, ...p }) => { const want = at(v, lo) * scaled; return { ...p, want, gap: p.now - want }; });
  return { goal, share: lo, scaled, now: all.reduce((a, p) => a + p.now, 0), parts: out };
}

// ---------------------------------------------------------------- cases over many solves
/** Map(case id → { id, n, recog, exec, time, turns, algs: [{ alg, sig, n, exec, turns }], seen: [{ id, ts, time … }] }) */
export function caseStats(list) {
  const by = new Map();
  for (const st of list) for (const s of st.steps) { if (!s.case) continue; if (!by.has(s.case)) by.set(s.case, []); by.get(s.case).push({ solve: st.id, ts: st.ts, total: st.total, recog: s.recog, exec: s.exec, time: s.time, n: s.n, alg: s.alg, sig: s.sig, moves: s.moves, slot: s.slot }); }
  return new Map([...by].map(([id, seen]) => {
    const a = new Map(); for (const x of seen) { const o = a.get(x.sig) || { alg: x.alg, sig: x.sig, moves: x.moves, list: [] }; o.list.push(x); a.set(x.sig, o); }
    const algs = [...a.values()].map((o) => ({ alg: o.alg, sig: o.sig, moves: o.moves, n: o.list.length, exec: mean(o.list.map((x) => x.exec)), turns: mean(o.list.map((x) => x.n)) })).sort((p, q) => q.n - p.n);
    return [id, { id, n: seen.length, recog: mean(seen.map((x) => x.recog)), exec: mean(seen.map((x) => x.exec)), time: mean(seen.map((x) => x.time)), turns: mean(seen.map((x) => x.n)), algs, seen: seen.sort((p, q) => p.ts - q.ts) }];
  }));
}
/**
 * What to practise: cases slower than your usual for the set, worth the most per solve.
 * save = how much faster your average solve would be if this case took as long as your usual one.
 */
export function worthDrilling(stats, set, solves) {
  const mine = set.cases.map((c) => ({ c, s: stats.get(c.id) })).filter((x) => x.s), n = mine.reduce((a, x) => a + x.s.n, 0); if (!n) return { usual: null, list: [] };
  const usual = at(asc(mine.flatMap((x) => x.s.seen.map((y) => y.time))), 0.5);
  // a case seen once or twice is pulled towards your usual, so one slow go doesn't top the list
  const list = mine.map(({ c, s }) => { const est = (s.time * s.n + usual * 2) / (s.n + 2); return { c, s, est, save: Math.max(0, est - usual) * (c.odds || 0) * (n / Math.max(1, solves)) }; }).filter((x) => x.save > 0).sort((a, b) => b.save - a.save);
  return { usual, list };
}

// ---------------------------------------------------------------- what cost time in one solve
const sec = (ms) => (ms / 1000).toFixed(2);
/**
 * The biggest things this solve could have saved, largest first: [{ save, text, id?, alg? }].
 * usual = summary() of your other solves, or null; cross = { n, alg } the shortest cross, or null.
 */
export function tips(st, usual = null, cross = null) {
  const out = [], turnMs = st.turnTps ? 1000 / st.turnTps : 150, base = usual && usual.n >= 5 && usual.method === st.method ? Object.fromEntries(usual.rows.map((r) => [r.key, r.recog])) : null;
  const keyFor = (s) => (s.kind === 'f2l' ? `f${s.pair[0]}` : s.kind), title = (s) => (s.kind === 'f2l' ? `pair ${s.pair.replace('+', ' and ')}` : s.kind === 'auf' ? 'the last U turn' : s.label.replace(/ \(.*| — .*/g, ''));
  for (const s of st.steps) {
    if (s.recog > PAUSE) { const ref = base ? base[keyFor(s)] : null, save = ref === null || ref === undefined ? s.recog * 0.5 : s.recog - ref; if (save > 300) out.push({ save, text: `${sec(s.recog)} s before ${title(s)}${ref !== null && ref !== undefined ? `, usually ${sec(ref)}` : ''}`, id: s.case || null }); }
    const inner = s.wait - (s.recog > PAUSE ? s.recog - st.turnMs : 0); if (inner > 600 && s.kind !== 'fb' && s.kind !== 'sb') out.push({ save: inner * 0.6, text: `${sec(inner)} s of pauses during ${title(s)}`, id: s.case || null });
    if (s.case && s.over >= 3 && s.kind !== 'cmll') out.push({ save: s.over * turnMs, text: `${title(s)[0].toUpperCase()}${title(s).slice(1)} took ${s.n} turns, ${s.n - s.over} is possible`, id: s.case, alg: s.short });
  }
  const c = st.steps[0]; if (cross && c && c.kind === 'cross' && /^cross/.test(c.label) && c.n - cross.n >= 3) out.push({ save: (c.n - cross.n) * turnMs, text: `Cross took ${c.n} turns, ${cross.n} is possible`, alg: cross.alg });
  return out.sort((a, b) => b.save - a.save);
}
