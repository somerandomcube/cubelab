// Oracle front-end: perfect geometry from the synthetic scene, realistic *imperfections*
// added on top (colour noise and red/orange + white/yellow confusion, finger occlusion and
// partial visibility from the real label render, motion cues that can be late, missing or
// spurious). Measures the decoder's ceiling separately from the vision front-ends.

import * as C from '../cube/cube.js';
import { snap, mul } from './orient.js';
import { logTable } from '../decode/beam.js';
import { LABEL } from '../synth/render.js';

const AXV = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
// tile corners in body coordinates (for expected projected area)
const CORNERS = [];
for (let i = 0; i < 54; i++) {
  const n = C.NORMAL[i], c = C.POS[i].map((v) => v / 2 - n[[0, 1, 2].find((a) => n[a])] * 0 );
  const ax = [0, 1, 2].filter((a) => !n[a]);
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const p = c.slice();
    p[ax[0]] += u * 0.45; p[ax[1]] += v * 0.45;
    // push from the outer surface (1.5) to the plastic surface
    const a = [0, 1, 2].find((k) => n[k]);
    p[a] -= n[a] * 0.0125;
    return p;
  });
  CORNERS.push(pts);
}

const CONFUSE = [3, 4, 2, 0, 1, 5]; // white↔yellow, red↔orange (green/blue rarely)

export class Oracle {
  constructor(rand, opts = {}) {
    this.rand = rand;
    this.o = {
      margin: 3.0, sigma: 1.0, confuse: 1.6, misread: 0.01,
      minPx: 25, eventMiss: 0.03, eventFalse: 0.01, eventJitterFrames: 1, axisAcc: 0.9,
      ...opts,
    };
    this.prevT = null;
  }

  gauss() { const u = Math.max(1e-9, this.rand()), v = this.rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185 * v); }

  colourProbs(c) {
    const { margin, sigma, confuse, misread } = this.o;
    let truth = c;
    if (this.rand() < misread) truth = (c + 1 + ((this.rand() * 5) | 0)) % 6;
    const z = new Float64Array(6);
    for (let k = 0; k < 6; k++) z[k] = this.gauss() * sigma;
    z[truth] += margin;
    z[CONFUSE[truth]] += confuse * this.rand();
    let mx = -1e9; for (const v of z) mx = Math.max(mx, v);
    let sum = 0; for (let k = 0; k < 6; k++) { z[k] = Math.exp(z[k] - mx); sum += z[k]; }
    return Array.from(z, (v) => v / sum);
  }

  /**
   * @param sc scenario, t frame time, labels Uint8Array(w*h) from the renderer, R renderer
   * @param frameMs nominal frame interval (for event cues)
   */
  observe(sc, t, labels, R, frameMs) {
    const a = sc.at(t);
    const Osnap = snap(a.R).R;
    const slot = C.slotMap(Osnap);           // slot j shows body facelet slot[j]
    // pixel counts per body facelet
    const count = new Int32Array(64);
    for (let k = 0; k < labels.length; k++) count[labels[k]]++;
    // moving layer (body frame)
    const moving = a.turn ? (i) => a.turn.angles[C.layerOf(i, a.turn.axis) + 1] !== 0 : () => false;
    const rotating = a.active && a.active.kind === 'rot';
    const P = new Float32Array(54 * 6), w = new Float32Array(54);
    for (let j = 0; j < 54; j++) {
      const i = slot[j];
      if (rotating || moving(i)) continue;
      const area = projectedArea(sc, a, R, i);
      if (area < this.o.minPx) continue;
      const vis = Math.min(1, count[i] / area);
      if (vis < 0.25) continue;
      w[j] = vis;
      const p = this.colourProbs(a.Sb[i]);
      for (let c = 0; c < 6; c++) P[j * 6 + c] = p[c];
    }
    const { L, vis } = logTable(P, w);
    // motion cues: did a move end in (prevT, t]?
    const prev = this.prevT ?? t - frameMs;
    this.prevT = t;
    const jit = this.o.eventJitterFrames * frameMs;
    const ended = sc.events.filter((e) => e.t1 > prev - jit && e.t1 <= t + jit * 0);
    let pEvent = 0.01, axisP = [1 / 3, 1 / 3, 1 / 3], rotP = 0.03, t0 = null, pDouble = 0;
    if (ended.length && this.rand() > this.o.eventMiss) {
      const e = ended[ended.length - 1];
      pEvent = 0.85;
      t0 = e.t0;
      const d = C.MOVE_DEFS[e.face];
      // axis in the physical (snapped) frame: the solver-frame axis rotated by the current wobble/peek offset
      const off = mul(Osnap, transpose3(a.O));
      const v = [0, 1, 2].map((r) => off[r * 3 + d.axis]);
      const ax = v.findIndex((x) => Math.abs(x) > 0.5);
      const right = this.rand() < this.o.axisAcc ? ax : (ax + 1 + ((this.rand() * 2) | 0)) % 3;
      axisP = [0.05, 0.05, 0.05]; axisP[right] = 0.9;
      rotP = C.isRotation(e.face) ? 0.9 : 0.03;
      if (ended.length > 1) pDouble = 0.3;
    } else if (this.rand() < this.o.eventFalse) {
      pEvent = 0.5;
    }
    return { t, L, vis, pEvent, axisP, rotP, t0, pDouble, nVis: vis.length };
  }
}

function transpose3(A) { return [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]]; }

function projectedArea(sc, a, R, i) {
  // world = P + Rcube · p ; also check the tile faces the camera
  const Rc = a.R;
  const toW = (p) => [0, 1, 2].map((r) => a.P[r] + Rc[r * 3] * p[0] + Rc[r * 3 + 1] * p[1] + Rc[r * 3 + 2] * p[2]);
  const n = C.NORMAL[i];
  const nw = [0, 1, 2].map((r) => Rc[r * 3] * n[0] + Rc[r * 3 + 1] * n[1] + Rc[r * 3 + 2] * n[2]);
  const cw = toW(C.POS[i].map((v) => v / 2));
  const toCam = [0, 1, 2].map((k) => sc.cam.eye[k] - cw[k]);
  if (nw[0] * toCam[0] + nw[1] * toCam[1] + nw[2] * toCam[2] <= 0) return 0;
  const pts = CORNERS[i].map((p) => R.project(sc.cam, toW(p)));
  let s = 0;
  for (let k = 0; k < 4; k++) { const p = pts[k], q = pts[(k + 1) % 4]; s += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(s) / 2;
}

export { LABEL };
