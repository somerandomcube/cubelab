// Shared top bar for every CubeLab page, plus the site settings (theme, archived tools).
// Pages carry an empty <header class="topbar" data-page="…"> and load this module first.
//
// Archived tools stay on disk and keep working when opened directly; they just don't show in
// the nav unless switched on under Settings → Archived tools.

const KEY = 'cubelab.site.v1';

export const ARCHIVED = [
  { id: 'match',       label: 'Match',         href: 'match.html',        note: 'Race someone 1v1, here or online' },
  { id: 'roadmap',     label: 'Roadmap',       href: 'roadmap.html',      note: 'Goals and checklists for every event' },
  { id: 'sprint',      label: 'BLD Sprint',    href: 'sprint.html',       note: 'Daily 3BLD, 4BLD and FTO sessions up to the Pretoria comp' },
  { id: 'recon',       label: 'Reconstruct',   href: 'index.html#recon',  note: 'Replay a solve and type its reconstruction' },
  { id: 'solver',      label: '3×3 Solver',    href: 'index.html#solver', note: 'Kociemba two-phase sticker solver' },
  { id: 'camera',      label: 'Camera Cube',   href: 'camera.html',       note: 'Webcam move tracking and camera reconstructions', quiet: true },
  { id: 'record',      label: 'Record',        href: 'record.html',       note: 'Film solves with a Bluetooth cube, for Camera Cube to learn from', quiet: true },
  { id: 'ftoLab',      label: 'FTO Lab',       href: 'fto.html',          note: 'Bencisco solver and 3D FTO viewer' },
  { id: 'ftoSolver',   label: 'FTO Solver',    href: 'fto-solver.html',   note: 'Optimal partial-state FTO solver' },
  { id: 'ftoPractice', label: 'FTO Practice',  href: 'fto-practice.html', note: 'Split timer for single Bencisco stages' },
  { id: 'lbt',         label: 'LBT list',      href: 'lbt.html?view=lbt', note: 'Zach Wegner\'s LBT cases on the FTO Algs page' },
  { id: 'memo',        label: 'Memo Trainer',  href: 'memo.html',         note: 'Timed BLD memo drills' },
  { id: 'speffz',      label: 'Speffz',        href: 'speffz.html',       note: 'Speffz lettering trainer on the BLD pages' },
];

const MAIN = [
  { id: 'timer',   label: 'Timer',    href: 'index.html' },
  { id: 'sprint3', label: '3×3 Sprint', href: 'sprint3.html' },
  { id: 'stats',   label: 'Stats',    href: 'stats.html' },
  { id: 'algs',    label: 'Algs',     href: 'algs.html' },
  { id: 'hands',   label: 'Hands',    href: 'hands.html' },
  { id: 'zbll',    label: 'ZBLL',     href: 'zbll.html' },
  { id: 'fto',     label: 'FTO Algs', href: 'lbt.html' },
  { id: 'bld',     label: 'BLD',      href: 'bld.html' },
];

const DEFAULTS = { theme: 'dark', archived: {} };

/** In the menu by themselves where they are of use: Camera Cube once it has found your cube in this browser, Record in a browser
 *  that has had a Bluetooth cube too. Settings can still switch them off. */
const auto = (s) => { const has = (p) => Object.keys(localStorage).some((k) => k.startsWith(p)); return { camera: has('cubelab.camera.calibration'), record: has('cubelab.smart.mac.') && (has('cubelab.camera.') || !!(s.archived && s.archived.camera)) }; };
export function siteSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULTS, ...s, archived: { ...auto(s), ...(s.archived || {}) } };
  } catch { return { ...DEFAULTS, archived: {} }; }
}

function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage off */ }
  document.dispatchEvent(new CustomEvent('site-settings', { detail: s }));
}

export const archivedOn = (id) => !!siteSettings().archived[id];

export function applyTheme(theme = siteSettings().theme) {
  document.documentElement.dataset.theme = theme;
}
applyTheme();

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const LOGO = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="6" height="6" rx="1.6"/><rect x="9" y="2" width="6" height="6" rx="1.6" opacity=".55"/><rect x="16" y="2" width="6" height="6" rx="1.6" opacity=".3"/><rect x="2" y="9" width="6" height="6" rx="1.6" opacity=".55"/><rect x="9" y="9" width="6" height="6" rx="1.6"/><rect x="16" y="9" width="6" height="6" rx="1.6" opacity=".55"/><rect x="2" y="16" width="6" height="6" rx="1.6" opacity=".3"/><rect x="9" y="16" width="6" height="6" rx="1.6" opacity=".55"/><rect x="16" y="16" width="6" height="6" rx="1.6"/></svg>`;
const GEAR = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;

// today's progress on a Sprint page (written by that page; days turn over at 04:00); the BLD one ends with the comp
const SPRINTS = { sprint: ['cubelab.sprint.v1', 'BLD session'], sprint3: ['cubelab.sprint3.v1', '3×3 session'] };
function sprintBadge(id) {
  try {
    const d = new Date(Date.now() - 4 * 3600e3);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (id === 'sprint' && k > '2027-01-02') return '';
    const [key, name] = SPRINTS[id], sum = JSON.parse(localStorage.getItem(key) || '{}').days?.[k]?.summary;
    if (!sum || sum.any === false) return `<span class="nav-badge todo" title="Today's ${name} hasn't started">•</span>`;
    return sum.done >= sum.total
      ? `<span class="nav-badge ok" title="Today's ${name} is done">✓</span>`
      : `<span class="nav-badge" title="Today's ${name}">${sum.done}/${sum.total}</span>`;
  } catch { return ''; }
}

// where the menu is wider than the screen, the page you're on is in view
function showActive() {
  const nav = document.querySelector('.topbar .nav'), a = nav?.querySelector('.active'); if (!a) return;
  const n = nav.getBoundingClientRect(), r = a.getBoundingClientRect();
  nav.scrollLeft += r.left + r.width / 2 - n.left - n.width / 2;
}
addEventListener('load', showActive); // once more when every button is in the bar
/** a row that scrolls sideways fades out at an end where there is more of it (instead of a scrollbar) */
export function edgeFade(n) {
  const go = () => { const over = n.scrollWidth - n.clientWidth; n.classList.toggle('more-l', n.scrollLeft > 4); n.classList.toggle('more-r', over - n.scrollLeft > 4); };
  n.classList.add('fade-x'); n.addEventListener('scroll', go, { passive: true }); new ResizeObserver(go).observe(n); new MutationObserver(go).observe(n, { childList: true, subtree: true }); go();
}

// "New" in the bar until it is opened once, for people who have been here before (js/news.js has the list); a first visit starts without.
// The date of the newest news; a second lot on the same day gets a letter after it
const NEWS = '2026-12-31', NEWS_KEY = 'cubelab.news.v1';
const newsSeen = () => { try { return localStorage.getItem(NEWS_KEY) >= NEWS; } catch { return true; } };
const seeNews = () => { try { localStorage.setItem(NEWS_KEY, NEWS); } catch { /* storage off */ } };
try { if (!Object.keys(localStorage).some((k) => k.startsWith('cubelab.'))) seeNews(); } catch { /* storage off */ }
function openNews() { seeNews(); document.getElementById('navNews')?.remove(); document.dispatchEvent(new Event('news-seen')); import('./news.js').then((m) => m.openNews()).catch(() => { /* offline before it was ever loaded */ }); }

function render() {
  const bar = document.querySelector('header.topbar');
  if (!bar) return;
  const page = bar.dataset.page || '';
  const s = siteSettings();
  const extra = ARCHIVED.filter((a) => s.archived[a.id] && a.id !== 'lbt' && a.id !== 'speffz');
  const link = (it) => {
    const on = it.id === page;
    const badge = SPRINTS[it.id] ? sprintBadge(it.id) : '';
    return `<a class="nav-link${on ? ' active' : ''}" href="${it.href}"${on ? ' aria-current="page"' : ''}>${esc(it.label)}${badge}</a>`;
  };
  const others = [...bar.querySelectorAll(':scope > .qp')]; // the Pair button is another module's (js/pairs/quick.js)
  bar.innerHTML = `
    <a class="brand" href="index.html" aria-label="CubeLab home">${LOGO}<span>CubeLab</span></a>
    <nav class="nav" aria-label="Main">
      ${MAIN.map(link).join('')}
      ${extra.length ? `<span class="nav-sep" aria-hidden="true"></span>${extra.map((a) => link(a)).join('')}` : ''}
    </nav>
    <div class="nav-tools">
      ${newsSeen() ? '' : '<button class="nav-new" id="navNews" title="What\'s new on CubeLab">New</button>'}
      <button class="icon-btn" id="navSettings" title="Settings" aria-label="Settings">${GEAR}</button>
    </div>`;
  bar.append(...others); bar.querySelector('#navSettings').addEventListener('click', openSettings); bar.querySelector('#navNews')?.addEventListener('click', openNews);
  edgeFade(bar.querySelector('.nav')); showActive();
  // archived sub-pages linked from page-level menus (BLD: Speffz)
  for (const a of document.querySelectorAll('.size-switch a[href="speffz.html"]')) a.hidden = !s.archived.speffz;
  // an archived page opened directly says so
  const own = ARCHIVED.find((x) => x.id === page);
  if (own && !own.quiet && !s.archived[own.id] && !document.querySelector('.archived-note')) {
    const note = document.createElement('div');
    note.className = 'archived-note';
    note.innerHTML = `${esc(own.label)} is archived. It still works; switch it on in <button type="button">Settings</button> to show it in the menu.`;
    note.querySelector('button').addEventListener('click', openSettings);
    bar.after(note);
  } else if (own && s.archived[own.id]) document.querySelector('.archived-note')?.remove();
}

// ------------------------------------------------------------------ settings dialog

let dlg = null;

function openSettings() {
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'site-dialog';
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  }
  const s = siteSettings();
  dlg.innerHTML = `
    <form method="dialog" class="sd-body">
      <header class="sd-head"><h2>Settings</h2><button class="icon-btn" value="close" aria-label="Close">✕</button></header>
      <section class="sd-sec">
        <h3>Appearance</h3>
        <div class="seg-ctl" role="radiogroup" aria-label="Theme">
          ${['dark', 'light'].map((t) => `<label><input type="radio" name="theme" value="${t}" ${s.theme === t ? 'checked' : ''}/><span>${t[0].toUpperCase() + t.slice(1)}</span></label>`).join('')}
        </div>
      </section>
      <section class="sd-sec">
        <h3>Archived tools</h3>
        <p class="sd-note">These are hidden from the site but still here. Switch one on to bring it back into the menu.</p>
        <div class="sd-list">
          ${ARCHIVED.map((a) => `
            <label class="sd-row">
              <span><b>${esc(a.label)}</b><small>${esc(a.note)}</small></span>
              <input type="checkbox" class="switch" data-id="${a.id}" ${s.archived[a.id] ? 'checked' : ''}/>
            </label>`).join('')}
        </div>
      </section>
      <p class="sd-note">Scrambles and puzzle images by <a href="https://js.cubing.net" target="_blank" rel="noopener">cubing.js</a>.
        L3T cases from <a href="https://github.com/mihlefeld/Alg-Trainers" target="_blank" rel="noopener">mihlefeld's FTO L3T Trainer</a> (GPL-3.0).
        Everything you save stays in this browser, unless you switch sync on.</p>
      <p class="sd-note"><button type="button" class="linkish" id="sdNews">What's new on CubeLab</button></p>
    </form>`;
  dlg.querySelector('#sdNews').addEventListener('click', () => { dlg.close(); openNews(); });
  dlg.querySelectorAll('input[name="theme"]').forEach((r) => r.addEventListener('change', () => {
    const cur = siteSettings(); cur.theme = r.value; saveSettings(cur); applyTheme(r.value);
  }));
  dlg.querySelectorAll('input[data-id]').forEach((c) => c.addEventListener('change', () => {
    const cur = siteSettings(); cur.archived[c.dataset.id] = c.checked; saveSettings(cur); render();
  }));
  dlg.showModal();
}

export { openSettings };

window.addEventListener('storage', (e) => { if (e.key === KEY) { applyTheme(); render(); } if (Object.values(SPRINTS).some(([k]) => k === e.key)) render(); });
for (const id of Object.keys(SPRINTS)) document.addEventListener(`${id}-changed`, () => {
  const a = document.querySelector(`.nav-link[href="${id}.html"]`);
  if (!a) return;
  a.querySelector('.nav-badge')?.remove();
  a.insertAdjacentHTML('beforeend', sprintBadge(id));
});

render();

// a page that stayed blank earlier says so here, with where it stopped (its recorder is in every head)
try { if (Object.keys(localStorage).some((k) => k.startsWith('cubelab.start.'))) addEventListener('load', () => setTimeout(() => import('./start.js').then((m) => m.sayBlanks()).catch(() => { /* offline */ }), 1500)); } catch { /* storage off */ }

// times and alg progress on every device (js/sync), once it's switched on
try { if (localStorage.getItem('cubelab.times.sync.v1') && ['timer', 'sprint3', 'stats', 'algs', 'match'].includes(document.querySelector('header.topbar')?.dataset.page)) import('./sync/times.js').then((m) => m.start()).catch(() => { /* sync is optional */ }); } catch { /* storage off */ }

// the site stays on this device (sw.js): opens at once, works offline, never waits for a dead connection.
// Only on the published site: on localhost it would get in the way of editing ('cubelab.sw.test' is for tools/site)
try {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || localStorage.getItem('cubelab.sw.test'))) addEventListener('load', () => setTimeout(async () => {
    try { await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)); const r = await navigator.serviceWorker.ready; setTimeout(() => r.active.postMessage('warm'), 3000); } catch { /* private window, or storage full: the site works without it */ }
  }, 1000));
} catch { /* storage off */ }
