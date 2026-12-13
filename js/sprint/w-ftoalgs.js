// FTO algs block: the learning happens on the FTO Algs page (lbt.html); this card sends you there
// and counts what that page saves (LBT cases ticked as learned, 1L3T trainer reps). Leave the Sprint
// tab open: it notices the other tab's progress and moves on when the target is met.

import { algsToday } from './data.js';
import { btn, onAct } from './ui.js';

export function mountFtoAlgs(el, block, ctx) {
  const k = ctx.k;
  const lbt = block.phase === 'lbt';
  const draw = () => {
    const t = algsToday(k);
    const got = lbt ? t.lbt : t.l3t;
    const pct = Math.min(100, Math.round((100 * Math.max(0, got)) / block.n));
    const how = lbt
      ? ['Open FTO Algs → <b>LBT</b>. Work down the list from the top (essentials first).', 'Learn a case until you can do it without looking, then tick it as learned.', 'Do each new alg 10 times slowly, then 10 times at speed.']
      : block.phase === 'l3t'
        ? ['Open FTO Algs → <b>1L3T</b>. Select the next 3–4 cases in the order shown (T/TCP first).', 'Open the trainer and drill your selection. "Weak first" puts your slowest cases up front.', 'A case counts as known when you start it with no pause.']
        : ['Open FTO Algs → <b>1L3T</b> trainer, mode <b>Recap</b>.', 'Go through every selected case. Note any you hesitate on and drill those again.'];
    el.innerHTML = `<div class="w-stage fa-stage">
      <div class="fa-count"><b>${Math.max(0, got)}</b> / ${block.n} ${lbt ? 'LBT cases learned today' : 'trainer reps today'}</div>
      <div class="fa-bar"><i style="width:${pct}%"></i></div>
      <ol class="fa-how">${how.map((h) => `<li>${h}</li>`).join('')}</ol>
      <div class="btn-row center"><a class="btn primary" href="lbt.html" target="_blank" rel="noopener">Open FTO Algs ↗</a>${btn('recheck', 'Check progress', { cls: 'ghost' })}</div>
      <p class="hint">${lbt ? `${t.total.lbt} LBT cases learned so far.` : `${t.total.l3t} trainer reps all-time.`} Keep this tab open: it ticks itself when you come back.</p>
    </div>`;
  };
  const check = () => { if (!ctx.refresh()) draw(); };
  const onStorage = (e) => { if (e.key === 'cubelab.lbt.v1' || e.key === 'cubelab.l3t.times.v1') check(); };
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

export const ftoAlgsMet = (block, k) => {
  const t = algsToday(k);
  return (block.phase === 'lbt' ? t.lbt : t.l3t) >= block.n;
};

