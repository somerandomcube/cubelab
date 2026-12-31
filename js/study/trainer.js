// Built-in 1L3T trainer (replaces the embedded copy of mihlefeld's trainer).
// Shows the setup of a selected case as the scramble, times the solve with the spacebar,
// then reveals the case with its algs. Random mode picks from the selection, avoiding the
// last case; Recap goes through every selected case once in a shuffled order; Weak first
// favours cases you have never timed and the ones with the slowest recent mean.
// Times per case are kept in this browser (cubelab.l3t.times.v1).

import { say, awake, awakeFor } from '../phone.js';

const $ = (id) => document.getElementById(id);
const TIMES_KEY = 'cubelab.l3t.times.v1';
const HOLD_MS = 300;

let api = null;
let mode = 'train';
let queue = [];
let current = null, last = null;
let state = 'idle'; // idle | holding | ready | running | done
let t0 = 0, raf = 0, holdT = 0;
let wired = false;
const session = []; // { id, ms } this visit, newest last

function loadTimes() { try { return JSON.parse(localStorage.getItem(TIMES_KEY) || '{}'); } catch { return {}; } }
function saveTimes(t) { try { localStorage.setItem(TIMES_KEY, JSON.stringify(t)); } catch { /* ignore */ } }

const fmt = (ms) => {
  const cs = Math.floor(ms / 10), s = Math.floor(cs / 100), m = Math.floor(s / 60);
  return (m ? `${m}:${String(s % 60).padStart(2, '0')}` : String(s)) + '.' + String(cs % 100).padStart(2, '0');
};

function pool() { return [...api.selected()].filter((id) => api.cases()[id]); }

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function pick() {
  const ids = pool();
  if (!ids.length) return null;
  if (mode === 'recap') {
    if (!queue.length) {
      if (current != null && session.length) { // a full round is done
        toastRound();
      }
      queue = shuffle(ids.slice());
    }
    return queue.shift();
  }
  if (ids.length === 1) return ids[0];
  if (mode === 'weak') {
    const times = loadTimes();
    const means = ids.map((id) => recentMean(times[id]));
    const known = means.filter((m) => m != null);
    const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
    // weight: unseen cases count as twice the average; then (mean / average)^2
    const w = ids.map((id, i) => (id === current ? 0 : ((means[i] ?? 2 * avg) / avg) ** 2));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < ids.length; i++) { r -= w[i]; if (r <= 0) return ids[i]; }
    return ids.at(-1);
  }
  let id;
  do { id = ids[Math.floor(Math.random() * ids.length)]; } while (id === current);
  return id;
}

const recentMean = (t) => (t && t.length ? t.slice(-5).reduce((a, b) => a + b, 0) / Math.min(5, t.length) : null);

function toastRound() {
  $('trStatus').textContent = 'Recap round done: every selected case once. Starting a new round.';
}

function next() {
  last = current;
  current = pick();
  renderScramble();
  renderSide();
}

function renderScramble() {
  const c = current != null && api.cases()[current];
  $('trScramble').textContent = c ? c.s : 'Select cases on the 1L3T tab first (Train buttons or Select group).';
  $('trScramble').classList.toggle('pending', !c);
  $('trTime').textContent = '0.00';
  $('trTime').className = 'tr-time';
  $('trHint').textContent = c ? say('hold space, release to start · A shows the alg', 'hold here, let go to start') : '';
  if (mode === 'recap') {
    const total = pool().length;
    $('trProgress').textContent = c ? `${total - queue.length} / ${total} this round` : '';
  } else $('trProgress').textContent = c ? `${pool().length} cases selected` : '';
}

function renderSide() {
  const times = loadTimes();
  const prev = last != null && api.cases()[last];
  const box = $('trLast');
  if (!prev) {
    box.innerHTML = '<p class="hint">Your last case, its diagram and algs show here after each solve.</p>';
  } else {
    const t = times[last] || [];
    const avg = t.length ? fmt(t.slice(-12).reduce((a, b) => a + b, 0) / Math.min(12, t.length)) : '–';
    box.innerHTML = `
      <div class="tr-last-head"><b>${prev.name}</b><span class="hint">${prev.group}</span>
        <span class="tr-last-time">${session.length ? fmt(session.at(-1).ms) : ''}</span></div>
      <div class="tr-last-body">
        <div class="diagram">${api.diagramImg(last)}</div>
        <div class="alg-panel-text"><ol class="algs">${api.algItems(last)}</ol>
          <p class="hint">${t.length} solves · mean of last ${Math.min(12, t.length)}: <b>${avg}</b> · best ${t.length ? fmt(Math.min(...t)) : '–'}</p>
          <button class="btn ghost sm" id="trAgain">Drill again next</button></div>
      </div>`;
    $('trAgain').onclick = () => { if (mode === 'recap') queue.unshift(last); if (mode !== 'recap') { current = last; last = null; renderScramble(); renderSide(); } else $('trStatus').textContent = `${prev.name} comes up next.`; };
  }
  $('trList').innerHTML = session.slice(-30).reverse().map((x, i) => {
    const c = api.cases()[x.id];
    return `<button class="tr-item" data-id="${x.id}"><span class="n">${session.length - i}</span><span>${c ? c.name : x.id}</span><b>${fmt(x.ms)}</b></button>`;
  }).join('') || '<div class="empty">No solves yet.</div>';
  const all = session.map((x) => x.ms);
  $('trMean').textContent = all.length ? `mean ${fmt(all.reduce((a, b) => a + b, 0) / all.length)}` : '';
  renderCaseStats(times);
}

// Every selected case, slowest recent mean first (never timed at the top).
function renderCaseStats(times) {
  const rows = pool().map((id) => {
    const t = times[id] || [];
    return { id, name: api.cases()[id].name, n: t.length, mean: recentMean(t), best: t.length ? Math.min(...t) : null };
  }).sort((a, b) => (b.mean ?? Infinity) - (a.mean ?? Infinity));
  $('trCases').innerHTML = rows.length
    ? `<table class="tr-table"><thead><tr><th>case</th><th>solves</th><th>last 5</th><th>best</th></tr></thead><tbody>${rows.map((r) =>
      `<tr data-id="${r.id}"><td><button class="link-cell">${r.name}</button></td><td>${r.n || '–'}</td><td>${r.mean == null ? '–' : fmt(r.mean)}</td><td>${r.best == null ? '–' : fmt(r.best)}</td></tr>`).join('')}</tbody></table>`
    : '<div class="empty">No cases selected.</div>';
}

function tick() { $('trTime').textContent = fmt(performance.now() - t0); raf = requestAnimationFrame(tick); }

function down() {
  if (current == null) return;
  if (state === 'running') return stop();
  if (state !== 'idle' && state !== 'done') return;
  state = 'holding';
  $('trTime').className = 'tr-time holding';
  holdT = setTimeout(() => { if (state === 'holding') { state = 'ready'; $('trTime').className = 'tr-time ready'; $('trTime').textContent = '0.00'; } }, HOLD_MS);
}

function up() {
  clearTimeout(holdT);
  if (state === 'ready') {
    state = 'running';
    t0 = performance.now();
    $('trTime').className = 'tr-time running';
    document.body.classList.add('tr-timing'); awake('l3t', true);
    $('trHint').textContent = say('any key stops', 'tap to stop');
    raf = requestAnimationFrame(tick);
  } else if (state === 'holding') { state = 'idle'; $('trTime').className = 'tr-time'; }
}

function stop() {
  cancelAnimationFrame(raf);
  const ms = Math.round(performance.now() - t0);
  state = 'done'; awake('l3t', false); awakeFor('l3t-next', 180000);
  document.body.classList.remove('tr-timing');
  $('trTime').textContent = fmt(ms);
  $('trTime').className = 'tr-time';
  const times = loadTimes();
  (times[current] ||= []).push(ms);
  if (times[current].length > 200) times[current].splice(0, times[current].length - 200);
  saveTimes(times);
  session.push({ id: current, ms });
  $('trStatus').textContent = '';
  next();
  $('trTime').textContent = fmt(ms);
}

const viewOpen = () => !$('view-trainer').hidden && $('algModal').hidden && $('videoModal').hidden;
const typing = (e) => e.target.closest?.('input, textarea, select');

function wire() {
  wired = true;
  window.addEventListener('keydown', (e) => {
    if (!viewOpen() || typing(e)) return;
    if (state === 'running') { e.preventDefault(); return stop(); }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) down(); return; }
    if (e.code === 'KeyA' && !e.repeat) {
      e.preventDefault();
      const id = e.shiftKey ? last : current;
      if (id != null) api.openAlgPanel(id, e.shiftKey ? 'case you just solved' : 'scramble on screen');
    } else if (e.code === 'ArrowRight' || e.code === 'KeyN') next();
    else if (e.code === 'Escape' && state !== 'idle') { clearTimeout(holdT); state = 'idle'; $('trTime').className = 'tr-time'; }
  });
  window.addEventListener('keyup', (e) => {
    if (!viewOpen() || typing(e)) return;
    if (e.code === 'Space') { e.preventDefault(); up(); }
  });
  const zone = $('trZone');
  zone.addEventListener('pointerdown', (e) => { if (e.button > 0) return; e.preventDefault(); state === 'running' ? stop() : down(); });
  zone.addEventListener('pointerup', (e) => { e.preventDefault(); up(); });
  $('trShowAlg').addEventListener('click', (e) => { e.currentTarget.blur(); if (current != null) api.openAlgPanel(current, 'scramble on screen'); });
  $('trSkip').addEventListener('click', (e) => { e.currentTarget.blur(); next(); });
  for (const r of document.querySelectorAll('input[name="trMode"]')) {
    r.addEventListener('change', () => { mode = r.value; queue = []; current = null; next(); r.blur(); });
  }
  $('trCases').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (tr) api.openAlgPanel(Number(tr.dataset.id), 'your stats');
  });
  $('trList').addEventListener('click', (e) => {
    const b = e.target.closest('.tr-item');
    if (b) api.openAlgPanel(Number(b.dataset.id), 'from your list');
  });
  $('trResetStats').addEventListener('click', () => {
    if (!confirm('Forget all saved trainer times?')) return;
    saveTimes({});
    renderSide();
  });
  document.addEventListener('l3t-selection', () => {
    queue = [];
    if (current == null || !api.selected().has(current)) next(); else renderScramble();
  });
}

export function show(m, a) {
  api = a;
  if (!wired) wire();
  if (m === 'train' || m === 'recap' || m === 'weak') {
    mode = m;
    for (const r of document.querySelectorAll('input[name="trMode"]')) r.checked = r.value === mode;
    queue = [];
    current = null;
  }
  if (current == null) next(); else { renderScramble(); renderSide(); }
}
