// "Pair" button in the top bar of every page: add or change a letter-pair word from anywhere
// on the site. Saves through store.js, so it lands in the cloud copy too when sync is on.
import { getWord, setWord, keyFor, isDouble, defaultWord, letters, allPairs } from './store.js';
import { lintWords, keptWords } from './lint.js';
import { onStatus, connected } from './sync.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const onPairsPage = /(^|\/)pairs\.html$/.test(location.pathname);

// the word check's problems for one pair (hints stay on the Letter pairs page)
function problemsOf(k) {
  const abc = letters();
  const keys = [...new Set([...allPairs(abc), ...abc, k])];
  return (lintWords(Object.fromEntries(keys.map((x) => [x, getWord(x)])), keptWords()).get(k) || []).filter((i) => i.level === 'problem');
}

function syncText(s) {
  if (!connected()) return '<a href="pairs.html#sync">Saved on this device only · set up sync</a>';
  return {
    syncing: 'Syncing…',
    waiting: 'Saved here · uploading…',
    ok: 'Synced with your other devices',
    offline: 'Offline · will sync when back online',
    error: `<a href="pairs.html#sync">Sync problem: ${esc(s.msg)}</a>`,
  }[s.state] || '';
}

export function initQuickPair() {
  const bar = document.querySelector('.topbar');
  if (!bar || document.querySelector('.qp-btn')) return;
  const wrap = document.createElement('div');
  wrap.className = 'qp';
  wrap.innerHTML = '<button type="button" class="qp-btn" aria-expanded="false" aria-haspopup="dialog" title="Add or change a letter-pair word">🔤 Pair<i class="qp-dot" aria-hidden="true"></i></button>' +
    '<div class="qp-pop" role="dialog" aria-label="Letter-pair word" hidden><form>' +
    '<input class="qp-key" maxlength="2" placeholder="AB" aria-label="Letters" autocomplete="off" autocapitalize="characters" spellcheck="false" />' +
    '<input class="qp-word" placeholder="word" aria-label="Word" autocomplete="off" autocapitalize="off" spellcheck="false" />' +
    '<button class="btn small" type="submit">Save</button></form>' +
    '<div class="qp-now" role="status"></div>' +
    `<div class="qp-foot"><span class="qp-sync"></span>${onPairsPage ? '' : '<a class="qp-all" href="pairs.html">All words</a>'}</div></div>`;
  bar.append(wrap);

  const btn = wrap.querySelector('.qp-btn'), pop = wrap.querySelector('.qp-pop');
  const keyIn = wrap.querySelector('.qp-key'), wordIn = wrap.querySelector('.qp-word');
  const now = wrap.querySelector('.qp-now'), sync = wrap.querySelector('.qp-sync'), dot = wrap.querySelector('.qp-dot');

  const key = () => keyFor(keyIn.value.replace(/[^\p{L}]/gu, ''));
  function showKey() {
    const k = key();
    if (k.length < 1) { now.textContent = 'Type one or two letters'; return; }
    if (isDouble(k)) { now.textContent = `${k} never comes up in a solve`; return; }
    const w = getWord(k);
    now.innerHTML = `<b>${esc(k)}</b> is ${w ? `“${esc(w)}”` : 'empty'}${w && w !== defaultWord(k) && defaultWord(k) ? ` <span class="muted">(starter: ${esc(defaultWord(k))})</span>` : ''}`;
  }
  keyIn.addEventListener('input', () => {
    keyIn.value = keyIn.value.replace(/[^\p{L}]/gu, '').toUpperCase();
    showKey();
    if (keyIn.value.length === 2) { wordIn.value = getWord(key()); wordIn.focus(); wordIn.select(); }
  });
  wrap.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const k = key();
    if (!k || isDouble(k)) { keyIn.focus(); showKey(); return; }
    setWord(k, wordIn.value);
    const warn = problemsOf(k).map((i) => `<div class="qp-warn">⚠ ${esc(i.msg)} · <a href="pairs.html#${esc(k)}">change</a></div>`).join('');
    now.innerHTML = `Saved: <b>${esc(k)}</b> = ${getWord(k) ? `“${esc(getWord(k))}”` : 'no word'}${warn}`;
    keyIn.value = '';
    wordIn.value = '';
    keyIn.focus();
  });

  const open = (yes) => {
    pop.hidden = !yes;
    btn.setAttribute('aria-expanded', String(yes));
    if (yes) { keyIn.value = ''; wordIn.value = ''; showKey(); keyIn.focus(); } else btn.blur();
  };
  btn.addEventListener('click', () => open(pop.hidden));
  // keep typing here away from page shortcuts (timer Space, memo keys …)
  for (const t of ['keydown', 'keyup', 'keypress']) pop.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'keydown' && e.key === 'Escape') open(false); });
  document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !wrap.contains(e.target)) open(false); });

  onStatus((s) => {
    sync.innerHTML = syncText(s);
    dot.className = `qp-dot ${connected() ? s.state : 'off'}`;
    btn.title = `Add or change a letter-pair word · ${sync.textContent}`;
  });
}

initQuickPair();
