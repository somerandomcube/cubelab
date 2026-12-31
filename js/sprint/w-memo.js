// Memo drill: memo a real scramble on your cube (timed), type the letters back, and the page
// replays them on the cube to check they'd solve it. No solving.

import { SplitTimer, fmtRun, nextScramble, prefetch } from './clock.js';
import { memoFor, checkPart, bldSettings, cleanLetters } from './memo3.js';
import { addMemoDrill, memoOn, S } from './data.js';
import { weekOf } from './plan.js';
import { esc, btn, onAct, pairs, secs, bindZone, keyHint } from './ui.js';

export function mountMemo(el, block, ctx) {
  const k = ctx.k;
  let st = 'loading'; // loading → ready (incl. the memo clock running) → recall → result
  let scr = null, memo = null, err = '', result = null, typed = [];
  let lastState = 'idle';
  const timer = new SplitTimer({
    phases: 1,
    onChange: () => {
      if (timer.state !== lastState) { lastState = timer.state; if (st === 'ready') draw(); } else paintTimer();
    },
    onStop: ({ ms }) => { result = { ms }; st = 'recall'; draw(); el.querySelector('.md-in')?.focus(); },
  });

  async function load() {
    st = 'loading'; draw();
    scr = await nextScramble('333bf');
    try { memo = memoFor(scr.alg); err = ''; } catch (e) { memo = null; err = e.message; }
    st = 'ready'; result = null; typed = [];
    draw();
  }

  function summary() {
    const list = memoOn(k);
    const w = weekOf(k);
    const wk = w ? S.memo.filter((x) => x.day >= w.from && x.day <= w.to && x.ok) : [];
    const ok = list.filter((x) => x.ok);
    const avg = (a) => (a.length ? a.reduce((s, x) => s + x.ms, 0) / a.length : null);
    return `<div class="w-sum"><span><b>${list.length}</b>/${block.drills} drills</span><span><b>${ok.length}</b> perfect</span>
      <span>today avg <b>${secs(avg(ok))}</b> s</span><span>this week <b>${secs(avg(wk))}</b> s</span>${block.goal ? `<span class="goal">goal: ${esc(block.goal)}</span>` : ''}</div>`;
  }

  function paintTimer() {
    const d = el.querySelector('.md-time');
    if (!d) return;
    d.textContent = fmtRun(timer.elapsed());
    d.className = `md-time big-time ${timer.state}`;
  }

  function check(self) {
    if (st !== 'recall') return;
    const ins = [...el.querySelectorAll('.md-in')];
    typed = ins.map((i) => i.value);
    if (self) { result.self = true; st = 'result'; draw(); return; }
    result.parts = memo.parts.map((p, i) => ({ ...checkPart(p, typed[i] || '', memo.letter), name: p.name, type: p.type }));
    result.ok = result.parts.every((p) => p.solves);
    addMemoDrill({ ms: result.ms, n: memo.parts.reduce((a, p) => a + p.letters.length, 0), ok: result.ok, how: 'typed', parts: result.parts.map((p) => ({ type: p.type, ok: p.solves })) });
    st = 'result';
    draw();
  }
  function selfGrade(ok) {
    result.ok = ok;
    addMemoDrill({ ms: result.ms, n: memo.parts.reduce((a, p) => a + p.letters.length, 0), ok, how: 'self' });
    result.graded = true;
    draw();
  }
  function next() { if (!ctx.refresh()) load(); }

  function memoBlock() {
    return memo.parts.map((p) => `<div class="md-part"><span class="lbl">${p.name}${p.odd ? ' · odd' : ''}</span><span class="md-letters">${esc(pairs(p.letters).join(' ')) || '—'}</span></div>`).join('') +
      (memo.parity.length ? `<div class="md-part"><span class="lbl">Parity</span><span>${memo.parity.map((x) => `${esc(x.when)}: <code>${esc(x.moves)}</code>`).join('<br>')}</span></div>` : '');
  }

  function draw() {
    const s = bldSettings();
    let body = '';
    if (st === 'loading') body = '<div class="w-stage"><p class="dim">Getting a scramble…</p></div>';
    else if (err) body = `<div class="w-stage"><p class="field-error">${esc(err)}</p>${btn('again', 'New scramble')}</div>`;
    else if (st === 'ready') {
      const running = timer.running || timer.armed;
      body = `<div class="w-stage zone">
        <div class="w-scr mono${running ? ' faded' : ''}">${esc(scr.alg)}</div>
        <p class="dim small">Scramble with white on top and green in front, then pick it up ${esc(s.holdTop)} top, ${esc(s.holdFront)} front${memo.holdRotation ? ` (${esc(memo.holdRotation)})` : ''}.</p>
        <div class="md-time big-time ${timer.state}">${fmtRun(timer.elapsed())}</div>
        <p class="w-hint">${keyHint(timer.running ? 'Memorising… press <kbd>Space</kbd> when you have it all' : 'Hold <kbd>Space</kbd> (or press here) and let go to start the memo clock')}</p>
      </div>`;
    } else if (st === 'recall') {
      body = `<div class="w-stage">
        <div class="md-time big-time stopped">${fmtRun(result.ms)}</div>
        <p class="w-hint">Now recall: type every letter in order (spaces don't matter). Count flips/twists as two letters, like you memo them.</p>
        <form class="md-form">${memo.parts.map((p, i) => `<label class="md-row"><span class="lbl">${p.name}</span><input class="text-input mono md-in" data-i="${i}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${p.letters.length ? 'e.g. ' + esc(pairs(p.letters.map(() => '?')).join(' ')).slice(0, 23) : 'no letters? leave empty'}" /></label>`).join('')}
          <div class="btn-row">${btn('check', 'Check', { key: 'Enter', cls: 'primary' })}${btn('self', 'Just show me the memo', { cls: 'ghost' })}</div>
        </form>
      </div>`;
    } else {
      const r = result;
      let verdict;
      if (r.self) {
        verdict = r.graded
          ? `<div class="md-verdict ${r.ok ? 'good' : 'bad'}">${r.ok ? '✓ All right' : '✗ Made a mistake'}</div>`
          : `<p class="w-hint">Compare with what you remembered:</p><div class="btn-row center">${btn('selfbad', '✗ I made a mistake', { cls: 'ghost' })}${btn('selfok', '✓ I had it all', { cls: 'primary' })}</div>`;
      } else {
        verdict = `<div class="md-verdict ${r.ok ? 'good' : 'bad'}">${r.ok ? '✓ Your memo solves the cube' : '✗ Your memo would DNF'}</div>` +
          r.parts.map((p) => `<div class="md-part ${p.solves ? 'good' : 'bad'}"><span class="lbl">${p.name}</span><span>${p.solves ? '✓' : '✗'} you: <span class="md-letters">${esc(pairs(p.chars).join(' ')) || '—'}</span>${p.bad.length ? ` <span class="bad">(${esc(p.bad.join(''))} isn't a target)</span>` : ''}${p.solves && !p.exact ? ' <span class="dim">(different cycle breaks, still right)</span>' : ''}</span></div>`).join('');
      }
      const showNext = !r.self || r.graded;
      body = `<div class="w-stage">
        <div class="md-time big-time stopped">${fmtRun(r.ms)}</div>
        ${verdict}
        <details class="md-memo"${r.self || !r.ok ? ' open' : ''}><summary>The page's memo</summary>${memoBlock()}</details>
        <div class="btn-row center">${showNext ? btn('next', ctx.metNow() ? 'Done · next block →' : 'Next drill', { key: 'Space', cls: 'primary' }) : ''}<a class="btn ghost" target="_blank" href="bld.html?scr=${encodeURIComponent(scr.alg)}">Open on the BLD page ↗</a></div>
      </div>`;
    }
    el.innerHTML = summary() + body;
    const form = el.querySelector('.md-form');
    if (form) form.addEventListener('submit', (e) => { e.preventDefault(); check(false); });
    const zone = el.querySelector('.zone');
    if (zone) bindZone(zone, timer, { canStart: () => st === 'ready' });
  }

  const off = onAct(el, {
    again: load, check: () => check(false), self: () => check(true), next,
    selfok: () => selfGrade(true), selfbad: () => selfGrade(false),
  });
  prefetch('333bf');
  load();

  return {
    busy: () => timer.running || st === 'recall',
    key(e) {
      if (e.code === 'Escape' && (timer.running || timer.armed)) { timer.cancel(); return true; }
      if (e.code !== 'Space') return false;
      if (st === 'ready') {
        if (e.type === 'keydown' && !e.repeat) timer.down();
        if (e.type === 'keyup') timer.up();
        return true;
      }
      if (st === 'result' && e.type === 'keydown' && (!result.self || result.graded)) { next(); return true; }
      return st === 'result';
    },
    destroy: () => { off(); timer.cancel(); },
  };
}
