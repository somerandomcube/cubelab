// What the camera sees, checked while you film: is the cube in the picture, close enough, bright enough, and how many
// stickers does Camera Cube read right? The Bluetooth cube says what every sticker is, so this needs no Setup, and the
// same looks give what Setup gives (where the camera is, your cube's colours) to store with the recordings.

import * as C from '../camera/cube/cube.js';
import { bestOrientation, defaultFovY } from '../camera/app/calib.js';
import { ORIENTATIONS, mul, transpose, angleBetween } from '../camera/track/orient.js';
import { ColourModel, priorSamples, colourModelToJSON } from '../camera/track/colour.js';

const SOLVED = C.solved(), MIRROR = SOLVED.map((c) => (c === 1 ? 4 : c === 4 ? 1 : c));
const SLOTMAPS = ORIENTATIONS.map((o) => C.slotMap(o.R));
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
/** the nearest rotation to a sum of rotations (Newton on the polar decomposition) */
function nearestRotation(M) {
  let R = M;
  for (let k = 0; k < 30; k++) {
    const [a, b, c, d, e, f, g, h, i] = R, D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    const invT = [(e * i - f * h) / D, (f * g - d * i) / D, (d * h - e * g) / D, (c * h - b * i) / D, (a * i - c * g) / D, (b * g - a * h) / D, (b * f - c * e) / D, (c * d - a * f) / D, (a * e - b * d) / D];
    R = R.map((v, j) => (v + invT[j]) / 2);
  }
  return R;
}

export class Look {
  /** statesAt(t): the states the cube may show in a picture of that moment (one when no turn was near). scrambling(t): is it held white up, green in front? */
  constructor({ statesAt, scrambling, onChange = () => {} }) {
    Object.assign(this, { statesAt, scrambling, onChange });
    this.ep = null; this.failed = null; this.busy = false; this.waiting = []; this.last = -Infinity; this.reset();
  }
  /** a new spot: what was learned about the old one no longer counts */
  reset() { this.seen = []; this.poses = []; this.samples = Array.from({ length: 6 }, () => []); this.mirror = 0; this.size = null; }

  async load(modelUrl) {
    if (this.w) return;
    this.w = new Worker(new URL('./lookworker.js', import.meta.url), { type: 'module' });
    this.w.onerror = (e) => { this.failed = e.message || 'did not load'; this.onChange(); };
    this.w.onmessage = ({ data }) => {
      if (data.type === 'ready') { this.ep = data.ep; this.onChange(); } else if (data.type === 'failed') { this.failed = data.message; this.onChange(); } else { this.busy = false; this.waiting.push(data); this._settle(); }
    };
    this.w.postMessage({ type: 'load', modelUrl });
  }
  /** may a picture be taken now? about 3 a second on a graphics card, 1 without */
  due(t) { return !!this.ep && !this.busy && t - this.last > (this.ep === 'webgpu' ? 330 : 1000); }
  /** the picture (a canvas) as it is now */
  push(canvas, t) {
    this.last = t; this.busy = true;
    const w = Math.min(960, canvas.width), h = Math.round((canvas.height * w) / canvas.width);
    if (!this.cv || this.cv.width !== w || this.cv.height !== h) { this.cv = new OffscreenCanvas(w, h); this.cx = this.cv.getContext('2d', { willReadFrequently: true }); }
    this.cx.drawImage(canvas, 0, 0, w, h); this.size = [w, h];
    const d = this.cx.getImageData(0, 0, w, h);
    this.w.postMessage({ type: 'frame', w, h, t, buf: d.data.buffer }, [d.data.buffer]);
  }

  /** turns arrive up to a tenth of a second late, so a picture is only judged once the cube's state then is certain */
  _settle() {
    const now = performance.now();
    while (this.waiting.length && now - this.waiting[0].t > 400) this._judge(this.waiting.shift());
    if (this.waiting.length) setTimeout(() => this._settle(), 120);
  }
  _judge(d) {
    const r = { t: d.t, found: d.found, luma: d.luma ?? null, framing: d.framing || null, agree: null, faces: 0, px: d.box ? d.box.size / 1.6 : 0, ms: d.ms };
    if (d.found) {
      const n = [0, 0, 0, 0, 0, 0]; d.reads.forEach((x, s) => { if (x) n[(s / 9) | 0]++; }); r.faces = n.filter((k) => k >= 3).length;
      let b = null, state = null; const states = this.statesAt(d.t), still = states.length === 1;
      for (const s of states) { const o = bestOrientation(d.reads, s); if (!b || o.agree > b.agree) { b = o; state = s; } }
      if (b && b.n >= 8) {
        if (still) r.agree = b.agree;
        if (still && C.isSolved(state) && r.faces >= 2) this.mirror += Math.sign(b.agree - bestOrientation(d.reads, MIRROR).agree);
        if (b.agree >= 0.7 && b.agree - b.second > 0.1) {
          const inv = new Int16Array(54).fill(-1); SLOTMAPS[b.i].forEach((s, j) => { inv[s] = j; });
          if (still && d.labs) d.labs.forEach((lab, s) => { if (lab && inv[s] >= 0) { const a = this.samples[state[inv[s]]]; a.push(lab); if (a.length > 1500) a.shift(); } });
          if (this.scrambling(d.t)) { this.poses.push({ Rwc: mul(d.R, transpose(ORIENTATIONS[b.i].R)), z: Math.hypot(...d.tc), agree: b.agree }); if (this.poses.length > 80) this.poses.shift(); }
        }
      }
    }
    this.seen.push(r); if (this.seen.length > 12) this.seen.shift();
    this.onChange(r);
  }

  /** the last few seconds in one line each: { found, framing, faces, luma, agree } or null before the first look */
  summary() {
    const s = this.seen.slice(-8), ok = s.filter((r) => r.found);
    if (!s.length) return null;
    const count = {}; for (const r of ok) count[r.framing] = (count[r.framing] || 0) + 1;
    const worst = ['edge', 'close', 'far'].find((k) => (count[k] || 0) >= 0.35 * ok.length && count[k]);
    const agree = this.seen.filter((r) => r.agree !== null).map((r) => r.agree);
    return { n: s.length, found: ok.length / s.length, framing: worst || 'ok', faces: median(ok.map((r) => r.faces)), luma: median(ok.map((r) => r.luma)), px: median(ok.map((r) => r.px)), agree: agree.length >= 2 ? median(agree) : null };
  }
  /** a camera app that mirrors the picture: seen on a solved cube, where red and orange then change places */
  mirrored() { return this.mirror <= -4; }

  /** What Setup would have found, from the looks at this spot: { pose, fovY, colour, looks } with nulls for what isn't sure yet */
  setup() {
    const out = { fovY: this.size ? defaultFovY(...this.size) : null, pose: null, colour: null, looks: { poses: this.poses.length, samples: this.samples.map((a) => a.length), ...this.summary() } };
    if (this.poses.length >= 5) {
      // the camera stands still and the cube is held the same way while you scramble: the pose most others are close to
      const P = this.poses, near = P.map((p) => P.filter((q) => angleBetween(p.Rwc, q.Rwc) < 25)), best = near.reduce((a, b) => (b.length > a.length ? b : a));
      if (best.length >= 4 && best.length >= 0.4 * P.length) {
        const sum = new Array(9).fill(0); for (const p of best) p.Rwc.forEach((v, k) => { sum[k] += v / best.length; });
        out.pose = { Rwc: nearestRotation(sum), z0: median(best.map((p) => p.z)), agree: median(best.map((p) => p.agree)), n: best.length, of: P.length };
      }
    }
    if (this.samples.filter((a) => a.length >= 20).length >= 4) {   // a colour hardly seen yet (the bottom one) keeps its average look
      const prior = priorSamples();
      out.colour = colourModelToJSON(new ColourModel(prior.map((q, k) => (k < 6 && this.samples[k].length >= 8 ? this.samples[k] : q))));
    }
    return out;
  }
}
