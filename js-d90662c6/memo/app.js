// Memo Trainer — flash BLD letters one click at a time, time the memo, then type them back.
//
// 3×3 mode traces a random-state cube with the BLD engine (js/bld), so the letters are a
// real 3BLD memo (cycle breaks, flipped/twisted pieces) in the user's own letter scheme
// from the BLD Memo page. Custom mode draws N random letters.

import { applyMoves, identity } from '../bld/cube.js';
import { slotOf, makeLettering, SPEFFZ, SPEFFZ_ORDER } from '../bld/pieces.js';
import { trace } from '../bld/methods.js';
import { say, awake, onBack } from '../phone.js';

const STORE = 'cubelab.memo.v1';
const HIST_STORE = 'cubelab.memo.hist.v1';
const BLD_STORE = 'cubelab.bld.v1';
const HIST_MAX = 1000;

const $ = (id) => document.getElementById(id);
const now = () => performance.now();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage unavailable */ } }

// ------------------------------------------------------------------ settings

const bld = load(BLD_STORE, {}) || {};
const validScheme = (str) => {
  const chars = [...String(str || '').trim()];
  return chars.length === 24 && new Set(chars).size === 24 ? chars.join('') : null;
};
const schemeC = validScheme(bld.lettersC), schemeE = validScheme(bld.lettersE);
const lettering = makeLettering({ c: schemeC || SPEFFZ, e: schemeE || SPEFFZ });
const ownScheme = (schemeC && schemeC !== SPEFFZ) || (schemeE && schemeE !== SPEFFZ);

const isSticker = (n) => { try { slotOf(n); return true; } catch { return false; } };
const EDGE_BUFFERS = [['UF', 'UF (3-Style)'], ['DF', 'DF (M2)'], ['UR', 'UR (OP)']];
const CORNER_BUFFERS = [['UFR', 'UFR (3-Style)'], ['UBL', 'UBL (OP)']];
for (const [list, b] of [[EDGE_BUFFERS, bld.eBuffer], [CORNER_BUFFERS, bld.cBuffer]]) {
  if (typeof b === 'string' && isSticker(b) && !list.some(([v]) => v === b)) list.push([b, `${b} (yours)`]);
}

const DEFAULTS = {
  mode: 'cube',
  eBuffer: isSticker(bld.eBuffer) && EDGE_BUFFERS.some(([v]) => v === bld.eBuffer) ? bld.eBuffer : 'UF',
  cBuffer: isSticker(bld.cBuffer) && CORNER_BUFFERS.some(([v]) => v === bld.cBuffer) ? bld.cBuffer : 'UFR',
  order: 'ec', cubes: 1,
  count: 20, pool: 'speffz', ownPool: '', noDouble: true,
  perClick: 1, allowBack: false, showTimer: true, showProgress: true,
};
const settings = { ...DEFAULTS, ...(load(STORE, {}) || {}) };
if (!EDGE_BUFFERS.some(([v]) => v === settings.eBuffer)) settings.eBuffer = DEFAULTS.eBuffer;
if (!CORNER_BUFFERS.some(([v]) => v === settings.cBuffer)) settings.cBuffer = DEFAULTS.cBuffer;
const saveSettings = () => store(STORE, settings);

const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

function poolChars() {
  if (settings.pool === 'az') return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  if (settings.pool === 'own') {
    const chars = [...new Set([...settings.ownPool.toUpperCase()].filter((c) => /\S/.test(c) && c !== ','))];
    return chars.length ? chars : null;
  }
  return [...SPEFFZ];
}

// ------------------------------------------------------------------ random sources

const rand = (n) => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % n;
};

// 60 random face turns: indistinguishable from a random-state cube for memo practice
function randomCube() {
  const faces = 'URFDLB', amt = ['', "'", '2'];
  const moves = [];
  let last = -1;
  while (moves.length < 60) {
    const f = rand(6);
    if (f === last) continue;
    last = f;
    moves.push(faces[f] + amt[rand(3)]);
  }
  return applyMoves(identity(), moves);
}

function cubeSections() {
  const n = settings.cubes;
  const out = [];
  for (let k = 0; k < n; k++) {
    const st = randomCube();
    const pre = n > 1 ? `Cube ${k + 1} · ` : '';
    const part = (t) => {
      const buffer = slotOf(t === 'e' ? settings.eBuffer : settings.cBuffer);
      const { targets } = trace(st, t, buffer, { breakOrder: SPEFFZ_ORDER[t] });
      return { label: pre + (t === 'e' ? 'Edges' : 'Corners'), letters: targets.map((s) => lettering[s]) };
    };
    const types = settings.order === 'ce' ? ['c', 'e'] : ['e', 'c'];
    for (const t of types) out.push(part(t));
  }
  return out.filter((s) => s.letters.length);
}

function customSections() {
  const pool = poolChars();
  if (!pool) return null;
  const letters = [];
  for (let i = 0; i < settings.count; i++) {
    let c;
    do c = pool[rand(pool.length)];
    while (settings.noDouble && pool.length > 1 && c === letters[i - 1]);
    letters.push(c);
  }
  return [{ label: '', letters }];
}

const modeKey = () => (settings.mode === 'cube' ? `cube:${settings.cubes}` : `custom:${settings.count}`);
const modeLabel = () => (settings.mode === 'cube'
  ? (settings.cubes > 1 ? `3×3 · ${settings.cubes} cubes` : '3×3')
  : `Custom · ${settings.count} letters`);

// ------------------------------------------------------------------ run state

// phase: idle → memo → end → recall → result
let phase = 'idle', unback = null;
let run = null;

function buildSteps(sections, perClick) {
  const steps = [];
  sections.forEach((sec, si) => {
    for (let i = 0; i < sec.letters.length; i += perClick) {
      steps.push({ si, i, n: Math.min(perClick, sec.letters.length - i) });
    }
  });
  return steps;
}

function start() {
  const sections = settings.mode === 'cube' ? cubeSections() : customSections();
  if (!sections || !sections.length) {
    showMsg('Nothing to memorise', settings.mode === 'custom' ? 'Add some letters to "Your letters" first.' : 'That cube came out solved — try again.');
    return;
  }
  const steps = buildSteps(sections, settings.perClick);
  run = {
    sections, steps, idx: 0,
    key: modeKey(), label: modeLabel(), perClick: settings.perClick,
    total: sections.reduce((a, s) => a + s.letters.length, 0),
    dwell: new Array(steps.length).fill(0),
    t0: now(), lastT: now(), memoMs: 0, recallT0: 0, recallMs: 0,
  };
  phase = 'memo'; awake('memo', true); if (unback) unback(); unback = onBack(() => { unback = null; cancel(); });
  document.body.classList.add('running');
  render();
  // on a phone the card sits below the nav — bring it fully into view
  const r = stage.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight) stage.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function tick() {
  const t = now();
  run.dwell[run.idx] += t - run.lastT;
  run.lastT = t;
}

function next() {
  if (phase === 'idle' || phase === 'result') return start();
  if (phase === 'end') return finishMemo();
  if (phase !== 'memo') return;
  tick();
  run.idx++;
  phase = run.idx >= run.steps.length ? 'end' : 'memo';
  render();
}

function back() {
  if (!settings.allowBack || !run || (phase !== 'memo' && phase !== 'end')) return;
  if (phase === 'memo') tick();
  else run.lastT = now();
  if (phase === 'memo' && run.idx === 0) return;
  run.idx = Math.max(0, run.idx - 1);
  phase = 'memo';
  render();
}

function finishMemo() {
  if (phase !== 'memo' && phase !== 'end') return;
  if (phase === 'memo') tick();
  run.memoMs = now() - run.t0;
  run.recallT0 = now();
  phase = 'recall';
  render();
}

function cancel() {
  if (phase === 'idle') return;
  phase = 'idle';
  run = null;
  render();
}

// ------------------------------------------------------------------ grading

const norm = (s) => [...String(s).toUpperCase()].filter((c) => /\S/.test(c) && c !== ',' && c !== '-' && c !== '/');

// Edit-distance alignment so one missed letter doesn't mark everything after it wrong.
function align(target, typed) {
  const n = target.length, m = typed.length, W = m + 1;
  const d = new Int32Array((n + 1) * W);
  for (let i = 0; i <= n; i++) d[i * W] = i;
  for (let j = 0; j <= m; j++) d[j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sub = d[(i - 1) * W + j - 1] + (target[i - 1] === typed[j - 1] ? 0 : 1);
      d[i * W + j] = Math.min(sub, d[(i - 1) * W + j] + 1, d[i * W + j - 1] + 1);
    }
  }
  const status = new Array(n), typedAt = new Array(n).fill(null);
  const extrasBefore = Array.from({ length: n + 1 }, () => []);
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i * W + j] === d[(i - 1) * W + j - 1] + (target[i - 1] === typed[j - 1] ? 0 : 1)) {
      status[i - 1] = target[i - 1] === typed[j - 1] ? 'ok' : 'bad';
      if (status[i - 1] === 'bad') typedAt[i - 1] = typed[j - 1];
      i--; j--;
    } else if (i > 0 && d[i * W + j] === d[(i - 1) * W + j] + 1) {
      status[i - 1] = 'miss';
      i--;
    } else {
      extrasBefore[i].unshift(typed[j - 1]);
      j--;
    }
  }
  return { status, typedAt, extrasBefore, ok: status.filter((s) => s === 'ok').length, extras: m - (n - status.filter((s) => s === 'miss').length) };
}

function check() {
  if (phase !== 'recall') return;
  run.recallMs = now() - run.recallT0;
  const inputs = [...document.querySelectorAll('.recall-input')];
  run.graded = run.sections.map((sec, si) => {
    const target = sec.letters.map((c) => c.toUpperCase());
    const typed = norm(inputs[si] ? inputs[si].value : '');
    return align(target, typed);
  });
  const ok = run.graded.reduce((a, g) => a + g.ok, 0);
  const perfect = run.graded.every((g, si) => g.ok === run.sections[si].letters.length && g.extras === 0);
  run.ok = ok;
  run.perfect = perfect;
  addHistory({
    t: Date.now(), key: run.key, label: run.label, n: run.total,
    memo: Math.round(run.memoMs), recall: Math.round(run.recallMs), ok, perfect,
  });
  phase = 'result';
  render();
}

// ------------------------------------------------------------------ formatting

function fmt(ms) {
  if (!Number.isFinite(ms)) return '—';
  const cs = Math.floor(ms / 10);
  const s = Math.floor(cs / 100), c = String(cs % 100).padStart(2, '0');
  if (s < 60) return `${s}.${c}`;
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}.${c}`;
}
const fmtShort = (ms) => (ms < 10000 ? (ms / 1000).toFixed(1) : String(Math.round(ms / 1000)));

// ------------------------------------------------------------------ rendering

const stage = $('stage'), flash = $('flash'), letterEl = $('letter');

function showMsg(title, sub) {
  letterEl.className = 'flash-letter msg';
  letterEl.textContent = title;
  $('sub').textContent = sub || '';
}

function setupSummary() {
  if (settings.mode === 'cube') {
    const ord = settings.order === 'ce' ? 'corners → edges' : 'edges → corners';
    const cubes = settings.cubes > 1 ? `${settings.cubes} cubes · ` : '';
    return `${cubes}3×3 memo · ${ord} · buffers ${settings.eBuffer} / ${settings.cBuffer}`;
  }
  const pool = poolChars();
  const from = settings.pool === 'az' ? 'A–Z' : settings.pool === 'own' ? (pool ? pool.join('') : '—') : 'A–X';
  return `${settings.count} random letters from ${from}`;
}

function render() {
  if (phase === 'idle' || phase === 'result') { awake('memo', false); if (unback) { unback(); unback = null; } }
  const p = phase;
  document.body.classList.toggle('running', p === 'memo' || p === 'end' || p === 'recall');
  stage.classList.toggle('no-progress', !settings.showProgress);
  flash.classList.toggle('hidden', p === 'recall' || p === 'result');
  $('recall').classList.toggle('hidden', p !== 'recall');
  $('result').classList.toggle('hidden', p !== 'result');
  $('btnBack').classList.toggle('hidden', !(settings.allowBack && (p === 'memo' || p === 'end')));
  $('btnDone').classList.toggle('hidden', !(p === 'memo' || p === 'end'));
  $('btnCancel').classList.toggle('hidden', !(p === 'memo' || p === 'end' || p === 'recall'));
  $('timer').classList.toggle('off', !settings.showTimer && (p === 'memo' || p === 'end'));

  const dots = $('pairDots');
  dots.innerHTML = '';

  if (p === 'idle') {
    $('timer').textContent = '0.00';
    $('secLabel').textContent = '';
    $('progLabel').textContent = '';
    $('progBar').style.width = '0';
    showMsg(say('Click or press Space to start', 'Tap to start'), setupSummary());
  } else if (p === 'memo') {
    const st = run.steps[run.idx];
    const sec = run.sections[st.si];
    const txt = sec.letters.slice(st.i, st.i + st.n).join('');
    letterEl.className = 'flash-letter';
    void letterEl.offsetWidth; // restart the pop animation, so a repeated letter still visibly changes
    letterEl.classList.add('pop');
    letterEl.textContent = txt;
    $('sub').textContent = '';
    $('secLabel').textContent = sec.label;
    const a = st.i + 1, b = st.i + st.n;
    $('progLabel').textContent = `${settings.mode === 'custom' ? 'letter ' : ''}${a === b ? a : `${a}–${b}`} / ${sec.letters.length}`;
    $('progBar').style.width = `${((run.idx + 1) / run.steps.length) * 100}%`;
    if (run.perClick === 1) {
      const pos = st.i % 2;
      const last = st.i === sec.letters.length - 1 && pos === 0;
      dots.innerHTML = last ? '<i class="on"></i>' : `<i class="${pos === 0 ? 'on' : ''}"></i><i class="${pos === 1 ? 'on' : ''}"></i>`;
    }
  } else if (p === 'end') {
    $('secLabel').textContent = '';
    $('progLabel').textContent = `${run.total} / ${run.total}`;
    $('progBar').style.width = '100%';
    showMsg('That was the last letter', 'Rehearse if you want — the timer is still running. ' + say('Click, Space or Enter', 'Tap') + ' when you’re ready to type them.');
  } else if (p === 'recall') {
    $('timer').textContent = fmt(run.memoMs);
    renderRecall();
  } else if (p === 'result') {
    $('timer').textContent = fmt(run.memoMs);
    renderResult();
  }
  renderStats();
}

function renderRecall() {
  const box = $('recallFields');
  const many = run.sections.length > 2;
  box.classList.toggle('many', many);
  box.innerHTML = run.sections.map((sec, si) => `
    <label class="field">
      ${sec.label ? `<span class="lbl">${esc(sec.label)}</span>` : ''}
      <input class="text-input recall-input" data-si="${si}" spellcheck="false" autocomplete="off"
        autocapitalize="characters" placeholder="${si === 0 ? 'e.g. AB CD EF' : ''}" />
      <span class="typed-count" data-count="${si}">0 typed</span>
    </label>`).join('');
  const inputs = [...box.querySelectorAll('.recall-input')];
  inputs.forEach((inp, k) => {
    inp.addEventListener('input', () => {
      box.querySelector(`[data-count="${k}"]`).textContent = `${norm(inp.value).length} typed`;
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (k < inputs.length - 1) inputs[k + 1].focus();
      else check();
    });
  });
  inputs[0].focus();
}

function renderResult() {
  const pct = run.total ? Math.round((run.ok / run.total) * 100) : 0;
  const wrong = run.total - run.ok;
  const extras = run.graded.reduce((a, g) => a + g.extras, 0);
  const badge = $('resBadge');
  badge.className = `res-badge ${run.perfect ? 'good' : 'bad'}`;
  badge.textContent = run.perfect
    ? `Perfect — all ${run.total} letters ✓`
    : `${wrong ? `${wrong} wrong / missed` : ''}${wrong && extras ? ', ' : ''}${extras ? `${extras} extra` : ''} (${pct}%)`;
  $('resMemo').textContent = fmt(run.memoMs);
  $('resRecall').textContent = fmt(run.recallMs);
  $('resCorrect').textContent = `${run.ok}/${run.total}`;
  $('resPer').textContent = run.total ? `${(run.memoMs / 1000 / run.total).toFixed(2)}s` : '—';

  // how long each pair was on screen
  const stepOf = new Map();
  run.steps.forEach((st, k) => { for (let j = 0; j < st.n; j++) stepOf.set(`${st.si}:${st.i + j}`, k); });
  const pairTimes = [];
  const pairs = run.sections.map((sec, si) => {
    const out = [];
    for (let i = 0; i < sec.letters.length; i += 2) {
      const ks = new Set([stepOf.get(`${si}:${i}`), stepOf.get(`${si}:${i + 1}`)].filter((k) => k !== undefined));
      const t = [...ks].reduce((a, k) => a + run.dwell[k], 0);
      out.push({ i, t });
      pairTimes.push(t);
    }
    return out;
  });
  const sorted = [...pairTimes].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const slowAt = Math.max(median * 1.6, median + 700);

  const cell = (si, i) => {
    const g = run.graded[si];
    const ch = esc(run.sections[si].letters[i]);
    const extras = g.extrasBefore[i].map((c) => `<span class="pl extra" title="extra letter you typed">+${esc(c)}</span>`).join('');
    const s = g.status[i];
    const typed = s === 'bad' ? `<span class="typed">${esc(g.typedAt[i])}</span>` : '';
    const title = s === 'ok' ? 'right' : s === 'bad' ? `you typed ${g.typedAt[i]}` : 'missed';
    return `${extras}<span class="pl ${s}" title="${esc(title)}">${ch}${typed}</span>`;
  };

  $('resDiff').innerHTML = run.sections.map((sec, si) => {
    const g = run.graded[si];
    const chips = pairs[si].map(({ i, t }) => {
      const hasTyped = g.status[i] === 'bad' || g.status[i + 1] === 'bad';
      const inner = cell(si, i) + (i + 1 < sec.letters.length ? cell(si, i + 1) : '');
      return `<div class="pair${t > slowAt && pairTimes.length > 2 ? ' slow' : ''}${hasTyped ? ' has-typed' : ''}">
        <div class="pair-letters">${inner}</div><span class="pair-time">${fmtShort(t)}s</span></div>`;
    });
    const trailing = g.extrasBefore[sec.letters.length];
    if (trailing.length) {
      chips.push(`<div class="pair"><div class="pair-letters">${trailing.map((c) => `<span class="pl extra">+${esc(c)}</span>`).join('')}</div><span class="pair-time">extra</span></div>`);
    }
    const score = `${g.ok}/${sec.letters.length}`;
    return `<div class="diff-sec">${sec.label ? `<span class="lbl">${esc(sec.label)} · <b>${score}</b></span>` : ''}<div class="pairs">${chips.join('')}</div></div>`;
  }).join('');
}

// live timer (setInterval rather than rAF so it keeps going in background tabs)
setInterval(() => {
  if (!run) return;
  if (phase === 'memo' || phase === 'end') $('timer').textContent = fmt(now() - run.t0);
  else if (phase === 'recall') $('recallTime').textContent = fmt(now() - run.recallT0);
}, 33);

// ------------------------------------------------------------------ history & stats

let history = load(HIST_STORE, []);
if (!Array.isArray(history)) history = [];

function addHistory(rec) {
  history.unshift(rec);
  if (history.length > HIST_MAX) history.length = HIST_MAX;
  store(HIST_STORE, history);
  renderHistory();
}

function renderStats() {
  const key = modeKey();
  const list = history.filter((h) => h.key === key);
  $('statsKey').textContent = `— ${modeLabel()}`;
  $('stN').textContent = list.length;
  if (!list.length) {
    for (const id of ['stPerfect', 'stAcc', 'stBest', 'stMean', 'stPer']) $(id).textContent = '—';
    return;
  }
  const perfect = list.filter((h) => h.perfect);
  const letters = list.reduce((a, h) => a + h.n, 0);
  $('stPerfect').textContent = `${Math.round((perfect.length / list.length) * 100)}%`;
  $('stAcc').textContent = `${letters ? Math.round((list.reduce((a, h) => a + h.ok, 0) / letters) * 100) : 0}%`;
  $('stBest').textContent = perfect.length ? fmt(Math.min(...perfect.map((h) => h.memo))) : '—';
  const last = list.slice(0, 12);
  $('stMean').textContent = fmt(last.reduce((a, h) => a + h.memo, 0) / last.length);
  const lastLetters = last.reduce((a, h) => a + h.n, 0);
  $('stPer').textContent = lastLetters ? `${(last.reduce((a, h) => a + h.memo, 0) / 1000 / lastLetters).toFixed(2)}s` : '—';
}

function when(t) {
  const d = new Date(t), today = new Date();
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === today.toDateString() ? hm : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${hm}`;
}

function renderHistory() {
  $('history').innerHTML = history.slice(0, 200).map((h, k) => `
    <div class="hrow">
      <span class="acc ${h.perfect ? 'ok' : 'bad'}">${h.perfect ? '✓' : '✗'}</span>
      <span class="what">${esc(h.label)} · ${h.n} letters</span>
      <span class="mono">${fmt(h.memo)}</span>
      <span class="mono acc ${h.perfect ? 'ok' : 'bad'}">${h.ok}/${h.n}</span>
      <span class="when dim">${when(h.t)}</span>
      <button class="del" data-k="${k}" title="Delete this attempt">✕</button>
    </div>`).join('');
  renderStats();
}

$('history').addEventListener('click', (e) => {
  const b = e.target.closest('.del');
  if (!b) return;
  history.splice(Number(b.dataset.k), 1);
  store(HIST_STORE, history);
  renderHistory();
});
$('btnClearHist').addEventListener('click', () => {
  if (!history.length || !confirm(`Delete all ${history.length} attempts? This can't be undone.`)) return;
  history = [];
  store(HIST_STORE, history);
  renderHistory();
});

// ------------------------------------------------------------------ settings UI

function fillSelect(sel, opts, value) {
  sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  sel.value = value;
}

function syncSettingsUI() {
  document.body.classList.toggle('mode-cube', settings.mode === 'cube');
  document.body.classList.toggle('mode-custom', settings.mode === 'custom');
  document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === settings.mode));
  fillSelect($('eBuffer'), EDGE_BUFFERS, settings.eBuffer);
  fillSelect($('cBuffer'), CORNER_BUFFERS, settings.cBuffer);
  $('order').value = settings.order;
  $('cubes').value = settings.cubes;
  $('count').value = settings.count;
  $('pool').value = settings.pool;
  $('ownPool').value = settings.ownPool;
  document.querySelector('.mode-custom').classList.toggle('own', settings.pool === 'own');
  $('noDouble').checked = settings.noDouble;
  $('perClick').value = String(settings.perClick);
  $('allowBack').checked = settings.allowBack;
  $('showTimer').checked = settings.showTimer;
  $('showProgress').checked = settings.showProgress;
  document.querySelectorAll('#countPresets .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.n) === settings.count));
  $('schemeNote').innerHTML = ownScheme
    ? 'Lettering: <b>your scheme</b> from the BLD Memo page.'
    : 'Lettering: Speffz. A custom scheme saved on the <a href="bld.html">BLD Memo</a> page is used here too.';
}

function changed() {
  saveSettings();
  syncSettingsUI();
  if (phase === 'idle' || phase === 'result') { phase = 'idle'; run = null; render(); }
}

document.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => { settings.mode = b.dataset.mode; changed(); }));
for (const id of ['eBuffer', 'cBuffer', 'order', 'pool']) {
  $(id).addEventListener('change', (e) => { settings[id] = e.target.value; e.target.blur(); changed(); });
}
$('perClick').addEventListener('change', (e) => { settings.perClick = Number(e.target.value) === 2 ? 2 : 1; e.target.blur(); changed(); });
for (const id of ['noDouble', 'allowBack', 'showTimer', 'showProgress']) {
  $(id).addEventListener('change', (e) => { settings[id] = e.target.checked; e.target.blur(); changed(); });
}
$('cubes').addEventListener('change', (e) => { settings.cubes = clampInt(e.target.value, 1, 50, 1); changed(); });
$('count').addEventListener('change', (e) => { settings.count = clampInt(e.target.value, 1, 999, 20); changed(); });
$('ownPool').addEventListener('input', (e) => { settings.ownPool = e.target.value; saveSettings(); if (phase === 'idle') render(); });
document.querySelectorAll('.count-row .step').forEach((b) => b.addEventListener('click', () => {
  settings.count = clampInt(settings.count + Number(b.dataset.step), 1, 999, 20);
  changed();
}));
document.querySelectorAll('#countPresets .chip').forEach((c) => c.addEventListener('click', () => {
  settings.count = Number(c.dataset.n);
  changed();
}));
// Enter in a settings box applies it and hands the keyboard back to the trainer
for (const id of ['cubes', 'count', 'ownPool']) {
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
}

// ------------------------------------------------------------------ input

flash.addEventListener('click', () => next());
$('btnBack').addEventListener('click', () => back());
$('btnDone').addEventListener('click', () => finishMemo());
$('btnCancel').addEventListener('click', () => cancel());
$('btnAgain').addEventListener('click', () => start());
$('recall').addEventListener('submit', (e) => { e.preventDefault(); check(); });
// buttons must not keep focus, or Space would "click" them again
document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) b.blur(); });

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target.tagName;
  const inField = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
  if (e.key === 'Escape') { if (phase !== 'idle' && phase !== 'result') { e.preventDefault(); cancel(); } return; }
  if (phase === 'recall' || inField) return;
  const k = e.key;
  const isNext = k === ' ' || k === 'ArrowRight';
  const isBack = k === 'ArrowLeft' || k === 'Backspace';
  if (!isNext && !isBack && k !== 'Enter') return;
  e.preventDefault();
  if (e.repeat) return;
  if (isBack) return back();
  if (k === 'Enter' && phase === 'memo') return finishMemo();
  next();
});

// ------------------------------------------------------------------ boot

syncSettingsUI();
renderHistory();
render();
