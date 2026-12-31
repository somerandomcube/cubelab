// Timer tab, laid out like csTimer (the user didn't like the tape layout as the normal one, 23 Dec 2026: Options → Display → Layout has it,
// with the last solve as a tape under the time: tape.js, css/tape.css). It has the button block with the logo, scramble bar, session panel with current / best / target, LCD time, tool panels. Named sessions, WCA inspection,
// typing mode, case scrambles, csTimer import/export, and a live Bluetooth cube (timer-smart.js).

import {
  EVENTS, eventById, store, save, session, sessionEvent, sessionList, createSession, renameSession,
  setSessionEvent, deleteSession, addSolve, updateSolve, deleteSolve, restoreSolve,
  fmtClock, fmtSolve, effMs, avgMs, uid, toast, copyText, exportCsTimer, parseImport, mergeImport,
} from './state.js';
import { newScramble, preload } from './scramble.js';
import { activeTab, reconReady } from './main.js';
import { archivedOn, openSettings, openMore } from './nav.js';
import { touch, say, PHONE, awake, awakeFor, onBack } from './phone.js';
import { initCstimer } from './timer-cstimer.js';
import { setDigits } from './timer-digits.js';
import { SETS, setById, setScramble } from './smart/sets.js';
import { DAILY, dailyScramble, doneToday, nextDay } from './daily.js';
import { initTools, updateTools, graphSvg } from './timer-tools.js';
import { initSmart, smart } from './timer-smart.js';
import { initTape, showTape, tapeOn } from './tape.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ options

const OPT_KEY = 'cubelab.timer.opts.v1';
const TABS = [['timer', 'Timer'], ['look', 'Display'], ['scr', 'Scramble'], ['cube', 'Bluetooth cube']];
const OPTS = [
  { tab: 'timer', id: 'inspection', label: 'WCA inspection', note: '15 s; +2 after 15 s, DNF after 17 s', type: 'bool', def: false },
  { tab: 'timer', id: 'voice', label: 'Inspection alerts', note: 'At 8 s and 12 s', type: 'choice', def: 'voice', choices: [['voice', 'voice'], ['beep', 'beep'], ['off', 'off']] },
  { tab: 'timer', id: 'hold', label: 'Hold to start', note: say('How long space must be held', 'How long your finger has to be down'), type: 'choice', def: 300, choices: [[0, 'none'], [300, '0.3 s'], [550, '0.55 s'], [1000, '1 s']] },
  { tab: 'timer', id: 'input', label: 'Enter times by', note: 'Typing takes times like 1234 = 12.34. Stackmat listens to a speed timer on the microphone jack.', type: 'choice', def: 'timer', choices: [['timer', 'timer'], ['typing', 'typing'], ['stackmat', 'Stackmat']] },
  { tab: 'timer', id: 'update', label: 'While the timer runs, show', note: '', type: 'choice', def: 'full', choices: [['full', '0.01'], ['tenths', '0.1'], ['seconds', '1 s'], ['none', 'nothing']] },
  { tab: 'timer', id: 'phases', label: 'Phases', note: 'Split a solve, e.g. 2 for BLD memo / execution: each ' + say('key press', 'tap') + ' ends a phase', type: 'choice', def: 1, choices: [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']] },
  { tab: 'timer', id: 'focus', label: 'Hide everything while timing', note: '', type: 'bool', def: true },
  { tab: 'look', id: 'layout', label: 'Layout', note: 'The tape shows every turn of your last solve under the time. csTimer’s has the times and the tools around it.', type: 'choice', def: 'cst', choices: [['cst', 'like csTimer'], ['tape', 'the tape']] },
  { tab: 'look', id: 'font', label: 'Digits', note: 'In the csTimer layout', type: 'choice', def: 'lcd', choices: [['lcd', 'LCD'], ['plain', 'plain']] },
  { tab: 'look', id: 'size', label: 'Time size', note: '', type: 'choice', def: 'm', choices: [['s', 'small'], ['m', 'medium'], ['l', 'large']] },
  { tab: 'look', id: 'diff', label: 'Difference from the last solve', note: 'Like (+1.78) next to the time', type: 'bool', def: true },
  { tab: 'look', id: 'digits', label: 'Show milliseconds', note: 'Three decimals in the times list', type: 'bool', def: false },
  { tab: 'look', id: 'quick', label: 'OK / +2 / DNF buttons under the time', note: 'Clicking a time in the list does the same', type: 'bool', def: touch },
  { tab: 'scr', id: 'image', label: 'Scramble image', note: 'In the draw scramble tool', type: 'choice', def: '2D', choices: [['2D', 'flat'], ['3D', '3D']] },
  { tab: 'scr', id: 'cross', label: 'Your cross colour', note: 'PLL, OLL and last-slot scrambles put the cross here', type: 'choice', def: 'W', choices: [['W', 'white'], ['Y', 'yellow'], ['G', 'green'], ['B', 'blue'], ['R', 'red'], ['O', 'orange']] },
  { tab: 'cube', id: 'startBy', label: 'Time with a Bluetooth cube', note: 'By turning: starts on your first turn after the scramble and stops when the cube is solved. ' + say('By keys: the spacebar times', 'By hand: you hold and tap the screen') + ', the cube records.', type: 'choice', def: 'turn', choices: [['turn', 'turning'], ['keys', 'keys']] },
  { tab: 'cube', id: 'showCube', label: 'Show the live cube while solving', note: '', type: 'bool', def: true },
  { tab: 'cube', id: 'tips', label: 'Say what cost the most time', note: 'One line after each solve, with a link to drill it', type: 'bool', def: true },
];

function loadOpts() {
  const o = Object.fromEntries(OPTS.map((x) => [x.id, x.def]));
  Object.assign(o, { panels: { scr: true, list: innerWidth > 760, tools: true }, tools: ['image'] });
  try { Object.assign(o, JSON.parse(localStorage.getItem(OPT_KEY) || '{}')); } catch { /* ignore */ }
  if (typeof o.voice === 'boolean') o.voice = o.voice ? 'beep' : 'off';
  if (o.image === 'off') { o.image = '2D'; o.panels.tools = false; }
  return o;
}
const opts = loadOpts();
/** which panels show: each layout has its own; the tape starts without any */
const panels = () => (opts.layout !== 'tape' ? opts.panels : { scr: true, list: false, tools: false, ...(opts.tp || {}) });
// on a phone the times and the picture share one place: the one you ask for is the one you see
const covered = (k) => k === 'tools' && PHONE.matches && opts.layout !== 'tape' && panels().list;
function togglePanel(k) { const on = { ...panels(), [k]: covered(k) || !panels()[k] }; if (covered(k)) on.list = false; if (opts.layout !== 'tape') opts.panels = on; else opts.tp = on; saveOpts(); applyOpts(); }
const saveOpts = () => { try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch { /* ignore */ } };

// ------------------------------------------------------------------ scramble state

let els = {};
const pending = new Map();   // event -> Promise<scramble> (pre-generated next scramble)
const history = [];          // scrambles already shown this page load, newest last
let currentScramble = null;
let currentScrambleEv = null;
let scrambleToken = 0;

export const getCurrentScramble = () => (sessionEvent().id === '333' ? currentScramble : null);

const subNow = () => session().sub || '';
const scrKey = () => `${sessionEvent().id}|${subNow()}|${subNow() ? opts.cross : ''}`;
let own = []; // scrambles you pasted in, used first

function generate(ev, sub) {
  const p = sub === 'daily' ? dailyScramble(ev) : sub ? setScramble(sub, opts.cross)
    : newScramble(eventById(ev).scr || ev).then((r) => { if (!r.official) toast('Offline: using a random-move scramble'); return r.alg; });
  p.catch(() => {});
  return p;
}

function takeScramble(key) {
  if (subNow() === 'daily') return generate(sessionEvent().id, 'daily');
  if (own.length) return Promise.resolve(own.shift());
  const p = pending.get(key) || generate(sessionEvent().id, subNow());
  pending.delete(key);
  return p;
}

async function loadScramble() {
  const key = scrKey();
  const token = ++scrambleToken;
  if (currentScramble) history.push({ key: currentScrambleEv, alg: currentScramble });
  if (history.length > 50) history.shift();
  currentScramble = null;
  smart.unload();
  if (dailyDone()) { sayDaily(); return; }
  els.scramble.textContent = 'generating scramble…';
  els.scramble.classList.add('pending');
  try {
    const alg = await takeScramble(key);
    if (token !== scrambleToken) return;
    applyScramble(alg);
    if (!pending.has(key) && subNow() !== 'daily') pending.set(key, generate(sessionEvent().id, subNow())); // get the next one ready while this one is solved
  } catch (err) {
    if (token !== scrambleToken) return;
    els.scramble.textContent = '⚠ ' + err.message;
    els.scramble.classList.remove('pending');
  }
}

function applyScramble(alg) {
  currentScramble = alg;
  currentScrambleEv = scrKey();
  els.scramble.textContent = alg;
  els.scramble.classList.remove('pending');
  els.scramble.classList.toggle('long', alg.length > 220);
  els.scramble.classList.toggle('mid', alg.length > 90 && alg.length <= 220);
  smart.load(alg);
  updateTools('scramble');
}

function nextScramble() { loadScramble(); }

// the daily scramble: its own session, one go a day
const dailyDone = () => (subNow() === 'daily' ? doneToday(session().solves) : null);
const dailyText = (s) => `CubeLab daily ${sessionEvent().name}, ${new Date(s.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })}: ${fmtSolve(s)}`;
let midnight = 0;
function sayDaily() {
  const s = dailyDone(), at = nextDay(); currentScrambleEv = null;
  els.scramble.classList.remove('pending', 'long', 'mid');
  els.scramble.textContent = `Today’s ${sessionEvent().name}: ${fmtSolve(s)}. The next one comes at ${new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}.`;
  updateTools('scramble'); clearTimeout(midnight); midnight = setTimeout(() => { if (subNow() === 'daily' && (tState === 'idle' || tState === 'stopped')) nextScramble(); }, at - Date.now() + 500);
}
/** to today's scramble, and back to where you were */
let cameFrom = null;
function toggleDaily() {
  if (subNow() === 'daily') { switchSession(store.sessions[cameFrom] ? cameFrom : store.order.find((id) => !store.sessions[id].sub) || store.order[0]); return; }
  cameFrom = store.current; pickEvent(DAILY.includes(sessionEvent().id) ? sessionEvent().id : '333', 'daily');
}

function prevScramble() {
  const i = history.map((h) => h.key).lastIndexOf(scrKey());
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

let shown = '0.00';
function setDisplay(text, cls = '') {
  shown = text;
  setDigits(els.time, text, { plain: opts.font === 'plain' || tapeOn() });
  const want = 'timer-display' + (els.time._cells ? ' lcd' : '') + (cls ? ' ' + cls : '');
  if (els.time.className !== want) els.time.className = want;
  if (cls !== 'running') els.time.setAttribute('aria-label', text);
}

// next to a finished time: how much slower or faster than the one before
function setDiff(on) {
  const s = session().solves, a = s.at(-1), b = s.at(-2);
  const ok = on && opts.diff && a && b && a.pen !== 'dnf' && b.pen !== 'dnf', d = ok ? effMs(a) - effMs(b) : 0;
  els.diff.textContent = ok ? `(${d < 0 ? '−' : '+'}${fmtClock(Math.abs(d))})` : '';
  els.diff.className = 't-diff ' + (d > 0 ? 'slow' : 'fast');
}

function runningText(ms) {
  switch (opts.update) {
    case 'tenths': return fmtClock(Math.floor(ms / 100) * 100).slice(0, -1);
    case 'seconds': return String(Math.floor(ms / 1000));
    case 'none': return 'solve';
    default: return fmtClock(ms);
  }
}

function tick() {
  setDisplay(runningText(performance.now() - t0), 'running');
  raf = requestAnimationFrame(tick);
}

function beep(freq, words) {
  if (opts.voice === 'off') return;
  try {
    if (opts.voice === 'voice' && globalThis.speechSynthesis) { const u = new SpeechSynthesisUtterance(words); u.lang = 'en'; u.rate = 1.15; speechSynthesis.speak(u); return; }
    const ctx = beep.ctx || (beep.ctx = new AudioContext());
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.12);
  } catch { /* no audio */ }
}

function inspTick() {
  const s = (performance.now() - inspStart) / 1000;
  if (s >= 8 && alerted < 1) { alerted = 1; beep(660, '8 seconds'); }
  if (s >= 12 && alerted < 2) { alerted = 2; beep(880, '12 seconds'); }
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

const inspHint = () => (smart.turnStarts() ? 'inspecting · starts on your first turn' : opts.input === 'stackmat' ? 'inspecting · start the Stackmat' : say('inspecting · hold space to start', 'inspecting · hold the screen, let go to start'));

// while a go is on: the screen stays on, and “back” does what a key would (Escape while you look, any key while it runs)
let off = null;
function atWork(on) {
  awake('timer-go', on); awakeFor('timer', 180e3);
  if (on) off ||= onBack(() => { off = null; if (tState === 'running' && !smart.turnStarts()) stopTimer(); else cancelTimer(); }); else { off?.(); off = null; }
}

function startInspection() {
  tState = 'inspecting';
  inspStart = performance.now();
  alerted = 0;
  if (opts.focus) document.body.classList.add('timing');
  setDiff(false);
  els.last.textContent = '';
  els.hint.textContent = inspHint(); $('#tapCancel').hidden = !touch; atWork(true);
  inspTick();
  inspTimer = setInterval(inspTick, 100);
}

function armDown() {
  if (tState === 'running') return splitOrStop();
  if (dailyDone()) { els.hint.textContent = 'one go a day'; return; }
  if (smart.turnStarts()) { // the cube starts the timer; space only starts a blind memo
    if (smart.blind) startMemo();
    if (!smart.ready) els.hint.textContent = 'scramble your cube first';
    return;
  }
  if (tState !== 'idle' && tState !== 'inspecting' && tState !== 'stopped') return;
  if (opts.input === 'stackmat') { if (tState !== 'inspecting' && opts.inspection) tState = 'pre-inspect'; return; } // the mat does the rest
  if (tState === 'stopped') tState = 'idle';
  holdFromInspection = tState === 'inspecting';
  if (tState === 'idle' && opts.inspection) { tState = 'pre-inspect'; return; }
  tState = 'holding';
  setDisplay(holdFromInspection ? shown : '0.00', 'holding');
  setDiff(false);
  els.hint.textContent = '';
  const ready = () => {
    if (tState !== 'holding') return;
    tState = 'ready';
    setDisplay(opts.inspection ? shown : '0.00', 'ready');
  };
  if (opts.hold) holdTimeout = setTimeout(ready, opts.hold); else ready();
}

function armUp() {
  clearTimeout(holdTimeout);
  if (tState === 'pre-inspect') return startInspection();
  if (tState === 'ready') {
    startRun(performance.now());
  } else if (tState === 'holding') {
    if (holdFromInspection) { tState = 'inspecting'; inspTick(); els.hint.textContent = inspHint(); }
    else { tState = 'idle'; showLast(); }
  }
}

let splits = [];

function startRun(at) {
  inspPen = inspectionPenalty();
  clearInterval(inspTimer);
  tState = 'running';
  t0 = at;
  splits = [];
  setDisplay(runningText(0), 'running');
  setDiff(false);
  if (opts.focus) document.body.classList.add('timing');
  els.hint.textContent = '';
  els.last.textContent = ''; $('#tapCancel').hidden = true; atWork(true);
  if (tapeOn() && scrollY) scrollTo(0, 0);
  smart.started(at);
  raf = requestAnimationFrame(tick);
}
const startMemo = () => { if (smart.ready && (tState === 'idle' || tState === 'stopped')) startRun(performance.now()); };

// what the Bluetooth cube asks for (timer-smart.js decides when)
const fromCube = {
  running: () => tState === 'running',
  busy: () => tState !== 'idle' && tState !== 'stopped',
  t0: () => t0,
  scrambled() { // the scramble is on the cube
    if ((tState !== 'idle' && tState !== 'stopped') || opts.input === 'typing' || !smart.turnStarts()) return;
    if (opts.inspection && !smart.blind) { startInspection(); return; }
    tState = 'idle';
    setDisplay('0.00', 'ready'); setDiff(false); els.last.textContent = '';
    els.hint.textContent = smart.blind ? `scrambled · ${say('space', 'a tap')} starts memo, your first turn ends it` : 'scrambled · starts on your first turn';
  },
  unscrambled() { if (tState === 'inspecting') cancelTimer(); else if (tState === 'idle' || tState === 'stopped') { showLast(); renderStats(); } },
  canStart: () => tState === 'idle' || tState === 'stopped' || tState === 'inspecting',
  start: startRun,
  cancel: cancelTimer,
  split(at) { if (!splits.length) { splits.push(Math.round(at - t0)); showSplits(); } },
  stop: (at, extra) => stopTimer(at, extra),
};
function showSplits() {
  els.hint.textContent = splits.map((s, i) => `${i + 1}: ${fmtClock(s - (splits[i - 1] || 0))}`).join('   ');
  els.hint.classList.add('splits');
}

// Multi-phase: every press but the last ends a phase (cumulative ms, like csTimer).
function splitOrStop() {
  if (!smart.turnStarts() && splits.length < (opts.phases || 1) - 1) {
    splits.push(Math.round(performance.now() - t0));
    showSplits();
    return;
  }
  if (opts.input !== 'stackmat') stopTimer();
}

// ---- a Stackmat on the microphone jack (js/stackmat.js, only loaded when chosen)
let mat = null, matTurn = 0, matText = '';
const matSay = (text) => { matText = text; if (tState === 'idle' || tState === 'stopped') showLast(); const now = $('#matNow'); if (now) now.textContent = text; };
const fromMat = {
  start(ms) {
    if (tState === 'running' || activeTab() !== 'timer') return;
    if (dailyDone()) { els.hint.textContent = 'one go a day'; return; }
    clearTimeout(holdTimeout);
    startRun(performance.now() - ms);
  },
  time(ms) { const at = performance.now() - ms; if (tState === 'running' && Math.abs(at - t0) > 60) t0 = at; },
  stop(ms) { if (tState === 'running') stopTimer(t0 + ms); },
  reset() { if (tState === 'running') cancelTimer(); },
  hands(h) { if (tState !== 'idle' && tState !== 'stopped') return; if (h) { setDisplay('0.00', h === 'ready' ? 'ready' : 'holding'); setDiff(false); } else showLast(); },
  state(s) { if (tState === 'running') els.hint.textContent = s === 'signal' ? '' : 'no signal from the Stackmat'; matSay({ signal: 'Stackmat connected', silent: 'no signal from the Stackmat: is it on and plugged into the microphone jack?', asleep: 'click once so the browser may listen', gone: 'the microphone was unplugged' }[s]); },
};
async function setStackmat() {
  const turn = ++matTurn; mat?.close(); mat = null; matText = '';
  if (opts.input !== 'stackmat') return;
  matSay('allow the microphone, so the Stackmat can be heard');
  try {
    const { openStackmat } = await import('./stackmat.js'), m = await openStackmat(fromMat, opts.mic);
    if (turn !== matTurn) { m.close(); return; } // changed again meanwhile
    mat = m; if ($('#optMic')) fillMics();
  } catch (e) {
    console.warn('stackmat', e); if (turn !== matTurn) return;
    matSay(e.name === 'NotAllowedError' ? 'the microphone is blocked: allow it for this site in the browser, then pick Stackmat again' : 'no microphone input found');
  }
}
async function fillMics() {
  const { inputs } = await import('./stackmat.js'), list = await inputs(), el = $('#optMic'); if (!el) return;
  const now = opts.mic || mat?.device || '';
  el.innerHTML = list.length ? list.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === now ? 'selected' : ''}>${esc(d.label || `Input ${i + 1}`)}</option>`).join('') : '<option value="">standard input</option>';
}

function stopTimer(at = performance.now(), extra = {}) {
  cancelAnimationFrame(raf);
  const ms = Math.round(at - t0);
  tState = 'stopped';
  document.body.classList.remove('timing'); atWork(false);
  inspStart = 0;
  els.hint.classList.remove('splits');
  const solve = { id: uid(), ms, pen: inspPen, scr: currentScramble || '', ts: Date.now(), ...extra };
  if (splits.length) solve.splits = splits;
  splits = [];
  smart.finish(solve);
  addSolve(solve);
  showLast();
  nextScramble();
}

function cancelTimer() {
  clearTimeout(holdTimeout);
  clearInterval(inspTimer);
  cancelAnimationFrame(raf);
  document.body.classList.remove('timing'); $('#tapCancel').hidden = true; atWork(false);
  inspStart = 0;
  splits = [];
  els.hint.classList.remove('splits');
  if (tState !== 'idle' && tState !== 'stopped') {
    const was = tState;
    tState = 'idle';
    showLast();
    renderStats();
    if (was === 'running') smart.cancelled();
  }
}

// a hint only until there are times to look at (the Bluetooth cube says its own)
const hintIdle = () => (opts.input === 'stackmat' ? matText : null) ?? smart.hint() ?? (session().solves.length ? '' : opts.inspection ? say('space to inspect', 'tap to inspect') : touch ? 'hold the screen, let go to start' : opts.hold ? 'hold space, let go to start' : 'press space');
// what else there is, for somebody who just arrived; gone with the first time
const noTimes = () => store.order.every((id) => !store.sessions[id].solves.length);
function showLast() { $('#also').hidden = opts.input === 'typing' || smart.ready || !noTimes(); setDisplay(lastDisplay()); setDiff(true); els.hint.textContent = opts.input === 'typing' ? 'type a time, Enter saves' : hintIdle(); }

function lastDisplay() {
  const solves = session().solves;
  return solves.length ? fmtSolve(solves[solves.length - 1]) : '0.00';
}

const isTyping = (e) => e.target.matches?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]');

function onKeyDown(e) {
  if (activeTab() !== 'timer') return;
  if (tState === 'running') { if (document.querySelector('dialog[open]')) return; e.preventDefault(); if (e.repeat) return; if (e.code === 'Escape' && (mat || smart.turnStarts())) { mat?.skip(); cancelTimer(); } else splitOrStop(); return; }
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
  { n: 1, label: 'time' }, { n: 3, label: 'mo3', mean: true },
  ...[5, 12, 25, 50, 100, 200, 500, 1000, 2000].map((n) => ({ n, label: `ao${n}` })),
];

let rolling = { eff: [], ao5: [], ao12: [] };

// Average of every window of n solves, one pass with a sorted sliding window. prev = the same series
// for an earlier, shorter version of the list: then only the new solves are worked out, so a 10 000-solve
// session still updates instantly. out[i] = average of the n solves ending at i.
function rollingAvgs(eff, n, trimmed = true, prev = []) {
  const from = prev.length, out = prev.concat(new Array(eff.length - from).fill(null));
  if (eff.length < n) return out;
  const cut = trimmed ? Math.max(1, Math.ceil(n * 0.05)) : 0;
  const win = [];
  const at = (v) => { let lo = 0, hi = win.length; while (lo < hi) { const m = (lo + hi) >> 1; if (win[m] < v) lo = m + 1; else hi = m; } return lo; };
  for (let i = Math.max(0, from - n); i < eff.length; i++) {
    win.splice(at(eff[i]), 0, eff[i]);
    if (win.length > n) win.splice(at(eff[i - n]), 1);
    if (win.length < n || i < from) continue;
    if (win[n - 1 - cut] === Infinity) { out[i] = Infinity; continue; } // more DNFs than are trimmed
    let s = 0;
    for (let k = cut; k < n - cut; k++) s += win[k];
    out[i] = s / (n - 2 * cut);
  }
  return out;
}

// The next time that would make the newest average of n a new best: 'any', null (can't be done), or ms.
export function targetFor(eff, n, mean, best) {
  if (n === 1 || eff.length < n - 1 || best == null || best === Infinity) return null;
  const cut = mean ? 0 : Math.max(1, Math.ceil(n * 0.05)), w = eff.slice(eff.length - n + 1).sort((a, b) => a - b);
  let s = 0; for (let k = cut; k < n - 1 - cut; k++) s += w[k];
  const x = best * (n - 2 * cut) - s;
  if (!(x > 0) || (cut && x <= w[cut - 1] + 1e-6)) return null;
  return cut && x > w[n - 1 - cut] + 1e-6 ? 'any' : x;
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

let rollKey = '';
function computeRolling(solves) {
  const eff = solves.map(effMs), old = rolling.eff;
  const grew = rollKey === store.current && old.length <= eff.length && old.every((v, i) => v === eff[i]);
  const next = new Map();
  for (const r of STAT_ROWS) {
    if (r.n === 1 || (r.n > 12 && eff.length < r.n)) continue;
    const k = `${r.n}|${r.mean ? 1 : 0}`;
    next.set(k, rollingAvgs(eff, r.n, !r.mean, grew ? rollCache.get(k) : []));
  }
  rollCache.clear();
  for (const [k, v] of next) rollCache.set(k, v);
  rollKey = store.current;
  rolling = { eff, ao5: rollCache.get('5|0'), ao12: rollCache.get('12|0') };
}

function bestWindow(eff, n, mean) {
  if (eff.length < n) return null;
  const s = series(n, mean);
  let best = { v: Infinity, end: n };
  for (let i = n - 1; i < s.length; i++) if (s[i] < best.v) best = { v: s[i], end: i + 1 };
  return best;
}

const fmtStat = (v) => (v == null ? '-' : v === Infinity ? 'DNF' : fmtClock(v, opts.digits ? 3 : 2));

function fmtSum(ms) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}.${p(Math.floor(ms / 10) % 100)}` : fmtClock(ms);
}

function renderStats() {
  const solves = session().solves;
  computeRolling(solves);
  const { eff } = rolling;
  const rows = STAT_ROWS.filter((r) => r.n <= 12 || eff.length >= r.n);
  els.stats.querySelector('tbody').innerHTML = rows.map((r) => {
    const cur = eff.length >= r.n ? series(r.n, r.mean).at(-1) : null;
    const best = bestWindow(eff, r.n, r.mean), aim = targetFor(eff, r.n, r.mean, best?.v);
    const cell = (v, end) => (v == null ? '<td>-</td>' : `<td><button class="link-cell" data-n="${r.n}" data-end="${end}" data-mean="${r.mean ? 1 : ''}">${fmtStat(v)}</button></td>`);
    const target = r.n === 1 || best == null ? '-' : aim === 'any' ? 'any' : aim == null ? 'N/A' : fmtStat(Math.max(0, aim - 1));
    return `<tr><th>${r.label}</th>${cell(cur, eff.length)}${cell(best?.v ?? null, best?.end)}<td class="aim${aim == null ? ' na' : ''}">${target}</td></tr>`;
  }).join('');
  const ok = eff.filter((t) => t !== Infinity), sum = ok.reduce((a, b) => a + b, 0);
  els.summary.innerHTML = `<span>solve: ${ok.length}/${eff.length}</span><span>mean: ${ok.length ? fmtClock(sum / ok.length) : '-'}</span><span>sum: ${ok.length ? fmtSum(sum) : '-'}</span>`;
  // under the timer: ao5 and ao12 (click for the times), and any new personal best
  const a5 = eff.length >= 5 ? rolling.ao5.at(-1) : null, a12 = eff.length >= 12 ? rolling.ao12.at(-1) : null;
  const pb = [];
  const isPB = (arr, v, min) => eff.length > min && v != null && v !== Infinity && arr.slice(0, -1).every((x) => x == null || v < x);
  if (isPB(eff, eff.at(-1), 1)) pb.push('single');
  if (isPB(rolling.ao5, a5, 5)) pb.push('ao5');
  if (isPB(rolling.ao12, a12, 12)) pb.push('ao12');
  const tape = tapeOn(), a100 = tape && eff.length >= 100 ? series(100).at(-1) : null;
  const link = (n, v) => (tape ? (v == null ? '' : `<button class="avg-link" data-n="${n}"><b>${fmtStat(v)}</b>ao${n}</button>`) : `<button class="avg-link" data-n="${n}">ao${n}: ${v == null ? '-' : fmtStat(v)}</button>`);
  els.last.innerHTML = eff.length ? link(5, a5) + link(12, a12) + (tape ? link(100, a100) : '') + (pb.length ? `<span class="pb">new best ${pb.join(' · ')}</span>` : '') : '';
  if (els.graph?.open) drawGraph();
  updateTools('solves');
}

// ------------------------------------------------------------------ trend graph

function drawGraph() { $('#graphBox').innerHTML = graphSvg(rolling, { W: 640, H: 260 }); }

// ------------------------------------------------------------------ times list

// "<10", ">12.5", "dnf", "+2", otherwise text in the comment or scramble
function finder(q) {
  q = q.trim().toLowerCase(); if (!q) return null;
  const m = q.match(/^([<>])=?\s*([\d:.]+)$/), t = m && parseTyped(/^\d+$/.test(m[2]) ? `${m[2]}.0` : m[2]);
  if (t) return (s) => (m[1] === '<' ? effMs(s) < t.ms : effMs(s) > t.ms && s.pen !== 'dnf');
  if (q === 'dnf') return (s) => s.pen === 'dnf';
  if (q === '+2') return (s) => s.pen === 2;
  return (s) => (s.comment || '').toLowerCase().includes(q) || (s.scr || '').toLowerCase().includes(q) || fmtSolve(s).startsWith(q);
}

const CAM = '<svg class="cam" viewBox="0 0 16 12" aria-label="read by Camera Cube"><path d="M2 2h2.6L6 .5h4L11.4 2H14a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 14 11H2A1.5 1.5 0 0 1 .5 9.5v-6A1.5 1.5 0 0 1 2 2Zm6 1.5a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z"/></svg>';
function renderSolves() {
  const solves = session().solves;
  const digits = opts.digits ? 3 : 2, want = els.find.hidden ? null : finder(els.find.value);
  const fmt = (s) => (s.pen === 'dnf' ? 'DNF' : fmtClock(effMs(s), digits) + (s.pen === 2 ? '+' : ''));
  const rows = [];
  let left = 0;
  for (let i = solves.length - 1; i >= 0; i--) {
    const s = solves[i];
    if (want && !want(s)) continue;
    if (rows.length >= listLimit) { left++; continue; }
    const tip = [s.comment, s.bt ? 'recorded from the cube' : '', s.camera ? 'read by Camera Cube' : ''].filter(Boolean).join(' · ');
    rows.push(`<div class="cs-row cs-cols${s.pen === 'dnf' ? ' dnf' : ''}" data-i="${i}">
      <button class="n" data-act="solve" tabindex="-1">${i + 1}</button>
      <button class="t" data-act="solve"${tip ? ` title="${esc(tip)}"` : ''}>${fmt(s)}${s.comment ? '<i class="cm"></i>' : ''}${s.camera ? CAM : ''}</button>
      <button class="a" data-act="avg" data-n="5" data-end="${i + 1}">${fmtStat(rolling.ao5[i])}</button>
      <button class="a" data-act="avg" data-n="12" data-end="${i + 1}">${fmtStat(rolling.ao12[i])}</button>
    </div>`);
  }
  if (left) rows.push(`<button class="more-btn" data-act="more">Show ${Math.min(left, 1000)} more of ${left + listLimit}</button>`);
  els.solves.innerHTML = rows.join('') || `<div class="empty">${want ? 'Nothing found.' : `No times yet.${noTimes() ? '<button type="button" class="cs-link" data-act="bring">Bring your times from csTimer</button>' : ''}`}</div>`;
  const last = solves.at(-1);
  els.quick.hidden = !last || !opts.quick;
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
  smart.showSolve($('#sdCube'), s);
  $('#sdCamera').hidden = !s.camera; if (s.camera) { $('#sdCamText').textContent = s.camera.recon ? s.camera.recon.text || s.camera.recon.alg : (s.camera.live || []).map((x) => x.m).join(' '); $('#sdCamGo').href = `camera.html#replay=${encodeURIComponent(s.id)}`; }
  d.showModal();
}

function removeSolve(id) {
  const sid = store.current;
  const gone = deleteSolve(sid, id);
  if (gone) toast('Solve deleted', { label: 'Undo', run: () => restoreSolve(sid, gone.solve, gone.index) });
}

let avgShown = null; // [n, end, mean] of the average on screen: a solve opened from it can change it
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
  import('./avg.js').then((m) => m.paintAverage($('#avgRows'), { win, eff, cut: trimmed, first: end - n + 1, text: fmtSolve, open: (i) => openSolveDialog(end - n + i) })).catch((e) => console.error(e));
  $('#avgCopy').onclick = () => copyText(text);
  // a video of these solves, when the cube recorded at least one of them
  $('#avgVideo').hidden = !win.some((s) => s.bt);
  $('#avgVideo').onclick = () => import('./smart/video-ui.js').then((m) => m.openVideo({ solves: win, event: session().event, mean: !!mean || (n > 1 && n < 5), list: solves, from: end - n + 1 })).catch((e) => console.error(e));
  avgShown = [n, end, mean]; if (!$('#avgDialog').open) $('#avgDialog').showModal();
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

function openOptions(tab = 'timer') {
  const list = $('#optList');
  $('#optTabs').innerHTML = TABS.map(([id, name]) => `<button type="button" role="tab" aria-selected="${id === tab}" data-tab="${id}">${name}</button>`).join('');
  $('#optTabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => openOptions(b.dataset.tab)));
  $('#optKeys').hidden = tab !== 'timer';
  list.innerHTML = OPTS.filter((o) => o.tab === tab).map((o) => `
    <label class="sd-row">
      <span><b>${o.label}</b>${o.note ? `<small>${o.note}</small>` : ''}</span>
      ${o.type === 'bool'
        ? `<input type="checkbox" class="switch" data-opt="${o.id}" ${opts[o.id] ? 'checked' : ''}/>`
        : `<select class="select sm" data-opt="${o.id}">${o.choices.map(([v, l]) => `<option value="${v}" ${String(opts[o.id]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
    </label>`).join('')
    + (tab === 'look' ? '<div class="sd-row"><span><b>Light or dark, archived tools</b></span><button type="button" class="btn sm" id="optSite">Site settings</button></div>' : '')
    + (tab === 'scr' ? `<label class="sd-field own"><span class="lbl">Your own scrambles, one per line (used first${own.length ? `; ${own.length} left` : ''})</span><textarea class="text-input" id="ownScr" rows="4" spellcheck="false">${esc(own.join('\n'))}</textarea></label><div class="btn-row"><button type="button" class="btn sm" id="ownGo">Use these</button></div>` : '')
    + (tab === 'cube' ? '<div class="sd-row"><span><b>Connect</b><small>GAN cubes with the newest protocol (i4, 16 ui), in Chrome or Edge, or in Opera with the cube helper. Or try the virtual cube.</small></span><button type="button" class="btn sm" id="optCube">Bluetooth cube</button></div>' : '');
  list.querySelectorAll('[data-opt]').forEach((el) => el.addEventListener('change', () => {
    const o = OPTS.find((x) => x.id === el.dataset.opt);
    opts[o.id] = o.type === 'bool' ? el.checked : typeof o.def === 'number' ? Number(el.value) : el.value;
    saveOpts();
    applyOpts();
    if (o.id === 'input') { setStackmat(); openOptions('timer'); $('[data-opt="input"]').focus(); }
    if (o.id === 'cross' && subNow()) nextScramble();
  }));
  if (tab === 'timer' && opts.input === 'stackmat') {
    list.querySelector('[data-opt="input"]').closest('.sd-row').insertAdjacentHTML('afterend', `<label class="sd-row"><span><b>Input the Stackmat is on</b><small id="matNow" role="status">${esc(matText)}</small></span><select class="select sm" id="optMic"></select></label>`); fillMics(); $('#optMic').addEventListener('change', (e) => { opts.mic = e.target.value; saveOpts(); setStackmat(); }); }
  list.querySelector('#optSite')?.addEventListener('click', () => { $('#optDialog').close(); openSettings(); });
  list.querySelector('#optCube')?.addEventListener('click', () => { $('#optDialog').close(); smart.openConnect(); });
  list.querySelector('#ownGo')?.addEventListener('click', () => {
    own = $('#ownScr').value.split('\n').map((x) => x.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
    $('#optDialog').close();
    if (own.length) nextScramble();
  });
  if (!$('#optDialog').open) $('#optDialog').showModal();
}

function applyOpts() {
  const typing = opts.input === 'typing';
  els.typeForm.hidden = !typing;
  els.time.parentElement.hidden = typing;
  if (typing) setTimeout(() => els.typeInput.focus(), 0);
  els.cst.dataset.size = opts.size;
  document.body.classList.toggle('cube-hidden', !opts.showCube);
  const tape = opts.layout === 'tape', was = tapeOn(); document.documentElement.classList.toggle('tape', tape);
  // which session it is stays in sight: in the tape layout the picker is in the bar, not in the times panel
  const ses = $('.side-ses'); if (tape !== ($('#tpBar').contains(ses))) (tape ? $('#tpBar') : $('#sidePanel')).prepend(ses);
  for (const [k, btn] of [['scr', '#tgScr'], ['list', '#tgList'], ['tools', '#tgTools']]) {
    els.cst.classList.toggle(`no-${k}`, !panels()[k]);
    for (const b of [$(btn), $(`#tpBar [data-tp="${k}"]`)]) b?.setAttribute('aria-pressed', !!panels()[k] && !covered(k));
  }
  if (tape && !was) showTape();
  renderStats();
  renderSolves();
  els.time._t = null;
  if (tState === 'idle' || tState === 'stopped') showLast();
  smart.refresh();
  updateTools('opts');
}

// ------------------------------------------------------------------ sessions

function renderSessions() {
  els.session.innerHTML = sessionList().map((s) => `<option value="${s.id}">${esc(s.name)} (${s.solves.length})</option>`).join('')
    + '<hr><option value="+new">New session…</option><option value="+del">Delete this session…</option><option value="+all">All sessions…</option>';
  els.session.value = store.current;
  renderTypes();
  if ($('#manageDialog').open) renderManager();
}

// a free name for a new session: "3×3", then "3×3 2", "3×3 3" …
function freeName(ev) {
  const base = eventById(ev).name, used = new Set(sessionList().map((s) => s.name)); let name = base;
  for (let n = 2; used.has(name); n++) name = `${base} ${n}`;
  return name;
}
function openManager(focusNew) {
  const ev = sessionEvent().id;
  $('#sesNewEvent').innerHTML = EVENTS.map((e) => `<option value="${e.id}">${e.name}</option>`).join('');
  $('#sesNewEvent').value = ev; $('#sesNewName').value = ''; $('#sesNewName').placeholder = freeName(ev);
  $('#manageDialog').showModal();
  renderManager();
  $('#sesRows .on')?.scrollIntoView({ block: 'nearest' });
  if (focusNew) $('#sesNewName').focus(); else $('#manageDialog .icon-btn').focus();
}
function renderManager() {
  $('#sesRows').innerHTML = sessionList().map((s) => `<div class="ses-row${s.id === store.current ? ' on' : ''}" data-id="${esc(s.id)}"><input class="text-input" maxlength="60" value="${esc(s.name)}" aria-label="Name" title="Type to rename" /><span class="ses-what">${esc(s.sub ? `${eventById(s.event).name} ${setById(s.sub)?.name || s.sub}` : eventById(s.event).name)} · ${s.solves.length} ${s.solves.length === 1 ? 'time' : 'times'}</span>${s.id === store.current ? '<span class="ses-now">open now</span>' : '<button type="button" class="btn ghost sm" data-go>Open</button>'}<button type="button" class="btn ghost sm danger" data-del aria-label="Delete ${esc(s.name)}">Delete</button></div>`).join('');
}
function newSession(name, ev) {
  switchSession(createSession(name || freeName(ev), ev));
  toast(`New session “${session().name}”`);
}
// Always asks, and can be undone for a few seconds.
function removeSession(id) {
  const s = store.sessions[id], n = s.solves.length;
  if (!confirm(`Delete the session “${s.name}”${n ? ` and its ${n} ${n === 1 ? 'time' : 'times'}` : ''}?`)) return;
  const order = [...store.order], cur = store.current;
  deleteSession(id);
  switchSession(store.current);
  toast(`Deleted “${s.name}”`, { label: 'Undo', run: () => {
    const only = order.length === 1 && store.order.length === 1 && !session(store.order[0]).solves.length ? store.order[0] : null; // the empty one that replaced it
    const added = store.order.filter((x) => !order.includes(x) && x !== only);
    if (only && only !== id) delete store.sessions[only];
    store.sessions[id] = s;
    store.order = [...order.filter((x) => store.sessions[x]), ...added];
    switchSession(cur === id ? id : store.current);
  } });
}

// csTimer's two lists: what kind of scramble, then which one
const CATS = [['wca', 'WCA'], ['333', '3x3x3 CFOP'], ['333bf', '3x3x3 BLD'], ['daily', 'Daily scramble']];
function renderTypes() {
  const sub = subNow(), daily = sub === 'daily', cat = daily ? 'daily' : sub ? setById(sub).event : 'wca';
  els.cat.innerHTML = CATS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
  els.cat.value = cat;
  els.event.innerHTML = (cat === 'wca' ? EVENTS : daily ? DAILY.map(eventById) : SETS.filter((x) => x.event === cat)).map((e) => `<option value="${e.id}">${e.name}</option>`).join('');
  els.event.value = (!daily && sub) || sessionEvent().id;
  const b = $('#btnDaily'); b.textContent = daily ? 'back to practice' : 'daily'; b.title = daily ? 'Back to the session you came from' : 'Today’s scramble: the same for everyone, one go a day';
}

function switchSession(id) {
  cancelTimer();
  listLimit = 500;
  store.current = id;
  save();
  renderSessions();
  renderStats();
  renderSolves();
  showLast();
  loadScramble();
  document.dispatchEvent(new CustomEvent('session-changed'));
}

// Picking an event: an empty session just changes event; otherwise go to (or make) a session for it.
function pickEvent(ev, sub = '') {
  const cur = session(), named = (e, x) => (x ? `${eventById(e).name} ${x === 'daily' ? x : setById(x).name}` : eventById(e).name), name = named(ev, sub);
  const there = store.order.find((id) => store.sessions[id].event === ev && (store.sessions[id].sub || '') === sub);
  if (sub === 'daily' || cur.sub === 'daily') return switchSession(there || createSession(name, ev, sub)); // a daily session never turns into another kind, even when empty
  if (!cur.solves.length) {
    const own = cur.name !== named(cur.event, cur.sub) && !EVENTS.some((e) => e.name === cur.name);
    setSessionEvent(store.current, ev, sub);
    if (!own) renameSession(store.current, name);
    return switchSession(store.current);
  }
  switchSession(there || createSession(name, ev, sub));
}

// ------------------------------------------------------------------ init

export function initTimer() {
  els = {
    time: $('#timeDisplay'),
    hint: $('#timerHint'),
    last: $('#lastAvg'),
    scramble: $('#scrambleText'),
    cst: $('#cst'),
    cat: $('#scrCat'),
    diff: $('#timeDiff'),
    find: $('#findBox'),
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
  els.summary.addEventListener('click', () => { drawGraph(); els.graph.showModal(); });

  els.event.addEventListener('change', () => { const v = els.event.value; if (els.cat.value === 'daily') { pickEvent(v, 'daily'); els.event.blur(); return; } const set = els.cat.value !== 'wca' && setById(v); pickEvent(set ? set.event : v, set ? v : ''); els.event.blur(); });
  els.cat.addEventListener('change', () => { const c = els.cat.value; if (c === 'wca') pickEvent(sessionEvent().id); else if (c === 'daily') pickEvent(DAILY.includes(sessionEvent().id) ? sessionEvent().id : '333', 'daily'); else pickEvent(c, SETS.find((x) => x.event === c).id); els.cat.blur(); });
  els.session.addEventListener('change', () => {
    const v = els.session.value; els.session.blur();
    if (v[0] !== '+') { switchSession(v); return; }
    els.session.value = store.current;
    if (v === '+del') removeSession(store.current); else openManager(v === '+new');
  });

  // the button block
  for (const [id, k] of [['#tgScr', 'scr'], ['#tgList', 'list'], ['#tgTools', 'tools']]) {
    $(id).addEventListener('click', (e) => { togglePanel(k); e.currentTarget.blur(); });
  }
  $('#btnCube').addEventListener('click', (e) => { e.currentTarget.blur(); smart.openConnect(); });
  $('#tpBar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tp]'); if (!b) return; b.blur(); const k = b.dataset.tp;
    if (k === 'cube') smart.openConnect(); else if (k === 'options') openOptions(); else if (k === 'files') $('#btnSessionMenu').click(); else { togglePanel(k); if (panels()[k]) $(k === 'list' ? '#sidePanel' : '#toolDock').scrollIntoView({ block: 'nearest' }); }
  });
  const menu = (on) => { document.body.classList.toggle('menu-open', on); $('#btnMenu').setAttribute('aria-expanded', on); };
  $('#btnMenu').addEventListener('click', (e) => { e.currentTarget.blur(); if (PHONE.matches) openMore(); else menu(!document.body.classList.contains('menu-open')); });
  PHONE.addEventListener('change', () => { menu(false); applyOpts(); });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.topbar, #btnMenu')) menu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu(false); });
  const dot = () => { $('#menuDot').hidden = !document.querySelector('.topbar .nav-badge.todo, .topbar #navNews'); };
  dot();
  document.addEventListener('sprint-changed', dot); document.addEventListener('news-seen', dot);
  new ResizeObserver(() => els.cst.style.setProperty('--scrh', `${$('#scrPanel').offsetHeight}px`)).observe($('#scrPanel'));
  // the headings stay over their columns however wide this browser's scrollbar is
  new ResizeObserver(() => { $('.cs-list-head').style.paddingRight = `${els.solves.offsetWidth - els.solves.clientWidth - 2}px`; }).observe(els.solves);

  $('#btnNewScramble').addEventListener('click', nextScramble);
  $('#btnPrevScramble').addEventListener('click', prevScramble);
  $('#btnDaily').addEventListener('click', (e) => { e.currentTarget.blur(); toggleDaily(); });
  els.scramble.addEventListener('click', () => {
    const d = dailyDone(); if (d) { copyText(dailyText(d), 'Result copied'); return; }
    if (currentScramble && !getSelection().toString()) copyText(currentScramble, 'Scramble copied');
  });
  $('#btnTimerSettings').addEventListener('click', () => openOptions());
  $('#btnScrOpts').addEventListener('click', () => openOptions('scr'));
  $('#btnFind').addEventListener('click', () => { els.find.hidden = !els.find.hidden; if (!els.find.hidden) { els.find.focus(); els.find.select(); } renderSolves(); });
  els.find.addEventListener('input', renderSolves);
  els.find.addEventListener('keydown', (e) => { if (e.key === 'Escape') { els.find.hidden = true; renderSolves(); } });
  els.last.addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b) openAvgDialog(Number(b.dataset.n), session().solves.length); });
  // buttons inside the timer area are buttons, not the spacebar
  for (const t of ['pointerdown', 'pointerup']) for (const el of [els.last, els.quick, $('#also'), $('#cubeStage'), $('#solveStrip'), $('#tapCancel')]) el.addEventListener(t, (e) => { if ((tState !== 'running' && e.target.closest('button, a, canvas, .solve-strip')) || (smart.byHand && e.target.closest('canvas'))) e.stopPropagation(); });

  $('#tapCancel').addEventListener('click', cancelTimer);
  if (touch) document.addEventListener('pointerdown', () => awakeFor('timer', 180e3), { passive: true });

  // times list + stats table
  els.solves.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'more') { listLimit += 1000; return renderSolves(); }
    if (b.dataset.act === 'bring') { $('#sessionDialog').showModal(); return; }
    const i = Number(b.closest('.cs-row').dataset.i);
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
    if (s) copyText(`${fmtSolve(s)}   ${s.scr}`);
  });
  $('#sdDelete').addEventListener('click', () => { sd.close(); removeSolve(openSolveId); });
  $('#sdRecon').addEventListener('click', async () => {
    sd.close();
    const sid = store.current, id = openSolveId;
    (await reconReady()).openSolve(sid, id);
  });
  sd.addEventListener('click', (e) => { if (e.target === sd) sd.close(); });
  for (const id of ['#avgDialog', '#optDialog', '#sessionDialog', '#manageDialog', '#graphDialog']) {
    const d = $(id);
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  }

  // session dialog
  $('#btnSessionMenu').addEventListener('click', () => {
    $('#importText').hidden = true;
    $('#importPasteRow').hidden = true;
    $('#sessionDialog').showModal();
  });
  const devices = () => { $('#btnSessionMenu').click(); $('#syncHead').scrollIntoView({ block: 'start' }); };
  document.addEventListener('open-devices', devices);
  if (location.hash === '#devices') { window.history.replaceState(null, '', location.pathname); setTimeout(devices, 0); }
  // all sessions: new, rename, open, delete
  $('#btnSessions').addEventListener('click', () => openManager(false));
  $('#sesFromExport').addEventListener('click', () => { $('#sessionDialog').close(); openManager(false); });
  const create = () => { const name = $('#sesNewName').value.trim(), ev = $('#sesNewEvent').value; $('#manageDialog').close(); newSession(name, ev); };
  $('#sesNew').addEventListener('click', create);
  $('#sesNewEvent').addEventListener('change', (e) => { $('#sesNewName').placeholder = freeName(e.target.value); });
  $('#manageDialog').addEventListener('keydown', (e) => { // Enter would press the form's first button, which closes the window
    if (e.key !== 'Enter' || !e.target.matches('input')) return;
    e.preventDefault(); if (e.target.id === 'sesNewName') create(); else e.target.blur();
  });
  $('#sesRows').addEventListener('change', (e) => { const id = e.target.closest('.ses-row').dataset.id; renameSession(id, e.target.value.trim() || eventById(store.sessions[id].event).name); });
  $('#sesRows').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.closest('.ses-row').dataset.id;
    if ('go' in b.dataset) { $('#manageDialog').close(); switchSession(id); } else removeSession(id);
  });
  const clearTimes = () => {
    const s = session();
    if (!s.solves.length || !confirm(`Delete all ${s.solves.length} times in “${s.name}”?`)) return;
    const old = s.solves;
    s.solves = [];
    save();
    document.dispatchEvent(new CustomEvent('solves-changed'));
    toast('Times cleared', { label: 'Undo', run: () => { s.solves = old; save(); document.dispatchEvent(new CustomEvent('solves-changed')); } });
  };
  $('#sesX').addEventListener('click', clearTimes);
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
  const quiet = () => tState === 'idle' || tState === 'stopped';
  document.addEventListener('sync-may', (e) => { if (!quiet()) e.preventDefault(); });
  document.addEventListener('synced', () => { if (quiet() && (scrKey() !== currentScrambleEv || (subNow() === 'daily' && !!dailyDone() === !!currentScramble)) && !els.scramble.classList.contains('pending')) nextScramble(); }); // another event, or today's scramble done on another device
  new MutationObserver(async () => { if ($('#sessionDialog').open) (await import('./sync/panel.js')).mount($('#syncBody'), { restore: doImport, download }); }).observe($('#sessionDialog'), { attributeFilter: ['open'] });
  initCstimer({ imported: renderSessions, busy: () => tState !== 'idle' && tState !== 'stopped' });

  // typing mode
  els.typeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (dailyDone()) { toast('One go a day. The next scramble comes tomorrow.'); return; }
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
  // while it runs, a finger anywhere on the screen stops it (in the tape layout a click too: there the time is only a part of the page).
  // That tap is for the clock, not for what happens to be under it
  let tapped = -1e9; document.addEventListener('click', (e) => { if (e.isTrusted && performance.now() - tapped < 600) { e.preventDefault(); e.stopPropagation(); } tapped = -1e9; }, true);
  document.addEventListener('pointerdown', (e) => { if (tState !== 'running' || (!tapeOn() && e.pointerType === 'mouse') || activeTab() !== 'timer' || e.button > 0 || zone.contains(e.target) || document.querySelector('dialog[open]')) return; e.preventDefault(); if (e.pointerType !== 'mouse') tapped = performance.now(); splitOrStop(); });
  zone.addEventListener('pointercancel', () => { if (tState === 'holding' || tState === 'ready') cancelTimer(); });

  document.addEventListener('solves-changed', () => {
    if (avgShown && $('#avgDialog').open) { if (session().solves.length >= avgShown[1]) openAvgDialog(...avgShown); else $('#avgDialog').close(); }
    renderStats();
    renderSolves();
    renderSessions();
    if (tState === 'idle' || tState === 'stopped') showLast();
    if (subNow() === 'daily' && !currentScramble && !dailyDone() && !els.scramble.classList.contains('pending')) nextScramble(); // today's time was deleted
  });
  document.addEventListener('sessions-changed', renderSessions);
  document.addEventListener('tab-changed', (e) => { if (e.detail !== 'timer') cancelTimer(); });

  initTools($('#toolDock'), { opts, saveOpts, scramble: () => currentScramble, event: sessionEvent, sub: subNow, rolling: () => rolling, solves: () => session().solves, openSolve: openSolveDialog });
  initSmart({ els, opts, timer: fromCube, event: () => sessionEvent().id, scramble: () => currentScramble, solves: () => session().solves, patch: (id, x) => updateSolve(store.current, id, x) });
  initTape({ opts, timer: fromCube, event: () => sessionEvent().id, solves: () => session().solves, open: openSolveDialog, connect: smart.openConnect, pause: (on) => smart.pause(on), ready: () => smart.ready });

  preload();
  renderSessions();
  applyOpts();
  setStackmat();
  loadScramble();
}
