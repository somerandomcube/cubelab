// Shared top bar for every CubeLab page, plus the site settings (theme, archived tools).
// Pages carry an empty <header class="topbar" data-page="…"> and load this module first.
//
// Archived tools stay on disk and keep working when opened directly; they just don't show in
// the nav unless switched on under Settings → Archived tools.

import { touch, PHONE, app } from './phone.js';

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
  { id: 'zbll',    label: 'ZBLL',     href: 'zbll.html',  note: 'All 472 cases, in small lessons with reviews' },
  { id: 'fto',     label: 'FTO Algs', href: 'lbt.html',   note: 'L3T cases with a trainer' },
  { id: 'bld',     label: 'BLD',      href: 'bld.html',   note: 'Memo and solution for any 3×3 or 4×4 scramble' },
  { id: 'pairs',   label: 'Letter pairs', href: 'pairs.html', note: 'Your words, and a trainer for them', phone: true },
];
// on a phone the menu is a row of tabs at the bottom; everything else is behind “More”
const ICON = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const TABS = [
  ['timer', 'Timer', ICON('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.8h5"/>')],
  ['sprint3', 'Sprint', ICON('<path d="M13 2.8 5 13.6h6l-1 7.6 8-10.8h-6z"/>')],
  ['algs', 'Algs', ICON('<path d="M3.8 9.3h16.4M3.8 14.7h16.4M9.3 3.8v16.4M14.7 3.8v16.4"/><rect x="3.8" y="3.8" width="16.4" height="16.4" rx="3"/>')],
  ['stats', 'Stats', ICON('<path d="M5 20v-7M12 20V4M19 20v-11"/>')],
];
const MORE = ICON('<path d="M4 7h16M4 12h16M4 17h16"/>');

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
  document.documentElement.dataset.theme = theme; if (app) app.theme(theme === 'light');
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
const NEWS = '2026-12-31d', NEWS_KEY = 'cubelab.news.v1';
const newsSeen = () => { try { return localStorage.getItem(NEWS_KEY) >= NEWS; } catch { return true; } };
const seeNews = () => { try { localStorage.setItem(NEWS_KEY, NEWS); } catch { /* storage off */ } };
try { if (!Object.keys(localStorage).some((k) => k.startsWith('cubelab.'))) seeNews(); } catch { /* storage off */ }
function openNews() { seeNews(); document.getElementById('navNews')?.remove(); document.querySelector('.tabbar button .nav-badge')?.remove(); document.dispatchEvent(new Event('news-seen')); import('./news.js').then((m) => m.openNews()).catch(() => { /* offline before it was ever loaded */ }); }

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
    <b class="bar-title">${esc(titleOf(page))}</b>
    <nav class="nav" aria-label="Main">
      ${MAIN.filter((a) => !a.phone).map(link).join('')}
      ${extra.length ? `<span class="nav-sep" aria-hidden="true"></span>${extra.map((a) => link(a)).join('')}` : ''}
    </nav>
    <div class="nav-tools">
      ${newsSeen() ? '' : '<button class="nav-new" id="navNews" title="What\'s new on CubeLab">New</button>'}
      <button class="icon-btn" id="navSettings" title="Settings" aria-label="Settings">${GEAR}</button>
    </div>`;
  bar.append(...others); bar.querySelector('#navSettings').addEventListener('click', openSettings); bar.querySelector('#navNews')?.addEventListener('click', openNews);
  edgeFade(bar.querySelector('.nav')); showActive(); tabs(page, extra);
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

// ------------------------------------------------------------------ on a phone: tabs, and the sheet behind “More”

const titleOf = (page) => [...MAIN, ...ARCHIVED].find((x) => x.id === page)?.label || 'CubeLab';
const badgeOf = (id) => (SPRINTS[id] ? sprintBadge(id) : '');
function tabs(page) {
  let bar = document.querySelector('.tabbar');
  if (!bar) { bar = document.createElement('nav'); bar.className = 'tabbar'; bar.setAttribute('aria-label', 'Main'); document.body.append(bar); }
  const here = TABS.some(([id]) => id === page) ? page : 'more';
  bar.innerHTML = TABS.map(([id, label, icon]) => `<a href="${MAIN.find((x) => x.id === id).href}"${id === here ? ' class="on" aria-current="page"' : ''}>${icon}<span>${label}</span>${badgeOf(id)}</a>`).join('')
    + `<button type="button" class="${here === 'more' ? 'on' : ''}" aria-haspopup="dialog">${MORE}<span>More</span>${newsSeen() ? '' : '<span class="nav-badge todo">•</span>'}</button>`;
  bar.querySelector('button').addEventListener('click', openMore);
}
let sheet = null;
const page = () => document.querySelector('header.topbar')?.dataset.page;
/** everything that isn't a tab */
export function openMore() {
  if (!sheet) {
    sheet = document.createElement('dialog'); sheet.className = 'site-dialog sheet'; sheet.setAttribute('aria-label', 'More'); document.body.append(sheet);
    sheet.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act || e.target === sheet || e.target.closest('a')) sheet.close();
      if (act === 'settings') openSettings(); else if (act === 'news') openNews(); else if (act === 'app') openApp(); else if (act === 'devices') { if (page() === 'timer') document.dispatchEvent(new Event('open-devices')); else location.href = 'index.html#devices'; }
    });
  }
  const s = siteSettings(), sub = /\/(pairs|pair-trainer)\.html$/.test(location.pathname) ? 'pairs' : page();
  const row = (a) => `<a class="sh-row${a.id === sub ? ' on' : ''}" href="${a.href}"><b>${esc(a.label)}${badgeOf(a.id)}</b><small>${esc(a.note || '')}</small></a>`;
  const extra = ARCHIVED.filter((a) => s.archived[a.id]);
  sheet.innerHTML = `<div class="sh-body"><div class="sh-rows">${MAIN.filter((a) => a.note).map(row).join('')}${extra.map(row).join('')}</div>
    <div class="sh-rows sh-low"><button type="button" class="sh-row" data-act="devices"><b>Your other devices</b><small>The same times and alg progress on your phone and PC</small></button>
      ${getsApp ? '<button type="button" class="sh-row" data-act="app"><b>Get the app</b><small>Your cube connects by itself and stays connected</small></button>' : ''}
      <button type="button" class="sh-row" data-act="settings"><b>Settings</b><small>Dark or light, and more tools for this menu</small></button>
      <button type="button" class="sh-row" data-act="news"><b>What’s new${newsSeen() ? '' : '<span class="nav-badge todo">•</span>'}</b></button></div></div>`;
  sheet.showModal(); sheet.scrollTop = 0;
}

// ------------------------------------------------------------------ the Android app (tools/android-app)
/** an Android phone, and not in the app already */
export const getsApp = !app && /Android/.test(navigator.userAgent);
export function openApp() {
  const d = document.createElement('dialog'); d.className = 'site-dialog';
  d.innerHTML = `<form method="dialog" class="sd-body"><header class="sd-head"><h2>CubeLab for Android</h2><button class="icon-btn" value="close" aria-label="Close">✕</button></header>
    <p class="sd-note">The same CubeLab, in an app of its own. In a browser you pick your Bluetooth cube again on every page. The app finds it by itself and keeps it.</p>
    <p><a class="btn primary" href="app/CubeLab.apk" download="CubeLab.apk">Download the app</a></p>
    <ol class="sd-note"><li>Open the file when it’s downloaded. It isn’t from the Play Store, so Android asks if this browser may install apps. Allow it.</li><li>Open CubeLab, press the Bluetooth button and allow “Nearby devices”.</li></ol>
    <p class="sd-note"><b>Your times don’t move over by themselves.</b> The app keeps its own. Switch on “Your other devices” here and in the app, and both have the same.</p>
    <p class="sd-note">Android 12 or newer. New versions of CubeLab appear in it by themselves.</p></form>`;
  document.body.append(d); d.addEventListener('close', () => d.remove()); d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); d.showModal();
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
  for (const a of document.querySelectorAll(`.nav-link[href="${id}.html"], .tabbar a[href="${id}.html"]`)) { a.querySelector('.nav-badge')?.remove(); a.insertAdjacentHTML('beforeend', sprintBadge(id)); }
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
