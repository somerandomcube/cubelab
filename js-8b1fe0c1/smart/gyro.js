// How the cube was held during a solve, small enough to keep with it: only the readings needed to
// rebuild the movement within a few degrees, six characters each (time since the one before, then the
// orientation). A track is a list of { t, q }, t in ms from the start of the solve.

import { qangle, qnorm, slerp } from './quat.js';

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', STEP = 10, LONG = 63, HALF = Math.SQRT1_2, TOP = 511;

/** Leave out every reading that lies (within deg degrees) on the way between its neighbours. */
export function thin(track, deg = 2.5) {
  const keep = new Set([0, track.length - 1]), todo = [[0, track.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(); let far = deg, at = -1;
    for (let i = a + 1; i < b; i++) { const d = qangle(track[i].q, slerp(track[a].q, track[b].q, (track[i].t - track[a].t) / Math.max(1, track[b].t - track[a].t))); if (d > far) { far = d; at = i; } }
    if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return track.filter((_, i) => keep.has(i));
}
export function packGyro(track, deg) {
  if (!track || !track.length) return '';
  let out = '', was = 0;
  for (const { t, q } of thin(track, deg)) {
    let d = Math.max(0, Math.round(t / STEP) - was); was += d;
    for (; d >= LONG; d -= LONG) out += ABC[LONG];
    out += ABC[d];
    // the biggest of the four numbers follows from the other three
    let k = 0; for (let i = 1; i < 4; i++) if (Math.abs(q[i]) > Math.abs(q[k])) k = i;
    let n = k; for (let i = 0; i < 4; i++) if (i !== k) n = n * 512 + Math.min(TOP, Math.max(0, Math.round(((q[k] < 0 ? -q[i] : q[i]) / HALF + 1) * TOP / 2)));
    for (let i = 4; i >= 0; i--) out += ABC[(n >>> (i * 6)) & 63];
  }
  return out;
}
export function unpackGyro(s) {
  const out = []; let t = 0;
  for (let i = 0; i + 5 < (s || '').length;) {
    let d = ABC.indexOf(s[i++]); if (d === LONG) { t += LONG; continue; }
    t += d; let n = 0; for (let k = 0; k < 5; k++) n = n * 64 + ABC.indexOf(s[i++]);
    const q = [0, 0, 0, 0], big = n >>> 27; let sum = 0;
    for (let k = 3; k >= 0; k--) if (k !== big) { q[k] = ((n & 511) / TOP * 2 - 1) * HALF; n >>>= 9; sum += q[k] ** 2; }
    q[big] = Math.sqrt(Math.max(0, 1 - sum)); out.push({ t: t * STEP, q: qnorm(q) });
  }
  return out;
}
/** Where the cube pointed at time t. */
export function gyroAt(track, t) {
  let a = 0, b = track.length - 1;
  if (t <= track[0].t) return track[0].q; if (t >= track[b].t) return track[b].q;
  while (b - a > 1) { const m = (a + b) >> 1; if (track[m].t <= t) a = m; else b = m; }
  return slerp(track[a].q, track[b].q, (t - track[a].t) / Math.max(1, track[b].t - track[a].t));
}
