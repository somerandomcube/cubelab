// A recording session with a smart cube: you just keep scrambling and solving; each time the cube is
// solved again, the clip is cut and saved, and the next one starts. Pure logic (no camera, no page).

import * as C from '../cube/cube.js';

export class SmartSession {
  /** minTurns: a clip needs this many quarter turns (a full scramble + solve has ~80); quietMs: hold the
   *  solved cube this long to end it; maxMs: never longer than this, then cut at the next pauseMs pause. */
  constructor({ minTurns = 25, quietMs = 1200, maxMs = 180000, pauseMs = 1000 } = {}) {
    Object.assign(this, { minTurns, quietMs, maxMs, pauseMs });
    this.clip = null; this.since = [];   // since: moves since the cube was last solved, before this clip
    this.scramble = null; this.target = null;   // the scramble on screen, and the cube once it's done
  }
  /** The scramble to do next (null: none). Doing another one is fine, it only leaves that clip without a time. */
  aim(alg) { this.scramble = alg; this.target = alg ? C.applyAlg(C.solved(), alg) : null; if (this.clip) this.clip.scramble = alg; }
  begin(t, state) {
    if (C.isSolved(state)) this.since = [];
    this.clip = { t0: t, startMoves: this.since.slice(), moves: [], gyro: [], state, tLast: t,
      scramble: this.scramble, scrambledAt: this.target && C.equal(state, this.target) ? 0 : null };   // scrambledAt: the solve starts with this move
    return this.clip;
  }
  move(mv, t) {
    this.since.push(mv.m);
    if (C.isSolved(mv.state)) this.since = [];
    if (!this.clip) return;
    const { state, ...rest } = mv;
    this.clip.moves.push(rest); this.clip.state = state; this.clip.tLast = t;
    if (this.target && C.equal(state, this.target)) this.clip.scrambledAt = this.clip.moves.length;
  }
  gyro(q, t) { if (this.clip) this.clip.gyro.push([Math.round(t * 10) / 10, ...q.map((x) => +x.toFixed(4))]); }
  /** The solve's time in ms, first turn to last turn by the cube's clock; null when the scramble on screen wasn't done */
  time() {
    const c = this.clip, a = c && c.scrambledAt !== null && c.moves[c.scrambledAt], b = a && C.isSolved(c.state) && c.moves[c.moves.length - 1];
    const ms = !b ? 0 : a.tc !== null && b.tc !== null ? b.tc - a.tc : a.tl !== null && b.tl !== null ? b.tl - a.tl : 0;
    return ms > 0 ? ms : null;
  }
  /** 'solved' or 'long' when the clip should end now, else null */
  due(t) {
    const c = this.clip;
    if (!c) return null;
    const quiet = t - c.tLast;
    if (c.moves.length >= this.minTurns && C.isSolved(c.state) && quiet >= this.quietMs) return 'solved';
    return t - c.t0 >= this.maxMs && quiet >= this.pauseMs ? 'long' : null;
  }
}
