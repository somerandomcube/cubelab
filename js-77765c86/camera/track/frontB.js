// Front-end B — learned per-pixel slot segmentation (trained only on synthetic renders,
// tools/camera/train_b.py) + PnP from slot centroids.
//
// Per frame: crop a box around the cube (tracked from the previous frame), run the net
// (ONNX Runtime Web, WebGPU → WASM fallback), get for every pixel P(background | hand |
// plastic | sticker slot 0..53 in a camera-snapped frame) and P(moving layer). Slot centroids
// give 2D↔3D correspondences → continuous pose (Levenberg–Marquardt). Colours are read from
// the full-resolution pixels of each slot with the calibrated colour model. The output has the
// same shape as FrontEndA's, so track/observer.js and the decoder are shared.

import * as C from '../cube/cube.js';
import { axisAngle, mul } from './orient.js';
import { srgbToLab } from './colour.js';
import { emaAlpha } from './timebase.js';

// Blur + motion gate. Measured on the user's 10 aligned clips (17,842 reads, tools/camera/stress_quality.py):
// wrong reads by sticker sharpness (relative to the camera's sharp stickers) < 0.2: 59%, 0.2–0.35: 26%,
// 0.35–0.5: 14%, 0.5–0.65: 6%, above: 3–4%; by frame motion (per 40 ms) < 0.8: 1–2%, 0.8–1.2: 7%,
// ≥ 1.2: 14%. A read's weight ramps from ×floor at lo to ×1 at hi, none below drop; a frame's reads
// from ×1 at motionLo down to ×motionFloor at motionHi.
// OFF by default: weighting reads this way did not pay in the stress benchmark — on, Cubed Core with a
// turned camera dropped to 3/6 exact live (off 5/6) and the combined condition to 0.32 move accuracy
// (off 0.56); the user's dim clips lost a clip. The decoder's adaptive evidence weight already
// discounts runs of bad reads. Kept as an option ({ blurGate: { ...BLUR_GATE, on: true } }).
export const BLUR_GATE = { on: false, lo: 0.3, hi: 0.7, floor: 0.3, drop: 0.2, motionLo: 0.8, motionHi: 2.0, motionFloor: 0.35 };

const ORT_VER = '1.20.1';
const ORT_BASE = new URL('../../../vendor/onnxruntime/', import.meta.url).href;   // 1.20.1, ours to serve
const IN = 192, OUT = 96, NCLS = 57;

let ortPromise = null;
async function loadOrt(prefer) {
  if (!ortPromise) {
    ortPromise = (async () => {
      const useGpu = prefer !== 'wasm' && 'gpu' in navigator && (await navigator.gpu.requestAdapter().catch(() => null));
      const ort = await import(ORT_BASE + (useGpu ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs'));
      ort.env.wasm.wasmPaths = ORT_BASE; ort.env.logLevel = 'error';
      return { ort, ep: useGpu ? 'webgpu' : 'wasm' };
    })();
  }
  return ortPromise;
}

/** The network on its own thread (networker.js), with the one call of an ort session that is used here; null if that isn't possible. */
async function threadSession(modelUrl) {
  let w; try { w = new Worker(new URL('./networker.js', import.meta.url), { type: 'module' }); } catch { return null; }
  const waiting = new Map(); let id = 0, up, down; const ready = new Promise((a, b) => { up = a; down = b; });
  const broken = (e) => { down(e); for (const x of waiting.values()) x.no(e); waiting.clear(); };
  w.onerror = (e) => broken(new Error(e.message || 'the network thread stopped'));
  w.onmessage = ({ data: m }) => {
    if (m.op === 'ready') up(m.threads); else if (m.id === undefined || m.id === null) broken(new Error(m.error));
    else { const x = waiting.get(m.id); waiting.delete(m.id); if (!x) return; if (m.op === 'out') x.ok(Object.fromEntries(Object.entries(m.out).map(([k, data]) => [k, { data }]))); else x.no(new Error(m.error)); }
  };
  w.postMessage({ op: 'init', modelUrl });
  let threads; try { threads = await ready; } catch (e) { console.warn('network thread', e); w.terminate(); return null; }
  return { thread: true, threads, run: ({ image }) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); w.postMessage({ op: 'run', id, input: image.data, dims: image.dims }); }) };
}

// body = camera-snapped frame in cube-engine axes (x right, y up, z toward the camera);
// OpenCV camera axes are (x right, y down, z away) → F = diag(1,-1,-1)
const F = [1, 0, 0, 0, -1, 0, 0, 0, -1];
const SLOT_P = Array.from({ length: 54 }, (_, s) => {
  const p = C.POS[s].map((v) => v / 2);
  const a = [0, 1, 2].find((k) => C.NORMAL[s][k]);
  p[a] -= C.NORMAL[s][a] * 0.0125;
  return p;
});

// The network names slots in a CAMERA-SNAPPED frame (which face counts as "front" from the camera).
// Seen corner-on (two faces equally visible, e.g. a camera at cube height looking at the edge between
// F and R) that choice is a coin toss, and the network can split it across the cube: half the
// stickers named as if F faced the camera, half as if R did. ALT[k][s] = slot s under the frame
// turned 90° about a camera axis (k = 1..6; k = 0 = as named), for repairing such splits.
const ALT = (() => {
  const rots = [(p) => p, (p) => [p[0], -p[2], p[1]], (p) => [p[0], p[2], -p[1]], (p) => [p[2], p[1], -p[0]], (p) => [-p[2], p[1], p[0]],
    (p) => [-p[1], p[0], p[2]], (p) => [p[1], -p[0], p[2]]];
  return rots.map((r) => Int16Array.from({ length: 54 }, (_, s) => C.indexOfPos(r(C.POS[s]))));
})();

function solve6(A, b) { // Gaussian elimination, A 6x6 (row-major), b 6
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < 6; c++) {
    let p = c; for (let r = c + 1; r < 6; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) return null;
    for (let r = 0; r < 6; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 7; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((row, i) => row[6] / row[i]);
}

export class FrontEndB {
  constructor(cam, colour, opts = {}) {
    this.cam = cam; this.colour = colour;
    // boxScale: crop = cube bbox × boxScale (training crops have the cube filling 30–75%)
    this.o = { modelUrl: new URL('../../../models/camera/b_seg_fast.onnx', import.meta.url).href, minPix: 6, ep: 'auto', boxScale: 1.6, ...opts };
    this.box = null;      // { cx, cy, size } in image pixels
    this.prevPose = null;
    this.moving = null;   // { layer: [axis, l], frames, t0 }
    this.idle = 0;
    this.handLabs = [];
    this.lastLabs = null;
    // Per-channel gains on the network input (exposure + white balance from the tracked white
    // stickers, set by the tracker through setInputGain); 1 = the camera's picture as it is.
    this.inGain = [1, 1, 1];
    // Sharpness reference: a running high quantile of the stickers' sharpness on this camera, so the
    // blur gate is relative to what this camera's sharp frames look like (time-based, track/timebase.js).
    this.sharpRef = null; this.sharpT = null;
    this.prevLuma = null; this.prevCrop = null; this.prevT = null;
    this.luma = new Float32Array(IN * IN);
    this.lap2 = new Float32Array(IN * IN); this.grad2 = new Float32Array(IN * IN);
  }

  /** Gains for the network input (sRGB multipliers per channel, clamped); [1,1,1] resets. */
  setInputGain(g) { this.inGain = g.map((v) => Math.min(3, Math.max(0.4, v))); }

  async init() {
    const { ort, ep } = await loadOrt(this.o.ep);
    this.ort = ort; this.ep = ep;
    // without a graphics card the network has a thread of its own (not from inside another worker, which already is one)
    this.session = (ep === 'wasm' && this.o.thread !== false && typeof document !== 'undefined' && await threadSession(this.o.modelUrl))
      || await ort.InferenceSession.create(this.o.modelUrl, { executionProviders: [ep], graphOptimizationLevel: 'all', logSeverityLevel: 3 });
    this.scratch = this._buf(); this.input = this.scratch.input;
    return ep;
  }

  /** set the search box (e.g. from a colour-window search at start) */
  setBox(cx, cy, size) { this.box = { cx, cy, size }; }

  /** What belongs to one picture on its way through the network: its crop and the crop's brightness. */
  _buf() { return { input: new Float32Array(3 * IN * IN), luma: new Float32Array(IN * IN) }; }

  /** The box's part of the picture at the network's size (bilinear) → buf; returns where it was. */
  _crop(img, buf) {
    const { cx, cy, size } = this.box;
    const x0 = cx - size / 2, y0 = cy - size / 2, k = size / IN;
    const d = img.data, W = img.width, H = img.height, N = IN * IN, { input, luma } = buf, [gr, gg, gb] = this.inGain;
    // the columns are the same for every row
    const C0 = (this._c0 ||= new Int32Array(IN)), C1 = (this._c1 ||= new Int32Array(IN)), AX = (this._ax ||= new Float64Array(IN));
    for (let x = 0; x < IN; x++) { const fx = x0 + (x + 0.5) * k - 0.5, ix = Math.floor(fx); AX[x] = fx - ix; C0[x] = Math.min(W - 1, Math.max(0, ix)) * 4; C1[x] = Math.min(W - 1, Math.max(0, ix + 1)) * 4; }
    for (let y = 0; y < IN; y++) {
      const fy = y0 + (y + 0.5) * k - 0.5, iy = Math.floor(fy), ay = fy - iy, r0 = Math.min(H - 1, Math.max(0, iy)) * W * 4, r1 = Math.min(H - 1, Math.max(0, iy + 1)) * W * 4;
      for (let x = 0; x < IN; x++) {
        const ax = AX[x], a = r0 + C0[x], b = r0 + C1[x], c = r1 + C0[x], e = r1 + C1[x], wa = (1 - ax) * (1 - ay), wb = ax * (1 - ay), wc = (1 - ax) * ay, we = ax * ay;
        const R = Math.min(1, gr * (d[a] * wa + d[b] * wb + d[c] * wc + d[e] * we) / 255), G = Math.min(1, gg * (d[a + 1] * wa + d[b + 1] * wb + d[c + 1] * wc + d[e + 1] * we) / 255), B = Math.min(1, gb * (d[a + 2] * wa + d[b + 2] * wb + d[c + 2] * wc + d[e + 2] * we) / 255);
        const o = y * IN + x; input[o] = R; input[N + o] = G; input[2 * N + o] = B; luma[o] = 0.299 * R + 0.587 * G + 0.114 * B;
      }
    }
    return { x0, y0, k: size / OUT, box: { cx, cy, size } };
  }

  /** One picture through the network. An ort session does one at a time, so they queue. */
  _run(input) {
    const now = () => performance.now(), go = () => this.session.run({ image: new this.ort.Tensor('float32', input, [1, 3, IN, IN]) });
    if (!this.waiting) this.netT0 = now(); this.waiting = (this.waiting || 0) + 1;
    const p = this.session.thread ? go() : (this._last || Promise.resolve()).then(go);
    const over = () => { const t = now(), ms = t - this.netT0; this.netMs = this.netMs === undefined ? ms : this.netMs + 0.1 * (ms - this.netMs); this.netT0 = t; this.waiting--; };
    this._last = p.then(over, over); return p;
  }
  /** about how many ms until the network can take another picture */
  netWait() { return this.waiting ? Math.max(0, (this.netMs ?? 50) * this.waiting - (performance.now() - this.netT0)) : 0; }

  /**
   * Sharpness maps of the crop: per input pixel the squared Laplacian and the squared gradient of
   * the luma. Their ratio over a sticker's pixels is high on crisp edges and drops with blur, and
   * doesn't depend on brightness or contrast (both scale with the contrast squared), so dim and
   * bright frames are judged the same way.
   */
  _sharpMaps() {
    const Y = this.luma, L = this.lap2, G = this.grad2;
    for (let y = 1; y < IN - 1; y++) for (let x = 1; x < IN - 1; x++) {
      const o = y * IN + x, l = Y[o - 1], r = Y[o + 1], u = Y[o - IN], d = Y[o + IN];
      const lap = 4 * Y[o] - l - r - u - d, gx = (r - l) / 2, gy = (d - u) / 2;
      L[o] = lap * lap; G[o] = gx * gx + gy * gy;
    }
  }

  /**
   * How much the cube moved since the last frame: mean absolute luma change over the cube's pixels,
   * comparing each pixel with the same image point in the previous crop (the tracking box moves),
   * divided by the mean gradient (so it reads the same in dim and bright light). ~0.1–0.3 for a still
   * cube (noise, compression), > 1 for a cube being turned over or moved fast.
   */
  _motionScore(map, cubeMask) {
    const prev = this.prevLuma, pc = this.prevCrop;
    if (!prev || !pc) return null;
    const bx = map.box, k = bx.size / IN, x0 = bx.cx - bx.size / 2, y0 = bx.cy - bx.size / 2;
    const pk = pc.size / IN, px0 = pc.cx - pc.size / 2, py0 = pc.cy - pc.size / 2;
    let dsum = 0, gsum = 0, n = 0;
    for (let p = 0; p < OUT * OUT; p++) {
      if (!cubeMask[p]) continue;
      const ix = (p % OUT) * 2 + 1, iy = ((p / OUT) | 0) * 2 + 1;
      const X = x0 + (ix + 0.5) * k, Yp = y0 + (iy + 0.5) * k;
      const qx = Math.round((X - px0) / pk - 0.5), qy = Math.round((Yp - py0) / pk - 0.5);
      if (qx < 0 || qy < 0 || qx >= IN || qy >= IN) continue;
      const o = iy * IN + ix;
      dsum += Math.abs(this.luma[o] - prev[qy * IN + qx]); gsum += Math.sqrt(this.grad2[o]); n++;
    }
    return n > 50 ? dsum / Math.max(1e-4, gsum) : null;
  }

  /** Run the network on one candidate box; how much cube does it see there?
   *  Returns { score, stick, slots, cx, cy, size } (size = the cube's own extent) or null. */
  async scoreBox(img, b) {
    const N = OUT * OUT;
    const saved = this.box;
    this.box = b;
    const map = this._crop(img, this.scratch);
    this.box = saved;
    const out = await this._run(this.scratch.input);
    const pk = out.packed ? out.packed.data : null, probs = pk ? null : out.probs.data;
    let stick = 0, minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    const slots = new Set();
    for (let p = 0; p < N; p++) {
      let c = 0, bp;
      if (pk) { c = pk[p]; bp = pk[N + p]; } else { bp = probs[p]; for (let k = 1; k < NCLS; k++) { const v = probs[k * N + p]; if (v > bp) { bp = v; c = k; } } }
      if (c < 3 || bp < 0.5) continue;      // sticker pixels only: they define the cube's extent
      const x = map.x0 + ((p % OUT) + 0.5) * map.k, y = map.y0 + (((p / OUT) | 0) + 0.5) * map.k;
      minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
      stick++; slots.add(c);
    }
    if (stick < 40 || slots.size < 6) return null;
    // sticker pixels per output pixel, normalised by how much of the crop they cover: a box that
    // frames the cube well sees many stickers at a sensible scale
    return { score: stick * Math.min(1, slots.size / 9), stick, slots: slots.size, box: b,
      cx: (minx + maxx) / 2, cy: (miny + maxy) / 2, size: Math.max(32, Math.max(maxx - minx, maxy - miny)) };
  }

  /** Best of several candidate boxes, judged by the network; prefer(box) → score factor (where
   *  the cube is expected to be). */
  async bestBox(img, cands, prefer = null) {
    let best = null;
    for (const b of cands) {
      if (!(b.size > 16)) continue;
      const r = await this.scoreBox(img, b);
      if (r && prefer) r.score *= prefer(r);
      if (r && (!best || r.score > best.score)) best = r;
    }
    return best;
  }

  /**
   * Find the cube anywhere in the picture with the network itself (works in light where the
   * colour search fails, and needs no idea of the cube's size): overlapping square windows at four
   * sizes, the one where the network sees the most cube stickers wins. ~60 runs on 960×540.
   */
  async locate(img, prefer = null) {
    const W = img.width, H = img.height, m = Math.min(W, H);
    // coarse: big windows across the picture (2–3 runs); fine: a few boxes around what they saw
    // (~5–8 network runs instead of ~60, so a lost cube doesn't stall the camera for a second)
    const grid = (frac) => {
      const size = m * frac, step = size / 2, out = [];
      for (let cy = size / 2; cy <= H - size / 2 + 1; cy += step)
        for (let cx = size / 2; cx <= W - size / 2 + 1; cx += step) out.push({ cx, cy, size });
      return out;
    };
    const refine = async (hit) => this.bestBox(img, [1.6, 2.2, 3].map((f) => ({ cx: hit.cx, cy: hit.cy, size: hit.size * f })).concat([hit.box]), prefer);
    for (const frac of [1.0, 0.6]) {
      const hit = await this.bestBox(img, grid(frac), prefer);
      if (hit) return (await refine(hit)) || hit;
    }
    return null;
  }

  async process(img, t) { return this.box ? this.read(this.see(img, t)) : { ok: false, t }; }

  /** First half: the picture goes into the network (needs a box). read() makes sense of the answer; the pictures
   *  must be read in the order they were seen. The next one can be seen before the last one is read. */
  see(img, t) {
    const P = (this.prof ||= { n: 0, crop: 0, net: 0, post: 0, resolve: 0, pnp: 0, reads: 0 }), a = performance.now(), buf = (this.free ||= []).pop() || this._buf();
    const map = this._crop(img, buf), b = performance.now(); P.crop += b - a;
    const out = this._run(buf.input).then((x) => { P.net += performance.now() - b; P.n++; return x; }); out.catch(() => { /* read() reports it */ });
    return { img, t, buf, map, out };
  }
  /** Second half. */
  async read({ img, t, buf, map, out }) {
    const P = this.prof;
    try {
      const res = await out; if (!this.box) return { ok: false, t };   // started over meanwhile
      const a = performance.now(); this.luma = buf.luma;
      try { return this._post(img, t, map, res, P || {}); } finally { if (P) P.post += performance.now() - a; }
    } finally { this.free.push(buf); }
  }

  _post(img, t, map, out, P) {
    const now = () => performance.now();
    let a;
    const N = OUT * OUT;
    // a 'fast' model (tools/camera/fast_model.py) reads back one packed tensor: winning class, its
    // probability, P(moving), the 6 colour probabilities; the original reads back all 57 class probabilities
    const pk = out.packed ? out.packed.data : null;
    const probs = pk ? null : out.probs.data, mov = pk ? pk.subarray(2 * N, 3 * N) : out.moving.data;
    // networks with a colour head (tools/camera/train_b.py): P(colour) per pixel, 6 × N
    const colP = pk ? pk.subarray(3 * N, 9 * N) : out.colour ? out.colour.data : null;
    // per slot accumulation (after the patches below have been checked against one rigid cube)
    const cnt = new Float32Array(54), sx = new Float32Array(54), sy = new Float32Array(54), mv = new Float32Array(54);
    const colSum = colP ? new Float32Array(54 * 6) : null;
    const labSum = new Float32Array(54 * 3);   // Lab summed over each slot's sticker pixels (colour reads)
    const labN = new Float32Array(54);         // pixels in labSum / colSum (blown-out glare pixels left out)
    const labAll = new Float32Array(54 * 3), colAll = colP ? new Float32Array(54 * 6) : null;   // incl. blown-out pixels
    const shL = new Float32Array(54), shG = new Float32Array(54), clipN = new Float32Array(54);   // sharpness sums, clipped pixels
    const stick = new Int16Array(N).fill(-1);  // sticker pixels: slot label (confident), else -1
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9, nCube = 0;
    // per-pixel argmax + confidence, kept for self-training (hand mask / unsure pixels)
    const argmax = new Uint8Array(N), conf = new Uint8Array(N);
    this.lastMap = { x0: map.x0, y0: map.y0, k: map.k, box: map.box };
    this.lastArgmax = argmax; this.lastConf = conf;
    for (let p = 0; p < N; p++) {
      let best = 0, bp;
      if (pk) { best = pk[p]; bp = pk[N + p]; } else { bp = probs[p]; for (let c = 1; c < NCLS; c++) { const v = probs[c * N + p]; if (v > bp) { bp = v; best = c; } } }
      argmax[p] = best; conf[p] = Math.round(bp * 255);
      if (best === 1 && (p % 7) === 0 && this.handLabs.length < 3000) { // skin samples for calibration
        const hx = map.x0 + ((p % OUT) + 0.5) * map.k, hy = map.y0 + (((p / OUT) | 0) + 0.5) * map.k;
        if (hx >= 0 && hy >= 0 && hx < img.width && hy < img.height) {
          const o = ((hy | 0) * img.width + (hx | 0)) * 4;
          this.handLabs.push(srgbToLab(img.data[o], img.data[o + 1], img.data[o + 2]));
        }
      }
      if (best < 2) continue;
      const x = map.x0 + ((p % OUT) + 0.5) * map.k, y = map.y0 + (((p / OUT) | 0) + 0.5) * map.k;
      minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); nCube++;
      if (best < 3 || bp < 0.5) continue;
      stick[p] = best - 3;
    }
    if (nCube < 30) { this.idle++; this.lastFail = `cube pixels ${nCube}`; this._keepPrev(t, map.box); return { ok: false, t }; }
    this._sharpMaps();
    const cubeMask = new Uint8Array(N);
    for (let p = 0; p < N; p++) cubeMask[p] = argmax[p] >= 2 ? 1 : 0;
    const motion = this._motionScore(map, cubeMask);
    // patches: connected pixels with the same slot label (a label split across the cube = two patches)
    const blobs = [], seen = new Uint8Array(N), queue = new Int32Array(N);
    for (let p0 = 0; p0 < N; p0++) {
      if (stick[p0] < 0 || seen[p0]) continue;
      const sl = stick[p0]; let qh = 0, qt = 0; queue[qt++] = p0; seen[p0] = 1;
      const b = { s: sl, n: 0, sx: 0, sy: 0, px: [] };
      while (qh < qt) {
        const p = queue[qh++], px = p % OUT, py = (p / OUT) | 0;
        b.n++; b.sx += map.x0 + (px + 0.5) * map.k; b.sy += map.y0 + (py + 0.5) * map.k; b.px.push(p);
        if (px > 0 && !seen[p - 1] && stick[p - 1] === sl) { seen[p - 1] = 1; queue[qt++] = p - 1; }
        if (px < OUT - 1 && !seen[p + 1] && stick[p + 1] === sl) { seen[p + 1] = 1; queue[qt++] = p + 1; }
        if (py > 0 && !seen[p - OUT] && stick[p - OUT] === sl) { seen[p - OUT] = 1; queue[qt++] = p - OUT; }
        if (py < OUT - 1 && !seen[p + OUT] && stick[p + OUT] === sl) { seen[p + OUT] = 1; queue[qt++] = p + OUT; }
      }
      if (b.n >= 3) { b.u = b.sx / b.n; b.v = b.sy / b.n; b.w = Math.sqrt(b.n); blobs.push(b); }
    }
    // one rigid cube: keep the labels if most patches agree with a fit on all of them, else find the
    // fit most patches agree with when each may be read in any of the 7 nearby labellings (ALT)
    a = now();
    const fixed = this._resolveLabels(blobs, Math.max(maxx - minx, maxy - miny), t);
    P.resolve += now() - a;
    this.lastRelabelled = fixed.relabelled;
    for (const b of blobs) {
      const sl = b.fix;
      if (sl === undefined || sl < 0) continue;
      for (const p of b.px) {
        const x = map.x0 + ((p % OUT) + 0.5) * map.k, y = map.y0 + (((p / OUT) | 0) + 0.5) * map.k;
        cnt[sl]++; sx[sl] += x; sy[sl] += y; mv[sl] += mov[p];
        // sharpness over the 2×2 input pixels under this output pixel
        const ix = (p % OUT) * 2, iy = ((p / OUT) | 0) * 2;
        for (const o of [iy * IN + ix, iy * IN + ix + 1, (iy + 1) * IN + ix, (iy + 1) * IN + ix + 1]) { shL[sl] += this.lap2[o]; shG[sl] += this.grad2[o]; }
        if (x >= 0 && y >= 0 && x < img.width && y < img.height) {
          const o = ((y | 0) * img.width + (x | 0)) * 4, R = img.data[o], G = img.data[o + 1], B = img.data[o + 2];
          const lab = srgbToLab(R, G, B);
          labAll[sl * 3] += lab[0]; labAll[sl * 3 + 1] += lab[1]; labAll[sl * 3 + 2] += lab[2];
          if (colAll) for (let c = 0; c < 6; c++) colAll[sl * 6 + c] += colP[c * N + p];
          // a blown-out pixel (specular glare) has lost its colour: leave it out of the colour reads
          if (R >= 250 || G >= 250 || B >= 250) { clipN[sl]++; continue; }
          labSum[sl * 3] += lab[0]; labSum[sl * 3 + 1] += lab[1]; labSum[sl * 3 + 2] += lab[2]; labN[sl]++;
          if (colSum) for (let c = 0; c < 6; c++) colSum[sl * 6 + c] += colP[c * N + p];
        }
      }
    }
    // correspondences (non-moving slots with enough pixels)
    const corr = [];
    for (let s = 0; s < 54; s++) if (cnt[s] >= this.o.minPix && mv[s] / cnt[s] < 0.5) corr.push({ P: SLOT_P[s], u: sx[s] / cnt[s], v: sy[s] / cnt[s], w: Math.sqrt(cnt[s]) });
    // Not enough of the cube for a pose = a failed frame: count it (after 3 the cube is searched for
    // again) and leave the box alone. Updating the box from a partial view shrank it onto a sliver
    // of the cube, where it stayed for good (seen on real video: 394 → 48 px).
    if (corr.length < 4) { this.idle++; this.lastFail = `stickers usable for the pose ${corr.length} (cube px ${nCube})`; this._keepPrev(t, map.box); return { ok: false, t }; }
    // update the tracking box: follow the cube, but never more than ±20% size per frame and never
    // smaller than a tenth of the picture
    const minSize = Math.min(img.width, img.height) * 0.1;
    const want = Math.max(minSize, Math.max(maxx - minx, maxy - miny) * this.o.boxScale);
    const size = Math.min(this.box.size * 1.2, Math.max(this.box.size / 1.2, want));
    this.box = { cx: 0.6 * (minx + maxx) / 2 + 0.4 * this.box.cx, cy: 0.6 * (miny + maxy) / 2 + 0.4 * this.box.cy, size: 0.6 * size + 0.4 * this.box.size };
    this.idle = 0;
    a = now();
    const pose = this._pnp(corr, (minx + maxx) / 2, (miny + maxy) / 2, Math.max(maxx - minx, maxy - miny));
    P.pnp += now() - a;
    // moving layer → events
    const events = this._motion(mv, cnt, t);
    // colour reads per slot (and the raw mean Lab per slot, for self-calibration)
    const reads = new Array(54).fill(null);
    this.lastLabs = new Array(54).fill(null);
    // Colour read per slot: the mean Lab of ALL the pixels the network marks as that sticker. (A
    // second, colour-based skin/plastic filter used to drop pixels here: under a warm or dim light
    // red stickers look like skin, and it threw away 9 in 10 red reads on the user's own clips while
    // the network had them right — see tools/camera/colour_adapt.py.) The raw mean Lab goes along
    // so the observer can re-read it under adapted colours (track/colouradapt.js).
    // lastDrop, why a slot got no read (diagnostics): 0 read, 1 not seen, 2 too few pixels, 3 moving
    const drop = this.lastDrop = new Uint8Array(54);
    // Sharpness per sticker (Laplacian / gradient energy over its pixels), relative to this camera's
    // sharp stickers: a running 75th percentile, smoothed over ~3 s of camera time. A motion-blurred
    // sticker (a regrip, a fast turn the moving-layer output missed, a long exposure in dim light)
    // reads its colour badly; its read counts less, down to blurGate.floor, and isn't used at all
    // below blurGate.drop — the decoder then waits for the next sharp frame instead of guessing.
    const ratio = new Float32Array(54).fill(-1), ratios = [];
    for (let s = 0; s < 54; s++) if (cnt[s] >= this.o.minPix && mv[s] / cnt[s] <= 0.4 && shG[s] > 1e-6) { ratio[s] = shL[s] / shG[s]; ratios.push(ratio[s]); }
    if (ratios.length >= 4) {
      ratios.sort((a, b) => a - b);
      const q75 = ratios[Math.floor(0.75 * (ratios.length - 1))];
      const a = this.sharpRef === null ? 1 : emaAlpha(this.sharpT === null ? 33 : t - this.sharpT, 3000);
      this.sharpRef = this.sharpRef === null ? q75 : this.sharpRef + a * (q75 - this.sharpRef);
      this.sharpT = t;
    }
    const gate = this.o.blurGate || BLUR_GATE;
    const sharpList = [];
    // frame motion per 40 ms (the score is a frame-to-frame difference, so it grows with the interval)
    const m40 = motion == null ? null : motion * 40 / Math.min(200, Math.max(10, this.prevT == null ? 40 : t - this.prevT));
    const fMot = !gate.on || m40 == null || gate.motionLo == null ? 1
      : 1 - (1 - gate.motionFloor) * Math.min(1, Math.max(0, (m40 - gate.motionLo) / (gate.motionHi - gate.motionLo)));
    for (let s = 0; s < 54; s++) {
      if (cnt[s] < this.o.minPix || mv[s] / cnt[s] > 0.4) { drop[s] = !cnt[s] ? 1 : cnt[s] < this.o.minPix ? 2 : 3; continue; }
      // mostly blown out: on the user's clips those are white stickers in bright light, read right 99% of
      // the time from all their pixels — keep them, from all pixels
      const useAll = labN[s] < Math.max(3, 0.3 * cnt[s]);
      const nU = useAll ? cnt[s] : labN[s], LS = useAll ? labAll : labSum, CS = useAll ? colAll : colSum;
      if (!(nU > 0)) { drop[s] = 4; continue; }
      const lab = [LS[s * 3] / nU, LS[s * 3 + 1] / nU, LS[s * 3 + 2] / nU];
      this.lastLabs[s] = lab;
      const sharp = ratio[s] >= 0 && this.sharpRef > 0 ? ratio[s] / this.sharpRef : 1;
      sharpList.push(sharp);
      const f = gate.on ? Math.min(1, Math.max(0, (sharp - gate.lo) / (gate.hi - gate.lo))) : 1;
      if (gate.on && sharp < gate.drop) { drop[s] = 5; continue; }
      const glare = clipN[s] / cnt[s];
      const cl = this.colour.classifyMean([lab]);
      // pNet: the network's colour for this sticker (mean of its unclipped pixels' probabilities)
      const pNet = CS ? Array.from({ length: 6 }, (_, c) => CS[s * 6 + c] / nU) : null;
      const w = Math.min(1, cnt[s] / 25) * (gate.floor + (1 - gate.floor) * f) * fMot;
      reads[s] = { p: cl.p, w, lab, n: cnt[s], pNet, sharp, glare };
    }
    sharpList.sort((a, b) => a - b);
    const quality = { sharp: sharpList.length ? sharpList[sharpList.length >> 1] : null, motion, m40, fMot, gain: this.inGain.slice(), layerTurn: this.layerContrast ?? 0 };
    this.lastReads = reads;
    this._keepPrev(t, map.box);
    return { ok: true, t, R: pose.R, tc: pose.t, reads, events, reacquired: false, nCorr: corr.length, rms: pose.rms, relabelled: this.lastRelabelled || 0, quality };
  }

  /** keep this frame's crop luma for the next frame's motion score */
  _keepPrev(t, box) {
    if (!this.prevLuma) this.prevLuma = new Float32Array(IN * IN);
    this.prevLuma.set(this.luma); this.prevCrop = { ...box }; this.prevT = t;
  }

  _motion(mv, cnt, t) {
    // which of the 9 layers (camera-snapped body axes) is moving?
    let best = null, top = null, contrast = 0;
    for (let axis = 0; axis < 3; axis++) {
      let fMax = -1, fMin = 2;
      for (const l of [-1, 0, 1]) {
        let m = 0, n = 0;
        for (let s = 0; s < 54; s++) if (cnt[s] > 0 && C.layerOf(s, axis) === l) { m += mv[s]; n += cnt[s]; }
        if (n > 20 && m / n > (this.motionThr ?? 0.5) && (!best || m / n > best.f)) best = { axis, l, f: m / n };
        if (n > 20 && (!top || m / n > top.f)) top = { axis, l, f: m / n };   // diagnostics: strongest layer even below the bar
        if (n > 20) { fMax = Math.max(fMax, m / n); fMin = Math.min(fMin, m / n); }
      }
      if (fMax >= 0 && fMin <= 1) contrast = Math.max(contrast, fMax - fMin);
    }
    this.lastLayerMotion = top;
    // layer-turn contrast: one layer of an axis moving while another stays still is a turn; a whole-cube
    // rotation moves every layer (the observer won't let motion confirm a rotation during a turn)
    this.layerContrast = contrast;
    const events = [];
    if (best) {
      if (!this.moving) this.moving = { axis: best.axis, layer: best.l, t0: t, frames: 0 };
      this.moving.frames++; this.moving.last = t;
    } else if (this.moving) {
      // real video: the moving mask flickers — only a layer seen moving for 3+ frames counts
      // a turn = a layer seen moving for ≥ 45 ms over ≥ 2 frames (3 frames at 60 fps; 2 at ~17 fps,
      // where a quick turn is only 2 analysed frames long)
      const dur = this.moving.last - this.moving.t0;
      if (this.moving.frames >= (this.motionFrames ?? 2) && (this.motionFrames || dur >= 45 || this.moving.frames >= 3)) events.push({ axis: this.moving.axis, layer: this.moving.layer, q: 1, t0: this.moving.t0, t1: t });
      this.moving = null;
    }
    return events;
  }

  /**
   * Which labelling does each patch follow? Sets b.fix (the slot it is, or -1 = not used) on every
   * patch. Fast path: a fit on all patches as named, kept when patches holding ≥ 85% of the weight
   * agree with it (reprojection within ~a third of a sticker). Else up to 40 fits on 4 random patches,
   * each patch scored in the labelling (ALT) that fits best; the fit with the most agreeing weight
   * wins and its agreeing patches are relabelled. Returns { relabelled } (patches renamed).
   */
  _resolveLabels(blobs, sizePx, t) {
    const tol = Math.max(3, 0.1 * sizePx);
    const proj = (fit, P) => {
      const { fx, fy, cx, cy } = this.cam, R = fit.R, tt = fit.t;
      const X = [0, 1, 2].map((k) => R[k * 3] * P[0] + R[k * 3 + 1] * P[1] + R[k * 3 + 2] * P[2] + tt[k]);
      return X[2] > 0.1 ? [fx * X[0] / X[2] + cx, fy * X[1] / X[2] + cy] : [1e9, 1e9];
    };
    const err = (fit, b, sl) => { if (sl < 0) return 1e9; const [u, v] = proj(fit, SLOT_P[sl]); return Math.hypot(u - b.u, v - b.v); };
    const corrOf = (list) => {   // one correspondence per slot (patches with the same slot merged)
      const m = new Map();
      for (const [b, sl] of list) { const e = m.get(sl) || { su: 0, sv: 0, n: 0 }; e.su += b.u * b.n; e.sv += b.v * b.n; e.n += b.n; m.set(sl, e); }
      return [...m].filter(([, e]) => e.n >= this.o.minPix).map(([sl, e]) => ({ P: SLOT_P[sl], u: e.su / e.n, v: e.sv / e.n, w: Math.sqrt(e.n) }));
    };
    const total = blobs.reduce((a, b) => a + b.w, 0);
    for (const b of blobs) b.fix = b.s;
    const all = corrOf(blobs.map((b) => [b, b.s]));
    if (all.length < 4) return { relabelled: 0 };
    const u0 = blobs.reduce((a, b) => a + b.u * b.n, 0) / blobs.reduce((a, b) => a + b.n, 0);
    const v0 = blobs.reduce((a, b) => a + b.v * b.n, 0) / blobs.reduce((a, b) => a + b.n, 0);
    const fit0 = this._fit(all, u0, v0, sizePx, 15);
    let agree = 0; for (const b of blobs) if (err(fit0, b, b.s) < tol) agree += b.w;
    if (agree >= 0.85 * total) return { relabelled: 0 };
    // RANSAC over patches (deterministic per frame)
    let seed = (Math.floor(t * 7) ^ 0x9e3779b9) >>> 0;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const big = blobs.filter((b) => b.n >= this.o.minPix);
    let best = { score: agree, fit: fit0, alt: null };
    for (let it = 0; it < 40 && big.length >= 4; it++) {
      const pick = new Set(); let guard = 0;
      while (pick.size < 4 && guard++ < 40) pick.add(big[(rnd() * big.length) | 0]);
      const sample = [...pick];
      if (new Set(sample.map((b) => b.s)).size < 4) continue;
      const fit = this._fit(sample.map((b) => ({ P: SLOT_P[b.s], u: b.u, v: b.v, w: b.w })), u0, v0, sizePx, 10);
      let score = 0; const alt = [];
      for (const b of blobs) {
        let bk = -1, be = tol;
        for (let k = 0; k < ALT.length; k++) { const e2 = err(fit, b, ALT[k][b.s]); if (e2 < be) { be = e2; bk = k; } }
        alt.push(bk); if (bk >= 0) score += b.w;
      }
      if (score > best.score + 1e-9) best = { score, fit, alt };
    }
    if (!best.alt) return { relabelled: 0 };
    let relabelled = 0;
    blobs.forEach((b, i) => { const k = best.alt[i]; b.fix = k < 0 ? -1 : ALT[k][b.s]; if (k > 0) relabelled++; });
    return { relabelled };
  }

  /** LM pose from correspondences without touching the tracking state (for the label check). */
  _fit(corr, u0, v0, sizePx, iters) {
    const keep = this.prevPose;
    const r = this._pnp(corr, u0, v0, sizePx, iters);
    this.prevPose = keep;
    return r;
  }

  /** LM refinement of R = dR·F (body→camera) and t from slot centroid correspondences. */
  _pnp(corr, u0, v0, sizePx, iters = 15) {
    const { fx, fy, cx, cy } = this.cam;
    // The net names slots in the camera-snapped frame, so the true rotation is always within
    // 45° of F — start from F every frame (the previous pose may be a different snapped frame).
    let R = F.slice();
    let t;
    if (this.prevPose) t = this.prevPose.t.slice();
    else { const z = fx * 4.2 / Math.max(10, sizePx); t = [(u0 - cx) / fx * z, (v0 - cy) / fy * z, z]; }
    // re-anchor near the camera-snapped frame: if the previous pose drifted more than 45° away, restart from F
    let lambda = 1e-2;
    const residual = (R2, t2) => {
      let e = 0; const rs = [];
      for (const c of corr) {
        const X = [0, 1, 2].map((k) => R2[k * 3] * c.P[0] + R2[k * 3 + 1] * c.P[1] + R2[k * 3 + 2] * c.P[2] + t2[k]);
        const du = fx * X[0] / X[2] + cx - c.u, dv = fy * X[1] / X[2] + cy - c.v;
        const r2 = du * du + dv * dv, h = 9; // Huber (3 px)
        const wgt = c.w * (r2 < h ? 1 : Math.sqrt(h / r2));
        e += wgt * r2; rs.push({ c, X, du, dv, wgt });
      }
      return { e, rs };
    };
    let cur = residual(R, t);
    for (let it = 0; it < iters; it++) {
      const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), g = new Array(6).fill(0);
      for (const { X, du, dv, wgt } of cur.rs) {
        const [x, y, z] = X, iz = 1 / z;
        // d(u,v)/d(rotation ω about camera axes, translation)
        const ju = [fx * (-x * y * iz * iz), fx * (1 + x * x * iz * iz), fx * (-y * iz), fx * iz, 0, -fx * x * iz * iz];
        const jv = [fy * (-(1 + y * y * iz * iz)), fy * (x * y * iz * iz), fy * (x * iz), 0, fy * iz, -fy * y * iz * iz];
        // translation columns are 3..5; rotation uses dX = ω×X (camera frame)
        for (let i = 0; i < 6; i++) {
          g[i] += wgt * (ju[i] * du + jv[i] * dv);
          for (let j = 0; j < 6; j++) A[i][j] += wgt * (ju[i] * ju[j] + jv[i] * jv[j]);
        }
      }
      for (let i = 0; i < 6; i++) A[i][i] *= 1 + lambda;
      const d = solve6(A, g.map((v) => -v));
      if (!d) break;
      const ang = Math.hypot(d[0], d[1], d[2]);
      const dR = ang > 1e-9 ? axisAngle([d[0] / ang, d[1] / ang, d[2] / ang], (ang * 180) / Math.PI) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
      const R2 = mul(dR, R);
      const t2 = [0, 1, 2].map((k) => dR[k * 3] * t[0] + dR[k * 3 + 1] * t[1] + dR[k * 3 + 2] * t[2] + d[3 + k]);
      // rotating about the camera origin moves t too — use dR applied to t then add translation
      const nxt = residual(R2, t2);
      if (nxt.e < cur.e) { R = R2; t = t2; cur = nxt; lambda = Math.max(1e-6, lambda / 3); if (ang < 1e-5) break; }
      else lambda *= 4;
    }
    // the body frame must stay the camera-snapped one: if R drifted > 45° from F, the slot names
    // the net used no longer match — keep R anyway (the observer snaps in the world frame)
    this.prevPose = { R, t };
    // fit quality: weighted RMS reprojection error (px) of the slot centroids
    const wsum = cur.rs.reduce((a, r) => a + r.wgt, 0);
    return { R, t, err: cur.e, rms: Math.sqrt(cur.e / Math.max(1e-9, wsum)) };
  }
}
