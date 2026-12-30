// Persistent timer state (localStorage) + shared helpers.
//
// Storage shape (key cubelab.v1, kept so older pages and Camera Cube still read it):
//   { v: 2, current: sessionId, order: [sessionId…],
//     sessions: { [id]: { name, event, solves: [{ id, ms, pen: 0|2|'dnf', scr, ts, comment?, recon? }] } } }
// Version 1 keyed sessions by event id; those ids are kept as session ids on upgrade.

import { keepGyro } from './gyro-store.js';

export const EVENTS = [
  { id: '333',   name: '3×3',        puzzle: '3x3x3',    cs: '333' },
  { id: '222',   name: '2×2',        puzzle: '2x2x2',    cs: '222so' },
  { id: '444',   name: '4×4',        puzzle: '4x4x4',    cs: '444wca' },
  { id: '555',   name: '5×5',        puzzle: '5x5x5',    cs: '555wca' },
  { id: '666',   name: '6×6',        puzzle: '6x6x6',    cs: '666wca' },
  { id: '777',   name: '7×7',        puzzle: '7x7x7',    cs: '777wca' },
  { id: '333oh', name: '3×3 OH',     puzzle: '3x3x3',    cs: '333oh',  scr: '333' },
  { id: '333bf', name: '3BLD',       puzzle: '3x3x3',    cs: '333ni' },
  { id: '444bf', name: '4BLD',       puzzle: '4x4x4',    cs: '444bld' },
  { id: '555bf', name: '5BLD',       puzzle: '5x5x5',    cs: '555bld' },
  { id: '333fm', name: 'FMC',        puzzle: '3x3x3',    cs: '333fm' },
  { id: 'clock', name: 'Clock',      puzzle: 'clock',    cs: 'clkwca' },
  { id: 'minx',  name: 'Megaminx',   puzzle: 'megaminx', cs: 'mgmp' },
  { id: 'pyram', name: 'Pyraminx',   puzzle: 'pyraminx', cs: 'pyrso' },
  { id: 'skewb', name: 'Skewb',      puzzle: 'skewb',    cs: 'skbso' },
  { id: 'sq1',   name: 'Square-1',   puzzle: 'square1',  cs: 'sqrs' },
  { id: 'fto',   name: 'FTO',        puzzle: 'fto',      cs: 'ftoso' },
];

// case scrambles (js/smart/sets.js) and csTimer's names for them
export const SUBS = { ll: 'll', pll: 'pll', oll: 'oll', zbll: 'zbll', lsll: 'lsll2', f2l: 'f2l', edges: 'edges', corners: 'corners' };
const subFromCs = (t) => Object.keys(SUBS).find((k) => SUBS[k] === t);

export const eventById = (id) => EVENTS.find((e) => e.id === id) || EVENTS[0];

const KEY = 'cubelab.v1';

function blank() {
  return { v: 2, current: '333', order: ['333'], sessions: { 333: { name: '3×3', event: '333', solves: [] } } };
}

// v1 → v2: every key was an event id; give it a name and an event.
function upgrade(data) {
  if (!data || !data.sessions) return blank();
  for (const [id, s] of Object.entries(data.sessions)) {
    if (!s.event) s.event = EVENTS.some((e) => e.id === id) ? id : '333';
    if (!s.name) s.name = eventById(s.event).name;
    if (!Array.isArray(s.solves)) s.solves = [];
  }
  // v1 created an empty session for every event the user ever opened: drop those.
  if (data.v !== 2) {
    for (const [id, s] of Object.entries(data.sessions)) if (!s.solves.length && id !== data.current) delete data.sessions[id];
  }
  const ids = Object.keys(data.sessions);
  data.order = (data.order || []).filter((id) => data.sessions[id]);
  for (const id of ids) if (!data.order.includes(id)) data.order.push(id);
  if (!data.sessions[data.current]) data.current = data.order[0];
  if (!data.order.length) return blank();
  data.v = 2;
  delete data.quota; // the old daily-streak target
  return data;
}

const RESCUE = KEY + '.rescue';
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    if (raw) return upgrade(JSON.parse(raw));
  } catch (e) {
    console.warn('the saved times could not be read', e);
    if (raw) rescue(raw);
  }
  return blank();
}
/** Times that can't be read are put aside before the next save writes over them. */
function rescue(raw) {
  try { localStorage.setItem(RESCUE, raw); } catch { // no room for a second copy: move it
    try { localStorage.removeItem(KEY); localStorage.setItem(RESCUE, raw); } catch { /* the file below is what is left */ }
  }
  const get = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' })); a.download = 'cubelab-times-rescue.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  setTimeout(() => toast('Your saved times couldn’t be read. They are kept: save them as a file.', { label: 'Save file', run: get }, 60000), 0);
}

export const store = load();

/** Is there room for extras like the gyro? A browser keeps about 5 million characters per site; the times themselves come first. */
const roomy = () => { try { return (localStorage.getItem(KEY) || '').length < 3.5e6; } catch { return false; } };
const put = () => localStorage.setItem(KEY, JSON.stringify(store));
export function save() {
  try { put(); return true; } catch (e) {
    // full: how the cube was tilted (the gyro) in the oldest solves moves out, so that a time is never what gets lost
    const old = /quota/i.test(e.name) ? allSolves().filter((s) => s.bt?.g).sort((a, b) => a.ts - b.ts) : [], gone = [];
    while (old.length) {
      for (const s of old.splice(0, Math.max(50, old.length >> 2))) { gone.push([s, s.bt.g]); delete s.bt.g; }
      try { put(); keepGyro(gone.map(([s, g]) => [s.id, g])).then((kept) => { if (!kept) toast(`Storage was full: ${gone.length} of your oldest solves replay without the cube’s tilt now. All times and turns are there.`); }); return true; } catch { /* more */ }
    }
    for (const [s, g] of gone) s.bt.g = g; // it didn't help
    toast('Could not save: browser storage is full or blocked. Export your times to keep them.'); console.warn(e); return false;
  }
}

// Another tab or page (Camera Cube) wrote the store: take its version, so this tab never saves
// stale data over it.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  try {
    const data = upgrade(JSON.parse(e.newValue));
    store.sessions = data.sessions;
    store.order = data.order;
    store.syncMark = data.syncMark;
    if (!store.sessions[store.current]) store.current = data.current;
    emit('solves-changed');
    emit('sessions-changed');
  } catch { /* ignore */ }
});

export function session(id = store.current) {
  if (!store.sessions[id]) {
    const ev = EVENTS.some((e) => e.id === id) ? id : '333';
    store.sessions[id] = { name: eventById(ev).name, event: ev, solves: [] };
    store.order.push(id);
  }
  return store.sessions[id];
}

export const sessionEvent = (id = store.current) => eventById(session(id).event);
export const sessionList = () => store.order.map((id) => ({ id, ...store.sessions[id] }));

export function createSession(name, event, sub = null) {
  const id = 's' + uid();
  store.sessions[id] = { name: name || eventById(event).name, event, solves: [] };
  if (sub) store.sessions[id].sub = sub;
  store.order.push(id);
  save();
  emit('sessions-changed');
  return id;
}

export function renameSession(id, name) {
  session(id).name = name;
  save();
  emit('sessions-changed');
}

export function setSessionEvent(id, event, sub = null) {
  session(id).event = event;
  if (sub) session(id).sub = sub; else delete session(id).sub;
  save();
  emit('sessions-changed');
}

export function deleteSession(id) {
  delete store.sessions[id];
  store.order = store.order.filter((x) => x !== id);
  if (!store.order.length) Object.assign(store, blank());
  if (!store.sessions[store.current]) store.current = store.order[0];
  save();
  emit('sessions-changed');
  emit('solves-changed');
}

export function emit(name, detail) {
  document.dispatchEvent(new CustomEvent(name, { detail }));
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** little room left: the tilt goes to the bigger storage (gyro-store.js), the solve keeps its turns */
function lighter(solve) { if (solve.bt?.g && !roomy()) { keepGyro([[solve.id, solve.bt.g]]); delete solve.bt.g; } }

export function addSolve(solve, sid = store.current) {
  lighter(solve);
  session(sid).solves.push(solve);
  save();
  emit('solves-changed');
}

export function updateSolve(sid, solveId, patch) {
  const s = session(sid).solves.find((x) => x.id === solveId);
  if (s) { Object.assign(s, patch); if (patch.bt) lighter(s); save(); emit('solves-changed'); }
}

export function deleteSolve(sid, solveId) {
  const list = session(sid).solves;
  const i = list.findIndex((x) => x.id === solveId);
  if (i >= 0) { const [gone] = list.splice(i, 1); save(); emit('solves-changed'); return { solve: gone, index: i }; }
  return null;
}

export function restoreSolve(sid, solve, index) {
  session(sid).solves.splice(index, 0, solve);
  save();
  emit('solves-changed');
}

export function allSolves() {
  return Object.values(store.sessions).flatMap((s) => s.solves);
}

// --- time formatting / stats ---

export function fmtClock(ms, digits = 2) {
  if (ms === Infinity) return 'DNF';
  const unit = digits === 3 ? 1 : 10;
  const t = Math.floor(ms / unit);
  const per = digits === 3 ? 1000 : 100;
  const s = Math.floor(t / per);
  const frac = String(t % per).padStart(digits, '0');
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h) return `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${frac}`;
  return m ? `${m}:${String(s % 60).padStart(2, '0')}.${frac}` : `${s % 60}.${frac}`;
}

// effective time in ms; Infinity for DNF
export const effMs = (solve) =>
  solve.pen === 'dnf' ? Infinity : solve.ms + (solve.pen === 2 ? 2000 : 0);

export function fmtSolve(solve) {
  if (solve.pen === 'dnf') return 'DNF';
  const t = fmtClock(effMs(solve));
  return solve.pen === 2 ? t + '+' : t;
}

// WCA-style average of the n values ending at index `end` (exclusive): drop the best and worst
// 5% each side (one each for ao5/ao12), more than that many DNFs => DNF. Returns ms, Infinity or null.
export function avgMs(eff, n, end = eff.length, trimmed = true) {
  if (end < n) return null;
  const win = eff.slice(end - n, end);
  if (!trimmed) return win.includes(Infinity) ? Infinity : win.reduce((a, b) => a + b, 0) / n;
  const cut = Math.max(1, Math.ceil(n * 0.05));
  if (win.filter((t) => t === Infinity).length > cut) return Infinity;
  const kept = [...win].sort((a, b) => a - b).slice(cut, n - cut);
  return kept.reduce((a, b) => a + b, 0) / kept.length;
}

export function aoN(solves, n) {
  const v = avgMs(solves.map(effMs), n);
  return v == null ? null : fmtClock(v);
}

export function bestOf(solves) {
  const ok = solves.map(effMs).filter((t) => t !== Infinity);
  return ok.length ? fmtClock(Math.min(...ok)) : null;
}

export function meanOf(solves) {
  const ok = solves.map(effMs).filter((t) => t !== Infinity);
  return ok.length ? fmtClock(ok.reduce((a, b) => a + b, 0) / ok.length) : null;
}

export function accuracy(solves) {
  if (!solves.length) return null;
  const ok = solves.filter((s) => s.pen !== 'dnf').length;
  return Math.round((ok / solves.length) * 100);
}

const pad2 = (n) => String(n).padStart(2, '0');
export function dateStr(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export const todayStr = () => dateStr(Date.now());

export function toast(msg, action, ms) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
  }
  // nothing outside an open window can be clicked, so its Undo has to be inside it
  const host = document.querySelector('dialog[open]') || document.body;
  if (el.parentNode !== host) host.appendChild(el);
  if (host !== document.body) host.addEventListener('close', () => { if (el.parentNode === host) document.body.appendChild(el); }, { once: true });
  el.innerHTML = '';
  el.append(msg);
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.addEventListener('click', () => { el.classList.remove('show'); action.run(); });
    el.append(b);
  }
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms || (action ? 5000 : 2600));
}

/** puts a text on the clipboard and says whether that worked */
export async function copyText(text, done = 'Copied') {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { // refused, or a page opened over plain http
    const t = document.createElement('textarea'), was = document.activeElement;
    t.value = text; t.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
    (document.querySelector('dialog[open]') || document.body).append(t); t.select();
    try { ok = document.execCommand('copy'); } catch { /* no other way */ }
    t.remove(); was?.focus?.({ preventScroll: true });
  }
  toast(ok ? done : 'This browser didn’t let me copy it');
  return ok;
}

// ------------------------------------------------------------------ csTimer import / export
//
// csTimer's export file is JSON: "session1".."sessionN" hold arrays of solves
// [[penalty, ms, …splits], scramble, comment, unixSeconds of the START, …], penalty 0 / 2000 (+2) / -1 (DNF);
// multi-phase splits follow the total as cumulative times, last split first;
// properties.sessionData is a JSON *string* { "1": { name, opt: { scrType }, rank, stat, date } }.

// CubeLab's ts is when the solve ended; csTimer stores when it started (whole seconds).
export const csStart = (x) => Math.round((x.ts - x.ms) / 1000);
const dupKey = (x) => `${csStart(x)}|${Math.round(x.ms)}`;

const csPen = (pen) => (pen === 'dnf' ? -1 : pen === 2 ? 2000 : 0);
const fromCsPen = (p) => (p === -1 ? 'dnf' : p === 2000 ? 2 : p > 0 ? 2 : 0);

export function eventFromCs(scrType) {
  if (!scrType) return '333';
  const hit = EVENTS.find((e) => e.cs === scrType);
  if (hit) return hit.id;
  const t = String(scrType), sub = subFromCs(t);
  if (sub) return sub === 'edges' || sub === 'corners' ? '333bf' : '333';
  for (const [re, ev] of [[/^333oh/, '333oh'], [/^333ni|^333bld/, '333bf'], [/^333fm/, '333fm'], [/^444bld/, '444bf'], [/^555bld/, '555bf'],
    [/^222/, '222'], [/^333/, '333'], [/^444/, '444'], [/^555/, '555'], [/^666/, '666'], [/^777/, '777'], [/^clk/, 'clock'],
    [/^mgm|^minx/, 'minx'], [/^pyr/, 'pyram'], [/^skb/, 'skewb'], [/^sq/, 'sq1'], [/^fto/, 'fto']]) {
    if (re.test(t)) return ev;
  }
  return '333';
}

export function exportCsTimer() {
  const out = {};
  const sessionData = {};
  store.order.forEach((id, i) => {
    const s = store.sessions[id];
    const n = i + 1;
    out[`session${n}`] = s.solves.map((x) => [[csPen(x.pen), Math.round(x.ms), ...(x.splits || []).slice().reverse()], x.scr || '', x.comment || '', csStart(x)]);
    const ok = s.solves.filter((x) => x.pen !== 'dnf');
    sessionData[n] = {
      name: s.name,
      opt: { scrType: SUBS[s.sub] || eventById(s.event).cs },
      rank: n,
      stat: [s.solves.length, s.solves.length - ok.length, ok.length ? Math.round(ok.reduce((a, x) => a + effMs(x), 0) / ok.length) : -1],
      date: s.solves.length ? [csStart(s.solves[0]), csStart(s.solves.at(-1))] : [null, null],
    };
  });
  out.properties = { sessionData: JSON.stringify(sessionData), session: store.order.indexOf(store.current) + 1 };
  return out;
}

// Accepts a csTimer export or a CubeLab backup. Returns [{ name, event, solves }].
export function parseImport(text) {
  return parseImportData(JSON.parse(text));
}

export function parseImportData(data) {
  if (data && data.v === 2 && data.sessions) {
    return Object.entries(data.sessions).map(([, s]) => ({ name: s.name, event: s.event, solves: s.solves || [] }));
  }
  if (data && data.sessions && !data.properties) { // CubeLab v1 backup
    return Object.entries(upgrade(data).sessions).map(([, s]) => ({ name: s.name, event: s.event, solves: s.solves }));
  }
  let meta = {};
  try {
    const sd = data.properties?.sessionData;
    meta = typeof sd === 'string' ? JSON.parse(sd) : sd || {};
  } catch { meta = {}; }
  const keys = Object.keys(data).filter((k) => /^session\d+$/.test(k))
    .sort((a, b) => (meta[a.slice(7)]?.rank ?? +a.slice(7)) - (meta[b.slice(7)]?.rank ?? +b.slice(7)));
  if (!keys.length) throw new Error('No csTimer sessions found in this file');
  return keys.map((k) => {
    const n = k.slice(7);
    const m = meta[n] || {};
    const event = eventFromCs(m.opt?.scrType);
    const raw = Array.isArray(data[k]) ? data[k] : [];
    const solves = raw.filter((r) => Array.isArray(r) && Array.isArray(r[0])).map((r) => {
      const s = {
        id: uid() + Math.random().toString(36).slice(2, 5),
        ms: Number(r[0][1]) || 0,
        pen: fromCsPen(Number(r[0][0])),
        scr: String(r[1] || ''),
        comment: r[2] ? String(r[2]) : undefined,
        ts: 0,
      };
      s.ts = (Number(r[3]) || 0) * 1000 + s.ms;
      if (r[0].length > 2) s.splits = r[0].slice(2).map(Number).reverse();
      return s;
    });
    return { name: String(m.name ?? `Session ${n}`), event, sub: subFromCs(m.opt?.scrType), solves };
  });
}

// Merge imported sessions: same name + event (or the session id in imp.to) → add the solves it
// doesn't have yet. `into` lists the session each one went to. Nothing changes if it can't be saved.
export function mergeImport(sessions) {
  let added = 0, created = 0;
  const into = [], undo = [];
  for (const imp of sessions) {
    let id = store.sessions[imp.to] ? imp.to : store.order.find((x) => store.sessions[x].name === imp.name && store.sessions[x].event === imp.event);
    if (!id) {
      // an empty session of the same event (e.g. the default 3×3) takes the import over
      id = store.order.find((x) => store.sessions[x].event === imp.event && !store.sessions[x].solves.length && store.sessions[x].name === eventById(imp.event).name);
      if (id) { const s = store.sessions[id], old = s.name; undo.push(() => { s.name = old; }); s.name = imp.name; }
      else { id = 's' + uid(); store.sessions[id] = { name: imp.name, event: imp.event, solves: [] }; if (imp.sub) store.sessions[id].sub = imp.sub; store.order.push(id); created++; const made = id; undo.push(() => { delete store.sessions[made]; store.order = store.order.filter((x) => x !== made); }); }
    }
    into.push(id);
    const list = store.sessions[id].solves, before = list.slice();
    undo.push(() => list.splice(0, list.length, ...before));
    const seen = new Set(list.map(dupKey));
    for (const s of imp.solves) {
      const k = dupKey(s);
      if (seen.has(k)) continue;
      seen.add(k);
      list.push(s);
      added++;
    }
    list.sort((a, b) => a.ts - b.ts);
  }
  const saved = save();
  if (!saved) { while (undo.length) undo.pop()(); added = created = 0; }
  emit('sessions-changed');
  emit('solves-changed');
  return { added, created, saved, into };
}
