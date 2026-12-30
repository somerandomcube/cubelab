// What happened in a blind solve: replays the cube's own turns and works out which letters were really
// shot, whatever algs and cycle breaks you use, and what went wrong.
//
// Every target has one exact effect on the cube (the BLD page's methods: M2, Old Pochmann, Orozco,
// Eka, 3-style). From the scrambled state we look for the next moment the cube is exactly one target
// further; that stretch of turns was that letter. If no target fits, we try each single slip (a turn
// the wrong way, a missing or extra turn, a slice or a regrip) and see which one makes the rest fit.

import { applyMoves, applyPerm, invertPerm, permOf, compose, identity, expand } from '../bld/cube.js';
import { TYPE, PIECE, piecesOf, aligned, stickerName, pieceName, SPEFFZ_ORDER, ROTATIONS, slotOf } from '../bld/pieces.js';
import { tau, ALG, PLL } from '../bld/algbank.js';
import { solveBLD, planOP, prepareCube } from '../bld/methods.js';
import { bldSettings, configFor, memoFor } from '../sprint/memo3.js';
import { turnsOf } from './recon.js';

const CENT = [4, 13, 22, 31, 40, 49], F = 'URFDLB';
const COLOR = { U: 'white', D: 'yellow', F: 'green', B: 'blue', R: 'red', L: 'orange' };
const ROT = ROTATIONS.map((r) => ({ moves: r, perm: permOf(r) }));
const str = (s) => String.fromCharCode(...s);
/** the state seen with every centre at home (all a smart cube can tell) */
export function norm(s) {
  if (CENT.every((c) => s[c] === c)) return s;
  const r = ROT.find(({ perm }) => CENT.every((c) => perm[c] === s[c]));
  return applyPerm(s, r.perm);
}
const key = (s) => str(norm(s));
const SOLVED = str(identity());

const sigmaM2 = compose(permOf(['M2']), tau(slotOf('DF'), slotOf('UB'))), MSL = new Set(['UF', 'FU', 'DB', 'BD'].map(slotOf));
const opPlan = new Map();
const planFor = (t, b, h) => { const k = `${t}${b}/${h}`; if (!opPlan.has(k)) opPlan.set(k, planOP(t, b, h)); return opPlan.get(k); };

let unitCache = { k: '' };
/** every effect one step can have: units[type][0 | 1] = after an even / odd number of letters of that type */
export function unitsFor(cfg) {
  const k = JSON.stringify([cfg.c, cfg.e]); if (unitCache.k === k) return unitCache.u;
  const u = { c: [[], []], e: [[], []], p: [] };
  for (const t of ['e', 'c']) {
    const { method, buffer: b, helper: h } = cfg[t], targets = SPEFFZ_ORDER[t].filter((x) => PIECE[x] !== PIECE[b]);
    const side = method === 'op' ? planFor(t, b, h).side : null;
    for (const odd of [0, 1]) {
      for (const x of targets) {
        if (method === 'op') u[t][odd].push({ t, x: [x], perm: compose(tau(b, x), side) });
        else if (method === 'm2') u[t][odd].push({ t, x: [odd && MSL.has(x) ? sigmaM2[x] : x], perm: compose(tau(b, x), sigmaM2) });
        else if (method === 'orozco' && PIECE[x] !== PIECE[h]) u[t][odd].push({ t, x: [x], perm: odd ? compose(tau(b, h), tau(b, x)) : compose(tau(b, x), tau(b, h)) });
      }
      // two letters in one alg: Eka, 3-style, or a comm thrown into any method
      for (const x of targets) for (const y of targets) {
        if (x === y) continue;
        const perm = compose(tau(b, x), tau(b, y)); u[t][odd].push({ t, x: [x, y], perm, pair: true });
      }
    }
  }
  // parity: the method's own algs, and every PLL that swaps two corners and two edges
  for (const a of [ALG.M2parity, ALG.OPparity]) u.p.push({ t: 'p', x: [], perm: permOf(expand(a)), name: a === ALG.M2parity ? 'M2 parity' : 'parity' });
  for (const [n, a] of Object.entries(PLL)) for (const pre of ['', 'U', 'U2', "U'"]) for (const auf of ['', 'U', 'U2', "U'"]) {
    const perm = permOf(expand([pre, a, auf].filter(Boolean).join(' '))); if (!/^(U[ab]|H|Z|A[ab]|E)$/.test(n)) u.p.push({ t: 'p', x: [], perm, name: `${n} perm` });
  }
  unitCache = { k, u }; return u;
}

// turns as faces of the cube the way you hold it, e.g. ["R", "U'"]
function asHeld(turns, holdColors) {
  const to = {}; for (const f of F) to[f] = F.split('').find((g) => holdColors[g] === COLOR[f]);
  return turns.map((x) => to[x.m[0]] + x.m.slice(1));
}
const rotated = ROT.map(({ moves, perm }) => { const m = {}; for (const f of F) m[f] = F[(perm[F.indexOf(f) * 9 + 4] / 9) | 0]; return { moves, map: (t) => m[t[0]] + t.slice(1) }; });

/** the simplest reading of the turns as whole letters, from hand state H0: fewest letters that use up
    every turn, or (when they don't all fit) the one that gets furthest. */
function parse(list, H0, units, count = { e: 0, c: 0 }, limit = 260) {
  const S = [norm(H0)]; for (const m of list) S.push(applyMoves(S[S.length - 1], [m]));
  const at = new Map(); S.forEach((s, i) => { const k = str(s); if (!at.has(k)) at.set(k, []); at.get(k).push(i); });
  // a last turn there and back (R R', often the end of a setup) changes nothing: the letters are complete before it
  const last = str(S[list.length]), all = (i) => i === list.length || (list.length - i <= 4 && str(S[i]) === last);
  const open = [{ i: 0, H: H0, units: [], count, cost: 0 }], seen = new Map(); let best = open[0];
  while (open.length && limit-- > 0) {
    let q = 0; for (let k = 1; k < open.length; k++) if (open[k].cost < open[q].cost || (open[k].cost === open[q].cost && open[k].i > open[q].i)) q = k;
    const n = open.splice(q, 1)[0];
    if (n.i > best.i) best = n;
    if (all(n.i)) { best = n; break; }
    for (const t of ['e', 'c', 'p']) for (const u of t === 'p' ? units.p : units[t][n.count[t] % 2]) {
      const N = applyPerm(n.H, u.perm), js = at.get(key(N)), j = js && js.find((v) => v > n.i); if (j === undefined) continue;
      // a pair costs more than two single letters, so a half-done M2 alg isn't read as one
      // nor is a stretch of several algs one letter that has the same effect: a letter takes 4–23 turns, a parity alg about 12
      const cost = n.cost + (t === 'p' ? 1.4 : u.pair ? 2.6 : 1) + 0.1 * Math.max(0, j - n.i - 25) + (n.units.length && t !== 'p' && n.units[n.units.length - 1].t !== t ? 0.3 : 0);
      const cnt = t === 'p' ? n.count : { ...n.count, [t]: n.count[t] + u.x.length }, k = `${j}|${cnt.e % 2}${cnt.c % 2}|${str(N)}`;
      if (seen.has(k) && seen.get(k) <= cost) continue; seen.set(k, cost);
      open.push({ i: j, H: N, units: [...n.units, { ...u, from: n.i, to: j, H: n.H, count: n.count }], count: cnt, cost });
    }
  }
  return { ...best, states: S, done: all(best.i), solved: str(S[S.length - 1]) === SOLVED };
}

const inv = (m) => (m.length > 1 ? m[0] : m + "'");
const SLICE = [['M', "M'"], ["R'", 'L', "x'"], ['R', "L'", 'x'], ['E', "E'"], ['U', "D'", "y'"], ["U'", 'D', 'y'], ['S', "S'"], ["F'", 'B', 'z'], ['F', "B'", "z'"]];
// doing slice X turns the centres; the cube reports two outer turns and the rest is named differently
const slices = [0, 3, 6].flatMap((k) => [0, 1].map((d) => ({ name: SLICE[k][d], outer: SLICE[k + 1 + d].slice(0, 2), rot: SLICE[k + 1 + d][2] })));
{ // work out the outer turns and renaming from the cube model itself instead of trusting the table
  for (const s of slices) {
    const want = permOf([s.name]);
    search: for (const a of F) for (const b of F) for (const da of ['', "'"]) for (const db of ['', "'"]) {
      if (a >= b) continue; const outer = [a + da, b + db], p = permOf(outer), r = rotated.find(({ moves }) => str(compose(p, permOf(moves))) === str(want));
      if (r) { s.outer = outer; s.r = r; break search; }
    }
  }
}
// after slice s (or an extra regrip), a layer called X in your hand is reported under another name
const invert = (r) => rotated.find((q) => F.split('').every((f) => q.map(r.map(f)) === f));

/** one slip that makes the turns after `from` fit again: { k, why, list, res } or null */
function findSlip(list, H, units, count) {
  const goal = new Set(); for (const t of ['e', 'c']) for (const u of units[t][count[t] % 2]) goal.add(key(applyPerm(H, u.perm))); for (const u of units.p) goal.add(key(applyPerm(H, u.perm))); goal.add(key(H));
  const start = norm(H), pre = [start], win = Math.min(list.length, 34); for (let k = 0; k < win; k++) pre.push(applyMoves(pre[k], [list[k]]));
  const tries = [];
  const test = (k, ins, del, re, why, cost) => { // the corrected turns: list[0..k) + ins + renamed list[k + del..]
    let s = pre[k]; for (const m of ins) s = applyMoves(s, [m]);
    const tail = list.slice(k + del, k + del + 32);
    let n = -1; if (goal.has(str(s)) && str(s) !== str(start)) n = 0;
    for (let q = 0; q < tail.length && n < 0; q++) { s = applyMoves(s, [re ? re.map(tail[q]) : tail[q]]); if (goal.has(str(s)) && str(s) !== str(start)) n = q + 1; }
    if (n >= 0) tries.push({ k, ins, del, re, why, cost });
  };
  for (let k = 0; k <= win; k++) {
    const m = list[k], prev = list[k - 1];
    if (m) {
      test(k, [inv(m)], 1, null, { kind: 'reverse', did: m, want: inv(m) }, 1);
      if (m !== prev) test(k, [], 1, null, { kind: 'extra', did: m }, 1.2);
      const n = list[k + 1];
      if (n) for (const s of slices) if (s.outer.includes(m) && s.outer.includes(n) && m !== n) { // a slice too many, or the wrong way
        test(k, [], 2, s.r, { kind: 'extra', did: s.name }, 1.3); const o = slices.find((z) => z.name === inv(s.name));
        test(k, o.outer, 2, double(s.r), { kind: 'reverse', did: s.name, want: o.name }, 1.1);
      }
    }
    for (const f of F) for (const d of ['', "'"]) if (f + d !== inv(m || '?') && f + d !== inv(prev || '?')) test(k, [f + d], 0, null, { kind: 'missing', want: f + d }, prev === f + d || m === f + d ? 1.15 : 1.5);
    for (const f of F) test(k, [f, f], 0, null, { kind: 'missing', want: `${f}2` }, 1.7);
    for (const s of slices) test(k, s.outer, 0, invert(s.r), { kind: 'missing', want: s.name }, 1.6);
    if (k) for (const r of rotated) if (r.moves.length) test(k, [], 0, r, { kind: 'regrip' }, 2.2 + r.moves.length * 0.1);
  }
  let best = null;
  tries.sort((a, b) => a.cost - b.cost);
  for (const t of tries.slice(0, 120)) {
    const fixed = [...list.slice(0, t.k), ...t.ins, ...list.slice(t.k + t.del).map((m) => (t.re ? t.re.map(m) : m))], res = parse(fixed, H, units, count, 90);
    const score = (res.solved ? 1000 : 0) + (res.done ? 100 : 0) + res.units.length * 10 + (10 * res.i) / Math.max(1, fixed.length) - t.cost * 3;
    if (res.units.length && (!best || score > best.score)) best = { ...t, score, res, fixed };
    if (best && best.res.solved && best.cost <= t.cost - 0.4) break;
  }
  // one letter that happens to fit isn't proof: the rest has to fit too
  return best && (best.res.done || best.res.units.length >= 2) ? best : null;
}
const double = (r) => rotated.find((q) => F.split('').every((f) => q.map(f) === r.map(r.map(f))));

// ---- letters against what the cube needed
function shoot(state, type, buffer, xs) {
  const v = state.slice(), bp = aligned(buffer);
  for (const x of xs) { const xp = aligned(x); bp.forEach((b, k) => { const t = v[b]; v[b] = v[xp[k]]; v[xp[k]] = t; }); }
  return v;
}
const partSolved = (v, type) => piecesOf(type).every((pc) => pc.every((s) => v[s] === s));
function leftOver(v, type, buffer) { // letters still to shoot
  const xs = [], s = v.slice(); let w = s;
  for (let g = 0; g < 30 && !partSolved(w, type); g++) {
    let x = w[buffer]; if (PIECE[x] === PIECE[buffer]) x = piecesOf(type).filter((pc) => !pc.includes(buffer)).find((pc) => pc.some((q) => w[q] !== q))?.[0]; if (x === undefined) break;
    xs.push(x); w = shoot(w, type, buffer, [x]);
  }
  return xs;
}
function judge(part, done, name) { // done: the slots shot, in order
  const { type, buffer, state } = part, ok = (xs) => partSolved(shoot(state, type, buffer, xs), type), L = (x) => name[x];
  if (ok(done)) return null;
  const left = leftOver(shoot(state, type, buffer, done), type, buffer), all = SPEFFZ_ORDER[type].filter((x) => PIECE[x] !== PIECE[buffer]);
  const what = type === 'e' ? 'edge' : 'corner', nth = (i) => `${what} letter ${i + 1}`;
  for (let i = 0; i + 1 < done.length; i++) { const t = [...done]; [t[i], t[i + 1]] = [t[i + 1], t[i]]; if (ok(t)) return { cause: 'memo', text: `You swapped two ${what} letters: you shot ${L(done[i])}${L(done[i + 1])}, the cube needed ${L(t[i])}${L(t[i + 1])}.` }; }
  for (let i = 0; i < done.length; i++) for (const x of all) if (x !== done[i]) { const t = [...done]; t[i] = x; if (ok(t)) return PIECE[x] === PIECE[done[i]] ? { cause: 'trace', text: `Right piece, wrong sticker: ${nth(i)} was ${L(done[i])} (${stickerName(done[i])}), the cube needed ${L(x)} (${stickerName(x)}).` } : { cause: 'memo', text: `Wrong letter: ${nth(i)} was ${L(done[i])}, the cube needed ${L(x)}.` }; }
  for (let i = 0; i < done.length; i++) { const t = done.filter((_, q) => q !== i); if (ok(t)) return { cause: 'memo', text: `One letter too many: ${nth(i)} (${L(done[i])}) shouldn’t be there.` }; }
  for (let i = 0; i < done.length; i++) for (const x of all) { const t = [...done.slice(0, i), x, ...done.slice(i)]; if (ok(t)) return { cause: 'memo', text: `You skipped ${L(x)}, the ${nth(i).replace('letter', 'letter number')}.` }; }
  // follow the trace: the first letter that can't have been right
  let v = state, bad = -1, want = null;
  for (let i = 0; i < done.length; i++) { const x = v[buffer]; if (PIECE[x] !== PIECE[buffer] && x !== done[i]) { bad = i; want = x; break; } v = shoot(v, type, buffer, [done[i]]); }
  if (bad < 0) { const pcs = new Set(left.map((x) => PIECE[x])); const flip = pcs.size === 1 && left.length === 2; return flip ? { cause: 'trace', text: `You missed a ${type === 'e' ? 'flipped edge' : 'twisted corner'}: ${pieceName(left[0])} (${left.map(L).join('')}).` } : { cause: 'memo', text: `You stopped early: ${left.length} ${what} letter${left.length > 1 ? 's' : ''} never shot (${left.map(L).join('')}).` }; }
  return { cause: 'memo', text: `From ${nth(bad)} on it’s off: you shot ${L(done[bad])}, the cube needed ${L(want)}.` };
}

const pairUp = (xs) => xs.map((c, i) => (i && i % 2 === 0 ? ' ' : '') + c).join('');
export function offText(s) {
  const n = norm(s), c = piecesOf('c').filter((pc) => pc.some((x) => n[x] !== x)).length, e = piecesOf('e').filter((pc) => pc.some((x) => n[x] !== x)).length;
  return [e && `${e} edge${e > 1 ? 's' : ''}`, c && `${c} corner${c > 1 ? 's' : ''}`].filter(Boolean).join(' and ') || 'nothing';
}

/**
 * @param turns [{ m, t }] from the cube; memoMs = when execution began on the same clock
 * @returns { solved, cause: null | memo | trace | exec | parity | other, text, off, units, parts: [{ type, name, did, memo }] }
 */
export function checkBlind({ scramble, turns, memoMs = 0 }) {
  const st = bldSettings(), cfg = configFor(scramble, st), res = solveBLD(cfg), L = res.letter, units = unitsFor(cfg), memo = memoFor(scramble);
  const list = asHeld(turns, res.cube.holdColors), H0 = res.cube.rel;
  const first = parse(list, H0, units);
  const end = first.states[first.states.length - 1], off = first.solved ? '' : offText(end);
  let path = first.units, slip = null, rest = null, upTo = first.i;
  // the last "letters" before it broke may be accidents inside the broken alg: try from a little earlier too
  for (let back = 0; !first.done && back <= Math.min(2, first.units.length); back++) {
    const u = back ? first.units[first.units.length - back] : null, i = u ? u.from : first.i;
    const z = findSlip(list.slice(i), u ? u.H : first.H, units, u ? u.count : first.count); if (!z) continue;
    z.total = (z.res.solved ? 1000 : 0) + (z.res.done ? 100 : 0) - z.cost * 3 - (first.units.length - back) - z.res.cost + (z.res.done ? 0 : (40 * (i + z.res.i)) / list.length);
    if (!slip || z.total > slip.total + 0.5) { slip = z; rest = z.res; path = first.units.slice(0, first.units.length - back); upTo = i; }
  }
  const T = (i) => (i <= 0 ? memoMs : turns[Math.min(i, turns.length) - 1].t);
  const back = (f) => upTo + (f <= slip.k ? f : Math.max(slip.k, f - slip.ins.length + slip.del)); // a place in the corrected turns → in yours
  const all = [...path, ...(rest ? rest.units.map((u, i) => ({ ...u, from: back(u.from), to: Math.max(back(u.from) + 1, back(u.to)), bad: !i })) : [])].filter((u) => u.from < turns.length);
  const timed = all.map((u) => { const t0 = T(u.from), go = turns[u.from].t, t1 = T(u.to); return { bad: !!u.bad, t: u.t, l: u.t === 'p' ? 'parity' : u.x.map((x) => L[x]).join(''), x: u.x, pause: Math.max(0, Math.round(go - t0)), exec: Math.max(0, Math.round(t1 - go)), n: u.to - u.from }; });
  const shot = (list2, t) => list2.filter((u) => u.t === t).flatMap((u) => u.x);
  const every = rest ? [...path, ...rest.units] : path;
  const parts = memo.parts.map((p) => ({ type: p.type, name: p.name, memo: pairUp(p.letters), did: pairUp(shot(every, p.type).map((x) => L[x])) }));
  const out = { solved: first.solved, off, units: timed, parts, parity: memo.parity, cause: null, text: '', letters: path.length };
  if (first.solved) { out.text = 'Solved.'; return out; }
  const judged = () => { for (const p of memo.parts) { const j = judge(p, shot(every, p.type), L); if (j) return j; } return null; };
  if (first.done) {
    const j = judged();
    if (j) Object.assign(out, j); else Object.assign(out, { cause: 'parity', text: memo.parity.length ? `Every letter was right. Parity (${memo.parity.map((x) => x.name).join(', ')}) is what’s missing or wrong.` : 'Every letter was right, but there was a parity alg and this scramble has none.' });
    return out;
  }
  const before = path.length ? `after ${timed[path.length - 1].l}` : 'at the very first letter';
  if (slip) {
    const broke = rest.units[0], l = broke.t === 'p' ? 'the parity alg' : `${broke.t === 'e' ? 'edge' : 'corner'} ${broke.x.map((x) => L[x]).join('')}`;
    const an = (m) => (/^[FLRMSx]/i.test(m) ? 'an ' : 'a ') + m, w = slip.why, say = { reverse: `you did ${w.did} instead of ${w.want}`, extra: `there’s ${an(w.did)} too many`, missing: `${an(w.want)} is missing`, regrip: 'you didn’t turn the cube back to the right way round' }[w.kind];
    const j = rest.done && !rest.solved ? judged() : null;
    out.cause = broke.t === 'p' ? 'parity' : 'exec';
    out.text = `In ${l}, ${say}.${rest.solved ? ' Everything else was right: that one turn cost the solve.' : j ? ` Also: ${j.text}` : ''}`;
    out.slip = { letter: broke.x.map((x) => L[x]).join(''), type: broke.t, ...w }; out.only = !!rest.solved;
    return out;
  }
  const at = upTo, next = memo.parts.map((p) => ({ p, n: shot(path, p.type).length })).find(({ p, n }) => n < p.letters.length);
  out.cause = 'exec';
  out.text = `It went wrong ${before}, ${at} turns in${next ? `, where ${next.p.letters[next.n]} (${next.p.type === 'e' ? 'edge' : 'corner'} letter ${next.n + 1}) comes next` : ''}. It isn’t one slipped turn, so probably a wrong or half-finished alg.`;
  return out;
}

/** Letters one at a time (the letter flash): says the moment the asked letter is on the cube. */
export class LetterCheck {
  constructor() {
    const cfg = configFor(''), p = prepareCube('', cfg.scrOri, cfg.hold);
    this.units = unitsFor(cfg); this.colors = p.holdColors; this.H = identity(); this.S = identity(); this.want = null;
    this.letter = solveBLD(cfg).letter;
  }
  /** false when this letter has no single alg in your method */
  expect({ type, slot, pos }) { this.want = this.units[type][pos === 2 ? 1 : 0].find((u) => !u.pair && u.x[0] === slot) || null; return !!this.want; }
  /** → { ok: true } when it's done, { other: 'K' } when the cube now shows another letter, else null */
  move(m) {
    this.S = applyMoves(this.S, asHeld([{ m }], this.colors));
    const now = str(this.S), hit = (u) => key(applyPerm(this.H, u.perm)) === now;
    if (this.want && hit(this.want)) { this.H = applyPerm(this.H, this.want.perm); return { ok: true }; }
    for (const t of ['e', 'c']) { const u = this.units[t][this.want && this.want.t === t && this.units[t][1].includes(this.want) ? 1 : 0].find((v) => !v.pair && hit(v)); if (u) return { other: this.letter[u.x[0]] }; }
    return null;
  }
  /** carry on from wherever the cube is now */
  resync() { const r = ROT.find(({ perm }) => CENT.every((c) => perm[c] === this.H[c])); this.H = applyPerm(this.S, invertPerm(r.perm)); }
}

// ---- for the timer page
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const checkSolve = (solve) => checkBlind({ scramble: solve.scr, turns: turnsOf(solve), memoMs: (solve.splits && solve.splits[0]) || 0 });
export async function blindLine(solve) {
  const c = checkSolve(solve), slow = [...c.units].sort((a, b) => b.pause - a.pause)[0];
  return `<div class="bld-say ${c.solved ? 'ok' : 'bad'}">${esc(c.solved ? (slow && slow.pause > 1500 ? `Longest pause: ${(slow.pause / 1000).toFixed(1)} s before ${slow.l}` : '') : c.text)}</div>${c.solved ? '' : `<div class="st-sum">${esc(c.off)} off</div>`}`;
}
export async function blindReport(solve) { return reportHtml(checkSolve(solve)); }
export function reportHtml(c) {
  const max = Math.max(1, ...c.units.map((u) => u.pause + u.exec));
  return `<div class="bld-report">${c.solved ? '' : `<p class="bld-say bad">${esc(c.text)} <span class="muted">(${esc(c.off)} off)</span></p>`}
    <table class="bld-memo">${c.parts.map((p) => (p.did === p.memo ? `<tr><th>${p.name}</th><td></td><td class="m">${esc(p.did) || '-'}</td></tr>` : `<tr><th>${p.name}</th><td>you shot</td><td class="m">${esc(p.did) || '-'}</td></tr><tr><th></th><td>${c.solved ? 'also right' : 'a right memo'}</td><td class="m">${esc(p.memo) || '-'}</td></tr>`)).join('')}</table>
    ${c.units.length ? `<div class="bld-units" title="Dark: pause before the letter. Bright: turning.">${c.units.map((u) => `<span class="${u.bad ? 'bad' : ''}" style="--p:${((100 * u.pause) / max).toFixed(1)}%;--x:${((100 * u.exec) / max).toFixed(1)}%" title="${esc(u.l)}: ${(u.pause / 1000).toFixed(2)} s pause, ${(u.exec / 1000).toFixed(2)} s turning"><i></i><b>${esc(u.t === 'p' ? 'par' : u.l)}</b></span>`).join('')}</div>` : ''}</div>`;
}
