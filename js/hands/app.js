// The Hands page: how fast the left hand is against the right one (a comparison on your own cube), where it loses the
// time, training for the left hand, and what your real solves say about it.

import '../nav.js';
import { TRICKS, TEST, trickById } from './tricks.js';
import { H, judge, fingers, lastTest, speeds, slips, toTrain, daysSinceTest } from './score.js';
import { openRun } from './run.js';
import { fromSolves, recorded } from './real.js';
import { autoConnect } from '../smart/auto.js';
import { lineChart } from '../stats/chart.js';
import { toast } from '../state.js';

const $ = (id) => document.getElementById(id), esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n1 = (v) => (v === null || v === undefined ? '–' : v.toFixed(1)), pct = (v) => `${Math.round(100 * v)}%`;
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
const running = () => document.body.classList.contains('hd-running');

// ---------------------------------------------------------------- the answer
function top() {
  const t = lastTest(), j = t && judge(t);
  if (!j) {
    $('top').innerHTML = `<h1>Is your left hand slower?</h1><p>Both hands do the same tricks in mirror image, <code>R U R' U'</code> against <code>L' U' L U</code>, and your cube times every turn. ${TEST.length} tricks, three clean goes with each hand, about 3 minutes.</p><div class="btn-row"><button type="button" class="btn primary" data-run="compare">Compare my hands</button></div>`; return;
  }
  const off = Math.max(1, Math.round(100 * j.range)), left = j.ratio < 1;
  const head = !j.sure ? 'Your hands are too close to call' : left ? `Your left hand turns at ${pct(j.ratio)} of your right` : `Your left hand is the faster one, at ${pct(j.ratio)} of your right`;
  const again = daysSinceTest(), go = toTrain();
  $('top').innerHTML = `<h1>${head}</h1><p>${n1(j.L)} against ${n1(j.R)} turns a second over ${j.rows.length} tricks, give or take ${off} point${off > 1 ? 's' : ''}. Slips: ${j.sL} left, ${j.sR} right. Compared on ${day(t.t)}.</p>
    <div class="btn-row"><button type="button" class="btn primary" data-run="train">Train my left hand</button><button type="button" class="btn" data-run="compare">Compare again</button></div>
    <p class="hint">Training is about 3 minutes on ${go.map((x) => `<b>${esc(x.name.toLowerCase())}</b>`).join(', ')}: where it is furthest behind.${again >= 3 ? ` You’ve trained on ${again} days since you compared. Compare again to see what it did.` : ''}</p>`;
}

// ---------------------------------------------------------------- trick by trick
const bars = (L, R, max, note = ['', '']) => [['L', L, 'Left', note[0]], ['R', R, 'Right', note[1]]].map(([h, v, name, more]) => `<div class="hd-b ${h}" title="${name} hand: ${v === null ? 'not timed yet' : `${n1(v)} turns a second`}${more}"><i style="width:${v === null ? 0 : (78 * v) / max}%"></i><span>${n1(v)}</span></div>`).join('');
const legend = '<div class="hd-key"><span><i class="L"></i>left hand</span><span><i class="R"></i>right hand</span><span>turns a second</span></div>';
function tricks() {
  const rows = TRICKS.map((x) => { const s = speeds(x.id); return { x, ...s, ratio: s.L && s.R ? s.L / s.R : null, sl: ['L', 'R'].map((h) => { const v = slips(x.id, h); return v === null ? '' : `, ${pct(v)} of the last goes slipped`; }) }; });
  const timed = rows.filter((r) => r.L || r.R), max = Math.max(1, ...timed.flatMap((r) => [r.L || 0, r.R || 0])); rows.sort((a, b) => (a.ratio ?? 9) - (b.ratio ?? 9));
  $('tricks').innerHTML = `<h2>Trick by trick</h2>${timed.length ? legend : ''}<table class="hd-table"><thead><tr><th>Trick</th><th class="c-bars">${timed.length ? 'Speed' : ''}</th><th>${timed.length ? 'Left, as part of right' : ''}</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${esc(r.x.name)}</b><span class="hd-algs">${['L', 'R'].map((h) => `<span><i class="${h}"></i><code>${esc(r.x[h])}</code></span>`).join(' ')}</span></td>
    <td class="c-bars">${r.L || r.R ? bars(r.L, r.R, max, r.sl) : ''}</td><td class="num">${r.ratio ? pct(r.ratio) : ''}</td><td class="act"><button type="button" class="btn sm" data-one="${r.x.id}" aria-label="Practise ${esc(r.x.name)}">Practise</button></td></tr>`).join('')}</tbody></table>`;
}
function byFinger() {
  const t = lastTest(), f = t ? fingers(t) : []; $('fingers').hidden = !f.length; if (!f.length) return;
  const max = Math.max(...f.flatMap((x) => [x.L, x.R])), worst = [...f].sort((a, b) => a.ratio - b.ratio)[0];
  $('fingers').innerHTML = `<h2>Finger by finger</h2><p class="hd-sub">${worst.ratio < 0.95 ? `The ${worst.name.toLowerCase()} is where your left hand loses the most.` : 'No finger of your left hand stands out.'}</p>${legend}<table class="hd-table"><tbody>${f.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td class="c-bars">${bars(x.L, x.R, max)}</td><td class="num">${pct(x.ratio)}</td></tr>`).join('')}</tbody></table>
    <p class="hint">From the comparison: the time each finger needs for its turn, at the same place in the trick for both hands. It takes a U as a flick of the right index finger and a U' as one of the left, the usual way.</p>`;
}

// ---------------------------------------------------------------- your solves, and over time
let real; // undefined: not read yet
async function solves() {
  if (real === undefined) { if (!recorded().length) real = null; else { $('real').innerHTML = '<h2>In your solves</h2><p class="hint">Reading your last solves…</p>'; real = await fromSolves(() => !running()); if (running()) { real = undefined; return; } } }
  $('real').hidden = !real || real.solves < 10; if ($('real').hidden) return; const x = real, share = x.L / Math.max(1, x.L + x.R);
  $('real').innerHTML = `<h2>In your solves</h2><div class="hd-tiles"><div><b>${pct(share)}</b><span>of your R and L turns are L turns</span></div><div><b>${pct(x.pairs.L / Math.max(1, x.pairs.all))}</b><span>of your F2L pairs go in with the left hand alone</span></div><div><b>${x.y.toFixed(1)}</b><span>turns of the whole cube a solve, before the last layer</span></div>${x.ratio ? `<div><b>${pct(x.ratio)}</b><span>of your right hand’s speed, on the same two turns mirrored</span></div>` : ''}</div>
    <p class="hint">From ${x.solves} recorded solves, the ones where the last-layer alg proves which side faced you. In a solve you give the left hand the easy pairs, so the comparison above is the stricter one.</p>`;
}
function time() {
  const list = H.tests.map((t) => ({ t: t.t, j: judge(t) })).filter((x) => x.j); $('time').hidden = list.length < 2; if (list.length < 2) return;
  $('time').innerHTML = '<h2>Over time</h2><div id="chart"></div>'; const css = getComputedStyle(document.documentElement), col = (v) => css.getPropertyValue(v).trim();
  lineChart($('chart'), { series: [{ name: 'left hand', values: list.map((x) => x.j.L), color: col('--hd-l') }, { name: 'right hand', values: list.map((x) => x.j.R), color: col('--hd-r') }], xName: (i) => `${day(list[i].t)}: left at ${pct(list[i].j.ratio)}`, xTick: (i) => day(list[i].t), fmt: n1, height: 200, label: 'Turns a second of each hand in every comparison', trim: false });
}
const paint = () => { top(); tricks(); byFinger(); time(); solves(); };

// ---------------------------------------------------------------- pressing things
function run(kind, list) {
  openRun({ kind, list, onClose: (done) => { paint(); if (kind === 'compare') { scrollTo(0, 0); if (!done) toast('The comparison wasn’t finished, so it doesn’t count. Your single goes are kept.'); } } });
}
/** F2L cases whose alg for the left slots is L turns only, in those slots: the trick in the place you need it */
async function leftSlots(b) {
  b.disabled = true;
  try {
    const [{ loadSet }, { mainAlg }, { openDrill }] = await Promise.all([import('../algs/data.js'), import('../algs/store.js'), import('../algs/drill.js')]), set = await loadSet('f2l');
    const left = (a) => !!a && /[Ll]/.test(a.alg) && !/[Rrxyz]/.test(a.alg); openDrill({ set, cases: set.cases.filter((c) => left(mainAlg(c, 1)) && left(mainAlg(c, 2))), slots: [1, 2], back: 'Hands', onClose: paint });
  } catch (e) { console.error(e); toast('The drill couldn’t be loaded. Try again.'); }
  b.disabled = false;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('main.hd-main button'); if (!b) return; const d = b.dataset;
  if (d.run) run(d.run, d.run === 'train' ? toTrain() : TEST); else if (d.one) run('practise', [trickById(d.one)]); else if ('slots' in d) leftSlots(b);
});
document.addEventListener('hands-changed', () => { if (!running()) paint(); });
document.addEventListener('site-settings', () => time()); // the chart takes its colours from the theme
paint(); autoConnect();
