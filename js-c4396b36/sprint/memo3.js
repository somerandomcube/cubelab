// 3BLD memo for a scramble, the way you solve it (the BLD page's saved settings: methods,
// buffers, letter scheme, how you hold the cube), and a check of a typed-back memo.
//
// The check doesn't compare letters one by one: cycle breaks can go anywhere, so it replays
// your letters on the cube (each letter = "send the buffer piece there") and asks whether that
// solves the edges / corners. Any correct memo passes, whatever breaks you chose.

import { solveBLD, METHODS } from '../bld/methods.js';
import { applyMoves, format } from '../bld/cube.js';
import { TYPE, PIECE, piecesOf, aligned, slotOf, SPEFFZ, SPEFFZ_ORDER, stickerName } from '../bld/pieces.js';

const BLD_KEY = 'cubelab.bld.v1';
const DEF = {
  holdTop: 'white', holdFront: 'green', scrTop: 'white', scrFront: 'green',
  eMethod: 'm2', eBuffer: 'DF', eHelper: 'UB', cMethod: 'op', cBuffer: 'UBL', cHelper: 'RDF',
  m2Set: 'advanced', eAny: false, cAny: false, order: 'edges', lettersC: SPEFFZ, lettersE: SPEFFZ, breakC: '', breakE: '',
};
const valid = (str) => {
  const c = [...String(str || '').trim()];
  return c.length === 24 && new Set(c).size === 24 ? c.join('') : null;
};

export function bldSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(BLD_KEY) || '{}') || {}; } catch { s = {}; }
  const out = { ...DEF, ...s };
  for (const t of ['e', 'c']) {
    if (!METHODS[t][out[t + 'Method']]) { out[t + 'Method'] = DEF[t + 'Method']; out[t + 'Buffer'] = DEF[t + 'Buffer']; out[t + 'Helper'] = DEF[t + 'Helper']; }
    try { slotOf(out[t + 'Buffer']); slotOf(out[t + 'Helper']); } catch { out[t + 'Buffer'] = METHODS[t][out[t + 'Method']].buffer; out[t + 'Helper'] = METHODS[t][out[t + 'Method']].helper; }
  }
  return out;
}

export function methodLine(st = bldSettings()) {
  const name = (t) => METHODS[t][st[t + 'Method']].name;
  return `${name('e')} edges (${st.eBuffer}) · ${name('c')} corners (${st.cBuffer}) · ${st.order === 'corners' ? 'corners first' : 'edges first'} · held ${st.holdTop} top, ${st.holdFront} front`;
}

export function configFor(scramble, st = bldSettings()) {
  const cfg = {
    scramble,
    scrOri: { top: st.scrTop, front: st.scrFront },
    hold: { top: st.holdTop, front: st.holdFront },
    order: st.order,
    m2Set: st.m2Set,
    letters: { c: valid(st.lettersC) || SPEFFZ, e: valid(st.lettersE) || SPEFFZ },
    breakPriority: { c: String(st.breakC || '').trim(), e: String(st.breakE || '').trim() },
  };
  for (const t of ['e', 'c']) {
    cfg[t] = {
      method: st[t + 'Method'], buffer: slotOf(st[t + 'Buffer']), helper: slotOf(st[t + 'Helper']),
      anyOrientation: st[t + 'Method'] === 'eka' && !!st[t + 'Any'],
    };
  }
  return cfg;
}

const fixText = (f) => {
  const moves = f.alg ? f.alg.moves : f.moves;
  return { name: f.named || f.alg?.name || 'Parity', moves: format(moves) };
};

// { parts: [{ type, name, letters, odd, state, buffer }], parity: [{ when, name, moves }], letter }
export function memoFor(scramble) {
  const st = bldSettings();
  const res = solveBLD(configFor(scramble, st));
  const L = res.letter;
  let s2 = applyMoves(res.cube.rel, res.first.moves);
  if (res.between) s2 = applyMoves(s2, res.between.moves);
  const parts = [res.first, res.second].map((p, i) => ({
    type: p.type, name: p.type === 'e' ? 'Edges' : 'Corners', method: p.method, buffer: p.buffer,
    letters: p.targets.map((t) => L[t]), odd: p.odd, state: i === 0 ? res.cube.rel : s2,
    m2Swaps: p.steps.filter((x) => x.m2Swap != null).map((x) => x.index),
  }));
  const parity = [];
  if (res.between) for (const f of res.between.parts) parity.push({ when: `after ${parts[0].name.toLowerCase()}`, ...fixText(f) });
  if (res.endFix) for (const f of res.endFix) parity.push({ when: 'at the end', ...fixText(f) });
  return { scramble, parts, parity, letter: L, holdRotation: format(res.cube.holdRotation), verified: res.verified };
}

export const cleanLetters = (s) => [...String(s || '').toUpperCase()].filter((c) => /\S/.test(c) && !',-/.;:|'.includes(c));

// Replay typed letters on one part. Returns { solves, bad: [letters that aren't targets], exact }
export function checkPart(part, typed, L) {
  const inv = new Map();
  for (let s = 0; s < 54; s++) if (TYPE[s] === part.type && L[s]) inv.set(String(L[s]).toUpperCase(), s);
  const chars = cleanLetters(typed);
  const v = part.state.slice();
  const bufPiece = PIECE[part.buffer];
  const bp = aligned(part.buffer);
  const bad = [];
  for (const c of chars) {
    const x = inv.get(c);
    if (x === undefined || PIECE[x] === bufPiece) { bad.push(c); continue; }
    const xp = aligned(x);
    for (let k = 0; k < bp.length; k++) { const t = v[bp[k]]; v[bp[k]] = v[xp[k]]; v[xp[k]] = t; }
  }
  const solves = !bad.length && piecesOf(part.type).every((pc) => pc.every((s) => v[s] === s));
  return { chars, solves, bad, exact: chars.join('') === part.letters.join('').toUpperCase() };
}

// Letter-flash pools: every target sticker of a piece type (not the buffer piece), and the M2
// special targets (M-slice stickers, which change between 1st and 2nd letter).
export function flashPools(st = bldSettings()) {
  const L = [];
  const lc = valid(st.lettersC) || SPEFFZ, le = valid(st.lettersE) || SPEFFZ;
  SPEFFZ_ORDER.c.forEach((s, i) => { L[s] = lc[i]; });
  SPEFFZ_ORDER.e.forEach((s, i) => { L[s] = le[i]; });
  const bufE = PIECE[slotOf(st.eBuffer)], bufC = PIECE[slotOf(st.cBuffer)];
  const corners = SPEFFZ_ORDER.c.filter((s) => PIECE[s] !== bufC).map((s) => ({ type: 'c', slot: s, letter: L[s], name: stickerName(s) }));
  const edges = SPEFFZ_ORDER.e.filter((s) => PIECE[s] !== bufE).map((s) => ({ type: 'e', slot: s, letter: L[s], name: stickerName(s) }));
  const mNames = ['UB', 'BU', 'UF', 'FU', 'DB', 'BD'];
  const mslice = st.eMethod === 'm2' ? edges.filter((x) => mNames.includes(x.name)) : [];
  return { corners, edges, mslice, cMethod: METHODS.c[st.cMethod].name, eMethod: METHODS.e[st.eMethod].name, m2: st.eMethod === 'm2' };
}
