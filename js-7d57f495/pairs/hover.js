// Hover (or focus) anything with data-pair to see its word; click / Enter to change it there.
// data-note on a letter inside adds a second line.
import { getWord, setWord, resetWord, isEdited, isDouble, defaultWord, saveFailed } from './store.js';
import { say } from '../phone.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const box = (cls, role) => {
  const d = document.createElement('div');
  d.className = cls;
  d.setAttribute('role', role);
  document.body.append(d);
  return d;
};

function place(el, target) {
  const r = target.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  el.style.top = `${r.top - h - 8 >= 8 ? r.top - h - 8 : Math.min(innerHeight - h - 8, r.bottom + 8)}px`;
}

export function initPairHover({ toast = () => {} } = {}) {
  const tip = box('pair-tip', 'tooltip'), pop = box('pair-pop', 'dialog');
  tip.id = 'pairTip';
  let shown = null, editing = null, anchor = null;

  const hide = () => {
    if (shown) shown.removeAttribute('aria-describedby');
    shown = null;
    tip.classList.remove('show');
  };
  function show(t, note) {
    const key = t.dataset.pair, word = getWord(key), dbl = isDouble(key);
    tip.innerHTML = `<div><b class="k">${esc(key)}</b> ${word ? `<span class="w">${esc(word)}</span>` : `<span class="none">${dbl ? 'never comes up in a solve' : 'no word yet'}</span>`}</div>` +
      (dbl ? '' : `<small>${note ? `${esc(note)} · ` : ''}${say('click', 'tap')} to ${word ? 'change' : 'add'}</small>`);
    if (shown && shown !== t) shown.removeAttribute('aria-describedby');
    shown = t;
    t.setAttribute('aria-describedby', 'pairTip');
    tip.classList.add('show');
    place(tip, t);
  }

  function close({ save = false, refocus = false } = {}) {
    if (!editing) return;
    const key = editing, a = anchor;
    const value = pop.querySelector('input').value.replace(/\s+/g, ' ').trim();
    editing = null;
    pop.classList.remove('show');
    if (save && value !== getWord(key)) {
      setWord(key, value);
      toast(saveFailed() ? 'Could not save: browser storage is full or blocked' : `${key} = ${getWord(key) || 'no word'}`);
    }
    if (refocus) (a && a.isConnected ? a : document.querySelector(`[data-pair="${CSS.escape(key)}"]`))?.focus({ preventScroll: true });
    hide();
  }
  function open(t) {
    close({ save: true });
    const key = t.dataset.pair;
    if (isDouble(key)) return;
    hide();
    editing = key;
    anchor = t;
    pop.setAttribute('aria-label', `Word for ${key}`);
    pop.innerHTML = `<form><b class="k">${esc(key)}</b><input class="text-input" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Word for ${esc(key)}" />` +
      '<button class="btn small" type="submit">Save</button></form>' +
      `<div class="row">${isEdited(key) && defaultWord(key) ? `<button type="button" class="link" data-reset>Back to “${esc(defaultWord(key))}”</button>` : '<span></span>'}` +
      `<a href="pairs.html#${encodeURIComponent(key)}">All words</a></div>`;
    const input = pop.querySelector('input');
    input.value = getWord(key);
    pop.classList.add('show');
    place(pop, t);
    input.focus({ preventScroll: true });
    input.select();
  }
  pop.addEventListener('submit', (e) => { e.preventDefault(); close({ save: true, refocus: true }); });
  pop.addEventListener('click', (e) => {
    if (e.target.closest('[data-reset]')) {
      const k = editing;
      close();
      resetWord(k);
      toast(`${k} = ${getWord(k)}`);
    } else if (e.target.closest('a')) close({ save: true });
  });
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close({ refocus: true }); }
  });

  const at = (e) => (e.target instanceof Element ? e.target.closest('[data-pair]') : null);
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch' || editing) return;
    const t = at(e);
    if (t) show(t, e.target.closest('[data-note]')?.dataset.note || '');
    else if (shown) hide();
  });
  document.documentElement.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', (e) => { const t = at(e); if (t && !editing && t.matches(':focus-visible')) show(t, ''); });
  document.addEventListener('focusout', (e) => { if (at(e)) hide(); });
  document.addEventListener('pointerdown', (e) => { if (editing && !pop.contains(e.target)) close({ save: true }); });
  document.addEventListener('click', (e) => { const t = at(e); if (t) open(t); });
  document.addEventListener('keydown', (e) => {
    const t = at(e);
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(t); }
    if (e.key === 'Escape') hide();
  });
  addEventListener('scroll', () => {
    if (shown) hide();
    if (editing && anchor?.isConnected) place(pop, anchor);
  }, { passive: true, capture: true });
}
