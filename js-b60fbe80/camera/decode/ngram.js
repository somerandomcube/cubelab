// N-gram move prior (EXPERIMENTAL, off by default): "within a trigger the next move is cheap".
//
// The beam decoder (decode/beam.js) prices every move the same way whatever came before it: a turn costs
// log(pEvent) + log(axis) + log(kind) + log(1/3) — about 2.7 nats with a motion cue and 5.6 without. Real
// CFOP solves are dense with a small set of triggers and algorithms, so after R U R' the next move is far
// more likely to be U' than, say, B2. This module turns a corpus of sequences a CFOP solver really does
// into a smoothed n-gram model over face turns, and gives the decoder a per-hypothesis adjustment of
// each candidate move's log prior from the hypothesis's last moves (its history nodes).
//
// Model
//   Tokens: the 18 face turns (R L U D F B × 1, ', 2), in the decoder's physical frame (U = facing up,
//   F = facing you), which is the frame a solver names moves in. Wide turns, slices and rotations are
//   context breaks: in the corpus they split an alg into face-turn segments, in the decoder a hypothesis
//   whose last move is one of them has no context (no adjustment), and they get no adjustment themselves.
//   Consecutive turns of the same face in a history are merged (U then U = U2, U then U' = nothing) —
//   the decoder sometimes splits a double turn over two frames.
//   Q(m | last order−1 turns): interpolated Witten-Bell (trigram → bigram → uniform 1/18 by default, so
//   with no context the old prior is unchanged; `uni: true` puts a corpus unigram in between).
// Adjustment (per hypothesis, per candidate move m, from the decoder's per-frame move list):
//   a(m) = clamp(w · log(Q(m | ctx) / (1/18)), lo, hi)  for a face turn on another face than the last one,
//   a(m) = 0                                          for a turn of the last face, wide/slice/rotation,
//   then with norm (default) a(m) −= log Σ_m P_base(m) e^{a(m)} (P_base = the decoder's own move
//   distribution this frame), so the prior only says WHICH move it probably was, never whether one
//   happened (the plan prior's lesson: an un-normalised bonus made back-and-forth moves profitable).
//   1/18 is the decoder's own cue-free base prior of a face turn within face turns (axis 1/3 × face 1/2 ×
//   amount 1/3); dividing by it instead of by the cued base keeps the motion cue and the n-gram as two
//   independent pieces of evidence (P(m | ctx, cue) ∝ P(m | ctx) · P(m | cue) / P0(m)).
//   No context (start, after a rotation/wide/slice, or more than gapMs since the last move) → no adjustment.
// Bridge (decode/bridge.js candidates): the same per-move adjustment summed along the bridged moves, with
//   a uniform base over the 18 face turns for the normalisation (bridge move priors are flat per move).
// Trigger hazard (option `trig`, off by default): everything above only says WHICH move it was. Inside a
//   known sequence a move is also DUE: a solver mid-trigger keeps turning at ~7 turns/s, while the
//   decoder's chance of "some move this frame" without a motion cue is ~1%. With trig on, a hypothesis
//   whose context predicts a next face turn with Q ≥ minQ and whose last move is < ms old gets the
//   frame's event probability raised to at least hazard(p, dt) (p per 60 fps frame): its stay cost
//   becomes log(1 − p') and its moves get + log(p' / pEvent). Not applied to bridge candidates.
//
// Options (beam.js `ngram`; true = defaults): see NGRAM_DEFAULT.
//
// Measured 2026-12-12 (stress_bench dev split, native; tags ng1…ng6, nga1, nga4 vs ngoff): at the default
// adaptive evidence weight (0.15 on the drills' 20–50% misreads) the n-gram alone changes nothing (dec 0/6);
// it only adds anything with a higher evidence floor (adapt lo 1: dec after-solve 1/6 → 2/6), and lo 1 itself
// multiplies phantoms under stress (cc fps20+dim+glare+warp 6 → 170). The trigger hazard (trig) looked best in
// decoder-only replays of dumped observations (user 19 Nov fu drill exact, 0 phantoms) but was not yet run
// closed-loop. Off by default.

import * as C from '../cube/cube.js';
import { hazard, REF_DT } from '../track/timebase.js';

// The setting used for solves (Live solve tracking and the after-solve pass; never scramble guidance,
// where moves are random and the prior hurts). Measured 12 Dec 2026, dev split, every stress condition
// (tag ngt1 vs s1, docs/camera-cube-scoreboard.md): exact after the solve never worse and better in 9 of
// 11 conditions; Cubed Core fps20+dim+glare+warp 0/3 → 2/3; ~1 ms more per frame.
export const SOLVE_PRIOR = { w: 1, trig: { p: 0.12, ms: 400, minQ: 0.3 } };

export const NGRAM_DEFAULT = {
  w: 1,           // weight on log(Q / base)
  lo: -2, hi: 3,  // clamp of the weighted log ratio (nats): the prior can never forbid a move
  norm: true,     // renormalise per hypothesis over the frame's move list (see above)
  order: 3,       // n of the n-gram (2 = bigram, 3 = trigram, 4)
  gapMs: 1500,    // a last move older than this (camera time) is no context
  sym: 'none',    // 'none' | 'y' (corpus closed under y-conjugation: the same algs done from any side)
  uni: false,     // back off to a corpus unigram (R/U-heavy) instead of straight to uniform
  bridge: true,   // also adjust multi-move bridge candidates
  trig: null,     // in-trigger hazard { p: 0.12, ms: 400, minQ: 0.3 } (see above); null = off
};

// ---------------------------------------------------------------------------------------------
// Corpus: sequences a CFOP solver really does. Standard algorithms only (front-right slot for F2L,
// standard orientation for OLL/PLL). `mirror` adds the left-hand mirror of every alg in the group
// (R ↔ L', U → U', F → F' …): left-slot F2L and left-hand triggers are as common as right-hand ones.
// Inverses are listed explicitly where they are real sequences in their own right.
// `weight` = count per occurrence (triggers recur many times per solve, a given LL alg once).
export const CORPUS = {
  triggers: { weight: 3, mirror: true, algs: [
    "R U R'", "R U' R'", "R U2 R'", "R' U R", "R' U' R", "R' U2 R",
    "U R U' R'", "U' R U R'", "U R U R'", "U' R U' R'", "U2 R U R'", "U2 R U' R'",
    "U R' U' R", "U' R' U R", "U R' U R", "U' R' U' R",
    "F' U' F", "F' U F", "U' F' U F", "U F' U' F",
    "R U R' U'", "U R U' R'", "R U R' U' R U R' U'",            // sexy, its inverse, double sexy
    "R' F R F'", "F R' F' R",                                   // sledgehammer, hedgeslammer
    "R U R' U' R' F R F'", "F R U R' U' F'", "F U R U' R' F'", "F R' F' R U R U' R'",
  ] },
  f2l: { weight: 2, mirror: true, algs: [
    "U R U' R'", "U' F' U F", "F' U' F", "R U R'",
    "U' R U R' U2 R U' R'", "U F' U' F U2 F' U F", "U' R U2 R' U2 R U' R'", "U F' U2 F U2 F' U F",
    "U' R U' R' U F' U' F", "U' R U R' U R U R'", "U' R U2 R' U F' U' F", "R U' R' U R U' R' U2 R U' R'",
    "U F' U F U' F' U' F", "U' R U' R' U R U R'", "R U' R' U2 F' U' F", "R U2 R' U' R U R'",
    "F' U2 F U F' U' F", "U R U2 R' U R U' R'", "U' F' U2 F U' F' U F", "U2 R U R' U R U' R'",
    "U2 F' U' F U' F' U F", "F U R U' R' F' R U' R'", "U' R' F R F' R U' R'", "U R U' R' F R' F' R",
    "R U' R' U R U' R'", "R U R' U' F R' F' R", "R U R' U' R U R'", "U' R' F R F' R U R'",
    "U R U' R' U R U' R' U R U' R'", "U' R U' R' U2 R U' R'", "U R U R' U2 R U R'", "U' R U R' U F' U' F",
    "R2 U2 F R2 F' U2 R' U R'", "R U R' U' R U2 R' U' R U R'", "R U' R' U R U2 R' U R U' R'",
    "R U2 R U R' U R U2 R2", "R U' R' U' R U R' U2 R U' R'",
  ] },
  oll: { weight: 1, mirror: false, algs: [
    "R U2 R2 F R F' U2 R' F R F'", "F R U R' U' F' f R U R' U' f'", "f R U R' U' f' U' F R U R' U' F'",
    "f R U R' U' f' U F R U R' U' F'", "r' U2 R U R' U r", "r U2 R' U' R U' r'", "r U R' U R U2 r'",
    "r' U' R U' R' U2 r", "R U R' U' R' F R2 U R' U' F'", "R U R' U R' F R F' R U2 R'",
    "r U R' U R' F R F' R U2 r'", "F U R U' R2 F' R U R U' R'", "R' F R U R' F' R F U' F'",
    "r' U' r R' U' R U r' U r", "r U r' R U R' U' r U' r'", "R U R' U R' F R F' U2 R' F R F'",
    "r U R' U R U2 r2 U' R U' R' U2 r", "r U R' U' M2 U R U' R' U' M'", "R U2 R' U' R U R' U' R U' R'",
    "R U2 R2 U' R2 U' R2 U2 R", "R2 D' R U2 R' D R U2 R", "r U R' U' r' F R F'", "F' r U R' U' r' F R",
    "R U2 R' U' R U' R'", "R U R' U R U2 R'", "r U R' U' M U R U' R'", "R U R' U' R U' R' F' U' F R U R'",
    "F R' F R2 U' R' U' R U R' F2", "R' U' F U R U' R' F' R", "L U F' U' L' U L F L'",
    "R U R' U' R' F R F'", "R U R2 U' R' F R U R U' F'", "R U2 R2 F R F' R U2 R'",
    "L' U' L U' L' U L U L F' L' F", "F R' F' R U R U' R'", "R U R' U R U' R' U' R' F R F'",
    "L F' L' U' L U F U' L'", "R' F R U R' U' F' U R", "R U R' U R U2 R' F R U R' U' F'",
    "R' U' R U' R' U2 R F R U R' U' F'", "f' L' U' L U f", "f R U R' U' f'", "F R U R' U' F'",
    "R' U' R' F R F' U R", "R' U' R' F R F' R' F R F' U R", "F R U R' U' R U R' U' F'",
    "r U' r2 U r2 U r2 U' r", "r' U r2 U' r2 U' r2 U r'", "f R U R' U' R U R' U' f'",
    "r' U' R U' R' U R U' R' U2 r", "r U R' U R U' R' U R U2 r'", "R U2 R2 U' R U' R' U2 F R F'",
    "r U r' U R U' R' U R U' R' r U' r'", "R U R' U' M' U R U' r'",
    "L' U' L U' L' U2 L", "L' U2 L U L' U L", "R' U' R U' R' U2 R", "R' U2 R U R' U R",   // left / back Sune, Antisune
  ] },
  pll: { weight: 1, mirror: false, algs: [
    "x R' U R' D2 R U' R' D2 R2", "x R2 D2 R U R' D2 R U' R", "x' R U' R' D R U R' D' R U R' D R U' R' D'",
    "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
    "R2 U R' U R' U' R U' R2 U' D R' U R D'", "R' U' R U D' R2 U R' U R U' R U' R2 D",
    "R2 U' R U' R U R' U R2 U D' R U' R' D", "R U R' U' D R2 U' R U' R' U R' U R2 D'",
    "M2 U M2 U2 M2 U M2", "x R2 F R F' R U2 r' U r U2", "R' U L' U2 R U' R' U2 R L",
    "R U R' F' R U R' U' R' F R2 U' R'",
    "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", "R' U R U' R' F' U' F R U R' F R' F' R U' R",
    "R U' R' U' R U R D R' U' R D' R' U2 R'", "R2 F R U R U' R' F' R U2 R' U2 R",
    "R U R' U' R' F R2 U' R' U' R U R' F'", "R U' R U R U R U' R' U' R2", "R2 U R U R' U' R' U' R' U R'",
    "M2 U M U2 M' U M2", "M2 U' M U2 M' U' M2", "R' U R' U' y R' F' R2 U' R' U R' F R F",
    "F R U' R' U' R U R' F' R U R' U' R' F R F'", "M' U M2 U M2 U M' U2 M2",
  ] },
};

// ---------------------------------------------------------------------------------------------
const FACE_IDX = { R: 0, L: 1, U: 2, D: 3, F: 4, B: 5 };
const NT = 18;
const R19 = 19;
/** token 0..17 of a face turn (face·3 + [1 → 0, ' → 1, 2 → 2]), or −1 for anything else / no turn */
export function tokOf(face, amount) {
  const f = FACE_IDX[face];
  if (f === undefined) return -1;
  const q = ((amount % 4) + 4) % 4;
  return q === 0 ? -1 : f * 3 + (q === 1 ? 0 : q === 3 ? 1 : 2);
}
const qOfTok = (t) => [1, 3, 2][t % 3];

const MIRROR_FACE = { R: 'L', L: 'R', r: 'l', l: 'r' };
/** left-right mirror (reflection through the M plane): R → L', U → U', F → F', M → M, x → x */
function mirrorMove({ face, amount }) {
  if (MIRROR_FACE[face]) return { face: MIRROR_FACE[face], amount: -amount };
  if (face === 'M' || face === 'x') return { face, amount };
  return { face, amount: -amount };
}
const Y_FACE = { R: 'F', F: 'L', L: 'B', B: 'R' };   // relabelling by a quarter turn about U (face turns only)
function yMove({ face, amount }) { return Y_FACE[face] ? { face: Y_FACE[face], amount } : { face, amount }; }

/** Face-turn segments of a parsed alg: wide turns, slices and rotations split it. */
function segments(moves) {
  const out = []; let cur = [];
  for (const m of moves) {
    const t = tokOf(m.face, m.amount);
    if (t < 0) { if (cur.length) out.push(cur); cur = []; continue; }
    if (cur.length && Math.floor(cur[cur.length - 1] / 3) === Math.floor(t / 3)) {   // same face twice: merge
      const q = (qOfTok(cur[cur.length - 1]) + qOfTok(t)) % 4;
      cur.pop();
      if (q) cur.push(Math.floor(t / 3) * 3 + (q === 1 ? 0 : q === 3 ? 1 : 2));
      continue;
    }
    cur.push(t);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** The corpus as weighted face-turn segments (after mirroring and the symmetry option). */
export function corpusSegments({ sym = 'none' } = {}) {
  const out = [];
  for (const g of Object.values(CORPUS)) {
    for (const alg of g.algs) {
      const base = C.parseAlg(alg);
      const variants = [base];
      if (g.mirror) variants.push(base.map(mirrorMove));
      const all = [];
      for (const v of variants) {
        let cur = v;
        for (let k = 0; k < (sym === 'y' ? 4 : 1); k++) { all.push(cur); cur = cur.map(yMove); }
      }
      for (const v of all) for (const seg of segments(v)) out.push({ seg, w: g.weight });
    }
  }
  return out;
}

const MODELS = new Map();
/** Interpolated Witten-Bell n-gram model over the 18 face-turn tokens. dist(ctx) → Float64Array(18),
 *  ctx = tokens, most recent FIRST, length ≤ order − 1. */
export function getModel({ order = 3, sym = 'none', uni = false } = {}) {
  const id = `${order}|${sym}|${uni}`;
  if (MODELS.has(id)) return MODELS.get(id);
  const counts = new Map();   // ctx key (tokens most recent first, joined) → Float64Array(18)
  const add = (ctx, t, w) => { const k = ctx.join(','); let c = counts.get(k); if (!c) counts.set(k, (c = new Float64Array(NT))); c[t] += w; };
  const segs = corpusSegments({ sym });
  let nTok = 0;
  for (const { seg, w } of segs) {
    for (let i = 0; i < seg.length; i++) {
      nTok++;
      for (let n = 0; n < order; n++) {
        if (i - n < 0) break;
        const ctx = []; for (let k = 1; k <= n; k++) ctx.push(seg[i - k]);   // most recent first
        add(ctx, seg[i], w);
      }
    }
  }
  const cache = new Map();
  const uniform = new Float64Array(NT).fill(1 / NT);
  const wb = (c, lower) => {
    let tot = 0, T = 0;
    for (let t = 0; t < NT; t++) if (c[t] > 0) { tot += c[t]; T++; }
    const out = new Float64Array(NT);
    for (let t = 0; t < NT; t++) out[t] = (c[t] + T * lower[t]) / (tot + T);
    return out;
  };
  const dist = (ctx) => {
    const k = ctx.join(',');
    let d = cache.get(k);
    if (d) return d;
    if (!ctx.length) d = uni && counts.get('') ? wb(counts.get(''), uniform) : uniform;
    else {
      const lower = dist(ctx.slice(0, ctx.length - 1));
      const c = counts.get(k);
      d = c ? wb(c, lower) : lower;
    }
    cache.set(k, d);
    return d;
  };
  const model = { order, dist, stats: { segments: segs.length, tokens: nTok, contexts: counts.size } };
  MODELS.set(id, model);
  return model;
}

/** Corpus size (for reports): algs per group, face-turn segments and tokens (before weights). */
export function corpusStats(opts = {}) {
  const m = getModel({ ...NGRAM_DEFAULT, ...opts });
  const groups = {};
  for (const [k, g] of Object.entries(CORPUS)) groups[k] = g.algs.length;
  return { groups, algs: Object.values(groups).reduce((a, b) => a + b, 0), ...m.stats };
}

// ---------------------------------------------------------------------------------------------
/** The decoder's view: context keys of hypotheses and per-frame adjustment vectors. */
export class NgramPrior {
  constructor(opts = {}) {
    this.o = { ...NGRAM_DEFAULT, ...(opts === true ? {} : opts) };
    this.model = getModel(this.o);
    this.n1 = Math.max(1, this.o.order - 1);   // context length
    this._bCache = new Map();
    this._dueOk = new Map();   // context key → inside a known sequence (max Q ≥ trig.minQ)
    this.mv = null;
  }

  /** Context key of a history (decode/beam.js nodes { face, amount, t, parent }) at camera time t:
   *  up to order−1 face turns, most recent first, encoded as Σ (tok+1)·19^i; 0 = no context. */
  key(hist, t) {
    const toks = [], gap = this.o.gapMs;
    let n = hist, tPrev = t;
    while (n && toks.length < this.n1) {
      if (gap && tPrev - n.t > gap) break;
      if (FACE_IDX[n.face] === undefined) break;   // rotation / wide / slice: context starts after it
      const face = n.face;
      let q = 0, last = n;
      while (n && n.face === face) { q += n.amount; last = n; n = n.parent; }
      tPrev = last.t;
      const t2 = tokOf(face, q);
      if (t2 >= 0) toks.push(t2);
    }
    let k = 0;
    for (let i = toks.length - 1; i >= 0; i--) k = k * R19 + toks[i] + 1;
    return k;
  }

  static toks(key) { const out = []; while (key > 0) { out.push((key % R19) - 1); key = Math.floor(key / R19); } return out; }

  /** Key after one more move (same-face turns merge; anything but a face turn clears the context). */
  extend(key, face, amount) {
    const t = tokOf(face, amount);
    if (t < 0) return 0;
    let toks = NgramPrior.toks(key);
    if (toks.length && Math.floor(toks[0] / 3) === Math.floor(t / 3)) {
      const t2 = tokOf(face, qOfTok(toks[0]) + qOfTok(t));
      toks = t2 >= 0 ? [t2, ...toks.slice(1)] : toks.slice(1);
    } else toks = [t, ...toks].slice(0, this.n1);
    let k = 0;
    for (let i = toks.length - 1; i >= 0; i--) k = k * R19 + toks[i] + 1;
    return k;
  }

  /** clamp(w · log(Q / (1/18))) per token for a context (0 for the last turn's face). */
  _raw(key) {
    const toks = NgramPrior.toks(key), o = this.o;
    const Q = this.model.dist(toks);
    const lastFace = toks.length ? Math.floor(toks[0] / 3) : -1;
    const a = new Float64Array(NT);
    for (let t = 0; t < NT; t++) {
      if (Math.floor(t / 3) === lastFace) continue;
      a[t] = Math.min(o.hi, Math.max(o.lo, o.w * Math.log(Q[t] * NT)));
    }
    return a;
  }

  /** Start a frame: the decoder's pruned move list (beam.js mv: [{ m, lp }]) and its log-sum terms; pEv =
   *  the frame's (clamped) event probability and dt its interval (for the trigger hazard). */
  begin(mv, lpMax, sumP, pEv = null, dt = REF_DT) {
    this.mv = mv; this.lpMax = lpMax; this.sumP = sumP;
    this._cache = new Map();
    this._due = null;
    const tr = this.o.trig;
    if (tr && pEv !== null) {
      const p2 = hazard(tr.p, dt ?? REF_DT);
      if (p2 > pEv) this._due = { stay: Math.log(1 - p2), dl: Math.log(p2 / pEv) };
    }
    if (!this._tok || this._tok.length < mv.length) this._tok = new Int8Array(Math.max(64, mv.length));
    for (let i = 0; i < mv.length; i++) { const m = mv[i].m; this._tok[i] = m.kind === 'face' ? tokOf(m.face, m.amount) : -1; }
  }

  /** Adjustment (nats) per entry of this frame's move list for a context key; null = none (no context). */
  adj(key) {
    if (key === 0 && !this.o.uni) return null;
    let a = this._cache.get(key);
    if (a !== undefined) return a;
    const raw = this._raw(key), mv = this.mv, M = mv.length, tok = this._tok;
    a = new Float64Array(M);
    for (let i = 0; i < M; i++) a[i] = tok[i] >= 0 ? raw[tok[i]] : 0;
    if (this.o.norm) {
      let z = 0;
      for (let i = 0; i < M; i++) z += Math.exp(mv[i].lp - this.lpMax + a[i]);
      const lz = Math.log(z / this.sumP);
      for (let i = 0; i < M; i++) a[i] -= lz;
    }
    this._cache.set(key, a);
    return a;
  }

  /** Trigger hazard for a hypothesis (context key, its history, frame time): null, or { stay, dl } — its stay
   *  cost instead of the frame's, and an addition to each of its moves (see the header). */
  due(key, hist, t) {
    const d = this._due;
    if (!d || key === 0 || !hist || t - hist.t > this.o.trig.ms) return null;
    let ok = this._dueOk.get(key);
    if (ok === undefined) {
      const toks = NgramPrior.toks(key), Q = this.model.dist(toks), lastFace = Math.floor(toks[0] / 3);
      let mx = 0;
      for (let k = 0; k < NT; k++) if (Math.floor(k / 3) !== lastFace && Q[k] > mx) mx = Q[k];
      ok = mx >= this.o.trig.minQ;
      this._dueOk.set(key, ok);
    }
    return ok ? d : null;
  }

  /** Adjustment for the bridge: per face-turn token, normalised over a flat base of the 18 face turns. */
  _bridgeAdj(key) {
    let a = this._bCache.get(key);
    if (a) return a;
    a = this._raw(key);
    if (this.o.norm) {
      let z = 0;
      for (let t = 0; t < NT; t++) z += Math.exp(a[t]);
      const lz = Math.log(z / NT);
      for (let t = 0; t < NT; t++) a[t] -= lz;
    }
    this._bCache.set(key, a);
    return a;
  }

  /** Summed adjustment of a bridged move sequence (decode/bridge.js moves) after history `hist`. */
  seqAdj(hist, t, moves) {
    if (!this.o.bridge) return 0;
    let k = this.key(hist, t), sum = 0;
    for (const m of moves) {
      const tok = tokOf(m.face, m.amount);
      if (tok >= 0 && (k !== 0 || this.o.uni)) sum += this._bridgeAdj(k)[tok];
      k = this.extend(k, m.face, m.amount);
    }
    return sum;
  }
}
