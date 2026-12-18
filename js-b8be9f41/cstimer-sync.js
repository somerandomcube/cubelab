// Import your csTimer data from csTimer's own server, the way csTimer's
// Export → "Import from server (csTimer)" does it.
//
// csTimer keeps uploads at https://cstimer.net/userdata2.php under an id: either the user ID you typed
// ("Export to server") or, after "Login using WCA account", a csTimer token tied to your WCA account.
// That server answers other sites (Access-Control-Allow-Origin: *), so CubeLab reads it directly.
//
// The WCA sign-in itself can't happen here: csTimer's WCA app only sends people back to cstimer.net.
// So linking is done once from cstimer.net: a bookmark run there passes the token over to this page
// (postMessage, never in a URL). After that, "Import from WCA account" is one click, like csTimer.
//
// An upload: { retcode, data: LZString(JSON meta) }, meta.sessionN = [sha256 hashes of 1000-solve
// slices]; each "slice<hash>" is LZString(JSON solves). Fetched with { id, ids: "slice…,slice…" }.

let LZString = null; // loaded with the first download, the timer never waits for it

const API = 'https://cstimer.net/userdata2.php';
const KEY = 'cubelab.cstimer.v1';
const CSTIMER = /^https:\/\/(www\.)?cstimer\.net$/;
export const LINK_HASH = '#cstimer-link';

export function account() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
function setAccount(a) {
  try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* ignore */ }
  document.dispatchEvent(new CustomEvent('cstimer-account'));
}
export function unlink() {
  const a = account();
  delete a.token; delete a.wcaId; delete a.name;
  setAccount(a);
}
export function rememberId(id) { const a = account(); a.id = id; setAccount(a); }
export function noteImport(info) { const a = account(); a.last = { at: Date.now(), ...info }; setAccount(a); }

export const validId = (id) => /^[A-Za-z0-9]+$/.test(id || '');

async function post(params) {
  // form-encoded POST = a "simple" request, so the browser sends no preflight
  const r = await fetch(API, { method: 'POST', body: new URLSearchParams(params) });
  if (!r.ok) throw new Error(`csTimer server answered ${r.status}`);
  const j = await r.json();
  return j;
}
const unpack = (s) => {
  const t = LZString.decompressFromEncodedURIComponent(s);
  if (t == null || t === '') throw new Error('csTimer sent data this page could not read');
  return JSON.parse(t);
};

// What the server has for this id: [{ nsolv, size, modifiedTime }], newest first.
export async function uploads(id) {
  const v = await post({ id, cnt: 1 });
  if (v.retcode !== 0) throw new Error(v.reason || `csTimer error ${v.retcode}`);
  const n = ~~v.data;
  const files = Array.isArray(v.files) ? v.files : [];
  while (files.length < n) files.push({});
  return files.slice(0, n);
}

// The whole csTimer export object of one upload (offset 0 = the newest).
export async function download(id, offset = 0, onProgress = () => {}) {
  LZString ||= (await import('./lib/lz-string.js')).default;
  onProgress('Downloading the session list…');
  const v = await post({ id, offset });
  if (v.retcode === 404) throw new Error('Nothing saved on the csTimer server for this account yet');
  if (v.retcode !== 0) throw new Error(v.reason || `csTimer error ${v.retcode}`);
  const meta = unpack(v.data);
  const out = {};
  const want = []; // [sliceKey, session key]
  for (const [key, val] of Object.entries(meta)) {
    if (!key.startsWith('session') || !Array.isArray(val) || !val.length || Array.isArray(val[0])) { out[key] = val; continue; }
    out[key] = [];
    for (const h of val) want.push([`slice${h}`, key]);
  }
  const got = {};
  const keys = [...new Set(want.map((w) => w[0]))];
  for (let i = 0; i < keys.length; i += 20) {
    onProgress(`Downloading solves… ${Math.min(i + 20, keys.length)}/${keys.length}`);
    const part = keys.slice(i, i + 20);
    const r = await post({ id, ids: part.join(',') });
    if (r.retcode !== 0) throw new Error(r.reason || `csTimer error ${r.retcode}`);
    Object.assign(got, r.datas || {});
  }
  for (const [k, sess] of want) {
    if (!(k in got)) throw new Error('csTimer\'s upload is incomplete (a slice is missing)');
    out[sess].push(...unpack(got[k]));
  }
  return out;
}

// ------------------------------------------------------------------ linking from cstimer.net

// A bookmark for cstimer.net: reads csTimer's own login (localStorage wcaData / locData), opens
// this page and hands it the token once the page asks for it.
export function bookmarklet(target) {
  const origin = new URL(target).origin;
  const code = `(function(){var o=${JSON.stringify(origin)},u=${JSON.stringify(target + LINK_HASH)},w={},l={};`
    + 'try{w=JSON.parse(localStorage.wcaData||"{}");l=JSON.parse(localStorage.locData||"{}")}catch(e){}'
    + 'var m=w.wca_me||{};'
    + 'if(location.hostname.replace(/^www\\./,"")!=="cstimer.net"){alert("CubeLab: click this bookmark while you are on cstimer.net.");return}'
    + 'if(!w.cstimer_token&&!l.id){alert("CubeLab: log in first. In csTimer open Export and click Login using WCA account, then click this bookmark again.");return}'
    + 'addEventListener("message",function f(e){if(e.origin===o&&e.data==="cubelab-cstimer-ready"){e.source.postMessage({cubelabCstimer:1,token:w.cstimer_token||"",id:l.id||"",wcaId:m.wca_id||"",name:m.name||""},o);removeEventListener("message",f)}});'
    + 'if(!open(u))alert("CubeLab: allow pop-ups for cstimer.net, then click again.")})()';
  return 'javascript:' + encodeURIComponent(code);
}

// On the page the bookmark opened: ask cstimer.net (our opener) for the token.
// Resolves with the saved account, or null when this page wasn't opened that way.
export function receiveLink() {
  if (location.hash !== LINK_HASH) return Promise.resolve(null);
  history.replaceState(null, '', location.pathname + location.search);
  if (!window.opener) return Promise.resolve(null);
  return new Promise((resolve) => {
    let tries = 0;
    const ask = setInterval(() => {
      if (++tries > 40) { clearInterval(ask); removeEventListener('message', on); resolve(null); return; }
      try { window.opener.postMessage('cubelab-cstimer-ready', '*'); } catch { /* opener gone */ }
    }, 250);
    function on(e) {
      if (!CSTIMER.test(e.origin) || !e.data || e.data.cubelabCstimer !== 1) return;
      clearInterval(ask);
      removeEventListener('message', on);
      const d = e.data;
      const a = account();
      if (validId(d.token)) Object.assign(a, { token: d.token, wcaId: String(d.wcaId || ''), name: String(d.name || '') });
      if (validId(d.id) && !a.id) a.id = d.id;
      setAccount(a);
      resolve(a);
    }
    addEventListener('message', on);
  });
}
