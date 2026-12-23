// Solver tab: paint any cube state on the 3D editor (or load a previous scramble),
// then solve it with Kociemba's two-phase algorithm (cubejs) in a Web Worker.

import { FACES, COLORS, COLOR_NAMES, SOLVED, stateAfter, invertAlg, validate } from './facelets.js';
import { CubeEditor } from './cube3d.js';
import { sessionList, fmtSolve, toast, copyText } from './state.js';
import { getCurrentScramble } from './timer.js';
import { createPlayer } from './vendor.js';

const $ = (sel) => document.querySelector(sel);

const CUBEJS_CDN = new URL('../vendor/cubejs/cube.js', import.meta.url).href, SOLVE_CDN = new URL('../vendor/cubejs/solve.js', import.meta.url).href;   // 1.3.2

const WORKER_SRC = `
  importScripts('${CUBEJS_CDN}', '${SOLVE_CDN}');
  Cube.initSolver();
  postMessage({ type: 'ready' });
  onmessage = (e) => {
    try {
      const cube = Cube.fromString(e.data.facelets);
      const solution = cube.solve(e.data.maxDepth || 22);
      postMessage({ type: 'solution', id: e.data.id, solution });
    } catch (err) {
      postMessage({ type: 'error', id: e.data.id, error: String(err && err.message || err) });
    }
  };
`;

let editor = null;
let solutionPlayer = null;
let worker = null;
let workerReady = false;
let solveSeq = 0;
let initialized = false;

function setStatus(text, cls = '') {
  const el = $('#solverStatus');
  el.textContent = text;
  el.className = 'solver-status ' + cls;
}

function startWorker() {
  if (worker) return;
  setStatus('Loading Kociemba tables…', 'busy');
  try {
    const blob = new Blob([WORKER_SRC], { type: 'application/javascript' });
    worker = new Worker(URL.createObjectURL(blob));
    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'ready') {
        workerReady = true;
        setStatus('Solver ready', 'ok');
      } else if (msg.type === 'solution' && msg.id === solveSeq) {
        showSolution(msg.solution);
      } else if (msg.type === 'error' && msg.id === solveSeq) {
        showError('Solver error: ' + msg.error);
      }
    };
    worker.onerror = (err) => {
      console.warn('solver worker failed', err);
      worker = null;
      workerReady = false;
      $('#btnSolve').disabled = false;
      setStatus('Solver failed to load (offline?) — will retry on Solve', 'err');
    };
  } catch (e) {
    setStatus('Solver unavailable: ' + e.message, 'err');
  }
}

function showSolution(solution) {
  const sol = solution.trim();
  const moves = sol ? sol.split(/\s+/).length : 0;
  $('#btnSolve').disabled = false;
  setStatus(moves ? `Solved in ${moves} moves` : 'Already solved!', 'ok');
  $('#solutionBox').classList.remove('hidden');
  $('#solutionText').textContent = sol || '(already solved)';
  $('#solutionMeta').textContent = moves ? `${moves} moves · Kociemba two-phase` : '';
  $('#solutionPlayer').classList.remove('hidden');
  // setup = inverse(solution) reproduces the painted state, then the solution plays out
  solutionPlayer.setAttribute('experimental-setup-alg', invertAlg(sol));
  solutionPlayer.setAttribute('alg', sol);
}

function showError(msg) {
  $('#btnSolve').disabled = false;
  setStatus(msg, 'err');
  clearSolution();
}

function doSolve() {
  const state = editor.getState();
  const check = validate(state);
  if (!check.ok) return showError(check.error);
  if (!worker) startWorker();
  if (!worker) return;
  solveSeq++;
  $('#btnSolve').disabled = true;
  setStatus(workerReady ? 'Solving…' : 'Loading Kociemba tables… first solve takes a few seconds', 'busy');
  worker.postMessage({ id: solveSeq, facelets: state.join('') });
}

function renderPalette() {
  const pal = $('#palette');
  pal.innerHTML = '';
  const counts = editor.colorCounts();
  for (const f of FACES) {
    const btn = document.createElement('button');
    btn.className = 'pal-swatch' + (editor.brush === f ? ' active' : '');
    btn.style.background = COLORS[f];
    btn.title = `paint ${COLOR_NAMES[f]}`;
    btn.innerHTML = `<span class="pal-count">${counts[f]}</span>`;
    btn.addEventListener('click', () => {
      editor.setBrush(f);
      renderPalette();
    });
    pal.appendChild(btn);
  }
}

function refreshScrambleSelect() {
  const sel = $('#solverScrambleSelect');
  sel.innerHTML = '<option value="">Load a 3×3 scramble…</option>';
  const cur = getCurrentScramble();
  if (cur) {
    const opt = document.createElement('option');
    opt.value = cur;
    opt.textContent = '⏱ Current timer scramble';
    sel.appendChild(opt);
  }
  const solves = sessionList().filter((x) => x.event === '333' && !x.sub).flatMap((x) => x.solves.map((s, i) => ({ s, n: i + 1 })));
  solves.sort((a, b) => b.s.ts - a.s.ts).slice(0, 30).forEach(({ s, n }) => {
    if (!s.scr) return;
    const opt = document.createElement('option');
    opt.value = s.scr;
    opt.textContent = `#${n} · ${fmtSolve(s)} · ${s.scr.slice(0, 30)}…`;
    sel.appendChild(opt);
  });
}

function clearSolution() {
  $('#solutionBox').classList.add('hidden');
  $('#solutionPlayer').classList.add('hidden');
}

export function activateSolver() {
  if (initialized) {
    refreshScrambleSelect();
    return;
  }
  initialized = true;
  editor = new CubeEditor($('#editorScene'), { onChange: renderPalette });
  solutionPlayer = createPlayer($('#solutionPlayer'), { puzzle: '3x3x3', background: 'none' });
  renderPalette();
  refreshScrambleSelect();
  startWorker();

  $('#btnSolve').addEventListener('click', doSolve);
  $('#btnSolved').addEventListener('click', () => { editor.setState(SOLVED); clearSolution(); });
  $('#btnClear').addEventListener('click', () => {
    const blank = new Array(54).fill(null);
    for (let f = 0; f < 6; f++) blank[f * 9 + 4] = FACES[f]; // centers stay fixed
    editor.setState(blank);
    clearSolution();
  });
  $('#solverScrambleSelect').addEventListener('change', (e) => {
    if (!e.target.value) return;
    try {
      editor.setState(stateAfter(e.target.value));
      clearSolution();
      if (workerReady) setStatus('Scramble loaded — hit Solve');
    } catch (err) {
      toast(err.message);
    }
    e.target.value = '';
  });
  $('#btnCopySolution').addEventListener('click', () => {
    copyText($('#solutionText').textContent, 'Solution copied');
  });

  // dev hooks for automated testing
  window.__cubelab = { editor, doSolve, stateAfter, validate };
}
