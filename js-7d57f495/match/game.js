// A match: rounds with the same scramble for both players, the quicker time takes the point.
// Also checks everything the other player's browser sends: it is never trusted as it comes.

import { effMs } from '../state.js';

const eff = (r) => (r ? (r.pen === 'dnf' ? Infinity : Math.floor(effMs(r) / 10) * 10) : null); // hundredths, like the times you see
/** 0 | 1 = who won the round, -1 = nobody (a tie, or two DNFs), null = not finished */
export function winner(round) { const [a, b] = round.res.map(eff); return a === null || b === null ? null : a < b ? 0 : b < a ? 1 : -1; }
export function score(rounds) { const s = [0, 0]; for (const r of rounds) { const w = winner(r); if (w === 0 || w === 1) s[w]++; } return s; }
/** who has won the match, or null */
export function champion({ rounds, target }) { if (!target) return null; const s = score(rounds); return s[0] >= target ? 0 : s[1] >= target ? 1 : null; }
/** one player's times: { n, best, mean } (a DNF has no place in the mean) */
export function form(rounds, i) { const t = rounds.map((r) => eff(r.res[i])).filter((x) => x !== null), ok = t.filter((x) => x !== Infinity); return { n: t.length, best: ok.length ? Math.min(...ok) : null, mean: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null }; }

// ---------------------------------------------------------------- codes
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // nothing that looks like something else
export function newCode(n = 6) { const a = new Uint32Array(n); crypto.getRandomValues(a); return Array.from(a, (x) => LETTERS[x % LETTERS.length]).join(''); }
export const cleanCode = (t) => { const s = String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return s.length === 6 && [...s].every((c) => LETTERS.includes(c)) ? s : null; };

// ---------------------------------------------------------------- messages
const num = (x, lo, hi) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const int = (x, lo, hi) => num(x, lo, hi) && Number.isInteger(x);
const PEN = new Set([0, 2, 'dnf']);
const res = (r) => (r === null ? null : r && typeof r === 'object' && num(r.ms, 0, 36e5) && PEN.has(r.pen) ? { ms: r.ms, pen: r.pen } : undefined);
const scr = (s) => typeof s === 'string' && s.length <= 900 && /^[A-Za-z0-9'+\-/(), \n]*$/.test(s);
const name = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 20) : '');
const READ = {
  hi: (m) => ({ name: name(m.name) }),
  sync: (m) => {
    if (typeof m.event !== 'string' || !/^\w{2,8}$/.test(m.event) || !int(m.target, 0, 99) || !Array.isArray(m.rounds) || m.rounds.length > 500) return null;
    const rounds = m.rounds.map((r) => (r && scr(r.scr) && Array.isArray(r.res) && r.res.length === 2 && r.res.every((x) => res(x) !== undefined) ? { scr: r.scr, res: r.res.map(res) } : null));
    return rounds.every(Boolean) ? { event: m.event, target: m.target, rounds, name: name(m.name) } : null;
  },
  round: (m) => (int(m.i, 0, 499) && scr(m.scr) ? { i: m.i, scr: m.scr } : null),
  res: (m) => (int(m.i, 0, 499) && res(m.r) ? { i: m.i, r: res(m.r) } : null),
  st: (m) => (['idle', 'ready', 'running'].includes(m.s) ? { s: m.s } : null),
  cube: (m) => (m.on === false ? { on: false } : Array.isArray(m.state) && m.state.length === 54 && m.state.every((x) => int(x, 0, 5)) ? { on: true, state: m.state } : null),
  m: (m) => (typeof m.m === 'string' && /^[URFDLB]'?$/.test(m.m) ? { m: m.m } : null),
  g: (m) => (Array.isArray(m.q) && m.q.length === 4 && m.q.every((x) => num(x, -1.01, 1.01)) && Math.hypot(...m.q) > 0.5 ? { q: m.q } : null),
  bye: () => ({}),
};
/** the text of one message → { t, … } with only known, checked fields, or null */
export function read(text) {
  if (typeof text !== 'string' || text.length > 400000) return null;
  let m; try { m = JSON.parse(text); } catch { return null; }
  if (!m || typeof m !== 'object' || !Object.hasOwn(READ, m.t)) return null;
  const x = READ[m.t](m); return x && { t: m.t, ...x };
}
