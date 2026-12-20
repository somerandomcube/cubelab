// Whole-cube orientation: 3x3 rotation matrices, the 24 discrete orientations, and the
// rotation-vs-regrip hysteresis filter.
//
// Frames: the *user frame* is fixed to you (x → your right, y → up, z → toward you).
// A cube orientation is the rotation R that takes the cube's body axes (as of the last
// committed orientation) to where they physically point now. Rotation 'x' turns the cube
// like R, i.e. −90° about +x; 'y' like U (−90° about +y); 'z' like F (−90° about +z).

import { parseAlg } from '../cube/cube.js';

export const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function mul(A, B) { // 3x3 row-major
  const C = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
    C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return C;
}
export const transpose = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
export function axisAngle(axis, deg) {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const [x, y, z] = axis;
  return [
    c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s,
    y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s,
    z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c),
  ];
}
/** Geodesic angle (degrees) between two rotations. */
export function angleBetween(A, B) {
  const M = mul(transpose(A), B);
  const tr = M[0] + M[4] + M[8];
  return (Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))) * 180) / Math.PI;
}

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
/** Matrix of a rotation alg (x, y2, "x y'" ...), applied left to right about user-frame axes. */
export function rotationMatrix(alg) {
  let R = I3;
  for (const m of parseAlg(alg)) R = mul(axisAngle(AXES[m.face], -90 * m.amount), R);
  return R.map((v) => Math.round(v));
}

// The 24 orientations with the simplest human spelling (fewest moves, then x/y/z order).
const SPELL = ['', 'x', "x'", 'x2', 'y', "y'", 'y2', 'z', "z'", 'z2'];
for (const a of ['x', "x'", 'x2', 'z', "z'", 'z2']) for (const b of ['y', "y'", 'y2']) SPELL.push(`${a} ${b}`);
export const ORIENTATIONS = [];
{
  const seen = new Set();
  for (const alg of SPELL) {
    const R = rotationMatrix(alg);
    const k = R.join();
    if (!seen.has(k)) { seen.add(k); ORIENTATIONS.push({ alg, R }); }
  }
  if (ORIENTATIONS.length !== 24) throw new Error('expected 24 orientations, got ' + ORIENTATIONS.length);
}
/** Rotation alg that turns orientation A into B (both matrices), simplest spelling. */
export function rotationBetween(A, B) {
  const D = mul(B, transpose(A));
  let best = null, bestAng = 1e9;
  for (const o of ORIENTATIONS) {
    const a = angleBetween(o.R, D);
    if (a < bestAng) { bestAng = a; best = o; }
  }
  return best.alg;
}
/** Nearest discrete orientation to a continuous rotation R. */
export function snap(R) {
  let best = null, bestAng = 1e9;
  for (const o of ORIENTATIONS) {
    const a = angleBetween(o.R, R);
    if (a < bestAng) { bestAng = a; best = o; }
  }
  return { ...best, angle: bestAng };
}

/**
 * Rotation/regrip hysteresis. Feed samples { t, R } (R = current cube orientation relative to
 * the orientation at the start); emits committed rotations { t0, t1, alg } only when the cube
 * has turned to a new 90° orientation by a clear margin AND stayed there.
 *   margin  — the new orientation must be this many degrees closer than the committed one
 *   holdMs  — and stay within `settleDeg` of it for this long
 * Peeks at back slots (~30–60° tilts that come back) and regrips never commit.
 */
export class RotationFilter {
  constructor({ margin = 25, holdMs = 200, settleDeg = 30, startDeg = 15 } = {}) {
    Object.assign(this, { margin, holdMs, settleDeg, startDeg });
    this.committed = I3;       // current notation orientation (matrix)
    this.candidate = null;     // { R, since }
    this.leftAt = null;        // when the cube started moving away from `committed`
    this.events = [];
  }
  push(t, R) {
    const dCommitted = angleBetween(this.committed, R);
    if (dCommitted < this.startDeg) { this.leftAt = null; this.candidate = null; return null; }
    if (this.leftAt === null) this.leftAt = t;
    const s = snap(R);
    const isNew = angleBetween(s.R, this.committed) > 1;
    if (isNew && s.angle + this.margin < dCommitted && s.angle < this.settleDeg) {
      if (!this.candidate || angleBetween(this.candidate.R, s.R) > 1) this.candidate = { R: s.R, since: t };
      else if (t - this.candidate.since >= this.holdMs) {
        const ev = { t0: this.leftAt, t1: this.candidate.since, alg: rotationBetween(this.committed, s.R), R: s.R };
        this.committed = s.R;
        this.candidate = null;
        this.leftAt = null;
        this.events.push(ev);
        return ev;
      }
    } else {
      this.candidate = null;
    }
    return null;
  }
}
