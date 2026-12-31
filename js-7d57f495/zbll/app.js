// ZBLL trainer: the page. The cube comes from js/smart/hub.js, the training from train.js.

import { cube, on, connected, connectReal, markSolved, bluetoothState, bluetoothText, NeedMac, NoHelper, helperCan } from '../smart/hub.js';
import { autoConnect, autoOn, autoText, onAuto, stayOff } from '../smart/auto.js';
import * as C from '../camera/cube/cube.js';
import { warmUp } from '../smart/solve.js';
import { topSvg } from '../algs/draw.js';
import { LiveCube } from './live.js';
import { held, heldState, HOLD } from './frame.js';
import { loadCases, caseById, inSet, inSub, yours, remember, algsOf, mainAlg, startOf, SET_NAMES } from './data.js';
import { waysFor, tidy } from './algs.js';
import { Trainer } from './train.js';
import { Schedule, dayOf, addDays, daysBetween } from './schedule.js';
import { GRADES } from './grade.js';
import * as db from './db.js';
import { awake as keepOn, onBack } from '../phone.js';

const $ = (id) => document.getElementById(id), root = $('zb'), BATCH = 6;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const SIDES = ['U', 'R', 'F', 'D', 'L', 'B'], COLOUR = { U: 'yellow', D: 'white', F: 'green', B: 'blue', R: 'orange', L: 'red' }; // as held
let turns = [], seen = new Set(), known = false; // known: this visit already had a cube, so it can come back without the list
let order = ['T', 'U', 'L', 'Pi', 'H', 'S', 'AS'], open = null, setAt = null, back = 'home', D = null;

const live = new LiveCube($('cube')), schedule = new Schedule(); warmUp();
const kept = (p) => p.catch((e) => { console.error(e); $('next').dataset.warn = 'This browser isn’t letting the trainer save. Your progress is lost when you close the page.'; });
const trainer = new Trainer({ schedule, save: (r) => kept(db.put('reviews', r)), onChange: () => paintTrain() });

// ---------------------------------------------------------------- what's on screen
let unback = null;
const view = (v) => {
  if (root.dataset.view === v) return; root.dataset.view = v; scrollTo(0, 0);
  if (unback) unback(); unback = v === 'set' || v === 'train' ? onBack(() => { unback = null; home(); }) : null; // the phone's back button: to the overview, not off the page
};
const say = (t, bad = false) => { $('say').textContent = t; $('say').classList.toggle('bad', bad); };
const pic = (s, cls = '') => topSvg(s, { set: 'zbll', ori: HOLD }).replace('al-pic', `al-pic ${cls}`);
const when = (day) => { const n = daysBetween(dayOf(), day); return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : n < 7 ? new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long' }) : new Date(`${day}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(n > 300 ? { year: 'numeric' } : {}) }); };
const secs = (ms) => (ms / 1000).toFixed(1);

function paintCube() {
  const ok = connected(); $('name').textContent = ok ? cube.name : ''; $('batt').textContent = ok && cube.battery != null ? `${cube.battery}%` : ''; if (root.dataset.view !== 'home') return;
  $('state').textContent = C.isSolved(cube.state) ? 'Solved' : 'Scrambled'; $('state').classList.toggle('ok', C.isSolved(cube.state));
  $('turns').innerHTML = turns.slice(-14).map((m) => `<span>${m}</span>`).join('') || '<em>Your turns show up here</em>';
  $('sides').innerHTML = SIDES.map((s) => `<li class="${seen.has(s) ? 'on' : ''}" title="${COLOUR[s]}"><i class="c-${COLOUR[s]}"></i>${s}</li>`).join('');
  $('checked').textContent = seen.size === 6 ? 'All six sides work.' : 'Turn each side once. It should light up here and turn the same way on screen.';
}

// ---------------------------------------------------------------- home
/** the subset you're on: the first one with cases you haven't learned */
function nextNew() {
  for (const set of order) for (const sub of D.sets.find((s) => s.id === set).subs) { const left = inSub(set, sub).filter((c) => !schedule.known(c.id)); if (left.length) return { set, sub, ids: left.slice(0, BATCH).map((c) => c.id) }; }
  return null;
}
function paintHome() {
  if (!D) return; const today = dayOf(), due = schedule.due(today), nx = nextNew(), last = schedule.lastLearned(), rest = last && daysBetween(last, today) < 2 ? addDays(last, 2) : null, got = last ? [...schedule.learned.values()].filter((d) => d === last).length : 0, n = schedule.cards.size;
  const review = due.length ? `<button type="button" class="zb-btn" data-do="review">Review ${many(due.length, 'case')}</button>` : '', quiet = due.length || rest, learn = nx ? `<button type="button" class="zb-btn${quiet ? ' quiet' : ''}" data-do="learn">Learn ${nx.ids.length} new${rest ? ' anyway' : ''}</button>` : '';
  const soon = [...schedule.cards.keys()].map((id) => schedule.dueDay(id)).filter((d) => d > today).sort()[0];
  $('next').innerHTML = `<h1>${due.length ? 'Reviews first' : rest ? 'Done for today' : nx ? 'Learn something new' : 'You know them all'}</h1>
    <p>${due.length ? `About ${many(Math.max(1, Math.round(due.length / 3)), 'minute')}.${nx && !rest ? ` New after that: ${SET_NAMES[nx.set]} ${nx.sub}.` : ''}` : rest ? `${many(got, 'case')} learned ${last === today ? 'today' : 'yesterday'}. ${soon ? `Next reviews ${when(soon)}, new cases ${when(rest)}.` : ''}` : nx ? `${SET_NAMES[nx.set]} ${nx.sub}, ${many(nx.ids.length, 'case')}. Ones you already know are skipped when you solve them.` : ''}</p>${review}${learn}<p class="zb-warn">${esc($('next').dataset.warn || '')}</p>`;
  $('sets').innerHTML = `<div class="zb-total"><b>${n}</b> of 472 learned</div>${order.map((s) => { const all = inSet(s), k = all.filter((c) => schedule.known(c.id)).length; return `<button type="button" class="zb-set" data-set="${s}"><span>${SET_NAMES[s]}</span><i style="--p:${(k / all.length) * 100}%"></i><em>${k}/${all.length}</em></button>`; }).join('')}`;
}

// ---------------------------------------------------------------- one set with its cases
function paintSet() {
  const s = D.sets.find((x) => x.id === setAt), all = inSet(setAt), k = all.filter((c) => schedule.known(c.id)).length, first = order.find((o) => inSet(o).some((c) => !schedule.known(c.id)));
  $('browse').innerHTML = `<div class="zb-head"><button type="button" class="zb-back" data-do="home" aria-label="Back">←</button><h1>${SET_NAMES[setAt]}</h1><span>${k}/${all.length} learned</span></div>
    <div class="zb-row">${k < all.length && first !== setAt ? '<button type="button" class="zb-btn quiet" data-do="first">Learn this set next</button>' : ''}${k ? '<button type="button" class="zb-btn quiet" data-do="practise-set">Practise what you know</button>' : ''}</div>
    ${s.subs.map((sub) => `<section class="zb-card"><div class="zb-subhead"><h2>${SET_NAMES[setAt]} ${sub}</h2><button type="button" class="zb-link" data-sub="${sub}">Practise these</button></div><div class="zb-grid">${inSub(setAt, sub).map((c) => `<button type="button" data-case="${c.id}" class="${schedule.known(c.id) ? (schedule.mature(c.id) ? 'known mature' : 'known') : ''}" aria-label="${c.name}${schedule.known(c.id) ? ', learned' : ''}">${pic(startOf(mainAlg(c)))}<span>${c.n}</span></button>`).join('')}</div></section>`).join('')}`;
}

// ---------------------------------------------------------------- one case: its algs, and yours
const written = (alg) => { const w = waysFor(startOf(alg), [alg])[0]; let out = '', was = null; for (const u of w.units) { if (was !== null && was !== u.trig) out += '</span><span>'; out += (out.endsWith('>') || !out ? '' : ' ') + esc(u.text); was = u.trig; } return `<span>${out}</span>`; };
function paintCase(note = '') {
  if (!open) return; const c = caseById(open), m = mainAlg(c), due = schedule.dueDay(c.id), by = D.source.solvers;
  $('caseBox').innerHTML = `<div class="zb-head"><h1>${c.name}</h1><button type="button" class="zb-back" data-do="close" aria-label="Close">✕</button></div>
    <div class="zb-casetop">${pic(startOf(m), 'big')}<p>${due ? `Learned. Next review ${when(due)}.` : 'Not learned yet.'}</p></div>
    <h2>Your alg</h2><p>Any alg that solves the case counts. This is the one you’re shown.</p>
    <div class="zb-algs">${algsOf(c).map((a) => `<div class="zb-alg${a.alg === m ? ' on' : ''}"><button type="button" data-alg="${esc(a.alg)}" aria-pressed="${a.alg === m}"><code>${written(a.alg)}</code>${a.by ? `<small>used by ${a.by.map((x) => by[x]).join(', ')}</small>` : a.own ? '<small>added by you</small>' : ''}</button>${a.own ? `<button type="button" class="zb-drop" data-drop="${esc(a.alg)}" aria-label="Remove this alg">✕</button>` : ''}</div>`).join('')}</div>
    <form id="own"><input id="ownIn" placeholder="Add your own alg" aria-label="Your own alg" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" /><button type="submit" class="zb-btn quiet">Add</button></form><p class="zb-say" id="ownSay" role="status">${esc(note)}</p>
    <button type="button" class="zb-btn" data-do="practise-case">Practise this case</button>`;
}
async function choose(c, change) { const x = { ...yours(c.id), own: yours(c.id).own.slice() }; change(x); if (x.main && !x.own.includes(x.main) && !c.algs.some((a) => a.alg === x.main)) x.main = null; remember(x); await kept(db.put('cases', x)); if (root.dataset.view === 'set') paintSet(); }
async function addOwn(c, text) {
  const alg = tidy(text); if (!alg) return; $('ownSay').textContent = 'Checking…'; const { caseOf } = await import('./check.js'), r = await caseOf(alg); if (open !== c.id) return;
  if (r.key !== c.key) { $('ownSay').classList.add('bad'); $('ownSay').textContent = r.why || `That one solves ${D.byKey.get(r.key).name}, not this case.`; return; }
  if (!algsOf(c).some((a) => a.alg === alg)) await choose(c, (x) => { x.own.unshift(alg); x.main = alg; }); else await choose(c, (x) => { x.main = alg; }); paintCase('Added. It’s your alg for this case now.');
}

// ---------------------------------------------------------------- training
const KIND = { review: 'Review', again: 'Once more', practice: 'Practice', try: 'New case', show: 'New case', repeat: 'New case', mix: 'New cases, mixed' };
const algHtml = (a) => { const g = []; for (const u of a.units) { if (!g.length || g[g.length - 1].trig !== u.trig) g.push({ trig: u.trig, u: [] }); g[g.length - 1].u.push(u); } return `<div class="zb-trigs">${g.map((x) => (x.u.every((u) => u.hidden) ? '<span class="hid">···</span>' : `<span class="${x.u.some((u) => u.now) ? 'now' : ''}">${x.u.map((u) => `<b class="${u.done ? 'done' : u.now ? 'now' : ''}">${u.hidden ? '·' : esc(u.text)}</b>`).join(' ')}</span>`)).join('')}</div>`; };
const movesHtml = (g) => (g && g.moves.length ? `<div class="zb-moves">${g.moves.map((m, i) => `<span class="${i < g.done ? 'done' : i === g.done ? `now${g.half ? ' half' : ''}${g.fix ? ' off' : ''}` : ''}">${m}</span>`).join(' ')}</div>${g.fix ? `<p class="zb-fix">${g.jump ? 'Turn' : 'Undo with'} <b>${g.fix.join(' ')}</b></p>` : ''}` : '<div class="zb-moves wait">…</div>');
let shownKey = '';
function paintTrain() {
  const t = trainer, el = $('train'); if (root.dataset.view !== 'train' && t.phase !== 'idle' && connected()) view('train'); if (t.phase === 'idle') return;
  if (t.phase === 'end') { paintEnd(); return; }
  const k = t.item.kind, a = t.alg, going = t.phase === 'look' || t.phase === 'run'; let h, p = '', body = '', btn = '';
  if (t.phase === 'setup') { h = 'Set it up'; p = 'Yellow on top, green facing you.'; body = movesHtml(t.g); } else if (t.phase === 'back') { h = 'Go back'; p = 'Yellow on top, green facing you. These turns bring the case back, then you try again.'; body = `${movesHtml(t.g)}<h3>The alg</h3>${algHtml(a)}`; } else if (k === 'show') {
    h = 'Follow the alg'; p = 'Yellow on top, green facing you.'; body = `<div class="zb-lesson">${pic(t.start)}${algHtml(a)}</div>${a.lost ? `<p class="zb-fix">Undo with <b>${a.undo.join(' ')}</b></p>` : ''}`;
  } else { h = k === 'try' ? 'Do you know this one?' : k === 'repeat' ? 'Now from memory' : t.retry ? 'Try it again' : 'Solve it'; p = k === 'try' ? 'Solve it if you do. If not, tap Show me or turn any side four times.' : k === 'repeat' || k === 'mix' || t.retry ? 'Pause and the next part shows up.' : ''; body = a ? algHtml(a) : ''; btn = '<button type="button" class="zb-btn quiet" data-do="hint">Show me</button>'; }
  const key = `${t.phase === 'run' ? 'look' : t.phase}${t.item.id}${k}${t.retry}`, fresh = key !== shownKey; shownKey = key;
  el.innerHTML = `<div class="zb-bar"><button type="button" class="zb-back" data-do="leave" aria-label="Stop">✕</button><i style="--p:${t.progress * 100}%"></i><span>${t.left} left</span></div><div class="zb-step${fresh ? ' in' : ''}"><small>${KIND[k]}</small><h1>${h}</h1>${t.note ? `<p class="zb-note">${esc(t.note)}</p>` : ''}<p>${p}</p>${body}</div><div class="zb-foot">${btn}${going && k === 'show' ? '' : `<button type="button" class="zb-link" data-do="skip">Skip this one</button>`}</div>`;
  paintLast(!going);
}
let picking = null;
function paintLast(show) {
  const l = trainer.last; if (!show || !l) { $('last').innerHTML = ''; return; } const { r } = l;
  $('last').innerHTML = `<div class="zb-result g${r.g}">${pic(startOf(mainAlg(l.cs)))}<div><b>${GRADES[r.g]}</b>${l.why ? `, ${esc(l.why)}` : ''}<small>${l.cs.name}${r.r != null ? ` · saw it in ${secs(r.r)} s` : ''}${r.e != null ? ` · solved in ${secs(r.e)} s` : ''}</small></div><button type="button" class="zb-link" data-do="wrong" aria-expanded="${picking === r.id}">Wrong grade?</button></div>${picking === r.id ? `<div class="zb-grades">${[1, 2, 3, 4].map((g) => `<button type="button" data-grade="${g}" class="${g === r.g ? 'on' : ''}">${GRADES[g]}</button>`).join('')}</div>` : ''}`;
}
function paintEnd() {
  const t = trainer, res = t.results, first = new Map(); for (const x of res) if (!first.has(x.r.c)) first.set(x.r.c, schedule.byId.get(x.r.id)); const firsts = [...first.values()], clean = firsts.filter((r) => r.g > 1).length, rec = firsts.filter((r) => r.r != null).map((r) => r.r).sort((a, b) => a - b), hard = [...new Set(res.filter((x) => x.r.g === 1).map((x) => x.r.c))].slice(0, 6), due = schedule.due().length;
  $('train').innerHTML = `<div class="zb-step in"><h1>${t.mode === 'learn' ? `${many(t.total, 'new case')} learned` : 'Round done'}</h1><p>${t.mode === 'learn' ? 'They come back as reviews over the next days.' : `${clean} of ${firsts.length} solved cleanly the first time.`}${rec.length > 2 && t.mode !== 'learn' ? ` You usually recognised them in ${secs(rec[rec.length >> 1])} s.` : ''}</p>${hard.length && t.mode !== 'learn' ? `<h3>These were hard</h3><div class="zb-grid">${hard.map((id) => `<button type="button" data-case="${id}">${pic(startOf(mainAlg(caseById(id))))}<span>${caseById(id).name}</span></button>`).join('')}</div>` : ''}${due && t.mode === 'learn' ? `<button type="button" class="zb-btn" data-do="review">Review ${many(due, 'case')}</button>` : ''}<button type="button" class="zb-btn${due && t.mode === 'learn' ? ' quiet' : ''}" data-do="leave">Done</button></div>`; shownKey = ''; paintLast(true);
}
function train(mode, ids) { if (!ids.length) return; if ($('caseBox').open) $('caseBox').close(); picking = null; if (!connected()) { back = 'home'; view('off'); say('Connect your cube first.'); return; } db.keep(); shownKey = ''; trainer.begin(mode, ids, heldState(cube.state)); }
function home() { if (trainer.phase !== 'idle') trainer.stop(true); view(connected() ? 'home' : 'off'); paintHome(); paintCube(); }

document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !D) return; const d = b.dataset;
  if (d.set) { setAt = d.set; view('set'); paintSet(); } else if (d.case) { open = d.case; paintCase(); if (!$('caseBox').open) $('caseBox').showModal(); } else if (d.sub) train('practice', inSub(setAt, d.sub).map((c) => c.id)); else if (d.alg) choose(caseById(open), (x) => { x.main = d.alg; }).then(() => paintCase()); else if (d.drop) choose(caseById(open), (x) => { x.own = x.own.filter((a) => a !== d.drop); }).then(() => paintCase()); else if (d.grade) { picking = null; trainer.regrade(Number(d.grade)); if (trainer.phase === 'end') paintEnd(); }
  else if (d.do === 'review') train('review', schedule.due()); else if (d.do === 'learn') { const n = nextNew(); if (n) train('learn', n.ids); } else if (d.do === 'home' || d.do === 'leave') home(); else if (d.do === 'close') $('caseBox').close(); else if (d.do === 'hint') trainer.hint(); else if (d.do === 'skip') trainer.skip(); else if (d.do === 'wrong') { const id = trainer.last && trainer.last.r.id; picking = picking === id ? null : id; paintLast(true); $('last').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } else if (d.do === 'practise-case') train('practice', [open]); else if (d.do === 'practise-set') train('practice', inSet(setAt).filter((c) => schedule.known(c.id)).map((c) => c.id)); else if (d.do === 'first') { order = [setAt, ...order.filter((s) => s !== setAt)]; kept(db.setting('order', order)); home(); }
  else return; b.blur();
});
$('caseBox').addEventListener('submit', (e) => { if (e.target.id !== 'own') return; e.preventDefault(); $('ownSay').classList.remove('bad'); addOwn(caseById(open), $('ownIn').value); });
$('caseBox').addEventListener('click', (e) => { if (e.target === $('caseBox')) $('caseBox').close(); });
$('caseBox').addEventListener('close', () => { if (!$('caseBox').open) open = null; });

// ---------------------------------------------------------------- the cube
on('move', (e) => {
  const m = held(e.m); live.turn(e.m, e.state); if (trainer.phase !== 'idle' && trainer.phase !== 'end') { trainer.turn(m, heldState(e.state), e.t); return; }
  turns.push(m); if (turns.length > 400) turns = turns.slice(-200); seen.add(m[0]); paintCube();
});
on('state', (s) => { live.show(s); trainer.jump(heldState(s)); paintCube(); });
on('battery', paintCube);
on('status', () => {
  if (connected()) { known = cube.kind === 'gan'; turns = []; seen = new Set(); say(''); awake(); if (trainer.phase !== 'idle') { view('train'); paintTrain(); } else if (root.dataset.view === 'off') { view('home'); paintHome(); } } else if (root.dataset.view === 'home' || root.dataset.view === 'train') { view('off'); rest(); $('go').textContent = known ? 'Reconnect' : 'Connect your cube'; say(known ? `The cube disconnected. ${autoOn() ? 'Turn a layer and it comes back by itself.' : 'Turn a layer to wake it, then reconnect.'}${trainer.phase !== 'idle' ? ' Your round goes on where it was.' : ''}` : ''); }
  paintCube();
});

const browser = () => (/Edg\//.test(navigator.userAgent) ? 'edge' : /OPR\//.test(navigator.userAgent) ? 'opera' : 'chrome');
let busy = false;
async function connect(mac = null) {
  if (busy) return;
  busy = true; root.classList.add('busy'); say(known ? 'Reconnecting… keep turning a layer.' : 'Connecting…');
  try { await connectReal(mac ?? (known ? '' : null)); $('mac').hidden = true; } // '' = the same cube again, without the browser's list
  catch (e) {
    const state = await bluetoothState();
    if (!(e instanceof NeedMac)) $('mac').hidden = true;
    if (e instanceof NoHelper) say(bluetoothText('blocked'), true);
    else if (state === 'off') say(bluetoothText('off'), true);
    else if (e instanceof NeedMac) {
      $('mac').hidden = false; $('macIn').focus(); known = false;
      say(mac ? 'That address didn’t work. Check it and try again.' : 'CubeLab couldn’t work out this cube’s address by itself, and its turns can’t be read without it. Type it once and this browser remembers it.', !!mac);
      $('macHow').innerHTML = `To find it: open <code>${browser()}://bluetooth-internals</code> in a new tab, go to Devices, start a scan and look for ${String(e.device).replace(/[<&]/g, '')}. The first four pairs are enough.`;
    } else if (e.name === 'NotFoundError') say('No cube chosen. Turn a layer to wake the cube, then try again.', true);
    else if (known) { known = false; $('go').textContent = 'Connect your cube'; say('Couldn’t reach it. Turn a layer, then pick the cube from the list.', true); }
    else say(`That didn’t work: ${e.message}`, true);
  }
  busy = false; root.classList.remove('busy');
}
$('go').addEventListener('click', () => connect());
$('mac').addEventListener('submit', (e) => { e.preventDefault(); const v = $('macIn').value.trim(); if (v) connect(v); });
$('solved').addEventListener('click', async () => { const ok = await markSolved(); $('fixSay').textContent = ok ? 'Done. The picture is solved now.' : 'The cube didn’t answer. Turn a layer and try again.'; });
$('off').addEventListener('click', () => { known = false; stayOff(); });

// ---------------------------------------------------------------- nobody touches the phone while turning, so keep its screen on
function awake() { keepOn('zbll', connected()); }
function rest() { keepOn('zbll', false); }
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (D && trainer.phase === 'idle' && ['home', 'off'].includes(root.dataset.view)) paintHome(); });

// ---------------------------------------------------------------- start
paintCube();
autoConnect(); onAuto((s) => { if (root.dataset.view === 'off' && !busy && !connected() && autoText() && !(known && s === 'look')) say(autoText()); });
bluetoothState().then((s) => { if (s !== 'ok' && !connected() && !autoText()) say(bluetoothText(s), !(s === 'blocked' && helperCan())); });
{
  const [own, reviews, saved] = await Promise.all([db.all('cases'), db.all('reviews'), db.setting('order')]).catch((e) => { kept(Promise.reject(e)); return [[], [], null]; });
  D = await loadCases(own); schedule.load(reviews); if (saved && saved.length === order.length) order = saved; paintHome();
}

// Testing on this PC only: ?sim = a cube you turn with the keyboard (csTimer's keys), held yellow on top.
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  const q = new URLSearchParams(location.search), hub = await import('../smart/hub.js');
  window.zbll = { hub, live, C, trainer, schedule, db, data: D, turns: () => turns };
  if (q.has('sim')) { const { holdFor } = await import('../smart/sets.js'); await hub.connectVirtual(); hub.virtualHold(holdFor('W')); }
}
