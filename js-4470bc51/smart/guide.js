// Following a scramble on a smart cube: which moves are done, what is half done, and what to turn to
// get back when it went wrong (undo the last turns, or a fresh route from the solver when it's far off).

import * as C from '../camera/cube/cube.js';
import { route } from './solve.js';
import { reported } from './human.js';

// moves as the cube reports them (a wide turn is the opposite layer, and the cube's centres go round)
function tokens(alg) {
  const out = []; let ori = 0, pre = '';
  for (const m of C.parseAlg(alg)) {
    const r = reported([m], ori), plain = C.formatMove(m.face, m.amount), name = /^[udrlfb]/.test(plain) ? plain[0].toUpperCase() + 'w' + plain.slice(1) : plain; ori = r.end;
    if (C.isRotation(m.face)) { pre += name + ' '; continue; }
    if (!r.turns.length) continue;
    if (C.isSlice(m.face)) throw new Error('slice');
    const t = r.turns[0].m; out.push({ f: t[0], a: (r.turns.length * (t.length > 1 ? 3 : 1)) % 4, name: pre + name }); pre = '';
  }
  return out;
}
const write = (list) => list.map((m) => m.f + ['', '', '2', "'"][m.a]), label = (list) => list.map((m) => m.name);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** The scramble as you work through it: done, next, or wrong. */
export const followHtml = (g, text = '') => g.moves.map((m, i) => `<span class="${i < g.done || g.ready ? 'done' : i === g.done ? `now${g.half ? ' half' : ''}${g.fix ? ' off' : ''}` : ''}">${esc(m)}</span>`).join(' ') || esc(text);
const SOLVED = '<button type="button" class="cs-link" data-cube-solved title="The cube in your hands is solved">It is solved</button>'; // connect.js handles it
/** What to say under it, or '' */
export const fixHtml = (g) => (g.fix ? `${g.jump ? 'turn' : 'undo with'} <b>${esc(g.fix.join(' '))}</b>${g.done ? '' : ' ' + SOLVED}` : !g.own && !g.ready && !g.done ? 'Your cube isn’t solved, so this is another way to the same scramble. ' + SOLVED : '');

export class Guide {
  /** onChange({ done, total, half, fix, ready, text }) after every turn; fix = moves to make first, or null */
  constructor(onChange) { this.cb = onChange; this.seq = 0; this.moves = []; }
  /** Scramble from the state the cube is in now. False if it can't be followed (slices). */
  async load(scramble, state) {
    const seq = ++this.seq; this.ready = false; this.state = state;
    let list; try { list = tokens(scramble); } catch { list = null; }
    if (!list) { this.moves = []; this.target = null; return false; }
    this.text = write(list); this.target = C.applyAlg(C.solved(), this.text.join(' ')); this.own = true;
    if (!C.isSolved(state)) { // a cube that isn't solved gets its own way to the same scramble
      this.moves = []; const r = await route(state, this.target, { ms: 80 }); if (seq !== this.seq) return false;
      list = r ? tokens(r.join(' ')) : []; this.own = false;
    }
    this._plan(list, state); this._update(); if (!C.equal(this.state, state)) this.sync(this.state);
    return true;
  }
  _plan(list, from) { this.moves = list; this.path = [from]; for (const m of list) this.path.push(C.apply(this.path[this.path.length - 1], m.f, m.a === 3 ? -1 : m.a)); this.at = 0; this.off = []; }
  /** the cube turned: m = "R" | "R'" */
  move(m, state) {
    this.state = state; if (!this.target || !this.moves.length) { if (this.target && C.equal(state, this.target)) this._done(); return; }
    const f = m[0], a = m.length > 1 ? 3 : 1;
    // the turns made since the last right place, simplified
    const last = this.off[this.off.length - 1];
    const opp = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' }[f], prev = this.off[this.off.length - 2];
    if (last && last.f === f) { last.a = (last.a + a) % 4; if (!last.a) this.off.pop(); } else if (prev && last.f === opp && prev.f === f) { prev.a = (prev.a + a) % 4; if (!prev.a) this.off.splice(this.off.length - 2, 1); } else this.off.push({ f, a });
    this.sync(state);
  }
  sync(state) {
    this.state = state; if (!this.path) return;
    // further along (or back) on the scramble's own path?
    for (let d = 0; d < this.path.length; d++) for (const i of d ? [this.at + d, this.at - d] : [this.at]) {
      if (i >= 0 && i < this.path.length && C.equal(this.path[i], state)) { this.at = i; this.off = []; this._update(); return; }
    }
    this._update();
    if (this.off.length > 3) this._reroute();
  }
  async _reroute() {
    const seq = this.seq, state = this.state, r = await route(state, this.target, { ms: 80 });
    if (seq !== this.seq || !r || !this.off.length) return;
    if (r.length >= this.off.length + this.moves.length - this.at) return; // undoing is shorter
    if (!C.equal(state, this.state)) { this._reroute(); return; }
    this.own = false; this._plan(tokens(r.join(' ')), state); this._update();
  }
  _done() { if (!this.ready) { this.ready = true; this._emit({ half: false, fix: null }); } }
  _emit(x) { this.cb({ done: this.at ?? 0, total: this.moves.length, moves: label(this.moves), own: this.own, ready: this.ready, ...x }); }
  _update() {
    this.ready = C.equal(this.state, this.target);
    let half = false, fix = null;
    if (this.off.length && !this.ready) {
      const nx = this.moves[this.at], nx2 = this.moves[this.at + 1];
      const par = nx2 && 'UD RL FB'.split(' ').some((p) => p.includes(nx.f) && p.includes(nx2.f));
      // half of a half turn, or the second of two parallel moves first, is not a mistake
      if (nx && this.off.length === 1 && this.off[0].f === nx.f && nx.a === 2 && this.off[0].a !== 2) half = true;
      else if (par && this.off.length === 1 && this.off[0].f === nx2.f && (this.off[0].a === nx2.a || nx2.a === 2)) half = true;
      else if (par && this.off.length === 2 && this.off.every((o) => [nx, nx2].some((n) => n.f === o.f && (n.a === o.a || n.a === 2)))) half = true;
      else {
        const back = this.off.slice().reverse().map((m) => ({ f: m.f, a: 4 - m.a }));
        // a turn of the right layer by the wrong amount: fix it and go on in one turn
        if (nx && this.off.length === 1 && this.off[0].f === nx.f) { fix = write([{ f: nx.f, a: (nx.a - this.off[0].a + 4) % 4 }]); this._emit({ half, fix, jump: true }); return; }
        fix = write(back);
      }
    }
    this._emit({ half, fix });
  }
}
