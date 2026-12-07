// Camera Cube clips in IndexedDB (this browser only; nothing is ever uploaded).
//   clips: { id (= the solve's id), blob, t0, startOffsetMs, width, height, codec, frames, dropped,
//            bytes, durationMs, createdAt, pinned }
//   obs:   { id, obs } — the decoder observations of the attempt (for the correction editor)
// The newest KEEP unpinned clips are kept; older unpinned ones are removed. Pinned clips stay.

export const KEEP = 30;

export function openDb(name = 'cubelab-camera') {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('clips')) db.createObjectStore('clips', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('obs')) db.createObjectStore('obs', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const tx = (db, stores, mode, fn) => new Promise((resolve, reject) => {
  const t = db.transaction(stores, mode);
  let out;
  t.oncomplete = () => resolve(out);
  t.onerror = () => reject(t.error);
  t.onabort = () => reject(t.error);
  out = fn(t);
});
const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export class ClipStore {
  constructor(name) { this.name = name; this.dbP = null; }
  db() { return (this.dbP ||= openDb(this.name)); }

  async put(clip, obs = null) {
    const db = await this.db();
    await tx(db, ['clips', 'obs'], 'readwrite', (t) => {
      t.objectStore('clips').put({ pinned: false, createdAt: Date.now(), ...clip });
      if (obs) t.objectStore('obs').put({ id: clip.id, obs });
    });
    await this.evict();
  }

  async get(id) { const db = await this.db(); return req(db.transaction('clips').objectStore('clips').get(id)); }
  async getObs(id) { const db = await this.db(); const r = await req(db.transaction('obs').objectStore('obs').get(id)); return r ? r.obs : null; }

  /** Metadata of every clip (no video data is read), newest first. */
  async list() {
    const db = await this.db();
    const all = await req(db.transaction('clips').objectStore('clips').getAll());
    return all.map(({ blob, ...m }) => ({ ...m, bytes: m.bytes ?? (blob ? blob.size : 0) })).sort((a, b) => b.createdAt - a.createdAt);
  }

  async setPinned(id, pinned) {
    const db = await this.db();
    await tx(db, ['clips'], 'readwrite', (t) => {
      const s = t.objectStore('clips');
      const r = s.get(id);
      r.onsuccess = () => { if (r.result) s.put({ ...r.result, pinned }); };
    });
  }

  async delete(id) {
    const db = await this.db();
    await tx(db, ['clips', 'obs'], 'readwrite', (t) => { t.objectStore('clips').delete(id); t.objectStore('obs').delete(id); });
  }

  /** Keep the newest `keep` unpinned clips; returns how many were removed. */
  async evict(keep = KEEP) {
    const old = (await this.list()).filter((c) => !c.pinned).slice(keep);
    for (const c of old) await this.delete(c.id);
    return old.length;
  }
}

/** Ask the browser not to evict our storage, and report usage. */
export async function storageInfo() {
  const out = { persisted: null, usage: null, quota: null };
  try { if (navigator.storage && navigator.storage.persist) out.persisted = await navigator.storage.persist(); } catch { /* ignore */ }
  try { if (navigator.storage && navigator.storage.estimate) Object.assign(out, await navigator.storage.estimate()); } catch { /* ignore */ }
  return out;
}
