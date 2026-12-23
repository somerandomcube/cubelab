// The Bluetooth cube in the Sprint page: follows the scramble, notes every turn of a run, and tells
// the widgets when the first turn and the solved cube happen.

import * as C from '../camera/cube/cube.js';
import * as hub from '../smart/hub.js';
import { Guide, followHtml, fixHtml } from '../smart/guide.js';
import { packSolve } from '../smart/recon.js';
import { roomy } from '../state.js';
import { checkBlind } from '../smart/bldcheck.js';
import { openConnect } from '../smart/connect.js';
import { autoConnect } from '../smart/auto.js';

export { openConnect };
const runs = new Set(); autoConnect({ busy: () => [...runs].some((r) => r.running()) });
export const on = hub.on;
export const cubeOn = () => hub.connected();
export const cubeLabel = () => [hub.cube.name, hub.cube.battery != null && `${hub.cube.battery}%`].filter(Boolean).join(' · ');
/** the button that opens the cube window; the widgets handle data-act="cube" */
export const cubeBtn = () => `<button type="button" class="btn ghost sm sx-cube${cubeOn() ? ' on' : ''}" data-act="cube" title="Bluetooth cube">${cubeOn() ? cubeLabel() : 'Connect cube'}</button>`;

/** One scramble → one run. */
export class CubeRun {
  /** start(t): the first turn on a finished scramble, return true if that starts the run; change(): redraw the scramble; first(t): first turn; solved(t): the cube is solved; late(): more turns came in after the stop;
   *  goal(state): what counts as solved (a cross, say); blind: check a 3BLD go */
  constructor({ change, first, solved, start = null, late = () => {}, running, t0, goal = C.isSolved, blind = true }) {
    Object.assign(this, { change, first, solved, start, late, running, t0, goal, blind, g: null, scr: '', turns: [], valid: false, mine: false, until: 0 }); runs.add(this); // mine: the run began with the cube on this scramble
    this.guide = new Guide((g) => { const was = this.g && this.g.ready; this.g = g; if (g.ready && !was) hub.settle(); this.change(); });
    this.off = [
      hub.on('move', (e) => this._move(e)),
      // turns were lost for good: no verdict from what is left, but a solved cube still stops the clock
      hub.on('state', (s) => { if (this.running()) { this.valid = false; if (this.mine && this.goal(s)) this.solved(performance.now()); } else if (this.scr) this.load(this.scr); }),
      hub.on('status', (c) => { if (c.status === 'off') this._drop(); this.change(); }),
    ];
  }
  _drop() { this.guide.seq++; this.guide.target = this.guide.path = null; this.guide.moves = []; this.g = null; this.valid = false; }
  /** follow this scramble from however the cube is now */
  load(scr) { this.scr = scr; this.g = null; this.turns = []; this.valid = false; this.until = 0; if (cubeOn()) this.guide.load(scr, hub.cube.state); }
  get ready() { return cubeOn() && !!this.g && this.g.ready; }
  get following() { return cubeOn() && !!this.g; }
  html(text) { return this.following ? followHtml(this.g, text) : null; }
  fix() { return this.following ? fixHtml(this.g) : ''; }
  /** the timer started: from here every turn counts (only if the cube really is on this scramble) */
  begin() { this.valid = this.mine = this.ready; this.turns = []; this.until = 0; }
  _move(e) {
    if (this.start && !this.until && this.ready && !this.running()) this.start(e.t);
    if (this.running()) {
      if (!this.valid) return; this.from = this.t0();
      this.turns.push({ m: e.m, t: Math.max(0, Math.round(e.t - this.t0())), q: e.q });
      if (this.turns.length === 1) this.first(e.t);
      if (this.goal(e.state)) this.solved(e.t);
      return;
    }
    if (this.until && performance.now() < this.until && e.t <= this.ended + 60) { this.turns.push({ m: e.m, t: this.turns.length ? this.turns[this.turns.length - 1].t + 60 : 0, q: e.q }); this.late(); return; }
    if (this.scr && !this.until) this.guide.move(e.m, e.state); else this.guide.state = e.state;
  }
  /** what happened: { bt, check } or null when the cube wasn't following */
  result(memoMs = 0) {
    if (!this.valid || !this.turns.length) return null;
    if (!this.until) { this.ended = performance.now(); this.until = this.ended + 2000; } // the last turns can come in late; what you turn after the stop doesn't count
    try { return { bt: packSolve(this.turns, roomy() ? hub.gyroBetween(this.from, this.from + this.turns[this.turns.length - 1].t) : []), check: this.blind ? checkBlind({ scramble: this.scr, turns: this.turns, memoMs }) : null }; } catch (e) { console.error(e); return null; }
  }
  destroy() { runs.delete(this); this._drop(); this.off.forEach((f) => f()); }
}

/** the live 3D cube in a box; returns { destroy } */
export function liveCube(box) {
  const cv = document.createElement('canvas'); cv.className = 'sx-live'; cv.setAttribute('aria-label', 'Your cube, live'); box.append(cv);
  let view = null, dead = false; const off = [];
  import('../smart/view3d.js').then(({ CubeView }) => {
    if (dead) return;
    try { view = new CubeView(cv); } catch { cv.remove(); return; }
    view.set(hub.cube.state); if (hub.cube.q) view.orient(hub.cube.q, true);
    off.push(hub.on('move', (e) => view.turn(e.m)), hub.on('gyro', (q) => view.orient(q)), hub.on('state', (s) => view.set(s)));
  });
  return { destroy() { dead = true; off.forEach((f) => f()); if (view) view.destroy(); cv.remove(); } };
}
