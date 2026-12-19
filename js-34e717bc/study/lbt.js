// LBT view: reads Zach Wegner's Algorithmic LBT page live and regroups its cases into a
// study order (already known → essentials → pretty useful → the rest).

import { $, esc, fetchCached, loadSettings, bindToggles, studyList, learnBtn, setupHtml, PROGRESS, chipsHtml } from './common.js';

const SRC = 'https://zwegner.github.io/cubing/fto/lbt-algs.html';
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// ------------------------------------------------------------------ study order

const TIERS = [
  {
    id: 'known', title: 'You already know these', short: 'Known', rank: 'Known', color: '#4b5568', open: false,
    groups: [
      { name: 'Standard inserts', cases: [65, 66] },
      { name: 'Basic intuitive flip + insert', cases: [69, 70, 73, 74, 77, 78, 81, 82, 85, 86] },
    ],
  },
  {
    id: 'essentials', title: 'The essentials', short: 'Essentials', rank: 'Learn first', color: '#7c5cff',
    groups: [
      { name: 'Keyhole', cases: [1, 2, 5, 6] },
      { name: 'Keyhole pair', cases: [33, 34, 37, 38] },
      { name: 'Anti keyhole pair', cases: [49, 50, 53, 54] },
    ],
    callout: '<b>Alternate angles:</b> also learn the extra algs listed under these insert / keyhole / anti-keyhole '
      + 'cases. Most avoid rotations and D/Uw moves, and they often finish an intuitive flip-based solution.',
  },
  {
    id: 'useful', title: 'Pretty useful', short: 'Useful', rank: 'Next', color: '#0e9fb8',
    groups: [
      { name: 'Triple flip', cases: [24] },
      { name: 'Flipped pair in slot', cases: [15, 16, 19, 20] },
      { name: 'Keyhole + flipped corner', cases: [3, 4, 7, 8] },
      { name: 'Double keyhole', cases: [9, 10, 25] },
      { name: 'Triangle 3-cycles', cases: [13, 14, 17, 18] },
      {
        name: 'Clean 8-movers', cases: [...range(41, 48), 51, 52, 55, 56, 59, 60, 63, 64, 67, 68, ...range(73, 76)],
        note: 'Two-move setups to flips. Some are harder to recognize, but they are generally very fast and ergonomic; '
          + 'working out why each one works makes them easier to spot and remember.',
      },
      { name: 'Triangle swap, corner flip', cases: [22, 23] },
      { name: 'Corner keyhole', cases: [93, 95] },
      { name: 'Keyhole pair but flipped corner', cases: [35, 36, 39, 40] },
      { name: 'Rest of section 1', cases: [11, 12, 21, ...range(26, 32)], note: 'Only 10 more cases for full corner-in-slot coverage.' },
    ],
  },
  {
    id: 'rest', title: 'Everything else', short: 'Everything else', rank: 'Optional', color: '#8a5a2b',
    blurb: 'Only for the most dedicated. These algs are often bad and the cases are usually harder to recognize; '
      + 'some may have better algs that haven\'t been found yet (turn on “Alg dump” to see the alternatives).',
    groups: null, // filled from the source page's own groups
  },
];
for (const t of TIERS) t.domId = `tier-${t.id}`;

const [settings, save] = loadSettings('cubelab.lbt.v1', { learned: [], hide: false, compact: false, dump: false, open: {} });

// ------------------------------------------------------------------ source page

// Keep a diagram's drawing, drop anything executable, and let CSS size it.
function cleanSvg(svg) {
  const s = svg.cloneNode(true);
  s.querySelectorAll('script, foreignObject').forEach((e) => e.remove());
  for (const el of [s, ...s.querySelectorAll('*')]) {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    }
  }
  s.removeAttribute('width');
  s.removeAttribute('height');
  return s.outerHTML;
}

// The page is one table: big-header rows (sections), header rows (groups), then case cells.
function parseSource(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const cases = new Map();
  let section = '';
  let group = '';
  for (const td of doc.querySelectorAll('td')) {
    if (td.classList.contains('big-header')) { section = td.textContent.trim(); continue; }
    if (td.classList.contains('header')) { group = td.textContent.trim(); continue; }
    const label = td.querySelector('.case-label');
    const n = Number(label?.textContent.match(/Case\s+(\d+)/)?.[1]);
    if (!n) continue;
    const svg = label.querySelector('svg');
    const gen = td.querySelector('.gen');
    cases.set(n, {
      n, section, group,
      svg: svg ? cleanSvg(svg) : '',
      notes: td.querySelector('.notes')?.textContent.trim() || '',
      algs: [...td.querySelectorAll('.alg')].map((a) => a.textContent.trim()).filter(Boolean),
      dump: gen ? [...gen.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent.trim()).filter(Boolean) : [],
    });
  }
  const legend = [...doc.querySelectorAll('svg')].find((s) => !s.closest('td'));
  const updated = [...doc.querySelectorAll('li')].map((li) => li.textContent.match(/^\s*(\d{4}-\d{2}-\d{2})/)?.[1]).find(Boolean);
  return { cases, legend: legend ? cleanSvg(legend) : '', updated };
}

// The page has no setups, so use the inverse of the first alg that is a plain move list
// (reverse it, invert each move; R2 → R2', H → H'). Algs with {A,B} grip rotations are
// skipped: their inverse isn't expressible as another {A,B} without the FTO's geometry.
const MOVE = /^[A-Z][A-Za-z]*\d*'?$/;
function setupOf(algs) {
  for (const alg of algs) {
    const moves = alg.split(/\s+/).filter(Boolean);
    if (moves.length && moves.every((m) => MOVE.test(m))) {
      return moves.reverse().map((m) => (m.endsWith("'") ? m.slice(0, -1) : `${m}'`)).join(' ');
    }
  }
  return '';
}

// ------------------------------------------------------------------ render

let data = null;
let list = null;

function caseCard(c, seenIn) {
  const algs = c.algs.map((a, i) => `<li>${i ? '<span class="alt">alt</span>' : ''}${esc(a)}</li>`).join('');
  const dump = c.dump.length
    ? `<div class="dump"><span class="lbl">Alg dump</span>${c.dump.map((d) => `<div>${esc(d)}</div>`).join('')}</div>`
    : '';
  const tag = seenIn ? `<span class="case-tag" title="Also listed under “${esc(seenIn)}”">also: ${esc(seenIn)}</span>` : '';
  const src = `${c.section.replace(/^Section (\d+):.*/, 'S$1')} · ${c.group.replace(/^Group (\d+):\s*/, 'G$1: ')}`;
  return `<article class="case" data-n="${c.n}">
    <div class="case-top">
      <span class="case-num">#${c.n}</span>${tag}
      ${learnBtn(c.n)}
    </div>
    <div class="diagram">${c.svg}</div>
    <div class="case-src">${esc(src)}</div>
    ${c.notes ? `<p class="case-notes">${esc(c.notes)}</p>` : ''}
    ${setupHtml(setupOf(c.algs))}
    <ol class="algs">${algs}</ol>
    ${dump}
  </article>`;
}

function render() {
  // "Everything else" = every case not placed above, grouped the way the source page groups them.
  const rest = TIERS.find((t) => t.id === 'rest');
  const tiersOf = new Map(); // case → titles of the tiers that list it (73 and 74 sit in two)
  for (const t of TIERS) {
    if (t === rest) continue;
    for (const g of t.groups) for (const n of g.cases) tiersOf.set(n, [...new Set([...(tiersOf.get(n) || []), t.title])]);
  }
  const byGroup = new Map();
  for (const c of data.cases.values()) {
    if (tiersOf.has(c.n)) continue;
    if (!byGroup.has(c.group)) byGroup.set(c.group, { name: c.group, note: c.section, cases: [] });
    byGroup.get(c.group).cases.push(c.n);
  }
  rest.groups = [...byGroup.values()];

  $('tiers').innerHTML = TIERS.map((t) => {
    const open = settings.open[t.domId] ?? t.open ?? true;
    const groups = t.groups.map((g) => {
      const cards = g.cases.map((n) => {
        const c = data.cases.get(n);
        return c ? caseCard(c, (tiersOf.get(n) || []).find((x) => x !== t.title)) : '';
      }).join('');
      return `<div class="group" data-cases="${g.cases.join(',')}">
        <div class="group-head"><h3>${esc(g.name)}</h3><span class="nums">${g.cases.join(', ')}</span></div>
        ${g.note ? `<p class="group-note">${esc(g.note)}</p>` : ''}
        <div class="group-done">✓ All learned</div>
        <div class="case-grid">${cards}</div>
      </div>`;
    }).join('');
    return `<details class="tier" id="${t.domId}" ${open ? 'open' : ''}>
      <summary class="tier-head">
        <h2>${esc(t.title)}</h2>
        <span class="tier-rank" style="background:${t.color}">${esc(t.rank)}</span>
        ${PROGRESS}
      </summary>
      ${t.blurb ? `<p class="tier-blurb">${esc(t.blurb)}</p>` : ''}
      ${t.callout ? `<div class="callout">${t.callout}</div>` : ''}
      ${groups}
    </details>`;
  }).join('');

  $('tierNav').innerHTML = chipsHtml(TIERS);
  $('legend').innerHTML = data.legend;
  list.show(TIERS.map((t) => ({ domId: t.domId, cases: t.groups.flatMap((g) => g.cases) })));
}

async function load() {
  $('status').className = 'lbt-status';
  $('status').textContent = 'Loading cases from zwegner.github.io…';
  try {
    const { text, cachedAt } = await fetchCached(SRC, 'cubelab-lbt');
    data = parseSource(text);
    if (!data.cases.size) throw new Error('no cases found on the page (did its layout change?)');
    render();
    $('status').textContent = '';
    const parts = [`${data.cases.size} cases`];
    if (data.updated) parts.push(`source last updated ${data.updated}`);
    if (cachedAt) parts.push(`offline: showing the copy saved ${new Date(cachedAt).toLocaleString()}`);
    $('srcInfo').textContent = parts.join(' · ');
  } catch (err) {
    $('status').className = 'lbt-status error';
    $('status').innerHTML = `Couldn't load the LBT page: ${esc(err.message)}<br>`
      + '<button class="btn" id="btnRetry">Retry</button>';
    $('btnRetry').addEventListener('click', load);
  }
}

let loading = null;

// Idempotent; resolves once the first load attempt has finished.
export function init() {
  if (loading) return loading;
  bindToggles($('view-lbt'), settings, save, [
    ['optHide', 'hide', 'hide-learned'], ['optCompact', 'compact', 'compact'], ['optDump', 'dump', 'show-dump'],
  ]);
  list = studyList({ name: 'lbt', root: $('tiers'), nav: $('tierNav'), settings, save });
  return (loading = load());
}
