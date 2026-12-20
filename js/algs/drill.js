// The drill screen. Three ways to practise the same cases:
//   cube   a Bluetooth cube and no scrambling: the case appears on the 3D cube, you do the alg on whatever
//          state your own cube is in, and the next case comes by itself. Works out how you're holding it.
//   space  a scramble and the spacebar, for any cube. The scramble is a random route, so it gives nothing away.
//   quiz   recognition only: a picture from a normal solving angle, four answers.

import * as C from '../camera/cube/cube.js';
import * as hub from '../smart/hub.js';
import { openConnect } from '../smart/connect.js';
import { autoConnect, autoText, onAuto } from '../smart/auto.js';

let cubeMode = () => false; // is a drill open that wants the cube?
import { ORI, REL, qangle } from '../smart/quat.js';
import { humanMoves, joinHalves, writeHuman, reported } from '../smart/human.js';
import { scrambleTo, warmUp } from '../smart/solve.js';
import { sideways, holdFor } from '../smart/sets.js';
import { deal, showState, lastAuf, pathOf, canon, canonOf, trim, splitAuf } from './data.js';
import { A, save, algsOf, mainAlg, log, undo, times, needsAlg, addOwn, Picker } from './store.js';
import { picture, isoSvg, fronts } from './draw.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sec = (ms) => (ms === null || ms === undefined ? '–' : (ms / 1000).toFixed(2)), F = 'URFDLB', TOUCH = matchMedia('(hover: none)').matches, rnd = (n) => Math.floor(Math.random() * n);
export const MODES = [['cube', 'Smart cube'], ['space', 'Scramble + spacebar'], ['quiz', 'Recognise']];
export const ORDERS = [['smart', 'Smart order'], ['odds', 'Like real solves'], ['random', 'Random'], ['once', 'Each once']];

/** own-frame state → how the cube itself would look when held in `ori` (for the 3D view) */
export function toPhysical(s, ori) { const g = C.ROTATIONS[ori].gather, m = ORI[ori].u2p, out = new Uint8Array(54); for (let i = 0; i < 54; i++) out[g[i]] = m[s[i]]; return out; }
const turnIn = (ori, p) => F[ORI[ori].p2u[p]]; // a physical layer, named the way you hold it

export function openDrill({ set, cases, onClose = () => {} }) {
  const el = document.createElement('div'); el.className = 'al-drill';
  el.innerHTML = `<div class="ad-top"><button type="button" class="btn ghost sm" data-back title="Esc">← ${esc(set.name)}</button><span class="ad-n">${cases.length === 1 ? esc(cases[0].name) : `${cases.length} cases`}</span>
      <div class="seg-ctl" role="radiogroup" aria-label="How to practise">${MODES.map(([id, l]) => `<button type="button" role="radio" data-mode="${id}">${l}</button>`).join('')}</div>
      <select class="select sm" data-order aria-label="Order">${ORDERS.map(([id, l]) => `<option value="${id}">${l}</option>`).join('')}</select>
      ${set.id === 'pll' || set.id === 'zbll' ? '<label class="ad-opt" title="Off: the next case comes as soon as the alg is done"><input type="checkbox" data-auf /> finish the last U turn</label>' : ''}
      <button type="button" class="btn ghost sm ad-cube" data-cube></button></div>
    <div class="ad-body"><aside class="ad-side"><div class="ad-last"></div><div class="ad-sum"></div><div class="ad-list"></div></aside><main class="ad-stage"></main></div>`;
  document.body.append(el); document.body.classList.add('al-drilling');
  const $ = (s) => el.querySelector(s), stage = $('.ad-stage');
  let mode = A.mode === 'cube' && !hub.connected() && !hub.supported() ? 'space' : A.mode, picker = new Picker(cases, A.order), st = null, view = null, session = [], last = null, seq = 0, hold = 0, raf = 0, alive = true, tNext = 0, tWrong = 0, slip = -1, fixTo = 0;
  $('[data-order]').value = A.order; if ($('[data-auf]')) $('[data-auf]').checked = A.auf;

  const pickSlot = (c) => { if (set.id !== 'f2l') return null; const have = [...new Set(algsOf(c).map((a) => a.slot))], ok = have.filter((s) => A.slots.includes(s)); return (ok.length ? ok : have)[rnd((ok.length ? ok : have).length)]; };
  function dealCase(c, { plain = false, same = null } = {}) {
    const slot = same ? same.slot : pickSlot(c), a = mainAlg(c, slot); if (same) return { ...same };
    const d = deal(set, c, a.alg, { angle: !plain }), auf = set.id === 'pll' || set.id === 'zbll' ? lastAuf(d.end) : '';
    return { c, slot, main: a.alg, ...d, tokens: [d.pre, ...d.alg.split(' '), A.auf ? auf : ''].filter(Boolean) };
  }

  // ------------------------------------------------------------ the side: last case, session
  function side() {
    const ok = session.filter((x) => x.ok), timed = ok.filter((x) => !x.shown && x.total !== null), mean = (f) => (timed.length ? timed.reduce((a, x) => a + f(x), 0) / timed.length : null);
    $('.ad-sum').innerHTML = session.length ? `<span><b>${session.length}</b> done</span>${session.length - ok.length ? `<span class="bad"><b>${session.length - ok.length}</b> missed</span>` : ''}<span>mean <b>${sec(mean((x) => x.total))}</b></span>${mode === 'cube' ? `<span>see it <b>${sec(mean((x) => x.recog ?? 0))}</b></span><span>turn it <b>${sec(mean((x) => x.exec))}</b></span>` : ''}` : '';
    $('.ad-list').innerHTML = session.slice().reverse().slice(0, 60).map((x, i) => `<button type="button" class="ad-row${x.ok ? '' : ' miss'}${x === last ? ' on' : ''}" data-i="${session.length - 1 - i}"><span>${esc(x.c.short)}</span><b>${x.ok ? sec(x.total) : 'missed'}</b><i>${x.recog !== null && x.recog !== undefined ? `${sec(x.recog)} + ${sec(x.exec)}` : x.shown ? 'alg shown' : ''}</i></button>`).join('');
    lastBox();
  }
  function lastBox() {
    const x = last, box = $('.ad-last'); if (!x) { box.innerHTML = '<p class="hint">Each case shows up here when you’ve done it.</p>'; return; }
    const t = times(x.c.id), main = mainAlg(x.c, x.slot);
    box.innerHTML = `<div class="ad-l1">${picture(set, main ? showState(set.id, main.alg) : x.c.state, { ori: fronts(A.cross)[0] })}<div><b>${esc(x.c.name)}</b><span class="${x.ok ? 'good' : 'bad'}">${x.ok ? (x.total !== null ? `${sec(x.total)} s` : 'right') : 'missed'}${x.pb ? ' · best' : ''}</span><small>${t.n} ${t.n === 1 ? 'go' : 'goes'}${t.total !== null ? ` · usually ${sec(t.total)}` : ''}</small></div></div>
      <div class="ad-alg">${esc(main ? main.alg : '')}</div>
      ${x.did ? `<p class="ad-did">You did <b>${esc(x.did)}</b>${x.canAdd ? ' <button type="button" class="al-link" data-add>use this as my alg</button>' : ''}</p>` : ''}${x.stop ? `<p class="hint">${x.stop}</p>` : ''}
      ${mode !== 'quiz' ? `<div class="btn-row"><button type="button" class="btn ghost sm" data-again>Again</button>${x.ok && mode === 'space' ? '<button type="button" class="btn ghost sm" data-miss>I got it wrong <kbd>X</kbd></button>' : ''}</div>` : ''}`;
  }
  function done(x) {
    const before = times(x.c.id).best; last = { total: x.exec === null || x.exec === undefined ? null : (x.recog || 0) + x.exec, ...x }; last.pb = last.ok && !last.shown && last.total !== null && before !== null && last.total < before;
    log(x.c.id, x); session.push(last); if (!x.ok) picker.again(x.c, 3); side();
  }

  // ------------------------------------------------------------ smart cube
  function cubeStage() {
    if (!hub.connected()) {
      stage.innerHTML = `<div class="ad-empty"><h2>Connect your cube</h2><p>The case shows up on screen and you do the alg on the cube in your hands, whatever state it’s in. Nothing to scramble, and the next case comes by itself.</p><p class="hint" data-auto>${autoText()}</p><div class="btn-row center"><button type="button" class="btn primary" data-cube>Connect a cube</button><button type="button" class="btn" data-mode="space">No smart cube</button></div></div>`; view = null; return;
    }
    stage.innerHTML = '<canvas class="ad-view" aria-label="The case, held like your cube"></canvas><div class="ad-tokens"></div><div class="ad-time"></div><div class="ad-say"></div><div class="ad-foot"><button type="button" class="btn ghost sm" data-show>Show the alg</button><button type="button" class="btn ghost sm" data-skip>Skip</button></div>';
    import('../smart/view3d.js').then(({ CubeView }) => {
      const cv = stage.querySelector('.ad-view'); if (!cv || !alive) return;
      if (view) view.destroy(); try { view = new CubeView(cv); } catch { view = null; say('This browser can’t draw the 3D cube.'); }
      nextCube();
    });
  }
  const say = (t, cls = '') => { const s = stage.querySelector('.ad-say'); if (s) { s.innerHTML = t; s.className = `ad-say ${cls}`; } };
  function chooseHold() {
    const f = fronts(A.cross); if (hub.cube.kind === 'virtual') { if (!f.includes(hold)) hold = holdFor(A.cross); hub.virtualHold(hold); return hold; }
    if (!hub.straight()) { hold = holdFor(A.cross); hub.recentre(hold, true); return hold; } // just connected: probably held the usual way, the first alg you finish tells
    if (hub.cube.q) { const d = f.map((o) => [qangle(ORI[o].q, hub.cube.q), o]).sort((a, b) => a[0] - b[0]); hold = d[0][1]; return hold; }
    if (!f.includes(hold)) hold = holdFor(A.cross); return hold;
  }
  function nextCube(same = null) {
    if (!alive || mode !== 'cube' || !hub.connected()) return; clearTimeout(tNext); clearTimeout(tWrong);
    const c = same ? same.c : picker.next(), shown = same ? true : needsAlg(c.id), d = dealCase(c, { plain: shown, same }), o = chooseHold();
    st = { ...d, shown, hold: o, states: ORI.map(() => d.state), path: pathOf(d.state, d.tokens), at: 0, turns: [], t0: performance.now(), missed: !!(same && same.missed), over: false };
    if (view) { view.set(toPhysical(d.state, o)); view.orient(hub.cube.q || ORI[o].q, true); }
    tokens(); say(''); clock();
  }
  function tokens() {
    const box = stage.querySelector('.ad-tokens'); if (!box) return;
    box.innerHTML = st.shown ? st.tokens.map((t, i) => `<span class="${i < st.at ? 'done' : i === st.at ? 'now' : ''}${i === st.at && st.off ? ' off' : ''}">${esc(t)}</span>`).join(' ') : ''; const b = stage.querySelector('[data-show]'); if (b) b.disabled = st.shown;
  }
  function clock() {
    cancelAnimationFrame(raf); const tick = () => { if (!alive || !st || mode !== 'cube') return; const box = stage.querySelector('.ad-time'); if (!box) return; box.textContent = st.over ? sec(st.total) : sec(st.turns.length ? performance.now() - st.turns[0].t : performance.now() - st.t0); box.className = `ad-time${st.over ? ' over' : st.turns.length ? ' run' : ''}`; if (!st.over) raf = requestAnimationFrame(tick); }; tick();
  }
  function onMove(e) {
    if (view && mode === 'cube') view.turn(e.m); if (mode !== 'cube' || !st || st.over) return;
    st.turns.push({ m: e.m, t: e.t, q: e.q }); const n = st.turns.length;
    for (let o = 0; o < 24; o++) st.states[o] = C.apply(st.states[o], turnIn(o, e.p), e.dir);
    // one layer all the way round: "I'm stuck"
    if (n >= 4 && st.turns.slice(-4).every((x) => x.m === e.m)) { stuck(); return; }
    const o = [st.hold, ...fronts(A.cross)].find((k) => set.done(st.states[k], A.auf)); if (o !== undefined) {
      if (!hub.straight()) { hub.recentre(o); finish(o); return; }
      if (o === st.hold || !hub.cube.q) { finish(o); return; }
      if (!set.done(st.states[st.hold], false)) { turned(o); return; } // only the last U turn is missing: an N or H perm looks done from another side
    }
    let at = -1; for (const k of fronts(A.cross)) for (let i = st.path.length - 1; i > at; i--) if (C.equal(st.path[i], st.states[k])) at = i;
    if (at >= 0) { st.at = at; st.since = n; st.off = false; } else st.off = n - (st.since || 0) > 2; if (st.shown) tokens();
    clearTimeout(tWrong); tWrong = setTimeout(() => { if (st && !st.over && st.turns.length === n && n > 5) say(`Not solved. ${whereOff() || ''} Turn any layer all the way round to see the alg and start it again.`, 'bad'); }, 1400);
  }
  // how far the turns follow one of the case's algs, whichever way it's held
  function bestRead() {
    let best = { len: 0 }; for (const o of fronts(A.cross)) { const mine = canon(st.turns.map((x) => turnIn(o, F.indexOf(x.m[0])) + x.m.slice(1))); while (mine.length && /^U\d$/.test(mine[0])) mine.shift(); for (const a of algsOf(st.c)) { const b = canonOf(a.alg); let k = 0; while (k < mine.length && k < b.length && mine[k] === b[k]) k++; if (k > best.len) best = { len: k, alg: a.alg, of: b.length }; } } return best;
  }
  const tokensAt = (alg, groups) => { const list = splitAuf(alg).alg.split(' '); let k = 0; while (k < list.length && trim(canon(reported(list.slice(0, k + 1).join(' '), 0).turns.map((x) => x.m))).length <= groups) k++; return [list.slice(0, k), list.slice(k)]; };
  function whereOff() { const b = bestRead(); if (b.len < 3) return ''; const [did, left] = tokensAt(b.alg, b.len); return left.length ? `Right up to <b>${esc(did.join(' '))}</b>, then it goes <b>${esc(left.slice(0, 3).join(' '))}</b>.` : ''; }
  function stuck() {
    clearTimeout(tWrong); const note = whereOff(); if (!st.missed) { st.missed = true; const keep = st; done({ c: st.c, slot: st.slot, ok: false, recog: null, exec: null }); st = keep; }
    nextCube(st); say(`${note ? note + ' ' : ''}Here’s the alg. Do it now.`);
  }
  // right alg, but a quarter turn away from how the gyro says you hold it: your angle or the gyro is off.
  // The same difference twice running means it's the gyro.
  function turned(o) {
    clearTimeout(tWrong); const d = REL[st.hold][o]; if (slip === d) { slip = -1; hub.nudge(st.hold, o); finish(o); return; }
    slip = d; st.over = true; st.total = st.turns[st.turns.length - 1].t - st.t0; const k = st;
    say('Right alg, wrong angle. <button type="button" class="al-link" data-turned>No, the cube on screen is turned</button>', 'bad'); fixTo = o;
    tNext = setTimeout(() => { nextCube(k); if (st && !k.shown) { st.shown = false; tokens(); } }, 2200);
  }
  function finish(o) {
    if (o === st.hold) slip = -1;
    clearTimeout(tWrong); st.over = true; const t = st.turns, t1 = t[0].t, end = t[t.length - 1].t, wait = t1 - st.t0, recog = wait > 15000 ? null : Math.max(0, wait), exec = end - t1; st.total = (recog || 0) + exec;
    const mine = trim(canon(t.map((x) => turnIn(o, F.indexOf(x.m[0])) + x.m.slice(1)))).join(), hit = algsOf(st.c).find((a) => canonOf(a.alg).join() === mine);
    const read = joinHalves(humanMoves(t, { start: o, gyroWeight: o === st.hold ? 2.5 : 0 }).moves); let p = 0, q = read.length; while (p < q && read[p].face === 'U') p++; while (q > p && read[q - 1].face === 'U') q--;
    const did = writeHuman(read.slice(p, q)), plain = hit ? hit.alg : did;
    if (!st.missed || st.shown) done({ c: st.c, slot: st.slot, ok: true, shown: st.shown, recog, exec, alg: plain || null, did: hit && hit.alg === st.main ? '' : did, canAdd: !hit && did.split(' ').length > 3, stop: stopAt(read.slice(p, q), exec) });
    tokens(); tNext = setTimeout(() => nextCube(), st.shown ? 700 : 380);
  }
  function stopAt(list, exec) { // the longest break inside the alg
    let g = 0, at = 0; for (let i = 1; i < list.length; i++) { const d = list[i].t1 - list[i - 1].t1; if (d > g) { g = d; at = i; } }
    return list.length > 5 && g > 300 && g > 3 * (exec / list.length) ? `Longest stop: ${sec(g)} s after <b>${esc(writeHuman(list.slice(Math.max(0, at - 4), at)))}</b>` : '';
  }

  // ------------------------------------------------------------ scramble + spacebar
  let ahead = null, run = 'idle', t0 = 0, th = 0;
  const prepare = async () => { const c = picker.next(), d = dealCase(c), m = await scrambleTo(d.state, { ms: 60 }); return { ...d, scr: sideways(m, holdFor(A.cross)).join(' ') }; };
  async function nextSpace(same = null) {
    const me = ++seq; run = 'idle'; stage.innerHTML = `<div class="ad-scr">…</div><div class="ad-time big">0.00</div><div class="ad-say">${TOUCH ? 'press and hold, let go to start, tap to stop' : 'hold <kbd>Space</kbd>, let go to start, any key to stop'}</div>`;
    const d = same || (await (ahead || prepare())); ahead = null; if (me !== seq || mode !== 'space' || !alive) return; st = d; stage.querySelector('.ad-scr').textContent = d.scr; ahead = prepare(); ahead.catch(() => { ahead = null; });
  }
  function spaceTick() { cancelAnimationFrame(raf); const tick = () => { if (run !== 'run') return; const b = stage.querySelector('.ad-time'); if (b) b.textContent = sec(performance.now() - t0); raf = requestAnimationFrame(tick); }; tick(); }
  const paintRun = () => { const b = stage.querySelector('.ad-time'); if (b) b.className = `ad-time big ${run}`; document.body.classList.toggle('timing', run === 'run'); };
  function press() {
    if (run === 'run') { const ms = performance.now() - t0; run = 'after'; paintRun(); stage.querySelector('.ad-time').textContent = sec(ms); done({ c: st.c, slot: st.slot, ok: true, recog: null, exec: ms, mode: 'space' }); last.scr = st.scr; last.st = st; showAfter(); return; }
    if (run === 'after') { nextSpace(); return; }
    if (run === 'idle' && st && st.scr && !stage.querySelector('.ad-scr').textContent.startsWith('…')) { run = 'hold'; paintRun(); clearTimeout(th); th = setTimeout(() => { if (run === 'hold') { run = 'ready'; paintRun(); } }, 250); }
  }
  function release() { clearTimeout(th); if (run === 'ready') { run = 'run'; t0 = performance.now(); paintRun(); spaceTick(); } else if (run === 'hold') { run = 'idle'; paintRun(); } }
  function showAfter() { const a = mainAlg(st.c, st.slot), s = stage.querySelector('.ad-say'); s.innerHTML = `<div class="ad-was">${picture(set, showState(set.id, a.alg), { ori: fronts(A.cross)[0] })}<div><b>${esc(st.c.name)}</b><span class="mono">${esc(a.alg)}</span></div></div><div>${TOUCH ? 'tap for the next one' : '<kbd>Space</kbd> next · <kbd>X</kbd> I got it wrong'}</div>`; }
  function missed() { if (!last || !last.ok) return; undo(last.c.id); last.ok = false; last.pb = false; last.total = null; log(last.c.id, { ok: false, mode }); picker.again(last.c, 3); side(); }

  // ------------------------------------------------------------ recognition quiz
  function nextQuiz() {
    const c = picker.next(), d = dealCase(c), f = fronts(A.cross), near = set.cases.filter((x) => x !== c && x.sub === c.sub), far = set.cases.filter((x) => x !== c && x.sub !== c.sub), take = (a, n) => { const l = [...a], out = []; while (l.length && out.length < n) out.push(l.splice(rnd(l.length), 1)[0]); return out; };
    const wrong = take(near, 3); wrong.push(...take(far, 3 - wrong.length)); const opts = [c, ...wrong].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    const name = (x) => (set.id === 'pll' ? x.name : mainAlg(x, set.id === 'f2l' ? d.slot : null)?.alg || mainAlg(x).alg);
    st = { ...d, opts, t0: performance.now(), wrong: false };
    stage.innerHTML = `<div class="ad-quiz">${isoSvg(d.state, { set: set.id, ori: f[rnd(4)], full: true })}</div><div class="ad-time"></div><div class="ad-opts${set.id === 'pll' ? ' names' : ''}">${opts.map((x, i) => `<button type="button" class="btn" data-opt="${i}"><kbd>${i + 1}</kbd> ${esc(name(x))}</button>`).join('')}</div><div class="ad-say">${set.id === 'f2l' ? 'Which alg solves the open pair?' : set.id === 'pll' ? 'Which one is it?' : 'Which alg is it? The angle can be a U turn off.'}</div>`;
  }
  function answer(i) {
    const x = st && st.opts && st.opts[i]; if (!x || st.over) return; const b = stage.querySelectorAll('[data-opt]')[i];
    if (x === st.c) { const ms = performance.now() - st.t0; st.over = true; b.classList.add('right'); stage.querySelector('.ad-time').textContent = sec(ms); if (!st.wrong) { done({ c: st.c, slot: st.slot, ok: true, recog: ms > 30000 ? null : ms, exec: 0, mode: 'quiz' }); } setTimeout(() => mode === 'quiz' && alive && nextQuiz(), st.wrong ? 900 : 350); } else { b.classList.add('wrong'); b.disabled = true; if (!st.wrong) { st.wrong = true; done({ c: st.c, slot: st.slot, ok: false, mode: 'quiz' }); } }
  }

  // ------------------------------------------------------------ wiring
  function start() {
    seq++; cancelAnimationFrame(raf); clearTimeout(tNext); clearTimeout(tWrong); st = null; run = 'idle'; document.body.classList.remove('timing'); if (view) { view.destroy(); view = null; } if (mode !== 'space') ahead = null;
    el.querySelectorAll('.seg-ctl [data-mode]').forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    paintCube(); side(); if (mode === 'cube') cubeStage(); else if (mode === 'space') { warmUp(); nextSpace(); } else nextQuiz();
  }
  function paintCube() { const b = $('.ad-cube'), on = hub.connected(); b.textContent = on ? [hub.cube.name, hub.cube.battery != null && `${hub.cube.battery}%`].filter(Boolean).join(' · ') : 'Connect cube'; b.classList.toggle('on', on); }
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) { if (mode === 'space' && run === 'run') press(); return; } const d = b.dataset; b.blur();
    if ('back' in d) close(); else if (d.mode) { mode = d.mode; A.mode = mode; save(); picker = new Picker(cases, A.order); start(); } else if ('cube' in d) openConnect();
    else if ('turned' in d) { slip = -1; hub.nudge(st.hold, fixTo); nextCube(); }
    else if ('skip' in d) nextCube(); else if ('show' in d) { if (!st.missed) { st.missed = true; const k = st; done({ c: k.c, slot: k.slot, ok: false }); st = k; } nextCube(st); }
    else if ('again' in d) { const x = last; if (!x) return; if (mode === 'cube') { picker.back.push({ c: x.c, n: 0 }); nextCube(); } else { picker.back.push({ c: x.c, n: 0 }); ahead = null; nextSpace(); } }
    else if ('miss' in d) missed(); else if ('add' in d) { const s = set.id === 'f2l' ? last.slot || 0 : undefined; addOwn(last.c, last.did, s); last.canAdd = false; side(); } else if (d.opt) answer(+d.opt); else if (d.i) { last = session[+d.i]; side(); }
  });
  $('[data-order]').addEventListener('change', (e) => { A.order = e.target.value; save(); picker = new Picker(cases, A.order); ahead = null; e.target.blur(); start(); });
  $('[data-auf]')?.addEventListener('change', (e) => { A.auf = e.target.checked; save(); e.target.blur(); start(); });
  const typing = (e) => e.target.closest && e.target.closest('input[type=text], textarea, select');
  const onKey = (e) => {
    if (document.querySelector('dialog[open]') || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return; const down = e.type === 'keydown';
    if (e.code === 'Escape') { if (down) { if (mode === 'space' && run === 'run') { run = 'idle'; paintRun(); stage.querySelector('.ad-time').textContent = '0.00'; } else close(); } return; }
    if (mode === 'space') { if (down && !e.repeat && run === 'run') { e.preventDefault(); press(); return; } if (e.code === 'Space') { e.preventDefault(); if (down && !e.repeat) press(); if (!down) release(); } else if (down && e.code === 'KeyX' && run === 'after') missed(); } else if (mode === 'quiz') { const n = /^(?:Digit|Numpad)([1-4])$/.exec(e.code); if (n && down && !e.repeat) { e.preventDefault(); answer(+n[1] - 1); } } else if (e.code === 'Space') e.preventDefault();
  };
  const touch = (e) => { if (mode !== 'space' || e.pointerType === 'mouse' || e.target.closest('button, select, .ad-side, .ad-top')) return; e.preventDefault(); if (e.type === 'pointerdown') press(); else release(); };
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey); el.addEventListener('pointerdown', touch); el.addEventListener('pointerup', touch);
  const offs = [hub.on('move', onMove), hub.on('gyro', (q) => { if (view && mode === 'cube') view.orient(q); }), hub.on('battery', paintCube), hub.on('status', () => { paintCube(); if (mode === 'cube') start(); }), onAuto(() => { const p = stage.querySelector('[data-auto]'); if (p) p.textContent = autoText(); })];
  let lock = null; navigator.wakeLock?.request('screen').then((l) => { if (alive) lock = l; else l.release(); }).catch(() => {});
  function close() { if (!alive) return; alive = false; cancelAnimationFrame(raf); clearTimeout(tNext); clearTimeout(tWrong); offs.forEach((f) => f()); window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); if (view) view.destroy(); if (lock) lock.release(); el.remove(); document.body.classList.remove('al-drilling', 'timing'); save(true); onClose(session); }
  start(); cubeMode = () => alive && mode === 'cube'; autoConnect({ when: () => cubeMode() });
  return { close, get state() { return st; }, get mode() { return mode; } };
}
