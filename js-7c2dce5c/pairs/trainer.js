// Pair trainer page: drill letter-pair words both ways, with per-pair progress (train.js).
import { getWord, setWord, isEdited, letters, allPairs, onChange, keyFor } from './store.js';
import { grade, pickNext, summary, hardest, avgMs, parseLetters, blankStats, TOP, LEARNED } from './train.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sec = (ms) => (ms / 1000).toFixed(ms < 10000 ? 2 : 1);
const SET = 'cubelab.pairtrain.v1';
const STATS = 'cubelab.pairtrain.stats.v1';

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 2400);
}

// ------------------------------------------------------------------ saved state
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : d; } catch { return d; } };
const S = { mode: 'recall', firsts: [], leaveOut: '', mineOnly: false, singles: false, slow: 2, ...read(SET, {}) };
if (!['recall', 'reverse'].includes(S.mode)) S.mode = 'recall';
const ST = { ...blankStats(), ...read(STATS, {}) };
function save() {
  try {
    localStorage.setItem(SET, JSON.stringify(S));
    localStorage.setItem(STATS, JSON.stringify(ST));
    $('saveWarn').classList.add('hidden');
  } catch { $('saveWarn').classList.remove('hidden'); }
}

const norm = (w) => String(w || '').trim().toLowerCase();
// a pair's record, or nothing when its word changed since (a new word starts fresh)
function rec(k, mode = S.mode) {
  const r = ST[mode][k];
  return r && r.w === getWord(k) ? r : undefined;
}
const statsNow = (keys, mode = S.mode) => Object.fromEntries(keys.map((k) => [k, rec(k, mode)]));

// ------------------------------------------------------------------ which pairs are in play
let abc = letters();
function pool(mode = S.mode) {
  const out = parseLetters(S.leaveOut);
  const firsts = S.firsts.filter((a) => abc.includes(a));
  const use = abc.filter((a) => !out.has(a));
  let keys = allPairs(use).filter((k) => !firsts.length || firsts.includes(k[0]));
  if (S.singles && mode === 'recall') keys = keys.concat(use.filter((a) => !firsts.length || firsts.includes(a)));
  return keys.filter((k) => getWord(k) && (!S.mineOnly || isEdited(k)));
}

// ------------------------------------------------------------------ session
const session = { n: 0, right: 0, row: 0, ms: [] };
let recent = [], forced = [];
let cur = null; // { key, t0, phase: 'ask' | 'shown' | 'done', typed, ms, ok }
let nextTimer = 0;

function syncBar() {
  $('qNum').textContent = session.n;
  $('tRow').textContent = session.row;
  $('tRight').textContent = session.n ? `${Math.round((100 * session.right) / session.n)}%` : '–';
  $('tAvg').textContent = session.ms.length ? `${sec(session.ms.reduce((a, b) => a + b, 0) / session.ms.length)}s` : '–';
  const p = pool();
  $('tLearned').textContent = `${summary(p, statsNow(p)).learned}/${p.length}`;
}

function ask(key) {
  clearTimeout(nextTimer);
  closeEdit();
  const p = pool();
  $('emptyPool').classList.toggle('hidden', p.length > 0);
  $('play').classList.toggle('hidden', !p.length);
  if (!p.length) { cur = null; return; }
  if (!key || !p.includes(key)) key = pickNext(p, statsNow(p), recent, forced);
  forced = forced.filter((f) => f.key !== key);
  cur = { key, t0: performance.now(), phase: 'ask', typed: '' };
  draw();
}

function finish(ok, ms) {
  const k = cur.key;
  const r = grade(rec(k), ok, ms, S.slow * 1000);
  r.w = getWord(k);
  ST[S.mode][k] = r;
  session.n++;
  if (ok) { session.right++; session.row++; session.ms.push(ms); } else session.row = 0;
  recent = [...recent, k].slice(-20);
  forced.forEach((f) => { f.in--; });
  // a missed pair comes back in a few questions
  if (!ok) forced.push({ key: k, in: 3 + Math.floor(Math.random() * 3) });
  cur.phase = 'done';
  cur.ok = ok;
  cur.ms = ms;
  save();
  syncBar();
  drawProgress();
}

// ------------------------------------------------------------------ drawing the question
const btn = (id, label, key, cls = '') => `<button id="${id}" class="btn ${cls}" type="button">${label}${key ? ` <kbd>${key}</kbd>` : ''}</button>`;
function draw() {
  if (!cur) return;
  const { key, phase } = cur, word = getWord(key), single = key.length === 1;
  const askEl = $('ptAsk'), ans = $('ptAnswer'), sub = $('ptSub'), btns = $('ptButtons');
  ans.className = 'pt-answer';
  const slowTag = (ms) => `${sec(ms)} s${ms > S.slow * 1000 ? ' · <span class="pt-slow">slow</span>' : ''}`;
  $('keypad').classList.toggle('hidden', S.mode !== 'reverse' || phase === 'done');

  if (S.mode === 'recall') {
    askEl.innerHTML = `<span class="pt-letters">${esc(key)}</span>${single ? '<small>single last letter</small>' : ''}`;
    if (phase === 'ask') {
      ans.innerHTML = '<span class="pt-hidden">?</span>';
      sub.textContent = 'Picture the word, then show it.';
      btns.innerHTML = btn('bShow', 'Show word', 'Space', 'primary');
    } else {
      ans.innerHTML = `<span class="pt-word">${esc(word)}</span>`;
      if (phase === 'shown') {
        sub.innerHTML = slowTag(cur.ms);
        btns.innerHTML = btn('bMiss', '✗ Missed', '←', 'ghost') + btn('bGot', '✓ Got it', '→', 'primary') + btn('bEdit', '✎ Change word', 'E', 'ghost small');
      } else {
        ans.classList.add(cur.ok ? 'good' : 'bad');
        sub.innerHTML = `${cur.ok ? 'Got it' : 'Missed'} · ${slowTag(cur.ms)}`;
        btns.innerHTML = btn('bNext', 'Next', 'Space', 'primary') + btn('bEdit', '✎ Change word', 'E', 'ghost small');
      }
    }
  } else {
    askEl.innerHTML = `<span class="pt-word">${esc(word)}</span>`;
    const typed = cur.typed.padEnd(2, '·');
    if (phase === 'ask') {
      ans.innerHTML = `<span class="pt-letters typing">${esc(typed)}</span>`;
      sub.textContent = 'Type its letters.';
      btns.innerHTML = btn('bDunno', "Don't know", '?', 'ghost small');
    } else {
      ans.classList.add(cur.ok ? 'good' : 'bad');
      if (cur.ok) {
        ans.innerHTML = `<span class="pt-letters">${esc(key)}</span>`;
        sub.innerHTML = slowTag(cur.ms);
      } else {
        ans.innerHTML = `<span class="pt-letters">${esc(key)}</span>`;
        const other = cur.typed.length === 2 ? getWord(cur.typed) : '';
        sub.innerHTML = cur.typed.length === 2
          ? `You typed <b class="mono">${esc(cur.typed)}</b>${other ? ` (${esc(other)})` : ''}`
          : 'Skipped';
      }
      btns.innerHTML = btn('bNext', 'Next', 'Space', 'primary') + btn('bEdit', '✎ Change word', 'E', 'ghost small');
    }
  }
}

function reveal() {
  if (!cur || cur.phase !== 'ask' || S.mode !== 'recall') return;
  cur.ms = performance.now() - cur.t0;
  cur.phase = 'shown';
  draw();
}
function gradeRecall(ok) {
  if (!cur || cur.phase !== 'shown') return;
  finish(ok, cur.ms);
  ask();
}
function typeLetter(L) {
  if (!cur || cur.phase !== 'ask' || S.mode !== 'reverse') return;
  cur.typed += L;
  if (cur.typed.length < 2) { draw(); return; }
  const ms = performance.now() - cur.t0;
  // a different pair with the very same word also counts
  const ok = cur.typed === cur.key || (getWord(cur.typed) && norm(getWord(cur.typed)) === norm(getWord(cur.key)));
  finish(Boolean(ok), ms);
  draw();
  if (ok) nextTimer = setTimeout(() => ask(), 650);
}
function dunno() {
  if (!cur || cur.phase !== 'ask') return;
  if (S.mode === 'recall') { reveal(); return; }
  cur.typed = '';
  finish(false, performance.now() - cur.t0);
  draw();
}

$('ptButtons').addEventListener('click', (e) => {
  const id = e.target.closest('button')?.id;
  if (id === 'bShow') reveal();
  else if (id === 'bGot') gradeRecall(true);
  else if (id === 'bMiss') gradeRecall(false);
  else if (id === 'bNext') ask();
  else if (id === 'bDunno') dunno();
  else if (id === 'bEdit') openEdit();
});

function drawKeypad() {
  $('keypad').innerHTML = abc.map((a) => `<button type="button" class="key" data-l="${esc(a)}">${esc(a)}</button>`).join('') +
    '<button type="button" class="key" data-l="back" aria-label="Delete">⌫</button>';
}
$('keypad').addEventListener('click', (e) => {
  const l = e.target.closest('.key')?.dataset.l;
  if (!l || !cur) return;
  if (l === 'back') { cur.typed = cur.typed.slice(0, -1); draw(); } else typeLetter(l);
});

// ------------------------------------------------------------------ change a word mid-drill
function openEdit() {
  if (!cur) return;
  clearTimeout(nextTimer);
  if (S.mode === 'recall' && cur.phase === 'ask') reveal();
  if (S.mode === 'reverse' && cur.phase === 'ask') return;
  $('ptEdit').classList.remove('hidden');
  $('editWord').value = getWord(cur.key);
  $('editWord').focus();
  $('editWord').select();
}
function closeEdit() { $('ptEdit').classList.add('hidden'); }
$('editCancel').addEventListener('click', closeEdit);
$('editForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!cur) return;
  const before = getWord(cur.key);
  setWord(cur.key, $('editWord').value);
  closeEdit();
  const now = getWord(cur.key);
  if (now === before) return;
  toast(now ? `${cur.key} is now “${now}”` : `${cur.key} has no word now`);
  if (!now) { ask(); return; }
  draw();
});

// ------------------------------------------------------------------ keys
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !cur) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const k = e.key;
  if (S.mode === 'recall') {
    if (cur.phase === 'ask' && (k === ' ' || k === 'Enter')) reveal();
    else if (cur.phase === 'shown' && (k === ' ' || k === 'Enter' || k === 'ArrowRight')) gradeRecall(true);
    else if (cur.phase === 'shown' && (k === 'ArrowLeft' || k === 'Backspace')) gradeRecall(false);
    else if (cur.phase === 'done' && (k === ' ' || k === 'Enter')) ask();
    else if ((k === 'e' || k === 'E') && cur.phase !== 'ask') openEdit();
    else return;
  } else if (cur.phase === 'ask') {
    if (k === 'Backspace') { cur.typed = cur.typed.slice(0, -1); draw(); } else if (k === '?') dunno();
    else if (k.length === 1 && abc.includes(k.toUpperCase())) typeLetter(k.toUpperCase());
    else return;
  } else if (k === ' ' || k === 'Enter') ask();
  else if (k === 'e' || k === 'E') openEdit();
  else return;
  e.preventDefault();
});

// ------------------------------------------------------------------ progress map + hard list
const BOX_NAME = ['Missed', 'Shaky', 'Learning', 'Known', 'Learned', 'Solid'];
function recTitle(k, r) {
  const w = getWord(k);
  if (!w) return `${k}: no word`;
  if (!r) return `${k}: ${w} · not asked yet`;
  const a = avgMs(r);
  return `${k}: ${w} · ${BOX_NAME[r.box]} · ${r.n} asked, ${r.miss} missed${a ? `, ${sec(a)} s average` : ''}`;
}
function drawProgress() {
  const p = pool(), inPool = new Set(p), st = statsNow(p);
  const sm = summary(p, st);
  $('progMode').textContent = S.mode === 'recall' ? 'Letters → word' : 'Word → letters';
  const seg = (n, cls, label) => (n ? `<i class="${cls}" style="flex:${n}" title="${label}: ${n}"></i>` : '');
  $('boxes').innerHTML = `<div class="pt-bar">${seg(sm.fresh, 'new', 'Not asked yet')}${sm.boxes.map((n, b) => seg(n, `b${b}`, BOX_NAME[b])).join('')}</div>` +
    `<div class="pt-legend"><span class="new">Not asked <b>${sm.fresh}</b></span>${sm.boxes.map((n, b) => `<span class="b${b}">${BOX_NAME[b]} <b>${n}</b></span>`).join('')}</div>`;

  const head = abc.map((b) => `<th>${esc(b)}</th>`).join('');
  const cell = (k) => {
    const r = rec(k), cls = r ? `b${r.box}` : 'new';
    return `<td><button type="button" class="pt-cell ${cls}${inPool.has(k) ? '' : ' off'}" data-k="${esc(k)}" title="${esc(recTitle(k, r))}">${esc(k)}</button></td>`;
  };
  const rows = abc.map((a) => `<tr><th>${esc(a)}</th>${abc.map((b) => (a === b ? '<td></td>' : cell(a + b))).join('')}</tr>`).join('');
  $('map').innerHTML = `<table class="pt-map"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>`;

  const hard = hardest(p, st);
  $('hard').innerHTML = hard.length
    ? hard.map(({ key, r, avg }) => `<div class="pt-hrow"><b class="mono">${esc(key)}</b><span class="w">${esc(getWord(key))}</span>` +
      `<span class="tag b${r.box}">${BOX_NAME[r.box]}</span><span class="dim">${r.miss}/${r.n} missed · ${avg ? sec(avg) : '–'} s</span>` +
      `<button type="button" class="btn ghost small" data-drill="${esc(key)}">Drill</button></div>`).join('')
    : '<p class="hint">Nothing yet. Pairs you miss or answer slowly show up here.</p>';

  const all = allPairs(abc).length + (S.singles && S.mode === 'recall' ? abc.length : 0);
  $('poolInfo').textContent = `${p.length} pairs in play${p.length < all ? ` (of ${all})` : ''}.`;
}
$('map').addEventListener('click', (e) => {
  const c = e.target.closest('.pt-cell');
  if (!c) return;
  if (!getWord(c.dataset.k)) { toast(`${c.dataset.k} has no word yet`); return; }
  if (!pool().includes(c.dataset.k)) { toast(`${c.dataset.k} is left out by your settings`); return; }
  ask(c.dataset.k);
  document.querySelector('.trainer').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('hard').addEventListener('click', (e) => {
  const k = e.target.closest('[data-drill]')?.dataset.drill;
  if (!k) return;
  ask(k);
  document.querySelector('.trainer').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('btnClear').addEventListener('click', () => {
  const name = S.mode === 'recall' ? 'Letters → word' : 'Word → letters';
  if (!confirm(`Clear all progress for ${name}? This can't be undone.`)) return;
  ST[S.mode] = {};
  save();
  drawProgress();
  syncBar();
  toast('Progress cleared');
});

// ------------------------------------------------------------------ settings
function drawSettings() {
  document.querySelectorAll('input[name="mode"]').forEach((r) => { r.checked = r.value === S.mode; });
  $('firsts').innerHTML = abc.map((a) => `<button type="button" data-a="${esc(a)}" aria-pressed="${S.firsts.includes(a)}">${esc(a)}</button>`).join('');
  $('leaveOut').value = S.leaveOut;
  $('slow').value = S.slow;
  $('mineOnly').checked = S.mineOnly;
  $('singles').checked = S.singles;
}
function settingsChanged() {
  save();
  drawProgress();
  syncBar();
  ask();
}
document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener('change', () => { S.mode = r.value; settingsChanged(); }));
$('firsts').addEventListener('click', (e) => {
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (!a) return;
  S.firsts = S.firsts.includes(a) ? S.firsts.filter((x) => x !== a) : [...S.firsts, a];
  e.target.setAttribute('aria-pressed', S.firsts.includes(a));
  settingsChanged();
});
$('leaveOut').addEventListener('input', () => {
  $('leaveOut').value = $('leaveOut').value.toUpperCase();
  S.leaveOut = $('leaveOut').value;
  save();
  drawProgress();
  syncBar();
  if (cur && !pool().includes(cur.key)) ask();
});
$('slow').addEventListener('change', () => {
  const v = Number($('slow').value);
  S.slow = Number.isFinite(v) && v > 0 ? Math.min(10, v) : 2;
  $('slow').value = S.slow;
  save();
});
$('mineOnly').addEventListener('change', () => { S.mineOnly = $('mineOnly').checked; settingsChanged(); });
$('singles').addEventListener('change', () => { S.singles = $('singles').checked; settingsChanged(); });

// words changed on another tab, the quick Pair button or sync
onChange(() => {
  const was = abc.join('');
  abc = letters();
  if (abc.join('') !== was) { drawSettings(); drawKeypad(); }
  drawProgress();
  syncBar();
  if (cur && !pool().includes(cur.key) && cur.phase === 'ask') ask();
  else draw();
});

// for tests: (await import('/js/pairs/trainer.js')).debug
export const debug = { S, ST, session, get cur() { return cur; }, pool, ask, reveal, gradeRecall, typeLetter, keyFor, TOP, LEARNED };

drawSettings();
drawKeypad();
drawProgress();
syncBar();
ask();
