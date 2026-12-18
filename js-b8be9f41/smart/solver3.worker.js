import { route, warmUp } from './solver3.js';

self.onmessage = (e) => {
  const { id, a, b, opts } = e.data;
  try {
    if (!a) { warmUp(); self.postMessage({ id, ok: true }); return; }
    self.postMessage({ id, ok: true, moves: route(Uint8Array.from(a), Uint8Array.from(b), opts) });
  } catch (err) { self.postMessage({ id, ok: false, error: String(err && err.message || err) }); }
};
