// Quick start: everything Live needs, from one second of holding the solved cube still (white on top, green toward you).
// It gives the camera's place, whether the camera app mirrors the picture, and the colours of the sides in view; the other
// colours keep their average look. Measured on the user's own clips (docs/camera-cube-scoreboard.md, log 17) this reads
// solves about as well as the whole Setup, because the network reads the colours by itself.
// DOM-free: camera.html feeds it frames, and so do the tests and the benchmark (cal=quick).

import * as C from '../cube/cube.js';
import { ORIENTATIONS, mul, transpose, angleBetween } from '../track/orient.js';
import { ColourModel, priorSamples } from '../track/colour.js';
import { Calibrator, bestOrientation, defaultFovY, expectedPose } from './calib.js';
import { CameraModel } from '../track/camera.js';

const SOLVED = C.solved(), SLOTMAPS = ORIENTATIONS.map((o) => C.slotMap(o.R));
const STILL = 9;           // degrees: the looks that count are this close to each other
const LOOKS = 10, MS = 450; // this many of them, over at least this long
const MIRROR_WAIT = 5000;  // two sides look the same mirrored: this long it asks for a third side, then goes on without

export class QuickStart {
  /** fe: a ready FrontEndB; w, h: the size of the pictures; state: the cube's state (solved, except in the benchmark); mirrorKnown: this camera
   *  was found before, so there is no waiting for a third side */
  constructor(fe, w, h, { state = SOLVED, mirrorKnown = false } = {}) {
    Object.assign(this, { fe, state, mirrorKnown, fovY: defaultFovY(w, h) });
    const e = expectedPose('other');
    this.cam = fe.cam = CameraModel.fromFov(w, h, this.fovY, e.Rwc, [0, 0, e.z0]);
    this.cal = new Calibrator(fe, this.cam); this.flipped = false; this.seen = 0; this.restart();
  }
  restart() { this.looks = []; this.held = null; this.samples = Array.from({ length: 6 }, () => []); this.t0 = null; }

  /** One picture → { share: 0–1 how far, say: '' | 'find' | 'still' | 'solved' | 'white' | 'third', done, flip } */
  async frame(img, t) {
    if (this.t0 === null) this.t0 = t;
    const r = await this.cal._process(img, t), share = () => Math.min(1, this.looks.length / LOOKS, this.looks.length ? (t - this.looks[0].t) / MS : 0);
    if (this.looks.length && t - this.looks[this.looks.length - 1].t > 500) this.looks = [];   // the last good look is too long ago
    if (!r.ok) return { share: share(), say: 'find' };
    const b = this.state === SOLVED ? r.best : bestOrientation(r.out.reads, this.state);
    const m = this.cal.mirrorResult().decision;
    if (m === 'mirrored' && !this.flipped) { this.flipped = true; this.cal.setFlipped(true); this.restart(); return { share: 0, say: '', flip: true }; }
    if (b.n < 6 || b.agree < 0.7) return { share: share(), say: b.n >= 8 && t - this.t0 > 2500 ? 'solved' : 'find' };
    this.seen++;
    const Rwc = mul(r.out.R, transpose(ORIENTATIONS[b.i].R)), last = this.looks[this.looks.length - 1];
    if (last && (last.i !== b.i || angleBetween(last.Rwc, Rwc) > STILL)) this.looks = [];   // it moved
    this.looks.push({ t, i: b.i, Rwc, agree: b.agree, z: Math.hypot(...r.out.tc), R: r.out.R, tc: r.out.tc, n: b.n });
    if (r.labs) { const sm = SLOTMAPS[b.i]; for (let j = 0; j < 54; j++) { const lab = r.labs[sm[j]]; if (lab) { const a = this.samples[this.state[j]]; a.push(lab); if (a.length > 1200) a.shift(); } } }
    const s = share(); if (s < 1) return { share: s, say: 'still' };
    this.cal.holdPose = this.looks; const p = this.cal.poseResult(null);
    if (!p.ok) return { share: 0.9, say: 'still' };
    if (p.problem) return { share: 0.9, say: 'white', upsideDown: p.Rwc[4] > 0.3 };
    if (m === 'undetermined' && !this.flipped && !this.mirrorKnown && t - this.t0 < MIRROR_WAIT) { this.held ||= p; return { share: 0.95, say: 'third' }; }   // (the place counts as it was before tilting)
    this.pose = this.held || p; return { share: 1, say: '', done: true };
  }

  /** the colours seen, with the average look for the ones that weren't */
  colour() { const prior = priorSamples(); return new ColourModel(prior.map((q, k) => (k < 6 && this.samples[k].length >= 25 ? this.samples[k] : q))); }
}

/** The colours of all six sides, learned while you scramble: a sticker counts when the network reads the colour that the
 *  tracked cube has there. The network needs these colours only for finding a lost cube, so nothing waits for them. */
export class ColourLearner {
  constructor() { this.samples = Array.from({ length: 6 }, () => []); this.n = 0; }
  /** labs: FrontEndB.lastLabs (by slot); obs: the tracker's observation; state: the tracked cube */
  push(labs, obs, state) {
    if (!labs || !obs.slot) return;
    for (const j of obs.vis) {
      const lab = labs[obs.slot[j]]; if (!lab || !(obs.w[j] > 0.25)) continue;
      let b = 0; for (let c = 1; c < 6; c++) if (obs.L[j * 6 + c] > obs.L[j * 6 + b]) b = c;
      if (b !== state[j]) continue;
      const a = this.samples[b]; if (a.length < 400) a.push(lab); else a[this.n++ % 400] = lab;
    }
  }
  ready() { return this.samples.every((a) => a.length >= 60); }
  model() { const prior = priorSamples(); return new ColourModel(prior.map((q, k) => (k < 6 ? this.samples[k] : q))); }
}

/** What to go on with when there is a saved setup too. The camera was nudged (or not at all): the place as measured now. The
 *  cube is held another way than the saved setup's white on top, green in front: the saved grip, corrected for the nudge.
 *  Anything else means the camera stands somewhere else now. → { Rwc, z0, moved } */
export function withSaved(saved, now) {
  if (angleBetween(saved.Rwc, now.Rwc) < 30) return { Rwc: now.Rwc, z0: now.z0, moved: false };
  for (const o of ORIENTATIONS) { const R = mul(now.Rwc, o.R); if (angleBetween(saved.Rwc, R) < 20) return { Rwc: R, z0: now.z0, moved: false }; }
  return { Rwc: now.Rwc, z0: now.z0, moved: true };
}
