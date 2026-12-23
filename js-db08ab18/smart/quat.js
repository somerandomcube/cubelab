// Quaternions [w, x, y, z] and the 24 ways to hold a cube. World axes: x right, y up, z towards you.
// An orientation says where the cube's own faces (named by centre colour: white = U, green = F …)
// point right now; ORI[0] is white up, green towards you.

import * as C from '../camera/cube/cube.js';

export const qmul = ([a, b, c, d], [e, f, g, h]) => [a * e - b * f - c * g - d * h, a * f + b * e + c * h - d * g, a * g - b * h + c * e + d * f, a * h + b * g - c * f + d * e];
export const qconj = ([w, x, y, z]) => [w, -x, -y, -z];
export const qnorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
export const qangle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180 / Math.PI;
export const qaxis = (axis, deg) => { const r = (deg * Math.PI) / 360, s = Math.sin(r); return [Math.cos(r), axis === 0 ? s : 0, axis === 1 ? s : 0, axis === 2 ? s : 0]; };
export function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map((v) => -v); d = -d; }
  if (d > 0.9995) return qnorm(a.map((v, i) => v + (b[i] - v) * t));
  const th = Math.acos(d), s = Math.sin(th);
  return a.map((v, i) => (Math.sin((1 - t) * th) * v + Math.sin(t * th) * b[i]) / s);
}
/** row-major 3×3 */
export const qmat = ([w, x, y, z]) => [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];

const FACE = 'URFDLB';
/** a rotation token (x y2 z' …) as a quaternion in the world frame */
export const tokenQuat = (face, amount) => { const d = C.MOVE_DEFS[face]; return qaxis(d.axis, d.dir * 90 * amount); };

export const ORI = C.ROTATIONS.map(({ alg }) => {
  const s = C.applyAlg(C.solved(), alg);
  const u2p = [0, 1, 2, 3, 4, 5].map((f) => s[f * 9 + 4]), p2u = []; // u2p: which cube face points at U, R, F …
  u2p.forEach((p, u) => { p2u[p] = u; });
  let q = [1, 0, 0, 0];
  for (const m of C.parseAlg(alg)) q = qmul(tokenQuat(m.face, m.amount), q);
  return { alg, state: s, u2p, p2u, q: qnorm(q), up: FACE[u2p[0]], front: FACE[u2p[2]] };
});
const byKey = new Map(ORI.map((o, i) => [C.stateKey(o.state), i]));
/** orientation index after rotating orientation i by a rotation alg */
export const turnOri = (i, alg) => byKey.get(C.stateKey(C.applyAlg(ORI[i].state, alg)));
/** REL[i][j]: which of the 24 rotations (by index) takes orientation i to j */
export const REL = ORI.map((_, i) => { const row = []; ORI.forEach((o, k) => { row[turnOri(i, o.alg)] = k; }); return row; });
export const nearestOri = (q) => { let best = 0, a = 1e9; ORI.forEach((o, i) => { const d = qangle(o.q, q); if (d < a) { a = d; best = i; } }); return { i: best, deg: a }; };
export const oriFor = (up, front) => ORI.findIndex((o) => o.up === up && o.front === front);
