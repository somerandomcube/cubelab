// The cube calls its sides by centre colour with white on top. You train with yellow on top and green
// in front, so everything in the trainer (states, turns, algs) is written the way you hold it.

import * as C from '../camera/cube/cube.js';
import { homeColours } from '../camera/recon/cases.js';
import { holdFor } from '../smart/sets.js';

const HELD = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'F', B: 'B' };
/** a turn as the cube reports it ↔ the same turn as you see it with yellow on top */
export const held = (m) => HELD[m[0]] + m.slice(1);
/** the same for a whole cube state (its own opposite, too) */
export const heldState = (s) => homeColours(C.applyAlg(s, 'z2'));
/** the hold's number, for drawing pictures in your colours */
export const HOLD = holdFor('W');
