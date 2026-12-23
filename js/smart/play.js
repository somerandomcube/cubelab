// A recorded solve, played back: the cube at any moment, for "Watch it again", shared links and videos.
// With a reconstruction, that is what plays: in your own hold, slices, wide turns and rotations turning as what they
// are, and the whole cube tilting the way your hands tilted it. Without one, the cube's own turns and the gyro as it was.

import * as C from '../camera/cube/cube.js';
import { ORI, slerp, qaxis, qmul, qconj, qangle, qnorm } from './quat.js';
import { gyroAt } from './gyro.js';

export const TURN = 95, LEAD = 250; // ms a turn takes on screen; playing starts this long before the clock
export const ease = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : p * p * (3 - 2 * p));
const NONE = [1, 0, 0, 0];

/**
 * @param start  the scrambled state, centres home
 * @param turns  [{ m, t, q? }] (recon.js turnsOf), gyro [{ t, q }] (gyroOf), a: the analysis (analysisOf) or null
 * @param home   without a gyro or a reconstruction: which of the 24 ways it is held
 * @returns { states, segs, end, played, hold, tilts, q(T), at(T) } – at(T) = { state, face?, quarters?, q }: what CubeView.pose() draws
 */
export function playing({ start, turns, gyro = [], a = null, ms = 0, home = 0 }) {
  const end = Math.max(ms, turns.length ? turns[turns.length - 1].t : 0), played = !!(a && a.steps.length);
  const p = { end, played, start, hold: played ? C.parseAlg(a.hold || '') : [], tilts: gyro.length > 3 };
  if (played) {
    const moves = a.steps.flatMap((s) => s.list); p.states = [C.applyAlg(start, a.hold || '')]; p.segs = []; let prev = -Infinity;
    moves.forEach((m, k) => {
      const t1 = m.t1, t0 = Math.min(t1, Math.max(prev, m.n ? m.t0 : Math.max(m.t0, t1 - 220)));
      p.segs.push({ i: k, n: Math.abs(m.amount), face: m.face, dir: Math.sign(m.amount), t0, t1 }); prev = t1;
      p.states.push(C.apply(p.states[k], m.face, m.amount));
    });
    const tilt = p.tilts ? tiltTrack(p.segs, ORI[a.start].q, gyro, end) : null;
    p.q = (T) => (tilt ? gyroAt(tilt, T) : ORI[0].q);
  } else {
    p.states = [start]; for (const x of turns) p.states.push(C.apply(p.states[p.states.length - 1], x.m[0], x.m.length > 1 ? -1 : 1));
    p.segs = turnSegs(turns); const holds = p.tilts ? null : holdTrack(turns);
    p.q = (T) => (p.tilts ? smoothAt(gyro, T) : holds.length ? gyroAt(holds, T) : ORI[home].q);
  }
  p.at = (T) => ({ ...cubeAt(p, T), q: p.q(T) });
  return p;
}
/** the cube's own turns as they show: one quarter turn, or two quick ones of a layer as one half turn, ending when the cube said it was done */
export function turnSegs(turns) {
  const segs = []; let prev = -Infinity;
  for (let i = 0; i < turns.length;) {
    const j = i + 1 < turns.length && turns[i + 1].m === turns[i].m && turns[i + 1].t - turns[i].t < 90 ? i + 1 : i, t1 = turns[j].t;
    segs.push({ i, n: j - i + 1, face: turns[i].m[0], dir: turns[i].m.length > 1 ? -1 : 1, t0: Math.min(t1, Math.max(prev, turns[i].t - TURN)), t1 });
    prev = t1; i = j + 1;
  }
  return segs;
}
/** the turns done at time T, the one under way and how far */
export function cubeAt(p, T) {
  const s = p.segs; let lo = 0, hi = s.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].t1 <= T) lo = m + 1; else hi = m; }
  if (lo === s.length) return { state: p.states[p.states.length - 1] };
  const g = s[lo];
  if (T < g.t0 || g.t1 <= g.t0) return { state: p.states[g.i] };
  return { state: p.states[g.i], face: g.face, quarters: g.dir * g.n * ease((T - g.t0) / (g.t1 - g.t0)) };
}

/**
 * How your hands tilted the cube, on top of the reconstruction: [{ t, q }]. The sensor sits in the middle of the cube, so
 * slices, wide turns and rotations turn it as well; the reconstruction already plays those. They are taken out, with the
 * moments around them: they spin the sensor faster than it measures, and it came out of an M2 tens of degrees off (the
 * cube on screen lurched about). So only the movement in between counts, and it slowly comes back to level: that also takes
 * out the zero, which can be anywhere.
 */
export function tiltTrack(segs, first, gyro, end, { pad = 90, fade = 3000, most = 40, slow = 250, fast = 450 } = {}) {
  const spans = []; let o = first;
  for (const g of segs) {
    const d = C.MOVE_DEFS[g.face]; if (!d.layers.includes(0)) continue;
    const deg = d.dir * 90 * g.dir * g.n; spans.push({ ...g, axis: d.axis, deg, from: o }); o = qmul(qaxis(d.axis, deg), o);
  }
  let k = 0; const last = gyro[gyro.length - 1].t, STEP = 10, raw = [];
  for (let t = -LEAD; t <= end; t += STEP) {
    while (k < spans.length && spans[k].t1 + pad < t) k++;
    // where the reconstruction has the middle of the cube, and whether it is busy turning it
    const g = spans.findLast((x) => x.t0 <= t), h = g ? qmul(qaxis(g.axis, g.deg * ease((t - g.t0) / Math.max(1, g.t1 - g.t0))), g.from) : first;
    raw.push({ t, calm: t >= gyro[0].t && t <= last && !(spans[k] && spans[k].t0 - pad <= t), r: qmul(gyroAt(gyro, t), qconj(h)) });
  }
  // the zero: what the gyro said for level, most of the time
  const some = raw.filter((x) => x.calm), pick = some.filter((_, i) => i % Math.ceil(some.length / 120) === 0); if (pick.length < 4) return [{ t: 0, q: NONE }];
  let mid = null, least = Infinity; for (const x of pick) { let s = 0; for (const y of pick) s += Math.min(60, qangle(x.r, y.r)); if (s < least) { least = s; mid = x.r; } }
  const zero = qconj(mean(pick.filter((x) => qangle(x.r, mid) < 35).map((x) => x.r), mid)), out = []; let q = NONE, was = null;
  for (const x of raw) {
    const r = qmul(zero, x.r);
    if (was && x.calm && was.calm) { const step = qmul(r, qconj(was.r)), rate = (qangle(step, NONE) / STEP) * 1000, part = Math.min(1, Math.max(0, (fast - rate) / (fast - slow))); if (part > 0) q = qmul(part < 1 ? slerp(NONE, step, part) : step, q); }
    const lean = qangle(q, NONE); q = qnorm(slerp(q, NONE, lean > most ? 1 - most / lean : Math.min(1, (STEP / fade) * (1 + (lean / 25) ** 2))));
    out.push({ t: x.t, q }); was = { r, calm: x.calm };
  }
  // the sensor's shake goes (each moment averaged with those around it), and after the last turn the cube comes to rest
  const even = out.filter((_, i) => i % 2 === 0).map((x) => ({ t: x.t, q: smoothAt(out, x.t) })), rest = even[even.length - 1];
  for (let i = 1; i <= 10; i++) even.push({ t: rest.t + i * 60, q: slerp(rest.q, NONE, ease(i / 10)) });
  return even;
}
function mean(list, near) { const s = [0, 0, 0, 0]; for (const q of list) { const k = q[0] * near[0] + q[1] * near[1] + q[2] * near[2] + q[3] * near[3] < 0 ? -1 : 1; for (let i = 0; i < 4; i++) s[i] += k * q[i]; } return qnorm(s); }

// the hand as it moved, without the sensor's shake: the readings around each moment averaged (±90 ms, more weight
// near it). Real tilts and regrips stay; the jitter that made the whole cube tremble (and cost the video its
// sharpness: every picture differed from the last everywhere) goes.
const SMOOTH = [[-90, 1], [-60, 2], [-30, 3], [0, 4], [30, 3], [60, 2], [90, 1]];
function smoothAt(track, T) {
  const c = gyroAt(track, T), s = [0, 0, 0, 0];
  for (const [dt, w] of SMOOTH) {
    const q = dt ? gyroAt(track, T + dt) : c, k = q[0] * c[0] + q[1] * c[1] + q[2] * c[2] + q[3] * c[3] < 0 ? -w : w;
    for (let i = 0; i < 4; i++) s[i] += k * q[i];
  }
  return qnorm(s);
}
/** a solve from before the gyro was kept: whole quarter turns from one hold to the next, between two turns */
function holdTrack(turns) {
  const tr = []; let q = null, last = -Infinity;
  turns.forEach((x, k) => {
    if (!x.q) return;
    if (!q) { tr.push({ t: -1e6, q: x.q }); q = x.q; return; }
    if (x.q === q || qangle(x.q, q) < 1) return;
    const a = Math.max(last, k ? turns[k - 1].t : x.t - 300), b = Math.max(a + 1, Math.min(a + 280, Math.max(a + 60, x.t - 30)));
    tr.push({ t: a, q }, { t: b, q: x.q }); q = x.q; last = b;
  });
  return tr;
}
