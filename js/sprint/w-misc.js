// Small blocks: the kick-off setup checklist and the memo-method gate.

import { S, save, memoTest, lockMemo } from './data.js';
import { COMP, TEST_N, MEMO_METHODS } from './plan.js';
import { methodLine } from './memo3.js';
import { esc, btn, onAct } from './ui.js';
import { fmtMs } from './data.js';

export const SETUP_ITEMS = [
  { id: 'reg4', text: 'Add 4BLD to your Pretoria registration', sub: `On 11 Dec your registration had 3BLD but not 4BLD. Registration closes 1 Jan at 12:00.`, link: [COMP.register, 'Edit registration ↗'] },
  { id: 'bldpage', text: 'Check the BLD pages show how you solve', sub: '', link: ['bld.html', '3×3 BLD page'], link2: ['bld4.html', '4×4 BLD page'] },
  { id: 'cstimer', text: 'Time BLD here from now on, not in csTimer', sub: 'The plan counts only attempts logged here (with their split and DNF cause). They also land in the Timer\'s 3BLD/4BLD sessions, which export to csTimer.' },
  { id: 'palace', text: 'Pick two palace routes', sub: 'A short one for 3BLD and a long one for 4BLD (about 30 loci for 50–60 letters). Different routes, so images don\'t bleed between events.' },
  { id: 'blindfold', text: 'Blindfold ready', sub: 'One that blocks everything. To use your own at the comp, ask the Delegate before the event.' },
];

export const setupDone = () => SETUP_ITEMS.every((x) => S.setup[x.id]);

// live registration check through the competition's public WCIF (WCA ID from the Roadmap page)
async function checkRegistration() {
  let id = '';
  try { id = (JSON.parse(localStorage.getItem('cubelab.roadmap.v1') || '{}').wca || '').trim().toUpperCase(); } catch { /* none */ }
  id = id || S.wca || '';
  if (!id) return { err: 'No WCA ID saved (Roadmap page)' };
  const r = await fetch(COMP.wcif);
  if (!r.ok) return { err: `WCA site answered ${r.status}` };
  const d = await r.json();
  const p = (d.persons || []).find((x) => x.wcaId === id);
  if (!p || !p.registration) return { id, err: 'Not on the competitor list yet' };
  return { id, events: p.registration.eventIds || [], status: p.registration.status };
}

export function mountSetup(el, block, ctx) {
  let reg = null;
  function draw() {
    el.innerHTML = `<ul class="su-list">${SETUP_ITEMS.map((x) => `
      <li class="${S.setup[x.id] ? 'on' : ''}"><label><input type="checkbox" data-id="${x.id}" ${S.setup[x.id] ? 'checked' : ''}/>
        <span><b>${esc(x.text)}</b><small>${x.id === 'bldpage' ? esc(methodLine()) + '. If that\'s not you, fix it there: drills and memo checks use it.' : esc(x.sub)}</small>
        ${x.id === 'reg4' && reg ? `<small class="${reg.events?.includes('444bf') ? 'good' : 'warn'}">${reg.err ? esc(reg.err) : `${esc(reg.id)}: ${reg.events.includes('444bf') ? '4BLD is on your registration ✓' : `registered for ${esc(reg.events.join(', '))} (no 444bf)`} · ${esc(reg.status)}`}</small>` : ''}
        </span></label>
        <span class="su-links">${x.link ? `<a class="btn ghost sm" href="${x.link[0]}" ${x.link[0].startsWith('http') ? 'target="_blank" rel="noopener"' : ''}>${esc(x.link[1])}</a>` : ''}${x.link2 ? `<a class="btn ghost sm" href="${x.link2[0]}">${esc(x.link2[1])}</a>` : ''}${x.id === 'reg4' ? btn('reg', 'Check now', { cls: 'ghost sm' }) : ''}</span>
      </li>`).join('')}</ul>`;
    el.querySelectorAll('input[data-id]').forEach((c) => c.addEventListener('change', () => {
      S.setup[c.dataset.id] = c.checked; save(); draw(); ctx.refresh();
    }));
  }
  const off = onAct(el, {
    reg: async () => {
      reg = { err: 'Checking…' }; draw();
      try { reg = await checkRegistration(); } catch { reg = { err: 'Could not reach the WCA site' }; }
      if (reg.events?.includes('444bf') && !S.setup.reg4) { S.setup.reg4 = true; save(); ctx.refresh(); }
      draw();
    },
  });
  draw();
  return { key: () => false, destroy: off };
}

export function mountGate(el, block, ctx) {
  function draw() {
    const t = memoTest();
    const row = (m) => {
      const r = t[m];
      return `<tr class="${t.leader === m ? 'lead' : ''}"><th>${esc(MEMO_METHODS[m])}</th><td>${r.n}/${TEST_N}</td><td>${r.ok}</td>
        <td>${r.rate == null ? '—' : Math.round(r.rate * 100) + '%'}</td><td>${fmtMs(r.mean)}</td></tr>`;
    };
    el.innerHTML = `<table class="gt-table"><thead><tr><th></th><th>Attempts</th><th>Successes</th><th>Rate</th><th>Mean success</th></tr></thead>
      <tbody>${row('story')}${row('palace')}</tbody></table>
      <p class="hint">${t.done ? `Test complete. ${t.leader ? `<b>${esc(MEMO_METHODS[t.leader])}</b> wins on ${t.story.rate === t.palace.rate ? 'speed (same success rate)' : 'success rate'}.` : ''}`
        : `Not finished yet (${t.story.n}/${TEST_N} story, ${t.palace.n}/${TEST_N} palace). You can still lock now, but the rule was to decide with data.`}
        ${S.locked ? ` Locked: <b>${esc(MEMO_METHODS[S.locked])}</b>.` : ''}</p>
      <div class="btn-row">${['story', 'palace'].map((m) => btn('lock', `Lock ${MEMO_METHODS[m].toLowerCase()}`, { cls: (S.locked ? S.locked === m : t.leader === m) ? 'primary' : 'ghost', attrs: `data-m="${m}"` })).join('')}</div>`;
  }
  const off = onAct(el, { lock: (b) => { lockMemo(b.dataset.m); draw(); ctx.refresh(); } });
  draw();
  return { key: () => false, destroy: off };
}
