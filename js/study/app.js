// FTO alg study page: switches between the LBT list, the 1L3T list and the embedded
// L3T trainer. The view you open loads first; the other list follows so both
// learned counters fill in.

import { $ } from './common.js';
import { archivedOn, edgeFade } from '../nav.js';
import * as lbt from './lbt.js';
import * as l3t from './l3t.js';

const VIEW_KEY = 'cubelab.study.view';

const VIEWS = {
  lbt: lbt.init,
  l3t: l3t.init,
  trainer: l3t.showTrainer,
};

// LBT is archived: its tab shows only when switched on in Settings.
const lbtOn = () => archivedOn('lbt');
document.querySelector('.view-btn[data-view="lbt"]').hidden = !lbtOn();
document.addEventListener('site-settings', () => { document.querySelector('.view-btn[data-view="lbt"]').hidden = !lbtOn(); });

function show(view, mode) {
  if (!VIEWS[view] || (view === 'lbt' && !lbtOn())) view = 'l3t';
  for (const b of document.querySelectorAll('.view-btn')) {
    b.classList.toggle('active', b.dataset.view === view);
    b.setAttribute('aria-selected', String(b.dataset.view === view));
  }
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `view-${view}`;
  try { localStorage.setItem(VIEW_KEY, view); } catch { /* ignore */ }
  return VIEWS[view](mode);
}

// ------------------------------------------------------------------ learned counters

document.addEventListener('learned-count', (e) => {
  const { name, done, total } = e.detail;
  const item = $(`total-${name}`);
  item.querySelector('b').textContent = `${done} / ${total}`;
  item.querySelector('.bar i').style.width = `${(100 * done) / total}%`;
  item.hidden = false;
  $('totalBox').hidden = false;
});

// Tab buttons and in-page buttons like "Train" carry data-view (and optionally data-mode).
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-view]');
  if (!el) return;
  e.preventDefault();
  show(el.dataset.view, el.dataset.mode);
  if (!el.classList.contains('view-btn')) window.scrollTo(0, 0);
});

for (const id of ['tierNav', 'l3tNav']) edgeFade($(id));
$('introVideo').href = l3t.INTRO_VIDEO;

let start = new URLSearchParams(location.search).get('view');
try { start ||= localStorage.getItem(VIEW_KEY); } catch { /* ignore */ }
Promise.resolve(show(start)).finally(() => { if (lbtOn()) lbt.init(); l3t.init(); });
