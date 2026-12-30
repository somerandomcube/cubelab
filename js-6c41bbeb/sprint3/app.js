// 3×3 Sprint: a daily session that's only about getting faster at 3×3. Your recorded solves say where
// the time goes; that picks today's focus, the sizes of the blocks and the algs. Starting a block opens it
// full screen (run.js, or the Algs drill), and the next one follows by itself.

import { FOCUS, LENGTHS, blocks, lower } from './plan.js';
import { S, save, day, dayKey, dayBefore, dayName, recorded, mainSession, coldAverages, count, stateOf, note, before } from './data.js';
import { METER, usualGroups, goalGroups } from './measure.js';
import { openRun } from './run.js';
import { studyAll, summary, caseStats, worthDrilling, goalSplits } from '../smart/study.js';
import { loadSet } from '../algs/data.js';
import { A, rec, statusOf } from '../algs/store.js';
import { picture, fronts } from '../algs/draw.js';
import { openDrill } from '../algs/drill.js';
import { lineChart } from '../stats/chart.js';
import { cubeBtn, cubeOn, openConnect, on as onCube } from '../sprint/cube.js';
import { onRound, roundHint, roundDots } from '../smart/round.js';
import { esc, btn, onAct } from '../sprint/ui.js';
import { store, avgMs, effMs, toast } from '../state.js';

const $ = (id) => document.getElementById(id), sec = (ms) => (ms === null || ms === undefined ? '–' : Number.isFinite(ms) ? (ms / 1000).toFixed(2) : 'DNF'), mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
// what the recorder in the head writes down, in case this page stays blank again (it did for the user on 23 Dec 2026, cause unknown)
const step = (n) => globalThis.startStep?.(n);
let K = dayKey(), num = null, few = 0, reading = '', open = null, stale = false; // num: what your recorded solves say, or null while there are too few

// ---------------------------------------------------------------- what your solves say
async function read() {
  const solves = recorded(); if (!solves.length) { num = null; few = 0; reading = ''; return; }
  const all = await studyAll(solves, (d, n) => { step(`solve ${d} of ${n} read`); reading = d < n ? `Reading solve ${d} of ${n}…` : ''; const e = $('busy'); if (e) e.textContent = reading; }), by = ['cfop', 'zz'].map((m) => all.filter((s) => s.method === m)).sort((a, b) => b.length - a.length)[0]; reading = '';
  few = by.length; if (by.length < 5) { num = null; return; }
  const u = summary(by), stats = caseStats(by), sets = {}; for (const id of ['oll', 'pll', 'f2l']) { const set = await loadSet(id), w = worthDrilling(stats, set, by.length); sets[id] = { set, usual: w.usual, list: w.list, save: w.list.reduce((a, x) => a + x.save, 0) }; }
  num = { solves, list: by, u, sets, usual: usualGroups(u), worth: { look: u.pillars.wait.save, moves: u.pillars.moves.save, speed: u.pillars.tps.save, cases: sets.oll.save + sets.pll.save } }; target();
}
const firstGoal = () => { let g = 0; try { g = Number(JSON.parse(localStorage.getItem('cubelab.stats.v1') || '{}').goal) || 0; } catch { /* none set there */ } const step = num.u.total > 15000 ? 1000 : 500; return g && g < num.u.total ? g : Math.max(1000, Math.floor((num.u.total * 0.94) / step) * step); };
function target() { if (!num) return; if (!S.goal) S.goal = firstGoal(); num.split = goalSplits(num.list, S.goal); num.goal = S.goal < num.split.now ? goalGroups(num.split) : null; }
const bestFocus = () => (num ? Object.entries(num.worth).sort((a, b) => b[1] - a[1])[0][0] : null);

// ---------------------------------------------------------------- today
const focusToday = () => { const d = day(K); if (!d.focus && num) { d.focus = bestFocus(); save(); } return d.focus || null; };
const today = () => blocks(focusToday(), day(K).len || S.len);
/** the cases for today's algs block, worked out once a day: [{ set, ids, n, got }] */
async function algParts(n) {
  const d = day(K), want = n - (d.algs || []).reduce((a, p) => a + p.n, 0); if (d.algs && want <= 0) return d.algs;
  const pick = []; for (const id of ['oll', 'pll', 'f2l']) {
    const set = num ? num.sets[id].set : await loadSet(id), slow = num ? num.sets[id].list.slice(0, 5).map((x) => x.c.id) : [], now = Date.now();
    const due = set.cases.filter((c) => { const r = rec(c.id); return r && r.due && r.due <= now && statusOf(c.id) !== 'new' && !slow.includes(c.id); }).sort((a, b) => rec(a.id).due - rec(b.id).due).slice(0, 3).map((c) => c.id);
    let ids = [...slow, ...due]; if (!ids.length && id !== 'f2l') ids = set.cases.filter((c) => statusOf(c.id) !== 'known').sort((a, b) => b.odds - a.odds).slice(0, 5).map((c) => c.id);
    if (ids.length) pick.push({ set: id, ids, save: num ? num.sets[id].save : 1 });
  }
  pick.sort((a, b) => b.save - a.save); const two = pick.slice(0, 2), first = two.length > 1 ? Math.round(want * 0.6) : want; if (!two.length) return d.algs || [];
  d.algs = [...(d.algs || []), ...two.map((p, i) => ({ set: p.set, ids: p.ids, n: i ? want - first : first, got: 0 }))].filter((p) => p.n > 0); save(); return d.algs;
}

// ---------------------------------------------------------------- running the blocks
const nextOpen = (after = null) => { const l = today(), i = after ? l.findIndex((b) => b.id === after) : -1; return [...l.slice(i + 1), ...l.slice(0, Math.max(0, i))].find((b) => /open|part/.test(stateOf(K, b))) || null; };
const steps = (id) => today().map((b) => ({ title: b.title, state: stateOf(K, b).replace('part', 'open'), on: b.id === id }));
async function start(id) {
  const b = today().find((x) => x.id === id); if (!b) return; delete day(K).skip[id]; open = id; const home = () => { open = null; if (stale) { stale = false; read().then(paint); } paint(); }, go = () => { const n = nextOpen(id); if (n) start(n.id); else home(); };
  if (b.kind === 'algs') { algs(b, await algParts(b.n), home, go); return; }
  openRun({ block: b, k: K, focus: b.kind === 'solves' ? focusToday() : null, num, steps: () => steps(id), next: () => nextOpen(id), onNext: go, onClose: home });
}
const right = (s) => s.filter((x) => x.ok).length;
async function algs(b, parts, home, go) {
  const p = parts.find((x) => x.got < x.n); if (!p) { if (!parts.length) toast('Nothing to drill yet'); else if (count(K, b.id) >= b.n && parts.length) { const l = parts[0], set = await loadSet(l.set); openDrill({ set, cases: l.ids.map((i) => set.byId.get(i)).filter(Boolean), back: 'Today', onClose: (s) => { l.got += right(s); save(); home(); } }); return; } home(); return; }
  const set = await loadSet(p.set), cases = p.ids.map((i) => set.byId.get(i)).filter(Boolean);
  openDrill({ set, cases, goal: p.n - p.got, back: 'Today', onClose: (s, met) => {
    p.got += right(s); save(); if (!met) { home(); return; } const more = parts.find((x) => x.got < x.n); if (more) { algs(b, parts, home, go); return; }
    const n = nextOpen(b.id); toast(n ? `Algs done. Next: ${n.title}` : 'That’s today’s session done'); go();
  } });
}

// ---------------------------------------------------------------- the page
function hero() {
  const list = today(), done = list.filter((b) => /done|skipped/.test(stateOf(K, b))).length, cold = new Map(coldAverages().map((c) => [c.k, c.ao5])), days = Array.from({ length: 14 }, (_, i) => dayBefore(K, 13 - i));
  const cell = (k) => { const s = (S.days[k] || {}).summary, c = k === K ? (done === list.length ? 'done today' : 'today') : !s || !s.any ? 'none' : s.done >= s.total ? 'done' : 'part', [w, n] = [dayName(k).slice(0, 1), Number(k.slice(8))]; return `<div class="ds-day ${c}" title="${esc(dayName(k))}${cold.get(k) ? ` · cold average ${sec(cold.get(k))}` : ''}"><span class="ds-wd">${w}</span><span class="ds-n">${n}</span></div>`; };
  $('hero').innerHTML = `<div class="hero-top"><div><h1>3×3 Sprint</h1><p class="dim">${num ? `Your recorded solves average <b>${sec(num.u.total)}</b>. The goal is <b>${sec(S.goal)}</b>.` : 'A session a day, made out of your own solves.'}</p></div><div class="hero-count"><b>${done}/${list.length}</b><span>today</span></div></div><div class="ds-strip s3-strip">${days.map(cell).join('')}</div>`;
}
function session() {
  const f = focusToday(), list = today(), nx = nextOpen(), any = list.some((b) => count(K, b.id)), len = day(K).len || S.len;
  $('session').innerHTML = `<div class="sess-head"><div><div class="lbl">Today</div><h2>${f ? `Focus: ${lower(f)}` : 'Today’s session'}</h2><p class="dim">${f ? esc(FOCUS[f].say) : num ? '' : few ? `${few} of your solves could be read so far. From 5 on, the session is built around what costs you the most time.` : 'Do a few solves with your smart cube and the session gets built around what costs you the most time.'}</p></div>
      <div class="seg-ctl s3-len" role="group" aria-label="How long">${Object.entries(LENGTHS).map(([id, l]) => `<button type="button" class="${id === len ? 'on' : ''}" aria-pressed="${id === len}" data-act="len" data-v="${id}">${l}</button>`).join('')}</div></div>
    <div class="s3-go">${nx ? btn('start', `${any ? 'Carry on' : 'Start'}: ${esc(nx.title)}`, { cls: 'primary xl', attrs: `data-id="${nx.id}"` }) + (cubeOn() ? roundHint() : '') : `<p class="s3-fin">Done for today.${endLine()}</p>`}</div>
    <div class="s3-blocks">${list.map((b) => { const s = stateOf(K, b), c = count(K, b.id); return `<div class="s3-block ${s}${nx && nx.id === b.id ? ' next' : ''}"><span class="s3-tick">${s === 'done' ? '✓' : s === 'skipped' ? '–' : ''}</span><div><b>${esc(b.title)}</b><p>${esc(b.what)}</p><small>${c ? `${c} of ${b.n} ${b.unit}` : `${b.n} ${b.unit}`} · about ${b.min} min</small></div><div class="s3-do">${nx && nx.id === b.id ? '' : btn('start', s === 'done' ? 'More' : s === 'part' ? 'Carry on' : 'Start', { cls: 'sm ghost', attrs: `data-id="${b.id}"` })}${/open|part/.test(s) ? btn('skip', 'Skip', { cls: 'sm ghost', attrs: `data-id="${b.id}"` }) : ''}</div></div>`; }).join('')}</div>`;
}
// what the day brought, once it's over
function endLine() {
  const out = [], cold = coldAverages().find((c) => c.k === K), d = day(K); if (cold && cold.ao5) out.push(`cold average ${sec(cold.ao5)}`);
  const x = d.cross.filter((c) => c.n !== null && c.best !== null && !c.again); if (x.length) out.push(`crosses ${mean(x.map((c) => c.n - c.best)).toFixed(1)} turns over the shortest`); if (d.flow.length) out.push(`${mean(d.flow.map((c) => c.n)).toFixed(1)} stops in an F2L`);
  return out.length ? ` ${out.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : '';
}
function worth() {
  const f = focusToday(), box = $('worth'); if (!num) { box.innerHTML = `<div class="card-title">What would help most</div><p class="hint" id="busy">${esc(reading) || 'This comes from solves recorded with your smart cube. Five are enough to start.'}</p>`; return; }
  const list = Object.entries(num.worth).sort((a, b) => b[1] - a[1]), top = Math.max(1, list[0][1]), u = num.u;
  box.innerHTML = `<div class="card-title">What would help most</div><div class="s3-worth" role="radiogroup" aria-label="Today’s focus">${list.map(([id, v]) => `<button type="button" role="radio" aria-checked="${id === f}" class="${id === f ? 'on' : ''}" data-act="focus" data-v="${id}"><span><b>${FOCUS[id].name}</b><i>−${sec(v)} s</i></span><u><em style="width:${(100 * v) / top}%"></em></u><small>${id === 'look' ? `You wait ${sec(u.wait)} s of a solve` : id === 'moves' ? `${u.moves.toFixed(0)} turns in a solve` : id === 'speed' ? `${u.tps.toFixed(1)} turns a second, waiting left out` : `OLL usually ${sec(num.sets.oll.usual)} s, PLL ${sec(num.sets.pll.usual)} s`}</small></button>`).join('')}</div>
    <p class="hint">What an average solve would gain if that one thing were always as good as in your best quarter of solves (for cases: if the slow ones took as long as your usual one). Click one to make it today’s focus.</p>`;
}
function now() {
  const s = store.sessions[mainSession()], e = s.solves.map(effMs), ao = (n) => { const v = avgMs(e, n); return v === null ? '–' : sec(v); }, over = before('9999', 'cross', (x) => (x.n === null || x.best === null || x.again ? null : x.n - x.best)), st = before('9999', 'flow', (x) => x.n);
  $('now').innerHTML = `<div class="card-title s3-title">Where you are ${cubeBtn()}</div><div class="nums"><div><b>${ao(5)}</b><span>ao5</span></div><div><b>${ao(12)}</b><span>ao12</span></div><div><b>${ao(100)}</b><span>ao100</span></div><div><b>${e.length}</b><span>solves in “${esc(s.name)}”</span></div>${over !== null ? `<div><b>+${over.toFixed(1)}</b><span>turns over the shortest cross</span></div>` : ''}${st !== null ? `<div><b>${st.toFixed(1)}</b><span>stops in a slow F2L</span></div>` : ''}</div>`;
}
function goal() {
  const box = $('goal'); box.hidden = !num; if (!num) return; const g = num.split, rows = num.u.rows.map((r) => ({ r, w: g.parts.find((p) => p.key === r.key && p.what === 'recog'), t: g.parts.find((p) => p.key === r.key && p.what === 'exec') })), faster = S.goal < g.now, hot = new Set(g.parts.filter((p) => p.gap > 20).sort((a, b) => b.gap - a.gap).slice(0, 3).map((p) => p.key + p.what));
  const cell = (p) => `<td class="${hot.has(p.key + p.what) ? 'hot' : ''}">${sec(p.now)} <i>→</i> <b>${sec(p.want)}</b></td>`;
  box.innerHTML = `<div class="card-title">Goal</div><label class="st-g">I want to average <input class="text-input" id="goalIn" inputmode="decimal" value="${sec(S.goal)}" aria-label="Goal time in seconds" /> seconds</label>${!faster ? `<p class="hint">You already average ${sec(g.now)}. Pick a faster one.</p>` : `<div class="st-goal"><table class="st-table goal"><thead><tr><th></th><th>waiting</th><th>turning</th></tr></thead><tbody>${rows.map(({ r, w, t }) => `<tr><th>${r.name}</th>${cell(w)}${cell(t)}</tr>`).join('')}</tbody></table></div><p class="hint">${g.scaled < 1 ? 'That’s out of reach for now: even your quickest tenth of every step adds up to more. Go for something nearer first.' : `You already reach each of these in about ${Math.max(1, Math.round(g.share * 10))} of 10 solves. Coloured: the biggest gaps.`}</p>`}`;
  $('goalIn').addEventListener('change', (e) => { const v = Number(e.target.value.replace(',', '.')) * 1000; if (v >= 1000 && v < 600000) { S.goal = Math.round(v); save(); target(); paint(); } else e.target.value = sec(S.goal); });
}
function cases() {
  const box = $('cases'), list = num ? ['oll', 'pll', 'f2l'].flatMap((id) => num.sets[id].list.slice(0, 5).map((x) => ({ ...x, set: num.sets[id].set, usual: num.sets[id].usual }))).sort((a, b) => b.save - a.save).slice(0, 6) : []; box.hidden = !list.length; if (!list.length) return;
  box.innerHTML = `<div class="card-title">Your costliest cases</div><div class="s3-cases">${list.map((x) => `<a href="algs.html#case/${encodeURIComponent(x.c.id)}" title="See the case and do it on your cube">${picture(x.set, x.c.state, { ori: fronts(A.cross)[0] })}<b>${esc(x.c.name)}</b><span>${sec(x.s.time)} s</span><small>usual ${x.set.name} ${sec(x.usual)}</small></a>`).join('')}</div>`;
}
function chart() {
  const all = coldAverages().filter((c) => c.ao5), box = $('cold'); box.innerHTML = `<div class="card-title">Cold average, day by day</div>${all.length < 2 ? `<p class="hint">${all.length ? `${sec(all[0].ao5)} on ${dayName(all[0].k)}. ` : ''}This fills up with the first five solves of every day. They’re the fairest comparison: the same five, before you’re warm.</p>` : '<div></div>'}`;
  if (all.length >= 2) lineChart(box.lastElementChild, { series: [{ name: 'Cold average', values: all.map((c) => c.ao5 / 1000), color: 'var(--accent)' }], xName: (i) => dayName(all[i].k), xTick: (i) => dayName(all[i].k), fmt: (v) => `${v.toFixed(2)} s`, tickFmt: (v) => v.toFixed(1), height: 170, label: 'Cold average by day', trim: false });
}
function paint() { if (open) return; note(K, today()); for (const [n, f] of [['top', hero], ['session', session], ['what helps', worth], ['averages', now], ['goal', goal], ['cases', cases], ['chart', chart]]) { step(n); f(); } }

// ---------------------------------------------------------------- buttons, days, other tabs
onAct(document.querySelector('main'), {
  start: (b) => start(b.dataset.id), skip: (b) => { day(K).skip[b.dataset.id] = 1; save(); paint(); }, cube: (b) => { b.blur(); openConnect(); },
  focus: (b) => { day(K).focus = b.dataset.v; save(); paint(); }, len: (b) => { S.len = day(K).len = b.dataset.v; save(); paint(); },
});
for (const e of ['status', 'battery']) onCube(e, () => { if (!open) { now(); session(); } });
onRound(() => start(nextOpen().id), { when: () => !open && !!nextOpen(), step: (n) => roundDots($('session'), n) });
document.addEventListener('solves-changed', () => { if (open) stale = true; else paint(); });
document.addEventListener('sync-may', (e) => { if (open) e.preventDefault(); });
setInterval(() => { if (!open && dayKey() !== K) { K = dayKey(); read().then(paint); paint(); } }, 30000);
// on screen first, then the reading: nothing in it may keep the page blank
paint(); step('first look'); new Promise((r) => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 500); }).then(read).then(paint).catch((e) => { console.error(e); reading = ''; paint(); });
