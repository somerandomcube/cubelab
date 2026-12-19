// The Bluetooth cube on the timer page: the live 3D cube, following the scramble, starting and stopping
// by turning, recording every solve, and the split line under the time.

import * as C from './camera/cube/cube.js';
import * as hub from './smart/hub.js';
import { openConnect } from './smart/connect.js';
import { Guide, followHtml, fixHtml } from './smart/guide.js';
import { packTurns, packHold, analysisOf, turnsOf, scrambledState } from './smart/recon.js';
import { stepTable, shortLabel } from './timer-tools.js';
import { toast } from './state.js';

const CUBE3 = new Set(['333', '333oh', '333bf']);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (s) => document.querySelector(s);
let x = null, view = null, guide = null, turns = [], closing = null, lock = null, replay = null;

const usable = () => !!x && hub.connected() && CUBE3.has(x.event());

export const smart = {
  ready: false, get blind() { return !!x && x.event() === '333bf'; }, openConnect,
  /** does turning the cube start and stop the timer? */
  turnStarts: () => usable() && x.opts.startBy === 'turn' && x.opts.input !== 'typing',
  load(alg) {
    this.ready = false; x.els.fix.hidden = true; x.els.scramble.classList.remove('follow', 'ready');
    if (usable() && guide) guide.load(alg, hub.cube.state);
  },
  unload() { this.ready = false; if (guide) guide.seq++, guide.target = null, guide.path = null, guide.moves = []; if (x) x.els.fix.hidden = true; },
  started() { turns = []; closing = null; hideStrip(); },
  cancelled() { turns = []; if (x.scramble()) this.load(x.scramble()); },
  hint() { return usable() && this.turnStarts() && !x.solves().length && !this.ready ? 'scramble your cube to start' : null; },
  refresh() { paint(); },
  /** called with the finished solve, before it is saved */
  finish(solve) {
    if (!usable() || !turns.length) return;
    const state = hub.cube.state, pen = solve.pen;
    solve.bt = { m: packTurns(turns), h: packHold(turns) };
    if (!C.isSolved(state)) {
      solve.pen = pen === 'dnf' ? pen : !smart.blind && oneTurnAway(state) ? 2 : 'dnf';
      closing = { id: solve.id, pen, turns, until: performance.now() + 500 };  // the last turns can still be in the air
      toast(solve.pen === 2 ? 'One turn away: +2' : 'The cube isn’t solved: DNF');
    }
    showStrip(solve);
  },
  showSolve,
};

const oneTurnAway = (s) => [...'URFDLB'].some((f) => [1, 2, 3].some((a) => C.isSolved(C.apply(s, f, a))));

function onMove(e) {
  if (view) view.turn(e.m);
  if (!usable()) return;
  const t = x.timer;
  if (t.running()) {
    turns.push({ m: e.m, t: Math.max(0, e.t - t.t0()), q: e.q });
    if (!smart.turnStarts()) return;
    if (smart.blind && turns.length === 1) t.split(e.t);
    if (C.isSolved(e.state)) t.stop(e.t);
    return;
  }
  if (closing && performance.now() < closing.until) {
    closing.turns.push({ m: e.m, t: closing.turns[closing.turns.length - 1].t + 60, q: e.q });
    if (C.isSolved(e.state)) { x.patch(closing.id, { pen: closing.pen, bt: { m: packTurns(closing.turns), h: packHold(closing.turns) } }); closing = null; }
  }
  if (smart.ready && smart.turnStarts() && !smart.blind && t.canStart()) { t.start(e.t); turns.push({ m: e.m, t: 0, q: e.q }); return; }
  if (guide) guide.move(e.m, e.state);
}

function onGuide(g) {
  const { scramble: box, fix } = x.els;
  const was = smart.ready; smart.ready = g.ready;
  box.classList.add('follow'); box.classList.toggle('ready', g.ready); box.classList.remove('pending');
  box.innerHTML = followHtml(g, x.scramble() || '');
  fix.innerHTML = fixHtml(g); fix.hidden = !fix.innerHTML;
  if (g.ready && !was) { hub.settle(); x.timer.scrambled(); } else if (!g.ready && was) x.timer.unscrambled();
}

// ---------------------------------------------------------------- the live cube
async function paint() {
  if (!x) return;
  const on = hub.connected(), stage = $('#cubeStage');
  stage.hidden = !on; document.body.classList.toggle('cube-on', on);
  $('#btnCube').classList.toggle('on', on); $('#btnCube').setAttribute('aria-pressed', on);
  if (!on) return;
  if (!view) {
    const { CubeView } = await import('./smart/view3d.js');
    if (!view) { try { view = new CubeView($('#cubeView')); } catch { stage.hidden = true; return; } view.set(hub.cube.state); if (hub.cube.q) view.orient(hub.cube.q, true); }
  }
  view.dirty = true;
  $('#cubeInfo').textContent = [hub.cube.name, hub.cube.battery != null && `${hub.cube.battery}%`].filter(Boolean).join(' · ');
  $('#btnStraight').hidden = hub.cube.kind === 'virtual' || !hub.cube.hasGyro;
}
async function awake(on) { try { if (on && !lock && navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); else if (!on && lock) { await lock.release(); lock = null; } } catch { lock = null; } }

// ---------------------------------------------------------------- the split line under the time
let stripFor = null;
function hideStrip() { stripFor = null; const el = $('#solveStrip'); el.hidden = true; el.innerHTML = ''; }
async function showStrip(solve) {
  stripFor = solve.id; const el = $('#solveStrip');
  let html = '';
  if (smart.blind) { const { blindLine } = await import('./smart/bldcheck.js'); html = await blindLine(solve).catch((e) => { console.error(e); return ''; }); } else {
    const a = solve.pen === 'dnf' ? null : await analysisOf(solve);
    if (a) html = stripHtml(a);
  }
  if (stripFor !== solve.id || !html) return;
  el.innerHTML = html; el.hidden = false; el.onclick = () => { const i = x.solves().findIndex((s) => s.id === solve.id); if (i >= 0) document.querySelector(`#solvesList .cs-row[data-i="${i}"] .t`)?.click(); };
}
function stripHtml(a) {
  const groups = []; for (const s of a.steps) { const k = s.kind === 'f2l' ? 'f2l' : s.kind === 'cross' ? 'cross' : s.kind === 'auf' ? (groups.at(-1) || {}).k : s.kind, last = groups.at(-1); if (last && last.k === k) last.ms += s.time; else groups.push({ k, name: k === 'f2l' ? 'F2L' : shortLabel(s.label), ms: s.time }); }
  return `<div class="st-bar">${groups.map((g) => `<span class="k-${g.k}" style="flex:${Math.max(0.06, g.ms / a.total)}"><b>${esc(g.name)}</b> ${(g.ms / 1000).toFixed(2)}</span>`).join('')}</div><div class="st-sum">${a.stm} turns · ${a.tps.toFixed(1)} tps · ${(a.pause / 1000).toFixed(2)} s waiting</div>`;
}

// ---------------------------------------------------------------- in the solve window
async function showSolve(el, solve) {
  if (replay) { replay.destroy(); replay = null; }
  el.hidden = !solve.bt; el.innerHTML = ''; if (!solve.bt) return;
  const blind = x.event() === '333bf', a = blind ? null : await analysisOf(solve);
  let check = ''; if (blind) { const m = await import('./smart/bldcheck.js'); check = await m.blindReport(solve).catch((e) => { console.error(e); return ''; }); }
  el.innerHTML = `${check}${a && a.steps.length ? stepTable(a) + `<pre class="sd-alg">${esc(a.alg)}</pre>` : ''}<div class="sd-replay"></div><div class="btn-row"><button type="button" class="btn sm" data-replay>Watch it again</button>${a ? '<button type="button" class="btn ghost sm" data-copy>Copy reconstruction</button>' : ''}</div>`;
  el.querySelector('[data-copy]')?.addEventListener('click', () => { navigator.clipboard.writeText(`${solve.scr}\n\n${a.alg}`); toast('Copied'); });
  el.querySelector('[data-replay]').addEventListener('click', async (e) => {
    e.target.remove(); const { mountReplay } = await import('./smart/replay.js');
    replay = mountReplay(el.querySelector('.sd-replay'), { state: scrambledState(solve.scr), turns: turnsOf(solve) });
  });
}

export function initSmart(ctx) {
  x = ctx; x.els.fix = $('#scrFix');
  guide = new Guide(onGuide);
  hub.on('move', onMove);
  hub.on('gyro', (q) => view && view.orient(q));
  hub.on('state', (s) => { if (view) view.set(s); if (usable() && !x.timer.running() && x.scramble()) smart.load(x.scramble()); });
  hub.on('battery', paint);
  hub.on('status', (c) => {
    paint(); awake(c.status === 'on');
    if (c.status === 'off') { smart.unload(); x.els.scramble.classList.remove('follow', 'ready'); if (x.scramble()) x.els.scramble.textContent = x.scramble(); if (x.timer.running()) toast('The cube disconnected. Press any key to stop the timer.'); }
  });
  $('#btnStraight').addEventListener('click', (e) => { e.currentTarget.blur(); toast(hub.recentre() ? 'Gyro straightened' : 'No gyro data yet'); });
  $('#solveDialog').addEventListener('close', () => { if (replay) { replay.destroy(); replay = null; } });
}
