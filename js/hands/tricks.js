// The tricks of the Hands page, and following one on a smart cube. Every trick is written for the right hand; the
// left hand gets its exact mirror image (R U R' U' ↔ L' U' L U), so the two are the same movement and can be compared.

import * as C from '../camera/cube/cube.js';
import { ORI, turnOri } from '../smart/quat.js';

const FACES = 'URFDLB', SWAP = { R: 'L', L: 'R' };
/** the same movement with the other hand */
export const mirror = (alg) => C.parseAlg(alg).map((m) => (SWAP[m.face] || m.face) + (Math.abs(m.amount) === 2 ? (m.amount < 0 ? '2' : "2'") : m.amount < 0 ? '' : "'")).join(' ');

/** test: part of the comparison (the order there); reps: how often in a row makes one go; how: which fingers, said for the hand that works */
export const TRICKS = [
  { id: 'sexy', name: 'Sexy move', alg: "R U R' U'", reps: 4, test: true, how: 'Wrist and index finger of this hand, index finger of the other one.' },
  { id: 'single', name: 'One hand only', alg: "R U R' U", reps: 4, test: true, how: 'Every U turn with this hand’s index finger. The other hand only holds.' },
  { id: 'wrist', name: 'Wrist', alg: "R R'", reps: 6, test: true, how: 'Up and down from the wrist, no regrip.' },
  { id: 'index', name: 'Index flicks', alg: 'U', reps: 12, test: true, how: 'Only this hand, with the fingers you use for fast U turns. The same fingers for both hands.' },
  { id: 'sledge', name: 'Sledgehammer', alg: "R' F R F'", reps: 3, test: true, how: 'The way you do it in a solve, mirrored for the left.' },
  { id: 'double', name: 'Double flicks', alg: "R U2 R' U2", reps: 3, test: true, how: 'Index, then middle finger of this hand for every U2.' },
  { id: 'sune', name: 'Sune', alg: "R U R' U R U2 R'", reps: 1, test: true, how: 'Once through, in one go.' },
  { id: 'ring', name: 'Ring finger', alg: "D'", reps: 8, how: 'Pull the bottom layer with this hand’s ring finger.' },
  { id: 'back', name: 'Back slot trigger', alg: "R' U' R U", reps: 4, how: 'The one for the slots at the back.' },
  { id: 'comm', name: 'Corner trigger', alg: "R' D' R D", reps: 4, how: 'The top stays still, ring fingers do the bottom.' },
  { id: 'fsexy', name: 'F trigger', alg: "F R U R' U' F'", reps: 2, how: 'Twice through, with the F regrip you would use in a solve.' },
  { id: 'tperm', name: 'T perm', alg: "R U R' U' R' F R2 U' R' U' R U R' F'", reps: 1, how: 'The left one is a real alg too: the same case, mirrored.' },
].map((x) => ({ ...x, R: x.alg, L: mirror(x.alg) }));
export const TEST = TRICKS.filter((x) => x.test);
export const trickById = (id) => TRICKS.find((x) => x.id === id);

const FINGER = { R: ['wrist', 'R'], "R'": ['wrist', 'R'], U: ['index', 'R'], "U'": ['index', 'L'], "D'": ['ring', 'R'], D: ['ring', 'L'], U2: ['double', 'R'] };
export const FINGERS = [['wrist', 'Wrist'], ['index', 'Index finger'], ['double', 'Double flick'], ['ring', 'Ring finger']];
/** who does each turn of the right-hand version, the usual way: [finger, hand] or null (F can be a thumb or an index finger) */
export const fingersOf = (trick) => trick.R.split(' ').map((t) => FINGER[t] || null);

/** the quarter turns a cube reports for `alg` done `reps` times: { f: face as you hold it, d: 1 | -1 | 0 (a half turn goes either way), s: which turn it belongs to } */
function quarters(alg, reps) {
  const unit = C.parseAlg(alg), out = [];
  for (let r = 0; r < reps; r++) unit.forEach((m, i) => { const f = FACES.indexOf(m.face), s = r * unit.length + i; if (Math.abs(m.amount) === 2) out.push({ f, d: 0, s }, { f, d: 0, s, second: true }); else out.push({ f, d: Math.sign(m.amount), s }); });
  return out;
}

export const PAUSE = 1000, FEW = 3; // ms: standing still this long inside a go ends it; so many turns in, a wrong one counts as a slip

/** Follows one hand's version of a trick on the turns of a smart cube, whichever way the cube is held (24 ways at once).
 *  turn(e) → 'on' | 'done' | 'slip' | 'stop' | '' (nothing yet, or a turn from before the start) */
export class Follow {
  constructor(alg, reps) { this.alg = alg; this.unit = C.parseAlg(alg).length; this.q = quarters(alg, reps); this.n = reps * this.unit; this.last = -1e9; this.quiet = 0; this.reset(); }
  reset() { this.at = 0; this.t = []; this.seen = []; this.cand = ORI.map((_, o) => o); this.dir = 0; }
  /** only a turn after `ms` without any starts the next go */
  wait(ms) { this.reset(); this.quiet = ms; }
  /** which turn of the trick comes next (0 …) */
  get step() { return this.at < this.q.length ? this.q[this.at].s : this.n; }
  _take({ p, dir, t }) {
    const x = this.q[this.at]; if (x.d ? dir !== x.d : x.second && dir !== this.dir) return false;
    const cand = this.cand.filter((o) => ORI[o].u2p[x.f] === p); if (!cand.length) return false;
    this.cand = cand; this.dir = dir; this.t[x.s] = t; this.at++; this.seen.push({ p, dir, t }); return true;
  }
  turn(e) {
    const gap = e.t - this.last; this.last = e.t;
    if (this.quiet) { if (gap < this.quiet) return ''; this.quiet = 0; }
    if (this.at && gap > PAUSE) { const far = this.at >= FEW; this.reset(); this._take(e); if (far) return 'stop'; return this.at ? 'on' : ''; }
    if (this._take(e)) return this.at === this.q.length ? 'done' : 'on';
    // a turn from before the start may have been taken for the first one: did the trick begin with one of the turns after it?
    const was = this.at, step = this.step, seen = [...this.seen, e];
    do { seen.shift(); this.reset(); } while (seen.length && !seen.every((x) => this._take(x)));
    if (was < FEW || (was <= FEW + 1 && this.at >= FEW)) { if (!was) { this.reset(); return ''; } return this.at ? 'on' : ''; }
    this.slipAt = step; this.wait(350); return 'slip';
  }
  /** after 'done': ms from the end of the first turn to the end of the last one, turns a second, and the time each turn took */
  result() { const ms = Math.max(1, this.t[this.n - 1] - this.t[0]); return { ms, tps: ((this.n - 1) * 1000) / ms, gaps: this.t.map((t, i) => (i ? t - this.t[i - 1] : null)), holds: [...this.cand] }; }
}

/** The hold a go was done in, against the one you had: the same movement on the other side of the cube looks right to
 *  the cube, so a go that only fits with the cube turned right round (y2) was probably done with the other hand. */
export function sideOf(hold, holds) {
  if (hold === null) return { ok: true, hold: holds.length === 1 ? holds[0] : null };
  if (holds.includes(hold)) return { ok: true, hold };
  if (holds.includes(turnOri(hold, 'y2'))) return { ok: false, hold };
  return { ok: true, hold: holds.length === 1 ? holds[0] : null };
}
