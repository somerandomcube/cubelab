// FTO Lab page logic: wires the WebGL viewer to the Bencisco solver worker.

import * as C from './core.js';
import { FTOViewer } from './viewer.js';
import { copyText } from '../state.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// solver worker (cancel = terminate + respawn; tables rebuild in ~0.3 s)
// ---------------------------------------------------------------------------
class SolverWorker {
  constructor() {
    this.reqId = 0;
    this.pending = new Map(); // reqId → {resolve, reject, onProgress}
    this.onReady = null;
    this.onError = null;
    this.ready = false;
    this.spawn();
  }
  spawn() {
    this.ready = false;
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || 'worker error'));
      this.pending.clear();
      if (this.onError) this.onError(e.message || 'worker error');
    };
    this.worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'progress') {
        const p = this.pending.get(m.reqId);
        if (p && p.onProgress) p.onProgress(m);
      } else if (m.type === 'ready') {
        this.ready = true;
        if (this.onReady) this.onReady(m.stats);
      } else if (m.type === 'error') {
        const p = m.reqId !== undefined && this.pending.get(m.reqId);
        if (p) { this.pending.delete(m.reqId); p.reject(new Error(m.message)); }
        else if (this.onError) this.onError(m.message);
      } else {
        const p = this.pending.get(m.reqId);
        if (p) { this.pending.delete(m.reqId); p.resolve(m); }
      }
    };
    this.worker.postMessage({ type: 'init' });
  }
  request(msg, { onProgress } = {}) {
    const reqId = ++this.reqId;
    return new Promise((resolve, reject) => {
      this.pending.set(reqId, { resolve, reject, onProgress });
      this.worker.postMessage({ ...msg, reqId });
    });
  }
  cancel() {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('canceled'));
    this.pending.clear();
    this.spawn();
  }
}

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------
const viewer = new FTOViewer($('ftoCanvas'), { labels: true });
const solver = new SolverWorker();

let perm = C.identityPerm();   // ground truth (facelet permutation from solved)
let busy = false;              // a solve is running
let solution = null;           // {moves, basePerm, pos, stale, labels, notation}
let pendingOps = [];           // expected playback ops for queued viewer moves
let playTimer = null;

const fmtInt = (n) => n.toLocaleString('en-US');

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------
function setBusy(b) {
  busy = b;
  refreshControls();
}
function refreshControls() {
  for (const id of ['btnRandomMoves', 'btnApply', 'btnLoadRecon']) $(id).disabled = busy;
  $('btnSolve').disabled = !solver.ready || busy;
  $('btnCancel').disabled = !busy;
  for (const b of $('moveButtons').children) b.disabled = busy;
}
function setSolveStatus(text) { $('solveStatus').textContent = text; }

function updateSolvedBadge() {
  $('solvedBadge').classList.toggle('on', C.isSolvedAnyOrientation(C.stateOfPerm(perm)));
}

function renderSolution() {
  const box = $('solutionBox');
  if (!solution) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const holder = $('solutionMoves');
  holder.classList.toggle('stale', !!solution.stale);
  holder.innerHTML = '';
  solution.moves.forEach((m, i) => {
    if (solution.labels && solution.labels[i]) {
      const lab = document.createElement('span');
      lab.className = 'stage-label';
      lab.textContent = solution.labels[i];
      holder.appendChild(lab);
    }
    const s = document.createElement('span');
    s.className = 'tok' + (C.isRotationMove(m) ? ' rot' : '')
      + (i < solution.pos ? ' done' : '') + (i === solution.pos ? ' cur' : '');
    s.textContent = C.MOVE_NAMES[m];
    s.title = `jump to move ${i + 1}`;
    s.onclick = () => jumpTo(i);
    holder.appendChild(s);
  });
}

// ---------------------------------------------------------------------------
// viewer callbacks / manual turns
// ---------------------------------------------------------------------------
viewer.onMoveApplied = (m) => {
  perm = C.compose(perm, C.movePerm[m]);
  const op = pendingOps.shift();
  if (solution && !solution.stale) {
    if (op === 'fwd') solution.pos++;
    else if (op === 'back') solution.pos--;
    else solution.stale = true;
    renderSolution();
  }
  updateSolvedBadge();
};
viewer.onFaceClick = (face, ccw) => {
  if (busy) return;
  viewer.enqueueMove(face * 2 + (ccw ? 1 : 0), turnDur());
};

const turnDur = () => Number($('speedSel').value) || 220;

{
  const grid = $('moveButtons');
  for (let m = 0; m < 16; m++) {
    const b = document.createElement('button');
    b.textContent = C.MOVE_NAMES[m];
    b.onclick = () => { if (!busy) viewer.enqueueMove(m, turnDur()); };
    grid.appendChild(b);
  }
}

// ---------------------------------------------------------------------------
// scramble controls
// ---------------------------------------------------------------------------
function resetPuzzle() {
  pendingOps = [];
  perm = C.identityPerm();
  viewer.setState(C.SOLVED_STATE);
  solution = null;
  renderSolution();
  updateSolvedBadge();
}
$('btnReset').onclick = () => { if (!busy) resetPuzzle(); };

function applyScramble(moves, animate = true) {
  resetPuzzle();
  if (animate && moves.length <= 60) {
    for (const m of moves) viewer.enqueueMove(m, 70);
  } else {
    perm = C.permOfMoves(moves);
    viewer.setState(C.stateOfPerm(perm));
    updateSolvedBadge();
  }
}
// recent scrambles, shared with the FTO Solver page's "Load an FTO scramble…"
function rememberScramble(scr) {
  try {
    const key = 'cubelab.fto.recent';
    const list = [scr, ...(JSON.parse(localStorage.getItem(key)) || []).filter((s) => s !== scr)].slice(0, 15);
    localStorage.setItem(key, JSON.stringify(list));
  } catch { /* storage unavailable */ }
}

$('btnApply').onclick = () => {
  try {
    applyScramble(C.parseMoves($('scrambleText').value));
    rememberScramble($('scrambleText').value.trim());
  } catch (e) {
    setSolveStatus(`⚠ ${e.message}`);
  }
};
$('btnCopyScramble').onclick = () => $('scrambleText').value.trim() && copyText($('scrambleText').value, 'Scramble copied');

// random-move scramble without immediate cancellations (X X, or X Y X with X∥Y)
function randomMoves(n) {
  const out = [];
  let last = -1, last2 = -1;
  while (out.length < n) {
    const m = Math.floor(Math.random() * 16), f = m >> 1;
    if (f === last) continue;
    if (f === last2 && C.OPPOSITE_FACE[f] === last) continue;
    out.push(m); last2 = last; last = f;
  }
  return out;
}
$('btnRandomMoves').onclick = () => {
  if (busy) return;
  const n = Math.max(1, Math.min(80, Number($('nMoves').value) || 40));
  const moves = randomMoves(n);
  $('scrambleText').value = C.formatMoves(moves);
  applyScramble(moves);
  rememberScramble(C.formatMoves(moves));
  setSolveStatus(`${n}-move scramble applied`);
};

// Load the box content (scramble or annotated reconstruction, // comments as
// stage labels) as a playback track starting from the CURRENT puzzle state.
function parseAnnotated(str) {
  const moves = [], labels = {};
  for (const rawLine of str.split('\n')) {
    const [movePart, ...rest] = rawLine.split('//');
    let ids = [];
    if (movePart.trim()) ids = C.parseMoves(movePart);
    const label = rest.join('//').trim().split(/[(:]/)[0].trim();
    if (ids.length && label) labels[moves.length] = label.slice(0, 20);
    moves.push(...ids);
  }
  return { moves, labels };
}
$('btnLoadRecon').onclick = () => {
  if (busy) return;
  stopPlayback();
  viewer.flush();
  try {
    const { moves, labels } = parseAnnotated($('scrambleText').value);
    if (!moves.length) { setSolveStatus('⚠ nothing to follow — the box is empty'); return; }
    solution = { moves, basePerm: perm.slice(), pos: 0, stale: false, labels, notation: $('scrambleText').value };
    renderSolution();
    $('solutionMeta').textContent = `${moves.length} moves loaded from the box — follows along from the current puzzle state`;
    setSolveStatus('reconstruction loaded — play or step through it below');
  } catch (e) {
    setSolveStatus(`⚠ ${e.message}`);
  }
};

// ---------------------------------------------------------------------------
// solving
// ---------------------------------------------------------------------------
$('btnSolve').onclick = async () => {
  stopPlayback();
  viewer.flush(); // make sure queued scramble/turn animations are all applied
  setBusy(true);
  solution = null;
  renderSolution();
  const t0 = performance.now();
  try {
    const res = await solver.request({
      type: 'solve', perm: perm.slice(), budgetMs: Number($('budgetSel').value),
    }, {
      onProgress: (p) => {
        const secs = ((performance.now() - t0) / 1000).toFixed(1);
        setSolveStatus(`solving${p.best ? ` · best so far ${p.best} moves` : ''} · ${secs}s`);
      },
    });
    // stage chips: token index → label shown before that token
    const labels = {};
    let idx = 0;
    if (res.inspectionCount) { labels[0] = 'inspection'; idx = res.inspectionCount; }
    for (const s of res.stages) {
      if (s.tokens > 0) { labels[idx] = s.name; idx += s.tokens; }
    }
    solution = { moves: res.moves, basePerm: perm.slice(), pos: 0, stale: false, labels, notation: res.notation };
    renderSolution();
    $('solutionMeta').textContent = res.length === 0 ? '' :
      `${res.length} moves (rotations not counted) · ${res.stages.map((s) => `${s.name} ${s.count}`).join(' · ')}` +
      ` · ${(res.ms / 1000).toFixed(1)}s, ${res.runs} attempts, ${fmtInt(res.nodes)} nodes`;
    setSolveStatus(res.length === 0 ? 'already solved ✓' : 'solution found — step through it below ✓');
  } catch (e) {
    if (e.message !== 'canceled') setSolveStatus(`⚠ ${e.message}`);
  }
  setBusy(false);
};

$('btnCancel').onclick = () => {
  if (!busy) return;
  solver.cancel();
  setBusy(false);
  setSolveStatus('canceled');
};

// ---------------------------------------------------------------------------
// solution playback
// ---------------------------------------------------------------------------
function stepForward() {
  if (!solution || solution.stale || solution.pos >= solution.moves.length || viewer.busy) return false;
  pendingOps.push('fwd');
  viewer.enqueueMove(solution.moves[solution.pos], turnDur());
  return true;
}
function stepBack() {
  if (!solution || solution.stale || solution.pos <= 0 || viewer.busy) return;
  pendingOps.push('back');
  viewer.enqueueMove(C.invertMove(solution.moves[solution.pos - 1]), turnDur());
}
function jumpTo(k) {
  if (!solution || solution.stale) return;
  stopPlayback();
  pendingOps = [];
  perm = solution.basePerm.slice();
  for (let i = 0; i < k; i++) perm = C.compose(perm, C.movePerm[solution.moves[i]]);
  solution.pos = k;
  viewer.setState(C.stateOfPerm(perm));
  renderSolution();
  updateSolvedBadge();
}
function stopPlayback() {
  if (playTimer) { clearInterval(playTimer); playTimer = null; $('btnPlay').textContent = '▶'; }
}
$('btnNext').onclick = () => { stopPlayback(); stepForward(); };
$('btnPrev').onclick = () => { stopPlayback(); stepBack(); };
$('btnFirst').onclick = () => jumpTo(0);
$('btnLast').onclick = () => solution && jumpTo(solution.moves.length);
$('btnPlay').onclick = () => {
  if (playTimer) { stopPlayback(); return; }
  if (!solution || solution.stale) return;
  if (solution.pos >= solution.moves.length) jumpTo(0);
  $('btnPlay').textContent = '⏸';
  playTimer = setInterval(() => {
    if (!solution || solution.stale || solution.pos >= solution.moves.length) { stopPlayback(); return; }
    stepForward();
  }, 40);
};
$('btnCopySolution').onclick = () => solution && copyText(solution.notation || C.formatMoves(solution.moves), 'Solution copied');

$('chkLabels').onchange = (e) => { viewer.labels = e.target.checked; };
window.__fto = { viewer }; // dev/debug handle

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------
solver.onReady = (stats) => {
  $('initStatus').textContent = `solver ready (${stats.buildMs} ms)`;
  $('initStatus').hidden = true; // ready is what everybody expects: only the wait and an error are worth saying
  setSolveStatus('Solver ready. Scramble, then Solve.');
  refreshControls();
};
solver.onError = (msg) => {
  $('initStatus').textContent = 'solver error';
  setSolveStatus(`⚠ ${msg}`);
};
updateSolvedBadge();
refreshControls();
