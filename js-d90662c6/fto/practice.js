// FTO split practice: one timer session per Bencisco split, each with
// scrambles that leave every earlier stage solved (js/fto/practice-gen.js,
// generated in a worker and prefetched so a new scramble is instant).

import { FTOViewer } from './viewer.js';
import { say, awake, awakeFor } from '../phone.js';
import { SPLITS, STAGE_ORDER, STAGE_LONG } from './practice-splits.js';
import { fmtClock, fmtSolve, aoN, bestOf, meanOf, effMs, uid, toast, copyText } from '../state.js';

const $ = (id) => document.getElementById(id);
const splitById = (id) => SPLITS.find((s) => s.id === id) || SPLITS[0];

// ------------------------------------------------------------------ storage
const KEY = 'cubelab.ftoPractice.v1';
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.sessions) return d;
  } catch { /* corrupted → fresh */ }
  return { current: 'fc', grip: false, sessions: {} };
}
const store = load();
if (!SPLITS.some((s) => s.id === store.current)) store.current = 'fc';
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* private mode */ }
};
const solvesOf = (id = store.current) => (store.sessions[id] ||= { solves: [] }).solves;

// ---------------------------------------------------------- scramble worker
const worker = new Worker(new URL('./practice-worker.js', import.meta.url), { type: 'module' });
let reqId = 0;
const pending = new Map();
worker.onmessage = ({ data }) => {
  const p = pending.get(data.id);
  if (!p) return;
  pending.delete(data.id);
  if (data.ok) p.resolve(data); else p.reject(new Error(data.error));
};
worker.onerror = (e) => {
  const err = new Error(e.message || 'scramble worker failed to start');
  for (const p of pending.values()) p.reject(err);
  pending.clear();
};
const request = (split) => new Promise((resolve, reject) => {
  const id = ++reqId;
  pending.set(id, { resolve, reject });
  worker.postMessage({ id, split });
});

// one scramble per split is always being made ahead of time
const nextUp = {};
function refill(split) {
  const q = request(split);
  nextUp[split] = q;
  q.catch(() => { if (nextUp[split] === q) nextUp[split] = null; });
}
function take(split) {
  const p = nextUp[split] || request(split);
  refill(split);
  return p;
}

// ----------------------------------------------------------------- elements
const els = {
  splitBar: $('splitBar'), flow: $('stageFlow'),
  scr: $('scrambleText'), scrMeta: $('scrMeta'), regrip: $('regripHint'),
  zone: $('timerZone'), zoneSplit: $('zoneSplit'), time: $('timeDisplay'), hint: $('timerHint'),
  solves: $('solvesList'), table: $('splitTable'), sum: $('sumLine'),
  chkGrip: $('chkGrip'), previewNote: $('previewNote'),
};

let viewer = null;
try {
  viewer = new FTOViewer($('ftoCanvas'), { labels: true });
} catch (e) {
  $('ftoCanvas').closest('.fto-preview-wrap').classList.add('hidden');
  els.previewNote.textContent = `3D preview unavailable (${e.message})`;
}

// ----------------------------------------------------------------- scramble
let current = null; // { alg, moves, state, grip, regrip }
let loadToken = 0;

async function loadScramble() {
  const split = store.current, token = ++loadToken;
  current = null;
  els.scr.textContent = 'generating scramble…';
  els.scr.classList.add('pending');
  els.scrMeta.textContent = '';
  els.regrip.classList.add('hidden');
  try {
    const s = await take(split);
    if (token !== loadToken) return; // split changed / skipped meanwhile
    current = s;
    els.scr.textContent = s.alg;
    els.scr.classList.remove('pending');
    els.scrMeta.textContent = `${s.moves} moves`;
    if (s.regrip) {
      els.regrip.innerHTML = `The solved part ends up on another side (an FTO has no fixed centres) — rotate <b class="mono">${s.regrip}</b> after scrambling to hold it in its usual spot, or just pick it up that way.`;
      els.regrip.classList.remove('hidden');
    }
    showPreview();
  } catch (e) {
    if (token !== loadToken) return;
    els.scr.textContent = `⚠ ${e.message} — press ↻ New to retry`;
  }
}

function showPreview() {
  if (!viewer || !current) return;
  viewer.setState(els.chkGrip.checked ? current.grip : current.state);
}

// -------------------------------------------------------------------- timer
const HOLD_MS = 300;
let tState = 'idle'; // idle | holding | ready | running | stopped
let holdTimeout = null, t0 = 0, raf = null;

function setDisplay(text, cls) {
  els.time.textContent = text;
  els.time.className = 'timer-display' + (cls ? ' ' + cls : '');
}
function tick() {
  setDisplay(fmtClock(performance.now() - t0), 'running');
  raf = requestAnimationFrame(tick);
}
const lastDisplay = () => {
  const s = solvesOf();
  return s.length ? fmtSolve(s[s.length - 1]) : '0.00';
};
const idleHint = () => say('hold space to start', 'hold here, let go to start');

function armDown() {
  if (tState === 'running') return stopTimer();
  if (tState !== 'idle' && tState !== 'stopped') return;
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
    document.body.classList.add('timing'); awake('fto', true);
    els.hint.textContent = `solving ${splitById(store.current).stages.join(' + ')} — ${say('any key', 'tap')} to stop`;
    raf = requestAnimationFrame(tick);
  } else if (tState === 'holding') {
    tState = 'idle';
    setDisplay(lastDisplay(), '');
    els.hint.textContent = idleHint();
  } else if (tState === 'stopped') {
    tState = 'idle';
  }
}
function stopTimer() {
  cancelAnimationFrame(raf);
  const ms = Math.round(performance.now() - t0);
  tState = 'stopped'; awake('fto', false); awakeFor('fto-next', 180000);
  document.body.classList.remove('timing');
  setDisplay(fmtClock(ms), '');
  solvesOf().push({ id: uid(), ms, pen: 0, scr: current ? current.alg : '', ts: Date.now() });
  save();
  els.hint.textContent = say('nice! hold space for the next one', 'nice! hold here for the next one');
  renderStats();
  loadScramble();
}
function cancelTimer() {
  clearTimeout(holdTimeout);
  cancelAnimationFrame(raf); awake('fto', false);
  document.body.classList.remove('timing');
  if (tState !== 'idle') {
    tState = 'idle';
    setDisplay(lastDisplay(), '');
    els.hint.textContent = idleHint();
  }
}

const isTyping = (e) => e.target.matches?.('input, textarea, select, [contenteditable]');
window.addEventListener('keydown', (e) => {
  if (isTyping(e)) return;
  if (tState === 'running') { e.preventDefault(); stopTimer(); return; }
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) armDown(); return; }
  if (e.code === 'Escape') { cancelTimer(); return; }
  if (/^[1-7]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && (tState === 'idle' || tState === 'stopped')) {
    switchSplit(SPLITS[Number(e.key) - 1].id);
  }
});
window.addEventListener('keyup', (e) => {
  if (isTyping(e)) return;
  if (e.code === 'Space') { e.preventDefault(); armUp(); }
});
els.zone.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  tState === 'running' ? stopTimer() : armDown();
});
els.zone.addEventListener('pointerup', (e) => { e.preventDefault(); armUp(); });
els.zone.addEventListener('pointerleave', () => { if (tState === 'holding' || tState === 'ready') cancelTimer(); });

// ------------------------------------------------------------------ render
function renderSplitBar() {
  els.splitBar.innerHTML = '';
  SPLITS.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'split-btn' + (s.sub ? ' sub' : '') + (s.id === store.current ? ' active' : '');
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(s.id === store.current));
    b.title = `${s.name} — key ${i + 1}`;
    b.innerHTML = `<span class="k">${i + 1}</span>${s.short}`;
    b.addEventListener('click', () => switchSplit(s.id));
    els.splitBar.appendChild(b);
  });
}

function renderFlow() {
  const s = splitById(store.current);
  const parts = STAGE_ORDER.map((st, k) => {
    const cls = k < s.pre ? 'done' : s.stages.includes(st) ? 'practice' : 'later';
    const icon = cls === 'done' ? '✓ ' : '';
    return `<span class="stage ${cls}" title="${STAGE_LONG[st]}">${icon}${st}</span>`;
  });
  const solved = STAGE_ORDER.slice(0, s.pre);
  const last = s.stages[s.stages.length - 1];
  const stopWhen = last === 'L3T' ? 'the puzzle is solved'
    : `${s.stages.join(' + ')} ${s.stages.length > 1 ? 'are' : 'is'} done`;
  const intro = solved.length
    ? `Scramble leaves <b>${solved.join(' + ')}</b> solved — you solve <b>${s.stages.join(' + ')}</b>.`
    : 'Full random-state scramble — you solve the <b>first centre</b>.';
  els.flow.innerHTML = `<div class="flow">${parts.join('<span class="arrow">›</span>')}</div>
    <div class="flow-text">${intro} Stop the timer when ${stopWhen}.</div>`;
  els.zoneSplit.textContent = `${s.short}${s.stages.length > 1 ? ` · ${s.stages.join(' + ')}` : ''}`;
}

function renderStats() {
  const solves = solvesOf();
  const s = splitById(store.current);
  const cells = {
    stSolves: String(solves.length),
    stBest: bestOf(solves) ?? '—',
    stMean: meanOf(solves) ?? '—',
    stAo5: aoN(solves, 5) ?? '—',
    stAo12: aoN(solves, 12) ?? '—',
    stAo100: aoN(solves, 100) ?? '—',
  };
  for (const [id, val] of Object.entries(cells)) $(id).textContent = val;
  $('statsSplit').textContent = `— ${s.name}`;
  $('solvesSplit').textContent = `— ${s.name}`;
  renderSolves();
  renderTable();
}

function renderSolves() {
  const solves = solvesOf();
  els.solves.innerHTML = '';
  const recent = solves.slice(-100).reverse();
  recent.forEach((s, idx) => {
    const n = solves.length - idx;
    const row = document.createElement('div');
    row.className = 'solve-row';
    row.innerHTML = `
      <span class="solve-n">${n}</span>
      <button class="solve-time"></button>
      <span class="solve-actions">
        <button class="chip ${s.pen === 2 ? 'on' : ''}" data-a="p2">+2</button>
        <button class="chip ${s.pen === 'dnf' ? 'on' : ''}" data-a="dnf">DNF</button>
        <button class="chip danger" data-a="del" title="delete">✕</button>
      </span>`;
    const t = row.querySelector('.solve-time');
    t.textContent = fmtSolve(s);
    t.title = s.scr || '(no scramble)';
    t.addEventListener('click', () => {
      if (!s.scr) return;
      copyText(s.scr, 'Scramble copied');
    });
    const patch = (p) => { Object.assign(s, p); save(); afterEdit(); };
    row.querySelector('[data-a="p2"]').addEventListener('click', () => patch({ pen: s.pen === 2 ? 0 : 2 }));
    row.querySelector('[data-a="dnf"]').addEventListener('click', () => patch({ pen: s.pen === 'dnf' ? 0 : 'dnf' }));
    row.querySelector('[data-a="del"]').addEventListener('click', () => {
      const i = solves.indexOf(s);
      if (i >= 0) solves.splice(i, 1);
      save();
      afterEdit();
    });
    els.solves.appendChild(row);
  });
  if (!recent.length) els.solves.innerHTML = `<div class="empty">No solves in this split yet — ${say('hold space', 'hold the timer')} to start.</div>`;
}

function afterEdit() {
  renderStats();
  if (tState === 'idle' || tState === 'stopped') setDisplay(lastDisplay(), '');
}

const meanMs = (solves) => {
  const ok = solves.map(effMs).filter((t) => t !== Infinity);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
};

function renderTable() {
  const rows = SPLITS.map((s, i) => {
    const sv = solvesOf(s.id);
    return `<tr data-id="${s.id}" class="${s.id === store.current ? 'current' : ''}${s.sub ? ' sub' : ''}">
      <td class="k">${i + 1}</td>
      <td class="name">${s.sub ? '└ ' : ''}${s.short}<span class="long">${s.name}</span></td>
      <td>${sv.length}</td>
      <td>${bestOf(sv) ?? '—'}</td>
      <td>${aoN(sv, 5) ?? '—'}</td>
      <td>${aoN(sv, 12) ?? '—'}</td>
      <td>${meanOf(sv) ?? '—'}</td>
    </tr>`;
  });
  els.table.innerHTML = `<thead><tr><th></th><th>split</th><th>#</th><th>best</th><th>ao5</th><th>ao12</th><th>mean</th></tr></thead>
    <tbody>${rows.join('')}</tbody>`;
  els.table.querySelectorAll('tbody tr').forEach((tr) => tr.addEventListener('click', () => switchSplit(tr.dataset.id)));

  // a whole solve's worth of splits: FC + F2T + (Centres, or SC + L2C) + LBT + L3T
  const m = Object.fromEntries(SPLITS.map((s) => [s.id, meanMs(solvesOf(s.id))]));
  const centres = m.cent ?? (m.sc != null && m.l2c != null ? m.sc + m.l2c : null);
  const parts = [m.fc, m.f2t, centres, m.lbt, m.l3t];
  els.sum.innerHTML = parts.every((x) => x != null)
    ? `Sum of split means (FC + F2T + centres + LBT + L3T): <b class="mono">${fmtClock(parts.reduce((a, b) => a + b, 0))}</b>`
    : 'Practise every split to see the sum of your split means.';
}

function switchSplit(id) {
  if (id === store.current) return;
  cancelTimer();
  store.current = id;
  save();
  renderSplitBar();
  renderFlow();
  renderStats();
  setDisplay(lastDisplay(), '');
  els.hint.textContent = idleHint();
  loadScramble();
}

// ----------------------------------------------------------------- buttons
$('btnNew').addEventListener('click', (e) => { e.currentTarget.blur(); loadScramble(); });
$('btnCopy').addEventListener('click', (e) => {
  e.currentTarget.blur();
  if (!current) return;
  copyText(current.alg, 'Scramble copied');
});
els.chkGrip.checked = !!store.grip;
els.chkGrip.addEventListener('change', () => {
  store.grip = els.chkGrip.checked;
  save();
  showPreview();
  els.chkGrip.blur(); // so space goes back to the timer
});
// buttons keep focus after a click; space would then "click" them instead of timing
document.addEventListener('click', (e) => { if (e.target.closest('button')) e.target.closest('button').blur(); });

// -------------------------------------------------------------------- boot
renderSplitBar();
renderFlow();
renderStats();
setDisplay(lastDisplay(), '');
loadScramble();
for (const s of SPLITS) if (!nextUp[s.id]) refill(s.id); // warm every split's queue
