// Shared bits for the Sprint page widgets.
export { toast, copyText } from '../state.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const kbd = (k) => `<kbd>${esc(k)}</kbd>`;
export const btn = (act, label, { key = '', cls = '', attrs = '' } = {}) =>
  `<button type="button" class="btn ${cls}" data-act="${act}" ${attrs}>${label}${key ? ' ' + kbd(key) : ''}</button>`;

// click handling by data-act, so widgets can re-render freely
export function onAct(el, handlers) {
  const f = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || !el.contains(b) || b.disabled) return;
    const h = handlers[b.dataset.act];
    if (h) { e.preventDefault(); h(b, e); }
  };
  el.addEventListener('click', f);
  return () => el.removeEventListener('click', f);
}

export const isTyping = (e) => {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
};

// letters in pairs: "AB CD E"
export const pairs = (letters) => {
  const out = [];
  for (let i = 0; i < letters.length; i += 2) out.push(letters.slice(i, i + 2).join(''));
  return out;
};

export const secs = (ms) => (ms == null || !Number.isFinite(ms) ? '—' : ms < 10000 ? (ms / 1000).toFixed(2) : ms < 60000 ? (ms / 1000).toFixed(1) : `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}`);

export { hint as keyHint } from '../phone.js';
// pointer on a timer zone behaves like Space
export function bindZone(zone, timer, { canStart = () => true } = {}) {
  const down = (e) => {
    if (e.button > 0) return;
    if (e.target.closest('button, a, input, textarea, select')) return;
    if (!timer.running && !canStart()) return;
    e.preventDefault();
    timer.down();
  };
  const up = (e) => { if (timer.armed) { e.preventDefault(); timer.up(); } };
  zone.addEventListener('pointerdown', down);
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', () => { if (timer.armed) timer.cancel(); });
}
