// Did the cube miss a turn? A smart cube can fail to count a turn itself (a fast or sloppy one), and then
// it thinks a solved cube is unsolved. You look at the cube and say "done"; here we check that claim: is
// there a place in the solve where one more turn (or two) makes everything end solved? For a cube that
// really is unsolved the odds of that are about one in 10^13, so a yes is trusted.

import * as C from '../camera/cube/cube.js';

const TURNS = [...'URFDLB'].flatMap((f) => [1, 2, 3].map((a) => ({ f, a, m: f + ['', '', '2', "'"][a] })));
const amt = (m) => (m.length > 1 ? (m[1] === '2' ? 2 : 3) : 1);

/** The one turn that would solve it right now, or null. */
export function oneAway(state) { for (const x of TURNS) if (C.isSolved(C.apply(state, x.f, x.a))) return x.m; return null; }

/**
 * state: where the cube thinks it is; turns: ["R", "U'", …] that led there.
 * @returns the turns it missed, [{ at: index in turns, m }], or null. Never one at the very end: see oneAway.
 */
export function missedTurns(state, turns, max = 2) {
  if (C.isSolved(state) || oneAway(state)) return null;
  const n = turns.length, here = [state], want = [C.solved()];        // the state before turn i, and the one that would have solved
  for (let i = n - 1; i >= 0; i--) { const f = turns[i][0], a = -amt(turns[i]); here.unshift(C.apply(here[0], f, a)); want.unshift(C.apply(want[0], f, a)); }
  for (let i = n - 1; i >= 0; i--) for (const x of TURNS) if (C.equal(C.apply(here[i], x.f, x.a), want[i])) return [{ at: i, m: x.m }];
  if (max < 2) return null;
  const run = (s, from) => { const b = [s, new Uint8Array(C.N)]; let k = 0; for (let i = from; i < n; i++) { C.applyInto(b[1 - k], b[k], turns[i][0], amt(turns[i])); k = 1 - k; } return C.stateKey(b[k]); };
  // ends that the second missing turn would put right
  const ends = new Map();
  for (let j = n - 1; j >= 0; j--) for (const y of TURNS) { const k = run(C.apply(want[j], y.f, -y.a), j); if (!ends.has(k)) ends.set(k, { at: j, m: y.m }); }
  for (let i = n - 1; i >= 0; i--) for (const x of TURNS) { const e = ends.get(run(C.apply(here[i], x.f, x.a), i)); if (e && e.at >= i) return [{ at: i, m: x.m }, e]; }
  return null;
}
