// The Android app around the page (tools/android-app): what a phone's browser won't do. The page knocks and gets a
// line back, one per page. It carries JSON: the cube in the words of the cube helper (helper.js), and a few things
// for the phone itself. In a browser `app` is null and nothing here runs.

const inside = /\bCubeLabApp\/\d/.test(navigator.userAgent) && !!globalThis.CubeLabKnock;
let port = null, n = 0, line = null;
const early = [], jobs = new Map();
const tell = (m) => { const t = JSON.stringify(m); if (port) port.postMessage(t); else early.push(t); };
function hear(e) {
  const m = JSON.parse(e.data);
  if (m.s) { if (line && line.s === m.s) line.onmessage({ data: e.data }); return; }
  const j = jobs.get(m.id); if (m.ev !== 'file' || !j) return;
  jobs.delete(m.id); if (m.msg) j.reject(new Error(m.msg)); else j.resolve();
}
const ask = (m) => new Promise((resolve, reject) => { const id = ++n; jobs.set(id, { resolve, reject }); tell({ ...m, id }); });

/** a line to the cube that looks like helper.js's WebSocket */
function cubeLine() {
  if (line) line.close();
  const me = { s: ++n, readyState: 1, onmessage() {}, onclose() {}, send(t) { tell({ ...JSON.parse(t), s: me.s }); },
    close() { if (me.readyState === 3) return; me.readyState = 3; if (line === me) line = null; tell({ op: 'close', s: me.s }); setTimeout(() => me.onclose()); } };
  line = me; return me;
}

const PART = 3 << 18; // three bytes make four letters, so a piece never ends inside a group
const text = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
let queue = Promise.resolve();
/** to Downloads, or with share to another app */
function put(blob, name, more = {}) {
  const go = async () => {
    await ask({ op: 'file', name, type: blob.type, ...more });
    for (let i = 0; i < blob.size; i += PART) await ask({ op: 'part', data: await text(blob.slice(i, i + PART)) });
    await ask({ op: 'end' });
  };
  const p = queue.then(go); queue = p.catch(() => {}); return p;
}

export const app = inside ? { cubeLine, put, awake: (on) => tell({ op: 'awake', on }), theme: (light) => tell({ op: 'theme', light }), say: (t) => tell({ op: 'say', text: t }) } : null;

if (inside) {
  addEventListener('message', (e) => { // from Android there is no window behind it, and that is how it differs from any other page's
    if (e.data !== 'cubelab-app' || e.source || !e.ports[0]) return;
    port = e.ports[0]; port.onmessage = hear; for (const t of early.splice(0)) port.postMessage(t);
  });
  window.CubeLabKnock.knock();
  // <a download> does nothing in an app: hand the file over
  const click = HTMLAnchorElement.prototype.click;
  const saves = (a) => { if (!a.hasAttribute('download') || !/^(blob|data):/.test(a.href)) return false; fetch(a.href).then((r) => r.blob()).then((b) => put(b, a.download || 'cubelab')).catch((x) => { console.error(x); alert(`The file couldn’t be saved: ${x.message}`); }); return true; };
  HTMLAnchorElement.prototype.click = function () { if (!saves(this)) click.call(this); };
  document.addEventListener('click', (e) => { const a = e.target.closest?.('a[download]'); if (a && saves(a)) e.preventDefault(); }, true);
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!d && Array.isArray(d.files) && d.files.length === 1 });
  Object.defineProperty(navigator, 'share', { configurable: true, value: ({ files, text: t = '' }) => put(files[0], files[0].name, { share: true, text: t }) });
}
