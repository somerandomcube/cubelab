// A case on the cube in your hands, whatever state that cube is in: the case lives on screen, and your
// real turns are followed from however you hold it. Used by the drill and by "try it" in the case window.

import * as C from '../camera/cube/cube.js';
import * as hub from '../smart/hub.js';
import { ORI, qangle } from '../smart/quat.js';
import { reported } from '../smart/human.js';
import { holdFor } from '../smart/sets.js';
import { canon, canonOf, trim, splitAuf } from './data.js';
import { fronts } from './draw.js';

const F = 'URFDLB', esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** own-frame state → how the cube itself would look when held in `ori` (for the 3D view) */
export function toPhysical(s, ori) { const g = C.ROTATIONS[ori].gather, m = ORI[ori].u2p, out = new Uint8Array(54); for (let i = 0; i < 54; i++) out[g[i]] = m[s[i]]; return out; }
/** a physical layer, named the way you hold it */
export const turnIn = (ori, p) => F[ORI[ori].p2u[p]];
/** your turns, named as if you held the cube in `ori` */
export const turnsIn = (ori, turns) => turns.map((x) => turnIn(ori, F.indexOf(x.m[0])) + x.m.slice(1));

/** which of the four ways with your cross down you're holding the cube now; `hold` = the last one known */
export function pickHold(hold, cross) {
  const f = fronts(cross); if (hub.cube.kind === 'virtual') { if (!f.includes(hold)) hold = holdFor(cross); hub.virtualHold(hold); return hold; }
  if (!hub.straight()) { hold = holdFor(cross); hub.recentre(hold, true); return hold; } // just connected: probably held the usual way, the first alg you finish tells
  if (hub.cube.q) return f.map((o) => [qangle(ORI[o].q, hub.cube.q), o]).sort((a, b) => a[0] - b[0])[0][1];
  return f.includes(hold) ? hold : holdFor(cross);
}

// how far the turns follow one of the case's algs, whichever way the cube is held
function bestRead(turns, algs, cross) {
  let best = { len: 0 }; for (const o of fronts(cross)) { const mine = canon(turnsIn(o, turns)); while (mine.length && /^U\d$/.test(mine[0])) mine.shift(); for (const a of algs) { const b = canonOf(a.alg); let k = 0; while (k < mine.length && k < b.length && mine[k] === b[k]) k++; if (k > best.len) best = { len: k, alg: a.alg, of: b.length }; } } return best;
}
const tokensAt = (alg, groups) => { const list = splitAuf(alg).alg.split(' '); let k = 0; while (k < list.length && trim(canon(reported(list.slice(0, k + 1).join(' '), 0).turns.map((x) => x.m))).length <= groups) k++; return [list.slice(0, k), list.slice(k)]; };
/** "Right up to R U R', then it goes F' …" for turns that went wrong, or '' */
export function whereOff(turns, algs, cross) { const b = bestRead(turns, algs, cross); if (b.len < 3) return ''; const [did, left] = tokensAt(b.alg, b.len); return left.length ? `Right up to <b>${esc(did.join(' '))}</b>, then it goes <b>${esc(left.slice(0, 3).join(' '))}</b>.` : ''; }
