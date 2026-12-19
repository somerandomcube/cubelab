// A recording session with a smart cube: you just keep scrambling and solving; each time the cube is
// solved again, the clip is cut and saved, and the next one starts. Pure logic (no camera, no page).

import * as C from '../cube/cube.js';

export class SmartSession {
  /** minTurns: a clip needs this many quarter turns (a full scramble + solve has ~80); quietMs: hold the
   *  solved cube this long to end it; maxMs: never longer than this, then cut at the next pauseMs pause. */
  constructor({ minTurns = 25, quietMs = 1200, maxMs = 180000, pauseMs = 1000 } = {}) {
    Object.assign(this, { minTurns, quietMs, maxMs, pauseMs });
    this.clip = null; this.since = [];   // since: moves since the cube was last solved, before this clip
  }
  begin(t, state) {
    if (C.isSolved(state)) this.since = [];
    this.clip = { t0: t, startMoves: this.since.slice(), moves: [], gyro: [], state, tLast: t };
    return this.clip;
  }
  move(mv, t) {
    this.since.push(mv.m);
    if (C.isSolved(mv.state)) this.since = [];
    if (!this.clip) return;
    const { state, ...rest } = mv;
    this.clip.moves.push(rest); this.clip.state = state; this.clip.tLast = t;
  }
  gyro(q, t) { if (this.clip) this.clip.gyro.push([Math.round(t * 10) / 10, ...q.map((x) => +x.toFixed(4))]); }
  /** 'solved' or 'long' when the clip should end now, else null */
  due(t) {
    const c = this.clip;
    if (!c) return null;
    const quiet = t - c.tLast;
    if (c.moves.length >= this.minTurns && C.isSolved(c.state) && quiet >= this.quietMs) return 'solved';
    return t - c.t0 >= this.maxMs && quiet >= this.pauseMs ? 'long' : null;
  }
}
