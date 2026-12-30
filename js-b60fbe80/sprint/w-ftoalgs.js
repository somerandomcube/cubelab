// FTO algs block: the learning happens on the FTO Algs page (lbt.html); this card sends you there
// and counts the 1L3T trainer reps that page saves. Leave the Sprint tab open: it notices the other
// tab's progress and moves on when the target is met.

import { algsToday } from './data.js';
import { btn, onAct } from './ui.js';

export function mountFtoAlgs(el, block, ctx) {
  const k = ctx.k;
  const draw = () => {
    const t = algsToday(k);
    const got = Math.max(0, t.l3t);
    const pct = Math.min(100, Math.round((100 * got) / block.n));
    const how = block.phase === 'l3t'
      ? ['Open FTO Algs → <b>1L3T</b>. Select the next 3–4 cases in the order shown (T/TCP first).', 'Open the trainer and drill your selection. "Weak first" puts your slowest cases up front.', 'A case counts as known when you start it with no pause.']
      : ['Open FTO Algs → <b>1L3T</b> trainer, mode <b>Recap</b>.', 'Go through every selected case. Note any you hesitate on and drill those again.'];
    el.innerHTML = `<div class="w-stage fa-stage">
      <div class="fa-count"><b>${got}</b> / ${block.n} trainer reps today</div>
      <div class="fa-bar"><i style="width:${pct}%"></i></div>
      <ol class="fa-how">${how.map((h) => `<li>${h}</li>`).join('')}</ol>
      <div class="btn-row center"><a class="btn primary" href="lbt.html" target="_blank" rel="noopener">Open FTO Algs ↗</a>${btn('recheck', 'Check progress', { cls: 'ghost' })}</div>
      <p class="hint">${t.total.l3t} trainer reps all-time. Keep this tab open: it ticks itself when you come back.</p>
    </div>`;
  };
  const check = () => { if (!ctx.refresh()) draw(); };
  const onStorage = (e) => { if (e.key === 'cubelab.l3t.times.v1') check(); };
  const onFocus = () => check();
  window.addEventListener('storage', onStorage);
  window.addEventListener('focus', onFocus);
  const off = onAct(el, { recheck: check });
  draw();
  return {
    busy: () => false,
    key: () => false,
    destroy: () => { off(); window.removeEventListener('storage', onStorage); window.removeEventListener('focus', onFocus); },
  };
}

export const ftoAlgsMet = (block, k) => algsToday(k).l3t >= block.n;

