// 3BLD / 4BLD attempts, on a full-screen timer laid out like csTimer: times and mo3/ao5/ao12 on the
// left, scramble on top, a big timer, the scramble image bottom right. Split timer (memo | execution),
// then the result and, for a DNF, its cause. Each attempt is saved as a timer solve in the 3BLD/4BLD
// session. Esc (when idle) or "← Session" goes back to the session card; "Open timer" comes back.

import { SplitTimer, fmtRun, nextScramble, prefetch } from './clock.js';
import { attempts, attemptsOn, logAttempt, removeAttempt, updateAttempt, memoFor, isOk, effMs, memoMs, real } from './data.js';
import { CAUSES, causeLabel, COMP, MEMO_METHODS, fmtDay } from './plan.js';
import { esc, btn, onAct, secs, bindZone, toast, copyText, keyHint } from './ui.js';
import { awake, onBack } from '../phone.js';
import { createPlayer } from '../vendor.js';
import { CubeRun, cubeBtn, cubeOn, liveCube, on as onCube } from './cube.js';
import { reportHtml, checkSolve } from '../smart/bldcheck.js';

const ICON = { story: '🗣', palace: '🏛', current: '🧠' };
const closed = new Set(); // `${day}|${block}` the user stepped out of
const CAUSE_KEYS = { KeyM: 'memo', KeyE: 'exec', KeyT: 'trace', KeyP: 'parity', KeyO: 'other' };

// ------------------------------------------------------------------ csTimer-style numbers

// mo3: any DNF → DNF. aoN: drop the best and worst (5% each side, at least 1); more DNFs than that → DNF.
export function avg(vals, mean) {
  if (mean) return vals.some((v) => !Number.isFinite(v)) ? Infinity : vals.reduce((a, b) => a + b, 0) / vals.length;
  const trim = Math.max(1, Math.ceil(vals.length * 0.05));
  const s = vals.slice().sort((a, b) => a - b).slice(trim, vals.length - trim);
  return s.some((v) => !Number.isFinite(v)) ? Infinity : s.reduce((a, b) => a + b, 0) / s.length;
}
export function rolling(eff, n, mean) {
  const out = new Array(eff.length).fill(null);
  for (let i = n - 1; i < eff.length; i++) out[i] = avg(eff.slice(i - n + 1, i + 1), mean);
  return out;
}
export const bestOf = (arr) => { const v = arr.filter((x) => x != null); return v.length ? Math.min(...v) : null; };
const fmtStat = (v) => (v == null ? '–' : fmtRun(v));
const fmtTime = (x) => (isOk(x) ? fmtRun(effMs(x)) + (x.pen === 2 ? '+' : '') : `DNF(${fmtRun(x.ms)})`);

export function mountAttempts(el, block, ctx) {
  const k = ctx.k;
  const ev = block.event;
  const four = ev === '444bf';
  const sighted = block.mode === 'sighted';
  const kind = sighted ? 'sighted' : block.mode === 'comp' ? 'comp' : 'attempt';
  const limit = four ? COMP.bld4.limitMs : COMP.bld3.limitMs;
  const key = `${k}|${block.id}`;
  let scr = null;
  let st = 'loading'; // loading → ready (timer may run) → result
  let res = null; // { ms, splits, pen, cause, off }
  let method = null;
  let lastState = 'idle';
  let tv = null; // the full-screen view
  let player = null;
  let detailId = null;
  let live = null; // the 3D cube in place of the scramble image

  const timer = new SplitTimer({
    phases: 2,
    hold: 300,
    onChange: () => {
      document.body.classList.toggle('timing', timer.running);
      if (timer.state !== lastState) { lastState = timer.state; if (lastState === 'running' && run) run.begin(); draw(); } else paint();
    },
    onStop: ({ ms, splits }) => { res = { ms, splits, pen: null, cause: null, off: '' }; st = 'result'; readCube(); draw(); },
  });

  // a smart cube (3BLD only: there is no 4x4 one) follows the scramble, splits memo from execution at
  // the first turn, stops on solved, and says what went wrong
  const run = four ? null : new CubeRun({
    running: () => timer.running, t0: () => timer.t0,
    change: () => { if (st === 'ready' && !timer.running) paintScramble(); },
    first: (t) => { if (!timer.splits.length) timer.press(t); },
    solved: (t) => { if (timer.splits.length) timer.press(t); },
    late: () => { if (st === 'result' && res && !res.touched) { readCube(); draw(); } },
  });
  const offCube = four ? () => {} : onCube('status', () => { if (tv) { swapImage(); draw(); } });
  function readCube() {
    const r = run && run.result(res.splits[0] || 0);
    if (!r) return;
    Object.assign(res, r, { pen: r.check.solved ? 0 : 'dnf', cause: r.check.cause, off: r.check.off ? `${r.check.off} off` : '' });
  }
  function paintScramble() {
    const box = tv?.querySelector('.tv-stage .scramble');
    if (!box || !scr) return;
    const h = run && run.html(scr.alg);
    box.classList.toggle('follow', !!h); box.classList.toggle('ready', !!(run && run.ready));
    if (h) box.innerHTML = h;
    const fix = tv.querySelector('.scr-fix');
    if (fix) fix.innerHTML = run ? (run.ready ? '<span class="ok">Scrambled</span>' : run.fix()) : '';
  }

  const today = () => attemptsOn(ev, k, sighted ? ['sighted'] : ['attempt', 'comp']);
  const history = () => { const a = attempts(ev); return sighted ? a.filter((x) => x.bld.kind === 'sighted') : real(a); };
  const roundUsed = () => today().filter((x) => x.bld.kind === 'comp').reduce((a, x) => a + x.ms, 0);
  const roundOver = () => block.mode === 'comp' && roundUsed() >= limit;

  let asked = 0;
  async function load() {
    const me = ++asked;
    st = 'loading';
    draw();
    const got = await nextScramble(ev);
    if (me !== asked) return;
    scr = got;
    method = four ? null : memoFor(block.mode, k);
    st = 'ready';
    res = null;
    draw();
    if (player) player.setAttribute('alg', scr.alg);
    if (run) run.load(scr.alg);
  }

  function save() {
    if (!res || res.pen === null) return;
    if (res.pen === 'dnf' && !res.cause) { tv?.querySelector('.at-causes')?.classList.add('need'); return; }
    logAttempt(ev, {
      ms: res.ms, pen: res.pen, scr: scr.alg, splits: res.splits, bt: res.bt,
      meta: { day: k, kind, mode: block.mode, memo: four ? 'palace' : method, cause: res.pen === 'dnf' ? res.cause : null, off: res.off.trim() || null,
        ...(res.check ? { u: res.check.units.map((u) => [u.t, u.l, u.pause, u.exec]), ...(res.check.slip ? { slip: res.check.slip.letter } : {}) } : {}) },
    });
    if (!ctx.refresh()) load();
  }
  function discard() { res = null; st = 'ready'; timer.cancel(); draw(); if (run) run.load(scr.alg); }

  // ---------------------------------------------------------------- pieces

  const splitText = (splits, t) => (splits.length ? `memo <b>${fmtRun(splits[0])}</b> · exec <b>${fmtRun(t - splits[0])}</b>` : timer.running ? 'memo…' : '');

  function paint() {
    const root = tv || el;
    const d = root.querySelector('.at-time');
    if (!d) return;
    const t = timer.elapsed();
    d.textContent = fmtRun(t);
    const over = four && (t > limit || (block.mode === 'comp' && roundUsed() + t > limit));
    d.className = `at-time timer-display ${timer.state}${four && t > limit / 3 ? ' late' : ''}${over ? ' over' : ''}`;
    const sp = root.querySelector('.at-split');
    if (sp) sp.innerHTML = splitText(timer.splits, t);
  }

  function countLine() {
    const list = today();
    const n = list.length;
    const ok = list.filter(isOk).length;
    const bits = block.mode === 'easy'
      ? [`<b>${ok}</b>/2 successes`, `${n}/5 attempts`]
      : [`<b>${n}</b>/${block.attempts} ${sighted ? 'runs' : 'attempts'}`, `<b>${ok}</b> ${sighted ? 'solved' : ok === 1 ? 'success' : 'successes'}`];
    if (block.mode === 'comp') bits.push(`<span class="goal">round ${fmtRun(roundUsed())} of ${limit / 60000}:00</span>`);
    return bits.map((b) => `<span>${b}</span>`).join('');
  }

  function methodBadge() {
    if (four) return sighted ? '<span class="at-method">Sighted run</span>' : '<span class="at-method">🏛 Memory palace</span>';
    if (!method) return '';
    const why = block.mode === 'test' ? ' · memo test' : block.mode === 'warmup' || block.mode === 'baseline' ? '' : ' · locked';
    return `<span class="at-method">${ICON[method] || ''} <b>${esc(MEMO_METHODS[method] || method)}</b>${why}</span>`;
  }

  function sideHtml() {
    const list = history();
    const eff = list.map(effMs);
    const r3 = rolling(eff, 3, true), r5 = rolling(eff, 5, false), r12 = rolling(eff, 12, false);
    const okMs = eff.filter(Number.isFinite);
    const memos = list.map(memoMs).filter((m) => m != null);
    const rows = [
      ['time', eff.length ? eff.at(-1) : null, okMs.length ? Math.min(...okMs) : null],
      ['mo3', r3.at(-1) ?? null, bestOf(r3)],
      ['ao5', r5.at(-1) ?? null, bestOf(r5)],
      ['ao12', r12.at(-1) ?? null, bestOf(r12)],
    ];
    const pct = list.length ? Math.round((okMs.length / list.length) * 100) : 0;
    let day = '';
    const items = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const x = list[i];
      if (x.bld.day !== day) { day = x.bld.day; items.push(`<div class="tv-day">${x.bld.day === k ? 'Today' : esc(fmtDay(x.bld.day))}</div>`); }
      items.push(`<div class="tm-row tv-row${isOk(x) ? '' : ' dnf'}${x.bld.day === k ? ' now' : ''}">
        <span class="n">${i + 1}</span>
        <button type="button" class="t" data-act="detail" data-id="${x.id}" title="${esc(x.comment || '')}">${fmtTime(x)}</button>
        <span class="a">${memoMs(x) != null ? secs(memoMs(x)) : '–'}</span>
        <span class="a">${fmtStat(r3[i])}</span></div>`);
    }
    return `
      <div class="tv-title"><b>${four ? '4BLD' : '3BLD'}</b>${sighted ? ' sighted runs' : ''}<span class="muted"> · BLD Sprint</span></div>
      <table class="tm-stats"><thead><tr><th></th><th>current</th><th>best</th></tr></thead>
        <tbody>${rows.map(([l, c, b]) => `<tr><th>${l}</th><td>${fmtStat(c)}</td><td>${fmtStat(b)}</td></tr>`).join('')}</tbody></table>
      <div class="tm-summary">
        <span>${sighted ? 'solved' : 'success'} <b>${okMs.length}/${list.length}</b>${list.length ? ` (${pct}%)` : ''}</span>
        <span>memo avg <b>${memos.length ? secs(memos.reduce((a, b) => a + b, 0) / memos.length) : '–'}</b></span>
      </div>
      <div class="tm-times-head tv-head"><span>#</span><span>time</span><span>memo</span><span>mo3</span></div>
      <div class="tm-times">${items.join('') || '<div class="empty">No attempts yet.</div>'}</div>`;
  }

  function stepsHtml() {
    return (ctx.steps?.() || []).map((s) => `<span class="tv-step ${s.state}${s.on ? ' on' : ''}" title="${esc(s.title)}">${s.state === 'done' ? '✓' : ''}</span>`).join('');
  }

  function stageHtml() {
    const live = timer.running || timer.armed;
    const bldLink = scr ? `<a class="btn ghost sm" target="_blank" href="${four ? 'bld4' : 'bld'}.html?scr=${encodeURIComponent(scr.alg)}" title="Trace this scramble on the BLD page">trace ↗</a>` : '';
    const tools = `<div class="tm-toolbar">${methodBadge()}<div class="spacer"></div>
      ${st === 'ready' && !live ? btn('newscr', 'next', { cls: 'ghost sm', attrs: 'title="New scramble"' }) : ''}
      ${scr ? btn('copy', 'copy', { cls: 'ghost sm', attrs: 'title="Copy scramble"' }) : ''}${bldLink}${four ? '' : cubeBtn()}</div>`;
    const scramble = st === 'loading'
      ? `<div class="scramble pending">${four ? 'generating a random-state 4x4 scramble…' : 'generating scramble…'}</div>`
      : `<div class="scramble${four ? ' long' : ''}">${esc(scr.alg)}${scr.official ? '' : ' <small class="dim" title="The official random-state scrambler didn\'t load, so this is a random-move scramble. Fine for practice.">(random-move)</small>'}</div><div class="scr-fix"></div>`;
    let zone;
    if (st === 'result') {
      const r = res;
      const opts = sighted ? [['ok', '1 · solved'], ['dnf', '2 · mistakes']] : [['ok', '1 · OK'], ['plus2', '2 · +2'], ['dnf', '3 · DNF']];
      zone = `<div class="timer-zone tv-zone${r.check ? ' has-report' : ''}">
        <div class="at-time timer-display stopped${four && r.ms > limit ? ' over' : ''}">${fmtRun(r.ms)}</div>
        <div class="at-split timer-hint splits">${splitText(r.splits, r.ms)}</div>
        ${r.check ? reportHtml(r.check) : ''}
        ${four && r.ms > limit ? '<p class="field-error">Over 45:00: at the comp the judge would have stopped you.</p>' : ''}
        <div class="at-res">${opts.map(([v, l]) => `<button type="button" class="btn${(v === 'ok' && r.pen === 0) || (v === 'plus2' && r.pen === 2) || (v === 'dnf' && r.pen === 'dnf') ? ' primary' : ''}" data-act="pen" data-v="${v}">${l}</button>`).join('')}</div>
        ${r.pen === 'dnf' ? `<div class="at-causes"><span class="lbl">What broke it?</span>${CAUSES.map((c) => `<button type="button" class="chip${r.cause === c.id ? ' on' : ''}" data-act="cause" data-v="${c.id}" title="${esc(c.fix)}">${c.label} <kbd>${c.label[0]}</kbd></button>`).join('')}
          <input class="text-input at-off" placeholder="Off by (optional), e.g. 3 corners, 2 flipped edges" value="${esc(r.off)}" /></div>` : ''}
        <div class="btn-row center">${btn('discard', 'Don\'t log it', { cls: 'ghost sm' })}${btn('save', 'Save', { key: 'Enter', cls: 'primary', attrs: r.pen === null ? 'disabled' : '' })}</div>
      </div>`;
    } else {
      const hint = roundOver() ? 'The round is over: the time limit is used up. At the comp the rest would be DNS.'
        : timer.running ? (timer.splits.length ? 'executing… <kbd>Space</kbd> when done' : 'memo… <kbd>Space</kbd> as the blindfold goes on')
          : run && cubeOn() ? 'scramble your cube · hold <kbd>Space</kbd> to start memo · the first turn and the solved cube do the rest · stuck? any key stops'
          : sighted ? 'hold <kbd>Space</kbd> · press once when you start executing (eyes open) · once more at the end'
            : 'hold <kbd>Space</kbd> · press once when memo ends · once more when you finish · <kbd>Esc</kbd> back to the session';
      zone = `<div class="timer-zone tv-zone zone">
        <div class="at-time timer-display ${timer.state}">${fmtRun(timer.elapsed())}</div>
        <div class="at-split timer-hint splits">${splitText(timer.splits, timer.elapsed())}</div>
        <div class="timer-hint">${st === 'loading' ? '' : keyHint(hint)}</div>
      </div>`;
    }
    return `${tools}${scramble}${zone}
      <div class="tm-bottom"><div class="tv-count">${countLine()}</div><div class="scramble-image tv-img"></div></div>`;
  }

  function cardHtml() {
    return `<div class="w-stage">
      <div class="w-sum">${countLine()}</div>
      <p class="dim">The timer has its own screen, laid out like csTimer.</p>
      <div class="btn-row center">${btn('openview', 'Open timer', { key: 'Space', cls: 'primary' })}</div>
    </div>`;
  }

  // ---------------------------------------------------------------- full-screen view

  let unback = null;
  function openView() {
    closed.delete(key);
    if (tv) return; awake('sprint', true); unback = onBack(() => { closeView(); return !!tv; });
    tv = document.createElement('div');
    tv.className = 'sx-tv';
    tv.innerHTML = `
      <div class="tv-top">
        <button type="button" class="btn ghost sm" data-act="closeview" title="Back to the session (Esc)">← Session</button>
        <span class="tv-block"><b>${esc(block.title)}</b></span>
        <span class="tv-steps"></span>
        <span class="tv-clock"></span>
      </div>
      <div class="tm-layout tv-layout">
        <aside class="tm-side tv-side"></aside>
        <div class="tm-stage tv-stage"></div>
      </div>
      <dialog class="site-dialog tv-detail"></dialog>`;
    document.body.append(tv);
    document.body.classList.add('tv-open');
    tv._off = onAct(tv, acts);
    draw();
  }
  function closeView() {
    if (timer.running || timer.armed) return;
    closed.add(key);
    removeView();
    draw();
  }
  function removeView() {
    if (!tv) return; awake('sprint', false); if (unback) unback();
    tv._off();
    if (live) { live.destroy(); live = null; }
    tv.remove();
    tv = null;
    player = null;
    document.body.classList.remove('tv-open', 'timing');
  }

  function swapImage() { // scramble picture ↔ live cube
    const box = tv?.querySelector('.tv-img');
    if (live) { live.destroy(); live = null; }
    player = null;
    if (box) box.innerHTML = '';
    mountImage();
  }
  function mountImage() {
    const box = tv?.querySelector('.tv-img');
    if (!box || !scr || player || live) return;
    if (run && cubeOn()) { live = liveCube(box); return; }
    try {
      player = createPlayer(box, {
        puzzle: four ? '4x4x4' : '3x3x3', background: 'none', visualization: '2D', alg: scr.alg,
        'experimental-setup-anchor': 'end', 'control-panel': 'none', 'hint-facelets': 'none',
      });
    } catch { player = null; }
  }

  function draw() {
    el.innerHTML = cardHtml();
    if (!tv) return;
    tv.querySelector('.tv-steps').innerHTML = stepsHtml();
    tickTop();
    tv.querySelector('.tv-side').innerHTML = sideHtml();
    const stage = tv.querySelector('.tv-stage');
    const keepImg = stage.querySelector('.tv-img');
    stage.innerHTML = stageHtml();
    if (keepImg && (player || live)) stage.querySelector('.tv-img').replaceWith(keepImg);
    else mountImage();
    if (st === 'ready' && !timer.running) paintScramble();
    const zone = stage.querySelector('.zone');
    if (zone && st === 'ready') bindZone(zone, timer, { canStart: () => !roundOver() });
    const off = stage.querySelector('.at-off');
    if (off) off.addEventListener('input', () => { res.off = off.value; res.touched = true; });
  }
  function tickTop() {
    const c = tv?.querySelector('.tv-clock');
    if (!c || !ctx.clock) return;
    const { ms, min } = ctx.clock();
    c.textContent = `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')} / ${min}:00`;
    c.classList.toggle('over', ms > min * 60000);
  }
  const topIv = setInterval(tickTop, 1000);

  // ---------------------------------------------------------------- one attempt's details

  function openDetail(id) {
    const x = history().find((y) => y.id === id);
    const d = tv?.querySelector('.tv-detail');
    if (!x || !d) return;
    detailId = id;
    const m = memoMs(x);
    d.innerHTML = `<form method="dialog" class="sd-body">
      <header class="sd-head"><h2>${fmtTime(x)}</h2><button class="icon-btn" value="close" aria-label="Close">✕</button></header>
      <div class="muted">${esc(fmtDay(x.bld.day))} · ${new Date(x.ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}${m != null ? ` · memo ${fmtRun(m)} · exec ${fmtRun(x.ms - m)}` : ''}${x.bld.memo && !four ? ` · ${esc(MEMO_METHODS[x.bld.memo] || x.bld.memo)}` : ''}</div>
      <div class="at-causes left"><span class="lbl">Result</span>${[['0', 'OK'], ['2', '+2'], ['dnf', 'DNF']].map(([v, l]) => `<button type="button" class="chip${String(x.pen) === v ? ' on' : ''}" data-act="dpen" data-v="${v}">${l}</button>`).join('')}</div>
      ${x.pen === 'dnf' ? `<div class="at-causes left"><span class="lbl">Cause</span>${CAUSES.map((c) => `<button type="button" class="chip${x.bld.cause === c.id ? ' on' : ''}" data-act="dcause" data-v="${c.id}">${c.label}</button>`).join('')}</div>` : ''}
      <label class="sd-field"><span class="lbl">Off by / note</span><input class="text-input" id="tvOff" maxlength="200" value="${esc(x.bld.off || '')}" /></label>
      ${x.bt ? `<div class="sd-field"><span class="lbl">From your cube</span>${cubeReport(x)}</div>` : ''}
      <div class="sd-field"><span class="lbl">Scramble</span><div class="scramble small">${esc(x.scr)}</div></div>
      <div class="btn-row"><a class="btn ghost" target="_blank" href="${four ? 'bld4' : 'bld'}.html?scr=${encodeURIComponent(x.scr)}">Trace ↗</a><div class="spacer"></div>
        <button type="button" class="btn danger" data-act="ddel">Delete</button></div>
    </form>`;
    d.querySelector('#tvOff').addEventListener('change', (e) => { updateAttempt(cur(), { off: e.target.value.trim() }); draw(); });
    if (!d.open) d.showModal();
  }
  const cubeReport = (x) => { try { return reportHtml(checkSolve(x)); } catch { return ''; } };
  const cur = () => history().find((y) => y.id === detailId);
  function afterEdit() { ctx.refresh(true); if (tv) { draw(); openDetail(detailId); } }

  // ---------------------------------------------------------------- actions + keys

  function setPen(v) {
    if (!res) return;
    res.touched = true;
    res.pen = v === 'ok' ? 0 : v === 'plus2' ? 2 : 'dnf';
    if (res.pen !== 'dnf') res.cause = null;
    draw();
    if (res.pen === 'dnf') tv?.querySelector('.at-off')?.blur();
  }
  function deleteLast() {
    const x = today().at(-1);
    if (!x) { toast('No attempt today to delete'); return; }
    if (confirm(`Delete the last ${four ? '4BLD' : '3BLD'} attempt (${fmtTime(x)})?`)) { removeAttempt(x); ctx.refresh(true); draw(); }
  }

  const acts = {
    newscr: load,
    copy: () => copyText(scr.alg, 'Scramble copied'),
    pen: (b) => setPen(b.dataset.v),
    cause: (b) => { res.cause = b.dataset.v; res.touched = true; draw(); },
    save, discard,
    openview: openView,
    closeview: closeView,
    detail: (b) => openDetail(b.dataset.id),
    dpen: (b) => { const x = cur(); if (x) { updateAttempt(x, { pen: b.dataset.v === 'dnf' ? 'dnf' : +b.dataset.v }); afterEdit(); } },
    dcause: (b) => { const x = cur(); if (x) { updateAttempt(x, { cause: b.dataset.v }); afterEdit(); } },
    ddel: () => {
      const x = cur();
      if (!x || !confirm(`Delete this attempt (${fmtTime(x)})?`)) return;
      tv.querySelector('.tv-detail').close();
      removeAttempt(x);
      ctx.refresh(true);
      draw();
    },
  };
  const offAct = onAct(el, acts);
  prefetch(ev);
  if (!closed.has(key)) openView();
  load();

  return {
    ctrlZ: true,
    busy: () => timer.running || timer.armed || st === 'result',
    key(e) {
      if (!tv) {
        if (e.type === 'keydown' && e.code === 'Space' && !e.repeat) { openView(); return true; }
        return e.code === 'Space';
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { if (e.type === 'keydown' && st !== 'result' && !timer.running) deleteLast(); return true; }
      if (e.code === 'Escape') {
        if (e.type !== 'keydown') return true;
        if (timer.running || timer.armed) timer.cancel();
        else if (st === 'result') discard();
        else closeView();
        return true;
      }
      if (st === 'ready' && e.code === 'Space') {
        if (roundOver() && !timer.running) return true;
        if (e.type === 'keydown' && !e.repeat) timer.down();
        if (e.type === 'keyup') timer.up();
        return true;
      }
      if (timer.running && e.type === 'keydown' && !e.repeat) { timer.down(); return true; } // any key ends a phase, like csTimer
      if (st !== 'result' || e.type !== 'keydown') return e.code === 'Space';
      if (e.code === 'Digit1' || e.code === 'Numpad1') { setPen('ok'); return true; }
      if ((e.code === 'Digit2' || e.code === 'Numpad2') && !sighted) { setPen('plus2'); return true; }
      if (e.code === 'Digit3' || e.code === 'Numpad3' || (sighted && (e.code === 'Digit2' || e.code === 'Numpad2'))) { setPen('dnf'); return true; }
      if (res?.pen === 'dnf' && CAUSE_KEYS[e.code]) { res.cause = CAUSE_KEYS[e.code]; draw(); return true; }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { save(); return true; }
      return e.code === 'Space';
    },
    destroy: () => { offCube(); if (run) run.destroy(); offAct(); clearInterval(topIv); timer.cancel(); removeView(); },
  };
}

// numbers for the side panel / summary
export function attemptStats(ev, list) {
  const r = real(list);
  const ok = r.filter(isOk);
  return { n: r.length, ok: ok.length, best: ok.length ? Math.min(...ok.map(effMs)) : null };
}
