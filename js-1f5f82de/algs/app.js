// The Algs page: pick a set, see every case with how well you know it, open one to do it on your cube
// (try.js) and for its algs and times, and drill any selection (drill.js).

import { SETS, SLOTS, loadSet, setById, checkOwn, startFrom, splitAuf, showState } from './data.js';
import { A, save, rec, algsOf, mainAlg, setMain, addOwn, dropOwn, statusOf, mark, times, perAlg, summary, dueCount, KNOWN } from './store.js';
import { picture, fronts } from './draw.js';
import { openDrill } from './drill.js';
import { toPhysical } from './hold.js';
import { mountTry } from './try.js';
import { autoConnect } from '../smart/auto.js';
import { store, toast } from '../state.js';
import { reported } from '../smart/human.js';
import { ORI } from '../smart/quat.js';

const $ = (id) => document.getElementById(id), esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sec = (ms) => (ms === null || ms === undefined ? '–' : (ms / 1000).toFixed(2)), CROSS = [['W', 'white'], ['Y', 'yellow'], ['G', 'green'], ['B', 'blue'], ['R', 'red'], ['O', 'orange']];
let set = null, filter = 'all', find = '', open = null, rp = null, tr = null, solves = null;
const ori = () => fronts(A.cross)[0];
const picked = () => new Set(A.pick[set.id] || []);
// drawn from the angle your alg starts at
const caseState = (c) => { const a = mainAlg(c, slotted() ? 0 : null); return a && a.alg !== c.algs[0]?.alg ? showState(set.id, a.alg) : c.state; };
const slotted = () => set.id === 'f2l';

// ---------------------------------------------------------------- page
function tabs() { $('sets').innerHTML = SETS.map((s) => `<button type="button" role="tab" aria-selected="${set && s.id === set.id}" class="${set && s.id === set.id ? 'on' : ''}" data-set="${s.id}">${s.name}</button>`).join('') + '<a href="lbt.html" class="al-more" title="FTO algs have their own page">FTO 1L3T →</a>'; }
function sum() {
  const s = summary(set.cases), n = set.cases.length, bar = (k) => `<i class="${k}" style="flex:${s[k]}"></i>`, g = s.gain.slice(0, 5), real = solves && solves[set.id];
  $('sum').innerHTML = `<div class="al-s1"><h1>${set.name}</h1><p>${set.what}</p><div class="al-know" title="${s.known} known, ${s.learning} learning, ${s.new} new">${bar('known')}${bar('learning')}${bar('new')}</div><small><b>${s.known}</b> of ${n} known · ${s.learning} learning</small></div>
    <div class="al-s2">${s.total !== null ? `<div><b>${sec(s.total)}</b><span>average here${s.timed < n ? `, ${s.timed} cases timed` : ''}</span></div>${s.recog !== null ? `<div><b>${sec(s.recog)}</b><span>seeing it</span></div><div><b>${sec(s.exec)}</b><span>turning it</span></div>` : ''}` : '<p class="hint">Your times and slowest cases show here once you’ve drilled a few.</p>'}
      ${real && real.n ? `<div><b>${sec(real.total)}</b><span>in your last ${real.n === 1 ? 'solve' : `${real.n} solves`}</span></div>` : ''}</div>
    ${g.length ? `<div class="al-s3"><span class="lbl">Practise these first (time you’d save per solve at your quicker cases’ speed)</span>${g.map((x) => `<button type="button" class="al-gain" data-open="${esc(x.c.id)}"><b>${esc(x.c.short)}</b> ${sec(x.x.total)} <i>−${(x.save / 1000).toFixed(3)} s a solve</i></button>`).join('')}</div>` : ''}`;
}
const shownCases = () => set.cases.filter((c) => { const st = statusOf(c.id); if (filter === 'due') { const r = rec(c.id); return r && r.due && r.due <= Date.now() && st !== 'new'; } if (filter !== 'all' && st !== filter) return false; return !find || `${c.name} ${c.sub} ${algsOf(c).map((a) => a.alg).join(' ')}`.toLowerCase().includes(find.toLowerCase()); });
function bar() {
  const p = picked(), due = dueCount(set.cases), list = p.size ? set.cases.filter((c) => p.has(c.id)) : shownCases(), s = summary(set.cases);
  const opts = [['all', `All ${set.cases.length}`], ['new', `New ${s.new}`], ['learning', `Learning ${s.learning}`], ['known', `Known ${s.known}`], ['due', `Due ${due}`]];
  $('bar').innerHTML = `<button type="button" class="btn primary al-go" data-drill ${list.length ? '' : 'disabled'}>Drill ${p.size ? `${p.size} selected` : filter === 'all' && !find ? `all ${list.length}` : list.length}</button>
    ${p.size ? '<button type="button" class="btn ghost sm" data-clear>Clear selection</button><button type="button" class="btn ghost sm" data-know="known">Mark known</button><button type="button" class="btn ghost sm" data-know="new">Reset</button>' : ''}
    <div class="seg-ctl">${opts.map(([id, l]) => `<button type="button" class="${filter === id ? 'on' : ''}" data-filter="${id}">${l}</button>`).join('')}</div>
    <input type="text" class="text-input" id="find" placeholder="Find a case or alg" aria-label="Find a case or alg" value="${esc(find)}" />
    ${slotted() ? `<div class="seg-ctl multi" aria-label="Slots to drill" title="Slots to drill">${SLOTS.map((n, i) => `<button type="button" class="${A.slots.includes(i) ? 'on' : ''}" data-slot="${i}">${n}</button>`).join('')}</div>` : ''}
    <label class="al-cross">Cross <select class="select sm" id="cross">${CROSS.map(([v, l]) => `<option value="${v}" ${A.cross === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
}
function card(c, p) { const t = times(c.id), st = statusOf(c.id), a = mainAlg(c, slotted() ? 0 : null) || mainAlg(c); return `<div class="al-card ${st}${p.has(c.id) ? ' sel' : ''}" data-id="${esc(c.id)}"><button type="button" class="al-tick" data-tick aria-label="Select ${esc(c.name)}" aria-pressed="${p.has(c.id)}"></button><button type="button" class="al-open" data-open="${esc(c.id)}">${picture(set, caseState(c), { ori: ori() })}<span class="al-name"><b>${esc(c.short === c.name ? c.name : set.id === 'pll' ? `${c.short}` : c.name)}</b><i>${t.total !== null ? sec(t.total) : ''}</i></span><span class="al-a">${esc(a ? a.alg : '')}</span></button></div>`; }
function grid() {
  const p = picked(), list = shownCases(), by = new Map(); for (const c of list) { if (!by.has(c.sub)) by.set(c.sub, []); by.get(c.sub).push(c); }
  $('grid').innerHTML = [...by].map(([sub, cs]) => `<section class="al-sub"><h2><button type="button" class="al-tick${cs.every((c) => p.has(c.id)) ? ' on' : ''}" data-sub="${esc(sub)}" aria-label="Select all ${esc(sub)}"></button>${esc(sub)} <small>${cs.length}</small></h2><div class="al-cards">${cs.map((c) => card(c, p)).join('')}</div></section>`).join('') || `<p class="hint">${filter === 'due' ? 'Nothing is due. Cases come back here after their break.' : 'No cases match.'}</p>`;
}
const paint = () => { tabs(); sum(); bar(); grid(); };
async function show(id) { A.set = id; save(); filter = 'all'; find = ''; $('grid').innerHTML = '<p class="hint">Loading…</p>'; for (const b of $('bar').querySelectorAll('button')) b.disabled = true; /* they are the last set's */ set = { ...setById(id), cases: [] }; tabs(); const s = await loadSet(id); if (A.set !== id) return; set = s; if (s.problems.length) console.info(`${s.name}: left out`, s.problems); paint(); fromSolves(); if (location.hash.slice(1) !== id) history.replaceState(null, '', `#${id}`); }

// ---------------------------------------------------------------- OLL and PLL times from timer solves with a smart cube
async function fromSolves() {
  if (solves) { sum(); return; } solves = {}; const list = Object.values(store.sessions).filter((x) => /^333(oh)?$/.test(x.event) && (!x.sub || x.sub === 'daily')).flatMap((x) => x.solves).filter((x) => x.bt && x.pen !== 'dnf').sort((p, q) => p.ts - q.ts).slice(-100); if (!list.length) return;
  const { analysisOf } = await import('../smart/recon.js'), got = { oll: [], pll: [] };
  for (const x of list) { const a = await analysisOf(x); if (!a) continue; for (const k of ['oll', 'pll']) { const st = a.steps.find((y) => y.kind === k && y.moves); if (st) { const m = k === 'oll' ? /OLL (\d+)/.exec(st.label) : /PLL ([A-Z][a-d]?)$/.exec(st.label); got[k].push({ id: m ? (k === 'oll' ? `oll/OLL ${m[1]}` : `pll/${m[1]} perm`) : null, recog: st.recog, exec: st.exec, total: st.time }); } } await new Promise((r) => setTimeout(r)); }
  for (const k of ['oll', 'pll']) { const g = got[k]; solves[k] = { n: g.length, total: g.length ? g.reduce((p, q) => p + q.total, 0) / g.length : null, by: new Map() }; for (const y of g) if (y.id) { const o = solves[k].by.get(y.id) || []; o.push(y); solves[k].by.set(y.id, o); } }
  sum();
}

// ---------------------------------------------------------------- one case
function showCase(id) {
  const c = set.byId.get(id); if (!c) return; const d = $('caseDialog'); if (rp) { rp.destroy(); rp = null; }
  if (open !== c || !tr) {
    if (tr) tr.destroy(); open = c; const a = mainAlg(c, slotted() ? 0 : null) || mainAlg(c);
    d.innerHTML = `<div class="sd-head"><h2>${esc(c.name)}</h2><button type="button" class="icon-btn" data-x aria-label="Close">✕</button></div><div class="al-live"></div><div class="al-rest"></div>`;
    if (!d.open) d.showModal(); tr = mountTry(d.querySelector('.al-live'), { set, c, alg: a.alg, onTry: marks });
  }
  const t = times(id), st = statusOf(id), list = algsOf(c), r = rec(id) || {}, real = solves && solves[set.id] && solves[set.id].by && solves[set.id].by.get(id);
  const groups = slotted() ? SLOTS.map((n, i) => [n, list.filter((a) => (a.slot ?? 0) === i), i]).filter((g) => g[1].length) : [['', list, null]];
  const row = (a, slot) => { const m = mainAlg(c, slot); return `<div class="al-alg${m && m.alg === a.alg ? ' main' : ''}"><button type="button" class="al-star" data-main="${esc(a.alg)}" data-sl="${slot ?? ''}" aria-label="Use this alg" title="Use this alg">${m && m.alg === a.alg ? '★' : '☆'}</button><button type="button" class="al-code" data-try="${esc(a.alg)}" title="Do this one on your cube"><code>${esc(a.alg)}</code></button>${a.note ? `<small>${esc(a.note)}</small>` : ''}<span data-n="${esc(a.alg)}"></span><button type="button" class="btn ghost sm" data-play="${esc(a.alg)}">Watch</button>${a.own ? `<button type="button" class="icon-btn" data-drop="${esc(a.alg)}" aria-label="Remove">✕</button>` : ''}</div>`; };
  const next = r.due && st !== 'new' ? (r.due <= Date.now() ? 'due now' : `due ${when(r.due)}`) : '';
  d.querySelector('.al-rest').innerHTML = `<div class="al-facts"><div class="al-f1"><div class="seg-ctl">${[['new', 'New'], ['learning', 'Learning'], ['known', 'Known']].map(([k, l]) => `<button type="button" class="${st === k ? 'on' : ''}" data-mark="${k}">${l}</button>`).join('')}</div><button type="button" class="btn primary" data-one>Drill this case</button></div><p>${esc(c.sub)} · comes up 1 in ${Math.round(1 / c.odds)}${next ? ` · ${next}` : ''}${next && (r.lv || 0) < KNOWN ? ' · known after right answers 10 min, 8 h and a day apart' : ''}</p>
      ${t.n ? `<div class="al-nums"><div><b>${sec(t.total)}</b><span>usual</span></div><div><b>${sec(t.best)}</b><span>best</span></div>${t.recog !== null ? `<div><b>${sec(t.recog)}</b><span>seeing it</span></div><div><b>${sec(t.exec)}</b><span>turning it</span></div>` : ''}<div><b>${t.miss}/${t.n}</b><span>missed</span></div>${t.quiz !== null ? `<div><b>${sec(t.quiz)}</b><span>quiz</span></div>` : ''}${real ? `<div><b>${sec(real.reduce((a, b) => a + b.total, 0) / real.length)}</b><span>in ${real.length} solve${real.length > 1 ? 's' : ''}</span></div>` : ''}</div>${dots(r.r || [])}` : ''}</div>
    <div class="al-algs">${groups.map(([n, l, slot]) => `${n ? `<h3>${n}</h3>` : ''}${l.map((a) => row(a, slot)).join('')}`).join('')}</div>
    <form class="al-add"><input type="text" class="text-input" name="alg" placeholder="Add your own alg" aria-label="Add your own alg" autocomplete="off" spellcheck="false" /><button class="btn" type="submit">Add</button></form><p class="al-err" role="status"></p><div class="al-play"></div>`;
  marks();
}
// beside each alg: your turning time from drills, and from trying it just now; the one on the cube is marked
function marks() {
  const d = $('caseDialog'), pa = perAlg(open.id), fast = [...pa].filter(([, x]) => x.n >= 2).sort((a, b) => a[1].exec - b[1].exec)[0];
  for (const e of d.querySelectorAll('[data-n]')) { const a = e.dataset.n, x = pa.get(a), l = tr.tries.get(a); e.textContent = [x && `${sec(x.exec)} ×${x.n}${fast && fast[0] === a && pa.size > 1 ? ' fastest' : ''}`, l && `best now ${sec(Math.min(...l))}`].filter(Boolean).join(' · '); e.closest('.al-alg').classList.toggle('now', a === tr.alg); }
}
function when(t) { const m = (t - Date.now()) / 60e3; return m < 60 ? `in ${Math.max(1, Math.round(m))} min` : m < 1440 ? `in ${Math.round(m / 60)} h` : `in ${Math.round(m / 1440)} days`; }
function dots(r) { const g = r.filter((x) => x[2] !== null && x[5] !== 'q').slice(-30); if (g.length < 3) return ''; const v = g.map((x) => (x[1] || 0) + x[2]), hi = Math.max(...v); return `<div class="al-dots" title="Your last ${g.length} goes">${g.map((x, i) => `<i class="${x[3] ? (x[5] === 's' ? 'shown' : '') : 'miss'}" style="height:${Math.max(6, (100 * v[i]) / hi)}%"><u style="height:${v[i] ? (100 * (x[1] || 0)) / v[i] : 0}%"></u></i>`).join('')}</div>`; }
async function play(alg) {
  const [{ mountReplay }, { playing }] = await Promise.all([import('../smart/replay.js'), import('../smart/play.js')]); if (rp) rp.destroy(); const { alg: base } = splitAuf(alg), o = ori(), state = startFrom(base), turns = []; let t = 500, h = 0;
  for (const tok of base.split(' ')) { const r = reported(tok, h); h = r.end; r.turns.forEach((x) => turns.push({ m: x.m, t })); t += 420; }
  // the turns are in the frame you start in; the 3D cube wants them by the cube's own faces
  const F = 'URFDLB', phys = turns.map((x) => ({ m: F[ORI[o].u2p[F.indexOf(x.m[0])]] + x.m.slice(1), t: x.t })); rp = mountReplay(document.querySelector('.al-play'), playing({ start: toPhysical(state, o), turns: phys, home: o })); document.querySelector('.al-play [data-play]')?.click(); document.querySelector('.al-play').scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- clicks
function drill(cases) { if (!cases.length) return; const d = $('caseDialog'); if (d.open) d.close(); openDrill({ set, cases, onClose: () => paint() }); }
$('sets').addEventListener('click', (e) => { const b = e.target.closest('[data-set]'); if (b) show(b.dataset.set); });
$('sum').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) showCase(b.dataset.open); });
$('bar').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, p = picked();
  if ('drill' in d) drill(p.size ? set.cases.filter((c) => p.has(c.id)) : shownCases()); else if (d.filter) { filter = d.filter; bar(); grid(); } else if ('clear' in d) { A.pick[set.id] = []; save(); bar(); grid(); }
  else if (d.know) { if (d.know === 'new' && !confirm(`Forget your times and progress on ${p.size} case${p.size > 1 ? 's' : ''}? Your own algs stay.`)) return; for (const id of p) mark(id, d.know); A.pick[set.id] = []; save(); paint(); toast(d.know === 'known' ? 'Marked as known' : 'Reset'); }
  else if (d.slot) { const i = +d.slot, s = new Set(A.slots); if (s.has(i) && s.size > 1) s.delete(i); else s.add(i); A.slots = [...s].sort(); save(); bar(); }
});
$('bar').addEventListener('input', (e) => { if (e.target.id === 'find') { find = e.target.value; grid(); const go = $('bar').querySelector('[data-drill]'), p = picked(); if (!p.size) { const n = shownCases().length; go.textContent = `Drill ${n}`; go.disabled = !n; } } });
$('bar').addEventListener('change', (e) => { if (e.target.id === 'cross') { A.cross = e.target.value; save(); grid(); } });
$('grid').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; const p = picked();
  if ('tick' in b.dataset) { const id = b.closest('.al-card').dataset.id; p.has(id) ? p.delete(id) : p.add(id); } else if (b.dataset.sub) { const cs = shownCases().filter((c) => c.sub === b.dataset.sub), all = cs.every((c) => p.has(c.id)); cs.forEach((c) => (all ? p.delete(c.id) : p.add(c.id))); } else if (b.dataset.open) { showCase(b.dataset.open); return; } else return;
  A.pick[set.id] = [...p]; save(); bar(); grid();
});
$('caseDialog').addEventListener('click', (e) => {
  const d = $('caseDialog'); if (e.target === d) { d.close(); return; } const b = e.target.closest('button'); if (!b || !open) return; const x = b.dataset;
  if ('x' in x) d.close(); else if ('one' in x) drill([open]); else if (x.try) { tr.load(x.try); marks(); $('caseDialog').querySelector('.al-live').scrollIntoView({ block: 'nearest' }); } else if (x.mark) { if (x.mark === 'new' && times(open.id).n && !confirm('Forget your times on this case?')) return; mark(open.id, x.mark); showCase(open.id); }
  else if (x.main !== undefined) { setMain(open, x.main, x.sl === '' ? null : +x.sl); showCase(open.id); } else if (x.play) play(x.play); else if (x.drop) { dropOwn(open, x.drop); if (tr.alg === x.drop) tr.load((mainAlg(open, slotted() ? 0 : null) || mainAlg(open)).alg); showCase(open.id); }
});
$('caseDialog').addEventListener('submit', (e) => { e.preventDefault(); const v = checkOwn(set, open, e.target.alg.value), err = $('caseDialog').querySelector('.al-err'); if (!v.ok) { err.textContent = v.why; return; } addOwn(open, v.alg, slotted() ? v.slot : undefined); tr.load(v.alg); showCase(open.id); });
$('caseDialog').addEventListener('close', () => { if (rp) { rp.destroy(); rp = null; } if (tr) { tr.destroy(); tr = null; } open = null; if (set) paint(); });
// #oll opens a set; #case/oll%2FOLL%2033 one case; #drill/<case>,<case> starts drilling straight away (the Stats page links here)
async function fromHash() {
  const [what, rest] = location.hash.slice(1).split('/'), ids = rest ? rest.split(',').map(decodeURIComponent) : [], want = setById(what) ? what : ids.length ? ids[0].split('/')[0] : null;
  if (want && setById(want)) { if (!set || set.id !== want) await show(want); } else if (!set) await show(setById(A.set) ? A.set : 'pll');
  const cs = ids.map((x) => set.byId.get(x)).filter(Boolean); if (what === 'drill' && cs.length) drill(cs); else if (what === 'case' && cs.length) showCase(cs[0].id);
  history.replaceState(null, '', `#${set.id}`); // so the same link works twice
}
document.addEventListener('sync-may', (e) => { if (document.body.classList.contains('al-drilling')) e.preventDefault(); });
document.addEventListener('synced', () => { if (set && set.byId && !$('caseDialog').open && !document.body.classList.contains('al-drilling')) paint(); });
window.addEventListener('hashchange', () => { if (location.hash.slice(1) !== (set && set.id)) fromHash(); });
fromHash();
autoConnect();
