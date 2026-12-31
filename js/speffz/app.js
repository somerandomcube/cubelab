// Speffz trainer: drill which letter every corner and edge sticker has, both ways round.
//
// "Sticker → letter": a sticker is marked on the cube, name its letter.
// "Letter → sticker": a letter is shown, tap the sticker that has it.
// Easy asks only the first letter of each face; Medium uses a solved cube; Hard a scrambled
// cube, so the letter comes from the sticker's colours (as in a real memo); Expert also greys
// out one sticker of every corner. Questions come in sets; weak stickers come up more often.
// Letters come from the BLD engine's Speffz table (js/bld/pieces.js), so they match the BLD
// Memo page. Corners are shown in lower case, edges in upper case. Stats live in this browser.

import {
  SPEFFZ, SPEFFZ_ORDER, SLOT_BY_NAME, TYPE, PIECE, stickerName, sameP, piecesOf, makeLettering,
  COLOR_HEX, COLOR_LIST, OPPOSITE, faceColors,
} from '../bld/pieces.js';
import { FACES, applyMoves, identity } from '../bld/cube.js';
import { say as says } from '../phone.js';
import { cubeSVG, netSVG, netCell, HOME_VIEW, CORNER_VIEWS, dirOf, facing } from './views.js';

const $ = (id) => document.getElementById(id);
const STORE = 'cubelab.speffz.v1';
const BLD_STORE = 'cubelab.bld.v1';
const HIST_MAX = 4000;
const TYPES = ['e', 'c'];
const TNAME = { e: 'edge', c: 'corner' };
const MODES = { letter: 'Sticker → letter', sticker: 'Letter → sticker' };
const GREY = '#2b303b';
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const secs = (ms) => (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + 's';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function load(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }

// ------------------------------------------------------------------ settings & storage

const bld = load(BLD_STORE) || {};
const saved = load(STORE) || {};
const DEFAULTS = {
  onboarded: false, mode: 'letter', pieces: 'all', level: 'medium', setLen: 10, endless: false,
  wMiss: 3, wSlow: 1.5, wFew: 2, volume: 0.5, colourBy: 'acc',
  skipBuf: false, mine: false, holdTop: bld.holdTop || 'white', holdFront: bld.holdFront || 'green',
};
const settings = { ...DEFAULTS, ...(saved.settings || {}) };
if (settings.pieces === 'both') settings.pieces = 'all';
if (!['easy', 'medium', 'hard', 'expert'].includes(settings.level)) settings.level = 'medium';
delete settings.view;
const stats = saved.stats && typeof saved.stats === 'object' ? saved.stats : {};
let saveFailed = false;
function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ settings, stats })); saveFailed = false; } catch { saveFailed = true; }
}

const okScheme = (s) => typeof s === 'string' && [...s].length === 24 && new Set([...s]).size === 24;
const MY = okScheme(bld.lettersC) && okScheme(bld.lettersE) && (bld.lettersC !== SPEFFZ || bld.lettersE !== SPEFFZ)
  ? { c: bld.lettersC, e: bld.lettersE } : null;
const useMine = () => !!(settings.mine && MY);
const scheme = () => (useMine() ? MY : { c: SPEFFZ, e: SPEFFZ });
const schemeId = () => (useMine() ? 'mine:' + MY.c + '|' + MY.e : 'speffz');
const chars = (t) => [...scheme()[t]];
// corners in lower case, edges in upper case (own schemes are shown as typed)
const disp = (t, ch) => (useMine() ? ch : t === 'c' ? ch.toLowerCase() : ch.toUpperCase());

const BUFFERS = {
  c: SLOT_BY_NAME.has(bld.cBuffer) ? bld.cBuffer : 'UBL',
  e: SLOT_BY_NAME.has(bld.eBuffer) ? bld.eBuffer : 'DF',
};
const bufSlots = new Set();
for (const t of TYPES) {
  const s = SLOT_BY_NAME.get(BUFFERS[t]);
  for (let i = 0; i < 54; i++) if (sameP(i, s)) bufSlots.add(i);
}

let lettering = makeLettering(scheme());

// ------------------------------------------------------------------ items & stats

const activeTypes = () => (settings.pieces === 'all' ? TYPES : [settings.pieces]);
const scrambled = () => settings.level === 'hard' || settings.level === 'expert';
const inPool = (t, i) => (settings.level !== 'easy' || i % 4 === 0)
  && !(settings.skipBuf && bufSlots.has(SPEFFZ_ORDER[t][i]));
const itemOf = (t, i) => ({ id: t + i, t, i, home: SPEFFZ_ORDER[t][i], letter: chars(t)[i] });
function pool() {
  const out = [];
  for (const t of activeTypes()) for (let i = 0; i < 24; i++) if (inPool(t, i)) out.push(itemOf(t, i));
  return out;
}

function schemeStats() { return (stats[schemeId()] ||= {}); }
function statTable(mode = settings.mode) { return (schemeStats()[mode] ||= {}); }
function history() { return (schemeStats().hist ||= []); }

// e: running miss rate (0..1), t: running time of right answers in ms, n: times asked
const slowMs = (mode = settings.mode) => (mode === 'letter' ? 1500 : 2500);
const missScore = (s) => (s && s.n ? s.e : 0);
const slowScore = (s, mode) => (s && s.n ? (s.t ? clamp(s.t / slowMs(mode) - 1, 0, 1) : 1) : 0);
const fewScore = (s) => clamp((5 - (s ? s.n : 0)) / 5, 0, 1);
function weight(s) {
  return (1 + settings.wMiss * missScore(s)) * (1 + settings.wSlow * slowScore(s)) * (1 + settings.wFew * fewScore(s));
}

let lastId = null;
function chances() {
  const items = pool();
  const table = statTable();
  const w = items.map((it) => weight(table[it.id]));
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  return items.map((it, k) => ({ it, p: w[k] / sum }));
}
function pick() {
  const all = chances();
  const list = all.length > 1 ? all.filter((x) => x.it.id !== lastId) : all;
  const sum = list.reduce((a, x) => a + x.p, 0);
  let r = Math.random() * sum;
  for (const x of list) { r -= x.p; if (r < 0) return x.it; }
  return list[list.length - 1].it;
}

function record(it, ok, ms) {
  const table = statTable();
  const s = (table[it.id] ||= { n: 0, e: 0, t: 0 });
  s.e = s.n ? s.e * 0.7 + (ok ? 0 : 0.3) : ok ? 0 : 1;
  s.n++;
  s.lastWrong = !ok;
  if (ok) { const m = Math.min(ms, 15000); s.t = s.t ? Math.round(s.t * 0.7 + m * 0.3) : Math.round(m); }
  const h = history();
  h.push({ m: settings.mode, t: it.t, ok: ok ? 1 : 0, ms: Math.round(Math.min(ms, 30000)) });
  if (h.length > HIST_MAX) h.splice(0, h.length - HIST_MAX);
  save();
}

// ------------------------------------------------------------------ cube state

const FACE_MOVES = ['U', 'D', 'R', 'L', 'F', 'B'];
const AXIS_OF = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
function scrambleState() {
  const toks = [];
  while (toks.length < 25) {
    const f = FACE_MOVES[Math.floor(Math.random() * 6)];
    const a = toks[toks.length - 1], b = toks[toks.length - 2];
    if (a && a[0] === f) continue;
    if (a && b && AXIS_OF[a[0]] === AXIS_OF[f] && AXIS_OF[b[0]] === AXIS_OF[f]) continue;
    toks.push(f + ['', '2', "'"][Math.floor(Math.random() * 3)]);
  }
  return applyMoves(identity(), toks);
}
// Expert: one sticker of every corner greyed out (never `keep`)
function hideCorners(keep) {
  const out = new Set();
  for (const pc of piecesOf('c')) {
    const opts = pc.filter((s) => s !== keep);
    out.add(opts[Math.floor(Math.random() * opts.length)]);
  }
  return out;
}
const pieceSlots = (pos) => piecesOf(TYPE[pos])[PIECE[pos]];

function holdColors() {
  const fc = faceColors(settings.holdTop, settings.holdFront);
  return fc ? fc.colors : faceColors('white', 'green').colors;
}
const faceOf = (slot) => FACES[Math.floor(slot / 9)];

// ------------------------------------------------------------------ camera

let view = { ...HOME_VIEW };
let anim = null;
const angle = (a, b) => Math.acos(clamp(dot(dirOf(a), dirOf(b)), -1, 1));

// Nearest corner view that shows `need` (all of a piece on scrambled cubes, so its colours can be read).
function bestView(pos, needPiece) {
  const need = needPiece ? pieceSlots(pos).filter((s) => !(q && q.hidden.has(s))) : [pos];
  let cands = CORNER_VIEWS.filter((v) => need.every((s) => facing(s, v) > 0.1));
  if (!needPiece) { const up = cands.filter((v) => v.pitch > 0); if (up.length) cands = up; }
  if (!cands.length) cands = CORNER_VIEWS.filter((v) => facing(pos, v) > 0.1);
  return cands.reduce((a, b) => (angle(b, view) < angle(a, view) ? b : a));
}

// returns the time it takes, in ms
function animateTo(target) {
  anim = null;
  let dy = target.yaw - view.yaw;
  dy = ((dy + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  const from = { ...view };
  const to = { yaw: view.yaw + dy, pitch: target.pitch };
  const dist = Math.hypot(dy, to.pitch - from.pitch);
  if (dist < 1e-3) { view = to; drawCube(); return 0; }
  const dur = Math.round(Math.min(650, 260 + dist * 170));
  const t0 = performance.now();
  const id = {};
  anim = id;
  const finish = () => { if (anim !== id) return; anim = null; view = to; drawCube(); };
  const step = () => {
    if (anim !== id) return;
    const k = Math.min(1, (performance.now() - t0) / dur);
    if (k >= 1) { finish(); return; }
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    view = { yaw: from.yaw + (to.yaw - from.yaw) * e, pitch: from.pitch + (to.pitch - from.pitch) * e };
    drawCube();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  setTimeout(finish, dur + 120); // in case animation frames are paused
  return dur;
}

// ------------------------------------------------------------------ the set

let q = null; // { item, state, pos, hidden:Set, t0 }
let phase = 'ask'; // onboard | ask | pause | shown | summary
let marks = { brackets: [], crosses: [] };
let keyMarks = { good: null, bad: null };
let status = { main: '', sub: '', kind: '' };
let set = { results: [], replay: null };
const queue = [];
let timer = 0;

const setLen = () => (settings.endless ? 0 : clamp(Math.round(settings.setLen) || 10, 1, 500));

function newSet(replay = null) {
  set = { results: [], replay };
  next();
}

function next() {
  clearTimeout(timer);
  const len = set.replay ? set.replay.length : setLen();
  if (len && set.results.length >= len) { showSummary(); return; }
  let item = set.replay ? set.replay[set.results.length] : queue.shift() || pick();
  item = itemOf(item.t, item.i); // fresh letter (scheme may have changed)
  lastId = item.id;
  const state = scrambled() ? scrambleState() : identity();
  const pos = state.indexOf(item.home);
  q = { item, state, pos, hidden: new Set(), t0: 0 };
  if (settings.level === 'expert') q.hidden = hideCorners(settings.mode === 'letter' ? pos : -1);
  phase = 'ask';
  keyMarks = { good: null, bad: null };
  if (settings.mode === 'letter') {
    marks = { brackets: [{ slot: pos, cls: 'ask' }], crosses: [] };
    status = { main: 'Name the marked sticker', sub: '', kind: '' };
    q.t0 = performance.now() + 0.6 * animateTo(bestView(pos, scrambled()));
  } else {
    marks = { brackets: [], crosses: [] };
    status = { main: '', sub: '', kind: '' };
    q.t0 = performance.now() + 0.6 * animateTo(HOME_VIEW);
  }
  render();
}

function answer(ok, info = {}) {
  const ms = Math.max(0, performance.now() - q.t0);
  const it = q.item;
  record(it, ok, ms);
  set.results.push({ item: it, ok, ms });
  beep(ok);
  const L = disp(it.t, it.letter);
  if (ok) {
    phase = 'pause';
    status = { main: 'Right', sub: secs(ms), kind: 'good' };
    if (settings.mode === 'letter') { keyMarks.good = it.letter; marks.brackets = [{ slot: q.pos, cls: 'good' }]; }
    else marks.brackets = [{ slot: q.pos, cls: 'good' }];
    timer = setTimeout(next, 420);
  } else {
    phase = 'shown';
    const goOn = says(' Press any key to go on.', ' Tap to go on.');
    if (settings.mode === 'letter') {
      keyMarks = { good: it.letter, bad: info.picked ?? null };
      status = {
        main: `It was ${L}`,
        sub: (info.picked != null ? `You picked ${disp(it.t, info.picked)} (${stickerName(it.home)} is ${L}).` : `${stickerName(it.home)} is ${L}.`) + goOn,
        kind: 'bad',
      };
    } else {
      status = {
        main: `Not that one: ${L} is ringed`,
        sub: `${L} is ${stickerName(it.home)}.` + goOn,
        kind: 'bad',
      };
      marks.brackets = [{ slot: q.pos, cls: 'ask' }];
      if (facing(q.pos, view) <= 0.1) animateTo(bestView(q.pos, false));
    }
    if (info.cross != null && info.cross !== q.pos) marks.crosses = [info.cross];
  }
  render();
}

function showSummary() {
  clearTimeout(timer);
  phase = 'summary';
  render();
}

function finish() {
  if (phase === 'onboard' || phase === 'summary') return;
  if (!set.results.length) return;
  showSummary();
}

// ------------------------------------------------------------------ input

function keyLetters() {
  const all = new Set();
  for (const t of activeTypes()) chars(t).forEach((c) => all.add(c));
  return [...all].sort((a, b) => a.localeCompare(b));
}
function matchKey(key) {
  const letters = keyLetters();
  if (letters.includes(key)) return key;
  const caseless = new Set(letters.map((c) => c.toUpperCase())).size === letters.length;
  return caseless ? letters.find((c) => c.toUpperCase() === key.toUpperCase()) : undefined;
}

function typed(ch) {
  if (phase === 'shown') { next(); return; }
  if (phase !== 'ask' || settings.mode !== 'letter') return;
  const it = q.item;
  if (ch === it.letter) { answer(true); return; }
  const k = chars(it.t).indexOf(ch);
  answer(false, { picked: k >= 0 ? ch : null, cross: k >= 0 ? q.state.indexOf(SPEFFZ_ORDER[it.t][k]) : null });
}

function tapped(slot) {
  if (phase === 'shown') { next(); return; }
  if (phase !== 'ask' || settings.mode !== 'sticker') return;
  answer(slot === q.pos, { tapped: slot, cross: slot });
}

function dontKnow() {
  if (phase === 'shown') { next(); return; }
  if (phase !== 'ask') return;
  answer(false, {});
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const el = e.target instanceof Element ? e.target : null;
  if (el && el.closest('input:not([type=radio]):not([type=checkbox]):not([type=range]), select, textarea')) return;
  if (phase === 'onboard') return;
  if (e.key === 'Escape') { finish(); return; }
  if (phase === 'summary') {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); newSet(); }
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    if (phase === 'shown') { e.preventDefault(); next(); }
    return;
  }
  if (e.key === '?') { e.preventDefault(); dontKnow(); return; }
  if ([...e.key].length !== 1) return;
  if (phase === 'shown') { e.preventDefault(); next(); return; }
  const ch = matchKey(e.key);
  if (ch !== undefined) { e.preventDefault(); typed(ch); }
});

// drag to turn the cube, tap to pick a sticker
const stage = $('stage');
let drag = null;
stage.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('svg') || e.button > 0) return;
  const el = e.target.closest('[data-slot]');
  drag = { x: e.clientX, y: e.clientY, view: { ...view }, moved: false, slot: el && el.dataset.slot !== '' ? +el.dataset.slot : null };
  try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
stage.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  drag.moved = true;
  anim = null;
  view = { yaw: drag.view.yaw - dx * 0.011, pitch: clamp(drag.view.pitch + dy * 0.011, -1.4, 1.4) };
  drawCube();
});
const endDrag = () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.moved) return;
  if (phase === 'shown') { next(); return; }
  if (d.slot != null) tapped(d.slot);
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', () => { drag = null; });

$('btnView').addEventListener('click', () => {
  animateTo(settings.mode === 'letter' && q ? bestView(q.pos, scrambled()) : HOME_VIEW);
});
$('keypad').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-ch]');
  if (b) typed(b.dataset.ch);
});
$('btnDontKnow').addEventListener('click', dontKnow);
$('btnFinish').addEventListener('click', finish);
$('btnSettings').addEventListener('click', () => $('settings').scrollIntoView({ behavior: 'smooth', block: 'start' }));
$('summary').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  if (b.dataset.act === 'replay') newSet(set.replay || set.results.map((r) => r.item));
  else newSet();
});
$('play').addEventListener('click', (e) => {
  // a tap anywhere in the card (outside the cube) also goes on after a miss
  if (phase === 'shown' && !e.target.closest('svg, button')) next();
});

// ------------------------------------------------------------------ sound

let actx = null;
function beep(ok) {
  const v = +settings.volume;
  if (!v) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime;
    const notes = ok ? [[880, 0], [1320, 0.07]] : [[220, 0], [196, 0.09]];
    for (const [f, dt] of notes) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = ok ? 'sine' : 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.exponentialRampToValueAtTime(0.25 * v, t + dt + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.16);
      o.connect(g).connect(actx.destination);
      o.start(t + dt);
      o.stop(t + dt + 0.18);
    }
  } catch { /* no audio */ }
}

// ------------------------------------------------------------------ drawing

function fillFor(state, hidden, easyGrey) {
  const colors = holdColors();
  return (slot) => {
    if (hidden && hidden.has(slot)) return GREY;
    if (easyGrey && slot % 9 !== 4) {
      const t = TYPE[slot], i = SPEFFZ_ORDER[t] ? SPEFFZ_ORDER[t].indexOf(state[slot]) : -1;
      if (!(activeTypes().includes(t) && inPool(t, i))) return GREY;
    }
    return COLOR_HEX[colors[faceOf(state[slot])]];
  };
}

function drawCube() {
  if (!q || phase === 'summary' || phase === 'onboard') return;
  const find = settings.mode === 'sticker';
  stage.classList.toggle('wide', find);
  stage.innerHTML = cubeSVG({
    view,
    ghosts: find,
    fill: fillFor(q.state, q.hidden, settings.level === 'easy'),
    brackets: marks.brackets,
    crosses: marks.crosses,
    cls: find && phase === 'ask' ? 'picking' : '',
  });
}

function render() {
  const onboard = phase === 'onboard';
  const summary = phase === 'summary';
  $('onboard').classList.toggle('hidden', !onboard);
  $('play').classList.toggle('hidden', onboard || summary);
  $('summary').classList.toggle('hidden', !summary);
  $('tbar').classList.toggle('hidden', onboard);
  $('btnFinish').classList.toggle('hidden', onboard || summary || !set.results.length);
  renderBar();
  if (summary) { renderSummary(); renderStats(); return; }
  if (onboard) return;
  drawCube();
  const it = q.item;
  const find = settings.mode === 'sticker';
  $('ask').innerHTML = find && phase === 'ask'
    ? `Find <span class="big mono">${esc(disp(it.t, it.letter))}</span>`
    : esc(status.main || '');
  $('ask').className = 'ask ' + (phase === 'ask' ? '' : status.kind);
  $('sub').textContent = phase === 'ask'
    ? (find ? `Tap the ${TNAME[it.t]} sticker. Drag to turn the cube.` : `${cap(TNAME[it.t])} · ${says('type', 'tap')} the letter, or ? if you don't know`)
    : status.sub;
  $('keypad').classList.toggle('hidden', find);
  for (const b of $('keypad').querySelectorAll('button')) {
    b.classList.toggle('good', b.dataset.ch === keyMarks.good);
    b.classList.toggle('bad', b.dataset.ch === keyMarks.bad);
  }
  $('btnDontKnow').textContent = phase === 'shown' ? 'Next' : "Don't know (?)";
  renderStats();
}

function renderBar() {
  const len = set.replay ? set.replay.length : setLen();
  const done = set.results.length;
  const n = phase === 'summary' ? done : Math.min(done + 1, len || Infinity);
  $('qNum').textContent = n;
  $('qOf').textContent = len ? `/ ${len}` : '/ ∞';
  const right = set.results.filter((r) => r.ok).length;
  let run = 0;
  for (let i = done - 1; i >= 0 && set.results[i].ok; i--) run++;
  $('tRow').textContent = run;
  $('tRight').textContent = done ? Math.round((100 * right) / done) + '%' : '0%';
  $('tAvg').textContent = done ? secs(set.results.reduce((a, r) => a + r.ms, 0) / done) : '–';
  let segs = '';
  if (len && len <= 60) {
    for (let i = 0; i < len; i++) {
      const r = set.results[i];
      segs += `<i class="${r ? (r.ok ? 'ok' : 'no') : i === done && phase !== 'summary' ? 'now' : ''}"></i>`;
    }
  } else {
    segs = set.results.slice(-40).map((r) => `<i class="${r.ok ? 'ok' : 'no'}"></i>`).join('');
  }
  $('segs').innerHTML = segs;
}

function renderSummary() {
  const rs = set.results;
  const right = rs.filter((r) => r.ok).length;
  let best = 0, run = 0;
  for (const r of rs) { run = r.ok ? run + 1 : 0; best = Math.max(best, run); }
  const avg = rs.length ? rs.reduce((a, r) => a + r.ms, 0) / rs.length : 0;
  const missed = [...new Map(rs.filter((r) => !r.ok).map((r) => [r.item.id, r.item])).values()];
  $('summary').innerHTML = `
    <h2>Set complete</h2>
    <div class="sum-big"><b>${right}</b> / ${rs.length} right</div>
    <div class="sum-stats">
      <span><b>${secs(avg)}</b> average</span>
      <span><b>${best}</b> best run</span>
    </div>
    <div class="sum-missed">${missed.length
    ? 'Missed: ' + missed.map((it) => `<span class="mono" title="${esc(stickerName(it.home))}">${esc(disp(it.t, it.letter))}</span>`).join(' ')
    : 'Nothing missed.'}</div>
    <div class="btn-row center">
      <button class="btn ghost" type="button" data-act="replay">Replay this set</button>
      <button class="btn primary" type="button" data-act="new">New set <kbd>Enter</kbd></button>
    </div>`;
}

function renderKeypad() {
  $('keypad').innerHTML = keyLetters().map((c) => `<button type="button" class="key mono" data-ch="${esc(c)}">${esc(c)}</button>`).join('');
}

// ---------- progression map

function scores(s, mode) {
  if (!s || !s.n) return null;
  const acc = 1 - s.e;
  const speed = s.t ? clamp((3 * slowMs(mode) - s.t) / (2 * slowMs(mode)), 0, 1) : 0;
  return { acc, speed, both: Math.min(acc, speed) };
}
const scoreColour = (v) => `hsl(${Math.round(v * 130)} 58% ${36 + v * 6}%)`;

function renderProgress() {
  const table = statTable();
  const colors = holdColors();
  const types = new Set(activeTypes());
  let html = '';
  for (let i = 0; i < 54; i++) {
    const [x, y] = netCell(i);
    const style = `grid-column:${x + 1};grid-row:${y + 1}`;
    if (i % 9 === 4) {
      html += `<span class="pcell ctr" style="${style};border-color:${COLOR_HEX[colors[faceOf(i)]]}">${faceOf(i)}</span>`;
      continue;
    }
    const t = TYPE[i], k = SPEFFZ_ORDER[t].indexOf(i);
    const ch = disp(t, chars(t)[k]);
    const st = table[t + k];
    const sc = scores(st, settings.mode);
    const v = sc && sc[settings.colourBy];
    const off = !types.has(t) || !inPool(t, k);
    const tip = `${ch} · ${stickerName(i)} · ` + (st && st.n
      ? `${Math.round(100 * (1 - st.e))}% right lately${st.t ? ' · ' + secs(st.t) : ''} · asked ${st.n}×`
      : 'not asked yet') + `. ${says('Click', 'Tap')} to drill it next.`;
    html += `<button type="button" class="pcell${off ? ' off' : ''}${sc ? '' : ' new'}" data-t="${t}" data-k="${k}" style="${style}${sc ? ';background:' + scoreColour(v) : ''}" title="${esc(tip)}" aria-label="${esc(tip)}">${esc(ch)}</button>`;
  }
  $('progress').innerHTML = html;
  for (const b of document.querySelectorAll('#colourBy button')) b.setAttribute('aria-pressed', String(b.dataset.val === settings.colourBy));
  $('progMode').textContent = MODES[settings.mode];
}
$('progress').addEventListener('click', (e) => {
  const b = e.target.closest('button.pcell');
  if (!b) return;
  const it = itemOf(b.dataset.t, +b.dataset.k);
  queue.unshift(it);
  toast(`${disp(it.t, it.letter)} comes up next`);
});
$('colourBy').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-val]');
  if (!b) return;
  settings.colourBy = b.dataset.val;
  save();
  renderProgress();
});

// ---------- likely-next list

function renderLikely() {
  const list = chances().sort((a, b) => b.p - a.p);
  const top = list.slice(0, 8);
  const rest = list.slice(8);
  const pct = (p) => (100 * p).toFixed(1) + '%';
  const max = top.length ? top[0].p : 1;
  $('likely').innerHTML = top.map(({ it, p }) => `<div class="lk"><b class="mono">${esc(disp(it.t, it.letter))}</b><span class="lk-bar"><i style="width:${(100 * p) / max}%"></i></span><span class="mono">${pct(p)}</span></div>`).join('');
  $('likelyRest').textContent = rest.length
    ? `The other ${rest.length} sticker${rest.length > 1 ? 's' : ''}: ${pct(rest[rest.length - 1].p)} to ${pct(rest[0].p)} each. With every slider at 0, each is ${pct(1 / list.length)}.`
    : '';
}

// ---------- charts

function rolling(entries, key) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < entries.length; i++) {
    sum += key(entries[i]);
    if (i >= 100) sum -= key(entries[i - 100]);
    out.push(sum / Math.min(i + 1, 100));
  }
  return out;
}

function chart(series, { max, ticks, fmt }) {
  const W = 600, H = 150, L = 42, R = 8, T = 8, B = 22;
  const n = Math.max(...series.map((s) => s.values.length));
  const X = (i) => L + (n > 1 ? (i / (n - 1)) * (W - L - R) : (W - L - R) / 2);
  const Y = (v) => T + (1 - v / max) * (H - T - B);
  let g = '';
  for (const tv of ticks) g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(tv)}" y2="${Y(tv)}"/><text class="tick" x="${L - 6}" y="${Y(tv)}">${fmt(tv)}</text>`;
  g += `<text class="tick x" x="${L}" y="${H - 4}">1</text><text class="tick x end" x="${W - R}" y="${H - 4}">${n}</text>`;
  for (const s of series) {
    if (!s.values.length) continue;
    const p = s.values.map((v, i) => `${X(i).toFixed(1)},${Y(Math.min(v, max)).toFixed(1)}`);
    g += p.length > 1 ? `<polyline class="line ${s.cls}" points="${p.join(' ')}"/>` : `<circle class="dot ${s.cls}" cx="${p[0].split(',')[0]}" cy="${p[0].split(',')[1]}" r="3.5"/>`;
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${g}</svg>`;
}

function renderCharts() {
  const h = history();
  let html = '';
  for (const m of ['letter', 'sticker']) {
    const by = TYPES.map((t) => ({ t, list: h.filter((x) => x.m === m && x.t === t) }));
    html += `<div class="chart-block"><h3>${MODES[m]}</h3>`;
    if (!by.some((b) => b.list.length)) {
      html += '<p class="hint">Answer some questions to see your trend.</p></div>';
      continue;
    }
    const times = by.map((b) => ({ cls: b.t, values: rolling(b.list, (x) => x.ms) }));
    const rates = by.map((b) => ({ cls: b.t, values: rolling(b.list, (x) => 100 * x.ok) }));
    const last = (arr, f) => arr.filter((s) => s.values.length).map((s) => `<span class="${s.cls}">${cap(TNAME[s.cls])}s ${f(s.values[s.values.length - 1])}</span>`).join(' ');
    const tMax = Math.max(3000, Math.ceil(Math.max(...times.flatMap((s) => s.values)) / 1000) * 1000);
    const step = tMax <= 4000 ? 1000 : tMax <= 10000 ? 2000 : 5000;
    const tTicks = [];
    for (let v = 0; v <= tMax; v += step) tTicks.push(v);
    html += `<div class="chart-head"><span>Guess time</span><span class="chart-last">${last(times, secs)}</span></div>`
      + chart(times, { max: tMax, ticks: tTicks, fmt: (v) => (v / 1000).toFixed(1) + 's' })
      + `<div class="chart-head"><span>Success rate</span><span class="chart-last">${last(rates, (v) => Math.round(v) + '%')}</span></div>`
      + chart(rates, { max: 100, ticks: [0, 25, 50, 75, 100], fmt: (v) => v + '%' })
      + '<div class="chart-x">Guess number</div></div>';
  }
  $('charts').innerHTML = html;
}

function renderStats() {
  renderProgress();
  renderLikely();
  renderCharts();
  $('saveWarn').classList.toggle('hidden', !saveFailed);
}

function renderCheat() {
  const colors = holdColors();
  $('cheat').innerHTML = netSVG({
    fill: (i) => COLOR_HEX[colors[faceOf(i)]],
    label: (i) => (i % 9 === 4 ? faceOf(i) : disp(TYPE[i], lettering[i])),
  });
}

// ---------- settings icons (little cubes)

function iconCube({ state = identity(), hidden = null, grey = null, bracket = null }) {
  const colors = holdColors();
  return cubeSVG({
    view: HOME_VIEW,
    ghosts: false,
    fill: (s) => (hidden && hidden.has(s)) || (grey && grey(s)) ? GREY : COLOR_HEX[colors[faceOf(state[s])]],
    brackets: bracket != null ? [{ slot: bracket, cls: 'ask' }] : [],
    cls: 'icon',
  });
}
function renderIcons() {
  const icoScr = applyMoves(identity(), "R U' F2 L D' B R2 U F' D2 L' B2 U R'".split(' '));
  const ico = {
    'mode-letter': iconCube({ bracket: SLOT_BY_NAME.get('FUR') }) + '<span class="arrow">→</span><span class="chip">?</span>',
    'mode-sticker': '<span class="chip mono">K</span><span class="arrow">→</span>' + iconCube({ bracket: SLOT_BY_NAME.get('FD') }),
    'pieces-c': iconCube({ grey: (s) => TYPE[s] !== 'c' && s % 9 !== 4 }),
    'pieces-e': iconCube({ grey: (s) => TYPE[s] !== 'e' && s % 9 !== 4 }),
    'pieces-all': iconCube({}),
    'level-easy': iconCube({ grey: (s) => s % 9 !== 4 && !(SPEFFZ_ORDER[TYPE[s]] && SPEFFZ_ORDER[TYPE[s]].indexOf(s) % 4 === 0) }),
    'level-medium': iconCube({}),
    'level-hard': iconCube({ state: icoScr }),
    'level-expert': iconCube({ state: icoScr, hidden: new Set(piecesOf('c').map((pc) => pc[1])) }),
  };
  for (const [k, svg] of Object.entries(ico)) {
    const el = document.querySelector(`[data-ico="${k}"]`);
    if (el) el.innerHTML = svg;
  }
}

// ------------------------------------------------------------------ form

function fillColorSelect(sel, value, exclude = []) {
  sel.innerHTML = COLOR_LIST.filter((c) => !exclude.includes(c)).map((c) => `<option value="${c}">${cap(c)}</option>`).join('');
  sel.value = exclude.includes(value) ? sel.options[0].value : value;
}
function syncForm() {
  if (!COLOR_LIST.includes(settings.holdTop)) settings.holdTop = 'white';
  fillColorSelect($('holdTop'), settings.holdTop);
  settings.holdTop = $('holdTop').value;
  fillColorSelect($('holdFront'), settings.holdFront, [settings.holdTop, OPPOSITE[settings.holdTop]]);
  settings.holdFront = $('holdFront').value;
  for (const name of ['mode', 'pieces', 'level']) {
    for (const r of document.querySelectorAll(`input[name="${name}"]`)) r.checked = r.value === settings[name];
  }
  $('lenFixed').checked = !settings.endless;
  $('lenEndless').checked = settings.endless;
  $('setLen').value = setLen() || settings.setLen;
  for (const k of ['wMiss', 'wSlow', 'wFew']) { $(k).value = settings[k]; $(k + 'Val').textContent = settings[k] + 'x'; }
  $('volume').value = Math.round(settings.volume * 100);
  $('skipBuf').checked = settings.skipBuf;
  $('mine').checked = useMine();
}

// changes that start a new set
for (const name of ['mode', 'pieces', 'level']) {
  for (const r of document.querySelectorAll(`input[name="${name}"]`)) {
    r.addEventListener('change', () => { if (r.checked) { settings[name] = r.value; applySettings(true); } });
  }
}
$('lenFixed').addEventListener('change', () => { settings.endless = false; applySettings(true); });
$('lenEndless').addEventListener('change', () => { settings.endless = true; applySettings(true); });
$('setLen').addEventListener('change', () => {
  const v = Math.round(+$('setLen').value);
  if (v >= 1 && v <= 500) { settings.setLen = v; settings.endless = false; applySettings(true); } else $('setLen').value = setLen() || settings.setLen;
});
$('setLen').addEventListener('focus', () => { $('lenFixed').checked = true; });
$('skipBuf').addEventListener('change', () => { settings.skipBuf = $('skipBuf').checked; applySettings(true); });
$('mine').addEventListener('change', () => { settings.mine = $('mine').checked; applySettings(true); });
// changes that keep the set going
$('holdTop').addEventListener('change', () => { settings.holdTop = $('holdTop').value; applySettings(false); });
$('holdFront').addEventListener('change', () => { settings.holdFront = $('holdFront').value; applySettings(false); });
for (const k of ['wMiss', 'wSlow', 'wFew']) {
  $(k).addEventListener('input', () => { settings[k] = +$(k).value; $(k + 'Val').textContent = settings[k] + 'x'; save(); renderLikely(); });
}
$('btnWeights').addEventListener('click', () => {
  Object.assign(settings, { wMiss: DEFAULTS.wMiss, wSlow: DEFAULTS.wSlow, wFew: DEFAULTS.wFew });
  syncForm(); save(); renderLikely();
});
$('volume').addEventListener('input', () => { settings.volume = +$('volume').value / 100; save(); });
$('volume').addEventListener('change', () => beep(true));

$('btnCheat').addEventListener('click', () => {
  const open = $('cheat').classList.toggle('hidden') === false;
  $('btnCheat').textContent = open ? 'Hide the letters' : 'Show all the letters';
});
$('btnClear').addEventListener('click', () => {
  if (!confirm(`Clear all your Speffz trainer stats${useMine() ? ' for your own letters' : ''}? This can't be undone.`)) return;
  delete stats[schemeId()];
  save();
  renderStats();
  toast('Stats cleared');
});

// onboarding
$('btnStart').addEventListener('click', () => {
  const r = $('onboard').querySelector('input[name="start"]:checked');
  settings.level = r ? r.value : 'medium';
  settings.onboarded = true;
  phase = 'ask';
  applySettings(true);
});

function applySettings(restart) {
  syncForm();
  lettering = makeLettering(scheme());
  save();
  renderKeypad();
  renderCheat();
  renderIcons();
  if (phase === 'onboard') { render(); return; }
  if (restart) newSet(); else { render(); if (phase === 'summary') renderSummary(); }
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 1600);
}

// ------------------------------------------------------------------ start

$('bufNames').textContent = `${BUFFERS.c}, ${BUFFERS.e}`;
if (MY) {
  $('mineRow').classList.remove('hidden');
  $('mineHint').textContent = `Corners ${MY.c}, edges ${MY.e}.`;
} else settings.mine = false;

if (!settings.onboarded) {
  phase = 'onboard';
  applySettings(false);
} else applySettings(true);
