// One recorded solve in a link: what the replay needs goes in the part of the address after '#', so the link
// can be sent anywhere and replay.html shows the solve again. Browsers never send that part to a server, and
// nothing about the solve is kept anywhere but in the link itself.
//
//   linkOf(solve, event)       → { url, text, gyro, length }  (text = a line to post with it, then the url)
//   solveFromHash(location.hash) → { solve, event } or { error, why }
//
// The hash is "1.<data>.<check>": the version, the solve compressed with lz-string, and a checksum of the data,
// so a link that lost its end on the way is told apart from one that never held a solve.

import LZString from '../lib/lz-string.js';
import { packGyro, unpackGyro } from './gyro.js';
import { eventById, fmtSolve } from '../state.js';

const V = 1;
/** characters after '#'. Some chat apps cut links somewhere past 8000; this leaves room for the page's own address */
export const MAX = 4000;
// how much the hand movement may be simplified (degrees) before it is left out: see gyro.js thin()
const THIN = [4, 6, 9, 14];

const check = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
const hashOf = (list) => { const d = LZString.compressToEncodedURIComponent(JSON.stringify(list)); return `${V}.${d}.${check(d)}`; };

/** the words posted with a link or a video: "My 11.89 3×3 single, reconstructed with CubeLab" (as video.js film().caption) */
export function captionOf(solve, event = '333') {
  const ev = eventById(event);
  return `My ${fmtSolve(solve)} ${ev.name} ${/bf$/.test(ev.id) ? 'solve' : 'single'}, reconstructed with CubeLab`;
}

/**
 * The hash for one recorded solve (solve.bt = { m, h, g? }, see recon.js packSolve).
 * gyro: 'all' = every kept reading, 'thinned' = simplified to fit, 'none' = left out to fit, 'never' = the solve had none
 */
export function hashFor(solve, event = '333') {
  if (!solve || !solve.bt || !solve.bt.m) throw new Error('this solve wasn’t recorded from the cube');
  const bt = solve.bt, sp = Array.isArray(solve.splits) && solve.splits.length ? solve.splits.map((x) => Math.round(x)) : 0;
  // [version, event, ms, penalty, scramble, finished (s), turns, holds, gyro, splits]
  const list = (g) => [V, event, Math.round(solve.ms), solve.pen || 0, solve.scr || '', Math.round((solve.ts || 0) / 1000), bt.m, bt.h || '', g, sp];
  if (!bt.g) return { hash: hashOf(list('')), gyro: 'never' };
  let hash = hashOf(list(bt.g));
  if (hash.length <= MAX) return { hash, gyro: 'all' };
  const track = unpackGyro(bt.g);
  for (const deg of THIN) { hash = hashOf(list(packGyro(track, deg))); if (hash.length <= MAX) return { hash, gyro: 'thinned', deg }; }
  return { hash: hashOf(list('')), gyro: 'none' };
}

/** the whole link, made from the page it is copied on (CubeLab lives under /cubelab/ online, at the root locally) */
export function linkOf(solve, event = '333', where = location.href) {
  const { hash, gyro } = hashFor(solve, event), url = `${new URL('replay.html', where).href}#${hash}`;
  return { url, text: `${captionOf(solve, event)}\n${url}`, gyro, length: hash.length };
}

const TURNS = /^([URFDLBurfdlb]\d+)+$/, HOLD = /^(\d+@\d+)(,\d+@\d+)*$/, GYRO = /^[A-Za-z0-9_-]*$/;
const bad = (why, error) => ({ error, why });

/** the solve in a link's hash (with or without the '#') */
export function solveFromHash(hash) {
  let h = String(hash || '').replace(/^#/, '').trim();
  // some apps write $ as %24 or a + as a space on the way
  if (h.includes('%')) try { h = decodeURIComponent(h); } catch { /* left as it is */ }
  h = h.replace(/ /g, '+');
  if (!h) return bad('empty', 'This link has no solve in it.');
  const m = /^(\d+)\.([A-Za-z0-9+$-]*)(?:\.([a-z0-9]*))?$/.exec(h);
  if (!m) return bad('garbled', 'This link doesn’t hold a solve CubeLab can read. Part of it may have been changed when it was sent.');
  if (Number(m[1]) > V) return bad('newer', 'This link was made by a newer CubeLab than this page. Reload the page and try again.');
  if (m[3] === undefined || m[3] !== check(m[2])) return bad('cut', 'This link is incomplete: its end went missing, or it was changed, when it was sent. Ask for it again and copy all of it.');
  let list;
  try { list = JSON.parse(LZString.decompressFromEncodedURIComponent(m[2]) || 'null'); } catch { list = null; }
  if (!Array.isArray(list)) return bad('garbled', 'This link doesn’t hold a solve CubeLab can read.');
  const [, event, ms, pen, scr, ts, turns, hold, g, sp] = list;
  const ok = typeof event === 'string' && Number.isFinite(ms) && ms > 0 && [0, 2, 'dnf'].includes(pen) && typeof scr === 'string' && Number.isFinite(ts)
    && typeof turns === 'string' && TURNS.test(turns) && typeof hold === 'string' && (!hold || HOLD.test(hold)) && typeof g === 'string' && GYRO.test(g)
    && (sp === 0 || (Array.isArray(sp) && sp.every(Number.isFinite)));
  if (!ok) return bad('garbled', 'This link doesn’t hold a solve CubeLab can read.');
  const solve = { id: `link-${check(m[2])}`, ms, pen, scr, ts: ts * 1000, bt: { m: turns, h: hold, ...(g ? { g } : {}) }, ...(sp ? { splits: sp } : {}) };
  return { solve, event: eventById(event).id };
}
