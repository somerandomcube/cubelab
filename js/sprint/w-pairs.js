// Letter-pair block: learn today's set(s) until every pair is instant, then review the last
// three sets once through. Progress is the Pair trainer's (recall mode), so both pages agree.

import { getWord } from '../pairs/store.js';
import { grade, pickNext, LEARNED } from '../pairs/train.js';
import { pairPlan, ptRecord, ptWrite, ptSlowMs, day, save } from './data.js';
import { esc, btn, onAct, secs } from './ui.js';

export function mountPairs(el, block, ctx) {
  const k = ctx.k;
  let recent = [];
  let forced = []; // review misses come back: [{ key, in }]
  let cur = null; // { key, phase: 'ask' | 'shown', t0, ms, review }
  let last = null; // { key, word, ok, ms }
  let order = null; // shuffled review order for this visit

  function plan() { return pairPlan(k); }

  function nextKey(p) {
    const learnPool = p.newSets.flatMap((s) => s.keys).filter((key) => { const r = ptRecord(key); return !r || r.box < LEARNED; });
    if (learnPool.length) {
      const stats = Object.fromEntries(learnPool.map((key) => [key, ptRecord(key)]));
      return { key: pickNext(learnPool, stats, recent), review: false };
    }
    if (!p.reviewLeft.length) return null;
    const left = new Set(p.reviewLeft);
    const due = forced.find((f) => f.in <= 0 && left.has(f.key));
    if (due) { forced = forced.filter((f) => f !== due); return { key: due.key, review: true }; }
    if (!order) order = p.reviewLeft.slice().sort(() => Math.random() - 0.5);
    const waiting = new Set(forced.map((f) => f.key));
    const key = order.find((x) => left.has(x) && !waiting.has(x) && x !== recent[recent.length - 1]) || p.reviewLeft.find((x) => x !== recent[recent.length - 1]) || p.reviewLeft[0];
    return { key, review: true };
  }

  function ask() {
    const n = nextKey(plan());
    cur = n ? { ...n, phase: 'ask', t0: performance.now() } : null;
    draw();
  }

  function show() {
    if (!cur || cur.phase !== 'ask') return;
    cur.ms = performance.now() - cur.t0;
    cur.phase = 'shown';
    draw();
  }

  function answer(ok) {
    if (!cur || cur.phase !== 'shown') return;
    const { key, ms, review } = cur;
    ptWrite(key, grade(ptRecord(key), ok, ms, ptSlowMs()));
    recent = [...recent, key].slice(-10);
    forced.forEach((f) => { f.in--; });
    if (review) {
      if (ok) { const d = day(k); if (!d.reviewed.includes(key)) d.reviewed.push(key); save(); }
      else forced.push({ key, in: 3 + Math.floor(Math.random() * 3) });
    }
    last = { key, word: getWord(key), ok, ms };
    if (!ctx.refresh()) ask();
  }

  function head(p) {
    const parts = [];
    if (p.newSets.length) {
      for (const s of p.newSets) {
        const pct = s.total ? Math.round((100 * s.learned) / s.total) : 0;
        parts.push(`<div class="pp-set${s.done ? ' done' : ''}"><span class="pp-letter">${esc(s.letter)}</span><span><b>Set ${esc(s.letter)}</b> · ${s.learned}/${s.total} instant<span class="bar"><i style="width:${pct}%"></i></span></span></div>`);
      }
    } else parts.push(`<div class="pp-set none"><span><b>No new set today</b> · ${k > '2026-12-29' ? 'review only from 30 Dec' : p.learnedCount >= p.list.length ? 'all sets learned' : 'you\'re ahead of the plan'}</span></div>`);
    const revSets = p.reviewSets.map((s) => s.letter).join(', ');
    const revTotal = p.reviewKeys.length;
    parts.push(`<div class="pp-set rev${p.reviewLeft.length ? '' : ' done'}"><span class="pp-letter">↺</span><span><b>Review</b> · ${revTotal ? `${revSets ? `sets ${esc(revSets)}` : ''}${p.slipping.length ? `${revSets ? ' + ' : ''}${p.slipping.length} slipping` : ''} · ${revTotal - p.reviewLeft.length}/${revTotal} done` : 'nothing to review yet'}</span></div>`);
    return `<div class="pp-head">${parts.join('')}</div>`;
  }

  function draw() {
    const p = plan();
    const lastLine = last ? `<div class="pp-last ${last.ok ? 'good' : 'bad'}">${esc(last.key)} → ${esc(last.word)} · ${last.ok ? '✓' : '✗'} ${secs(last.ms)} s</div>` : '<div class="pp-last"></div>';
    let body;
    if (!cur) {
      body = `<div class="pp-card fin"><div class="pp-big">✓</div><p>Letter pairs are done for today.</p>
        <div class="btn-row center">${p.nextOpen ? btn('bonus', `Learn set ${esc(p.nextOpen.letter)} too`, { cls: 'ghost' }) : ''}<a class="btn ghost" href="pair-trainer.html">Open the Pair trainer</a></div></div>`;
    } else {
      const word = getWord(cur.key);
      const shown = cur.phase === 'shown';
      const quick = shown && cur.ms <= ptSlowMs();
      body = `<div class="pp-card">
        <div class="pp-tag">${cur.review ? 'Review' : 'New'}</div>
        <div class="pp-pair">${esc(cur.key)}</div>
        <div class="pp-word${shown ? '' : ' hidden-word'}">${shown ? esc(word) : '?'}</div>
        <div class="pp-sub">${shown ? `${secs(cur.ms)} s${quick ? '' : ' · <span class="slow">slow</span>'}` : 'Picture the image, then show the word.'}</div>
        <div class="btn-row center">${shown
          ? btn('miss', '✗ Missed', { key: '←', cls: 'ghost' }) + btn('got', '✓ Got it', { key: '→', cls: 'primary' })
          : btn('show', 'Show word', { key: 'Space', cls: 'primary' })}</div>
      </div>`;
    }
    el.innerHTML = head(p) + body + lastLine +
      `<p class="hint">"Got it" only counts as instant if you showed the word within ${ptSlowMs() / 1000} s. A pair is learned after two instant answers in a row. Weak word? Change it on the <a href="pairs.html">Letter pairs</a> page.</p>`;
  }

  const off = onAct(el, {
    show, got: () => answer(true), miss: () => answer(false),
    bonus: () => { day(k).extraSets++; save(); ask(); },
  });
  ask();

  return {
    key(e) {
      if (e.type !== 'keydown') return false;
      if (e.code === 'Space') { if (cur?.phase === 'ask') show(); else if (cur?.phase === 'shown') answer(true); return true; }
      if (e.code === 'ArrowRight') { answer(true); return true; }
      if (e.code === 'ArrowLeft') { answer(false); return true; }
      return false;
    },
    destroy: off,
  };
}
