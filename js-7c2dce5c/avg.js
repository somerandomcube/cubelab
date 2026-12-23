// What the average window shows: every solve in it, the ones that don't count in brackets, and for solves
// recorded with a cube where the time went (cross, F2L, OLL, PLL). A click opens the solve.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STEPS = [['cross', 'Cross'], ['f2l', 'F2L'], ['oll', 'OLL'], ['pll', 'PLL']], sec = (ms) => (ms / 1000).toFixed(2), MAX = 100;
let run = 0;

/** win: the solves; eff: their times with penalties (Infinity = DNF); cut: Set of places that don't count; first: number of the first one; text(solve) */
export async function paintAverage(el, { win, eff, cut, first, text, open }) {
  const me = ++run, fine = eff.filter(Number.isFinite), lo = Math.min(...fine), hi = Math.max(...eff), many = win.length > 1;
  const cls = (i) => (!many ? '' : eff[i] === lo ? ' best' : eff[i] === hi ? ' worst' : '');
  el.innerHTML = `<div class="av-steps" hidden></div><div class="av-list">${win.map((s, i) => `<button type="button" class="av-row${cls(i)}" data-i="${i}"><span class="n">${first + i}</span><b>${cut.has(i) ? `(${esc(text(s))})` : esc(text(s))}</b><span class="s">${esc(s.scr)}</span></button>`).join('')}</div>`;
  el.onclick = (e) => { const b = e.target.closest('.av-row'); if (b) open(+b.dataset.i); };
  if (win.length > MAX || !win.some((s) => s.bt)) return;
  const { analysisOf, splitsOf } = await import('./smart/recon.js'), all = [];
  for (const [i, s] of win.entries()) { const a = s.bt && s.pen !== 'dnf' ? await analysisOf(s) : null, x = a && splitsOf(a); if (me !== run) return; if (x) all.push([i, x]); }
  if (!all.length) return;
  const sum = (x) => STEPS.reduce((a, [k]) => a + x[k], 0), top = Math.max(...all.map(([, x]) => sum(x))), mean = (k) => all.reduce((a, [, x]) => a + x[k], 0) / all.length;
  for (const [i, x] of all) {
    const bar = document.createElement('span'); bar.className = 'av-bar'; bar.title = STEPS.map(([k, n]) => `${n} ${sec(x[k])}`).join(' · ');
    bar.innerHTML = STEPS.map(([k]) => `<i class="k-${k}" style="width:${(x[k] / top * 100).toFixed(1)}%"></i>`).join(''); el.querySelector(`[data-i="${i}"]`).append(bar);
  }
  const box = el.querySelector('.av-steps'); box.hidden = false;
  box.innerHTML = STEPS.map(([k, n]) => `<span class="k-${k}"><b>${sec(mean(k))}</b>${n}</span>`).join('') + (all.length < win.length ? `<small>over the ${all.length} recorded ${all.length === 1 ? 'solve' : 'solves'} with all four steps</small>` : '');
}
