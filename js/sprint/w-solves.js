// FTO solves on the same full-screen csTimer-style timer as the BLD attempts: times with
// ao5/ao12/ao50/ao100 on the left, scramble on top, WCA inspection, the scramble image bottom right.
// A solve is saved as soon as it stops (like csTimer); fix it afterwards with keys or by clicking it.
// Solves go into your FTO timer session, so an imported csTimer FTO session keeps growing.

import { SplitTimer, fmtRun, nextScramble, prefetch } from './clock.js';
import { ftoSolves, ftoOn, logFto } from './data.js';
import { fmtDay } from './plan.js';
import { rolling, bestOf } from './w-attempts.js';
import { esc, btn, onAct, copyText, keyHint } from './ui.js';
import { touch, awake, onBack } from '../phone.js';
import { updateSolve, deleteSolve } from '../state.js';
import { createPlayer } from '../vendor.js';

const closed = new Set();
const OPT = 'cubelab.sprint.fto.v1';
const opts = (() => { try { return { insp: true, ...JSON.parse(localStorage.getItem(OPT) || '{}') }; } catch { return { insp: true }; } })();
const saveOpts = () => { try { localStorage.setItem(OPT, JSON.stringify(opts)); } catch { /* ignore */ } };

const eff = (x) => (x.pen === 'dnf' ? Infinity : x.ms + (x.pen === 2 ? 2000 : 0));
const fmtStat = (v) => (v == null ? '–' : fmtRun(v));
const fmtTime = (x) => (x.pen === 'dnf' ? `DNF(${fmtRun(x.ms)})` : fmtRun(eff(x)) + (x.pen === 2 ? '+' : ''));

export function mountSolves(el, block, ctx) {
  const k = ctx.k;
  const key = `${k}|${block.id}`;
  let scr = null;
  let tv = null;
  let player = null;
  let lastState = 'idle';
  let insp = null; // { t0, pen } while inspecting
  let inspIv = 0;
  let pendingPen = 0; // penalty from inspection for the running solve
  let detailId = null;

  const timer = new SplitTimer({
    phases: 1,
    hold: 300,
    onChange: () => {
      document.body.classList.toggle('timing', timer.running || !!insp);
      if (timer.state !== lastState) { lastState = timer.state; if (timer.running) stopInsp(); draw(); } else paint();
    },
    onStop: ({ ms }) => {
      logFto({ ms, pen: pendingPen, scr: scr ? scr.alg : '', day: k, block: block.id });
      pendingPen = 0;
      document.body.classList.remove('timing');
      if (!ctx.refresh()) load();
    },
  });

  const mine = () => ftoOn(k, block.id);
  const all = () => {
    // the session this page logs into: every FTO session's solves, like one csTimer session
    return ftoSolves();
  };

  let asked = 0;
  async function load() {
    const me = ++asked;
    scr = null;
    draw();
    const got = await nextScramble('fto');
    if (me !== asked) return;
    scr = got;
    draw();
    if (player) player.setAttribute('alg', scr.alg);
  }

  // ---------------------------------------------------------------- inspection

  function startInsp() {
    insp = { t0: performance.now() };
    document.body.classList.add('timing');
    clearInterval(inspIv);
    inspIv = setInterval(paint, 100);
    draw();
  }
  function stopInsp() {
    if (!insp) return;
    const t = (performance.now() - insp.t0) / 1000;
    pendingPen = t > 17 ? 'dnf' : t > 15 ? 2 : 0;
    insp = null;
    clearInterval(inspIv);
  }
  function cancelAll() {
    insp = null;
    clearInterval(inspIv);
    pendingPen = 0;
    timer.cancel();
    document.body.classList.remove('timing');
    draw();
  }

  // ---------------------------------------------------------------- drawing

  function paint() {
    const d = tv?.querySelector('.at-time');
    if (!d) return;
    if (insp && !timer.running) {
      const t = (performance.now() - insp.t0) / 1000;
      d.textContent = t < 15 ? String(Math.ceil(15 - t)) : t < 17 ? '+2' : 'DNF';
      d.className = `at-time timer-display inspecting${t > 12 ? ' late' : t > 8 ? ' warn' : ''}${timer.armed ? ' ' + timer.state : ''}`;
      return;
    }
    d.textContent = fmtRun(timer.elapsed());
    d.className = `at-time timer-display ${timer.state}`;
  }

  function countLine() {
    const n = mine().length;
    const list = mine();
    const a5 = list.length >= 5 ? rolling(list.map(eff), 5, false).at(-1) : null;
    return `<span><b>${n}</b>/${block.n} ${block.mode === 'comp' ? 'cold solves' : 'solves'} today</span>${block.mode === 'comp' && a5 != null ? `<span>cold ao5 <b>${fmtRun(a5)}</b></span>` : ''}`;
  }

  function sideHtml() {
    const list = all();
    const e = list.map(eff);
    const stats = [['time', e.length ? e.at(-1) : null, e.filter(Number.isFinite).length ? Math.min(...e.filter(Number.isFinite)) : null]];
    const cols = {};
    for (const n of [5, 12, 50, 100]) {
      const r = list.length >= n ? rolling(e, n, false) : [];
      cols[n] = r;
      stats.push([`ao${n}`, r.at(-1) ?? null, bestOf(r)]);
    }
    const ok = e.filter(Number.isFinite);
    const items = [];
    let day = '';
    const stop = Math.max(0, list.length - 300);
    for (let i = list.length - 1; i >= stop; i--) {
      const x = list[i];
      const dk = x.fto?.day || '';
      if (dk !== day) { day = dk; items.push(`<div class="tv-day">${dk === k ? 'Today' : dk ? esc(fmtDay(dk)) : 'Earlier (imported)'}</div>`); }
      items.push(`<div class="tm-row tv-row${x.pen === 'dnf' ? ' dnf' : ''}${dk === k ? ' now' : ''}">
        <span class="n">${i + 1}</span>
        <button type="button" class="t" data-act="detail" data-id="${x.id}" title="${esc(x.comment || '')}">${fmtTime(x)}</button>
        <span class="a">${fmtStat(cols[5][i])}</span>
        <span class="a">${fmtStat(cols[12][i])}</span></div>`);
    }
    return `
      <div class="tv-title"><b>FTO</b><span class="muted"> · BLD Sprint</span></div>
      <table class="tm-stats"><thead><tr><th></th><th>current</th><th>best</th></tr></thead>
        <tbody>${stats.map(([l, c, b]) => `<tr><th>${l}</th><td>${fmtStat(c)}</td><td>${fmtStat(b)}</td></tr>`).join('')}</tbody></table>
      <div class="tm-summary"><span>solves <b>${ok.length}/${list.length}</b></span><span>mean <b>${ok.length ? fmtRun(ok.reduce((a, b) => a + b, 0) / ok.length) : '–'}</b></span></div>
      <div class="tm-times-head tv-head"><span>#</span><span>time</span><span>ao5</span><span>ao12</span></div>
      <div class="tm-times">${items.join('') || '<div class="empty">No FTO solves yet.</div>'}</div>`;
  }

  function stageHtml() {
    const live = timer.running || timer.armed || !!insp;
    const tools = `<div class="tm-toolbar"><span class="at-method">${block.mode === 'comp' ? 'Cold, like round 1' : 'Inspection: first centre + first triple'}</span><div class="spacer"></div>
      <label class="tv-opt"><input type="checkbox" data-act="insp" ${opts.insp ? 'checked' : ''}/> inspection</label>
      ${scr && !live ? btn('newscr', 'next', { cls: 'ghost sm', attrs: 'title="New scramble"' }) : ''}
      ${scr ? btn('copy', 'copy', { cls: 'ghost sm', attrs: 'title="Copy scramble"' }) : ''}</div>`;
    const scramble = scr
      ? `<div class="scramble">${esc(scr.alg)}${scr.official ? '' : ' <small class="dim" title="The official scrambler didn\'t load, so this is a random-move scramble.">(random-move)</small>'}</div>`
      : '<div class="scramble pending">generating scramble…</div>';
    const last = mine().at(-1);
    const hint = keyHint(insp ? 'inspecting… hold <kbd>Space</kbd>, let go to start'
      : timer.running ? '<kbd>Space</kbd> to stop'
        : `${opts.insp ? 'press <kbd>Space</kbd> to inspect, then hold and let go' : 'hold <kbd>Space</kbd> and let go'} · <kbd>Esc</kbd> back to the session`
          + (last && !touch ? ` · last solve: <kbd>2</kbd> +2 · <kbd>3</kbd> DNF · <kbd>Ctrl</kbd>+<kbd>Z</kbd> delete` : ''));
    return `${tools}${scramble}
      <div class="timer-zone tv-zone zone">
        <div class="at-time timer-display ${timer.state}">${fmtRun(timer.elapsed())}</div>
        <div class="timer-hint">${hint}</div>
      </div>
      <div class="tm-bottom"><div class="tv-count">${countLine()}</div><div class="scramble-image tv-img"></div></div>`;
  }

  function cardHtml() {
    return `<div class="w-stage"><div class="w-sum">${countLine()}</div>
      <p class="dim">The timer has its own screen, laid out like csTimer.</p>
      <div class="btn-row center">${btn('openview', 'Open timer', { key: 'Space', cls: 'primary' })}</div></div>`;
  }

  function draw() {
    el.innerHTML = cardHtml();
    if (!tv) return;
    tv.querySelector('.tv-steps').innerHTML = (ctx.steps?.() || []).map((s) => `<span class="tv-step ${s.state}${s.on ? ' on' : ''}" title="${esc(s.title)}">${s.state === 'done' ? '✓' : ''}</span>`).join('');
    tickTop();
    tv.querySelector('.tv-side').innerHTML = sideHtml();
    const stage = tv.querySelector('.tv-stage');
    const keep = stage.querySelector('.tv-img');
    stage.innerHTML = stageHtml();
    if (keep && player) stage.querySelector('.tv-img').replaceWith(keep);
    else if (scr) {
      try {
        player = createPlayer(stage.querySelector('.tv-img'), {
          puzzle: 'fto', background: 'none', visualization: '2D', alg: scr.alg,
          'experimental-setup-anchor': 'end', 'control-panel': 'none', 'hint-facelets': 'none',
        });
      } catch { player = null; }
    }
    paint();
    const zone = stage.querySelector('.zone');
    zone.addEventListener('pointerdown', (e) => { if (e.button > 0 || e.target.closest('button, a, input, label')) return; e.preventDefault(); press(); });
    zone.addEventListener('pointerup', (e) => { if (e.target.closest('button, a, input, label')) return; e.preventDefault(); release(); });
  }
  function tickTop() {
    const c = tv?.querySelector('.tv-clock');
    if (!c || !ctx.clock) return;
    const { ms, min } = ctx.clock();
    c.textContent = `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')} / ${min}:00`;
    c.classList.toggle('over', ms > min * 60000);
  }
  const topIv = setInterval(tickTop, 1000);

  // Space / touch: (inspection →) hold → release starts → press stops
  let spaceDownAt = 0;
  function press() {
    if (!scr) return;
    if (timer.running) { timer.down(); return; }
    if (opts.insp && !insp) { spaceDownAt = -1; return; } // inspection starts on release
    timer.down();
  }
  function release() {
    if (spaceDownAt === -1) { spaceDownAt = 0; startInsp(); return; }
    timer.up();
  }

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
      <div class="tm-layout tv-layout"><aside class="tm-side tv-side"></aside><div class="tm-stage tv-stage"></div></div>
      <dialog class="site-dialog tv-detail"></dialog>`;
    document.body.append(tv);
    document.body.classList.add('tv-open');
    tv._off = onAct(tv, acts);
    tv.addEventListener('change', (e) => { if (e.target.dataset.act === 'insp') { opts.insp = e.target.checked; saveOpts(); e.target.blur(); draw(); } });
    draw();
  }
  function closeView() {
    if (timer.running || timer.armed || insp) return;
    closed.add(key);
    removeView();
    draw();
  }
  function removeView() {
    if (!tv) return; awake('sprint', false); if (unback) unback();
    tv._off();
    tv.remove();
    tv = null;
    player = null;
    document.body.classList.remove('tv-open', 'timing');
  }

  // ---------------------------------------------------------------- fixing solves

  const find = (id) => all().find((x) => x.id === id);
  function setPen(x, pen) { if (x) { updateSolve(x.sid, x.id, { pen }); ctx.refresh(true); draw(); } }
  function del(x) {
    if (!x || !confirm(`Delete this solve (${fmtTime(x)})?`)) return false;
    deleteSolve(x.sid, x.id);
    ctx.refresh(true);
    draw();
    return true;
  }
  function openDetail(id) {
    const x = find(id);
    const d = tv?.querySelector('.tv-detail');
    if (!x || !d) return;
    detailId = id;
    d.innerHTML = `<form method="dialog" class="sd-body">
      <header class="sd-head"><h2>${fmtTime(x)}</h2><button class="icon-btn" value="close" aria-label="Close">✕</button></header>
      <div class="muted">${new Date(x.ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
      <div class="at-causes left"><span class="lbl">Result</span>${[['0', 'OK'], ['2', '+2'], ['dnf', 'DNF']].map(([v, l]) => `<button type="button" class="chip${String(x.pen) === v ? ' on' : ''}" data-act="dpen" data-v="${v}">${l}</button>`).join('')}</div>
      <label class="sd-field"><span class="lbl">Comment</span><input class="text-input" id="tvCm" maxlength="200" value="${esc(x.comment || '')}" /></label>
      <div class="sd-field"><span class="lbl">Scramble</span><div class="scramble small">${esc(x.scr)}</div></div>
      <div class="btn-row"><div class="spacer"></div><button type="button" class="btn danger" data-act="ddel">Delete</button></div>
    </form>`;
    d.querySelector('#tvCm').addEventListener('change', (e) => { const y = find(detailId); if (y) updateSolve(y.sid, y.id, { comment: e.target.value.trim() || undefined }); });
    if (!d.open) d.showModal();
  }

  const acts = {
    newscr: load,
    copy: () => copyText(scr.alg, 'Scramble copied'),
    openview: openView,
    closeview: closeView,
    detail: (b) => openDetail(b.dataset.id),
    dpen: (b) => { setPen(find(detailId), b.dataset.v === 'dnf' ? 'dnf' : +b.dataset.v); openDetail(detailId); },
    ddel: () => { if (del(find(detailId))) tv.querySelector('.tv-detail').close(); },
  };
  const offAct = onAct(el, acts);
  prefetch('fto');
  if (!closed.has(key)) openView();
  load();

  return {
    ctrlZ: true,
    busy: () => timer.running || timer.armed || !!insp,
    key(e) {
      if (!tv) {
        if (e.type === 'keydown' && e.code === 'Space' && !e.repeat) { openView(); return true; }
        return e.code === 'Space';
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { if (e.type === 'keydown' && !timer.running && !insp) del(mine().at(-1)); return true; }
      if (e.code === 'Escape') {
        if (e.type !== 'keydown') return true;
        if (timer.running || timer.armed || insp) cancelAll(); else closeView();
        return true;
      }
      if (e.code === 'Space') {
        if (e.type === 'keydown' && !e.repeat) press();
        if (e.type === 'keyup') release();
        return true;
      }
      if (timer.running && e.type === 'keydown' && !e.repeat) { timer.down(); return true; } // any key stops, like csTimer
      if (e.type !== 'keydown' || insp) return false;
      const last = mine().at(-1);
      if (last && (e.code === 'Digit2' || e.code === 'Numpad2')) { setPen(last, last.pen === 2 ? 0 : 2); return true; }
      if (last && (e.code === 'Digit3' || e.code === 'Numpad3')) { setPen(last, last.pen === 'dnf' ? 0 : 'dnf'); return true; }
      if (last && (e.code === 'Digit1' || e.code === 'Numpad1')) { setPen(last, 0); return true; }
      return false;
    },
    destroy: () => { offAct(); clearInterval(topIv); clearInterval(inspIv); insp = null; timer.cancel(); removeView(); },
  };
}
