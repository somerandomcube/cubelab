// The live cube put right after a solve. Fast turning makes the gyro's zero creep, and once it was a quarter turn off the
// cube on screen lay on its side for days (off in 78 of 111 real solves, 23 Dec 2026). A solve tells how the cube was held.

import * as hub from './hub.js';
import { analysisOf, turnsOf, zeroOff } from './recon.js';

let done = null; // a solve corrected afterwards is looked at again, but its zero is put right once
export async function putRight(solve) {
  if (!solve || !solve.bt || solve.pen === 'dnf' || done === solve.id || Date.now() - solve.ts > 15000) return false;
  const w = zeroOff(await analysisOf(solve), turnsOf(solve)); if (w === null || done === solve.id) return false;
  done = solve.id; return w > 0 && hub.nudge(0, w);
}
