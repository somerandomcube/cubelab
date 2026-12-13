// Finding the cube in the picture (setup and live), without knowing how far away it is.
//
// Candidate boxes come from a cheap colour search at five cube sizes plus where the cube was last
// seen; the network itself then judges each one (one ~20 ms run per box) and the box where it sees
// the most cube stickers wins. Comparing the colour search's own scores across sizes favoured
// huge boxes (more colours fit in), and its colours fail in coloured light (an RGB keyboard), so it
// only proposes. If no candidate shows a cube, the network scans the whole picture
// (FrontEndB.locate, ~1 s, at most every 1.5 s).
//
// With a finite maxRuns (the "spread" search, below) no frame runs the network more than maxRuns
// extra times: candidates are judged in order of likelihood over the next frames and the first box
// where the network sees the cube is taken at once.

import { findCubeWindow } from '../track/frontA.js';

export const newAcquireState = () => ({ last: null, gotOk: false, lastScan: -Infinity, scans: 0, lastBox: null, lastOkT: -Infinity });

// Something else that looks like stickers (an RGB keyboard next to the cube) must not win while the
// cube is only hidden for a moment: for LOCAL_MS after the last tracked frame only the area around
// where the cube was is searched. A search of the whole picture prefers the spot setup put the cube
// at (the picture centre, where the calibrated camera looks): far corners score down to 40%.
export const LOCAL_MS = 1500;

// spread search: a box that was taken but never gave one tracked frame was a false find (not the
// cube); its spot is skipped for BAD_MS so the search moves on instead of taking it again
export const BAD_MS = 1500;
// spread search: a queue older than this is rebuilt (its colour windows come from an older frame)
export const QUEUE_MS = 1500;

/** Sets fe.box if the cube is found. Returns 'colour' | 'scan' | null. Call when !fe.box || fe.idle > 2;
 *  set state.gotOk = true, state.lastBox and state.lastOkT = t whenever a frame is tracked.
 *  maxRuns: network runs allowed per call (per frame). Infinity judges every candidate box in one frame
 *  (10–16 runs, ~0.4 s in Live on 12 Dec: 77 of the 80 stalls over 0.3 s in the bug reports came with a
 *  lost cube) and, if none shows the cube, scans the whole picture in that frame too. A finite maxRuns
 *  spreads the same search over frames (see acquireSpread). */
export async function acquire(fe, img, cam, state, t = performance.now(), { maxRuns = Infinity } = {}) {
  if (maxRuns !== Infinity) return acquireSpread(fe, img, cam, state, t, maxRuns);
  const recent = state.lastBox && t - state.lastOkT < LOCAL_MS;
  const half = Math.min(img.width, img.height) * 0.6;
  const prefer = recent ? null : (r) => 1 - 0.6 * Math.min(1, Math.hypot(r.cx - cam.cx, r.cy - cam.cy) / half);
  const cands = [];
  const near = (c) => !recent || Math.hypot(c.cx - state.lastBox.cx, c.cy - state.lastBox.cy) < 1.5 * state.lastBox.size;
  if (!state.scanOnly) {
    const z0 = cam.twc[2];
    for (const k of [0.5, 0.7, 1, 1.4, 2]) {
      const w = findCubeWindow(img, fe.colour, cam, z0 * k);
      if (w) for (const f of [1.6, 2.4]) { const c = { cx: w.u, cy: w.v, size: w.size * f }; if (near(c)) cands.push(c); }
    }
  }
  if (state.lastBox) for (const f of [0.7, 1, 1.5]) cands.push({ ...state.lastBox, size: state.lastBox.size * f });
  const best = await fe.bestBox(img, cands, prefer);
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

/** The windows of FrontEndB.locate's coarse pass (whole picture, cube-sized or bigger), biggest first;
 *  within a size, those nearest where setup put the cube first. */
function gridBoxes(W, H, prefer) {
  const m = Math.min(W, H), out = [];
  for (const frac of [1.0, 0.6]) {
    const size = m * frac, step = size / 2, ring = [];
    for (let cy = size / 2; cy <= H - size / 2 + 1; cy += step)
      for (let cx = size / 2; cx <= W - size / 2 + 1; cx += step) ring.push({ cx, cy, size, kind: 'grid' });
    if (prefer) ring.sort((a, b) => prefer(b) - prefer(a));
    out.push(...ring);
  }
  return out;
}

/**
 * The spread search (12 Dec log 11 redesign). Per frame at most maxRuns network runs; the queue of
 * candidates outlives the frame:
 *   1. where the cube was last tracked (×1, ×0.7, ×1.5): by far the likeliest after a short loss;
 *   2. the colour search's windows (near the last box while the loss is recent, else nearest the
 *      calibrated spot first);
 *   3. once the loss is no longer recent, FrontEndB.locate's whole-picture windows; a window that sees
 *      stickers puts boxes framing what it saw (×1.6, ×2.2, ×3 the stickers' extent) at the front.
 * The three boxes around the last box are judged together and the best one taken, as the all-at-once
 * search does (scoreboard log 13). Otherwise the first candidate that frames the cube well (framesWell)
 * is taken at once: the first design (log 11)
 * judged the whole queue before taking the best and rebuilt it every 600 ms, so it stayed lost far
 * longer. A candidate that sees the cube but cuts it off or frames it badly puts a box framing what it
 * saw at the front of the queue; if the whole queue is judged and nothing framed the cube well, the best
 * box seen is taken (as the all-at-once search does). A taken box that gives no tracked frame before the
 * search runs again is skipped for BAD_MS.
 * The queue is rebuilt when it runs out, when it is older than QUEUE_MS and when the cube was tracked
 * since it was built.
 */
async function acquireSpread(fe, img, cam, state, t, maxRuns) {
  const recent = state.lastBox && t - state.lastOkT < LOCAL_MS;
  const half = Math.min(img.width, img.height) * 0.6;
  const prefer = recent ? null : (r) => 1 - 0.6 * Math.min(1, Math.hypot(r.cx - cam.cx, r.cy - cam.cy) / half);
  if (state.accepted && !state.gotOk) (state.bad ||= []).push({ ...state.accepted, t });
  state.accepted = null;
  state.bad = (state.bad || []).filter((b) => t - b.t < BAD_MS && t >= b.t);
  const isBad = (c) => state.bad.some((b) => Math.hypot(c.cx - b.cx, c.cy - b.cy) < 0.5 * Math.max(b.size, c.size) && c.size < 2 * b.size && b.size < 2 * c.size);
  if (!state.queue || !state.queue.length || t - state.queueT > QUEUE_MS || t < state.queueT || state.lastOkT > state.queueT) {
    const cands = [];
    state.best = null; state.bestLocal = null;
    if (state.lastBox) for (const f of [1, 0.7, 1.5]) cands.push({ ...state.lastBox, size: state.lastBox.size * f, kind: 'local' });
    const near = (c) => !recent || Math.hypot(c.cx - state.lastBox.cx, c.cy - state.lastBox.cy) < 1.5 * state.lastBox.size;
    if (!state.scanOnly) {
      const z0 = cam.twc[2], colour = [];
      for (const k of [0.5, 0.7, 1, 1.4, 2]) {
        const w = findCubeWindow(img, fe.colour, cam, z0 * k);
        if (w) for (const f of [1.6, 2.4]) { const c = { cx: w.u, cy: w.v, size: w.size * f, kind: 'colour' }; if (near(c) && !isBad(c)) colour.push(c); }
      }
      if (prefer) colour.sort((a, b) => prefer(b) - prefer(a));
      cands.push(...colour);
    }
    if (!recent) cands.push(...gridBoxes(img.width, img.height, prefer));
    state.queue = cands; state.queueT = t;
  }
  const take = (c) => {
    fe.setBox(c.cx, c.cy, c.size); fe.idle = 0;
    state.accepted = { cx: c.cx, cy: c.cy, size: c.size };
    state.queue = null; state.best = null; state.bestLocal = null; state.gotOk = false;
    state.last = c.kind === 'refine' || c.kind === 'grid' ? 'scan' : 'colour';
    return state.last;
  };
  let runs = 0;
  while (state.queue.length && runs < maxRuns) {
    const c = state.queue.shift();
    if (!(c.size > 16) || (c.kind !== 'local' && isBad(c))) continue;
    const r = await fe.scoreBox(img, c);
    runs++;
    if (c.kind === 'local') {
      // where the cube was last: all three boxes judged and the best taken, as the all-at-once search does
      // (taking the first that framed the cube well often took a looser box that tracked worse, 13 Dec)
      if (r && (!state.bestLocal || r.score > state.bestLocal.score)) state.bestLocal = { score: r.score, c };
      if (state.bestLocal && !(state.queue.length && state.queue[0].kind === 'local')) return take(state.bestLocal.c);
      continue;
    }
    if (!r) continue;
    if (c.kind === 'grid') state.scans++;
    if (prefer) r.score *= prefer(r);
    if (framesWell(r, c)) return take(c);
    if (!state.best || r.score > state.best.score) state.best = { score: r.score, c };
    // the cube is cut off by the box or framed too loosely/tightly: judge a box framing what was seen next
    if (c.kind !== 'refine') state.queue.unshift(...(c.kind === 'grid' ? [1.6, 2.2, 3] : [1.6]).map((f) => ({ cx: r.cx, cy: r.cy, size: r.size * f, kind: 'refine' })));
  }
  if (state.queue.length) return null;   // judged over the next frames
  // the whole queue judged and no box framed the cube well: the best one seen (as the all-at-once search)
  const best = state.best;
  state.queue = null; state.best = null;
  return best ? take(best.c) : null;
}

/** A box frames the cube well when the cube's stickers lie wholly inside it (not cut off by its edge) and
 *  fill 30–75% of it (as in the network's training crops). No more slots are asked for than scoreBox's
 *  own 6: asking for 9 (a face's worth) skipped boxes the all-at-once search tracked from (13 Dec trace,
 *  check 20-07-51: lost 9 frames instead of none). */
function framesWell(r, c) {
  const fill = r.size / c.size, inner = 0.47 * c.size - r.size / 2;
  return fill >= 0.3 && fill <= 0.75 && Math.abs(r.cx - c.cx) <= inner && Math.abs(r.cy - c.cy) <= inner;
}
