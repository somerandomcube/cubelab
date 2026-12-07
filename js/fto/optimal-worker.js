// One worker of the FTO optimal-solver pool. 'prepare' builds the tables for a
// problem; each 'task' searches one move-prefix subtree at one depth. The page
// stops a search by terminating the pool.

import { buildSearch } from './optimal.js';

let search = null;

self.onmessage = (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === 'prepare') {
      search = buildSearch(new Uint8Array(msg.colors), msg.goal, {
        anyOrientation: msg.anyOrientation, faces: msg.faces,
      });
      self.postMessage({
        type: 'prepared', job: msg.job,
        solved: !!search.solved, error: search.error ? search.message : null,
        h0: search.h0 ?? 0, tables: search.tables || [],
      });
    } else if (msg.type === 'task') {
      const res = search.runTask(msg.depth, msg.prefix, {
        maxSolutions: msg.maxSolutions,
        deadline: msg.deadline ? performance.now() + (msg.deadline - Date.now()) : 0,
        onNodes: (n) => self.postMessage({ type: 'nodes', job: msg.job, n }),
      });
      self.postMessage({ type: 'done', job: msg.job, task: msg.task, ...res });
    }
  } catch (e) {
    self.postMessage({ type: 'error', job: msg.job, message: String((e && e.message) || e) });
  }
};
