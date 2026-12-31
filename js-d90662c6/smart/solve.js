// The two-phase solver behind a promise: in a worker, or on the page if workers can't start.

import * as C from '../camera/cube/cube.js';

let worker = null, dead = false, seq = 0;
const waiting = new Map();
async function inline(a, b, opts) { const m = await import('./solver3.js'); return a ? m.route(a, b, opts) : m.warmUp(); }

function post(a, b, opts) {
  if (dead) return inline(a, b, opts);
  if (!worker) {
    try { worker = new Worker(new URL('./solver3.worker.js', import.meta.url), { type: 'module' }); } catch { dead = true; return inline(a, b, opts); }
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (!w) return; waiting.delete(e.data.id); if (e.data.ok) w.resolve(e.data.moves); else w.reject(new Error(e.data.error)); };
    worker.onerror = () => { dead = true; const all = [...waiting.values()]; waiting.clear(); for (const w of all) inline(w.a, w.b, w.opts).then(w.resolve, w.reject); };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject, a, b, opts }); worker.postMessage({ id, a: a && Array.from(a), b: b && Array.from(b), opts }); });
}

/** Moves (array of tokens) from state a to state b. */
export const route = (a, b, opts) => post(a, b, opts);
/** Scramble (array of tokens) giving this state from solved. */
export const scrambleTo = (state, opts) => post(C.solved(), state, opts);
export const warmUp = () => post(null, null, null).catch(() => {});
