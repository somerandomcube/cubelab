// Shared pieces of the FTO alg study page: fetching, settings, and the "study list"
// behaviour both the LBT and 1L3T views use (Learned buttons, progress bars, nav chips).

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Live copy first; the Cache API keeps the last good copy for offline use.
export async function fetchCached(url, cacheName) {
  const store = typeof caches !== 'undefined' ? caches.open(cacheName).catch(() => null) : Promise.resolve(null);
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    (await store)?.put(url, new Response(text, { headers: { date: new Date().toUTCString() } })).catch(() => {});
    return { text, cachedAt: null };
  } catch (err) {
    const hit = await (await store)?.match(url);
    if (!hit) throw err;
    return { text: await hit.text(), cachedAt: hit.headers.get('date') };
  }
}

export function loadSettings(key, defaults) {
  const settings = structuredClone(defaults);
  try { Object.assign(settings, JSON.parse(localStorage.getItem(key) || '{}')); } catch { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem(key, JSON.stringify(settings)); } catch { /* ignore */ } };
  return [settings, save];
}

// Checkboxes → settings → classes on the view element (CSS does the hiding).
export function bindToggles(view, settings, save, toggles) {
  const apply = () => { for (const [, key, cls] of toggles) view.classList.toggle(cls, !!settings[key]); };
  for (const [id, key] of toggles) {
    $(id).checked = !!settings[key];
    $(id).addEventListener('change', (e) => { settings[key] = e.target.checked; save(); apply(); });
  }
  apply();
}

export const setupHtml = (moves) => (moves
  ? `<div class="setup" title="Apply to a solved puzzle to get this case"><span class="lbl">Setup</span><span class="setup-moves">${esc(moves)}</span></div>`
  : '');
export const learnBtn = (n) => `<button class="learn-btn" data-n="${n}" aria-pressed="false">Learned</button>`;
export const PROGRESS = '<span class="tier-progress"><span class="cnt"></span><span class="bar"><i></i></span></span>';
export const chipsHtml = (sections) => sections
  .map((s) => `<a class="tier-chip" href="#${s.domId}" data-sec="${s.domId}">${esc(s.short)}<span class="cnt"></span></a>`).join('');

// Wires a rendered list: root holds <details class="tier" id=domId> sections with .group
// blocks (data-cases) of .case cards; nav holds the chips. Call show(sections) after rendering.
// Every refresh also announces the list's totals as a 'learned-count' event ({ name, done, total }).
export function studyList({ name, root, nav, settings, save }) {
  const learned = new Set(settings.learned);
  let sections = [];

  function refresh() {
    for (const card of root.querySelectorAll('.case')) {
      const on = learned.has(Number(card.dataset.n));
      card.classList.toggle('learned', on);
      card.querySelector('.learn-btn').setAttribute('aria-pressed', String(on));
    }
    for (const g of root.querySelectorAll('.group')) {
      g.toggleAttribute('data-done', g.dataset.cases.split(',').every((n) => learned.has(Number(n))));
    }
    for (const s of sections) {
      const all = [...new Set(s.cases)];
      const done = all.filter((n) => learned.has(n)).length;
      const txt = `${done} / ${all.length}`;
      const sec = $(s.domId);
      sec.querySelector('.tier-progress .cnt').textContent = `${txt} learned`;
      sec.querySelector('.bar i').style.width = `${(100 * done) / all.length}%`;
      const chip = nav.querySelector(`[data-sec="${s.domId}"]`);
      chip.querySelector('.cnt').textContent = txt;
      chip.classList.toggle('done', done === all.length);
    }
    const all = new Set(sections.flatMap((s) => s.cases)); // cases listed twice count once
    const done = [...all].filter((n) => learned.has(n)).length;
    document.dispatchEvent(new CustomEvent('learned-count', { detail: { name, done, total: all.size } }));
  }

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('.learn-btn');
    if (!btn) return;
    const n = Number(btn.dataset.n);
    if (learned.has(n)) learned.delete(n); else learned.add(n);
    settings.learned = [...learned].sort((a, b) => a - b);
    save();
    refresh();
  });

  root.addEventListener('toggle', (e) => {
    if (!e.target.matches?.('.tier')) return;
    settings.open[e.target.id] = e.target.open;
    save();
  }, true);

  // Jumping to a collapsed section opens it first.
  nav.addEventListener('click', (e) => {
    const chip = e.target.closest('.tier-chip');
    if (chip) $(chip.dataset.sec).open = true;
  });

  return { show(secs) { sections = secs; refresh(); } };
}
