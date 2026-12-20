// When each case comes back: FSRS (ts-fsrs), worked out from the list of reviews alone, so the list is
// all that has to be kept. A training day starts at 4 in the morning.

import { fsrs, createEmptyCard } from '../../vendor/ts-fsrs/ts-fsrs.js';

const DAY = 86400000;
export const dayOf = (ms = Date.now()) => { const d = new Date(ms - 4 * 3600000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const noon = (day) => new Date(`${day}T12:00:00Z`); // whole days, whatever the clock or the time zone does
export const addDays = (day, n) => new Date(noon(day).getTime() + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((noon(b) - noon(a)) / DAY);
export const MATURE = 21;

export class Schedule {
  constructor(reviews = [], { recall = 0.95 } = {}) { this.f = fsrs({ request_retention: recall, enable_fuzz: true, enable_short_term: false, maximum_interval: 365 }); this.load(reviews); }
  load(reviews) {
    this.list = []; this.byId = new Map(); this.cards = new Map(); this.learned = new Map();
    for (const r of reviews.slice().sort((a, b) => a.at - b.at)) this.add(r);
  }
  /** a review { id, at, day, c: case, k: kind, s: 1 if it counts for the schedule, g: grade, … } or a correction { fix: review id, g } */
  add(r) {
    if (r.fix) { const was = this.byId.get(r.fix); if (was) { was.g = r.g; was.own = true; if (was.s) this._again(was.c); } return; }
    const x = { ...r }; this.list.push(x); this.byId.set(x.id, x); if (x.s) this._next(x);
  }
  _next(x) {
    const card = this.cards.get(x.c) || createEmptyCard(noon(x.day)); if (!this.learned.has(x.c)) this.learned.set(x.c, x.day);
    this.cards.set(x.c, this.f.next(card, noon(x.day), x.g).card);
  }
  _again(id) { this.cards.delete(id); this.learned.delete(id); for (const x of this.list) if (x.c === id && x.s) this._next(x); }
  known(id) { return this.cards.has(id); }
  /** the day a case is due, or null if you haven't learned it */
  dueDay(id) { const c = this.cards.get(id); return c ? c.due.toISOString().slice(0, 10) : null; }
  due(day = dayOf()) { return [...this.cards.keys()].filter((id) => this.dueDay(id) <= day).sort((a, b) => (this.dueDay(a) < this.dueDay(b) ? -1 : 1)); }
  mature(id, day = dayOf()) { const d = this.dueDay(id); return !!d && daysBetween(day, d) >= MATURE; }
  /** this case already had its one attempt that counts today */
  counted(id, day = dayOf()) { return this.list.some((x) => x.c === id && x.s && x.day === day); }
  lastLearned() { let d = null; for (const v of this.learned.values()) if (!d || v > d) d = v; return d; }
}
