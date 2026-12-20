// FTO Solver page: the 3×3 Kociemba solver tab's UI for the FTO. Paint a
// state (blank = don't care), pick a goal, and a pool of Web Workers runs an
// optimal IDA* search split by opening moves.

import * as C from './core.js';
import { FTOViewer } from './viewer.js';
import { copyText } from '../state.js';
import { BLANK, STAGES, STAGE_SLOTS, movesFor, prefixes } from './optimal.js';

const $ = (sel) => document.querySelector(sel);
const COLOR_NAMES = ['white', 'green', 'red', 'purple', 'yellow', 'blue', 'grey', 'orange'];
const RECENT_KEY = 'cubelab.fto.recent';
const MAX_SOLUTIONS = 30;
const EXTRA_MS = 2500;          // keep collecting alternatives after the first
const POOL_SIZE = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));

// ---------------------------------------------------------------- editor
let state = Uint8Array.from(C.SOLVED_STATE);
let brush = 0;
const editor = new FTOViewer($('#editorCanvas'), { labels: true });
const player = new FTOViewer($('#playCanvas'), { labels: true });

function setState(s) {
  state = Uint8Array.from(s);
  editor.setState(state);
  renderPalette();
}

editor.onStickerClick = (i) => {
  if (brush === BLANK) state[i] = BLANK;
  else state[i] = state[i] === brush ? BLANK : brush;
  editor.setState(state);
  renderPalette();
};

function renderPalette() {
  const pal = $('#palette');
  pal.innerHTML = '';
  const counts = new Array(9).fill(0);
  for (const c of state) counts[c]++;
  for (let c = 0; c <= BLANK; c++) {
    const btn = document.createElement('button');
    btn.className = 'pal-swatch' + (brush === c ? ' active' : '') + (c === BLANK ? ' eraser' : '');
    if (c < BLANK) btn.style.background = C.COLORS[c];
    btn.title = c === BLANK ? 'eraser — blank = don\'t care (key 0 / E)' : `paint ${COLOR_NAMES[c]} (${C.FACE_NAMES[c]} face, key ${c + 1})`;
    btn.innerHTML = `<span class="pal-count">${counts[c]}</span><span class="pal-key">${c === BLANK ? '0' : c + 1}</span>`;
    btn.addEventListener('click', () => { brush = c; renderPalette(); });
    pal.appendChild(btn);
  }
}

$('#btnSolved').addEventListener('click', () => setState(C.SOLVED_STATE));
$('#btnClear').addEventListener('click', () => setState(new Uint8Array(72).fill(BLANK)));

// ------------------------------------------------------- scramble loading
const loadRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
function pushRecent(scr) {
  try {
    const list = [scr, ...loadRecent().filter((s) => s !== scr)].slice(0, 15);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* storage unavailable */ }
}
function refreshScrambleSelect() {
  const sel = $('#scrambleSelect');
  sel.innerHTML = '<option value="">Load an FTO scramble…</option>' +
    '<option value="random">🎲 Random scramble (40 moves)</option>' +
    '<option value="type">✏️ Type or paste a scramble…</option>';
  loadRecent().forEach((scr, i) => {
    const opt = document.createElement('option');
    opt.value = 'r' + i;
    opt.textContent = `#${i + 1} · ${scr.slice(0, 40)}${scr.length > 40 ? '…' : ''}`;
    sel.appendChild(opt);
  });
}
function randomScramble(n = 40) {
  const out = [];
  let last = -1, last2 = -1;
  while (out.length < n) {
    const m = Math.floor(Math.random() * 16), f = m >> 1;
    if (f === last || (f === last2 && C.OPPOSITE_FACE[f] === last)) continue;
    out.push(m); last2 = last; last = f;
  }
  return C.formatMoves(out);
}
$('#scrambleSelect').addEventListener('change', (e) => {
  const v = e.target.value;
  e.target.value = '';
  if (!v) return;
  let scr = v === 'random' ? randomScramble() : v === 'type' ? prompt('FTO scramble (Twizzle notation):') : loadRecent()[Number(v.slice(1))];
  if (!scr) return;
  try {
    setState(C.stateOfPerm(C.permOfMoves(C.parseMoves(scr))));
    pushRecent(scr.trim());
    refreshScrambleSelect();
    setStatus('Scramble loaded — erase what you don\'t care about, then Solve');
  } catch (err) {
    setStatus(err.message, 'err');
  }
});

// ------------------------------------------------------------ goal & options
const enabledFaces = new Set([0, 1, 2, 3, 4, 5, 6, 7]);
{
  const box = $('#faceChips');
  C.FACE_NAMES.forEach((name, f) => {
    const b = document.createElement('button');
    b.textContent = name;
    b.title = `allow ${name} turns`;
    b.addEventListener('click', () => {
      if (enabledFaces.has(f)) { if (enabledFaces.size > 1) enabledFaces.delete(f); } else enabledFaces.add(f);
      b.classList.toggle('off', !enabledFaces.has(f));
    });
    box.appendChild(b);
  });
}
function currentGoal() {
  const v = $('#goalSel').value;
  if (v === 'painted') return { kind: 'painted' };
  return { kind: 'slots', slots: STAGE_SLOTS[Number(v)], stage: STAGES[Number(v)] };
}
// stage goals: darken every position that doesn't have to be solved
function goalDim(goal) {
  if (goal.kind !== 'slots') return null;
  const dim = new Uint8Array(72).fill(1);
  for (const j of goal.slots) dim[j] = 0;
  return dim;
}
$('#goalSel').addEventListener('change', () => editor.setDim(goalDim(currentGoal())));

// ------------------------------------------------------------- status/UI
function setStatus(text, cls = '') {
  const el = $('#solverStatus');
  el.textContent = text;
  el.className = 'solver-status ' + cls;
}
const fmtInt = (n) => n.toLocaleString('en-US');
const fmtSecs = (ms) => (ms < 10000 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)) + 's';

// --------------------------------------------------------------- the pool
let pool = [];
let job = 0;
let running = null; // { stop() }

function ensurePool() {
  if (pool.length) return;
  for (let i = 0; i < POOL_SIZE; i++) pool.push(new Worker(new URL('./optimal-worker.js', import.meta.url), { type: 'module' }));
}
function killPool() {
  for (const w of pool) w.terminate();
  pool = [];
}

function solve() {
  if (running) return;
  const colors = state.slice();
  const goal = currentGoal();
  const anyOrientation = $('#chkAnyOri').checked;
  const faces = [...enabledFaces].sort((a, b) => a - b);
  const moves = movesFor(faces);
  const myJob = ++job;
  const t0 = performance.now();
  ensurePool();
  $('#btnSolve').textContent = 'Stop ■';
  setStatus('Building pruning tables', 'busy');
  clearSolution();

  let finished = false, depth = 0, nodesDone = 0, extraTimer = null;
  let queue = [], pending = 0, total = 0, prepared = 0;
  const solutions = [], seen = new Set(), liveNodes = new Map();
  const nodesNow = () => nodesDone + [...liveNodes.values()].reduce((a, b) => a + b, 0);

  const finish = (outcome) => {
    if (finished) return;
    finished = true;
    clearTimeout(extraTimer);
    running = null;
    $('#btnSolve').textContent = 'Solve ▸';
    for (const w of pool) w.onmessage = null;
    if (outcome.killPool) { killPool(); ensurePool(); } // fresh workers warm up in the background
    const ms = performance.now() - t0;
    if (outcome.error) { setStatus(outcome.error, 'err'); return; }
    if (outcome.stopped) {
      setStatus(depth > 1 ? `Stopped — proven: no solution shorter than ${depth} moves (${fmtInt(nodesNow())} nodes, ${fmtSecs(ms)})` : 'Stopped', 'err');
      return;
    }
    if (outcome.solved) {
      showSolutions([[]], { complete: true, ms, nodes: 0, colors, goal });
      return;
    }
    solutions.sort((a, b) => a.join(',').localeCompare(b.join(',')));
    showSolutions(solutions, { complete: outcome.complete, ms, nodes: nodesNow(), colors, goal });
  };
  running = { stop: () => finish({ stopped: true, killPool: true }) };

  const dispatch = (w) => {
    if (finished || !queue.length) return;
    w.postMessage({ type: 'task', job: myJob, depth, prefix: queue.shift(), maxSolutions: MAX_SOLUTIONS });
  };
  // iterative deepening: every canonical 2-move opening at this depth is a task
  const startDepth = (d) => {
    if (d > 30) return finish({ error: 'No solution within 30 moves.' });
    depth = d;
    // shallow depths finish in milliseconds: one task beats ~200 round trips
    queue = d <= 7 ? [[]] : prefixes(Math.min(2, d), moves);
    pending = total = queue.length;
    for (const w of pool) dispatch(w);
    const tick = () => {
      if (finished || depth !== d) return;
      setStatus(`Searching ${d}-move solutions · ${total - pending}/${total} branches · ${fmtInt(nodesNow())} nodes · ${fmtSecs(performance.now() - t0)} · ${pool.length} threads`, 'busy');
      setTimeout(tick, 250);
    };
    tick();
  };

  const onMessage = (w, m) => {
    if (m.job !== myJob || finished) return;
    if (m.type === 'error') {
      finish({ error: m.message, killPool: true });
    } else if (m.type === 'prepared') {
      if (m.error) finish({ error: m.error });
      else if (m.solved) finish({ solved: true });
      else if (++prepared === pool.length) startDepth(Math.max(1, m.h0));
    } else if (m.type === 'nodes') {
      liveNodes.set(w, m.n);
    } else if (m.type === 'done') {
      liveNodes.delete(w);
      nodesDone += m.nodes;
      for (const sol of m.solutions) {
        const key = sol.join(',');
        if (!seen.has(key) && solutions.length < MAX_SOLUTIONS) { seen.add(key); solutions.push(sol); }
      }
      if (solutions.length >= MAX_SOLUTIONS) { finish({ complete: false, killPool: true }); return; }
      // the depth is now proven optimal; gather alternatives a little longer
      if (solutions.length && !extraTimer) extraTimer = setTimeout(() => finish({ complete: false, killPool: true }), EXTRA_MS);
      pending--;
      if (queue.length) dispatch(w);
      else if (pending === 0) {
        if (solutions.length) finish({ complete: true });
        else startDepth(depth + 1);
      }
    }
  };
  for (const w of pool) {
    w.onmessage = (ev) => onMessage(w, ev.data);
    w.onerror = (e) => { e.preventDefault(); finish({ error: `solver worker failed: ${e.message || 'unknown error'}`, killPool: true }); };
    w.postMessage({ type: 'prepare', job: myJob, colors, goal, anyOrientation, faces });
  }
}

function clearSolution() {
  $('#solutionBox').classList.add('hidden');
}

// --------------------------------------------------------- results & play
let play = null; // { start, moves, pos, dim }
let playTimer = null;
let pendingOps = [];

function showSolutions(sols, info) {
  const box = $('#solutionBox');
  box.classList.remove('hidden');
  const best = sols[0];
  const n = best.length;
  $('#solutionText').textContent = n ? C.formatMoves(best) : '(already solved)';
  const goalName = info.goal.kind === 'slots' ? `${info.goal.stage === 'L3T' ? 'full solve' : 'Bencisco ' + info.goal.stage}` : 'painted stickers';
  $('#solutionMeta').textContent = n
    ? `${n} moves · optimal (proven) · ${sols.length} optimal solution${sols.length > 1 ? 's' : ''}${info.complete ? '' : '+'} · ${goalName} · ${fmtSecs(info.ms)} · ${fmtInt(info.nodes)} nodes`
    : '';
  setStatus(n ? `Solved in ${n} moves` : 'Already solved!', 'ok');
  const alt = $('#altSolutions');
  alt.innerHTML = '';
  if (sols.length > 1) {
    sols.forEach((s, i) => {
      const d = document.createElement('div');
      d.className = 'alt' + (i === 0 ? ' sel' : '');
      d.textContent = C.formatMoves(s);
      d.title = 'play this solution';
      d.addEventListener('click', () => {
        alt.querySelectorAll('.alt').forEach((x) => x.classList.remove('sel'));
        d.classList.add('sel');
        $('#solutionText').textContent = C.formatMoves(s);
        loadPlayback(info.colors, s, info.goal);
      });
      alt.appendChild(d);
    });
  }
  loadPlayback(info.colors, best, info.goal);
}

function loadPlayback(colors, moves, goal) {
  stopPlayback();
  pendingOps = [];
  play = { start: Uint8Array.from(colors), moves, pos: 0 };
  player.setState(play.start);
  player.setDim(goalDim(goal));
  renderTokens();
}

function renderTokens() {
  const box = $('#playTokens');
  box.innerHTML = '';
  if (!play) return;
  play.moves.forEach((m, i) => {
    const s = document.createElement('span');
    s.className = 'tok' + (i < play.pos ? ' done' : '') + (i === play.pos ? ' cur' : '');
    s.textContent = C.MOVE_NAMES[m];
    s.addEventListener('click', () => jumpTo(i));
    box.appendChild(s);
  });
}

player.onMoveApplied = () => {
  const op = pendingOps.shift();
  if (!play) return;
  if (op === 'fwd') play.pos++;
  else if (op === 'back') play.pos--;
  renderTokens();
};
const turnDur = () => Number($('#speedSel').value) || 220;
function stepForward() {
  if (!play || play.pos >= play.moves.length || player.busy) return;
  pendingOps.push('fwd');
  player.enqueueMove(play.moves[play.pos], turnDur());
}
function stepBack() {
  if (!play || play.pos <= 0 || player.busy) return;
  pendingOps.push('back');
  player.enqueueMove(C.invertMove(play.moves[play.pos - 1]), turnDur());
}
function jumpTo(k) {
  if (!play) return;
  stopPlayback();
  pendingOps = [];
  let s = play.start;
  for (let i = 0; i < k; i++) s = C.applyMoveToState(s, play.moves[i]);
  play.pos = k;
  player.setState(s);
  renderTokens();
}
function stopPlayback() {
  if (playTimer) { clearInterval(playTimer); playTimer = null; $('#btnPlay').textContent = '▶'; }
}
$('#btnNext').addEventListener('click', () => { stopPlayback(); stepForward(); });
$('#btnPrev').addEventListener('click', () => { stopPlayback(); stepBack(); });
$('#btnFirst').addEventListener('click', () => jumpTo(0));
$('#btnLast').addEventListener('click', () => play && jumpTo(play.moves.length));
$('#btnPlay').addEventListener('click', () => {
  if (playTimer) { stopPlayback(); return; }
  if (!play) return;
  if (play.pos >= play.moves.length) jumpTo(0);
  $('#btnPlay').textContent = '⏸';
  playTimer = setInterval(() => {
    if (!play || play.pos >= play.moves.length) { stopPlayback(); return; }
    stepForward();
  }, 40);
});
$('#btnCopySolution').addEventListener('click', () => copyText($('#solutionText').textContent, 'Solution copied'));

// ------------------------------------------------------------- solve/stop
$('#btnSolve').addEventListener('click', () => (running ? running.stop() : solve()));

// --------------------------------------------------------------- keybinds
document.addEventListener('keydown', (e) => {
  const tag = (e.target && e.target.tagName) || '';
  if (/INPUT|SELECT|TEXTAREA/.test(tag) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key >= '1' && e.key <= '8') { brush = Number(e.key) - 1; renderPalette(); }
  else if (e.key === '0' || e.key === 'e' || e.key === 'E') { brush = BLANK; renderPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (!running) solve(); }
  else if (e.key === 'Escape') { if (running) running.stop(); }
  else return;
});

refreshScrambleSelect();
renderPalette();
ensurePool(); // start the workers now so the first Solve doesn't wait for them
window.__ftoSolver = { get state() { return state; }, setState, solve, editor, player }; // dev handle
