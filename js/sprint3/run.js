// One block of the 3×3 Sprint, full screen: solves, crosses, or F2L without stopping. With a smart cube
// nothing has to be pressed: follow the scramble, look, turn. It stops by itself and the next scramble is
// already there; U4 goes on from the end screen. Without one, Space does it (F2L without stopping needs the cube).

import * as C from '../camera/cube/cube.js';
import { SplitTimer, fmtRun, nextScramble, prefetch } from '../sprint/clock.js';
import { CubeRun, cubeBtn, cubeOn, liveCube, openConnect, on as onCube } from '../sprint/cube.js';
import * as hub from '../smart/hub.js';
import { say, hint as keyHint, awake, onBack } from '../phone.js';
import { autoText, onAuto } from '../smart/auto.js';
import { oneAway } from '../smart/missed.js';
import { putRight } from '../smart/level.js';
import { onRound, roundHint, roundDots } from '../smart/round.js';
import { scrambledState } from '../smart/recon.js';
import { studyOf, tips } from '../smart/study.js';
import { shortestCross, mountReport } from '../smart/report.js';
import { A } from '../algs/store.js';
import { avgMs, effMs, updateSolve, deleteSolve, copyText, toast } from '../state.js';
import { esc, btn, onAct, isTyping } from '../sprint/ui.js';
import { S, save, day, solvesOn, logSolve, count, before, coldAverages } from './data.js';
import { crossOf, crossPair, f2lOf, readCross, readFlow, groupsOf, METER } from './measure.js';

const COLOUR = ['white', 'red', 'green', 'yellow', 'orange', 'blue'], sec = (ms) => (ms === null || ms === undefined ? '–' : (ms / 1000).toFixed(2)), mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const time = (x) => (x.pen === 'dnf' ? `DNF(${fmtRun(x.ms)})` : `${fmtRun(effMs(x))}${x.pen === 2 ? '+' : ''}`), some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * block: from plan.js; k: the day; focus: today's, or null; num: { u, list, usual, goal } from your recorded solves, or null;
 * steps(): [{ title, state, on }]; next(): the block after this one, or null; onNext(), onClose()
 */
export function openRun({ block, k, focus, num, steps, next, onNext, onClose }) {
  const kind = block.kind, meter = focus ? METER[focus] : null;
  let scr = null, live = null, still = null, insp = 0, inspT = 0, pen = 0, plan = null, last = null, lastState = 'idle', sum = count(k, block.id) >= block.n, alive = true, asked = 0, wait = 0, detail = null, report = null, redo = false;
  const el = document.createElement('div'); el.className = `sx-tv s3-run k-${kind}`;
  el.innerHTML = `<div class="tv-top"><button type="button" class="btn ghost sm" data-act="close" title="Esc">← Today</button><span class="tv-block"><b>${esc(block.title)}</b></span><span class="s3-count"></span><span class="tv-steps"></span><span class="s3-cube"></span></div>
    <div class="tm-layout tv-layout"><aside class="tm-side tv-side"></aside><div class="tm-stage tv-stage"><div class="tm-toolbar"></div><div class="scramble"></div><div class="scr-fix"></div><div class="timer-zone tv-zone zone"></div><div class="tm-bottom"><p class="s3-say"></p><div class="tv-img"></div></div></div></div><dialog class="site-dialog tv-detail"></dialog>`;
  document.body.append(el); document.body.classList.add('tv-open');
  const $ = (s) => el.querySelector(s), goal = kind === 'cross' ? (s) => (S.pair ? crossPair(s) : crossOf(s)) !== null : kind === 'flow' ? (s) => f2lOf(s) !== null : C.isSolved;

  const timer = new SplitTimer({
    phases: 1, hold: 300,
    onChange: () => { document.body.classList.toggle('timing', timer.running || !!insp); if (timer.state !== lastState) { lastState = timer.state; if (timer.running) { endLook(); run.begin(); last = null; } zone(); } else tick(); },
    onStop: ({ ms }) => { document.body.classList.remove('timing'); stopped(ms); },
  });
  const run = new CubeRun({
    blind: false, goal: (s) => goal(s), running: () => timer.running, t0: () => timer.t0,
    start: (t) => { if (!sum && !wait) timer.go(t); }, first: () => {}, solved: (t) => timer.press(t), late: () => { if (wait && goal(hub.cube.state)) { clearTimeout(wait); wait = 0; finish(); } },
    change: () => { if (!alive || timer.running) return; scramble(); if (run.ready && !sum && !insp && looking() && !timer.armed) look(); },
  });

  // ---------------------------------------------------------------- inspection and planning
  const looking = () => kind === 'cross' || (kind === 'solves' && !!S.insp[block.id]);
  function look() { insp = performance.now(); clearInterval(inspT); inspT = setInterval(tick, 100); document.body.classList.add('timing'); zone(); }
  function endLook() { if (!insp) return; const t = performance.now() - insp; plan = Math.round(t); pen = kind === 'cross' ? 0 : t > 17000 ? 'dnf' : t > 15000 ? 2 : 0; insp = 0; clearInterval(inspT); }
  function cancel() { insp = 0; clearInterval(inspT); pen = 0; plan = null; timer.cancel(); document.body.classList.remove('timing'); zone(); if (scr) run.load(scr.alg); }

  // ---------------------------------------------------------------- one go
  async function load(same = null) {
    const me = ++asked; redo = !!same; if (!same) { scr = null; scramble(); } const got = same || (await nextScramble('333')); if (!alive || me !== asked) return; scr = got; pen = 0; plan = null; scramble(); run.load(scr.alg); picture();
  }
  let held = null;
  function stopped(ms) {
    const r = run.result(); held = { ms, r, mine: run.mine && cubeOn() };
    // you stopped the clock and the cube isn't there yet: its last turns can still be in the air
    if (held.mine && !goal(hub.cube.state)) wait = setTimeout(() => { wait = 0; finish(); }, 700); else finish();
  }
  function finish() {
    const { ms, mine } = held, r = held.r && run.valid ? run.result() : held.r, there = !mine || goal(hub.cube.state), turns = run.turns.slice(), at = scr;
    if (kind === 'solves') {
      let p = pen; if (mine && !there) p = oneAway(hub.cube.state) && p !== 'dnf' ? 2 : 'dnf';
      const x = logSolve({ ms, pen: p, scr: at ? at.alg : '', ...(r && r.bt ? { bt: r.bt } : {}) }, k, block.id); last = { x };
      if (mine && !there) { const was = pen, moved = hub.cube.lastMove; toast(p === 2 ? 'One turn away: +2' : 'The cube says it isn’t solved: DNF', { label: 'It is solved', run: () => { updateSolve(sidOf(x.id), x.id, { pen: was, bt: undefined }); if (hub.cube.lastMove === moved) hub.markSolved(); redraw(); } }); }
      explain(x);
    } else {
      if (!there || (kind === 'flow' && !r) || (mine && !r)) { toast(mine && there ? 'Some turns got lost, so this one doesn’t count' : `The ${kind === 'cross' ? 'cross' : 'F2L'} wasn’t done yet, so this one doesn’t count`); load(at); zone(); return; }
      if (kind === 'cross') cross(at, ms, r ? turns : null); else flow(at, ms, turns);
    }
    if (!sum && count(k, block.id) >= block.n && kind === 'solves') sum = true; redraw(); load();
  }
  const sidOf = (id) => (solvesOn(k, block.id).find((y) => y.id === id) || {}).sid;
  async function cross(at, ms, turns) {
    const me = (last = { text: '…' }), again = redo, x = turns ? readCross(at.alg, turns) : null, colour = x ? x.colour : { W: 0, R: 1, G: 2, Y: 3, O: 4, B: 5 }[A.cross] ?? 0, go = { ms: x ? x.ms : ms, n: x ? x.n : null, stop: x ? x.stop : null, plan, colour, ...(x && x.pair ? { pair: x.pair } : {}), ...(again ? { again: 1 } : {}) };
    const best = await shortestCross({ scr: at.alg }, colour).catch((e) => { console.error(e); return null; }); go.best = best ? best.n : null; day(k).cross.push(go); save();
    me.text = `${go.n === null ? `${sec(go.ms)} s` : `<b class="${go.n <= go.best ? 'good' : ''}">${some(go.n, 'turn')}</b>${go.n <= go.best ? ', the shortest there is' : `, ${go.best} is possible`}`}${go.stop > 400 ? ` · <span class="warn">stopped for ${sec(go.stop)} s</span>` : ''}${go.pair ? `<br>First pair: ${sec(go.pair.find)} s to find it, ${sec(go.pair.ms)} s with the turns` : ''}${best && best.alg ? `<br><span class="s3-best">Shortest for ${COLOUR[colour]}: <code>${esc(best.alg)}</code></span>` : ''}`;
    me.redo = at; if (!alive) return; if (!sum && count(k, 'cross') >= block.n) sum = true; redraw();
  }
  async function flow(at, ms, turns) {
    const me = (last = { text: '…' }), f = await readFlow(at.alg, turns, ms).catch((e) => { console.error(e); return null; }); if (!f) { me.text = 'This one couldn’t be read, so it doesn’t count.'; if (alive) redraw(); return; }
    day(k).flow.push({ ms: f.ms, n: f.n, lost: f.lost }); save();
    me.text = f.n ? `<b>${some(f.n, 'stop')}</b>: ${f.stops.slice(0, 4).map((s) => `${sec(s.ms)} s ${s.at}`).join(', ')}` : '<b class="good">No stops.</b> Try it a little faster.'; if (!alive) return; if (!sum && count(k, 'flow') >= block.n) sum = true; redraw();
  }
  // where a solve went: every part against your goal (or your usual), the focus, and the biggest loss
  async function explain(x) {
    putRight(x);
    const me = last, st = x.bt && x.pen !== 'dnf' ? await studyOf(x).catch(() => null) : null; if (!alive || last !== me) return; if (!st) { me.text = x.bt || !cubeOn() ? '' : 'No step times: some turns of this solve got lost.'; redraw(); return; }
    const ref = num && (num.goal || num.usual), g = st.method === 'roux' ? [] : groupsOf(st), u = num && num.u && num.u.method === st.method ? num.u : null;
    const bar = g.length ? `<div class="s3-bar">${g.map((p) => { const d = ref ? p.ms - ref[p.id] : null; return `<span class="k-${p.id}" style="flex:${Math.max(12, Math.round((100 * p.ms) / st.total))}"><b>${p.name}</b> ${sec(p.ms)}${d === null ? '' : `<i class="${d > 50 ? 'over' : d < -50 ? 'under' : ''}">${d > 0 ? '+' : '−'}${sec(Math.abs(d))}</i>`}</span>`; }).join('')}</div>${ref ? `<small>${num.goal ? `compared with the splits for your goal of ${sec(S.goal)}` : 'compared with your usual solve'}</small>` : ''}` : '';
    const v = meter && u && g.length ? meter.of(st) : null, w = v === null ? null : meter.usual(u), good = v !== null && (meter.up ? v > w : v < w);
    const c = st.method === 'cfop' && st.cross !== null ? await shortestCross(x, st.cross).catch(() => null) : null; if (!alive || last !== me) return; const t = tips(st, u, c)[0];
    me.text = `${bar}${v === null ? '' : `<p class="s3-focus"><b class="${good ? 'good' : ''}">${meter.line(meter.show(v))}</b>, usually ${meter.show(w)}</p>`}${t ? `<p class="s3-loss"><span>Biggest loss</span> ${esc(t.text)}${t.alg ? `: <code>${esc(t.alg)}</code>` : ''}</p>` : ''}`; redraw();
  }

  // ---------------------------------------------------------------- drawing
  function scramble() {
    const box = $('.tv-stage > .scramble'), fix = $('.tv-stage > .scr-fix'); if (sum) { box.innerHTML = ''; fix.innerHTML = ''; return; } const h = scr && run.html(scr.alg);
    box.classList.toggle('pending', !scr); box.classList.toggle('follow', !!h); box.classList.toggle('ready', run.ready); box.innerHTML = h || (scr ? esc(scr.alg) : 'generating scramble…');
    fix.innerHTML = !scr || !cubeOn() ? '' : run.ready ? '<span class="ok">Scrambled</span>' : kind !== 'solves' && run.g && !run.g.fix ? '' : run.fix(); // crosses start from a cube that isn't solved: nothing to explain
  }
  const blocked = () => kind === 'flow' && !cubeOn();
  function tick() {
    const d = $('.at-time'); if (!d) return; let t = fmtRun(timer.elapsed()), c = timer.state;
    if (insp && !timer.running) { const s = (performance.now() - insp) / 1000; if (kind === 'cross') { t = s.toFixed(0); c = `inspecting ${timer.armed ? timer.state : ''}`; } else { t = s < 15 ? String(Math.ceil(15 - s)) : s < 17 ? '+2' : 'DNF'; c = `inspecting${s > 12 ? ' late' : s > 8 ? ' warn' : ''} ${timer.armed ? timer.state : ''}`; } }
    d.textContent = t; d.className = `at-time timer-display ${c}`;
  }
  function hint() {
    if (timer.running) return cubeOn() && run.mine ? '' : 'any key stops';
    if (insp) return run.ready ? (kind === 'cross' ? 'plan it all, then turn' : 'your first turn starts the time') : keyHint('hold <kbd>Space</kbd>, let go to start');
    if (cubeOn()) return kind === 'flow' ? 'scramble, then turn slowly and evenly · it stops when the F2L is in' : 'scramble your cube, the rest goes by itself';
    return keyHint(looking() ? 'press <kbd>Space</kbd> to look, then hold and let go' : 'hold <kbd>Space</kbd>, let go to start');
  }
  function zone() {
    const z = $('.zone'); if (sum) { z.innerHTML = summary(); return; }
    if (blocked()) { z.innerHTML = `<div class="dr-empty"><h2>This one needs your cube</h2><p>It counts the stops in your turning, so it can’t be done ${say('with a keyboard', 'by tapping')}.</p><p class="hint" data-auto>${autoText()}</p><div class="btn-row center">${btn('cube', 'Connect a cube', { cls: 'primary' })}${next() ? btn('skip', `Skip to ${esc(next().title)}`) : ''}</div></div>`; return; }
    z.innerHTML = `<div class="at-time timer-display"></div><div class="timer-hint">${hint()}</div>${last && !timer.running && !insp ? `<div class="s3-res">${last.text || ''}${last.redo ? `<div class="btn-row center">${btn('again', 'Same scramble again', { cls: 'sm' })}</div>` : ''}</div>` : ''}`; tick();
  }
  function tools() {
    $('.tm-toolbar').innerHTML = `<span class="at-method">${esc(block.what)}</span><div class="spacer"></div>${kind === 'solves' ? `<label class="tv-opt"><input type="checkbox" data-opt="insp" ${looking() ? 'checked' : ''}/> inspection</label>` : ''}${kind === 'cross' ? `<label class="tv-opt"><input type="checkbox" data-opt="pair" ${S.pair ? 'checked' : ''}/> with the first pair</label>` : ''}${btn('new', 'next', { cls: 'ghost sm', attrs: 'title="Another scramble"' })}${btn('copy', 'copy', { cls: 'ghost sm', attrs: 'title="Copy the scramble"' })}`;
    $('.s3-cube').innerHTML = cubeBtn(); const n = count(k, block.id); $('.s3-count').innerHTML = `<b>${n}</b> of ${block.n}${n > block.n ? ' and more' : ''}`;
    $('.tv-steps').innerHTML = steps().map((s) => `<span class="tv-step ${s.state}${s.on ? ' on' : ''}" title="${esc(s.title)}">${s.state === 'done' ? '✓' : ''}</span>`).join('');
  }
  const studied = new Map(); // solve id → what the meter says, filled in as it's worked out
  function side() {
    const rows = []; let head = '', top = '';
    if (kind === 'solves') {
      const list = solvesOn(k, block.id), e = list.map(effMs), ok = e.filter(Number.isFinite), a5 = avgMs(e, 5), a12 = avgMs(e, 12);
      top = `<div class="s3-nums"><div><b>${ok.length ? sec(mean(ok)) : '–'}</b><span>mean</span></div><div><b>${a5 === null ? '–' : Number.isFinite(a5) ? sec(a5) : 'DNF'}</b><span>ao5</span></div><div><b>${a12 === null ? '–' : Number.isFinite(a12) ? sec(a12) : 'DNF'}</b><span>ao12</span></div></div>`;
      head = `<span>#</span><span>time</span><span>${meter ? meter.head : ''}</span>`;
      list.forEach((x, i) => { const v = studied.get(x.id); if (v === undefined && meter && x.bt && x.pen !== 'dnf') { studied.set(x.id, null); studyOf(x).then((st) => { if (st && st.method !== 'roux') { studied.set(x.id, meter.of(st)); if (alive) side(); } }); } rows.push(`<div class="tm-row tv-row${x.pen === 'dnf' ? ' dnf' : ''}"><span class="n">${i + 1}</span><button type="button" class="t" data-act="detail" data-id="${x.id}">${time(x)}</button><span class="a">${v === undefined || v === null ? '' : meter.show(v)}</span></div>`); });
    } else if (kind === 'cross') {
      const list = day(k).cross, n = list.filter((x) => x.n !== null && x.best !== null && !x.again); top = `<div class="s3-nums"><div><b>${n.length ? `+${mean(n.map((x) => x.n - x.best)).toFixed(1)}` : '–'}</b><span>turns over the shortest</span></div><div><b>${list.length ? sec(mean(list.map((x) => x.ms))) : '–'}</b><span>mean time</span></div></div>`;
      head = '<span>#</span><span>turns</span><span>time</span>'; list.forEach((x, i) => rows.push(`<div class="tm-row tv-row"><span class="n">${i + 1}</span><span class="t${x.n !== null && x.n <= x.best ? ' good' : ''}">${x.n === null ? `(${x.best ?? '–'})` : `${x.n} (${x.best})`}</span><span class="a">${sec(x.ms)}</span></div>`));
    } else {
      const list = day(k).flow; top = `<div class="s3-nums"><div><b>${list.length ? mean(list.map((x) => x.n)).toFixed(1) : '–'}</b><span>stops each time</span></div><div><b>${list.filter((x) => !x.n).length}</b><span>without a stop</span></div></div>`;
      head = '<span>#</span><span>stops</span><span>F2L</span>'; list.forEach((x, i) => rows.push(`<div class="tm-row tv-row"><span class="n">${i + 1}</span><span class="t${x.n ? '' : ' good'}">${x.n}</span><span class="a">${sec(x.ms)}</span></div>`));
    }
    $('.tv-side').innerHTML = `${top}<div class="tm-times-head tv-head">${head}</div><div class="tm-times">${rows.reverse().join('') || '<div class="empty">Nothing yet.</div>'}</div>`;
  }
  function summary() {
    let big = '', lines = [];
    if (kind === 'solves') {
      const list = solvesOn(k, block.id).slice(0, Math.max(block.n, block.id === 'cold' ? 5 : 0)), e = list.map(effMs), v = block.id === 'cold' ? avgMs(e.slice(0, 5), 5) : mean(e.filter(Number.isFinite)); big = v === null ? '–' : Number.isFinite(v) ? sec(v) : 'DNF';
      if (block.id === 'cold') { const old = coldAverages().filter((c) => c.k < k && c.ao5).slice(-5); lines.push(old.length ? `Your last ${old.length === 1 ? 'cold average was' : `${old.length} were`} ${sec(mean(old.map((c) => c.ao5)))}${old.length > 1 ? ' on average' : ''}.` : 'The first one. From tomorrow there’s something to compare it with.'); } else {
        lines.push(`Mean of ${some(e.filter(Number.isFinite).length, 'solve')}.`); const got = list.map((x) => studied.get(x.id)).filter((x) => typeof x === 'number'); if (meter && got.length >= 3 && num && num.u) lines.push(`${meter.line(meter.show(mean(got)))} in a solve, usually ${meter.show(meter.usual(num.u))}.`);
      }
    } else if (kind === 'cross') {
      const list = day(k).cross.filter((x) => x.n !== null && x.best !== null && !x.again), over = (x) => (x.n === null || x.best === null || x.again ? null : x.n - x.best), was = before(k, 'cross', over);
      if (list.length) { big = `+${mean(list.map(over)).toFixed(1)}`; lines.push('turns over the shortest cross, on average.'); if (was !== null) lines.push(`Earlier days: +${was.toFixed(1)}.`); } else { big = sec(mean(day(k).cross.map((x) => x.ms))); lines.push('is your mean cross time.'); }
    } else { const list = day(k).flow, was = before(k, 'flow', (x) => x.n); big = list.length ? mean(list.map((x) => x.n)).toFixed(1) : '–'; lines.push('stops in an F2L, on average.'); if (was !== null) lines.push(`Earlier days: ${was.toFixed(1)}.`); }
    const nx = next(); return `<div class="s3-sum"><h2>${esc(block.title)}: done</h2><div class="s3-big">${big}</div>${lines.map((l) => `<p>${l}</p>`).join('')}<div class="btn-row center">${btn('next', nx ? `Next: ${esc(nx.title)}` : 'Finish', { key: cubeOn() ? 'U4' : 'Space', cls: 'primary' })}${btn('more', 'Do more')}</div>${cubeOn() ? roundHint() : ''}</div>`;
  }
  function picture() { // the live cube, or the scrambled cube as a picture; one view for the whole block
    const box = $('.tv-img'), want = sum ? '' : cubeOn() ? 'live' : scr ? 'still' : ''; if (live && want !== 'live') { live.destroy(); live = null; } if (still && want !== 'still') { still.destroy(); still = null; } if (!live && !still) box.innerHTML = '';
    if (want === 'live') { live = live || liveCube(box); return; } if (!want) return; if (still) { still.set(scrambledState(scr.alg)); return; }
    const at = scr; import('../smart/view3d.js').then(({ CubeView }) => { if (!alive || at !== scr || live || still) return; const cv = document.createElement('canvas'); cv.className = 'sx-live'; cv.setAttribute('aria-label', 'The scrambled cube'); box.append(cv); try { still = new CubeView(cv); still.set(scrambledState(scr.alg)); } catch { cv.remove(); } });
  }
  function redraw() { if (!alive) return; tools(); side(); scramble(); zone(); el.classList.toggle('sum', sum); if (sum) picture(); }

  // ---------------------------------------------------------------- one solve: fix it, or look into it
  function open(id) {
    const x = solvesOn(k, block.id).find((y) => y.id === id), d = $('.tv-detail'); if (!x) return; detail = x; if (report) { report.destroy(); report = null; }
    d.innerHTML = `<form method="dialog" class="sd-body"><header class="sd-head"><h2>${time(x)}</h2><button class="icon-btn" value="close" aria-label="Close">✕</button></header><div class="at-causes left"><span class="lbl">Result</span>${[['0', 'OK'], ['2', '+2'], ['dnf', 'DNF']].map(([v, l]) => `<button type="button" class="chip${String(x.pen) === v ? ' on' : ''}" data-act="pen" data-v="${v}">${l}</button>`).join('')}<div class="spacer"></div><button type="button" class="btn danger sm" data-act="del">Delete</button></div><div class="scramble small">${esc(x.scr)}</div><div class="sd-cube"></div></form>`;
    if (!d.open) d.showModal(); if (x.bt) mountReport(d.querySelector('.sd-cube'), x, { others: num ? num.solves : [] }).then((r) => { if (detail === x && d.open) report = r; else r.destroy(); });
  }
  $('.tv-detail').addEventListener('close', () => { detail = null; if (report) { report.destroy(); report = null; } });

  // ---------------------------------------------------------------- keys, touch, buttons
  let looked = false, fresh = false; // fresh: Space went down on the end screen (letting go after the last solve isn't “next”)
  function press() { if (sum || blocked() || !scr || wait) return; if (timer.running) { timer.down(); return; } if (looking() && !insp) { looked = true; return; } timer.down(); }
  function release() { if (looked) { looked = false; look(); return; } timer.up(); }
  const busy = () => timer.running || timer.armed || !!insp || !!wait;
  function close() { if (!alive) return; alive = false; clearTimeout(wait); clearInterval(inspT); insp = 0; timer.cancel(); run.destroy(); offs.forEach((f) => f()); window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); if (live) live.destroy(); if (still) still.destroy(); if (report) report.destroy(); awake('sprint', false); back(); el.remove(); document.body.classList.remove('tv-open', 'timing'); }
  function leave(then) { close(); then(); }
  const goOn = () => leave(next() ? onNext : onClose);
  const offs = [onAct(el, {
    close: () => leave(onClose), next: goOn, skip: () => leave(onNext), more: () => { sum = false; last = null; redraw(); picture(); if (scr) run.load(scr.alg); else load(); },
    cube: (b) => { b.blur(); openConnect(); }, new: (b) => { b.blur(); if (!busy()) { last = null; load(); zone(); } }, copy: () => scr && copyText(scr.alg, 'Scramble copied'), again: (b) => { b.blur(); load(last.redo); last = null; zone(); },
    detail: (b) => open(b.dataset.id), pen: (b) => { const v = b.dataset.v; updateSolve(detail.sid, detail.id, { pen: v === 'dnf' ? 'dnf' : +v }); open(detail.id); redraw(); }, del: () => { if (!confirm(`Delete this solve (${time(detail)})?`)) return; deleteSolve(detail.sid, detail.id); $('.tv-detail').close(); if (count(k, block.id) < block.n) sum = false; redraw(); picture(); },
  }), onRound(goOn, { when: () => alive && sum, step: (n) => roundDots(el, n) }), onCube('status', () => { if (!alive) return; if (insp && !run.ready) { insp = 0; clearInterval(inspT); document.body.classList.remove('timing'); } picture(); if (!timer.running) { redraw(); if (cubeOn() && scr) run.load(scr.alg); } }), onCube('battery', () => { if (alive) $('.s3-cube').innerHTML = cubeBtn(); }), onAuto(() => { const p = $('[data-auto]'); if (p) p.textContent = autoText(); })];
  el.addEventListener('change', (e) => { const o = e.target.dataset.opt; if (!o) return; if (o === 'insp') S.insp[block.id] = e.target.checked; else S.pair = e.target.checked; save(); e.target.blur(); zone(); if (run.ready && looking() && !insp && !sum) look(); });
  const z = $('.zone'), own = (e) => e.button > 0 || e.target.closest('button, a, input, label, code');
  z.addEventListener('pointerdown', (e) => { if (own(e)) return; e.preventDefault(); press(); }); z.addEventListener('pointerup', (e) => { if (own(e)) return; e.preventDefault(); release(); }); z.addEventListener('pointercancel', () => { looked = false; if (timer.armed) timer.cancel(); });
  function onKey(e) {
    if (document.querySelector('dialog[open]') || isTyping(e) || e.altKey || e.ctrlKey || e.metaKey) return; const down = e.type === 'keydown';
    if (e.code === 'Escape') { if (!down) return; e.preventDefault(); if (timer.running || timer.armed || (insp && !run.ready)) cancel(); else leave(onClose); return; }
    if (e.code === 'Space') { e.preventDefault(); if (sum) { if (down) fresh = !e.repeat || fresh; else if (fresh) goOn(); return; } fresh = false; if (down && !e.repeat) press(); if (!down) release(); return; }
    if (timer.running && down && !e.repeat) { e.preventDefault(); timer.down(); }
  }
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey);
  awake('sprint', true); const back = onBack(() => { onKey({ code: 'Escape', type: 'keydown', target: el, preventDefault() {} }); return alive; });
  prefetch('333'); redraw(); if (kind === 'cross') setTimeout(() => import('../smart/cross.js').then((m) => m.solveCrosses(C.solved(), { max: 1 })), 300); load(); // the cross table takes a moment the first time
  return (el.run = { close, get scramble() { return scr && scr.alg; }, get ready() { return run.ready; }, get last() { return last; }, busy }); // on the element too: for the tests
}
