// Setup-wizard calibration from the solved cube itself (no printed sheet).
//
// Everything here is DOM-free, so dev/camera-wizard-test.html can drive it with rendered frames.
//
//   1. hold  — you hold the solved cube in scrambling orientation (white top, green toward you).
//              Front-end B's pose of the cube, plus the colours (which tell us how the cube's
//              body frame sits), gives the camera's rotation relative to you (Rwc) and distance.
//   2. mirror — the colour scheme is chiral: a mirrored picture of a solved cube looks like a
//              cube with red and orange swapped. Every frame is scored against both schemes; the
//              mirrored one wins only if the stream is mirrored. Two single-coloured faces look
//              the same mirrored, so frames showing only two faces give no evidence — the faces
//              sweep and, finally, the move check (R U R' U' seen as L' U' L U) settle it.
//   3. faces — you turn the cube slowly so the camera sees every face. The solved state says
//              which colour each visible slot is, so every read becomes a labelled colour
//              sample; the colour model is fitted to your cube under your light.
// Why no A4 sheet: the cube gives the same things (pose, chirality); a sheet is one more step.

import * as C from '../cube/cube.js';
import { ORIENTATIONS, mul, transpose, angleBetween } from '../track/orient.js';
import { ColourModel, priorSamples, COLOUR_NAMES, PLASTIC, SKIN } from '../track/colour.js';
import { acquire, newAcquireState } from './acquire.js';

const SOLVED = C.solved();
// what a mirrored picture of a solved cube looks like: red and orange swapped
const MIRROR_SOLVED = SOLVED.map((c) => (c === 1 ? 4 : c === 4 ? 1 : c));
const SLOTMAPS = ORIENTATIONS.map((o) => C.slotMap(o.R));
const INVMAPS = SLOTMAPS.map((sm) => { const inv = new Int16Array(54).fill(-1); sm.forEach((s, j) => { inv[s] = j; }); return inv; });

/** Camera rotation (world → camera, OpenCV axes) for a placement. World: x your right, y up,
 *  z toward you. az: 0 = behind you, 180 = facing you. el: degrees above the cube. */
export function placementRwc(az, el) {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  const eye = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
  const fwd = eye.map((v) => -v);
  const up = el > 80 ? [0, 0, -1] : [0, 1, 0];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const right = norm(cross(fwd, up));
  const down = cross(fwd, right);
  return [...right, ...down, ...fwd];
}
// Nothing to measure: the hold step measures where the camera really is. The placement only says
// which side of you the camera is on (so "green facing you" can be checked); "other" skips that.
export const PLACEMENTS = {
  shoulder: { label: 'over your right shoulder (recommended)', az: 12, el: 50 },
  front: { label: 'facing you', az: 180, el: 30 },
  top: { label: 'straight above', az: 180, el: 88 },
  other: { label: 'somewhere else — setup measures it', az: null, el: 40 },
};
/** A starting guess (40 cm away) for the placement; az = null for "somewhere else". */
export function expectedPose(placement) {
  const p = PLACEMENTS[placement] || PLACEMENTS.shoulder;
  return { Rwc: placementRwc(p.az ?? 180, p.el), z0: 40 / 1.87, el: p.el, az: p.az };
}
/** Which way the camera looks, along the table (degrees). */
const yawOf = (Rwc) => (Math.atan2(Rwc[6], -Rwc[8]) * 180) / Math.PI;
/** Vertical field of view guess for a phone/webcam stream (the sheet would have measured it). */
export const defaultFovY = (w, h) => (h > w ? 66 : w / h > 1.6 ? 44 : 52);

let USE_NET = true;
export const _useNet = (on) => { USE_NET = on; };   // (to measure the difference)

/** Best of the 24 orientations of a solved cube for front-end B's reads (body slots).
 *  scheme: SOLVED (default) or the mirrored scheme. */
export function bestOrientation(reads, scheme = SOLVED) {
  const am = new Int8Array(54).fill(-1);
  let n = 0;
  for (let s = 0; s < 54; s++) {
    const r = reads[s];
    if (!r) continue;
    // the network's own colour where it has one, as the tracker does (observer.js 'auto'): r.p is a guess from
    // average sticker colours until Setup has seen this cube, and on a phone's picture often a bad one
    const p = USE_NET && r.pNet ? r.pNet : r.p;
    let b = 0; for (let c = 1; c < 6; c++) if (p[c] > p[b]) b = c;
    am[s] = b; n++;
  }
  let best = -1, ba = -1, second = 0;
  for (let i = 0; i < 24; i++) {
    const sm = SLOTMAPS[i];
    let ok = 0;
    for (let j = 0; j < 54; j++) { const c = am[sm[j]]; if (c >= 0 && c === scheme[j]) ok++; }
    const a = n ? ok / n : 0;
    if (a > ba) { second = ba; ba = a; best = i; } else if (a > second) second = a;
  }
  return { i: best, G: ORIENTATIONS[best], agree: ba, second: Math.max(0, second), n };
}

/** Mirror image of an alg (left ↔ right): R → L', U → U', r → l' … (what a mirrored stream shows). */
export function mirrorAlg(alg) {
  const swap = { R: 'L', L: 'R', r: 'l', l: 'r' };
  return C.parseAlg(alg).map((m) => C.formatMove(swap[m.face] || m.face, m.face === 'M' || m.face === 'x' ? m.amount : -m.amount)).join(' ');
}

/** Nearest rotation to a sum of rotations (polar decomposition by iteration). */
function orthonormalize(M) {
  let R = M.slice();
  for (let k = 0; k < 30; k++) {
    const T = transpose(R);
    // inverse transpose of R
    const d = R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6]);
    const inv = [
      (R[4] * R[8] - R[5] * R[7]) / d, (R[2] * R[7] - R[1] * R[8]) / d, (R[1] * R[5] - R[2] * R[4]) / d,
      (R[5] * R[6] - R[3] * R[8]) / d, (R[0] * R[8] - R[2] * R[6]) / d, (R[2] * R[3] - R[0] * R[5]) / d,
      (R[3] * R[7] - R[4] * R[6]) / d, (R[1] * R[6] - R[0] * R[7]) / d, (R[0] * R[4] - R[1] * R[3]) / d,
    ];
    const invT = transpose(inv);
    R = R.map((v, i) => (v + invT[i]) / 2);
    void T;
  }
  return R;
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

export class Calibrator {
  /** fe: an initialised FrontEndB; cam: CameraModel at the analysis resolution (Rwc/z0 = guesses). */
  constructor(fe, cam) {
    this.fe = fe; this.cam = cam;
    this.prior = priorSamples();
    this.colour = new ColourModel(this.prior);
    fe.colour = this.colour;
    this.flipped = false;
    this.holdPose = []; this.chir = [];
    this.samples = []; this.faceFrames = 0;
    this.acq = newAcquireState();
  }

  /** The capture now flips (or stops flipping) frames: evidence and pose so far are void. */
  setFlipped(f) { this.flipped = f; this.chir = []; this.holdPose = []; this.resetTracking(); }

  _chirality(reads) {
    const p = bestOrientation(reads), m = bestOrientation(reads, MIRROR_SOLVED);
    if (p.n >= 8) this.chir.push(m.agree - p.agree);
    return { p, m };
  }

  /** Reset tracking (e.g. when switching between raw and flipped frames). */
  resetTracking() { const fe = this.fe; fe.box = null; fe.prevPose = null; fe.moving = null; fe.idle = 0; }

  async _process(img, t) {
    const fe = this.fe;
    if (!fe.box || fe.idle > 2) await acquire(fe, img, this.cam, this.acq, t);
    if (!fe.box) return { ok: false };
    const out = await fe.process(img, t);
    if (!out.ok) return { ok: false };
    this.acq.gotOk = true; this.acq.lastBox = { ...fe.box }; this.acq.lastOkT = t;
    const { p, m } = this._chirality(out.reads);
    return { ok: true, out, best: p, mbest: m, labs: fe.lastLabs ? fe.lastLabs.slice() : null };
  }

  /** Step 1: one frame of the hold (pose + chirality evidence). */
  async hold(img, t) {
    const r = await this._process(img, t);
    if (!r.ok || r.best.n < 6) return { ok: false };
    const rec = { agree: r.best.agree, n: r.best.n, i: r.best.i, R: r.out.R, tc: r.out.tc };
    this.holdPose.push(rec);
    return { ok: true, ...rec, mirrorAgree: r.mbest.agree };
  }

  /** Is the stream (as currently delivered) mirrored? From every frame so far that showed
   *  enough of the cube: frames where the mirrored scheme fits clearly better vs clearly worse. */
  mirrorResult() {
    const mirrorWins = this.chir.filter((d) => d > 0.1).length, properWins = this.chir.filter((d) => d < -0.1).length;
    const decision = mirrorWins >= 5 && mirrorWins > 3 * properWins ? 'mirrored'
      : properWins >= 5 && properWins > 3 * mirrorWins ? 'normal' : 'undetermined';
    return { decision, mirrorWins, properWins, frames: this.chir.length, flipped: this.flipped };
  }

  /** Camera pose from the hold frames, plus two checks that the cube was held white top, green
   *  toward you: white must appear on top in the picture (any placement), and for the three named
   *  placements the camera must look the way that placement implies (within 60° along the table). */
  poseResult(expected = null) {
    const good = this.holdPose.filter((h) => h.agree >= 0.7);
    if (good.length < 5) return { ok: false, reason: 'cube not recognised clearly enough', frames: good.length };
    // modal orientation (the body frame B snapped to), then Rwc = R · Gᵀ per frame
    const count = new Map(); for (const h of good) count.set(h.i, (count.get(h.i) || 0) + 1);
    const modal = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const use = good.filter((h) => h.i === modal);
    const sum = new Array(9).fill(0);
    for (const h of use) { const Rwc = mul(h.R, transpose(ORIENTATIONS[h.i].R)); for (let k = 0; k < 9; k++) sum[k] += Rwc[k]; }
    const Rwc = orthonormalize(sum.map((v) => v / use.length));
    const z0 = median(use.map((h) => Math.hypot(...h.tc)));
    // camera elevation above the cube: world up expressed in camera coords → angle to the view axis
    const up = [Rwc[1], Rwc[4], Rwc[7]];             // world +y in camera coords (column 2)
    const el = (Math.asin(Math.max(-1, Math.min(1, -up[2]))) * 180) / Math.PI;
    // white on top: "up" must point up in the picture (or at the camera, for a camera above)
    const whiteUp = up[1] < -0.2 || up[2] < -0.7;
    let yawOff = null;
    const flat = (R) => Math.hypot(R[6], R[8]) > 0.3;   // camera not looking straight down
    if (expected && expected.az !== null && expected.az !== undefined && expected.Rwc && flat(Rwc) && flat(expected.Rwc)) {
      yawOff = Math.abs(((yawOf(Rwc) - yawOf(expected.Rwc) + 540) % 360) - 180);
    }
    const problem = !whiteUp ? 'white-not-up' : yawOff !== null && yawOff > 60 ? 'green-not-facing' : null;
    return { ok: true, Rwc, z0, distCm: z0 * 1.87, elevationDeg: el, yawOff, frames: use.length,
      agree: median(use.map((h) => h.agree)), heldRight: !problem, problem,
      angleToExpected: expected && expected.Rwc ? angleBetween(Rwc, expected.Rwc) : null };
  }

  /** Step 3: one frame of the faces sweep. Returns per-colour coverage so far. */
  async faces(img, t) {
    const r = await this._process(img, t);
    if (r.ok && r.best.n >= 6 && r.labs) {
      // label each read under both schemes; fit() uses whichever the evidence picks
      const f = this.faceFrames++;
      const invP = r.best.agree >= 0.6 ? INVMAPS[r.best.i] : null, invM = r.mbest.agree >= 0.6 ? INVMAPS[r.mbest.i] : null;
      for (let s = 0; s < 54; s++) {
        const lab = r.labs[s];
        if (!lab) continue;
        const jp = invP ? invP[s] : -1, jm = invM ? invM[s] : -1;
        this.samples.push({ lab, cP: jp >= 0 ? SOLVED[jp] : -1, cM: jm >= 0 ? MIRROR_SOLVED[jm] : -1, f });
      }
    }
    this._useMirror = this.mirrorResult().decision === 'mirrored';
    return { ok: r.ok, agree: r.ok ? r.best.agree : 0, coverage: this.coverage() };
  }
  _label(smp) { return this._useMirror ? smp.cM : smp.cP; }
  coverage() {
    const n = [0, 0, 0, 0, 0, 0];
    for (const s of this.samples) { const c = this._label(s); if (c >= 0) n[c]++; }
    return n;
  }

  /** Fit the colour model; quality measured on held-out frames (odd frames test, even frames fit). */
  fit() {
    const mirror = this.mirrorResult();
    this._useMirror = mirror.decision === 'mirrored';
    const lab = this.samples.map((s) => ({ lab: s.lab, c: this._label(s), f: s.f })).filter((s) => s.c >= 0);
    const byClass = (filter) => {
      const g = Array.from({ length: 8 }, () => []);
      for (const s of lab) if (filter(s)) g[s.c].push(s.lab);
      g[PLASTIC] = this.prior[PLASTIC];
      g[SKIN] = this.fe.handLabs && this.fe.handLabs.length >= 50 ? this.fe.handLabs.slice(0, 2000) : this.prior[SKIN];
      return g.map((x, k) => (x.length >= 5 ? x : this.prior[k]));
    };
    const trainM = new ColourModel(byClass((s) => s.f % 2 === 0));
    const per = COLOUR_NAMES.map((name) => ({ name, n: 0, ok: 0 }));
    for (const s of lab) {
      if (s.f % 2 === 0) continue;
      const cl = trainM.classifyMean([s.lab]);
      let b = 0; for (let c = 1; c < 6; c++) if (cl.p[c] > cl.p[b]) b = c;
      per[s.c].n++; if (b === s.c) per[s.c].ok++;
    }
    const model = new ColourModel(byClass(() => true));
    // separation of the colours a camera confuses most, in standard deviations
    const sep = (a, b) => {
      const A = model.g[a], B = model.g[b];
      if (!A || !B) return null;
      const d = [0, 1, 2].map((k) => A.mean[k] - B.mean[k]);
      const S = A.cov.map((v, k) => v + B.cov[k]);
      const det = S[0] * (S[4] * S[8] - S[5] * S[7]) - S[1] * (S[3] * S[8] - S[5] * S[6]) + S[2] * (S[3] * S[7] - S[4] * S[6]);
      const inv = [
        (S[4] * S[8] - S[5] * S[7]) / det, (S[2] * S[7] - S[1] * S[8]) / det, (S[1] * S[5] - S[2] * S[4]) / det,
        (S[5] * S[6] - S[3] * S[8]) / det, (S[0] * S[8] - S[2] * S[6]) / det, (S[2] * S[3] - S[0] * S[5]) / det,
        (S[3] * S[7] - S[4] * S[6]) / det, (S[1] * S[6] - S[0] * S[7]) / det, (S[0] * S[4] - S[1] * S[3]) / det,
      ];
      let q = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) q += d[i] * inv[i * 3 + j] * d[j];
      return Math.sqrt(q);
    };
    const tot = per.reduce((s, p) => s + p.n, 0), ok = per.reduce((s, p) => s + p.ok, 0);
    const white = model.g[0];
    return {
      model,
      accuracy: tot ? ok / tot : null,
      perColour: per.map((p, k) => ({ ...p, accuracy: p.n ? p.ok / p.n : null, mean: model.g[k] ? model.g[k].mean : null })),
      separation: { redOrange: sep(1, 4), whiteYellow: sep(0, 3), greenBlue: sep(2, 5) },
      whiteL: white ? white.mean[0] : null,
      samples: lab.length, frames: this.faceFrames,
      // a mirrored stream found during the sweep: flip the capture and redo the hold (pose)
      mirror, needsFlip: mirror.decision === 'mirrored',
    };
  }
}
