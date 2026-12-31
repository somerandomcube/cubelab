// The virtual cube under your fingers: swipe a sticker and its layer turns, drag beside the cube to look from
// another side. Works on every live view (view.live); hub.js loads this when a virtual cube comes on.

import { CubeView } from './view3d.js';
import * as hub from './hub.js';

const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
// a quarter turn counterclockwise about +x, +y, +z, by layer -1, 0, 1
const NAME = [['L', 'M', "R'"], ['D', 'E', "U'"], ['B', "S'", "F'"]];
const other = (m) => (m.length > 1 ? m[0] : `${m}'`);

/** the camera of a view, as it draws (view3d.js draw) */
export function camera(view) {
  const r = view.canvas.getBoundingClientRect(), { eye, tan } = view.camera(r.width / r.height), f = unit(eye.map((v) => -v)), right = unit(cross(f, [0, 1, 0])), up = cross(right, f), a = r.width / r.height;
  return {
    /** the ray through a point of the page */
    ray: (x, y) => ({ o: eye, d: unit(f.map((v, i) => v + right[i] * (2 * (x - r.left) / r.width - 1) * tan * a + up[i] * (1 - 2 * (y - r.top) / r.height) * tan)) }),
    /** where a point of the cube is on the page */
    at: (p) => { const v = sub(p, eye), z = dot(v, f); return [r.left + r.width * (0.5 + dot(v, right) / z / tan / a / 2), r.top + r.height * (0.5 - dot(v, up) / z / tan / 2)]; },
  };
}
/** what a ray hits on the cube: { p: the place, n: the side it is on } or null */
export function hit({ o, d }, half = 1.5) {
  let near = -Infinity, far = Infinity, axis = -1;
  for (let i = 0; i < 3; i++) { const a = (-half - o[i]) / d[i], b = (half - o[i]) / d[i], lo = Math.min(a, b); if (lo > near) { near = lo; axis = i; } far = Math.min(far, Math.max(a, b)); }
  if (!(near <= far) || near < 0) return null;
  const p = o.map((v, i) => v + d[i] * near), n = [0, 0, 0]; n[axis] = Math.sign(p[axis]); return { p, n };
}
/** the turn you mean by swiping (dx, dy) from there, in your own frame ("R", "M'" …) */
export function meant(cam, { p, n }, dx, dy) {
  const from = cam.at(p), len = Math.hypot(dx, dy); let best = null;
  for (let i = 0; i < 3; i++) for (const s of n[i] ? [] : [1, -1]) {
    const d = [0, 0, 0]; d[i] = s; const to = cam.at(p.map((v, k) => v + d[k] * 0.5)), v = [to[0] - from[0], to[1] - from[1]], how = (v[0] * dx + v[1] * dy) / (Math.hypot(...v) || 1) / len;
    if (!best || how > best.how) best = { how, d };
  }
  const w = cross(n, best.d), k = w.findIndex((v) => Math.abs(v) > 0.5), layer = p[k] > 0.5 ? 2 : p[k] < -0.5 ? 0 : 1, m = NAME[k][layer];
  return w[k] > 0 ? m : other(m);
}

CubeView.grab = (view, e) => {
  if (!view.live || hub.cube.kind !== 'virtual' || e.pointerType === 'mouse') return false;
  const cam = camera(view), h = hit(cam.ray(e.clientX, e.clientY)); if (!h) return false;
  const c = view.canvas, id = e.pointerId, x = e.clientX, y = e.clientY;
  const move = (ev) => {
    if (ev.pointerId !== id) return; const dx = ev.clientX - x, dy = ev.clientY - y; if (Math.hypot(dx, dy) < 12) return;
    done(); hub.virtualTurn(meant(cam, h, dx, dy), ev.timeStamp || performance.now());
  };
  const up = (ev) => { if (ev.pointerId === id) done(); };
  const done = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); };
  try { c.setPointerCapture(id); } catch { /* a made-up pointer (tests) */ }
  c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  return true;
};
