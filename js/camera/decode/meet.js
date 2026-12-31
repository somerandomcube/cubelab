// After the solve: two readings that know nothing of each other, one forward from the scrambled state and one backward from
// solved, and a moment at which both hold the same cube. Every frame each of them keeps its best few hundred states; a state in
// both lists at the same frame joins a legal way from the start with a legal way to the end. There are 4·10^19 states, so
// two lists of a few hundred don't share one by accident.
//
// The older pass (offline.js) lets the backward reading steer the forward one. That is lost when the backward reading
// loses its way: the steering then favours wrong states, also where the forward reading alone had it right.

import * as C from '../cube/cube.js';
import { BeamDecoder, hashState } from './beam.js';

/** The observations in reverse, for the same decoder: frame T-1 first; the cue for a turn between frames f-1 and f goes with frame f-1. */
export function reversed(obs) {
  const T = obs.length, end = obs[T - 1].t;
  return obs.map((_, k) => {
    const o = obs[T - 1 - k], c = k ? obs[T - k] : null;
    return { t: end - o.t, dt: c ? c.dt : undefined, dtScale: o.dtScale, hold: c ? c.hold : o.hold, L: o.L, vis: o.vis, pEvent: c ? c.pEvent : 0, axisP: c ? c.axisP : null, rotP: c ? c.rotP : 0, t0: null, pDouble: c ? c.pDouble : 0 };
  });
}

/** Run a decoder over obs and keep, per frame, the key, the score and the history of every state it held. */
function trace(obs, start, opts) {
  const dec = new BeamDecoder({ start, ...opts }), at = [];
  for (const o of obs) {
    dec.step(o); const H = dec.hyps, n = H.length, key = new Float64Array(n), score = new Float64Array(n), hist = new Array(n), from = new Uint8Array(n);
    for (let i = 0; i < n; i++) { key[i] = H[i].key; score[i] = H[i].score + dec.offset; hist[i] = H[i].hist; from[i] = H[i].start; }
    at.push({ key, score, hist, from });
  }
  return { dec, at };
}

/** How well a whole path explains the pictures, by one measure for all paths (evidence at weight `scale`, plus the price of its turns). */
export function pathScore(obs, path, start, scale) {
  const d = new BeamDecoder({ start, beam: 1, scale, bridge: false }); let s = start.slice(), k = 0, sum = 0;
  for (let f = 0; f < obs.length; f++) {
    const o = obs[f]; let costs = null;
    const last = f === obs.length - 1; let any = false;
    while (k < path.length && (last || path[k].t <= o.t)) {
      const n = path[k++]; costs ||= d._moveCosts(o); any = true;
      const m = costs.moves.find((x) => x.m.face === n.face && x.m.amount === n.amount); sum += m ? m.lp : -12; s = C.apply(s, n.face, n.amount);
    }
    if (!any) sum += Math.log(1 - Math.min(0.999, Math.max(1e-4, o.pEvent ?? 0.08)));
    sum += d._obsScore(s, o);
  }
  return sum;
}

const inverse = (n) => (n.amount === 2 ? 2 : -n.amount);

/**
 * @param obs     observations as fed to BeamDecoder.step
 * @param starts  start states (any grip); ends: end states (any grip)
 * @param forward, backward  decoder options of the readings to make (beam.js), one entry each
 * @returns null, or { path, startIdx, score, frame, meets, free } — the best way through a state both kinds of reading held
 */
export function meet(obs, starts, ends, { forward = [{}], backward = [{}], beam = 400, scale = 1, top = 6, onProgress } = {}) {
  const T = obs.length; if (!T) return null;
  const F = forward.map((o, i) => { if (onProgress) onProgress(`forward ${i + 1}/${forward.length}`); return trace(obs, starts, { beam, adapt: true, ...o }); });
  const rev = reversed(obs), B = backward.map((o, i) => { if (onProgress) onProgress(`backward ${i + 1}/${backward.length}`); return trace(rev, ends, { beam, adapt: true, ...o }); });
  const found = []; let meets = 0;
  for (const f of F) for (const b of B) {
    const local = [];
    for (let t = 0; t < T; t++) {
      const a = f.at[t], c = b.at[T - 1 - t], idx = new Map(); let best = null;
      for (let i = 0; i < a.key.length; i++) idx.set(a.key[i], i);
      for (let j = 0; j < c.key.length; j++) { const i = idx.get(c.key[j]); if (i === undefined) continue; const v = a.score[i] + c.score[j]; if (!best || v > best.v) best = { v, t, i, j }; }
      if (best) { meets++; local.push(best); }
    }
    // the same way through is found at many frames: a few of the best, spread out
    local.sort((x, y) => y.v - x.v);
    const kept = []; for (const m of local) { if (kept.length >= top) break; if (kept.every((k) => Math.abs(k.t - m.t) > T / 40)) kept.push(m); }
    for (const m of kept) {
      const a = f.at[m.t], c = b.at[T - 1 - m.t], path = BeamDecoder.path(a.hist[m.i]).map((n) => ({ face: n.face, amount: n.amount, t: n.t, t0: n.t0 }));
      const end = obs[T - 1].t; let tPrev = path.length ? path[path.length - 1].t : -Infinity;
      for (let n = c.hist[m.j]; n; n = n.parent) {   // the last one undone comes first
        const t = Math.max(tPrev, n.bridged ? end - n.t : obs[Math.min(T - 1, T - n.frame)].t); tPrev = t;
        path.push({ face: n.face, amount: inverse(n), t, t0: n.bridged ? null : obs[Math.min(T - 1, T - n.frame)].t0 ?? null });
      }
      found.push({ path, startIdx: a.from[m.i], frame: m.t, score: pathScore(obs, path, starts[a.from[m.i]], scale) });
    }
  }
  if (!found.length) return null;
  found.sort((x, y) => y.score - x.score);
  const best = found[0], ok = new Set(ends.map(hashState)); let s = starts[best.startIdx];
  for (const n of best.path) s = C.apply(s, n.face, n.amount);
  if (!ok.has(hashState(s))) return null;
  // free: the same measure for the best reading that doesn't have to end anywhere
  const free = Math.max(...F.map((f) => { const h = f.dec.best(); return pathScore(obs, BeamDecoder.path(h.hist), starts[h.start], scale); }));
  return { ...best, meets, free };
}
