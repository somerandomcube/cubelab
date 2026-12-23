// Small split timer for the Sprint page: hold Space (or press on the timer) until it turns green,
// release to start; every press while running ends a phase; the last one stops.
// Phases: 1 (plain), 2 (memo | execution).

import { newScramble } from '../scramble.js';

export function fmtRun(ms) {
  if (!Number.isFinite(ms)) return 'DNF';
  const t = Math.max(0, ms) / 1000;
  if (t < 60) return t.toFixed(2);
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  if (m < 60) return `${m}:${s.toFixed(2).padStart(5, '0')}`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${s.toFixed(0).padStart(2, '0')}`;
}

export class SplitTimer {
  constructor({ phases = 2, hold = 300, onChange = () => {}, onStop = () => {} }) {
    Object.assign(this, { phases, hold, onChange, onStop });
    this.state = 'idle';
    this.t0 = 0;
    this.splits = [];
    this.ms = 0;
    this._raf = 0;
    this._iv = 0;
    this._hold = 0;
  }
  elapsed() { return this.state === 'running' ? performance.now() - this.t0 : this.ms; }
  get running() { return this.state === 'running'; }
  get armed() { return this.state === 'holding' || this.state === 'ready'; }

  down() {
    if (this.state === 'running') { this._press(); return; }
    if (this.state !== 'idle' && this.state !== 'stopped') return;
    this.state = 'holding';
    this.onChange(this);
    clearTimeout(this._hold);
    this._hold = setTimeout(() => { if (this.state === 'holding') { this.state = 'ready'; this.onChange(this); } }, this.hold);
  }
  up() {
    clearTimeout(this._hold);
    if (this.state === 'ready') this._start();
    else if (this.state === 'holding') { this.state = 'idle'; this.onChange(this); }
  }
  cancel() {
    clearTimeout(this._hold);
    this._stopTick();
    this.state = 'idle';
    this.splits = [];
    this.ms = 0;
    this.onChange(this);
  }
  _start() {
    this.state = 'running';
    this.t0 = performance.now();
    this.splits = [];
    this.onChange(this);
    const tick = () => { if (this.state !== 'running') return; this.onChange(this); this._raf = requestAnimationFrame(tick); };
    this._raf = requestAnimationFrame(tick);
    // rAF stops in background tabs; keep the display roughly alive anyway
    this._iv = setInterval(() => { if (this.state === 'running') this.onChange(this); }, 250);
  }
  _stopTick() { cancelAnimationFrame(this._raf); clearInterval(this._iv); }
  /** end the phase at this moment (performance clock), e.g. when the cube says a turn happened */
  press(at) { if (this.state === 'running') this._press(at); }
  /** start now, without holding Space */
  go(at = performance.now()) { if (this.state !== 'running') { clearTimeout(this._hold); this._start(); this.t0 = at; } }
  _press(at = performance.now()) {
    const t = Math.max(0, Math.round(at - this.t0));
    if (this.splits.length < this.phases - 1) { this.splits.push(t); this.onChange(this); return; }
    this._stopTick();
    this.ms = t;
    this.state = 'stopped';
    this.onChange(this);
    this.onStop({ ms: t, splits: this.splits.slice() });
  }
}

// ------------------------------------------------------------------ scrambles, one ready ahead

const ready = {};
const pending = {};

function fallback(ev) {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  if (ev === 'fto') {
    const f = ['U', 'F', 'L', 'R', 'B', 'D', 'BL', 'BR'];
    const out = [];
    let last = '';
    while (out.length < 30) { const x = pick(f); if (x === last) continue; last = x; out.push(x + pick(['', "'"])); }
    return { alg: out.join(' '), official: false };
  }
  const faces = ['U', 'D', 'R', 'L', 'F', 'B'];
  const out = [];
  let last = '';
  const n = ev === '444bf' ? 46 : 25;
  while (out.length < n) {
    const f = pick(faces);
    if (f === last) continue;
    last = f;
    out.push(f + (ev === '444bf' && 'URF'.includes(f) && Math.random() < 0.5 ? 'w' : '') + pick(['', "'", '2']));
  }
  if (ev === '333bf') out.push(pick(['Rw', "Rw'", 'Rw2', 'Fw', "Fw'"]), pick(['Uw', "Uw'", 'Uw2']));
  return { alg: out.join(' '), official: false };
}

async function gen(ev) {
  try {
    const r = await Promise.race([
      newScramble(ev),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ev === '444bf' ? 30000 : 12000)),
    ]);
    return { alg: r.alg, official: r.official !== false };
  } catch {
    return fallback(ev);
  }
}

/** the next scramble will be this one (tests with a solve that belongs to it) */
export async function putNext(ev, alg) { if (pending[ev]) await pending[ev]; ready[ev] = { alg, official: false }; }
export function prefetch(ev) {
  if (ready[ev] || pending[ev]) return;
  pending[ev] = gen(ev).then((s) => { ready[ev] = s; pending[ev] = null; });
}

// { alg, official }
export async function nextScramble(ev) {
  if (!ready[ev] && pending[ev]) await pending[ev];
  let s = ready[ev];
  ready[ev] = null;
  if (!s) s = await gen(ev);
  prefetch(ev);
  return s;
}
