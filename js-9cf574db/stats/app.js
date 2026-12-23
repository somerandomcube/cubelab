// The Stats page. Insights: where the time in a solve goes, the splits a goal time needs, what to
// practise. Cases: every OLL, PLL, pair … you've had in real solves. History: all your times.
// Insights and cases need solves recorded from a Bluetooth cube; history works for every event.

import { store, EVENTS, eventById, effMs, fmtClock, fmtSolve, toast } from '../state.js';
import { loadSet } from '../algs/data.js';
import { mainAlg, statusOf } from '../algs/store.js';
import { picture, fronts } from '../algs/draw.js';
import { studyAll, summary, goalSplits, caseStats, worthDrilling, PAUSE } from '../smart/study.js';
import { mountReport, drillLink, shortestCross } from '../smart/report.js';
import { lineChart } from './chart.js';

const $ = (id) => document.getElementById(id), esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sec = (ms, d = 2) => (ms === null || ms === undefined ? '–' : (ms / 1000).toFixed(d)), clock = (ms) => (ms < 60000 ? sec(ms) : fmtClock(ms));
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const KEY = 'cubelab.stats.v1', O = { tab: 'insights', last: '100', session: '', method: '', goal: 0, set: 'oll', sort: 'save', event: '', range: 'all', avg: '12', by: 'solve', found: 100 };
try { Object.assign(O, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* fine */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(O)); } catch { /* storage off */ } };
const TABS = [['insights', 'Insights'], ['cases', 'Cases'], ['history', 'History']], METHODS = { cfop: 'CFOP', roux: 'Roux', zz: 'ZZ' };
let run = 0, report = null, seenCases = null;

// ---------------------------------------------------------------- which solves
const sessions = (want) => store.order.map((id) => ({ id, ...store.sessions[id] })).filter(want);
const cubeSessions = () => sessions((s) => /^333(oh)?$/.test(s.event) && (!s.sub || s.sub === 'daily') && s.solves.some((x) => x.bt));
function recorded() {
  const list = cubeSessions(), one = list.find((s) => s.id === O.session), two = list.filter((s) => s.event === '333');
  const from = one ? [one] : two.length ? two : list;
  const all = from.flatMap((s) => s.solves).filter((x) => x.bt && x.pen !== 'dnf' && x.ms > 0).sort((a, b) => a.ts - b.ts);
  return O.last === 'all' ? all : all.slice(-Number(O.last));
}
const opt = (v, l, on) => `<option value="${esc(v)}"${String(v) === String(on) ? ' selected' : ''}>${esc(l)}</option>`;
const seg = (name, list, on) => `<div class="st-seg" role="group">${list.map(([v, l]) => `<button type="button" aria-pressed="${v === on}" data-${name}="${v}">${l}</button>`).join('')}</div>`;
function tabs() { $('tabs').innerHTML = TABS.map(([id, l]) => `<button type="button" role="tab" aria-selected="${O.tab === id}" class="${O.tab === id ? 'on' : ''}" data-tab="${id}">${l}</button>`).join(''); }
function cubeFilters(methods = []) {
  const ses = cubeSessions();
  $('filters').innerHTML = `${ses.length > 1 ? `<select class="select sm" data-o="session" aria-label="Session">${opt('', 'All 3×3 sessions', O.session)}${ses.map((s) => opt(s.id, s.name, O.session)).join('')}</select>` : ''}
    <select class="select sm" data-o="last" aria-label="How many solves">${[['50', 'Last 50 solves'], ['100', 'Last 100 solves'], ['300', 'Last 300 solves'], ['1000', 'Last 1000 solves'], ['all', 'All solves']].map(([v, l]) => opt(v, l, O.last)).join('')}</select>
    ${methods.length > 1 ? seg('method', methods.map(([m, n]) => [m, `${METHODS[m]} ${n}`]), O.method) : ''}<span class="st-busy" id="busy"></span>`;
}
const NONE = `<div class="st-none"><h2>No recorded solves yet</h2><p>These numbers come from a Bluetooth cube: it knows every turn and when you made it. Connect yours on the timer, do a few 3×3 solves, and this page fills itself in.</p><div class="btn-row"><a class="btn primary" href="index.html">Open the timer</a><button type="button" class="btn" data-tab="history">See all your times</button></div></div>`;
/** the studied solves of the method you use most (or picked); null = none recorded, undefined = overtaken by a newer view */
async function studied(id) {
  const list = recorded(); if (!list.length) { $('filters').innerHTML = ''; return null; }
  cubeFilters();
  const all = await studyAll(list, (d, n) => { if (id === run && $('busy')) $('busy').textContent = d < n ? `Reading solve ${d} of ${n}…` : ''; }); if (id !== run) return undefined;
  const count = {}; for (const s of all) count[s.method] = (count[s.method] || 0) + 1;
  const ms = Object.entries(count).filter(([, n]) => n >= Math.max(3, all.length * 0.04)).sort((a, b) => b[1] - a[1]);
  const m = ms.some(([x]) => x === O.method) ? O.method : (ms[0] || Object.entries(count)[0] || [])[0];
  if (ms.length > 1) { O.method = m; cubeFilters(ms); }
  return { all, list: all.filter((s) => s.method === m), method: m, left: list.length - all.length };
}

// ---------------------------------------------------------------- insights
const PILLARS = { wait: ['Looking ahead', 'of a solve is spent turning'], tps: ['Turning speed', 'turns a second over the whole solve'], moves: ['Moves', 'turns in a solve'] };
const HEAD = { wait: (u) => `Waiting costs you the most: ${sec(u.wait, 1)} s of a ${sec(u.total, 1)} s solve`, tps: () => 'Turning faster would help you the most', moves: () => 'Fewer turns would help you the most' };
async function insights(id) {
  const d = await studied(id); if (d === undefined) return; if (!d) { $('view').innerHTML = NONE; return; }
  if (d.list.length < 5) {
    $('view').innerHTML = `<div class="st-none"><h2>${d.list.length} solve${d.list.length === 1 ? '' : 's'} read so far</h2><p>Insights start after 5 finished solves with your Bluetooth cube${d.left ? `. ${d.left} couldn’t be read as CFOP, Roux or ZZ` : ''}.</p></div>`; return;
  }
  const u = summary(d.list), P = u.pillars, top = Object.entries(P).sort((a, b) => b[1].save - a[1].save)[0][0];
  const val = { wait: `${Math.round(u.fluency * 100)}%`, tps: u.whole.toFixed(1), moves: u.moves.toFixed(0) };
  const best = 'In your best quarter of solves: ', good = { wait: `${best}waiting ${sec(P.wait.good, 1)} s instead of ${sec(P.wait.now, 1)}. Doing that`, tps: `With the waiting left out it’s ${u.tps.toFixed(1)}, and ${P.tps.good.toFixed(1)} in your best quarter of solves. Turning that fast`, moves: `${best}${P.moves.good.toFixed(0)} turns. Doing that` };
  $('view').innerHTML = `<section class="st-top"><h1>${HEAD[top](u)}</h1><p>${METHODS[d.method]} · average ${sec(u.total)} over ${u.n} recorded solves</p></section>
    <section class="st-tiles">${['wait', 'tps', 'moves'].map((k) => `<div class="${k === top ? 'top' : ''}"><h3>${PILLARS[k][0]}</h3><b>${val[k]}</b><span>${PILLARS[k][1]}</span><p>${good[k]} every time saves <strong>${sec(P[k].save)} s</strong>.</p></div>`).join('')}</section>
    <section><h2>Where the time goes</h2><div class="st-key"><span><i class="w"></i>waiting before the step</span><span><i class="t"></i>turning</span></div><div class="st-rows">${stepRows(u)}</div></section>
    <section id="goal"></section>
    <section id="next"><h2>Practise next</h2><p class="hint">Working it out…</p></section>
    <section><h2>Over time</h2><div class="st-charts" id="charts"></div></section>
    <p class="st-foot">Waiting is any gap of more than ${sec(PAUSE)} s between two turns, minus the time one turn takes you. A step’s waiting here is the pause before its first turn. Everything is compared with your own solves, not with other people.${d.left ? ` ${d.left} of ${d.left + d.all.length} solves couldn’t be read and are left out.` : ''}</p>`;
  goal(d.list, u); trends(d.list); await next(d, id);
}
function stepRows(u) {
  const top = Math.max(...u.rows.map((r) => r.time));
  return `<table class="st-table steps"><thead><tr><th></th><th></th><th>time</th><th>wait</th><th>turn</th><th>turns</th><th>tps</th></tr></thead><tbody>${u.rows.map((r) => `<tr><th>${r.name}</th><td class="bar" title="${r.name}: ${sec(r.recog)} s waiting, ${sec(r.exec)} s turning"><i class="w" style="width:${(98 * r.recog) / top}%"></i><i class="t" style="width:${(98 * r.exec) / top}%"></i></td><td><b>${sec(r.time)}</b></td><td>${sec(r.recog)}</td><td>${sec(r.exec)}</td><td>${r.n.toFixed(1)}</td><td>${r.tps.toFixed(1)}</td></tr>`).join('')}</tbody></table>`;
}
const stepName = (n) => (/^[A-Z]{2}/.test(n) ? n : n.toLowerCase());
function goal(list, u) {
  const el = $('goal'), step = u.total > 15000 ? 1000 : 500, start = O.goal || Math.max(1000, Math.floor((u.total * 0.94) / step) * step);
  const draw = (g) => {
    const s = goalSplits(list, g), rows = u.rows.map((r) => ({ ...r, w: s.parts.find((p) => p.key === r.key && p.what === 'recog'), t: s.parts.find((p) => p.key === r.key && p.what === 'exec') }));
    const gaps = s.parts.filter((p) => p.gap > 20).sort((a, b) => b.gap - a.gap).slice(0, 3), hot = new Set(gaps.map((p) => p.key + p.what)), faster = g < s.now;
    const cell = (p) => `<td class="${faster && hot.has(p.key + p.what) ? 'hot' : ''}">${sec(p.now)} <i>→</i> <b>${sec(p.want)}</b></td>`;
    const say = !faster ? `Your average is already ${sec(s.now)}. Pick a faster goal.`
      : s.scaled < 1 ? `That’s out of reach for now: even your quickest tenth of every step adds up to ${sec(g / s.scaled)}. The targets below are those, shrunk to fit.`
        : `You already reach each of these targets in about ${Math.max(1, Math.round(s.share * 10))} of 10 solves. The goal is to hit them all in the same solve.`;
    el.querySelector('.st-goal').innerHTML = `<p>${say}</p>${gaps.length && faster ? `<p>Biggest gaps: ${gaps.map((p) => `<b>${p.what === 'recog' ? 'waiting before' : 'turning'} ${stepName(p.name)}</b> (−${sec(p.gap)} s)`).join(', ')}.</p>` : ''}${faster ? `<table class="st-table goal"><thead><tr><th></th><th>waiting, now → goal</th><th>turning, now → goal</th><th>whole step</th></tr></thead><tbody>${rows.map((r) => `<tr><th>${r.name}</th>${cell(r.w)}${cell(r.t)}<td>${sec(r.w.want + r.t.want)}</td></tr>`).join('')}</tbody></table>` : ''}`;
  };
  el.innerHTML = `<h2>Goal time</h2><label class="st-g">I want to average <input class="text-input" id="goalIn" inputmode="decimal" value="${sec(start)}" aria-label="Goal time in seconds" /> seconds</label><div class="st-goal"></div>`; draw(start);
  $('goalIn').addEventListener('input', (e) => { const v = Number(e.target.value.replace(',', '.')) * 1000; if (v >= 1000 && v < 600000) { O.goal = v; save(); draw(v); } });
}
async function next(d, id) {
  const stats = caseStats(d.list), out = [];
  for (const k of d.method === 'roux' ? ['coll'] : ['oll', 'pll', 'f2l', 'zbll']) {
    const set = await loadSet(k), w = worthDrilling(stats, set, d.list.length);
    out.push(...w.list.filter((x) => x.save > 0).map((x) => ({ ...x, set, usual: w.usual })));
  }
  let cross = null;
  if (d.method === 'cfop') {
    const by = new Map(recorded().map((x) => [x.id, x])), got = [];
    for (const s of d.list.filter((y) => /^cross/.test(y.steps[0].label)).slice(-60)) { const c = await shortestCross(by.get(s.id), s.cross); if (id !== run) return; if (c) got.push({ did: s.steps[0].n, best: c.n }); }
    if (got.length >= 5) cross = { did: mean(got.map((x) => x.did)), best: mean(got.map((x) => x.best)) };
  }
  if (id !== run) return;
  const list = out.sort((a, b) => b.save - a.save).slice(0, 6), same = list.length ? list.filter((x) => x.set.id === list[0].set.id) : [];
  $('next').innerHTML = `<h2>Practise next</h2>${list.length ? `<p class="st-sub">The cases that cost you the most over many solves: how often they come up times how much slower than your usual they are.</p><div class="st-next">${list.map((x) => `<div><a class="pic" href="#case" data-case="${esc(x.c.id)}" aria-label="${esc(x.c.name)}">${picture(x.set, x.c.state, { ori: fronts('W')[0] })}</a><div><b>${esc(x.c.name)}</b><span>${sec(x.s.time)} s, usual ${x.set.name} ${sec(x.usual)}</span><small>seen ${x.s.n === 1 ? 'once' : `${x.s.n} times`}</small></div><a class="btn sm" href="${drillLink(x.c.id)}">Drill</a></div>`).join('')}</div>${same.length > 1 ? `<a class="btn primary" href="algs.html#drill/${same.map((x) => encodeURIComponent(x.c.id)).join(',')}">Drill the ${same.length} ${same[0].set.name} cases together</a>` : ''}` : '<p class="hint">No case stands out yet. This fills in as you meet cases more than once.</p>'}
    ${cross ? `<p class="st-cross">Your cross takes <b>${cross.did.toFixed(1)}</b> turns on average. The shortest for the same scrambles is <b>${cross.best.toFixed(1)}</b>.${cross.did - cross.best >= 1.5 ? ' After a solve, the cross solver on the <a href="index.html">timer</a> shows the one you missed.' : ''}</p>` : ''}`;
}
function trends(list) {
  if (list.length < 10) { $('charts').innerHTML = '<p class="hint">The charts start after 10 solves.</p>'; return; }
  const N = Math.min(25, Math.max(5, Math.floor(list.length / 4))), roll = (f) => list.map((_, i) => (i + 1 < N ? null : mean(list.slice(i + 1 - N, i + 1).map(f)))).slice(N - 1);
  const when = (i) => `${new Date(list[i].ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, solve ${i + 1}`;
  const C = [['Time', (s) => s.total / 1000, (v) => `${v.toFixed(2)} s`, (v) => v.toFixed(1)], ['Waiting', (s) => s.wait / 1000, (v) => `${v.toFixed(2)} s`, (v) => v.toFixed(1)], ['Turns a second', (s) => s.tps, (v) => v.toFixed(1), (v) => v.toFixed(1)], ['Turns', (s) => s.stm, (v) => v.toFixed(1), (v) => v.toFixed(0)]];
  $('charts').innerHTML = C.map(([n]) => `<div><h3>${n}</h3><div></div></div>`).join('') + `<p class="hint">Each point is the mean of ${N} solves.</p>`;
  [...$('charts').querySelectorAll('h3 + div')].forEach((el, k) => lineChart(el, { series: [{ name: C[k][0], values: roll(C[k][1]), color: 'var(--accent)' }], xName: (i) => when(i + N - 1), fmt: C[k][2], tickFmt: C[k][3], height: 150, label: C[k][0], trim: false }));
}

// ---------------------------------------------------------------- cases
const CSETS = ['oll', 'pll', 'f2l', 'coll', 'zbll'];
const SORTS = [['save', 'what it costs you'], ['slow', 'slowest'], ['recog', 'slowest to recognise'], ['seen', 'seen most'], ['name', 'number']];
async function cases(id) {
  const d = await studied(id); if (d === undefined) return; if (!d) { $('view').innerHTML = NONE; return; }
  const stats = caseStats(d.all), sets = await Promise.all(CSETS.map(loadSet)); if (id !== run) return;
  const set = sets.find((s) => s.id === O.set) || sets[0], w = worthDrilling(stats, set, d.all.length), worth = new Map(w.list.map((x) => [x.c.id, x.save])), met = (k) => [...stats.keys()].filter((x) => x.startsWith(`${k}/`)).length;
  const got = set.cases.map((c, i) => ({ c, i, s: stats.get(c.id), save: worth.get(c.id) || 0 })).filter((x) => x.s);
  const by = { save: (a, b) => b.save - a.save || b.s.time - a.s.time, slow: (a, b) => b.s.time - a.s.time, recog: (a, b) => b.s.recog - a.s.recog, seen: (a, b) => b.s.n - a.s.n, name: (a, b) => a.i - b.i }; got.sort(by[O.sort] || by.save);
  const top = Math.max(1, ...got.map((x) => x.s.time)), missing = set.cases.length - got.length;
  $('view').innerHTML = `<div class="st-sets">${sets.map((s) => `<button type="button" class="${s.id === set.id ? 'on' : ''}" aria-pressed="${s.id === set.id}" data-set="${s.id}"><b>${s.name}</b><span>${met(s.id)} of ${s.cases.length} met</span></button>`).join('')}</div>
    ${got.length ? `<div class="st-cbar"><p>${w.usual ? `Your usual ${set.name} takes <b>${sec(w.usual)} s</b>.` : ''}</p><label>Sort by <select class="select sm" data-o="sort">${SORTS.map(([v, l]) => opt(v, l, O.sort)).join('')}</select></label></div>
    <div class="st-key"><span><i class="w"></i>waiting</span><span><i class="t"></i>turning</span></div>
    <div class="al-cards st-cases">${got.map(({ c, s }) => `<button type="button" class="al-card ${statusOf(c.id)}" data-case="${esc(c.id)}">${picture(set, c.state, { ori: fronts('W')[0] })}<span class="al-name"><b>${esc(set.id === 'pll' ? c.short || c.name : c.name)}</b><i>×${s.n}</i></span><span class="bar" title="${sec(s.recog)} s waiting, ${sec(s.exec)} s turning"><i class="w" style="width:${(98 * s.recog) / top}%"></i><i class="t" style="width:${(98 * s.exec) / top}%"></i></span><span class="al-a">${sec(s.time)} s · ${s.turns.toFixed(0)} turns</span></button>`).join('')}</div>
    ${missing ? `<p class="hint">${missing} ${set.name} case${missing === 1 ? '' : 's'} didn’t come up in these solves.</p>` : ''}` : `<p class="hint">No ${set.name} cases in these solves.</p>`}`;
  seenCases = stats;
}
async function openCase(id) {
  const set = await loadSet(id.split('/')[0]), c = set.byId.get(id); seenCases ||= caseStats(await studyAll(recorded()));
  const s = seenCases.get(id), d = $('stDialog'); if (!c || !s) return;
  const main = mainAlg(c), fast = [...s.algs].filter((a) => a.n >= 3).sort((a, b) => a.exec - b.exec)[0]; if (report) { report.destroy(); report = null; }
  d.innerHTML = `<div class="sd-head"><h2>${esc(c.name)}</h2><button type="button" class="icon-btn" data-x aria-label="Close">✕</button></div>
    <div class="al-top"><div class="al-big">${picture(set, c.state, { ori: fronts('W')[0] })}</div><div class="al-facts"><div class="al-nums"><div><b>${sec(s.time)}</b><span>average</span></div><div><b>${sec(s.recog)}</b><span>waiting</span></div><div><b>${sec(s.exec)}</b><span>turning</span></div><div><b>${s.n}</b><span>${s.n === 1 ? 'solve' : 'solves'}</span></div></div>
      <div class="btn-row"><a class="btn primary" href="${drillLink(id)}">Drill this case</a><a class="btn" href="algs.html#case/${encodeURIComponent(id)}">All its algs</a></div></div></div>
    <h3>${s.algs.length === 1 ? 'The alg you use' : 'The algs you use'}</h3><table class="st-table algs"><tbody>${s.algs.slice(0, 8).map((a) => `<tr><td><code>${esc(a.alg || a.moves)}</code>${a.alg ? '' : '<small>not on the list</small>'}</td><td>×${a.n}</td><td>${a.turns.toFixed(0)} turns</td><td><b>${sec(a.exec)}</b>${fast === a && s.algs.length > 1 ? ' <small>fastest</small>' : ''}</td></tr>`).join('')}</tbody></table>
    ${main && !s.algs.some((a) => a.alg === main.alg) ? `<p class="hint">On the Algs page your main alg for this case is <code>${esc(main.alg)}</code>.</p>` : ''}
    ${s.n >= 3 ? '<h3>Every time it came up</h3><div id="caseChart"></div>' : ''}<h3>Solves</h3><div class="st-solves">${s.seen.slice(-12).reverse().map((x) => `<button type="button" class="btn ghost sm" data-solve="${esc(x.solve)}">${clock(x.total)} <small>${sec(x.time)} here</small></button>`).join('')}</div><div class="sd-cube" id="rep"></div>`;
  if (!d.open) d.showModal();
  if (s.n >= 3) lineChart($('caseChart'), { series: [{ name: 'Waiting', values: s.seen.map((x) => x.recog / 1000), color: 'var(--st-wait)' }, { name: 'Whole case', values: s.seen.map((x) => x.time / 1000), color: 'var(--accent)' }], fmt: (v) => `${v.toFixed(2)} s`, tickFmt: (v) => v.toFixed(1), height: 130, label: c.name, trim: false, xName: (i) => new Date(s.seen[i].ts).toLocaleDateString() });
}
const findSolve = (id) => { for (const s of Object.values(store.sessions)) { const x = s.solves.find((y) => y.id === id); if (x) return { x, s }; } return null; };
async function openSolve(id, into = null) {
  const f = findSolve(id); if (!f) return; const d = $('stDialog'); if (report) { report.destroy(); report = null; }
  if (!into) {
    d.innerHTML = `<div class="sd-head"><h2>${fmtSolve(f.x)}</h2><button type="button" class="icon-btn" data-x aria-label="Close">✕</button></div><p class="st-sub">${esc(f.s.name)} · ${new Date(f.x.ts).toLocaleString()}${f.x.comment ? ` · ${esc(f.x.comment)}` : ''}</p><div class="scramble small">${esc(f.x.scr || '(no scramble)')}</div><div class="sd-cube" id="rep"></div>`;
    if (!d.open) d.showModal(); into = $('rep');
  }
  if (!f.x.bt) { into.innerHTML = '<p class="hint">This solve wasn’t recorded from a Bluetooth cube, so there are no steps to show.</p>'; return; }
  let lead = ''; const blind = f.s.event === '333bf';
  if (blind) { const m = await import('../smart/bldcheck.js'); lead = await m.blindReport(f.x).catch(() => ''); }
  report = await mountReport(into, f.x, { blind, lead, others: f.s.solves, event: f.s.event });
}

// ---------------------------------------------------------------- history
const DAY = 86400e3, RANGES = [['all', 'All time', 0], ['year', 'Last year', 365], ['90', 'Last 90 days', 90], ['30', 'Last 30 days', 30], ['7', 'Last 7 days', 7]];
// a day runs from 4 in the morning, so a late night counts as one day
const dayKey = (ts) => { const d = new Date(ts - 4 * 3600e3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const hours = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const turnsIn = (x) => (x.bt ? (x.bt.m.match(/[A-Za-z]/g) || []).length : null);
let csv = () => '';
/** average of every window of n ending at i, best and worst 5% dropped; null before there are n */
export function rolling(eff, n) {
  const cut = Math.max(1, Math.ceil(n * 0.05)), win = [], out = new Array(eff.length).fill(null);
  const at = (v) => { let lo = 0, hi = win.length; while (lo < hi) { const m = (lo + hi) >> 1; if (win[m] < v) lo = m + 1; else hi = m; } return lo; };
  for (let i = 0; i < eff.length; i++) {
    win.splice(at(eff[i]), 0, eff[i]); if (win.length > n) win.splice(at(eff[i - n]), 1); if (win.length < n) continue;
    if (win[n - 1 - cut] === Infinity) { out[i] = Infinity; continue; }
    let s = 0; for (let k = cut; k < n - cut; k++) s += win[k]; out[i] = s / (n - 2 * cut);
  }
  return out;
}
function history() {
  const used = EVENTS.filter((e) => sessions((s) => s.event === e.id && s.solves.length).length);
  if (!used.length) { $('filters').innerHTML = ''; $('view').innerHTML = '<div class="st-none"><h2>No times yet</h2><p>Every time you save on the timer shows up here.</p><a class="btn primary" href="index.html">Open the timer</a></div>'; return; }
  const ev = used.some((e) => e.id === O.event) ? O.event : (used.find((e) => e.id === store.sessions[store.current]?.event) || used[0]).id, ses = sessions((s) => s.event === ev && s.solves.length), one = ses.find((s) => s.id === O.session), range = RANGES.find((r) => r[0] === O.range) || RANGES[0];
  const N = Number(O.avg), all = (one ? [one] : ses).flatMap((s) => s.solves.map((x) => ({ x, s }))).sort((a, b) => a.x.ts - b.x.ts), eff = all.map(({ x }) => effMs(x)), roll = rolling(eff, N);
  const from = range[2] ? Date.now() - range[2] * DAY : 0, first = all.findIndex(({ x }) => x.ts >= from), i0 = first < 0 ? all.length : first, list = all.slice(i0), E = eff.slice(i0), A = roll.slice(i0);
  $('filters').innerHTML = `<select class="select sm" data-o="event" aria-label="Event">${used.map((e) => opt(e.id, e.name, ev)).join('')}</select>${ses.length > 1 ? `<select class="select sm" data-o="session" aria-label="Session">${opt('', 'All sessions', one ? one.id : '')}${ses.map((s) => opt(s.id, s.name, one ? one.id : '')).join('')}</select>` : ''}
    <select class="select sm" data-o="range" aria-label="Time range">${RANGES.map(([v, l]) => opt(v, l, O.range)).join('')}</select>${seg('avg', [['5', 'ao5'], ['12', 'ao12'], ['100', 'ao100']], O.avg)}${seg('by', [['solve', 'Every solve'], ['day', 'By day']], O.by)}<button type="button" class="btn ghost sm" data-csv>Download as CSV</button>`;
  if (!list.length) { $('view').innerHTML = '<p class="hint">No times in this range.</p>'; return; }
  const ok = E.filter((v) => v !== Infinity), days = new Map(); list.forEach(({ x }) => { const k = dayKey(x.ts); if (!days.has(k)) days.set(k, []); days.get(k).push(effMs(x)); });
  const best = (n) => { const v = (n === 1 ? eff : n === N ? roll : rolling(eff, n)).slice(i0).filter((y) => y !== null && y !== Infinity); return v.length ? v.reduce((a, b) => Math.min(a, b)) : null; };
  const many = !one && ses.length > 1, any = list.some(({ x }) => x.bt);
  $('view').innerHTML = `<section class="al-nums st-nums"><div><b>${list.length}</b><span>solves on ${days.size} day${days.size === 1 ? '' : 's'}</span></div><div><b>${ok.length ? clock(mean(ok)) : '–'}</b><span>mean</span></div>${[[1, 'best single'], [5, 'best ao5'], [12, 'best ao12'], [100, 'best ao100']].map(([n, l]) => { const v = best(n); return v === null ? '' : `<div><b>${clock(v)}</b><span>${l}</span></div>`; }).join('')}<div><b>${hours(ok.reduce((a, b) => a + b, 0))}</b><span>spent solving</span></div></section><div id="hist"></div><div class="st-list" id="times"></div>`;
  const year = new Date().getFullYear(), date = (ts) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(new Date(ts).getFullYear() !== year ? { year: '2-digit' } : {}) }), T = (v) => v / 1000;
  const tick = (v) => (v >= 60 ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}` : v.toFixed(v % 1 ? 1 : 0)), fmt = (v) => fmtClock(v * 1000);
  if (O.by === 'day') {
    const D = [...days].map(([k, v]) => ({ noon: new Date(`${k}T12:00`).getTime(), n: v.length, ok: v.filter((y) => y !== Infinity) }));
    lineChart($('hist'), { series: [{ name: 'Mean of the day', values: D.map((v) => (v.ok.length ? T(mean(v.ok)) : null)), color: 'var(--accent)' }, { name: 'Best of the day', values: D.map((v) => (v.ok.length ? T(Math.min(...v.ok)) : null)), color: 'var(--st-wait)' }], xName: (i) => `${date(D[i].noon)} · ${D[i].n} solve${D[i].n === 1 ? '' : 's'}`, xTick: (i) => date(D[i].noon), fmt, tickFmt: tick, height: 280, label: 'Times by day' });
  } else lineChart($('hist'), { series: [{ name: 'Single', values: E.map(T), dots: true, color: 'var(--faint)' }, { name: `ao${N}`, values: A.map((v) => (v === null ? null : T(v))), color: 'var(--accent)' }], xName: (i) => `${date(list[i].x.ts)}, solve ${i0 + i + 1}`, xTick: (i) => date(list[i].x.ts), fmt, tickFmt: tick, height: 280, label: 'Every solve' });
  const shown = list.map((v, i) => [v, i]).reverse().slice(0, O.found);
  $('times').innerHTML = `<table class="st-table times"><thead><tr><th>#</th><th>time</th><th>ao${N}</th>${any ? '<th>turns</th><th>tps</th>' : ''}${many ? '<th>session</th>' : ''}<th>date</th></tr></thead><tbody>${shown.map(([{ x, s }, i]) => { const n = turnsIn(x); return `<tr data-solve="${esc(x.id)}" tabindex="0"><td>${i0 + i + 1}</td><td><b>${fmtSolve(x)}</b></td><td>${A[i] === null ? '' : A[i] === Infinity ? 'DNF' : clock(A[i])}</td>${any ? `<td>${n ?? ''}</td><td>${n && x.ms ? (n / (x.ms / 1000)).toFixed(1) : ''}</td>` : ''}${many ? `<td>${esc(s.name)}</td>` : ''}<td>${new Date(x.ts).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td></tr>`; }).join('')}</tbody></table>${list.length > O.found ? `<button type="button" class="btn ghost" data-more>Show ${Math.min(500, list.length - O.found)} more of ${list.length}</button>` : ''}`;
  csv = () => {
    const a5 = rolling(eff, 5), a12 = rolling(eff, 12), a100 = rolling(eff, 100), n = (v) => (v === null ? '' : v === Infinity ? 'DNF' : (v / 1000).toFixed(2));
    // a leading = + - @ would run as a formula in a spreadsheet
    const q = (t) => { const s = String(t ?? ''); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
    return ['number,time,penalty,ao5,ao12,ao100,event,session,date,scramble,comment', ...list.map(({ x, s }, i) => { const k = i0 + i; return [k + 1, (x.ms / 1000).toFixed(3), x.pen === 2 ? '+2' : x.pen === 'dnf' ? 'DNF' : '', n(a5[k]), n(a12[k]), n(a100[k]), q(eventById(s.event).name), q(s.name), new Date(x.ts).toISOString(), q(x.scr), q(x.comment)].join(','); })].join('\r\n');
  };
}

// ---------------------------------------------------------------- page
function show() {
  const id = ++run; seenCases = null; tabs();
  Promise.resolve().then(() => ({ insights, cases, history }[O.tab] || insights)(id)).catch((e) => { console.error(e); $('view').innerHTML = '<p class="hint">Something went wrong while reading your solves.</p>'; });
  if (location.hash.slice(1) !== O.tab) window.history.replaceState(null, '', `#${O.tab}`);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button, a, tr[data-solve]'); if (!b) { if (e.target === $('stDialog')) $('stDialog').close(); return; }
  const d = b.dataset;
  if (d.case) { e.preventDefault(); openCase(d.case); return; }
  if (d.solve) { openSolve(d.solve, b.closest('#stDialog') ? $('rep') : null); return; }
  if ('x' in d) { $('stDialog').close(); return; }
  if ('csv' in d) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv()], { type: 'text/csv' })); a.download = 'cubelab-times.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); return; }
  if (d.tab) O.tab = d.tab; else if (d.method) O.method = d.method; else if (d.set) O.set = d.set; else if (d.avg) O.avg = d.avg; else if (d.by) O.by = d.by; else if ('more' in d) O.found += 500; else return;
  save(); show();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('tr[data-solve]')) openSolve(e.target.dataset.solve); });
document.addEventListener('change', (e) => { const k = e.target.dataset.o; if (!k) return; O[k] = e.target.value; if (k === 'event') O.session = ''; save(); show(); });
$('stDialog').addEventListener('close', () => { if (report) { report.destroy(); report = null; } });
const tabIn = () => { const t = location.hash.slice(1); return TABS.some(([x]) => x === t) ? t : null; };
addEventListener('hashchange', () => { const t = tabIn(); if (t && t !== O.tab) { O.tab = t; show(); } });
document.addEventListener('synced', () => { if (!$('stDialog').open) show(); });
// without solves from a Bluetooth cube, your times are what there is to see
O.tab = tabIn() || (cubeSessions().length || !Object.values(store.sessions).some((s) => s.solves.length) ? O.tab : 'history'); O.found = 100; show();
