// The tool panels bottom right, like csTimer's: pick a function, open more than one side by side.

import { createPlayer } from './vendor.js';
import { fmtClock, effMs } from './state.js';
import * as C from './camera/cube/cube.js';
import { solveCrosses } from './smart/cross.js';
import { analysisOf, scrambledState } from './smart/recon.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CUBE3 = new Set(['333', '333oh', '333bf', '333fm']);
const CNAME = ['white', 'red', 'green', 'yellow', 'orange', 'blue'];
export const CHEX = ['#f5f5f2', '#d91c26', '#12ad4f', '#fad91a', '#fc7d0f', '#1a5ce0']; // U R F D L B
let ctx = null, dock = null, panels = [];

export function graphSvg({ eff, ao5, ao12 }, { W = 640, H = 260, small = false } = {}) {
  const n = eff.length;
  if (n < 2) return '<div class="empty">Needs at least two times.</div>';
  const L = small ? 30 : 44, R = 8, T = 8, B = small ? 16 : 24;
  const ok = eff.filter((x) => x !== Infinity);
  if (!ok.length) return '<div class="empty">Only DNFs so far.</div>';
  // ignore the slowest 3% so one disaster doesn't flatten the chart
  const sorted = [...ok].sort((a, b) => a - b), lo = sorted[0], hi = sorted[Math.max(0, Math.ceil(sorted.length * 0.97) - 1)];
  const pad = (hi - lo) * 0.08 || 500, y0 = Math.max(0, lo - pad), y1 = hi + pad;
  const x = (i) => L + (i / (n - 1)) * (W - L - R), y = (v) => T + (1 - (Math.min(v, y1) - y0) / (y1 - y0)) * (H - T - B);
  const path = (arr) => { let d = '', pen = false; arr.forEach((v, i) => { if (v == null || v === Infinity) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; };
  const ticks = small ? 2 : 4;
  const grid = Array.from({ length: ticks + 1 }, (_, k) => y0 + ((y1 - y0) * k) / ticks).map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g-grid"/><text x="${L - 5}" y="${y(v) + 4}" class="g-lbl" text-anchor="end">${(v / 1000).toFixed(v > 60000 ? 0 : 1)}</text>`).join('');
  const dots = n <= 400 && !small ? eff.map((v, i) => (v === Infinity ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2" class="g-dot"/>`)).join('') : '';
  return `<svg viewBox="0 0 ${W} ${H}" class="graph" role="img" aria-label="Times over the session">${grid}<path d="${path(eff)}" class="g-time"/>${dots}<path d="${path(ao5)}" class="g-ao5"/><path d="${path(ao12)}" class="g-ao12"/><text x="${L}" y="${H - 4}" class="g-lbl">1</text><text x="${W - R}" y="${H - 4}" class="g-lbl" text-anchor="end">${n}</text></svg>${small ? '' : '<div class="g-legend"><span class="k time"></span>time<span class="k ao5"></span>ao5<span class="k ao12"></span>ao12</div>'}`;
}

// ---- each tool: mount(el) → update(kind); kinds: scramble, solves, opts
/** the cube unfolded: U on top, L F R B across, D below */
export function netSvg(s) {
  const at = [[3, 0], [6, 3], [3, 3], [3, 6], [0, 3], [9, 3]], // where U R F D L B start, in stickers
     g = (c) => c * 10 + Math.floor(c / 3) * 1.6;
  return `<svg viewBox="-0.6 -0.6 126 94.4" class="net" role="img" aria-label="Scrambled cube, unfolded">${[...s].map((c, i) => { const [x, y] = at[(i / 9) | 0], k = i % 9; return `<rect x="${g(x + (k % 3))}" y="${g(y + ((k / 3) | 0))}" width="10" height="10" fill="${CHEX[c]}"/>`; }).join('')}</svg>`;
}
const image = (el) => {
  let key = null, player = null;
  el.classList.add('t-image');
  return () => {
    const puzzle = ctx.event().puzzle, k = `${ctx.opts.image}|${puzzle}`, alg = ctx.scramble();
    if (puzzle === '3x3x3' && ctx.opts.image === '2D') { key = null; player = null; if (alg) { try { el.innerHTML = netSvg(C.applyAlg(C.solved(), alg)); } catch { el.innerHTML = ''; } } return; }
    // a new player per puzzle: cubing.js can stop drawing for good if the old puzzle's scramble
    // reaches the new puzzle first ("Bad position … disconnecting")
    if (k !== key) {
      key = k; el.innerHTML = ''; if (!alg) { key = null; return; }
      player = createPlayer(el, { puzzle, background: 'none', visualization: ctx.opts.image, 'experimental-setup-anchor': 'end', 'control-panel': 'none', 'hint-facelets': 'none', alg });
    } else if (alg) player.setAttribute('alg', alg);
  };
};
const cross = (el) => {
  let seen = null;
  return () => {
    const alg = ctx.scramble(); if (alg === seen && alg) return; seen = alg;
    if (!CUBE3.has(ctx.event().id)) { el.innerHTML = '<div class="empty">Only for 3×3 scrambles.</div>'; return; }
    if (!alg) return;
    const res = solveCrosses(scrambledState(alg));
    el.innerHTML = `<table class="t-cross">${res.map((r) => `<tr><td><i style="background:${CHEX[r.colour]}" title="${CNAME[r.colour]} cross"></i></td><td class="n">${r.n}</td><td class="alg" title="${esc(r.algs.join('\n'))}">${r.hold ? `<b>${r.hold}</b> ` : ''}${r.algs[0] || 'solved'}</td></tr>`).join('')}</table>`;
  };
};
const trend = (el) => () => { el.innerHTML = graphSvg(ctx.rolling(), { W: 300, H: 150, small: true }); };
const spread = (el) => () => {
  const ok = ctx.solves().map(effMs).filter((v) => v !== Infinity); if (!ok.length) { el.innerHTML = '<div class="empty">No times yet.</div>'; return; }
  const s = [...ok].sort((a, b) => a - b), lo = s[0], hi = s[Math.floor(s.length * 0.97)] || s[s.length - 1], step = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000].find((k) => (hi - lo) / k <= 8) || 120000;
  const bins = new Map(); for (const v of s) { const b = Math.min(Math.floor(v / step), Math.floor(hi / step) + 1); bins.set(b, (bins.get(b) || 0) + 1); }
  const top = Math.max(...bins.values()), keys = []; for (let b = Math.floor(lo / step); b <= Math.max(...bins.keys()); b++) keys.push(b);
  el.innerHTML = `<table class="t-dist">${keys.map((b) => `<tr><td>${fmtClock(b * step, 2).replace(/0$/, '').replace(/\.0$/, '')}+</td><td><i style="width:${(100 * (bins.get(b) || 0)) / top}%"></i></td><td>${bins.get(b) || 0}</td></tr>`).join('')}</table>`;
};
const days = (el) => () => {
  const by = new Map(); for (const s of ctx.solves()) { const d = new Date(s.ts - 4 * 3600e3), k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; if (!by.has(k)) by.set(k, { d, v: [] }); by.get(k).v.push(effMs(s)); }
  const rows = [...by.values()].slice(-7).reverse();
  el.innerHTML = rows.length ? `<table class="t-days"><tr><th>day</th><th>solves</th><th>mean</th><th>best</th></tr>${rows.map(({ d, v }) => { const ok = v.filter((x) => x !== Infinity); return `<tr><td>${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td><td>${v.length}</td><td>${ok.length ? fmtClock(ok.reduce((a, b) => a + b, 0) / ok.length) : 'DNF'}</td><td>${ok.length ? fmtClock(Math.min(...ok)) : 'DNF'}</td></tr>`; }).join('')}</table>` : '<div class="empty">No times yet.</div>';
};
export const shortLabel = (l) => l.replace(/ \((?:white|yellow|red|green|orange|blue)(?:-[a-z]+)?\)/, '').replace(' + EO (ZBLS-style)', ' + EO').replace(/ \(ZBLL.*\)/, '');
/** one row per step: name, bar (waiting, then turning), seconds, turns, turns per second */
export function stepTable(a) {
  const top = Math.max(1, ...a.steps.map((s) => s.time));
  return `<table class="t-steps"><tr><th></th><th></th><th>time</th><th>wait</th><th>turns</th><th>tps</th></tr>${a.steps.map((s) => `<tr class="k-${s.kind || 'x'}" title="${esc(s.moves)}"><td>${esc(shortLabel(s.label))}</td><td class="bar"><i class="w" style="width:${(100 * s.recog) / top}%"></i><i class="e" style="width:${(100 * s.exec) / top}%"></i></td><td>${(s.time / 1000).toFixed(2)}</td><td>${(s.recog / 1000).toFixed(2)}</td><td>${s.n}</td><td>${s.tps ? s.tps.toFixed(1) : ''}</td></tr>`).join('')}<tr class="sum"><td>total</td><td></td><td>${(a.total / 1000).toFixed(2)}</td><td>${(a.pause / 1000).toFixed(2)}</td><td>${a.stm}</td><td>${a.tps.toFixed(1)}</td></tr></table>`;
}
const steps = (el) => {
  let seen = null;
  el.classList.add('t-wide');
  return async () => {
    const list = ctx.solves().filter((s) => s.bt && s.pen !== 'dnf' && s.ms), last = list.at(-1); if (last && last.id === seen) return; seen = last && last.id;
    if (!last || ctx.event().id === '333bf') { el.innerHTML = '<div class="empty">Solve with a Bluetooth cube and every step shows up here: cross, each pair, OLL, PLL, and how long you waited before each.</div>'; return; }
    const a = await analysisOf(last); if (seen !== last.id) return;
    if (!a) { el.innerHTML = '<div class="empty">This solve couldn’t be read.</div>'; return; }
    el.innerHTML = stepTable(a);
    const many = (await Promise.all(list.slice(-50).map(analysisOf))).filter(Boolean); if (seen !== last.id || many.length < 3) return;
    const sum = { cross: [], f2l: [], oll: [], pll: [], wait: [] };
    for (const x of many) { const g = { cross: 0, f2l: 0, oll: 0, pll: 0 }; for (const s of x.steps) g[s.kind === 'cross' ? 'cross' : s.kind === 'f2l' ? 'f2l' : s.kind === 'oll' ? 'oll' : 'pll'] += s.time; for (const k in g) sum[k].push(g[k]); sum.wait.push(x.pause); }
    const mean = (v) => (v.reduce((p, q) => p + q, 0) / v.length / 1000).toFixed(2);
    el.insertAdjacentHTML('beforeend', `<p class="t-note">Mean of your last ${many.length}: cross ${mean(sum.cross)} · F2L ${mean(sum.f2l)} · OLL ${mean(sum.oll)} · PLL ${mean(sum.pll)} · waiting ${mean(sum.wait)}</p>`);
  };
};
let metro = null;
const metronome = (el) => {
  const bpm = Math.max(20, Math.min(400, ctx.opts.bpm || 120));
  el.innerHTML = `<div class="t-metro"><label>Beats a minute <input type="number" class="text-input" min="20" max="400" value="${bpm}" /></label><button type="button" class="btn sm">${metro ? 'Stop' : 'Start'}</button><p class="t-note"></p></div>`;
  const inp = el.querySelector('input'), btn = el.querySelector('button'), note = el.querySelector('p');
  const say = () => { note.textContent = `${(inp.value / 60).toFixed(1)} turns a second at one turn per beat`; }; say();
  const beat = () => { const a = beat.a ||= new AudioContext(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 1000; g.gain.setValueAtTime(0.12, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.05); o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + 0.05); };
  const run = () => { clearInterval(metro); metro = setInterval(() => { if (!el.isConnected) { clearInterval(metro); metro = null; return; } beat(); }, 60000 / Math.max(20, Number(inp.value) || 120)); };
  inp.addEventListener('change', () => { ctx.opts.bpm = Number(inp.value) || 120; ctx.saveOpts(); say(); if (metro) run(); });
  btn.addEventListener('click', () => { if (metro) { clearInterval(metro); metro = null; } else { beat(); run(); } btn.textContent = metro ? 'Stop' : 'Start'; btn.blur(); });
  return () => {};
};
const TOOLS = [['image', 'draw scramble', image], ['steps', 'solve analysis', steps], ['cross', 'cross solver', cross], ['trend', 'time trend', trend], ['dist', 'time distribution', spread], ['days', 'daily statistics', days], ['metro', 'metronome', metronome]];

function build() {
  const list = ctx.opts.tools.filter((id) => TOOLS.some((t) => t[0] === id)); if (!list.length) list.push('image');
  dock.innerHTML = list.map((id, i) => `<section class="tool" data-i="${i}"><div class="tool-body"></div><div class="tool-foot">${list.length > 1 ? '<button type="button" class="cs-link" data-less title="Close this tool" aria-label="Close this tool">×</button>' : ''}${i === 0 && list.length < 4 ? '<button type="button" class="cs-link" data-more title="Open another tool" aria-label="Open another tool">+</button>' : ''}<label>Function <select class="cs-sel">${TOOLS.map(([v, n]) => `<option value="${v}"${v === id ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div></section>`).join('');
  panels = [...dock.children].map((el, i) => TOOLS.find((t) => t[0] === list[i])[2](el.querySelector('.tool-body')));
  updateTools('opts');
}
export function updateTools(kind) { if (ctx && ctx.opts.panels.tools) for (const f of panels) { try { const r = f(kind); if (r && r.catch) r.catch(console.error); } catch (e) { console.error(e); } } }
export function initTools(el, c) {
  ctx = c; dock = el;
  dock.addEventListener('change', (e) => { const sel = e.target.closest('.tool-foot select'); if (!sel) return; const list = [...ctx.opts.tools]; list[Number(sel.closest('.tool').dataset.i)] = sel.value; ctx.opts.tools = list; ctx.saveOpts(); build(); });
  dock.addEventListener('click', (e) => {
    const b = e.target.closest('[data-more],[data-less]'); if (!b) return;
    const list = [...ctx.opts.tools]; if ('more' in b.dataset) list.push(TOOLS.map((t) => t[0]).find((id) => !list.includes(id)) || 'image'); else list.splice(Number(b.closest('.tool').dataset.i), 1);
    ctx.opts.tools = list; ctx.saveOpts(); build();
  });
  build();
}
