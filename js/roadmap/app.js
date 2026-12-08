// Roadmap page: an event tree (tracks/*.js) where each track is a path of stages. A stage has a
// gate — an official WCA ranking cut-off (bench.js) checked live against the solver's PRs, or a
// condition in words the solver ticks — plus a checklist, a practice plan and "stuck?" tips.
// Progress stays in localStorage with a JSON backup.

import { TRACKS, TREE_ORDER, BLD_DOC } from './data.js';
import { BENCH, BENCH_DATE } from './bench.js';

const KEY = 'cubelab.roadmap.v1';
const DEFAULT_WCA = '2022LUIE01';
const EVENT = {
  333: '3x3', 222: '2x2', 444: '4x4', 555: '5x5', 666: '6x6', 777: '7x7', '333oh': 'OH', '333fm': 'FMC', clock: 'Clock',
  minx: 'Megaminx', pyram: 'Pyraminx', skewb: 'Skewb', sq1: 'Square-1', '333bf': '3BLD', '444bf': '4BLD', '555bf': '5BLD', '333mbf': 'Multi-BLD',
};
// Events whose home-to-comp gap was measured on their own (others use the overall ~3%).
const MEASURED_GAP = ['222', 'pyram', 'clock'];
const KIND = { learn: ['📘', 'Learn'], drill: ['🔁', 'Drill'], check: ['✅', 'Check'] };

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = Object.fromEntries(TRACKS.map((t) => [t.id, t]));

// ---------- state ----------
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
let st = { done: {}, track: 'base', wca: DEFAULT_WCA, howClosed: false, ...load() };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private mode: lives for this visit */ } };

// ---------- results ----------
function fmt(ev, v, type) {
  if (v == null || v <= 0) return '—';
  if (ev === '333mbf') {
    const dd = Math.floor(v / 1e7), t = Math.floor(v / 100) % 1e5, mm = v % 100;
    const solved = 99 - dd + mm;
    return `${solved}/${solved + mm} ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }
  if (ev === '333fm') return type === 'average' ? `${(v / 100).toFixed(2)} moves` : `${v} moves`;
  const cs = Math.round(v) % 100, s = Math.floor(Math.round(v) / 100);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${String(cs).padStart(2, '0')}` : `${s}.${String(cs).padStart(2, '0')}`;
}
const points = (v) => 99 - Math.floor(v / 1e7);
const typeWord = (ev, type) => (type === 'single' ? 'single' : ['333bf', '333fm', '666', '777', '444bf', '555bf'].includes(ev) ? 'mean' : 'average');
function gapText(ev, you, thr) {
  if (ev === '333mbf') { const d = points(thr) - points(you); return d > 0 ? `${d} pts short` : 'passed'; }
  if (you <= thr) return 'passed';
  return `${((you / thr - 1) * 100).toFixed(1)}% slower`;
}
const rankLabel = (region, n) => (n === '1' ? (region === 'world' ? 'World record' : 'African record') : region === 'world' ? `World top ${Number(n).toLocaleString()}` : `Africa top ${n}`);

let prs = null; // { name, records } | { loading } | { error }
const pr = (ev, type) => prs?.records?.[ev]?.[type] || null;

async function fetchPRs() {
  const id = (st.wca || '').trim().toUpperCase();
  if (!/^\d{4}[A-Z]{4}\d{2}$/.test(id)) { prs = id ? { error: 'That isn\'t a WCA ID (like 2022LUIE01).' } : null; render(); return; }
  prs = { loading: true }; render();
  try {
    const r = await fetch(`https://www.worldcubeassociation.org/api/v0/persons/${id}`);
    if (!r.ok) throw new Error(r.status === 404 ? 'No WCA profile with that ID.' : `WCA said ${r.status}.`);
    const d = await r.json();
    prs = { name: d.person.name, records: d.personal_records || {} };
  } catch (e) {
    prs = { error: /fetch/i.test(e.message) ? 'Couldn\'t reach the WCA site (offline?).' : e.message };
  }
  render();
}

// ---------- gates and progress ----------
// A stage's rank gate → { ev, type, region, n, value, total, label, passed }.
function rankGate(t, s) {
  if (!s.rank) return null;
  const [ev, type, at] = Array.isArray(s.rank) ? s.rank : [...t.main, s.rank];
  const [region, n] = at.split(':');
  const b = BENCH[`${ev}/${type}`];
  if (!b) return null;
  const value = b[region]?.[n] ?? null;
  const total = b[`${region}_total`];
  const mine = pr(ev, type);
  const passed = mine ? (value == null ? true : mine.best <= value) : false;
  return { ev, type, region, n, value, total, label: rankLabel(region, n), passed, mine };
}
const gateId = (t, k) => `${t.id}-gate${k}`;
function gatePassed(t, s, k) {
  const rg = rankGate(t, s);
  if (rg) return rg.passed;
  return !!st.done[gateId(t, k)];
}
const req = (s) => s.items.filter((x) => !x.opt);
function stageDone(t, s, k) { return req(s).every((x) => st.done[x.id]) && gatePassed(t, s, k); }
function trackStats(t) {
  let got = 0, all = 0;
  t.stages.forEach((s, k) => {
    const r = req(s); all += r.length + 1; got += r.filter((x) => st.done[x.id]).length + (gatePassed(t, s, k) ? 1 : 0);
  });
  const cur = t.stages.findIndex((s, k) => !stageDone(t, s, k));
  return { pct: all ? Math.round((100 * got) / all) : 0, cur };
}

// ---------- tree ----------
function treeHTML() {
  const kids = {};
  for (const id of TREE_ORDER) { const t = byId[id]; if (t?.parent) (kids[t.parent] ||= []).push(t); }
  const node = (t) => {
    const { pct, cur } = trackStats(t);
    const p = t.main ? pr(...t.main) : null;
    const where = cur < 0 ? 'done' : `stage ${cur + 1}/${t.stages.length}`;
    const sub = kids[t.id] ? `<ul>${kids[t.id].map(node).join('')}</ul>` : '';
    return `<li><button type="button" class="tnode${t.id === st.track ? ' on' : ''}" data-track="${t.id}">
        <span class="tn-name">${t.icon} ${esc(t.name)}</span>
        <span class="tn-meta">${p ? `<span class="tn-rank">AF #${p.continent_rank}</span>` : ''}<span class="tn-stage">${where}</span></span>
        <span class="tn-bar"><i style="width:${pct}%"></i></span>
      </button>${sub}</li>`;
  };
  return `<ul class="tree">${node(byId.base)}</ul>`;
}

// ---------- ladders ----------
function ladderHTML(ev, type) {
  const b = BENCH[`${ev}/${type}`];
  if (!b) return '';
  const rows = [];
  for (const region of ['world', 'africa']) {
    for (const [n, v] of Object.entries(b[region] || {})) if (v != null) rows.push({ label: rankLabel(region, n).replace('top 1,000', '#1,000').replace(/top (\d+)$/, '#$1'), v, kind: region });
  }
  const mine = pr(ev, type);
  if (mine) rows.push({ label: 'You', v: mine.best, kind: 'you', sub: `world #${mine.world_rank.toLocaleString()} · Africa #${mine.continent_rank}` });
  rows.sort((a, c) => a.v - c.v || (a.kind === 'you' ? 1 : -1));
  const body = rows.map((r) => `
    <li class="rung ${r.kind}">
      <span class="rung-label">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>
      <span class="rung-time mono">${fmt(ev, r.v, type)}</span>
      <span class="rung-gap">${mine && r.kind !== 'you' ? esc(gapText(ev, mine.best, r.v)) : ''}</span>
    </li>`).join('');
  const none = prs?.records && !mine
    ? `<p class="hint">No official ${typeWord(ev, type)} yet${ev.endsWith('bf') ? (type === 'single' ? ': one success in competition puts you on this list' : ': a mean needs every attempt of a round solved') : ''}.</p>` : '';
  return `<div class="ladder">
    <div class="ladder-head"><b>${EVENT[ev] || ev}</b> ${typeWord(ev, type)}<span class="dim">${b.world_total.toLocaleString()} ranked worldwide · ${b.africa_total.toLocaleString()} in Africa</span></div>
    <ol>${body}</ol>${none}</div>`;
}

// ---------- stages ----------
function itemHTML(x) {
  const [ic, kw] = KIND[x.kind] || KIND.learn;
  const links = x.links.map(([l, u]) => `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join('');
  const site = x.site ? `<a class="chip site" href="${esc(x.site[1])}">${esc(x.site[0])}</a>` : '';
  return `<li class="item ${x.kind}${st.done[x.id] ? ' done' : ''}${x.opt ? ' opt' : ''}">
    <label><input type="checkbox" data-id="${esc(x.id)}"${st.done[x.id] ? ' checked' : ''} />
      <span class="item-text"><span class="kind" title="${kw}">${ic}</span>${esc(x.text)}${x.opt ? ' <span class="tag">optional</span>' : ''}</span></label>
    ${x.note ? `<p class="item-note">${esc(x.note)}</p>` : ''}
    ${links || site ? `<div class="chips">${site}${links}</div>` : ''}
  </li>`;
}

function gateHTML(t, s, k) {
  const rg = rankGate(t, s);
  const lines = [];
  if (rg) {
    const word = typeWord(rg.ev, rg.type);
    let main;
    if (rg.value == null) main = `Any official ${EVENT[rg.ev]} ${word} — fewer than ${rg.n} people are ranked in ${rg.region === 'world' ? 'the world' : 'Africa'}`;
    else main = `Official ${EVENT[rg.ev]} ${word} of <b class="mono">${fmt(rg.ev, rg.value, rg.type)}</b> or better = ${rg.label}${rg.region === 'africa' && rg.n !== '1' ? ' all-time' : ''}`;
    let home = '';
    if (rg.value != null && t.gap != null && rg.type === 'average' && !t.bld && rg.ev !== '333fm') {
      home = t.gap > 0 ? ` · at home that means an ao100 of about <b class="mono">${fmt(rg.ev, rg.value / (1 + t.gap), rg.type)}</b> (${MEASURED_GAP.includes(t.id) ? 'your measured comp gap for this event' : 'your overall comp gap'}: +${Math.round(t.gap * 100)}%)` : ' · your comp results here match home, so aim for the same ao100';
    }
    const badge = rg.passed ? `<span class="passed">✓ passed officially (${fmt(rg.ev, rg.mine.best, rg.type)})</span>`
      : rg.mine && rg.value != null ? `<span class="todo">you: ${fmt(rg.ev, rg.mine.best, rg.type)}, ${gapText(rg.ev, rg.mine.best, rg.value)}</span>` : '';
    lines.push(`<p class="gate"><span class="lab">🏁 Gate</span> ${main}${home} ${badge}</p>`);
    if (s.gate) lines.push(`<p class="gate pre"><span class="lab">First</span> ${esc(s.gate)}</p>`);
  } else if (s.gate) {
    const id = gateId(t, k);
    lines.push(`<label class="gate tick"><input type="checkbox" data-id="${id}"${st.done[id] ? ' checked' : ''} /><span><span class="lab">🏁 Gate</span> ${esc(s.gate)}</span></label>`);
  }
  return lines.join('');
}

function stageHTML(t, s, k, cur) {
  const r = req(s);
  const got = r.filter((x) => st.done[x.id]).length;
  const done = stageDone(t, s, k);
  const state = done ? 'complete' : k === cur ? 'current' : k > cur ? 'later' : '';
  return `<section class="card stage ${state}">
    <div class="stage-head">
      <span class="stage-num">${done ? '✓' : k + 1}</span>
      <div class="stage-title">${esc(s.title)}${k === cur ? ' <span class="here">you are here</span>' : ''}</div>
      <span class="stage-count mono">${got}/${r.length}</span>
    </div>
    ${s.why ? `<p class="why">${esc(s.why)}</p>` : ''}
    ${gateHTML(t, s, k)}
    ${s.plan ? `<p class="plan"><span class="lab">🗓 Plan</span> ${esc(s.plan)}</p>` : ''}
    <ul class="items">${s.items.map(itemHTML).join('')}</ul>
    ${s.stuck?.length ? `<details class="stuck"><summary>Stuck at this gate for 4–6 weeks?</summary><ul>${s.stuck.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
  </section>`;
}

// ---------- page ----------
function creditHTML(t) {
  const [label, url] = t.credit || (t.bld ? ['Blindfolded Resources doc', BLD_DOC] : []);
  if (!label) return '';
  const src = url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>` : esc(label);
  return `<p class="hint">Resources and their order come from the community's ${src}.</p>`;
}

function render() {
  const t = byId[st.track] || byId.base;
  $('#tree').innerHTML = treeHTML();
  $('#how').open = !st.howClosed;

  const { pct, cur } = trackStats(t);
  let next = null;
  if (cur >= 0) {
    const s = t.stages[cur];
    const x = req(s).find((it) => !st.done[it.id]);
    next = x ? `${esc(x.text)} <em class="dim">— ${esc(s.title)}</em>` : `Pass the gate of “${esc(s.title)}”.`;
  }
  let deadline = '';
  if (t.deadline) {
    const days = Math.ceil((new Date(t.deadline) - new Date()) / 864e5);
    if (days > 0) deadline = `<div class="deadline"><b class="mono">${days}</b> days until the last official Clock solves (Worlds 2027)</div>`;
  }
  const parent = t.parent && byId[t.parent];
  $('#trackHead').innerHTML = `
    <div class="th-top"><h1>${t.icon} ${esc(t.name)}</h1><span class="th-pct mono">${pct}%</span></div>
    <div class="th-meta">${t.method ? `<span class="pill">Method: ${esc(t.method)}</span>` : ''}${parent && parent.id !== 'base' ? `<button type="button" class="pill link" data-track="${parent.id}">Builds on ${parent.icon} ${esc(parent.name)}</button>` : ''}</div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <p class="muted">${esc(t.blurb)}</p>
    ${deadline}
    ${next ? `<p class="next"><span>Next up</span> ${next}</p>` : '<p class="next done"><span>Track complete</span> Every stage and gate is done.</p>'}
    ${creditHTML(t)}`;

  const lad = $('#ladders');
  if (t.bench) {
    let who = '';
    if (prs?.loading) who = 'Loading your PRs from the WCA…';
    else if (prs?.error) who = esc(prs.error);
    else if (prs?.name) who = `Showing ${esc(prs.name)}'s official PRs.`;
    lad.innerHTML = `<div class="card-head"><div class="card-title">Where you stand</div><span class="hint-inline">WCA results export, ${BENCH_DATE} · Africa = all-time ranking</span></div>
      <p class="hint" role="status">${who}</p>
      <div class="ladders">${t.bench.map(([e, ty]) => ladderHTML(e, ty)).join('')}</div>`;
    lad.classList.remove('hidden');
  } else lad.classList.add('hidden');

  $('#stages').innerHTML = t.stages.map((s, k) => stageHTML(t, s, k, cur)).join('');
}

function pick(id) {
  if (!byId[id]) return;
  st.track = id; save(); render();
  history.replaceState(null, '', `#${id}`);
  if (matchMedia('(max-width: 900px)').matches) $('#trackHead').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-track]');
  if (b) pick(b.dataset.track);
});
document.addEventListener('change', (e) => {
  const id = e.target.dataset?.id;
  if (!id || e.target.type !== 'checkbox') return;
  if (e.target.checked) st.done[id] = Date.now(); else delete st.done[id];
  save(); render();
});
$('#how').addEventListener('toggle', () => { st.howClosed = !$('#how').open; save(); });

const wcaInput = $('#wcaId');
wcaInput.value = st.wca || '';
$('#wcaForm').addEventListener('submit', (e) => {
  e.preventDefault();
  st.wca = wcaInput.value.trim().toUpperCase(); wcaInput.value = st.wca; save(); fetchPRs();
});

function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200);
}
$('#btnExport').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ app: 'cubelab-roadmap', v: 1, done: st.done }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'cubelab-roadmap.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'cubelab-roadmap' || typeof d.done !== 'object') throw new Error();
    st.done = { ...st.done, ...d.done }; save(); render();
    toast(`Imported ${Object.keys(d.done).length} ticked items`);
  } catch { toast('That file isn\'t a CubeLab roadmap backup'); }
});
$('#btnResetTrack').addEventListener('click', () => {
  const t = byId[st.track];
  if (!confirm(`Untick everything in ${t.name}?`)) return;
  t.stages.forEach((s, k) => { s.items.forEach((x) => delete st.done[x.id]); delete st.done[gateId(t, k)]; });
  save(); render();
});

const fromHash = location.hash.slice(1);
if (byId[fromHash]) st.track = fromHash;
render();
fetchPRs();
