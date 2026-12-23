// The timer's own layout: your last solve as a tape. Every turn is a stripe in the colour of the layer that turned, a stop
// is a gap, and an F2L pair with two or more stops in it gets a frame: those pairs are what makes a slow solve (measured on
// the user's 164 recorded solves: 10.9 without one, 13.5 with two). Under it one sentence, that same pair to do again, and
// the solves of this sitting. Another solve of the sitting shows by clicking it.

import { fmtSolve, fmtClock, effMs } from './state.js';
import { turnsOf } from './smart/recon.js';
import { shortLabel } from './smart/steptable.js';
import { onRound } from './smart/round.js';
import * as hub from './smart/hub.js';

export const FACE = { U: '#f5f5f2', R: '#e0242c', F: '#17b355', D: '#fbd91c', L: '#ff8412', B: '#2f6ff0' };
export const STOP = 300, STUCK = 2; // ms between two turns that count as a stop; so many in one pair and it got stuck
const SITTING = 30 * 60e3, ROWS = 10, CUBE3 = new Set(['333', '333oh']);
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
export const words = (n) => NUM[n] || String(n);
const $ = (s) => document.querySelector(s), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const sec = (ms) => (ms / 1000).toFixed(2), secs = (ms) => `${sec(ms)}\u00a0s`; // the unit stays with its number
const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);

/** the F2L pairs of a studied solve: [{ i: its step, name: '1' | '3+4', a, b (ms), n, stops: [[from, to]], short, slotless }] */
export function pairsOf(st, turns) {
  return st.steps.flatMap((s, i) => {
    if (s.kind !== 'f2l' || !s.pair) return [];
    const stops = []; for (let k = s.from + 1; k < s.to; k++) if (turns[k].t - turns[k - 1].t > STOP) stops.push([turns[k - 1].t, turns[k].t]);
    return [{ i, name: String(s.pair), a: s.at, b: s.at + s.time, n: s.n, stops, short: s.case && s.over >= 3 ? s.n - s.over : null, elsewhere: s.slot !== undefined && !s.case }];
  });
}
export const isStuck = (p) => p.stops.length >= STUCK;
export const pairName = (p) => (p.name.includes('+') ? `Pairs ${p.name.replaceAll('+', ' and ')}` : `Pair ${p.name}`);

/** a stretch of a solve drawn w × h px: span = how many ms the whole width stands for */
export function tapeSvg(turns, { w, h, ms, from = 0, span = ms, stripe = 4, pairs = [], gaps = true, label = '' }) {
  const x = (t) => ((t - from) / span) * w, end = Math.min(w, x(from + ms)), f = (v) => v.toFixed(1); let g = `<rect width="${f(Math.max(1, end))}" height="${h}" fill="var(--bed)"/>`;
  if (gaps) for (const p of pairs) if (isStuck(p)) for (const [a, b] of p.stops) { const q = x(b) - x(a) - stripe - 3; if (q > 2) g += `<rect x="${f(x(a) + stripe + 1.5)}" width="${f(q)}" height="${h}" fill="var(--gap)"/>`; }
  for (const { m, t } of turns) if (t >= from && t <= from + ms + 1) g += `<rect x="${f(Math.max(0, Math.min(end - stripe, x(t))))}" width="${stripe}" height="${h}" fill="${FACE[m[0]]}"/>`;
  for (const p of pairs) if (isStuck(p)) { const k = h > 40 ? 3 : 2; g += `<rect x="${f(x(p.a) + k / 2)}" y="${k / 2}" width="${f(Math.max(k, Math.min(end, x(p.b) + stripe) - x(p.a) - k))}" height="${h - k}" fill="none" stroke="var(--bed-ink)" stroke-width="${k}"/>`; }
  return `<svg width="${f(w)}" height="${h}" viewBox="0 0 ${f(w)} ${h}" role="img" aria-label="${esc(label)}">${g}</svg>`;
}

let x = null, picked = null, shownId = null, seq = 0, now = null, more = false, again = null; // now: { s, i, turns, st, pairs, worst }
export const tapeOn = () => document.documentElement.classList.contains('tape');
const study = () => import('./smart/study.js');

// ---------------------------------------------------------------- your usual pair, from your last recorded solves
let usualKey = '', usualVal = null;
async function usual() {
  const list = x.solves().filter((s) => s.bt && s.pen !== 'dnf').slice(-60), key = list.length ? `${list.length} ${list.at(-1).id}` : ''; if (key === usualKey) return usualVal; if (!list.length) return null;
  const { studyAll } = await study(), by = new Map(list.map((s) => [s.id, s])), clean = [], calm = [], held = [];
  for (const st of await studyAll(list)) { const s = by.get(st.id), p = pairsOf(st, turnsOf(s)); if (!p.length) continue; clean.push(...p.filter((q) => !q.stops.length && !q.name.includes('+')).map((q) => q.b - q.a)); (p.some(isStuck) ? held : calm).push(effMs(s)); }
  usualKey = key; usualVal = { pair: clean.length >= 8 ? mean(clean) : null, calm: calm.length >= 5 ? mean(calm) : null, held: held.length >= 5 ? mean(held) : null }; return usualVal;
}

// ---------------------------------------------------------------- the last solve
function names(st, w, ms) {
  const out = []; for (const s of st.steps) {
    if (['auf', 'll'].includes(s.kind) || (!s.time && !s.n)) continue; const l = shortLabel(s.label), n = s.kind === 'f2l' ? pairName({ name: String(s.pair) }) : s.kind === 'cross' ? (/^x+cross/i.test(l) ? l.replace(/^x/, 'X') : 'Cross') : { fb: 'First block', sb: 'Second block', lse: 'Last six edges' }[s.kind] || l.replace(/ →.*/, '');
    out.push({ s, n, a: (s.at / ms) * w });
  }
  return out;
}
function paintNames() {
  const { st, pairs, s } = now, box = $('#tpNames'), w = box.clientWidth, list = names(st, w, st.total || s.ms); let free = -9;
  const wide = (t) => t.length * (w < 760 ? 6.7 : 7.7) + 10, bad = (l) => pairs.find((p) => st.steps[p.i] === l.s && isStuck(p));
  // the framed pairs always have their name; the others where there is room
  const taken = list.filter(bad).map((l) => [l.a, l.a + wide(l.n)]);
  box.innerHTML = list.map((l) => {
    const p = pairs.find((q) => st.steps[q.i] === l.s), b = !!bad(l), left = Math.min(l.a, w - wide(l.n) + 10);
    if (!b && (left < free || taken.some(([a, e]) => left < e && left + wide(l.n) > a))) return ''; free = Math.max(free, left + wide(l.n));
    return p ? `<button type="button" data-again="${p.i}" class="${b ? 'bad' : ''}" style="left:${left.toFixed(0)}px" title="Do this pair again">${l.n}</button>` : `<span style="left:${left.toFixed(0)}px">${esc(l.n)}</span>`;
  }).join('');
}
function paintTape(sweep = false) {
  const { s, turns, pairs } = now, el = $('#tpTape'), w = el.clientWidth; if (!w) return;
  el.classList.toggle('tp-sweep', sweep); el.innerHTML = tapeSvg(turns, { w, h: el.clientHeight, ms: Math.max(s.ms, turns.at(-1)?.t || 0), stripe: w < 760 ? 2.6 : Math.min(5.5, w / 300), pairs, label: `${fmtSolve(s)}, ${turns.length} turns` });
  if (now.st) paintNames(); else $('#tpNames').innerHTML = '';
}
const again4 = () => (hub.connected() ? '<span>or turn any layer four times</span>' : '');
function sentence(u) {
  const { worst, pairs, s, st } = now, rest = pairs.filter((p) => isStuck(p) && p !== worst);
  const foot = (big) => `<div class="tp-go">${big ? `<button type="button" class="tp-big" data-again="${worst.i}">Do that pair again</button>${again4()}` : ''}<button type="button" class="cs-link" data-act="open">Watch and details</button></div>`;
  if (s.pen === 'dnf') return `<h2>DNF</h2><p>The turns are kept, but a solve that wasn’t finished has no steps to compare.</p>${foot(false)}`;
  if (!st) return `<p>This solve couldn’t be split into its steps${s.bt ? '' : ': some of its turns got lost'}.</p>${foot(false)}`;
  if (worst) {
    const n = worst.short ? `This one can go in with ${worst.short} turns; you used ${worst.n}.` : worst.elsewhere ? 'One of its pieces was locked in another slot.' : `You used ${worst.n} turns.`;
    return `<h2>${pairName(worst)} got stuck: ${secs(worst.b - worst.a)} with ${words(worst.stops.length)} stops in it.</h2><p>${u && u.pair ? `A pair without a stop takes you ${secs(u.pair)}. ` : ''}${n}${rest.length ? ` ${rest.map((p) => `${pairName(p)} got stuck too (${secs(p.b - p.a)}).`).join(' ')}` : ''}</p>${foot(true)}`;
  }
  if (!pairs.length) return foot(false);
  return `<h2>No pair got stuck.</h2><p>${u && u.calm && u.held && u.calm < u.held ? `Solves like this one average ${sec(u.calm)} for you. The ones with a stuck pair average ${sec(u.held)}.` : 'That is what makes a fast solve: every pair in one go.'}</p><p id="tpTip"></p>${foot(false)}`;
}
async function show(sweep = false) {
  if (!x || !tapeOn()) return; const list = x.solves(); let i = picked ? list.findIndex((s) => s.id === picked) : -1; if (i < 0) { picked = null; i = list.length - 1; }
  const me = ++seq, s = list[i], box = $('#tpBox'), under = $('#tpUnder'), say = $('#tpSay'); under.hidden = !s; shownId = s ? s.id : null;
  if (!s) { box.hidden = true; now = null; return; }
  sitting();
  if (!s.bt) {
    now = null; box.hidden = true;
    say.innerHTML = `${i === list.length - 1 ? '' : `<h2>${fmtSolve(s)}</h2>`}${CUBE3.has(x.event()) && !hub.connected() ? '<p>Solve with your smart cube connected and every turn shows up here, with the pair that got stuck.</p>' : ''}<div class="tp-go"><button type="button" class="cs-link" data-act="open">${i === list.length - 1 ? 'Last solve: details' : 'Details'}</button></div>`; return;
  }
  let turns = []; try { turns = turnsOf(s); } catch { /* unreadable: the time stands */ }
  const same = now && now.s.id === s.id; now = { s, i, turns, st: same ? now.st : null, pairs: same ? now.pairs : [], worst: null }; box.hidden = !turns.length; if (!same) say.innerHTML = ''; paintTape(sweep);
  if (x.event() === '333bf') { say.innerHTML = '<div class="tp-go"><button type="button" class="cs-link" data-act="open">Watch and details</button></div>'; return; } // the check of the memo has its own line (timer-smart.js)
  const st = s.pen === 'dnf' ? null : await study().then((m) => m.studyOf(s)).catch((e) => { console.error(e); return null; }); if (me !== seq) return;
  now.st = st; now.pairs = st ? pairsOf(st, turns) : []; now.worst = now.pairs.filter(isStuck).sort((a, b) => (b.b - b.a) - (a.b - a.a))[0] || null; paintTape(); say.innerHTML = sentence(usualVal);
  const u = await usual().catch((e) => { console.error(e); return null; }); if (me !== seq || !now) return; say.innerHTML = sentence(u); sitting();
  if (now.st && !now.worst && x.opts.tips) { const { tipsOf, tipHtml } = await import('./smart/report.js'), t = await tipsOf(s, list, 1).catch(() => null), p = $('#tpTip'); if (me === seq && p && t && t.list.length) p.innerHTML = `What cost most here: ${tipHtml(t.list[0])}`; }
}

// ---------------------------------------------------------------- this sitting
/** the solves done in one go, newest first (indexes): up to half an hour between two of them */
export function sittingOf(list) {
  const out = []; for (let i = list.length - 1; i >= 0 && out.length < 200; i--) { if (out.length && !(list[i].ts && list[out.at(-1)].ts - list[i].ts <= SITTING)) break; out.push(i); } return out;
}
let sitSeq = 0;
async function sitting() {
  const list = x.solves(), all = sittingOf(list), el = $('#tpSit'), me = ++sitSeq; if (!all.length) { el.innerHTML = ''; return; }
  const rows = (more ? all : all.slice(0, ROWS)).map((i) => ({ i, s: list[i] })), w = Math.max(120, (el.clientWidth || 340) - 74), ok = all.map((i) => list[i]).filter((s) => s.pen !== 'dnf'), span = Math.max(...rows.map((r) => r.s.ms), 1), last = list.at(-1).ts, old = Date.now() - last > SITTING, m = mean(ok.map(effMs));
  const m3 = CUBE3.has(x.event()), readable = m3 && rows.some((r) => r.s.bt);
  const draw = (P) => {
    const stuck = P ? [...P.values()].reduce((a, p) => a + p.filter(isStuck).length, 0) : null, head = [`${all.length === 1 ? 'one solve' : `${all.length} solves`}`, m !== null && all.length > 1 && `mean ${fmtClock(m)}`, stuck !== null && P.size && `${words(stuck)} stuck ${stuck === 1 ? 'pair' : 'pairs'}`].filter(Boolean).join(', ');
    el.innerHTML = `<h2>${old ? `Last sitting, ${new Date(last).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'This sitting'}: ${head}</h2>${rows.map(({ i, s }) => { let t = []; if (s.bt) try { t = turnsOf(s); } catch { /* none to draw */ } return `<button type="button" class="tp-row" data-i="${i}"${s.id === shownId ? ' aria-current="true"' : ''}><b>${fmtSolve(s)}</b><i>${tapeSvg(t, { w, h: 18, ms: s.ms, span, stripe: 2, pairs: (P && P.get(s.id)) || [], gaps: false, label: '' })}</i></button>`; }).join('')}${all.length > rows.length ? `<button type="button" class="cs-link" data-act="more">Show all ${all.length}</button>` : ''}`;
  };
  if (!readable) { draw(null); return; }
  const got = new Map(), these = all.map((i) => list[i]), { studyOf } = await study(); let calls = 0; if (me !== sitSeq) return;
  if (!el.firstChild || !el.querySelector(`[data-i="${rows[0].i}"]`)) draw(null);
  for (const s of these) { if (!s.bt || s.pen === 'dnf') continue; const st = await studyOf(s); if (me !== sitSeq) return; if (st) got.set(s.id, pairsOf(st, turnsOf(s))); if (++calls % 8 === 0) { await new Promise((r) => setTimeout(r)); if (me !== sitSeq) return; } }
  draw(got);
}

// ---------------------------------------------------------------- one pair again
const idle = () => !x.timer.busy();
export const againOpen = () => !!again;
async function openAgain(step) {
  if (again || !now || !now.st || x.timer.running()) return; const p = now.pairs.find((q) => q.i === step); if (!p) return;
  x.timer.cancel(); const at = scrollY; let left = false; again = { close() { left = true; } }; document.body.classList.add('again-open'); $('#tpAgain').hidden = false; x.pause(true); scrollTo(0, 0);
  const shut = () => { again = null; document.body.classList.remove('again-open'); $('#tpAgain').hidden = true; $('#tpAgain').innerHTML = ''; x.pause(false); scrollTo(0, at); show(); };
  try {
    const { runAgain } = await import('./smart/again.js'); if (left) { shut(); return; }
    again = runAgain($('#tpAgain'), { solve: now.s, st: now.st, pair: p, connect: x.connect, onClose: shut });
  } catch (e) { console.error(e); shut(); }
}

// ---------------------------------------------------------------- the page
let lastSeen = null;
const newest = () => { const s = x.solves().at(-1); return s ? `${s.id} ${s.pen} ${s.ms} ${s.bt ? s.bt.m.length : 0}` : ''; };
/** the solves changed: a new one shows itself, a deleted one goes */
function changed() {
  if (!tapeOn()) return; const k = newest(), was = lastSeen; lastSeen = k; if (k !== was) picked = null; if (again) return;
  const fresh = k && was !== null && k.split(' ')[0] !== (was || '').split(' ')[0]; if (k !== was || !now || !x.solves().some((s) => s.id === shownId)) show(fresh); else sitting();
}
export function initTape(ctx) {
  x = ctx; lastSeen = newest();
  document.addEventListener('solves-changed', changed); document.addEventListener('session-changed', () => { picked = null; more = false; lastSeen = newest(); show(); });
  $('#tpUnder').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; b.blur();
    if (b.dataset.again) openAgain(Number(b.dataset.again)); else if (b.dataset.act === 'open') { const i = x.solves().findIndex((s) => s.id === shownId); if (i >= 0) x.open(i); } else if (b.dataset.act === 'more') { more = true; sitting(); } else if (b.dataset.i) { const s = x.solves()[Number(b.dataset.i)]; if (!s) return; picked = s.id; show(); if (innerWidth <= 760) $('#tpBox').scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  });
  $('#tpNames').addEventListener('click', (e) => { const b = e.target.closest('[data-again]'); if (b) { b.blur(); openAgain(Number(b.dataset.again)); } });
  let w = 0; new ResizeObserver(() => { const n = $('#tpTape').clientWidth; if (n && n !== w) { w = n; if (now) paintTape(); if (tapeOn()) sitting(); } }).observe($('#cst'));
  onRound(() => now && now.worst && openAgain(now.worst.i), { when: () => tapeOn() && !again && idle() && !x.ready() && !!now && !!now.worst });
  hub.on('status', () => { const c = $('#tpBar [data-tp="cube"]'); if (c) c.textContent = cubeText(); if (tapeOn() && now && !again && idle()) $('#tpSay').innerHTML = sentence(usualVal); });
  hub.on('battery', () => { $('#tpBar [data-tp="cube"]').textContent = cubeText(); });
  // keys belong to the pair while it is open: Escape goes back, space does nothing
  for (const t of ['keydown', 'keyup']) addEventListener(t, (e) => { if (!again || document.querySelector('dialog[open]')) return; e.stopImmediatePropagation(); if (t === 'keydown' && e.key === 'Escape') again.close(); else if (e.code === 'Space' && !e.target.closest?.('button')) e.preventDefault(); }, true);
  show();
}
const cubeText = () => (hub.connected() ? `Cube connected${hub.cube.battery != null ? `, ${hub.cube.battery}%` : ''}` : 'Connect cube');
export const showTape = () => { if (x) { lastSeen = newest(); show(); } };
