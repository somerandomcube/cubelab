// Letter-pair words: the starter list (words.js) plus the user's own edits, kept in
// localStorage. Only differences from the starter list are stored; '' = cleared on purpose.
// Every change also gets a time stamp, so two devices can be merged word by word (sync.js).

import { DEFAULT_WORDS, AZ } from './words.js';

const STORE = 'cubelab.pairs.v1';
const STAMPS = 'cubelab.pairs.stamps.v1'; // key → ms of the last change on this device or a merge
const BLD = ['cubelab.bld.v1', 'cubelab.bld4.v1'];

const readObj = (name) => {
  try {
    const o = JSON.parse(localStorage.getItem(name) || '{}');
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch { return {}; }
};
let edits = readObj(STORE);
let stamps = readObj(STAMPS);
const listeners = new Set();
const notify = () => listeners.forEach((f) => f());
export const onChange = (f) => listeners.add(f);
const localListeners = new Set();
// only changes made on this device (not merges from the cloud)
export const onLocalEdit = (f) => localListeners.add(f);

let failed = false;
export const saveFailed = () => failed;
function write(local = true) {
  try {
    localStorage.setItem(STORE, JSON.stringify(edits));
    localStorage.setItem(STAMPS, JSON.stringify(stamps));
    failed = false;
  } catch { failed = true; }
  notify();
  if (local) localListeners.forEach((f) => f());
}
// another tab changed the words
window.addEventListener('storage', (e) => {
  if (e.key === STORE || e.key === STAMPS || e.key === null) { edits = readObj(STORE); stamps = readObj(STAMPS); notify(); }
});
let lastStamp = 0;
const now = () => (lastStamp = Math.max(Date.now(), lastStamp + 1));

export const keyFor = (letters) => [...letters].join('').toUpperCase();
// AA, BB, CC …: shooting the same sticker twice in a row undoes itself, so tracing never gives
// one (the BLD self-tests check it). Doubles have no word and are left out everywhere.
export function isDouble(key) {
  const [a, b, c] = keyFor(key);
  return a !== undefined && a === b && c === undefined;
}
export const defaultWord = (key) => DEFAULT_WORDS[keyFor(key)] || '';
export function getWord(key) {
  const k = keyFor(key);
  if (isDouble(k)) return '';
  return Object.hasOwn(edits, k) ? edits[k] : defaultWord(k);
}
export const isEdited = (key) => Object.hasOwn(edits, keyFor(key)) && !isDouble(key);
export const editCount = () => Object.keys(edits).filter(isEdited).length;

function put(key, word) {
  const k = keyFor(key);
  if (isDouble(k)) return;
  const w = String(word ?? '').replace(/\s+/g, ' ').trim();
  const before = getWord(k);
  if (w === defaultWord(k)) delete edits[k];
  else edits[k] = w;
  if (getWord(k) !== before) stamps[k] = now();
}
export function setWord(key, word) { put(key, word); write(); }
export function setMany(pairs) { for (const [k, w] of pairs) put(k, w); write(); }
export function resetWord(key) { const k = keyFor(key); delete edits[k]; stamps[k] = now(); write(); }
export function resetAll() { for (const k of Object.keys(edits)) stamps[k] = now(); edits = {}; write(); }

// for undo
export const snapshot = () => ({ ...edits });
export function restore(snap) {
  const t = now();
  for (const k of new Set([...Object.keys(edits), ...Object.keys(snap)])) if (edits[k] !== snap[k]) stamps[k] = t;
  edits = { ...snap };
  write();
}

// ------------------------------------------------------------------ sync (see sync.js)
// Cloud copy: { KEY: { w: word or null (= starter word), t: ms } }. The newer stamp wins per
// word. Edits made before sync existed have no stamp and count as t = 1, so they lose to any
// change made since on another device but still get uploaded.

export function mergeWords(local, localStamps, remote) {
  const out = { ...local }, st = { ...localStamps };
  let changed = false, push = false;
  const tOf = (k) => st[k] || (Object.hasOwn(out, k) ? 1 : 0);
  for (const [k, r] of Object.entries(remote || {})) {
    if (!r || typeof r.t !== 'number' || isDouble(k)) continue;
    if (r.t > tOf(k)) {
      const had = Object.hasOwn(out, k) ? out[k] : undefined;
      if (r.w === null || r.w === undefined || r.w === defaultWord(k)) delete out[k];
      else out[k] = String(r.w);
      if ((Object.hasOwn(out, k) ? out[k] : undefined) !== had) changed = true;
      st[k] = r.t;
    } else if (tOf(k) > r.t) push = true;
  }
  for (const k of new Set([...Object.keys(out), ...Object.keys(st)])) if (!(remote && remote[k]) && tOf(k) && !isDouble(k)) push = true;
  return { edits: out, stamps: st, changed, push };
}
export function cloudWords() {
  const o = {};
  for (const k of new Set([...Object.keys(edits), ...Object.keys(stamps)])) {
    if (isDouble(k)) continue;
    o[k] = { w: Object.hasOwn(edits, k) ? edits[k] : null, t: stamps[k] || 1 };
  }
  return o;
}
// merge the cloud copy in; true when this device has something the cloud lacks
export function applyCloud(remote) {
  const m = mergeWords(edits, stamps, remote);
  const stampsMoved = JSON.stringify(m.stamps) !== JSON.stringify(stamps);
  edits = m.edits;
  stamps = m.stamps;
  if (m.changed || stampsMoved) write(false);
  return m.push;
}

// Letters used: A–X plus anything else in the letter schemes of the BLD pages, plus Y/Z or
// other letters the user already has words for.
export function letters() {
  const set = new Set(AZ.slice(0, 24));
  for (const key of BLD) {
    try {
      const s = JSON.parse(localStorage.getItem(key) || '{}');
      for (const f of ['lettersC', 'lettersE', 'lettersX', 'lettersW']) {
        const chars = [...String(s[f] || '').trim()];
        if (chars.length === 24) chars.forEach((c) => set.add(c.toUpperCase()));
      }
    } catch { /* ignore */ }
  }
  for (const [k, w] of Object.entries(edits)) if (w && !isDouble(k)) [...k].forEach((c) => set.add(c));
  return [...set].sort((a, b) => a.localeCompare(b));
}

// every pair, or only those that start with `first`
export const allPairs = (list = letters(), first = '') => (first ? [first] : list).flatMap((a) => list.filter((b) => b !== a).map((b) => a + b));

// ------------------------------------------------------------------ import / export

export function exportText(list = letters()) {
  return [...allPairs(list), ...list].map((k) => [k, getWord(k)]).filter(([, w]) => w).map(([k, w]) => `${k}\t${w}`).join('\n');
}

// "AB word" lines (space, tab, comma, colon, = or - between), or a grid copied from a
// spreadsheet with the letters along the top and down the side (row = first letter).
export function parseImport(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const out = new Map();
  const add = (k, w) => { if (!isDouble(k)) out.set(k, w); };
  if (!lines.length) return out;
  const one = (s) => [...s.trim()].length === 1;
  for (const sep of ['\t', ',', ';']) {
    const head = lines[0].split(sep);
    if (head.length < 3 || head.slice(1).filter(one).length < Math.max(2, (head.length - 1) * 0.8)) continue;
    const cols = head.map((c) => c.trim().toUpperCase());
    for (const line of lines.slice(1)) {
      const cells = line.split(sep);
      if (!one(cells[0])) continue;
      const a = cells[0].trim().toUpperCase();
      cells.slice(1).forEach((c, i) => { if (one(cols[i + 1] || '') && c.trim()) add(a + cols[i + 1], c.trim()); });
    }
    return out;
  }
  for (const line of lines) {
    const m = line.trim().match(/^"?(\p{L}{1,2})"?(?:\s*[\t,;:=]\s*|\s+[-–—]\s+|\s+)(.+)$/u);
    if (!m) continue;
    const w = m[2].trim().replace(/^"(.*)"$/, '$1').trim();
    if (w) add(m[1].toUpperCase(), w);
  }
  return out;
}

// every page that shows words also keeps them in sync with the cloud copy, if set up
import('./sync.js').then((m) => m.start()).catch(() => { /* sync is optional */ });
