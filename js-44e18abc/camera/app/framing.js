// Is the cube well placed in the picture? (Live shows a warning on the video when it isn't.)
//
// 2026-11-26: in the user's Live recordings the cube sat at the left edge of the picture, often
// half cut off: in 408 of 860 and 291 of 510 frames the tracker's search area ran past the edge.
// Stickers that aren't in the picture can't be tracked, so the 3D cube flipped, turns were made up
// and the cube was lost. Nothing on screen said so. This check uses the measured pose: project the
// cube's 8 corners; any corner well outside the picture = part of the cube is cut off.

const CORNERS = [-1.5, 1.5].flatMap((x) => [-1.5, 1.5].flatMap((y) => [-1.5, 1.5].map((z) => [x, y, z])));

/**
 * One frame: 'ok' | 'edge' (part of the cube outside the picture) | 'close' (cube taller than ~3/4
 * of the picture) | 'far' (smaller than ~1/9) | null (no pose this frame).
 * pose = { R (body→camera, row-major 3×3), t }, cam = { fx, fy, cx, cy }, W×H = picture size.
 */
export function frameClass(pose, cam, W, H) {
  if (!pose || !pose.R || !pose.t) return null;
  const { R, t } = pose;
  let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
  for (const P of CORNERS) {
    const X = [0, 1, 2].map((k) => R[k * 3] * P[0] + R[k * 3 + 1] * P[1] + R[k * 3 + 2] * P[2] + t[k]);
    if (X[2] < 0.5) return 'close';
    const u = cam.fx * X[0] / X[2] + cam.cx, v = cam.fy * X[1] / X[2] + cam.cy;
    minx = Math.min(minx, u); maxx = Math.max(maxx, u); miny = Math.min(miny, v); maxy = Math.max(maxy, v);
  }
  const size = Math.max(maxx - minx, maxy - miny), slack = 0.06 * size;   // a corner a little outside is fine
  if (minx < -slack || miny < -slack || maxx > W + slack || maxy > H + slack) return 'edge';
  if (size > 0.75 * H) return 'close';
  if (size < 0.11 * H) return 'far';
  return 'ok';
}

const MSG = {
  edge: 'Part of the cube is outside the picture — keep it near the middle. Tracking can’t follow stickers it can’t see.',
  close: 'The cube is too close to the camera — move the camera (or the cube) back a little.',
  far: 'The cube is very small in the picture — move the camera closer.',
};

/**
 * Over the last ~2 s: a warning when a problem holds in ≥ 35% of frames (frames without a pose count
 * as the last problem seen, since a cube pushed out of the picture is often not found at all); it
 * clears when that drops below 15%.
 */
export class FramingMonitor {
  constructor({ windowMs = 2000, on = 0.35, off = 0.15 } = {}) {
    this.o = { windowMs, on, off };
    this.hist = []; this.last = 'ok'; this.shown = null;
    this.counts = { ok: 0, edge: 0, close: 0, far: 0, none: 0 };
  }

  /** Feed one frame; returns the message to show (or null). */
  push(t, cls) {
    this.counts[cls || 'none']++;
    if (cls) this.last = cls;
    this.hist.push([t, cls || (this.last !== 'ok' ? this.last : null)]);
    while (this.hist.length && this.hist[0][0] < t - this.o.windowMs) this.hist.shift();
    if (this.hist.length < 8) return this.shown ? MSG[this.shown] : null;
    const share = (k) => this.hist.filter((h) => h[1] === k).length / this.hist.length;
    if (this.shown && share(this.shown) < this.o.off) this.shown = null;
    if (!this.shown) for (const k of ['edge', 'close', 'far']) if (share(k) >= this.o.on) { this.shown = k; break; }
    return this.shown ? MSG[this.shown] : null;
  }

  reset() { this.hist = []; this.last = 'ok'; this.shown = null; }
}

/** Faces of the cube with at least 3 stickers read this frame (from the observer's per-slot weights). */
export function facesInView(w) {
  if (!w) return 0;
  let n = 0;
  for (let f = 0; f < 6; f++) { let k = 0; for (let j = f * 9; j < f * 9 + 9; j++) if (w[j] > 0) k++; if (k >= 3) n++; }
  return n;
}

const ONE_FACE = 'The camera mostly sees just one side of the cube. Turns are hard to read from one side: put the camera higher and more in front of you, so it sees the top and the front (and right) faces together.';

/**
 * Does the camera see enough of the cube? On the 12 Dec 2026 recordings (camera behind the left
 * shoulder) 34–66% of tracked frames showed one face or less, nearly every invented rotation came on
 * such a frame (111 of 114), and the full-speed drills recorded there carried too little evidence to
 * decode (docs/camera-cube-scoreboard.md). Over the last ~8 s of tracked frames: a warning when ≥ on of
 * them show one face or less, cleared below off. Frames without the cube don't count.
 */
export class CoverageMonitor {
  constructor({ windowMs = 8000, on = 0.6, off = 0.4, minFrames = 40 } = {}) {
    this.o = { windowMs, on, off, minFrames };
    this.hist = []; this.shown = false;
  }

  /** Feed one frame (faces in view, or null when the cube wasn't found); returns the message or null. */
  push(t, faces) {
    if (faces !== null && faces !== undefined) this.hist.push([t, faces <= 1]);
    while (this.hist.length && this.hist[0][0] < t - this.o.windowMs) this.hist.shift();
    if (this.hist.length >= this.o.minFrames) {
      const share = this.hist.filter((h) => h[1]).length / this.hist.length;
      if (this.shown && share < this.o.off) this.shown = false;
      else if (!this.shown && share >= this.o.on) this.shown = true;
    }
    return this.shown ? ONE_FACE : null;
  }

  reset() { this.hist = []; this.shown = false; }
}
