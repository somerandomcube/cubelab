// Your times and alg progress on every device, through one secret GitHub Gist on your own account (the
// same way, and with the same token, as the letter pairs). Off until you switch it on. merge.js decides
// what changes; this file reads and writes. Before a sync changes or removes times here, it keeps a copy.

import { store, save, emit, uid, toast } from '../state.js';
import { A, save as saveAlgs } from '../algs/store.js';
import { merge, toFiles, fromFiles, emptyShared, idle, INDEX } from './merge.js';

const CONF = 'cubelab.times.sync.v1', PAIRS = 'cubelab.pairs.sync.v1', API = 'https://api.github.com';
export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=CubeLab%20sync';
const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };
// a page that mustn't be touched right now (a solve is running) says so by cancelling this event
const busy = () => !document.dispatchEvent(new CustomEvent('sync-may', { cancelable: true }));
let again = false, own = false; // changed during a sync; the change is the sync's own
let conf = get(CONF), running = null, timer = 0, st = { state: conf.token ? 'waiting' : 'off', msg: '', at: conf.at || 0 };
const keep = () => { try { localStorage.setItem(CONF, JSON.stringify(conf)); } catch { /* storage off */ } };
const ears = new Set(), set = (x) => { st = { ...st, ...x }; ears.forEach((f) => f(st)); };
export const onStatus = (f) => { ears.add(f); f(st); return () => ears.delete(f); };
export const on = () => !!conf.token, login = () => conf.login || '', pairsToken = () => get(PAIRS).token || '', pairsLogin = () => get(PAIRS).login || '';

// ---------------------------------------------------------------- what this device remembers (IndexedDB: too big for localStorage)
const db = () => new Promise((ok, no) => { const r = indexedDB.open('cubelab-sync', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function kv(mode, f) { const d = await db(); try { return await new Promise((ok, no) => { const t = d.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); } }
const read = (k) => kv('readonly', (s) => s.get(k)), write = (k, v) => kv('readwrite', (s) => { s.put(v, k); });
const KEEP = 5;
async function backup() { const list = (await read('backups')) || []; list.push({ at: Date.now(), text: JSON.stringify(store) }); await write('backups', list.slice(-KEEP)); }
/** copies of your times from just before a sync changed something: [{ at, text }], newest first */
export const backups = async () => ((await read('backups').catch(() => null)) || []).slice().reverse();

// ---------------------------------------------------------------- GitHub
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
async function api(path, { method = 'GET', body, token = conf.token } = {}) {
  const r = await fetch(API + path, { method, cache: method === 'GET' ? 'no-cache' : 'no-store', headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) { let m = ''; try { m = (await r.json()).message || ''; } catch { /* no text */ } throw new HttpError(r.status, m || `GitHub said ${r.status}`); }
  return r.json();
}
const asBody = (files) => Object.fromEntries(Object.entries(files).map(([n, t]) => [n, t === null ? null : { content: t }]));
async function findGist(token) {
  for (let page = 1; page <= 10; page++) { const list = await api(`/gists?per_page=100&page=${page}`, { token }), hit = list.find((g) => g.files && g.files[INDEX]); if (hit) return hit.id; if (list.length < 100) break; }
  return (await api('/gists', { method: 'POST', token, body: { description: 'CubeLab times (kept in sync by the site, do not edit)', public: false, files: asBody(toFiles(emptyShared())) } })).id;
}
async function readGist() {
  const g = await api(`/gists/${conf.gist}`); if (g.truncated) throw new Error('The shared copy has too many files to read. Nothing was changed.');
  const files = {}; await Promise.all(Object.entries(g.files || {}).map(async ([n, f]) => { if (!f) return; if (!f.truncated) { files[n] = f.content; return; } const r = await fetch(f.raw_url); if (!r.ok) throw new HttpError(r.status, `Couldn’t read ${n}`); files[n] = await r.text(); }));
  return { files, stamp: g.updated_at + (g.history && g.history[0] ? g.history[0].version : '') };
}
function explain(e) {
  if (!navigator.onLine || e instanceof TypeError) return { state: 'offline', msg: 'Offline. Your times are safe here and go up when you’re back online.' };
  if (e.status === 401) return { state: 'error', msg: 'GitHub no longer accepts this token (it expired or was deleted). Switch sync off and on again with a new one.' };
  if (e.status === 403 || e.status === 404) return { state: 'error', msg: `GitHub refused (${e.message}). The token needs the “gist” scope.` };
  return { state: 'error', msg: e.message || 'Sync failed' };
}

// ---------------------------------------------------------------- one sync
const local = () => ({ sessions: store.order.map((sid) => ({ sid, ...store.sessions[sid] })), algs: A.cases || {} });
/** do here what merge() decided, in one go; the arrays stay the same objects, pages hold on to them */
function apply(res, was) {
  const t = res.todo; if (idle(t)) return; const times = t.add.length + t.set.length + t.drop.length + t.meta.length;
  if (times) {
    const by = new Map(Object.entries(res.map).map(([sid, key]) => [key, sid])), touched = new Set(), ids = new Set(Object.values(store.sessions).flatMap((s) => s.solves.map((x) => x.id)));
    for (const { key, solve } of t.add) {
      let sid = by.get(key); if (!sid) { const m = res.shared.sessions[key]; sid = store.sessions[key] ? `s${uid()}` : key; store.sessions[sid] = { name: m.name, event: m.event, solves: [], ...(m.sub ? { sub: m.sub } : {}) }; store.order.push(sid); by.set(key, sid); res.map[sid] = key; }
      const id = solve.id && !ids.has(solve.id) ? solve.id : uid(); ids.add(id); store.sessions[sid].solves.push({ ...solve, id }); touched.add(sid);
    }
    for (const { key, id, solve } of t.set) { const l = store.sessions[by.get(key)].solves, i = l.findIndex((x) => x.id === id); if (i >= 0) l[i] = { ...solve, id }; }
    for (const { key, id } of t.drop) { const l = store.sessions[by.get(key)].solves, i = l.findIndex((x) => x.id === id); if (i >= 0) l.splice(i, 1); }
    for (const { key, meta } of t.meta) { const s = store.sessions[by.get(key)]; delete s.sub; Object.assign(s, meta); }
    for (const sid of touched) store.sessions[sid].solves.sort((a, b) => a.ts - b.ts);
    for (const sid of new Set(t.drop.map((x) => by.get(x.key)))) if (!store.sessions[sid].solves.length && sid !== store.current && store.order.length > 1) { delete store.sessions[sid]; store.order = store.order.filter((x) => x !== sid); delete res.map[sid]; }
    if (!save()) { const old = JSON.parse(was); store.sessions = old.sessions; store.order = old.order; store.current = old.current; emit('sessions-changed'); emit('solves-changed'); throw new Error('This browser’s storage is full, so the times from your other devices don’t fit. Nothing was changed.'); }
    emit('sessions-changed'); emit('solves-changed');
    if (t.drop.length) toast(`${t.drop.length} time${t.drop.length === 1 ? '' : 's'} you deleted on another device ${t.drop.length === 1 ? 'was' : 'were'} removed here too`);
  }
  if (Object.keys(t.algs).length) { Object.assign(A.cases ||= {}, t.algs); saveAlgs(true); }
  document.dispatchEvent(new CustomEvent('synced'));
}
async function once() {
  if (!conf.gist) { conf.gist = await findGist(conf.token); keep(); }
  for (let go = 0; go < 4; go++) {
    let seen; try { seen = await readGist(); } catch (e) { if (e.status !== 404 || go) throw e; conf.gist = await findGist(conf.token); keep(); continue; } // the gist was deleted: find or make another
    const shared = fromFiles(seen.files); if (busy()) return false;
    // the base only counts for the store it was made with: wiped or replaced storage starts over (nothing is taken as deleted)
    const kept = await read('base').catch(() => null), base = kept && kept.mark && kept.mark === store.syncMark && kept.gist === conf.gist ? kept.base : null; if (busy()) return false;
    const was = JSON.stringify(store), res = merge(local(), base, shared), files = toFiles(res.shared), send = {};
    for (const [n, text] of Object.entries(files)) if (seen.files[n] !== text) send[n] = text;
    for (const n of Object.keys(seen.files)) if (/^cubelab-times-\d{4}-\d{2}\.json$/.test(n) && files[n] === undefined) send[n] = null;
    if (Object.keys(send).length) { const now = await readGist(); if (now.stamp !== seen.stamp) continue; } // another device was quicker: start again from its copy
    if (res.todo.set.length || res.todo.drop.length || res.todo.meta.length) await backup();
    if (busy()) return false; if (JSON.stringify(store) !== was) continue; // you did something meanwhile: start again with that in it
    own = true; try { apply(res, was); } finally { own = false; }
    if (Object.keys(send).length) await api(`/gists/${conf.gist}`, { method: 'PATCH', body: { files: asBody(send) } });
    const mark = store.syncMark || uid(); if (store.syncMark !== mark) { store.syncMark = mark; save(); }
    await write('base', { mark, gist: conf.gist, base: { ...res.base, map: res.map } }); return true;
  }
  throw new Error('Another device is syncing. Trying again soon.');
}
export function syncNow() {
  if (!conf.token) return Promise.resolve(); clearTimeout(timer); if (running) return running;
  if (busy()) { soon(5000); return Promise.resolve(); }
  const job = async () => { set({ state: 'syncing', msg: '' }); try { if ((await once()) === false) { soon(5000); return; } conf.at = Date.now(); keep(); set({ state: 'ok', msg: '', at: conf.at }); } catch (e) { console.warn(e); set(explain(e)); } };
  // one tab at a time
  running = (navigator.locks ? navigator.locks.request('cubelab-times-sync', { ifAvailable: true }, (l) => (l ? job() : soon(8000))) : job()).finally(() => { running = null; if (again) { again = false; soon(); } }); return running;
}
function soon(ms = 6000) { if (!conf.token) return; if (st.state !== 'syncing') set({ state: 'waiting' }); clearTimeout(timer); timer = setTimeout(syncNow, ms); }

/** switch it on with a token (or the one your letter pairs use) */
export async function connect(raw) {
  const token = String(raw || '').trim(); if (!token) throw new Error('Paste the token first');
  let user; try { user = await api('/user', { token }); } catch (e) { throw new Error(e.status === 401 ? 'GitHub doesn’t know that token. Check that you copied all of it.' : explain(e).msg); }
  const gist = await findGist(token).catch((e) => { throw new Error(explain(e).msg); }); conf = { token, gist, login: user.login, at: 0 }; keep(); start(); await syncNow(); if (st.state === 'error') throw new Error(st.msg);
}
export function disconnect() { conf = {}; try { localStorage.removeItem(CONF); } catch { /* fine */ } clearTimeout(timer); set({ state: 'off', msg: '', at: 0 }); }

let started = false;
export function start() {
  if (started) return; started = true;
  const changed = () => { if (own) return; if (running) again = true; else soon(); }; document.addEventListener('solves-changed', changed); document.addEventListener('sessions-changed', changed); document.addEventListener('algs-changed', () => soon(15000));
  addEventListener('storage', (e) => { if (e.key === CONF) { conf = get(CONF); set({ state: conf.token ? 'waiting' : 'off', msg: '', at: conf.at || 0 }); } }); addEventListener('online', () => soon(500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (st.state === 'waiting') syncNow(); } else if (Date.now() - (st.at || 0) > 20e3) syncNow(); });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 3 * 60e3); if (conf.token) soon(1500);
}
