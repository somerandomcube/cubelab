// 1L3T view: the 179 cases of mihlefeld's FTO L3T Trainer (names, diagrams, algs, read
// live), ordered like Canyon Pettitt's "1 Look Last 3 Triples Tutorial" YouTube playlist.

import { $, esc, fetchCached, loadSettings, bindToggles, studyList, learnBtn, setupHtml, PROGRESS, chipsHtml } from './common.js';

const BASE = 'https://mihlefeld.github.io/Alg-Trainers/FTO-L3T-Trainer/';
// serve.py proxies the trainer under /alg-trainers/, so it shares this page's origin and its
// localStorage. SEL_KEY is the trainer's own selection key (a JSON array of case ids).
const LOCAL_TRAINER = '/alg-trainers/FTO-L3T-Trainer/index.html';
const PUBLIC_TRAINER = `${BASE}index.html`;
const SEL_KEY = 'octaminxL3TSelection';
const video = (id) => `https://www.youtube.com/watch?v=${id}&list=PLYSbPgcNi26o`;
export const INTRO_VIDEO = video('bdBnZ48itRU');

// Playlist order. Each part covers the trainer groups whose name starts with its OLP letters
// ("T-even/Even TCP", "X-odd", …). `at` = second where each case starts in that part's video:
// the author's own description timestamps for the first case of each subgroup, otherwise read
// off the case label the video overlays (YouTube storyboard frames, so ±2–5 s, erring early).
const PARTS = [
  {
    title: 'OLP T / TCP', letters: ['T'], video: 'KFt22lUPaiU',
    at: { 'Ts0': 7, 'Ts+': 36, 'Ts-': 51, 'Tc0': 69, 'Tc+': 86, 'Tc-': 101, 'Ta0': 124, 'Ta-': 136, 'Ta+': 156, 'Tb0': 175, 'Tb+': 196, 'Tb-': 211, 'Tr0': 225, 'Tr+': 241, 'Tr-': 261, 'Tl0': 280, 'Tl+': 296, 'Tl-': 316 },
  },
  {
    title: 'OLP X', letters: ['X'], video: 'B8VT_TR5wTc',
    at: { 'Xs0': 11, 'Xs+': 29, 'Xs-': 47, 'Xb0': 60, 'Xb+': 79, 'Xb-': 95 },
  },
  {
    title: 'OLP Y', letters: ['Y'], video: 'B8VT_TR5wTc', // same video as X
    at: { 'Ys0': 108, 'Ys+': 129, 'Ys-': 145, 'Yb0': 158, 'Yb+': 179, 'Yb-': 193 },
  },
  {
    title: 'OLP O', letters: ['O'], video: 'M7h-ioRlZb8',
    at: { 'Os+': 11, 'Os-': 27, 'Oc0': 40, 'Oc+': 59, 'Oc-': 71, 'Oa0': 92, 'Oa-': 107, 'Oa+': 119, 'Ob0': 137, 'Ob+': 155, 'Ob-': 169 },
  },
  {
    title: 'OLP V', letters: ['V'], video: '7GeflVJxRxQ',
    at: { 'Vs0': 6, 'Vs+': 23, 'Vs-': 41, 'Vc0': 65, 'Vc+': 89, 'Vc-': 109, 'Va0': 125, 'Va+': 143, 'Va-': 161, 'Vb0': 180, 'Vb+': 199, 'Vb-': 217 },
  },
  {
    title: 'OLP Q', letters: ['Q'], video: '34McEBhg_jY',
    at: { 'Qs0': 7, 'Qs+': 26, 'Qs-': 41, 'Qc0': 57, 'Qc+': 71, 'Qc-': 91, 'Qa0': 104, 'Qa+': 121, 'Qa-': 136, 'Qb0': 153, 'Qb+': 176, 'Qb-': 191, 'Qr0': 206, 'Qr+': 221, 'Qr-': 241, 'Ql0': 260, 'Ql+': 276, 'Ql-': 296 },
  },
  {
    title: 'OLP W', letters: ['W'], video: '_wNlk98b3dU',
    at: { 'Ws0': 7, 'Ws+': 26, 'Ws-': 46, 'Wc0': 65, 'Wc+': 81, 'Wc-': 101, 'Wa0': 119, 'Wa+': 141, 'Wa-': 156, 'Wb0': 176, 'Wb+': 196, 'Wb-': 211, 'Wr0': 230, 'Wr+': 251, 'Wr-': 266, 'Wl0': 287, 'Wl+': 306, 'Wl-': 326 },
  },
  {
    title: 'OLP B', letters: ['B'], video: 'nYRy_9YvIhU',
    at: { 'Bs0': 7, 'Bs+': 26, 'Bs-': 41, 'Bc0': 58, 'Bc+': 71, 'Bc-': 91, 'Ba0': 110, 'Ba+': 126, 'Ba-': 146, 'Bb0': 161, 'Bb+': 181, 'Bb-': 196, 'Br0': 214, 'Br+': 231, 'Br-': 246, 'Bl0': 266, 'Bl+': 281, 'Bl-': 301 },
  },
  {
    title: 'OLP J', letters: ['J'], video: 'lr5DYUps0vk',
    at: { 'Js0': 21, 'Js+': 41, 'Js-': 56, 'Jc0': 73, 'Jc+': 86, 'Jc-': 106, 'Ja0': 122, 'Ja+': 136, 'Ja-': 156, 'Jb0': 172, 'Jb+': 191, 'Jb-': 206, 'Jr0': 220, 'Jr+': 236, 'Jr-': 251, 'Jl0': 270, 'Jl+': 291, 'Jl-': 306 },
  },
  {
    title: 'OLP L', letters: ['L'], video: 'NJEsAPWXD08',
    at: { 'Ls0': 7, 'Ls+': 26, 'Ls-': 41, 'Lc0': 59, 'Lc+': 76, 'Lc-': 96, 'La0': 113, 'La+': 131, 'La-': 146, 'Lb0': 168, 'Lb+': 186, 'Lb-': 201, 'Lr0': 221, 'Lr+': 236, 'Lr-': 251, 'Ll0': 271, 'Ll+': 286, 'Ll-': 301 },
  },
  {
    title: 'OLP Z', letters: ['Z'], video: '8k9SzvIBb3Q',
    at: { 'Zs0': 7, 'Zs+': 26, 'Zs-': 46, 'Zc0': 66, 'Zc+': 86, 'Zc-': 101, 'Za0': 117, 'Za+': 131, 'Za-': 151, 'Zb0': 173, 'Zb+': 191, 'Zb-': 211, 'Zr0': 229, 'Zr+': 251, 'Zr-': 266, 'Zl0': 283, 'Zl+': 301, 'Zl-': 316 },
  },
  {
    title: 'OLP S', letters: ['S'], video: 'bB2xIQcakkc',
    at: { 'Ss0': 9, 'Ss+': 31, 'Ss-': 46, 'Sc0': 71, 'Sc+': 91, 'Sc-': 111, 'Sa0': 133, 'Sa+': 156, 'Sa-': 171, 'Sb0': 194, 'Sb+': 211, 'Sb-': 231, 'Sr0': 249, 'Sr+': 266, 'Sr-': 286, 'Sl0': 305, 'Sl+': 326, 'Sl-': 341 },
  },
].map((p, i, all) => ({
  ...p,
  n: new Set(all.slice(0, i + 1).map((q) => q.video)).size, // the video's number in the playlist
  domId: `olp-${p.letters.join('')}`,
  short: p.letters.join(' & '),
}));

const clock = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;

// Where a case is taught: { part, t } or null.
function lessonOf(name) {
  const part = PARTS.find((p) => name in p.at);
  return part ? { part, t: part.at[name] } : null;
}

const [settings, save] = loadSettings('cubelab.l3t.v1', { learned: [], hide: false, compact: false, open: {} });

let list = null;
let cases = {};
let svgOf = {};

const algText = (a) => a.replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ trainer selection

// Without a stored selection the trainer falls back to its own default (cases 1 and 2).
try { if (localStorage.getItem(SEL_KEY) == null) localStorage.setItem(SEL_KEY, '[]'); } catch { /* ignore */ }
let selected = readSelection();

function readSelection() {
  try { return new Set(JSON.parse(localStorage.getItem(SEL_KEY) || '[]').map(Number)); } catch { return new Set(); }
}

function writeSelection() {
  try { localStorage.setItem(SEL_KEY, JSON.stringify([...selected].sort((a, b) => a - b))); } catch { /* ignore */ }
  const w = trainerWindow();
  if (w) {
    w.loadSelection(); // the trainer keeps its own copy in memory; reload it from storage
    if (w.history.state === 'select') w.renderSelection();
  }
  refreshSelection();
}

function refreshSelection() {
  for (const card of $('l3tSets').querySelectorAll('.case')) {
    const on = selected.has(Number(card.dataset.n));
    card.classList.toggle('selected', on);
    card.querySelector('.train-btn').setAttribute('aria-pressed', String(on));
  }
  for (const btn of $('l3tSets').querySelectorAll('.group-sel')) {
    const all = btn.dataset.cases.split(',').every((n) => selected.has(Number(n)));
    btn.textContent = all ? 'Deselect group' : 'Select group';
  }
  $('selCount').textContent = selected.size;
  for (const b of document.querySelectorAll('#l3tTrainBar [data-mode]')) b.disabled = !selected.size;
}

// The embedded trainer's window once it has finished starting up (same-origin only), else null.
function trainerWindow() {
  try {
    const w = $('trainerFrame').contentWindow;
    return w && typeof w.changeMode === 'function' && w.history.state != null ? w : null;
  } catch { return null; }
}

let trainerUrl = null;

// Opens the trainer view's iframe; mode 'train' (random) or 'recap' (each case once) jumps
// straight into drilling the current selection.
export async function showTrainer(mode) {
  init(); // the alg peek needs the 1L3T case data
  const f = $('trainerFrame');
  if (!trainerUrl) {
    const local = await fetch(`/alg-trainers/FTO-L3T-Trainer/algsinfo.js`).then((r) => r.ok, () => false);
    trainerUrl = local ? LOCAL_TRAINER : PUBLIC_TRAINER;
    $('trainerLink').href = `${trainerUrl}?select`;
    $('trainerActions').hidden = !local;
    $('trainerNote').textContent = local
      ? 'mihlefeld\'s FTO L3T Trainer. It shares its case selection with the 1L3T tab both ways. '
        + 'Forgot an alg? Press A (or Shift+A for the case you just solved).'
      : 'mihlefeld\'s FTO L3T Trainer, loaded from its own site, so selections made on the 1L3T tab can\'t reach it '
        + '(its own H key still shows the alg). Restart serve.py (python serve.py) to enable the shared selection.';
  }
  const w = trainerWindow();
  if (w) {
    if (mode) { w.loadSelection(); w.changeMode(mode); }
    w.focus(); // so the spacebar reaches its timer
  } else if (mode || !f.getAttribute('src')) {
    f.onload = () => { f.contentWindow.focus(); hookTrainerKeys(); };
    f.src = `${trainerUrl}?${mode || 'select'}`;
  }
}

// A / Shift+A pressed inside the (same-origin) trainer open the alg peek. Capture phase, so
// the trainer never sees the key; while its timer runs every key belongs to it (stops it).
function hookTrainerKeys() {
  let w;
  try { w = $('trainerFrame').contentWindow; if (!w.document || w.cubelabKeys) return; } catch { return; }
  w.cubelabKeys = true;
  w.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyA' || e.repeat || w.running || w.dialogOpen || e.target.closest?.('input, textarea')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openAlgPanel(e.shiftKey ? 'prev' : 'now');
  }, true);
}

const diagramImg = (c, svg) => (svg
  ? `<img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}" alt="${esc(c.name)}" loading="lazy" />`
  : '');

function algItems(id, c) {
  const lesson = lessonOf(c.name);
  const play = (i) => (lesson
    ? `<button class="play-btn" data-n="${id}" data-alg="${i}" title="Watch ${esc(c.name)} in Part ${lesson.part.n} (${clock(lesson.t)})">▶ ${clock(lesson.t)}</button>`
    : '');
  const fixed = (i) => (c.fixedAlgs?.[i]
    ? `<span class="alt fixed" title="${esc(`Corrected here, not in the trainer's source:\n${c.fixNote}`)}">fixed</span>`
    : '');
  return c.a.map((a, i) => `<li><span class="alg-text">${i ? '<span class="alt">alt</span>' : ''}${fixed(i)}${esc(algText(a))}</span>${play(i)}</li>`).join('');
}

function caseCard(id, c, svg) {
  return `<article class="case" data-n="${id}">
    <div class="case-top">
      <span class="case-num">${esc(c.name)}</span>
      <button class="train-btn" data-n="${id}" aria-pressed="false" title="Drill this case in the trainer">Train</button>
      ${learnBtn(id)}
    </div>
    <div class="diagram">${diagramImg(c, svg)}</div>
    ${setupHtml(c.s)}
    <ol class="algs">${algItems(id, c)}</ol>
  </article>`;
}

function render(info, svgs) {
  // Trainer groups in case-id order (even before odd), then dealt out to playlist parts.
  const groups = new Map();
  for (const [id, c] of Object.entries(info).sort((a, b) => a[0] - b[0])) {
    if (!groups.has(c.group)) groups.set(c.group, []);
    groups.get(c.group).push(Number(id));
  }
  const parts = PARTS.map((p) => ({ ...p, groups: [] }));
  const other = { title: 'Other', letters: [], domId: 'olp-other', short: 'Other', groups: [] };
  for (const [name, ids] of groups) {
    const part = parts.find((p) => p.letters.includes(name[0])) || other;
    part.groups.push({ name, ids });
  }
  for (const p of parts) p.groups.sort((a, b) => p.letters.indexOf(a.name[0]) - p.letters.indexOf(b.name[0]) || a.ids[0] - b.ids[0]);
  if (other.groups.length) parts.push(other);

  $('l3tSets').innerHTML = parts.map((p) => {
    const open = settings.open[p.domId] ?? true;
    const body = p.groups.map((g) => `<div class="group" data-cases="${g.ids.join(',')}">
        <div class="group-head"><h3>${esc(g.name)}</h3><span class="nums">${g.ids.length} cases</span>
          <button class="group-sel" data-cases="${g.ids.join(',')}">Select group</button></div>
        <div class="group-done">✓ All learned</div>
        <div class="case-grid">${g.ids.map((id) => caseCard(id, info[id], svgs[id])).join('')}</div>
      </div>`).join('');
    const watch = p.video ? `<a class="watch" href="${video(p.video)}" target="_blank" rel="noopener">▶ Part ${p.n} video</a>` : '';
    return `<details class="tier" id="${p.domId}" ${open ? 'open' : ''}>
      <summary class="tier-head">
        <h2>${esc(p.title)}</h2>
        ${p.video ? `<span class="tier-rank" style="background:#3b4a6b">Part ${p.n}</span>` : ''}
        ${watch}
        ${PROGRESS}
      </summary>
      ${body}
    </details>`;
  }).join('');

  $('l3tNav').innerHTML = chipsHtml(parts);
  list.show(parts.map((p) => ({ domId: p.domId, cases: p.groups.flatMap((g) => g.ids) })));
  cases = info;
  svgOf = svgs;
  refreshSelection();
  $('l3tTrainBar').hidden = false;
  return Object.keys(info).length;
}

// ------------------------------------------------------------------ tutorial overlay

function openVideo(id, algIndex) {
  const c = cases[id];
  const lesson = c && lessonOf(c.name);
  if (!lesson) return;
  const { part, t } = lesson;
  $('videoCase').src = $('l3tSets').querySelector(`.case[data-n="${id}"] img`)?.src || '';
  $('videoTitle').textContent = c.name;
  $('videoMeta').textContent = `Part ${part.n} · ${part.title} · from ${clock(t)}`;
  $('videoAlg').textContent = algText(c.a[algIndex] ?? c.a[0]);
  $('videoOpen').href = `https://www.youtube.com/watch?v=${part.video}&t=${t}s`;
  $('videoFrame').src = `https://www.youtube-nocookie.com/embed/${part.video}?start=${t}&autoplay=1&rel=0`;
  $('videoModal').hidden = false;
  syncModalOpen();
  $('videoClose').focus();
}

function closeVideo() {
  if ($('videoModal').hidden) return false;
  $('videoModal').hidden = true;
  $('videoFrame').src = 'about:blank'; // unloads the player so it stops
  syncModalOpen();
  if (!$('algModal').hidden) $('algClose').focus();
  return true;
}

const syncModalOpen = () => document.body.classList.toggle('modal-open', !$('videoModal').hidden || !$('algModal').hidden);

// ------------------------------------------------------------------ alg peek (trainer view)

// which: 'now' = the case whose scramble the trainer is showing, 'prev' = the one just solved.
function openAlgPanel(which) {
  const w = trainerWindow();
  const id = w && (which === 'prev' ? w.lastCase : w.currentCase);
  const c = cases[id];
  $('algTitle').textContent = c ? c.name : (which === 'prev' ? 'No previous case yet' : 'No case yet');
  $('algMeta').textContent = c ? `${which === 'prev' ? 'case you just solved' : 'scramble on screen'} · ${c.group}` : '';
  $('algBody').innerHTML = c
    ? `<div class="diagram">${diagramImg(c, svgOf[id])}</div>
       <div class="alg-panel-text">${setupHtml(c.s)}<ol class="algs">${algItems(id, c)}</ol></div>`
    : `<p class="hint">${Object.keys(cases).length ? 'Press Train or Recap first: the trainer picks a case when it shows a scramble.' : 'Case data is still loading.'}</p>`;
  $('algModal').hidden = false;
  syncModalOpen();
  $('algClose').focus();
}

function closeAlgPanel() {
  if ($('algModal').hidden) return false;
  $('algModal').hidden = true;
  syncModalOpen();
  trainerWindow()?.focus(); // back to the trainer so space starts the timer again
  return true;
}

// Corrections to the trainer's data (l3t-fixes.json, made and checked in the FTO simulator by
// fto_method/l3t_check/make_fixes.py): alts that don't solve their case, alts whose opening
// AUF assumes another angle than the main alg, and Setups that give the case a U off the main
// alg's angle. Each applies only while the trainer still serves the data it was made against.
// serve.py applies the same file to the embedded trainer.
async function loadFixes() {
  try {
    const res = await fetch(new URL('./l3t-fixes.json', import.meta.url), { cache: 'no-cache' });
    return res.ok ? (await res.json()).cases || {} : {};
  } catch { return {}; }
}

function applyFixes(info, fixes) {
  for (const [id, f] of Object.entries(fixes)) {
    const c = info[id];
    if (!c || c.s !== f.was.s || JSON.stringify(c.a) !== JSON.stringify(f.was.a)) continue;
    c.fixedAlgs = f.a.map((a) => !f.was.a.includes(a));
    c.fixNote = f.why.filter((w) => w.startsWith('alt')).join('\n');
    c.a = f.a;
    c.s = f.s;
  }
  return info;
}

async function load() {
  $('l3tStatus').className = 'lbt-status';
  $('l3tStatus').textContent = 'Loading cases from the L3T trainer…';
  try {
    const [info, svgs, fixes] = await Promise.all([
      ...['algs_info.json', 'combined.json'].map((f) => fetchCached(BASE + f, 'cubelab-l3t')),
      loadFixes(),
    ]);
    const n = render(applyFixes(JSON.parse(info.text), fixes), JSON.parse(svgs.text));
    $('l3tStatus').textContent = '';
    const cachedAt = info.cachedAt || svgs.cachedAt;
    $('l3tInfo').textContent = `${n} cases`
      + (cachedAt ? ` · offline: showing the copy saved ${new Date(cachedAt).toLocaleString()}` : '');
  } catch (err) {
    $('l3tStatus').className = 'lbt-status error';
    $('l3tStatus').innerHTML = `Couldn't load the L3T trainer data: ${esc(err.message)}<br>`
      + '<button class="btn" id="l3tRetry">Retry</button>';
    $('l3tRetry').addEventListener('click', load);
  }
}

let loading = null;

// Idempotent; resolves once the first load attempt has finished.
export function init() {
  if (loading) return loading;
  bindToggles($('view-l3t'), settings, save, [['l3tHide', 'hide', 'hide-learned'], ['l3tCompact', 'compact', 'compact']]);
  list = studyList({ name: 'l3t', root: $('l3tSets'), nav: $('l3tNav'), settings, save });
  $('l3tSets').addEventListener('click', (e) => {
    const play = e.target.closest('.play-btn');
    if (play) openVideo(Number(play.dataset.n), Number(play.dataset.alg));
    const train = e.target.closest('.train-btn');
    if (train) {
      const n = Number(train.dataset.n);
      if (!selected.delete(n)) selected.add(n);
      writeSelection();
    }
    const group = e.target.closest('.group-sel');
    if (group) {
      const ids = group.dataset.cases.split(',').map(Number);
      const all = ids.every((n) => selected.has(n));
      for (const n of ids) { if (all) selected.delete(n); else selected.add(n); }
      writeSelection();
    }
  });
  $('selLearned').addEventListener('click', () => {
    for (const n of settings.learned) selected.add(n);
    writeSelection();
  });
  $('selClear').addEventListener('click', () => { selected.clear(); writeSelection(); });
  // Picks made inside the trainer (same origin, other document) arrive as storage events.
  window.addEventListener('storage', (e) => {
    if (e.key !== SEL_KEY) return;
    selected = readSelection();
    refreshSelection();
  });
  // Esc only reaches us while focus is outside the player; the backdrop and ✕ always work.
  $('videoClose').addEventListener('click', closeVideo);
  $('videoModal').addEventListener('click', (e) => { if (e.target === $('videoModal')) closeVideo(); });
  $('algClose').addEventListener('click', closeAlgPanel);
  $('algModal').addEventListener('click', (e) => {
    if (e.target === $('algModal')) closeAlgPanel();
    const play = e.target.closest('.play-btn');
    if (play) openVideo(Number(play.dataset.n), Number(play.dataset.alg));
  });
  $('algNow').addEventListener('click', () => openAlgPanel('now'));
  $('algPrev').addEventListener('click', () => openAlgPanel('prev'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!closeVideo()) closeAlgPanel(); return; }
    if (e.code === 'KeyA' && !e.repeat && !$('view-trainer').hidden && $('algModal').hidden && $('videoModal').hidden
      && !$('trainerActions').hidden && !e.target.closest('input, textarea')) openAlgPanel(e.shiftKey ? 'prev' : 'now');
  });
  return (loading = load());
}
