// Random cube states with part of the cube already solved, and scrambles for them. Every state in a
// set is equally likely (so a PLL scramble gives N perms 1 time in 72, like real solves).
// States are made with the last layer on U; sideways() then names the faces for your cross colour.

import * as C from '../camera/cube/cube.js';
import { toState, parity, CORNERS, EDGES } from './cubie.js';
import { scrambleTo } from './solve.js';
import { ORI } from './quat.js';

const rnd = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
const shuffle = (a, roll) => { for (let i = a.length - 1; i > 0; i--) { const j = roll(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const LLC = [0, 1, 2, 3], LLE = [0, 1, 2, 3], ALLC = [0, 1, 2, 3, 4, 5, 6, 7], ALLE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

/** corners / edges: the places whose pieces are mixed among themselves; co / eo: are they twisted too? roll(n): where the chance comes from */
export function randomState({ corners = [], edges = [], co = true, eo = true, roll = rnd } = {}) {
  for (;;) {
    const cub = { cp: [...ALLC], co: new Array(8).fill(0), ep: [...ALLE], eo: new Array(12).fill(0) };
    const c = shuffle([...corners], roll), e = shuffle([...edges], roll);
    corners.forEach((p, i) => { cub.cp[p] = c[i]; if (co) cub.co[p] = roll(3); }); edges.forEach((p, i) => { cub.ep[p] = e[i]; if (eo) cub.eo[p] = roll(2); });
    if (parity(cub.cp) !== parity(cub.ep)) { // swap two of whichever group can still move
      const [arr, places] = edges.length > 1 ? [cub.ep, edges] : [cub.cp, corners];
      if (places.length < 2) continue;
      [arr[places[0]], arr[places[1]]] = [arr[places[1]], arr[places[0]]];
    }
    const t = cub.co.reduce((a, b) => a + b, 0) % 3, f = cub.eo.reduce((a, b) => a + b, 0) % 2;
    if (t) cub.co[corners[0]] = (cub.co[corners[0]] + 3 - t) % 3;
    if (f) cub.eo[edges[0]] ^= 1;
    return toState(cub);
  }
}

export const SETS = [
  { id: 'll', name: 'last layer', cs: 'll', event: '333', mix: { corners: LLC, edges: LLE } },
  { id: 'pll', name: 'PLL', cs: 'pll', event: '333', mix: { corners: LLC, edges: LLE, co: false, eo: false } },
  { id: 'oll', name: 'OLL', cs: 'oll', event: '333', mix: { corners: LLC, edges: LLE }, not: (s) => [0, 1, 2, 3, 4, 5, 6, 7, 8].every((i) => s[i] === 0) },
  { id: 'zbll', name: 'ZBLL', cs: 'zbll', event: '333', mix: { corners: LLC, edges: LLE, eo: false } },
  { id: 'lsll', name: 'last slot + LL', cs: 'lsll2', event: '333', mix: { corners: [...LLC, 4], edges: [...LLE, 8] } },
  { id: 'f2l', name: 'cross solved', cs: 'f2l', event: '333', mix: { corners: ALLC, edges: [...LLE, 8, 9, 10, 11] } },
  { id: 'edges', name: 'edges only', cs: 'edges', event: '333bf', plain: true, mix: { edges: ALLE } },
  { id: 'corners', name: 'corners only', cs: 'corners', event: '333bf', plain: true, mix: { corners: ALLC } },
];
export const setById = (id) => SETS.find((s) => s.id === id);

// which way up the cube is held for a cross colour: that colour on the bottom
const HOLD = { W: ['D', 'F'], Y: ['U', 'F'], G: ['B', 'U'], B: ['F', 'U'], R: ['L', 'F'], O: ['R', 'F'] };
export const holdFor = (cross) => { const [u, f] = HOLD[cross] || HOLD.W; return ORI.findIndex((o) => o.up === u && o.front === f); };
/** moves written with the last layer on U → the same scramble written for white top, green front */
export const sideways = (moves, ori) => moves.map((m) => 'URFDLB'[ORI[ori].u2p['URFDLB'.indexOf(m[0])]] + m.slice(1));

export async function setScramble(id, cross = 'W') {
  const set = setById(id);
  for (;;) {
    const s = randomState(set.mix);
    if (C.isSolved(s) || (set.not && set.not(s))) continue;
    const m = await scrambleTo(s, { ms: 40 });
    return (set.plain ? m : sideways(m, holdFor(cross))).join(' ');
  }
}
export { CORNERS, EDGES };
