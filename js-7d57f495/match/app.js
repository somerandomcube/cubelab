// Match page: two players, the same scramble, the quicker time gets the point. On one computer (keys,
// touch or a Bluetooth cube each) or online with a code, where you see the other player's clock and cube.

import { EVENTS, eventById, store, createSession, addSolve, updateSolve, uid, fmtClock, fmtSolve, toast } from '../state.js';
import { newScramble, preload } from '../scramble.js';
import * as C from '../camera/cube/cube.js';
import * as hub1 from '../smart/hub.js';
import { openConnect, connectWindow } from '../smart/connect.js';
import { autoConnect } from '../smart/auto.js';
import { touch as fingers, say, awake, onBack } from '../phone.js';
import { Guide, followHtml, fixHtml } from '../smart/guide.js';
import { oneAway } from '../smart/missed.js';
import { packSolve } from '../smart/recon.js';
import { winner, score, champion, form, newCode, cleanCode, read } from './game.js';
import { host, join } from './net.js';

const $ = (s) => document.querySelector(s), esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'cubelab.match.v1', O = { names: ['Player 1', 'Player 2'], me: '', event: '333', target: 5, save: true };
try { Object.assign(O, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* fine */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(O)); } catch { /* storage off */ } };
const HOLD = 300, CUBE = new Set(['333', '333oh']);
const KEYS = [new Set('qweasdzxc123`'), new Set('iopjkl;nm,./890[]\'-=')]; // left and right half of the keyboard
const opts = (list, on) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(on) ? ' selected' : ''}>${esc(l)}</option>`).join('');

/** mode: null | 'local' | 'host' | 'guest'; mine = the players whose clock runs here; on = the two are connected */
let G = null, P = [], net = null, ready = null, hub2 = null, tick = 0;
const online = () => G && G.mode !== 'local', boss = () => G && G.mode !== 'guest', mine = (i) => G.mode === 'local' || i === G.me;
const round = () => G.rounds[G.rounds.length - 1], over = () => champion(G);
const send = (m) => { if (net) net.send(JSON.stringify(m)); };

// ---------------------------------------------------------------- setting up
function setup() {
  document.body.classList.remove('playing'); awake('match', false); if (unback) unback(); unback = null; const code = cleanCode(new URLSearchParams(location.hash.slice(1)).get('join'));
  $('#view').innerHTML = `<h1>Match</h1><p class="mt-lead">Same scramble, the quicker time gets the point.</p>
    <div class="mt-rules"><label>Event <select class="select sm" id="mtEvent">${opts(EVENTS.filter((e) => !/fm$/.test(e.id)).map((e) => [e.id, e.name]), O.event)}</select></label>
      <label>First to <select class="select sm" id="mtTarget">${opts([[3, '3 points'], [5, '5 points'], [7, '7 points'], [10, '10 points'], [0, 'no end']], O.target)}</select></label>
      <label class="mt-save"><input type="checkbox" class="switch" id="mtSave"${O.save ? ' checked' : ''} /> Save my times in a “Match” session</label></div>
    <div class="mt-modes"><form class="card" id="fLocal"><h2>${say('On this computer', 'On this phone')}</h2><label>${say('Left player', 'You (this side)')}<input class="text-input" maxlength="20" name="a" value="${esc(O.names[0])}" /></label><label>${say('Right player', 'The other side')}<input class="text-input" maxlength="20" name="b" value="${esc(O.names[1])}" /></label>
        <p class="hint">${say('Each player holds a key on their own half of the keyboard, their half of a touch screen, or uses their own Bluetooth cube.', 'Put the phone between you. Each player holds their own half of the screen, or uses their own Bluetooth cube.')} ${say('“My times” are the left player’s.', '“My times” are the first player’s.')}</p><button class="btn primary">Start</button></form>
      <div class="card" id="fOnline"><h2>Online</h2><label>Your name<input class="text-input" maxlength="20" id="mtMe" value="${esc(O.me)}" placeholder="Shown to the other player" /></label>
        <form id="fJoin"><label>Code from your friend<span class="mt-join"><input class="text-input" id="mtCode" maxlength="9" autocomplete="off" spellcheck="false" placeholder="ABC234" value="${code || ''}" /><button class="btn${code ? ' primary' : ''}">Join</button></span></label></form>
        <button type="button" class="btn${code ? '' : ' primary'}" id="mtHost">Create a match</button>
        <p class="hint">Your two browsers connect straight to each other, so each can see the other’s internet address. PeerJS’s free public server is only used to find each other.</p><p class="mt-err" role="alert"></p></div></div>`;
  $('#mtEvent').onchange = (e) => { O.event = e.target.value; keep(); ready = null; }; $('#mtTarget').onchange = (e) => { O.target = Number(e.target.value); keep(); }; $('#mtSave').onchange = (e) => { O.save = e.target.checked; keep(); };
  $('#fLocal').onsubmit = (e) => { e.preventDefault(); O.names = [e.target.a.value.trim() || 'Player 1', e.target.b.value.trim() || 'Player 2']; keep(); begin('local', O.names); newRound(); };
  $('#mtMe').onchange = (e) => { O.me = e.target.value.trim(); keep(); };
  $('#mtHost').onclick = create; $('#fJoin').onsubmit = (e) => { e.preventDefault(); const c = cleanCode($('#mtCode').value); if (c) enter(c); else err('A code is 6 letters and numbers, like ABC234.'); };
}
const err = (t) => { const el = $('.mt-err'); if (el) el.textContent = t; };
const WHY = { offline: 'The server that connects the two of you can’t be reached. Check your internet and try again.', nobody: 'Nobody is waiting under that code. Check it, and ask your friend to keep their page open.', full: 'That match already has two players.', blocked: 'Your two networks won’t connect to each other. A phone hotspot on one side usually helps.', taken: 'That code is in use. Try again.' };
const myName = () => ($('#mtMe') ? $('#mtMe').value.trim() : O.me) || 'Player';
async function create() {
  O.me = $('#mtMe').value.trim(); keep(); const b = $('#mtHost'); b.disabled = true; err('');
  const code = newCode();
  try { net = await host(code, { open: greet, data: hear, closed: dropped, lost: () => toast('The connection to the meeting server was lost. New players can’t join right now.') }); } catch (e) { b.disabled = false; err(WHY[e.why] || WHY.offline); return; }
  begin('host', [myName(), '…'], code);
}
async function enter(code) {
  O.me = $('#mtMe') ? $('#mtMe').value.trim() : O.me; keep(); for (const b of document.querySelectorAll('#fOnline button')) b.disabled = true; err('Connecting…');
  try { net = await join(code, { open() {}, data: hear, closed: dropped }); } catch (e) { for (const b of document.querySelectorAll('#fOnline button')) b.disabled = false; err(WHY[e.why] || WHY.offline); if (G) say('Not back yet. Try again.'); return; }
  const old = G && G.mode === 'guest' && G.code === code; if (!old) begin('guest', ['…', myName()], code);
  send({ t: 'hi', name: myName() }); G.on = true; cubeNews();
}
function leave() { send({ t: 'bye' }); const n = net; net = null; setTimeout(() => n && n.close(), 60); stopAll(); G = null; P = []; history.replaceState(null, '', location.pathname); setup(); }

// ---------------------------------------------------------------- the match
let unback = null, warned = 0;
/** the phone's back button doesn't throw a match away by accident: it takes two */
function guard() { if (unback) unback(); unback = onBack(() => { if (Date.now() - warned < 3000) { unback = null; leave(); return false; } warned = Date.now(); toast('Go back once more to leave the match'); return true; }); }
function begin(mode, names, code = null) {
  G = { mode, code, names, event: O.event, target: O.target, rounds: [], me: mode === 'guest' ? 1 : 0, on: mode === 'local' }; P = [0, 1].map(player); document.body.classList.add('playing'); awake('match', true); guard();
  const order = G.me ? [1, 0] : [0, 1];
  $('#view').innerHTML = `<div class="mt-bar"><span id="mtWhat"></span><span class="spacer"></span><button type="button" class="btn ghost sm" id="mtSkip">New scramble</button><button type="button" class="btn ghost sm" id="mtLeave">Leave</button></div>
    <div class="mt-wait" id="mtWait" hidden></div><div class="scramble" id="mtScr" aria-live="polite"></div><div class="mt-two ${mode}">${order.map(panel).join('')}</div><div class="mt-end" id="mtEnd" hidden></div><div class="mt-rounds" id="mtRounds"></div>`;
  $('#mtLeave').onclick = leave; $('#mtSkip').onclick = (e) => { e.currentTarget.blur(); if (!boss() || over() !== null) return; G.rounds.pop(); newRound(); };
  for (const p of P) { p.el = $(`.mt-p[data-p="${p.i}"]`); p.look(); if (mine(p.i)) touch(p); }
  sit(P[G.me], hub1); if (mode === 'local') rightCube(); paint(); waiting();
}
const panel = (i) => `<article class="mt-p${mine(i) ? '' : ' far'}" data-p="${i}"><header><b class="nm"></b><span class="pts"></span></header><div class="scramble small mt-own"></div><div class="scr-fix"></div><canvas class="mt-cube" hidden aria-label="The cube, live"></canvas><div class="mt-time" role="timer">0.00</div><div class="mt-say"></div><div class="mt-pen" hidden>${[['0', 'OK'], ['2', '+2'], ['dnf', 'DNF']].map(([v, l]) => `<button type="button" class="chip" data-pen="${v}">${l}</button>`).join('')}</div><footer><span class="mt-form"></span>${mine(i) ? '<button type="button" class="btn ghost sm" data-cube>Bluetooth cube</button>' : ''}</footer></article>`;
function waiting() {
  const w = $('#mtWait'); w.hidden = G.on; $('.mt-two').classList.toggle('off', !G.on); $('#mtScr').hidden = !G.on; if (G.on) return;
  const link = `${location.origin}${location.pathname}#join=${G.code}`;
  w.innerHTML = G.mode === 'host' ? `<p>Give your friend this code:</p><b>${G.code}</b><p>They open the Match page and type it in, or use the link.</p><button type="button" class="btn" id="mtCopy">Copy the link</button><p class="hint">Keep this page open. Waiting for them…</p>` : `<p>The connection was lost.</p><button type="button" class="btn primary" id="mtBack">Join again</button><p class="mt-err" role="alert"></p>`;
  if ($('#mtCopy')) $('#mtCopy').onclick = () => navigator.clipboard.writeText(link).then(() => toast('Link copied'), () => toast(link)); if ($('#mtBack')) $('#mtBack').onclick = () => enter(G.code);
}
async function newRound() {
  if (!boss()) return; const g = G, ev = eventById(G.event).scr || G.event, at = G.rounds.length; for (const p of P) p.reset(); $('#mtScr').textContent = 'generating scramble…';
  const get = () => newScramble(ev).then((r) => r.alg), next = ready && ready.ev === ev ? ready.p : get(); ready = null;
  let scr; try { scr = await next; } catch (e) { if (G === g) $('#mtScr').textContent = e.message; return; }
  if (G !== g || G.rounds.length !== at) return;
  const p = get(); p.catch(() => {}); ready = { ev, p }; G.rounds.push({ scr, res: [null, null] }); send({ t: 'round', i: at, scr }); deal();
}
/** a new scramble is on the table */
function deal() { const r = round(); $('#mtScr').textContent = r.scr; for (const p of P) { p.reset(); p.deal(r.scr); } paint(); }
function result(i, r, n = G.rounds.length - 1) {
  const rd = G.rounds[n]; if (!rd) return; const first = !rd.res[i]; rd.res[i] = r; paint(); for (const p of P) p.look();
  if (first && n === G.rounds.length - 1 && rd.res.every(Boolean)) after();
}
function after() { if (over() !== null) { stopAll(); paint(); return; } if (boss()) setTimeout(() => { if (G && round() && round().res.every(Boolean) && over() === null) newRound(); }, online() ? 1200 : 700); }
/** a penalty on your last finished solve; it can end the match, or bring it back to life */
function penalty(i, pen) {
  let n = G.rounds.length - 1; while (n >= 0 && !G.rounds[n].res[i]) n--; if (n < 0) return; const was = over();
  G.rounds[n].res[i] = { ...G.rounds[n].res[i], pen }; send({ t: 'res', i: n, r: { ms: G.rounds[n].res[i].ms, pen } }); if (P[i].saved && P[i].saved.n === n) updateSolve(P[i].saved.sid, P[i].saved.id, { pen });
  P[i].look(); paint(); if (was !== null && over() === null) after();
}
function paint() {
  const s = score(G.rounds), w = over(), ev = eventById(G.event); $('#mtWhat').textContent = `${ev.name}${G.target ? ` · first to ${G.target}` : ''}`; $('#mtSkip').hidden = !boss() || w !== null || !G.on;
  for (const p of P) { const f = form(G.rounds, p.i); p.$('.nm').textContent = G.names[p.i]; p.$('.pts').textContent = s[p.i]; p.$('.mt-form').textContent = f.n ? `best ${f.best === null ? '–' : fmtClock(f.best)} · mean ${f.mean === null ? '–' : fmtClock(f.mean)}` : ''; const c = p.$('[data-cube]'); if (c) { c.hidden = !CUBE.has(G.event); c.textContent = p.hub && p.hub.connected() ? p.hub.cube.name : 'Bluetooth cube'; } }
  const end = $('#mtEnd'); end.hidden = w === null; if (w !== null) { end.innerHTML = `<h2>${esc(G.names[w])} wins ${s[w]}–${s[1 - w]}</h2>${boss() ? '<button type="button" class="btn primary" id="mtAgain">Play again</button>' : '<p class="hint">The other player can start a new match.</p>'}`; if ($('#mtAgain')) $('#mtAgain').onclick = () => { G.rounds = []; sync(); newRound(); }; }
  const done = G.rounds.map((r, i) => ({ r, i })).filter(({ r }) => r.res.every(Boolean)).reverse().slice(0, 30), a = G.me, b = 1 - a, cell = ({ r }, i) => `<td class="${winner(r) === i ? 'won' : ''}">${fmtSolve(r.res[i])}</td>`;
  $('#mtRounds').innerHTML = done.length ? `<table class="mt-table"><thead><tr><th>${esc(G.names[a])}</th><th></th><th>${esc(G.names[b])}</th></tr></thead><tbody>${done.map((x) => `<tr title="${esc(x.r.scr)}">${cell(x, a)}<td class="n">${x.i + 1}</td>${cell(x, b)}</tr>`).join('')}</tbody></table>` : '';
}
const stopAll = () => { for (const p of P) p.cancel(); };

// ---------------------------------------------------------------- one player
function player(i) {
  const p = {
    i, el: null, st: 'idle', t0: 0, held: 0, turns: [], hub: null, offs: [], guide: null, set: false, view: null, saved: null, cool: 0, say: '', byCube: false, aside: false, // aside: the cube connected in the middle of a go started without it: leave that one alone
    $: (s) => p.el.querySelector(s),
    reset() { clearTimeout(p.held); p.st = 'idle'; p.aside = false; p.turns = []; p.set = false; if (p.el) p.look(); },
    cancel() { clearTimeout(p.held); if (p.st !== 'idle') { p.st = 'idle'; p.turns = []; p.look(); p.back(); } },
    /** that go is over: from here the cube counts */
    back() { if (!p.aside) return; p.aside = false; if (round() && !round().res[i]) p.deal(round().scr); p.look(); },
    /** may this player start now? */
    can: () => !!round() && !round().res[i] && over() === null && G.on && performance.now() > p.cool,
    down() {
      if (p.st === 'running') { p.stop(performance.now()); return; } if (p.st !== 'idle' || !p.can()) return;
      if (p.cubed()) { p.tell(p.set ? 'starts on your first turn' : 'scramble your cube first'); return; }
      p.st = 'holding'; p.byCube = false; p.look(); p.held = setTimeout(() => { if (p.st === 'holding') { p.st = 'ready'; p.look(); news(p, 'ready'); } }, HOLD);
    },
    up() { clearTimeout(p.held); if (p.st === 'ready') p.start(performance.now()); else if (p.st === 'holding') { p.st = 'idle'; p.look(); p.back(); } },
    start(at, byCube = false) { p.st = 'running'; p.byCube = byCube; p.t0 = at; p.turns = []; p.say = ''; p.look(); news(p, 'running'); cancelAnimationFrame(tick); tick = requestAnimationFrame(run); },
    stop(at) {
      const cube = p.cubed(), solved = !cube || C.isSolved(p.hub.cube.state), ms = Math.max(10, Math.round(at - p.t0)), pen = solved ? 0 : oneAway(p.hub.cube.state) ? 2 : 'dnf', n = G.rounds.length - 1, r = { ms, pen };
      p.st = 'idle'; p.set = p.aside = false; p.cool = performance.now() + 500; send({ t: 'res', i: n, r }); if (i === G.me && O.save) record(p, r, n, cube); result(i, r, n); p.tell(solved ? '' : pen === 2 ? 'one turn away: +2' : 'the cube isn’t solved: DNF');
    },
    cubed: () => !!(p.hub && !p.aside && p.hub.connected() && CUBE.has(G.event)),
    tell(t) { p.say = t; p.look(); },
    deal(scr) { const c = p.cubed(), own = p.$('.mt-own'); own.className = 'scramble small mt-own'; own.textContent = scr; p.$('.scr-fix').innerHTML = ''; p.el.classList.toggle('cubed', c); if (c) { p.guide ||= new Guide((g) => follow(p, g)); p.guide.load(scr, p.hub.cube.state); } else if (p.guide) { p.guide.seq++; p.guide.target = null; p.guide.path = null; p.guide.moves = []; } },
    look() {
      const t = p.$('.mt-time'), r = round() && round().res[i], last = r || lastOf(i); p.el.dataset.st = p.st; if (p.st !== 'running') t.textContent = p.st === 'idle' ? (last ? fmtSolve(last) : '0.00') : '0.00';
      t.classList.toggle('old', p.st === 'idle' && !r); p.$('.mt-pen').hidden = !mine(i) || !last || p.st !== 'idle'; for (const b of p.el.querySelectorAll('[data-pen]')) b.classList.toggle('on', !!last && String(last.pen) === b.dataset.pen);
      p.$('.mt-say').textContent = p.say || (p.st !== 'idle' ? '' : r && over() === null && !round().res[1 - i] ? `waiting for ${G.names[1 - i]}` : !r && round() && mine(i) && over() === null && !p.cubed() ? (fingers ? 'hold here, let go to start' : G.mode === 'local' ? `hold ${i ? 'L' : 'A'}, let go to start` : 'hold space, let go to start') : '');
    },
  };
  return p;
}
const lastOf = (i) => { for (let n = G.rounds.length - 1; n >= 0; n--) if (G.rounds[n].res[i]) return G.rounds[n].res[i]; return null; };
function run(now) { let any = false; for (const p of P) if (p.st === 'running') { any = true; p.$('.mt-time').textContent = fmtClock(Math.max(0, now - p.t0)); } if (any) tick = requestAnimationFrame(run); }
const news = (p, s) => { if (online() && mine(p.i)) send({ t: 'st', s }); };
function record(p, r, n, cube) {
  let sid = store.order.find((id) => store.sessions[id].event === G.event && store.sessions[id].name === 'Match' && !store.sessions[id].sub); sid ||= createSession('Match', G.event);
  const s = { id: uid(), ms: r.ms, pen: r.pen, scr: G.rounds[n].scr, ts: Date.now(), comment: `vs ${G.names[1 - p.i]}` }; if (cube && p.turns.length) s.bt = packSolve(p.turns, p.hub.gyroBetween(p.t0, p.t0 + p.turns[p.turns.length - 1].t)); addSolve(s, sid); p.saved = { n, sid, id: s.id };
}

// ---------------------------------------------------------------- Bluetooth cubes
function follow(p, g) {
  const was = p.set; p.set = g.ready; const own = p.$('.mt-own'); own.classList.add('follow'); own.classList.toggle('ready', g.ready); own.innerHTML = followHtml(g, round() ? round().scr : ''); p.$('.scr-fix').innerHTML = fixHtml(g);
  if (g.ready && !was) { p.hub.settle(); p.tell('scrambled · starts on your first turn'); news(p, 'ready'); } else if (!g.ready && was) { p.tell(''); news(p, 'idle'); }
}
function sit(p, hub) {
  p.hub = hub; const on = (t, f) => p.offs.push(hub.on(t, (x) => { if (P[p.i] === p) f(x); })); let sent = 0;
  on('move', (e) => {
    if (p.view) p.view.turn(e.m); send({ t: 'm', m: e.m }); if (!p.cubed()) return;
    if (p.st === 'running') { p.turns.push({ m: e.m, t: Math.max(0, e.t - p.t0), q: e.q }); if (C.isSolved(e.state)) p.stop(e.t); return; }
    if (p.set && p.st === 'idle' && p.can()) { p.start(e.t, true); p.turns.push({ m: e.m, t: 0, q: e.q }); return; }
    if (p.guide) p.guide.move(e.m, e.state);
  });
  on('gyro', (q) => { if (p.view) p.view.orient(q); const now = performance.now(); if (net && now - sent > 80) { sent = now; send({ t: 'g', q: q.map((x) => Math.round(x * 1000) / 1000) }); } });
  on('state', (s) => { if (p.view) p.view.set(s); send({ t: 'cube', on: true, state: Array.from(s) }); if (p.cubed() && p.st === 'running') { if (C.isSolved(s)) p.stop(performance.now()); } else if (p.cubed() && round() && !round().res[p.i]) p.deal(round().scr); });
  on('status', (c) => { if (c.status === 'connecting') return; if (c.status === 'on') p.aside = p.st !== 'idle' && !p.byCube; if (c.status === 'off' && p.st === 'running' && p.byCube) p.tell(say('cube disconnected: press any key to stop', 'cube disconnected: tap to stop')); else if (c.status === 'on' && p.st === 'running') p.tell(''); show(p, hub.connected()); cubeNews(); if (round() && !round().res[p.i] && p.st !== 'running') { p.set = false; p.deal(round().scr); p.look(); } paint(); });
  if (hub.connected()) show(p, true);
}
async function show(p, on) {
  const c = p.$('.mt-cube'); on &&= CUBE.has(G.event); c.hidden = !on; if (!on) return;
  if (!p.view) { const { CubeView } = await import('../smart/view3d.js'); if (p.view || P[p.i] !== p) return; try { p.view = new CubeView(c); p.view.live = p.hub === hub1; } catch { c.hidden = true; return; } }
  if (p.hub) { p.view.set(p.hub.cube.state); if (p.hub.cube.q) p.view.orient(p.hub.cube.q, true); }
}
const cubeNews = () => { if (online() && G.on) send(hub1.connected() ? { t: 'cube', on: true, state: Array.from(hub1.cube.state) } : { t: 'cube', on: false }); };
// the right player's own cube: a second copy of the cube module, so both can be connected at once
let open2 = null;
async function rightCube() { if (!hub2) { hub2 = await import('../smart/hub.js?right'); open2 = connectWindow(hub2, { virtual: false, title: say('Right player’s cube', 'The other player’s cube') }); } if (G && G.mode === 'local' && !P[1].hub) { sit(P[1], hub2); paint(); if (round() && !round().res[1] && P[1].cubed()) P[1].deal(round().scr); } }

// ---------------------------------------------------------------- the other player's browser
const sync = () => { if (G.mode === 'host') send({ t: 'sync', event: G.event, target: G.target, rounds: G.rounds.slice(-200), name: G.names[0] }); };
function greet() { G.on = true; sync(); cubeNews(); waiting(); if (!G.rounds.length) newRound(); else paint(); toast('Connected'); }
function hear(text) {
  const m = read(text); if (!m || !G || !online()) { if (m && !G) setTimeout(() => G && hear(text), 50); return; } const far = P[1 - G.me];
  if (m.t === 'hi') { G.names[1] = m.name || 'Player 2'; paint(); } else if (m.t === 'bye') { G.left = true; } else if (m.t === 'sync' && G.mode === 'guest') {
    const again = G.rounds.length && m.rounds.length; Object.assign(G, { event: m.event, target: m.target, rounds: m.rounds, on: true }); if (!EVENTS.some((e) => e.id === G.event)) G.event = '333'; G.names[0] = m.name || 'Player 1'; waiting(); if (again || m.rounds.length) deal(); else { stopAll(); paint(); P.forEach((p) => p.look()); }
  } else if (m.t === 'round' && G.mode === 'guest' && m.i <= G.rounds.length) { G.rounds.length = m.i; G.rounds.push({ scr: m.scr, res: [null, null] }); deal(); } else if (m.t === 'res') { if (m.i === G.rounds.length - 1) far.st = 'idle'; result(far.i, m.r, m.i); if (over() === null && round() && round().res.every(Boolean) && boss()) after(); } else if (m.t === 'st') {
    if (m.s === 'running') far.start(performance.now()); else { far.st = 'idle'; far.tell(m.s === 'ready' ? 'ready' : ''); }
  } else if (m.t === 'cube') { if (m.on) show(far, true).then(() => far.view && far.view.set(m.state)); else show(far, false); } else if (m.t === 'm' && far.view) far.view.turn(m.m); else if (m.t === 'g' && far.view) far.view.orient(m.q);
}
function dropped() { if (!G) return; G.on = false; stopAll(); const left = G.left; G.left = false; if (G.mode === 'guest') net = null; waiting(); paint(); toast(left ? `${G.names[1 - G.me]} left the match` : 'The connection was lost'); }

// ---------------------------------------------------------------- keys and touch
const typing = (e) => e.target.closest?.('input, textarea, select, dialog, [contenteditable]') || document.querySelector('dialog[open]');
const who = (e) => (!G || e.ctrlKey || e.metaKey || e.altKey ? null : online() ? (/^.$|Enter|Shift/.test(e.key) ? P[G.me] : null) : P.find((p) => KEYS[p.i].has(e.key.toLowerCase())) || null);
document.addEventListener('keydown', (e) => {
  if (!G || typing(e)) return; if (e.key === 'Escape') { for (const p of P) if (mine(p.i) && p.st !== 'running') p.cancel(); return; }
  const p = who(e); if (!p) return; if (e.key === ' ' || e.key === "'" || e.key === '/') e.preventDefault(); if (e.target.closest?.('button')) { if (e.key === ' ' || e.key === 'Enter') return; } if (!e.repeat) p.down();
});
document.addEventListener('keyup', (e) => { const p = who(e); if (p && !typing(e)) p.up(); });
function touch(p) {
  p.el.addEventListener('pointerdown', (e) => { if (e.target.closest('button, canvas, a') || e.button > 0) return; e.preventDefault(); p.down(); });
  for (const t of ['pointerup', 'pointerleave']) p.el.addEventListener(t, (e) => { if (!e.target.closest?.('button, canvas, a')) p.up(); }); p.el.addEventListener('pointercancel', () => { if (p.st !== 'running') p.cancel(); });
  p.el.addEventListener('contextmenu', (e) => e.preventDefault());
  p.el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; b.blur(); if (b.dataset.pen) penalty(p.i, b.dataset.pen === 'dnf' ? 'dnf' : Number(b.dataset.pen));
    else if ('cube' in b.dataset) { if (p.hub === hub2 && open2) open2(); else openConnect(); } else if ('cubeSolved' in b.dataset && p.hub === hub2) { e.stopPropagation(); hub2.markSolved(); }
  });
}
document.addEventListener('sync-may', (e) => { if (G) e.preventDefault(); });
addEventListener('pagehide', () => { if (online()) send({ t: 'bye' }); });
addEventListener('beforeunload', (e) => { if (G && G.rounds.some((r) => r.res.some(Boolean)) && over() === null) e.preventDefault(); });
addEventListener('hashchange', () => { if (!G) setup(); }); // an invite link opened in this tab
autoConnect({ when: () => !!G && CUBE.has(G.event), busy: () => P.some((p) => p.st !== 'idle') });
preload(); setup();
