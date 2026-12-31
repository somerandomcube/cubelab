// Web Worker: runs the after-the-solve refinement off the main thread (it can take several
// seconds; the camera page keeps tracking and stays responsive meanwhile).
import { refineSolve } from './refine.js';

self.onmessage = (e) => {
  const { id, obs, start, beam, scale, live } = e.data;
  const t0 = performance.now();
  let last = 0;
  try {
    const r = refineSolve(obs, Uint8Array.from(start), {
      beam, scale, live,
      onProgress: (m) => { const now = performance.now(); if (now - last > 250) { last = now; self.postMessage({ id, progress: m }); } },
    });
    self.postMessage({ id, done: true, ...r, ms: Math.round(performance.now() - t0) });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.stack || err) });
  }
};
