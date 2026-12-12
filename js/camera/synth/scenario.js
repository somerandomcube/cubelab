// Synthetic solve scenarios: a timed move sequence (in the solver's frame), the physical
// cube pose over time (rotations, wobble, peeks, regrips), hand poses, and camera placement.
// Produces renderer snapshots and exact per-frame ground truth.

import * as C from '../cube/cube.js';
import { MOVE_DEFS, isRotation } from '../cube/cube.js';
import { axisAngle, mul, transpose, rotationMatrix, I3 } from '../track/orient.js';

// ---------- sequences ----------

let ALGS = null;
export async function loadAlgs(base = new URL('../data/algs/', import.meta.url).href) {
  if (ALGS) return ALGS;
  const sets = {};
  for (const name of ['F2L', 'OLL', 'PLL', 'COLL']) {
    const d = await (await fetch(base + name + '.json')).json();
    sets[name] = Object.values(d.cases).flatMap((c) => Object.keys(c.algs));
  }
  ALGS = sets;
  return sets;
}

const AUF = ['', 'U', "U'", 'U2'];

/**
 * Human-like "alg soup": cross-like D/F/R/L moves, F2L inserts with occasional y rotations,
 * OLL, PLL, AUF — real finger-trick sequences from the alg lists, at a target TPS.
 * Returns { tokens: [{token, chunk}], chunks }.
 */
export function algSoup(rand, algs) {
  const pick = (a) => a[(rand() * a.length) | 0];
  const chunks = [];
  // inspection-ish rotation + cross
  if (rand() < 0.5) chunks.push(pick(['x2', 'z2', 'x2 y', "x2 y'", 'z2 y']));
  const crossMoves = [];
  const faces = ['D', 'F', 'R', 'L', 'B', 'U'];
  let last = '';
  for (let i = 0; i < 6 + ((rand() * 3) | 0); i++) {
    let f; do f = pick(faces); while (f === last);
    last = f;
    crossMoves.push(f + pick(['', "'", '2']));
  }
  chunks.push(crossMoves.join(' '));
  for (let p = 0; p < 4; p++) {
    let c = pick(algs.F2L);
    if (rand() < 0.35) c = pick(['y', "y'", 'y2']) + ' ' + c;
    if (rand() < 0.5) c = pick(AUF.slice(1)) + ' ' + c;
    chunks.push(c);
  }
  chunks.push((rand() < 0.5 ? pick(AUF.slice(1)) + ' ' : '') + pick(algs.OLL));
  chunks.push((rand() < 0.6 ? pick(AUF.slice(1)) + ' ' : '') + pick(algs.PLL));
  if (rand() < 0.7) chunks.push(pick(AUF.slice(1)));
  const tokens = [];
  chunks.forEach((c, ci) => { for (const m of C.parseAlg(c)) tokens.push({ ...m, chunk: ci }); });
  return { tokens, chunks };
}

/** Random face-turn sequence (no rotations) — used for decoder-only tests. */
export function randomTurns(rand, n, pool = ['U', 'R', 'F', 'D', 'L', 'B']) {
  const out = [];
  let last = '';
  for (let i = 0; i < n; i++) {
    let f; do f = pool[(rand() * pool.length) | 0]; while (f === last);
    last = f;
    out.push({ ...C.parseMove(f + ['', "'", '2'][(rand() * 3) | 0]), chunk: 0 });
  }
  return { tokens: out, chunks: [] };
}

/**
 * Assign times. Quarter turns take `qt` ms (50–100 ms at speed), half turns ~1.5x,
 * rotations 150–300 ms. Within a chunk moves follow with short gaps; between chunks there is
 * a recognition pause. Everything is scaled so overall STM/second ≈ tps.
 */
export function timeSequence(rand, tokens, { tps = 8, t0 = 600 } = {}) {
  const turns = tokens.filter((m) => !isRotation(m.face)).length;
  const qt = Math.max(40, Math.min(110, 1000 / (tps * 1.6)));        // faster solvers turn faster
  const rotK = Math.min(1, 8 / tps);
  const events = [];
  let t = t0;
  const raw = [];
  let prevChunk = tokens.length ? tokens[0].chunk : 0;
  for (const m of tokens) {
    if (m.chunk !== prevChunk) { raw.push({ pause: true }); prevChunk = m.chunk; }
    const rot = isRotation(m.face);
    const half = Math.abs(m.amount) === 2;
    const dur = rot ? (half ? 280 : 200) * rotK * (0.8 + rand() * 0.4) : qt * (half ? 1.5 : 1) * (0.85 + rand() * 0.3);
    raw.push({ m, dur, gap: rot ? (30 + rand() * 50) * rotK : rand() * qt * 0.25 });
  }
  // time spent turning vs pauses so the overall rate matches tps
  const busy = raw.reduce((s, r) => s + (r.pause ? 0 : r.dur + r.gap), 0);
  const total = (turns / tps) * 1000;
  const nPause = raw.filter((r) => r.pause).length;
  const pause = nPause ? Math.max(25, (total - busy) / nPause) : 0;
  for (const r of raw) {
    if (r.pause) { t += pause * (0.6 + rand() * 0.8); continue; }
    events.push({ face: r.m.face, amount: r.m.amount, token: r.m.token, t0: t, t1: t + r.dur, chunk: r.m.chunk });
    t += r.dur + r.gap;
  }
  return { events, end: t };
}

// ---------- physics: body frame vs solver frame ----------

import { turnInBody } from '../track/frames.js';
export { turnInBody };
const AXV = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// smooth noise
function sines(rand, n, fmin, fmax) {
  const comps = Array.from({ length: n }, () => ({ f: fmin + rand() * (fmax - fmin), p: rand() * 6.283, a: 0.5 + rand() }));
  const norm = comps.reduce((s, c) => s + c.a, 0);
  return (t) => comps.reduce((s, c) => s + c.a * Math.sin(c.p + (6.283 * c.f * t) / 1000), 0) / norm;
}

export const PLACEMENTS = {
  front: { az: 180, el: 32, dist: 24 },     // facing the solver, elevated (sees U + B)
  top: { az: 180, el: 88, dist: 26 },       // straight down
  shoulder: { az: 12, el: 52, dist: 22 },   // behind/above the solver's right shoulder (sees U + F)
};

export function cameraFor(placement, { fovY = 45, jitter = null } = {}) {
  const p = typeof placement === 'string' ? PLACEMENTS[placement] : placement;
  const az = (p.az * Math.PI) / 180, el = (p.el * Math.PI) / 180;
  let eye = [Math.sin(az) * Math.cos(el) * p.dist, Math.sin(el) * p.dist, Math.cos(az) * Math.cos(el) * p.dist];
  let at = p.at || [0, 0, 0];
  if (jitter) { eye = eye.map((v, i) => v + jitter[i]); at = at.map((v, i) => v + jitter[3 + i] * 0.3); }
  const up = p.el > 80 ? [0, 0, -1] : [0, 1, 0];
  return { eye, at, up, fovY, placement: p };
}

export class Scenario {
  /**
   * @param o.startState solver-frame state at t=0 (Uint8Array)
   * @param o.events     timed solver-frame moves [{face, amount, t0, t1}]
   * @param o.placement  'front' | 'top' | 'shoulder' | {az, el, dist}
   */
  constructor(rand, o) {
    this.rand = rand;
    this.events = o.events;
    this.end = o.end ?? (o.events.length ? o.events[o.events.length - 1].t1 + 500 : 1000);
    this.cam = cameraFor(o.placement || 'front', { fovY: o.fovY || 45 });
    this.wobbleDeg = o.wobbleDeg ?? 6;
    this.peekRate = o.peekRate ?? 0.25;   // peeks per second
    this.handsOn = o.hands ?? true;
    // precompute orientation / body state at each event boundary
    let O = I3;
    let Sb = o.startState.slice();          // body frame == solver frame at t=0
    this.track = [];
    for (const e of this.events) {
      const entry = { e, O, Sb };
      if (isRotation(e.face)) {
        entry.rotAxis = { x: 0, y: 1, z: 2 }[e.face];
        O = mul(rotationMatrix(C.formatMove(e.face, e.amount)), O);
      } else {
        entry.body = turnInBody(e.face, e.amount, O);
        Sb = C.apply(Sb, entry.body.name, entry.body.amount);
      }
      this.track.push(entry);
    }
    this.finalO = O; this.finalSb = Sb;
    // wobble, sway and peeks
    this.wob = [0, 1, 2].map(() => sines(rand, 3, 0.15, 1.2));
    this.sway = [0, 1, 2].map(() => sines(rand, 2, 0.05, 0.4));
    this.peeks = [];
    for (let t = 300; t < this.end; t += 1000 / Math.max(0.01, this.peekRate) * (0.5 + rand())) {
      // only during pauses (not mid-turn)
      const busy = this.events.some((e) => t + 450 > e.t0 && t < e.t1);
      if (!busy) this.peeks.push({ t0: t, t1: t + 250 + rand() * 250, axis: rand() < 0.6 ? 0 : 1, deg: (rand() < 0.5 ? -1 : 1) * (20 + rand() * 30) });
    }
    this.handVar = Array.from({ length: 12 }, () => (rand() - 0.5));
  }

  _segmentAt(t) {
    // last event with t0 <= t
    let lo = 0, hi = this.track.length - 1, idx = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (this.track[m].e.t0 <= t) { idx = m; lo = m + 1; } else hi = m - 1; }
    return idx;
  }

  /** Physical state at time t (ms). */
  at(t) {
    const idx = this._segmentAt(t);
    let O = idx >= 0 ? this.track[idx].O : I3, Sb = idx >= 0 ? this.track[idx].Sb : this.track.length ? this.track[0].Sb : this.finalSb;
    let Rrot = I3, turn = null, active = null;
    if (idx >= 0) {
      const tr = this.track[idx];
      const { e } = tr;
      const p = Math.min(1, Math.max(0, (t - e.t0) / (e.t1 - e.t0)));
      const s = 0.5 - 0.5 * Math.cos(Math.PI * p);
      if (p >= 1) { // finished: advance to the post-event state
        const nxt = this.track[idx + 1];
        O = nxt ? nxt.O : this.finalO; Sb = nxt ? nxt.Sb : this.finalSb;
      } else if (tr.rotAxis !== undefined) {
        Rrot = axisAngle(AXV[tr.rotAxis], -90 * e.amount * s);
        active = { kind: 'rot', e, p };
      } else {
        const b = tr.body;
        const angles = [0, 0, 0];
        for (const l of b.layers) angles[l + 1] = b.deg * s;
        turn = { axis: b.axis, angles };
        active = { kind: 'turn', e, p, b };
      }
    }
    // wobble + peeks (rotation of the whole cube in the solver's hands)
    let W = I3;
    const w = this.wob.map((f) => f(t) * this.wobbleDeg);
    W = mul(axisAngle([1, 0, 0], w[0]), mul(axisAngle([0, 1, 0], w[1]), axisAngle([0, 0, 1], w[2] * 0.5)));
    for (const pk of this.peeks) if (t >= pk.t0 && t <= pk.t1) {
      W = mul(axisAngle(AXV[pk.axis], pk.deg * Math.sin((Math.PI * (t - pk.t0)) / (pk.t1 - pk.t0))), W);
    }
    const R = mul(W, mul(Rrot, O));
    const P = this.sway.map((f, i) => f(t) * [1.2, 0.8, 0.8][i]);
    return { O, Sb, R, W, P, turn, active };
  }

  /** Renderer snapshot at time t. */
  snapshot(t) {
    const a = this.at(t);
    const snap = { cam: this.cam, cube: { R: a.R, P: a.P }, state: a.Sb, turn: a.turn };
    if (this.handsOn) Object.assign(snap, this._hands(t, a));
    return snap;
  }

  _hands(t, a) {
    const v = this.handVar;
    // Realistic proportions (1 unit = one cubie ≈ 18.7 mm): palm ≈ 4.5 × 5 units, fingers ≈ 0.9
    // units thick (≈ 17 mm) with three phalanges, thumb on the front face, index finger on the
    // top-back edge, the other fingers wrapped over the back face with varied curl and spread.
    const thick = 0.42 + (v[10] + 0.5) * 0.1;            // finger radius 0.42–0.52
    const handPts = (side) => { // side +1 = right hand, -1 = left; solver-frame coords around the cube
      const X = (x) => x * side;
      const segs = [];
      const sx = v[0] * 0.5, sy = v[1] * 0.6;          // where the hand sits on the side face
      segs.push({ kind: 'sphere', a: [X(2.25 + 0.65 + sx * 0.3), -0.7 + sy, 0.15], r3: [0.68, 2.3, 2.1] });
      const chain = (pts, r, finger) => { for (let k = 0; k + 1 < pts.length; k++) segs.push({ a: pts[k], b: pts[k + 1], r: r * (1 - 0.08 * k), finger }); };
      // index finger along the top-back edge (it does the U flicks)
      chain([[X(2.5), 1.0 + sy * 0.4, -1.1], [X(1.9), 1.6, -1.55], [X(1.0), 1.95 + v[2] * 0.2, -1.45], [X(0.25 + v[6] * 0.4), 1.98, -0.9 - v[3] * 0.4]], thick, 'index');
      // middle, ring, pinky wrap over the back face; tips land anywhere from mid-face to the far edge
      [0.15, -0.75, -1.55].forEach((y0, i) => {
        const y = y0 + sy * 0.5 + v[4 + i] * 0.3;
        const curl = 0.6 + (v[7 + (i % 3)] + 0.5) * 1.1;     // how far across the back face the tip reaches
        chain([[X(2.55), y, -1.05], [X(1.95), y - 0.05, -1.95 - thick * 0.5], [X(1.95 - curl), y - 0.1, -2.0 - thick * 0.6],
          [X(1.95 - curl * 1.6), y - 0.15, -1.55 - thick]], thick * (1 - 0.06 * i), null);
      });
      // thumb on the front face
      chain([[X(2.5), -1.6 + sy, 1.1], [X(1.9), -0.9 + sy, 1.75 + thick * 0.4], [X(1.0 + v[8] * 0.5), -0.5 + v[9] * 0.6, 1.5 + thick]], thick * 1.08, 'thumb');
      return segs;
    };
    const right = handPts(1), left = handPts(-1);
    // wrist turns with R/L-side moves, index flicks with U moves (solver frame)
    if (a.active && a.active.kind === 'turn') {
      const { e, p } = a.active;
      const d = MOVE_DEFS[e.face];
      const s = 0.5 - 0.5 * Math.cos(Math.PI * p);
      const deg = d.dir * 90 * e.amount * s;
      const rotSegs = (segs, axis, ang) => {
        const M = axisAngle(AXV[axis], ang);
        const ap = (q) => [0, 1, 2].map((r) => M[r * 3] * q[0] + M[r * 3 + 1] * q[1] + M[r * 3 + 2] * q[2]);
        for (const s2 of segs) { s2.a = ap(s2.a); if (s2.b) s2.b = ap(s2.b); }
      };
      if (d.axis === 0 && d.layers.includes(1)) rotSegs(right, 0, deg);
      if (d.axis === 0 && d.layers.includes(-1)) rotSegs(left, 0, deg);
      if (d.axis === 1 && d.layers.includes(1)) {
        const hand = e.amount * d.dir < 0 ? right : left; // U (clockwise) → right index pushes
        const sgn = hand === right ? -1 : 1;
        for (const sg of hand) if (sg.finger === 'index' && sg.b) sg.b = [sg.b[0] + sgn * 1.4 * Math.sin(Math.PI * p), sg.b[1], sg.b[2] + 0.2];
      }
    }
    // to world: P + W·h
    const toW = (q) => [0, 1, 2].map((r) => a.P[r] + a.W[r * 3] * q[0] + a.W[r * 3 + 1] * q[1] + a.W[r * 3 + 2] * q[2]);
    const hands = [...right, ...left].map((s2) => ({ ...s2, a: toW(s2.a), b: s2.b ? toW(s2.b) : undefined, world: true }));
    const arms = [1, -1].map((side) => ({ a: toW([side * 2.95, -2.7, 0.5]), b: [side * 7.5, -9, 9], r: 1.2, sleeve: v[11] > 0 }));
    return { hands, arms };
  }

  /** Ground truth: solver-frame state at time t (after all events that ended by t). */
  truthState(t) {
    const a = this.at(t);
    // body state → solver frame: apply the rotations committed so far
    let s = a.Sb;
    for (const e of this.events) if (isRotation(e.face) && e.t1 <= t) s = C.apply(s, e.face, e.amount);
    return s;
  }
}
