// A recorded solve, or a whole average, as a video to share: a title card with the result, the cube being
// scrambled, the solve at its real speed with the clock running, the steps and their turns as they happen,
// and the time at the end. Every picture is worked out from the time alone, so nothing depends on how fast
// this computer is. Encoded in the browser: WebCodecs → MP4, faster than real time; a browser without that
// records the pictures as they are drawn (MediaRecorder), in real time.
//
//   const f = await film({ solves: [solve], event: '333' }, 'square'); f.draw(ms) → one picture
//   const { blob } = await encode(f, { onProgress }); f.destroy();

import * as C from '../camera/cube/cube.js';
import { CubeView } from './view3d.js';
import { ORI, slerp, qaxis, qmul, qangle, qnorm } from './quat.js';
import { gyroAt } from './gyro.js';
import { analysisOf, turnsOf, gyroOf, scrambledState } from './recon.js';
import { shortLabel } from './steptable.js';
import { muxMp4 } from './mp4.js';
import { effMs, fmtClock, avgMs, eventById } from '../state.js';

export const FORMATS = { square: { w: 1080, h: 1080, name: 'Square' }, phone: { w: 1080, h: 1920, name: 'Phone' }, wide: { w: 1920, h: 1080, name: 'Wide' } };
const SANS = '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif', MONO = '"JetBrains Mono", ui-monospace, "Cascadia Code", Consolas, monospace';
const INK = { bg: '#0c0d10', panel: '#131419', border: '#22242b', line: '#1f2127', text: '#ecedf1', muted: '#8c909b', faint: '#5d616b', dim: '#4a4e58', accent: '#5b8cff', accent2: '#7aa5ff', good: '#3ecf8e', warn: '#f2555a', amber: '#f5b544' };
const KIND = { cross: '#5b8cff', f2l: '#3ecf8e', oll: '#f5b544', coll: '#f5b544', zbll: '#f5b544', '1lll': '#f5b544', ll: '#f5b544', pll: '#e879b9', auf: '#e879b9', fb: '#5b8cff', sb: '#3ecf8e', cmll: '#f5b544', lse: '#e879b9', x: '#8c909b' };
const METHOD = { cfop: 'CFOP', roux: 'Roux', zz: 'ZZ' };
const TURN = 95, LEAD = 250; // ms a turn takes on screen; the solve starts this long before the clock
const ease = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : p * p * (3 - 2 * p));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const timeOf = (s) => (s.pen === 'dnf' ? 'DNF' : fmtClock(effMs(s)) + (s.pen === 2 ? '+' : ''));
const tps = (n, ms) => (ms > 0 ? n / (ms / 1000) : 0);

// ---------------------------------------------------------------- one solve, worked out for the video
/** the moves of a recorded solve in the order and at the moments they are shown */
async function clipOf(solve, { blind = false, fast = false } = {}) {
  const c = { solve, ms: solve.ms, pen: solve.pen, scr: solve.scr || '', cube: !!(solve.bt && solve.bt.m) };
  try { c.scrMoves = C.parseAlg(c.scr); if (!c.scrMoves.length) c.scrMoves = null; } catch { c.scrMoves = null; }
  c.scrTokens = c.scrMoves ? c.scrMoves.map((m) => m.token) : c.scr.split(/\s+/).filter(Boolean);
  if (c.scrMoves) {
    const Q = fast ? 68 : 100, G = fast ? 12 : 26; let t = 280; c.scrStates = [C.solved()];
    c.scrTimes = c.scrMoves.map((m) => { const d = Math.abs(m.amount) === 2 ? Q * 1.5 : Q, x = { t0: t, t1: t + d }; t += d + G; c.scrStates.push(C.apply(c.scrStates[c.scrStates.length - 1], m.face, m.amount)); return x; });
    c.scrDur = t + 260;
  } else c.scrDur = 1000;
  if (!c.cube) return c;
  let start; try { start = scrambledState(c.scr); } catch { start = C.solved(); }
  const turns = turnsOf(solve), gyro = gyroOf(solve), a = blind ? null : await analysisOf(solve).catch(() => null);
  const states = [start]; for (const x of turns) states.push(C.apply(states[states.length - 1], x.m[0], x.m.length > 1 ? -1 : 1));
  // what moves on screen: one quarter turn, or two quick ones of a layer as one half turn, ending when the cube said it was done
  const segs = []; let prev = -Infinity;
  for (let i = 0; i < turns.length;) {
    const j = i + 1 < turns.length && turns[i + 1].m === turns[i].m && turns[i + 1].t - turns[i].t < 90 ? i + 1 : i, t1 = turns[j].t;
    segs.push({ i, n: j - i + 1, face: turns[i].m[0], dir: turns[i].m.length > 1 ? -1 : 1, t0: Math.min(t1, Math.max(prev, turns[i].t - TURN)), t1 });
    prev = t1; i = j + 1;
  }
  const holds = gyro.length ? null : holdTrack(turns);
  Object.assign(c, { turns, gyro, a, states, segs, end: Math.max(c.ms, turns.length ? turns[turns.length - 1].t : 0) });
  c.qAt = (T) => (gyro.length ? smoothAt(gyro, T) : holds.length ? gyroAt(holds, T) : ORI[0].q);
  c.q0 = c.qAt(-LEAD);
  // the rows under the cube: each step with its moves, or the cube's own turns if the solve couldn't be read
  const rows = [];
  if (a && a.steps.length) {
    if (a.hold) rows.push({ label: 'Inspection', kind: 'x', start: -LEAD, end: -LEAD, toks: C.parseAlg(a.hold).map((m) => ({ text: C.formatMove(m.face, m.amount), t0: -LEAD - 1, t1: -LEAD, rot: true })) });
    let e = 0;
    for (const s of a.steps) {
      const end = turns[s.to - 1] ? turns[s.to - 1].t : e;
      rows.push({ label: cap(shortLabel(s.label)), kind: s.kind || 'x', start: e, end, time: s.time, toks: s.list.map((m) => ({ text: C.formatMove(m.face, Math.abs(m.amount) === 2 ? 2 : m.amount), t0: m.t0, t1: m.t1, rot: !m.n })) });
      e = end;
    }
    c.stm = a.stm; c.method = METHOD[a.method] || '';
  } else {
    // two quarter turns of a layer close together are written as one half turn, as in the reconstruction
    const toks = []; for (const g of segs) { const k = toks[toks.length - 1]; if (k && k.face === g.face && k.n + g.n === 2 && k.dir === g.dir && g.t1 - k.t1 < 320) { k.n = 2; k.t1 = g.t1; } else toks.push({ face: g.face, dir: g.dir, n: g.n, t0: g.t0, t1: g.t1 }); }
    rows.push({ label: 'Turns', kind: 'x', start: 0, end: c.end, raw: true, toks: toks.map((k) => ({ text: k.face + (k.n === 2 ? '2' : k.dir < 0 ? "'" : ''), t0: k.t0, t1: k.t1, rot: false })) });
    c.stm = toks.length; c.method = '';
  }
  c.rows = rows; c.steps = rows.filter((r) => r.label !== 'Inspection');
  // with a reconstruction, the reconstruction is what plays: in your own hold, from one steady view, slices, wide
  // turns and rotations turning as what they are. (The gyro can't follow a slice or a wide turn: they spin it faster
  // than it measures, and it came out of an M2 tens of degrees off, so the cube on screen lurched about.)
  if (a && a.steps.length) {
    const moves = a.steps.flatMap((s) => s.list), st = [C.applyAlg(start, a.hold || '')], sg = []; let prev = -Infinity;
    moves.forEach((m, k) => {
      const t1 = m.t1, t0 = m.n ? Math.min(t1, Math.max(prev, m.t0)) : Math.min(t1, Math.max(prev, m.t0, t1 - 220));
      sg.push({ i: k, n: Math.abs(m.amount), face: m.face, dir: Math.sign(m.amount), t0, t1 }); prev = t1;
      st.push(C.apply(st[k], m.face, m.amount));
    });
    Object.assign(c, { states: st, segs: sg, played: true, start, hold: C.parseAlg(a.hold || '') });
    c.qAt = () => ORI[0].q;
  }
  return c;
}
/** inspection with a reconstruction: the cube turned from how it was scrambled to how you held it, p from 0 to 1 */
function holdAt(c, p) {
  const h = c.hold, n = h.length; if (!n || p >= 1) return { state: c.states[0] };
  const k = Math.min(n - 1, Math.floor(p * n)); let s = c.start; for (let j = 0; j < k; j++) s = C.apply(s, h[j].face, h[j].amount);
  return { state: s, face: h[k].face, quarters: h[k].amount * ease(p * n - k) };
}
// the hand as it moved, without the sensor's shake: the readings around each moment averaged (±90 ms, more weight
// near it). Real tilts and regrips stay; the jitter that made the whole cube tremble (and cost the video its
// sharpness: every picture differed from the last everywhere) goes.
const SMOOTH = [[-90, 1], [-60, 2], [-30, 3], [0, 4], [30, 3], [60, 2], [90, 1]];
function smoothAt(track, T) {
  const c = gyroAt(track, T), s = [0, 0, 0, 0];
  for (const [dt, w] of SMOOTH) {
    const q = dt ? gyroAt(track, T + dt) : c, k = q[0] * c[0] + q[1] * c[1] + q[2] * c[2] + q[3] * c[3] < 0 ? -w : w;
    for (let i = 0; i < 4; i++) s[i] += k * q[i];
  }
  return qnorm(s);
}
/** a solve from before the gyro was kept: whole quarter turns from one hold to the next, between two turns */
function holdTrack(turns) {
  const tr = []; let q = null, last = -Infinity;
  turns.forEach((x, k) => {
    if (!x.q) return;
    if (!q) { tr.push({ t: -1e6, q: x.q }); q = x.q; return; }
    if (x.q === q || qangle(x.q, q) < 1) return;
    const a = Math.max(last, k ? turns[k - 1].t : x.t - 300), b = Math.max(a + 1, Math.min(a + 280, Math.max(a + 60, x.t - 30)));
    tr.push({ t: a, q }, { t: b, q: x.q }); q = x.q; last = b;
  });
  return tr;
}
/** the cube at time T of the solve: the turns done, the one under way and how far */
function cubeAt(c, T) {
  const s = c.segs; let lo = 0, hi = s.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].t1 <= T) lo = m + 1; else hi = m; }
  if (lo === s.length) return { state: c.states[c.states.length - 1] };
  const g = s[lo];
  if (T < g.t0 || g.t1 <= g.t0) return { state: c.states[g.i] };
  return { state: c.states[g.i], face: g.face, quarters: g.dir * g.n * ease((T - g.t0) / (g.t1 - g.t0)) };
}
/** turns done by time T (rotations don't count) */
const doneBy = (c, T) => c.steps.reduce((n, r) => n + r.toks.filter((k) => !k.rot && k.t1 <= T).length, 0);

// ---------------------------------------------------------------- the whole video: scenes one after the other
function groupFacts(solves, mean) {
  const n = solves.length, eff = solves.map(effMs), trimmed = !mean && n >= 5, cut = trimmed ? Math.max(1, Math.ceil(n * 0.05)) : 0;
  const order = eff.map((t, i) => [t, i]).sort((x, y) => x[0] - y[0]), out = new Set(cut ? [...order.slice(0, cut), ...order.slice(n - cut)].map((x) => x[1]) : []);
  const value = n === 1 ? eff[0] : avgMs(eff, n, n, trimmed);
  // a single is cut to the hundredth, an average or mean rounded to it, as the WCA does
  return { n, eff, cut, out, value, text: value === Infinity ? 'DNF' : fmtClock(n === 1 ? value : Math.round(value / 10) * 10), label: n === 1 ? 'Single' : trimmed ? `Average of ${n}` : `Mean of ${n}`, short: n === 1 ? 'single' : trimmed ? `ao${n}` : `mo${n}`, best: order[0][1] };
}

/**
 * @param spec { solves: [solve], event: '333', mean: false } – one solve makes a single, more make an average
 *             (trimmed from 5 solves on, unless mean), played one after the other
 * @returns { W, H, ms, canvas, title, caption, name, draw(ms), destroy() }
 */
export async function film(spec, format = 'square') {
  const F = FORMATS[format] || FORMATS.square, W = F.w, H = F.h, solves = spec.solves, ev = eventById(spec.event || '333'), blind = /bf$/.test(ev.id);
  const g = groupFacts(solves, !!spec.mean), many = solves.length > 1, clips = [];
  for (const s of solves) clips.push(await clipOf(s, { blind, fast: many }));
  const L = layout(W, H, many ? solves.length : 0), canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  let gl, view;
  for (let i = 0; !view; i++) { // a browser short of memory or restarting its graphics refuses a moment, not for good
    gl = document.createElement('canvas'); gl.width = gl.height = Math.round(L.cube.s);
    try { view = new CubeView(gl, { manual: true }); } catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 400 * (i + 1))); }
  }
  await fontsReady();
  const scenes = [], add = (kind, dur, x = {}) => { scenes.push({ kind, dur, t: scenes.length ? scenes[scenes.length - 1].t + scenes[scenes.length - 1].dur : 0, ...x }); };
  add('card', many ? 3200 : 2600, { fadeOut: 260 });
  clips.forEach((c, i) => {
    if (!c.cube) { add('nocube', 2400, { c, i, fadeIn: 220, fadeOut: 220 }); return; }
    add('scramble', c.scrDur, { c, i, fadeIn: 260 }); add('inspect', many ? 600 : 800, { c, i }); add('solve', LEAD + c.end, { c, i }); add('done', many ? 1900 : 3400, { c, i, fadeOut: many ? 220 : 0 });
  });
  if (many) add('card', 3800, { fadeIn: 260, end: true });
  const last = scenes[scenes.length - 1], ms = last.t + last.dur;
  const when = new Date(solves[solves.length - 1].ts || Date.now()), date = when.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const head = `${ev.name} · ${many ? g.label : blind ? 'Solve' : 'Single'}`.toUpperCase();
  const fits = new Map(); // recon rows laid out once per solve
  const D = { W, H, L, ctx, view, gl, g, clips, many, date, head, ev, fits };

  function draw(t) {
    t = clamp(t, 0, ms - 1); let k = 0; while (k + 1 < scenes.length && scenes[k + 1].t <= t) k++;
    const sc = scenes[k], l = t - sc.t;
    ctx.save(); background(D, sc);
    if (sc.kind === 'card') card(D, l, sc);
    else if (sc.kind === 'nocube') noCube(D, sc, l);
    else main(D, sc, l);
    let fade = 0; if (sc.fadeIn && l < sc.fadeIn) fade = 1 - l / sc.fadeIn; if (sc.fadeOut && sc.dur - l < sc.fadeOut) fade = Math.max(fade, 1 - (sc.dur - l) / sc.fadeOut);
    if (fade > 0) { ctx.globalAlpha = ease(fade); ctx.fillStyle = INK.bg; ctx.fillRect(0, 0, W, H); }
    ctx.restore();
  }
  const s0 = solves[0], title = many ? `${ev.name} ${g.label.toLowerCase()}: ${g.text}` : `${ev.name} ${blind ? 'solve' : 'single'}: ${timeOf(s0)}`;
  const name = `cubelab-${many ? g.short : ev.id}-${g.text.replace(':', 'm')}-${when.toISOString().slice(0, 10)}`;
  // the words that go with the file when it is shared: "My 11.89 3×3 single, reconstructed with CubeLab"
  const caption = `My ${many ? g.text : timeOf(s0)} ${ev.name} ${many ? g.label.toLowerCase() : blind ? 'solve' : 'single'}, reconstructed with CubeLab`;
  return { W, H, ms, canvas, title, caption, name, cubeBox: L.cube, scenes, clips, draw, destroy() { view.destroy(); }, at: (i, T) => cubeAt(clips[i], T) };
}

async function fontsReady() {
  if (!document.fonts || !document.fonts.load) return;
  const want = ['700 100px "JetBrains Mono"', '500 100px "JetBrains Mono"', '500 100px Inter', '600 100px Inter', '700 100px Inter', '800 100px Inter'];
  await Promise.race([Promise.all(want.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 2500))]);
}

// ---------------------------------------------------------------- where things go
function layout(W, H, n) {
  const u = Math.min(W, H) / 1080, pad = 40 * u, headH = 88 * u, rows = !n ? 0 : n <= 7 || (W > H && n <= 12) ? 1 : 2, stripH = rows ? (rows === 1 ? 84 : 136) * u : 0;
  const strip = rows ? { x: pad, y: headH + 10 * u, w: W - 2 * pad, h: stripH - 10 * u, rows } : null, top = headH + stripH + 12 * u;
  const bar = { x: pad, y: H - 34 * u, w: W - 2 * pad, h: 8 * u };
  if (W > H) { // wide: cube on the left, everything else on the right
    const s = bar.y - 22 * u - top, cube = { x: pad + 10 * u, y: top, s }, x0 = cube.x + s + 40 * u;
    const info = { x: x0, y: top, w: W - pad - x0, h: 250 * u, align: 'left' };
    return { u, pad, headH, strip, bar, cube, info, recon: { x: x0, y: info.y + info.h + 14 * u, w: info.w, h: bar.y - 24 * u - (info.y + info.h + 14 * u) } };
  }
  if (H > W * 1.3) { // phone: cube, the clock under it, then the steps
    const s = Math.min(W - 2 * pad, 880 * u), cube = { x: (W - s) / 2, y: top, s }, info = { x: pad, y: top + s + 6 * u, w: W - 2 * pad, h: 250 * u, align: 'center' };
    return { u, pad, headH, strip, bar, cube, info, recon: { x: pad, y: info.y + info.h + 14 * u, w: W - 2 * pad, h: bar.y - 24 * u - (info.y + info.h + 14 * u) } };
  }
  const recon = { x: pad, h: 330 * u }; recon.y = bar.y - 22 * u - recon.h; recon.w = W - 2 * pad;
  const mid = recon.y - 16 * u - top, s = Math.min(mid, W * 0.56), cube = { x: pad - 8 * u, y: top + (mid - s) / 2, s }, x0 = cube.x + s + 24 * u;
  return { u, pad, headH, strip, bar, cube, recon, info: { x: x0, y: top, w: W - pad - x0, h: mid, align: 'left' } };
}

// ---------------------------------------------------------------- drawing
const font = (ctx, w, px, fam = SANS) => { ctx.font = `${w} ${Math.round(px)}px ${fam}`; };
const spaced = (ctx, px) => { if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`; };
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
/** the biggest size up to max at which text fits in width */
const fitPx = (ctx, text, w, max, wt = 700, fam = MONO) => { font(ctx, wt, 100, fam); const m = ctx.measureText(text).width; return Math.min(max, m ? (100 * w) / m : max); };

function background({ ctx, W, H, L }, sc) {
  ctx.fillStyle = INK.bg; ctx.fillRect(0, 0, W, H);
  const cx = sc.kind === 'card' || sc.kind === 'nocube' ? W / 2 : L.cube.x + L.cube.s / 2, cy = sc.kind === 'card' || sc.kind === 'nocube' ? H * 0.3 : L.cube.y + L.cube.s / 2, r = Math.max(W, H) * 0.55;
  const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, 'rgba(91,140,255,0.10)'); gr.addColorStop(1, 'rgba(91,140,255,0)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
}
function header(D, left) {
  const { ctx, W, L } = D, u = L.u, y = L.headH / 2;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'right'; font(ctx, 800, 27 * u); ctx.fillStyle = INK.text; const bw = ctx.measureText('CubeLab').width; ctx.fillText('CubeLab', W - L.pad, y);
  ctx.fillStyle = INK.accent; rrect(ctx, W - L.pad - bw - 30 * u, y - 10 * u, 20 * u, 20 * u, 5 * u); ctx.fill();
  font(ctx, 500, 23 * u); ctx.fillStyle = INK.faint; const dw = ctx.measureText(D.date).width; ctx.fillText(D.date, W - L.pad - bw - 48 * u, y);
  ctx.textAlign = 'left'; font(ctx, 600, 24 * u); spaced(ctx, 2.5 * u); ctx.fillStyle = INK.muted; ctx.fillText(ellipsis(ctx, left, W - 2 * L.pad - bw - dw - 90 * u), L.pad, y); spaced(ctx, 0);
  ctx.fillStyle = INK.line; ctx.fillRect(0, L.headH - u, W, Math.max(1, u));
}
function cubePic(D, x, y, s, state, q, face = null, quarters = 0) {
  const { ctx, view, gl } = D;
  const sh = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save(); ctx.translate(x + s / 2, y + s * 0.9); ctx.scale(s * 0.3, s * 0.05); ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 7); ctx.fill(); ctx.restore();
  view.pose(state, q, face, quarters); ctx.drawImage(gl, x, y, s, s);
}

/** the result on its own: first picture of the video (what people see before they press play) and the last of an average */
function card(D, l, sc) {
  const { ctx, W, H, L, g, clips, many, ev } = D, u = L.u, s0 = clips[0], c0 = s0.solve;
  header(D, D.head);
  const phone = H > W * 1.3, cs = W > H ? H * 0.36 : phone ? W * 0.66 : H * 0.35, big = many ? g.text : c0.pen === 'dnf' ? 'DNF' : fmtClock(effMs(c0)), px = fitPx(ctx, big, W * 0.8, (phone ? 230 : 210) * u);
  const nList = many ? (g.n > 7 && W <= H ? 2 : 1) : 0, foot = !many && s0.scr ? (phone ? 260 : 170) * u : 90 * u, block = cs + 58 * u + px * 0.98 + 66 * u + nList * 58 * u + (many ? 6 * u : 0);
  const cy = L.headH + Math.max(24 * u, (H - foot - L.headH - block) / 2);
  const spin = qmul(qaxis(1, -14 + 28 * (l / sc.dur)), ORI[0].q);
  cubePic(D, (W - cs) / 2, cy, cs, many || !s0.scrStates ? C.solved() : s0.scrStates[s0.scrStates.length - 1], spin);
  let y = cy + cs + 58 * u; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  font(ctx, 700, 30 * u); spaced(ctx, 5 * u); ctx.fillStyle = INK.accent2; ctx.fillText(`${ev.name} ${many ? g.label : 'single'}`.toUpperCase(), W / 2, y); spaced(ctx, 0);
  y += px * 0.98; font(ctx, 700, px, MONO); ctx.fillStyle = !many && c0.pen === 'dnf' ? INK.warn : INK.text; ctx.fillText(big, W / 2, y);
  if (!many && c0.pen === 2) { const w = ctx.measureText(big).width; font(ctx, 700, px * 0.3, MONO); ctx.fillStyle = INK.amber; ctx.textAlign = 'left'; ctx.fillText('+2', W / 2 + w / 2 + 10 * u, y - px * 0.52); ctx.textAlign = 'center'; }
  y += 66 * u;
  if (many) {
    // the times, the ones that don't count in brackets, the best one green
    const items = g.eff.map((v, i) => ({ text: g.out.has(i) ? `(${timeOf(clips[i].solve)})` : timeOf(clips[i].solve), i })), per = items.length > 7 && W <= H ? Math.ceil(items.length / 2) : items.length;
    let lp = Math.min(40 * u, fitPx(ctx, items.slice(0, per).map((x) => x.text).join('   '), W * 0.9, 40 * u, 500));
    for (let r = 0; r * per < items.length; r++) {
      const row = items.slice(r * per, r * per + per); font(ctx, 500, lp, MONO); const gap = ctx.measureText('   ').width, w = row.reduce((a, x) => a + ctx.measureText(x.text).width, 0) + gap * (row.length - 1);
      let x = (W - w) / 2; ctx.textAlign = 'left';
      for (const it of row) { ctx.fillStyle = it.i === g.best && g.eff[it.i] !== Infinity ? INK.good : g.out.has(it.i) ? INK.muted : INK.text; ctx.fillText(it.text, x, y); x += ctx.measureText(it.text).width + gap; }
      y += lp * 1.45;
    }
    ctx.textAlign = 'center'; y += 6 * u;
    const rec = clips.filter((c) => c.cube), turns = rec.reduce((a, c) => a + c.stm, 0), secs = rec.reduce((a, c) => a + c.ms, 0);
    font(ctx, 500, 28 * u); ctx.fillStyle = INK.muted; ctx.fillText([rec.length < clips.length ? `${rec.length} of ${clips.length} recorded from the cube` : '', rec.length ? `${tps(turns, secs).toFixed(2)} tps` : ''].filter(Boolean).join(' · '), W / 2, y);
  } else if (s0.cube) {
    font(ctx, 500, 32 * u); ctx.fillStyle = INK.muted; ctx.fillText([s0.method, `${s0.stm} turns`, `${tps(s0.stm, s0.ms).toFixed(2)} tps`].filter(Boolean).join('  ·  '), W / 2, y);
  }
  if (!many && s0.scr) { // the scramble, at the bottom
    const box = { x: W * 0.08, w: W * 0.84 }; font(ctx, 500, 25 * u, MONO); const lines = wrap(ctx, s0.scrTokens, box.w);
    let yy = H - 46 * u - (lines.length - 1) * 36 * u; ctx.fillStyle = INK.faint; for (const ln of lines) { ctx.fillText(ln.join(' '), W / 2, yy); yy += 36 * u; }
  }
  if (sc.end) { font(ctx, 600, 24 * u); ctx.fillStyle = INK.faint; ctx.fillText('Made with CubeLab', W / 2, H - 46 * u); }
}
function wrap(ctx, toks, w) { const out = [[]]; let x = 0; const sp = ctx.measureText(' ').width; for (const t of toks) { const tw = ctx.measureText(t).width; if (x && x + tw > w) { out.push([]); x = 0; } out[out.length - 1].push(t); x += tw + sp; } return out; }

function noCube(D, sc, l) {
  const { ctx, W, H, L, clips } = D, u = L.u, c = sc.c;
  header(D, `${D.head} · SOLVE ${sc.i + 1}`); strip(D, sc.i, true);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  font(ctx, 600, 30 * u); ctx.fillStyle = INK.muted; ctx.fillText(`Solve ${sc.i + 1} of ${clips.length}`, W / 2, H * 0.4);
  const big = timeOf(c.solve), px = fitPx(ctx, big, W * 0.7, 200 * u); font(ctx, 700, px, MONO); ctx.fillStyle = c.pen === 'dnf' ? INK.warn : INK.text; ctx.fillText(big, W / 2, H * 0.4 + px * 1.05);
  font(ctx, 500, 28 * u); ctx.fillStyle = INK.faint; ctx.fillText('Not recorded from the cube, so there is nothing to show', W / 2, H * 0.4 + px * 1.05 + 70 * u);
}

/** the strip of times at the top of an average: done ones, this one, the ones still to come */
function strip(D, cur, curDone) {
  const { ctx, L, g, clips } = D, S = L.strip; if (!S) return; const u = L.u, n = clips.length, per = Math.ceil(n / S.rows), gap = 10 * u, cw = (S.w - gap * (per - 1)) / per, ch = (S.h - gap * (S.rows - 1)) / S.rows;
  const done = (i) => i < cur || (i === cur && curDone), fin = clips.map((_, i) => i).filter(done);
  let out = new Set(); if (g.cut && fin.length > 2 * g.cut) { const o = fin.map((i) => [g.eff[i], i]).sort((x, y) => x[0] - y[0]); out = new Set([...o.slice(0, g.cut), ...o.slice(o.length - g.cut)].map((x) => x[1])); }
  clips.forEach((c, i) => {
    const x = S.x + (i % per) * (cw + gap), y = S.y + Math.floor(i / per) * (ch + gap), now = i === cur;
    rrect(ctx, x, y, cw, ch, 10 * u); ctx.fillStyle = now ? 'rgba(91,140,255,0.16)' : done(i) ? INK.panel : 'rgba(255,255,255,0.02)'; ctx.fill();
    ctx.lineWidth = Math.max(1, (now ? 2 : 1) * u); ctx.strokeStyle = now ? INK.accent : INK.border; ctx.stroke();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; font(ctx, 600, 17 * u); ctx.fillStyle = now ? INK.accent2 : INK.faint; ctx.fillText(String(i + 1), x + 10 * u, y + ch / 2);
    const t = done(i) ? (out.has(i) ? `(${timeOf(c.solve)})` : timeOf(c.solve)) : now ? '…' : '–', px = Math.min(30 * u, ch * 0.5, fitPx(ctx, t, cw - 40 * u, 30 * u, 700));
    ctx.textAlign = 'center'; font(ctx, 700, px, MONO); ctx.fillStyle = !done(i) ? INK.dim : out.has(i) ? INK.muted : c.pen === 'dnf' ? INK.warn : INK.text; ctx.fillText(t, x + cw / 2 + 10 * u, y + ch / 2 + u);
  });
}

/** a solve: scrambling, inspection, the solve itself, the time */
function main(D, sc, l) {
  const { ctx, L, many, clips } = D, u = L.u, c = sc.c, I = L.info;
  header(D, `${many ? `${D.ev.name} · ${D.g.short} · SOLVE ${sc.i + 1}/${clips.length}` : D.head}${c.method ? ` · ${c.method}` : ''}`.toUpperCase());
  strip(D, sc.i, sc.kind === 'done');
  const T = sc.kind === 'solve' ? l - LEAD : sc.kind === 'done' ? c.end : -LEAD;
  // the cube
  let pic;
  if (sc.kind === 'scramble') {
    const k = c.scrTimes ? c.scrTimes.findIndex((x) => l < x.t1) : -1;
    if (!c.scrMoves) pic = { state: c.states[0], q: ORI[0].q };
    else if (k < 0) pic = { state: c.scrStates[c.scrStates.length - 1], q: ORI[0].q };
    else { const x = c.scrTimes[k], m = c.scrMoves[k]; pic = { state: c.scrStates[k], q: ORI[0].q, face: l >= x.t0 ? m.face : null, quarters: m.amount * ease((l - x.t0) / (x.t1 - x.t0)) }; }
  } else if (sc.kind === 'inspect') pic = c.played ? { ...holdAt(c, clamp(l / (sc.dur * 0.85), 0, 1)), q: ORI[0].q } : { state: c.states[0], q: slerp(ORI[0].q, c.q0, ease(l / (sc.dur * 0.85))) };
  else { const at = cubeAt(c, T); pic = { ...at, q: c.qAt(T) }; }
  cubePic(D, L.cube.x, L.cube.y, L.cube.s, pic.state, pic.q, pic.face, pic.quarters);
  // the clock and what's happening
  const row = sc.kind === 'solve' ? c.steps.find((r) => T <= r.end) || c.steps[c.steps.length - 1] : null;
  const what = sc.kind === 'scramble' ? ['', INK.muted] : sc.kind === 'inspect' ? ['Inspection', INK.muted] : sc.kind === 'done' ? (c.pen === 'dnf' ? [c.method, INK.muted] : [c.method ? `Solved · ${c.method}` : 'Solved', INK.good]) : row && !row.raw ? [row.label, KIND[row.kind] || INK.muted] : ['', INK.muted];
  const n = sc.kind === 'done' ? c.stm : sc.kind === 'solve' ? doneBy(c, T) : 0, secs = sc.kind === 'done' ? c.ms : T;
  const stats = sc.kind === 'scramble' || sc.kind === 'inspect' ? '' : `${n} turn${n === 1 ? '' : 's'}${secs > 900 ? `  ·  ${tps(n, secs).toFixed(sc.kind === 'done' ? 2 : 1)} tps` : ''}`;
  let clock = fmtClock(clamp(T, 0, c.ms)), colour = T <= 0 ? INK.muted : INK.text, sub = '';
  if (sc.kind === 'done') { if (c.pen === 'dnf') { clock = 'DNF'; colour = INK.warn; sub = `(${fmtClock(c.ms)})`; } else { clock = fmtClock(effMs(c.solve)); colour = c.pen === 2 ? INK.amber : INK.good; if (c.pen === 2) sub = `${fmtClock(c.ms)} + 2`; } }
  const pop = sc.kind === 'done' ? 1 + 0.07 * Math.sin(Math.PI * clamp(l / 320, 0, 1)) : 1;
  info(D, I, what, clock, colour, sub, stats, pop, fmtClock(Math.max(c.end, effMs(c.solve) === Infinity ? 0 : effMs(c.solve))).replace(/\d/g, '0'));
  // the steps, or the scramble while it is being done
  if (sc.kind === 'scramble') scramblePanel(D, c, l); else recon(D, c, sc.kind === 'inspect' ? -LEAD - 0.5 : T, sc.kind);
  progress(D, c, sc.kind === 'scramble' || sc.kind === 'inspect' ? -1 : T);
}
function info(D, I, [label, lc], clock, colour, sub, stats, pop, ref) {
  const { ctx, L } = D, u = L.u, centre = I.align === 'center', x = centre ? I.x + I.w / 2 : I.x;
  const cpx = fitPx(ctx, ref.length > clock.length ? ref : clock, I.w * (centre ? 0.7 : 0.98), (centre ? 168 : L.cube.s > 800 ? 160 : 132) * u);
  const block = 40 * u + cpx * 1.02 + (sub ? 44 * u : 0) + 54 * u, y0 = centre ? I.y + 6 * u : I.y + Math.max(0, (I.h - block) / 2);
  ctx.textAlign = centre ? 'center' : 'left'; ctx.textBaseline = 'alphabetic';
  font(ctx, 700, 32 * u); ctx.fillStyle = lc;
  if (label) { if (!centre && lc !== INK.muted) { rrect(ctx, x, y0 + 6 * u, 8 * u, 28 * u, 3 * u); ctx.fill(); ctx.fillText(ellipsis(ctx, label, I.w - 22 * u), x + 22 * u, y0 + 32 * u); } else ctx.fillText(ellipsis(ctx, label, I.w), x, y0 + 32 * u); }
  let y = y0 + 40 * u + cpx * 0.95;
  ctx.save(); ctx.translate(x, y - cpx * 0.35); ctx.scale(pop, pop); font(ctx, 700, cpx, MONO); ctx.fillStyle = colour; ctx.fillText(clock, 0, cpx * 0.35); ctx.restore();
  if (sub) { y += 44 * u; font(ctx, 600, 30 * u, MONO); ctx.fillStyle = INK.muted; ctx.fillText(sub, x, y); }
  if (stats) { y += 54 * u; font(ctx, 500, 30 * u); ctx.fillStyle = INK.muted; ctx.fillText(stats, x, y); }
}

/** the rows of moves laid out to fit the panel (or scrolled, if they can't) */
function fitRows(D, c, R) {
  const key = c; if (D.fits.has(key)) return D.fits.get(key);
  const { ctx, L } = D, u = L.u, padX = 20 * u;
  let best = null;
  // the biggest text that fits; below 23 px (at 1080) it would be too small on a phone, so it scrolls instead
  for (let px = 38 * u; px >= 23 * u; px -= u) {
    font(ctx, 600, px * 0.92); const names = Math.max(...c.rows.map((r) => ctx.measureText(r.label).width)) + 40 * u;
    font(ctx, 500, px, MONO); const cw = ctx.measureText('M').width, sp = cw, lh = px * 1.42, labelW = Math.min(names, R.w * 0.32), timeW = cw * 6.2;
    const mx = R.x + padX + labelW, mw = R.w - 2 * padX - labelW - timeW; let y = 14 * u; const rows = [];
    for (const r of c.rows) {
      const lines = [[]]; let x = 0;
      for (const t of r.toks) { const w = t.text.length * cw; if (x && x + w > mw) { lines.push([]); x = 0; } lines[lines.length - 1].push({ ...t, x: mx + x, w }); x += w + sp; }
      rows.push({ r, y, h: lines.length * lh, lines }); y += lines.length * lh + 6 * u;
    }
    best = { px, lh, rows, h: y + 8 * u, labelW, timeW, padX, top: 0 };
    if (best.h <= R.h) { best.top = Math.min(40 * u, (R.h - best.h) / 2); break; }
  }
  D.fits.set(key, best); return best;
}
function recon(D, c, T, phase) {
  const { ctx, L } = D, u = L.u, R = L.recon, f = fitRows(D, c, R);
  rrect(ctx, R.x, R.y, R.w, R.h, 16 * u); ctx.fillStyle = INK.panel; ctx.fill(); ctx.lineWidth = Math.max(1, u); ctx.strokeStyle = INK.border; ctx.stroke();
  // scroll so the step under way stays in sight, gliding from one step to the next
  let off = 0;
  if (f.h > R.h) {
    const at = (i) => clamp(f.rows[i].y + f.rows[i].h / 2 - R.h * 0.42, 0, f.h - R.h);
    let k = phase === 'done' ? -1 : f.rows.findIndex((x) => T <= x.r.end && x.r.label !== 'Inspection'); if (k < 0) k = f.rows.length - 1;
    const from = k ? at(k - 1) : 0; off = from + (at(k) - from) * ease((T - f.rows[k].r.start) / 300);
    if (phase === 'done') off = at(k);
  }
  ctx.save(); rrect(ctx, R.x, R.y, R.w, R.h, 16 * u); ctx.clip();
  for (const row of f.rows) {
    const y = R.y + f.top + row.y - off, r = row.r; if (y > R.y + R.h || y + row.h < R.y) continue;
    const insp = r.label === 'Inspection', now = insp ? phase === 'inspect' : phase === 'solve' && T >= r.start && T <= r.end, over = phase === 'done' || (phase === 'solve' && (insp || T > r.end)), started = now || over;
    if (now) { ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fillRect(R.x, y - 4 * u, R.w, row.h + 6 * u); }
    ctx.fillStyle = KIND[r.kind] || INK.muted; ctx.globalAlpha = over || now ? 1 : 0.35; rrect(ctx, R.x + f.padX, y + f.lh * 0.18, 5 * u, row.h - f.lh * 0.3, 2 * u); ctx.fill(); ctx.globalAlpha = 1;
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; font(ctx, 600, f.px * 0.92); ctx.fillStyle = over || now ? INK.text : started ? INK.muted : INK.faint;
    ctx.fillText(ellipsis(ctx, r.label, f.labelW - 22 * u), R.x + f.padX + 16 * u, y + f.lh * 0.74);
    font(ctx, 500, f.px, MONO);
    row.lines.forEach((ln, li) => ln.forEach((t) => {
      const ty = y + li * f.lh + f.lh * 0.74, done = phase === 'done' || (phase === 'solve' && t.t1 <= T), going = !done && T >= t.t0 && (phase === 'solve' || phase === 'inspect');
      if (going) { rrect(ctx, t.x - 4 * u, ty - f.px * 0.92, t.w + 8 * u, f.px * 1.22, 6 * u); ctx.fillStyle = 'rgba(91,140,255,0.22)'; ctx.fill(); }
      ctx.fillStyle = going ? INK.accent2 : done ? (t.rot ? INK.muted : INK.text) : INK.dim; ctx.fillText(t.text, t.x, ty);
    }));
    if ((over || now) && r.time !== undefined) { ctx.textAlign = 'right'; font(ctx, 500, f.px * 0.92, MONO); ctx.fillStyle = over ? INK.muted : INK.accent2; ctx.fillText(((over ? r.end - r.start : T - r.start) / 1000).toFixed(2), R.x + R.w - f.padX, y + f.lh * 0.74); }
  }
  // the list goes on above or below: fade it out at the edge
  if (f.h > R.h) for (const [y0, show, dir] of [[R.y, off > 1, 1], [R.y + R.h, off < f.h - R.h - 1, -1]]) {
    if (!show) continue; const e = 34 * u, gr = ctx.createLinearGradient(0, y0, 0, y0 + dir * e); gr.addColorStop(0, INK.panel); gr.addColorStop(1, 'rgba(19,20,25,0)'); ctx.fillStyle = gr; ctx.fillRect(R.x, Math.min(y0, y0 + dir * e), R.w, e);
  }
  ctx.restore();
}
const ellipsis = (ctx, s, w) => { if (ctx.measureText(s).width <= w) return s; let t = s; while (t.length > 1 && ctx.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; };

function scramblePanel(D, c, l) {
  const { ctx, L } = D, u = L.u, R = L.recon;
  rrect(ctx, R.x, R.y, R.w, R.h, 16 * u); ctx.fillStyle = INK.panel; ctx.fill(); ctx.lineWidth = Math.max(1, u); ctx.strokeStyle = INK.border; ctx.stroke();
  const k = c.scrTimes ? c.scrTimes.findIndex((x) => l < x.t1) : -1, toks = c.scrTokens;
  let px = 54 * u, lines;
  for (; px > 20 * u; px -= 2 * u) { font(ctx, 600, px, MONO); lines = wrap(ctx, toks, R.w - 70 * u); if (lines.length * px * 1.5 + 60 * u <= R.h) break; }
  font(ctx, 600, 22 * u); spaced(ctx, 3 * u); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = INK.faint;
  const top = R.y + (R.h - lines.length * px * 1.5 - 44 * u) / 2; ctx.fillText('SCRAMBLE', R.x + R.w / 2, top + 22 * u); spaced(ctx, 0);
  font(ctx, 600, px, MONO); const sp = ctx.measureText(' ').width; let i = 0;
  lines.forEach((ln, li) => {
    const w = ln.reduce((a, t) => a + ctx.measureText(t).width, 0) + sp * (ln.length - 1); let x = R.x + (R.w - w) / 2; const y = top + 44 * u + (li + 0.8) * px * 1.5;
    ctx.textAlign = 'left';
    for (const t of ln) { const done = !c.scrTimes || k < 0 || i < k, now = c.scrTimes && i === k && l >= c.scrTimes[k].t0; ctx.fillStyle = now ? INK.accent2 : done ? INK.text : INK.dim; ctx.fillText(t, x, y); x += ctx.measureText(t).width + sp; i++; }
  });
}
function progress(D, c, T) {
  const { ctx, L } = D, u = L.u, B = L.bar;
  rrect(ctx, B.x, B.y, B.w, B.h, B.h / 2); ctx.fillStyle = INK.line; ctx.fill();
  const total = Math.max(1, c.end); let x = B.x;
  for (const r of c.steps) {
    const w = (B.w * (r.end - r.start)) / total; if (w <= 0) continue;
    ctx.fillStyle = KIND[r.kind] || INK.muted; ctx.globalAlpha = 0.22; ctx.fillRect(x, B.y, w, B.h);
    const done = clamp((T - r.start) / Math.max(1, r.end - r.start), 0, 1); ctx.globalAlpha = 1; if (done > 0) ctx.fillRect(x, B.y, w * done, B.h);
    x += w;
  }
  ctx.globalAlpha = 1;
  if (T >= 0) { const px = B.x + B.w * clamp(T / total, 0, 1); ctx.fillStyle = INK.text; ctx.beginPath(); ctx.arc(px, B.y + B.h / 2, B.h * 0.95, 0, 7); ctx.fill(); }
}

// ---------------------------------------------------------------- making the file
const yieldNow = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
const bitrate = (W, H, fps, bpp = 0.04) => Math.round(W * H * fps * bpp);
/** H.264's quantizer for every picture (lower = sharper, bigger): 24 kept every picture of a shaky-handed solve sharp
 *  (34 dB or better in the cube, 7.5 MB for a 23 s single); a steady 1.4 Mbps smeared the cube whenever it moved */
const QP = 24;
/** an H.264 setting this browser can encode at this size, or null; `tune` { modes, hws, bpp, qp } is for trying others.
 *  The same quality for every picture first (the encoder spends what a moving cube needs), else a bitrate: 0.12 bits a
 *  pixel at 60 fps (0.16 at 30) is what Chromium's software encoder needs to be as sharp (Opera GX 122 has no hardware
 *  H.264 and no quantizer: at 0.04 it made the grainy videos, 29 dB at worst) */
async function avcConfig(W, H, fps, tune = {}) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  for (const mode of tune.modes || ['quantizer', 'variable', 'constant']) for (const codec of ['avc1.64002A', 'avc1.4D402A', 'avc1.42E02A', 'avc1.640033', 'avc1.42E033']) {
    for (const hw of tune.hws || ['no-preference', 'prefer-software']) {
      const cfg = { codec, width: W, height: H, bitrate: bitrate(W, H, fps, tune.bpp ?? (fps > 40 ? 0.12 : 0.16)), bitrateMode: mode, framerate: fps, avc: { format: 'avc' }, latencyMode: 'quality', hardwareAcceleration: hw };
      if (mode === 'quantizer') delete cfg.bitrate;
      try { const s = await VideoEncoder.isConfigSupported(cfg); if (s.supported) return s.config || cfg; } catch { /* next */ }
    }
  }
  return null;
}
/** 60 pictures a second, 30 for a video over 40 s (averages): half the size, and smooth enough */
export const fpsFor = (ms) => (ms > 40000 ? 30 : 60);
/** the type MediaRecorder will make here, MP4 first */
export const recorderType = () => (typeof MediaRecorder === 'undefined' ? null : ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || null);
/** how this browser will make the video: 'mp4' quickly, 'live' in real time, or null (can't) */
export async function howFor(format = 'square', fps = 60) { const F = FORMATS[format] || FORMATS.square; return (await avcConfig(F.w, F.h, fps)) ? 'mp4' : recorderType() && HTMLCanvasElement.prototype.captureStream ? 'live' : null; }

/**
 * @returns { blob, type, ext, how: 'mp4' | 'live', frames, fps } – fps 60, or 30 past 40 s unless given
 * onProgress(0…1) while it works; signal (AbortSignal) stops it
 */
export async function encode(f, { fps = 0, onProgress = () => {}, signal = null, live = false, tune = {} } = {}) {
  fps = fps || fpsFor(f.ms); const cfg = live ? null : await avcConfig(f.W, f.H, fps, tune);
  if (!cfg) return recordLive(f, { fps: Math.min(fps, 30), onProgress, signal });
  const n = Math.ceil((f.ms * fps) / 1000), out = []; let desc = null, fail = null;
  const enc = new VideoEncoder({
    output: (chunk, meta) => { const d = meta && meta.decoderConfig && meta.decoderConfig.description; if (d && !desc) desc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); out.push({ data: b, ts: chunk.timestamp, key: chunk.type === 'key' }); },
    error: (e) => { fail = e; },
  });
  enc.configure(cfg);
  const room = () => new Promise((r) => { const t = setTimeout(r, 40); enc.addEventListener('dequeue', () => { clearTimeout(t); r(); }, { once: true }); });
  try {
    for (let i = 0; i < n; i++) {
      if (signal && signal.aborted) throw new DOMException('Stopped', 'AbortError'); if (fail) throw fail;
      f.draw((i * 1000) / fps);
      const frame = new VideoFrame(f.canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      enc.encode(frame, { keyFrame: i % (fps * 4) === 0, ...(cfg.bitrateMode === 'quantizer' ? { avc: { quantizer: tune.qp ?? QP } } : {}) }); frame.close();
      while (enc.encodeQueueSize > 6 && !fail) await room();
      if (i % 12 === 0) { onProgress(i / n); await yieldNow(); }
    }
    await enc.flush(); if (fail) throw fail;
  } finally { if (enc.state !== 'closed') enc.close(); }
  if (!desc) throw new Error('The encoder gave no H.264 settings');
  onProgress(1);
  return { blob: muxMp4({ width: f.W, height: f.H, chunks: out, description: desc, end: Math.round((n * 1e6) / fps) }), type: 'video/mp4', ext: 'mp4', how: 'mp4', frames: n, fps, cfg, ...(tune.keep ? { chunks: out, desc } : {}) };
}

/** real time: draw each picture when its moment comes while MediaRecorder films the canvas (a real-time encoder
 *  needs far more bits for the same picture, hence 0.1 bit a pixel) */
async function recordLive(f, { fps, onProgress, signal }) {
  const type = recorderType(); if (!type || !f.canvas.captureStream) throw new Error('This browser can’t make videos');
  const stream = f.canvas.captureStream(fps), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitrate(f.W, f.H, fps, 0.1) }), parts = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });
  // a worker's clock keeps going when the tab is in the background (the page's own timers slow to once a second)
  const tick = new Worker(URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${Math.floor(1000 / fps)})`], { type: 'text/javascript' })));
  f.draw(0); rec.start(1000); const t0 = performance.now(); let frames = 0;
  try {
    await new Promise((resolve, reject) => {
      tick.onmessage = () => {
        if (signal && signal.aborted) { reject(new DOMException('Stopped', 'AbortError')); return; }
        const t = performance.now() - t0; f.draw(Math.min(t, f.ms - 1)); frames++; onProgress(Math.min(1, t / f.ms));
        if (t >= f.ms) resolve();
      };
    });
  } finally { tick.terminate(); if (rec.state !== 'inactive') rec.stop(); stream.getTracks().forEach((t) => t.stop()); }
  await stopped;
  const base = type.split(';')[0];
  return { blob: new Blob(parts, { type: base }), type: base, ext: base === 'video/mp4' ? 'mp4' : 'webm', how: 'live', frames };
}
