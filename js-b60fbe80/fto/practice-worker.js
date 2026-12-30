// Scramble worker for the FTO split-practice page: keeps csTimer's solver
// (table build ~0.3 s, then 10–150 ms per scramble) off the main thread.

import { scrambleForSplit } from './practice-gen.js';

self.onmessage = (ev) => {
  const { id, split } = ev.data;
  try {
    self.postMessage({ id, ok: true, ...scrambleForSplit(split) });
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  }
};
