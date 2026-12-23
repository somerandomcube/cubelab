// The folder the recordings go into. Picked once: the browser remembers it (IndexedDB), and on later visits only asks
// whether the page may write there again. Browsers without folders get ordinary downloads.

const DB = 'cubelab-record', STORE = 'kv';
const idb = (mode, f) => new Promise((resolve, reject) => {
  const o = indexedDB.open(DB, 1);
  o.onupgradeneeded = () => o.result.createObjectStore(STORE);
  o.onerror = () => reject(o.error);
  o.onsuccess = () => { const t = o.result.transaction(STORE, mode), r = f(t.objectStore(STORE)); t.oncomplete = () => { o.result.close(); resolve(r.result); }; t.onerror = t.onabort = () => { o.result.close(); reject(t.error); }; };
});

let dir = null, known = null;
export const canPick = () => typeof globalThis.showDirectoryPicker === 'function';
/** { name, ready } of the folder in use or remembered, or null */
export const current = () => (dir ? { name: dir.name, ready: true } : known ? { name: known.name, ready: false } : null);

/** the folder of last time: usable at once, or after one more click (use) */
export async function remember() {
  if (!canPick()) return null;
  try { known = (await idb('readonly', (s) => s.get('dir'))) || null; if (known && (await known.queryPermission({ mode: 'readwrite' })) === 'granted') dir = known; } catch { known = null; }
  return current();
}
/** From a click: the remembered folder again, or a new one. Returns its name; null when you closed the window. */
export async function choose(another = false) {
  if (known && !another) { try { if ((await known.requestPermission({ mode: 'readwrite' })) === 'granted') { dir = known; return dir.name; } } catch { /* it's gone: pick a new one */ } }
  let d; try { d = await globalThis.showDirectoryPicker({ id: 'cubelab-clips', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
  dir = known = d; idb('readwrite', (s) => s.put(d, 'dir')).catch(() => { /* then you pick it again next time */ });
  return d.name;
}

const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); };
/** Returns 'folder' or 'download'. Throws when the folder can't be written to (after offering a download). */
export async function write(blob, name) {
  if (!dir) { download(blob, name); return 'download'; }
  try {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(blob); await w.close(); return 'folder';
  } catch (e) { download(blob, name); throw new Error(`Couldn’t write to “${dir.name}” (${e.message}). Is that disk full? This clip was offered as a download instead.`); }
}
/** Take one recording's files away again. */
export async function remove(names) { if (!dir) return false; for (const n of names) await dir.removeEntry(n).catch((e) => { if (e.name !== 'NotFoundError') throw e; }); return true; }
