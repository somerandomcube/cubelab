// A finished smart-cube solve → steps, splits, recognition and execution times, and a reconstruction.
// The raw turns are kept with the solve in a compact string; everything else is worked out on demand.

import * as C from '../camera/cube/cube.js';
import { detectSteps, crossSolved } from '../camera/recon/steps.js';
import { stepStats } from '../camera/recon/moves.js';
import { findRoux, findZZ, cmllAt } from './methods.js';
import { toLLFrame, loadCaseTables, llKeys, homeColours } from '../camera/recon/cases.js';
import { humanMoves, joinHalves, writeHuman, reported, snapAlg, priceOf } from './human.js';
import { ORI, nearestOri, qmul, qconj } from './quat.js';
import { packGyro, unpackGyro } from './gyro.js';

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

/** What is kept with a solve: m = the turns, h = how it was held, g = the same from moment to moment (gyro, see gyro.js) */
export function packSolve(turns, gyro = []) { const g = packGyro(gyro); return { m: packTurns(turns), h: packHold(turns), ...(g ? { g } : {}) }; }
export const gyroOf = (solve) => unpackGyro(solve.bt && solve.bt.g);

/** The scrambled state with centres home: rotations and wide turns in the scramble are allowed. */
export const scrambledState = (scramble) => C.normalizeOrientation(C.applyAlg(C.solved(), scramble));
export const stateAfterTurns = (state, turns) => turns.reduce((s, x) => C.apply(s, x.m[0], x.m.length > 1 ? -1 : 1), state);

/** after how many turns the first two layers are done (all of them if never) */
function f2lDone(path, cross) {
  const k = path.findIndex((s) => { const x = toLLFrame(s, cross), same = (f, from) => { for (let i = f * 9 + from; i < f * 9 + 9; i++) if (x[i] !== x[f * 9 + 4]) return false; return true; }; return same(3, 0) && [1, 2, 4, 5].every((f) => same(f, 3)); });
  return k < 0 ? path.length : k;
}
function findCross(state, turns) {
  let s = state;
  const look = (cols) => { s = state; for (let k = 0; k <= turns.length; k++) { for (const c of cols) if (crossSolved(toLLFrame(s, c))) return c; if (k < turns.length) s = C.apply(s, turns[k].m[0], turns[k].m.length > 1 ? -1 : 1); } return null; };
  // ignore a "cross" that's gone again by the time the cube is solved step by step: white/yellow first
  return look([0, 3]) ?? look([1, 2, 4, 5]);
}

/**
 * @param scramble  text, or pass `state`
 * @param turns     [{ m, t, q? }], t in ms from the start of the solve
 * @returns { method: 'cfop' | 'roux' | 'zz' | null, steps: [{ label, kind, pair?, moves, time, recog, exec, n, tps, from, to, before }], … }
 *   from/to count the cube's own quarter turns; before = the cube as that step starts, last layer on U, centres home
 */
export async function analyseSolve({ scramble, state = null, turns, ms, tune }) {
  const start = state || scrambledState(scramble), path = [start];
  for (const x of turns) path.push(C.apply(path[path.length - 1], x.m[0], x.m.length > 1 ? -1 : 1));
  const roux = findRoux(path), cross = roux ? roux.down : findCross(start, turns), opts = roux ? { cross, lean: 0 } : { cross, strict: cross === null ? 0 : f2lDone(path, cross) };
  const tables = await loadCaseTables();
  const read = async (from) => {
    const h = readTurns(turns, from === null ? opts : { ...opts, start: from }, tune);
    // your moves ↔ the cube's turns: how many turns were done after move i
    const count = [0]; for (const m of h.moves) count.push(count[count.length - 1] + m.n);
    if (roux) return { h, count, raw: rouxSteps(h.moves, count, roux, path, tables) };
    const raw = detectSteps(C.applyAlg(start, ORI[h.start].alg), h.moves, { tables, crossColours: cross === null ? [0, 3] : [cross], solveStart: 0 });
    return { h, count, raw, ...(await snapSteps(raw, h, turns)) };
  };
  let best = await read(null);
  // Which side faced you? Two opposite ones can look alike (R and L swap). An alg you know that starts with turning the
  // whole cube round gives it away: you more likely held it that way all along.
  if (best.turned) for (let o = 0; o < 24; o++) if (o !== best.h.start && ORI[o].u2p[3] === cross) { const r = await read(o); if (r.price < best.price - 0.01) best = r; }
  const { h, count, raw } = best; let method = null;
  if (roux) method = 'roux'; else {
    if (raw.some((s) => s.kind === 'f2l') || raw.some((s) => s.kind === 'cross' && s.to < h.moves.length * 0.6)) {
      method = 'cfop'; const ci = raw.findIndex((s) => s.kind === 'cross'), f2l = raw.findLast((s) => s.kind === 'f2l') || raw[ci], zz = findZZ(path, turns, cross, count[raw[ci].to], count[f2l.to]);
      if (zz) { method = 'zz'; raw[ci].label = raw[ci].label.replace(/^x*cross/, (w) => (count[raw[ci].to] - zz.line < 5 ? w.replace('cross', 'EOCross') : 'EOLine, then the cross')); }
    }
  }
  const steps = raw.filter((s) => s.kind !== 'auf' || s.moves.length).map((s) => {
    const list = joinHalves(s.moves), n = list.filter((m) => !C.isRotation(m.face)).length, exec = Math.round(s.stats.time - s.stats.recog), from = count[s.from], to = count[s.to];
    const pair = s.kind === 'f2l' ? /^F2L ([\d+]+)/.exec(s.label) : null;
    return { label: s.label, kind: s.kind || null, ...(pair ? { pair: pair[1] } : {}), ...(s.name ? { name: s.name } : {}), ...(s.alg ? { alg: s.alg } : {}), moves: writeHuman(list), n, time: Math.round(s.stats.time), recog: Math.round(s.stats.recog), exec, tps: exec > 0 ? n / (exec / 1000) : 0, list, from, to, before: roux ? path[from] : cross === null ? null : homeColours(toLLFrame(path[from], cross)) };
  });
  const stm = steps.reduce((a, s) => a + s.n, 0);
  const total = ms ?? (turns.length ? turns[turns.length - 1].t : 0);
  const pause = steps.reduce((a, s) => a + s.recog, 0);
  const hold = ORI[h.start].alg === 'x2 y2' ? 'z2' : ORI[h.start].alg;
  return {
    method, steps, hold, start: h.start, stm, total, pause, exec: total - pause, tps: total ? stm / (total / 1000) : 0, solved: C.isSolved(path[path.length - 1]), cross,
    end: roux || cross === null ? path[path.length - 1] : homeColours(toLLFrame(path[path.length - 1], cross)),
    alg: [hold && `${hold} // inspection`, ...steps.filter((s) => s.moves).map((s) => `${s.moves} // ${s.label}`)].filter(Boolean).join('\n'),
  };
}
// ---------------------------------------------------------------- last-layer steps written as the algs you know
let LL = null;
/** the alg lists (OLL, PLL, ZBLL) and the algs you added yourself on the Algs page, yours first */
function llAlgs() {
  return (LL ||= (async () => {
    const base = new URL('../camera/data/algs/', import.meta.url).href, get = async (n) => { try { return (await (await fetch(base + n + '.json')).json()).cases; } catch { return {}; } };
    const [oll, pll, zbll] = await Promise.all(['OLL', 'PLL', 'ZBLL'].map(get)), list = (cs) => Object.values(cs).flatMap((c) => Object.keys(c.algs || {}));
    let own = []; try { own = Object.values(JSON.parse(localStorage.getItem('cubelab.algs.v1') || '{}').cases || {}).flatMap((c) => (c.own || []).map((x) => x.alg)); } catch { /* no storage here */ }
    const all = { oll: [...own, ...list(oll)], pll: [...own, ...list(pll)], zbll: [...own, ...list(zbll)] };
    return { ...all, '1lll': [...own, ...list(oll), ...list(pll), ...list(zbll)] };
  })());
}
async function snapSteps(raw, h, turns) {
  // price: what the whole reading costs, with an alg you know costing nothing but the turn of the cube before it
  const want = raw.filter((s) => /^(oll|pll|zbll|1lll)$/.test(s.kind) && s.moves.length), out = { price: h.cost, turned: false }; if (!want.length) return out;
  const algs = await llAlgs(), count = [0]; for (const m of h.moves) count.push(count[count.length - 1] + m.n);
  const oriAt = (i) => reported(h.moves.slice(0, i), h.start).end;
  for (const s of want) {
    const a = count[s.from], b = count[s.to], o = oriAt(s.from), end = oriAt(s.to), x = turns.slice(a, b);
    const got = snapAlg(x.map((t) => t.m), x.map((t) => t.t), o, algs[s.kind]); if (!got) continue;
    // the hold it ends in must be the one the next steps were read in (or differ only by turning about U, when only the AUF is left)
    const rest = raw.slice(raw.indexOf(s) + 1);
    if (got.end !== end && !(rest.every((r) => r.kind === 'auf') && ORI[got.end].u2p[0] === ORI[end].u2p[0])) continue;
    out.price += (got.turned ? priceOf([{ face: 'y', amount: got.turned === 'y2' ? 2 : 1 }]) : 0) - priceOf(s.moves); if (got.turned) out.turned = true;
    s.moves = got.moves; s.alg = got.alg;
  }
  return out;
}

/**
 * The turns as you did them. Where the gyro says the cube points is never used: a fast wide turn or slice spins the cube
 * faster than it measures, it comes out of that tens of degrees off, and its zero can be a quarter turn wrong for days
 * (23 Dec 2026: a solve came out with white on the left and every turn a B or an F). How the hold changed from one turn
 * to the next does count, on the rough hold (one of 24): measured on 165 real solves that reads better than the full
 * track. Until F2L is done it also has to have seen a wide turn; in last-layer algs they are too fast for it.
 */
export function readTurns(turns, opts, { weight = 0.3, short = 6 } = {}) {
  const at = steady(turns, short), since = (i, k) => (k >= 0 && at[k] && at[i] ? qmul(qconj(at[k]), at[i]) : null);
  return humanMoves(turns.map(({ q, ...x }, i) => ({ ...x, dq: since(i, i - 1), dq2: since(i, i - 2) })), { ...opts, gyroWeight: weight });
}
/** The rough hold at each turn, without the flicker: a lean past 45 degrees for a few turns isn't a new hold. null = can't tell */
function steady(turns, short) {
  const runs = []; turns.forEach((x, i) => { const q = x.q ? ORI[nearestOri(x.q).i].q : null, l = runs[runs.length - 1]; if (l && l.q === q) l.to = i + 1; else runs.push({ q, from: i, to: i + 1 }); });
  const long = runs.filter((r) => r.q && r.to - r.from >= short), out = new Array(turns.length).fill(null);
  long.forEach((r, k) => { const next = long[k + 1]; for (let i = r.from; i < (next && next.q === r.q ? next.to : r.to); i++) out[i] = r.q; });
  return out;
}
function rouxSteps(moves, count, r, path, tables) {
  const at = (k) => { let i = 0; while (i < count.length - 1 && count[i] < k) i++; return i; }, out = []; let prev = 0, end = 0;
  const add = (label, kind, to, extra = {}) => { const i = Math.max(prev, to), ms = moves.slice(prev, i), last = ms.length ? ms[ms.length - 1].t1 : end; out.push({ label, kind, from: prev, to: i, moves: ms, stats: stepStats(ms, end, last), ...extra }); prev = i; end = last; };
  add('first block', 'fb', at(r.first)); add('second block', 'sb', at(r.second));
  if (r.corners < 0) { add('last corners and edges (not finished)', 'lse', moves.length); return out; }
  const c = cmllAt(path[r.second], r, tables); add(c === 'skip' ? 'CMLL skip' : `CMLL ${c || '?'}`, 'cmll', at(r.corners), { name: c });
  if (r.eo >= 0 && at(r.eo) < moves.length && at(r.eo) > prev) { add('edges oriented', 'lse', at(r.eo)); add('last edges', 'lse', moves.length); } else add('last edges', 'lse', moves.length);
  return out;
}

/**
 * Was the gyro's zero off? Its holds against the ones the solve was done in. → the turn (one of 24, 0 = it was right) that
 * puts it right: hub.nudge(0, it). Only the last-layer algs we know count: before those the front can be read the wrong
 * way round (L and R swap); and not an H perm, whose turns are the same from the back. null when it isn't sure: no such
 * alg, or the two kept disagreeing.
 */
const BACK = { R: 'L', L: 'R', F: 'B', B: 'F', r: 'l', l: 'r', f: 'b', b: 'f', x: 'x', z: 'z', M: 'M', S: 'S' };
export const sameFromBack = (alg) => C.parseAlg(alg).every((m) => !BACK[m.face] || (BACK[m.face] === m.face && Math.abs(m.amount) === 2));
export function zeroOff(a, turns) {
  if (!a || a.method !== 'cfop') return null;
  const seen = new Array(24).fill(0); let o = a.start, i = 0, n = 0;
  for (const s of a.steps) { const tells = !!s.alg && !sameFromBack(s.alg); for (const m of s.list) { for (let k = 0; k < m.n; k++, i++) if (tells && turns[i]?.q) { seen[nearestOri(qmul(ORI[o].q, qconj(turns[i].q))).i]++; n++; } o = reported([m], o).end; } }
  const w = seen.indexOf(Math.max(...seen)); return n >= 8 && seen[w] >= 0.6 * n ? w : null;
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
