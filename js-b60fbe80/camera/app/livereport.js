// Live solve report (Camera Cube): turn rhythm, steps, best second and pauses — updating while
// you solve, then redrawn from the after-solve decode.
//
// Input is a reconstruction (app/reconstruct.js buildReconstruction): its timeline (every move
// with t0/t1 in ms from the timer start, and its step) and steps. During the solve it is built
// from the live track with "now" as the stop time.

export const PAUSE_MS = 500;   // a gap this long between turns counts as a pause
const BIN_MS = 500;            // rhythm chart: turns per half second
const isRot = (m) => /^[xyz]/.test(m);

/** Numbers for the report. rec: { timeline, steps }, elapsedMs: solve time so far (or final). */
export function reportStats(rec, elapsedMs, { live = false } = {}) {
  const turns = (rec.timeline || []).filter((e) => e.step !== 'inspection' && !isRot(e.m) && e.t0 >= -50);
  const n = turns.length;
  // best second: the most turns finishing inside any 1 s window
  let peak = 0;
  for (let i = 0, j = 0; i < n; i++) { while (turns[i].t1 - turns[j].t1 > 1000) j++; peak = Math.max(peak, i - j + 1); }
  // pauses: ≥ PAUSE_MS from one turn's end to the next one's start (and before the first turn)
  const pauses = [];
  let prevEnd = 0;
  for (const m of turns) { if (m.t0 - prevEnd >= PAUSE_MS) pauses.push({ t0: prevEnd, t1: m.t0 }); prevEnd = Math.max(prevEnd, m.t1); }
  if (live && elapsedMs - prevEnd >= PAUSE_MS) pauses.push({ t0: prevEnd, t1: elapsedMs, open: true });
  const nb = Math.max(1, Math.ceil(elapsedMs / BIN_MS));
  const bins = new Array(nb).fill(0);
  for (const m of turns) bins[Math.min(nb - 1, Math.max(0, Math.floor(m.t1 / BIN_MS)))]++;
  // where each step ends (completed steps only), for the chart's step marks
  const marks = [];
  for (const s of rec.steps || []) {
    const last = turns.filter((e) => e.step === s.label).pop();
    if (last && !/not (solved|finished)|unrecognised/.test(s.label)) marks.push({ t: last.t1, label: shortStep(s.label) });
  }
  // the step you're in (during the solve) — named for what you're doing, not as a failure
  const inProgress = (label) => (/no cross found/.test(label) ? 'cross — in progress' : /F2L not finished/.test(label) ? 'next F2L pair — in progress'
    : /not solved at timer stop/.test(label) ? 'last layer — in progress' : label);
  return { n, elapsedMs, tps: elapsedMs > 0 ? n / (elapsedMs / 1000) : 0, peak, pauses, bins, marks,
    steps: (rec.steps || []).map((s) => { const open = /not (solved|finished)|no cross found/.test(s.label);
      return { label: live && open ? inProgress(s.label) : s.label, time: s.time, stm: s.stm, tps: s.tps, open }; }) };
}

/** "F2L 2 (red-green)" → "F2L 2"; "OLL 21 (H)" → "OLL"; "xcross (white, …)" → "xcross" */
export function shortStep(label) {
  const m = /^(x*cross|F2L \d(\+\d)*|OLL|PLL|ZBLL|COLL|1LLL|LL skip|EO|CO|AUF|LL)/.exec(label);
  return m ? m[1] : label.split(' ')[0];
}

const f1 = (ms) => (ms / 1000).toFixed(1);
const f2 = (ms) => (ms / 1000).toFixed(2);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Draw the report into root (tiles, rhythm chart, step list). */
export function renderReport(root, st, { live = false, note = '' } = {}) {
  const longest = st.pauses.reduce((a, p) => Math.max(a, p.t1 - p.t0), 0);
  const tiles = [
    ['Turns', String(st.n)],
    ['TPS', st.tps.toFixed(2)],
    ['Best second', `${st.peak} turn${st.peak === 1 ? '' : 's'}`],
    ['Pauses ≥ 0.5 s', st.pauses.length ? `${st.pauses.length} · longest ${f1(longest)} s` : 'none'],
  ];
  root.querySelector('.rp-tiles').innerHTML = tiles.map(([l, v]) => `<div class="rp-tile"><div class="rp-l">${l}</div><div class="rp-v">${v}</div></div>`).join('');
  root.querySelector('.rp-note').textContent = note;
  drawRhythm(root.querySelector('.rp-chart'), st, live);
  root.querySelector('.rp-steps').innerHTML = st.steps.map((s) => `<tr class="${s.open ? 'open' : ''}"><td>${esc(s.label)}</td>` +
    `<td class="num">${s.open && live ? 'so far ' : ''}${s.stm ? f2(s.time) + ' s' : ''}</td><td class="num">${s.stm ? `${s.stm} turn${s.stm === 1 ? '' : 's'}` : ''}</td>` +
    `<td class="num">${s.stm ? s.tps.toFixed(1) + ' TPS' : ''}</td></tr>`).join('');
}

function drawRhythm(svg, st, live) {
  const W = Math.max(240, svg.clientWidth || 600), H = 150;
  const pad = { l: 30, r: 8, t: 18, b: 22 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  const T = Math.max(st.elapsedMs, 3000);
  const x = (ms) => pad.l + (ms / T) * pw;
  const maxTps = Math.max(...st.bins.map((c) => c * (1000 / BIN_MS)), 1);
  const step = maxTps <= 6 ? 2 : maxTps <= 15 ? 5 : 10;
  const top = Math.max(step * 2, Math.ceil(maxTps / step) * step);
  const y = (v) => pad.t + ph - (v / top) * ph;
  const parts = [];
  // pauses: a recessive band behind the bars
  for (const p of st.pauses) parts.push(`<rect class="rp-pause" x="${x(p.t0).toFixed(1)}" y="${pad.t}" width="${Math.max(1, x(p.t1) - x(p.t0)).toFixed(1)}" height="${ph}"><title>${p.open ? 'pausing now' : 'pause'} ${f1(p.t1 - p.t0)} s (${f1(p.t0)}–${f1(p.t1)} s)</title></rect>`);
  // gridlines + y ticks (turns per second)
  for (let v = 0; v <= top; v += step) parts.push(`<line class="rp-grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="rp-ax" x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`);
  // x ticks (seconds)
  const xs = T <= 8000 ? 1000 : T <= 20000 ? 2000 : 5000;
  for (let ms = 0; ms <= T; ms += xs) parts.push(`<text class="rp-ax" x="${x(ms)}" y="${H - 6}" text-anchor="middle">${ms / 1000}s</text>`);
  // columns: turns per half second, drawn as turns per second; rounded top, square base
  const bw = (BIN_MS / T) * pw, w = Math.max(2, Math.min(24, bw - 2));
  st.bins.forEach((c, i) => {
    const cx = x(i * BIN_MS) + bw / 2, v = c * (1000 / BIN_MS), yy = y(v), h = pad.t + ph - yy;
    const tip = `<title>${f1(i * BIN_MS)}–${f1((i + 1) * BIN_MS)} s: ${c} turn${c === 1 ? '' : 's'} (${v} TPS)</title>`;
    const r = Math.min(4, w / 2, h);
    const bar = h > 0 ? `<path class="rp-bar" d="M${cx - w / 2},${pad.t + ph} V${yy + r} Q${cx - w / 2},${yy} ${cx - w / 2 + r},${yy} H${cx + w / 2 - r} Q${cx + w / 2},${yy} ${cx + w / 2},${yy + r} V${pad.t + ph} Z"/>` : '';
    parts.push(`<g class="rp-col"><rect class="rp-hit" x="${cx - bw / 2}" y="${pad.t}" width="${bw}" height="${ph}"/>${bar}${tip}</g>`);
  });
  // step ends: a hairline + a short label (skipped where it would collide with the previous one)
  let lastLabelX = -1e9;
  for (const m of st.marks) {
    const mx = x(m.t);
    parts.push(`<line class="rp-mark" x1="${mx}" x2="${mx}" y1="${pad.t - 4}" y2="${pad.t + ph}"><title>${esc(m.label)} done at ${f2(m.t)} s</title></line>`);
    if (mx - lastLabelX > 44) { parts.push(`<text class="rp-ml" x="${mx}" y="${pad.t - 7}" text-anchor="middle">${esc(m.label)}</text>`); lastLabelX = mx; }
  }
  if (live) parts.push(`<line class="rp-now" x1="${x(st.elapsedMs)}" x2="${x(st.elapsedMs)}" y1="${pad.t}" y2="${pad.t + ph}"/>`);
  parts.push(`<line class="rp-base" x1="${pad.l}" x2="${W - pad.r}" y1="${pad.t + ph}" y2="${pad.t + ph}"/>`);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('height', H);
  svg.innerHTML = parts.join('');
}
