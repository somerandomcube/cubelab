// Colour adaptation while tracking: re-centre each sticker colour on how its centre sticker looks
// right now.
//
// Why: the setup calibrates the six colours once, but a phone camera keeps changing its white
// balance and exposure with whatever fills the picture (and setup shows the faces one by one,
// each under a different white balance). On the user's own clips, white drifted from greenish to
// pinkish (a* −15 → +12), red darkened from L 48 to L 28 and yellow moved next to orange: with the
// fixed calibration only ~70% of stickers read right.
//
// Centres never move relative to each other, so the tracked state always knows each visible
// centre's colour. Each frame, for every colour whose centre is visible, the shift between its
// centre's mean Lab now and the calibrated mean is smoothed over frames (EMA), and that colour's
// Gaussian is moved by HALF of it (the centre has a logo and its own lighting; half the shift
// was best). Colours whose centre hasn't been seen use the mean shift of those that have.
// Measured on 15 of the user's clips against their forced alignment (tools/camera/colour_adapt.py):
// 70% → 87% of stickers read right.

import { alphaFor } from './timebase.js';

export const CENTRE_SLOTS = [4, 13, 22, 31, 40, 49];

export class ColourAdapter {
  /** model: the calibrated ColourModel (Gaussians in Lab, classes 0..5 = sticker colours) */
  /** alpha: smoothing per frame at refDt ms (0.5 at the ~25 fps of the user's clips it was measured on),
   *  converted to the real frame interval; lWeight < 1 makes lightness count less than chroma (a*b*),
   *  so a brightness change (shadow, glare, exposure) moves a colour less than a hue change */
  constructor(model, { k = 0.45, alpha = 0.5, refDt = 40, minPix = 8, guardNats = 8, lWeight = 1 } = {}) {
    this.model = model; this.k = k; this.alpha = alpha; this.refDt = refDt; this.minPix = minPix; this.guardNats = guardNats; this.lWeight = lWeight;
    this.reset();
  }

  reset() { this.shift = new Array(6).fill(null); }

  /**
   * reads: front-end reads by body slot ({ lab, n } each, or null); slot[j] = body slot shown at
   * world slot j; centreColour[f] = the tracked colour of the centre at world face f.
   */
  update(reads, slot, centreColour, dt = this.refDt) {
    const shifts = this.shifts();
    const alpha = alphaFor(this.alpha, dt, this.refDt);
    for (let f = 0; f < 6; f++) {
      const r = reads[slot[CENTRE_SLOTS[f]]], c = centreColour[f];
      if (!r || !r.lab || (r.n ?? 0) < this.minPix || c == null) continue;
      const g = this.model.g[c];
      if (!g) continue;
      // Learn only from a centre that still plausibly IS the colour the tracked state says. Right
      // after a slice or wide move (r, M, …) the centres have moved but the decoder may take a few
      // frames to agree — learning then taught "green looks white" and wrecked the rest of a
      // rendered test solve's last layer.
      const ll = this._logLik(r.lab, shifts);
      if (ll[c] < Math.max(...ll) - this.guardNats) continue;
      const d = [0, 1, 2].map((a) => (r.lab[a] - g.mean[a]) * this.k);
      const s = this.shift[c];
      this.shift[c] = s ? s.map((v, a) => (1 - alpha) * v + alpha * d[a]) : d;
    }
  }

  /** current shift per colour (unseen colours: the mean of the seen ones; none seen: zero) */
  shifts() {
    const seen = this.shift.filter(Boolean);
    const mean = seen.length ? [0, 1, 2].map((a) => seen.reduce((t, v) => t + v[a], 0) / seen.length) : [0, 0, 0];
    return this.shift.map((s) => s || mean);
  }

  _logLik(lab, shifts) {
    const ll = new Float64Array(6);
    for (let c = 0; c < 6; c++) {
      const g = this.model.g[c];
      if (!g) { ll[c] = -Infinity; continue; }
      const d = [(lab[0] - g.mean[0] - shifts[c][0]) * this.lWeight, lab[1] - g.mean[1] - shifts[c][1], lab[2] - g.mean[2] - shifts[c][2]];
      let q = 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) q += d[i] * g.inv[i * 3 + j] * d[j];
      ll[c] = -0.5 * q - 0.5 * g.logdet;
    }
    return ll;
  }

  /** colour probabilities (6) for a mean Lab under the adapted Gaussians */
  classify(lab, shifts = this.shifts()) {
    const ll = this._logLik(lab, shifts);
    const mx = Math.max(...ll);
    const p = Array.from(ll, (v) => Math.exp(v - mx));
    const s = p.reduce((a, b) => a + b, 0);
    return p.map((v) => v / s);
  }
}
