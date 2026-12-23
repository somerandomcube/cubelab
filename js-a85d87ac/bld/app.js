// BLD Memo page: inputs → solveBLD → net, memo, step-by-step solution, explanation.

import { solveBLD, METHODS, defaultHelper } from './methods.js';
import {
  TYPE, PIECE, SPEFFZ_ORDER, SPEFFZ, stickerName, pieceName, slotOf, makeLettering, COLOR_HEX,
  COLOR_LIST, OPPOSITE, aligned,
} from './pieces.js';
import { format, FACES, expand, invert, simplify } from './cube.js';
import { notationOf, styleNotation, ALG, M2_ADVANCED, M2_CLASSIC } from './algbank.js';
import { createPlayer } from '../vendor.js';
import { keyFor } from '../pairs/store.js';
import { initPairHover } from '../pairs/hover.js';
import { storyCard } from '../pairs/storycard.js';

const $ = (id) => document.getElementById(id);
const S = slotOf;
const STORE = 'cubelab.bld.v1';
const TYPES = ['e', 'c'];
const TNAME = { e: 'Edges', c: 'Corners' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);

let lettering = makeLettering();
let lastResult = null;
let player = null;
let drawStory = null;

// ------------------------------------------------------------------ settings

const DEFAULTS = {
  scramble: '', holdTop: 'white', holdFront: 'green', scrTop: 'white', scrFront: 'green',
  eMethod: 'm2', eBuffer: 'DF', eHelper: 'UB', cMethod: 'op', cBuffer: 'UBL', cHelper: 'RDF',
  m2Set: 'advanced', eAny: false, cAny: false, order: 'edges', wide: 'Rw',
  lettersC: SPEFFZ, lettersE: SPEFFZ, breakC: '', breakE: '', showLetters: true,
};
let settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { /* storage unavailable */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* ignore */ } };

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 1800);
}

// ------------------------------------------------------------------ form

function fillColorSelect(sel, value, exclude = []) {
  sel.innerHTML = COLOR_LIST.filter((c) => !exclude.includes(c))
    .map((c) => `<option value="${c}">${cap(c)}</option>`).join('');
  sel.value = exclude.includes(value) ? sel.options[0].value : value;
}

function syncColors() {
  fillColorSelect($('holdTop'), settings.holdTop);
  settings.holdTop = $('holdTop').value;
  fillColorSelect($('holdFront'), settings.holdFront, [settings.holdTop, OPPOSITE[settings.holdTop]]);
  settings.holdFront = $('holdFront').value;
  fillColorSelect($('scrTop'), settings.scrTop);
  settings.scrTop = $('scrTop').value;
  fillColorSelect($('scrFront'), settings.scrFront, [settings.scrTop, OPPOSITE[settings.scrTop]]);
  settings.scrFront = $('scrFront').value;
}

const stickerLabel = (slot) => `${stickerName(slot)} (${lettering[slot]})`;

function syncPiece(t) {
  const method = settings[t + 'Method'];
  const meta = METHODS[t][method];
  const mSel = $(t + 'Method');
  mSel.innerHTML = Object.entries(METHODS[t]).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join('');
  mSel.value = method;
  const card = document.querySelector(`.piece-card[data-type="${t}"]`);
  card.classList.toggle('is-m2', method === 'm2');
  card.classList.toggle('is-eka', method === 'eka');

  const slots = SPEFFZ_ORDER[t];
  const bSel = $(t + 'Buffer'), hSel = $(t + 'Helper');
  bSel.innerHTML = slots.map((s) => `<option value="${stickerName(s)}">${stickerLabel(s)}</option>`).join('');
  if (meta.fixed) settings[t + 'Buffer'] = meta.buffer;
  bSel.value = settings[t + 'Buffer'];
  bSel.disabled = !!meta.fixed;
  const b = S(settings[t + 'Buffer']);
  hSel.innerHTML = slots.filter((s) => PIECE[s] !== PIECE[b])
    .map((s) => `<option value="${stickerName(s)}">${stickerLabel(s)}</option>`).join('');
  if (meta.fixed) settings[t + 'Helper'] = meta.helper;
  let h = settings[t + 'Helper'];
  if (!h || !SPEFFZ_ORDER[t].some((s) => stickerName(s) === h) || PIECE[S(h)] === PIECE[b]) {
    const d = defaultHelper(t, method, b);
    h = d != null ? stickerName(d) : hSel.options[0].value;
  }
  hSel.value = h;
  settings[t + 'Helper'] = h;
  hSel.disabled = !!meta.fixed;
  $(t + 'HelperLbl').textContent = meta.helperLabel;
  $(t + 'Any').checked = !!settings[t + 'Any'];

  let note = '';
  if (method === 'm2') note = 'M2 always uses buffer DF and target spot UB.';
  if (t === 'c' && method === 'op') note = 'Read the U sticker of UBL (A) and the swap spot is RDF (P). J Perm\'s tutorial reads the left sticker (LUB = E) instead — then the swap spot is DFR (V).';
  if (method === '3style') note = 'The helper is only used for parity (the piece swapped with the buffer when the target count is odd).';
  $(t + 'Note').textContent = note;
}

function readForm() {
  settings.scramble = $('scramble').value;
  for (const k of ['holdTop', 'holdFront', 'scrTop', 'scrFront', 'm2Set', 'order', 'wide']) settings[k] = $(k).value;
  for (const t of TYPES) {
    settings[t + 'Buffer'] = $(t + 'Buffer').value;
    settings[t + 'Helper'] = $(t + 'Helper').value;
    settings[t + 'Any'] = $(t + 'Any').checked;
  }
  settings.lettersC = $('lettersC').value;
  settings.lettersE = $('lettersE').value;
  settings.breakC = $('breakC').value;
  settings.breakE = $('breakE').value;
  settings.showLetters = $('showLetters').checked;
}

function writeForm() {
  $('scramble').value = settings.scramble;
  syncColors();
  for (const k of ['m2Set', 'order', 'wide']) $(k).value = settings[k];
  $('lettersC').value = settings.lettersC;
  $('lettersE').value = settings.lettersE;
  $('breakC').value = settings.breakC;
  $('breakE').value = settings.breakE;
  $('showLetters').checked = settings.showLetters;
  TYPES.forEach(syncPiece);
}

function validLetters(str) {
  const chars = [...str.trim()];
  return chars.length === 24 && new Set(chars).size === 24 ? chars.join('') : null;
}

// ------------------------------------------------------------------ solve

let timer = null;
function schedule() { clearTimeout(timer); timer = setTimeout(run, 120); }

function run() {
  const errBox = $('scrambleError');
  errBox.classList.add('hidden');
  const lc = validLetters(settings.lettersC), le = validLetters(settings.lettersE);
  const lErr = $('letterError');
  if (!lc || !le) {
    lErr.textContent = 'Letter schemes need exactly 24 different characters each.';
    lErr.classList.remove('hidden');
  } else lErr.classList.add('hidden');
  lettering = makeLettering({ c: lc || SPEFFZ, e: le || SPEFFZ });

  if (!settings.scramble.trim()) { showEmpty(); return; }
  const config = {
    scramble: settings.scramble,
    scrOri: { top: settings.scrTop, front: settings.scrFront },
    hold: { top: settings.holdTop, front: settings.holdFront },
    order: settings.order,
    m2Set: settings.m2Set,
    letters: { c: lc || SPEFFZ, e: le || SPEFFZ },
    breakPriority: { c: settings.breakC.trim(), e: settings.breakE.trim() },
  };
  for (const t of TYPES) {
    config[t] = {
      method: settings[t + 'Method'], buffer: S(settings[t + 'Buffer']), helper: S(settings[t + 'Helper']),
      anyOrientation: settings[t + 'Method'] === 'eka' && settings[t + 'Any'],
    };
  }
  let res;
  try {
    res = solveBLD(config);
  } catch (e) {
    if (!/^Unknown move|Unclosed|Missing|Unexpected|orientation/.test(e.message)) console.error(e);
    errBox.textContent = e.message;
    errBox.classList.remove('hidden');
    showEmpty();
    return;
  }
  lastResult = res;
  render(res);
}

function showEmpty() {
  $('emptyState').classList.remove('hidden');
  $('results').classList.add('hidden');
}

// ------------------------------------------------------------------ rendering helpers

const fmt = (m) => format(m, settings.wide);
const L = (slot) => esc(lettering[slot]); // HTML-safe letter
const swatch = (c) => `<span class="swatch" style="background:${COLOR_HEX[c]}"></span>`;
const code = (s) => `<code>${esc(s)}</code>`;
const note = (s) => styleNotation(s, settings.wide);

// Inverse of a notation string, keeping commutator form where possible.
function splitTop(s, sep) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === sep && depth === 0) return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  }
  return null;
}
function invertNotation(str) {
  const s = str.trim();
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1);
    const conj = splitTop(inner, ':');
    if (conj) return `[${conj[0]}: ${invertNotation(conj[1])}]`;
    const comm = splitTop(inner, ',');
    if (comm) return `[${comm[1]}, ${comm[0]}]`;
  }
  return format(invert(expand(s)), 'r');
}

function tableNotation(entry) {
  const base = entry.inverse ? invertNotation(entry.notation.replace(/^\((.*)\)'$/s, '$1')) : entry.notation;
  return note(base);
}

function algHTML(r) {
  if (!r || r.kind === 'none') return '<span class="dim">—</span>';
  if (r.kind === 'table') {
    const n = esc(tableNotation({ notation: r.tableNotation, inverse: r.inverse }));
    return r.label === 'parity' ? `<span class="name">${esc(r.name)}</span> ${n}` : n;
  }
  let s = esc(notationOf(r, settings.wide));
  if (r.kind === 'pll' && r.name) s = s.replace(esc(r.name) + ': ', `<span class="name">${esc(r.name)}</span> `);
  return s;
}

// ------------------------------------------------------------------ net

const NET_POS = { U: [3, 0], L: [0, 3], F: [3, 3], R: [6, 3], B: [9, 3], D: [3, 6] };
function renderNet(res) {
  const { rel, holdColors } = res.cube;
  const bufs = new Set(TYPES.map((t) => res.config[t].buffer));
  let html = '';
  for (let i = 0; i < 54; i++) {
    const f = FACES[Math.floor(i / 9)];
    const k = i % 9, r = Math.floor(k / 3), c = k % 3;
    const [x0, y0] = NET_POS[f];
    const col = COLOR_HEX[holdColors[FACES[Math.floor(rel[i] / 9)]]];
    const isCtr = k === 4;
    const label = isCtr ? f : lettering[i];
    const cls = ['st', isCtr ? 'ctr' : '', bufs.has(i) ? 'buf' : ''].join(' ');
    const title = isCtr ? `${f} centre` : `${stickerName(i)} · letter ${lettering[i]}${bufs.has(i) ? ' · buffer' : ''}`;
    html += `<div class="${cls}" title="${esc(title)}" style="grid-column:${x0 + c + 1};grid-row:${y0 + r + 1};background:${col}">${esc(label)}</div>`;
  }
  const net = $('net');
  net.innerHTML = html;
  net.classList.toggle('noletters', !settings.showLetters);
}

// ------------------------------------------------------------------ memo

function partHeader(part) {
  const meta = METHODS[part.type][part.method];
  const n = part.targets.length;
  return `<h4>${TNAME[part.type]} · ${meta.name} <span class="sub">buffer ${stickerName(part.buffer)} (${L(part.buffer)})` +
    `${part.method !== '3style' ? ` · ${meta.helperLabel.toLowerCase()} ${stickerName(part.helper)} (${L(part.helper)})` : ''}` +
    ` · ${n} letter${n === 1 ? '' : 's'}${part.odd ? ' · odd → parity' : ''}</span></h4>`;
}

// the word of the letter pair that target number i belongs to (js/pairs/hover.js shows it)
const partLetters = (part) => part.targets.map((t) => lettering[t]);
function pairAttrs(part, i) {
  const k = i - (i % 2);
  return `data-pair="${esc(keyFor(partLetters(part).slice(k, k + 2)))}" tabindex="0" role="button"`;
}

function memoLetters(part) {
  if (!part.targets.length) return `<div class="memo-empty">${part.cancelled == null ? 'Already solved — nothing' : 'Nothing'} to memorise.</div>`;
  const items = part.targets.map((t, i) => {
    const step = part.method === 'm2' ? part.steps[i] : null;
    const cls = ['ltr'];
    let extra = '';
    if (part.breaks.includes(i)) cls.push('brk');
    if (part.appended === t && i === part.targets.length - 1) cls.push('par');
    if (part.method === 'm2' && step && step.m2Swap != null && step.index === i) {
      cls.push('swp');
      extra = `<span class="to">→${L(step.m2Swap)}</span>`;
    }
    const title = `${stickerName(t)}${part.breaks.includes(i) ? ' · cycle break' : ''}`;
    return `<span class="${cls.join(' ')}" data-note="${esc(title)}">${L(t)}${extra}</span>`;
  });
  let html = '<div class="pairs">';
  for (let i = 0; i < items.length; i += 2) html += `<span class="pair" ${pairAttrs(part, i)}>${items[i]}${items[i + 1] || ''}</span>`;
  return html + '</div>';
}

function memoNotes(part, res) {
  const notes = [];
  const t = part.type;
  if (part.weakSwap != null) {
    const bp = aligned(part.buffer), pp = aligned(part.weakSwap);
    const swaps = bp.map((s, k) => `${L(s)}↔${L(pp[k])}`).join(', ');
    notes.push(`<b>Weak swap</b> (odd parity): memorised as if the ${pieceName(part.buffer)} and ${pieceName(part.weakSwap)} pieces had exchanged identities — write ${swaps} whenever you meet those stickers. The cube ends with those two pieces swapped, which the parity algorithm fixes.`);
  }
  if (part.appended != null) {
    notes.push(`<b>Parity</b>: odd number of letters, so the last letter is paired with <b>${L(part.appended)}</b> (${stickerName(part.appended)}). That leaves ${pieceName(part.buffer)} and ${pieceName(part.appended)} swapped for the parity algorithm.`);
  }
  if (part.cancelled != null) {
    notes.push(`<b>Parity</b>: odd number of letters, and the last one is <b>${L(part.cancelled)}</b> (${stickerName(part.cancelled)}), the parity piece itself. Leave it out: ${pieceName(part.buffer)} and ${pieceName(part.cancelled)} are then already swapped for the parity algorithm.`);
  }
  if (part === res.second && part.tracedAfter && part.tracedAfter.length) {
    const first = TNAME[res.first.type].toLowerCase();
    notes.push(`<b>Traced after the ${first}</b>: your ${first} change the ${part.tracedAfter.join(' / ')} pieces (side effect of an odd number of ${res.first.plan && res.first.plan.swap.standard ? (res.first.type === 'e' ? 'T/J perms' : 'Y perms') : 'swap algorithms'}), so these letters describe the cube as it is when you start the ${TNAME[t].toLowerCase()} — memorise them as if ${part.tracedAfter.join(' and ')} were swapped. No parity algorithm is needed.`);
  }
  if (part.breaks.length) {
    notes.push(`Cycle break${part.breaks.length > 1 ? 's' : ''} (underlined): ${part.breaks.map((i) => `<b>${L(part.targets[i])}</b>`).join(', ')} — the buffer piece came home early, so you shoot to the next unsolved piece and later return to it.`);
  }
  for (const m of part.misoriented) {
    notes.push(m.isBuffer
      ? `The buffer ${m.piece} is ${m.how} in place — you start with a cycle break; the buffer's ${m.how.startsWith('flip') ? 'flip' : 'twist'} is carried through that cycle and resolved when it closes (so the closing letter can be a different sticker of the break-in piece).`
      : `${m.piece} is ${m.how} in place → memorised as two letters (break into it, then shoot to its other sticker).`);
  }
  if (part.method === 'm2') {
    const sw = part.steps.filter((s) => s.m2Swap != null).map((s) => `${L(s.targets[0])}→${L(s.m2Swap)}`);
    if (sw.length) notes.push(`<b>M2 second-letter rule</b> applied: ${sw.join(', ')} (UF/DB are swapped after an odd number of M2s).`);
  }
  if (part.method === 'orozco') {
    const skips = part.steps.filter((s) => s.skip).map((s) => L(s.targets[0]));
    if (skips.length) notes.push(`Helper letter ${skips.join(', ')}: nothing to execute (the helper target is solved by the other half of the pair).`);
  }
  return notes.length ? `<ul class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : '';
}

function renderMemo(res) {
  const parts = [res.first, res.second];
  // memorise corners first is common, but show in execution order
  const legend = [];
  if (parts.some((p) => p.breaks.length)) legend.push('<span><i style="box-shadow: inset 0 -3px 0 var(--accent2)">X</i> cycle break</span>');
  if (parts.some((p) => p.method === 'm2' && p.steps.some((s) => s.m2Swap != null))) {
    legend.push(`<span><i style="color:var(--amber)">${L(S('UF'))}→${L(S('DB'))}</i> M2 second-letter swap</span>`);
  }
  if (parts.some((p) => p.appended != null)) legend.push('<span><i style="color:#f472b6">B</i> parity pairing</span>');
  $('memo').innerHTML = parts.map((p) => `<div class="memo-part">${partHeader(p)}${memoLetters(p)}${memoNotes(p, res)}</div>`).join('') +
    (legend.length ? `<div class="legend">${legend.join('')}</div>` : '');
}

// ------------------------------------------------------------------ steps

function stepRow(n, who, algHtml, movesTxt, noteTxt = '', cls = '') {
  return `<div class="step ${cls}"><div class="n">${n}</div><div class="who">${who}</div>` +
    `<div class="alg-wrap"><div class="alg">${algHtml}</div>${movesTxt ? `<div class="moves">${esc(movesTxt)}</div>` : ''}` +
    `${noteTxt ? `<div class="note">${noteTxt}</div>` : ''}</div></div>`;
}

const whoHTML = (step, sub, part) => `<span class="wp" ${pairAttrs(part, step.index)}>${step.targets.map((s) => `<span data-note="${stickerName(s)}">${L(s)}</span>`).join('')}</span>` + (sub ? `<small>${sub}</small>` : '');

function opStepHTML(step) {
  if (step.alg) return { alg: algHTML(step.alg) };
  const parts = [];
  if (step.setup.length) parts.push(`<span class="setup">${esc(fmt(step.setup))}</span>`);
  parts.push(`<span class="name">${esc(step.coreName)}</span>`);
  if (step.setup.length) parts.push(`<span class="setup">${esc(fmt(invert(step.setup)))}</span>`);
  let noteTxt = '';
  if (step.alt && step.alt.length) noteTxt = `or with a setup: ${esc(fmt(step.alt))} · T perm · ${esc(fmt(invert(step.alt)))}`;
  return { alg: parts.join('<span class="sep">·</span>'), note: noteTxt };
}

function m2StepHTML(step) {
  const s = esc(step.coreNotation).replace(/(^|\s)(M2)(?=\s|$)/g, '$1<span class="core">$2</span>');
  return { alg: s };
}

function orozcoStepHTML(step) {
  if (step.skip) return { alg: 'nothing to do (helper)', skip: true };
  const r = step.alg;
  if (r.kind === 'table') {
    const inv = r.inverse;
    const letter = L(S(r.name));
    return { alg: esc(tableNotation({ notation: r.tableNotation, inverse: inv })), note: `Orozco ${letter}${inv ? ' — inverse (1st letter)' : ''}` };
  }
  return { alg: algHTML(r) };
}

function ekaStepHTML(step) {
  const core = step.coreAlg;
  let coreTxt;
  if (core.kind === 'table') coreTxt = tableNotation({ notation: core.tableNotation, inverse: core.inverse });
  else coreTxt = notationOf(core, settings.wide);
  const html = step.setup.length ? `[<span class="setup">${esc(fmt(step.setup))}</span>: ${esc(coreTxt)}]` : esc(coreTxt);
  const n = step.setup.length
    ? `1st letter → helper with ${esc(fmt(step.setup))}; 2nd letter is then at ${stickerName(step.movedSecond)}`
    : '1st letter is the helper — no setup';
  return { alg: html, note: n, plainNote: true };
}

function partSteps(part, counter) {
  const meta = METHODS[part.type][part.method];
  let html = `<div class="sec-title">${TNAME[part.type]} <span class="sub">${meta.name} · buffer ${stickerName(part.buffer)}</span></div>`;
  if (!part.steps.length) return html + '<div class="hint">Nothing to do.</div>';
  for (const step of part.steps) {
    let d, who, sub = '';
    if (part.method === 'op') d = opStepHTML(step);
    else if (part.method === 'm2') d = m2StepHTML(step);
    else if (part.method === 'orozco') d = orozcoStepHTML(step);
    else if (part.method === 'eka') d = ekaStepHTML(step);
    else d = { alg: algHTML(step.alg) };
    if (part.method === 'orozco') sub = step.first ? '1st' : '2nd';
    if (part.method === 'm2' && step.m2Swap != null) {
      sub = '2nd letter';
      d.note = `M-slice 2nd letter: UF/DB are swapped right now, so do ${L(step.m2Swap)}'s algorithm`;
    }
    who = whoHTML(step, sub, part);
    const noteHtml = d.note ? (d.plainNote ? `<span style="color:var(--muted)">${d.note}</span>` : d.note) : '';
    html += stepRow(counter.n++, who, d.alg, d.skip ? '' : fmt(simplify(step.moves)), noteHtml, d.skip ? 'skip' : '');
  }
  return html;
}

function fixSteps(parts, title, sub, counter) {
  let html = `<div class="sec-title">${title} <span class="sub">${sub}</span></div>`;
  for (const f of parts) {
    let a;
    if (f.alg) a = algHTML(f.alg);
    else if (f.named === 'parity swap') a = `[<span class="setup">${esc(fmt(f.setup))}</span>: <span class="name">T perm</span>]`;
    else a = `<span class="name">${esc(f.named)}</span> ${esc(note(f.notation))}`;
    html += stepRow(counter.n++, '<span>⚑</span>', a, fmt(f.alg ? f.alg.moves : f.moves), '', 'parity');
  }
  return html;
}

function renderSteps(res) {
  const counter = { n: 1 };
  let html = partSteps(res.first, counter);
  if (res.between) html += fixSteps(res.between.parts, 'Parity', 'between the two parts', counter);
  html += partSteps(res.second, counter);
  if (res.endFix) html += fixSteps(res.endFix, 'Parity', 'at the end', counter);
  $('steps').innerHTML = html;
}

// every executed algorithm in order, each with its own cancellations
function allSteps(res) {
  const fixMoves = (f) => (f.alg ? f.alg.moves : f.moves);
  return [
    ...res.first.steps.map((s) => s.moves),
    ...(res.between ? res.between.parts.map(fixMoves) : []),
    ...res.second.steps.map((s) => s.moves),
    ...(res.endFix ? res.endFix.map(fixMoves) : []),
  ].map(simplify).filter((m) => m.length);
}

// full move list with // comments (alg.cubing.net / copy)
function solutionText(res) {
  const lines = [];
  const add = (moves, comment) => { if (moves.length) lines.push(`${fmt(moves)} // ${comment}`); };
  const part = (p) => p.steps.forEach((s) => add(simplify(s.moves), `${TNAME[p.type].toLowerCase()}: ${s.targets.map((x) => lettering[x]).join('')}`));
  part(res.first);
  if (res.between) res.between.parts.forEach((f) => add(f.alg ? f.alg.moves : f.moves, 'parity'));
  part(res.second);
  if (res.endFix) res.endFix.forEach((f) => add(f.alg ? f.alg.moves : f.moves, 'parity'));
  return lines.join('\n');
}

// ------------------------------------------------------------------ summary + logic

function renderSummary(res) {
  const badge = $('verifyBadge');
  badge.textContent = res.verified ? '✓ Verified — this solution solves the scramble' : '✗ Verification failed';
  badge.classList.toggle('bad', !res.verified);
  const parity = res.first.odd;
  $('summaryStats').innerHTML =
    `<span><b>${res.parts.e.targets.length}</b>edge letters</span>` +
    `<span><b>${res.parts.c.targets.length}</b>corner letters</span>` +
    `<span><b>${parity ? 'yes' : 'no'}</b>parity</span>` +
    `<span><b>${allSteps(res).reduce((n, m) => n + m.length, 0)}</b>moves (STM)</span>`;
  const rot = res.cube.holdRotation;
  const { holdTop, holdFront, scrTop, scrFront } = settings;
  $('holdLine').innerHTML = `Hold the cube with ${swatch(holdTop)}<b>${holdTop}</b> on top and ${swatch(holdFront)}<b>${holdFront}</b> in front` +
    (rot.length ? ` — after the scramble that is a <b>${esc(fmt(rot))}</b> rotation.` : ' — no rotation needed after the scramble.') +
    (scrTop !== 'white' || scrFront !== 'green' ? ` <span class="dim">(scrambled with ${scrTop} top, ${scrFront} front)</span>` : '');
}

function renderLogic(res) {
  const out = [];
  const e = res.parts.e, c = res.parts.c;
  const bl = (s) => `${stickerName(s)} (${L(s)})`;
  out.push('<h5>Tracing</h5><p>Look at the sticker in the buffer slot, find where it belongs — that sticker\'s letter is your first target. Then look at the sticker sitting in <i>that</i> target slot, and so on. When the buffer piece itself comes back before everything is solved, start a new cycle at the first unsolved piece (alphabetical, or your cycle-break priority) — the cycle ends by shooting back to that piece. A piece that is only twisted/flipped in place takes two letters this way.</p>');

  for (const part of [e, c]) {
    const t = part.type, b = part.buffer, h = part.helper;
    const name = `${TNAME[t]} — ${METHODS[t][part.method].name}`;
    if (part.method === 'op') {
      const plan = part.plan;
      if (t === 'e' && plan.swap.standard) {
        out.push(`<h5>${name} (buffer ${bl(b)}, swap spot ${bl(h)})</h5><p>One letter at a time: set the target sticker up to ${bl(h)} using only L, Lw, D and Dw moves (they never touch the buffer or the UFR/UBR corners), do the T perm ${code(ALG.T)}, then undo the setup.</p><p>UB and UF need no setup: the Ja perm ${code(note(ALG.Ja))} and Jb perm ${code(ALG.Jb)} swap UR with UB / UF and have exactly the T perm's side effect.</p><p>Every T/J perm also swaps the UFR and UBR corners, so they cancel in pairs — an odd number of edge letters leaves them swapped (that is OP parity).</p>`);
      } else if (t === 'c' && plan.swap.standard) {
        out.push(`<h5>${name} (buffer ${bl(b)}, swap spot ${bl(h)})</h5><p>One letter at a time: set the target sticker up to ${bl(h)} with R, F and D moves only (U, B or L would move UBL, UB or UL), do the modified Y perm ${code(ALG.Y)} (the Y perm without its outer F … F'), then undo the setup.</p><p>Each Y perm also swaps the UB and UL edges, so an odd number of corner letters leaves them swapped.</p>`);
      } else {
        out.push(`<h5>${name} (custom: buffer ${bl(b)}, swap spot ${bl(h)})</h5><p>Swap algorithm: <b>${esc(plan.swap.name)}</b> ${code(note(plan.swap.notation))} — swaps the buffer with the swap spot and, as a side effect, ${plan.sidePair.map(pieceName).join(' ↔ ')}. Setups only use moves that never touch the buffer or those two pieces.</p>`);
      }
    } else if (part.method === 'm2') {
      const table = settings.m2Set === 'classic' ? M2_CLASSIC : M2_ADVANCED;
      const sp = ['BU', 'FU', 'BD', 'UF', 'DB'].map((n) => `${L(S(n))} (${n}) ${code(table[n])}`).join('<br>');
      out.push(`<h5>${name} (buffer ${bl(b)}, target spot ${bl(h)})</h5><p>One letter at a time: set the target up to UB without touching the M slice, do M2, undo the setup (UB itself is just M2). Every M2 also swaps UF↔DB and turns the M-slice centres, so those cancel in pairs.</p><p><b>Second-letter rule:</b> after an odd number of M2s the UF and DB pieces sit in each other's places, so when ${L(S('UF'))}, ${L(S('DB'))}, ${L(S('FU'))} or ${L(S('BD'))} is the <i>second</i> letter of a pair you do the algorithm of the opposite sticker: ${L(S('UF'))}↔${L(S('DB'))} and ${L(S('FU'))}↔${L(S('BD'))} (marked → in the memo). ${L(S('UB'))} and ${L(S('BU'))} are never swapped.</p><p class="fix">Small correction to the rule as you wrote it: it's not only ${L(S('FU'))}/${L(S('BD'))} — ${L(S('UF'))} and ${L(S('DB'))} swap the same way.</p><p>Special cases (${settings.m2Set === 'classic' ? 'classic' : 'your advanced'} set, all verified for a first letter):<br>${sp}</p>`);
    } else if (part.method === 'orozco') {
      out.push(`<h5>${name} (buffer ${bl(b)}, helper ${bl(h)})</h5><p>One algorithm per letter through a fixed helper. 1st letter of a pair: cycle buffer → letter → helper (the <i>inverse</i> of the listed Orozco alg). 2nd letter: helper → letter → buffer (the alg as listed). Together the two do buffer → 1st → 2nd, exactly like one 3-Style commutator.</p><ul><li>Letter ${L(h)} (the helper itself): skip it.</li><li>Twisted/flipped helper: use the helper ${t === 'c' ? 'twist' : 'flip'} alg.</li><li>Odd number of letters: the last one uses the 1st-letter alg, which leaves buffer and helper swapped → parity alg at the end.</li></ul>${(t === 'c' && b === S('UFR') && h === S('UBR')) || (t === 'e' && b === S('UF') && h === S('UR')) ? '<p>Algorithms: the standard Orozco list (speedsolving wiki).</p>' : '<p>Custom buffer/helper: the commutators are generated and verified for your pieces.</p>'}`);
    } else if (part.method === 'eka') {
      const std = (t === 'e' && b === S('UF') && h === S('UR')) || (t === 'c' && b === S('UFR') && h === S('UBR'));
      out.push(`<h5>${name} (buffer ${bl(b)}, helper ${bl(h)})</h5><p>Two letters per algorithm: set the 1st letter up to the helper ${part.method === 'eka' && res.config[t].anyOrientation ? '(any orientation)' : ''} without moving the buffer, do the commutator buffer → helper → (wherever the 2nd letter is now), then undo the setup — written ${code('[setup: commutator]')}.${std ? ` With ${pieceName(b)}/${pieceName(h)} those commutators are exactly the Orozco ${t === 'e' ? 'edge' : 'corner'} algs.` : ''}</p>${t === 'c' ? '<p>Eka is mainly taught for edges (J Perm). For corners this uses the same idea with UFR/UBR; the older Eka-Korbins corner method uses buffer UBL with the helper DFR in any orientation — pick those above and tick "any orientation" to use it.</p>' : ''}`);
    } else {
      out.push(`<h5>${name} (buffer ${bl(b)})</h5><p>Two letters per commutator, cycling buffer → 1st → 2nd. ${code('[A, B]')} = A B A' B', ${code('[S: X]')} = S X S'. The commutators are generated automatically (shortest found) and every one is checked on the virtual cube — they are valid, but may differ from the ones on your alg sheet.</p>`);
    }
  }

  // parity, for this solve
  const p = [];
  if (!res.first.odd && !res.second.odd && !res.between && !res.endFix) {
    p.push('Even number of letters — no parity this time.');
  } else {
    p.push('Edges and corners always have the same parity (both even or both odd), so one parity fix covers both.');
    if (res.between && res.between.kind === 'op-op') p.push(`Between the ${TNAME[res.first.type].toLowerCase()} and the ${TNAME[res.second.type].toLowerCase()} do the parity alg: it undoes the corner/edge swap your odd number of ${res.first.type === 'e' ? 'T/J' : 'Y'} perms left behind (so your second memo stays valid) and pre-swaps the pieces the odd number of ${res.second.type === 'e' ? 'T/J' : 'Y'} perms will swap back.`);
    if (res.between && res.between.kind === 'm2') p.push(`After the M2 edges, ${code(ALG.M2parity)} restores the M slice (centres, UF/DB) and swaps UB↔UL${res.second.method === 'op' && res.second.type === 'c' && res.second.plan && res.second.plan.swap.standard ? ' — your odd number of Y perms swaps UB↔UL back, so nothing else is needed' : ''}.`);
    if (res.second.tracedAfter && res.second.tracedAfter.length) p.push(`No parity algorithm: the ${TNAME[res.second.type].toLowerCase()} were traced after the ${TNAME[res.first.type].toLowerCase()}' side effect (see the memo note).`);
    if (res.endFix) p.push('Leftover swaps after both parts are fixed with the parity algorithm at the end (shown in the solution).');
  }
  out.push(`<h5>Parity in this solve</h5><p>${p.join(' ')}</p>`);
  out.push('<h5>Corrections to your description</h5><ul>' +
    '<li>M2: the second-letter swap applies to C↔W as well as I↔S; Q (BU) and A (UB) never swap. Your five special algorithms are all correct.</li>' +
    '<li>M2\'s buffer is indeed DF (target spot UB).</li>' +
    '<li>"Eka" is an edge method (buffer UF, helper UR). The corner relative is Eka-Korbins (ULB buffer, DFR helper).</li>' +
    '<li>Orozco: buffer UFR/helper UBR for corners and UF/UR for edges; the first letter of a pair uses the inverse algorithm.</li></ul>');
  $('logic').innerHTML = out.join('');
}

// ------------------------------------------------------------------ main render

function render(res) {
  $('emptyState').classList.add('hidden');
  $('results').classList.remove('hidden');
  renderSummary(res);
  renderNet(res);
  renderMemo(res);
  drawStory([res.first, res.second].map((p) => ({ name: TNAME[p.type], letters: partLetters(p) })));
  renderSteps(res);
  renderLogic(res);

  const text = solutionText(res);
  const setup = `${settings.scramble.trim()} ${fmt(res.cube.holdRotation)}`.trim();
  const q = new URLSearchParams();
  q.set('setup', setup);
  q.set('alg', text);
  $('algLink').href = 'https://alg.cubing.net/?' + q.toString().replaceAll('+', '%20');

  const solutionMoves = fmt(allSteps(res).flat());
  if (!player) {
    player = createPlayer($('player'), {
      puzzle: '3x3x3', background: 'none', 'experimental-setup-alg': setup, alg: solutionMoves,
    });
  } else {
    player.setAttribute('experimental-setup-alg', setup);
    player.setAttribute('alg', solutionMoves);
  }
}

// ------------------------------------------------------------------ random scramble

async function randomScramble() {
  const btn = $('btnRandom');
  btn.disabled = true;
  try {
    const { newScramble } = await import('../scramble.js');
    const r = await Promise.race([newScramble('333bf'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 9000))]);
    return r.alg;
  } catch {
    // offline fallback: random moves + WCA-style orientation randomisation
    const faces = ['U', 'D', 'R', 'L', 'F', 'B'];
    const out = [];
    let last = '';
    while (out.length < 22) {
      const f = faces[Math.floor(Math.random() * 6)];
      if (f === last) continue;
      last = f;
      out.push(f + ['', "'", '2'][Math.floor(Math.random() * 3)]);
    }
    out.push(['Rw', "Rw'", 'Rw2', 'Fw', "Fw'"][Math.floor(Math.random() * 5)], ['Uw', "Uw'", 'Uw2'][Math.floor(Math.random() * 3)]);
    toast('Offline: using a random-move scramble');
    return out.join(' ');
  } finally {
    btn.disabled = false;
  }
}

// ------------------------------------------------------------------ boot

function boot() {
  initPairHover({ toast });
  drawStory = storyCard($('storyCard'), { toast });
  // ?scr=… (from the BLD Sprint page): open that scramble
  const qScr = new URLSearchParams(location.search).get('scr');
  if (qScr) { settings.scramble = qScr; save(); history.replaceState(null, '', location.pathname); }
  writeForm();
  const onChange = (e) => {
    const id = e.target.id;
    if (id === 'eMethod' || id === 'cMethod') {
      const t = id[0];
      const m = $(id).value;
      settings[t + 'Method'] = m;
      settings[t + 'Buffer'] = METHODS[t][m].buffer;
      settings[t + 'Helper'] = '';
      syncPiece(t);
    } else if (id === 'eBuffer' || id === 'cBuffer') {
      const t = id[0];
      settings[t + 'Buffer'] = $(id).value;
      settings[t + 'Helper'] = '';
      syncPiece(t);
    } else if (id === 'holdTop' || id === 'scrTop') {
      readForm();
      syncColors();
    } else if (id === 'lettersC' || id === 'lettersE') {
      readForm();
      const lc = validLetters(settings.lettersC), le = validLetters(settings.lettersE);
      if (lc && le) { lettering = makeLettering({ c: lc, e: le }); TYPES.forEach(syncPiece); }
    }
    readForm();
    save();
    if (id === 'showLetters') { $('net').classList.toggle('noletters', !settings.showLetters); return; }
    schedule();
  };
  document.querySelectorAll('select, input, textarea').forEach((el) => {
    el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', onChange);
  });
  $('btnRandom').addEventListener('click', async () => {
    $('scramble').value = await randomScramble();
    readForm(); save(); run();
  });
  $('btnClear').addEventListener('click', () => { $('scramble').value = ''; readForm(); save(); run(); });
  $('btnSpeffz').addEventListener('click', () => {
    $('lettersC').value = SPEFFZ; $('lettersE').value = SPEFFZ;
    readForm(); lettering = makeLettering(); TYPES.forEach(syncPiece); save(); run();
  });
  $('btnCopy').addEventListener('click', async () => {
    if (!lastResult) return;
    try { await navigator.clipboard.writeText(solutionText(lastResult)); toast('Solution copied'); } catch { toast('Copy failed'); }
  });
  lettering = makeLettering({ c: validLetters(settings.lettersC) || SPEFFZ, e: validLetters(settings.lettersE) || SPEFFZ });
  TYPES.forEach(syncPiece);
  run();
}

boot();
