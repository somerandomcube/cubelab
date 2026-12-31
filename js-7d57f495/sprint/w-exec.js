// Execution drills.
//  Written memo: scramble, read the memo off the screen and solve sighted, timed. Measures pure
//    execution (seconds per target) without memo in the way.
//  Letter flash: one target at a time (OP corner setups, M-slice cases …); Space = done, next.
//    Per-letter times show which setups are slow, and "Slowest" drills exactly those.

import { SplitTimer, fmtRun, nextScramble, prefetch } from './clock.js';
import { memoFor, flashPools } from './memo3.js';
import { addExec, execOn, addFlash, flashAvg, S, save, cubeStats } from './data.js';
import { CubeRun, cubeBtn, cubeOn, on as onCube } from './cube.js';
import { LetterCheck, reportHtml } from '../smart/bldcheck.js';
import { esc, btn, onAct, pairs, secs, bindZone, keyHint } from './ui.js';

const ROUND = 20;
const SPECIAL2 = new Set(['UF', 'FU', 'DB', 'BD']); // M2: these change on a 2nd letter

export function mountExec(el, block, ctx) {
  const k = ctx.k;
  let tab = execOn(k, 'written').length < block.written ? 'written' : 'flash';

  // ---------------- written memo
  let w = { st: 'loading', scr: null, memo: null, err: '', ms: 0 };
  let wLast = 'idle';
  const wt = new SplitTimer({
    phases: 1,
    onChange: () => { if (wt.state !== wLast) { wLast = wt.state; if (wLast === 'running') run.begin(); draw(); } else paint('.ex-time', wt); },
    onStop: ({ ms }) => {
      w.ms = ms; w.st = 'grade'; const r = run.result(0);
      if (r) { w.check = r.check; gradeWritten(r.check.solved); ctx.refresh(); } else draw(); // the cube knows if it's solved
    },
  });
  // with a smart cube: follow the scramble, start at the first turn, stop on solved
  const run = new CubeRun({
    running: () => wt.running, t0: () => wt.t0,
    change: () => { if (tab === 'written' && w.st === 'ready' && !wt.running) paintScramble(); },
    start: (t) => { if (tab === 'written' && w.st === 'ready') wt.go(t); }, first: () => {}, solved: (t) => wt.press(t),
  });
  const offMove = onCube('move', (e) => { if (tab === 'flash') flashMove(e); });
  const offStatus = onCube('status', () => draw());
  function paintScramble() {
    const box = el.querySelector('.w-scr'), fix = el.querySelector('.scr-fix'), h = run.html(w.scr.alg);
    if (!box) return;
    box.classList.toggle('follow', !!h); if (h) box.innerHTML = h;
    if (fix) fix.innerHTML = run.ready ? '<span class="ok">Scrambled: your first turn starts the clock</span>' : run.fix();
  }
  async function loadWritten() {
    w = { st: 'loading', scr: null, memo: null, err: '', ms: 0 };
    draw();
    w.scr = await nextScramble('333bf');
    try { w.memo = memoFor(w.scr.alg); } catch (e) { w.err = e.message; }
    w.st = 'ready';
    draw();
    run.load(w.scr.alg);
  }
  function gradeWritten(ok) {
    const targets = w.memo.parts.reduce((a, p) => a + p.letters.length, 0);
    addExec({ kind: 'written', ms: w.ms, targets, ok });
    w.st = 'done';
    w.ok = ok;
    draw();
  }

  // ---------------- letter flash
  const pools = flashPools();
  if (!S.pool) S.pool = 'corners';
  let f = { st: 'ready', list: [], i: 0, t: 0, times: [] };
  const keyOf = (x) => `${x.type}:${x.letter}${x.pos ? x.pos : ''}`;
  function poolItems(name) {
    if (name === 'solves') { // the letters that took longest to turn in your 3BLD attempts
      const all = [...pools.corners, ...pools.edges], by = new Map(all.map((x) => [`${x.type}:${x.letter}`, x]));
      return cubeStats().exec.map((y) => by.get(y.k)).filter(Boolean).slice(0, 10);
    }
    if (name === 'edges') return pools.edges;
    if (name === 'mslice') return pools.mslice;
    if (name === 'slow') {
      const all = [...pools.corners, ...pools.edges].flatMap((x) => (pools.m2 && SPECIAL2.has(x.name) ? [{ ...x, pos: 1 }, { ...x, pos: 2 }] : [x]));
      const timed = all.map((x) => ({ x, a: flashAvg(keyOf(x)) })).filter((y) => y.a != null).sort((a, b) => b.a - a.a);
      return timed.slice(0, 10).map((y) => y.x);
    }
    return pools.corners;
  }
  function startRound() {
    const items = poolItems(S.pool);
    if (!items.length) return;
    const list = [];
    for (let n = 0; n < ROUND; n++) {
      let x;
      do x = items[Math.floor(Math.random() * items.length)];
      while (items.length > 1 && list.length && x.letter === list[list.length - 1].letter);
      if (pools.m2 && x.type === 'e' && SPECIAL2.has(x.name)) x = { ...x, pos: x.pos || (Math.random() < 0.5 ? 1 : 2) };
      list.push(x);
    }
    f = { st: 'run', list, i: 0, t: performance.now(), t0: performance.now(), times: [], check: cubeOn() ? new LetterCheck() : null };
    expect();
    draw();
  }
  function expect() { f.say = ''; clearTimeout(f.wait); f.auto = !!f.check && f.i < f.list.length && f.check.expect(f.list[f.i]); }
  function flashMove(e) {
    if (f.st !== 'run' || !f.check) return;
    const r = f.check.move(e.m); clearTimeout(f.wait);
    if (r && r.ok) { flashNext(Math.max(f.t, e.t)); return; }
    if (f.say) { f.say = ''; paintSay(); }
    if (r && r.other) f.wait = setTimeout(() => { f.say = keyHint(`That’s ${r.other}. Undo it, or <kbd>Space</kbd> to skip.`); paintSay(); }, 800);
  }
  function paintSay() { const s = el.querySelector('.fl-say'); if (s) s.innerHTML = f.say; }
  function flashNext(at = 0) {
    if (f.st !== 'run') return;
    const now = at || performance.now();
    if (!at && f.auto) { // Space with a cube connected = skip: not a time
      f.check.resync(); f.list.splice(f.i, 1);
      if (f.i < f.list.length) { f.t = now; expect(); draw(); return; }
      if (!f.times.length) { f.st = 'ready'; draw(); return; }
      f.i--; f.list.length = f.times.length; finishRound(now); draw(); return;
    }
    if (!at && f.check) f.check.resync();
    const ms = now - f.t;
    f.times.push(ms);
    addFlash(keyOf(f.list[f.i]), ms);
    f.i++;
    f.t = now;
    if (f.i >= f.list.length) finishRound(now); else expect();
    draw();
  }
  function finishRound(now) {
    save();
    if (f.times.length >= ROUND / 2) addExec({ kind: 'flash', n: f.list.length, ms: now - f.t0, pool: S.pool });
    f.st = 'done';
  }

  function paint(sel, t) {
    const d = el.querySelector(sel);
    if (d) { d.textContent = fmtRun(t.elapsed()); d.className = `${sel.slice(1)} big-time ${t.state}`; }
  }

  // ---------------- drawing
  function tabs() {
    const nw = execOn(k, 'written').length, nf = execOn(k, 'flash').length;
    return `<div class="seg-tabs">
      <button type="button" data-act="tab" data-tab="written" class="${tab === 'written' ? 'on' : ''}">Written memo <small class="${nw >= block.written ? 'ok' : ''}">${nw}/${block.written}</small></button>
      <button type="button" data-act="tab" data-tab="flash" class="${tab === 'flash' ? 'on' : ''}">Letter flash <small class="${nf >= block.flash ? 'ok' : ''}">${nf}/${block.flash}</small></button>${cubeBtn()}
    </div>`;
  }

  function writtenView() {
    if (w.st === 'loading') return '<div class="w-stage"><p class="dim">Getting a scramble…</p></div>';
    if (w.err) return `<div class="w-stage"><p class="field-error">${esc(w.err)}</p>${btn('wnew', 'New scramble')}</div>`;
    const m = w.memo;
    const memoHtml = m.parts.map((p) => `<div class="ex-part"><span class="lbl">${p.name}</span><span class="ex-letters">${esc(pairs(p.letters).join('  ')) || '—'}</span></div>`).join('') +
      (m.parity.length ? `<div class="ex-part"><span class="lbl">Parity</span><span class="dim">${m.parity.map((x) => `${esc(x.when)}: <code>${esc(x.moves)}</code>`).join('<br>')}</span></div>` : '');
    const list = execOn(k, 'written');
    const per = list.filter((x) => x.ok && x.targets).map((x) => x.ms / x.targets);
    const sum = `<div class="w-sum"><span><b>${list.length}</b> today</span><span>avg <b>${per.length ? secs(per.reduce((a, b) => a + b, 0) / per.length) : '—'}</b> s per target</span><span class="goal">1:00 pace = 1.75 s per target</span></div>`;
    if (w.st === 'ready') {
      return sum + `<div class="w-stage zone">
        <div class="w-scr scramble mono small${wt.running ? ' faded' : ''}">${esc(w.scr.alg)}</div><div class="scr-fix"></div>
        <div class="ex-memo">${memoHtml}</div>
        <div class="ex-time big-time ${wt.state}">${fmtRun(wt.elapsed())}</div>
        <p class="w-hint">${keyHint(wt.running ? 'Solve from the letters above, eyes open. <kbd>Space</kbd> when solved.' : cubeOn() ? 'Scramble, pick it up the way you memo, and solve from the letters. No pausing between targets.' : 'Scramble, pick it up the way you memo, then <kbd>Space</kbd> to start. No pausing between targets.')}</p>
      </div>`;
    }
    if (w.st === 'grade') {
      const n = m.parts.reduce((a, p) => a + p.letters.length, 0);
      return sum + `<div class="w-stage"><div class="ex-time big-time stopped">${fmtRun(w.ms)}</div>
        <p class="w-hint">${n} targets · ${secs(w.ms / Math.max(1, n))} s per target. Is it solved?</p>
        <div class="btn-row center">${btn('wbad', '✗ Not solved', { key: 'X', cls: 'ghost' })}${btn('wok', '✓ Solved', { key: 'Enter', cls: 'primary' })}</div></div>`;
    }
    return sum + `<div class="w-stage"><div class="ex-time big-time stopped">${fmtRun(w.ms)}</div>
      <div class="md-verdict ${w.ok ? 'good' : 'bad'}">${w.ok ? '✓ Solved' : w.check ? '✗ Not solved' : '✗ Not solved: open it on the BLD page and step through to find where'}</div>
      ${w.check ? reportHtml(w.check) : ''}
      <div class="btn-row center">${btn('wnext', ctx.metNow() ? 'Done · next block →' : 'Another one', { key: 'Space', cls: 'primary' })}<a class="btn ghost" target="_blank" href="bld.html?scr=${encodeURIComponent(w.scr.alg)}">Open on the BLD page ↗</a></div></div>`;
  }

  function slowTable() {
    const all = [...pools.corners, ...pools.edges].flatMap((x) => (pools.m2 && SPECIAL2.has(x.name) ? [{ ...x, pos: 1 }, { ...x, pos: 2 }] : [x]));
    const timed = all.map((x) => ({ x, a: flashAvg(keyOf(x)), n: (S.flash[keyOf(x)] || []).length })).filter((y) => y.a != null).sort((a, b) => b.a - a.a).slice(0, 10);
    if (!timed.length) return '<p class="hint">Your slowest letters show up here after a round.</p>';
    return `<div class="ex-slow"><span class="lbl">Slowest so far</span>${timed.map((y) => `<span class="ex-chip ${y.x.type}"><b>${esc(y.x.letter)}</b>${y.x.pos ? `<sub>${y.x.pos}</sub>` : ''} ${secs(y.a)}</span>`).join('')}</div>`;
  }

  function flashView() {
    const counts = { corners: pools.corners.length, edges: pools.edges.length, mslice: pools.mslice.length, slow: poolItems('slow').length, solves: poolItems('solves').length };
    const names = { corners: `${pools.cMethod} corners`, edges: `${pools.eMethod} edges`, mslice: 'M-slice cases', slow: 'Slowest 10', solves: 'Slowest in solves' };
    const chips = Object.keys(names).filter((x) => counts[x]).map((x) => `<button type="button" class="chip${S.pool === x ? ' on' : ''}" data-act="pool" data-pool="${x}" ${f.st === 'run' ? 'disabled' : ''}>${names[x]} <small>${counts[x]}</small></button>`).join('');
    let stage;
    if (f.st === 'run') {
      const x = f.list[f.i];
      stage = `<div class="w-stage zone flash">
        <div class="fl-count">${f.i + 1} / ${f.list.length}</div>
        <div class="fl-letter ${x.type}">${esc(x.letter)}</div>
        <div class="fl-sub">${x.type === 'c' ? 'corner' : 'edge'} · ${esc(x.name)}${x.pos ? ` · <b>as ${x.pos === 1 ? '1st' : '2nd'} letter</b>` : ''}</div>
        <div class="fl-say">${f.say || ''}</div>
        <p class="w-hint">${keyHint(f.auto ? 'Do the target: the next letter comes when it’s right. <kbd>Space</kbd> skips, <kbd>Esc</kbd> stops.' : 'Do the target, <kbd>Space</kbd> for the next. <kbd>Esc</kbd> stops.')}</p>
      </div>`;
    } else if (f.st === 'done') {
      const tot = f.times.reduce((a, b) => a + b, 0);
      const worst = f.list.map((x, i) => ({ x, ms: f.times[i] })).sort((a, b) => b.ms - a.ms).slice(0, 5);
      stage = `<div class="w-stage"><div class="md-verdict good">Round done · ${secs(tot / f.times.length)} s per target</div>
        <p class="w-hint">Slowest this round: ${worst.map((y) => `<b>${esc(y.x.letter)}</b>${y.x.pos ? `<sub>${y.x.pos}</sub>` : ''} ${secs(y.ms)}`).join(' · ')}</p>
        <div class="btn-row center">${btn('fstart', ctx.metNow() ? 'Done · next block →' : 'Another round', { key: 'Space', cls: 'primary' })}</div></div>`;
    } else {
      stage = `<div class="w-stage zone"><p class="w-hint">${cubeOn() ? 'Hold your cube the way you memo (it doesn’t need to be solved). Each letter is one target; the cube checks it and shows the next.' : `Hold a cube. Each letter is one target (setup, swap, undo); ${keyHint('press <kbd>Space</kbd>')} as you finish it.`}${pools.m2 ? ' M-slice letters say whether they are a 1st or 2nd letter.' : ''}</p>
        <div class="btn-row center">${btn('fstart', `Start a round of ${ROUND}`, { key: 'Space', cls: 'primary' })}</div></div>`;
    }
    return `<div class="ex-pools">${chips}</div>${stage}${slowTable()}`;
  }

  function draw() {
    el.innerHTML = tabs() + (tab === 'written' ? writtenView() : flashView());
    const zone = el.querySelector('.zone');
    if (tab === 'written' && w.st === 'ready' && !wt.running) paintScramble();
    if (zone && tab === 'written' && w.st === 'ready') bindZone(zone, wt);
    if (zone && tab === 'flash' && f.st === 'run') zone.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) flashNext(); });
  }

  const off = onAct(el, {
    tab: (b) => { if (wt.running || f.st === 'run') return; tab = b.dataset.tab; if (tab === 'written' && w.st === 'done') loadWritten(); else draw(); },
    wnew: loadWritten, wok: () => { gradeWritten(true); ctx.refresh(); }, wbad: () => { gradeWritten(false); ctx.refresh(); },
    wnext: () => { if (!ctx.refresh()) loadWritten(); },
    pool: (b) => { S.pool = b.dataset.pool; save(); draw(); },
    fstart: () => { if (!ctx.refresh()) startRound(); },
  });
  prefetch('333bf');
  loadWritten();

  return {
    busy: () => wt.running || f.st === 'run',
    key(e) {
      if (tab === 'written') {
        if (e.code === 'Escape' && (wt.running || wt.armed)) { wt.cancel(); return true; }
        if (w.st === 'ready' && e.code === 'Space') {
          if (e.type === 'keydown' && !e.repeat) wt.down();
          if (e.type === 'keyup') wt.up();
          return true;
        }
        if (e.type !== 'keydown') return e.code === 'Space';
        if (w.st === 'grade' && (e.code === 'Enter' || e.code === 'NumpadEnter')) { gradeWritten(true); ctx.refresh(); return true; }
        if (w.st === 'grade' && e.code === 'KeyX') { gradeWritten(false); ctx.refresh(); return true; }
        if (w.st === 'done' && e.code === 'Space') { if (!ctx.refresh()) loadWritten(); return true; }
        return e.code === 'Space';
      }
      if (e.code === 'Escape' && f.st === 'run') { f.st = 'ready'; draw(); return true; }
      if (e.code !== 'Space') return false;
      if (e.type === 'keydown' && !e.repeat) {
        if (f.st === 'run') flashNext();
        else if (!ctx.refresh()) startRound();
      }
      return true;
    },
    destroy: () => { off(); offMove(); offStatus(); run.destroy(); clearTimeout(f.wait); wt.cancel(); },
  };
}
