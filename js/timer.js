// Timer tab, laid out like csTimer: session + stats + times on the left, scramble, timer and
// scramble image on the right. Named sessions, WCA inspection, typing mode, csTimer import/export.

import {
  EVENTS, eventById, store, save, session, sessionEvent, sessionList, createSession, renameSession,
  setSessionEvent, deleteSession, addSolve, updateSolve, deleteSolve, restoreSolve,
  fmtClock, fmtSolve, effMs, avgMs, uid, toast, exportCsTimer, parseImport, mergeImport,
} from './state.js';
import { newScramble, preload } from './scramble.js';
import { createPlayer } from './vendor.js';
import { activeTab } from './main.js';
import { archivedOn } from './nav.js';
import { initCstimer } from './timer-cstimer.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ options

const OPT_KEY = 'cubelab.timer.opts.v1';
const OPTS = [
  { id: 'inspection', label: 'WCA inspection', note: '15 s; +2 after 15 s, DNF after 17 s', type: 'bool', def: false },
  { id: 'voice', label: 'Inspection alerts', note: 'Beep at 8 s and 12 s', type: 'bool', def: true },
  { id: 'hold', label: 'Hold to start', note: 'How long space must be held', type: 'choice', def: 300, choices: [[0, 'none'], [300, '0.3 s'], [550, '0.55 s'], [1000, '1 s']] },
  { id: 'update', label: 'Timer display', note: 'While the timer runs', type: 'choice', def: 'full', choices: [['full', '0.01'], ['tenths', '0.1'], ['seconds', '1 s'], ['none', 'hidden']] },
  { id: 'input', label: 'Enter times by', note: 'Typing mode takes times like 1234 = 12.34', type: 'choice', def: 'timer', choices: [['timer', 'timer'], ['typing', 'typing']] },
  { id: 'image', label: 'Scramble image', note: '', type: 'choice', def: '2D', choices: [['2D', '2D'], ['3D', '3D'], ['off', 'off']] },
  { id: 'phases', label: 'Phases', note: 'Split a solve, e.g. 2 for BLD memo / execution: each key press ends a phase', type: 'choice', def: 1, choices: [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']] },
  { id: 'focus', label: 'Hide everything while timing', note: '', type: 'bool', def: true },
  { id: 'digits', label: 'Show milliseconds', note: 'Three decimals in the times list', type: 'bool', def: false },
];

function loadOpts() {
  const o = Object.fromEntries(OPTS.map((x) => [x.id, x.def]));
  try { Object.assign(o, JSON.parse(localStorage.getItem(OPT_KEY) || '{}')); } catch { /* ignore */ }
  return o;
}
const opts = loadOpts();
const saveOpts = () => { try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch { /* ignore */ } };

// ------------------------------------------------------------------ scramble state

let els = {};
const pending = new Map();   // event -> Promise<scramble> (pre-generated next scramble)
const history = [];          // scrambles already shown this page load, newest last
let currentScramble = null;
let currentScrambleEv = null;
let scrambleToken = 0;

export const getCurrentScramble = () => (sessionEvent().id === '333' ? currentScramble : null);

function generate(ev) {
  const p = newScramble(eventById(ev).scr || ev).then((r) => { if (!r.official) toast('Offline: using a random-move scramble'); return r.alg; });
  p.catch(() => {});
  return p;
}

function takeScramble(ev) {
  const p = pending.get(ev) || generate(ev);
  pending.delete(ev);
  return p;
}

async function loadScramble() {
  const ev = sessionEvent().id;
  const token = ++scrambleToken;
  if (currentScramble) history.push({ ev: currentScrambleEv, alg: currentScramble });
  if (history.length > 50) history.shift();
  currentScramble = null;
  els.scramble.textContent = 'generating scramble…';
  els.scramble.classList.add('pending');
  try {
    const alg = await takeScramble(ev);
    if (token !== scrambleToken) return;
    applyScramble(alg);
    pending.set(ev, generate(ev)); // get the next one ready while this one is solved
  } catch (err) {
    if (token !== scrambleToken) return;
    els.scramble.textContent = '⚠ ' + err.message;
    els.scramble.classList.remove('pending');
  }
}

function applyScramble(alg) {
  currentScramble = alg;
  currentScrambleEv = sessionEvent().id;
  els.scramble.textContent = alg;
  els.scramble.classList.remove('pending');
  els.scramble.classList.toggle('long', alg.length > 220);
  els.preview?.setAttribute('alg', alg);
}

function nextScramble() { loadScramble(); }

function prevScramble() {
  const ev = sessionEvent().id;
  const i = history.map((h) => h.ev).lastIndexOf(ev);
  if (i < 0) return toast('No earlier scramble');
  const [h] = history.splice(i, 1);
  scrambleToken++;
  applyScramble(h.alg);
}

// ------------------------------------------------------------------ timer state machine

let tState = 'idle'; // idle | inspecting | holding | ready | running | stopped
let holdTimeout = null;
let t0 = 0, raf = null, inspStart = 0, inspTimer = null, inspPen = 0, alerted = 0;
let holdFromInspection = false;

function setDisplay(text, cls = '') {
  els.time.textContent = text;
  els.time.className = 'timer-display' + (cls ? ' ' + cls : '');
}

function runningText(ms) {
  switch (opts.update) {
    case 'tenths': return fmtClock(Math.floor(ms / 100) * 100).slice(0, -1);
    case 'seconds': return String(Math.floor(ms / 1000));
    case 'none': return 'solving';
    default: return fmtClock(ms);
  }
}

function tick() {
  setDisplay(runningText(performance.now() - t0), 'running');
  raf = requestAnimationFrame(tick);
}

function beep(freq) {
  if (!opts.voice) return;
  try {
    const ctx = beep.ctx || (beep.ctx = new AudioContext());
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.12);
  } catch { /* no audio */ }
}

function inspTick() {
  const s = (performance.now() - inspStart) / 1000;
  if (s >= 8 && alerted < 1) { alerted = 1; beep(660); }
  if (s >= 12 && alerted < 2) { alerted = 2; beep(880); }
  if (tState === 'inspecting') {
    const left = 15 - Math.floor(s);
    setDisplay(left > 0 ? String(left) : s < 17 ? '+2' : 'DNF', 'inspecting' + (s >= 12 ? ' late' : s >= 8 ? ' warn' : ''));
  }
}

function inspectionPenalty() {
  if (!opts.inspection || !inspStart) return 0;
  const s = (performance.now() - inspStart) / 1000;
  return s > 17 ? 'dnf' : s > 15 ? 2 : 0;
}

function startInspection() {
  tState = 'inspecting';
  inspStart = performance.now();
  alerted = 0;
  if (opts.focus) document.body.classList.add('timing');
  els.hint.textContent = 'inspecting · hold space to start';
  inspTick();
  inspTimer = setInterval(inspTick, 100);
}

function armDown() {
  if (tState === 'running') return splitOrStop();
  if (tState !== 'idle' && tState !== 'inspecting' && tState !== 'stopped') return;
  if (tState === 'stopped') tState = 'idle';
  holdFromInspection = tState === 'inspecting';
  if (tState === 'idle' && opts.inspection) { tState = 'pre-inspect'; return; }
  tState = 'holding';
  setDisplay(holdFromInspection ? els.time.textContent : '0.00', 'holding');
  els.hint.textContent = 'keep holding…';
  const ready = () => {
    if (tState !== 'holding') return;
    tState = 'ready';
    setDisplay(opts.inspection ? els.time.textContent : '0.00', 'ready');
    els.hint.textContent = 'release to start';
  };
  if (opts.hold) holdTimeout = setTimeout(ready, opts.hold); else ready();
}

function armUp() {
  clearTimeout(holdTimeout);
  if (tState === 'pre-inspect') return startInspection();
  if (tState === 'ready') {
    inspPen = inspectionPenalty();
    clearInterval(inspTimer);
    tState = 'running';
    t0 = performance.now();
    splits = [];
    setDisplay(runningText(0), 'running');
    if (opts.focus) document.body.classList.add('timing');
    els.hint.textContent = '';
    els.last.textContent = '';
    raf = requestAnimationFrame(tick);
  } else if (tState === 'holding') {
    if (holdFromInspection) { tState = 'inspecting'; inspTick(); els.hint.textContent = 'inspecting · hold space to start'; }
    else { tState = 'idle'; setDisplay(lastDisplay()); els.hint.textContent = hintIdle(); }
  }
}

let splits = [];

// Multi-phase: every press but the last ends a phase (cumulative ms, like csTimer).
function splitOrStop() {
  if (splits.length < (opts.phases || 1) - 1) {
    splits.push(Math.round(performance.now() - t0));
    els.hint.textContent = splits.map((s, i) => `${i + 1}: ${fmtClock(s - (splits[i - 1] || 0))}`).join('   ');
    els.hint.classList.add('splits');
    return;
  }
  stopTimer();
}

function stopTimer() {
  cancelAnimationFrame(raf);
  const ms = Math.round(performance.now() - t0);
  tState = 'stopped';
  document.body.classList.remove('timing');
  inspStart = 0;
  els.hint.classList.remove('splits');
  const solve = { id: uid(), ms, pen: inspPen, scr: currentScramble || '', ts: Date.now() };
  if (splits.length) solve.splits = splits;
  splits = [];
  addSolve(solve);
  setDisplay(lastDisplay());
  els.hint.textContent = hintIdle();
  nextScramble();
}

function cancelTimer() {
  clearTimeout(holdTimeout);
  clearInterval(inspTimer);
  cancelAnimationFrame(raf);
  document.body.classList.remove('timing');
  inspStart = 0;
  splits = [];
  if (tState !== 'idle' && tState !== 'stopped') {
    tState = 'idle';
    setDisplay(lastDisplay());
    els.hint.textContent = hintIdle();
  }
}

const hintIdle = () => (opts.inspection ? 'space to inspect' : opts.hold ? 'hold space' : 'press space');

function lastDisplay() {
  const solves = session().solves;
  return solves.length ? fmtSolve(solves[solves.length - 1]) : '0.00';
}

const isTyping = (e) => e.target.matches?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]');

function onKeyDown(e) {
  if (activeTab() !== 'timer') return;
  if (tState === 'running') { e.preventDefault(); if (!e.repeat) splitOrStop(); return; }
  if (isTyping(e)) return;
  if (e.ctrlKey || e.metaKey) {
    const last = session().solves.at(-1);
    if (e.key === 'z' || e.key === 'Z') { e.preventDefault(); if (last) removeSolve(last.id); return; }
    const pen = { 1: 0, 2: 2, 3: 'dnf' }[e.key];
    if (pen !== undefined && last) { e.preventDefault(); updateSolve(store.current, last.id, { pen }); }
    return;
  }
  if (opts.input === 'typing') return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) armDown(); }
  else if (e.code === 'Escape') cancelTimer();
  else if (tState === 'idle' || tState === 'stopped') {
    if (e.key === 'ArrowRight') nextScramble();
    else if (e.key === 'ArrowLeft') prevScramble();
  }
}

function onKeyUp(e) {
  if (activeTab() !== 'timer' || isTyping(e) || opts.input === 'typing') return;
  if (e.code === 'Space') { e.preventDefault(); armUp(); }
}

// ------------------------------------------------------------------ typing mode

// csTimer rules: digits only → last two are hundredths (1234 = 12.34, 10234 = 1:02.34);
// with a dot or colon it's read as written. "DNF", a trailing "+" = +2.
export function parseTyped(raw) {
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === 'dnf' || s === 'd') return { ms: 0, pen: 'dnf' };
  let pen = 0;
  if (s.endsWith('+')) { pen = 2; s = s.slice(0, -1).trim(); }
  let ms;
  if (/^\d+$/.test(s)) {
    const d = s.padStart(3, '0');
    const cs = Number(d.slice(-2)), sec = Number(d.slice(-4, -2) || 0), min = Number(d.slice(0, -4) || 0);
    ms = (min * 60 + sec) * 1000 + cs * 10;
  } else {
    const m = s.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
    if (!m) return null;
    ms = Math.round(((Number(m[1]) || 0) * 60 + Number(m[2])) * 1000);
  }
  return ms > 0 ? { ms, pen } : null;
}

// ------------------------------------------------------------------ stats

const STAT_ROWS = [
  { n: 1, label: 'time' }, { n: 3, label: 'mo3', mean: true }, { n: 5, label: 'ao5' },
  { n: 12, label: 'ao12' }, { n: 50, label: 'ao50' }, { n: 100, label: 'ao100' }, { n: 1000, label: 'ao1000' },
];

let rolling = { eff: [], ao5: [], ao12: [] };

// Average of every window of n solves, one pass with a sorted sliding window, so a 10 000-solve
// imported session still updates instantly. out[i] = average of the n solves ending at i.
function rollingAvgs(eff, n, trimmed = true) {
  const out = new Array(eff.length).fill(null);
  if (eff.length < n) return out;
  const cut = trimmed ? Math.max(1, Math.ceil(n * 0.05)) : 0;
  const win = [];
  const at = (v) => { let lo = 0, hi = win.length; while (lo < hi) { const m = (lo + hi) >> 1; if (win[m] < v) lo = m + 1; else hi = m; } return lo; };
  for (let i = 0; i < eff.length; i++) {
    win.splice(at(eff[i]), 0, eff[i]);
    if (i >= n) win.splice(at(eff[i - n]), 1);
    if (i < n - 1) continue;
    if (win[n - 1 - cut] === Infinity) { out[i] = Infinity; continue; } // more DNFs than are trimmed
    let s = 0;
    for (let k = cut; k < n - cut; k++) s += win[k];
    out[i] = s / (n - 2 * cut);
  }
  return out;
}

const rollCache = new Map(); // `${n}|${mean}` -> array, for the current rolling.eff

function series(n, mean) {
  if (n === 1) return rolling.eff;
  if (n === 5 && !mean) return rolling.ao5;
  if (n === 12 && !mean) return rolling.ao12;
  const k = `${n}|${mean ? 1 : 0}`;
  if (!rollCache.has(k)) rollCache.set(k, rollingAvgs(rolling.eff, n, !mean));
  return rollCache.get(k);
}

function computeRolling(solves) {
  const eff = solves.map(effMs);
  rollCache.clear();
  rolling = { eff, ao5: rollingAvgs(eff, 5), ao12: rollingAvgs(eff, 12) };
}

function bestWindow(eff, n, mean) {
  if (eff.length < n) return null;
  const s = series(n, mean);
  let best = { v: Infinity, end: n };
  for (let i = n - 1; i < s.length; i++) if (s[i] < best.v) best = { v: s[i], end: i + 1 };
  return best;
}

const fmtStat = (v) => (v == null ? '–' : v === Infinity ? 'DNF' : fmtClock(v, opts.digits ? 3 : 2));

function renderStats() {
  const solves = session().solves;
  computeRolling(solves);
  const { eff } = rolling;
  const rows = STAT_ROWS.filter((r) => r.n <= 12 || eff.length >= r.n);
  els.stats.querySelector('tbody').innerHTML = rows.map((r) => {
    const cur = eff.length >= r.n ? series(r.n, r.mean).at(-1) : null;
    const best = bestWindow(eff, r.n, r.mean);
    const cell = (v, end) => (v == null ? '<td>–</td>' : `<td><button class="link-cell" data-n="${r.n}" data-end="${end}" data-mean="${r.mean ? 1 : ''}">${fmtStat(v)}</button></td>`);
    return `<tr><th>${r.label}</th>${cell(cur, eff.length)}${cell(best?.v ?? null, best?.end)}</tr>`;
  }).join('');
  const ok = eff.filter((t) => t !== Infinity);
  const mean = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
  const sd = ok.length > 1 ? Math.sqrt(ok.reduce((a, t) => a + (t - mean) ** 2, 0) / (ok.length - 1)) : null;
  els.summary.innerHTML = `<span>solves <b>${ok.length}/${eff.length}</b></span><span>mean <b>${mean == null ? '–' : fmtClock(mean)}</b></span>`
    + (sd == null ? '' : `<span>σ <b>${(sd / 1000).toFixed(2)}</b></span>`);
  // under the timer: the averages that just changed, and any new personal best
  const a5 = eff.length >= 5 ? rolling.ao5.at(-1) : null, a12 = eff.length >= 12 ? rolling.ao12.at(-1) : null;
  const pb = [];
  const isPB = (arr, v, min) => eff.length > min && v != null && v !== Infinity && arr.slice(0, -1).every((x) => x == null || v < x);
  if (isPB(eff, eff.at(-1), 1)) pb.push('single');
  if (isPB(rolling.ao5, a5, 5)) pb.push('ao5');
  if (isPB(rolling.ao12, a12, 12)) pb.push('ao12');
  els.last.innerHTML = [a5 != null && `ao5 <b>${fmtStat(a5)}</b>`, a12 != null && `ao12 <b>${fmtStat(a12)}</b>`].filter(Boolean).join('<span class="dot">·</span>')
    + (pb.length ? `<span class="pb">new best ${pb.join(' · ')}</span>` : '');
  if (els.graph?.open) drawGraph();
}

// ------------------------------------------------------------------ trend graph

function drawGraph() {
  const { eff, ao5, ao12 } = rolling;
  const box = $('#graphBox');
  const n = eff.length;
  if (n < 2) { box.innerHTML = '<div class="empty">Need at least two times.</div>'; return; }
  const W = 640, H = 260, L = 44, R = 10, T = 10, B = 24;
  const ok = eff.filter((x) => x !== Infinity);
  // ignore the slowest 3% so one disaster doesn't flatten the chart
  const sorted = [...ok].sort((a, b) => a - b);
  const lo = sorted[0], hi = sorted[Math.max(0, Math.ceil(sorted.length * 0.97) - 1)];
  const pad = (hi - lo) * 0.08 || 500;
  const y0 = Math.max(0, lo - pad), y1 = hi + pad;
  const x = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (W - L - R));
  const y = (v) => T + (1 - (Math.min(v, y1) - y0) / (y1 - y0)) * (H - T - B);
  const path = (arr) => {
    let d = '', pen = false;
    arr.forEach((v, i) => { if (v == null || v === Infinity) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
    return d;
  };
  const ticks = 4;
  const grid = Array.from({ length: ticks + 1 }, (_, k) => y0 + ((y1 - y0) * k) / ticks).map((v) =>
    `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g-grid"/><text x="${L - 6}" y="${y(v) + 4}" class="g-lbl" text-anchor="end">${(v / 1000).toFixed(v > 60000 ? 0 : 1)}</text>`).join('');
  const dots = n <= 400 ? eff.map((v, i) => (v === Infinity ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2" class="g-dot"/>`)).join('') : '';
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="graph" role="img" aria-label="Times over the session">
    ${grid}
    <path d="${path(eff)}" class="g-time"/>${dots}
    <path d="${path(ao5)}" class="g-ao5"/>
    <path d="${path(ao12)}" class="g-ao12"/>
    <text x="${L}" y="${H - 6}" class="g-lbl">1</text><text x="${W - R}" y="${H - 6}" class="g-lbl" text-anchor="end">${n}</text>
  </svg>
  <div class="g-legend"><span class="k time"></span>time<span class="k ao5"></span>ao5<span class="k ao12"></span>ao12</div>`;
}

function renderSolves() {
  const solves = session().solves;
  const digits = opts.digits ? 3 : 2;
  const fmt = (s) => (s.pen === 'dnf' ? 'DNF' : fmtClock(effMs(s), digits) + (s.pen === 2 ? '+' : ''));
  const rows = [];
  const stop = Math.max(0, solves.length - listLimit);
  for (let i = solves.length - 1; i >= stop; i--) {
    const s = solves[i];
    rows.push(`<div class="tm-row${s.pen === 'dnf' ? ' dnf' : ''}" data-i="${i}">
      <span class="n">${i + 1}</span>
      <button class="t" data-act="solve"${s.comment ? ` title="${esc(s.comment)}"` : ''}>${fmt(s)}${s.comment ? '<i class="cm"></i>' : ''}</button>
      <button class="a" data-act="avg" data-n="5" data-end="${i + 1}">${fmtStat(rolling.ao5[i])}</button>
      <button class="a" data-act="avg" data-n="12" data-end="${i + 1}">${fmtStat(rolling.ao12[i])}</button>
    </div>`);
  }
  if (stop > 0) rows.push(`<button class="more-btn" data-act="more">Show ${Math.min(stop, 1000)} more of ${solves.length}</button>`);
  els.solves.innerHTML = rows.join('') || '<div class="empty">No times yet.</div>';
  const last = solves.at(-1);
  els.quick.hidden = !last;
  if (last) els.quick.querySelectorAll('[data-pen]').forEach((b) => b.classList.toggle('on', String(last.pen) === b.dataset.pen));
}

// ------------------------------------------------------------------ dialogs

let openSolveId = null;
let listLimit = 500;

function openSolveDialog(i) {
  const s = session().solves[i];
  if (!s) return;
  openSolveId = s.id;
  const d = $('#solveDialog');
  $('#sdTitle').textContent = `Solve ${i + 1}`;
  $('#sdTime').textContent = fmtSolve(s);
  $('#sdDate').textContent = s.ts ? new Date(s.ts).toLocaleString() : '';
  $('#sdSplits').textContent = s.splits?.length
    ? [...s.splits, s.ms].map((c, k, all) => `phase ${k + 1}  ${fmtClock(c - (all[k - 1] || 0))}`).join('   ·   ')
    : '';
  d.querySelectorAll('input[name="pen"]').forEach((r) => { r.checked = r.value === String(s.pen); });
  $('#sdScramble').textContent = s.scr || '(no scramble)';
  $('#sdComment').value = s.comment || '';
  $('#sdRecon').hidden = !archivedOn('recon');
  d.showModal();
}

function removeSolve(id) {
  const sid = store.current;
  const gone = deleteSolve(sid, id);
  if (gone) toast('Solve deleted', { label: 'Undo', run: () => restoreSolve(sid, gone.solve, gone.index) });
}

function openAvgDialog(n, end, mean) {
  const solves = session().solves;
  if (end < n) return;
  const win = solves.slice(end - n, end);
  const eff = win.map(effMs);
  const cut = n === 1 || mean ? 0 : Math.max(1, Math.ceil(n * 0.05));
  const order = eff.map((t, i) => [t, i]).sort((a, b) => a[0] - b[0]);
  const trimmed = new Set([...order.slice(0, cut), ...order.slice(n - cut)].map((x) => x[1]));
  const v = n === 1 ? eff[0] : avgMs(solves.map(effMs), n, end, !mean);
  const label = n === 1 ? 'Single' : mean ? `Mean of ${n}` : `Average of ${n}`;
  $('#avgTitle').textContent = `${label}: ${fmtStat(v)}`;
  const lines = win.map((s, i) => {
    const t = fmtSolve(s);
    return `${end - n + i + 1}. ${trimmed.has(i) ? `(${t})` : t}   ${s.scr}`;
  });
  const text = `Generated by CubeLab on ${new Date().toLocaleDateString()}\n${label}: ${fmtStat(v)}\n\nTime List:\n${lines.join('\n')}`;
  $('#avgText').textContent = text;
  $('#avgCopy').onclick = () => { navigator.clipboard.writeText(text); toast('Copied'); };
  $('#avgDialog').showModal();
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function doImport(text) {
  try {
    const sessions = parseImport(text);
    const total = sessions.reduce((a, s) => a + s.solves.length, 0);
    const { added, created } = mergeImport(sessions);
    renderSessions();
    toast(`Imported ${added} of ${total} solves${created ? ` · ${created} new session${created > 1 ? 's' : ''}` : ''}`);
    return true;
  } catch (e) {
    toast(`Import failed: ${e.message}`);
    return false;
  }
}

function openOptions() {
  $('#optList').innerHTML = OPTS.map((o) => `
    <label class="sd-row">
      <span><b>${o.label}</b>${o.note ? `<small>${o.note}</small>` : ''}</span>
      ${o.type === 'bool'
        ? `<input type="checkbox" class="switch" data-opt="${o.id}" ${opts[o.id] ? 'checked' : ''}/>`
        : `<select class="select sm" data-opt="${o.id}">${o.choices.map(([v, l]) => `<option value="${v}" ${String(opts[o.id]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
    </label>`).join('');
  $('#optList').querySelectorAll('[data-opt]').forEach((el) => el.addEventListener('change', () => {
    const o = OPTS.find((x) => x.id === el.dataset.opt);
    opts[o.id] = o.type === 'bool' ? el.checked : typeof o.def === 'number' ? Number(el.value) : el.value;
    saveOpts();
    applyOpts();
  }));
  $('#optDialog').showModal();
}

function applyOpts() {
  const typing = opts.input === 'typing';
  els.typeForm.hidden = !typing;
  els.time.hidden = typing;
  els.hint.textContent = typing ? 'type a time, Enter saves' : hintIdle();
  if (typing) setTimeout(() => els.typeInput.focus(), 0);
  makePreview();
  renderStats();
  renderSolves();
}

// The scramble image. A new player per puzzle: cubing.js can stop drawing for good if the old
// puzzle's scramble reaches the new puzzle first ("Bad position … disconnecting").
function makePreview() {
  els.previewMount.hidden = opts.image === 'off';
  if (opts.image === 'off') { els.preview = null; els.previewKey = null; els.previewMount.innerHTML = ''; return; }
  const puzzle = sessionEvent().puzzle;
  const key = `${opts.image}|${puzzle}`;
  if (els.preview && els.previewKey === key) return;
  els.previewMount.innerHTML = '';
  els.previewKey = key;
  els.preview = createPlayer(els.previewMount, {
    puzzle, background: 'none', visualization: opts.image,
    'experimental-setup-anchor': 'end', 'control-panel': 'none', 'hint-facelets': 'none',
    ...(currentScramble && currentScrambleEv === sessionEvent().id ? { alg: currentScramble } : {}),
  });
}

// ------------------------------------------------------------------ sessions

function renderSessions() {
  els.session.innerHTML = sessionList().map((s) => `<option value="${s.id}">${esc(s.name)} (${s.solves.length})</option>`).join('');
  els.session.value = store.current;
  els.event.value = sessionEvent().id;
}

function switchSession(id) {
  cancelTimer();
  listLimit = 500;
  store.current = id;
  save();
  makePreview();
  renderSessions();
  setDisplay(lastDisplay());
  renderStats();
  renderSolves();
  loadScramble();
  document.dispatchEvent(new CustomEvent('session-changed'));
}

// Picking an event: an empty session just changes event; otherwise go to (or make) a session for it.
function pickEvent(ev) {
  const cur = session();
  if (!cur.solves.length) {
    const defaultName = EVENTS.some((e) => e.name === cur.name);
    setSessionEvent(store.current, ev);
    if (defaultName) renameSession(store.current, eventById(ev).name);
    return switchSession(store.current);
  }
  const hit = store.order.find((id) => store.sessions[id].event === ev);
  switchSession(hit || createSession(eventById(ev).name, ev));
}

// ------------------------------------------------------------------ init

export function initTimer() {
  els = {
    time: $('#timeDisplay'),
    hint: $('#timerHint'),
    last: $('#lastAvg'),
    scramble: $('#scrambleText'),
    previewMount: $('#scramblePreview'),
    preview: null,
    solves: $('#solvesList'),
    stats: $('#statsTable'),
    summary: $('#statsSummary'),
    session: $('#sessionSelect'),
    event: $('#eventSelect'),
    quick: $('#quickPen'),
    typeForm: $('#typeForm'),
    typeInput: $('#typeInput'),
    graph: $('#graphDialog'),
  };
  $('#btnGraph').addEventListener('click', () => { drawGraph(); els.graph.showModal(); });

  els.event.innerHTML = EVENTS.map((e) => `<option value="${e.id}">${e.name}</option>`).join('');
  els.event.addEventListener('change', () => { pickEvent(els.event.value); els.event.blur(); });
  els.session.addEventListener('change', () => { switchSession(els.session.value); els.session.blur(); });

  $('#btnNewScramble').addEventListener('click', nextScramble);
  $('#btnPrevScramble').addEventListener('click', prevScramble);
  $('#btnCopyScramble').addEventListener('click', () => {
    if (currentScramble) { navigator.clipboard.writeText(currentScramble); toast('Scramble copied'); }
  });
  $('#btnTimerSettings').addEventListener('click', openOptions);

  // times list + stats table
  els.solves.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'more') { listLimit += 1000; return renderSolves(); }
    const i = Number(b.closest('.tm-row').dataset.i);
    if (b.dataset.act === 'solve') openSolveDialog(i);
    else openAvgDialog(Number(b.dataset.n), Number(b.dataset.end));
  });
  els.stats.addEventListener('click', (e) => {
    const b = e.target.closest('.link-cell');
    if (b) openAvgDialog(Number(b.dataset.n), Number(b.dataset.end), !!b.dataset.mean);
  });
  els.quick.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pen]');
    const last = session().solves.at(-1);
    if (!b || !last) return;
    if (b.dataset.pen === 'del') return removeSolve(last.id);
    updateSolve(store.current, last.id, { pen: b.dataset.pen === 'dnf' ? 'dnf' : Number(b.dataset.pen) });
    b.blur();
  });

  // solve dialog
  const sd = $('#solveDialog');
  sd.querySelectorAll('input[name="pen"]').forEach((r) => r.addEventListener('change', () => {
    updateSolve(store.current, openSolveId, { pen: r.value === 'dnf' ? 'dnf' : Number(r.value) });
    const s = session().solves.find((x) => x.id === openSolveId);
    if (s) $('#sdTime').textContent = fmtSolve(s);
  }));
  $('#sdComment').addEventListener('change', (e) => updateSolve(store.current, openSolveId, { comment: e.target.value.trim() || undefined }));
  $('#sdCopy').addEventListener('click', () => {
    const s = session().solves.find((x) => x.id === openSolveId);
    if (s) { navigator.clipboard.writeText(`${fmtSolve(s)}   ${s.scr}`); toast('Copied'); }
  });
  $('#sdDelete').addEventListener('click', () => { sd.close(); removeSolve(openSolveId); });
  $('#sdRecon').addEventListener('click', async () => {
    sd.close();
    const { openSolve } = await import('./recon.js');
    openSolve(store.current, openSolveId);
  });
  sd.addEventListener('click', (e) => { if (e.target === sd) sd.close(); });
  for (const id of ['#avgDialog', '#optDialog', '#sessionDialog', '#graphDialog']) {
    const d = $(id);
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  }

  // session dialog
  $('#btnSessionMenu').addEventListener('click', () => {
    $('#sesName').value = session().name;
    $('#importText').hidden = true;
    $('#importPasteRow').hidden = true;
    $('#sessionDialog').showModal();
  });
  $('#sesName').addEventListener('change', (e) => { renameSession(store.current, e.target.value.trim() || sessionEvent().name); renderSessions(); });
  $('#sesNew').addEventListener('click', () => {
    const ev = sessionEvent().id;
    const id = createSession(`${eventById(ev).name} ${store.order.filter((x) => store.sessions[x].event === ev).length + 1}`, ev);
    switchSession(id);
    $('#sesName').value = session().name;
    $('#sesName').focus();
  });
  $('#sesClear').addEventListener('click', () => {
    const s = session();
    if (!s.solves.length || !confirm(`Delete all ${s.solves.length} times in “${s.name}”?`)) return;
    const old = s.solves;
    s.solves = [];
    save();
    document.dispatchEvent(new CustomEvent('solves-changed'));
    toast('Times cleared', { label: 'Undo', run: () => { s.solves = old; save(); document.dispatchEvent(new CustomEvent('solves-changed')); } });
  });
  $('#sesDelete').addEventListener('click', () => {
    const s = session();
    if (s.solves.length && !confirm(`Delete session “${s.name}” and its ${s.solves.length} times?`)) return;
    deleteSession(store.current);
    $('#sessionDialog').close();
    switchSession(store.current);
  });
  $('#btnExportCs').addEventListener('click', () => {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    download(`cstimer_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.txt`, JSON.stringify(exportCsTimer()));
  });
  $('#btnImport').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f && doImport(await f.text())) $('#sessionDialog').close();
  });
  $('#btnImportPaste').addEventListener('click', () => { $('#importText').hidden = false; $('#importPasteRow').hidden = false; $('#importText').focus(); });
  $('#btnImportGo').addEventListener('click', () => { if (doImport($('#importText').value)) { $('#importText').value = ''; $('#sessionDialog').close(); } });
  initCstimer({ imported: renderSessions });

  // typing mode
  els.typeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = parseTyped(els.typeInput.value);
    if (!t) { toast('Couldn’t read that time'); return; }
    addSolve({ id: uid(), ms: t.ms, pen: t.pen, scr: currentScramble || '', ts: Date.now() });
    els.typeInput.value = '';
    nextScramble();
  });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // touch / mouse on the timer area behaves like the spacebar
  const zone = $('#timerZone');
  zone.addEventListener('pointerdown', (e) => {
    if (activeTab() !== 'timer' || opts.input === 'typing' || e.button > 0) return;
    e.preventDefault();
    tState === 'running' ? splitOrStop() : armDown();
  });
  zone.addEventListener('pointerup', (e) => { if (opts.input === 'typing') return; e.preventDefault(); armUp(); });
  zone.addEventListener('pointercancel', () => { if (tState === 'holding' || tState === 'ready') cancelTimer(); });

  document.addEventListener('solves-changed', () => {
    renderStats();
    renderSolves();
    renderSessions();
    if (tState === 'idle' || tState === 'stopped') setDisplay(lastDisplay());
  });
  document.addEventListener('sessions-changed', renderSessions);
  document.addEventListener('tab-changed', (e) => { if (e.detail !== 'timer') cancelTimer(); });

  preload();
  renderSessions();
  applyOpts();
  setDisplay(lastDisplay());
  loadScramble();
}
