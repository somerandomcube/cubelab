// Beam decoder over exact cube states — the part that guarantees every reconstruction is a
// legal move sequence from the known start state.
//
// Works in the *physical frame*: facelet slots are named by the world direction they face
// after snapping the cube's pose to the nearest of the 24 orientations (U = slot facing up,
// F = slot facing you). Whole-cube rotations are therefore just moves (x y z) in this frame;
// track/notation.js later applies rotation hysteresis and renames turns into your frame.
//
// Per frame a front-end supplies an Observation:
//   { t,                       ms
//     vis: Int16Array,         visible slot indices
//     L:   Float32Array(54*6), per slot & colour: log( w·P(colour) + (1−w)/6 ) (see logTable)
//     pEvent,                  P(≥1 move completed since the previous frame)       [0,1]
//     axisP: [px, py, pz],     which axis that move was on (sums to 1)
//     rotP,                    P(it was a whole-cube rotation rather than a turn)
//     t0 }                     onset of the motion that just ended (for move timing)

import * as C from '../cube/cube.js';
import { bridgeSearch, disagreement } from './bridge.js';

export const AXIS_MOVES = [['R', 'L', 'M', 'r', 'l', 'x'], ['U', 'D', 'E', 'u', 'd', 'y'], ['F', 'B', 'S', 'f', 'b', 'z']];
const AMOUNTS = [1, -1, 2];
const MOVES = [];
AXIS_MOVES.forEach((names, axis) => names.forEach((face) => AMOUNTS.forEach((amount) => {
  const kind = C.isRotation(face) ? 'rot' : C.isSlice(face) ? 'slice' : C.isWide(face) ? 'wide' : 'face';
  MOVES.push({ face, amount, axis, kind });
})));
export { MOVES };

// Prior over move kinds for a CFOP solver (within one axis). Face turns dominate; wide and
// slice moves appear in algs; rotations are separate (rotP).
const KIND_PRIOR = { face: 0.80, wide: 0.12, slice: 0.08 };

/** Build the per-slot log table from colour probabilities P (54*6) and trust w (54).
 *  scale < 1 tempers the evidence: consecutive video frames repeat the same misreads (a hand over
 *  a sticker, glare), so treating 60 frames/s as independent overcounts them. */
export function logTable(P, w, scale = 1) {
  const L = new Float32Array(54 * 6);
  const vis = [];
  for (let j = 0; j < 54; j++) {
    if (!(w[j] > 0)) continue;
    vis.push(j);
    for (let c = 0; c < 6; c++) L[j * 6 + c] = scale * Math.log(w[j] * P[j * 6 + c] + (1 - w[j]) / 6);
  }
  return { L, vis: Int16Array.from(vis) };
}

export function hashState(s) { // 53-bit numeric key (two 32-bit mixes)
  let h1 = 0x811c9dc5 | 0, h2 = 0x9e3779b1 | 0;
  for (let i = 0; i < 54; i++) {
    h1 = Math.imul(h1 ^ s[i], 0x01000193);
    h2 = Math.imul(h2 ^ (s[i] + i * 7), 0x85ebca6b);
  }
  return (h1 >>> 0) * 2097152 + ((h2 >>> 11) & 0x1fffff);
}

/** The scrambled state in all 24 orientations (start hypotheses for an unknown grip). */
export function allOrientations(state) {
  return C.ROTATIONS.map((r) => C.applyAlg(state, r.alg));
}

// Adaptive evidence weight. Consecutive video frames repeat the same misreads, so how much one
// frame's colours should count depends on how often reads are wrong. Clean video (synthetic:
// ~0.3% of reads wrong) wants full weight, so moves without a motion cue are still found within
// a few frames. Real phone video (15–23% of reads wrong, in runs of 1–7 frames) wants ~0.15, or a
// misread that persists outvotes the move prior and the decoder invents moves to explain it.
// The decoder measures the rate itself: it re-reads recent frames against its own best path,
// skipping the newest `skip` frames, which aren't settled yet.
// Times are camera milliseconds (the window was 240 frames, skip 30, every 15, start after 60 —
// measured at 60 fps — which meant 3× longer at 20 fps).
export const ADAPT_DEFAULT = { lo: 0.15, hi: 1, epsLo: 0.03, epsHi: 0.10, windowMs: 4000, skipMs: 500, everyMs: 250, minMs: 1000, init: 0.15, ring: 1024 };

// Multi-move bridge (decode/bridge.js): tried when a frame with enough confident reads disagrees with
// the best hypothesis on at least minWrong of them and minFrac of all; depth grows with the time
// since the best path last fitted a frame well (one more turn per msPerMove, up to maxDepth).
// Candidates are chosen by how well they explain the frame (movePen raw nats per move, bridge.js) and
// enter the beam with the decoder's own score; at most one search per everyMs of camera time.
export const BRIDGE_DEFAULT = { on: true, minWrong: 4, minFrac: 0.2, minReads: 8, fitFrac: 0.1, from: 3, minDepth: 2, maxDepth: 4, msPerMove: 180, limit: 12,
  lpFace: -3.5, lpSlice: -5.5, movePen: 1.5, everyMs: 90, fitMinReads: 4 };
export function scaleForMisread(eps, a = ADAPT_DEFAULT) {
  if (typeof eps !== 'number' || !(eps >= 0)) return a.init;   // (null >= 0 is true in JS)
  if (eps <= a.epsLo) return a.hi;
  if (eps >= a.epsHi) return a.lo;
  return a.hi + (a.lo - a.hi) * (eps - a.epsLo) / (a.epsHi - a.epsLo);
}

export class BeamDecoder {
  /** scale: fixed evidence weight; adapt: true / options → weight follows the measured misread rate. */
  constructor({ start, beam = 400, allowDouble = true, moveCostFloor = 1e-4, scale = 1, adapt = null, bridge = BRIDGE_DEFAULT } = {}) {
    this.beamWidth = beam;
    this.allowDouble = allowDouble;
    this.floor = moveCostFloor;
    // start: one state, or several (e.g. the scrambled state in all 24 orientations when
    // we don't know how the cube is being held yet) — the colours pick the right one.
    const starts = Array.isArray(start) ? start : [start];
    this.hyps = starts.map((s0, i) => { const s = s0.slice(); return { s, key: hashState(s), score: 0, hist: null, start: i }; });
    this.frame = 0;
    this.lastT = null;
    this.adapt = adapt ? { ...ADAPT_DEFAULT, ...(adapt === true ? {} : adapt) } : null;
    this.scale = this.adapt ? this.adapt.init : scale;
    this.reads = [];          // ring of recent confident reads, for the misread estimate
    this.eps = null;          // misread rate over the recent window
    this.cum = { dis: 0, tot: 0, upto: -1 };   // over the whole recording (each frame once)
    this.plan = null; this.planBonus = 0;
    this.bridge = bridge ? { ...BRIDGE_DEFAULT, ...(bridge === true ? {} : bridge) } : null;
    this.lastFitT = null;       // camera time of the last frame the best path fitted well
    this.lastMisreadT = -Infinity;
    this.bridges = 0;           // frames a bridge was added on (diagnostics)
    this.lastBridgeT = null;    // camera time of the last bridge search
  }

  /** Plan prior (scramble guidance): a move that lands on one of these state keys gets a one-time
   *  bonus in nats — "you follow the displayed scramble". Charged per move, never per frame, so
   *  the colours overrule it within a few frames when you really turned something else.
   *  The bonus is normalised per hypothesis (see step), so it only says which move it probably
   *  was, never whether one happened. Tuned in dev/camera-wizard-test.html?scramble=1. */
  setPlan(keys, bonus = 8) { this.plan = keys; this.planBonus = bonus; }
  clearPlan() { this.plan = null; }

  /** Add states as hypotheses at `penalty` nats below the best (scramble-guide re-sync). They keep
   *  the best path's history, so only the guidance should use them (never a reconstruction). */
  inject(states, penalty = 10) {
    const best = this.hyps[0];
    const have = new Set(this.hyps.map((h) => h.key));
    let n = 0;
    for (const s of states) {
      const key = hashState(s);
      if (have.has(key)) continue;
      have.add(key);
      this.hyps.push({ s: s.slice(), key, score: best.score - penalty, hist: best.hist, start: best.start });
      n++;
    }
    return n;
  }

  _obsScore(s, obs) {
    let ll = 0;
    const { L, vis } = obs;
    for (let k = 0; k < vis.length; k++) { const j = vis[k]; ll += L[j * 6 + s[j]]; }
    // dtScale (observer): how much camera time this frame stands for, so evidence per second, not per
    // frame, is what decides (fewer frames at 20 fps each carry more)
    return this.scale * ll * (obs.dtScale ?? 1);
  }

  /** Confident colour reads of one observation: [slot, colour] pairs (best beats runner-up by 0.5 nats). */
  static _reads(obs) {
    const out = [];
    const { L, vis } = obs;
    for (let k = 0; k < vis.length; k++) {
      const j = vis[k];
      let b = 0, b2 = -Infinity;
      for (let c = 1; c < 6; c++) if (L[j * 6 + c] > L[j * 6 + b]) b = c;
      for (let c = 0; c < 6; c++) if (c !== b && L[j * 6 + c] > b2) b2 = L[j * 6 + c];
      if (L[j * 6 + b] - b2 > 0.5) out.push(j, b);
    }
    return out;
  }

  /** Re-read the recent window against the best path; update the misread rate and the weight. */
  _updateMisread(now) {
    const a = this.adapt, f1 = this.frame - 1, f0 = Math.max(0, this.frame - a.ring);
    const h = this.hyps[0];
    let s = h.s.slice(), node = h.hist, dis = 0, tot = 0, uptoNew = this.cum.upto;
    for (let f = f1; f >= f0; f--) {
      while (node && node.frame > f) { s = C.apply(s, node.face, -node.amount); node = node.parent; }
      const r = this.reads[f % a.ring];
      if (!r || r.f !== f) continue;
      if (r.t < now - a.windowMs) break;
      if (r.t > now - a.skipMs) continue;   // not settled yet
      uptoNew = Math.max(uptoNew, f);
      let d = 0;
      for (let k = 0; k < r.v.length; k += 2) if (s[r.v[k]] !== r.v[k + 1]) d++;
      dis += d; tot += r.v.length / 2;
      if (f > this.cum.upto) { this.cum.dis += d; this.cum.tot += r.v.length / 2; }
    }
    this.cum.upto = uptoNew;
    if (tot > 200) { this.eps = dis / tot; this.scale = scaleForMisread(this.eps, a); }
  }

  /** Misread rate over everything seen so far, and the fixed weight the offline pass should use. */
  misread() {
    const eps = this.cum.tot > 0 ? this.cum.dis / this.cum.tot : null;
    return { eps, recentEps: this.eps, scale: this.adapt ? scaleForMisread(eps, this.adapt) : this.scale };
  }

  /** Candidate single moves with their log prior given the frame's motion cues. */
  _moveCosts(obs) {
    const pEv = Math.min(0.999, Math.max(this.floor, obs.pEvent ?? 0.08));
    const axisP = obs.axisP || [1 / 3, 1 / 3, 1 / 3];
    // rotations: the observer's pose says whether the whole cube turned (rotP 0.8 when it confirmed
    // one, ~0.002 otherwise), so the colours alone can't flip the cube's orientation
    const rotP = Math.min(0.98, Math.max(1e-4, obs.rotP ?? 0.05));
    const out = [];
    for (const m of MOVES) {
      const pa = Math.max(0.01, axisP[m.axis]);
      const pk = m.kind === 'rot' ? rotP / 2 : (1 - rotP) * KIND_PRIOR[m.kind] / (m.kind === 'face' ? 2 : m.kind === 'wide' ? 2 : 1);
      const lp = Math.log(pEv) + Math.log(pa) + Math.log(pk) + Math.log(1 / 3);
      out.push({ m, lp });
    }
    out.sort((a, b) => b.lp - a.lp);
    return { stay: Math.log(1 - pEv), moves: out };
  }

  /** Advance one frame. rank(h) (optional) decides which hypotheses survive the beam cut — the
   *  offline pass uses score + look-ahead from the backward pass. */
  step(obs, rank = null) {
    if (this.t0 === undefined) this.t0 = obs.t;
    if (this.adapt) {
      const a = this.adapt;
      this.reads[this.frame % a.ring] = { f: this.frame, t: obs.t, v: BeamDecoder._reads(obs) };
      if (obs.t - this.t0 >= a.minMs && obs.t - this.lastMisreadT >= a.everyMs) { this.lastMisreadT = obs.t; this._updateMisread(obs.t); }
    }
    const prevHyps = this.hyps;
    const { stay, moves } = this._moveCosts(obs);
    const cand = new Map();
    let curStart = 0;
    const push = (s, key, score, hist) => {
      const prev = cand.get(key);
      if (!prev || prev.score < score) cand.set(key, { s, key, score, hist, start: curStart });
    };
    // prune move list: keep moves within 12 nats of the most likely
    const top = moves[0].lp;
    const mv = moves.filter((x) => x.lp > top - 12);
    // log-sum of the move priors (for the plan prior's normalisation)
    let lpMax = -Infinity; for (const x of mv) lpMax = Math.max(lpMax, x.lp);
    let sumP = 0; for (const x of mv) sumP += Math.exp(x.lp - lpMax);
    const s2s = new Array(mv.length), k2s = new Array(mv.length);
    for (const h of this.hyps) {
      curStart = h.start;
      push(h.s, h.key, h.score + stay, h.hist);
      // plan prior: shifts WHICH move it probably was toward the planned ones, normalised so the
      // chance that a move happened at all is unchanged (an un-normalised bonus made back-and-forth
      // along the plan profitable — the decoder then "turned" 300 times during a 22-move scramble)
      let Z = 0;
      for (let i = 0; i < mv.length; i++) { const { m } = mv[i]; s2s[i] = C.apply(h.s, m.face, m.amount); k2s[i] = hashState(s2s[i]); }
      if (this.plan) {
        let sumB = 0; const eb = Math.exp(this.planBonus);
        for (let i = 0; i < mv.length; i++) sumB += Math.exp(mv[i].lp - lpMax) * (this.plan.has(k2s[i]) ? eb : 1);
        Z = Math.log(sumB / sumP);
      }
      for (let i = 0; i < mv.length; i++) {
        const { m, lp } = mv[i];
        const s2 = s2s[i], k2 = k2s[i];
        const node = { face: m.face, amount: m.amount, frame: this.frame, t: obs.t, t0: obs.t0 ?? null, parent: h.hist };
        push(s2, k2, h.score + lp + (this.plan ? (this.plan.has(k2) ? this.planBonus : 0) - Z : 0), node);
        if (this.allowDouble && obs.pDouble > 0.01) { // a second move in the same frame interval
          for (const { m: m2, lp: lp2 } of mv) {
            if (m2.face === m.face) continue;
            const s3 = C.apply(s2, m2.face, m2.amount);
            const k3 = hashState(s3);
            push(s3, k3, h.score + lp + lp2 + Math.log(obs.pDouble),
              { face: m2.face, amount: m2.amount, frame: this.frame, t: obs.t, t0: null, parent: node });
          }
        }
      }
    }
    // observation scores, then keep the best `beam`
    const arr = [...cand.values()];
    for (const h of arr) h.score += this._obsScore(h.s, obs);
    this._bridge(obs, prevHyps, arr, cand);
    if (rank) {
      for (const h of arr) h._r = rank(h);
      arr.sort((a, b) => b._r - a._r);
    } else arr.sort((a, b) => b.score - a.score);
    this.hyps = arr.slice(0, this.beamWidth);
    if (rank) this.hyps.sort((a, b) => b.score - a.score);  // keep hyps[0] = best forward score
    // renormalise to keep numbers small
    const best = this.hyps[0].score;
    for (const h of this.hyps) h.score -= best;
    this.frame++;
    this.lastT = obs.t;
  }

  /**
   * A sharp frame that the best candidate gets clearly wrong: search several turns at once from the
   * best few hypotheses of the previous frame (decode/bridge.js) and add the end states as candidates.
   * Their moves are spread over the time since the path last fitted a frame (when they happened, as
   * far as the frames can tell) and flagged `bridged`.
   */
  _bridge(obs, prevHyps, arr, cand) {
    const b = this.bridge;
    if (!b || !b.on || !obs.vis || obs.vis.length < (b.fitMinReads ?? b.minReads)) return;
    let top = arr[0];
    for (const h of arr) if (h.score > top.score) top = h;
    const dis = disagreement(top.s, obs);
    // a fit needs fewer reads than a surprise: a few sharp stickers that all agree still mark the
    // path as good up to here (else a clip that opens on a sliver of the cube never sets lastFitT)
    if (dis.n >= (b.fitMinReads ?? b.minReads) && dis.wrong / dis.n <= b.fitFrac) { this.lastFitT = obs.t; return; }
    if (obs.vis.length < b.minReads) return;
    if (this.debug) this.debug.push({ t: obs.t, n: dis.n, wrong: dis.wrong, vis: obs.vis.length, top: BeamDecoder.path(top.hist).map((m) => C.formatMove(m.face, m.amount)).join(' ') });
    if (dis.n >= b.minReads && dis.wrong / dis.n <= b.fitFrac) { this.lastFitT = obs.t; return; }
    if (dis.n < b.minReads || dis.wrong < b.minWrong || dis.wrong / dis.n < b.minFrac) return;
    if (this.lastBridgeT != null && obs.t - this.lastBridgeT < (b.everyMs ?? 0) && obs.t >= this.lastBridgeT) return;
    this.lastBridgeT = obs.t;
    // no good fit yet: the start state (scramble / solved) held at the first frame
    const since = obs.t - (this.lastFitT ?? this.t0 ?? obs.t);
    const depth = Math.max(b.minDepth, Math.min(b.maxDepth, 1 + Math.ceil(since / b.msPerMove)));
    const scale = this.scale * (obs.dtScale ?? 1);
    const tFrom = this.lastFitT ?? this.t0 ?? this.lastT ?? obs.t;
    const sources = [...prevHyps].sort((x, y) => y.score - x.score).slice(0, b.from);
    let added = 0;
    for (const h of sources) {
      const res = bridgeSearch(h.s, obs, { depth, scale, lpFace: b.lpFace, lpSlice: b.lpSlice, limit: b.limit, movePen: b.movePen });
      const base = h.score + this._obsScore(h.s, obs);
      if (this.debug) this.debug[this.debug.length - 1].src = [...(this.debug[this.debug.length - 1].src || []), { from: BeamDecoder.path(h.hist).map((m) => C.formatMove(m.face, m.amount)).join(' '), depth, base: +base.toFixed(1), topScore: +top.score.toFixed(1), res: res.slice(0, 4).map((r) => [r.moves.map((m) => C.formatMove(m.face, m.amount)).join(' '), +r.gain.toFixed(1)]) }];
      for (const r of res) {
        const key = hashState(r.s);
        const score = base + r.gain;
        const prev = cand.get(key);
        if (prev && prev.score >= score) continue;
        let node = h.hist;
        r.moves.forEach((m, i) => {
          const t = tFrom + ((i + 1) / (r.moves.length + 1)) * (obs.t - tFrom);
          node = { face: m.face, amount: m.amount, frame: this.frame, t, t0: null, parent: node, bridged: true };
        });
        const hyp = { s: r.s, key, score, hist: node, start: h.start };
        if (prev) Object.assign(prev, hyp); else { cand.set(key, hyp); arr.push(hyp); }
        added++;
      }
    }
    if (added) this.bridges++;
  }

  best() { return this.hyps[0]; }

  /** Expected colour per slot: mixture over the top hypotheses (softmax of score), plus a floor. */
  expectation(k = 16, floor = 0.1) {
    const H = this.hyps.slice(0, k);
    const ws = H.map((h) => Math.exp(h.score));
    const z = ws.reduce((a, b) => a + b, 0);
    const E = new Float32Array(54 * 6).fill(floor / 6);
    H.forEach((h, n) => { const w = (1 - floor) * ws[n] / z; for (let j = 0; j < 54; j++) E[j * 6 + h.s[j]] += w; });
    return E;
  }

  static path(hist) {
    const out = [];
    for (let n = hist; n; n = n.parent) out.push(n);
    return out.reverse();
  }

  /** Moves agreed by every hypothesis within `margin` nats of the best (confirmed prefix). */
  confirmed(margin = 8) {
    const near = this.hyps.filter((h) => h.score > -margin);
    const paths = near.map((h) => BeamDecoder.path(h.hist));
    let n = paths[0].length;
    for (const p of paths) {
      let k = 0;
      while (k < n && k < p.length && p[k] === paths[0][k]) k++;
      n = k;
    }
    return paths[0].slice(0, n);
  }

  /** Best hypothesis satisfying an end predicate (e.g. solved), or null. */
  bestWhere(pred) {
    for (const h of this.hyps) if (pred(h.s)) return h;
    return null;
  }
}
