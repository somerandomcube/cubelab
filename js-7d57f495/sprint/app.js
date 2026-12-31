// BLD Sprint page: today's session as a list of blocks. The open block shows its tool; when its
// "done when" is met the page moves straight on to the next block.

import {
  dayPlan, DAYS, START, END, COMP, WEEKS, GATES, GOALS, LEVELS, RULES, COMP_DAY, CAUSES, MEMO_METHODS,
  fmtDay, weekOf, daysBetween, causeLabel, setsTargetBy, weekdayOf, CHECKPOINTS, TRACKS, FTO_GOALS,
} from './plan.js';
import * as D from './data.js';
import { mountPairs } from './w-pairs.js';
import { mountMemo } from './w-memo.js';
import { mountExec } from './w-exec.js';
import { mountAttempts } from './w-attempts.js';
import { mountSolves } from './w-solves.js';
import { mountFtoAlgs, ftoAlgsMet } from './w-ftoalgs.js';
import { mountSetup, mountGate, setupDone } from './w-misc.js';
import { esc, btn, onAct, isTyping, secs, toast } from './ui.js';
import { fmtRun } from './clock.js';
import { cubeBtn, openConnect, on as onCube } from './cube.js';

const $ = (id) => document.getElementById(id);
let K = D.today(); // the real day (turns over at 04:00)
let view = K; // the day on screen
let activeId = null; // open block (today only)
let widget = null; // { key, destroy, busy }
let mountedFor = ''; // `${k}|${id}` of the mounted widget
let clockT = 0; // when the open block's clock last ticked

// ------------------------------------------------------------------ plan + completion

const ctxFor = (k) => {
  const t = D.memoTest();
  return { light: D.day(k).light, locked: D.S.locked, testDone: t.done, focus: D.focusFor(k), track: D.S.track };
};
const planFor = (k) => dayPlan(k, ctxFor(k));

function met(b, k) {
  switch (b.type) {
    case 'setup': return setupDone();
    case 'pairs': { const p = D.pairPlan(k); return p.newSets.every((s) => s.done) && !p.reviewLeft.length; }
    case 'memo': return D.memoOn(k).length >= b.drills;
    case 'exec': return D.execOn(k, 'written').length >= b.written && D.execOn(k, 'flash').length >= b.flash;
    case 'bld3': {
      const list = D.attemptsOn('333bf', k, ['attempt', 'comp']);
      if (b.mode === 'easy') return list.filter(D.isOk).length >= 2 || list.length >= 5;
      if (b.mode === 'comp') return list.filter((x) => x.bld.kind === 'comp').length >= 5 || list.filter((x) => x.bld.kind === 'comp').reduce((a, x) => a + x.ms, 0) >= COMP.bld3.limitMs;
      return list.length >= b.attempts;
    }
    case 'bld4': return D.attemptsOn('444bf', k, b.mode === 'sighted' ? ['sighted'] : ['attempt', 'comp']).length >= 1;
    case 'gate1': return !!D.S.locked;
    case 'fto': return D.ftoOn(k, b.id).length >= b.n;
    case 'ftoalgs': return ftoAlgsMet(b, k);
    default: return false;
  }
}
const rec = (k, id) => (D.day(k).blocks[id] ||= {});
const stateOf = (k, b) => { const r = D.day(k).blocks[b.id] || {}; return r.done ? 'done' : r.skipped ? 'skipped' : 'open'; };

// mark blocks whose goal is met; returns true when the open block just finished (and we moved on)
function sweep(recheck = false) {
  const plan = planFor(K);
  let finishedActive = false;
  for (const b of plan.blocks) {
    const r = rec(K, b.id);
    const m = met(b, K);
    if (m && !r.done) {
      r.done = true; r.at = Date.now();
      if (b.id === activeId) finishedActive = true;
    } else if (recheck && !m && r.done && !r.manual && (b.type === 'bld3' || b.type === 'bld4' || b.type === 'fto')) r.done = false;
  }
  D.save();
  return finishedActive;
}

function nextOpen(plan, after = null) {
  const list = plan.blocks;
  const i = after ? list.findIndex((b) => b.id === after) : -1;
  return [...list.slice(i + 1), ...list.slice(0, Math.max(0, i))].find((b) => stateOf(K, b) === 'open') || null;
}

// called by widgets after anything that may complete their block
function refresh(recheck = false) {
  const finished = sweep(recheck);
  renderSide();
  renderHero();
  if (finished) {
    const plan = planFor(K);
    const b = plan.blocks.find((x) => x.id === activeId);
    const nx = nextOpen(plan, activeId);
    tickClock(true);
    activeId = nx ? nx.id : null;
    toast(nx ? `✓ ${b?.title || 'Block'} done. Next: ${nx.title}` : '✓ That\'s today\'s session done!');
    renderSession();
    return true;
  }
  renderSteps();
  return false;
}

// ------------------------------------------------------------------ block clock

function tickClock(flush = false) {
  if (!activeId || view !== K || document.hidden) { clockT = performance.now(); return; }
  const now = performance.now();
  const r = rec(K, activeId);
  r.ms = (r.ms || 0) + (clockT ? Math.min(now - clockT, 5000) : 0);
  clockT = now;
  if (flush) D.save();
  const el = document.querySelector('.blk-clock');
  const b = planFor(K).blocks.find((x) => x.id === activeId);
  if (el && b) {
    const over = r.ms > b.min * 60000;
    el.innerHTML = `${fmtMinutes(r.ms)} <span class="dim">/ ${b.min}:00</span>${over ? ' · <b>time\'s up</b>' : ''}`;
    el.classList.toggle('over', over);
  }
}
const fmtMinutes = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
setInterval(() => tickClock(false), 1000);
setInterval(() => D.save(), 20000);
document.addEventListener('visibilitychange', () => { clockT = performance.now(); });

// ------------------------------------------------------------------ hero + day strip

function dayStatus(k) {
  const plan = planFor(k);
  if (plan.kind === 'comp') return 'comp';
  if (k > K) return 'future';
  const st = plan.blocks.map((b) => stateOf(k, b));
  const done = st.filter((s) => s !== 'open').length;
  if (k === K) return done === st.length && st.length ? 'done today' : 'today';
  if (!st.length) return 'none';
  return done === st.length ? 'done' : done || D.day(k).stopped ? 'part' : 'miss';
}

function renderHero() {
  const left = daysBetween(K, COMP.date);
  const gates = Object.fromEntries(GATES.map((g) => [g.date, g]));
  const strip = DAYS.map((k) => {
    const s = dayStatus(k);
    const p = planFor(k);
    const g = gates[k];
    return `<button type="button" class="ds-day ${s}${k === view ? ' viewing' : ''}${p.kind === 'light' || p.kind === 'taper' ? ' light' : ''}" data-act="view" data-k="${k}" title="${esc(fmtDay(k))} · ${esc(p.title)}${g ? ' · gate: ' + esc(g.title) : ''}">
      <span class="ds-wd">${weekdayOf(k)[0]}</span><span class="ds-n">${Number(k.slice(8))}</span>${g ? '<span class="ds-gate" aria-hidden="true"></span>' : ''}</button>`;
  }).join('');
  const sum = D.S.days[K]?.summary;
  $('hero').innerHTML = `
    <div class="hero-top">
      <div>
        <h1>${D.S.track === 'fto' ? 'FTO + BLD sprint' : '3BLD + 4BLD sprint'}</h1>
        <p class="dim">${esc(COMP.name)} · ${esc(fmtDay(COMP.date))} · 4BLD ${COMP.bld4.start} · FTO ${COMP.fto.r1} · 3BLD ${COMP.bld3.start}</p>
      </div>
      <div class="hero-count">${left > 0 ? `<b>${left}</b><span>day${left === 1 ? '' : 's'} to go</span>` : left === 0 ? '<b>Today</b><span>comp day</span>' : '<b>Done</b><span>comp over</span>'}</div>
    </div>
    <div class="ds-strip" role="list">${strip}</div>
    <div class="ds-legend"><span><i class="done"></i>done</span><span><i class="part"></i>part</span><span><i class="miss"></i>missed</span><span><i class="gate"></i>gate</span>${sum ? `<span class="ds-today">today ${sum.done}/${sum.total}</span>` : ''}</div>`;
}

// ------------------------------------------------------------------ session card

const ICON = { setup: '⚙', pairs: '🔤', memo: '🧠', exec: '⚡', bld3: '3', bld4: '4', gate1: '◆', fto: '▲', ftoalgs: '📚' };

function renderSteps() {
  const box = $('steps');
  if (!box) return;
  const plan = planFor(view);
  box.innerHTML = plan.blocks.map((b, i) => {
    const s = stateOf(view, b);
    return `<button type="button" class="sx-step ${s}${b.id === activeId && view === K ? ' on' : ''}" data-act="open" data-id="${b.id}" ${view !== K ? 'disabled' : ''}>
      <span class="sx-step-ic">${s === 'done' ? '✓' : s === 'skipped' ? '–' : ICON[b.type] || i + 1}</span>
      <span class="sx-step-t"><b>${esc(b.title)}</b><small>${b.min} min</small></span></button>`;
  }).join('<span class="sx-step-sep" aria-hidden="true"></span>');
  const done = plan.blocks.filter((b) => stateOf(view, b) !== 'open').length;
  if (view === K) {
    const d = D.day(K);
    const sum = { done, total: plan.blocks.length };
    if (JSON.stringify(d.summary) !== JSON.stringify(sum)) { d.summary = sum; D.save(); }
  }
}

function focusNote(k) {
  const f = D.focusFor(k);
  if (!f) return '';
  const w = weekOf(k);
  const c = CAUSES.find((x) => x.id === f);
  return `<div class="focus-note"><b>This week's focus: ${esc(c.label)} errors</b> (last week's most common DNF cause). ${esc(c.fix)}${w && w.n >= 2 ? ' The drill block for it is longer this week.' : ''}</div>`;
}

function renderSession() {
  const k = view;
  const plan = planFor(k);
  const card = $('session');
  const isToday = k === K;
  if (widget) { widget.destroy(); widget = null; mountedFor = ''; }

  if (plan.kind === 'comp') { card.innerHTML = compDayHtml(); bindComp(card); return; }
  if (plan.kind === 'after') { card.innerHTML = afterHtml(); return; }

  const d = D.day(k);
  const canLight = isToday && plan.kind !== 'kickoff' && plan.kind !== 'taper' && !(plan.kind === 'light' && !d.light);
  card.innerHTML = `
    <div class="sess-head">
      <div>
        <div class="lbl">${isToday ? 'Today' : k < K ? 'Earlier' : 'Coming up'} · ${esc(fmtDay(k))}</div>
        <h2>${esc(plan.title)}</h2>
        ${plan.note ? `<p class="dim">${esc(plan.note)}</p>` : ''}
      </div>
      <div class="sess-actions">
        ${!isToday ? btn('today', 'Back to today', { cls: 'ghost sm' }) : ''}
        ${canLight ? btn('light', d.light ? 'Full session' : 'Make it a light day', { cls: 'ghost sm', attrs: `title="${d.light ? 'Back to the full session' : 'Letter pairs and memo drills only'}"` }) : ''}
        ${isToday && !d.stopped ? btn('stop', 'Stop for today', { cls: 'ghost sm', attrs: 'title="Fried? Stopping is fine."' }) : ''}
      </div>
    </div>
    ${isToday ? focusNote(k) : ''}
    <div id="steps" class="sx-steps"></div>
    <div id="blockPanel" class="blk"></div>`;
  renderSteps();
  const panel = $('blockPanel');

  if (!isToday) {
    panel.innerHTML = `<div class="blk-list">${plan.blocks.map((b) => `<div class="blk-mini ${stateOf(k, b)}"><b>${esc(b.title)}</b> <span class="dim">· ${b.min} min</span><p>${esc(b.what)}</p><p class="dim">Done when: ${esc(b.done)}</p></div>`).join('')}</div>`;
    return;
  }
  if (d.stopped) {
    panel.innerHTML = `<div class="blk-fin"><div class="fin-big">Stopped for today</div><p class="dim">Two sharp hours beat four foggy ones. ${dayLine(K)}</p>
      <div class="btn-row center">${btn('resume', 'Carry on after all', { cls: 'ghost' })}</div></div>`;
    return;
  }
  if (activeId && !plan.blocks.some((b) => b.id === activeId)) activeId = null;
  if (!activeId) { const nx = nextOpen(plan); activeId = nx ? nx.id : null; }
  if (!activeId) { panel.innerHTML = finishedHtml(plan); renderSteps(); return; }

  const b = plan.blocks.find((x) => x.id === activeId);
  const r = rec(K, b.id);
  panel.innerHTML = `
    <div class="blk-head">
      <h3><span class="blk-ic">${ICON[b.type] || ''}</span>${esc(b.title)}</h3>
      <span class="blk-clock">${fmtMinutes(r.ms || 0)} <span class="dim">/ ${b.min}:00</span></span>
    </div>
    <p class="blk-what">${esc(b.what)}</p>
    <p class="blk-done"><span class="lbl">Done when</span> ${esc(b.done)}</p>
    <div id="widget" class="blk-widget"></div>
    <div class="blk-foot">
      ${stateOf(K, b) === 'open' ? btn('skip', 'Skip this block', { cls: 'ghost sm' }) + btn('markdone', 'Mark done, next →', { cls: 'ghost sm' }) : `<span class="dim small">Done ✓. Extra work here still counts.</span>${nextOpen(plan, b.id) ? btn('gonext', 'Next block →', { cls: 'sm' }) : btn('gosummary', 'Session summary', { cls: 'sm' })}`}
    </div>`;
  const host = $('widget');
  const ctx = {
    k: K, refresh, metNow: () => met(b, K) && stateOf(K, b) === 'open',
    steps: () => planFor(K).blocks.map((x) => ({ title: x.title, state: stateOf(K, x), on: x.id === activeId })),
    clock: () => ({ ms: rec(K, b.id).ms || 0, min: b.min }),
  };
  const mount = { setup: mountSetup, pairs: mountPairs, memo: mountMemo, exec: mountExec, bld3: mountAttempts, bld4: mountAttempts, gate1: mountGate, fto: mountSolves, ftoalgs: mountFtoAlgs }[b.type];
  widget = mount(host, b, ctx);
  mountedFor = `${K}|${activeId}`;
  clockT = performance.now();
}

function dayLine(k) {
  const a3 = D.real(D.attemptsOn('333bf', k)), a4 = D.real(D.attemptsOn('444bf', k));
  const bits = [];
  if (a3.length) bits.push(`3BLD ${a3.filter(D.isOk).length}/${a3.length}`);
  if (a4.length) bits.push(`4BLD ${a4.filter(D.isOk).length}/${a4.length}`);
  const m = D.memoOn(k);
  if (m.length) bits.push(`${m.length} memo drill${m.length > 1 ? 's' : ''}`);
  return bits.length ? `Today: ${bits.join(' · ')}.` : '';
}

function finishedHtml(plan) {
  const tomorrow = DAYS[DAYS.indexOf(K) + 1];
  const tp = tomorrow ? planFor(tomorrow) : null;
  const a3 = D.real(D.attemptsOn('333bf', K));
  const ok3 = a3.filter(D.isOk);
  const memos = a3.map(D.memoMs).filter((x) => x != null);
  const best = ok3.length ? Math.min(...ok3.map(D.effMs)) : null;
  return `<div class="blk-fin">
    <div class="fin-big">Session done ✓</div>
    <div class="fin-stats">
      ${a3.length ? `<div><b>${ok3.length}/${a3.length}</b><span>3BLD successes</span></div>` : ''}
      ${best ? `<div><b>${fmtRun(best)}</b><span>best 3BLD today</span></div>` : ''}
      ${memos.length ? `<div><b>${secs(memos.reduce((a, b) => a + b, 0) / memos.length)}</b><span>avg memo</span></div>` : ''}
      ${D.real(D.attemptsOn('444bf', K)).length ? `<div><b>${D.real(D.attemptsOn('444bf', K)).filter(D.isOk).length ? '✓' : 'DNF'}</b><span>4BLD</span></div>` : ''}
      <div><b>${D.pairPlan(K).learnedCount}/${D.pairPlan(K).list.length}</b><span>pair sets learned</span></div>
    </div>
    ${tp ? `<p>Tomorrow, ${esc(fmtDay(tomorrow))}: <b>${esc(tp.title || 'Comp day')}</b>${tp.blocks.length ? ` · ${tp.blocks.map((b) => esc(b.title)).join(', ')}` : ''}.</p>` : ''}
    <p class="dim">Got more in you? Open any block above and keep going: extra attempts and drills all count.</p>
  </div>`;
}

// ------------------------------------------------------------------ comp day / after

function compDayHtml() {
  const c = D.S.comp;
  const rows = (ev, n) => Array.from({ length: n }, (_, i) => {
    const a = c[ev][i] || {};
    return `<div class="cr-row"><span class="lbl">Attempt ${i + 1}</span>
      <input class="text-input mono cr-t" data-ev="${ev}" data-i="${i}" placeholder="time, e.g. ${ev === 'bld4' ? '14:32.10' : '1:48.33'}" value="${a.ms ? esc(fmtRun(a.ms)) : ''}" />
      <select class="select cr-r" data-ev="${ev}" data-i="${i}">${[['', '—'], ['ok', 'Success'], ['dnf', 'DNF'], ['dns', 'DNS']].map(([v, l]) => `<option value="${v}" ${(a.ok ? 'ok' : a.res || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  }).join('');
  return `<div class="sess-head"><div><div class="lbl">${esc(fmtDay(COMP.date))}</div><h2>Comp day · ${esc(COMP.short)}</h2>
    <p class="dim">Bank a success first, then chase speed.</p></div></div>
    <ol class="comp-plan">${COMP_DAY.map(([h, t]) => `<li><b>${esc(h)}</b><span>${esc(t)}</span></li>`).join('')}</ol>
    <div class="comp-res"><div><h3>4BLD · ${COMP.bld4.start}</h3>${rows('bld4', 3)}</div><div><h3>3BLD · ${COMP.bld3.start}</h3>${rows('bld3', 5)}</div>
      <div><h3>FTO · ${COMP.fto.r1}</h3>${['Round 1', 'Round 2'].map((l, i) => `<div class="cr-row"><span class="lbl">${l} average</span><input class="text-input mono cr-f" data-i="${i}" placeholder="e.g. 23.41" value="${c.fto?.[i]?.ms ? esc(fmtRun(c.fto[i].ms)) : ''}" /></div>`).join('')}</div></div>
    <p class="hint">Fill these in as you go (or after). The goal ladder on the right ticks itself.</p>`;
}
function bindComp(card) {
  const parse = (s) => {
    const m = String(s).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
    return m ? Math.round(((Number(m[1]) || 0) * 60 + Number(m[2])) * 1000) : null;
  };
  card.querySelectorAll('.cr-f').forEach((inp) => inp.addEventListener('change', () => {
    D.S.comp.fto ||= [];
    D.S.comp.fto[+inp.dataset.i] = { ms: parse(inp.value) };
    D.save();
    renderSide();
  }));
  card.querySelectorAll('.cr-t, .cr-r').forEach((inp) => inp.addEventListener('change', () => {
    const { ev, i } = inp.dataset;
    const t = card.querySelector(`.cr-t[data-ev="${ev}"][data-i="${i}"]`).value;
    const r = card.querySelector(`.cr-r[data-ev="${ev}"][data-i="${i}"]`).value;
    D.S.comp[ev][i] = { ms: parse(t), ok: r === 'ok', res: r };
    D.save();
    renderSide();
  }));
}
function afterHtml() {
  return `<div class="sess-head"><div><div class="lbl">After ${esc(COMP.short)}</div><h2>Sprint over</h2>
    <p class="dim">Look at what the comp showed, then decide whether BLD becomes your main event for 2027.</p></div></div>
    <ol class="comp-plan"><li><b>Next: 3-style edges</b><span>The biggest single speed jump from M2, and where sub-1:00 becomes normal, not lucky. The Roadmap's 3BLD track has the order.</span></li>
    <li><b>Keep the habit</b><span>Letter pairs and memo drills still work on light days.</span></li></ol>
    <div class="btn-row"><a class="btn" href="roadmap.html">Open the Roadmap</a></div>`;
}

// ------------------------------------------------------------------ side panels

function renderSide() {
  // today's numbers
  const a3 = D.real(D.attempts('333bf')), a4 = D.real(D.attempts('444bf'));
  const last20 = a3.slice(-20);
  const rate = last20.length ? Math.round((100 * last20.filter(D.isOk).length) / last20.length) : null;
  const ok3 = a3.filter(D.isOk);
  const memos = a3.slice(-20).map(D.memoMs).filter((x) => x != null);
  const execs = ok3.slice(-20).filter((x) => D.memoMs(x) != null).map((x) => x.ms - D.memoMs(x));
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const pp = D.pairPlan(K);
  const mw = D.S.memo.filter((x) => x.ok).slice(-10);
  const fs = D.ftoSolves();
  const al = D.algCounts();
  const ftoNums = D.S.track === 'fto' ? `
      <div><b>${fs.length >= 12 ? fmtRun(D.currentAo(fs, 12)) : '—'}</b><span>FTO ao12 now</span></div>
      <div><b>${fs.length >= 50 ? fmtRun(D.currentAo(fs, 50)) : '—'}</b><span>FTO ao50 now</span></div>
      <div><b>${al.l3t}</b><span>1L3T trainer reps</span></div>` : '';
  $('numbers').innerHTML = `<div class="card-title">Where you are</div>
    <div class="nums">${ftoNums}
      <div><b>${rate == null ? '—' : rate + '%'}</b><span>3BLD success, last ${last20.length || 20}</span></div>
      <div><b>${ok3.length ? fmtRun(Math.min(...ok3.map(D.effMs))) : '—'}</b><span>3BLD best</span></div>
      <div><b>${secs(avg(memos))}</b><span>memo avg</span></div>
      <div><b>${secs(avg(execs))}</b><span>exec avg (successes)</span></div>
      <div><b>${a4.filter(D.isOk).length}/${a4.length}</b><span>4BLD successes</span></div>
      <div><b>${pp.learnedCount}/${pp.list.length}</b><span>pair sets · plan ${Math.min(setsTargetBy(K, D.S.track), pp.list.length)} by today</span></div>
      <div><b>${secs(avg(mw.map((x) => x.ms)))}</b><span>memo drill avg (last 10)</span></div>
      <div><b>${D.S.locked ? esc(D.S.locked === 'story' ? 'Story' : 'Palace') : '—'}</b><span>3BLD memo method</span></div>
    </div>`;

  renderCube();

  // gates
  $('gates').innerHTML = `<div class="card-title">Gates</div>${GATES.map((g) => {
    const s = D.gateStatus(g.id, K);
    return `<div class="gate ${s.state}"><span class="gate-d">◆</span><div><b>${esc(fmtDay(g.date, false))} · ${esc(g.title)}</b><small>${esc(s.text)}${g.aim && s.state !== 'passed' ? ` · aim ${esc(fmtDay(g.aim, false))}` : ''}</small></div></div>`;
  }).join('')}${D.delusional() ? checkpointsHtml() : ''}`;

  // goal ladder
  const gs = D.goalStatus();
  const del = D.delusional();
  $('goals').innerHTML = `<div class="card-title">Goal ladder</div>
    <div class="track-row"><span class="lbl">Track</span>
      <div class="track-sw" role="radiogroup" aria-label="Track">${Object.entries(TRACKS).map(([id, l]) => `<button type="button" role="radio" aria-checked="${D.S.track === id}" class="${D.S.track === id ? 'on' : ''}${id === 'delusional' ? ' del' : ''}" data-act="track" data-v="${id}">${l}</button>`).join('')}</div></div>
    <p class="hint">${D.S.track === 'fto' ? 'FTO first: FTO algs and solves every day, plus a small BLD slot aimed at one success in each. FTO goals are estimates from your ~25 s ao100 in November.' : del ? 'Delusional: 8–12 3BLD attempts a day, extra speed drills, all letter pairs by 24 Dec, and checkpoints that tell you honestly when a goal is off.' : 'BLD aims at Solid and Stretch. Delusional adds daily volume and hard checkpoints; FTO first makes FTO the main work.'}</p><table class="ladder"><thead><tr><th></th>${LEVELS.map((l) => `<th>${l}</th>`).join('')}</tr></thead><tbody>
    ${(D.S.track === 'fto' ? [...FTO_GOALS, ...GOALS] : GOALS).map((g) => `<tr><th>${esc(g.label)}<small>${esc(gs[g.id].now)}</small></th>${g.levels.map((l, i) => `<td class="${gs[g.id].hit[i] ? 'hit' : ''}">${gs[g.id].hit[i] ? '✓ ' : ''}${esc(l)}</td>`).join('')}</tr>`).join('')}
  </tbody></table>`;

  renderLog();
}

// what the smart cube measured in 3BLD attempts
function renderCube() {
  const s = D.cubeStats();
  const chips = (list, sub) => list.slice(0, 6).map((x) => `<span class="ex-chip ${x.type}" title="${x.type === 'e' ? 'edges' : 'corners'}, ${x.n} time${x.n === 1 ? '' : 's'}"><b>${esc(x.l)}</b> ${secs(x.ms)}${sub || ''}</span>`).join('');
  $('cubecard').innerHTML = `<div class="card-title">What your cube measured ${cubeBtn()}</div>${s.n ? `
    <div class="nums two"><div><b>${secs(s.pause)}</b><span>pause per letter</span></div><div><b>${secs(s.turn)}</b><span>turning per letter</span></div></div>
    <div class="ex-slow"><span class="lbl">Slowest to remember</span>${chips(s.recall)}</div>
    <div class="ex-slow"><span class="lbl">Slowest to turn</span>${chips(s.exec)}</div>
    ${s.broke.length ? `<div class="ex-slow"><span class="lbl">Turned wrong</span>${s.broke.slice(0, 6).map(([l, n]) => `<span class="ex-chip"><b>${esc(l)}</b> ×${n}</span>`).join('')}</div>` : ''}
    <p class="hint">From your last ${s.n} attempt${s.n === 1 ? '' : 's'} with the cube. “Slowest in solves” in the letter flash drills the slow ones.</p>`
    : '<p class="hint">With a Bluetooth cube, a 3BLD attempt follows your scramble, splits memo from execution, and tells you which letter or turn broke a DNF. Your slowest letters show up here.</p>'}`;
}
onCube('status', renderCube); onCube('battery', renderCube);

function checkpointsHtml() {
  const missed3 = CHECKPOINTS.some((c) => c.ev === '333bf' && D.checkpointStatus(c.id, K).state === 'missed');
  const missed4 = D.checkpointStatus('d4', K).state === 'missed';
  return `<div class="cp-head">Delusional checkpoints</div>${CHECKPOINTS.map((c) => {
    const s = D.checkpointStatus(c.id, K);
    return `<div class="gate ${s.state}"><span class="gate-d">◆</span><div><b>${esc(fmtDay(c.date, false))} · ${esc(c.title)}</b>
      <ul class="cp-list">${c.need.map((n, i) => `<li class="${s.checks[i][0] ? 'ok' : ''}">${s.checks[i][0] ? '✓' : '○'} ${esc(n)} <span class="dim">· ${esc(s.checks[i][1])}</span></li>`).join('')}</ul></div></div>`;
  }).join('')}${missed3 || missed4 ? `<p class="cp-off">${missed3 ? 'A 3BLD checkpoint was missed: the sub-1:00 is off. Aim for Stretch now and protect your success rate. ' : ''}${missed4 ? 'The 4BLD checkpoint was missed: a finished, successful comp attempt is the real goal now.' : ''}</p>` : ''}`;
}

function renderLog() {
  const rows = D.logRows();
  const byWeek = WEEKS.filter((w) => w.n >= 1).map((w) => {
    const list = [...D.real(D.attempts('333bf')), ...D.real(D.attempts('444bf'))].filter((x) => x.bld.day >= w.from && x.bld.day <= w.to);
    const c = D.causes(list);
    const dnf = list.filter((x) => !D.isOk(x)).length;
    const memo = D.S.memo.filter((x) => x.day >= w.from && x.day <= w.to);
    const mOk = memo.filter((x) => x.ok);
    return { w, n: list.length, dnf, c, memo: memo.length, memoOk: mOk.length, memoAvg: mOk.length ? mOk.reduce((a, x) => a + x.ms, 0) / mOk.length : null };
  });
  $('log').innerHTML = `<div class="card-title">Log</div>
    ${rows.length ? `<div class="tbl-wrap"><table class="log-table"><thead><tr><th>Date</th><th>Event</th><th>Attempts</th><th>Successes</th><th>Best</th><th>Memo split</th><th>Main DNF cause</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(fmtDay(r.k))}</td><td>${r.ev === '333bf' ? '3BLD' : '4BLD'}</td><td>${r.n}${r.sighted ? ` <small class="dim">+${r.sighted} sighted</small>` : ''}</td><td>${r.ok}</td><td>${r.best ? fmtRun(r.best) : '—'}</td><td>${r.memo ? secs(r.memo) : '—'}</td><td>${r.cause ? esc(causeLabel(r.cause)) : '—'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="dim">Every attempt you log shows up here, one row per day and event, like the table in the plan doc.</p>'}
    <div class="wk-grid">${byWeek.map((x) => `<div class="wk ${weekOf(K)?.n === x.w.n ? 'now' : ''}"><b>Week ${x.w.n} · ${esc(x.w.name)}</b>
      <span>${x.n} attempts · ${x.dnf} DNF${x.dnf ? `: ${CAUSES.filter((c) => x.c[c.id]).map((c) => `${c.label.toLowerCase()} ${x.c[c.id]}`).join(', ')}` : ''}</span>
      <span>${x.memo} memo drills${x.memo ? ` · ${x.memoOk} perfect · avg ${secs(x.memoAvg)} s` : ''}</span></div>`).join('')}</div>`;
}

function renderStatic() {
  const cur = weekOf(K);
  $('weeks').innerHTML = `<div class="card-title">The plan</div><div class="weeks">${WEEKS.filter((w) => w.n >= 1).map((w) => `
    <div class="week ${cur?.n === w.n ? 'now' : ''}"><b>Week ${w.n} · ${esc(w.name)}</b><small>${esc(fmtDay(w.from, false))} – ${esc(fmtDay(w.to, false))}</small>
      <ul>${w.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>`).join('')}</div>
    <p class="hint">Each week ends with a gate. Miss one and the first two days of the next week go to it (the page does that for the memo test).</p>`;
  $('rules').innerHTML = `<details><summary class="card-title">Ground rules</summary><ol class="rules">${RULES.map(([a, b]) => `<li><b>${esc(a)}</b> ${esc(b)}</li>`).join('')}</ol></details>`;
  $('comp').innerHTML = `<div class="card-title">The comp</div>
    <p><a href="${COMP.url}" target="_blank" rel="noopener">${esc(COMP.name)}</a> · ${esc(fmtDay(COMP.date))}</p>
    <table class="comp-t"><tbody>
      <tr><th>4BLD</th><td>${COMP.bld4.format} · <b>45:00 for all three attempts together</b> · ${COMP.bld4.start}–${COMP.bld4.end}, the first event of the day</td></tr>
      <tr><th>3BLD</th><td>${COMP.bld3.format} · <b>20:00 for all five together</b> · ${COMP.bld3.start}–${COMP.bld3.end}</td></tr>
      <tr><th>Check-in</th><td>${COMP.checkIn}. Registration closes 1 Jan, 12:00.</td></tr>
    </tbody></table>
    <p class="hint">Read from the competition's WCA page on 11 Dec. The cumulative limits shape week 3: 4BLD is practised first and cold, and timed against 15:00 / 22:30 / 45:00.</p>`;
}

// ------------------------------------------------------------------ actions, keys, boot

onAct(document.body, {
  view: (b) => { if (widget?.busy?.()) { toast('Finish or cancel the current attempt first'); return; } view = b.dataset.k; renderAll(); },
  today: () => { view = K; renderAll(); },
  open: (b) => { if (widget?.busy?.()) { toast('Finish or cancel the current attempt first'); return; } tickClock(true); activeId = b.dataset.id; renderSession(); },
  skip: () => { tickClock(true); rec(K, activeId).skipped = true; D.save(); const nx = nextOpen(planFor(K), activeId); activeId = nx ? nx.id : null; renderSession(); renderHero(); },
  markdone: () => { tickClock(true); const r = rec(K, activeId); r.done = true; r.manual = true; D.save(); const nx = nextOpen(planFor(K), activeId); activeId = nx ? nx.id : null; renderSession(); renderHero(); },
  gonext: () => { tickClock(true); const nx = nextOpen(planFor(K), activeId); activeId = nx ? nx.id : null; renderSession(); },
  gosummary: () => { tickClock(true); activeId = null; const p = planFor(K); $('blockPanel').innerHTML = finishedHtml(p); if (widget) { widget.destroy(); widget = null; mountedFor = ''; } renderSteps(); },
  track: (b) => {
    const v = b.dataset.v;
    if (v === D.S.track) return;
    if (widget?.busy?.()) { toast('Finish or cancel the current attempt first'); return; }
    if (v === 'fto' && !confirm('FTO first?\n\n• Every day: 1L3T algs and 25 timed FTO solves\n• BLD shrinks to 3 3BLD attempts a day and a 4BLD attempt every third day, aimed at one success each\n• A letter-pair set every other day\n• Week 3: a cold FTO ao5 first thing, like round 1\n\nYou can switch back any time; nothing you logged is lost.')) return;
    if (v === 'delusional' && !confirm('Go Delusional?\n\n• 8 3BLD attempts a day (12 from 16 Dec) instead of 4–6\n• An extra speed-drill block\n• Two letter-pair sets most days, all 24 by 24 Dec\n• Checkpoints on 18, 20, 25 and 30 Dec\n\nYou can switch back any time; nothing you logged is lost.')) return;
    tickClock(true);
    D.setTrack(v);
    activeId = null;
    renderAll();
    toast(v === 'fto' ? 'FTO first. Today starts with FTO.' : v === 'delusional' ? 'Delusional track on. The extras come after the normal blocks.' : 'Back on the BLD track');
  },
  cube: (b) => { b.blur(); openConnect(); },
  light: () => { const d = D.day(K); d.light = !d.light; D.save(); activeId = null; renderAll(); },
  stop: () => { if (widget?.busy?.()) { toast('Finish or cancel the current attempt first'); return; } tickClock(true); D.day(K).stopped = true; D.save(); renderAll(); },
  resume: () => { D.day(K).stopped = false; D.save(); renderAll(); },
  export: () => {
    const blob = new Blob([JSON.stringify(D.backup())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cubelab-bld-sprint-${K}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },
});

$('importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const added = D.restore(JSON.parse(await f.text()));
    toast(`Backup restored · ${added} attempt${added === 1 ? '' : 's'} added`);
    renderAll();
  } catch (err) { toast(err.message || 'Could not read that file'); }
});

function onKey(e) {
  if (view !== K || !widget) return;
  if (document.querySelector('dialog[open]')) return;
  if (isTyping(e) && !['Enter', 'NumpadEnter', 'Escape'].includes(e.code)) return;
  if (e.altKey || ((e.ctrlKey || e.metaKey) && !(e.code === 'KeyZ' && widget.ctrlZ))) return;
  if (widget.key(e)) e.preventDefault();
}
window.addEventListener('keydown', onKey);
window.addEventListener('keyup', onKey);
window.addEventListener('beforeunload', (e) => { tickClock(true); if (widget?.busy?.()) { e.preventDefault(); e.returnValue = ''; } });

function renderAll() {
  sweep();
  renderHero();
  renderSession();
  renderSide();
  renderStatic();
}

// a new day starts at 04:00; move over when the page is idle
setInterval(() => {
  const now = D.today();
  if (now !== K && !widget?.busy?.()) { const follow = view === K; K = now; if (follow) view = K; activeId = null; renderAll(); }
}, 60000);

document.addEventListener('solves-changed', () => { renderSide(); renderHero(); });

if (D.storageFailed()) toast('This browser is not saving: progress will be lost when you leave');
renderAll();
// before the sprint starts (or after), show the first / last day
if (K < START) { view = START; renderAll(); }
if (K > END) { view = END; renderAll(); }
