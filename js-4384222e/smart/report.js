// One recorded solve, explained: what cost time (each with a drill), every step with its waiting and
// turning, the reconstruction, and the replay. Click a step to watch just that one. Used in the solve
// window on the timer and on the Stats page.

import { analysisOf, turnsOf, gyroOf, scrambledState } from './recon.js';
import { mountReplay } from './replay.js';
import { stepTable } from './steptable.js';
import { studyOf, studyAll, summary, tips } from './study.js';
import { copyText } from '../state.js';
import { linkOf } from './share.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** the link that opens a case's drill on the Algs page */
export const drillLink = (id) => `algs.html#drill/${encodeURIComponent(id)}`;

// the shortest cross for the colour you used (the solver's table takes a moment the first time)
export async function shortestCross(solve, colour) { const { solveCrosses } = await import('./cross.js'); const r = solveCrosses(scrambledState(solve.scr), { max: 1 }).find((x) => x.colour === colour); return r && { n: r.n, alg: [r.hold, r.algs[0]].filter(Boolean).join(' ') }; }

/** what cost time in this solve, against your other recent solves (others, oldest first) */
export async function tipsOf(solve, others = [], max = 3) {
  const st = await studyOf(solve); if (!st) return null;
  const usual = summary((await studyAll(others.filter((x) => x.bt && x.pen !== 'dnf' && x.id !== solve.id).slice(-100))).filter((x) => x.method === st.method));
  const cross = /^(cfop|zz)$/.test(st.method) && st.cross !== null ? await shortestCross(solve, st.cross) : null;
  return { study: st, usual, list: tips(st, usual, st.method === 'cfop' ? cross : null).slice(0, max) };
}
export const tipHtml = (t) => `${esc(t.text)}${t.alg ? `: <code>${esc(t.alg)}</code>` : ''}${t.id ? ` <a href="${drillLink(t.id)}">Drill it</a>` : ''}`;

/**
 * → { destroy } ; opts.lead = HTML shown first, opts.blind = no step analysis, opts.others = your other solves, opts.event = its event (for the video and link),
 * opts.tips = false leaves out what cost time (a solve someone shared), opts.play = the replay first, playing at once
 */
export async function mountReport(el, solve, { lead = '', blind = false, others = [], event = '333', tips = true, play = false } = {}) {
  let replay = null, dead = false; const a = blind ? null : await analysisOf(solve), steps = a && a.steps.length ? a.steps : null;
  const watch = `<div class="sd-replay"></div><div class="btn-row"><button type="button" class="btn sm" data-replay>Watch it again</button><button type="button" class="btn ghost sm" data-video>Make a video</button><button type="button" class="btn ghost sm" data-link title="A link that replays this solve: the solve is in the link itself">Copy link</button>${a ? '<button type="button" class="btn ghost sm" data-copy>Copy reconstruction</button>' : ''}</div>`;
  // playing at once (a shared solve): the replay first, then the rest
  el.innerHTML = `${play ? watch : ''}${lead}${steps ? `<div class="sd-tips" hidden></div>${stepTable(a)}<pre class="sd-alg">${esc(a.alg)}</pre>` : ''}${play ? '' : watch}`;
  const rows = [...el.querySelectorAll('[data-step]')], turns = turnsOf(solve), ends = []; let e0 = 0; if (steps) for (const s of steps) { e0 = turns[s.to - 1]?.t ?? e0; ends.push(e0); }
  const onTime = (t) => { if (!steps) return; let i = ends.findIndex((x) => t <= x); if (i < 0) i = steps.length - 1; rows.forEach((r, k) => r.classList.toggle('now', k === i)); };
  const start = () => { if (!replay) { el.querySelector('[data-replay]')?.remove(); replay = mountReplay(el.querySelector('.sd-replay'), { state: scrambledState(solve.scr), turns, gyro: gyroOf(solve), onTime }); } return replay; };
  el.querySelector('[data-replay]').addEventListener('click', () => start().play());
  rows.forEach((r, i) => r.addEventListener('click', () => { start().play(i ? ends[i - 1] : 0, ends[i]); el.querySelector('.sd-replay').scrollIntoView({ block: 'nearest' }); }));
  el.querySelector('[data-copy]')?.addEventListener('click', () => copyText(`${solve.scr}\n\n${a.alg}`));
  el.querySelector('[data-video]').addEventListener('click', () => import('./video-ui.js').then((m) => m.openVideo({ solves: [solve], event })).catch((e) => console.error(e)));
  // made at the click, so the copy still counts as the click's (Safari refuses it after a wait)
  el.querySelector('[data-link]').addEventListener('click', () => { let l; try { l = linkOf(solve, event); } catch (e) { console.error(e); return; } copyText(l.text, l.gyro === 'none' ? 'Link copied (without the hand movement: too long for a link)' : 'Link copied'); });
  if (play) start().play();
  if (tips && steps && solve.pen !== 'dnf') tipsOf(solve, others, 4).then((t) => {
    const box = el.querySelector('.sd-tips'); if (dead || !box || !t) return; const f = Math.round(t.study.fluency * 100);
    box.innerHTML = `<p>You were turning for <b>${f}%</b> of this solve${t.usual ? ` (usually ${Math.round(t.usual.fluency * 100)}%)` : ''} and waiting for the rest. <b>${t.study.tps.toFixed(1)}</b> turns a second over the whole solve, ${t.study.turnTps.toFixed(1)} with the waiting left out.</p>${t.list.length ? `<h3>What cost time</h3><ul>${t.list.map((x) => `<li>${tipHtml(x)}</li>`).join('')}</ul>` : '<p>Nothing stands out: every step was about as quick as usual.</p>'}`; box.hidden = false;
  }).catch((e) => console.error(e));
  return { destroy() { dead = true; if (replay) replay.destroy(); replay = null; } };
}
