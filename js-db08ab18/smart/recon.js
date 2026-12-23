// A finished smart-cube solve → steps, splits, recognition and execution times, and a reconstruction.
// The raw turns are kept with the solve in a compact string; everything else is worked out on demand.

import * as C from '../camera/cube/cube.js';
import { detectSteps, crossSolved } from '../camera/recon/steps.js';
import { stepStats } from '../camera/recon/moves.js';
import { findRoux, findZZ, cmllAt } from './methods.js';
import { toLLFrame, loadCaseTables, llKeys, homeColours } from '../camera/recon/cases.js';
import { humanMoves, joinHalves, writeHuman, reported, snapAlg } from './human.js';
import { ORI, nearestOri, qmul, qconj, qangle } from './quat.js';
import { packGyro, unpackGyro, gyroAt } from './gyro.js';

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
export async function analyseSolve({ scramble, state = null, turns, ms, gyro = [] }) {
  const start = state || scrambledState(scramble), path = [start];
  for (const x of turns) path.push(C.apply(path[path.length - 1], x.m[0], x.m.length > 1 ? -1 : 1));
  const roux = findRoux(path), cross = roux ? roux.down : findCross(start, turns), opts = roux ? { cross, lean: 0 } : { cross };
  const h = gyro.length > 3 && turns.length ? squaredRead(turns, gyro, opts) : humanMoves(turns, opts);
  const held = C.applyAlg(start, ORI[h.start].alg);
  const tables = await loadCaseTables();
  // your moves ↔ the cube's turns: how many turns were done after move i
  const count = [0]; for (const m of h.moves) count.push(count[count.length - 1] + m.n);
  let method = null, raw;
  if (roux) { method = 'roux'; raw = rouxSteps(h.moves, count, roux, path, tables); } else {
    raw = detectSteps(held, h.moves, { tables, crossColours: cross === null ? [0, 3] : [cross], solveStart: 0 });
    if (raw.some((s) => s.kind === 'f2l') || raw.some((s) => s.kind === 'cross' && s.to < h.moves.length * 0.6)) {
      method = 'cfop'; const ci = raw.findIndex((s) => s.kind === 'cross'), f2l = raw.findLast((s) => s.kind === 'f2l') || raw[ci], zz = findZZ(path, turns, cross, count[raw[ci].to], count[f2l.to]);
      if (zz) { method = 'zz'; raw[ci].label = raw[ci].label.replace(/^x*cross/, (w) => (count[raw[ci].to] - zz.line < 5 ? w.replace('cross', 'EOCross') : 'EOLine, then the cross')); }
    }
  }
  if (!roux) await snapSteps(raw, h, turns);
  const steps = raw.filter((s) => s.kind !== 'auf' || s.moves.length).map((s) => {
    const list = joinHalves(s.moves), n = list.filter((m) => !C.isRotation(m.face)).length, exec = Math.round(s.stats.time - s.stats.recog), from = count[s.from], to = count[s.to];
    const pair = s.kind === 'f2l' ? /^F2L ([\d+]+)/.exec(s.label) : null;
    return { label: s.label, kind: s.kind || null, ...(pair ? { pair: pair[1] } : {}), ...(s.name ? { name: s.name } : {}), ...(s.alg ? { alg: s.alg } : {}), moves: writeHuman(list), n, time: Math.round(s.stats.time), recog: Math.round(s.stats.recog), exec, tps: exec > 0 ? n / (exec / 1000) : 0, list, from, to, before: roux ? path[from] : cross === null ? null : homeColours(toLLFrame(path[from], cross)) };
  });
  const stm = steps.reduce((a, s) => a + s.n, 0);
  const total = ms ?? (turns.length ? turns[turns.length - 1].t : 0);
  const pause = steps.reduce((a, s) => a + s.recog, 0);
  const hold = ORI[h.start].alg;
  return {
    method, steps, hold, stm, total, pause, exec: total - pause, tps: total ? stm / (total / 1000) : 0, solved: C.isSolved(path[path.length - 1]), cross,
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
    return { oll: [...own, ...list(oll)], pll: [...own, ...list(pll)], zbll: [...own, ...list(zbll)] };
  })());
}
async function snapSteps(raw, h, turns) {
  const want = raw.filter((s) => s.kind === 'oll' || s.kind === 'pll' || s.kind === 'zbll'); if (!want.length) return;
  const algs = await llAlgs(), count = [0]; for (const m of h.moves) count.push(count[count.length - 1] + m.n);
  const oriAt = (i) => reported(h.moves.slice(0, i), h.start).end;
  for (const s of want) {
    const a = count[s.from], b = count[s.to], o = oriAt(s.from), end = oriAt(s.to), x = turns.slice(a, b);
    const got = snapAlg(x.map((t) => t.m), x.map((t) => t.t), o, algs[s.kind]); if (!got) continue;
    // the hold it ends in must be the one the next steps were read in (or differ only by turning about U, when only the AUF is left)
    const rest = raw.slice(raw.indexOf(s) + 1);
    if (got.end !== end && !(rest.every((r) => r.kind === 'auf') && ORI[got.end].u2p[0] === ORI[end].u2p[0])) continue;
    s.moves = got.moves; s.alg = got.alg;
  }
}

/**
 * With the gyro track. The cube's gyro is good at slow movement (turning the cube over in your hands between
 * turns) and bad at fast: a wide turn or a slice spins it 90 degrees in about 50 ms, and it comes out of that
 * tens of degrees off, for the rest of the solve. So it isn't asked how the cube is held, only whether it
 * turned in your hands between two calm turns, and by how much. Slices and wide turns are read from the turns.
 */
export function squaredRead(turns, gyro, opts, { still = 30, win = 160, weight = 2.5 } = {}) {
  // just before each turn (a turn takes about 70 ms), and whether the cube was swinging round then
  const at = turns.map((x, i) => gyroAt(gyro, Math.max(i ? turns[i - 1].t + 10 : -Infinity, x.t - 70)));
  const calm = turns.map((x) => qangle(gyroAt(gyro, x.t - win), gyroAt(gyro, x.t + win)) < still);
  const read = turns.map((x, i) => { const { q, ...y } = x; return i && calm[i] && calm[i - 1] ? { ...y, dq: qmul(qconj(at[i - 1]), at[i]) } : y; });
  return { ...humanMoves(read, { ...opts, gyroWeight: weight }), at, calm };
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
  if (!cache.has(key)) cache.set(key, analyseSolve({ scramble: solve.scr, turns: turnsOf(solve), ms: solve.ms, gyro: gyroOf(solve) }).catch((e) => { console.warn(e); return null; }));
  return cache.get(key);
}
export const turnsOf = (solve) => unpackHold(solve.bt.h, unpackTurns(solve.bt.m));
