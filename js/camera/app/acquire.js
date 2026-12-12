// Finding the cube in the picture (setup and live), without knowing how far away it is.
//
// Candidate boxes come from a cheap colour search at five cube sizes plus where the cube was last
// seen; the network itself then judges each one (one ~20 ms run per box) and the box where it sees
// the most cube stickers wins. Comparing the colour search's own scores across sizes favoured
// huge boxes (more colours fit in), and its colours fail in coloured light (an RGB keyboard), so it
// only proposes. If no candidate shows a cube, the network scans the whole picture
// (FrontEndB.locate, ~1 s, at most every 1.5 s).

import { findCubeWindow } from '../track/frontA.js';

export const newAcquireState = () => ({ last: null, gotOk: false, lastScan: -Infinity, scans: 0, lastBox: null, lastOkT: -Infinity });

// Something else that looks like stickers (an RGB keyboard next to the cube) must not win while the
// cube is only hidden for a moment: for LOCAL_MS after the last tracked frame only the area around
// where the cube was is searched. A search of the whole picture prefers the spot setup put the cube
// at (the picture centre, where the calibrated camera looks): far corners score down to 40%.
export const LOCAL_MS = 1500;

/** Sets fe.box if the cube is found. Returns 'colour' | 'scan' | null. Call when !fe.box || fe.idle > 2;
 *  set state.gotOk = true, state.lastBox and state.lastOkT = t whenever a frame is tracked.
 *  maxRuns: network runs allowed per call (per frame). The search used to judge every candidate box in one
 *  frame (10–16 runs, ~0.4 s in Live on 12 Dec: every one of the 0.3–0.6 s stalls in the bug reports came
 *  with a lost cube). With a finite maxRuns the candidates are queued and judged over the next frames
 *  (most likely first: where the cube was), and the best one wins once all are judged. */
export async function acquire(fe, img, cam, state, t = performance.now(), { maxRuns = Infinity } = {}) {
  const recent = state.lastBox && t - state.lastOkT < LOCAL_MS;
  const half = Math.min(img.width, img.height) * 0.6;
  const prefer = recent ? null : (r) => 1 - 0.6 * Math.min(1, Math.hypot(r.cx - cam.cx, r.cy - cam.cy) / half);
  if (!state.queue || t - state.queueT > 600 || t < state.queueT) {
    const cands = [];
    if (state.lastBox) for (const f of maxRuns === Infinity ? [0.7, 1, 1.5] : [1, 0.7, 1.5]) cands.push({ ...state.lastBox, size: state.lastBox.size * f });
    const near = (c) => !recent || Math.hypot(c.cx - state.lastBox.cx, c.cy - state.lastBox.cy) < 1.5 * state.lastBox.size;
    if (!state.scanOnly) {
      const z0 = cam.twc[2];
      for (const k of [0.5, 0.7, 1, 1.4, 2]) {
        const w = findCubeWindow(img, fe.colour, cam, z0 * k);
        if (w) for (const f of [1.6, 2.4]) { const c = { cx: w.u, cy: w.v, size: w.size * f }; if (near(c)) cands.push(c); }
      }
    }
    // the old order (colour windows first, then the last box) when everything is judged at once
    if (maxRuns === Infinity && state.lastBox) cands.push(...cands.splice(0, 3));
    state.queue = cands; state.queueT = t; state.queueBest = null;
  }
  let runs = 0;
  while (state.queue.length && runs < maxRuns) {
    const b = state.queue.shift();
    if (!(b.size > 16)) continue;
    const r = await fe.scoreBox(img, b);
    runs++;
    if (r && prefer) r.score *= prefer(r);
    if (r && (!state.queueBest || r.score > state.queueBest.score)) state.queueBest = r;
  }
  if (state.queue.length) return null;   // judged over the next frames
  const best = state.queueBest;
  state.queue = null; state.queueBest = null;
  if (best) {
    fe.setBox(best.box.cx, best.box.cy, best.box.size); fe.idle = 0;   // the very box the network judged best
    state.last = 'colour'; state.gotOk = false;
    return 'colour';
  }
  if (recent) return null;   // hidden for a moment (a hand over it): keep looking where it was
  // camera time, not the wall clock: a replay or a slow machine must search as often per second of
  // video as the live page does
  const now = t;
  if (now - state.lastScan < 1500) return null;
  state.lastScan = now; state.scans++;
  const b = await fe.locate(img, prefer);
  state.last = 'scan'; state.gotOk = false;
  if (!b) return null;
  fe.setBox(b.box.cx, b.box.cy, b.box.size); fe.idle = 0;
  return 'scan';
}
