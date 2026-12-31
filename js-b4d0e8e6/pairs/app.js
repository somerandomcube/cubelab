// Letter pairs page: every word, editable, as a list or a grid.
import {
  getWord, setWord, setMany, resetWord, resetAll, isEdited, editCount, letters, allPairs, onChange,
  snapshot, restore, exportText, parseImport, saveFailed, keyFor,
} from './store.js';
import { storyCard } from './storycard.js';
import { initPairHover } from './hover.js';
import * as sync from './sync.js';
import { lintWords, keptWords, keepWord, unkeepAll } from './lint.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const VIEW = 'cubelab.pairs.view';
const LINT_UI = 'cubelab.pairs.lintui.v1'; // { open, hints } of the word check card

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 2400);
}

let view = 'list';
try { if (localStorage.getItem(VIEW) === 'grid') view = 'grid'; } catch { /* ignore */ }
let abc = letters();

// ------------------------------------------------------------------ word check (lint.js)

let lint = new Map();
let lintUI = { open: true, hints: false };
try { lintUI = { ...lintUI, ...JSON.parse(localStorage.getItem(LINT_UI) || '{}') }; } catch { /* ignore */ }
const saveLintUI = () => { try { localStorage.setItem(LINT_UI, JSON.stringify(lintUI)); } catch { /* ignore */ } };
function relint() {
  const keys = [...allPairs(abc), ...abc];
  lint = lintWords(Object.fromEntries(keys.map((k) => [k, getWord(k)])), keptWords());
}
const issuesOf = (key) => (lint.get(key) || []).filter((i) => lintUI.hints || i.level === 'problem');

// ------------------------------------------------------------------ drawing

const attrs = 'autocomplete="off" autocapitalize="off" spellcheck="false"';
function listHTML() {
  const cell = (k) => `<div class="cell" data-key="${esc(k)}"><label><b>${esc(k)}</b><input ${attrs} aria-label="Word for ${esc(k)}" /></label>` +
    `<button type="button" class="back" title="Back to the starter word" aria-label="Back to the starter word for ${esc(k)}">↺</button><small class="why"></small></div>`;
  const group = (title, id, keys) => `<section class="card group" id="${id}"><h2>${esc(title)}</h2><div class="cells">${keys.map(cell).join('')}</div></section>`;
  return abc.map((a, i) => group(a, `g${i}`, allPairs(abc, a))).join('') + group('Single last letter', 'gs', abc);
}
function gridHTML() {
  const cell = (k) => `<td class="cell" data-key="${esc(k)}"><input ${attrs} aria-label="Word for ${esc(k)}" /></td>`;
  const head = abc.map((b) => `<th>${esc(b)}</th>`).join('');
  const rows = abc.map((a) => `<tr><th>${esc(a)}</th>${abc.map((b) => (a === b ? '<td class="none"></td>' : cell(a + b))).join('')}${cell(a)}</tr>`).join('');
  return '<section class="card grid-card"><p class="hint">Row = first letter, column = second letter. The last column is a single last letter.</p>' +
    `<div class="grid-scroll"><table><thead><tr><th></th>${head}<th>alone</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

const cells = () => [...$('words').querySelectorAll('.cell')];
const inputOf = (c) => c.querySelector('input');
function syncCell(c) {
  const key = c.dataset.key, word = getWord(key), inp = inputOf(c);
  if (inp !== document.activeElement && inp.value !== word) inp.value = word;
  c.classList.toggle('edited', isEdited(key));
  c.classList.toggle('blank', !word);
  const issues = issuesOf(key);
  const level = issues.some((i) => i.level === 'problem') ? 'problem' : issues.length ? 'hint' : '';
  c.classList.toggle('lint-problem', level === 'problem');
  c.classList.toggle('lint-hint', level === 'hint');
  const why = issues.map((i) => `⚠ ${i.msg}`).join('\n');
  const small = c.querySelector('.why');
  if (small) { small.textContent = issues.length ? issues.map((i) => i.msg).join(' · ') : ''; small.title = why; }
  inp.title = view === 'grid' ? `${key}: ${word || 'no word yet'}${why ? `\n${why}` : ''}` : why;
}

const LINT_GROUPS = [
  ['reverse', 'problem', 'Same picture as its reverse pair'],
  ['same', 'problem', 'Same picture as another pair'],
  ['sound', 'problem', 'Letters you don\'t hear, or that sound like another letter'],
  ['late', 'hint', 'Hint: the second letter comes late'],
  ['start', 'hint', 'Hint: does not start with the first letter'],
  ['missing', 'hint', 'Hint: the second letter is missing'],
  ['sound', 'hint', 'Hint: an X that isn\'t said “ex”'],
];
let lintFrame = 0;
function drawLint() {
  cancelAnimationFrame(lintFrame);
  lintFrame = requestAnimationFrame(() => {
    const all = [...lint.entries()];
    const problems = all.filter(([, is]) => is.some((i) => i.level === 'problem')).length;
    const hints = all.filter(([, is]) => is.some((i) => i.level === 'hint')).length;
    $('lintSum').innerHTML = (problems ? `<b class="bad">${problems} word${problems === 1 ? '' : 's'} with a problem</b>` : '<b class="ok">No problems found</b>') +
      ` · ${hints} with a hint${lintUI.hints ? '' : ' (hidden)'}`;
    $('lintHints').checked = lintUI.hints;
    $('lintList').innerHTML = LINT_GROUPS.map(([kind, level, title]) => {
      if (level === 'hint' && !lintUI.hints) return '';
      const rows = [];
      for (const [k, is] of all) {
        for (const i of is) {
          if (i.kind !== kind || i.level !== level) continue;
          rows.push(`<li><a class="lp" href="#${esc(k)}" data-goto="${esc(k)}">${esc(k)}</a><span class="lw">${esc(getWord(k))}</span>` +
            `<span class="lm">${esc(i.msg)}</span><button type="button" class="btn ghost small" data-keep="${esc(k)}" title="Fine as it is: stop flagging ${esc(k)} until its word changes">Keep</button></li>`);
        }
      }
      return rows.length ? `<h3 class="${level}">${esc(title)} <span>${rows.length}</span></h3><ul>${rows.join('')}</ul>` : '';
    }).join('');
    const kept = Object.entries(keptWords()).filter(([k, w]) => getWord(k) === w).length;
    $('lintKept').classList.toggle('hidden', !kept);
    $('lintKept').querySelector('span').textContent = `${kept} word${kept === 1 ? '' : 's'} you kept ${kept === 1 ? 'is' : 'are'} not flagged (this device only).`;
  });
}
function syncCount() {
  const keys = [...allPairs(abc), ...abc];
  $('count').textContent = `${keys.filter(getWord).length} of ${keys.length} have a word · ${editCount()} changed by you`;
}
function draw() {
  relint();
  $('words').innerHTML = view === 'grid' ? gridHTML() : listHTML();
  $('viewList').setAttribute('aria-pressed', view === 'list');
  $('viewGrid').setAttribute('aria-pressed', view === 'grid');
  $('jump').classList.toggle('hidden', view === 'grid');
  $('jump').innerHTML = abc.map((a, i) => `<a href="#g${i}" data-go="g${i}">${esc(a)}</a>`).join('') + '<a href="#gs" data-go="gs">alone</a>';
  cells().forEach(syncCell);
  syncCount();
  applyFilter();
  drawLint();
}

function applyFilter() {
  const raw = $('search').value.trim();
  const q = raw.toLowerCase(), Q = keyFor(raw), f = $('filter').value;
  const match = (key) => {
    const w = getWord(key);
    if (f === 'none' && w) return false;
    if (f === 'mine' && !isEdited(key)) return false;
    if (f === 'starter' && (isEdited(key) || !w)) return false;
    if (f === 'flag' && !issuesOf(key).length) return false;
    if (!q) return true;
    // one or two letters: the pair itself; more: part of a word
    return Q.length <= 2 ? key.startsWith(Q) : w.toLowerCase().includes(q);
  };
  let n = 0;
  for (const c of cells()) {
    const yes = match(c.dataset.key);
    n += yes;
    c.classList.toggle(view === 'grid' ? 'dim' : 'hidden', !yes);
  }
  if (view === 'list') {
    for (const g of $('words').querySelectorAll('.group')) g.classList.toggle('hidden', !g.querySelector('.cell:not(.hidden)'));
  }
  $('noMatch').classList.toggle('hidden', n > 0);
}

// ------------------------------------------------------------------ editing

let before = null; // all edits as they were when the field got the focus (for Esc)
const words = $('words');
words.addEventListener('focusin', (e) => {
  if (e.target.matches('.cell input')) { before = snapshot(); e.target.select(); }
});
words.addEventListener('input', (e) => {
  const c = e.target.closest('.cell');
  if (!c) return;
  setWord(c.dataset.key, e.target.value);
  if (saveFailed()) toast('Could not save: browser storage is full or blocked');
});
words.addEventListener('focusout', (e) => {
  const c = e.target.closest('.cell');
  if (c) setTimeout(() => c.isConnected && syncCell(c), 0);
});
words.addEventListener('click', (e) => {
  const c = e.target.closest('.back')?.closest('.cell');
  if (!c) return;
  resetWord(c.dataset.key);
  inputOf(c).value = getWord(c.dataset.key);
  inputOf(c).focus();
});
words.addEventListener('keydown', (e) => {
  if (!e.target.matches('.cell input') || e.isComposing) return;
  const c = e.target.closest('.cell');
  const focus = (next) => {
    if (!next) return;
    e.preventDefault();
    inputOf(next).focus();
    inputOf(next).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const go = (d) => {
    if (view === 'list') {
      const all = cells().filter((x) => x.offsetParent);
      focus(all[all.indexOf(c) + d]);
      return;
    }
    let tr = c.parentElement; // same column, past the empty double-letter cell
    do tr = d > 0 ? tr.nextElementSibling : tr.previousElementSibling; while (tr && !tr.cells[c.cellIndex].matches('.cell'));
    focus(tr?.cells[c.cellIndex]);
  };
  if (e.key === 'Enter') go(e.shiftKey ? -1 : 1);
  else if (view === 'grid' && e.key === 'ArrowDown') go(1);
  else if (view === 'grid' && e.key === 'ArrowUp') go(-1);
  else if (e.key === 'Escape' && before) {
    const key = c.dataset.key;
    if (Object.hasOwn(before, key)) setWord(key, before[key]);
    else resetWord(key);
    e.target.value = getWord(key);
    e.target.select();
  }
});
onChange(() => {
  const now = letters();
  if (now.join() !== abc.join() && !$('words').contains(document.activeElement)) { abc = now; draw(); return; }
  relint();
  cells().forEach(syncCell);
  syncCount();
  drawLint();
});

// word check card
$('lintCard').open = lintUI.open;
$('lintCard').addEventListener('toggle', () => { lintUI.open = $('lintCard').open; saveLintUI(); });
$('lintHints').addEventListener('change', () => {
  lintUI.hints = $('lintHints').checked;
  saveLintUI();
  cells().forEach(syncCell);
  applyFilter();
  drawLint();
});
$('lintList').addEventListener('click', (e) => {
  const go = e.target.closest('[data-goto]')?.dataset.goto;
  if (go) {
    e.preventDefault();
    history.replaceState(null, '', `#${go}`);
    openKey(go);
    return;
  }
  const k = e.target.closest('[data-keep]')?.dataset.keep;
  if (!k) return;
  keepWord(k, getWord(k));
  relint();
  cells().forEach(syncCell);
  applyFilter();
  drawLint();
  toast(`${k} is no longer flagged (until you change its word)`);
});
$('lintUnkeep').addEventListener('click', () => {
  unkeepAll();
  relint();
  cells().forEach(syncCell);
  applyFilter();
  drawLint();
});

// ------------------------------------------------------------------ bulk actions

let undo = null;
function bulk(fn) {
  undo = snapshot();
  fn();
  abc = letters();
  draw();
  $('btnUndo').classList.remove('hidden');
}
$('btnUndo').addEventListener('click', () => {
  if (undo) restore(undo);
  undo = null;
  abc = letters();
  draw();
  $('btnUndo').classList.add('hidden');
  $('importInfo').textContent = '';
  toast('Undone');
});
$('btnReset').addEventListener('click', () => {
  const n = editCount();
  if (!n) { toast('Nothing to reset: you have not changed any word'); return; }
  if (!window.confirm(`Put ${n === 1 ? 'the word' : `all ${n} words`} you changed back to the starter words?`)) return;
  bulk(resetAll);
  toast('All words reset');
});
$('btnCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(exportText(abc)); toast('All words copied'); } catch { toast('Copy failed'); }
});
$('btnDownload').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportText(abc)], { type: 'text/plain' }));
  a.download = 'letter-pairs.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
function importFrom(text) {
  const map = parseImport(text);
  if (!map.size) { $('importInfo').textContent = 'No pairs found. Use one pair per line, e.g. “AB abs”.'; return; }
  const changed = [...map].filter(([k, w]) => getWord(k) !== w).length;
  bulk(() => setMany(map));
  $('importInfo').textContent = `${map.size} pair${map.size === 1 ? '' : 's'} read, ${changed} changed.`;
  $('importText').value = '';
}
$('btnImport').addEventListener('click', () => importFrom($('importText').value));
$('importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (f) importFrom(await f.text());
  e.target.value = '';
});

// ------------------------------------------------------------------ bar, story, boot

$('search').addEventListener('input', applyFilter);
$('filter').addEventListener('change', applyFilter);
for (const [id, v] of [['viewList', 'list'], ['viewGrid', 'grid']]) {
  $(id).addEventListener('click', () => {
    if (view === v) return;
    view = v;
    try { localStorage.setItem(VIEW, v); } catch { /* ignore */ }
    draw();
  });
}
const showAll = () => { $('search').value = ''; $('filter').value = 'all'; applyFilter(); };
$('jump').addEventListener('click', (e) => {
  const id = e.target.closest('[data-go]')?.dataset.go;
  if (!id) return;
  e.preventDefault();
  if ($(id).classList.contains('hidden')) showAll();
  $(id).scrollIntoView({ block: 'start' });
});

const drawStory = storyCard($('storyBox'), { toast });
$('storyLetters').addEventListener('input', () => {
  const ls = [...$('storyLetters').value.toUpperCase()].filter((c) => /[\p{L}\d]/u.test(c));
  $('storyBox').classList.toggle('hidden', !ls.length);
  drawStory([{ name: 'Your letters', letters: ls }]);
});
initPairHover({ toast });

// ------------------------------------------------------------------ sync

$('tokenLink').href = sync.TOKEN_URL;
const ago = (t) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 90) return `${s} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  return new Date(t).toLocaleString();
};
function drawSync(s = sync.status()) {
  const on = sync.connected();
  $('syncOff').classList.toggle('hidden', on);
  $('syncOn').classList.toggle('hidden', !on);
  if (!on) return;
  const who = sync.login() ? ` as <b>${esc(sync.login())}</b>` : '';
  const text = {
    syncing: 'Syncing…',
    waiting: 'Saved here, uploading in a moment…',
    ok: `In sync${s.at ? ` · checked ${ago(s.at)}` : ''}`,
    offline: esc(s.msg),
    error: `<span class="sync-err">${esc(s.msg)}</span>`,
  }[s.state] || '';
  $('syncState').innerHTML = `Connected${who}. ${text}`;
  const gist = (() => { try { return JSON.parse(localStorage.getItem('cubelab.pairs.sync.v1')).gist; } catch { return ''; } })();
  $('gistLink').classList.toggle('hidden', !gist);
  if (gist) $('gistLink').href = `https://gist.github.com/${gist}`;
}
sync.onStatus(drawSync);
setInterval(() => drawSync(), 15e3);
$('syncForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('syncInfo').textContent = 'Connecting…';
  try {
    await sync.connect($('syncToken').value);
    $('syncToken').value = '';
    $('syncInfo').textContent = '';
    abc = letters();
    draw();
    toast('Sync is on');
  } catch (err) {
    $('syncInfo').innerHTML = `<span class="sync-err">${esc(err.message)}</span>`;
  }
  drawSync();
});
$('btnSyncNow').addEventListener('click', () => sync.syncNow());
$('btnUnsync').addEventListener('click', () => {
  if (!window.confirm('Stop syncing on this device? Your words stay here and in the Gist; other devices keep syncing.')) return;
  sync.disconnect();
  toast('This device no longer syncs');
});

// pairs.html#AB opens on that pair
function openHash() {
  let key = '';
  try { key = keyFor(decodeURIComponent(location.hash.slice(1))); } catch { /* bad hash */ }
  openKey(key);
}
function openKey(key) {
  const c = key && cells().find((x) => x.dataset.key === key);
  if (!c) return;
  if (c.matches('.hidden, .dim')) showAll();
  c.scrollIntoView({ block: 'center', inline: 'center' });
  inputOf(c).focus({ preventScroll: true });
}
addEventListener('hashchange', openHash);
draw();
openHash();
