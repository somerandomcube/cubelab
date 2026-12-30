// Which method was it? Works on the states a smart cube reports (centres never move, a slice is two outer
// turns), so it doesn't matter how the cube was held. CFOP is the normal reading; this finds the other two:
//   Roux   both 1×2×3 blocks stand before there is any cross
//   ZZ     all edges are oriented with the line or the cross, and no turn breaks that before F2L is done

import * as C from '../camera/cube/cube.js';
import { crossSolved } from '../camera/recon/steps.js';
import { toLLFrame, llKeys } from '../camera/recon/cases.js';
import { CORNERS, EDGES } from './cubie.js';

const G = C.ROTATIONS.map((r) => r.gather), OPP = [3, 4, 5, 0, 1, 2];
const SIDE = [[39, 40, 41, 42, 43, 44], [12, 13, 14, 15, 16, 17]], FRONT = [[21, 24], [23, 26]], BACK = [[50, 53], [48, 51]], DOWN = [[27, 30, 33], [29, 32, 35]];
const same = (s, g, list) => { const c = s[g[list[0]]]; for (let i = 1; i < list.length; i++) if (s[g[list[i]]] !== c) return -1; return c; };
/** the 1×2×3 on the left (k = 0) or right (1) of the cube seen through rotation g: { side, f, d } colours, or null */
function block(s, g, k) {
  const side = same(s, g, SIDE[k]); if (side < 0) return null; const f = same(s, g, FRONT[k]); if (f < 0) return null;
  const d = same(s, g, DOWN[k]); if (d < 0 || d === side || f === side || d === f) return null; return same(s, g, BACK[k]) < 0 ? null : { side, f, d };
}
const CORNER_TOPS = [0, 2, 6, 8], TOP_SIDES = [[18, 20], [9, 11], [45, 47], [36, 38]];
/** are the four top corners solved to each other and to the blocks, up to a U turn? */
function cornersDone(s, g, b) {
  const u = OPP[b.d]; if (!CORNER_TOPS.every((i) => s[g[i]] === u)) return false;
  const around = TOP_SIDES.map(([a, c]) => (s[g[a]] === s[g[c]] ? s[g[a]] : -1)); if (around.includes(-1)) return false;
  return true; // four real corners, right way up, every side one colour: only the solved ring does that
}
const LSE = [[7, 19], [5, 10], [1, 46], [3, 37], [28, 25], [34, 52]];
/** Roux edges oriented: white or yellow (say) looking up or down on all six, with that colour on the top centre */
const lseOriented = (s, g, b) => { const ok = (c) => c === b.d || c === OPP[b.d]; return ok(s[g[4]]) && LSE.every(([a]) => ok(s[g[a]])); };

/** raw states → { first, second, corners, eo } as turn counts, plus the blocks' colours and hold; or null */
export function findRoux(states) {
  let second = -1, b = null;
  for (let k = 0; k < states.length && second < 0; k++) for (const g of G) { const l = block(states[k], g, 0); if (!l) continue; const r = block(states[k], g, 1); if (r && r.f === l.f && r.d === l.d) { second = k; b = { ...l, r: r.side }; break; } }
  if (second < 0) return null;
  // with the cross under the blocks already there it's CFOP or ZZ (a "cross" on the side of a block is luck)
  for (let k = 0; k <= second; k++) if (crossSolved(toLLFrame(states[k], b.d))) return null;
  const mine = (s, i) => { const l = block(s, G[i], 0); return !!l && l.side === b.side && l.d === b.d && l.f === b.f && (() => { const r = block(s, G[i], 1); return !!r && r.d === b.d && r.f === b.f; })(); };
  const half = (s) => { for (let i = 0; i < 24; i++) { const l = block(s, G[i], 0); if (l && l.d === b.d && (l.side === b.side || l.side === b.r)) return true; } return false; };
  let first = 0; while (first < second && !half(states[first])) first++;
  let corners = -1, eo = -1;
  for (let k = second; k < states.length && eo < 0; k++) for (let i = 0; i < 24; i++) { if (!mine(states[k], i)) continue; if (corners < 0 && cornersDone(states[k], G[i], b)) corners = k; if (corners >= 0 && cornersDone(states[k], G[i], b) && lseOriented(states[k], G[i], b)) eo = k; break; }
  return { first, second, corners, eo, down: b.d, left: b.side, right: b.r, front: b.f };
}

/** the CMLL case at a moment: [name in the COLL list or 'skip' | 'O adjacent' | 'O diagonal'], or null */
export function cmllAt(s, roux, tables) {
  for (let i = 0; i < 24; i++) {
    const l = block(s, G[i], 0), r = l && block(s, G[i], 1); if (!l || !r || l.d !== roux.down || r.d !== l.d || r.f !== l.f) continue;
    // the four corners on an otherwise solved cube with normal colours
    const name = []; name[OPP[l.d]] = 0; name[l.d] = 3; name[l.f] = 2; name[OPP[l.f]] = 5; name[r.side] = 1; name[l.side] = 4;
    const t = C.solved(); for (const c of CORNERS.slice(0, 4)) for (const x of c) t[x] = name[s[G[i][x]]];
    if (cornersDone(s, G[i], l)) return 'skip';
    const hit = tables.coll.get(llKeys(t).coll); if (hit) return hit.name;
    if (CORNER_TOPS.every((x) => t[x] === 0)) return TOP_SIDES.some(([a, b]) => t[a] === t[b]) ? 'O adjacent' : 'O diagonal';
    return null;
  }
  return null;
}

// ---------------------------------------------------------------- ZZ
const AXIS = [[0, 3], [1, 4], [2, 5]]; // U/D, R/L, F/B
const axisOf = (c) => AXIS.findIndex((a) => a.includes(c));
/** Are all edges good for this pair of faces (solvable without quarter turns of them)? */
function oriented(s, eoAxis, downAxis) {
  return EDGES.every(([a, b]) => {
    const fa = (a / 9) | 0, fb = (b / 9) | 0, pos = [fa, fb].map(axisOf), col = [s[a], s[b]].map(axisOf);
    // the "main" side of a place or a piece: the cross axis if it has one, otherwise the EO axis
    const mp = pos.indexOf(downAxis) >= 0 ? pos.indexOf(downAxis) : pos.indexOf(eoAxis), mc = col.indexOf(downAxis) >= 0 ? col.indexOf(downAxis) : col.indexOf(eoAxis);
    return mp === mc;
  });
}
/** raw states and turns, the cross colour and when F2L was done → { line, axis } or null */
export function findZZ(states, turns, cross, crossAt, f2lAt) {
  if (cross === null || crossAt < 0 || f2lAt < 0 || f2lAt <= crossAt - 1) return null; const down = axisOf(cross);
  for (const eo of [0, 1, 2]) {
    if (eo === down) continue; const faces = AXIS[eo].map((f) => 'URFDLB'[f]);
    // the last quarter turn of those two faces before F2L was finished must come before the line
    let last = 0; for (let i = 0; i < f2lAt; i++) { if (!faces.includes(turns[i].m[0])) continue; const n = turns[i + 1]; if (n && i + 1 < f2lAt && n.m[0] === turns[i].m[0]) { i++; continue; } last = i + 1; }
    if (last > crossAt) continue;
    const isLine = (s) => { const t = toLLFrame(s, cross), fs = [25, 52, 16, 43].map((i) => [i, t[i], t[((i / 9) | 0) * 9 + 4]]); return fs.filter(([i, c, want]) => axisOf(want) === eo && c === want && t[{ 25: 28, 52: 34, 16: 32, 43: 30 }[i]] === cross).length === 2; };
    for (let k = last; k <= crossAt; k++) if (oriented(states[k], eo, down) && isLine(states[k])) return f2lAt - k >= 12 ? { line: k, axis: eo } : null;
  }
  return null;
}
