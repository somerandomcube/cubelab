// The alg sets: cases from the MIT lists in js/camera/data/algs (spencerchubb/cubingapp), each one
// turned into a cube state, so diagrams, odds, scrambles and checks all come from the algs themselves.
// States here are written the way you hold the cube: last layer on U, your cross on D, centres home.

import * as C from '../camera/cube/cube.js';
import { llKeys, LL_IDX, f2lSolved, isLLOriented, llCornersSolved, llSolvedModAUF } from '../camera/recon/cases.js';
import { toCubies } from '../smart/cubie.js';
import { randomState } from '../smart/sets.js';
import { reported } from '../smart/human.js';

const LLC = [0, 1, 2, 3], LLE = [0, 1, 2, 3], rnd = (n) => Math.floor(Math.random() * n);
export const SETS = [
  { id: 'f2l', file: 'F2L', name: 'F2L', view: 'iso', what: 'first two layers', end: () => randomState({ corners: LLC, edges: LLE }), done: f2lSolved },
  { id: 'oll', file: 'OLL', name: 'OLL', view: 'top', what: 'orient the last layer', end: () => randomState({ corners: LLC, edges: LLE, co: false, eo: false }), done: (s) => f2lSolved(s) && isLLOriented(s) },
  { id: 'pll', file: 'PLL', name: 'PLL', view: 'top', what: 'permute the last layer', arrows: true, end: () => C.solved(), done: (s, auf) => (auf ? C.isSolved(s) : f2lSolved(s) && llSolvedModAUF(s)) },
  { id: 'coll', file: 'COLL', name: 'COLL', view: 'top', what: 'corners when the edges are oriented', end: () => randomState({ edges: LLE, eo: false }), done: (s) => f2lSolved(s) && isLLOriented(s) && llCornersSolved(s) },
  { id: 'zbll', file: 'ZBLL', name: 'ZBLL', view: 'top', what: 'whole last layer when the edges are oriented', end: () => C.solved(), done: (s, auf) => (auf ? C.isSolved(s) : f2lSolved(s) && llSolvedModAUF(s)) },
  { id: 'wv', file: 'Winter-Variation', name: 'WV', view: 'iso', what: 'last pair + corner orientation', end: () => randomState({ corners: LLC, edges: LLE, co: false, eo: false }), done: (s) => f2lSolved(s) && isLLOriented(s) },
];
export const setById = (id) => SETS.find((s) => s.id === id);
const centresHome = (s) => [4, 13, 22, 31, 40, 49].every((i, f) => s[i] === f);

// ---------------------------------------------------------------- algs ↔ states
export const cleanAlg = (a) => String(a).replace(/[()[\]{},]/g, ' ').replace(/[’‘`´]/g, "'").replace(/([URFDLB])w/g, (_, f) => f.toLowerCase()).replace(/(\d)'/g, '$1').replace(/([A-Za-z])3/g, "$1'").replace(/\s+/g, ' ').trim();
const spins = new Map();
/** the state an alg starts from, if it should leave `end` (both with centres home; net rotations are handled) */
export function startFrom(alg, end = C.solved()) {
  const inv = C.invertAlg(C.parseAlg(cleanAlg(alg)));
  let rot = spins.get(alg);
  if (rot === undefined) { rot = C.ROTATIONS.find((r) => centresHome(C.applyAlg(C.applyAlg(C.solved(), r.alg), inv))).alg; spins.set(alg, rot); }
  return C.applyAlg(C.applyAlg(end, rot), inv);
}
/** leading U turns only set the angle: "U2 R U …" → { pre: "U2", alg: "R U …" } */
export function splitAuf(alg) { const t = cleanAlg(alg).split(' '); let i = 0; while (i < t.length - 1 && /^U/.test(t[i])) i++; return { pre: t.slice(0, i).join(' '), alg: t.slice(i).join(' ') }; }

/** the picture of a case from the angle an alg starts at, with the final U turn that moves the fewest pieces */
export function showState(set, alg) {
  const base = splitAuf(alg).alg; if (set !== 'pll') return startFrom(base);
  let best = null; for (let b = 0; b < 4; b++) { const s = startFrom(base, b ? C.apply(C.solved(), 'U', b) : C.solved()), c = toCubies(s), n = [0, 1, 2, 3].filter((i) => c.cp[i] !== i).length + [0, 1, 2, 3].filter((i) => c.ep[i] !== i).length; if (!best || n < best.n) best = { n, s }; }
  return best.s;
}

const ySpin = ['', 'y', 'y2', "y'"], recolour = (s) => { const m = []; [4, 13, 22, 31, 40, 49].forEach((i, f) => { m[s[i]] = f; }); return s.map((c) => m[c]); };
const SLOT_C = [4, 5, 6, 7], SLOT_E = [8, 9, 10, 11]; // FR FL BL BR
export const SLOTS = ['FR', 'FL', 'BL', 'BR'];
/** which of the four slots isn't solved (0 FR, 1 FL, 2 BL, 3 BR), or -1 */
export function openSlot(s) { const c = toCubies(s); return SLOT_C.findIndex((p, k) => c.cp[p] !== p || c.co[p] || c.ep[SLOT_E[k]] !== SLOT_E[k] || c.eo[SLOT_E[k]]); }
function slotKey(s, mask) {
  const k = openSlot(s); if (k < 0) return 'solved';
  const turned = k ? recolour(C.applyAlg(s, ySpin[(4 - k) % 4])) : s; let best = null;
  const fr = openSlot(turned); if (fr !== 0) { const alt = recolour(C.applyAlg(s, ySpin[k])); if (openSlot(alt) === 0) return slotKey(alt, mask); return null; }
  for (let a = 0; a < 4; a++) {
    const u = a ? C.apply(turned, 'U', a) : turned, c = toCubies(u), pc = c.cp.indexOf(4), pe = c.ep.indexOf(8);
    const key = `${pc}${c.co[pc]}/${pe}${c.eo[pe]}${mask ? `/${LL_IDX.map((i) => (u[i] === 0 ? 'x' : '.')).join('')}` : ''}`;
    if (best === null || key < best) best = key;
  }
  return best;
}
export function keyOf(set, s) {
  if (set === 'f2l') return f2lKeyOk(s) ? slotKey(s, false) : null;
  if (set === 'wv') return f2lKeyOk(s) ? slotKey(s, true) : null;
  if (!f2lSolved(s)) return null;
  const k = llKeys(s); return set === 'oll' ? k.oll : set === 'coll' ? k.coll : k.full;
}
// the cross and three other slots must be untouched
function f2lKeyOk(s) { const c = toCubies(s); if ([4, 5, 6, 7].some((e) => c.ep[e] !== e || c.eo[e])) return false; return SLOT_C.filter((p, k) => c.cp[p] !== p || c.co[p] || c.ep[SLOT_E[k]] !== SLOT_E[k] || c.eo[SLOT_E[k]]).length <= 1; }
const KEYS = { oll: 1, f2l: 1, wv: 1 }; // how many of the 4 final U turns look different
/** in how many ways this case turns up: distinct pictures over the angles before and after */
function ways(set, s) {
  const seen = new Set(), LL = LL_IDX;
  for (let a = 0; a < 4; a++) {
    const u = a ? C.apply(s, 'U', a) : s;
    if (set === 'f2l') { const c = toCubies(u), k = openSlot(s); seen.add(`${c.cp.indexOf(4 + k)}${c.co[c.cp.indexOf(4 + k)]}/${c.ep.indexOf(8 + k)}${c.eo[c.ep.indexOf(8 + k)]}`); continue; }
    if (set === 'oll' || set === 'wv') { seen.add(LL.map((i) => (u[i] === 0 ? 'x' : '.')).join('')); continue; }
    for (let b = 0; b < 4; b++) { const order = [2, 1, 5, 4], m = [0, 1, 2, 3, 4, 5]; order.forEach((f, i) => { m[f] = order[(i + b) % 4]; }); seen.add(LL.map((i) => (set === 'coll' && [1, 3, 5, 7, 10, 19, 37, 46].includes(i) ? (u[i] === 0 ? 'x' : '.') : m[u[i]])).join('')); }
  }
  return seen.size;
}

// ---------------------------------------------------------------- loading
const loaded = {};
/** → { id, name, …, cases: [{ id, name, sub, algs: [{ alg, note, slot }], state, key, odds }], byKey, problems } */
export function loadSet(id) {
  return (loaded[id] ||= (async () => {
    const meta = setById(id), src = await (await fetch(new URL(`../camera/data/algs/${meta.file}.json`, import.meta.url))).json();
    const byKey = new Map(), problems = [], cases = [];
    for (const [name, c] of Object.entries(src.cases)) {
      const algs = Object.entries(c.algs).map(([alg, x]) => ({ alg, note: x.note || '' })), cs = { id: `${id}/${name}`, set: id, name: nice(id, name), short: short(id, name), sub: c.subset, algs, key: null };
      for (const a of algs) {
        let s; try { s = startFrom(a.alg); } catch { problems.push(`${name}: can't read "${a.alg}"`); a.bad = true; continue; }
        const key = keyOf(id, s); if (id === 'f2l' || id === 'wv') { a.slot = Math.max(0, openSlot(s)); if (/^(Front|Back) (Right|Left)$/.test(a.note)) a.note = ''; }
        if (key === null || (cs.key !== null && key !== cs.key)) { problems.push(`${name}: "${a.alg}" doesn't solve it`); a.bad = true; continue; }
        if (cs.key === null) { cs.key = key; cs.state = showState(id, a.alg); }
      }
      cs.algs = algs.filter((a) => !a.bad); if (byKey.has(cs.key)) problems.push(`${name} = ${byKey.get(cs.key).name}`); byKey.set(cs.key, cs);
      cs.odds = ways(id, cs.state); cases.push(cs);
    }
    const all = cases.reduce((a, c) => a + c.odds, 0), skip = { oll: 1, pll: 4, coll: 0, zbll: 4 }[id] || 0;
    for (const c of cases) c.odds /= all + skip;
    return { ...meta, cases, subs: src.subsets, byKey, problems, byId: new Map(cases.map((c) => [c.id, c])) };
  })());
}
const NICK = { 'OLL 21': 'H', 'OLL 22': 'Pi', 'OLL 23': 'Headlights', 'OLL 24': 'Chameleon', 'OLL 25': 'Bowtie', 'OLL 26': 'Antisune', 'OLL 27': 'Sune', 'OLL 20': 'Checkers', 'OLL 28': 'Stealth', 'OLL 45': 'T', 'OLL 33': 'Key' };
const nice = (id, n) => (NICK[n] ? `${n} · ${NICK[n]}` : n);
const short = (id, n) => (id === 'pll' ? n.replace(' perm', '') : id === 'oll' ? n.replace('OLL ', '') : n.replace(/^(F2L|ZBLL|WV) /, ''));

/** your own alg: { ok, alg } or { ok: false, why } */
export function checkOwn(set, cs, text) {
  const alg = cleanAlg(text); let s;
  try { if (!C.parseAlg(alg).length) throw 0; s = startFrom(alg); } catch { return { ok: false, why: 'That isn’t an alg I can read.' }; }
  const key = keyOf(set.id, s);
  if (key === cs.key) return { ok: true, alg, slot: set.id === 'f2l' || set.id === 'wv' ? Math.max(0, openSlot(s)) : undefined };
  const other = key && set.byKey.get(key);
  return { ok: false, why: other ? `That alg solves ${other.name}, not this case.` : key === null ? 'That alg breaks the first two layers.' : `That alg solves something else, not a ${set.name} case in this set.` };
}

// ---------------------------------------------------------------- drills
/** A random cube with this case on it: { state, pre (U turns before the alg), alg }. Everything else is mixed up. */
export function deal(set, cs, alg, { angle = true } = {}) {
  const base = splitAuf(alg).alg; let end = set.end(); if (angle) { const b = rnd(4); if (b) end = C.apply(end, 'U', b); }
  let state = startFrom(base, end); const a = angle ? rnd(4) : 0; if (a) state = C.apply(state, 'U', a);
  return { state, pre: ['', "U'", 'U2', 'U'][a], alg: base, end };
}
/** the U turn that finishes it after the alg */
export const lastAuf = (end) => ['', 'U', 'U2', "U'"].find((m) => C.isSolved(m ? C.applyAlg(end, m) : end)) ?? '';
/** states passed on the way through an alg, with its tokens: what a cube shows after each */
export function pathOf(state, tokens) {
  let ori = 0, s = state; const out = [s];
  for (const t of tokens) { const r = reported(t, ori); ori = r.end; for (const x of r.turns) s = C.apply(s, x.m[0], x.m.length > 1 ? -1 : 1); out.push(s); }
  return out;
}

// ---------------------------------------------------------------- which alg was that?
const AX = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
/** quarter turns → a canonical list: parallel turns merged and sorted, half turns without a direction */
export function canon(turns) {
  const g = []; // groups of parallel turns
  for (const m of turns) {
    const f = m[0], a = m.length > 1 ? 3 : 1; let last = g[g.length - 1];
    if (!last || last.ax !== AX[f]) { last = { ax: AX[f], t: {} }; g.push(last); }
    last.t[f] = ((last.t[f] || 0) + a) % 4; if (!last.t[f]) delete last.t[f]; if (!Object.keys(last.t).length) g.pop();
  }
  return g.map((x) => Object.keys(x.t).sort().map((f) => f + x.t[f]).join(''));
}
const isAuf = (g) => /^U\d$/.test(g);
/** without the U turns at either end, also when they're done together with a D turn */
export const trim = (c) => { let a = 0, b = c.length; while (a < b && isAuf(c[a])) a++; while (b > a && isAuf(c[b - 1])) b--; const l = c.slice(a, b), cut = (g) => (/^D\dU\d$/.test(g) ? g.slice(0, 2) : g); if (l.length) { l[0] = cut(l[0]); l[l.length - 1] = cut(l[l.length - 1]); } return l; };
const algCanon = new Map();
export const canonOf = (alg) => { if (!algCanon.has(alg)) algCanon.set(alg, trim(canon(reported(splitAuf(alg).alg, 0).turns.map((x) => x.m)))); return algCanon.get(alg); };
