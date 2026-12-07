// Timer tab: session chooser, scramble + 3D preview, the timer itself, stats, solve list.

import {
  EVENTS, eventById, store, save, session, addSolve, updateSolve, deleteSolve,
  fmtClock, fmtSolve, aoN, bestOf, meanOf, accuracy, uid, toast,
} from './state.js';
import { newScramble, preload } from './scramble.js';
import { createPlayer } from './vendor.js';
import { activeTab } from './main.js';
import { openSolve } from './recon.js';

const $ = (sel) => document.querySelector(sel);

let els = {};
const scrambleCache = new Map(); // eventId -> scramble string
let currentScramble = null;
let scrambleBusy = false;

export const getCurrentScramble = () =>
  store.current === '333' ? currentScramble : null;

// --- timer state machine ---
const HOLD_MS = 300;
let tState = 'idle'; // idle | holding | ready | running | stopped
let holdTimeout = null;
let t0 = 0;
let raf = null;

function setDisplay(text, cls) {
  els.time.textContent = text;
  els.time.className = 'timer-display' + (cls ? ' ' + cls : '');
}

function tick() {
  setDisplay(fmtClock(performance.now() - t0), 'running');
  raf = requestAnimationFrame(tick);
}

function armDown() {
  if (tState === 'running') return stopTimer();
  if (tState !== 'idle') return;
  tState = 'holding';
  setDisplay('0.00', 'holding');
  els.hint.textContent = 'hold…';
  holdTimeout = setTimeout(() => {
    if (tState === 'holding') {
      tState = 'ready';
      setDisplay('0.00', 'ready');
      els.hint.textContent = 'release to start';
    }
  }, HOLD_MS);
}

function armUp() {
  clearTimeout(holdTimeout);
  if (tState === 'ready') {
    tState = 'running';
    t0 = performance.now();
    document.body.classList.add('timing');
    els.hint.textContent = 'any key to stop';
    raf = requestAnimationFrame(tick);
  } else if (tState === 'holding') {
    tState = 'idle';
    setDisplay(lastDisplay(), '');
    els.hint.textContent = 'hold space to start';
  } else if (tState === 'stopped') {
    tState = 'idle';
    els.hint.textContent = 'hold space to start';
  }
}

function stopTimer() {
  cancelAnimationFrame(raf);
  const ms = Math.round(performance.now() - t0);
  tState = 'stopped';
  document.body.classList.remove('timing');
  setDisplay(fmtClock(ms), '');
  addSolve({ id: uid(), ms, pen: 0, scr: currentScramble || '', ts: Date.now(), recon: '' });
  els.hint.textContent = 'nice! hold space for the next one';
  nextScramble();
}

function cancelTimer() {
  clearTimeout(holdTimeout);
  cancelAnimationFrame(raf);
  document.body.classList.remove('timing');
  if (tState === 'running' || tState === 'holding' || tState === 'ready') {
    tState = 'idle';
    setDisplay(lastDisplay(), '');
    els.hint.textContent = 'hold space to start';
  }
}

function lastDisplay() {
  const solves = session().solves;
  return solves.length ? fmtSolve(solves[solves.length - 1]) : '0.00';
}

const isTyping = (e) =>
  e.target.matches?.('input, textarea, select, [contenteditable]');

function onKeyDown(e) {
  if (activeTab() !== 'timer' || isTyping(e)) return;
  if (tState === 'running') { e.preventDefault(); return stopTimer(); }
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) armDown(); }
  else if (e.code === 'Escape') cancelTimer();
}

function onKeyUp(e) {
  if (activeTab() !== 'timer' || isTyping(e)) return;
  if (e.code === 'Space') { e.preventDefault(); armUp(); }
}

// --- scramble handling ---
async function loadScramble(force = false) {
  const ev = store.current;
  if (!force && scrambleCache.has(ev)) {
    applyScramble(scrambleCache.get(ev));
    return;
  }
  if (scrambleBusy) return;
  scrambleBusy = true;
  currentScramble = null;
  els.scramble.textContent = 'generating scramble…';
  els.scramble.classList.add('pending');
  try {
    const { alg, official } = await newScramble(ev);
    scrambleBusy = false;
    if (store.current !== ev) return loadScramble(); // session changed mid-flight
    scrambleCache.set(ev, alg);
    applyScramble(alg);
    if (!official) toast('Offline — using random-move scramble');
  } catch (err) {
    scrambleBusy = false;
    els.scramble.textContent = '⚠ ' + err.message;
  }
}

function applyScramble(alg) {
  currentScramble = alg;
  els.scramble.textContent = alg;
  els.scramble.classList.remove('pending');
  els.preview.setAttribute('alg', alg);
}

function nextScramble() {
  scrambleCache.delete(store.current);
  loadScramble(true);
}

// --- stats + solve list ---
function renderStats() {
  const solves = session().solves;
  const acc = accuracy(solves);
  const cells = {
    stSolves: String(solves.length),
    stAccuracy: acc == null ? '—' : acc + '%',
    stBest: bestOf(solves) ?? '—',
    stMean: meanOf(solves) ?? '—',
    stAo5: aoN(solves, 5) ?? '—',
    stAo12: aoN(solves, 12) ?? '—',
  };
  for (const [id, val] of Object.entries(cells)) $('#' + id).textContent = val;
}

function renderSolves() {
  const solves = session().solves;
  els.solves.innerHTML = '';
  const recent = solves.slice(-100).reverse();
  recent.forEach((s, idx) => {
    const n = solves.length - idx;
    const row = document.createElement('div');
    row.className = 'solve-row';
    row.innerHTML = `
      <span class="solve-n">${n}</span>
      <button class="solve-time" title="${s.scr.replaceAll('"', '&quot;')}">${fmtSolve(s)}${s.camera ? `<span class="cam-mark" title="Camera Cube solve${s.camera.endSolved === false && !s.camera.corrected ? ' — tracked cube not solved at the stop: review' : s.camera.corrected ? ' — corrected by you' : ''}">📷${s.camera.endSolved === false && !s.camera.corrected ? '⚠' : ''}</span>` : ''}</button>
      <span class="solve-actions">
        <button class="chip ${s.pen === 2 ? 'on' : ''}" data-a="p2">+2</button>
        <button class="chip ${s.pen === 'dnf' ? 'on' : ''}" data-a="dnf">DNF</button>
        <button class="chip danger" data-a="del" title="delete">✕</button>
      </span>`;
    row.querySelector('.solve-time').addEventListener('click', () => openSolve(store.current, s.id));
    row.querySelector('[data-a="p2"]').addEventListener('click', () =>
      updateSolve(store.current, s.id, { pen: s.pen === 2 ? 0 : 2 }));
    row.querySelector('[data-a="dnf"]').addEventListener('click', () =>
      updateSolve(store.current, s.id, { pen: s.pen === 'dnf' ? 0 : 'dnf' }));
    row.querySelector('[data-a="del"]').addEventListener('click', () =>
      deleteSolve(store.current, s.id));
    els.solves.appendChild(row);
  });
  if (!recent.length) els.solves.innerHTML = '<div class="empty">No solves yet — hold space to start.</div>';
}

function switchSession(ev) {
  cancelTimer();
  store.current = ev;
  save();
  els.preview.setAttribute('puzzle', eventById(ev).puzzle);
  setDisplay(lastDisplay(), '');
  renderStats();
  renderSolves();
  loadScramble();
  document.dispatchEvent(new CustomEvent('session-changed'));
}

export function initTimer() {
  els = {
    time: $('#timeDisplay'),
    hint: $('#timerHint'),
    scramble: $('#scrambleText'),
    // anchor=end shows the scrambled state; the controls step through the scramble
    preview: createPlayer($('#scramblePreview'), { background: 'none', 'experimental-setup-anchor': 'end' }),
    solves: $('#solvesList'),
    session: $('#sessionSelect'),
  };

  for (const ev of EVENTS) {
    const opt = document.createElement('option');
    opt.value = ev.id;
    opt.textContent = ev.name;
    els.session.appendChild(opt);
  }
  els.session.value = store.current;
  els.session.addEventListener('change', () => switchSession(els.session.value));

  $('#btnNewScramble').addEventListener('click', nextScramble);
  $('#btnCopyScramble').addEventListener('click', () => {
    if (currentScramble) {
      navigator.clipboard.writeText(currentScramble);
      toast('Scramble copied');
    }
  });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // touch / mouse on the big display area behaves like the spacebar
  const zone = $('#timerZone');
  zone.addEventListener('pointerdown', (e) => {
    if (activeTab() !== 'timer') return;
    e.preventDefault();
    tState === 'running' ? stopTimer() : armDown();
  });
  zone.addEventListener('pointerup', (e) => { e.preventDefault(); armUp(); });
  zone.addEventListener('pointerleave', () => { if (tState === 'holding' || tState === 'ready') cancelTimer(); });

  document.addEventListener('solves-changed', () => {
    renderStats();
    renderSolves();
    if (tState === 'idle' || tState === 'stopped') setDisplay(lastDisplay(), '');
  });
  document.addEventListener('tab-changed', (e) => { if (e.detail !== 'timer') cancelTimer(); });

  preload();
  els.preview.setAttribute('puzzle', eventById(store.current).puzzle);
  setDisplay(lastDisplay(), '');
  renderStats();
  renderSolves();
  loadScramble();
}
