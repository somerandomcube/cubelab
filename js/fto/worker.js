// FTO solver web worker: builds the Bencisco tables (~0.3 s, no caching
// needed) and serves solve requests off the main thread. The page cancels a
// solve by terminating and respawning the worker.

import * as C from './core.js';
import { BenciscoSolver } from './bencisco.js';

const post = (m) => self.postMessage(m);
let solver = null;

self.onmessage = (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      solver = new BenciscoSolver();
      post({ type: 'ready', stats: { buildMs: Math.round(solver.buildMs) } });
    } else if (msg.type === 'solve') {
      const res = solver.solve(new Uint8Array(msg.perm), {
        budgetMs: msg.budgetMs || 3000,
        onProgress: (info) => post({ type: 'progress', reqId: msg.reqId, ...info }),
      });
      post({
        type: 'solution', reqId: msg.reqId, moves: res.moves, notation: res.notation,
        stages: res.stages, inspectionCount: res.inspection.length,
        length: res.length, nodes: res.nodes, ms: Math.round(res.ms), runs: res.runs,
        names: res.moves.map((m) => C.MOVE_NAMES[m]),
      });
    }
  } catch (e) {
    post({ type: 'error', reqId: msg.reqId, message: String((e && e.message) || e), stack: e && e.stack });
  }
};
