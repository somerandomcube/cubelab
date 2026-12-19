// The cube in your hands on screen, drawn by cubing.js: yellow on top, green facing you.
// It starts from the cube's real state (a solver scramble gets the picture there) and then animates
// every turn as it comes in.

import * as C from '../camera/cube/cube.js';
import { scrambleTo } from '../smart/solve.js';
import { createPlayer } from '../vendor.js';

// The cube names its sides by centre colour (U = white). Held yellow on top, green in front, that side is down.
const HELD = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'F', B: 'B' };
/** a turn as the cube reports it ↔ the same turn as you see it with yellow on top */
export const held = (m) => HELD[m[0]] + m.slice(1);

const LONG = 40; // after this many turns the picture starts over from the state, so it never gets slow

export class LiveCube {
  constructor(mount) {
    this.player = createPlayer(mount, { background: 'none', 'control-panel': 'none', 'hint-facelets': 'none', 'viewer-link': 'none', 'experimental-setup-alg': 'z2', alg: '', 'tempo-scale': '5' });
    this.seq = 0; this.later = null; this.n = 0; this.timer = 0;
  }
  /** Jump to a state (no animation). */
  async show(state) {
    const me = ++this.seq; this.later = []; clearTimeout(this.timer);
    let moves = [];
    if (!C.isSolved(state)) { try { moves = await scrambleTo(state, { ms: 30, good: 22 }); } catch { moves = null; } }
    if (me !== this.seq) return;
    const then = this.later; this.later = null;
    if (!moves) return; // not a state a cube can have: keep the old picture
    this.player.setAttribute('experimental-setup-alg', [...moves, 'z2'].join(' ')); this.player.setAttribute('alg', ''); this.n = 0;
    for (const m of then) this._add(m);
  }
  /** One turn as the cube reports it; state = the cube after it. */
  turn(m, state) {
    if (!this.player.el) { this.show(state); return; }
    if (this.later) { this.later.push(m); return; }
    this._add(m);
    clearTimeout(this.timer); if (this.n > LONG) this.timer = setTimeout(() => this.show(state), 1500);
  }
  _add(m) { this.n++; if (this.player.el) this.player.el.experimentalAddMove(held(m), { cancel: false }); }
}
