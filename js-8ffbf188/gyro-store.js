// How the cube was tilted in a recorded solve (bt.g, see js/smart/gyro.js), when the times' own storage has no room for
// it: a browser keeps only about 5 million characters there, and far more here (IndexedDB). By solve id; nothing else in
// the solve changes. A page that shows a solve asks withGyro(solve) first.

const DB = 'cubelab-gyro', ST = 'tilt', here = new Map(); let db = null;
const open = () => (db ||= new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onerror = () => rej(r.error);
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; r.result.onclose = () => { db = null; }; res(r.result); };
}).catch((e) => { db = null; throw e; }));

/** keep these: [[solve id, bt.g]] → true once they are on disk, false if this browser won't */
export async function keepGyro(list) {
  for (const [id, g] of list) here.set(id, g);
  try { const d = await open(); await new Promise((res, rej) => { const t = d.transaction(ST, 'readwrite'); for (const [id, g] of list) t.objectStore(ST).put(g, id); t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error); }); return true; } catch (e) { console.warn('the cube’s tilt could not be kept', e); return false; }
}
/** the solve with its tilt, wherever that was kept (the solve itself if there is none) */
export async function withGyro(solve) {
  if (!solve || !solve.bt || solve.bt.g) return solve;
  let g = here.get(solve.id);
  if (!g) try { const d = await open(); g = await new Promise((res, rej) => { const r = d.transaction(ST).objectStore(ST).get(solve.id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); } catch { /* no storage here */ }
  return typeof g === 'string' && g ? { ...solve, bt: { ...solve.bt, g } } : solve;
}
