// Persistent app state (localStorage) + shared helpers.

export const EVENTS = [
  { id: '333',   name: '3×3×3',    puzzle: '3x3x3' },
  { id: '222',   name: '2×2×2',    puzzle: '2x2x2' },
  { id: '444',   name: '4×4×4',    puzzle: '4x4x4' },
  { id: '555',   name: '5×5×5',    puzzle: '5x5x5' },
  { id: '666',   name: '6×6×6',    puzzle: '6x6x6' },
  { id: '777',   name: '7×7×7',    puzzle: '7x7x7' },
  { id: 'pyram', name: 'Pyraminx', puzzle: 'pyraminx' },
  { id: 'minx',  name: 'Megaminx', puzzle: 'megaminx' },
  { id: 'skewb', name: 'Skewb',    puzzle: 'skewb' },
  { id: 'sq1',   name: 'Square-1', puzzle: 'square1' },
  { id: 'clock', name: 'Clock',    puzzle: 'clock' },
];

export const eventById = (id) => EVENTS.find((e) => e.id === id) || EVENTS[0];

const KEY = 'cubelab.v1';

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data.sessions) return data;
    }
  } catch (e) { /* corrupted -> start fresh */ }
  return { current: '333', quota: 50, sessions: {} };
}

export const store = load();

export function save() {
  localStorage.setItem(KEY, JSON.stringify(store));
}

// Another page (e.g. Camera Cube) wrote the store: take its version, so this tab never saves
// stale data over it.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  try {
    const data = JSON.parse(e.newValue);
    if (!data || !data.sessions) return;
    store.sessions = data.sessions;
    if (data.quota !== undefined) store.quota = data.quota;
    emit('solves-changed');
  } catch { /* ignore */ }
});

export function session(id = store.current) {
  if (!store.sessions[id]) store.sessions[id] = { solves: [] };
  return store.sessions[id];
}

export function emit(name, detail) {
  document.dispatchEvent(new CustomEvent(name, { detail }));
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function addSolve(solve) {
  session().solves.push(solve);
  save();
  emit('solves-changed');
}

export function updateSolve(eventId, solveId, patch) {
  const s = session(eventId).solves.find((x) => x.id === solveId);
  if (s) { Object.assign(s, patch); save(); emit('solves-changed'); }
}

export function deleteSolve(eventId, solveId) {
  const list = session(eventId).solves;
  const i = list.findIndex((x) => x.id === solveId);
  if (i >= 0) { list.splice(i, 1); save(); emit('solves-changed'); }
}

export function allSolves() {
  return Object.values(store.sessions).flatMap((s) => s.solves);
}

// --- time formatting / stats ---

export function fmtClock(ms) {
  const cs = Math.floor(ms / 10);
  const s = Math.floor(cs / 100);
  const c = String(cs % 100).padStart(2, '0');
  const m = Math.floor(s / 60);
  return m ? `${m}:${String(s % 60).padStart(2, '0')}.${c}` : `${s % 60}.${c}`;
}

// effective time in ms; Infinity for DNF
export const effMs = (solve) =>
  solve.pen === 'dnf' ? Infinity : solve.ms + (solve.pen === 2 ? 2000 : 0);

export function fmtSolve(solve) {
  if (solve.pen === 'dnf') return 'DNF';
  const t = fmtClock(effMs(solve));
  return solve.pen === 2 ? t + '+' : t;
}

// WCA-style average of last n: drop best & worst, DNF counts as worst, 2+ DNFs => DNF
export function aoN(solves, n) {
  if (solves.length < n) return null;
  const eff = solves.slice(-n).map(effMs);
  if (eff.filter((t) => t === Infinity).length >= 2) return 'DNF';
  const sorted = [...eff].sort((a, b) => a - b);
  const kept = sorted.slice(1, n - 1);
  return fmtClock(kept.reduce((a, b) => a + b, 0) / kept.length);
}

export function bestOf(solves) {
  const ok = solves.map(effMs).filter((t) => t !== Infinity);
  return ok.length ? fmtClock(Math.min(...ok)) : null;
}

export function meanOf(solves) {
  const ok = solves.map(effMs).filter((t) => t !== Infinity);
  return ok.length ? fmtClock(ok.reduce((a, b) => a + b, 0) / ok.length) : null;
}

// accuracy = non-DNF / total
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

export function toast(msg) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2600);
}
