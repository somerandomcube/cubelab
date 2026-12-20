// An alg against the cube in front of you: which U turn to start and end with, how it falls apart into
// triggers, and how far through it you are. Only states are compared, so it doesn't matter how you turn
// something (a wide R or an L with a rotation), from which side you start, or which listed alg you use.

import * as C from '../camera/cube/cube.js';
import { ORI } from '../smart/quat.js';
import { reported } from '../smart/human.js';

const AX = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 }, AUF = ['', 'U', 'U2', "U'"], q = (m) => (m.length > 1 ? 3 : 1);
const FRONTS = ['', 'y', "y'", 'y2'].map((a) => ORI.findIndex((o) => o.alg === a)), ID = Uint8Array.from({ length: 54 }, (_, i) => i);
const turn = (s, m) => C.apply(s, m[0], m.length > 1 ? -1 : 1), through = (s, g) => { const o = new Uint8Array(54); for (let i = 0; i < 54; i++) o[i] = s[g[i]]; return o; };
/** the U turn (0–3 quarter turns) that solves it, or -1 */
export const finish = (s) => { for (let b = 0; b < 4; b++) if (C.isSolved(b ? C.apply(s, 'U', b) : s)) return b; return -1; };

/** quarter turns in a row → faces turned: R R is one, and so is each half of a slice */
export function countMoves(turns) { let n = 0, was = null, same = 0; for (const t of turns) { const m = t.m || t; if (m === was && same < 2) same++; else { n++; was = m; same = 1; } } return n; }
/** a list of quarter turns as one word, without the U turns at its ends: equal words are the same alg */
export function turnWord(turns) {
  const g = []; for (const t of turns) { const m = t.m || t; let l = g[g.length - 1]; if (!l || l.ax !== AX[m[0]]) g.push(l = { ax: AX[m[0]], t: {} }); l.t[m[0]] = ((l.t[m[0]] || 0) + q(m)) % 4; if (!l.t[m[0]]) delete l.t[m[0]]; if (!Object.keys(l.t).length) g.pop(); }
  const w = g.map((x) => Object.keys(x.t).sort().map((f) => f + x.t[f]).join('')); while (w.length && /^U\d$/.test(w[0])) w.shift(); while (w.length && /^U\d$/.test(w[w.length - 1])) w.pop(); return w.join(' ');
}
/** what people type → something to read */
export const tidy = (a) => String(a).replace(/[’‘`´]/g, "'").replace(/[[\]{},]/g, ' ').replace(/([URFDLB])w/g, (_, f) => f.toLowerCase()).replace(/([A-Za-z])3'/g, '$1').replace(/([A-Za-z])3/g, "$1'").replace(/2'/g, '2').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- one alg, without its U turns
const shapes = new Map();
function shape(alg) {
  if (shapes.has(alg)) return shapes.get(alg);
  const list = []; let b = 0, open = 0; for (const t of tidy(alg).match(/[()]|[^\s()]+/g) || []) { if (t === '(') open = ++b; else if (t === ')') open = 0; else list.push({ text: t, move: C.parseMove(t), b: open }); }
  while (list.length && /^[Uy]/.test(list[0].text)) list.shift(); // they only set the angle, which is worked out below
  const units = []; let pre = '';
  for (const x of list) { if (C.isRotation(x.move.face)) { pre += x.text + ' '; continue; } units.push({ text: pre + x.text, rot: pre, b: x.b }); pre = ''; }
  const sides = FRONTS.map((ori) => { let o = ori, i = -1; const t = units.map(() => []); for (const x of list) { const r = reported([x.move], o); o = r.end; if (C.isRotation(x.move.face)) continue; t[++i] = r.turns.map((y) => y.m); } return t; });
  // and the U turns at the end: stop where one U turn would finish it
  let s = C.solved(); for (const m of sides[0].flat().reverse()) s = turn(s, m.length > 1 ? m[0] : m + "'");
  let n = 0; while (n < units.length && finish(s) < 0) for (const m of sides[0][n++]) s = turn(s, m);
  units.length = n; for (const t of sides) t.length = n;
  const out = { units: triggers(units), sides, gather: sides.map((t) => t.flat().reduce(turn, ID)) }; shapes.set(alg, out); return out;
}

// ---------------------------------------------------------------- triggers: the pieces your hands already know
const back = (a) => (a.endsWith("'") ? a.slice(0, -1) : a.endsWith('2') ? a : a + "'");
function price(u, brackets) {
  const t = u.map((x) => x.text.split(' ').pop()), n = t.length, whole = u[0].b && u.every((x) => x.b === u[0].b) && brackets[u[0].b] === n;
  if (whole) return n > 5 ? 1.2 : 0.4; if (u.some((x) => x.b !== u[0].b)) return 9; if (u.slice(1).some((x) => x.rot)) return 6; // a regrip starts a new one
  const pair = (a, b) => t[a] === back(t[b]) && t[a][0] !== t[a + 1][0];
  if (n === 4 && pair(0, 2) && pair(1, 3)) return 0.9; // R U R' U', R' F R F'
  if (n === 3 && pair(0, 2)) return 1; if (n === 4 && (pair(0, 2) || pair(1, 3)) && /^U/.test(pair(0, 2) ? t[3] : t[0])) return 1.45; if (n === 4 && pair(0, 3)) return 1.5; if (n === 5 && pair(0, 4)) return 2.1;
  return [0, 1.7, 1.75, 1.9, 2.2, 3, 4.2][n] ?? 9;
}
function triggers(units) {
  const n = units.length, best = [0], from = [0], brackets = {}; for (const u of units) if (u.b) brackets[u.b] = (brackets[u.b] || 0) + 1;
  for (let j = 1; j <= n; j++) { best[j] = Infinity; for (let i = Math.max(0, j - 12); i < j; i++) { const c = best[i] + price(units.slice(i, j), brackets); if (c < best[j]) { best[j] = c; from[j] = i; } } }
  const cuts = []; for (let j = n; j > 0; j = from[j]) cuts.unshift(from[j]); return units.map((u, i) => ({ text: u.text, trig: cuts.filter((c) => c <= i).length }));
}

// ---------------------------------------------------------------- the ways through a case
/**
 * Every way these algs solve this state: from each of the four sides, with the U turns it needs.
 * The first one is for the first alg, held as you are, with the shortest U turns.
 * → [{ alg, front, units: [{ text, trig, need }], path: [state after 0, 1, 2 … units], turns }]  trig 0 = the U turn before, -1 = after
 */
export function waysFor(state, algs) {
  const out = [];
  algs.forEach((alg, rank) => {
    let sh; try { sh = shape(alg); } catch { return; }
    for (let f = 0; f < 4; f++) for (let a = 0; a < 4; a++) {
      const s0 = a ? C.apply(state, 'U', a) : state, b = finish(through(s0, sh.gather[f])); if (b < 0) continue;
      const u = []; if (a) u.push({ text: AUF[a], trig: 0, t: a === 3 ? ["U'"] : Array(a).fill('U') }); sh.units.forEach((x, i) => u.push({ ...x, t: sh.sides[f][i] })); if (b) u.push({ text: AUF[b], trig: -1, t: b === 3 ? ["U'"] : Array(b).fill('U') });
      const path = [state]; for (const x of u) { path.push(x.t.reduce(turn, path[path.length - 1])); x.ax = AX[x.t[0][0]]; x.need = {}; for (const m of x.t) x.need[m[0]] = ((x.need[m[0]] || 0) + q(m)) % 4; }
      const turns = u.flatMap((x) => x.t); out.push({ alg, rank, front: f, units: u, path, turns, moves: countMoves(turns), cost: rank * 100 + (f ? 10 + f : 0) + [0, 1, 2, 1][a] + [0, 1, 2, 1][b] });
    }
  });
  return out.sort((x, y) => x.cost - y.cost);
}

/** Where you are in those ways, turn by turn. */
export class Follow {
  constructor(ways) { this.all = ways.map((way) => ({ way, at: 0, off: [], ok: true })); this.cur = this.all[0]; this.lost = false; }
  move(m, state) {
    for (const x of this.all) step(x, m, state);
    if (!this.cur.ok) { const r = this.all.filter((x) => x.ok).sort((a, b) => b.at - a.at || a.way.cost - b.way.cost)[0] || this.all.reduce((a, b) => (b.off.length < a.off.length || (b.off.length === a.off.length && b.at > a.at) ? b : a), this.cur); this.lost = !r.ok; this.cur = r; } else this.lost = false;
    return this.cur;
  }
  get way() { return this.cur.way; } get at() { return this.cur.at; }
  /** in the middle of a half turn or a slice */
  get half() { return this.cur.ok && this.cur.off.length > 0; }
  /** the turns that undo what went wrong */
  undo() { return this.cur.off.slice().reverse().flatMap((g) => Object.entries(g.t).map(([f, a]) => f + ['', "'", '2', ''][a])); }
}
function step(x, m, state) {
  const { path, units } = x.way;
  for (let d = 0; d < path.length; d++) for (const i of d ? [x.at + d, x.at - d] : [x.at]) if (i >= 0 && i < path.length && C.equal(path[i], state)) { x.at = i; x.off = []; x.ok = true; return; }
  const ax = AX[m[0]]; let l = x.off[x.off.length - 1]; if (!l || l.ax !== ax) x.off.push(l = { ax, t: {} });
  l.t[m[0]] = ((l.t[m[0]] || 0) + q(m)) % 4; if (!l.t[m[0]]) delete l.t[m[0]]; if (!Object.keys(l.t).length) x.off.pop();
  // part of a half turn or a slice, or the second of two opposite layers first, is on the way
  const u = units[x.at], v = units[x.at + 1]; x.ok = false; if (!u || x.off.length !== 1 || x.off[0].ax !== u.ax) return;
  const fits = (need) => Object.entries(x.off[0].t).every(([f, a]) => need[f] === a || need[f] === 2), both = { ...u.need };
  if (v && v.ax === u.ax) for (const f in v.need) both[f] = ((both[f] || 0) + v.need[f]) % 4; x.ok = fits(u.need) || fits(both);
}
/** the quarter turns the cube sees for an alg, without the U turns at its ends, started from one of the four sides */
export const coreTurns = (alg, side = 0) => shape(alg).sides[side].flat();
