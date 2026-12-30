// The screen you turn in front of: left hand on the left, right hand on the right, the one whose turn it is lit up.
// The cube says when a go starts and ends, so nothing has to be pressed.
//   compare   every trick of the test, three clean goes with each hand, the hands taking turns
//   train     the left hand on a few tricks, chasing a speed that follows what it can do
//   practise  one trick for as long as you like

import * as hub from '../smart/hub.js';
import { openConnect } from '../smart/connect.js';
import { autoConnect, autoText, onAuto } from '../smart/auto.js';
import { TEST, FEW, Follow, sideOf } from './tricks.js';
import { addGo, addTest, median, nextPace, paceOf, perTurn, save, setPace, speeds, trained } from './score.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NAME = { L: 'Left hand', R: 'Right hand' }, OTHER = { L: 'R', R: 'L' }, n1 = (v) => (v === null || v === undefined ? '–' : v.toFixed(1));
const GOES = 3, TRIES = 6, CLEAN = 10; // a comparison: clean goes per hand, and how many tries at most; training: clean goes per trick
/** the hands take turns, and each starts as often as the other: getting warm or tired then costs both the same */
const ORDER = [['R', 'L', 'L', 'R', 'R', 'L'], ['L', 'R', 'R', 'L', 'L', 'R']];

let wanted = () => false;

/** kind: 'compare' | 'train' | 'practise'; list: the tricks (train, practise); onClose(finished) */
export function openRun({ kind, list = TEST, onClose = () => {} }) {
  const el = document.createElement('div'); el.className = `hd-run ${kind}`;
  el.innerHTML = `<div class="hd-top"><button type="button" class="btn ghost sm" data-back title="Esc">← Hands</button><span class="hd-n" role="status"></span>
      ${kind === 'practise' ? '<div class="seg-ctl" role="radiogroup" aria-label="Which hand">' + [['L', 'Left'], ['LR', 'Take turns'], ['R', 'Right']].map(([v, l]) => `<button type="button" role="radio" data-who="${v}">${l}</button>`).join('') + '</div>' : ''}
      <button type="button" class="btn ghost sm hd-cube" data-cube></button></div><main class="hd-stage"></main>`;
  document.body.append(el); document.body.classList.add('hd-running');
  const $ = (s) => el.querySelector(s), stage = $('.hd-stage'), all = [];
  let alive = true, at = 0, hand = 'R', fol = null, hold = null, warned = false, raf = 0, tStall = 0, finished = false, who = 'LR', pace = null, wrong = 0, cur = null, over = false;
  const blankOf = (trick) => ({ trick, R: { tps: [], gaps: [], bad: 0, log: [] }, L: { tps: [], gaps: [], bad: 0, log: [] }, k: 0, before: speeds(trick.id) });

  // ------------------------------------------------------------ what comes next
  function begin() { // a new trick
    cur = blankOf(list[at]); all[at] = cur; wrong = 0; pace = kind === 'compare' ? null : paceOf(cur.trick.id); next(true);
  }
  const enough = (h) => cur[h].tps.length >= GOES || cur[h].tps.length + cur[h].bad >= TRIES;
  function next(fresh = false) {
    if (kind === 'compare') {
      if (enough('R') && enough('L')) { step(); return; }
      if (!fresh) cur.k++; const order = ORDER[at % 2]; hand = order[cur.k % 6]; if (enough(hand)) hand = OTHER[hand];
    } else if (kind === 'train') { if (cur.L.tps.length >= CLEAN) { step(); return; } hand = 'L'; } else hand = who === 'LR' ? (fresh ? 'L' : OTHER[hand]) : who;
    ready(fresh ? 0 : 1);
  }
  function step() { // on to the next trick, or the end
    if (kind === 'train' && cur.L.tps.length) { setPace(cur.trick.id, pace || median(cur.L.tps)); trained(cur.trick.id); }
    if (at + 1 < list.length) { at++; begin(); } else end();
  }
  function ready(repeat) {
    const was = fol && fol.hand; fol = new Follow(cur.trick[hand], cur.trick.reps); fol.hand = hand;
    if (repeat && was === hand) { fol.last = performance.now(); fol.wait(250); } // turns that ran on past the end aren't the next go
    paint();
  }

  // ------------------------------------------------------------ the screen
  const say = (t, cls = '') => { const s = $('.hd-say'); if (s) { s.innerHTML = t; s.className = `hd-say ${cls}`; } };
  const goal = () => (kind === 'compare' ? `Trick ${at + 1} of ${list.length}` : kind === 'train' ? `Trick ${at + 1} of ${list.length} · ${cur.L.tps.length} of ${CLEAN} clean` : cur.trick.name);
  const chips = (h) => cur[h].log.slice(-12).map((x) => `<i class="${x.ok ? (x.hit ? 'hit' : '') : 'bad'}">${x.ok ? n1(x.tps) : 'slip'}</i>`).join('');
  function side(h) {
    const on = h === hand, { trick } = cur, idle = kind === 'train' && h === 'R', ref = speeds(trick.id).R;
    return `<section class="hd-hand ${h}${on ? ' on' : ''}" ${on ? 'aria-current="true"' : ''}><h2><i></i>${NAME[h]}</h2>
      <div class="hd-tokens">${trick[h].split(' ').map((t) => `<span>${esc(t)}</span>`).join(' ')}</div><div class="hd-reps">${trick.reps > 1 ? `${trick.reps} times in a row` : 'once'}</div>
      ${idle ? `<div class="hd-ref">${ref ? `<b>${n1(ref)}</b><span>turns a second. That’s what you’re chasing</span>` : '<span>Resting</span>'}</div>` : `<div class="hd-bar"><b></b>${pace && h === 'L' ? '<u title="The speed to beat"></u>' : ''}</div><div class="hd-chips">${chips(h)}</div>`}</section>`;
  }
  function paint() {
    if (!stage.querySelector('.hd-hands')) stage.innerHTML = '<div class="hd-what"><h1></h1><p></p></div><div class="hd-hands"></div><div class="hd-say" role="status"></div><div class="btn-row center"><button type="button" class="btn ghost sm" data-skip></button></div>';
    $('.hd-n').textContent = goal(); $('.hd-what h1').textContent = cur.trick.name; $('.hd-what p').textContent = cur.trick.how + (kind !== 'compare' && pace && hand === 'L' ? ` Speed to beat: ${n1(pace)} turns a second.` : '');
    $('.hd-hands').innerHTML = side('L') + side('R'); $('[data-skip]').textContent = kind === 'practise' ? 'Done' : 'Skip this trick'; light();
  }
  const paintWho = () => el.querySelectorAll('[data-who]').forEach((b) => { b.classList.toggle('on', b.dataset.who === who); b.setAttribute('aria-checked', b.dataset.who === who); });
  /** how far the go is: the turn that comes next, the bar, and the marker of the speed to beat */
  function light() {
    const s = $(`.hd-hand.${hand}`); if (!s || !fol) return; const i = fol.step; s.querySelectorAll('.hd-tokens span').forEach((x, k) => x.classList.toggle('now', k === i % fol.unit && i < fol.n)); s.querySelector('.hd-bar b').style.width = `${(100 * i) / fol.n}%`;
  }
  function ghost() {
    cancelAnimationFrame(raf); const u = $(`.hd-hand.${hand} .hd-bar u`); if (!u || !pace) return; const t0 = fol.t[0], ms = ((fol.n - 1) * 1000) / pace, f = fol;
    const tick = () => { if (!alive || fol !== f || !f.at) return; const k = Math.min(1, (performance.now() - t0) / ms); u.style.left = `${100 * k}%`; if (k < 1) raf = requestAnimationFrame(tick); }; tick();
  }

  // ------------------------------------------------------------ turns
  function onMove(e) {
    if (!alive || over || !cur || !fol || document.querySelector('dialog[open]')) return;
    const r = fol.turn(e); clearTimeout(tStall); if (!r) return;
    if (r === 'done') { done(); return; }
    if (r === 'slip' || r === 'stop') { bad(r); if (r === 'slip' || !fol.at) return; }
    if (fol.at === 1) { ghost(); if (r === 'on') say(''); }
    light(); tStall = setTimeout(() => { if (alive && fol.at) say(fol.at >= FEW ? 'Stopped? Start again from the first turn.' : ''); }, 1500);
  }
  function done() {
    const go = fol.result(), s = sideOf(hold, go.holds), t = cur.trick;
    if (!s.ok && !warned) { warned = true; ready(1); say(`That looked like the ${hand === 'L' ? 'right' : 'left'} side of the cube. This one is <b>${esc(t[hand])}</b> with your ${hand === 'L' ? 'left' : 'right'} hand.`, 'bad'); return; }
    hold = s.ok ? s.hold : null; warned = false; // twice running: then the cube was turned round
    const hit = !!pace && hand === 'L' && go.tps >= pace, x = cur[hand], best = Math.max(0, ...x.tps); x.tps.push(go.tps); x.gaps.push(go.gaps); x.log.push({ ok: true, tps: go.tps, hit }); addGo(t.id, hand, { tps: go.tps }); save();
    if (pace && hand === 'L') { wrong = 0; pace = nextPace(pace, { ok: true, tps: go.tps }, 0); }
    const said = `${NAME[hand]}: <b>${n1(go.tps)}</b> turns a second${hit ? ', faster than asked' : x.tps.length > 1 && go.tps > best ? ', your best one here' : ''}`; next(); if (!over) say(said, hit ? 'good' : '');
  }
  function bad(what) {
    const x = cur[hand], i = what === 'slip' ? fol.slipAt % fol.unit : null; x.bad++; x.log.push({ ok: false }); addGo(cur.trick.id, hand, { ok: false }); save(); wrong++;
    if (pace && hand === 'L') pace = nextPace(pace, { ok: false }, wrong); if (wrong >= 2) wrong = 0;
    const t = what === 'slip' ? `Slip at <b>${esc(cur.trick[hand].split(' ')[i])}</b>. Stop, then the same hand again.` : 'You stopped halfway. The same hand again.';
    if (kind === 'compare' && enough(hand)) { next(); if (!over) say(`${NAME[hand]} next.`); return; }
    if (what === 'slip') light(); paint(); say(t, 'bad'); // still the same follower: it waits for you to stop turning
  }

  // ------------------------------------------------------------ the end
  function end() {
    over = true; finished = true; clearTimeout(tStall);
    if (kind === 'compare') {
      const r = {}; for (const c of all) if (c && c.R.tps.length >= 2 && c.L.tps.length >= 2) r[c.trick.id] = { R: c.R.tps, L: c.L.tps, sR: c.R.bad, sL: c.L.bad, gR: perTurn(c.R.gaps, c.trick.R.split(' ').length), gL: perTurn(c.L.gaps, c.trick.L.split(' ').length) };
      if (Object.keys(r).length >= 4) addTest(r); else finished = false; close(); return;
    }
    if (kind === 'practise') { close(); return; }
    const rows = all.filter((c) => c && c.L.tps.length); $('.hd-n').textContent = 'Done';
    stage.innerHTML = `<div class="hd-end"><h1>${rows.length ? 'That’s your left hand done for today' : 'Nothing done this time'}</h1>${rows.length ? `<table class="hd-table"><thead><tr><th>Trick</th><th>Before</th><th>Today</th><th>Best go</th><th>Slips</th><th>Right hand</th></tr></thead><tbody>${rows.map((c) => `<tr><td>${esc(c.trick.name)} <code>${esc(c.trick.L)}</code></td><td>${n1(c.before.L)}</td><td><b>${n1(median(c.L.tps))}</b></td><td>${n1(Math.max(...c.L.tps))}</td><td>${c.L.bad}</td><td>${n1(c.before.R)}</td></tr>`).join('')}</tbody></table><p class="hint">Turns a second. “Today” is the middle one of your clean goes.</p>` : ''}<div class="btn-row center"><button type="button" class="btn primary" data-back>Done</button></div></div>`; stage.querySelector('[data-back]').focus();
  }

  // ------------------------------------------------------------ cube, keys, closing
  function start() {
    if (over) return; clearTimeout(tStall);
    if (!hub.connected()) { stage.innerHTML = `<div class="hd-end"><h1>Connect your cube</h1><p>It times every go by itself, from your first turn to your last, whatever state it’s in. No scrambling.</p><p class="hint" data-auto>${autoText()}</p><div class="btn-row center"><button type="button" class="btn primary" data-cube>Connect a cube</button></div></div>`; return; }
    if (stage.querySelector('.hd-hands')) return; if (cur) ready(0); else { begin(); say('Go when you’re ready. The clock starts with your first turn.'); }
  }
  const paintCube = () => { const b = $('.hd-cube'), on = hub.connected(); b.textContent = on ? [hub.cube.name, hub.cube.battery != null && `${hub.cube.battery}%`].filter(Boolean).join(' · ') : 'Connect cube'; b.classList.toggle('on', on); };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; b.blur(); const d = b.dataset;
    if ('back' in d) close(); else if ('cube' in d) openConnect(); else if ('skip' in d) { if (kind === 'practise') close(); else step(); } else if (d.who) { who = d.who; paintWho(); if (cur && hub.connected()) next(true); }
  });
  const onKey = (e) => { if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return; if (e.code === 'Escape') close(); else if (e.code === 'Space' && !e.target.closest('button')) e.preventDefault(); };
  addEventListener('keydown', onKey);
  const offs = [hub.on('move', onMove), hub.on('battery', paintCube), hub.on('status', () => { hold = null; paintCube(); start(); }), onAuto(() => { const p = stage.querySelector('[data-auto]'); if (p) p.textContent = autoText(); })];
  let lock = null; navigator.wakeLock?.request('screen').then((l) => { if (alive) lock = l; else l.release(); }).catch(() => {});
  function close() {
    if (!alive) return; if (kind === 'train' && !over && cur && cur.L.tps.length) { setPace(cur.trick.id, pace || median(cur.L.tps)); trained(cur.trick.id); }
    alive = false; cancelAnimationFrame(raf); clearTimeout(tStall); offs.forEach((f) => f()); removeEventListener('keydown', onKey); if (lock) lock.release(); el.remove(); document.body.classList.remove('hd-running'); save(); onClose(finished);
  }
  paintCube(); paintWho(); start(); wanted = () => alive; autoConnect({ when: () => wanted() });
  return (el.run = { close, get hand() { return hand; }, get trick() { return cur && cur.trick; }, get pace() { return pace; }, get over() { return over; } }); // on the element too: for the tests
}
