// A page that stayed blank, said on the next page: which one, when, and what it got to (the recorder is in every head,
// tools/site/heads.py). Nothing is sent anywhere; you can copy it.

const NAMES = { 'index.html': 'The timer', 'sprint3.html': '3×3 Sprint', 'stats.html': 'Stats', 'algs.html': 'Algs', 'hands.html': 'Hands', 'zbll.html': 'ZBLL', 'lbt.html': 'FTO Algs', 'bld.html': 'BLD' };
const PRE = 'cubelab.start.';
const leftAt = (r) => { const l = r.s.at(-1); return l && l[0] === 'left' ? l[1] : 0; };
/** left within 2 s: once can be a slow moment, twice on the same page is not */
const quick = (r) => leftAt(r) > 0 && leftAt(r) < 2000;

/** the starts that never got on screen, oldest first; one younger than 6 s that wasn't left may still be on its way in another tab */
export function blanks(now = Date.now()) {
  const out = [];
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(PRE)) continue;
      let r = null; try { r = JSON.parse(localStorage.getItem(k)); } catch { /* cut off */ }
      if (!r || !Array.isArray(r.s) || now - r.t > 3 * 864e5) localStorage.removeItem(k); else if (now - r.t > 6000 || leftAt(r)) out.push({ k, ...r });
    }
  } catch { /* storage off */ }
  return out.sort((a, b) => a.t - b.t);
}
const clear = (list) => { for (const b of list) { try { localStorage.removeItem(b.k); } catch { /* storage off */ } } };

export function reportOf(list) {
  let size = 0; try { for (const k of Object.keys(localStorage)) if (k.startsWith('cubelab.')) size += localStorage.getItem(k).length; } catch { /* storage off */ }
  return [`CubeLab, blank page. ${navigator.userAgent}. Saved here: ${(size / 1e6).toFixed(1)} M characters.`, ...list.map((b) => `${b.p}, ${new Date(b.t).toLocaleString()}: ${b.s.map(([n, ms]) => `${n} (${ms} ms)`).join(', ')}`)].join('\n');
}

export function sayBlanks() {
  const list = blanks(), sure = list.filter((r) => !quick(r) || list.filter((q) => q.p === r.p).length > 1); if (!sure.length || document.querySelector('.start-note')) return;
  const b = sure[sure.length - 1], el = document.createElement('div'); el.className = 'start-note'; el.setAttribute('role', 'status');
  const text = document.createElement('p'); text.textContent = `${NAMES[b.p] || b.p} stayed blank at ${new Date(b.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. It got as far as “${(b.s.filter((x) => !/^(left|out of sight)$/.test(x[0])).at(-1) || b.s[0])[0]}”.`;
  const copy = document.createElement('button'), hide = document.createElement('button'); copy.className = 'btn sm'; hide.className = 'btn sm ghost'; copy.textContent = 'Copy what happened'; hide.textContent = 'Hide';
  copy.addEventListener('click', async () => { const t = reportOf(list); try { await navigator.clipboard.writeText(t); copy.textContent = 'Copied'; } catch { prompt('Copy this', t); } });
  hide.addEventListener('click', () => { clear(list); el.remove(); });
  el.append(text, copy, hide); document.body.append(el);
}
