// Everything the trainer keeps, in IndexedDB on this device.
//   reviews  one entry per attempt, only ever added to
//   cases    { id, main: the alg you use, own: [algs you added] }
//   settings { id, value }          days, solves: for the daily session and the real solves

const NAME = 'cubelab.zbll', STORES = ['reviews', 'cases', 'solves', 'days', 'settings'];
const ask = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
// Nothing is made until there is something to keep. A page left just while its storage is being made gets
// frozen with the job half done, and the next page has to wait for it.
let open = null, gone = false;
async function start() {
  const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => { for (const s of STORES) r.result.createObjectStore(s, { keyPath: 'id' }); };
  const d = await ask(r); d.onversionchange = () => { d.close(); open = null; }; d.onclose = () => { open = null; }; if (gone) { d.close(); open = null; } return d;
}
const db = () => (open ||= start().catch((e) => { open = null; throw e; }));
addEventListener('pagehide', () => { gone = true; if (open) open.then((d) => { d.close(); open = null; }).catch(() => {}); });
addEventListener('pageshow', () => { gone = false; });
const made = async () => open !== null || !indexedDB.databases || (await indexedDB.databases()).some((d) => d.name === NAME);

export const all = async (store) => ((await made()) ? ask((await db()).transaction(store).objectStore(store).getAll()) : []);
export const put = async (store, x) => { const t = (await db()).transaction(store, 'readwrite'); t.objectStore(store).put(x); return new Promise((ok, no) => { t.oncomplete = () => ok(x); t.onerror = t.onabort = () => no(t.error); }); };
export const setting = async (id, value) => (value === undefined ? ((await made()) ? (await ask((await db()).transaction('settings').objectStore('settings').get(id))) || {} : {}).value : put('settings', { id, value }));
/** ask the browser not to clear it when space runs low */
export const keep = () => { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch { /* it decides */ } };
