// 3BLD / 4BLD attempts: scramble, split timer (memo | execution), then the result and, for a
// DNF, its cause. Each attempt is saved as a timer solve in the 3BLD/4BLD session.

import { SplitTimer, fmtRun, nextScramble, prefetch } from './clock.js';
import { attemptsOn, logAttempt, removeAttempt, memoFor, isOk, effMs, memoMs, real } from './data.js';
import { CAUSES, causeLabel, COMP, MEMO_METHODS } from './plan.js';
import { esc, btn, onAct, secs, bindZone } from './ui.js';

const ICON = { story: '🗣', palace: '🏛', current: '🧠' };

export function mountAttempts(el, block, ctx) {
  const k = ctx.k;
  const ev = block.event;
  const four = ev === '444bf';
  const sighted = block.mode === 'sighted';
  const kind = sighted ? 'sighted' : block.mode === 'comp' ? 'comp' : 'attempt';
  const limit = four ? COMP.bld4.limitMs : COMP.bld3.limitMs;
  let scr = null;
  let st = 'loading'; // loading → ready (timer may run) → result
  let res = null; // { ms, splits, pen, cause, off }
  let method = null;
  let lastState = 'idle';

  const timer = new SplitTimer({
    phases: 2,
    hold: 300,
    onChange: () => { if (timer.state !== lastState) { lastState = timer.state; draw(); } else paint(); },
    onStop: ({ ms, splits }) => { res = { ms, splits, pen: null, cause: null, off: '' }; st = 'result'; draw(); },
  });

  const today = () => attemptsOn(ev, k, sighted ? ['sighted'] : ['attempt', 'comp']);
  const roundUsed = () => today().filter((x) => x.bld.kind === 'comp').reduce((a, x) => a + x.ms, 0);

  async function load() {
    st = 'loading';
    draw();
    scr = await nextScramble(ev);
    method = four ? null : memoFor(block.mode, k);
    st = 'ready';
    res = null;
    draw();
  }

  function save() {
    if (!res || res.pen === null) return;
    if (res.pen === 'dnf' && !res.cause) { el.querySelector('.at-causes')?.classList.add('need'); return; }
    logAttempt(ev, {
      ms: res.ms, pen: res.pen, scr: scr.alg, splits: res.splits,
      meta: { day: k, kind, mode: block.mode, memo: four ? 'palace' : method, cause: res.pen === 'dnf' ? res.cause : null, off: res.off.trim() || null },
    });
    if (!ctx.refresh()) load();
  }
  function discard() { res = null; st = 'ready'; timer.cancel(); draw(); }

  function paint() {
    const d = el.querySelector('.at-time');
    if (!d) return;
    const t = timer.elapsed();
    d.textContent = fmtRun(t);
    const over = four && (t > limit || (block.mode === 'comp' && roundUsed() + t > limit));
    d.className = `at-time big-time ${timer.state}${four && t > limit / 3 ? ' late' : ''}${over ? ' over' : ''}`;
    const sp = el.querySelector('.at-split');
    if (sp) sp.innerHTML = splitText(timer.splits, t);
  }
  const splitText = (splits, t) => (splits.length ? `memo <b>${fmtRun(splits[0])}</b> · exec <b>${fmtRun(t - splits[0])}</b>` : timer.running ? 'memo…' : '');

  function header() {
    const list = today();
    const n = list.length;
    const ok = list.filter(isOk).length;
    const parts = [];
    if (block.mode === 'easy') parts.push(`<span><b>${ok}</b>/2 successes</span><span>${n}/5 attempts</span>`);
    else parts.push(`<span><b>${n}</b>/${block.attempts} ${sighted ? 'runs' : 'attempts'}</span><span><b>${ok}</b> ${sighted ? 'solved' : ok === 1 ? 'success' : 'successes'}</span>`);
    const okMs = list.filter(isOk).map(effMs);
    if (okMs.length) parts.push(`<span>best <b>${fmtRun(Math.min(...okMs))}</b></span>`);
    const memos = list.map(memoMs).filter((m) => m != null);
    if (memos.length) parts.push(`<span>memo avg <b>${secs(memos.reduce((a, b) => a + b, 0) / memos.length)}</b></span>`);
    if (block.mode === 'comp') parts.push(`<span class="goal">round ${fmtRun(roundUsed())} of ${limit / 60000}:00</span>`);
    if (four && !sighted) parts.push('<span class="goal">all 3 comp attempts fit if each is under 15:00</span>');
    return `<div class="w-sum">${parts.join('')}</div>`;
  }

  function methodBadge() {
    if (four) return sighted ? '' : '<div class="at-method">🏛 Memory palace · your 4BLD route</div>';
    if (!method) return '';
    const why = block.mode === 'test' ? ' · memo test' : block.mode === 'warmup' || block.mode === 'baseline' ? '' : ' · locked';
    return `<div class="at-method">Memo with: ${ICON[method] || ''} <b>${esc(MEMO_METHODS[method] || method)}</b>${why}</div>`;
  }

  function listHtml() {
    const list = today();
    if (!list.length) return '';
    return `<div class="at-list"><div class="lbl">Today</div>${list.slice().reverse().map((x, i) => `
      <div class="at-row ${isOk(x) ? 'ok' : 'dnf'}"><span class="n">${list.length - i}</span>
        <span class="t">${isOk(x) ? fmtRun(effMs(x)) + (x.pen === 2 ? '+' : '') : `DNF <small>(${fmtRun(x.ms)})</small>`}</span>
        <span class="m">${memoMs(x) != null ? `memo ${secs(memoMs(x))}` : ''}</span>
        <span class="c">${!isOk(x) ? esc(causeLabel(x.bld.cause)) + (x.bld.off ? ` · ${esc(x.bld.off)}` : '') : x.bld.memo && x.bld.memo !== 'current' && !four ? ICON[x.bld.memo] : ''}</span>
        <button type="button" class="icon-btn sm" data-act="del" data-id="${x.id}" title="Delete this attempt" aria-label="Delete">×</button></div>`).join('')}</div>`;
  }

  function draw() {
    let body;
    const bldLink = scr ? `<a class="btn ghost sm" target="_blank" href="${four ? 'bld4' : 'bld'}.html?scr=${encodeURIComponent(scr.alg)}">Check on the BLD page ↗</a>` : '';
    if (st === 'loading') body = `<div class="w-stage"><p class="dim">${four ? 'Generating a random-state 4x4 scramble (can take a few seconds)…' : 'Getting a scramble…'}</p></div>`;
    else if (st === 'ready') {
      const roundOver = block.mode === 'comp' && roundUsed() >= limit;
      const live = timer.running || timer.armed;
      body = `<div class="w-stage zone">
        ${methodBadge()}
        <div class="w-scr mono${four ? ' small' : ''}${live ? ' faded' : ''}">${esc(scr.alg)}${scr.official ? '' : ' <small class="dim" title="The official random-state scrambler didn\'t load, so this is a random-move scramble. Fine for practice.">(random-move scramble)</small>'}</div>
        <div class="at-time big-time ${timer.state}">${fmtRun(timer.elapsed())}</div>
        <div class="at-split">${splitText(timer.splits, timer.elapsed())}</div>
        <p class="w-hint">${roundOver ? 'The round is over: 20:00 used. At the comp the rest would be DNS.'
          : timer.running ? (timer.splits.length ? 'Executing… <kbd>Space</kbd> when done' : 'Memo… <kbd>Space</kbd> as the blindfold goes on')
            : sighted ? 'Hold <kbd>Space</kbd> and let go to start memo; <kbd>Space</kbd> again when you start executing (eyes open); once more at the end.'
              : 'Hold <kbd>Space</kbd> and let go to start. Press it once when memo ends, once when you finish. <kbd>Esc</kbd> cancels.'}</p>
        <div class="btn-row center">${timer.running || timer.armed ? '' : btn('newscr', 'New scramble', { cls: 'ghost sm' }) + bldLink}</div>
      </div>`;
    } else {
      const r = res;
      const opts = sighted
        ? [['ok', '✓ Solved, every letter right'], ['dnf', '✗ Found mistakes']]
        : [['ok', '✓ Success'], ['plus2', '+2'], ['dnf', '✗ DNF']];
      body = `<div class="w-stage">
        <div class="at-time big-time stopped${four && r.ms > limit ? ' over' : ''}">${fmtRun(r.ms)}</div>
        <div class="at-split">${splitText(r.splits, r.ms)}</div>
        ${four && r.ms > limit ? '<p class="field-error">Over 45:00: at the comp the judge would have stopped you.</p>' : ''}
        <div class="at-res">${opts.map(([v, l]) => `<button type="button" class="btn${(v === 'ok' && r.pen === 0) || (v === 'plus2' && r.pen === 2) || (v === 'dnf' && r.pen === 'dnf') ? ' primary' : ''}" data-act="pen" data-v="${v}">${l}</button>`).join('')}</div>
        ${r.pen === 'dnf' ? `<div class="at-causes"><span class="lbl">What broke it?</span>${CAUSES.map((c) => `<button type="button" class="chip${r.cause === c.id ? ' on' : ''}" data-act="cause" data-v="${c.id}" title="${esc(c.fix)}">${c.label}</button>`).join('')}
          <input class="text-input at-off" placeholder="Off by (optional), e.g. 3 corners, 2 flipped edges" value="${esc(r.off)}" /></div>` : ''}
        <div class="btn-row center">${btn('discard', 'Don\'t log it', { cls: 'ghost' })}${btn('save', 'Save', { key: 'Enter', cls: 'primary', attrs: r.pen === null ? 'disabled' : '' })}${bldLink}</div>
        <p class="hint">Keys: <kbd>1</kbd> success · <kbd>2</kbd> +2 · <kbd>3</kbd> DNF, then a cause <kbd>M</kbd>emo <kbd>E</kbd>xecution <kbd>T</kbd>racing <kbd>P</kbd>arity <kbd>O</kbd>ther.</p>
      </div>`;
    }
    el.innerHTML = header() + body + listHtml();
    const zone = el.querySelector('.zone');
    if (zone && st === 'ready') bindZone(zone, timer, { canStart: () => !(block.mode === 'comp' && roundUsed() >= limit) });
    const off = el.querySelector('.at-off');
    if (off) off.addEventListener('input', () => { res.off = off.value; });
  }

  function setPen(v) {
    if (!res) return;
    res.pen = v === 'ok' ? 0 : v === 'plus2' ? 2 : 'dnf';
    if (res.pen !== 'dnf') res.cause = null;
    draw();
    if (res.pen === 'dnf') el.querySelector('.at-off')?.blur();
  }

  const offAct = onAct(el, {
    newscr: load,
    pen: (b) => setPen(b.dataset.v),
    cause: (b) => { res.cause = b.dataset.v; draw(); },
    save, discard,
    del: (b) => {
      const x = today().find((y) => y.id === b.dataset.id);
      if (x && confirm(`Delete this ${four ? '4BLD' : '3BLD'} attempt (${isOk(x) ? fmtRun(effMs(x)) : 'DNF'})?`)) { removeAttempt(x); draw(); ctx.refresh(true); }
    },
  });
  prefetch(ev);
  load();

  const CAUSE_KEYS = { KeyM: 'memo', KeyE: 'exec', KeyT: 'trace', KeyP: 'parity', KeyO: 'other' };
  return {
    busy: () => timer.running || timer.armed || st === 'result',
    key(e) {
      if (e.code === 'Escape' && (timer.running || timer.armed)) { timer.cancel(); return true; }
      if (st === 'ready' && e.code === 'Space') {
        if (block.mode === 'comp' && roundUsed() >= limit && !timer.running) return true;
        if (e.type === 'keydown' && !e.repeat) timer.down();
        if (e.type === 'keyup') timer.up();
        return true;
      }
      if (st !== 'result' || e.type !== 'keydown') return e.code === 'Space';
      if (e.code === 'Digit1' || e.code === 'Numpad1') { setPen('ok'); return true; }
      if ((e.code === 'Digit2' || e.code === 'Numpad2') && !sighted) { setPen('plus2'); return true; }
      if (e.code === 'Digit3' || e.code === 'Numpad3' || (sighted && (e.code === 'Digit2' || e.code === 'Numpad2'))) { setPen('dnf'); return true; }
      if (res?.pen === 'dnf' && CAUSE_KEYS[e.code]) { res.cause = CAUSE_KEYS[e.code]; draw(); return true; }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { save(); return true; }
      return e.code === 'Space';
    },
    destroy: () => { offAct(); timer.cancel(); },
  };
}

// numbers for the side panel / summary
export function attemptStats(ev, list) {
  const r = real(list);
  const ok = r.filter(isOk);
  return { n: r.length, ok: ok.length, best: ok.length ? Math.min(...ok.map(effMs)) : null };
}
