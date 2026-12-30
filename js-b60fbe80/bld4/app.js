// 4BLD Memo page: inputs → solveBLD → net, memo, step-by-step solution, explanation.
// Same layout and behaviour as the 3x3 page (js/bld/app.js), with a third piece type.

import { solveBLD, METHODS, SWAP, swapFor, u2Opposite, TYPES, defaultHelper, helperChoices, ALL_ROTATIONS } from './methods.js';
import {
  TYPE, PIECE, SPEFFZ, speffzOrder, stickerName, pieceName, slotOf, makeLettering, withHand, HAND, piecesOf,
  COLOR_HEX, COLOR_LIST, OPPOSITE,
} from './pieces.js';
import { format, FACES, N, expand, invert, simplify, faceOf, faceIdx } from './cube.js';
import { notationOf, styleNotation, ALG, R2_NOAH, R2_WIKI, R2_MINE } from './algbank.js';
import { createPlayer } from '../vendor.js';
import { keyFor } from '../pairs/store.js';
import { initPairHover } from '../pairs/hover.js';
import { storyCard } from '../pairs/storycard.js';

const $ = (id) => document.getElementById(id);
const S = slotOf;
const STORE = 'cubelab.bld4.v1';
const STORE3 = 'cubelab.bld.v1';
const TNAME = { x: 'Centres', w: 'Wings', c: 'Corners' };
const tname = (t) => TNAME[t].toLowerCase();
const UP = { x: 'X', w: 'W', c: 'C' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);

let lettering = makeLettering();
let lastResult = null;
let player = null;
let drawStory = null;

// ------------------------------------------------------------------ settings

function validLetters(str) {
  const chars = [...String(str || '').trim()];
  return chars.length === 24 && new Set(chars).size === 24 ? chars.join('') : null;
}

const DEFAULTS = {
  scramble: '', holdTop: 'white', holdFront: 'green', scrTop: 'white', scrFront: 'green', rotation: 'centres',
  xMethod: 'u2', xBuffer: 'Ubl', xHelper: 'Ufr', u2Any: true, wMethod: 'r2', wBuffer: 'DFr', wHelper: 'UBr',
  cMethod: 'op', cBuffer: 'UBL', cHelper: 'RDF',
  r2Set: 'mine', hand: 'right', smart: 'smart', cAny: false, order: 'xwc', style: 'r',
  lettersX: SPEFFZ, lettersW: SPEFFZ, lettersC: SPEFFZ, breakX: '', breakW: '', breakC: '', showLetters: true,
};

// First visit: start from the choices made on the 3x3 page (letters, colours, methods).
function fromThree() {
  let b;
  try { b = JSON.parse(localStorage.getItem(STORE3) || 'null'); } catch { b = null; }
  if (!b || typeof b !== 'object') return {};
  const o = {};
  if (validLetters(b.lettersC)) { o.lettersC = b.lettersC.trim(); o.lettersX = o.lettersC; }
  if (validLetters(b.lettersE)) o.lettersW = b.lettersE.trim();
  if (COLOR_LIST.includes(b.holdTop) && COLOR_LIST.includes(b.holdFront)) { o.holdTop = b.holdTop; o.holdFront = b.holdFront; }
  const set = (t, m) => { o[t + 'Method'] = m; o[t + 'Buffer'] = METHODS[t][m].buffer; o[t + 'Helper'] = METHODS[t][m].helper; };
  if (METHODS.w[b.eMethod] && b.eMethod !== 'op') { set('w', b.eMethod); set('x', b.eMethod); }
  if (METHODS.c[b.cMethod]) {
    set('c', b.cMethod);
    try { if (TYPE[S(b.cBuffer)] === 'c') { o.cBuffer = b.cBuffer; o.cHelper = b.cHelper || ''; } } catch { /* keep default */ }
  }
  return o;
}

let settings = { ...DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
  Object.assign(settings, saved || fromThree());
  // U2 used to be locked to Ubr; that was never a choice, so start from the default once
  if (saved && !saved.u2Any && settings.xMethod === 'u2') Object.assign(settings, { xBuffer: DEFAULTS.xBuffer, xHelper: DEFAULTS.xHelper });
  settings.u2Any = true;
  // your own r2 algs arrived later than the saved choice: switch to them once
  if (saved && !saved.mineAlgs) settings.r2Set = 'mine';
  settings.mineAlgs = true;
  // picking it up with the most centres solved became the default later: switch to it once
  if (saved && !saved.centresPickup) settings.rotation = 'centres';
  settings.centresPickup = true;
} catch { /* storage unavailable */ }
for (const t of TYPES) if (!METHODS[t][settings[t + 'Method']]) settings[t + 'Method'] = DEFAULTS[t + 'Method'];
if (settings.hand !== 'left') settings.hand = 'right';
if (!/^(?=.*x)(?=.*w)(?=.*c)[xwc]{3}$/.test(settings.order)) settings.order = 'xwc';
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* ignore */ } };

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 2200);
}

// ------------------------------------------------------------------ form

function fillColorSelect(sel, value, exclude = []) {
  const list = COLOR_LIST.filter((c) => !exclude.includes(c));
  sel.innerHTML = list.map((c) => `<option value="${c}">${cap(c)}</option>`).join('');
  sel.value = list.includes(value) ? value : list[0];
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

function fillRotations() {
  const sel = $('rotation');
  sel.innerHTML = '<option value="scr">As scrambled, turned to my colours</option>' +
    '<option value="letters">Best: fewest letters</option><option value="centres">Best: most centres solved</option>' +
    `<optgroup label="Fixed rotation after the scramble">${ALL_ROTATIONS.map((r) => `<option value="rot:${r}">${r || 'no rotation'}</option>`).join('')}</optgroup>`;
  sel.value = settings.rotation;
  if (sel.value !== settings.rotation) { sel.value = 'scr'; settings.rotation = 'scr'; }
}

const stickerLabel = (slot) => `${stickerName(slot)} (${lettering[slot]})`;
const isSticker = (name, t) => { try { return TYPE[S(name)] === t; } catch { return false; } };

function syncPiece(t) {
  const method = settings[t + 'Method'];
  const meta = METHODS[t][method];
  const mSel = $(t + 'Method');
  mSel.innerHTML = Object.entries(METHODS[t]).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join('');
  mSel.value = method;
  const card = document.querySelector(`.piece-card[data-type="${t}"]`);
  card.classList.toggle('is-m2', method === 'r2');
  card.classList.toggle('is-eka', method === 'eka');

  const hand = settings.hand;
  const slots = speffzOrder(t, hand);
  const bSel = $(t + 'Buffer'), hSel = $(t + 'Helper');
  const bufs = meta.buffers ? meta.buffers.map(S) : slots;
  bSel.innerHTML = bufs.map((s) => `<option value="${stickerName(s)}">${stickerLabel(s)}</option>`).join('');
  if (meta.fixed || !isSticker(settings[t + 'Buffer'], t) || !bufs.includes(withHand(S(settings[t + 'Buffer']), hand))) settings[t + 'Buffer'] = meta.buffer;
  const b = withHand(S(settings[t + 'Buffer']), hand);
  settings[t + 'Buffer'] = stickerName(b);
  bSel.value = settings[t + 'Buffer'];
  bSel.disabled = !!meta.fixed;
  const choices = meta.fixed ? slots.filter((s) => PIECE[s] !== PIECE[b]) : helperChoices(t, method, b, hand);
  hSel.innerHTML = choices.map((s) => `<option value="${stickerName(s)}">${stickerLabel(s)}</option>`).join('');
  if (meta.fixed) settings[t + 'Helper'] = meta.helper;
  let h = isSticker(settings[t + 'Helper'], t) ? withHand(S(settings[t + 'Helper']), hand) : null;
  if (h == null || !choices.includes(h) || method === 'u2') h = defaultHelper(t, method, b) ?? choices[0];
  settings[t + 'Helper'] = stickerName(h);
  hSel.value = settings[t + 'Helper'];
  hSel.disabled = !!meta.fixed;
  $(t + 'HelperLbl').textContent = meta.helperLabel;
  if (t === 'c') $('cAny').checked = !!settings.cAny;

  let note = '';
  if (method === 'r2') note = `r2 always uses buffer DFr and target spot UBr${hand === 'right' ? ` (${lettering[S('DFr')]} and ${lettering[S('UBr')]}, like M2)` : ''}.`;
  if (method === 'u2') note = 'Buffer and target spot are always diagonal on the U face, so changing one changes the other. Odd number of letters: just one more U2.';
  if (t === 'w' && method === 'op') note = 'T perm swaps URb with ULf. Works, but the setups are slice-heavy: r2 is the usual beginner method for wings.';
  if (t === 'x' && method !== 'u2') note = 'The helper is on the buffer\'s own face: those pieces share a colour, so centres never need a parity alg.';
  if (t === 'c' && method === 'op') note = 'Read the U sticker of UBL (A) and the swap spot is RDF (P). J Perm\'s tutorial reads the left sticker (LUB = E) instead — then the swap spot is DFR (V).';
  if (t !== 'x' && method === '3style') note = 'The helper is only used for parity (the piece swapped with the buffer when the letter count is odd).';
  $(t + 'Note').textContent = note;
}

function syncOrderNote() {
  const o = settings.order;
  const turning = ['c', 'w'].filter((t) => settings[t + 'Method'] === 'op' && o.indexOf(t) < o.indexOf('x'));
  $('orderNote').textContent = turning.length
    ? `${turning.map((t) => (t === 'c' ? 'Y perms' : 'T perms')).join(' and ')} turn a face of centres, so solving centres first makes the memo much simpler.`
    : '';
}

const FORM_KEYS = ['holdTop', 'holdFront', 'scrTop', 'scrFront', 'rotation', 'r2Set', 'hand', 'smart', 'order', 'style',
  'lettersX', 'lettersW', 'lettersC', 'breakX', 'breakW', 'breakC', 'scramble'];

function readForm() {
  for (const k of FORM_KEYS) settings[k] = $(k).value;
  for (const t of TYPES) {
    settings[t + 'Buffer'] = $(t + 'Buffer').value;
    settings[t + 'Helper'] = $(t + 'Helper').value;
  }
  settings.cAny = $('cAny').checked;
  settings.showLetters = $('showLetters').checked;
}

function syncLettering() {
  lettering = makeLettering({
    x: validLetters(settings.lettersX) || SPEFFZ, w: validLetters(settings.lettersW) || SPEFFZ, c: validLetters(settings.lettersC) || SPEFFZ,
  }, settings.hand);
}

function writeForm() {
  syncColors();
  fillRotations();
  for (const k of ['scramble', 'r2Set', 'hand', 'smart', 'order', 'style', 'lettersX', 'lettersW', 'lettersC', 'breakX', 'breakW', 'breakC']) $(k).value = settings[k];
  $('showLetters').checked = settings.showLetters;
  syncLettering();
  TYPES.forEach(syncPiece);
  syncOrderNote();
}

// ------------------------------------------------------------------ solve

let timer = null;
function schedule() { clearTimeout(timer); timer = setTimeout(run, 120); }

function run() {
  const errBox = $('scrambleError');
  errBox.classList.add('hidden');
  const letters = { x: validLetters(settings.lettersX), w: validLetters(settings.lettersW), c: validLetters(settings.lettersC) };
  const lErr = $('letterError');
  if (!letters.x || !letters.w || !letters.c) {
    lErr.textContent = 'Letter schemes need exactly 24 different characters each.';
    lErr.classList.remove('hidden');
  } else lErr.classList.add('hidden');
  syncLettering();

  if (!settings.scramble.trim()) { showEmpty(); return; }
  const config = {
    scramble: settings.scramble,
    scrOri: { top: settings.scrTop, front: settings.scrFront },
    hold: { top: settings.holdTop, front: settings.holdFront },
    rotation: settings.rotation.startsWith('rot:') ? settings.rotation.slice(4) : settings.rotation,
    order: [...settings.order], hand: settings.hand, smart: settings.smart !== 'plain',
    letters: { x: letters.x || SPEFFZ, w: letters.w || SPEFFZ, c: letters.c || SPEFFZ },
    breakPriority: { x: settings.breakX.trim(), w: settings.breakW.trim(), c: settings.breakC.trim() },
  };
  for (const t of TYPES) {
    config[t] = { method: settings[t + 'Method'], buffer: S(settings[t + 'Buffer']), helper: S(settings[t + 'Helper']), set: t === 'x' ? 'mine' : settings.r2Set };
  }
  config.c.anyOrientation = settings.cMethod === 'eka' && settings.cAny;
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
  lastResult = null;
  $('emptyState').classList.remove('hidden');
  $('results').classList.add('hidden');
}

// ------------------------------------------------------------------ rendering helpers

const fmt = (m) => format(m, settings.style);
const L = (slot) => esc(lettering[withHand(slot, settings.hand)]); // HTML-safe letter
const swatch = (c) => `<span class="swatch" style="background:${COLOR_HEX[c]}"></span>`;
const note = (s) => styleNotation(s, settings.style);
const code = (s) => `<code>${esc(note(s))}</code>`;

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
const tableNotation = (r) => note(r.inverse ? invertNotation(r.tableNotation) : r.tableNotation);

// text form of an algorithm
function algText(r) {
  if (r.kind === 'table') return tableNotation(r);
  return notationOf(r, settings.style);
}
function algHTML(r) {
  if (!r || r.kind === 'none') return '<span class="dim">—</span>';
  const t = esc(algText(r));
  return r.kind === 'pll' || r.kind === 'parity' ? `<span class="name">${esc(r.name)}</span> ${t}` : t;
}

// ------------------------------------------------------------------ net

const NET_POS = { U: [1, 0], L: [0, 1], F: [1, 1], R: [2, 1], B: [3, 1], D: [1, 2] };
function renderNet(res) {
  const { rel, holdColors } = res.cube;
  const bufs = new Set(TYPES.map((t) => res.config[t].buffer));
  let html = '';
  for (let i = 0; i < N; i++) {
    const f = faceOf(i);
    const k = i % 16, r = Math.floor(k / 4), c = k % 4;
    const [x0, y0] = NET_POS[f];
    const col = COLOR_HEX[holdColors[faceOf(rel[i])]];
    const label = lettering[i];
    const cls = ['st', TYPE[i], bufs.has(i) ? 'buf' : ''].join(' ');
    const title = label ? `${stickerName(i)} · letter ${label}${bufs.has(i) ? ' · buffer' : ''}` : `${stickerName(i)} (lettered on its other sticker)`;
    html += `<div class="${cls}" title="${esc(title)}" style="grid-column:${x0 * 5 + c + 1};grid-row:${y0 * 5 + r + 1};background:${col}">${esc(label)}</div>`;
  }
  const net = $('net');
  net.innerHTML = html;
  net.classList.toggle('noletters', !settings.showLetters);
}

// ------------------------------------------------------------------ memo

const parityWord = (part) => (part.type === 'x' ? '' : part.absorbed ? ' → solved with the wings' : ' → parity');
function partHeader(part) {
  const meta = METHODS[part.type][part.method];
  const n = part.targets.length;
  return `<h4>${TNAME[part.type]} · ${meta.name} <span class="sub">buffer ${stickerName(part.buffer)} (${L(part.buffer)})` +
    `${part.method !== '3style' ? ` · ${meta.helperLabel.toLowerCase()} ${stickerName(part.helper)} (${L(part.helper)})` : ''}` +
    ` · ${n} letter${n === 1 ? '' : 's'}${part.odd ? ` · odd${parityWord(part)}` : ''}</span></h4>`;
}

// the word of the letter pair that target number i belongs to (js/pairs/hover.js shows it)
const partLetters = (part) => part.targets.map((t) => lettering[withHand(t, settings.hand)]);
function pairAttrs(part, i) {
  const k = i - (i % 2);
  return `data-pair="${esc(keyFor(partLetters(part).slice(k, k + 2)))}" tabindex="0" role="button"`;
}

function memoLetters(part) {
  if (!part.targets.length) return `<div class="memo-empty">${part.cancelled == null ? 'Already solved — nothing' : 'Nothing'} to memorise.</div>`;
  const items = part.targets.map((t, i) => {
    const step = ['r2', 'u2', 'op'].includes(part.method) ? part.steps[i] : null;
    const cls = ['ltr'];
    let extra = '';
    if (part.breaks.includes(i)) cls.push('brk');
    if (part.appended === t && i === part.targets.length - 1) cls.push('par');
    if (step && step.swapTo != null) {
      cls.push('swp');
      extra = `<span class="to">→${L(step.swapTo)}</span>`;
    }
    const title = `${stickerName(t)}${part.breaks.includes(i) ? ' · cycle break' : ''}`;
    return `<span class="${cls.join(' ')}" data-note="${esc(title)}">${L(t)}${extra}</span>`;
  });
  let html = '<div class="pairs">';
  for (let i = 0; i < items.length; i += 2) html += `<span class="pair" ${pairAttrs(part, i)}>${items[i]}${items[i + 1] || ''}</span>`;
  return html + '</div>';
}

const list = (a) => (a.length > 8 ? `${a.slice(0, 8).join(', ')} and ${a.length - 8} more` : a.join(', '));

function memoNotes(part, res) {
  const notes = [];
  const t = part.type;
  if (part.appended != null) {
    notes.push(t === 'x'
      ? `<b>Odd number of letters</b>: the last letter is paired with <b>${L(part.appended)}</b> (${stickerName(part.appended)}). That piece has the same colour as the buffer, so swapping them changes nothing — centres need no parity alg.`
      : `<b>Parity</b>: odd number of letters, so the last letter is paired with <b>${L(part.appended)}</b> (${stickerName(part.appended)}). That leaves ${pieceName(part.buffer)} and ${pieceName(part.appended)} swapped for the parity algorithm.`);
  }
  if (part.cancelled != null) {
    notes.push(`<b>Parity</b>: odd number of letters, and the last one is <b>${L(part.cancelled)}</b> (${stickerName(part.cancelled)}), the parity piece itself. Leave it out: ${pieceName(part.buffer)} and ${pieceName(part.cancelled)} are then already swapped for the parity algorithm.`);
  }
  if (part.tracedAfter.length) {
    // only Old Pochmann parts disturb other piece types
    const earlier = res.order.slice(0, res.order.indexOf(t));
    const before = (earlier.filter((e) => res.parts[e].method === 'op').length ? earlier.filter((e) => res.parts[e].method === 'op') : earlier).map(tname).join(' and ');
    notes.push(`<b>Traced after the ${before}</b>: your ${before} change ${list(part.tracedAfter)}, so these letters describe the cube as it is when you start the ${tname(t)}.${t === 'w' && part.tracedAfter.length === 4 ? ' Your odd number of Y perms swapped those edge pairs — memorise the wings as if they were swapped and no parity algorithm is needed for the corners.' : ''}`);
  }
  if (part.choices.length) {
    const col = (f) => res.cube.holdColors[FACES[f]];
    notes.push(`<b>Not the first letter</b>: ${part.choices.map((c) => {
      const s = part.targets[c.index];
      const face = col(faceIdx(s));
      return `<b>${L(s)}</b> instead of ${L(c.instead)} (${L(c.instead)} holds ${col(c.holds)}${c.home ? ', the buffer colour' : ''}: you could not get back to the ${face} face)`;
    }).join('; ')}. ${part.choices.length > 1 ? 'Each of these' : 'This'} saves a cycle break.`);
  }
  if (part.breaks.length) {
    notes.push(`Cycle break${part.breaks.length > 1 ? 's' : ''} (underlined): ${part.breaks.map((i) => `<b>${L(part.targets[i])}</b>`).join(', ')} — ${t === 'x'
      ? 'the buffer face was finished while other centres were still unsolved, so you shoot to an unsolved slot of another colour.'
      : 'the buffer piece came home early, so you shoot to the next unsolved piece and later return to it.'}`);
  }
  for (const m of part.misoriented) {
    notes.push(m.isBuffer
      ? `The buffer ${m.piece} is ${m.how} in place — you start with a cycle break; the twist is carried through that cycle and resolved when it closes (so the closing letter can be a different sticker of the break-in piece).`
      : `${m.piece} is ${m.how} in place → memorised as two letters (break into it, then shoot to its other sticker).`);
  }
  const swapped = part.steps.filter((s) => s.swapTo != null).map((s) => `${L(s.targets[0])}→${L(s.swapTo)}`);
  if (swapped.length) {
    if (part.method === 'r2') notes.push(`<b>r2 second-letter rule</b> applied: ${swapped.join(', ')} (UFr and DBr are swapped after an odd number of r2s).`);
    else if (part.method === 'u2') notes.push(`<b>U2 second-letter rule</b> applied: ${swapped.join(', ')} (the U layer is turned by U2 after an odd number of U2s).`);
    else notes.push(`<b>Second-letter rule</b> applied: ${swapped.join(', ')} (URf and ULb are swapped after an odd number of T perms).`);
  }
  if (part.method === 'orozco') {
    const skips = part.steps.filter((s) => s.skip).map((s) => L(s.targets[0]));
    if (skips.length) notes.push(`Helper letter ${skips.join(', ')}: nothing to execute (the helper target is solved by the other half of the pair).`);
    if (t === 'x' && part.odd) notes.push('Odd number of letters leaves buffer and helper swapped, which you cannot see: they have the same colour.');
  }
  return notes.length ? `<ul class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : '';
}

const orderedParts = (res) => res.order.map((t) => res.parts[t]);

function renderMemo(res) {
  const parts = orderedParts(res);
  const legend = [];
  if (parts.some((p) => p.breaks.length)) legend.push('<span><i style="box-shadow: inset 0 -3px 0 var(--accent2)">X</i> cycle break</span>');
  if (parts.some((p) => p.steps.some((s) => s.swapTo != null))) legend.push('<span><i style="color:var(--amber)">X→Y</i> second-letter swap</span>');
  if (parts.some((p) => p.appended != null)) legend.push('<span><i style="color:#f472b6">B</i> odd-letter pairing</span>');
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
  if (step.pre) parts.push(esc(algText(step.pre)));
  if (step.setup.length) parts.push(`<span class="setup">${esc(fmt(step.setup))}</span>`);
  parts.push(`<span class="name">${esc(step.coreName)}</span>`);
  if (step.setup.length) parts.push(`<span class="setup">${esc(fmt(invert(step.setup)))}</span>`);
  return { alg: parts.join('<span class="sep">·</span>') };
}

function swapStepHTML(step, method) {
  const core = method === 'r2' ? note('r2') : 'U2';
  const s = esc(note(step.coreNotation)).replace(new RegExp(`(^|\\s)(${core})(?=\\s|$)`, 'g'), '$1<span class="core">$2</span>');
  return { alg: s };
}

function orozcoStepHTML(step, type) {
  if (step.skip) return { alg: 'nothing to do (helper)', skip: true };
  const r = step.alg;
  if (r.kind === 'table') return { alg: esc(tableNotation(r)), note: `Orozco ${L(S(r.name))}${r.inverse ? ' — inverse (1st letter)' : ''}`, plainNote: true };
  return { alg: algHTML(r) };
}

function ekaStepHTML(step) {
  const coreTxt = algText(step.coreAlg);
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
    let d, sub = '';
    if (part.method === 'op') d = opStepHTML(step);
    else if (SWAP[part.method]) d = swapStepHTML(step, part.method);
    else if (part.method === 'orozco') d = orozcoStepHTML(step, part.type);
    else if (part.method === 'eka') d = ekaStepHTML(step);
    else d = { alg: algHTML(step.alg) };
    if (part.method === 'orozco') sub = step.first ? '1st' : '2nd';
    if (step.swapTo != null) {
      sub = '2nd letter';
      const why = { r2: 'UFr and DBr are swapped right now', u2: 'the U layer is turned by U2 right now', op: 'URf and ULb are swapped right now' }[part.method];
      d.note = `${cap(why)}, so do ${L(step.swapTo)}'s algorithm`;
    }
    const noteHtml = d.note ? (d.plainNote ? `<span style="color:var(--muted)">${d.note}</span>` : d.note) : '';
    const plain = fmt(simplify(step.moves));
    const same = SWAP[part.method] && plain === note(step.coreNotation); // r2 / U2 lists are plain moves already
    html += stepRow(counter.n++, whoHTML(step, sub, part), d.alg, d.skip || same ? '' : plain, noteHtml, d.skip ? 'skip' : '');
  }
  return html;
}

// what a parity / clean-up step is for, in words
function fixInfo(f, res) {
  const part = res.parts[f.type];
  if (f.named === 'r2 parity') return { alg: `<span class="name">r2</span>`, note: 'Odd number of letters: one more r2 puts the r slice back. DFr and UBr are now swapped; the wing parity alg fixes them.' };
  if (f.named === 'U2 parity') return { alg: '<span class="name">U2</span>', note: 'Odd number of letters: one more U2 puts the U layer back.' };
  if (f.named === 'T perm') return { alg: `<span class="name">T perm</span> ${esc(note(f.notation))}`, note: `Odd number of letters: one more T perm undoes its side effect. ${pieceName(part.buffer)} and ${pieceName(part.helper)} are now swapped; the wing parity alg fixes them.` };
  let what;
  if (f.type === 'c' && part.method === 'op') what = `swaps the edge pairs ${part.plan.sidePairs.join(' and ')} back (your odd number of Y perms left them swapped)`;
  else what = `swaps ${pieceName(part.buffer)} and ${pieceName(part.method === 'r2' ? S('UBr') : part.helper)} back`;
  if (f.type === 'c' && part.method === 'op' && !part.plan.swap.standard) what = `swaps the edge pairs ${part.plan.sidePairs.join(' and ')} back (the side effect of an odd number of corner swaps)`;
  return { alg: algHTML(f.alg), note: cap(what) + '.' };
}

function renderSteps(res) {
  const counter = { n: 1 };
  let html = '', prev = null;
  for (const s of res.seq) {
    if (s.kind === 'part') html += partSteps(s.part, counter);
    else {
      if (!prev || prev.kind !== 'fix' || prev.type !== s.type) html += `<div class="sec-title">Parity <span class="sub">${tname(s.type)}</span></div>`;
      const d = fixInfo(s, res);
      const plain = fmt(simplify(s.moves));
      const same = s.alg && !s.alg.setup?.length && plain === note(s.alg.baseNotation || ''); // alg is plain moves already
      html += stepRow(counter.n++, '<span>⚑</span>', d.alg, (s.named && s.named !== 'T perm') || same ? '' : plain, `<span style="color:var(--muted)">${d.note}</span>`, 'parity');
    }
    prev = s;
  }
  $('steps').innerHTML = html;
}

// every executed algorithm in order, each with its own cancellations
const allSteps = (res) => res.seq.flatMap((s) => (s.kind === 'part' ? s.part.steps.map((x) => x.moves) : [s.moves]))
  .map(simplify).filter((m) => m.length);

// full move list with // comments (alg.cubing.net / copy)
function solutionText(res, style) {
  const lines = [];
  const add = (moves, comment) => { if (moves.length) lines.push(`${format(simplify(moves), style)} // ${comment}`); };
  for (const s of res.seq) {
    if (s.kind === 'part') s.part.steps.forEach((x) => add(x.moves, `${tname(s.part.type)}: ${x.targets.map((y) => lettering[y]).join('')}`));
    else add(s.moves, `${tname(s.type).replace(/s$/, '')} parity`);
  }
  return lines.join('\n');
}

// ------------------------------------------------------------------ summary + logic

const yes = (b) => (b ? 'yes' : 'no');
function renderSummary(res) {
  const badge = $('verifyBadge');
  badge.textContent = res.verified ? '✓ Verified — this solution solves the scramble' : '✗ Verification failed';
  badge.classList.toggle('bad', !res.verified);
  const { x, w, c } = res.parts;
  $('summaryStats').innerHTML =
    `<span><b>${x.targets.length}</b>centre letters</span><span><b>${w.targets.length}</b>wing letters</span><span><b>${c.targets.length}</b>corner letters</span>` +
    `<span><b>${yes(w.odd)}</b>wing parity</span><span><b>${yes(c.odd)}</b>corner parity</span>` +
    `<span><b>${allSteps(res).reduce((n, m) => n + m.length, 0)}</b>moves</span>`;
  const rot = res.cube.holdRotation;
  const { holdTop, holdFront, scrTop, scrFront, rotation } = settings;
  const solved = res.cube.rel.reduce((n, id, i) => n + (TYPE[i] === 'x' && faceIdx(id) === faceIdx(i)), 0);
  const how = rot.length ? `After the scramble do <b>${esc(fmt(rot))}</b>` : 'No rotation after the scramble';
  const why = { letters: ', the pick-up with the fewest letters', centres: ', the pick-up with the most centres solved' }[rotation] || '';
  $('holdLine').innerHTML = `${how}${why}. Then memorise for ${swatch(holdTop)}<b>${holdTop}</b> on top and ${swatch(holdFront)}<b>${holdFront}</b> in front. ` +
    `<span class="dim">${solved} of 24 centres already match.${scrTop !== 'white' || scrFront !== 'green' ? ` Scrambled with ${scrTop} top, ${scrFront} front.` : ''}</span>`;
}

function renderLogic(res) {
  const out = [];
  const bl = (s) => `${stickerName(s)} (${L(s)})`;
  out.push('<h5>Tracing corners and wings</h5><p>Same as 3×3: look at the sticker in the buffer slot, find where it belongs — that slot\'s letter is your first target. Then look at the sticker sitting in <i>that</i> slot, and so on. When the buffer piece comes home early, start a new cycle at the first unsolved piece (alphabetical, or your cycle-break priority).</p>' +
    `<p>A wing can never be flipped in place, so each wing has one letter. Hold a wing's edge at the top of its face: you letter its <b>${settings.hand}</b> sticker (${settings.hand === 'right' ? 'A = UBr, so r2 takes U to A exactly like M2' : 'A = UBl, the official Speffz rule'}).</p>`);
  out.push(`<h5>Tracing centres</h5><p>The four centres of a colour are interchangeable: the piece in the buffer may go to <i>any</i> unsolved slot of its colour, and solved slots are never touched. ${settings.smart === 'plain'
    ? 'Here it always takes the first unsolved letter.'
    : 'Here it takes the first unsolved letter in order, unless that would cost an extra cycle break.'}</p><p><b>How to see it yourself:</b> the sticker sitting in a slot tells you which face you go to next. On every face except the buffer's, keep one slot for last: the <i>way home</i>. That is a slot holding the buffer's colour; if the face has none, a slot whose colour belongs to a face that still has a way home. Shoot to the other slots in any order you like, and you never strand a face. On the buffer's own face the order never matters.</p><p>Even when the buffer itself already shows its own colour, shoot it to another unsolved slot on that face first; only when the whole face is done do you break into a new cycle.</p>`);

  for (const part of orderedParts(res)) {
    const t = part.type, b = part.buffer, h = part.helper;
    const name = `${TNAME[t]} — ${METHODS[t][part.method].name}`;
    if (part.method === 'op' && t === 'w') {
      out.push(`<h5>${name} (buffer ${bl(b)}, swap spot ${bl(h)})</h5><p>One letter at a time: set the target up to ${bl(h)}, do the T perm ${code(ALG.T)}, undo the setup. The setups put everything the T perm touches back first, which takes slice moves. Every T perm also swaps URf↔ULb and the UFR↔UBR corners, so those cancel in pairs.</p><p>${bl(withHand(S('URf'), settings.hand))} and ${bl(withHand(S('ULb'), settings.hand))} are part of that side effect: as a second letter you do the other one's algorithm, and their algorithm is a commutator followed by the T perm.</p>`);
    } else if (part.method === 'op') {
      out.push(part.plan.swap.standard
        ? `<h5>${name} (buffer ${bl(b)}, swap spot ${bl(h)})</h5><p>Identical to 3×3: set up to ${bl(h)} with R, F and D moves only, do the modified Y perm ${code(ALG.Y)}, undo the setup. Each Y perm also swaps the UB and UL edge <i>pairs</i> (and turns the U centres, which you can't see once they are solved). An odd number of corner letters leaves UB and UL swapped: 4×4 PLL parity.</p>`
        : `<h5>${name} (custom: buffer ${bl(b)}, swap spot ${bl(h)})</h5><p>Swap algorithm: <b>${esc(part.plan.swap.name)}</b> ${code(part.plan.swap.notation)} — swaps the buffer with the swap spot and, as a side effect, the edge pairs ${part.plan.sidePairs.join(' ↔ ')}.</p>`);
    } else if (part.method === 'r2') {
      const table = { mine: R2_MINE, wiki: R2_WIKI }[settings.r2Set] || R2_NOAH;
      const source = { mine: "your own algs for C, K, Q and W; I and S from Noah Arthurs' list", wiki: 'SpeedSolving wiki' }[settings.r2Set] || "Noah Arthurs' list";
      const sp = ['FUr', 'BDr', 'BUl', 'UFl', 'FDl', 'DBl'].map((n) => `${L(S(n))} (${stickerName(withHand(S(n), settings.hand))}) ${code(table[n])}`).join('<br>');
      out.push(`<h5>${name} (buffer ${bl(b)}, target spot ${bl(h)})</h5><p>M2 for wings: set the target up to UBr, turn the inner right slice twice (${code('r2')}), undo the setup. Most letters are your M2 algs with r2 in place of M2. Every r2 also swaps UFr↔DBr and turns the r-slice centres, so those cancel in pairs.</p><p><b>Second-letter rule:</b> after an odd number of r2s, UFr and DBr sit in each other's places, so when ${L(S('FUr'))} or ${L(S('BDr'))} is the <i>second</i> letter of a pair you do the other one's algorithm (marked → in the memo). Unlike M2, only these two swap.</p><p>Special cases (${source}, all verified for a first letter):<br>${sp}</p>`);
    } else if (part.method === 'u2') {
      const sw = swapFor('u2', b), u2 = sw.tables.mine || sw.tables.noah;
      const from = sw.tables.mine
        ? "<p>B, D and the four D-face letters are your own algorithms. The rest is Noah Arthurs' list (written for buffer Ubr) turned or mirrored to your buffer.</p>"
        : stickerName(b) === 'Ubr' ? '' : '<p>Published U2 lists use Ubr as buffer. These algorithms are that list turned or mirrored to your buffer, whichever is easier for each letter.</p>';
      const [A, C] = [...sw.special];
      out.push(`<h5>${name} (buffer ${bl(b)}, target spot ${bl(h)})</h5><p>M2's idea for centres: set the target up to ${stickerName(h)} without disturbing anything else in the U layer, do U2, undo the setup. Every U2 also turns the rest of the U layer, which cancels in pairs.</p><p><b>Second-letter rule:</b> ${bl(A)} and ${bl(C)} trade places on every second letter. Their algorithms: ${code(u2[stickerName(A)])} and ${code(u2[stickerName(C)])}. No other letter changes.</p><p>Odd number of letters: do one more U2. The buffer and ${stickerName(h)} have the same colour, so nothing is left over.</p>${from}`);
    } else if (part.method === 'orozco') {
      out.push(`<h5>${name} (buffer ${bl(b)}, helper ${bl(h)})</h5><p>One algorithm per letter through a fixed helper. 1st letter of a pair: cycle buffer → letter → helper. 2nd letter: helper → letter → buffer. Together the two do buffer → 1st → 2nd, exactly like one 3-Style commutator. The helper's own letter is skipped.</p>${t === 'c' && b === S('UFR') && h === S('UBR') ? '<p>Algorithms: the standard Orozco list (speedsolving wiki); the two that use 3×3 wide moves (DFL, DBL) are replaced by 4×4-safe ones.</p>' : '<p>The commutators are generated and verified for your pieces.</p>'}`);
    } else if (part.method === 'eka') {
      out.push(`<h5>${name} (buffer ${bl(b)}, helper ${bl(h)})</h5><p>Two letters per algorithm: set the 1st letter up to the helper${res.config[t].anyOrientation ? ' (any orientation)' : ''} without moving the buffer, do the commutator buffer → helper → (wherever the 2nd letter is now), then undo the setup — written ${code('[setup: commutator]')}.</p>`);
    } else {
      out.push(`<h5>${name} (buffer ${bl(b)})</h5><p>Two letters per commutator, cycling buffer → 1st → 2nd. ${code('[A, B]')} = A B A' B', ${code('[S: X]')} = S X S'. The commutators are generated automatically (shortest found), checked on the virtual cube, and move nothing else, not even a centre of the same colour. They may differ from the ones on your alg sheet.</p>`);
    }
  }

  const { w, c, x } = res.parts;
  const p = [];
  p.push('On a 4×4, wing parity and corner parity are independent: you can have neither, either or both. Centres never have parity.');
  if (!w.odd && !c.odd) p.push('This solve has neither.');
  if (w.odd) p.push(`Wing parity: an odd number of wing letters leaves two wings swapped, fixed by the wing parity alg${w.method === 'r2' ? ' after one extra r2' : w.method === 'op' ? ' after one extra T perm' : ''}.`);
  if (c.odd) {
    p.push(c.absorbed ? 'Corner parity: the edge pairs your Y perms left swapped are solved as part of the wings, so it needs no algorithm.'
      : c.method === 'op' ? 'Corner parity: an odd number of Y perms leaves two edge pairs swapped, which is PLL parity.'
        : 'Corner parity: an odd number of corner letters leaves buffer and helper swapped, fixed by the corner parity alg.');
  }
  if (x.odd && x.method === 'u2') p.push('The odd number of centre letters only needs a final U2.');
  if (w.odd || (c.odd && !c.absorbed)) p.push('The parity algs move some centres within their own face, so they come after the centres are solved.');
  out.push(`<h5>Parity in this solve</h5><p>${p.join(' ')}</p>`);
  $('logic').innerHTML = out.join('');
}

// ------------------------------------------------------------------ main render

function render(res) {
  $('emptyState').classList.add('hidden');
  $('results').classList.remove('hidden');
  renderSummary(res);
  renderNet(res);
  renderMemo(res);
  drawStory(orderedParts(res).map((p) => ({ name: TNAME[p.type], letters: partLetters(p) })));
  renderSteps(res);
  renderLogic(res);

  const setup = `${format(res.cube.scramble, '2R')} ${format(res.cube.holdRotation, '2R')}`.trim();
  const q = new URLSearchParams();
  q.set('puzzle', '4x4x4');
  q.set('setup', setup);
  q.set('alg', solutionText(res, '2R'));
  $('algLink').href = 'https://alg.cubing.net/?' + q.toString().replaceAll('+', '%20');

  const solutionMoves = format(allSteps(res).flat(), '2R');
  if (!player) {
    player = createPlayer($('player'), {
      puzzle: '4x4x4', background: 'none', 'experimental-setup-alg': setup, alg: solutionMoves,
    });
  } else {
    player.setAttribute('experimental-setup-alg', setup);
    player.setAttribute('alg', solutionMoves);
  }
}

// ------------------------------------------------------------------ random scramble

async function randomScramble() {
  const btn = $('btnRandom');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '🎲 Generating…';
  try {
    const { newScramble } = await import('../scramble.js');
    const r = await Promise.race([newScramble('444bf'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 25000))]);
    return r.alg;
  } catch {
    // offline fallback: random moves + a random rotation
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const out = [];
    let last = '';
    while (out.length < 46) {
      const f = pick(FACES);
      if (f === last) continue;
      last = f;
      out.push(f + ('URF'.includes(f) && Math.random() < 0.5 ? 'w' : '') + pick(['', "'", '2']));
    }
    out.push(pick(['', 'x', "x'", 'x2', 'z', "z'"]), pick(['', 'y', "y'", 'y2']));
    toast('Scrambler unavailable: using a random-move scramble');
    return out.filter(Boolean).join(' ');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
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
    const t = id[0];
    if (/^[xwc]Method$/.test(id)) {
      const m = $(id).value;
      settings[t + 'Method'] = m;
      settings[t + 'Buffer'] = METHODS[t][m].buffer;
      settings[t + 'Helper'] = METHODS[t][m].helper;
      syncPiece(t);
    } else if (/^[xwc]Buffer$/.test(id)) {
      settings[t + 'Buffer'] = $(id).value;
      settings[t + 'Helper'] = '';
      syncPiece(t);
    } else if (id === 'xHelper' && settings.xMethod === 'u2') {
      settings.xBuffer = stickerName(u2Opposite(S($(id).value)));
      syncPiece(t);
    } else if (id === 'holdTop' || id === 'scrTop') {
      readForm();
      syncColors();
    } else if (/^letters[XWC]$/.test(id) || id === 'hand') {
      readForm();
      syncLettering();
      TYPES.forEach(syncPiece);
    }
    readForm();
    syncOrderNote();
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
    for (const t of TYPES) $('letters' + UP[t]).value = SPEFFZ;
    readForm(); syncLettering(); TYPES.forEach(syncPiece); save(); run();
  });
  $('btnCopy').addEventListener('click', async () => {
    if (!lastResult) return;
    try { await navigator.clipboard.writeText(solutionText(lastResult, settings.style)); toast('Solution copied'); } catch { toast('Copy failed'); }
  });
  run();
}

boot();
