// replay.html: a solve shared with "Copy link" (js/smart/share.js), read from the address after '#' and shown
// with the same replay, steps and reconstruction as the solve window. Another link pasted into the same tab
// replaces it.

import { solveFromHash } from '../smart/share.js';
import { mountReport } from '../smart/report.js';
import { analysisOf, scrambledState } from '../smart/recon.js';
import { eventById, fmtClock, fmtSolve } from '../state.js';

const $ = (s) => document.querySelector(s);
const METHOD = { cfop: 'CFOP', roux: 'Roux', zz: 'ZZ' };
let report = null, shown = null, run = 0;

function fail(text) {
  $('#solve').hidden = true; $('#wait').hidden = true; $('#bad').hidden = false; $('#why').textContent = text;
  document.title = 'CubeLab — Solve replay';
}

async function show() {
  if (location.hash === shown) return; shown = location.hash;
  const id = ++run; if (report) { report.destroy(); report = null; }
  const r = solveFromHash(location.hash);
  if (r.error) { fail(r.error); return; }
  const { solve, event } = r, ev = eventById(event), blind = /bf$/.test(ev.id);
  try { scrambledState(solve.scr); } catch { fail('This link’s scramble can’t be read.'); return; }
  const time = fmtSolve(solve), kind = blind ? 'solve' : 'single';
  $('#time').textContent = time; $('#time').classList.toggle('dnf', solve.pen === 'dnf');
  const when = solve.ts ? new Date(solve.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const sub = (extra = []) => { $('#what').textContent = [`${ev.name} ${kind}`, solve.pen === 'dnf' ? `DNF (${fmtClock(solve.ms)})` : solve.pen === 2 ? `${fmtClock(solve.ms)} + 2` : '', ...extra, when].filter(Boolean).join(' · '); };
  sub(); $('#scr').textContent = solve.scr || '(none)';
  document.title = `CubeLab — ${ev.name} ${kind}: ${time}`;
  $('#bad').hidden = true; $('#wait').hidden = true; $('#solve').hidden = false;
  try {
    let lead = '';
    if (blind) { const m = await import('../smart/bldcheck.js'); lead = await m.blindReport(solve).catch((e) => { console.error(e); return ''; }); }
    const rep = await mountReport($('#report'), solve, { lead, blind, event: ev.id, tips: false, play: true });
    if (id !== run) { rep.destroy(); return; }
    report = rep;
    const a = blind ? null : await analysisOf(solve);
    if (id === run && a) sub([METHOD[a.method], `${a.stm} turns`, `${a.tps.toFixed(1)} tps`].filter(Boolean));
  } catch (e) {
    console.error(e); if (id === run) fail('Something in this link’s solve couldn’t be read, so it can’t be replayed.');
  }
}

addEventListener('hashchange', show);
show();
