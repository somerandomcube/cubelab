// Converting moves between frames.
//
// Physical frame: slots named by the world direction they face right now (snapped to 90°).
// Notation frame: YOUR frame — only changes when a rotation is committed (hysteresis).
// Body frame (synthetic renderer): the cube's own axes at the start.

import * as C from '../cube/cube.js';
import { MOVE_DEFS, isRotation } from '../cube/cube.js';
import { mul, transpose, rotationMatrix, I3, rotationBetween } from './orient.js';

const ENGINE_BY_LAYERS = {};
for (const [name, d] of Object.entries(MOVE_DEFS)) ENGINE_BY_LAYERS[d.axis + ':' + [...d.layers].sort().join(',')] = name;

/**
 * Express a turn given in an outer frame ("user") in an inner frame ("body"), where O is the
 * rotation taking inner-frame directions to outer-frame directions.
 * Identity: apply(rotate(S), userMove) == rotate(apply(S, bodyMove)).
 */
export function turnInBody(face, amount, O) {
  const d = MOVE_DEFS[face];
  const v = [O[3 * d.axis], O[3 * d.axis + 1], O[3 * d.axis + 2]]; // Oᵀ·e_axis
  const ab = v.findIndex((x) => Math.abs(x) > 0.5);
  const sigma = Math.sign(v[ab]);
  const layers = d.layers.map((l) => l * sigma).sort();
  const deg = d.dir * 90 * amount * sigma;
  const name = ENGINE_BY_LAYERS[ab + ':' + layers.join(',')];
  const bd = MOVE_DEFS[name];
  return { axis: ab, layers, deg, name, amount: deg / (90 * bd.dir) };
}

/**
 * Physical-frame decoded moves → notation-frame moves with rotation hysteresis.
 * Rotations closer together than `holdMs` form one cluster; a cluster whose net rotation is
 * the identity was a peek/regrip and disappears; otherwise it becomes ONE rotation in the
 * simplest spelling (e.g. x2, "x y"). Turns are renamed into the notation frame in force at
 * their time. Input moves: { face, amount, t, t0, ... } in time order.
 */
export function toNotation(moves, { holdMs = 220 } = {}) {
  // cluster rotations
  const rotIdx = moves.map((m, i) => (isRotation(m.face) ? i : -1)).filter((i) => i >= 0);
  const clusters = [];
  for (const i of rotIdx) {
    const last = clusters[clusters.length - 1];
    if (last && moves[i].t - moves[last.end].t < holdMs) last.end = i;
    else clusters.push({ start: i, end: i });
  }
  const clusterOf = new Map();
  for (const c of clusters) for (let i = c.start; i <= c.end; i++) clusterOf.set(i, c);

  const out = [];
  let N = I3;       // notation frame (as physical orientation), relative to the start
  let Ph = I3;      // physical orientation
  let pendingTarget = null; // within a committed cluster, the frame the notation switches to
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const c = clusterOf.get(i);
    if (c && i === c.start) {
      // compute the cluster's net rotation
      let net = I3;
      for (let k = c.start; k <= c.end; k++) if (isRotation(moves[k].face)) net = mul(rotationMatrix(C.formatMove(moves[k].face, moves[k].amount)), net);
      const isIdentity = net.every((v, k) => Math.abs(v - I3[k]) < 1e-6);
      if (!isIdentity) {
        const alg = rotationBetween(I3, net);
        for (const r of C.parseAlg(alg)) out.push({ face: r.face, amount: r.amount, t: moves[c.end].t, t0: moves[c.start].t0 ?? moves[c.start].t, rotation: true });
        pendingTarget = mul(net, N);
      } else pendingTarget = N;
    }
    if (isRotation(m.face)) {
      Ph = mul(rotationMatrix(C.formatMove(m.face, m.amount)), Ph);
      if (c && i === c.end) { N = pendingTarget; pendingTarget = null; }
      continue;
    }
    // turn in physical frame → notation frame. Inside a committed cluster the notation frame
    // is already the cluster's target.
    // S_phys = S_notation rotated by Δ = Ph·Nᵀ, and "Δ then physical move" == "notation move then Δ"
    const frameN = pendingTarget || N;
    const off = mul(Ph, transpose(frameN));
    const b = turnInBody(m.face, m.amount, off);
    out.push({ ...m, face: b.name, amount: b.amount, physical: m.face + m.amount });
  }
  return out;
}
