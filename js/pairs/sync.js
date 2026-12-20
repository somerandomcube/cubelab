// Letter-pair words in the cloud: one secret GitHub Gist on the user's account holds every
// word the user changed, so the phone and the PC see the same words (no server of our own).
// Each device keeps a GitHub token with only the "gist" scope in localStorage. The gist is
// found again by its file name, so a second device only needs a token.
//
// Sync = download, merge word by word (newer change wins, store.js), upload if this device
// had something newer. It runs on load, a moment after each edit, when the page comes back
// into view or online, and every minute while the page is open.

import { onLocalEdit, cloudWords, applyCloud } from './store.js';

const CONF = 'cubelab.pairs.sync.v1';
const FILE = 'cubelab-letter-pairs.json';
const API = 'https://api.github.com';
export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=CubeLab%20letter%20pairs';

const readConf = () => {
  try { return JSON.parse(localStorage.getItem(CONF) || '{}') || {}; } catch { return {}; }
};
let conf = readConf();
const saveConf = () => { try { localStorage.setItem(CONF, JSON.stringify(conf)); } catch { /* ignore */ } };

// state: off | syncing | ok | waiting (edit not uploaded yet) | offline | error
let st = { state: conf.token ? 'waiting' : 'off', msg: '', at: conf.at || 0 };
const listeners = new Set();
export const onStatus = (f) => { listeners.add(f); f(st); return () => listeners.delete(f); };
export const status = () => st;
export const connected = () => !!conf.token;
export const login = () => conf.login || '';
const set = (s) => { st = { ...st, ...s }; listeners.forEach((f) => f(st)); };

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
async function api(path, { method = 'GET', body, keepalive = false, token = conf.token } = {}) {
  const r = await fetch(API + path, {
    method,
    cache: 'no-store',
    keepalive,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json()).message || ''; } catch { /* ignore */ }
    throw new HttpError(r.status, msg || `GitHub said ${r.status}`);
  }
  return r.status === 204 ? null : r.json();
}

const payload = () => JSON.stringify({ app: 'cubelab-letter-pairs', v: 1, words: cloudWords() });

async function findGist(token) {
  for (let page = 1; page <= 10; page++) {
    const list = await api(`/gists?per_page=100&page=${page}`, { token });
    const hit = list.find((g) => g.files && g.files[FILE]);
    if (hit) return hit.id;
    if (list.length < 100) break;
  }
  const made = await api('/gists', {
    method: 'POST',
    token,
    body: { description: 'CubeLab letter pairs (kept in sync by the site, do not rename the file)', public: false, files: { [FILE]: { content: payload() } } },
  });
  return made.id;
}

async function readGist() {
  const g = await api(`/gists/${conf.gist}`);
  const f = g.files && g.files[FILE];
  if (!f) return {};
  let text = f.content;
  if (f.truncated) {
    const r = await fetch(f.raw_url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`GitHub didn’t send the shared words (${r.status}). Nothing was changed.`);
    text = await r.text();
  }
  if (!text.trim()) return {};
  // read as empty, it would be overwritten with only the words of this device
  try { return JSON.parse(text).words || {}; } catch { throw new Error('The shared words can’t be read. Nothing was changed.'); }
}

function explain(e) {
  if (!navigator.onLine || e instanceof TypeError) return { state: 'offline', msg: 'Offline: changes are saved here and go up when you are back online' };
  if (e.status === 401) return { state: 'error', msg: 'GitHub no longer accepts this token (expired or deleted). Connect again with a new one.' };
  if (e.status === 403 || e.status === 404) return { state: 'error', msg: `GitHub refused (${e.message}). The token needs the “gist” scope.` };
  return { state: 'error', msg: e.message || 'Sync failed' };
}

let running = null, again = false, timer = 0;
export function syncNow({ keepalive = false } = {}) {
  if (!conf.token) return Promise.resolve();
  clearTimeout(timer);
  if (running) { again = true; return running; }
  running = (async () => {
    set({ state: 'syncing', msg: '' });
    try {
      if (!conf.gist) { conf.gist = await findGist(conf.token); saveConf(); }
      let remote;
      try { remote = await readGist(); } catch (e) {
        if (e.status !== 404) throw e;
        conf.gist = await findGist(conf.token); // gist was deleted: find or make a new one
        saveConf();
        remote = await readGist();
      }
      if (applyCloud(remote)) {
        await api(`/gists/${conf.gist}`, { method: 'PATCH', keepalive, body: { files: { [FILE]: { content: payload() } } } });
      }
      conf.at = Date.now();
      saveConf();
      set({ state: 'ok', msg: '', at: conf.at });
    } catch (e) {
      set(explain(e));
    }
  })().finally(() => {
    running = null;
    if (again) { again = false; syncNow(); }
  });
  return running;
}

// a moment after typing stops
function soon() {
  if (!conf.token) return;
  set({ state: 'waiting', msg: '' });
  clearTimeout(timer);
  timer = setTimeout(syncNow, 1500);
}

export async function connect(raw) {
  const token = String(raw || '').trim();
  if (!token) throw new Error('Paste the token first');
  let user;
  try { user = await api('/user', { token }); } catch (e) {
    throw new Error(e.status === 401 ? 'GitHub does not know that token. Check you copied all of it.' : explain(e).msg);
  }
  const gist = await findGist(token).catch((e) => { throw new Error(explain(e).msg); });
  conf = { token, gist, login: user.login, at: 0 };
  saveConf();
  await syncNow();
  if (st.state === 'error') throw new Error(st.msg);
}

export function disconnect() {
  conf = {};
  try { localStorage.removeItem(CONF); } catch { /* ignore */ }
  clearTimeout(timer);
  set({ state: 'off', msg: '', at: 0 });
}

let started = false;
export function start() {
  if (started) return;
  started = true;
  onLocalEdit(soon);
  addEventListener('storage', (e) => { if (e.key === CONF) { conf = readConf(); if (!conf.token) set({ state: 'off', msg: '' }); } });
  addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => {
    if (!conf.token) return;
    // leaving the page (phone app switch, tab close): send what is waiting now
    if (document.visibilityState === 'hidden') { if (st.state === 'waiting') syncNow({ keepalive: true }); } else if (Date.now() - (st.at || 0) > 10e3) syncNow();
  });
  setInterval(() => { if (conf.token && document.visibilityState === 'visible') syncNow(); }, 60e3);
  if (conf.token) syncNow();
}
