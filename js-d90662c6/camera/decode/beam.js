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
//     t0,                      onset of the motion that just ended (for move timing)
//     hold }                   inspection: only the whole cube can turn (no face turns before the timer starts)

import * as C from '../cube/cube.js';
import { bridgeSearch, disagreement } from './bridge.js';
import { NgramPrior } from './ngram.js';

export const AXIS_MOVES = [['R', 'L', 'M', 'r', 'l', 'x'], ['U', 'D', 'E', 'u', 'd', 'y'], ['F', 'B', 'S', 'f', 'b', 'z']];
const AMOUNTS = [1, -1, 2];
const MOVES = [];
AXIS_MOVES.forEach((names, axis) => names.forEach((face) => AMOUNTS.forEach((amount) => {
  const kind = C.isRotation(face) ? 'rot' : C.isSlice(face) ? 'slice' : C.isWide(face) ? 'wide' : 'face';
  const g = C.gather(face, amount);
  const changed = [];
  for (let j = 0; j < 54; j++) if (g[j] !== j) changed.push(j);
  MOVES.push({ face, amount, axis, kind, g, changed: Int16Array.from(changed) });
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

// Zobrist keys: a state's key is the XOR over slots of a random word per (slot, colour), in two parts (32 +
// 21 bits → one 53-bit number). A move changes only the slots it moves, so a candidate's key is its
// parent's key with those slots re-hashed (no 54-byte copy and full re-hash per candidate).
const ZA = new Int32Array(54 * 6), ZB = new Int32Array(54 * 6);
{
  let x = 0x2545f491;
  const nx = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x | 0; };
  for (let i = 0; i < ZA.length; i++) { ZA[i] = nx(); ZB[i] = nx() & 0x1fffff; }
}
function hashA(s) { let a = 0; for (let j = 0; j < 54; j++) a ^= ZA[j * 6 + s[j]]; return a; }
function hashB(s) { let b = 0; for (let j = 0; j < 54; j++) b ^= ZB[j * 6 + s[j]]; return b; }
const keyOf = (a, b) => (a >>> 0) * 2097152 + b;
export function hashState(s) { // 53-bit numeric key
  return keyOf(hashA(s), hashB(s));
}
/** a hypothesis object with its key parts */
const mkHyp = (s, score, hist, start) => { const ka = hashA(s), kb = hashB(s); return { s, key: keyOf(ka, kb), ka, kb, score, hist, start }; };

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

/** Exact ties are common (turns of a layer the camera doesn't see), so their order is fixed by where a candidate came from: better
 *  parent first, unmoved before moved, then the likelier move; a bridge's candidates last. Not by when it was generated, which
 *  depends on what step() left out. */
const ordOf = (par, i, j) => par * 4096 + (i + 1) * 64 + j + 1, ORD_BRIDGE = 1e12;
const FIRST = 16;   // step(): the hypotheses whose turns are all worked out before the cut is known

/** Indices of the K largest of v[0..n) in the order a stable descending sort would give (ties: lower index
 *  first). Finds the K-th value with a native numeric sort of a copy, then sorts only what is kept. */
function topK(v, n, K, B, ord) {
  let cut = -Infinity;
  if (n > K) { const c = B.sorted.subarray(0, n); c.set(v.subarray(0, n)); c.sort(); cut = c[n - K]; }
  const keep = [];
  for (let u = 0; u < n; u++) if (v[u] >= cut) keep.push(u);
  keep.sort((a, b) => (v[b] - v[a]) || (ord[a] - ord[b]));
  return keep.length > K ? keep.slice(0, K) : keep;
}

export class BeamDecoder {
  /** scale: fixed evidence weight; adapt: true / options → weight follows the measured misread rate.
   *  ngram: null/false = off (default); true / options → n-gram move prior from the hypothesis's last moves
   *  (decode/ngram.js, EXPERIMENTAL). */
  constructor({ start, beam = 400, allowDouble = true, moveCostFloor = 1e-4, scale = 1, adapt = null, bridge = BRIDGE_DEFAULT, ngram = null } = {}) {
    this.beamWidth = beam;
    this.allowDouble = allowDouble;
    this.floor = moveCostFloor;
    // start: one state, or several (e.g. the scrambled state in all 24 orientations when
    // we don't know how the cube is being held yet) — the colours pick the right one.
    const starts = Array.isArray(start) ? start : [start];
    this.hyps = starts.map((s0, i) => mkHyp(s0.slice(), 0, null, i));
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
    this.ng = ngram ? new NgramPrior(ngram) : null;
    this.offset = 0;            // what the renormalising took off the scores so far (score + offset = the whole score)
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
      const h = mkHyp(s.slice(), best.score - penalty, best.hist, best.start);
      if (have.has(h.key)) continue;
      have.add(h.key);
      this.hyps.push(h);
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
      if (obs.hold && m.kind !== 'rot') continue;
      const pa = Math.max(0.01, axisP[m.axis]);
      const pk = m.kind === 'rot' ? rotP / 2 : (1 - rotP) * KIND_PRIOR[m.kind] / (m.kind === 'face' ? 2 : m.kind === 'wide' ? 2 : 1);
      const lp = Math.log(pEv) + Math.log(pa) + Math.log(pk) + Math.log(1 / 3);
      out.push({ m, lp });
    }
    out.sort((a, b) => b.lp - a.lp);
    return { stay: Math.log(1 - pEv), moves: out, pEv };
  }

  /** Advance one frame. rank(h) (optional) decides which hypotheses survive the beam cut — the
   *  offline pass uses score + look-ahead from the backward pass.
   *  Same result as _stepRef (bit for bit: same scores summed in the same order, same tie-breaking), but
   *  a candidate is only a (parent, move) pair with an incrementally updated key until it survives the
   *  cut: no 54-byte state copy and full re-hash for each of the ~20,000 candidates per frame, and the
   *  observation is scored once per distinct state. */
  step(obs, rank = null) {
    if (this.allowDouble && obs.pDouble > 0.01) return this._stepRef(obs, rank);
    if (this.t0 === undefined) this.t0 = obs.t;
    if (this.adapt) {
      const a = this.adapt;
      this.reads[this.frame % a.ring] = { f: this.frame, t: obs.t, v: BeamDecoder._reads(obs) };
      if (obs.t - this.t0 >= a.minMs && obs.t - this.lastMisreadT >= a.everyMs) { this.lastMisreadT = obs.t; this._updateMisread(obs.t); }
    }
    const prevHyps = this.hyps;
    const { stay, moves, pEv } = this._moveCosts(obs);
    const top = moves[0].lp;
    const mv = moves.filter((x) => x.lp > top - 12);
    let lpMax = -Infinity; for (const x of mv) lpMax = Math.max(lpMax, x.lp);
    let sumP = 0; for (const x of mv) sumP += Math.exp(x.lp - lpMax);
    const H = prevHyps.length, M = mv.length;
    const ng = this.ng;
    if (ng) ng.begin(mv, lpMax, sumP, pEv, obs.dt);
    const Bf = this._buffers(H * (M + 1) + 64);
    const { cA, cB, cPre, cPar, cMov, tab, uWin, uPre, uFin, uOrd } = Bf;
    const mask = tab.length - 1;
    tab.fill(-1);
    let nc = 0, nu = 0;
    const find = (a, b) => {   // slot of key (a, b) in the open-addressing table
      let slot = (a ^ (a >>> 13) ^ Math.imul(b, 0x9e3779b1)) & mask;
      for (;;) {
        const u = tab[slot];
        if (u < 0) return slot;
        const w = uWin[u];
        if (w >= 0 ? cA[w] === a && cB[w] === b : this._extra[-w - 1].ka === a && this._extra[-w - 1].kb === b) return slot;
        slot = (slot + 1) & mask;
      }
    };
    const insert = (a, b, pre, par, mov) => {
      const ci = nc++;
      cA[ci] = a; cB[ci] = b; cPre[ci] = pre; cPar[ci] = par; cMov[ci] = mov;
      const slot = find(a, b), u = tab[slot];
      if (u < 0) { tab[slot] = nu; uWin[nu] = ci; uPre[nu] = pre; uOrd[nu] = ordOf(par, mov, -1); nu++; } else {
        const o = ordOf(par, mov, -1);
        if (uPre[u] < pre || (uPre[u] === pre && o < uOrd[u])) { uWin[u] = ci; uPre[u] = pre; uOrd[u] = o; }
      }
    };
    this._extra = [];
    const plan = this.plan, eb = plan ? Math.exp(this.planBonus) : 0;
    const kA = new Int32Array(M), kB = new Int32Array(M);
    // What can't make the cut isn't worked out at all. First the unmoved states and the turns of the best few: the score of the
    // `beam`-th best of those is the least that a place in the next list costs (`cut`). No candidate can gain more from this picture than
    // `gainMax` (every sticker read as its likeliest colour), so a turn that stays under the cut even then is left out. The next
    // list holds the same scores either way (31 Dec 2026: 2 to 4 times faster on real solves).
    const { L, vis } = obs, nv = vis.length, dts = obs.dtScale ?? 1, uLL = Bf.uLL, prune = !plan && !rank && H > FIRST;
    let cut = -Infinity, gainMax = 0, scored = 0;
    const ngKeys = ng ? new Array(H) : null, dues = ng ? new Array(H) : null;
    if (ng) for (let hi = 0; hi < H; hi++) { const h = prevHyps[hi]; ngKeys[hi] = ng.key(h.hist, obs.t); dues[hi] = ng.due(ngKeys[hi], h.hist, obs.t); }
    // observation score of each distinct state (as _obsScore: same order of summation)
    const look = () => {
      for (; scored < nu; scored++) {
        const w = uWin[scored], s = prevHyps[cPar[w]].s, mo = cMov[w]; let ll = 0;
        if (mo < 0) for (let k = 0; k < nv; k++) { const j = vis[k]; ll += L[j * 6 + s[j]]; }
        else { const g = mv[mo].m.g; for (let k = 0; k < nv; k++) { const j = vis[k]; ll += L[j * 6 + s[g[j]]]; } }
        uLL[scored] = ll;
      }
    };
    if (prune) for (let hi = 0; hi < H; hi++) { const h = prevHyps[hi]; if (h.ka === undefined) { h.ka = hashA(h.s); h.kb = hashB(h.s); } insert(h.ka, h.kb, h.score + (dues && dues[hi] ? dues[hi].stay : stay), hi, -1); }
    for (let hi = 0; hi < H; hi++) {
      const h = prevHyps[hi], s = h.s;
      if (h.ka === undefined) { h.ka = hashA(s); h.kb = hashB(s); }
      // n-gram prior (decode/ngram.js): per-move adjustment from this hypothesis's last moves (or null), and
      // the trigger hazard (or null: a move is due inside a known sequence)
      const na = ng ? ng.adj(ngKeys[hi]) : null, due = ng ? dues[hi] : null;
      if (!prune) insert(h.ka, h.kb, due ? h.score + due.stay : h.score + stay, hi, -1);
      if (prune && hi === FIRST) {
        look();
        if (nu >= this.beamWidth) {
          for (let k = 0; k < nv; k++) { const o = vis[k] * 6; let m = L[o]; for (let c = 1; c < 6; c++) if (L[o + c] > m) m = L[o + c]; gainMax += m; }
          gainMax = this.scale * gainMax * dts + 1e-6;
          const c = Bf.sorted.subarray(0, nu); for (let u = 0; u < nu; u++) c[u] = uPre[u] + this.scale * uLL[u] * dts; c.sort(); cut = c[nu - this.beamWidth];
        }
      }
      const room = cut - gainMax - h.score - (due ? due.dl : 0);
      if (cut > -Infinity) {
        for (let i = 0; i < M; i++) {
          if ((na ? mv[i].lp + na[i] : mv[i].lp) < room) { if (!na) break; continue; }   // (the moves come likeliest first)
          const m = mv[i].m, g = m.g, ch = m.changed; let a = h.ka, b = h.kb;
          for (let k = 0; k < ch.length; k++) { const j = ch[k], o = j * 6, c0 = s[j], c1 = s[g[j]]; a ^= ZA[o + c0] ^ ZA[o + c1]; b ^= ZB[o + c0] ^ ZB[o + c1]; }
          insert(a, b, na ? (due ? h.score + mv[i].lp + na[i] + due.dl : h.score + mv[i].lp + na[i]) : h.score + mv[i].lp, hi, i);
        }
        continue;
      }
      for (let i = 0; i < M; i++) {
        const m = mv[i].m, g = m.g, ch = m.changed;
        let a = h.ka, b = h.kb;
        for (let k = 0; k < ch.length; k++) { const j = ch[k], o = j * 6, c0 = s[j], c1 = s[g[j]]; a ^= ZA[o + c0] ^ ZA[o + c1]; b ^= ZB[o + c0] ^ ZB[o + c1]; }
        kA[i] = a; kB[i] = b;
      }
      // plan prior: shifts WHICH move it probably was toward the planned ones, normalised so the
      // chance that a move happened at all is unchanged (an un-normalised bonus made back-and-forth
      // along the plan profitable — the decoder then "turned" 300 times during a 22-move scramble)
      let Z = 0;
      if (plan) {
        let sumB = 0;
        if (na) {
          let sP = 0;
          for (let i = 0; i < M; i++) { const e = Math.exp(mv[i].lp + na[i] - lpMax); sP += e; sumB += e * (plan.has(keyOf(kA[i], kB[i])) ? eb : 1); }
          Z = Math.log(sumB / sP);
        } else {
          for (let i = 0; i < M; i++) sumB += Math.exp(mv[i].lp - lpMax) * (plan.has(keyOf(kA[i], kB[i])) ? eb : 1);
          Z = Math.log(sumB / sumP);
        }
      }
      for (let i = 0; i < M; i++) insert(kA[i], kB[i], (na ? (due ? h.score + mv[i].lp + na[i] + due.dl : h.score + mv[i].lp + na[i]) : h.score + mv[i].lp) + (plan ? (plan.has(keyOf(kA[i], kB[i])) ? this.planBonus : 0) - Z : 0), hi, i);
    }
    look();
    for (let u = 0; u < nu; u++) uFin[u] = uPre[u] + this.scale * uLL[u] * dts;
    const materialise = (u) => {
      const w = uWin[u];
      if (w < 0) { const e = this._extra[-w - 1]; e.score = uFin[u]; return e; }
      const par = prevHyps[cPar[w]], mo = cMov[w], key = keyOf(cA[w], cB[w]);
      if (mo < 0) return { s: par.s, key, ka: cA[w], kb: cB[w], score: uFin[u], hist: par.hist, start: par.start };
      const m = mv[mo].m, g = m.g, ps = par.s, s2 = new Uint8Array(54);
      for (let j = 0; j < 54; j++) s2[j] = ps[g[j]];
      return { s: s2, key, ka: cA[w], kb: cB[w], score: uFin[u], hist: { face: m.face, amount: m.amount, frame: this.frame, t: obs.t, t0: obs.t0 ?? null, parent: par.hist }, start: par.start };
    };
    // multi-move bridge: the best candidate, and a store over the candidate table
    if (nu) {
      let tu = 0;
      for (let u = 1; u < nu; u++) if (uFin[u] > uFin[tu] || (uFin[u] === uFin[tu] && uOrd[u] < uOrd[tu])) tu = u;
      const store = {
        get: (key) => { const hp = { ka: Math.floor(key / 2097152) | 0, kb: key % 2097152 }; const u = tab[find(hp.ka, hp.kb)]; return u < 0 ? null : { score: uFin[u] }; },
        put: (hyp) => {
          this._extra.push(hyp);
          const slot = find(hyp.ka, hyp.kb), u = tab[slot], w = -this._extra.length;
          if (u < 0) { tab[slot] = nu; uWin[nu] = w; uFin[nu] = hyp.score; uOrd[nu] = ORD_BRIDGE - w; nu++; } else { uWin[u] = w; uFin[u] = hyp.score; uOrd[u] = ORD_BRIDGE - w; }
        },
      };
      this._bridge(obs, prevHyps, materialise(tu), store);
    }
    // keep the best `beam` (exact ties: see ordOf)
    let order;
    if (rank) {
      const r = new Float64Array(nu);
      for (let u = 0; u < nu; u++) {
        const w = uWin[u];
        r[u] = rank(w < 0 ? this._extra[-w - 1] : { key: keyOf(cA[w], cB[w]), score: uFin[u] });
      }
      order = topK(r, nu, this.beamWidth, Bf, uOrd);
    } else order = topK(uFin, nu, this.beamWidth, Bf, uOrd);
    this.hyps = Array.from(order, materialise);
    if (rank) this.hyps.sort((a, b) => b.score - a.score);  // keep hyps[0] = best forward score
    this._extra = null;
    // renormalise to keep numbers small
    const best = this.hyps[0].score; this.offset += best;
    for (const h of this.hyps) h.score -= best;
    this.frame++;
    this.lastT = obs.t;
  }

  /** scratch arrays for step(), grown as needed */
  _buffers(n) {
    const B = this._B;
    if (B && B.n >= n) return B;
    let size = 1; while (size < 2 * n) size <<= 1;
    this._B = { n, cA: new Int32Array(n), cB: new Int32Array(n), cPre: new Float64Array(n), cPar: new Int32Array(n), cMov: new Int16Array(n),
      tab: new Int32Array(size), uWin: new Int32Array(n), uPre: new Float64Array(n), uFin: new Float64Array(n), uLL: new Float64Array(n), uOrd: new Float64Array(n), sorted: new Float64Array(n) };
    return this._B;
  }

  /** The straightforward version of step() (one new state per candidate, full re-hash and re-score):
   *  the reference the fast step is tested against (js/camera/tests/decode.test.js), and the path taken
   *  when a frame cues two moves at once (obs.pDouble). */
  _stepRef(obs, rank = null) {
    if (this.t0 === undefined) this.t0 = obs.t;
    if (this.adapt) {
      const a = this.adapt;
      this.reads[this.frame % a.ring] = { f: this.frame, t: obs.t, v: BeamDecoder._reads(obs) };
      if (obs.t - this.t0 >= a.minMs && obs.t - this.lastMisreadT >= a.everyMs) { this.lastMisreadT = obs.t; this._updateMisread(obs.t); }
    }
    const prevHyps = this.hyps;
    const { stay, moves, pEv } = this._moveCosts(obs);
    const cand = new Map();
    let curStart = 0, par = -1, puts = 0;
    const push = (s, key, score, hist, i, j) => {
      const prev = cand.get(key), ord = ordOf(par, i, j);
      if (!prev || prev.score < score || (prev.score === score && ord < prev.ord)) cand.set(key, { s, key, ka: undefined, kb: undefined, score, hist, start: curStart, ord });
    };
    // prune move list: keep moves within 12 nats of the most likely
    const top = moves[0].lp;
    const mv = moves.filter((x) => x.lp > top - 12);
    // log-sum of the move priors (for the plan prior's normalisation)
    let lpMax = -Infinity; for (const x of mv) lpMax = Math.max(lpMax, x.lp);
    let sumP = 0; for (const x of mv) sumP += Math.exp(x.lp - lpMax);
    const ng = this.ng;
    if (ng) ng.begin(mv, lpMax, sumP, pEv, obs.dt);
    const s2s = new Array(mv.length), k2s = new Array(mv.length);
    for (const h of this.hyps) {
      curStart = h.start; par++;
      // n-gram prior (decode/ngram.js): per-move adjustment from this hypothesis's last moves (or null), and
      // the trigger hazard (or null: a move is due inside a known sequence)
      const ngKey = ng ? ng.key(h.hist, obs.t) : 0;
      const na = ng ? ng.adj(ngKey) : null, due = ng ? ng.due(ngKey, h.hist, obs.t) : null;
      push(h.s, h.key, due ? h.score + due.stay : h.score + stay, h.hist, -1, -1);
      // plan prior: shifts WHICH move it probably was toward the planned ones, normalised so the
      // chance that a move happened at all is unchanged (an un-normalised bonus made back-and-forth
      // along the plan profitable — the decoder then "turned" 300 times during a 22-move scramble)
      let Z = 0;
      for (let i = 0; i < mv.length; i++) { const { m } = mv[i]; s2s[i] = C.apply(h.s, m.face, m.amount); k2s[i] = hashState(s2s[i]); }
      if (this.plan) {
        let sumB = 0; const eb = Math.exp(this.planBonus);
        if (na) {
          let sP = 0;
          for (let i = 0; i < mv.length; i++) { const e = Math.exp(mv[i].lp + na[i] - lpMax); sP += e; sumB += e * (this.plan.has(k2s[i]) ? eb : 1); }
          Z = Math.log(sumB / sP);
        } else {
          for (let i = 0; i < mv.length; i++) sumB += Math.exp(mv[i].lp - lpMax) * (this.plan.has(k2s[i]) ? eb : 1);
          Z = Math.log(sumB / sumP);
        }
      }
      for (let i = 0; i < mv.length; i++) {
        const { m, lp } = mv[i];
        const s2 = s2s[i], k2 = k2s[i];
        const node = { face: m.face, amount: m.amount, frame: this.frame, t: obs.t, t0: obs.t0 ?? null, parent: h.hist };
        push(s2, k2, (na ? (due ? h.score + lp + na[i] + due.dl : h.score + lp + na[i]) : h.score + lp) + (this.plan ? (this.plan.has(k2) ? this.planBonus : 0) - Z : 0), node, i, -1);
        if (this.allowDouble && obs.pDouble > 0.01) { // a second move in the same frame interval
          // n-gram: the second move's context includes the first
          const na2 = ng ? ng.adj(ng.extend(ngKey, m.face, m.amount)) : null;
          for (let j = 0; j < mv.length; j++) {
            const { m: m2, lp: lp2 } = mv[j];
            if (m2.face === m.face) continue;
            const s3 = C.apply(s2, m2.face, m2.amount);
            const k3 = hashState(s3);
            push(s3, k3, ng ? h.score + lp + lp2 + Math.log(obs.pDouble) + (na ? na[i] : 0) + (due ? due.dl : 0) + (na2 ? na2[j] : 0) : h.score + lp + lp2 + Math.log(obs.pDouble),
              { face: m2.face, amount: m2.amount, frame: this.frame, t: obs.t, t0: null, parent: node }, i, j);
          }
        }
      }
    }
    // observation scores, then keep the best `beam`
    const arr = [...cand.values()];
    for (const h of arr) h.score += this._obsScore(h.s, obs);
    if (arr.length) {
      let top = arr[0];
      for (const h of arr) if (h.score > top.score || (h.score === top.score && h.ord < top.ord)) top = h;
      this._bridge(obs, prevHyps, top, { get: (key) => cand.get(key) || null,
        put: (hyp) => { hyp.ord = ORD_BRIDGE + ++puts; const prev = cand.get(hyp.key); if (prev) Object.assign(prev, hyp); else { cand.set(hyp.key, hyp); arr.push(hyp); } } });
    }
    if (rank) {
      for (const h of arr) h._r = rank(h);
      arr.sort((a, b) => (b._r - a._r) || (a.ord - b.ord));
    } else arr.sort((a, b) => (b.score - a.score) || (a.ord - b.ord));
    this.hyps = arr.slice(0, this.beamWidth);
    if (rank) this.hyps.sort((a, b) => b.score - a.score);  // keep hyps[0] = best forward score
    // renormalise to keep numbers small
    const best = this.hyps[0].score; this.offset += best;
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
  _bridge(obs, prevHyps, top, store) {
    const b = this.bridge;
    if (!b || !b.on || obs.hold || !obs.vis || obs.vis.length < (b.fitMinReads ?? b.minReads)) return;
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
        // n-gram prior (decode/ngram.js): summed along the bridged moves from this source's history
        const hyp = mkHyp(r.s, this.ng ? base + r.gain + this.ng.seqAdj(h.hist, obs.t, r.moves) : base + r.gain, null, h.start), key = hyp.key, score = hyp.score;
        const prev = store.get(key);
        if (prev && prev.score >= score) continue;
        let node = h.hist;
        r.moves.forEach((m, i) => {
          const t = tFrom + ((i + 1) / (r.moves.length + 1)) * (obs.t - tFrom);
          node = { face: m.face, amount: m.amount, frame: this.frame, t, t0: null, parent: node, bridged: true };
        });
        hyp.hist = node;
        store.put(hyp);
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
