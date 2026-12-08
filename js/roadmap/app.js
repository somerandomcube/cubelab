// Roadmap page: event tracks of stages with gates and checklists (data.js), progress kept in
// localStorage, and a ranking ladder per track that places the solver's live WCA PRs between
// real world / Africa cut-offs (bench.js).

import { TRACKS, BLD_DOC } from './data.js';
import { BENCH, BENCH_DATE } from './bench.js';

const KEY = 'cubelab.roadmap.v1';
const DEFAULT_WCA = '2022LUIE01';
const EVENT = {
  333: '3x3', clock: 'Clock', 444: '4x4', 555: '5x5', 666: '6x6', 777: '7x7',
  '333bf': '3BLD', '444bf': '4BLD', '555bf': '5BLD', '333mbf': 'Multi-BLD',
};

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- state ----------
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
let st = { done: {}, track: TRACKS[0].id, wca: DEFAULT_WCA, ...load() };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private mode: progress lives for this visit only */ } };

const allItems = (t) => t.stages.flatMap((s) => s.items);
const counted = (t) => allItems(t).filter((x) => !x.opt);
const pct = (t) => { const c = counted(t); return c.length ? Math.round(100 * c.filter((x) => st.done[x.id]).length / c.length) : 0; };
const nextUp = (t) => {
  for (const s of t.stages) { const x = s.items.find((it) => !it.opt && !st.done[it.id]); if (x) return { s, x }; }
  return null;
};

// ---------- result formatting ----------
function fmt(ev, v) {
  if (v == null || v <= 0) return '—';
  if (ev === '333mbf') {
    const dd = Math.floor(v / 1e7), t = Math.floor(v / 100) % 1e5, mm = v % 100;
    const solved = 99 - dd + mm;
    return `${solved}/${solved + mm} ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }
  const cs = v % 100, s = Math.floor(v / 100);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${String(cs).padStart(2, '0')}` : `${s}.${String(cs).padStart(2, '0')}`;
}
const points = (v) => 99 - Math.floor(v / 1e7);
function gap(ev, you, thr) {
  if (ev === '333mbf') { const d = points(thr) - points(you); return d > 0 ? `+${d} pts to go` : 'passed'; }
  if (you <= thr) return 'passed';
  return `${((you / thr - 1) * 100).toFixed(1)}% slower`;
}

// ---------- WCA PRs ----------
let prs = null; // { name, records } | { error }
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
    prs = { error: e.message.includes('fetch') ? 'Couldn\'t reach the WCA site (offline?).' : e.message };
  }
  render();
}

// ---------- rendering ----------
function ladderHTML(ev, type) {
  const b = BENCH[`${ev}/${type}`];
  if (!b) return '';
  const rows = [];
  for (const [n, v] of Object.entries(b.world)) rows.push({ label: n === '1' ? 'World record' : `World #${Number(n).toLocaleString()}`, v, kind: 'world' });
  for (const [n, v] of Object.entries(b.africa)) rows.push({ label: n === '1' ? 'African record' : `Africa #${n}`, v, kind: 'africa' });
  const pr = prs?.records?.[ev]?.[type];
  if (pr) rows.push({ label: 'You', v: pr.best, kind: 'you', sub: `world #${pr.world_rank.toLocaleString()} · Africa #${pr.continent_rank}` });
  rows.sort((a, c) => a.v - c.v || (a.kind === 'you' ? 1 : -1));
  const seen = new Set();
  const body = rows.filter((r) => { const k = r.label + r.v; if (seen.has(k)) return false; seen.add(k); return true; }).map((r) => `
    <li class="rung ${r.kind}">
      <span class="rung-label">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>
      <span class="rung-time mono">${fmt(ev, r.v)}</span>
      <span class="rung-gap">${pr && r.kind !== 'you' ? esc(gap(ev, pr.best, r.v)) : ''}</span>
    </li>`).join('');
  const total = `${b.world_total.toLocaleString()} ranked worldwide · ${b.africa_total.toLocaleString()} in Africa`;
  return `<div class="ladder">
    <div class="ladder-head"><b>${EVENT[ev] || ev}</b> ${type === 'single' ? 'single' : ev === '333bf' ? 'mean' : 'average'}<span class="dim">${total}</span></div>
    <ol>${body}</ol>
    ${prs?.records && !pr ? `<p class="hint">No official ${type === 'single' ? 'single' : 'average'} yet${ev.endsWith('bf') ? (type === 'single' ? ': one success in competition puts you on this list' : ': a mean needs all 3 attempts of a round solved') : ''}.</p>` : ''}</div>`;
}

function itemHTML(x) {
  const links = x.links.map(([l, u]) => `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join('');
  const site = x.site ? `<a class="chip site" href="${esc(x.site[1])}">${esc(x.site[0])}</a>` : '';
  return `<li class="item${st.done[x.id] ? ' done' : ''}${x.opt ? ' opt' : ''}">
    <label><input type="checkbox" data-id="${esc(x.id)}"${st.done[x.id] ? ' checked' : ''} />
      <span class="item-text">${esc(x.text)}${x.opt ? ' <span class="tag">optional</span>' : ''}</span></label>
    ${x.note ? `<p class="item-note">${esc(x.note)}</p>` : ''}
    ${links || site ? `<div class="chips">${site}${links}</div>` : ''}
  </li>`;
}

function stageHTML(s, n, firstOpen) {
  const req = s.items.filter((x) => !x.opt);
  const got = req.filter((x) => st.done[x.id]).length;
  const complete = req.length && got === req.length;
  return `<section class="card stage${complete ? ' complete' : ''}${firstOpen ? ' current' : ''}">
    <div class="stage-head">
      <span class="stage-num">${complete ? '✓' : n}</span>
      <div class="stage-title">${esc(s.title)}</div>
      <span class="stage-count mono">${got}/${req.length}</span>
    </div>
    <p class="gate"><span>🏁 Gate</span> ${esc(s.gate)}</p>
    <ul class="items">${s.items.map(itemHTML).join('')}</ul>
  </section>`;
}

function render() {
  const t = TRACKS.find((x) => x.id === st.track) || TRACKS[0];

  $('#tracks').innerHTML = TRACKS.map((x) => `<button type="button" class="${x.id === t.id ? 'on' : ''}" data-track="${x.id}">
      ${x.icon} ${esc(x.name)}<span class="tp">${pct(x)}%</span></button>`).join('');

  const p = pct(t), nx = nextUp(t);
  let deadline = '';
  if (t.deadline) {
    const days = Math.ceil((new Date(t.deadline) - new Date()) / 864e5);
    if (days > 0) deadline = `<div class="deadline"><b class="mono">${days}</b> days until the last official Clock solves (Worlds 2027)</div>`;
  }
  $('#trackHead').innerHTML = `
    <div class="th-top"><h1>${t.icon} ${esc(t.name)}</h1><span class="th-pct mono">${p}%</span></div>
    <div class="bar"><i style="width:${p}%"></i></div>
    <p class="muted">${esc(t.blurb)}</p>
    ${deadline}
    ${nx ? `<p class="next"><span>Next up</span> ${esc(nx.x.text)} <em class="dim">— ${esc(nx.s.title)}</em></p>`
      : '<p class="next done"><span>Track complete</span> Every required item is ticked. Keep the gates honest: they count only in competition.</p>'}
    ${t.id.includes('bld') || t.id === '333bf' ? `<p class="hint">Resources from the community <a href="${BLD_DOC}" target="_blank" rel="noopener">Blindfolded Resources doc</a>, in its beginner → advanced order.</p>` : ''}`;

  // Ranking ladders
  const lad = $('#ladders');
  if (t.bench) {
    let who = '';
    if (prs?.loading) who = 'Loading your PRs from the WCA…';
    else if (prs?.error) who = prs.error;
    else if (prs?.name) who = `Showing ${esc(prs.name)}'s official PRs.`;
    lad.innerHTML = `<div class="card-head"><div class="card-title">Where you stand</div><span class="hint-inline">cut-offs from the WCA export, ${BENCH_DATE}; Africa = all-time ranking</span></div>
      <p class="hint" role="status">${who}</p>
      <div class="ladders">${t.bench.map(([e, ty]) => ladderHTML(e, ty)).join('')}</div>`;
    lad.classList.remove('hidden');
  } else {
    lad.classList.add('hidden');
  }

  const firstOpen = t.stages.findIndex((s) => s.items.some((x) => !x.opt && !st.done[x.id]));
  $('#stages').innerHTML = t.stages.map((s, k) => stageHTML(s, k + 1, k === firstOpen)).join('');
}

// ---------- events ----------
$('#tracks').addEventListener('click', (e) => {
  const b = e.target.closest('[data-track]');
  if (!b) return;
  st.track = b.dataset.track; save(); render();
  history.replaceState(null, '', `#${st.track}`);
});

$('#stages').addEventListener('change', (e) => {
  const id = e.target.dataset?.id;
  if (!id) return;
  if (e.target.checked) st.done[id] = Date.now(); else delete st.done[id];
  save(); render();
});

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
  const t = TRACKS.find((x) => x.id === st.track);
  if (!confirm(`Untick everything in ${t.name}?`)) return;
  allItems(t).forEach((x) => delete st.done[x.id]); save(); render();
});

// #clock etc. opens that track
const fromHash = location.hash.slice(1);
if (TRACKS.some((x) => x.id === fromHash)) st.track = fromHash;
render();
fetchPRs();
