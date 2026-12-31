// Front-end A — classical model-based cube tracker (no training).
//
// Each frame: predict the pose from the last two frames, then search the 6-DOF pose (and the
// angle of one turning layer) that maximises a colour-consistency score:
//   • every projected tile should look like ONE sticker colour (any of the six), and
//   • just outside the cube's silhouette there should be no sticker colour.
// Skin (calibrated from your hands) is treated as "occluded", not as evidence.
// The score never needs to know the cube state, so pose and state are estimated separately
// and the decoder (decode/beam.js) does the state reasoning.
//
// Output per frame: pose (body→camera), turning layer + angle, per-facelet colour reads in
// the tracker's body frame, and completed-turn events from the layer-angle track.

import * as C from '../cube/cube.js';
import { axisAngle, mul, snap } from './orient.js';
import { NCLS, PLASTIC, SKIN, srgbToLab } from './colour.js';

const ROW = NCLS + 1;
const AXV = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// body geometry per facelet: centre on the plastic surface, in-plane axes, normal, layers
const G = [];
for (let i = 0; i < 54; i++) {
  const n = C.NORMAL[i];
  const na = [0, 1, 2].find((a) => n[a]);
  const c = C.POS[i].map((v) => v / 2);
  c[na] -= n[na] * 0.0125;
  const ax = [0, 1, 2].filter((a) => a !== na);
  const a1 = [0, 0, 0], a2 = [0, 0, 0];
  a1[ax[0]] = 1; a2[ax[1]] = 1;
  G.push({ c, n, a1, a2, layer: [0, 1, 2].map((a) => C.layerOf(i, a)) });
}
const grid = (k, r) => { const o = []; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) o.push([(i / (k - 1) * 2 - 1) * r, (j / (k - 1) * 2 - 1) * r]); return o; };
const SCORE_S = grid(3, 0.30);
const READ_S = grid(5, 0.32);
const CORNERS8 = [];
for (const x of [-1.5, 1.5]) for (const y of [-1.5, 1.5]) for (const z of [-1.5, 1.5]) CORNERS8.push([x, y, z]);

function rotApply(R, p) { return [R[0] * p[0] + R[1] * p[1] + R[2] * p[2], R[3] * p[0] + R[4] * p[1] + R[5] * p[2], R[6] * p[0] + R[7] * p[1] + R[8] * p[2]]; }

function randomRotation(rand) { // uniform quaternion
  const u1 = rand(), u2 = rand() * 2 * Math.PI, u3 = rand() * 2 * Math.PI;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  const [w, x, y, z] = [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}

function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

export class FrontEndA {
  constructor(cam, colour, opts = {}) {
    this.cam = cam; this.colour = colour;
    // z0: expected cube depth (from calibration); the cube can't suddenly be 3x bigger
    this.o = { minPx: 30, lostScore: -1.6, silW: 0.6, z0: null, zSigma: 0.3, sizeW: 0.6, divW: 0.5, ...opts };
    this.pose = null; this.prev = null;
    this.layer = null; // { axis, layer, acc, t0, still }
    this.rand = opts.rand || Math.random;
  }

  // ---------- image access ----------
  _row(img, u, v) {
    const x = u | 0, y = v | 0;
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return -1;
    const o = (y * img.width + x) * 4, d = img.data;
    return this.colour.idx(d[o], d[o + 1], d[o + 2]);
  }

  _proj(R, t, p) {
    const x = R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + t[0];
    const y = R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + t[1];
    const z = R[6] * p[0] + R[7] * p[1] + R[8] * p[2] + t[2];
    return [this.cam.fx * x / z + this.cam.cx, this.cam.fy * y / z + this.cam.cy, z];
  }

  _layerRot(layer) {
    if (!layer || !layer.theta) return null;
    return axisAngle(AXV[layer.axis], layer.theta);
  }

  /** body facelet → world slot for a candidate pose (for decoder expectations) */
  _bodyToSlot(R) {
    if (!this.cam.Rwc) return null;
    const Rw = mul(transpose3(this.cam.Rwc), R);
    const sm = C.slotMap(snap(Rw).R);
    const inv = new Int8Array(54);
    for (let j = 0; j < 54; j++) inv[sm[j]] = j;
    return inv;
  }

  /** score of a pose; optionally return per-tile scores */
  score(img, R, t, layer, perTile = null) {
    const lut = this.colour.lut;
    const Lr = this._layerRot(layer);
    const ex = this._expect, b2s = ex ? this._bodyToSlot(R) : null;
    let total = 0, nTiles = 0, seen = 0;
    for (let i = 0; i < 54; i++) {
      const g = G[i];
      const moving = Lr && g.layer[layer.axis] === layer.layer;
      const n = moving ? rotApply(Lr, g.n) : g.n;
      const c = moving ? rotApply(Lr, g.c) : g.c;
      // facing test
      const nc = rotApply(R, n), pc = rotApply(R, c);
      const pcx = pc[0] + t[0], pcy = pc[1] + t[1], pcz = pc[2] + t[2];
      if (nc[0] * pcx + nc[1] * pcy + nc[2] * pcz > -0.2 * Math.hypot(pcx, pcy, pcz)) continue;
      const a1 = moving ? rotApply(Lr, g.a1) : g.a1, a2 = moving ? rotApply(Lr, g.a2) : g.a2;
      const acc = [0, 0, 0, 0, 0, 0];
      let cnt = 0, skin = 0;
      for (const [su, sv] of SCORE_S) {
        const p = [c[0] + a1[0] * su + a2[0] * sv, c[1] + a1[1] * su + a2[1] * sv, c[2] + a1[2] * su + a2[2] * sv];
        const q = this._proj(R, t, p);
        const r = this._row(this._img, q[0], q[1]);
        if (r < 0) continue;
        cnt++; skin += lut[r + SKIN];
        for (let k = 0; k < 6; k++) acc[k] += lut[r + k];
      }
      if (!cnt) continue;
      const sf = skin / cnt;
      let m = 0, am = 0; for (let k = 0; k < 6; k++) if (acc[k] > m) { m = acc[k]; am = k; }
      if (sf < 0.5) seen |= 1 << am;
      m /= cnt;
      let fit = Math.log(Math.max(0.03, m / (1 - sf + 1e-3)));
      if (ex && !moving) {
        const j = b2s[i];
        let e = 0; for (let k = 0; k < 6; k++) e += ex[j * 6 + k] * acc[k];
        e /= cnt;
        fit = 0.35 * fit + 0.65 * Math.log(Math.max(0.02, e / (1 - sf + 1e-3)));
      }
      const s = (1 - sf) * fit + sf * Math.log(0.4);
      total += s; nTiles++;
      if (perTile) perTile[i] = s;
    }
    if (nTiles < 3) return -1e9;
    // silhouette: no sticker colours just outside the hull
    const hull = convexHull(CORNERS8.map((p) => this._proj(R, t, p)));
    let sil = 0, ns = 0;
    const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length, cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
    const size = Math.sqrt(Math.abs(hull.reduce((s, p, k) => { const q = hull[(k + 1) % hull.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2);
    const off = size * 0.07;
    for (let k = 0; k < hull.length; k++) {
      const p = hull[k], q = hull[(k + 1) % hull.length];
      for (const f of [0.2, 0.5, 0.8]) {
        let x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f;
        const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1;
        x += (dx / l) * off; y += (dy / l) * off;
        const r = this._row(this._img, x, y);
        if (r < 0) continue;
        let st = 0; for (let c2 = 0; c2 < 6; c2++) st += lut[r + c2];
        sil += Math.log(1.02 - st); ns++;
      }
    }
    let colours = 0; for (let k = 0; k < 6; k++) colours += (seen >> k) & 1;
    let prior = colours <= 1 ? -this.o.divW : colours === 2 ? -this.o.divW * 0.3 : 0;
    if (this.o.z0) { const d = Math.log(t[2] / this.o.z0) / this.o.zSigma; prior -= this.o.sizeW * 0.5 * d * d; }
    return total / nTiles + this.o.silW * (ns ? sil / ns : 0) + prior;
  }

  // ---------- search ----------
  _refine(R, t, layer, levels = [[6, 0.25, 0.8], [3, 0.12, 0.4], [1.5, 0.06, 0.2], [0.7, 0.03, 0.1]], layerSearch = false) {
    let best = this.score(this._img, R, t, layer);
    for (const [rs, ts, zs] of levels) {
      let improved = true, guard = 0;
      while (improved && guard++ < 4) {
        improved = false;
        for (let k = 0; k < 6; k++) for (const sg of [-1, 1]) {
          let R2 = R, t2 = t;
          if (k < 3) R2 = mul(axisAngle(AXV[k], sg * rs), R);
          else { t2 = t.slice(); t2[k - 3] += sg * (k === 5 ? zs : ts) * (k === 5 ? 1 : t[2] / 20); }
          const s = this.score(this._img, R2, t2, layer);
          if (s > best) { best = s; R = R2; t = t2; improved = true; }
        }
        if (layerSearch && layer) for (const sg of [-1, 1]) {
          const L2 = { ...layer, theta: layer.theta + sg * rs * 2 };
          const s = this.score(this._img, R, t, L2);
          if (s > best) { best = s; layer = L2; improved = true; }
        }
      }
    }
    return { R, t, layer, score: best };
  }

  _acquire() {
    const img = this._img;
    const z = this.o.z0 || this.cam.fx * 4.2 / Math.min(img.width, img.height) * 3;
    const bestWin = findCubeWindow(img, this.colour, this.cam, z);
    if (!bestWin) return null;
    const t = [(bestWin.u - this.cam.cx) / this.cam.fx * z, (bestWin.v - this.cam.cy) / this.cam.fy * z, z];
    const cands = [];
    for (let k = 0; k < 600; k++) {
      const R = randomRotation(this.rand);
      cands.push({ R, t, s: this.score(img, R, t, null) });
    }
    cands.sort((a, b) => b.s - a.s);
    let best = null;
    for (const c of cands.slice(0, 6)) {
      const r = this._refine(c.R, c.t, null, [[10, 0.5, 1.5], [5, 0.25, 0.8], [2.5, 0.12, 0.4], [1.2, 0.06, 0.2], [0.6, 0.03, 0.1]]);
      if (!best || r.score > best.score) best = r;
    }
    return best;
  }

  /**
   * Process one frame (ImageData-like {width,height,data}); t in ms.
   * expect: optional Float32Array(54*6) — the decoder's expected colour per world slot.
   */
  process(img, t, expect = null) {
    this._img = img;
    this.reacquired = false;
    this._expect = expect;
    let res = null;
    if (this.pose) {
      // constant-velocity prediction
      let { R, t: tr } = this.pose;
      if (this.prev) {
        const dR = mul(R, [this.prev.R[0], this.prev.R[3], this.prev.R[6], this.prev.R[1], this.prev.R[4], this.prev.R[7], this.prev.R[2], this.prev.R[5], this.prev.R[8]]);
        // half the angular velocity (damped) to avoid overshoot
        const Rp = mul(slerpHalf(dR), R);
        const tp = tr.map((v, k) => v + 0.5 * (v - this.prev.t[k]));
        const a = this._refine(Rp, tp, this.layer, undefined, !!this.layer);
        const b = this._refine(R, tr, this.layer, undefined, !!this.layer);
        res = a.score > b.score ? a : b;
      } else res = this._refine(R, tr, this.layer, undefined, !!this.layer);
      if (res.score < this.o.lostScore) res = null;
      // drift check: a score well below the recent average → try a fresh global acquisition
      else if (this.ema !== undefined && res.score < this.ema - 0.25) {
        const acq = this._acquire();
        if (acq && acq.score > res.score + 0.05) { res = acq; this.layer = null; this.reacquired = true; }
      }
    }
    if (!res) {
      const acq = this._acquire();
      if (!acq || acq.score < this.o.lostScore) { this.pose = null; this.prev = null; this.layer = null; return { ok: false, t }; }
      res = acq;
      this.layer = null;
    }
    // layer detection when no layer is tracked
    const events = [];
    if (!res.layer) {
      const per = new Float64Array(54).fill(NaN);
      const base = this.score(img, res.R, res.t, null, per);
      let bestL = null;
      for (let axis = 0; axis < 3; axis++) for (const layer of [-1, 0, 1]) {
        let sum = 0, n = 0;
        for (let i = 0; i < 54; i++) if (G[i].layer[axis] === layer && !Number.isNaN(per[i])) { sum += per[i]; n++; }
        if (n < 2 || sum / n > Math.log(0.55)) continue;
        for (const th of [-75, -60, -45, -30, -15, 15, 30, 45, 60, 75]) {
          const L = { axis, layer, theta: th };
          const s = this.score(img, res.R, res.t, L);
          if (s > base + 0.15 && (!bestL || s > bestL.s)) bestL = { L, s };
        }
      }
      if (bestL) {
        const r2 = this._refine(res.R, res.t, bestL.L, [[2, 0.1, 0.3], [1, 0.05, 0.15]], true);
        if (r2.score > res.score) { res = r2; this.layer = { ...r2.layer, acc: r2.layer.theta, t0: t, still: 0 }; }
      }
    } else {
      // continue the tracked layer: unwrap its angle
      const th = res.layer.theta;
      this.layer = { ...this.layer, theta: th, acc: th };
      const wrapped = ((th % 90) + 135) % 90 - 45; // in [-45,45)
      if (Math.abs(wrapped) < 9) this.layer.still++; else this.layer.still = 0;
      if (this.layer.still >= 2) {
        const q = Math.round(this.layer.acc / 90);
        if (q) events.push({ axis: this.layer.axis, layer: this.layer.layer, q, t0: this.layer.t0, t1: t });
        // realign: the turned layer is a symmetric copy, so drop the layer and keep the pose
        this.layer = null;
        res = { ...res, layer: null };
      }
    }
    this.ema = this.ema === undefined ? res.score : 0.9 * this.ema + 0.1 * res.score;
    this.prev = this.pose;
    this.pose = { R: res.R, t: res.t };
    return { ok: true, t, reacquired: this.reacquired, R: res.R, tc: res.t, score: res.score, layer: this.layer && { ...this.layer }, events, reads: this._reads(img, res) };
  }

  _reads(img, res) {
    const out = new Array(54).fill(null);
    const Lr = this._layerRot(res.layer);
    for (let i = 0; i < 54; i++) {
      const g = G[i];
      if (res.layer && g.layer[res.layer.axis] === res.layer.layer && Math.abs(((res.layer.theta % 90) + 135) % 90 - 45) > 12) continue;
      const nc = rotApply(res.R, g.n), pc = rotApply(res.R, g.c);
      const P = [pc[0] + res.t[0], pc[1] + res.t[1], pc[2] + res.t[2]];
      const facing = -(nc[0] * P[0] + nc[1] * P[1] + nc[2] * P[2]) / Math.hypot(...P);
      if (facing < 0.2) continue;
      // projected area of the tile
      const q = [[-0.45, -0.45], [0.45, -0.45], [0.45, 0.45], [-0.45, 0.45]].map(([u, v]) =>
        this._proj(res.R, res.t, [g.c[0] + g.a1[0] * u + g.a2[0] * v, g.c[1] + g.a1[1] * u + g.a2[1] * v, g.c[2] + g.a1[2] * u + g.a2[2] * v]));
      let area = 0; for (let k = 0; k < 4; k++) { const a = q[k], b = q[(k + 1) % 4]; area += a[0] * b[1] - b[0] * a[1]; }
      area = Math.abs(area) / 2;
      if (area < this.o.minPx) continue;
      const labs = [];
      let total = 0;
      for (const [su, sv] of READ_S) {
        const p = this._proj(res.R, res.t, [g.c[0] + g.a1[0] * su + g.a2[0] * sv, g.c[1] + g.a1[1] * su + g.a2[1] * sv, g.c[2] + g.a1[2] * su + g.a2[2] * sv]);
        const x = p[0] | 0, y = p[1] | 0;
        if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
        total++;
        const o = (y * img.width + x) * 4;
        const r = this.colour.idx(img.data[o], img.data[o + 1], img.data[o + 2]);
        const lut = this.colour.lut;
        if (lut[r + SKIN] > 0.5 || lut[r + PLASTIC] > 0.5) continue;
        labs.push(srgbToLab(img.data[o], img.data[o + 1], img.data[o + 2]));
      }
      if (labs.length < 5) continue;
      const cl = this.colour.classifyMean(labs);
      if (!cl) continue;
      const w = (labs.length / READ_S.length) * Math.min(1, area / (3 * this.o.minPx)) * Math.min(1, facing * 2);
      out[i] = { p: cl.p, w };
    }
    return out;
  }
}

/**
 * Find the cube: the most multi-coloured window of the expected cube size (depth z, cube
 * units). A white shirt or a green desk is one colour; a scrambled cube is several.
 * Returns { u, v, size, s } in image pixels, or null. Shared by front-ends A and B.
 */
export function findCubeWindow(img, colour, cam, z, st = 4) {
  const lut = colour.lut;
  const W = Math.floor(img.width / st), H = Math.floor(img.height / st);
  const cls = new Int8Array(W * H).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = ((y * st) * img.width + x * st) * 4;
    const r = colour.idx(img.data[o], img.data[o + 1], img.data[o + 2]);
    let best = -1, bp = 0.55;
    for (let k = 0; k < 6; k++) if (lut[r + k] > bp) { bp = lut[r + k]; best = k; }
    cls[y * W + x] = best;
  }
  const win = Math.max(4, Math.round((cam.fx * 3.2 / z) / st));   // cube width in coarse px
  const I = Array.from({ length: 6 }, () => new Int32Array((W + 1) * (H + 1)));
  for (let k = 0; k < 6; k++) {
    const A = I[k];
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += cls[y * W + x] === k; A[(y + 1) * (W + 1) + x + 1] = A[y * (W + 1) + x + 1] + row; } }
  }
  const box = (A, x0, y0, x1, y1) => A[y1 * (W + 1) + x1] - A[y0 * (W + 1) + x1] - A[y1 * (W + 1) + x0] + A[y0 * (W + 1) + x0];
  let bestWin = null;
  const area = win * win;
  for (let y = 0; y + win <= H; y += 2) for (let x = 0; x + win <= W; x += 2) {
    let cols = 0, cover = 0;
    for (let k = 0; k < 6; k++) { const n = box(I[k], x, y, x + win, y + win); cover += n; if (n > area * 0.03) cols++; }
    const s2 = cols + cover / area;
    if (!bestWin || s2 > bestWin.s) bestWin = { s: s2, u: (x + win / 2) * st, v: (y + win / 2) * st, size: win * st };
  }
  return bestWin && bestWin.s >= 2.2 ? bestWin : null;
}

// half of a rotation (for damped constant-velocity prediction)
function slerpHalf(R) {
  const tr = R[0] + R[4] + R[8];
  const ang = Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2)));
  if (ang < 1e-6) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const s = 2 * Math.sin(ang);
  const ax = [(R[7] - R[5]) / s, (R[2] - R[6]) / s, (R[3] - R[1]) / s];
  return axisAngle(ax, (ang * 90) / Math.PI);
}

function transpose3(A) { return [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]]; }
