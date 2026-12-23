// Colour model: per-class Gaussians in CIELAB, baked into an RGB lookup table so per-pixel
// classification is one array read. Classes 0..5 = the six sticker colours (indexed like the
// cube engine: 0=U colour … 5=B colour), 6 = cube plastic (dark), 7 = skin. Everything else
// falls into a flat "other" density.

export const NCLS = 8;
export const PLASTIC = 6, SKIN = 7;

export function srgbToLab(r, g, b) { // 0..255
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = lin(r), G = lin(g), B = lin(b);
  let x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  let y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  let z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function gaussFit(samples) { // samples: array of [L,a,b]
  const n = samples.length;
  const m = [0, 0, 0];
  for (const s of samples) for (let k = 0; k < 3; k++) m[k] += s[k] / n;
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const s of samples) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i * 3 + j] += (s[i] - m[i]) * (s[j] - m[j]) / n;
  // regularise: lighting varies across a face; never trust a tiny spread
  const floor = [9, 6, 6];
  for (let k = 0; k < 3; k++) S[k * 4] += floor[k];
  return { mean: m, cov: S, inv: inv3(S), logdet: Math.log(det3(S)) };
}
const det3 = (A) => A[0] * (A[4] * A[8] - A[5] * A[7]) - A[1] * (A[3] * A[8] - A[5] * A[6]) + A[2] * (A[3] * A[7] - A[4] * A[6]);
function inv3(A) {
  const d = det3(A);
  return [
    (A[4] * A[8] - A[5] * A[7]) / d, (A[2] * A[7] - A[1] * A[8]) / d, (A[1] * A[5] - A[2] * A[4]) / d,
    (A[5] * A[6] - A[3] * A[8]) / d, (A[0] * A[8] - A[2] * A[6]) / d, (A[2] * A[3] - A[0] * A[5]) / d,
    (A[3] * A[7] - A[4] * A[6]) / d, (A[1] * A[6] - A[0] * A[7]) / d, (A[0] * A[4] - A[1] * A[3]) / d,
  ];
}

export class ColourModel {
  /** classSamples: array of NCLS arrays of [L,a,b] (missing classes allowed for 6/7) */
  constructor(classSamples, { otherLogDensity = -14, lutBits = 5 } = {}) {
    this.g = classSamples.map((s) => (s && s.length >= 3 ? gaussFit(s) : null));
    this.other = otherLogDensity;
    this.bits = lutBits;
    this._buildLut();
  }

  /** log-likelihoods per class for a Lab colour (NaN-free, −Infinity for missing classes) */
  logLik(lab) {
    const out = new Float64Array(NCLS + 1);
    for (let c = 0; c < NCLS; c++) {
      const g = this.g[c];
      if (!g) { out[c] = -Infinity; continue; }
      const d = [lab[0] - g.mean[0], lab[1] - g.mean[1], lab[2] - g.mean[2]];
      let q = 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) q += d[i] * g.inv[i * 3 + j] * d[j];
      out[c] = -0.5 * q - 0.5 * g.logdet - 2.757; // 3/2·log(2π)
    }
    out[NCLS] = this.other;
    return out;
  }

  /** posterior over NCLS+1 classes (last = other) */
  posterior(lab) {
    const ll = this.logLik(lab);
    let mx = -Infinity; for (const v of ll) mx = Math.max(mx, v);
    let s = 0; const p = new Float64Array(ll.length);
    for (let k = 0; k < ll.length; k++) { p[k] = Math.exp(ll[k] - mx); s += p[k]; }
    for (let k = 0; k < ll.length; k++) p[k] /= s;
    return p;
  }

  _buildLut() {
    const n = 1 << this.bits, step = 256 / n;
    this.lut = new Float32Array(n * n * n * (NCLS + 1));
    let o = 0;
    for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) {
      const p = this.posterior(srgbToLab((r + 0.5) * step, (g + 0.5) * step, (b + 0.5) * step));
      for (let k = 0; k <= NCLS; k++) this.lut[o++] = p[k];
    }
    this.shift = 8 - this.bits;
  }

  /** index into lut for an RGB pixel (multiply by NCLS+1 to get the row) */
  idx(r, g, b) {
    const s = this.shift, n = this.bits;
    return (((r >> s) << (2 * n)) | ((g >> s) << n) | (b >> s)) * (NCLS + 1);
  }

  /**
   * Sticker-colour probabilities (6) for a set of pixels: averages the Lab, then classifies
   * with the Gaussians (more robust than averaging per-pixel posteriors at tile edges).
   */
  classifyMean(labs) {
    if (!labs.length) return null;
    const m = [0, 0, 0];
    for (const l of labs) for (let k = 0; k < 3; k++) m[k] += l[k] / labs.length;
    const ll = this.logLik(m);
    const sub = Array.from(ll.slice(0, 6));
    let mx = Math.max(...sub);
    const p = sub.map((v) => Math.exp(v - mx));
    const s = p.reduce((a, b) => a + b, 0);
    return { p: p.map((v) => v / s), lab: m, sticker: Math.max(...sub) > Math.max(ll[PLASTIC], ll[SKIN], this.other) };
  }
}

// ---- prior + persistence (used by the setup wizard, js/camera/app/) ----

// Standard scheme, sRGB 0..1 (same values as synth/render.js DEFAULT_PALETTE).
export const STANDARD_SCHEME = [
  [0.93, 0.93, 0.92], [0.80, 0.06, 0.10], [0.05, 0.70, 0.30], [0.99, 0.86, 0.05], [1.00, 0.45, 0.04], [0.04, 0.32, 0.86],
];
export const COLOUR_NAMES = ['white', 'red', 'green', 'yellow', 'orange', 'blue'];

/** Wide generic samples per class (standard scheme, dark plastic, skin) — enough to find and
 *  segment a cube before calibration. */
export function priorSamples() {
  const prior = Array.from({ length: NCLS }, () => []);
  STANDARD_SCHEME.forEach((c, k) => {
    const [r, g, b] = c.map((v) => Math.round(v * 255));
    for (let i = 0; i < 40; i++) prior[k].push(srgbToLab(r + (i % 7 - 3) * 9, g + (i % 5 - 2) * 9, b + (i % 3 - 1) * 9));
  });
  for (let i = 0; i < 40; i++) prior[PLASTIC].push(srgbToLab(20 + i % 9, 20 + i % 7, 22 + i % 5));
  for (let i = 0; i < 40; i++) prior[SKIN].push(srgbToLab(190 + i % 30 - 15, 140 + i % 20 - 10, 115 + i % 16 - 8));
  return prior;
}

/** Gaussian parameters only (for localStorage). */
export function colourModelToJSON(m) {
  return { v: 1, other: m.other, bits: m.bits, g: m.g.map((g) => (g ? { mean: g.mean, cov: g.cov } : null)) };
}
export function colourModelFromJSON(j) {
  const m = Object.create(ColourModel.prototype);
  m.g = j.g.map((g) => (g ? { mean: g.mean, cov: g.cov, inv: inv3(g.cov), logdet: Math.log(det3(g.cov)) } : null));
  m.other = j.other; m.bits = j.bits;
  m._buildLut();
  return m;
}
