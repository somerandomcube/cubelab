// The Bluetooth cube on the timer page: the live 3D cube, following the scramble, starting and stopping
// by turning, recording every solve, and the split line under the time.

import * as C from './camera/cube/cube.js';
import * as hub from './smart/hub.js';
import { openConnect } from './smart/connect.js';
import { autoConnect, autoOn } from './smart/auto.js';
import { Guide, followHtml, fixHtml } from './smart/guide.js';
import { packSolve, analysisOf } from './smart/recon.js';
import { missedTurns, oneAway } from './smart/missed.js';
import { putRight } from './smart/level.js';
import { shortLabel } from './smart/steptable.js';
import { toast } from './state.js';
import { tapeOn } from './tape.js';
import { awake, touch, say } from './phone.js';

const CUBE3 = new Set(['333', '333oh', '333bf']);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (s) => document.querySelector(s);
let x = null, view = null, guide = null, turns = [], closing = null, replay = null;
let trail = [];        // every turn since the cube was last solved, scramble included
let holes = false;     // turns of this solve got lost for good
let said = false, idle = 0;
let mine = false;      // the cube is part of this go: it was scrambled, or connected when the clock started
let aside = 0;         // it connected in the middle of a go you started without it: leave that one alone
let paused = false;     // one pair is being done again (tape.js): its turns are not for the timer
let wasOn = false, away = false; // away: it was gone for a moment during this solve
const recorded = (turns, t0) => packSolve(turns, hub.gyroBetween(t0, t0 + turns[turns.length - 1].t));

const usable = () => !!x && !aside && !paused && hub.connected() && CUBE3.has(x.event());

export const smart = {
  ready: false, /** fingers on the cube on screen are turning it */ get byHand() { return hub.connected() && hub.cube.kind === 'virtual' && touch; }, get blind() { return !!x && x.event() === '333bf'; }, openConnect,
  /** does turning the cube start and stop the timer? */
  turnStarts: () => usable() && x.opts.startBy === 'turn' && x.opts.input === 'timer',
  load(alg) {
    this.ready = mine = false; x.els.fix.hidden = true; x.els.scramble.classList.remove('follow', 'ready');
    if (usable() && guide) guide.load(alg, hub.cube.state);
  },
  unload() { this.ready = false; if (guide) guide.seq++, guide.target = null, guide.path = null, guide.moves = []; if (x) x.els.fix.hidden = true; },
  /** the cube is needed for something else on this page for a while */
  pause(on) { if (on === paused) return; if (on) { this.unload(); x.els.scramble.classList.remove('follow', 'ready'); paused = true; } else { paused = false; if (x.scramble()) this.load(x.scramble()); } },
  started() { turns = []; closing = null; holes = away = false; mine = usable(); hideStrip(); },
  cancelled() { turns = []; if (x.scramble()) this.load(x.scramble()); },
  hint() { return usable() && this.turnStarts() && !x.solves().length && !this.ready ? 'scramble your cube to start' : null; },
  refresh() { paint(); },
  /** called with the finished solve, before it is saved */
  finish(solve) {
    clearTimeout(idle);
    if (!usable() || !turns.length) return;
    const pen = solve.pen, solved = C.isSolved(hub.cube.state), miss = solved || smart.blind ? null : whatItMissed();
    const keep = () => { if (!holes) solve.bt = recorded(turns, x.timer.t0()); };
    if (miss) { // you stopped the clock, and the cube is solved if it missed a turn: believe you
      for (const g of miss) if (g.at !== null) putBack(g);
      if (smart.turnStarts()) solve.ms = Math.round(turns[turns.length - 1].t);
      keep(); hub.markSolved();
      toast(miss.length ? `The cube missed ${miss.map((g) => g.m).reverse().join(' and ')}. Counted as solved.` : 'Counted as solved', { label: miss.last ? 'Make it +2' : 'Make it DNF', run: () => x.patch(solve.id, { pen: miss.last ? 2 : 'dnf' }) });
    } else if (!solved) {
      const at = hub.cube.lastMove;
      solve.pen = pen === 'dnf' ? pen : !smart.blind && oneAway(hub.cube.state) ? 2 : 'dnf';
      closing = { id: solve.id, pen, turns, t0: x.timer.t0(), at: x.timer.t0() + solve.ms, until: performance.now() + 2500 };  // the last turns can still be in the air
      toast(solve.pen === 2 ? 'One turn away: +2' : 'The cube says it isn’t solved: DNF', { label: 'It is solved', run: () => { closing = null; x.patch(solve.id, { pen }); if (hub.cube.lastMove === at) hub.markSolved(); } });
    }
    if (!miss) keep();
    showStrip(solve);
  },
  /** you say the cube in your hands is solved; during a solve that stops the clock at your last turn */
  async itIsSolved() {
    if (usable() && x.timer.running() && turns.length) { said = true; try { x.timer.stop(hub.cube.lastMove); } finally { said = false; } return; }
    toast((await hub.markSolved()) ? 'The cube is set to solved' : 'The cube didn’t take it. Turn a layer and try again.');
  },
  showSolve,
};

/** The turns the cube must have missed if it really is solved now: [{ at: place in this solve (null: before it), m }], or null */
function whatItMissed(max = 2) {
  const s = hub.cube.state, last = oneAway(s);
  // with the clock run by the cube, one turn from solved can't be a +2: it would still be running for you
  if (last) return said || smart.turnStarts() ? Object.assign([{ at: turns.length, m: last }], { last: true }) : null;
  const before = trail.length - turns.length, miss = before < 0 ? null : missedTurns(s, trail, max);
  return miss ? miss.map((g) => ({ ...g, at: g.at < before ? null : g.at - before })).reverse() : said ? [] : null;
}
function putBack({ at, m }) {
  const a = turns[at - 1], b = turns[at], t = a && b ? (a.t + b.t) / 2 : (a || b).t, q = (a || b).q;
  turns.splice(at, 0, ...(m[1] === '2' ? [m[0], m[0]] : [m]).map((k) => ({ m: k, t, q })));
}
/** Nothing moved for a while in a running solve. Did the cube miss a turn? Then it waits for a "solved" that never comes. */
function stuck() {
  if (!usable() || !x.timer.running() || !smart.turnStarts() || smart.blind || !turns.length || !whatItMissed(1)) return;
  x.els.hint.textContent = `Solved already? ${say('Press any key', 'Tap the screen')}: the cube missed a turn`; x.els.hint.dataset.stuck = '1';
}

function onMove(e) {
  if (view) view.turn(e.m);
  if (C.isSolved(e.state)) trail = []; else trail.push(e.m);
  clearTimeout(idle); if (x.els.hint.dataset.stuck) { delete x.els.hint.dataset.stuck; x.els.hint.textContent = ''; }
  if (!usable()) return;
  const t = x.timer;
  if (t.running()) {
    turns.push({ m: e.m, t: Math.max(0, e.t - t.t0()), q: e.q });
    if (!smart.turnStarts()) return;
    if (smart.blind && turns.length === 1) t.split(e.t);
    if (C.isSolved(e.state)) t.stop(e.t); else idle = setTimeout(stuck, 1500);
    return;
  }
  if (closing && performance.now() < closing.until && e.t <= closing.at + 60) {
    closing.turns.push({ m: e.m, t: Math.max(closing.turns[closing.turns.length - 1].t, e.t - closing.t0), q: e.q });
    if (C.isSolved(e.state)) { x.patch(closing.id, { pen: closing.pen, ...(holes ? {} : { bt: recorded(closing.turns, closing.t0) }) }); closing = null; toast('Solved: the last turns came in late'); }
  }
  if (smart.ready && smart.turnStarts() && !smart.blind && t.canStart()) { t.start(e.t); turns.push({ m: e.m, t: 0, q: e.q }); return; }
  if (guide) guide.move(e.m, e.state);
}

function onGuide(g) {
  const { scramble: box, fix } = x.els;
  const was = smart.ready; smart.ready = g.ready; if (g.ready) mine = true;
  box.classList.add('follow'); box.classList.toggle('ready', g.ready); box.classList.remove('pending');
  box.innerHTML = followHtml(g, x.scramble() || '');
  fix.innerHTML = fixHtml(g); fix.hidden = !fix.innerHTML;
  if (g.ready && !was) { hub.settle(); x.timer.scrambled(); } else if (!g.ready && was) x.timer.unscrambled();
}

// ---------------------------------------------------------------- the live cube
async function paint() {
  if (!x) return;
  const on = hub.connected() && !aside, stage = $('#cubeStage');
  stage.hidden = !on; document.body.classList.toggle('cube-on', on);
  $('#btnCube').classList.toggle('on', on); $('#btnCube').setAttribute('aria-pressed', on);
  if (!on) return;
  if (!view) {
    const { CubeView } = await import('./smart/view3d.js');
    if (!view) { try { view = new CubeView($('#cubeView')); } catch { stage.hidden = true; return; } view.live = true; view.set(hub.cube.state); if (hub.cube.q) view.orient(hub.cube.q, true); }
  }
  view.dirty = true;
  $('#cubeInfo').textContent = [hub.cube.name, hub.cube.battery != null && `${hub.cube.battery}%`].filter(Boolean).join(' · ');
  $('#btnStraight').hidden = hub.cube.kind === 'virtual' || !hub.cube.hasGyro;
}

// ---------------------------------------------------------------- the split line under the time
let stripFor = null, stripAs = '';
const asShown = (s) => `${s.pen === 'dnf'} ${s.bt ? s.bt.m.length : 0} ${s.ms}`;
function hideStrip() { stripFor = null; const el = $('#solveStrip'); el.hidden = true; el.innerHTML = ''; }
async function showStrip(solve) {
  if (tapeOn() && !smart.blind) { if (solve.pen !== 'dnf') analysisOf(solve).then(() => putRight(solve)).catch(() => {}); return; } // the tape says it (tape.js)
  const as = stripAs = asShown(solve); stripFor = solve.id; const el = $('#solveStrip'), gone = () => stripFor !== solve.id || stripAs !== as;
  let html = '';
  if (smart.blind) { const { blindLine } = await import('./smart/bldcheck.js'); html = await blindLine(solve).catch((e) => { console.error(e); return ''; }); } else {
    const a = solve.pen === 'dnf' ? null : await analysisOf(solve);
    putRight(solve);
    html = a && a.steps.length ? stripHtml(a) : solve.pen === 'dnf' ? '' : `<div class="st-sum">${solve.bt ? 'No step times: this solve couldn’t be read' : 'No step times: some turns of this solve got lost'}</div>`;
  }
  if (gone()) return;
  el.innerHTML = html; el.hidden = !html; if (!html) return;
  el.onclick = (e) => { if (e.target.closest('a')) return; const i = x.solves().findIndex((s) => s.id === solve.id); if (i >= 0) document.querySelector(`#solvesList .cs-row[data-i="${i}"] .t`)?.click(); };
  if (smart.blind || solve.pen === 'dnf' || !x.opts.tips) return;
  const { tipsOf, tipHtml } = await import('./smart/report.js'), t = await tipsOf(solve, x.solves(), 1).catch((e) => { console.error(e); return null; });
  if (t && t.list.length && !gone()) el.insertAdjacentHTML('beforeend', `<div class="st-tip"><b>Biggest loss</b> ${tipHtml(t.list[0])}</div>`);
}
/** the solve under the time was corrected, deleted, or you went to another session */
function checkStrip() { if (!stripFor) return; const s = x.solves().find((o) => o.id === stripFor); if (!s) hideStrip(); else if (asShown(s) !== stripAs) showStrip(s); }
function stripHtml(a) {
  const groups = []; for (const s of a.steps) { const k = s.kind === 'auf' ? (groups.at(-1) || {}).k : s.kind, last = groups.at(-1); if (last && last.k === k) last.ms += s.time; else groups.push({ k, name: { f2l: 'F2L', lse: 'LSE', fb: '1st block', sb: '2nd block' }[k] || shortLabel(s.label), ms: s.time }); }
  return `<div class="st-bar">${groups.map((g) => `<span class="k-${g.k}" style="flex:${Math.max(6, Math.round(100 * g.ms / a.total))}"><b>${esc(g.name)}</b> ${(g.ms / 1000).toFixed(2)}</span>`).join('')}</div><div class="st-sum">${a.stm} turns · ${a.tps.toFixed(1)} tps · ${(a.pause / 1000).toFixed(2)} s between steps</div>`;
}

// ---------------------------------------------------------------- in the solve window
async function showSolve(el, solve) {
  if (replay) { replay.destroy(); replay = null; }
  el.hidden = !solve.bt; el.innerHTML = ''; if (!solve.bt) return;
  const blind = x.event() === '333bf'; let lead = ''; if (blind) { const m = await import('./smart/bldcheck.js'); lead = await m.blindReport(solve).catch((e) => { console.error(e); return ''; }); }
  const { mountReport } = await import('./smart/report.js'); replay = await mountReport(el, solve, { lead, blind, others: x.solves(), event: x.event() });
}

export function initSmart(ctx) {
  x = ctx; x.els.fix = $('#scrFix');
  guide = new Guide(onGuide);
  hub.on('move', onMove);
  for (const e of ['solves-changed', 'session-changed']) document.addEventListener(e, checkStrip);
  hub.on('gyro', (q) => view && view.orient(q));
  // the cube's state changed without turns we know: turns were lost for good, or you said it is solved
  hub.on('state', (s) => {
    if (view) view.set(s); trail = []; holes = true;
    if (!usable()) return;
    if (x.timer.running()) { if (smart.turnStarts() && C.isSolved(s)) { x.timer.stop(); toast(away ? 'The cube was gone for a moment, so this time can be a few seconds too long' : 'Some turns got lost on the way, so this time can be up to 2 seconds long'); } return; }
    if (closing && performance.now() < closing.until && C.isSolved(s)) { x.patch(closing.id, { pen: closing.pen }); closing = null; }
    if (x.scramble()) smart.load(x.scramble());
  });
  hub.on('battery', paint);
  hub.on('status', (c) => {
    awake('cube', c.status === 'on');
    if (c.status === 'on' && x.timer.busy() && !mine) { // nothing on screen moves either, until you're done
      clearInterval(aside); aside = setInterval(() => { if (x.timer.busy()) return; clearInterval(aside); aside = 0; paint(); if (usable() && x.scramble()) smart.load(x.scramble()); }, 150);
    } else paint();
    const lost = wasOn && c.status === 'off'; wasOn = c.status === 'on'; if (lost) away = true;
    if (c.status === 'off') { clearInterval(aside); aside = 0; smart.unload(); x.els.scramble.classList.remove('follow', 'ready'); if (x.scramble()) x.els.scramble.textContent = x.scramble(); if (lost && mine && x.timer.running()) toast(autoOn() ? `The cube disconnected. Keep turning and it comes back, or ${say('press any key', 'tap')} to stop.` : `The cube disconnected. ${say('Press any key', 'Tap')} to stop the timer.`); }
  });
  autoConnect({ when: () => CUBE3.has(x.event()), busy: () => x.timer.busy() });
  $('#btnStraight').addEventListener('click', (e) => { e.currentTarget.blur(); toast(hub.recentre() ? 'Gyro straightened' : 'No gyro data yet'); });
  $('#btnIsSolved').addEventListener('click', (e) => { e.currentTarget.blur(); smart.itIsSolved(); });
  $('#solveDialog').addEventListener('close', () => { if (replay) { replay.destroy(); replay = null; } });
}
