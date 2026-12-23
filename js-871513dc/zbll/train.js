// One training round, without a screen: puts cases on the cube, watches the turns, grades them, helps
// when it goes wrong and decides what comes next. app.js shows it; the tests run it on their own.
//
//   setup → look → run → next case          phases
//              ↘ back → look → run ↗         (went wrong: turn back to the case, then try it again)
//
// What a case is up for (kind):
//   review    it was due: the first attempt counts for the schedule
//   again     a review that went wrong, once more a few cases later
//   practice  you picked it; nothing is scheduled
//   try       new to you: maybe you know it already
//   show      the alg is on screen, the next move lit
//   repeat    the alg is hidden; a short pause shows the next trigger
//   mix       the same, between the other new cases; solved cleanly = learned

import * as C from '../camera/cube/cube.js';
import { Guide } from '../smart/guide.js';
import { route } from '../smart/solve.js';
import { waysFor, Follow, countMoves } from './algs.js';
import { caseById, ranked, deal, givesAway } from './data.js';
import { measure, grade, usual, SPARE } from './grade.js';
import { dayOf } from './schedule.js';

export const TIMES = { repeat: 2000, mix: 2500, other: 8000, lost: 3000, start: 5000 }; // how long a pause may be before it helps
const same = (list) => list.length >= 4 && list.slice(-4).every((x) => x.m === list[list.length - 1].m);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };
/** shuffled, and the same subset not twice in a row when it can be helped */
export function mixed(ids) {
  const left = shuffle(ids.slice()), out = []; const sub = (id) => id.slice(0, id.lastIndexOf('-'));
  while (left.length) { const last = out.length ? sub(out[out.length - 1]) : '', i = Math.max(0, left.findIndex((id) => sub(id) !== last)); out.push(left.splice(i, 1)[0]); } return out;
}

/** The way to a case from however the cube is, followed move by move. */
class Setup extends Guide {
  constructor(cb) { super(cb); this.ready_ = new Map(); }
  static plan(moves) { return moves.map((m) => ({ f: m[0], a: m[1] === '2' ? 2 : m[1] === "'" ? 3 : 1, name: m })); }
  /** work out the next setup while this case is still being solved */
  prepare(id) { if (this.ready_.size > 3) this.ready_.clear(); if (!this.ready_.has(id)) this.ready_.set(id, this._best(C.solved(), () => deal(caseById(id)), caseById(id), 2, 200, this.seq)); }
  async _best(from, target, cs, tries, ms, seq = null) { // the shortest of a few; seq: stop looking once somebody is waiting
    let best = null; for (let i = 0; i < tries + 6; i++) { if (seq !== null && seq !== this.seq && (best || i)) break; const to = target(), r = await this._route(from, to, ms, !!cs); if (r && !(cs && givesAway(cs, r)) && (!best || r.length < best.moves.length)) best = { to, moves: r }; if (best && i >= tries - 1) break; } return best;
  }
  /** The solver always finds the same way, and for some cases that is an alg backwards; a random first turn makes each setup a new one. */
  async _route(from, to, ms, vary) {
    const first = vary ? 'RLFBD'[Math.floor(Math.random() * 5)] + ['', "'", '2'][Math.floor(Math.random() * 3)] : null, r = await route(first ? C.applyAlg(from, first) : from, to, { ms, good: 16 }).catch(() => null);
    return !r || !first ? r : r[0] && r[0][0] === first[0] ? route(from, to, { ms, good: 16 }) : [first, ...r];
  }
  /** to: one state to reach, or null for a fresh lie of this case; undo: turns that would do it */
  async go(cs, state, { to = null, undo = null } = {}) {
    const seq = ++this.seq; this.ready = false; this.state = state; this.moves = []; this.path = null; this.target = null; this.at = 0; this.off = [];
    let x = null; if (!to && C.isSolved(state)) { const p = this.ready_.get(cs.id); this.ready_.delete(cs.id); if (p) x = await p; }
    if (!x) x = to ? await this._best(state, () => to, null, 1, 80) : await this._best(state, () => deal(cs), cs, 2, 60);
    if (undo && C.equal(C.applyAlg(state, undo.join(' ')), to) && (!x || undo.length <= x.moves.length + 2)) x = { to, moves: undo };
    if (seq !== this.seq) return; if (!C.equal(this.state, state)) return this.go(cs, this.state, { to }); // turned while it was thinking
    if (!x) throw new Error('no way to this case'); this.target = x.to; this.own = true; this._plan(Setup.plan(x.moves), state); this._update();
  }
}

export class Trainer {
  /** onChange(): draw again; save(review): keep it; schedule: a Schedule; now(): for tests */
  constructor({ schedule, save, onChange, times = TIMES }) {
    Object.assign(this, { schedule, save, change: onChange, times, phase: 'idle', queue: [], item: null, last: null, results: [], state: C.solved(), seq: 0 });
    this.guide = new Setup((g) => this._guided(g)); this.g = null;
  }
  // ---------------------------------------------------------------- the round
  /** mode: 'review' | 'learn' | 'practice'; state: the cube now */
  begin(mode, ids, state) {
    this.stop(true); this.mode = mode; this.state = state; this.results = []; this.last = null; this.total = ids.length; this.points = new Map(ids.map((id) => [id, 0])); this.mixing = false;
    this.queue = (mode === 'learn' ? ids : mixed(ids)).map((id) => ({ id, kind: mode === 'learn' ? 'try' : mode === 'review' || this.schedule.dueDay(id) <= dayOf() && this.schedule.known(id) ? 'review' : 'practice' }));
    this._next();
  }
  stop(quiet = false) { clearTimeout(this.timer); this.guide.seq++; this.guide.target = this.guide.path = null; this.guide.moves = []; this.phase = 'idle'; this.item = null; this.queue = []; this.note = ''; if (!quiet) this.change(); }
  /** how far through, 0–1 */
  get progress() { const full = this.mode === 'learn' ? 3 : 1; let n = 0; for (const v of this.points.values()) n += Math.min(full, v) / full; return this.total ? n / this.total : 0; }
  get left() { return [...this.points.values()].filter((v) => v < (this.mode === 'learn' ? 3 : 1)).length; }
  get cs() { return this.item && caseById(this.item.id); }
  _next() {
    clearTimeout(this.timer); this.hinted = this.failed = this.retry = false; this.saved = null;
    if (this.mode === 'learn' && !this.mixing && this.queue.length && this.queue.every((x) => x.kind === 'mix')) { this.mixing = true; shuffle(this.queue); if (this.queue.length > 1 && this.item && this.queue[0].id === this.item.id) this.queue.push(this.queue.shift()); }
    this.item = this.queue.shift() || null; if (!this.item) { this.phase = 'end'; this.change(); return; }
    this._setup();
  }
  _setup(how = {}) {
    const seq = ++this.seq; this.at = null; this.phase = how.to ? 'back' : 'setup'; this.g = null; this.shown = 0; this.guide.go(this.cs, this.state, how).catch((e) => { if (seq === this.seq) { console.warn(e); this._again('That didn’t work out, here is another way.'); } }); this.change();
  }
  /** the same thing over, without counting it */
  _again(note) { this.note = note; this.retry = false; this.failed = this.hinted = false; this.saved = null; this._setup(); }
  _guided(g) { this.g = g; if (g.ready && (this.phase === 'setup' || this.phase === 'back')) { this._arm(this.state, this.at ?? performance.now()); return; } this.change(); }
  _arm(state, t) {
    const list = ranked(this.cs); this.phase = 'look'; this.start = state; this.ways = waysFor(state, list); this.follow = this._follow(); this.turns = []; this.readyAt = t; this.shown = 0; this.wrong = null;
    this.note = ''; if (this.retry || this.item.kind === 'repeat' || this.item.kind === 'mix') this.timer = setTimeout(() => { if (this.phase === 'look') this.hint(); }, this.times.start); const nx = this.queue[0]; this.guide.prepare(['show', 'repeat'].includes(this.item.kind) || !nx ? this.item.id : nx.id); this.change();
  }
  _follow() { const list = ranked(this.cs); return new Follow(this.ways, (s) => waysFor(s, list)); }
  // ---------------------------------------------------------------- the cube
  /** a turn as you hold it: m = "R" | "R'", the state after it, when */
  turn(m, state, t) {
    this.state = state; this.at = t;
    if (this.phase === 'setup' || this.phase === 'back') { this.guide.move(m, state); return; }
    if (this.phase !== 'look' && this.phase !== 'run') return;
    clearTimeout(this.timer); this.turns.push({ m, t }); this.phase = 'run'; const f = this.follow, was = f.way, pre = f.pre; f.move(m, state, this.shown > 0 || this.item.kind === 'show');
    if (this.shown && f.way !== was) { if (f.pre !== pre) this.shown += (f.way.units[0].trig === 0) - (was.units[0].trig === 0); else this._reach(); }
    if (C.isSolved(state)) { this._done(); return; }
    if (this.turns.length === 4 && same(this.turns)) { this.turns = []; this.phase = 'look'; this.follow = this._follow(); this.hint(); return; } // the same side four times: "help". The cube is back at the start, so the alg is too
    if (this.item.kind !== 'show' && this.follow.lost && countMoves(this.turns) > Math.max(this.ways[0].moves, this.follow.way.moves) + SPARE) { this._fail('Too many turns.'); return; }
    if (this.item.kind === 'show' && this.follow.cur.off.length > 5) { this._fail(''); return; } // far off: a fresh way back is shorter
    this._wait(); this.change();
  }
  /** the cube's state changed without turns (it reconnected, or lost some) */
  jump(state) {
    const was = this.state; this.state = state; if (C.equal(was, state) || this.phase === 'idle' || this.phase === 'end') return;
    if (this.phase === 'setup' || this.phase === 'back') { this._setup(this.phase === 'back' ? { to: this.start } : {}); return; }
    if (C.isSolved(state) && this.turns.length) { this._done(); return; }
    this._again('Your cube missed a turn, so that one doesn’t count.');
  }
  _wait() {
    const k = this.item.kind, quick = this.retry || k === 'repeat'; if (k === 'show') return;
    this.timer = setTimeout(() => { if (this.phase !== 'run' || (!this.follow.lost && this.follow.at < this.shown)) return; if (this.follow.lost) this._fail('That went somewhere else.'); else if (k !== 'try') this.hint(); }, this.follow.lost ? this.times.lost : quick ? this.times.repeat : k === 'mix' ? this.times.mix : this.times.other);
  }
  /** show the trigger you're at, and one more each time after that */
  hint() {
    if (this.phase !== 'look' && this.phase !== 'run') return; if (this.item.kind === 'show') return; clearTimeout(this.timer);
    this.hinted = true; if (this.item.kind === 'try') { this.item.kind = 'show'; if (this.follow.lost || this.follow.way.rank || this.follow.way.front) this._fail(''); else this.change(); return; } // the lesson is your own alg, from green in front
    if (this.follow.lost) { this._fail('That went somewhere else.'); return; }
    const u = this.follow.way.units, next = u.findIndex((x, i) => i >= Math.max(this.follow.at, this.shown)); if (next < 0) return;
    let to = next; while (to < u.length && u[to].trig === u[next].trig) to++; if (u[next].trig === 0) { const t = u[to] && u[to].trig; while (to < u.length && u[to].trig === t) to++; } // a U turn alone says little
    this.shown = to; this.change();
  }
  _reach() { const u = this.follow.way.units; let to = this.follow.at; while (to < u.length && (to === this.follow.at || u[to].trig === u[to - 1].trig)) to++; this.shown = Math.max(to, 0); }
  skip() { if (!this.item || this.phase === 'end') return; const x = this.item; if (this.queue.length) this.queue.push(x); else this.points.delete(x.id); if (!this.queue.length) this.item = null; this._next(); }
  // ---------------------------------------------------------------- how it went
  _fail(note) {
    clearTimeout(this.timer); const k = this.item.kind; this.failed = true; this.note = note; if (k === 'try') this.item.kind = 'show'; else if (k !== 'show' && !this.retry) this._record();
    this.retry = k !== 'try' && k !== 'show'; this._setup({ to: this.start, undo: this.follow.back() });
  }
  _done() {
    clearTimeout(this.timer); const x = this.item, clean = !this.failed && !this.hinted && !this.retry; let ok = clean; if (!this.retry) ok = this._record() > 1 && clean;
    if (x.kind === 'review' || x.kind === 'again' || x.kind === 'practice') { if (ok) this.points.set(x.id, 1); else this.queue.splice(Math.min(3, this.queue.length), 0, { id: x.id, kind: x.kind === 'practice' ? 'practice' : 'again' }); } else if (x.kind === 'try') { if (ok) this.points.set(x.id, 3); else this.queue.unshift({ id: x.id, kind: 'show' }); } else if (x.kind === 'show') { this.last = null; this.points.set(x.id, 1); this.queue.unshift({ id: x.id, kind: 'repeat', n: 0 }); } else if (x.kind === 'repeat') {
      if (ok || x.n >= 2) { this.points.set(x.id, 2); this.queue.push({ id: x.id, kind: 'mix', n: 0 }); } else this.queue.unshift({ id: x.id, kind: 'repeat', n: x.n + 1 });
    } else if (x.kind === 'mix') { if (ok) this.points.set(x.id, 3); else this.queue.push({ id: x.id, kind: 'mix', n: x.n + 1 }); }
    this._next();
  }
  /** keep this attempt; returns its grade */
  _record() {
    const x = this.item, f = this.follow, way = f.lost ? this.ways[0] : f.way, m = measure(this.turns, this.readyAt), day = dayOf(), own = usual(this.schedule.list, x.id), solved = C.isSolved(this.state);
    const auto = grade(m, { alg: way.moves, failed: this.failed, hint: this.hinted, base: own }); let g = auto.g, why = auto.why, counts = x.kind === 'review' && !this.schedule.counted(x.id, day);
    if (x.kind === 'show') return 0; // following the alg on screen says nothing yet
    if (x.kind === 'try') { if (g === 1) return 1; counts = true; why = 'you know this one'; }
    if (x.kind === 'mix' && g > 1) { counts = !this.schedule.known(x.id); g = x.n ? 2 : 3; why = 'learned'; }
    const r = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), day, c: x.id, k: x.kind, s: counts ? 1 : 0, g, r: m.rec, e: solved ? m.exec : null, n: m.moves, p: m.gap, ...(this.hinted ? { h: 1 } : {}), ...(solved ? { alg: f.lost ? null : way.alg } : { f: 1 }) };
    this.schedule.add(r); this.save(r); this.last = { r, why, cs: this.cs, way }; this.results.push(this.last); return g;
  }
  /** "wrong grade": the last attempt was really this */
  regrade(g) {
    const l = this.last; if (!l || l.r.g === g) return; const r = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), fix: l.r.id, g }; this.schedule.add(r); this.save(r); const bad = l.r.g === 1; l.r = { ...l.r, g }; l.why = 'your grade';
    if (l.r.k === 'review' || l.r.k === 'again') { // and whether it comes back this round
      const i = this.queue.findIndex((x) => x.id === l.r.c && x.kind === 'again'); if (bad && g > 1) { if (i >= 0) this.queue.splice(i, 1); this.points.set(l.r.c, 1); if (this.item && this.item.id === l.r.c && this.item.kind === 'again') { this._next(); return; } } else if (!bad && g === 1 && i < 0 && this.phase !== 'end') { this.points.set(l.r.c, 0); this.queue.splice(Math.min(3, this.queue.length), 0, { id: l.r.c, kind: 'again' }); }
    }
    this.change();
  }
  /** what may be seen of the alg now: { units: [{ text, trig, done, now, hidden }], lost, undo } or null */
  get alg() {
    if (!this.item || !this.follow || !['look', 'run', 'back'].includes(this.phase)) return null; const k = this.item.kind, all = k === 'show' || this.phase === 'back', way = this.phase === 'back' ? this.ways[0] : this.follow.way, at = this.phase === 'back' ? -1 : this.follow.at;
    if (!all && !this.shown) return null;
    return { units: way.units.map((u, i) => ({ text: u.text, trig: u.trig, done: i < at, now: i === at, hidden: !all && i >= this.shown })), lost: this.phase !== 'back' && this.follow.lost, undo: this.phase !== 'back' && this.follow.lost ? this.follow.undo() : null, alg: way.alg };
  }
}
