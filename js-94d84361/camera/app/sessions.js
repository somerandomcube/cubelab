// Camera Cube solves → CubeLab's 3×3 session (the same localStorage store as the main timer).
// Re-reads the store right before writing, so a timer page open in another tab can't be
// overwritten with stale data (and js/state.js picks the change up through the 'storage' event).

const KEY = 'cubelab.v1';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Adds { ms, scr, camera } as a 3×3 solve; returns the saved solve or null. */
export function addCameraSolve({ ms, scr, camera }) {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : { current: '333', quota: 50, sessions: {} };
    if (!data.sessions) data.sessions = {};
    if (!data.sessions['333']) data.sessions['333'] = { solves: [] };
    // recon stays empty: it's yours to write; the camera's own moves are kept under `camera`
    const solve = { id: uid(), ms, pen: 0, scr: scr || '', ts: Date.now(), recon: '', camera };
    data.sessions['333'].solves.push(solve);
    localStorage.setItem(KEY, JSON.stringify(data));
    return solve;
  } catch { return null; }
}

/** Merge `patch` into a saved solve's `camera` record (re-read before write). */
export function updateCameraSolve(id, patch) {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '{}');
    const s = ((data.sessions && data.sessions['333'] && data.sessions['333'].solves) || []).find((x) => x.id === id);
    if (!s || !s.camera) return false;
    Object.assign(s.camera, patch);
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch { return false; }
}

/** The 3×3 session's camera solves (newest last). */
export function cameraSolves() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '{}');
    return ((data.sessions && data.sessions['333'] && data.sessions['333'].solves) || []).filter((s) => s.camera);
  } catch { return []; }
}
