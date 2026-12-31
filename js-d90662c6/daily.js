// The daily scramble: the same one for everyone who opens CubeLab that day, worked out from the date
// alone (no server). One go a day. A day runs from midnight to midnight UTC, the same moment everywhere.

import { randomState } from './smart/sets.js';
import { scrambleTo } from './smart/solve.js';

export const DAILY = ['333', 'clock']; // events with a daily scramble
export const dayOf = (ts = Date.now()) => new Date(ts).toISOString().slice(0, 10);
export const nextDay = (now = Date.now()) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); };
/** today's solve in a daily session, or undefined */
export const doneToday = (solves, now = Date.now()) => solves.find((x) => dayOf(x.ts) === dayOf(now));

/** whole numbers below n, always the same row of them for the same text */
export function dice(text) {
  let h = 1779033703 ^ text.length; for (const c of text) { h = Math.imul(h ^ c.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
  const next = () => { h = (h + 0x6d2b79f5) | 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (t ^ (t >>> 14)) >>> 0; };
  for (let i = 0; i < 8; i++) next();
  return (n) => { const top = 4294967296 - (4294967296 % n); let v = next(); while (v >= top) v = next(); return v % n; };
}
const CLOCK = ['UR', 'DR', 'DL', 'UL'], ALL = ['U', 'R', 'D', 'L', 'ALL'];
function clock(roll) { const t = (p) => { const n = roll(12) - 5; return `${p}${Math.abs(n)}${n < 0 ? '-' : '+'}`; }; return [...CLOCK.map(t), ...ALL.map(t), 'y2', ...ALL.map(t)].join(' '); }

export async function dailyScramble(event, day = dayOf()) {
  const roll = dice(`cubelab ${event} ${day}`); if (event === 'clock') return clock(roll);
  // the cube state is the same for everyone; the moves that lead to it may be written differently
  const all = (n) => Array.from({ length: n }, (_, i) => i);
  return (await scrambleTo(randomState({ corners: all(8), edges: all(12), roll }), { ms: 120 })).join(' ');
}
